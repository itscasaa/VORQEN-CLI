/** Encrypts a key for storage. Throws when the key file cannot be created; nothing is stored unprotected. */
export declare function encryptString(plainText: string): string;
/** Returns the stored key in clear, or 'DECRYPTION_FAILED' when it cannot be read. */
export declare function decryptString(storedText: string): string;
/** True for a stored key that is not in the current protected form. */
export declare function needsProtection(storedText: string | undefined): boolean;
//# sourceMappingURL=crypto.d.ts.map