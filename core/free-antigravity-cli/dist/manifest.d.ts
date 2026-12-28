export interface PatchStrategy {
    agyVersionRange?: string;
    urls: {
        orig: string;
        repl: string;
    }[];
    notes?: string;
}
export interface PatchManifest {
    lastUpdated: string;
    latestKnownAgyVersion?: string;
    strategies: PatchStrategy[];
}
/** The repository's default branch is "master". */
export declare const MANIFEST_URL = "https://raw.githubusercontent.com/vahapogut/free-antigravity-cli/master/patch-manifest.json";
export interface ManifestOptions {
    fetchImpl?: typeof fetch;
    now?: () => number;
}
/**
 * Returns the best available manifest:
 * 1. the cached copy while it is less than a day old,
 * 2. otherwise the one published in the repository (which is then cached),
 * 3. otherwise an older cached copy,
 * 4. otherwise the one shipped with the package.
 */
export declare function loadPatchManifest(options?: ManifestOptions): Promise<PatchManifest | null>;
/**
 * Tells the user when the installed agy is newer than the last version reported to work.
 * Older and equal versions are known cases and produce no output.
 */
export declare function checkAgyCompatibility(currentVersion: string, options?: ManifestOptions): Promise<void>;
//# sourceMappingURL=manifest.d.ts.map