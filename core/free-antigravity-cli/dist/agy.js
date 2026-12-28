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
exports.locateAgy = locateAgy;
exports.launchAgy = launchAgy;
exports.readAgyVersion = readAgyVersion;
/**
 * Finding and running the official agy binary.
 */
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
function searchPath(platform) {
    try {
        const output = (0, child_process_1.execFileSync)(platform === 'win32' ? 'where' : 'which', ['agy'], { stdio: 'pipe' }).toString();
        const first = output.split(/\r?\n/)[0].trim();
        return first && fs.existsSync(first) ? first : null;
    }
    catch {
        return null;
    }
}
/**
 * The agy binary to patch and start. AGY_BIN is the user's explicit choice, so when it names a
 * file that does not exist the answer is an error, never another agy found elsewhere: the wrapper
 * would otherwise patch and run a binary the user did not pick. Without AGY_BIN: PATH, then the
 * usual install locations, then the default location (which may not exist yet).
 */
function locateAgy(lookup = {}) {
    const env = lookup.env ?? process.env;
    const exists = lookup.exists ?? fs.existsSync;
    const platform = lookup.platform ?? process.platform;
    const home = lookup.home ?? os.homedir();
    const chosen = env.AGY_BIN;
    if (chosen) {
        if (exists(chosen))
            return { path: chosen };
        return { error: `AGY_BIN is set to "${chosen}", but that file does not exist. Correct AGY_BIN or unset it to use the agy on PATH.` };
    }
    const onPath = (lookup.searchPath ?? (() => searchPath(platform)))();
    if (onPath)
        return { path: onPath };
    const binName = platform === 'win32' ? 'agy.exe' : 'agy';
    const locations = [
        path.join(home, 'AppData', 'Local', 'agy', 'bin', binName),
        path.join(home, 'Library', 'Application Support', 'agy', 'bin', binName),
        path.join(home, '.local', 'share', 'agy', 'bin', binName),
        path.join(home, '.local', 'bin', binName),
    ];
    const found = locations.find((location) => exists(location));
    if (found)
        return { path: found };
    return { path: platform === 'win32' ? locations[0] : locations[2] };
}
/**
 * Starts agy with the user's arguments exactly as given: an argument array and no shell, so spaces
 * and shell metacharacters reach agy unchanged.
 */
function launchAgy(binPath, args, spawnImpl = child_process_1.spawn, platform = process.platform) {
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(binPath)) {
        throw new Error(`"${binPath}" is a batch file. Set AGY_BIN to the agy executable itself (agy.exe).`);
    }
    return spawnImpl(binPath, args, { stdio: 'inherit' });
}
/** The version agy reports, or null when the binary cannot be run or does not answer in time. */
function readAgyVersion(binPath, run = child_process_1.execFileSync, timeoutMs = 5000) {
    try {
        const output = run(binPath, ['--version'], { stdio: 'pipe', timeout: timeoutMs }).toString().trim();
        const match = output.match(/(\d+\.\d+\.?\d*)/);
        return match ? match[1] : null;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=agy.js.map