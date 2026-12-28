export interface XmlNode {
    tag: string;
    attrs: Record<string, string>;
    children: XmlNode[];
    text?: string;
}
export declare const LAYER_TAGS: Set<string>;
export declare const VISUAL_LAYER_TAGS: Set<string>;
export interface ProjectIndexEntry {
    id: string;
    title: string;
    width: number;
    height: number;
    fps: number;
    totalTime: number;
    xmlBytes: number;
    modifiedTime: number;
    pinned: boolean;
    hasThumbnail: boolean;
    xmlPath: string;
}
export interface KeyframeInput {
    /** Normalized time 0.0..1.0 within layer duration, OR specify timeMs for automatic conversion */
    t?: number;
    /** Absolute project time in milliseconds (converted to normalized t using layer startTime..endTime) */
    timeMs?: number;
    /** Value string (e.g. "540.000000,960.000000,0.000000" for location, "1.000000,1.000000" for scale, "45.000000" for rotation) */
    v: string;
    /** Optional easing string (e.g. "cubicBezier 0.42 0.0 0.58 1.0" or preset name like "easeInOut", "easeOut", "overshoot") */
    e?: string;
}
export interface EffectParamSchema {
    id: string;
    label?: string;
    type: string;
    default?: unknown;
    min?: number;
    max?: number;
    step?: number;
    options?: string[];
    when?: Record<string, unknown>;
}
export interface EffectSchema {
    id: string;
    xmlId: string;
    name: string;
    category: string;
    description?: string;
    source: 'builtin' | 'community';
    pack?: string;
    params: EffectParamSchema[];
}
export interface ShapeSchema {
    name: string;
    s: string;
    fillType: string;
    defaultProperties: Array<{
        name: string;
        type: string;
        value: string;
    }>;
    hasPathStroke: boolean;
}
