/**
 * Finding and running the official agy binary.
 */
import { spawn, execFileSync, ChildProcess } from 'child_process';
export interface AgyLookup {
    env?: NodeJS.ProcessEnv;
    exists?: (file: string) => boolean;
    /** The agy found on PATH, or null. */
    searchPath?: () => string | null;
    platform?: NodeJS.Platform;
    home?: string;
}
export type AgyLocation = {
    path: string;
} | {
    error: string;
};
/**
 * The agy binary to patch and start. AGY_BIN is the user's explicit choice, so when it names a
 * file that does not exist the answer is an error, never another agy found elsewhere: the wrapper
 * would otherwise patch and run a binary the user did not pick. Without AGY_BIN: PATH, then the
 * usual install locations, then the default location (which may not exist yet).
 */
export declare function locateAgy(lookup?: AgyLookup): AgyLocation;
/**
 * Starts agy with the user's arguments exactly as given: an argument array and no shell, so spaces
 * and shell metacharacters reach agy unchanged.
 */
export declare function launchAgy(binPath: string, args: string[], spawnImpl?: typeof spawn, platform?: NodeJS.Platform): ChildProcess;
/** The version agy reports, or null when the binary cannot be run or does not answer in time. */
export declare function readAgyVersion(binPath: string, run?: typeof execFileSync, timeoutMs?: number): string | null;
//# sourceMappingURL=agy.d.ts.map