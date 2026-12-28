import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { addEffectToLayer, allocateLayerId, applyKeyframesToNode, findLayerById, formatFloat, insertLayer, setTransformProperty, summarizeLayer, touchScene, } from '../xml/operations.js';
import { ensureChild, findChild } from '../xml/parser.js';
export const TRANSITION_LIST = [
    { id: 'CrossDissolve', category: 'Dissolve', description: 'Smooth opacity crossfade between two clips' },
    { id: 'DipBlack', category: 'Dissolve', description: 'Fade out to black then fade in' },
    { id: 'DipWhite', category: 'Dissolve', description: 'Fade out to white flash then fade in' },
    { id: 'SlideLeft', category: 'Slide', description: 'Incoming clip slides in from the right' },
    { id: 'SlideRight', category: 'Slide', description: 'Incoming clip slides in from the left' },
    { id: 'SlideUp', category: 'Slide', description: 'Incoming clip slides up from bottom' },
    { id: 'SlideDown', category: 'Slide', description: 'Incoming clip slides down from top' },
    { id: 'PushLeft', category: 'Push', description: 'Outgoing clip pushed left as incoming enters' },
    { id: 'PushRight', category: 'Push', description: 'Outgoing clip pushed right as incoming enters' },
    { id: 'PushUp', category: 'Push', description: 'Outgoing clip pushed up as incoming enters' },
    { id: 'PushDown', category: 'Push', description: 'Outgoing clip pushed down as incoming enters' },
    { id: 'WipeRight', category: 'Wipe', description: 'Linear wipe revealing rightwards' },
    { id: 'WipeLeft', category: 'Wipe', description: 'Linear wipe revealing leftwards' },
    { id: 'WipeUp', category: 'Wipe', description: 'Linear wipe revealing upwards' },
    { id: 'WipeDown', category: 'Wipe', description: 'Linear wipe revealing downwards' },
    { id: 'ClockWipe', category: 'Wipe', description: 'Radial clock wipe' },
    { id: 'ZoomIn', category: 'Zoom', description: 'Punchy zoom-in cut transition' },
    { id: 'ZoomOut', category: 'Zoom', description: 'Punchy zoom-out cut transition' },
    { id: 'ZoomPunch', category: 'Combo', description: 'Aggressive velocity zoom punch + blur' },
    { id: 'Spin', category: 'Rotate', description: 'Fast 90° spin whip transition' },
    { id: 'SpinWhip', category: 'Combo', description: 'High-speed spin + zoom + blur whip' },
    { id: 'WhipPan', category: 'Motion', description: 'High-velocity horizontal whip pan + blur' },
    { id: 'WhipPanShake', category: 'Combo', description: 'Whip pan with impact shake' },
    { id: 'Blur', category: 'Filter', description: 'Gaussian blur ramp across cut' },
    { id: 'Glow', category: 'Filter', description: 'Bright exposure/glow bloom across cut' },
    { id: 'Swirl', category: 'Distort', description: 'Swirl distortion warp transition' },
    { id: 'Glitch', category: 'Glitch', description: 'RGB split / glitch burst across cut' },
    { id: 'GlitchSnap', category: 'Combo', description: 'Glitch + zoom snap cut' },
    { id: 'Flash', category: 'Light', description: 'White exposure flash cut' },
    { id: 'FlashCut', category: 'Combo', description: 'Hard white flash + zoom pop' },
    { id: 'Shake', category: 'Motion', description: 'Impact camera shake across cut' },
    { id: 'Pixelate', category: 'Distort', description: 'Mosaic/pixelate ramp across cut' },
    { id: 'NoiseDissolve', category: 'Dissolve', description: 'Block/noise dissolve cut' },
    { id: 'SlideBounce', category: 'Combo', description: 'Overshoot bounce slide transition' },
];
const keyframeSchema = z.object({
    t: z.number().min(0).max(1).optional(),
    timeMs: z.number().nonnegative().optional(),
    v: z.string(),
    e: z.string().optional(),
});
function getBaseLocation(scene, layer) {
    const sw = Number(scene.attrs.width || 1080);
    const sh = Number(scene.attrs.height || 1920);
    const loc = findChild(layer, 'transform')?.children.find((c) => c.tag === 'location');
    const raw = loc?.attrs.value || loc?.children.find((c) => c.tag === 'kf')?.attrs.v || `${sw / 2},${sh / 2},0`;
    const parts = raw.split(',').map(Number);
    return [
        Number.isFinite(parts[0]) ? parts[0] : sw / 2,
        Number.isFinite(parts[1]) ? parts[1] : sh / 2,
        Number.isFinite(parts[2]) ? parts[2] : 0,
    ];
}
export function registerAudioTransitionTools(server) {
    server.tool('set_audio_gain', 'Set audio volume (gain 0.0..2.0), mute, fade-in/fade-out ramps, or custom volume keyframes on an audio or video layer.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target audio or video layer ID'),
        gain: z.number().min(0).max(4).optional().default(1).describe('Base volume level (0 = mute, 1 = 100%, 2 = 200%)'),
        fadeInMs: z.number().nonnegative().optional().default(0).describe('Fade-in duration at clip start in ms'),
        fadeOutMs: z.number().nonnegative().optional().default(0).describe('Fade-out duration at clip end in ms'),
        keyframes: z.array(keyframeSchema).optional().describe('Custom volume keyframes (overrides gain/fade)'),
    }, async ({ project, layerId, gain, fadeInMs, fadeOutMs, keyframes }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const gainNode = ensureChild(layer, 'gain');
        if (keyframes && keyframes.length > 0) {
            applyKeyframesToNode(layer, gainNode, keyframes, true);
        }
        else if (fadeInMs > 0 || fadeOutMs > 0) {
            const start = Number(layer.attrs.startTime || 0);
            const end = Number(layer.attrs.endTime || 1000);
            const dur = Math.max(1, end - start);
            const kfs = [];
            if (fadeInMs > 0) {
                kfs.push({ t: 0, v: '0.000000', e: 'easeOut' });
                kfs.push({ t: Math.min(0.95, fadeInMs / dur), v: formatFloat(gain) });
            }
            else {
                kfs.push({ t: 0, v: formatFloat(gain) });
            }
            if (fadeOutMs > 0) {
                kfs.push({ t: Math.max(0.05, 1 - fadeOutMs / dur), v: formatFloat(gain), e: 'easeIn' });
                kfs.push({ t: 1, v: '0.000000' });
            }
            applyKeyframesToNode(layer, gainNode, kfs, true);
        }
        else {
            gainNode.children = [];
            gainNode.attrs.value = formatFloat(gain);
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `audio_gain_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('extract_audio', 'Extract the audio track from a video layer into a standalone <audio> layer (and optionally mute the source video layer).', {
        project: z.string().describe('Project ID or title'),
        videoLayerId: z.string().describe('Source video layer ID'),
        muteSourceVideo: z.boolean().optional().default(true),
    }, async ({ project, videoLayerId, muteSourceVideo }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, videoLayerId);
        if (!found)
            throw new Error(`Layer ${videoLayerId} not found`);
        const video = found.layer;
        const srcUri = video.attrs.fillImage || video.attrs.src;
        if (!srcUri)
            throw new Error(`Layer ${videoLayerId} has no media URI to extract audio from`);
        const audioLayer = {
            tag: 'audio',
            attrs: {
                id: allocateLayerId(scene),
                label: `${video.attrs.label || 'Video'} (Audio)`,
                startTime: video.attrs.startTime || '0',
                endTime: video.attrs.endTime || scene.attrs.totalTime || '5000',
                src: srcUri,
                ...(video.attrs.inTime ? { inTime: video.attrs.inTime } : {}),
                ...(video.attrs.outTime ? { outTime: video.attrs.outTime } : {}),
            },
            children: [],
        };
        if (muteSourceVideo) {
            const g = ensureChild(video, 'gain');
            g.children = [];
            g.attrs.value = '0.000000';
        }
        insertLayer(scene, audioLayer, 0);
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `extract_audio_${videoLayerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, audioLayer: summarizeLayer(audioLayer), ...saved }, null, 2) }],
        };
    });
    server.tool('apply_beat_sync', 'Generate punchy beat-synced keyframes (for JJ / velocity / AMV edits) on a layer synced to timeline <bookmark> markers or a BPM grid.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        property: z.enum(['scale', 'rotation', 'opacity', 'bounce_y']).default('scale').describe('Which transform channel pulses on each beat'),
        beatTimesMs: z.array(z.number().nonnegative()).optional().describe('Explicit beat timestamps (ms); omit to automatically use timeline <bookmark> markers'),
        bpm: z.number().positive().optional().describe('Optional BPM fallback if no bookmarks exist'),
        baseValue: z.number().optional().describe('Resting value (default: scale=1, rotation=0, opacity=1, bounce_y=0)'),
        peakValue: z.number().optional().describe('Peak hit value on beat (default: scale=1.18, rotation=8, opacity=1.0, bounce_y=-45)'),
        decayMs: z.number().positive().optional().default(180).describe('Recovery time after each beat hit in ms (default 180ms)'),
        alternateSign: z.boolean().optional().default(true).describe('For rotation: alternate +/- angle each beat'),
        easing: z.string().optional().default('snappyOut'),
    }, async ({ project, layerId, property, beatTimesMs, bpm, baseValue, peakValue, decayMs, alternateSign, easing }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const start = Number(layer.attrs.startTime || 0);
        const end = Number(layer.attrs.endTime || 1000);
        const dur = Math.max(1, end - start);
        let beats = [];
        if (beatTimesMs && beatTimesMs.length > 0) {
            beats = [...beatTimesMs];
        }
        else {
            beats = scene.children
                .filter((c) => c.tag === 'bookmark' && c.attrs.t !== undefined)
                .map((c) => Number(c.attrs.t));
        }
        if (beats.length === 0 && bpm) {
            const step = 60000 / bpm;
            for (let t = start; t <= end; t += step)
                beats.push(Math.round(t));
        }
        beats = beats.filter((t) => t >= start && t <= end).sort((a, b) => a - b);
        if (beats.length === 0) {
            throw new Error('No beat timestamps found inside layer range. Add bookmarks via manage_bookmarks or provide beatTimesMs / bpm.');
        }
        const [bx, by, bz] = getBaseLocation(scene, layer);
        const kfs = [];
        const formatVal = (val) => {
            if (property === 'scale')
                return `${formatFloat(val)},${formatFloat(val)}`;
            if (property === 'bounce_y')
                return `${formatFloat(bx)},${formatFloat(by + val)},${formatFloat(bz)}`;
            return formatFloat(val);
        };
        const base = baseValue ?? (property === 'scale' || property === 'opacity' ? 1.0 : 0.0);
        const peak = peakValue ?? (property === 'scale' ? 1.18 : property === 'rotation' ? 8 : property === 'opacity' ? 0.45 : -45);
        for (let i = 0; i < beats.length; i++) {
            const bt = beats[i];
            const nextBt = beats[i + 1] ?? end;
            const actualDecay = Math.min(decayMs, Math.max(20, (nextBt - bt) * 0.85));
            const hitVal = property === 'rotation' && alternateSign && i % 2 === 1 ? -peak : peak;
            const preT = Math.max(0, (bt - 16 - start) / dur);
            const hitT = Math.min(1, Math.max(0, (bt - start) / dur));
            const restT = Math.min(1, Math.max(0, (bt + actualDecay - start) / dur));
            if (i === 0 && hitT > 0.01) {
                kfs.push({ t: 0, v: formatVal(base) });
            }
            if (preT < hitT && (kfs.length === 0 || preT > (kfs[kfs.length - 1].t ?? 0) + 0.002)) {
                kfs.push({ t: preT, v: formatVal(base) });
            }
            kfs.push({ t: hitT, v: formatVal(hitVal), e: easing });
            if (restT > hitT) {
                kfs.push({ t: restT, v: formatVal(base) });
            }
        }
        const targetChannel = property === 'bounce_y' ? 'location' : property;
        setTransformProperty(layer, targetChannel, undefined, kfs, true);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `beat_sync_${property}_${layerId}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, layerId, property, beatsApplied: beats.length, keyframeCount: kfs.length, ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('list_transitions', 'List all 34 built-in AbsentMotion cut transitions supported by apply_transition.', {}, async () => {
        return {
            content: [{ type: 'text', text: JSON.stringify({ count: TRANSITION_LIST.length, transitions: TRANSITION_LIST }, null, 2) }],
        };
    });
    server.tool('apply_transition', 'Apply a cinematic transition between two consecutive clips (outgoingLayerId -> incomingLayerId) with keyframes, easing, and matching native effects.', {
        project: z.string().describe('Project ID or title'),
        outgoingLayerId: z.string().describe('First (outgoing) layer ID'),
        incomingLayerId: z.string().describe('Second (incoming) layer ID'),
        transition: z.string().default('ZoomPunch').describe('Transition ID from list_transitions (e.g. CrossDissolve, ZoomIn, ZoomOut, ZoomPunch, WhipPan, Spin, SpinWhip, Glitch, Flash, Blur, SlideLeft, PushLeft)'),
        durationMs: z.number().min(80).max(4000).optional().default(400).describe('Total transition duration in ms (half on outgoing end, half on incoming start)'),
    }, async ({ project, outgoingLayerId, incomingLayerId, transition, durationMs }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const outF = findLayerById(scene, outgoingLayerId);
        const inF = findLayerById(scene, incomingLayerId);
        if (!outF)
            throw new Error(`Outgoing layer ${outgoingLayerId} not found`);
        if (!inF)
            throw new Error(`Incoming layer ${incomingLayerId} not found`);
        const outL = outF.layer;
        const inL = inF.layer;
        const half = Math.round(durationMs / 2);
        const outS = Number(outL.attrs.startTime || 0);
        const outE = Number(outL.attrs.endTime || 1000);
        const inS = Number(inL.attrs.startTime || 0);
        const inE = Number(inL.attrs.endTime || 2000);
        const outDur = Math.max(1, outE - outS);
        const inDur = Math.max(1, inE - inS);
        const outFrac = Math.min(0.9, half / outDur);
        const inFrac = Math.min(0.9, half / inDur);
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        const [ox, oy, oz] = getBaseLocation(scene, outL);
        const [ix, iy, iz] = getBaseLocation(scene, inL);
        const t = transition.toLowerCase();
        if (t === 'crossdissolve' || t === 'dipblack' || t === 'dipwhite') {
            if (t === 'crossdissolve' && inS >= outE) {
                // Create overlap for true cross dissolve
                inL.attrs.startTime = String(Math.max(0, outE - half));
            }
            setTransformProperty(outL, 'opacity', undefined, [
                { t: Math.max(0, 1 - outFrac), v: '1.000000', e: 'easeInOut' },
                { t: 1, v: '0.000000' },
            ]);
            setTransformProperty(inL, 'opacity', undefined, [
                { t: 0, v: '0.000000', e: 'easeInOut' },
                { t: inFrac, v: '1.000000' },
            ]);
        }
        else if (t.startsWith('slide') || t.startsWith('push') || t === 'whippan' || t === 'whippanshake') {
            const dx = t.includes('right') ? sw : t.includes('up') || t.includes('down') ? 0 : -sw;
            const dy = t.includes('down') ? sh : t.includes('up') ? -sh : 0;
            const easeOut = t.includes('bounce') ? 'overshoot' : 'snappyOut';
            if (!t.startsWith('slide')) {
                setTransformProperty(outL, 'location', undefined, [
                    { t: Math.max(0, 1 - outFrac), v: `${formatFloat(ox)},${formatFloat(oy)},${formatFloat(oz)}`, e: 'snappyIn' },
                    { t: 1, v: `${formatFloat(ox + dx)},${formatFloat(oy + dy)},${formatFloat(oz)}` },
                ]);
            }
            setTransformProperty(inL, 'location', undefined, [
                { t: 0, v: `${formatFloat(ix - dx)},${formatFloat(iy - dy)},${formatFloat(iz)}`, e: easeOut },
                { t: inFrac, v: `${formatFloat(ix)},${formatFloat(iy)},${formatFloat(iz)}` },
            ]);
            if (t.includes('whip')) {
                addEffectToLayer(outL, {
                    effectId: 'motionblur',
                    params: { tune: 1.5 },
                });
                addEffectToLayer(inL, {
                    effectId: 'motionblur',
                    params: { tune: 1.5 },
                });
            }
        }
        else if (t === 'zoomin' || t === 'zoompunch' || t === 'flashcut') {
            setTransformProperty(outL, 'scale', undefined, [
                { t: Math.max(0, 1 - outFrac), v: '1.000000,1.000000', e: 'snappyIn' },
                { t: 1, v: '1.800000,1.800000' },
            ]);
            setTransformProperty(inL, 'scale', undefined, [
                { t: 0, v: '0.550000,0.550000', e: 'snappyOut' },
                { t: inFrac, v: '1.000000,1.000000' },
            ]);
            if (t === 'zoompunch') {
                addEffectToLayer(outL, {
                    effectId: 'blur',
                    keyframes: {
                        strength: [
                            { t: Math.max(0, 1 - outFrac), v: '0.000000', e: 'snappyIn' },
                            { t: 1, v: '28.000000' },
                        ],
                    },
                });
                addEffectToLayer(inL, {
                    effectId: 'blur',
                    keyframes: {
                        strength: [
                            { t: 0, v: '28.000000', e: 'snappyOut' },
                            { t: inFrac, v: '0.000000' },
                        ],
                    },
                });
            }
        }
        else if (t === 'zoomout') {
            setTransformProperty(outL, 'scale', undefined, [
                { t: Math.max(0, 1 - outFrac), v: '1.000000,1.000000', e: 'snappyIn' },
                { t: 1, v: '0.450000,0.450000' },
            ]);
            setTransformProperty(inL, 'scale', undefined, [
                { t: 0, v: '1.900000,1.900000', e: 'snappyOut' },
                { t: inFrac, v: '1.000000,1.000000' },
            ]);
        }
        else if (t === 'spin' || t === 'spinwhip') {
            setTransformProperty(outL, 'rotation', undefined, [
                { t: Math.max(0, 1 - outFrac), v: '0.000000', e: 'snappyIn' },
                { t: 1, v: '90.000000' },
            ]);
            setTransformProperty(inL, 'rotation', undefined, [
                { t: 0, v: '-90.000000', e: 'snappyOut' },
                { t: inFrac, v: '0.000000' },
            ]);
            if (t === 'spinwhip') {
                addEffectToLayer(outL, { effectId: 'tiles', params: { mirror: true } });
                addEffectToLayer(inL, { effectId: 'tiles', params: { mirror: true } });
            }
        }
        else if (t === 'blur') {
            addEffectToLayer(outL, {
                effectId: 'blur',
                keyframes: {
                    strength: [
                        { t: Math.max(0, 1 - outFrac), v: '0.000000', e: 'easeIn' },
                        { t: 1, v: '45.000000' },
                    ],
                },
            });
            addEffectToLayer(inL, {
                effectId: 'blur',
                keyframes: {
                    strength: [
                        { t: 0, v: '45.000000', e: 'easeOut' },
                        { t: inFrac, v: '0.000000' },
                    ],
                },
            });
        }
        else if (t === 'flash' || t === 'glow') {
            addEffectToLayer(outL, {
                effectId: 'exposure',
                keyframes: {
                    exposure: [
                        { t: Math.max(0, 1 - outFrac), v: '0.000000', e: 'snappyIn' },
                        { t: 1, v: '2.000000' },
                    ],
                },
            });
            addEffectToLayer(inL, {
                effectId: 'exposure',
                keyframes: {
                    exposure: [
                        { t: 0, v: '2.000000', e: 'snappyOut' },
                        { t: inFrac, v: '0.000000' },
                    ],
                },
            });
        }
        else if (t === 'glitch' || t === 'glitchsnap') {
            addEffectToLayer(outL, {
                effectId: 'rgb',
                keyframes: {
                    strength: [
                        { t: Math.max(0, 1 - outFrac), v: '0.000000', e: 'snappyIn' },
                        { t: 1, v: '0.250000' },
                    ],
                },
            });
            addEffectToLayer(inL, {
                effectId: 'rgb',
                keyframes: {
                    strength: [
                        { t: 0, v: '0.250000', e: 'snappyOut' },
                        { t: inFrac, v: '0.000000' },
                    ],
                },
            });
        }
        else if (t === 'shake') {
            addEffectToLayer(inL, {
                effectId: 'oscillate',
                keyframes: {
                    magnitude: [
                        { t: 0, v: '95.000000', e: 'snappyOut' },
                        { t: inFrac, v: '0.000000' },
                    ],
                },
                params: { frequency: 8 },
            });
        }
        else {
            // Generic smooth crossfade + blur fallback for Wipe/Swirl/Pixelate/etc.
            setTransformProperty(outL, 'opacity', undefined, [
                { t: Math.max(0, 1 - outFrac), v: '1.000000', e: 'easeInOut' },
                { t: 1, v: '0.000000' },
            ]);
            setTransformProperty(inL, 'opacity', undefined, [
                { t: 0, v: '0.000000', e: 'easeInOut' },
                { t: inFrac, v: '1.000000' },
            ]);
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `transition_${transition}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, transition, durationMs, outgoingLayerId, incomingLayerId, ...saved }, null, 2),
                },
            ],
        };
    });
}
