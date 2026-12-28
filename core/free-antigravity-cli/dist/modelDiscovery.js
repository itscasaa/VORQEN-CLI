"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeCustomChatUrl = normalizeCustomChatUrl;
exports.parseModelsPayload = parseModelsPayload;
exports.discoverEndpointModels = discoverEndpointModels;
const http = __importStar(require("http"));
const https = __importStar(require("https"));
function normalizeCustomChatUrl(rawUrl) {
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
function buildProbeCandidates(rawBaseUrl) {
    const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Base URL harus menggunakan protokol http:// atau https://');
    }
    let basePrefix = trimmed;
    let explicitChatUrl;
    if (/\/chat\/completions$/i.test(basePrefix)) {
        explicitChatUrl = basePrefix;
        basePrefix = basePrefix.replace(/\/chat\/completions$/i, '');
    }
    else if (/\/completions$/i.test(basePrefix)) {
        explicitChatUrl = basePrefix;
        basePrefix = basePrefix.replace(/\/completions$/i, '');
    }
    else if (/\/messages$/i.test(basePrefix)) {
        basePrefix = basePrefix.replace(/\/messages$/i, '');
    }
    else if (/\/models$/i.test(basePrefix)) {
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
    const candidates = [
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
function fetchJson(urlStr, apiKey, timeoutMs = 15000, redirectsLeft = 3) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlStr);
        const client = url.protocol === 'https:' ? https : http;
        const headers = {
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
function extractErrorDetail(body) {
    try {
        const parsed = JSON.parse(body);
        const err = parsed.error;
        if (typeof err === 'string')
            return err;
        if (err && typeof err === 'object' && typeof err.message === 'string') {
            return err.message;
        }
        if (typeof parsed.message === 'string')
            return parsed.message;
    }
    catch {
        // Fall back to raw snippet below
    }
    return body.trim().slice(0, 160);
}
function parseModelsPayload(payload) {
    let rawItems = [];
    if (Array.isArray(payload)) {
        rawItems = payload;
    }
    else if (payload && typeof payload === 'object') {
        const obj = payload;
        if (Array.isArray(obj.data))
            rawItems = obj.data;
        else if (Array.isArray(obj.models))
            rawItems = obj.models;
    }
    const seen = new Set();
    const models = [];
    for (const item of rawItems) {
        if (typeof item === 'string' && item.trim()) {
            const id = item.trim();
            if (!seen.has(id)) {
                seen.add(id);
                models.push({ id, displayName: id });
            }
            continue;
        }
        if (!item || typeof item !== 'object')
            continue;
        const rec = item;
        let id = '';
        if (typeof rec.id === 'string' && rec.id.trim()) {
            id = rec.id.trim();
        }
        else if (typeof rec.name === 'string' && rec.name.trim()) {
            id = rec.name.trim().replace(/^models\//, '');
        }
        if (!id || seen.has(id))
            continue;
        seen.add(id);
        const labelCandidate = (typeof rec.display_name === 'string' && rec.display_name.trim()) ||
            (typeof rec.displayName === 'string' && rec.displayName.trim()) ||
            (typeof rec.id === 'string' && typeof rec.name === 'string' && rec.name.trim()) ||
            id;
        models.push({ id, displayName: labelCandidate });
    }
    return models;
}
async function discoverEndpointModels(rawBaseUrl, apiKey, timeoutMs = 15000) {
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
        let parsed;
        try {
            parsed = JSON.parse(body);
        }
        catch {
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
//# sourceMappingURL=modelDiscovery.js.map