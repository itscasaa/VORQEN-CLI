import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { addEffectToLayer, allocateLayerId, findLayerById, formatFloat, groupLayers, insertLayer, normalizeHexColor, setTransformProperty, summarizeLayer, touchScene, updateEffectOnLayer, } from '../xml/operations.js';
import { cloneNode, ensureChild, findChild } from '../xml/parser.js';
import { VISUAL_LAYER_TAGS } from '../xml/types.js';
export function registerStyleGeometryTools(server) {
    server.tool('set_crop', 'Crop a layer using AbsentMotion\'s native absent.crop effect (left/top/right/bottom 0..1, corner roundness 0..1, feather 0..100) or remove crop.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        left: z.number().min(0).max(0.99).optional().default(0),
        top: z.number().min(0).max(0.99).optional().default(0),
        right: z.number().min(0).max(0.99).optional().default(0),
        bottom: z.number().min(0).max(0.99).optional().default(0),
        radius: z.number().min(0).max(1).optional().default(0).describe('Corner roundness 0..1'),
        feather: z.number().min(0).max(100).optional().default(0).describe('Edge feather 0..100'),
        remove: z.boolean().optional().default(false).describe('If true, removes existing crop effect'),
    }, async ({ project, layerId, left, top, right, bottom, radius, feather, remove }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const effects = layer.children.filter((c) => c.tag === 'effect');
        const existingIdx = effects.findIndex((e) => e.attrs.id === 'absent.crop');
        if (remove) {
            layer.children = layer.children.filter((c) => !(c.tag === 'effect' && c.attrs.id === 'absent.crop'));
        }
        else {
            const params = { left, top, right, bottom, radius, feather };
            if (existingIdx >= 0) {
                updateEffectOnLayer(layer, existingIdx, { params });
            }
            else {
                addEffectToLayer(layer, { effectId: 'absent.crop', params });
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `crop_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('flip_layer', 'Flip a layer horizontally and/or vertically (negates scale X and/or Y across static value or all scale keyframes).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        horizontal: z.boolean().optional().default(true),
        vertical: z.boolean().optional().default(false),
    }, async ({ project, layerId, horizontal, vertical }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const transform = ensureChild(layer, 'transform');
        const scaleNode = ensureChild(transform, 'scale', { value: '1.000000,1.000000' });
        const flipPair = (val) => {
            const [sx, sy] = val.split(',').map((n) => Number(n) || 1);
            return `${formatFloat(horizontal ? -sx : sx)},${formatFloat(vertical ? -sy : sy)}`;
        };
        const kfs = scaleNode.children.filter((c) => c.tag === 'kf');
        if (kfs.length > 0) {
            for (const kf of kfs)
                kf.attrs.v = flipPair(kf.attrs.v);
        }
        else {
            scaleNode.attrs.value = flipPair(scaleNode.attrs.value || '1.000000,1.000000');
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `flip_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('fit_to_canvas', 'Center, fit, fill, or stretch a layer to match the project canvas dimensions.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        mode: z.enum(['center', 'fill', 'fit', 'stretch']).default('fill'),
    }, async ({ project, layerId, mode }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        setTransformProperty(layer, 'location', `${formatFloat(sw / 2)},${formatFloat(sh / 2)},0.000000`);
        if (mode !== 'center') {
            const sizeProp = layer.children.find((c) => c.tag === 'property' && c.attrs.name === 'size');
            if (sizeProp && sizeProp.attrs.value) {
                const [hw, hh] = sizeProp.attrs.value.split(',').map(Number);
                const lw = Math.max(1, (hw || sw / 2) * 2);
                const lh = Math.max(1, (hh || sh / 2) * 2);
                if (mode === 'stretch') {
                    setTransformProperty(layer, 'scale', `${formatFloat(sw / lw)},${formatFloat(sh / lh)}`);
                }
                else if (mode === 'fill') {
                    const s = Math.max(sw / lw, sh / lh);
                    setTransformProperty(layer, 'scale', `${formatFloat(s)},${formatFloat(s)}`);
                }
                else {
                    const s = Math.min(sw / lw, sh / lh);
                    setTransformProperty(layer, 'scale', `${formatFloat(s)},${formatFloat(s)}`);
                }
            }
            else {
                setTransformProperty(layer, 'scale', '1.000000,1.000000');
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `fit_${mode}_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, mode, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('reset_transform', 'Reset all or specific transform channels (location, scale, rotation, pivot, opacity) on a layer back to defaults.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        channels: z.array(z.enum(['location', 'scale', 'rotation', 'pivot', 'opacity'])).optional().describe('Specific channels to reset (omit to reset all)'),
    }, async ({ project, layerId, channels }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        const set = new Set(channels || ['location', 'scale', 'rotation', 'pivot', 'opacity']);
        const transform = ensureChild(layer, 'transform');
        if (set.has('location')) {
            setTransformProperty(layer, 'location', `${formatFloat(sw / 2)},${formatFloat(sh / 2)},0.000000`);
        }
        for (const ch of ['scale', 'rotation', 'pivot', 'opacity']) {
            if (set.has(ch)) {
                transform.children = transform.children.filter((c) => c.tag !== ch);
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `reset_transform_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('set_mask', 'Set blending/masking mode on a layer (normal, mask, exclude, clipping_mask) OR create a Mask Group combining a mask shape with target layers.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Primary layer ID (or mask shape ID when creating a mask group)'),
        mode: z.enum(['mask', 'exclude', 'clipping', 'normal', 'create_mask_group']),
        maskedLayerIds: z.array(z.string()).optional().describe('Target layers to clip inside layerId (only for mode="create_mask_group")'),
        groupLabel: z.string().optional().default('Mask Group'),
    }, async ({ project, layerId, mode, maskedLayerIds, groupLabel }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        if (mode === 'create_mask_group') {
            const ids = [layerId, ...(maskedLayerIds || [])];
            const group = groupLayers(scene, ids, groupLabel);
            group.attrs.blending = 'mask';
            const saved = await projectStore.saveScene(projectId, scene, { reason: `mask_group` });
            return {
                content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, group: summarizeLayer(group), ...saved }, null, 2) }],
            };
        }
        if (mode === 'normal') {
            delete found.layer.attrs.blending;
            delete found.layer.attrs.clipping;
        }
        else if (mode === 'clipping') {
            found.layer.attrs.clipping = 'true';
        }
        else {
            found.layer.attrs.blending = mode;
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `mask_${mode}_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(found.layer), ...saved }, null, 2) }],
        };
    });
    server.tool('ungroup_layer', 'Ungroup an <embedScene> group layer back into the parent timeline (shifts child layer times back to parent timeline).', {
        project: z.string().describe('Project ID or title'),
        groupLayerId: z.string().describe('ID of the <embedScene> group layer to ungroup'),
    }, async ({ project, groupLayerId }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, groupLayerId);
        if (!found)
            throw new Error(`Layer ${groupLayerId} not found`);
        if (found.layer.tag !== 'embedScene')
            throw new Error(`Layer ${groupLayerId} is <${found.layer.tag}>, not an <embedScene> group`);
        const innerScene = findChild(found.layer, 'scene');
        if (!innerScene)
            throw new Error(`Group ${groupLayerId} has no inner <scene>`);
        const groupStart = Number(found.layer.attrs.startTime || 0);
        const extracted = innerScene.children
            .filter((c) => VISUAL_LAYER_TAGS.has(c.tag))
            .map((c) => {
            const copy = cloneNode(c);
            copy.attrs.startTime = String(Math.max(0, Number(copy.attrs.startTime || 0) + groupStart));
            copy.attrs.endTime = String(Math.max(1, Number(copy.attrs.endTime || 0) + groupStart));
            return copy;
        });
        found.parentScene.children.splice(found.index, 1, ...extracted);
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `ungroup_${groupLayerId}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, ungroupedCount: extracted.length, layers: extracted.map((l) => summarizeLayer(l)), ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('set_layer_style', 'Configure rich visual styling on a shape or text layer: solid fill, linear/radial gradient fill, border/stroke, or drop shadow.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        fillType: z.enum(['color', 'gradient', 'none']).optional(),
        fillColor: z.string().optional().describe('Solid fill color (#AARRGGBB or #RRGGBB)'),
        gradient: z
            .object({
            type: z.enum(['linear', 'radial', 'sweep']).default('linear'),
            startColor: z.string(),
            endColor: z.string(),
            start: z.string().optional().default('0.000000,0.000000'),
            end: z.string().optional().default('1.000000,1.000000'),
        })
            .optional(),
        border: z
            .object({
            enabled: z.boolean().default(true),
            color: z.string().default('#ffffffff'),
            size: z.number().min(0).default(8),
            direction: z.enum(['inside', 'centered', 'outside']).default('outside'),
        })
            .optional(),
        shadow: z
            .object({
            enabled: z.boolean().default(true),
            color: z.string().default('#aa000000'),
            size: z.number().min(0).default(16),
            offsetX: z.number().default(0),
            offsetY: z.number().default(8),
        })
            .optional(),
    }, async ({ project, layerId, fillType, fillColor, gradient, border, shadow }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        if (fillType)
            layer.attrs.fillType = fillType;
        if (fillColor) {
            layer.attrs.fillType = 'color';
            const fc = ensureChild(layer, 'fillColor');
            fc.attrs.value = normalizeHexColor(fillColor);
        }
        if (gradient) {
            layer.attrs.fillType = 'gradient';
            layer.children = layer.children.filter((c) => c.tag !== 'gradient');
            layer.children.push({
                tag: 'gradient',
                attrs: {
                    type: gradient.type,
                    startColor: normalizeHexColor(gradient.startColor),
                    endColor: normalizeHexColor(gradient.endColor),
                    start: gradient.start,
                    end: gradient.end,
                },
                children: [],
            });
        }
        if (border) {
            layer.children = layer.children.filter((c) => c.tag !== 'border');
            if (border.enabled) {
                layer.children.push({
                    tag: 'border',
                    attrs: { direction: border.direction, id: '1' },
                    children: [
                        { tag: 'color', attrs: { value: normalizeHexColor(border.color) }, children: [] },
                        { tag: 'size', attrs: { value: formatFloat(border.size) }, children: [] },
                    ],
                });
            }
        }
        if (shadow) {
            layer.children = layer.children.filter((c) => c.tag !== 'shadow');
            if (shadow.enabled) {
                layer.children.push({
                    tag: 'shadow',
                    attrs: { direction: 'outside' },
                    children: [
                        { tag: 'color', attrs: { value: normalizeHexColor(shadow.color) }, children: [] },
                        { tag: 'size', attrs: { value: formatFloat(shadow.size) }, children: [] },
                        { tag: 'offset', attrs: { value: `${formatFloat(shadow.offsetX)},${formatFloat(shadow.offsetY)}` }, children: [] },
                    ],
                });
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `style_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('copy_style', 'Copy fillColor, gradient, border, shadow, and blend mode from a source layer to a target layer.', {
        project: z.string().describe('Project ID or title'),
        sourceLayerId: z.string(),
        targetLayerId: z.string(),
    }, async ({ project, sourceLayerId, targetLayerId }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const src = findLayerById(scene, sourceLayerId);
        const dst = findLayerById(scene, targetLayerId);
        if (!src)
            throw new Error(`Source layer ${sourceLayerId} not found`);
        if (!dst)
            throw new Error(`Target layer ${targetLayerId} not found`);
        const styleTags = new Set(['fillColor', 'gradient', 'border', 'shadow', 'path-stroke']);
        dst.layer.children = dst.layer.children.filter((c) => !styleTags.has(c.tag));
        for (const c of src.layer.children) {
            if (styleTags.has(c.tag))
                dst.layer.children.push(cloneNode(c));
        }
        if (src.layer.attrs.fillType && src.layer.attrs.fillType !== 'media') {
            dst.layer.attrs.fillType = src.layer.attrs.fillType;
        }
        if (src.layer.attrs.blending)
            dst.layer.attrs.blending = src.layer.attrs.blending;
        else
            delete dst.layer.attrs.blending;
        const saved = await projectStore.saveScene(projectId, scene, { reason: `copy_style_${targetLayerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, targetLayer: summarizeLayer(dst.layer), ...saved }, null, 2) }],
        };
    });
    server.tool('align_or_distribute_layers', 'Align layers to canvas edges/center (left, center_x, right, top, center_y, bottom) or distribute multiple layers evenly horizontally/vertically.', {
        project: z.string().describe('Project ID or title'),
        layerIds: z.array(z.string()).min(1),
        action: z.enum(['left', 'center_x', 'right', 'top', 'center_y', 'bottom', 'distribute_x', 'distribute_y']),
        marginPx: z.number().nonnegative().optional().default(100).describe('Margin from canvas edge in px'),
    }, async ({ project, layerIds, action, marginPx }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        const layers = layerIds.map((id) => {
            const f = findLayerById(scene, id);
            if (!f)
                throw new Error(`Layer ${id} not found`);
            return f.layer;
        });
        const getPos = (l) => {
            const loc = findChild(l, 'transform')?.children.find((c) => c.tag === 'location');
            const parts = (loc?.attrs.value || `${sw / 2},${sh / 2},0`).split(',').map(Number);
            return [parts[0] ?? sw / 2, parts[1] ?? sh / 2, parts[2] ?? 0];
        };
        if (action === 'distribute_x' || action === 'distribute_y') {
            const n = layers.length;
            const start = marginPx;
            const span = (action === 'distribute_x' ? sw : sh) - marginPx * 2;
            layers.forEach((l, i) => {
                const [x, y, z] = getPos(l);
                const v = n === 1 ? (action === 'distribute_x' ? sw / 2 : sh / 2) : start + (span * i) / (n - 1);
                setTransformProperty(l, 'location', action === 'distribute_x'
                    ? `${formatFloat(v)},${formatFloat(y)},${formatFloat(z)}`
                    : `${formatFloat(x)},${formatFloat(v)},${formatFloat(z)}`);
            });
        }
        else {
            for (const l of layers) {
                const [x, y, z] = getPos(l);
                let nx = x;
                let ny = y;
                if (action === 'left')
                    nx = marginPx;
                else if (action === 'center_x')
                    nx = sw / 2;
                else if (action === 'right')
                    nx = sw - marginPx;
                else if (action === 'top')
                    ny = marginPx;
                else if (action === 'center_y')
                    ny = sh / 2;
                else if (action === 'bottom')
                    ny = sh - marginPx;
                setTransformProperty(l, 'location', `${formatFloat(nx)},${formatFloat(ny)},${formatFloat(z)}`);
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `layout_${action}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, action, count: layers.length, ...saved }, null, 2) }],
        };
    });
    server.tool('add_light_layer', 'Add a 3D Light layer to illuminate 3D shapes and layers in AbsentMotion.', {
        project: z.string().describe('Project ID or title'),
        label: z.string().optional().default('Light 1'),
        startTime: z.number().nonnegative().optional().default(0),
        endTime: z.number().positive().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        z: z.number().optional().default(400),
        color: z.string().optional().default('#ffffffff'),
        intensity: z.number().min(0).max(5).optional().default(1),
    }, async ({ project, label, startTime, endTime, x, y, z: zPos, color, intensity }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        const layer = {
            tag: 'light',
            attrs: {
                id: allocateLayerId(scene),
                label,
                startTime: String(Math.round(startTime)),
                endTime: String(Math.round(endTime ?? Number(scene.attrs.totalTime || 5000))),
            },
            children: [
                {
                    tag: 'transform',
                    attrs: {},
                    children: [
                        { tag: 'location', attrs: { value: `${formatFloat(x ?? sw / 2)},${formatFloat(y ?? sh / 2)},${formatFloat(zPos)}` }, children: [] },
                    ],
                },
                { tag: 'property', attrs: { name: 'color', type: 'color', value: normalizeHexColor(color) }, children: [] },
                { tag: 'property', attrs: { name: 'intensity', type: 'float', value: formatFloat(intensity) }, children: [] },
            ],
        };
        insertLayer(scene, layer);
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `add_light_${layer.attrs.id}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
}
