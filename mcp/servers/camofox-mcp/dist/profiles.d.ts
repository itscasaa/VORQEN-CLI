import type { Profile, ProfileMetadata } from "./types.js";
export type AutoResult<T> = {
    ok: true;
    value: T;
} | {
    ok: false;
    reason: "timeout";
} | {
    ok: false;
    reason: "error";
    error: unknown;
};
export declare function withAutoTimeout<T>(promise: Promise<T>, ms: number): Promise<AutoResult<T>>;
export declare function validateProfileId(profileId: string): void;
export declare function ensureProfilesDir(dir: string): Promise<void>;
export declare function saveProfile(dir: string, profileId: string, userId: string, cookies: unknown[], options?: {
    description?: string;
    lastUrl?: string;
}): Promise<Profile>;
export declare function loadProfile(dir: string, profileId: string): Promise<Profile>;
export declare function listProfiles(dir: string): Promise<Array<{
    profileId: string;
} & ProfileMetadata>>;
export declare function deleteProfile(dir: string, profileId: string): Promise<void>;
//# sourceMappingURL=profiles.d.ts.map