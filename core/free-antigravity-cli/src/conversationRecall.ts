import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { log } from './logger';

export interface RecallBodyShape {
  systemInstruction?: { parts: { text?: string }[] };
  contents?: {
    role?: string;
    parts?: { text?: string; functionCall?: unknown; functionResponse?: unknown; thought?: boolean }[];
  }[];
}

export interface RecallOptions {
  binaryPath?: string;
  brainDir?: string;
  topN?: number;
}

const RECALL_PATTERNS: readonly RegExp[] = [
  /\b(lanjut(?:kan|in)?|melanjutkan|sambung(?:in)?)\b[\s\S]{0,50}\b(percakapan|obrolan|chat|bahasan|sesi|topik|diskusi)\b/i,
  /\b(lanjut(?:kan|in)?|melanjutkan|sambung(?:in)?)\b[\s\S]{0,40}\b(tadi|kemarin|sebelumnya|terakhir)\b/i,
  /\b(percakapan|obrolan|chat|bahasan|sesi|topik|progress|kerjaan|pekerjaan)\b[\s\S]{0,40}\b(sebelumnya|kemarin|tadi|terakhir|lama)\b/i,
  /\b(tadi|kemarin|sebelumnya)\b[\s\S]{0,25}\b(kita\s+bahas|bahas\s+apa|sampai\s+mana)\b/i,
  /\b(continue|resume|pick\s+up)\b[\s\S]{0,40}\b(previous|last|earlier|prior)\s+(conversation|chat|session|discussion|progress|work|task)\b/i,
];

const recallCache = new Map<string, string>();

export function extractPlainUserPrompt(rawText: string): string {
  const match = rawText.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  return (match ? match[1] : rawText).trim();
}

export function hasRecallIntent(text: string): boolean {
  const cleaned = extractPlainUserPrompt(text);
  if (!cleaned) return false;
  return RECALL_PATTERNS.some((re) => re.test(cleaned));
}

function findLatestUserPrompt(body: RecallBodyShape): string {
  if (!Array.isArray(body.contents)) return '';
  for (let i = body.contents.length - 1; i >= 0; i--) {
    const item = body.contents[i];
    if ((item.role === 'user' || !item.role) && Array.isArray(item.parts)) {
      const textParts = item.parts
        .filter((p) => typeof p.text === 'string' && !p.functionResponse)
        .map((p) => p.text!)
        .join('\n')
        .trim();
      if (textParts) return extractPlainUserPrompt(textParts);
    }
  }
  return '';
}

function extractCurrentConversationId(sysText: string): string | undefined {
  const m = sysText.match(/Conversation ID:\s*([0-9a-fA-F-]{8,64})/);
  return m ? m[1] : undefined;
}

function defaultRecallBinary(): string {
  const exeName = process.platform === 'win32' ? 'agy2-recall.exe' : 'agy2-recall';
  const localBin = path.join(os.homedir(), '.local', 'bin', exeName);
  if (fs.existsSync(localBin)) return localBin;
  return exeName;
}

function defaultBrainDir(): string {
  const dataDirName = (process.env.AGY_DATA_DIR_NAME || '').trim() || 'antigravity-ag2';
  return path.join(os.homedir(), '.gemini', dataDirName, 'brain');
}

export function injectConversationRecallIfNeeded<T extends RecallBodyShape>(
  geminiBody: T,
  options: RecallOptions = {},
): T {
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

  if (!fs.existsSync(brainDir)) return geminiBody;

  const cacheKey = `${brainDir}::${currentConvId || ''}::${latestPrompt}`;
  let brief = recallCache.get(cacheKey);

  if (brief === undefined) {
    const args = ['recall', latestPrompt, '--dir', brainDir, '--top', String(topN)];
    if (currentConvId) {
      args.push('--exclude', currentConvId);
    }
    try {
      brief = execFileSync(binaryPath, args, {
        encoding: 'utf-8',
        timeout: 2500,
        windowsHide: true,
      }).trim();
      if (recallCache.size > 50) recallCache.clear();
      recallCache.set(cacheKey, brief);
    } catch (err) {
      log.debug('[Recall] agy2-recall execution skipped:', (err as Error).message);
      return geminiBody;
    }
  }

  if (!brief) return geminiBody;

  const memoryBlock =
    `\n<PREVIOUS_CONVERSATION_MEMORY>\n` +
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
