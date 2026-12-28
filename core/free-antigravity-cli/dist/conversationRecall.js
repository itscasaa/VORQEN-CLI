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
exports.extractPlainUserPrompt = extractPlainUserPrompt;
exports.hasRecallIntent = hasRecallIntent;
exports.injectConversationRecallIfNeeded = injectConversationRecallIfNeeded;
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const child_process_1 = require("child_process");
const logger_1 = require("./logger");
const RECALL_PATTERNS = [
    /\b(lanjut(?:kan|in)?|melanjutkan|sambung(?:in)?)\b[\s\S]{0,50}\b(percakapan|obrolan|chat|bahasan|sesi|topik|diskusi)\b/i,
    /\b(lanjut(?:kan|in)?|melanjutkan|sambung(?:in)?)\b[\s\S]{0,40}\b(tadi|kemarin|sebelumnya|terakhir)\b/i,
    /\b(percakapan|obrolan|chat|bahasan|sesi|topik|progress|kerjaan|pekerjaan)\b[\s\S]{0,40}\b(sebelumnya|kemarin|tadi|terakhir|lama)\b/i,
    /\b(tadi|kemarin|sebelumnya)\b[\s\S]{0,25}\b(kita\s+bahas|bahas\s+apa|sampai\s+mana)\b/i,
    /\b(continue|resume|pick\s+up)\b[\s\S]{0,40}\b(previous|last|earlier|prior)\s+(conversation|chat|session|discussion|progress|work|task)\b/i,
];
const recallCache = new Map();
function extractPlainUserPrompt(rawText) {
    const match = rawText.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
    return (match ? match[1] : rawText).trim();
}
function hasRecallIntent(text) {
    const cleaned = extractPlainUserPrompt(text);
    if (!cleaned)
        return false;
    return RECALL_PATTERNS.some((re) => re.test(cleaned));
}
function findLatestUserPrompt(body) {
    if (!Array.isArray(body.contents))
        return '';
    for (let i = body.contents.length - 1; i >= 0; i--) {
        const item = body.contents[i];
        if ((item.role === 'user' || !item.role) && Array.isArray(item.parts)) {
            const textParts = item.parts
                .filter((p) => typeof p.text === 'string' && !p.functionResponse)
                .map((p) => p.text)
                .join('\n')
                .trim();
            if (textParts)
                return extractPlainUserPrompt(textParts);
        }
    }
    return '';
}
function extractCurrentConversationId(sysText) {
    const m = sysText.match(/Conversation ID:\s*([0-9a-fA-F-]{8,64})/);
    return m ? m[1] : undefined;
}
function defaultRecallBinary() {
    const exeName = process.platform === 'win32' ? 'agy2-recall.exe' : 'agy2-recall';
    const localBin = path.join(os.homedir(), '.local', 'bin', exeName);
    if (fs.existsSync(localBin))
        return localBin;
    return exeName;
}
function defaultBrainDir() {
    const dataDirName = (process.env.AGY_DATA_DIR_NAME || '').trim() || 'antigravity-ag2';
    return path.join(os.homedir(), '.gemini', dataDirName, 'brain');
}
function injectConversationRecallIfNeeded(geminiBody, options = {}) {
    const sysParts = geminiBody.systemInstruction?.parts || [];
    const existingSysText = sysParts.map((p) => p.text || '').join('\n');
    if (existingSysText.includes('<PREVIOUS_CONVERSATION_MEMORY>')) {
        return geminiBody;
    }
    const latestPrompt = findLatestUserPrompt(geminiBody);
    if (!latestPrompt || !hasRecallIntent(latestPrompt)) {
        return geminiBody;
    }
    const currentConvId = extractCurrentConversationId(existingSysText);
    const brainDir = options.brainDir || defaultBrainDir();
    const binaryPath = options.binaryPath || defaultRecallBinary();
    const topN = options.topN ?? 3;
    if (!fs.existsSync(brainDir))
        return geminiBody;
    const cacheKey = `${brainDir}::${currentConvId || ''}::${latestPrompt}`;
    let brief = recallCache.get(cacheKey);
    if (brief === undefined) {
        const args = ['recall', latestPrompt, '--dir', brainDir, '--top', String(topN)];
        if (currentConvId) {
            args.push('--exclude', currentConvId);
        }
        try {
            brief = (0, child_process_1.execFileSync)(binaryPath, args, {
                encoding: 'utf-8',
                timeout: 2500,
                windowsHide: true,
            }).trim();
            if (recallCache.size > 50)
                recallCache.clear();
            recallCache.set(cacheKey, brief);
        }
        catch (err) {
            logger_1.log.debug('[Recall] agy2-recall execution skipped:', err.message);
            return geminiBody;
        }
    }
    if (!brief)
        return geminiBody;
    const memoryBlock = `\n<PREVIOUS_CONVERSATION_MEMORY>\n` +
        `Konteks percakapan sebelumnya dimuat otomatis oleh engine Rust agy2-recall. ` +
        `Gunakan konteks ini untuk langsung menyambung pekerjaan user tanpa meminta user mengulang dari awal. ` +
        `Jika butuh riwayat lebih lengkap dari ID tertentu, jalankan perintah: agy2-recall show <ID>\n\n` +
        `${brief}\n` +
        `</PREVIOUS_CONVERSATION_MEMORY>\n`;
    const clonedParts = sysParts.map((p) => ({ ...p }));
    clonedParts.push({ text: memoryBlock });
    return {
        ...geminiBody,
        systemInstruction: {
            ...(geminiBody.systemInstruction || {}),
            parts: clonedParts,
        },
    };
}
//# sourceMappingURL=conversationRecall.js.map