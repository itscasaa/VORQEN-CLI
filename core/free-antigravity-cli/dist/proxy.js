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
exports.generateModelPlaceholderId = generateModelPlaceholderId;
exports.getCustomModelsPath = getCustomModelsPath;
exports.toSlug = toSlug;
exports.loadCustomModels = loadCustomModels;
exports.startProxy = startProxy;
exports.stopProxy = stopProxy;
exports.getProxyPort = getProxyPort;
/**
 * Free Antigravity CLI - Local Proxy Server.
 * Routes requests to Google, OpenAI, Anthropic, Ollama, and custom providers.
 * Intercepts model lists to inject user-defined custom models.
 */
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const net = __importStar(require("net"));
const dns = __importStar(require("dns"));
const logger_1 = require("./logger");
// Node 20+/24 defaults Happy Eyeballs per-address timeout to 250ms, causing spurious
// AggregateError [ETIMEDOUT] on multi-IP hosts (e.g. googleapis.com) whenever latency > 250ms.
if (typeof dns.setDefaultResultOrder === 'function') {
    dns.setDefaultResultOrder('ipv4first');
}
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === 'function') {
    net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
}
// --- State ---
let server = null;
let proxyPort = 0;
const shared_1 = require("./proxy/shared");
const modelUtils_1 = require("./proxy/modelUtils");
const registry = __importStar(require("./proxy/registry"));
const anthropic_1 = require("./proxy/translators/anthropic");
const schemaValidator_1 = require("./schemaValidator");
const requestGuard_1 = require("./proxy/requestGuard");
const paths_1 = require("./paths");
const config_1 = require("./config");
const conversationRecall_1 = require("./conversationRecall");
const fastContextOptimizer_1 = require("./fastContextOptimizer");
// --- Model Helpers ---
// agy.exe reserves lower MODEL_PLACEHOLDER_Mxxx enum slots (observed active through M737)
// for built-in Google models. Allocating custom models in M1200..M1599 avoids colliding
// with built-in Google placeholders (which would otherwise cause agy.exe to rewrite the
// outgoing model ID and bypass custom-model routing into proxyToGoogle).
const PLACEHOLDER_MIN = 1200;
const PLACEHOLDER_SPAN = 400; // M1200..M1599 (agy.exe defines through M1650)
/** Placeholder IDs observed in Google's fetchAvailableModels response, avoided during allocation. */
const googleReservedPlaceholderIds = new Set();
function collectGooglePlaceholderIds(target) {
    if (Array.isArray(target)) {
        for (const item of target) {
            if (item && typeof item === 'object') {
                const rec = item;
                for (const field of [rec.model, rec.name]) {
                    if (typeof field === 'string') {
                        const match = field.match(/MODEL_PLACEHOLDER_M\d+/);
                        if (match)
                            googleReservedPlaceholderIds.add(match[0]);
                    }
                }
            }
        }
    }
    else if (target && typeof target === 'object') {
        for (const val of Object.values(target)) {
            if (val && typeof val === 'object') {
                const rec = val;
                if (typeof rec.model === 'string' && /^MODEL_PLACEHOLDER_M\d+$/.test(rec.model)) {
                    googleReservedPlaceholderIds.add(rec.model);
                }
            }
        }
    }
}
function computeBasePlaceholderNum(model) {
    const input = (model.displayName || model.name || 'custom-model').toLowerCase();
    let hash = 5381;
    for (let i = 0; i < input.length; i++) {
        hash = (hash << 5) + hash + input.charCodeAt(i);
        hash = hash >>> 0;
    }
    return PLACEHOLDER_MIN + (Math.abs(hash) % PLACEHOLDER_SPAN);
}
function generateModelPlaceholderId(model) {
    if (model._placeholderId)
        return model._placeholderId;
    return `MODEL_PLACEHOLDER_M${computeBasePlaceholderNum(model)}`;
}
function getCustomModelsPath() {
    return (0, paths_1.getModelsPath)();
}
function toSlug(model) {
    return ('custom-' +
        (model.externalModelName || model.name)
            .replace(/^models\//, '')
            .replace(/[^a-zA-Z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .toLowerCase());
}
// --- Model Loading ---
/** Models already reported as unreadable; the models are loaded on every request. */
const reportedUnreadable = new Set();
function loadCustomModels() {
    // Storage, key decryption and upgrades of older key formats live in config.ts.
    const validModels = [];
    const usedPlaceholderIds = new Set(googleReservedPlaceholderIds);
    (0, config_1.loadModels)().forEach((model, index) => {
        if (model.encrypted) {
            // Never send a placeholder to a provider in place of a key that could not be read.
            if (!reportedUnreadable.has(model.name)) {
                reportedUnreadable.add(model.name);
                logger_1.log.warn(`[Proxy] Skipping "${model.displayName || model.name}": its saved API key cannot be read. Add the model again with "antigravity custom-models add".`);
            }
            return;
        }
        const validation = (0, schemaValidator_1.validateCustomModel)(model);
        if (validation.valid) {
            const custom = { ...model };
            const baseNum = computeBasePlaceholderNum(custom);
            let assigned = `MODEL_PLACEHOLDER_M${baseNum}`;
            if (usedPlaceholderIds.has(assigned)) {
                for (let offset = 1; offset < PLACEHOLDER_SPAN; offset++) {
                    const candidateNum = PLACEHOLDER_MIN + ((baseNum - PLACEHOLDER_MIN + offset) % PLACEHOLDER_SPAN);
                    const candidateId = `MODEL_PLACEHOLDER_M${candidateNum}`;
                    if (!usedPlaceholderIds.has(candidateId)) {
                        assigned = candidateId;
                        break;
                    }
                }
            }
            usedPlaceholderIds.add(assigned);
            custom._placeholderId = assigned;
            validModels.push(custom);
        }
        else
            logger_1.log.warn(`[Proxy] Skipping invalid model at index ${index}: ${validation.error}`);
    });
    return validModels;
}
function buildCustomModelsOnlyPayload() {
    const customModels = loadCustomModels();
    const mappedCustom = {};
    const slugs = [];
    customModels.forEach((m) => {
        const slug = toSlug(m);
        const cap = (0, modelUtils_1.detectModelCapabilities)(m, true);
        slugs.push(slug);
        mappedCustom[slug] = {
            displayName: m.displayName,
            supportsImages: cap.supportsImages,
            supportsThinking: cap.isThinking,
            recommended: true,
            maxTokens: cap.maxTokens,
            maxOutputTokens: cap.maxOutputTokens,
            tokenizerType: 'LLAMA_WITH_SPECIAL',
            model: generateModelPlaceholderId(m),
            apiProvider: 'API_PROVIDER_GOOGLE_GEMINI',
            modelProvider: 'MODEL_PROVIDER_GOOGLE',
        };
    });
    const agentModelSorts = slugs.length > 0 ? [{ groups: [{ modelIds: slugs }] }] : [];
    return { models: mappedCustom, agentModelSorts };
}
function isNonEssentialGoogleTelemetry(urlStr) {
    if (!urlStr)
        return false;
    return (urlStr.includes(':recordTrajectoryAnalytics') ||
        urlStr.includes(':writeTrajectoryAcls'));
}
// --- Google Proxy ---
function proxyToGoogle(req, res, reqBody) {
    const targetUrl = 'https://daily-cloudcode-pa.googleapis.com';
    const parsedUrl = new URL(req.url, targetUrl);
    const headers = { ...req.headers };
    headers['host'] = 'daily-cloudcode-pa.googleapis.com';
    delete headers['connection'];
    delete headers['keep-alive'];
    const options = { method: req.method, headers: headers };
    const proxyReq = https.request(parsedUrl, options, (proxyRes) => {
        proxyReq.setTimeout(300000, () => {
            proxyReq.destroy();
            if (!res.headersSent && !res.writableEnded && !res.destroyed) {
                res.writeHead(504, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { message: 'Google API request timed out' } }));
            }
        });
        if (!res.headersSent && !res.writableEnded && !res.destroyed) {
            res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
            proxyRes.pipe(res);
        }
    });
    proxyReq.on('error', (err) => {
        logger_1.log.error('[Proxy] Google Forwarding Error:', err.code || err.message);
        if (!res.headersSent && !res.writableEnded && !res.destroyed) {
            if (isNonEssentialGoogleTelemetry(req.url)) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end('{}');
                return;
            }
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'Proxy forwarding failed: ' + (err.code || err.message) } }));
        }
    });
    if (reqBody)
        proxyReq.write(reqBody);
    proxyReq.end();
}
// --- Custom Model Request Handler ---
function handleCustomModelRequest(res, model, geminiBody, isStream, retryCount = 0) {
    if (res.writableEnded || res.destroyed)
        return;
    const MAX_RETRIES = Math.min(Math.max(model.maxRetries ?? 3, 0), 5);
    const REQUEST_TIMEOUT_MS = model.timeout || 300000;
    const FIRST_TOKEN_TIMEOUT_MS = model.firstTokenTimeout || 180000;
    let settled = false;
    let clientClosed = false;
    let receivedMeaningfulChunk = false;
    let firstTokenTimer = null;
    const clearFirstTokenTimer = () => {
        if (firstTokenTimer) {
            clearTimeout(firstTokenTimer);
            firstTokenTimer = null;
        }
    };
    const canSendHeaders = () => !clientClosed && !res.headersSent && !res.writableEnded && !res.destroyed;
    const canWriteStream = () => !clientClosed && !res.writableEnded && !res.destroyed;
    const finishSseCleanly = () => {
        if (!canWriteStream())
            return;
        if (res.headersSent) {
            const finalChunk = {
                response: { candidates: [{ content: { parts: [], role: 'model' }, finishReason: 'STOP', index: 0 }] },
                traceId: '',
                metadata: {},
            };
            try {
                res.write(`data: ${JSON.stringify(finalChunk)}\n\n`);
            }
            catch {
                // Ignore socket write race on teardown
            }
        }
        try {
            res.end();
        }
        catch {
            // Ignore end race on teardown
        }
    };
    const provider = model.provider === 'custom' || model.provider === 'openrouter' ? 'openai' : model.provider;
    const recalledBody = retryCount === 0 ? (0, conversationRecall_1.injectConversationRecallIfNeeded)(geminiBody) : geminiBody;
    const optimizedBody = retryCount === 0 ? (0, fastContextOptimizer_1.optimizeGeminiRequestForSpeed)(recalledBody) : recalledBody;
    const payload = registry.translateRequest(provider, optimizedBody, model.externalModelName);
    const headers = registry.getProviderHeaders(provider, model.apiKey);
    if (isStream && registry.supportsStreaming(provider)) {
        payload.stream = true;
    }
    if (provider === 'anthropic') {
        (0, anthropic_1.applyAnthropicPromptCaching)(payload);
    }
    let finalUrlStr = model.apiUrl;
    if (provider === 'google' || provider === 'ollama') {
        const t = registry.getTranslator(provider);
        finalUrlStr = registry.getProviderUrl(finalUrlStr, model.externalModelName, isStream, t);
    }
    else if (provider === 'openai' || model.provider === 'custom' || model.provider === 'openrouter') {
        const urlLower = finalUrlStr.toLowerCase();
        if (!urlLower.includes('/chat/completions') && !urlLower.includes('/completions')) {
            const cleanBase = finalUrlStr.replace(/\/+$/, '');
            const parsedBase = new URL(cleanBase);
            if (!parsedBase.pathname || parsedBase.pathname === '/') {
                finalUrlStr = `${cleanBase}/v1/chat/completions`;
            }
            else {
                finalUrlStr = `${cleanBase}/chat/completions`;
            }
        }
    }
    const url = new URL(finalUrlStr);
    const client = url.protocol === 'https:' ? https : http;
    const options = { method: 'POST', headers: headers };
    if (model.allowUnauthorized) {
        options.rejectUnauthorized = false;
        logger_1.log.warn(`[Proxy] SSL verification DISABLED for ${model.name}`);
    }
    logger_1.log.info(`[Proxy] Routing ${model.name} → ${model.provider} (${isStream ? 'stream' : 'non-stream'})${retryCount > 0 ? ` retry ${retryCount}` : ''}`);
    const request = client.request(url, options, (apiRes) => {
        apiRes.on('error', (err) => {
            if (settled || clientClosed) {
                cleanupAttempt();
                return;
            }
            logger_1.log.error(`[Proxy] Upstream error for ${model.name}:`, err.message);
            if (canSendHeaders()) {
                settled = true;
                cleanupAttempt();
                if (retryCount < MAX_RETRIES) {
                    setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 1000 * (retryCount + 1));
                    return;
                }
                res.writeHead(502, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: { message: 'Upstream error: ' + err.message } }));
                return;
            }
            settled = true;
            cleanupAttempt();
            if (isStream)
                finishSseCleanly();
            else if (canWriteStream())
                res.end();
        });
        if (isStream) {
            if (apiRes.statusCode >= 400) {
                let errorBody = '';
                apiRes.on('data', (chunk) => (errorBody += chunk.toString()));
                apiRes.on('end', () => {
                    if (settled || clientClosed) {
                        cleanupAttempt();
                        return;
                    }
                    settled = true;
                    cleanupAttempt();
                    logger_1.log.error(`[Proxy] Stream API error (${apiRes.statusCode}): ${errorBody.substring(0, 200)}`);
                    if (canSendHeaders() && retryCount < MAX_RETRIES && (apiRes.statusCode >= 500 || apiRes.statusCode === 429)) {
                        setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 1000 * (retryCount + 1));
                        return;
                    }
                    if (canSendHeaders()) {
                        res.writeHead(apiRes.statusCode, { 'Content-Type': 'application/json' });
                        res.end(errorBody);
                    }
                });
                return;
            }
            const ensureStreamStarted = () => {
                if (canSendHeaders()) {
                    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
                }
            };
            let buffer = '';
            // Per-request stream key so overlapping streams don't share one tool-call context.
            const streamKey = `stream_${Date.now()}_${Math.random().toString(36).slice(2)}`;
            const tagChunk = (parsed) => {
                if (parsed && typeof parsed === 'object') {
                    if (typeof parsed.type === 'string') {
                        parsed.message = { ...(parsed.message || {}), id: streamKey };
                    }
                    else {
                        parsed.id = streamKey;
                    }
                }
                return parsed;
            };
            apiRes.on('data', (chunk) => {
                if (settled || clientClosed)
                    return;
                buffer += chunk.toString('utf-8');
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';
                for (const line of lines) {
                    const trimmed = line.trim();
                    if (!trimmed || !trimmed.startsWith('data: '))
                        continue;
                    const dataStr = trimmed.substring(6).trim();
                    if (dataStr === '[DONE]')
                        continue;
                    try {
                        const parsed = tagChunk(JSON.parse(dataStr));
                        const mapped = registry.translateStreamChunk(provider, parsed, model.name);
                        if (mapped && canWriteStream()) {
                            if (!receivedMeaningfulChunk) {
                                receivedMeaningfulChunk = true;
                                clearFirstTokenTimer();
                            }
                            request.setTimeout(REQUEST_TIMEOUT_MS);
                            ensureStreamStarted();
                            res.write(`data: ${JSON.stringify({ response: { candidates: [mapped] }, traceId: '', metadata: {} })}\n\n`);
                        }
                    }
                    catch {
                        if (process.env.ANTIGRAVITY_DEBUG === 'true') {
                            logger_1.log.debug('[Proxy] Streaming chunk parse failed (partial chunk - safe to ignore)');
                        }
                    }
                }
            });
            apiRes.on('end', () => {
                if (settled || clientClosed) {
                    cleanupAttempt();
                    return;
                }
                settled = true;
                cleanupAttempt();
                if (buffer.trim().startsWith('data: ')) {
                    const dataStr = buffer.trim().substring(6).trim();
                    if (dataStr !== '[DONE]') {
                        try {
                            const parsed = tagChunk(JSON.parse(dataStr));
                            const mapped = registry.translateStreamChunk(provider, parsed, model.name);
                            if (mapped && canWriteStream()) {
                                ensureStreamStarted();
                                res.write(`data: ${JSON.stringify({ response: { candidates: [mapped] }, traceId: '', metadata: {} })}\n\n`);
                            }
                        }
                        catch {
                            if (process.env.ANTIGRAVITY_DEBUG === 'true') {
                                logger_1.log.debug('[Proxy] Final buffer chunk parse failed (safe to ignore)');
                            }
                        }
                    }
                }
                if (canWriteStream()) {
                    ensureStreamStarted();
                    finishSseCleanly();
                }
            });
        }
        else {
            let body = '';
            apiRes.on('data', (chunk) => {
                request.setTimeout(REQUEST_TIMEOUT_MS);
                body += chunk;
            });
            apiRes.on('end', () => {
                if (settled || clientClosed) {
                    cleanupAttempt();
                    return;
                }
                settled = true;
                cleanupAttempt();
                if (apiRes.statusCode >= 500 && canSendHeaders() && retryCount < MAX_RETRIES) {
                    setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 1000 * Math.pow(2, retryCount));
                    return;
                }
                if (apiRes.statusCode === 429 && canSendHeaders() && retryCount < MAX_RETRIES) {
                    setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 2000 * Math.pow(2, retryCount));
                    return;
                }
                if (apiRes.statusCode >= 400) {
                    if (canSendHeaders()) {
                        res.writeHead(apiRes.statusCode, { 'Content-Type': 'application/json' });
                        res.end(body);
                    }
                    return;
                }
                try {
                    const parsed = JSON.parse(body);
                    const reasoning = parsed.choices?.[0]?.message?.reasoning_content;
                    if (reasoning) {
                        shared_1.modelReasoningContent.set(model.name, reasoning);
                        (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.reasoning, model.name);
                    }
                    const providerForResponse = model.provider === 'custom' || model.provider === 'openrouter' ? 'openai' : model.provider;
                    const mapped = registry.translateResponse(providerForResponse, parsed, model.name);
                    if (canSendHeaders()) {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ response: mapped, traceId: '', metadata: {} }));
                    }
                }
                catch {
                    if (canSendHeaders() && retryCount < MAX_RETRIES) {
                        setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 1000 * (retryCount + 1));
                        return;
                    }
                    if (canSendHeaders()) {
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ error: { message: 'Failed to translate response' } }));
                    }
                }
            });
        }
    });
    const onClientClose = () => {
        if (!res.writableEnded) {
            clientClosed = true;
            settled = true;
            request.destroy();
        }
    };
    res.once('close', onClientClose);
    const cleanupAttempt = () => {
        clearFirstTokenTimer();
        res.removeListener('close', onClientClose);
    };
    if (isStream) {
        firstTokenTimer = setTimeout(() => {
            if (settled || clientClosed || receivedMeaningfulChunk)
                return;
            if (canSendHeaders() && retryCount < MAX_RETRIES) {
                settled = true;
                cleanupAttempt();
                logger_1.log.info(`[Proxy] No token within ${FIRST_TOKEN_TIMEOUT_MS}ms (keepalive stall) for ${model.name}, retrying...`);
                request.destroy();
                setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 300);
            }
        }, FIRST_TOKEN_TIMEOUT_MS);
        if (typeof firstTokenTimer.unref === 'function')
            firstTokenTimer.unref();
    }
    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
        if (settled || clientClosed) {
            cleanupAttempt();
            return;
        }
        settled = true;
        cleanupAttempt();
        request.destroy();
        if (canSendHeaders()) {
            if (retryCount < MAX_RETRIES) {
                setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 1000 * (retryCount + 1));
                return;
            }
            res.writeHead(504, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: `Request timeout after ${REQUEST_TIMEOUT_MS / 1000}s` } }));
            return;
        }
        if (isStream)
            finishSseCleanly();
        else if (canWriteStream())
            res.end();
    });
    request.on('error', (err) => {
        if (settled || clientClosed) {
            cleanupAttempt();
            return;
        }
        settled = true;
        cleanupAttempt();
        logger_1.log.error('[Proxy] Custom Model Request Error:', err);
        if (canSendHeaders()) {
            if (retryCount < MAX_RETRIES) {
                setTimeout(() => handleCustomModelRequest(res, model, optimizedBody, isStream, retryCount + 1), 1000 * (retryCount + 1));
                return;
            }
            res.writeHead(502, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { message: 'Custom model request failed: ' + err.message } }));
            return;
        }
        if (isStream)
            finishSseCleanly();
        else if (canWriteStream())
            res.end();
    });
    request.write(JSON.stringify(payload));
    request.end();
}
// --- Main Request Handler ---
function handleRequest(req, res) {
    // Only the local agy CLI is served; no CORS headers are sent, so browsers get nothing.
    if (!(0, requestGuard_1.isLocalClientRequest)(req)) {
        const shown = (value) => (value === undefined ? 'none' : JSON.stringify(value.slice(0, 100)));
        logger_1.log.info(`[Proxy] Refused ${req.method} request: Host ${shown(req.headers.host)}, Origin ${shown(req.headers.origin)}`);
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'This proxy only serves the local agy CLI.' } }));
        return;
    }
    // Strip binary patch padding
    req.url = (req.url || '/').replace(/\/v1internal\/x+/, '');
    // The upstream hosts are fixed; the request target must not be able to replace them.
    if (!(0, requestGuard_1.isSafeRequestTarget)(req.url)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Invalid request target' } }));
        return;
    }
    // Health check
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/healthz')) {
        const memUsage = process.memoryUsage();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', uptime: process.uptime(), port: proxyPort, memory: { rssMB: Math.round(memUsage.rss / 1024 / 1024), heapUsedMB: Math.round(memUsage.heapUsed / 1024 / 1024) }, timestamp: new Date().toISOString() }));
        return;
    }
    const MAX_BODY_SIZE = 10 * 1024 * 1024;
    let bodyLength = 0;
    let bodyRejected = false;
    const bodyChunks = [];
    req.on('data', (chunk) => {
        bodyLength += chunk.length;
        if (bodyLength > MAX_BODY_SIZE) {
            if (!bodyRejected) {
                bodyRejected = true;
                req.destroy();
                res.writeHead(413);
                res.end(JSON.stringify({ error: 'Request body too large' }));
            }
            return;
        }
        bodyChunks.push(chunk);
    });
    req.on('end', () => {
        if (bodyRejected)
            return;
        const fullBody = Buffer.concat(bodyChunks);
        logger_1.log.info(`[Proxy] ${req.method} ${(0, logger_1.describeTarget)(req.url)}`);
        logger_1.log.info(`[Proxy] Headers: ${(0, logger_1.describeHeaders)(req.headers)}`);
        // 1. Intercept fetchAvailableModels - inject custom models
        if (req.url.includes('/v1internal:fetchAvailableModels')) {
            logger_1.log.info('[Proxy] Intercepting fetchAvailableModels');
            const targetUrl = 'https://daily-cloudcode-pa.googleapis.com';
            const fwdHeaders = { ...req.headers };
            fwdHeaders['host'] = 'daily-cloudcode-pa.googleapis.com';
            delete fwdHeaders['connection'];
            delete fwdHeaders['keep-alive'];
            delete fwdHeaders['accept-encoding'];
            const googleReq = https.request(new URL(req.url, targetUrl), { method: req.method, headers: fwdHeaders }, (googleRes) => {
                googleReq.setTimeout(15000, () => {
                    googleReq.destroy();
                    if (!res.headersSent && !res.writableEnded) {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify(buildCustomModelsOnlyPayload()));
                    }
                });
                let googleBody = '';
                googleRes.on('data', (chunk) => (googleBody += chunk));
                googleRes.on('end', () => {
                    try {
                        const googleJson = JSON.parse(googleBody);
                        collectGooglePlaceholderIds(googleJson.models);
                        collectGooglePlaceholderIds(googleJson.availableModels);
                        collectGooglePlaceholderIds(googleJson.available_models);
                        const customModels = loadCustomModels();
                        const mergeModels = (target) => {
                            if (Array.isArray(target)) {
                                const mapped = customModels.map((m) => {
                                    const cap = (0, modelUtils_1.detectModelCapabilities)(m, true);
                                    return { name: 'models/' + generateModelPlaceholderId(m), version: '1.0', displayName: m.displayName, description: m.description, inputTokenLimit: cap.maxTokens, outputTokenLimit: cap.maxOutputTokens, supportedGenerationMethods: ['generateContent', 'countTokens'], temperature: cap.isThinking ? undefined : 0.7, topP: cap.isThinking ? undefined : 0.9, topK: cap.isThinking ? undefined : 40 };
                                });
                                return [...mapped, ...target];
                            }
                            else if (target && typeof target === 'object') {
                                const result = { ...target };
                                customModels.forEach((m) => {
                                    const slug = toSlug(m);
                                    const cap = (0, modelUtils_1.detectModelCapabilities)(m, true);
                                    result[slug] = { displayName: m.displayName, supportsImages: cap.supportsImages, supportsThinking: cap.isThinking, recommended: true, maxTokens: cap.maxTokens, maxOutputTokens: cap.maxOutputTokens, tokenizerType: 'LLAMA_WITH_SPECIAL', model: generateModelPlaceholderId(m), apiProvider: 'API_PROVIDER_GOOGLE_GEMINI', modelProvider: 'MODEL_PROVIDER_GOOGLE' };
                                    m._slug = slug;
                                });
                                return result;
                            }
                            return target;
                        };
                        let merged = false;
                        if (googleJson.models) {
                            googleJson.models = mergeModels(googleJson.models);
                            merged = true;
                        }
                        if (googleJson.availableModels) {
                            googleJson.availableModels = mergeModels(googleJson.availableModels);
                            merged = true;
                        }
                        if (googleJson.available_models) {
                            googleJson.available_models = mergeModels(googleJson.available_models);
                            merged = true;
                        }
                        if (!merged) {
                            const modelsMap = {};
                            customModels.forEach((m) => { const slug = toSlug(m); modelsMap[slug] = { displayName: m.displayName, recommended: true, maxTokens: 1048576, maxOutputTokens: 4096, tokenizerType: 'LLAMA_WITH_SPECIAL', model: generateModelPlaceholderId(m), apiProvider: 'API_PROVIDER_GOOGLE_GEMINI', modelProvider: 'MODEL_PROVIDER_GOOGLE' }; m._slug = slug; });
                            googleJson.models = modelsMap;
                        }
                        // Inject custom model slugs into agentModelSorts so they appear in the model selector
                        const customSlugs = customModels.map((m) => m._slug).filter(Boolean);
                        if (customSlugs.length > 0) {
                            if (!googleJson.agentModelSorts || !Array.isArray(googleJson.agentModelSorts)) {
                                googleJson.agentModelSorts = [{ groups: [{ modelIds: customSlugs }] }];
                            }
                            else {
                                googleJson.agentModelSorts.forEach((sort) => {
                                    if (sort.groups && Array.isArray(sort.groups)) {
                                        sort.groups.forEach((group) => {
                                            if (group.modelIds && Array.isArray(group.modelIds)) {
                                                customSlugs.forEach((slug) => {
                                                    if (!group.modelIds.includes(slug)) {
                                                        group.modelIds.push(slug);
                                                    }
                                                });
                                            }
                                        });
                                    }
                                });
                            }
                        }
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify(googleJson));
                    }
                    catch (err) {
                        // Google may return binary/protobuf on auth errors. Log cleanly.
                        if (googleRes.statusCode && googleRes.statusCode >= 400) {
                            logger_1.log.info(`[Proxy] fetchAvailableModels: Google returned ${googleRes.statusCode}, using custom models only`);
                        }
                        else {
                            logger_1.log.info('[Proxy] fetchAvailableModels: response parse failed, using custom models only');
                        }
                        if (!res.headersSent && !res.writableEnded) {
                            res.writeHead(200, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify(buildCustomModelsOnlyPayload()));
                        }
                    }
                });
            });
            googleReq.on('error', (err) => {
                logger_1.log.error('[Proxy] fetchAvailableModels forward error:', err.code || err.message);
                if (!res.headersSent && !res.writableEnded) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify(buildCustomModelsOnlyPayload()));
                }
            });
            if (fullBody.length > 0)
                googleReq.write(fullBody);
            googleReq.end();
            return;
        }
        // 2. Intercept standard model list
        if (req.method === 'GET' && (req.url.endsWith('/models') || req.url.includes('/models?'))) {
            logger_1.log.info('[Proxy] Intercepting models list');
            const targetUrl = 'https://generativelanguage.googleapis.com';
            const mdlHeaders = { ...req.headers };
            mdlHeaders['host'] = 'generativelanguage.googleapis.com';
            delete mdlHeaders['connection'];
            const googleReq = https.request(new URL(req.url, targetUrl), { method: 'GET', headers: mdlHeaders }, (googleRes) => {
                let body = '';
                googleRes.on('data', (chunk) => (body += chunk));
                googleRes.on('end', () => {
                    try {
                        const googleJson = JSON.parse(body);
                        const customModels = loadCustomModels();
                        const mappedCustom = customModels.map((m) => ({ name: 'models/' + generateModelPlaceholderId(m), version: '1.0', displayName: m.displayName, description: m.description, inputTokenLimit: 1048576, outputTokenLimit: 4096, supportedGenerationMethods: ['generateContent', 'countTokens'], temperature: 0.7, topP: 0.9, topK: 40 }));
                        googleJson.models = [...mappedCustom, ...(googleJson.models || [])];
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify(googleJson));
                    }
                    catch {
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(body);
                    }
                });
            });
            googleReq.on('error', () => { res.writeHead(502); res.end(); });
            googleReq.end();
            return;
        }
        // 3. Intercept generateContent / streamGenerateContent for custom models
        const isCloudCodeStream = req.url.includes('/v1internal:streamGenerateContent') || req.url.includes('/v1internal:generateContent');
        if (req.method === 'POST' && isCloudCodeStream) {
            try {
                const reqJson = JSON.parse(fullBody.toString('utf-8'));
                const modelName = reqJson.model;
                if (modelName) {
                    const customModels = loadCustomModels();
                    const matched = customModels.find((m) => {
                        const enumName = generateModelPlaceholderId(m);
                        return m.name === modelName || toSlug(m) === modelName || m.displayName === modelName || enumName === modelName || enumName === (reqJson.modelId || reqJson.model_id);
                    });
                    if (matched) {
                        logger_1.log.info(`[Proxy] Custom model match: ${modelName} → ${matched.displayName}`);
                        const isStream = req.url.includes('streamGenerateContent') || req.url.includes('alt=sse');
                        handleCustomModelRequest(res, matched, (reqJson.request || reqJson), isStream);
                        return;
                    }
                }
            }
            catch (err) {
                logger_1.log.error('[Proxy] Parse error:', err);
            }
        }
        // 4. Intercept standard Gemini generateContent for custom models
        const generateMatch = req.url.match(/\/(?:v1|v1beta)\/(models\/[^:]+):generateContent/);
        const streamMatch = req.url.match(/\/(?:v1|v1beta)\/(models\/[^:]+):streamGenerateContent/);
        if (req.method === 'POST' && (generateMatch || streamMatch)) {
            const matchedModelName = generateMatch ? generateMatch[1] : streamMatch[1];
            const customModels = loadCustomModels();
            const matched = customModels.find((m) => {
                const enumName = generateModelPlaceholderId(m);
                return m.name === matchedModelName || toSlug(m) === matchedModelName || m.displayName === matchedModelName || enumName === matchedModelName || 'models/' + enumName === matchedModelName;
            });
            if (matched) {
                try {
                    handleCustomModelRequest(res, matched, JSON.parse(fullBody.toString('utf-8')), !!streamMatch);
                    return;
                }
                catch {
                    res.writeHead(400);
                    res.end(JSON.stringify({ error: 'Invalid JSON' }));
                    return;
                }
            }
        }
        // 5. Fallback: transparent proxy to Google
        proxyToGoogle(req, res, fullBody);
    });
}
// --- Server Start/Stop ---
function startProxy(port = 50998) {
    return new Promise((resolve, reject) => {
        server = http.createServer(handleRequest);
        server.listen(port, '127.0.0.1', () => {
            proxyPort = server.address().port;
            (0, shared_1.startCleanupInterval)();
            logger_1.log.info(`[Proxy] Listening on http://127.0.0.1:${proxyPort}`);
            resolve(proxyPort);
        });
        server.on('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                logger_1.log.warn(`[Proxy] Port ${port} in use, falling back to dynamic port...`);
                console.warn(`[Warn] Port ${port} is busy, using dynamic port. Custom models may not appear in agy.`);
                console.warn(`[Warn] Close other instances or run: taskkill //F //IM agy.exe`);
                server.close();
                server.listen(0, '127.0.0.1', () => {
                    proxyPort = server.address().port;
                    (0, shared_1.startCleanupInterval)();
                    logger_1.log.info(`[Proxy] Listening on http://127.0.0.1:${proxyPort}`);
                    resolve(proxyPort);
                });
            }
            else {
                reject(err);
            }
        });
    });
}
function stopProxy() {
    return new Promise((resolve) => {
        if (server) {
            server.close(() => { server = null; resolve(); });
        }
        else {
            resolve();
        }
    });
}
function getProxyPort() { return proxyPort; }
//# sourceMappingURL=proxy.js.map