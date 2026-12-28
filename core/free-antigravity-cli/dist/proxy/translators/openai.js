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
exports.mapGeminiToOpenAI = mapGeminiToOpenAI;
exports.mapOpenAIToGemini = mapOpenAIToGemini;
exports.mapOpenAIChunkToGemini = mapOpenAIChunkToGemini;
exports.mapGeminiToolsToOpenAI = mapGeminiToolsToOpenAI;
/**
 * OpenAI/Ollama provider translator.
 * Handles Gemini ↔ OpenAI/Ollama request/response mapping and streaming chunks.
 */
const path = __importStar(require("path"));
const logger_1 = require("../../logger");
const utils_1 = require("./utils");
const shared_1 = require("../shared");
// ─── REQUEST: Gemini → OpenAI ──────────────────────────────────────────────
function mapGeminiToolsToOpenAI(geminiTools) {
    if (!geminiTools || !Array.isArray(geminiTools))
        return [];
    const openaiTools = [];
    for (const toolGroup of geminiTools) {
        if (toolGroup.functionDeclarations && Array.isArray(toolGroup.functionDeclarations)) {
            for (const func of toolGroup.functionDeclarations) {
                const params = func.parameters
                    ? JSON.parse(JSON.stringify(func.parameters))
                    : { type: 'object', properties: {} };
                if (params.type && typeof params.type === 'string') {
                    params.type = params.type.toLowerCase();
                }
                if (params.properties) {
                    (0, utils_1.fixParamTypes)(params.properties);
                }
                (0, utils_1.fixNumericSchemaKeywords)(params);
                openaiTools.push({
                    type: 'function',
                    function: {
                        name: func.name,
                        description: func.description || '',
                        parameters: params,
                    },
                });
            }
        }
    }
    return openaiTools;
}
function mapGeminiToOpenAI(geminiBody, modelName) {
    const messages = [];
    if (geminiBody.systemInstruction && geminiBody.systemInstruction.parts) {
        const systemText = geminiBody.systemInstruction.parts.map((p) => p.text || '').join('');
        if (systemText) {
            messages.push({ role: 'system', content: systemText });
        }
    }
    if (geminiBody.contents) {
        let syntheticSeq = 0;
        const pendingCallIdsByFunc = new Map();
        for (const item of geminiBody.contents) {
            if (item.parts) {
                const hasFunctionCall = item.parts.some((p) => p.functionCall);
                const hasFunctionResponse = item.parts.some((p) => p.functionResponse);
                if (hasFunctionCall && item.role === 'model') {
                    const toolCalls = [];
                    const regularTextParts = [];
                    const thoughtParts = [];
                    for (const p of item.parts) {
                        if (p.functionCall) {
                            syntheticSeq++;
                            const callId = p.functionCall.id || `call_${p.functionCall.name}_${syntheticSeq}`;
                            let originalName = p.functionCall.name;
                            let originalArgs = p.functionCall.args;
                            const translatedInfo = shared_1.translatedToolCalls.get(callId);
                            if (translatedInfo) {
                                originalName = translatedInfo.originalName;
                                originalArgs = { CommandLine: translatedInfo.cmd, Cwd: translatedInfo.cwd };
                            }
                            const queue = pendingCallIdsByFunc.get(p.functionCall.name) || [];
                            queue.push(callId);
                            pendingCallIdsByFunc.set(p.functionCall.name, queue);
                            toolCalls.push({
                                id: callId,
                                type: 'function',
                                function: {
                                    name: originalName,
                                    arguments: typeof originalArgs === 'string' ? originalArgs : JSON.stringify(originalArgs || {}),
                                },
                            });
                        }
                        else if (p.thought && p.text) {
                            thoughtParts.push(p.text);
                        }
                        else if (p.text) {
                            regularTextParts.push(p.text);
                        }
                    }
                    const assistantContent = regularTextParts.join('');
                    const assistantReasoning = thoughtParts.join('');
                    const assistantMsg = {
                        role: 'assistant',
                        content: assistantContent ? assistantContent : null,
                        tool_calls: toolCalls,
                    };
                    if (assistantReasoning)
                        assistantMsg.reasoning_content = assistantReasoning;
                    messages.push(assistantMsg);
                }
                else if (hasFunctionResponse) {
                    for (const p of item.parts) {
                        if (p.functionResponse) {
                            const funcName = p.functionResponse.name || '';
                            const queue = pendingCallIdsByFunc.get(funcName);
                            const queuedId = queue && queue.length > 0 ? queue.shift() : undefined;
                            const modelTCIds = shared_1.modelToolCallIds.get(modelName) || {};
                            const toolCallId = p.functionResponse.id || queuedId || modelTCIds[funcName] || 'call_' + funcName;
                            const responseData = p.functionResponse.response;
                            let contentStr = '';
                            const translatedInfo = shared_1.translatedToolCalls.get(toolCallId);
                            if (translatedInfo) {
                                contentStr = (0, utils_1.formatTranslatedResponse)(translatedInfo, responseData);
                            }
                            else {
                                contentStr = typeof responseData === 'string' ? responseData : JSON.stringify(responseData || {});
                            }
                            messages.push({ role: 'tool', content: contentStr, tool_call_id: toolCallId });
                        }
                    }
                }
                else {
                    const role = item.role === 'model' ? 'assistant' : item.role || 'user';
                    let content = '';
                    let reasoning_content = '';
                    if (role === 'assistant') {
                        const regularParts = (item.parts || []).filter((p) => !p.thought);
                        const thoughtParts = (item.parts || []).filter((p) => p.thought);
                        content = regularParts.map((p) => p.text || '').join('');
                        reasoning_content = thoughtParts.map((p) => p.text || '').join('');
                    }
                    else {
                        const parts = item.parts || [];
                        const partsContent = [];
                        for (const p of parts) {
                            if (p.text) {
                                partsContent.push(p.text);
                            }
                            else if (p.fileData) {
                                const fd = p.fileData;
                                // Try to read local files directly
                                try {
                                    const url = new URL(fd.fileUri);
                                    if (url.protocol === 'file:') {
                                        const fs = require('fs');
                                        const fileContent = fs.readFileSync(url.pathname.replace(/^\//, '').replace(/\//g, path.sep), 'utf-8');
                                        partsContent.push(`[File content from ${fd.fileUri}]:\n${fileContent}`);
                                    }
                                    else {
                                        partsContent.push(`[File reference: ${fd.fileUri} (${fd.mimeType})]`);
                                    }
                                }
                                catch {
                                    partsContent.push(`[File reference: ${fd.fileUri} (${fd.mimeType})]`);
                                }
                            }
                            else if (p.inlineData) {
                                const id = p.inlineData;
                                if (id.mimeType && id.mimeType.startsWith('image/')) {
                                    partsContent.push(`[Image: data:${id.mimeType};base64,${id.data}]`);
                                }
                                else {
                                    partsContent.push(`[Inline data: ${id.mimeType}, length: ${(id.data || '').length} chars]`);
                                }
                            }
                        }
                        content = partsContent.join('\n');
                    }
                    const msg = { role, content };
                    if (reasoning_content)
                        msg.reasoning_content = reasoning_content;
                    messages.push(msg);
                }
            }
        }
    }
    // Inject reasoning_content into assistant messages missing it
    let lastAssistantIdx = -1;
    for (let i = 0; i < messages.length; i++) {
        if (messages[i].role === 'assistant')
            lastAssistantIdx = i;
    }
    for (let i = 0; i < messages.length; i++) {
        if (messages[i].role === 'assistant' && !messages[i].reasoning_content) {
            const preservedReasoning = shared_1.modelReasoningContent.get(modelName) || '';
            messages[i].reasoning_content = i === lastAssistantIdx && preservedReasoning ? preservedReasoning : '';
        }
    }
    // Models requiring max_completion_tokens instead of max_tokens:
    // - Legacy o-series: o1, o3, o4-mini (any format: o1, o1-mini, openai/o3, etc.)
    // - Legacy gpt-4.1 series: gpt-4.1, 4.1-mini, gpt-4.1-nano (any prefix)
    // - GPT-5.x thinking/pro: gpt-5.4-thinking, gpt-5.5-pro, etc.
    //   (OpenAI unified under GPT-5.x in Feb 2026, deprecated all previous models)
    const lowerName = modelName.toLowerCase();
    const isThinkingModel = /thinking|reasoning/i.test(lowerName);
    const isReasoningModel = /(^|\/|^openai\/)(o1|o3|o4)(-|$|mini|pro)/i.test(lowerName);
    const is41Model = /(^|\/|^openai\/)(gpt-)?4\.1(-|mini|nano)/i.test(lowerName);
    const is5Pro = /(^|\/|^openai\/)(gpt-)?5\.5-pro/i.test(lowerName);
    const is5Thinking = /(^|\/|^openai\/)(gpt-)?5\.4/i.test(lowerName);
    const needsCompletionTokens = isThinkingModel || isReasoningModel || is41Model || is5Pro || is5Thinking;
    const needsNoTemperature = isThinkingModel || isReasoningModel;
    const hasTools = Array.isArray(geminiBody.tools) && geminiBody.tools.length > 0;
    const defaultTemp = hasTools ? 0.25 : 0.7;
    const maxTokens = geminiBody.generationConfig?.maxOutputTokens ?? 4000;
    const payload = {
        model: modelName,
        messages,
        ...(needsNoTemperature ? {} : { temperature: geminiBody.generationConfig?.temperature ?? defaultTemp }),
        ...(needsCompletionTokens ? { max_completion_tokens: maxTokens } : { max_tokens: maxTokens }),
    };
    if (geminiBody.tools && Array.isArray(geminiBody.tools)) {
        const openaiTools = mapGeminiToolsToOpenAI(geminiBody.tools);
        if (openaiTools.length > 0)
            payload.tools = openaiTools;
    }
    return payload;
}
// ─── RESPONSE: OpenAI → Gemini ─────────────────────────────────────────────
const DSML_TAG_PREFIX = '(?:[|｜]\\s*)?DSML\\s*[|｜]\\s*';
const DSML_START_REGEX = /<(?:[|｜]\s*)?DSML\s*[|｜]/;
const DSML_CALLS_OPEN_REGEX = /<(?:[|｜]\s*)?DSML\s*[|｜]\s*(?:tool_)?calls>/;
const DSML_CALLS_CLOSE_REGEX = /<\/(?:[|｜]\s*)?DSML\s*[|｜]\s*(?:tool_)?calls>/;
function parseDSMLToolCalls(text) {
    try {
        const invokeRegex = new RegExp(`<${DSML_TAG_PREFIX}invoke name="([^"]+)">([\\s\\S]*?)<\\/${DSML_TAG_PREFIX}invoke>`, 'g');
        const functionCalls = [];
        let invokeMatch;
        while ((invokeMatch = invokeRegex.exec(text)) !== null) {
            const funcName = invokeMatch[1];
            const paramsBlock = invokeMatch[2];
            const args = {};
            const paramRegex = new RegExp(`<${DSML_TAG_PREFIX}parameter name="([^"]+)"(?: string="([^"]+)")?>([\\s\\S]*?)<\\/${DSML_TAG_PREFIX}parameter>`, 'g');
            let paramMatch;
            while ((paramMatch = paramRegex.exec(paramsBlock)) !== null) {
                const paramName = paramMatch[1];
                let paramValue = paramMatch[3].trim();
                const isString = paramMatch[2] === 'true';
                if (!isString) {
                    try {
                        paramValue = JSON.parse(paramValue);
                    }
                    catch (e) {
                        logger_1.log.debug('[OpenAI] DSML param parse fallback:', e.message); /* keep as string */
                    }
                }
                args[paramName] = paramValue;
            }
            functionCalls.push({ name: funcName, args });
        }
        if (functionCalls.length === 0)
            return null;
        logger_1.log.info(`[Proxy] Detected ${functionCalls.length} DSML tool call(s): ${functionCalls.map((f) => f.name).join(', ')}`);
        let cleanText = text;
        cleanText = cleanText.replace(new RegExp(`<${DSML_TAG_PREFIX}(?:tool_)?calls>[\\s\\S]*?<\\/${DSML_TAG_PREFIX}(?:tool_)?calls>\\*?`, 'g'), '');
        cleanText = cleanText.replace(new RegExp(`<${DSML_TAG_PREFIX}invoke name="[^"]+">[\\s\\S]*?<\\/${DSML_TAG_PREFIX}invoke>\\*?`, 'g'), '');
        cleanText = cleanText.trim();
        return { functionCalls, cleanText };
    }
    catch (e) {
        logger_1.log.error('[Proxy] Failed to parse DSML tool calls:', e);
        return null;
    }
}
function mapOpenAIToGemini(openAiRes, modelName) {
    const choice = openAiRes.choices?.[0];
    if (choice?.message?.tool_calls && choice.message.tool_calls.length > 0) {
        const parts = choice.message.tool_calls.map((tc) => {
            let args;
            try {
                args =
                    typeof tc.function.arguments === 'string'
                        ? JSON.parse(tc.function.arguments)
                        : tc.function.arguments;
            }
            catch (e) {
                logger_1.log.debug('[OpenAI] Tool call args parse fallback:', e.message);
                args = {};
            }
            args = (0, utils_1.normalizeToolArgs)(tc.function.name, args);
            const modelTCIds = shared_1.modelToolCallIds.get(modelName) || {};
            modelTCIds[tc.function.name] = tc.id;
            shared_1.modelToolCallIds.set(modelName, modelTCIds);
            (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.toolCallIds, modelName);
            const translated = (0, utils_1.translateToolCallToNative)(tc.function.name, args);
            if (translated.name !== tc.function.name) {
                translated.args = (0, utils_1.normalizeToolArgs)(translated.name, translated.args);
                shared_1.translatedToolCalls.set(tc.id, {
                    originalName: tc.function.name,
                    translatedName: translated.name,
                    cmd: args.CommandLine || '',
                    cwd: args.Cwd || '',
                });
                (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.translatedCalls, tc.id);
            }
            return { functionCall: { name: translated.name, args: translated.args, id: tc.id } };
        });
        return {
            candidates: [{ content: { parts, role: 'model' }, finishReason: 'TOOL_CALL', index: 0 }],
            usageMetadata: {
                promptTokenCount: openAiRes.usage?.prompt_tokens || 0,
                candidatesTokenCount: openAiRes.usage?.completion_tokens || 0,
                totalTokenCount: openAiRes.usage?.total_tokens || 0,
            },
        };
    }
    const text = choice?.message?.content || '';
    const dsml = parseDSMLToolCalls(text);
    if (dsml && dsml.functionCalls.length > 0) {
        const parts = dsml.functionCalls.map((fc) => {
            const na = (0, utils_1.normalizeToolArgs)(fc.name, fc.args);
            const tr = (0, utils_1.translateToolCallToNative)(fc.name, na);
            return { functionCall: { name: tr.name, args: tr.args } };
        });
        if (dsml.cleanText)
            parts.unshift({ text: dsml.cleanText });
        return {
            candidates: [{ content: { parts, role: 'model' }, finishReason: 'TOOL_CALL', index: 0 }],
            usageMetadata: {
                promptTokenCount: openAiRes.usage?.prompt_tokens || 0,
                candidatesTokenCount: openAiRes.usage?.completion_tokens || 0,
                totalTokenCount: openAiRes.usage?.total_tokens || 0,
            },
        };
    }
    const reasoning = choice?.message?.reasoning_content || choice?.message?.reasoning || '';
    const parts = [];
    if (reasoning)
        parts.push({ text: reasoning, thought: true });
    if (text)
        parts.push({ text });
    const finishReason = choice?.finish_reason === 'stop' ? 'STOP' : 'OTHER';
    return {
        candidates: [{ content: { parts, role: 'model' }, finishReason, index: 0 }],
        usageMetadata: {
            promptTokenCount: openAiRes.usage?.prompt_tokens || 0,
            candidatesTokenCount: openAiRes.usage?.completion_tokens || 0,
            totalTokenCount: openAiRes.usage?.total_tokens || 0,
        },
    };
}
// ─── STREAM CHUNK: OpenAI → Gemini ────────────────────────────────────────
function mapOpenAIChunkToGemini(chunk, modelName) {
    const choice = chunk.choices?.[0];
    if (!choice)
        return null;
    const delta = choice.delta;
    const streamId = chunk.id || 'default_stream';
    if (!shared_1.activeStreamContexts.has(streamId)) {
        shared_1.activeStreamContexts.set(streamId, { accumulatedText: '', accumulatedReasoning: '', toolCalls: {} });
        (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.streamCtx, streamId);
    }
    const context = shared_1.activeStreamContexts.get(streamId);
    if (delta?.tool_calls && Array.isArray(delta.tool_calls)) {
        for (const tc of delta.tool_calls) {
            const idx = tc.index ?? 0;
            if (!context.toolCalls[idx])
                context.toolCalls[idx] = { id: '', name: '', arguments: '' };
            if (tc.id)
                context.toolCalls[idx].id = tc.id;
            if (tc.function?.name) {
                const incomingName = tc.function.name;
                const currentName = context.toolCalls[idx].name;
                if (!currentName) {
                    context.toolCalls[idx].name = incomingName;
                }
                else if (incomingName !== currentName && !currentName.endsWith(incomingName)) {
                    context.toolCalls[idx].name += incomingName;
                }
            }
            if (tc.function?.arguments)
                context.toolCalls[idx].arguments += tc.function.arguments;
        }
    }
    let text = delta?.content || '';
    const reasoning = delta?.reasoning_content || delta?.reasoning || '';
    const finishReason = choice.finish_reason;
    if (reasoning) {
        context.accumulatedReasoning += reasoning;
        if (!finishReason && !text) {
            return { content: { parts: [{ text: reasoning, thought: true }], role: 'model' }, finishReason: 'OTHER', index: 0 };
        }
    }
    if (text)
        context.accumulatedText += text;
    const hasOpenCallsWrapper = DSML_CALLS_OPEN_REGEX.test(context.accumulatedText) && !DSML_CALLS_CLOSE_REGEX.test(context.accumulatedText);
    const dsml = !hasOpenCallsWrapper ? parseDSMLToolCalls(context.accumulatedText) : null;
    if (dsml && dsml.functionCalls.length > 0) {
        const parts = dsml.functionCalls.map((fc) => {
            const na = (0, utils_1.normalizeToolArgs)(fc.name, fc.args);
            const tr = (0, utils_1.translateToolCallToNative)(fc.name, na);
            return { functionCall: { name: tr.name, args: tr.args } };
        });
        if (reasoning)
            parts.unshift({ text: reasoning, thought: true });
        context.accumulatedText = '';
        return { content: { parts, role: 'model' }, finishReason: 'TOOL_CALL', index: 0 };
    }
    if (finishReason === 'stop' || finishReason === 'length') {
        // Check for pending native tool_calls before closing stream
        const pendingToolCalls = Object.values(context.toolCalls).filter((tc) => tc.name && tc.arguments);
        if (pendingToolCalls.length > 0) {
            const parts = pendingToolCalls.map((tc) => {
                let args = {};
                try {
                    args = JSON.parse(tc.arguments);
                }
                catch (_e) {
                    args = {};
                }
                args = (0, utils_1.normalizeToolArgs)(tc.name, args);
                const callId = tc.id || `call_${tc.name}_${Date.now()}`;
                const modelTCIds = shared_1.modelToolCallIds.get(modelName) || {};
                modelTCIds[tc.name] = callId;
                shared_1.modelToolCallIds.set(modelName, modelTCIds);
                (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.toolCallIds, modelName);
                const translated = (0, utils_1.translateToolCallToNative)(tc.name, args);
                if (translated.name !== tc.name) {
                    shared_1.translatedToolCalls.set(callId, {
                        originalName: tc.name,
                        translatedName: translated.name,
                        cmd: args.CommandLine || '',
                        cwd: args.Cwd || '',
                    });
                    (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.translatedCalls, callId);
                }
                return { functionCall: { name: translated.name, args: translated.args, id: callId } };
            });
            if (reasoning)
                parts.unshift({ text: reasoning, thought: true });
            shared_1.activeStreamContexts.delete(streamId);
            return { content: { parts, role: 'model' }, finishReason: 'TOOL_CALL', index: 0 };
        }
        // Check for accumulated DSML tool calls
        if (context.accumulatedText) {
            const dsml2 = parseDSMLToolCalls(context.accumulatedText);
            if (dsml2 && dsml2.functionCalls.length > 0) {
                const parts = dsml2.functionCalls.map((fc) => {
                    const na = (0, utils_1.normalizeToolArgs)(fc.name, fc.args);
                    const tr = (0, utils_1.translateToolCallToNative)(fc.name, na);
                    return { functionCall: { name: tr.name, args: tr.args } };
                });
                if (dsml2.cleanText)
                    parts.unshift({ text: dsml2.cleanText });
                if (reasoning)
                    parts.unshift({ text: reasoning, thought: true });
                shared_1.activeStreamContexts.delete(streamId);
                return { content: { parts, role: 'model' }, finishReason: 'TOOL_CALL', index: 0 };
            }
        }
        shared_1.activeStreamContexts.delete(streamId);
        const stopParts = [];
        if (reasoning)
            stopParts.push({ text: reasoning, thought: true });
        if (text)
            stopParts.push({ text });
        return { content: { parts: stopParts, role: 'model' }, finishReason: 'STOP', index: 0 };
    }
    // Only emit tool calls when finishReason signals completion (args are fully accumulated)
    if (finishReason === 'tool_calls') {
        const parts = Object.values(context.toolCalls).map((tc) => {
            let args = {};
            try {
                args = JSON.parse(tc.arguments);
            }
            catch (e) {
                logger_1.log.debug('[OpenAI] Stream tool args parse fallback:', e.message);
                args = {};
            }
            args = (0, utils_1.normalizeToolArgs)(tc.name, args);
            const callId = tc.id || `call_${tc.name}_${Date.now()}`;
            const modelTCIds = shared_1.modelToolCallIds.get(modelName) || {};
            modelTCIds[tc.name] = callId;
            shared_1.modelToolCallIds.set(modelName, modelTCIds);
            (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.toolCallIds, modelName);
            const translated = (0, utils_1.translateToolCallToNative)(tc.name, args);
            if (translated.name !== tc.name) {
                translated.args = (0, utils_1.normalizeToolArgs)(translated.name, translated.args);
                shared_1.translatedToolCalls.set(callId, {
                    originalName: tc.name,
                    translatedName: translated.name,
                    cmd: args.CommandLine || '',
                    cwd: args.Cwd || '',
                });
                (0, shared_1.touchStateTimestamp)(shared_1.stateTimestamps.translatedCalls, callId);
            }
            return { functionCall: { name: translated.name, args: translated.args, id: callId } };
        });
        if (reasoning)
            parts.unshift({ text: reasoning, thought: true });
        shared_1.activeStreamContexts.delete(streamId);
        return { content: { parts, role: 'model' }, finishReason: 'TOOL_CALL', index: 0 };
    }
    if (text) {
        if (DSML_START_REGEX.test(context.accumulatedText)) {
            if (reasoning) {
                return { content: { parts: [{ text: reasoning, thought: true }], role: 'model' }, finishReason: 'OTHER', index: 0 };
            }
            return null;
        }
        const chunkParts = [];
        if (reasoning)
            chunkParts.push({ text: reasoning, thought: true });
        chunkParts.push({ text });
        return { content: { parts: chunkParts, role: 'model' }, finishReason: 'OTHER', index: 0 };
    }
    return null;
}
//# sourceMappingURL=openai.js.map