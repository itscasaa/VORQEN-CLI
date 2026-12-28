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
exports.PATCH_PORT = void 0;
exports.seedIsolatedAgyDataDir = seedIsolatedAgyDataDir;
exports.planAgyPatch = planAgyPatch;
exports.backupFile = backupFile;
exports.ensureAgyPatched = ensureAgyPatched;
exports.restoreAgy = restoreAgy;
/**
 * Redirecting the agy binary to the local proxy.
 *
 * agy has its Cloud Code endpoint compiled in. The patch replaces that URL with a local one of the
 * same length, so nothing else in the file moves. Exactly one endpoint is redirected: the daily
 * Cloud Code host, or the production host in a build that does not contain the daily one. Every
 * other googleapis.com URL in the binary (sign-in, telemetry, ...) is left alone.
 */
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const path = __importStar(require("path"));
const child_process_1 = require("child_process");
const agy_1 = require("./agy");
/** The proxy port written into the binary. */
exports.PATCH_PORT = 50998;
/** Ports that earlier releases wrote; such a patch is moved to PATCH_PORT. */
const EARLIER_PORTS = [50999];
/** In order of preference; only the first one found is redirected. */
const ENDPOINTS = ['https://daily-cloudcode-pa.googleapis.com', 'https://cloudcode-pa.googleapis.com'];
/**
 * How long agy may take to answer the checks around the patch. The first start after its file
 * has changed is slow, because the virus scanner reads the 150 MB first: 0.5 to 3.5 s over 40
 * runs on a fast disk. That is the case after the patch, and before it when agy has just updated
 * itself. Too short a limit would skip the check or undo a patch that works.
 */
const START_TIMEOUT_MS = 30000;
/** A refused write is tried again this often, this far apart: a little over a second in total. */
const OVERWRITE_ATTEMPTS = 10;
const OVERWRITE_PAUSE_MS = 150;
/**
 * "In use": Windows reports a running executable as EBUSY and one that has only just exited as an
 * error Node has no name for; Linux reports a running one as ETXTBSY.
 */
const IN_USE = new Set(['EBUSY', 'ETXTBSY', 'UNKNOWN']);
const bytes = (text) => Buffer.from(text, 'latin1');
const localPrefix = (port) => `http://localhost:${port}/v1internal/x`;
const DEFAULT_DATA_DIR_NAME = 'antigravity-cli';
function isStandaloneDataDirSlot(buffer, offset, length) {
    const prev = offset > 0 ? buffer[offset - 1] : 0;
    const next = offset + length < buffer.length ? buffer[offset + length] : 0;
    // Exclude URLs ("/..."), Markdown code spans ("`...`"), and hyphenated prefixes ("...-ro-*", "...-auto-updater")
    const forbiddenBoundary = new Set([0x2f /* / */, 0x60 /* ` */, 0x2d /* - */]);
    if (forbiddenBoundary.has(prev) || forbiddenBoundary.has(next))
        return false;
    // Exclude OAuth client ID "antigravity-client"
    if (buffer.subarray(offset + length, offset + length + 3).equals(bytes('ent')))
        return false;
    return true;
}
function hasStandaloneDataDirName(buffer, dirName) {
    const target = bytes(dirName);
    for (let offset = buffer.indexOf(target); offset !== -1; offset = buffer.indexOf(target, offset + target.length)) {
        if (isStandaloneDataDirSlot(buffer, offset, target.length))
            return true;
    }
    return false;
}
function replaceStandaloneDataDirName(buffer, targetName) {
    const from = bytes(DEFAULT_DATA_DIR_NAME);
    const to = bytes(targetName);
    if (from.length !== to.length)
        return 0;
    let count = 0;
    for (let offset = buffer.indexOf(from); offset !== -1; offset = buffer.indexOf(from, offset + from.length)) {
        if (isStandaloneDataDirSlot(buffer, offset, from.length)) {
            to.copy(buffer, offset);
            count++;
        }
    }
    return count;
}
function resolveRequestedDataDirName(explicit) {
    const candidate = (explicit ?? process.env.AGY_DATA_DIR_NAME ?? '').trim();
    if (!candidate || candidate === DEFAULT_DATA_DIR_NAME)
        return undefined;
    if (!/^[a-zA-Z0-9_-]{15}$/.test(candidate)) {
        throw new Error(`AGY_DATA_DIR_NAME ("${candidate}") must be exactly 15 ASCII characters ([a-zA-Z0-9_-]) to match "${DEFAULT_DATA_DIR_NAME}".`);
    }
    return candidate;
}
/**
 * Seeds non-conversation state (onboarding, settings, keybindings, MCP servers) into an isolated
 * ~/.gemini/<dataDirName> directory on first run, while keeping conversations, SQLite summaries,
 * prompt history, and brain artifacts 100% separate from ~/.gemini/antigravity-cli.
 */
function seedIsolatedAgyDataDir(dataDirName, homeDir = os.homedir()) {
    const targetName = resolveRequestedDataDirName(dataDirName);
    if (!targetName)
        return;
    const srcDir = path.join(homeDir, '.gemini', DEFAULT_DATA_DIR_NAME);
    const dstDir = path.join(homeDir, '.gemini', targetName);
    fs.mkdirSync(dstDir, { recursive: true });
    if (!fs.existsSync(srcDir))
        return;
    for (const fileName of ['jetski_state.pbtxt', 'settings.json', 'keybindings.json']) {
        const srcFile = path.join(srcDir, fileName);
        const dstFile = path.join(dstDir, fileName);
        if (fs.existsSync(srcFile) && !fs.existsSync(dstFile)) {
            try {
                fs.copyFileSync(srcFile, dstFile);
            }
            catch {
                // Non-fatal: agy recreates defaults if missing
            }
        }
    }
    for (const dirName of ['mcp', 'plugin_data']) {
        const srcSub = path.join(srcDir, dirName);
        const dstSub = path.join(dstDir, dirName);
        if (fs.existsSync(srcSub) && !fs.existsSync(dstSub)) {
            try {
                fs.cpSync(srcSub, dstSub, { recursive: true });
            }
            catch {
                // Non-fatal
            }
        }
    }
}
function isPatched(binary) {
    return [exports.PATCH_PORT, ...EARLIER_PORTS].some((port) => binary.includes(bytes(localPrefix(port))));
}
/** Replaces every occurrence in place. Both values must have the same length. */
function replaceAll(buffer, from, to) {
    if (from.length !== to.length)
        return 0;
    let count = 0;
    for (let offset = buffer.indexOf(from); offset !== -1; offset = buffer.indexOf(from, offset + to.length)) {
        to.copy(buffer, offset);
        count++;
    }
    return count;
}
function planAgyPatch(binary, port = exports.PATCH_PORT, dataDirName) {
    const targetDataDir = resolveRequestedDataDirName(dataDirName);
    const urlPatched = binary.includes(bytes(localPrefix(port)));
    const dataDirPatched = !targetDataDir || hasStandaloneDataDirName(binary, targetDataDir);
    if (urlPatched && dataDirPatched)
        return { state: 'already-patched' };
    const buffer = Buffer.from(binary);
    let urlReady = urlPatched;
    if (!urlReady) {
        for (const earlier of EARLIER_PORTS) {
            if (replaceAll(buffer, bytes(localPrefix(earlier)), bytes(localPrefix(port))) > 0) {
                urlReady = true;
                break;
            }
        }
    }
    if (!urlReady) {
        for (const endpoint of ENDPOINTS) {
            const base = `http://localhost:${port}/v1internal/`;
            if (endpoint.length <= base.length)
                continue;
            // The path is padded with "x" to the endpoint's length; the proxy strips the padding.
            const replacement = base + 'x'.repeat(endpoint.length - base.length);
            if (replaceAll(buffer, bytes(endpoint), bytes(replacement)) > 0) {
                urlReady = true;
                break;
            }
        }
    }
    if (!urlReady)
        return { state: 'unsupported' };
    if (targetDataDir && !dataDirPatched) {
        replaceStandaloneDataDirName(buffer, targetDataDir);
    }
    return { state: 'patch', buffer };
}
function sleep(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
/**
 * Replaces the executable. Windows refuses for a moment after the program has run (seen with the
 * real agy: refused, then accepted 50 ms later), so a refusal is not final until it has lasted.
 */
function overwrite(action, pause) {
    for (let attempt = 1;; attempt++) {
        try {
            action();
            return;
        }
        catch (error) {
            if (attempt >= OVERWRITE_ATTEMPTS || !IN_USE.has(error.code || ''))
                throw error;
            pause(OVERWRITE_PAUSE_MS);
        }
    }
}
function removeFile(file) {
    try {
        fs.rmSync(file, { force: true });
    }
    catch {
        // A leftover copy costs disk space and nothing else.
    }
}
/** The end of a backup name written by backupFile. */
const BACKUP_TIMESTAMP = /-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/;
function backupFile(filePath, version) {
    if (!fs.existsSync(filePath))
        return '';
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = `${filePath}.bak-${version || 'unknown'}-${timestamp}`;
    try {
        fs.copyFileSync(filePath, backupPath);
    }
    catch (error) {
        removeFile(backupPath);
        throw error;
    }
    return backupPath;
}
/**
 * Removes the backups this CLI made of builds that are no longer installed. agy is about 150 MB
 * and updates itself often, so one copy per update would add up. Files with any other name,
 * such as the "agy.bak" of a 1.0.x release, are not touched.
 */
function removeOlderBackups(binPath, keep) {
    try {
        const directory = path.dirname(binPath);
        const prefix = path.basename(binPath) + '.bak-';
        for (const name of fs.readdirSync(directory)) {
            if (name.startsWith(prefix) && BACKUP_TIMESTAMP.test(name) && name !== path.basename(keep)) {
                removeFile(path.join(directory, name));
            }
        }
    }
    catch {
        // Tidying up is not worth failing a patch that worked.
    }
}
/**
 * Makes the binary the original again and removes the backup, which is then only a second copy.
 * Returns false when the original could not be put back; the backup is kept in that case.
 */
function putBack(binPath, backup, original, pause) {
    try {
        if (!fs.readFileSync(binPath).equals(original))
            overwrite(() => fs.copyFileSync(backup, binPath), pause);
        removeFile(backup);
        return true;
    }
    catch {
        return false;
    }
}
/** macOS refuses to run a modified binary until it is signed again. */
function signOnMac(binPath) {
    if (os.platform() !== 'darwin')
        return;
    try {
        (0, child_process_1.execFileSync)('codesign', ['--force', '--sign', '-', binPath], { stdio: 'ignore' });
        (0, child_process_1.execFileSync)('xattr', ['-d', 'com.apple.quarantine', binPath], { stdio: 'ignore' });
    }
    catch {
        // Signing tools are unavailable or the attribute is absent; the check below decides.
    }
}
const defaultSteps = {
    readVersion: (binPath, timeoutMs) => (0, agy_1.readAgyVersion)(binPath, child_process_1.execFileSync, timeoutMs),
    sign: signOnMac,
};
/**
 * Patches agy if it is not patched yet. The original is saved first, and if the patched binary
 * no longer runs the original is put back. Never throws; a problem is returned as a message.
 */
function ensureAgyPatched(binPath, steps = defaultSteps) {
    const pause = steps.pause ?? sleep;
    let original;
    let backup = '';
    try {
        original = fs.readFileSync(binPath);
        const plan = planAgyPatch(original);
        if (plan.state === 'already-patched') {
            seedIsolatedAgyDataDir();
            return { status: 'already-patched' };
        }
        if (plan.state === 'unsupported' || !plan.buffer) {
            return {
                status: 'unsupported',
                message: 'This agy build does not contain a Cloud Code endpoint that this version can redirect, so it was left unchanged. Custom models will not appear.',
            };
        }
        const patched = plan.buffer;
        const version = steps.readVersion(binPath, START_TIMEOUT_MS);
        backup = backupFile(binPath, version || undefined);
        overwrite(() => fs.writeFileSync(binPath, patched), pause);
        steps.sign(binPath);
        // A binary that answered before the patch must still answer after it.
        if (version !== null && steps.readVersion(binPath, START_TIMEOUT_MS) === null) {
            if (putBack(binPath, backup, original, pause)) {
                return {
                    status: 'failed',
                    message: 'The patched agy did not start, so the original was restored. Custom models will not appear.',
                };
            }
            return {
                status: 'failed',
                backup,
                message: `The patched agy did not start and the original could not be put back. It is saved at ${backup}. Close other agy windows and run "antigravity restore".`,
            };
        }
        // A binary that an earlier release had patched is not an original, so its copy is not kept.
        seedIsolatedAgyDataDir();
        if (isPatched(original)) {
            removeFile(backup);
            return { status: 'patched' };
        }
        removeOlderBackups(binPath, backup);
        return { status: 'patched', backup };
    }
    catch (error) {
        const detail = error.message;
        if (!original || !backup) {
            return { status: 'failed', message: `Could not patch agy (${detail}). Close other agy windows and try again.` };
        }
        if (putBack(binPath, backup, original, pause)) {
            return {
                status: 'failed',
                message: `Could not patch agy (${detail}). agy was left unchanged. Close other agy windows and try again.`,
            };
        }
        return {
            status: 'failed',
            backup,
            message: `Could not patch agy (${detail}). The original is saved at ${backup}. Close other agy windows and run "antigravity restore".`,
        };
    }
}
/** Puts the newest unpatched backup back in place of a patched agy. */
function restoreAgy(binPath, pause = sleep) {
    try {
        if (!isPatched(fs.readFileSync(binPath)))
            return { status: 'not-patched' };
        const directory = path.dirname(binPath);
        const prefix = path.basename(binPath) + '.bak';
        const backups = fs
            .readdirSync(directory)
            .filter((name) => name.startsWith(prefix))
            .map((name) => path.join(directory, name))
            .map((file) => ({ file, modified: fs.statSync(file).mtimeMs }))
            .sort((a, b) => b.modified - a.modified);
        for (const { file } of backups) {
            const contents = fs.readFileSync(file);
            if (!isPatched(contents) && ENDPOINTS.some((endpoint) => contents.includes(bytes(endpoint)))) {
                overwrite(() => fs.copyFileSync(file, binPath), pause);
                return { status: 'restored', backup: file };
            }
        }
        return {
            status: 'no-backup',
            message: 'No unpatched backup was found next to agy. Reinstall the official Antigravity CLI to get the original back.',
        };
    }
    catch (error) {
        return { status: 'failed', message: `Could not restore agy (${error.message}). Close other agy windows and try again.` };
    }
}
//# sourceMappingURL=agyPatch.js.map