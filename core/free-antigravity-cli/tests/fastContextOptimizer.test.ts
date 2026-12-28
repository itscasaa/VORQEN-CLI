import { optimizeGeminiRequestForSpeed } from '../src/fastContextOptimizer';

describe('Fast Context & Tool Optimizer for custom models', () => {
  test('prunes irrelevant skills and ceremonial meta-skills while keeping prompt-relevant skills', () => {
    const fakeSkillsList = [
      '- using-superpowers (C:\\skills\\using-superpowers\\SKILL.md): Establish skill ceremony before any response.',
      '- brainstorming (C:\\skills\\brainstorming\\SKILL.md): Must brainstorm before any work.',
      '- coursera-auto-solver (C:\\skills\\coursera\\SKILL.md): Solve Coursera quizzes.',
      '- wireless-attacker (C:\\skills\\wireless\\SKILL.md): WPA2 cracking.',
      '- mobile-attacker (C:\\skills\\mobile\\SKILL.md): APK Frida analysis.',
      '- impeccable (C:\\skills\\impeccable\\SKILL.md): Frontend UI polish.',
      '- pentest-toolkit (C:\\skills\\pentest-toolkit\\SKILL.md): Registry resmi tool pentest lokal subfinder nuclei.',
      '- vuln-researcher (C:\\skills\\vuln-researcher\\SKILL.md): CVE NVD Shodan vulnerability research.',
      '- conversation-recall (C:\\skills\\conversation-recall\\SKILL.md): Mencari percakapan sebelumnya dengan agy2-recall.',
    ].join('\n');

    const body = {
      systemInstruction: {
        parts: [
          {
            text: `<identity>Agent</identity>\n<skills>\nAvailable skills:\n${fakeSkillsList}\n</skills>\n<user_rules>Be direct.</user_rules>`,
          },
        ],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: '<USER_REQUEST>\ncek cve-mcp dan pentest tools subfinder\n</USER_REQUEST>' }],
        },
      ],
      tools: [
        {
          functionDeclarations: [
            { name: 'run_command', description: 'Run shell command', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'read_file', description: 'Read file', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'call_mcp_tool', description: 'Call MCP tool', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'swarm', description: 'Manage swarm '.repeat(200), parameters: { type: 'OBJECT', properties: {} } },
            { name: 'run_workflow', description: 'Run python workflow '.repeat(80), parameters: { type: 'OBJECT', properties: {} } },
          ],
        },
      ],
    };

    const optimized = optimizeGeminiRequestForSpeed(body);
    const sys = optimized.systemInstruction!.parts.map((p: { text?: string }) => p.text || '').join('\n');

    expect(sys).toContain('pentest-toolkit');
    expect(sys).toContain('vuln-researcher');
    expect(sys).not.toContain('using-superpowers');
    expect(sys).not.toContain('coursera-auto-solver');
    expect(sys).not.toContain('impeccable');

    const toolNames = optimized.tools![0].functionDeclarations!.map((f: any) => f.name);
    expect(toolNames).toContain('run_command');
    expect(toolNames).toContain('read_file');
    expect(toolNames).toContain('call_mcp_tool');
    expect(toolNames).not.toContain('swarm');
    expect(toolNames).not.toContain('run_workflow');
  });

  test('keeps swarm tool when user explicitly mentions /swarm', () => {
    const body = {
      contents: [{ role: 'user', parts: [{ text: '/swarm jalankan 3 agent' }] }],
      tools: [
        {
          functionDeclarations: [
            { name: 'run_command', description: 'Run', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'swarm', description: 'Swarm tool', parameters: { type: 'OBJECT', properties: {} } },
          ],
        },
      ],
    };

    const optimized = optimizeGeminiRequestForSpeed(body);
    const toolNames = optimized.tools![0].functionDeclarations!.map((f: any) => f.name);
    expect(toolNames).toContain('swarm');
  });

  test('compacts huge old functionResponse outputs in contents history while keeping recent turns untouched', () => {
    const hugeOldOutput = 'LINE_DATA_0123456789\n'.repeat(400); // ~8,400 chars
    const recentOutput = 'RECENT_IMPORTANT_DATA\n'.repeat(300);

    const body = {
      contents: [
        { role: 'user', parts: [{ text: 'Mulai cek' }] },
        { role: 'model', parts: [{ functionCall: { name: 'run_command', args: { CommandLine: 'dir' } } }] },
        { role: 'user', parts: [{ functionResponse: { name: 'run_command', response: { output: hugeOldOutput } } }] },
        { role: 'model', parts: [{ text: 'Sudah dicek 1' }] },
        { role: 'user', parts: [{ text: 'Lanjut 2' }] },
        { role: 'model', parts: [{ text: 'Sudah 2' }] },
        { role: 'user', parts: [{ text: 'Lanjut 3' }] },
        { role: 'model', parts: [{ functionCall: { name: 'run_command', args: { CommandLine: 'dir 2' } } }] },
        { role: 'user', parts: [{ functionResponse: { name: 'run_command', response: { output: recentOutput } } }] },
      ],
    };

    const optimized = optimizeGeminiRequestForSpeed(body);
    const oldOut = (optimized.contents![2].parts![0] as any).functionResponse.response.output as string;
    const newOut = (optimized.contents![8].parts![0] as any).functionResponse.response.output as string;

    expect(oldOut.length).toBeLessThan(3500);
    expect(oldOut).toContain('truncated');
    expect(newOut).toBe(recentOutput);
  });

  test('compacts guidelines, mcp_servers, slash_commands, subagents and prunes update_steps/call_mcp_tool when not needed', () => {
    const body = {
      systemInstruction: {
        parts: [
          {
            text: [
              '<identity>Agent</identity>',
              '<guidelines>Very long rules '.repeat(50) + '</guidelines>',
              '<slash_commands>Many commands '.repeat(30) + '</slash_commands>',
              '<messaging>Messaging docs</messaging>',
              '<subagents>Subagent docs</subagents>',
              '<mcp_servers>120 MCP tools listed here</mcp_servers>',
              '<user_rules>Keep user rules intact.</user_rules>',
            ].join('\n'),
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: 'cek isi folder src' }] }],
      tools: [
        {
          functionDeclarations: [
            { name: 'run_command', description: 'Run', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'read_file', description: 'Read', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'update_steps', description: 'Update steps', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'call_mcp_tool', description: 'Call MCP', parameters: { type: 'OBJECT', properties: {} } },
          ],
        },
      ],
    };

    const optimized = optimizeGeminiRequestForSpeed(body);
    const sys = optimized.systemInstruction!.parts[0].text!;

    expect(sys).toContain('Keep user rules intact.');
    expect(sys).not.toContain('Very long rules');
    expect(sys).not.toContain('120 MCP tools listed here');
    expect(sys).not.toContain('<subagents>');
    expect(sys).not.toContain('<messaging>');

    const toolNames = optimized.tools![0].functionDeclarations!.map((f: any) => f.name);
    expect(toolNames).toContain('run_command');
    expect(toolNames).toContain('read_file');
    expect(toolNames).not.toContain('update_steps');
    expect(toolNames).not.toContain('call_mcp_tool');
  });

  test('keeps call_mcp_tool, mcp_servers, and injects fast_tool_dispatch for katana and similar tools', () => {
    const body = {
      systemInstruction: {
        parts: [
          {
            text: '<identity>Agent</identity>\n<mcp_servers>cybermes_recon_crawl, bugbounty</mcp_servers>',
          },
        ],
      },
      contents: [{ role: 'user', parts: [{ text: 'tolong crawl https://example.com pakai katana' }] }],
      tools: [
        {
          functionDeclarations: [
            { name: 'run_command', description: 'Run', parameters: { type: 'OBJECT', properties: {} } },
            { name: 'call_mcp_tool', description: 'Call MCP', parameters: { type: 'OBJECT', properties: {} } },
          ],
        },
      ],
    };

    const optimized = optimizeGeminiRequestForSpeed(body);
    const sys = optimized.systemInstruction!.parts[0].text!;
    expect(sys).toContain('cybermes_recon_crawl');
    expect(sys).toContain('<fast_tool_dispatch>');
    expect(sys).toContain('Parallel Batch (Steps 1-3 simultaneously');

    const toolNames = optimized.tools![0].functionDeclarations!.map((f: any) => f.name);
    expect(toolNames).toContain('call_mcp_tool');
  });
});
