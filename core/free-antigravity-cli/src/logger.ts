import * as fs from 'fs';
import * as path from 'path';
import { getConfigDir } from './paths';

type LogFn = (message: string, ...args: unknown[]) => void;

const isDebug = () => process.env.ANTIGRAVITY_DEBUG === 'true';
let tuiQuietMode = false;

/**
 * Enables quiet TUI mode once agy owns the terminal: warnings and errors go to
 * ~/.free-antigravity/proxy.log instead of printing multi-line stack traces over agy's TUI.
 * Passing --verbose / --debug still prints to the terminal.
 */
export function setTuiQuietMode(enabled: boolean): void {
  tuiQuietMode = enabled;
}

function formatArg(arg: unknown): string {
  if (arg instanceof Error) {
    const code = (arg as NodeJS.ErrnoException).code;
    return code ? `${code}: ${arg.message}` : arg.message;
  }
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function appendToProxyLog(level: string, message: string, args: unknown[]): void {
  try {
    const dir = getConfigDir();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const logPath = path.join(dir, 'proxy.log');
    try {
      const stat = fs.statSync(logPath);
      if (stat.size > 2 * 1024 * 1024) {
        fs.writeFileSync(logPath, '', { encoding: 'utf-8', mode: 0o600 });
      }
    } catch {
      // File doesn't exist yet
    }
    const extra = args.length > 0 ? ' ' + args.map(formatArg).join(' ') : '';
    const line = `[${new Date().toISOString()}] [${level}] ${message}${extra}\n`;
    fs.appendFileSync(logPath, line, { encoding: 'utf-8', mode: 0o600 });
  } catch {
    // Ignore file logging errors
  }
}

export const log = {
  info: ((message: string, ...args: unknown[]) => {
    if (isDebug()) console.log(`[INFO] ${message}`, ...args);
  }) as LogFn,
  warn: ((message: string, ...args: unknown[]) => {
    if (tuiQuietMode && !isDebug()) {
      appendToProxyLog('WARN', message, args);
      return;
    }
    console.warn(`[WARN] ${message}`, ...args);
  }) as LogFn,
  error: ((message: string, ...args: unknown[]) => {
    if (tuiQuietMode && !isDebug()) {
      appendToProxyLog('ERROR', message, args);
      return;
    }
    console.error(`[ERROR] ${message}`, ...args);
  }) as LogFn,
  debug: ((message: string, ...args: unknown[]) => {
    if (isDebug()) console.debug(`[DEBUG] ${message}`, ...args);
  }) as LogFn,
};

const CREDENTIAL_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'x-goog-api-key', 'x-api-key', 'api-key']);

/** Request headers for a log line, with the values of credential headers removed. */
export function describeHeaders(headers: Record<string, string | string[] | undefined>): string {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(headers).map(([name, value]) => [name, CREDENTIAL_HEADERS.has(name.toLowerCase()) ? '[redacted]' : value]),
    ),
  );
}

/** Request target for a log line, with credential query parameters removed. */
export function describeTarget(target: string | undefined): string {
  return (target || '').replace(/([?&](?:key|api_key|access_token|token)=)[^&#]*/gi, '$1[redacted]');
}
