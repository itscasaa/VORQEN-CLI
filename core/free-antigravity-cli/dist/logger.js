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
exports.log = void 0;
exports.setTuiQuietMode = setTuiQuietMode;
exports.describeHeaders = describeHeaders;
exports.describeTarget = describeTarget;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const paths_1 = require("./paths");
const isDebug = () => process.env.ANTIGRAVITY_DEBUG === 'true';
let tuiQuietMode = false;
/**
 * Enables quiet TUI mode once agy owns the terminal: warnings and errors go to
 * ~/.free-antigravity/proxy.log instead of printing multi-line stack traces over agy's TUI.
 * Passing --verbose / --debug still prints to the terminal.
 */
function setTuiQuietMode(enabled) {
    tuiQuietMode = enabled;
}
function formatArg(arg) {
    if (arg instanceof Error) {
        const code = arg.code;
        return code ? `${code}: ${arg.message}` : arg.message;
    }
    if (typeof arg === 'string')
        return arg;
    try {
        return JSON.stringify(arg);
    }
    catch {
        return String(arg);
    }
}
function appendToProxyLog(level, message, args) {
    try {
        const dir = (0, paths_1.getConfigDir)();
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const logPath = path.join(dir, 'proxy.log');
        try {
            const stat = fs.statSync(logPath);
            if (stat.size > 2 * 1024 * 1024) {
                fs.writeFileSync(logPath, '', { encoding: 'utf-8', mode: 0o600 });
            }
        }
        catch {
            // File doesn't exist yet
        }
        const extra = args.length > 0 ? ' ' + args.map(formatArg).join(' ') : '';
        const line = `[${new Date().toISOString()}] [${level}] ${message}${extra}\n`;
        fs.appendFileSync(logPath, line, { encoding: 'utf-8', mode: 0o600 });
    }
    catch {
        // Ignore file logging errors
    }
}
exports.log = {
    info: ((message, ...args) => {
        if (isDebug())
            console.log(`[INFO] ${message}`, ...args);
    }),
    warn: ((message, ...args) => {
        if (tuiQuietMode && !isDebug()) {
            appendToProxyLog('WARN', message, args);
            return;
        }
        console.warn(`[WARN] ${message}`, ...args);
    }),
    error: ((message, ...args) => {
        if (tuiQuietMode && !isDebug()) {
            appendToProxyLog('ERROR', message, args);
            return;
        }
        console.error(`[ERROR] ${message}`, ...args);
    }),
    debug: ((message, ...args) => {
        if (isDebug())
            console.debug(`[DEBUG] ${message}`, ...args);
    }),
};
const CREDENTIAL_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie', 'x-goog-api-key', 'x-api-key', 'api-key']);
/** Request headers for a log line, with the values of credential headers removed. */
function describeHeaders(headers) {
    return JSON.stringify(Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, CREDENTIAL_HEADERS.has(name.toLowerCase()) ? '[redacted]' : value])));
}
/** Request target for a log line, with credential query parameters removed. */
function describeTarget(target) {
    return (target || '').replace(/([?&](?:key|api_key|access_token|token)=)[^&#]*/gi, '$1[redacted]');
}
//# sourceMappingURL=logger.js.map