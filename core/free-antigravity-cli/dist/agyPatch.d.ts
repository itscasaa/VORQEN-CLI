/** The proxy port written into the binary. */
export declare const PATCH_PORT = 50998;
/**
 * Seeds non-conversation state (onboarding, settings, keybindings, MCP servers) into an isolated
 * ~/.gemini/<dataDirName> directory on first run, while keeping conversations, SQLite summaries,
 * prompt history, and brain artifacts 100% separate from ~/.gemini/antigravity-cli.
 */
export declare function seedIsolatedAgyDataDir(dataDirName?: string, homeDir?: string): void;
export interface PatchPlan {
    state: 'patch' | 'already-patched' | 'unsupported';
    /** The bytes to write; present only for state 'patch'. The input buffer is never modified. */
    buffer?: Buffer;
}
export declare function planAgyPatch(binary: Buffer, port?: number, dataDirName?: string): PatchPlan;
type Pause = (ms: number) => void;
export declare function backupFile(filePath: string, version?: string): string;
export interface PatchSteps {
    /** Runs agy and returns its version, or null when it does not answer within `timeoutMs`. */
    readVersion: (binPath: string, timeoutMs?: number) => string | null;
    sign: (binPath: string) => void;
    /** Waits between attempts to replace a file that is in use. */
    pause?: Pause;
}
export interface PatchResult {
    status: 'patched' | 'already-patched' | 'unsupported' | 'failed';
    message?: string;
    /** The saved original: after a patch, or after a failure that could not be undone. */
    backup?: string;
}
/**
 * Patches agy if it is not patched yet. The original is saved first, and if the patched binary
 * no longer runs the original is put back. Never throws; a problem is returned as a message.
 */
export declare function ensureAgyPatched(binPath: string, steps?: PatchSteps): PatchResult;
export interface RestoreResult {
    status: 'restored' | 'not-patched' | 'no-backup' | 'failed';
    message?: string;
    backup?: string;
}
/** Puts the newest unpatched backup back in place of a patched agy. */
export declare function restoreAgy(binPath: string, pause?: Pause): RestoreResult;
export {};
//# sourceMappingURL=agyPatch.d.ts.map