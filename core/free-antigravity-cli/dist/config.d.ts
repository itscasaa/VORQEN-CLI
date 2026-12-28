import { getConfigDir, getModelsPath } from './paths';
export { getConfigDir, getModelsPath };
export interface CustomModelEntry {
    name: string;
    displayName?: string;
    description?: string;
    provider: string;
    apiKey: string;
    apiUrl: string;
    externalModelName: string;
    allowUnauthorized?: boolean;
    /** In memory: true only for a record whose stored key could not be read. */
    encrypted?: boolean;
    timeout?: number;
    maxRetries?: number;
}
export declare function ensureConfigDir(): void;
/**
 * Returns the saved models with their keys in clear.
 * A key stored in clear or in a format of an earlier release is re-encrypted on the way.
 * A record whose key cannot be read is returned untouched with `encrypted: true`, so saving the
 * list again does not destroy it.
 */
export declare function loadModels(): CustomModelEntry[];
export declare function saveModels(models: CustomModelEntry[]): void;
export declare function addModel(model: CustomModelEntry): {
    success: boolean;
    error?: string;
};
export declare function addModels(entries: CustomModelEntry[]): {
    success: boolean;
    error?: string;
};
/**
 * Converts records from the desktop app's custom_models.json.
 * Keys the desktop app encrypted are tied to that app and cannot be read here, so those models are
 * imported without a key and reported in `needKey`.
 */
export declare function fromDesktopModels(desktopModels: CustomModelEntry[]): {
    models: CustomModelEntry[];
    needKey: string[];
};
export declare function removeModel(modelName: string): {
    success: boolean;
    error?: string;
};
export declare function getModel(modelName: string): CustomModelEntry | undefined;
export declare function listModels(): CustomModelEntry[];
//# sourceMappingURL=config.d.ts.map