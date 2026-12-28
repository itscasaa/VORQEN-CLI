import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { findLayerById, formatFloat, setTransformProperty, summarizeLayer } from '../xml/operations.js';
const keyframeSchema = z.object({
    t: z.number().min(0).max(1).optional().describe('Normalized layer time 0.0..1.0 (use either t or timeMs)'),
    timeMs: z.number().nonnegative().optional().describe('Absolute timeline timestamp in ms (converted to t automatically)'),
    v: z.string().describe('Value string (location: "x,y,z", scale: "sx,sy", rotation: "deg", opacity: "0..1", pivot: "px,py")'),
    e: z.string().optional().describe('Easing preset name (easeIn, easeOut, easeInOut, snappyOut, snappyIn, overshoot, bounceBack, expoOut, step) or raw "cubicBezier x1 y1 x2 y2"'),
});
export function registerAnimationTools(server) {
    server.tool('set_transform', 'Set static transform values (position x/y/z, scaleX/scaleY, rotation, pivot, opacity) on a layer.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        x: z.number().optional(),
        y: z.number().optional(),
        z: z.number().optional(),
        scaleX: z.number().optional(),
        scaleY: z.number().optional(),
        rotation: z.number().optional().describe('Rotation in degrees'),
        pivotX: z.number().optional(),
        pivotY: z.number().optional(),
        opacity: z.number().min(0).max(1).optional(),
    }, async ({ project, layerId, x, y, z: zPos, scaleX, scaleY, rotation, pivotX, pivotY, opacity }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        if (x !== undefined || y !== undefined || zPos !== undefined) {
            const cx = Number(scene.attrs.width || 1080) / 2;
            const cy = Number(scene.attrs.height || 1920) / 2;
            setTransformProperty(layer, 'location', `${formatFloat(x ?? cx)},${formatFloat(y ?? cy)},${formatFloat(zPos ?? 0)}`);
        }
        if (scaleX !== undefined || scaleY !== undefined) {
            setTransformProperty(layer, 'scale', `${formatFloat(scaleX ?? scaleY ?? 1)},${formatFloat(scaleY ?? scaleX ?? 1)}`);
        }
        if (rotation !== undefined) {
            setTransformProperty(layer, 'rotation', formatFloat(rotation));
        }
        if (pivotX !== undefined || pivotY !== undefined) {
            setTransformProperty(layer, 'pivot', `${formatFloat(pivotX ?? 0)},${formatFloat(pivotY ?? 0)}`);
        }
        if (opacity !== undefined) {
            setTransformProperty(layer, 'opacity', formatFloat(opacity));
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `set_transform_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('set_transform_keyframes', 'Set or merge keyframe animations with easing curves on a layer transform property (location, scale, rotation, pivot, or opacity).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        property: z.enum(['location', 'scale', 'rotation', 'pivot', 'opacity']).describe('Transform channel to animate'),
        keyframes: z.array(keyframeSchema).min(1).describe('Ordered keyframes with t (0..1) or timeMs, value string v, and optional easing e'),
        replace: z.boolean().optional().default(true).describe('Replace existing keyframes (true) or merge with existing (false)'),
    }, async ({ project, layerId, property, keyframes, replace }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        setTransformProperty(found.layer, property, undefined, keyframes, replace);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `kf_${property}_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(found.layer), ...saved }, null, 2) }],
        };
    });
    server.tool('apply_motion_preset', 'Apply a ready-made motion graphics animation preset (fade_in, fade_out, pop_in, slide_in_bottom, slide_in_top, slide_in_left, slide_in_right, zoom_in_punch, zoom_out_punch, spin_in) to a layer.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        preset: z.enum([
            'fade_in',
            'fade_out',
            'pop_in',
            'slide_in_bottom',
            'slide_in_top',
            'slide_in_left',
            'slide_in_right',
            'zoom_in_punch',
            'zoom_out_punch',
            'spin_in',
        ]),
        durationMs: z.number().positive().optional().default(450).describe('Animation duration in ms (default 450)'),
        easing: z.string().optional().default('snappyOut').describe('Easing curve preset or cubicBezier string'),
        intensity: z.number().positive().optional().default(1).describe('Motion distance/scale multiplier (default 1.0)'),
    }, async ({ project, layerId, preset, durationMs, easing, intensity }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const start = Number(layer.attrs.startTime || 0);
        const end = Number(layer.attrs.endTime || 1000);
        const dur = Math.max(1, end - start);
        const frac = Math.min(1, durationMs / dur);
        // Determine current base position
        const sceneW = Number(scene.attrs.width || 1080);
        const sceneH = Number(scene.attrs.height || 1920);
        const locNode = layer.children.find((c) => c.tag === 'transform')?.children.find((c) => c.tag === 'location');
        const locParts = (locNode?.attrs.value || `${sceneW / 2},${sceneH / 2},0`).split(',').map(Number);
        const bx = Number.isFinite(locParts[0]) ? locParts[0] : sceneW / 2;
        const by = Number.isFinite(locParts[1]) ? locParts[1] : sceneH / 2;
        const bz = Number.isFinite(locParts[2]) ? locParts[2] : 0;
        switch (preset) {
            case 'fade_in':
                setTransformProperty(layer, 'opacity', undefined, [
                    { t: 0, v: '0.000000', e: easing },
                    { t: frac, v: '1.000000' },
                ]);
                break;
            case 'fade_out':
                setTransformProperty(layer, 'opacity', undefined, [
                    { t: Math.max(0, 1 - frac), v: '1.000000', e: easing },
                    { t: 1, v: '0.000000' },
                ]);
                break;
            case 'pop_in':
                setTransformProperty(layer, 'scale', undefined, [
                    { t: 0, v: '0.000000,0.000000', e: 'overshoot' },
                    { t: frac, v: `${formatFloat(1 * intensity)},${formatFloat(1 * intensity)}` },
                ]);
                setTransformProperty(layer, 'opacity', undefined, [
                    { t: 0, v: '0.000000', e: 'easeOut' },
                    { t: Math.min(1, frac * 0.4), v: '1.000000' },
                ]);
                break;
            case 'slide_in_bottom':
                setTransformProperty(layer, 'location', undefined, [
                    { t: 0, v: `${formatFloat(bx)},${formatFloat(by + 280 * intensity)},${formatFloat(bz)}`, e: easing },
                    { t: frac, v: `${formatFloat(bx)},${formatFloat(by)},${formatFloat(bz)}` },
                ]);
                setTransformProperty(layer, 'opacity', undefined, [
                    { t: 0, v: '0.000000', e: easing },
                    { t: Math.min(1, frac * 0.6), v: '1.000000' },
                ]);
                break;
            case 'slide_in_top':
                setTransformProperty(layer, 'location', undefined, [
                    { t: 0, v: `${formatFloat(bx)},${formatFloat(by - 280 * intensity)},${formatFloat(bz)}`, e: easing },
                    { t: frac, v: `${formatFloat(bx)},${formatFloat(by)},${formatFloat(bz)}` },
                ]);
                setTransformProperty(layer, 'opacity', undefined, [
                    { t: 0, v: '0.000000', e: easing },
                    { t: Math.min(1, frac * 0.6), v: '1.000000' },
                ]);
                break;
            case 'slide_in_left':
                setTransformProperty(layer, 'location', undefined, [
                    { t: 0, v: `${formatFloat(bx - 320 * intensity)},${formatFloat(by)},${formatFloat(bz)}`, e: easing },
                    { t: frac, v: `${formatFloat(bx)},${formatFloat(by)},${formatFloat(bz)}` },
                ]);
                break;
            case 'slide_in_right':
                setTransformProperty(layer, 'location', undefined, [
                    { t: 0, v: `${formatFloat(bx + 320 * intensity)},${formatFloat(by)},${formatFloat(bz)}`, e: easing },
                    { t: frac, v: `${formatFloat(bx)},${formatFloat(by)},${formatFloat(bz)}` },
                ]);
                break;
            case 'zoom_in_punch':
                setTransformProperty(layer, 'scale', undefined, [
                    { t: 0, v: `${formatFloat(1.35 * intensity)},${formatFloat(1.35 * intensity)}`, e: easing },
                    { t: frac, v: '1.000000,1.000000' },
                ]);
                break;
            case 'zoom_out_punch':
                setTransformProperty(layer, 'scale', undefined, [
                    { t: 0, v: `${formatFloat(0.75 / intensity)},${formatFloat(0.75 / intensity)}`, e: easing },
                    { t: frac, v: '1.000000,1.000000' },
                ]);
                break;
            case 'spin_in':
                setTransformProperty(layer, 'rotation', undefined, [
                    { t: 0, v: formatFloat(-90 * intensity), e: easing },
                    { t: frac, v: '0.000000' },
                ]);
                setTransformProperty(layer, 'scale', undefined, [
                    { t: 0, v: '0.200000,0.200000', e: easing },
                    { t: frac, v: '1.000000,1.000000' },
                ]);
                break;
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `preset_${preset}_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, preset, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
}
