import type { EffectSchema, ShapeSchema } from '../xml/types.js';
export interface EasingPreset {
    name: string;
    description: string;
    xmlValue: string;
}
export declare const EASING_PRESETS: Record<string, EasingPreset>;
export declare function resolveEasing(input?: string): string | undefined;
declare class AbsentMotionCatalog {
    private effectsCache;
    private shapesCache;
    loadEffects(forceReload?: boolean): Map<string, EffectSchema>;
    getEffect(idOrName: string): EffectSchema | undefined;
    searchEffects(opts?: {
        query?: string;
        category?: string;
        source?: 'builtin' | 'community' | 'all';
        limit?: number;
    }): EffectSchema[];
    listEffectCategories(): Record<string, number>;
    loadShapes(forceReload?: boolean): ShapeSchema[];
    findShape(nameOrCode: string): ShapeSchema | undefined;
    listFonts(): {
        builtin: string[];
        google: string[];
        imported: string[];
    };
}
export declare const catalog: AbsentMotionCatalog;
export {};
