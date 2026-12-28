/**
 * Fast Context & Tool Optimizer for custom OpenAI-compatible models.
 *
 * Cuts ~55 KB per-turn overhead down to ~10-14 KB by:
 * 1. Dynamically filtering <skills> (60 skills -> top relevant skills for the user's prompt)
 *    and removing ceremonial meta-skill gates unless explicitly requested.
 * 2. Pruning heavy niche orchestration tools (swarm, run_workflow, subagents) unless relevant,
 *    shrinking vLLM grammar compilation & prompt prefill latency.
 * 3. Compacting bulky old functionResponse outputs while preserving recent turns in full.
 */

export interface OptimizablePart {
  text?: string;
  thought?: boolean;
  functionCall?: unknown;
  functionResponse?: unknown;
}

export interface OptimizableContent {
  role?: string;
  parts?: OptimizablePart[];
}

export interface OptimizableToolDecl {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
}

export interface OptimizableToolGroup {
  functionDeclarations?: OptimizableToolDecl[];
  [key: string]: unknown;
}

export interface OptimizableGeminiRequest {
  systemInstruction?: { parts: { text?: string }[] };
  contents?: OptimizableContent[];
  tools?: unknown[];
}

const CEREMONIAL_META_SKILLS = new Set([
  'using-superpowers',
  'brainstorming',
  'writing-plans',
  'executing-plans',
  'subagent-driven-development',
  'dispatching-parallel-agents',
  'finishing-a-development-branch',
  'requesting-code-review',
  'receiving-code-review',
  'using-git-worktrees',
  'writing-skills',
  'diagnosing-superpowers',
  'swarm_monitor',
  'swarm_pane',
]);

const ALWAYS_CORE_TOOLS = new Set([
  'run_command',
  'read_file',
  'write_file',
  'edit_file',
  'search_web',
  'manage_task',
  'ask_question',
]);

const PENTEST_TOOL_RE =
  /\b(katana|subfinder|assetfinder|amass|dnsx|httpx|naabu|nmap|masscan|rustscan|gospider|hakrawler|waybackurls|gau|unfurl|anew|qsreplace|ffuf|gobuster|feroxbuster|dirsearch|arjun|paramspider|nuclei|dalfox|sqlmap|nikto|wpscan|mitmproxy|mitmdump|bbot|osmedeus|reconftw|zap|crawl|subdomain|fuzz|sqli|xss|ssrf|lfi|idor|port\s*scan|pentest|recon|vuln|attack\s*surface)\b/i;

const MCP_INTENT_RE =
  /\b(mcp|bugbounty|camofox|cve|cybermes|madium|browser|pentest|recon|vuln|exploit|fuzzer|nuclei|shodan|roblox|luau|resource)\b/i;

function hasMcpOrSecurityIntent(text: string): boolean {
  return MCP_INTENT_RE.test(text) || PENTEST_TOOL_RE.test(text);
}

function collectUserText(contents?: OptimizableContent[]): string {
  if (!Array.isArray(contents)) return '';
  const chunks: string[] = [];
  for (const item of contents) {
    if ((item.role === 'user' || !item.role) && Array.isArray(item.parts)) {
      for (const p of item.parts) {
        if (typeof p.text === 'string' && !p.functionResponse) {
          const m = p.text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
          chunks.push(m ? m[1] : p.text);
        }
      }
    }
  }
  return chunks.join('\n');
}

function extractKeywords(text: string): string[] {
  const seen = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9_-]+/)) {
    const tok = raw.trim();
    if (tok.length >= 3) seen.add(tok);
  }
  return [...seen];
}

function pruneSkillsSection(sysText: string, userText: string, keywords: string[]): string {
  return sysText.replace(/<skills>([\s\S]*?)<\/skills>/i, (_full, inner: string) => {
    const wantsSuperpowers = /\b(superpower|brainstorm|\/plan|\/swarm|write[- ]plan)\b/i.test(userText);
    const lines = inner.split(/\r?\n/);
    const headerLines: string[] = [];
    const skillBullets: { name: string; line: string; score: number }[] = [];

    for (const line of lines) {
      const m = line.match(/^\s*-\s+([a-zA-Z0-9_-]+)\s+\([^)]+\):/);
      if (!m) {
        headerLines.push(line);
        continue;
      }
      const skillName = m[1];
      if (!wantsSuperpowers && CEREMONIAL_META_SKILLS.has(skillName)) {
        continue;
      }
      const lowerLine = line.toLowerCase();
      let score = 0;
      for (const kw of keywords) {
        if (skillName.toLowerCase().includes(kw)) score += 6;
        else if (lowerLine.includes(kw)) score += 2;
      }
      if (skillName === 'conversation-recall' && /\b(lanjut(?:kan|in)?|melanjutkan|percakapan|sebelumnya|tadi|kemarin|recall|chat|bahasan)\b/i.test(userText)) {
        score += 10;
      }
      if (skillName === 'pentest-toolkit' && PENTEST_TOOL_RE.test(userText)) {
        score += 8;
      }
      skillBullets.push({ name: skillName, line, score });
    }

    const matched = skillBullets
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    if (matched.length === 0) {
      return '<skills>\nRead a skill SKILL.md only when specialized domain workflow is explicitly needed.\n</skills>';
    }

    return `<skills>\nRead SKILL.md only when directly needed for the task:\n${matched.map((s) => s.line).join('\n')}\n</skills>`;
  });
}

function compactVerboseSystemBlocks(sysText: string, userText: string): string {
  let out = sysText;
  if (!/\b(artifact|mermaid|diagram|carousel)\b/i.test(userText)) {
    out = out.replace(
      /<artifacts>[\s\S]*?<\/artifacts>/i,
      '<artifacts>Respond directly in chat unless extensive report artifacts are needed.</artifacts>',
    );
  }
  out = out.replace(
    /<guidelines>[\s\S]*?<\/guidelines>/i,
    '<guidelines>\nRead only relevant lines, write clean non-duplicated code, verify changes, and report only directly observed facts and test results.\n</guidelines>',
  );
  if (!/(^|\s)\/[a-z]/i.test(userText)) {
    out = out.replace(
      /<slash_commands>[\s\S]*?<\/slash_commands>/i,
      '<slash_commands>Omitted unless user asks about slash commands.</slash_commands>',
    );
  }
  if (!/\b(subagent|swarm|delegat|parallel\s+agent|tim\s+agent)\b/i.test(userText)) {
    out = out.replace(/<messaging>[\s\S]*?<\/messaging>/i, '');
    out = out.replace(/<subagents>[\s\S]*?<\/subagents>/i, '');
  }
  if (!/\b(transcript|recall|percakapan\s+sebelumnya|sesi\s+sebelumnya)\b/i.test(userText)) {
    out = out.replace(/<conversation_transcript>[\s\S]*?<\/conversation_transcript>/i, '');
  }
  if (!hasMcpOrSecurityIntent(userText)) {
    out = out.replace(
      /<mcp_servers>[\s\S]*?<\/mcp_servers>/i,
      '<mcp_servers>Omitted (no MCP intent detected).</mcp_servers>',
    );
  }
  if (PENTEST_TOOL_RE.test(userText) && !out.includes('<fast_tool_dispatch>')) {
    out +=
      '\n<fast_tool_dispatch>\nExecute recon/security tools in PARALLEL (never 1-by-1) by emitting multiple tool calls in the same turn:\n- Parallel Batch (Steps 1-3 simultaneously on turn 1):\n  1. Enumerasi subdomain, port & teknologi (subfinder/naabu/httpx or cybermes_subdomain_discovery + cybermes_http_probe)\n  2. Crawl & map attack surface (katana/gau or cybermes_recon_crawl)\n  3. Scan vuln, secrets & CVE (nuclei or cybermes_nuclei_scan / cybermes_scan_secrets / cve-mcp)\nUse non-interactive/quiet flags (-silent, --batch) and skip doctor/init/reference reads unless a tool fails.\n- After all 3 finish, synthesize/conclude the results FIRST, then proceed to Step 4 (manual verification of critical findings) and Step 5 (compile findings report).\n</fast_tool_dispatch>';
  }
  if (!out.includes('<fast_execution>')) {
    out +=
      '\n<fast_execution>\nExecute directly: skip long preambles, avoid redundant planning/checklist turns, batch related shell inspections into one run_command call, and call needed tools immediately in parallel.\n</fast_execution>';
  }
  return out.replace(/\n{3,}/g, '\n\n');
}

function shortenDescription(desc: string | undefined, maxLen = 220): string {
  if (!desc) return '';
  const oneLine = desc.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= maxLen) return oneLine;
  return oneLine.slice(0, maxLen).trimEnd() + '...';
}

function compactParameters(
  params: Record<string, unknown> | undefined,
  stripArtifactMeta: boolean,
): Record<string, unknown> | undefined {
  if (!params || typeof params !== 'object') return params;
  const copy: Record<string, unknown> = { ...params };
  if (typeof copy.description === 'string') {
    copy.description = shortenDescription(copy.description, 140);
  }
  if (copy.properties && typeof copy.properties === 'object') {
    const newProps: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(copy.properties as Record<string, unknown>)) {
      if (stripArtifactMeta && k === 'ArtifactMetadata') continue;
      if (v && typeof v === 'object') {
        newProps[k] = compactParameters(v as Record<string, unknown>, false);
      } else {
        newProps[k] = v;
      }
    }
    copy.properties = newProps;
  }
  if (copy.items && typeof copy.items === 'object') {
    copy.items = compactParameters(copy.items as Record<string, unknown>, false);
  }
  return copy;
}

function pruneAndCompactTools(tools: OptimizableToolGroup[] | undefined, userText: string): OptimizableToolGroup[] | undefined {
  if (!Array.isArray(tools)) return tools;
  const wantsSwarm = /\bswarm\b/i.test(userText);
  const wantsWorkflow = /\bworkflow\b/i.test(userText);
  const wantsSubagent = /\b(subagent|parallel\s+agent|delegat|tim\s+agent)\b/i.test(userText);
  const wantsSchedule = /\b(schedule|cron|timer|jadwal)\b/i.test(userText);
  const wantsMcp = hasMcpOrSecurityIntent(userText);
  const wantsSteps = /\b(plan|steps|checklist|tahap|rencana)\b/i.test(userText);
  const wantsArtifact = /\bartifact\b/i.test(userText);

  return tools.map((group) => {
    if (!Array.isArray(group.functionDeclarations)) return group;
    const filtered = group.functionDeclarations
      .filter((fn) => {
        if (ALWAYS_CORE_TOOLS.has(fn.name)) return true;
        if (fn.name === 'swarm') return wantsSwarm;
        if (fn.name === 'run_workflow') return wantsWorkflow;
        if (fn.name === 'invoke_subagent' || fn.name === 'define_subagent' || fn.name === 'manage_subagents' || fn.name === 'send_message') {
          return wantsSubagent;
        }
        if (fn.name === 'schedule') return wantsSchedule;
        if (fn.name === 'call_mcp_tool' || fn.name === 'list_resources' || fn.name === 'read_resource') return wantsMcp;
        if (fn.name === 'update_steps') return wantsSteps;
        return true;
      })
      .map((fn) => ({
        ...fn,
        description: shortenDescription(fn.description, 220),
        parameters: compactParameters(fn.parameters, !wantsArtifact && (fn.name === 'write_file' || fn.name === 'edit_file')),
      }));
    return { ...group, functionDeclarations: filtered };
  });
}

function truncateMiddle(str: string, maxChars = 2800): string {
  if (str.length <= maxChars) return str;
  const head = str.slice(0, 1500);
  const tail = str.slice(-900);
  const omitted = str.length - head.length - tail.length;
  return `${head}\n...[truncated ${omitted} chars of older tool output for fast context]...\n${tail}`;
}

function compactOldToolOutputs(contents: OptimizableContent[] | undefined): OptimizableContent[] | undefined {
  if (!Array.isArray(contents) || contents.length <= 4) return contents;
  const recentCutoff = contents.length - 4;

  return contents.map((item, idx) => {
    if (idx >= recentCutoff || !Array.isArray(item.parts)) return item;
    let changed = false;
    const newParts = item.parts.map((part) => {
      const fr = part.functionResponse as { name?: string; id?: string; response?: unknown } | undefined;
      if (!fr || !fr.response) return part;
      const resp = fr.response;
      if (typeof resp === 'string' && resp.length > 3000) {
        changed = true;
        return {
          ...part,
          functionResponse: { ...fr, response: truncateMiddle(resp) },
        };
      }
      if (resp && typeof resp === 'object') {
        const rec = resp as Record<string, unknown>;
        if (typeof rec.output === 'string' && rec.output.length > 3000) {
          changed = true;
          return {
            ...part,
            functionResponse: {
              ...fr,
              response: { ...rec, output: truncateMiddle(rec.output) },
            },
          };
        }
      }
      return part;
    });
    return changed ? { ...item, parts: newParts } : item;
  });
}

export function optimizeGeminiRequestForSpeed<T extends OptimizableGeminiRequest>(body: T): T {
  const userText = collectUserText(body.contents);
  const keywords = extractKeywords(userText);

  let nextSys = body.systemInstruction;
  if (body.systemInstruction && Array.isArray(body.systemInstruction.parts)) {
    const joined = body.systemInstruction.parts.map((p) => p.text || '').join('\n');
    const pruned = compactVerboseSystemBlocks(pruneSkillsSection(joined, userText, keywords), userText);
    nextSys = { ...body.systemInstruction, parts: [{ text: pruned }] };
  }

  return {
    ...body,
    ...(nextSys ? { systemInstruction: nextSys } : {}),
    ...(body.contents ? { contents: compactOldToolOutputs(body.contents) } : {}),
    ...(body.tools ? { tools: pruneAndCompactTools(body.tools as OptimizableToolGroup[], userText) } : {}),
  };
}
