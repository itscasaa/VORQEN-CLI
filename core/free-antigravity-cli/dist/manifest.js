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
exports.MANIFEST_URL = void 0;
exports.loadPatchManifest = loadPatchManifest;
exports.checkAgyCompatibility = checkAgyCompatibility;
/**
 * The patch manifest records which agy version this CLI was last reported to work with.
 * It is published in the repository so the answer can change without a new npm release.
 * The patch itself does not depend on it (see agyPatch.ts); it only drives the version notice.
 */
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const logger_1 = require("./logger");
const paths_1 = require("./paths");
/** The repository's default branch is "master". */
exports.MANIFEST_URL = 'https://raw.githubusercontent.com/vahapogut/free-antigravity-cli/master/patch-manifest.json';
/** How long a downloaded manifest is used before asking again. */
const CACHE_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Starting agy must not wait long for this. */
const FETCH_TIMEOUT_MS = 3000;
function getCachePath() {
    return path.join((0, paths_1.getConfigDir)(), 'patch-manifest.json');
}
function getBundledPath() {
    return path.join(__dirname, '..', 'patch-manifest.json');
}
function isManifest(value) {
    if (!value || typeof value !== 'object')
        return false;
    const manifest = value;
    return (typeof manifest.lastUpdated === 'string' &&
        (manifest.latestKnownAgyVersion === undefined || typeof manifest.latestKnownAgyVersion === 'string'));
}
async function fetchRemoteManifest(fetchImpl) {
    try {
        const res = await fetchImpl(exports.MANIFEST_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!res.ok)
            return null;
        const data = await res.json();
        return isManifest(data) ? data : null;
    }
    catch (e) {
        logger_1.log.debug('[Manifest] Remote fetch failed:', e.message);
        return null;
    }
}
function loadLocalManifest(filePath) {
    try {
        const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        return isManifest(data) ? data : null;
    }
    catch {
        return null;
    }
}
function cacheAge(now) {
    try {
        return now - fs.statSync(getCachePath()).mtimeMs;
    }
    catch {
        return Infinity;
    }
}
function saveCache(manifest) {
    try {
        fs.mkdirSync((0, paths_1.getConfigDir)(), { recursive: true, mode: 0o700 });
        fs.writeFileSync(getCachePath(), JSON.stringify(manifest, null, 2), 'utf-8');
    }
    catch (e) {
        logger_1.log.debug('[Manifest] Cache save failed:', e.message);
    }
}
/**
 * Returns the best available manifest:
 * 1. the cached copy while it is less than a day old,
 * 2. otherwise the one published in the repository (which is then cached),
 * 3. otherwise an older cached copy,
 * 4. otherwise the one shipped with the package.
 */
async function loadPatchManifest(options = {}) {
    const now = (options.now ?? Date.now)();
    const cached = loadLocalManifest(getCachePath());
    if (cached && cacheAge(now) < CACHE_LIFETIME_MS)
        return cached;
    const remote = await fetchRemoteManifest(options.fetchImpl ?? fetch);
    if (remote) {
        saveCache(remote);
        logger_1.log.info('[Manifest] Loaded remote patch manifest.');
        return remote;
    }
    return cached ?? loadLocalManifest(getBundledPath());
}
/** Compares dotted version numbers; a missing part counts as 0. */
function compareVersions(a, b) {
    const left = a.split('.').map(Number);
    const right = b.split('.').map(Number);
    for (let index = 0; index < Math.max(left.length, right.length); index++) {
        const difference = (left[index] || 0) - (right[index] || 0);
        if (difference !== 0)
            return difference;
    }
    return 0;
}
/**
 * Tells the user when the installed agy is newer than the last version reported to work.
 * Older and equal versions are known cases and produce no output.
 */
async function checkAgyCompatibility(currentVersion, options = {}) {
    const manifest = await loadPatchManifest(options);
    const tested = manifest?.latestKnownAgyVersion;
    if (!tested || compareVersions(currentVersion, tested) <= 0)
        return;
    console.warn(`[Note] agy ${currentVersion} is newer than the last version reported to work with free-antigravity-cli (${tested}). ` +
        `It usually keeps working. If custom models do not appear, please report it at https://github.com/vahapogut/free-antigravity-cli/issues`);
}
//# sourceMappingURL=manifest.js.map