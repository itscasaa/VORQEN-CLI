import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
export declare const TRANSITION_LIST: readonly [{
    readonly id: "CrossDissolve";
    readonly category: "Dissolve";
    readonly description: "Smooth opacity crossfade between two clips";
}, {
    readonly id: "DipBlack";
    readonly category: "Dissolve";
    readonly description: "Fade out to black then fade in";
}, {
    readonly id: "DipWhite";
    readonly category: "Dissolve";
    readonly description: "Fade out to white flash then fade in";
}, {
    readonly id: "SlideLeft";
    readonly category: "Slide";
    readonly description: "Incoming clip slides in from the right";
}, {
    readonly id: "SlideRight";
    readonly category: "Slide";
    readonly description: "Incoming clip slides in from the left";
}, {
    readonly id: "SlideUp";
    readonly category: "Slide";
    readonly description: "Incoming clip slides up from bottom";
}, {
    readonly id: "SlideDown";
    readonly category: "Slide";
    readonly description: "Incoming clip slides down from top";
}, {
    readonly id: "PushLeft";
    readonly category: "Push";
    readonly description: "Outgoing clip pushed left as incoming enters";
}, {
    readonly id: "PushRight";
    readonly category: "Push";
    readonly description: "Outgoing clip pushed right as incoming enters";
}, {
    readonly id: "PushUp";
    readonly category: "Push";
    readonly description: "Outgoing clip pushed up as incoming enters";
}, {
    readonly id: "PushDown";
    readonly category: "Push";
    readonly description: "Outgoing clip pushed down as incoming enters";
}, {
    readonly id: "WipeRight";
    readonly category: "Wipe";
    readonly description: "Linear wipe revealing rightwards";
}, {
    readonly id: "WipeLeft";
    readonly category: "Wipe";
    readonly description: "Linear wipe revealing leftwards";
}, {
    readonly id: "WipeUp";
    readonly category: "Wipe";
    readonly description: "Linear wipe revealing upwards";
}, {
    readonly id: "WipeDown";
    readonly category: "Wipe";
    readonly description: "Linear wipe revealing downwards";
}, {
    readonly id: "ClockWipe";
    readonly category: "Wipe";
    readonly description: "Radial clock wipe";
}, {
    readonly id: "ZoomIn";
    readonly category: "Zoom";
    readonly description: "Punchy zoom-in cut transition";
}, {
    readonly id: "ZoomOut";
    readonly category: "Zoom";
    readonly description: "Punchy zoom-out cut transition";
}, {
    readonly id: "ZoomPunch";
    readonly category: "Combo";
    readonly description: "Aggressive velocity zoom punch + blur";
}, {
    readonly id: "Spin";
    readonly category: "Rotate";
    readonly description: "Fast 90° spin whip transition";
}, {
    readonly id: "SpinWhip";
    readonly category: "Combo";
    readonly description: "High-speed spin + zoom + blur whip";
}, {
    readonly id: "WhipPan";
    readonly category: "Motion";
    readonly description: "High-velocity horizontal whip pan + blur";
}, {
    readonly id: "WhipPanShake";
    readonly category: "Combo";
    readonly description: "Whip pan with impact shake";
}, {
    readonly id: "Blur";
    readonly category: "Filter";
    readonly description: "Gaussian blur ramp across cut";
}, {
    readonly id: "Glow";
    readonly category: "Filter";
    readonly description: "Bright exposure/glow bloom across cut";
}, {
    readonly id: "Swirl";
    readonly category: "Distort";
    readonly description: "Swirl distortion warp transition";
}, {
    readonly id: "Glitch";
    readonly category: "Glitch";
    readonly description: "RGB split / glitch burst across cut";
}, {
    readonly id: "GlitchSnap";
    readonly category: "Combo";
    readonly description: "Glitch + zoom snap cut";
}, {
    readonly id: "Flash";
    readonly category: "Light";
    readonly description: "White exposure flash cut";
}, {
    readonly id: "FlashCut";
    readonly category: "Combo";
    readonly description: "Hard white flash + zoom pop";
}, {
    readonly id: "Shake";
    readonly category: "Motion";
    readonly description: "Impact camera shake across cut";
}, {
    readonly id: "Pixelate";
    readonly category: "Distort";
    readonly description: "Mosaic/pixelate ramp across cut";
}, {
    readonly id: "NoiseDissolve";
    readonly category: "Dissolve";
    readonly description: "Block/noise dissolve cut";
}, {
    readonly id: "SlideBounce";
    readonly category: "Combo";
    readonly description: "Overshoot bounce slide transition";
}];
export declare function registerAudioTransitionTools(server: McpServer): void;
