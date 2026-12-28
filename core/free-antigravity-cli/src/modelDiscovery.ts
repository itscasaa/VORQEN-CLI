import * as http from 'http';
import * as https from 'https';

export interface DiscoveredModel {
  id: string;
  displayName: string;
}

export interface EndpointDiscoveryResult {
  models: DiscoveredModel[];
  chatCompletionsUrl: string;
  modelsEndpointUrl: string;
}

interface CandidateProbe {
  modelsUrl: string;
  chatCompletionsUrl: string;
}

export function normalizeCustomChatUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  const lower = trimmed.toLowerCase();
  if (lower.endsWith('/chat/completions') || lower.endsWith('/completions')) {
    return trimmed;
  }
  if (lower.endsWith('/models')) {
    return trimmed.slice(0, -'/models'.length) + '/chat/completions';
  }
  const parsed = new URL(trimmed);
  const pathClean = parsed.pathname.replace(/\/+$/, '');
  if (!pathClean) {
    return `${trimmed}/v1/chat/completions`;
  }
  return `${trimmed}/chat/completions`;
}

function buildProbeCandidates(rawBaseUrl: string): CandidateProbe[] {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(trimmed);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Base URL harus menggunakan protokol http:// atau https://');
  }

  let basePrefix = trimmed;
  let explicitChatUrl: string | undefined;

  if (/\/chat\/completions$/i.test(basePrefix)) {
    explicitChatUrl = basePrefix;
    basePrefix = basePrefix.replace(/\/chat\/completions$/i, '');
  } else if (/\/completions$/i.test(basePrefix)) {
    explicitChatUrl = basePrefix;
    basePrefix = basePrefix.replace(/\/completions$/i, '');
  } else if (/\/messages$/i.test(basePrefix)) {
    basePrefix = basePrefix.replace(/\/messages$/i, '');
  } else if (/\/models$/i.test(basePrefix)) {
    const prefix = basePrefix.replace(/\/models$/i, '');
    return [
      {
        modelsUrl: basePrefix,
        chatCompletionsUrl: `${prefix}/chat/completions`,
      },
    ];
  }

  const prefixUrl = new URL(basePrefix);
  const cleanPath = prefixUrl.pathname.replace(/\/+$/, '');

  if (!cleanPath) {
    return [
      {
        modelsUrl: `${basePrefix}/v1/models`,
        chatCompletionsUrl: explicitChatUrl || `${basePrefix}/v1/chat/completions`,
      },
      {
        modelsUrl: `${basePrefix}/models`,
        chatCompletionsUrl: explicitChatUrl || `${basePrefix}/chat/completions`,
      },
    ];
  }

  const candidates: CandidateProbe[] = [
    {
      modelsUrl: `${basePrefix}/models`,
      chatCompletionsUrl: explicitChatUrl || `${basePrefix}/chat/completions`,
    },
  ];

  if (!/\/v\d+(?:beta\d*)?$/i.test(cleanPath)) {
    candidates.push({
      modelsUrl: `${basePrefix}/v1/models`,
      chatCompletionsUrl: explicitChatUrl || `${basePrefix}/v1/chat/completions`,
    });
  }

  return candidates;
}

function fetchJson(
  urlStr: string,
  apiKey: string,
  timeoutMs = 15_000,
  redirectsLeft = 3,
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const client = url.protocol === 'https:' ? https : http;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'free-antigravity-cli',
    };
    if (apiKey && apiKey !== 'none') {
      headers['Authorization'] = `Bearer ${apiKey}`;
    }

    const req = client.request(url, { method: 'GET', headers }, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 307, 308].includes(status) && res.headers.location && redirectsLeft > 0) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        fetchJson(nextUrl, apiKey, timeoutMs, redirectsLeft - 1).then(resolve, reject);
        return;
      }

      let body = '';
      res.setEncoding('utf-8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => resolve({ statusCode: status, body }));
      res.on('error', reject);
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Timeout setelah ${Math.round(timeoutMs / 1000)} detik saat menghubungi ${urlStr}`));
    });
    req.on('error', reject);
    req.end();
  });
}

function extractErrorDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    const err = parsed.error;
    if (typeof err === 'string') return err;
    if (err && typeof err === 'object' && typeof (err as Record<string, unknown>).message === 'string') {
      return (err as Record<string, unknown>).message as string;
    }
    if (typeof parsed.message === 'string') return parsed.message;
  } catch {
    // Fall back to raw snippet below
  }
  return body.trim().slice(0, 160);
}

export function parseModelsPayload(payload: unknown): DiscoveredModel[] {
  let rawItems: unknown[] = [];
  if (Array.isArray(payload)) {
    rawItems = payload;
  } else if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    if (Array.isArray(obj.data)) rawItems = obj.data;
    else if (Array.isArray(obj.models)) rawItems = obj.models;
  }

  const seen = new Set<string>();
  const models: DiscoveredModel[] = [];

  for (const item of rawItems) {
    if (typeof item === 'string' && item.trim()) {
      const id = item.trim();
      if (!seen.has(id)) {
        seen.add(id);
        models.push({ id, displayName: id });
      }
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    let id = '';
    if (typeof rec.id === 'string' && rec.id.trim()) {
      id = rec.id.trim();
    } else if (typeof rec.name === 'string' && rec.name.trim()) {
      id = rec.name.trim().replace(/^models\//, '');
    }
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const labelCandidate =
      (typeof rec.display_name === 'string' && rec.display_name.trim()) ||
      (typeof rec.displayName === 'string' && rec.displayName.trim()) ||
      (typeof rec.id === 'string' && typeof rec.name === 'string' && rec.name.trim()) ||
      id;

    models.push({ id, displayName: labelCandidate });
  }

  return models;
}

export async function discoverEndpointModels(
  rawBaseUrl: string,
  apiKey: string,
  timeoutMs = 15_000,
): Promise<EndpointDiscoveryResult> {
  const candidates = buildProbeCandidates(rawBaseUrl);
  let lastError = 'Endpoint tidak mengembalikan daftar model';

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const { statusCode, body } = await fetchJson(candidate.modelsUrl, apiKey, timeoutMs);

    if (statusCode === 404 && i < candidates.length - 1) {
      lastError = `HTTP 404 pada ${candidate.modelsUrl}`;
      continue;
    }

    if (statusCode < 200 || statusCode >= 300) {
      const detail = extractErrorDetail(body);
      throw new Error(`HTTP ${statusCode} dari ${candidate.modelsUrl}${detail ? `: ${detail}` : ''}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      if (i < candidates.length - 1) {
        lastError = `Respons bukan JSON valid dari ${candidate.modelsUrl}`;
        continue;
      }
      throw new Error(`Respons bukan JSON valid dari ${candidate.modelsUrl}`);
    }

    const models = parseModelsPayload(parsed);
    return {
      models,
      chatCompletionsUrl: candidate.chatCompletionsUrl,
      modelsEndpointUrl: candidate.modelsUrl,
    };
  }

  throw new Error(lastError);
}
