import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { addMediaLayer, addNullOrCameraLayer, addShapeLayer, addTextLayer, duplicateLayer, findLayerById, formatFloat, groupLayers, normalizeHexColor, splitLayerAt, summarizeLayer, touchScene, } from '../xml/operations.js';
import { ensureChild } from '../xml/parser.js';
import { VISUAL_LAYER_TAGS } from '../xml/types.js';
export function registerLayerTools(server) {
    server.tool('add_shape_layer', 'Add a vector shape layer (.rect, .circle, .roundrect, .triangle, .poly, .multifoil, .arrow, .plus, etc.) to a project.', {
        project: z.string().describe('Project ID or title'),
        label: z.string().optional().describe('Layer label'),
        shape: z.string().optional().default('.rect').describe('Shape code or name (e.g. ".rect", ".circle", ".roundrect", "Polygon", "Arrow")'),
        startTime: z.number().nonnegative().optional().default(0).describe('Start time in ms'),
        endTime: z.number().positive().optional().describe('End time in ms (defaults to scene totalTime)'),
        width: z.number().positive().optional().describe('Half-width / size X'),
        height: z.number().positive().optional().describe('Half-height / size Y'),
        color: z.string().optional().default('#ff4693b4').describe('Fill color (#AARRGGBB or #RRGGBB)'),
        fillType: z.enum(['color', 'none', 'gradient']).optional().default('color'),
        x: z.number().optional().describe('X position in canvas px (defaults to center)'),
        y: z.number().optional().describe('Y position in canvas px (defaults to center)'),
        z: z.number().optional().default(0),
        scaleX: z.number().optional(),
        scaleY: z.number().optional(),
        rotation: z.number().optional(),
        opacity: z.number().min(0).max(1).optional(),
        strokeColor: z.string().optional(),
        strokeWidth: z.number().positive().optional(),
        cornerRadius: z.number().nonnegative().optional(),
        parent: z.string().optional().describe('Parent layer ID'),
        blending: z.string().optional().describe('Blend mode (e.g. "screen", "multiply", "overlay", "add")'),
        insertIndex: z.number().int().optional().describe('Optional z-order index (0=bottom)'),
    }, async ({ project, ...opts }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const layer = addShapeLayer(scene, opts);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `add_shape_${layer.attrs.id}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('add_text_layer', 'Add a text layer with font, size, color, alignment, optional stroke/shadow, and transform.', {
        project: z.string().describe('Project ID or title'),
        text: z.string().describe('Text content (supports newlines)'),
        label: z.string().optional(),
        startTime: z.number().nonnegative().optional().default(0),
        endTime: z.number().positive().optional(),
        fontSize: z.number().positive().optional().default(64),
        font: z.string().optional().describe('Font name/URI (use list_fonts to see available fonts, e.g. "imported?name=MyFont.ttf")'),
        color: z.string().optional().default('#ffffffff'),
        align: z.enum(['left', 'center', 'right']).optional().default('center'),
        x: z.number().optional(),
        y: z.number().optional(),
        z: z.number().optional().default(0),
        scaleX: z.number().optional(),
        scaleY: z.number().optional(),
        rotation: z.number().optional(),
        opacity: z.number().min(0).max(1).optional(),
        strokeColor: z.string().optional(),
        strokeWidth: z.number().positive().optional(),
        shadowColor: z.string().optional(),
        shadowSize: z.number().positive().optional(),
        parent: z.string().optional(),
        blending: z.string().optional(),
        insertIndex: z.number().int().optional(),
    }, async ({ project, ...opts }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const layer = addTextLayer(scene, opts);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `add_text_${layer.attrs.id}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('add_media_layer', 'Import an image, video, or audio file from disk into the project media folder and add it as a layer on the timeline.', {
        project: z.string().describe('Project ID or title'),
        filePath: z.string().describe('Absolute path to local image/video/audio file'),
        label: z.string().optional(),
        startTime: z.number().nonnegative().optional().default(0),
        endTime: z.number().positive().optional(),
        width: z.number().positive().optional().describe('Optional image/video width px'),
        height: z.number().positive().optional().describe('Optional image/video height px'),
        x: z.number().optional(),
        y: z.number().optional(),
        z: z.number().optional().default(0),
        scaleX: z.number().optional(),
        scaleY: z.number().optional(),
        rotation: z.number().optional(),
        opacity: z.number().min(0).max(1).optional(),
        parent: z.string().optional(),
        blending: z.string().optional(),
        insertIndex: z.number().int().optional(),
    }, async ({ project, filePath, ...opts }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const copied = projectStore.copyMediaIntoProject(projectId, filePath);
        const layer = addMediaLayer(scene, {
            ...opts,
            kind: copied.kind,
            mediaUri: copied.mediaUri,
            filename: copied.filename,
            mimeType: copied.mimeType,
            fileSize: copied.fileSize,
        });
        const saved = await projectStore.saveScene(projectId, scene, { reason: `add_media_${layer.attrs.id}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, importedMedia: copied, layer: summarizeLayer(layer), ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('add_null_or_camera_layer', 'Add a Null object (for parenting/rigging/3D movement) or a Camera layer to a project.', {
        project: z.string().describe('Project ID or title'),
        kind: z.enum(['nullobj', 'camera']).describe('"nullobj" for Null Object, "camera" for Camera'),
        label: z.string().optional(),
        startTime: z.number().nonnegative().optional().default(0),
        endTime: z.number().positive().optional(),
        x: z.number().optional(),
        y: z.number().optional(),
        z: z.number().optional().default(0),
        scaleX: z.number().optional(),
        scaleY: z.number().optional(),
        rotation: z.number().optional(),
        fov: z.number().positive().optional().describe('Field of view (camera only, default 60)'),
        parent: z.string().optional(),
        insertIndex: z.number().int().optional(),
    }, async ({ project, ...opts }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const layer = addNullOrCameraLayer(scene, opts);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `add_${opts.kind}_${layer.attrs.id}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('update_layer', 'Update layer metadata, timing (trim/move), visibility, lock, parent, blend mode, fill color, or text content/styling.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        label: z.string().optional(),
        startTime: z.number().nonnegative().optional().describe('New start time in ms'),
        endTime: z.number().positive().optional().describe('New end time in ms'),
        hidden: z.boolean().optional(),
        locked: z.boolean().optional(),
        parent: z.string().nullable().optional().describe('Parent layer ID, or null to unparent'),
        blending: z.string().nullable().optional().describe('Blend mode (e.g. "screen", "multiply", "overlay") or null for normal'),
        fillColor: z.string().optional().describe('Fill color (#AARRGGBB or #RRGGBB)'),
        text: z.string().optional().describe('New text content (for text layers)'),
        fontSize: z.number().positive().optional().describe('Font size (for text layers)'),
        font: z.string().optional().describe('Font name/URI (for text layers)'),
        align: z.enum(['left', 'center', 'right']).optional().describe('Text alignment'),
        size: z.tuple([z.number(), z.number()]).optional().describe('Shape [width, height] vec2 property'),
    }, async ({ project, layerId, ...updates }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        if (updates.label !== undefined)
            layer.attrs.label = updates.label;
        if (updates.startTime !== undefined)
            layer.attrs.startTime = String(Math.round(updates.startTime));
        if (updates.endTime !== undefined)
            layer.attrs.endTime = String(Math.round(updates.endTime));
        if (updates.hidden !== undefined) {
            if (updates.hidden)
                layer.attrs.hidden = 'true';
            else
                delete layer.attrs.hidden;
        }
        if (updates.locked !== undefined) {
            if (updates.locked)
                layer.attrs.locked = 'true';
            else
                delete layer.attrs.locked;
        }
        if (updates.parent !== undefined) {
            if (updates.parent === null || updates.parent === '')
                delete layer.attrs.parent;
            else
                layer.attrs.parent = updates.parent;
        }
        if (updates.blending !== undefined) {
            if (updates.blending === null || updates.blending === '' || updates.blending === 'normal') {
                delete layer.attrs.blending;
            }
            else {
                layer.attrs.blending = updates.blending;
            }
        }
        if (updates.fillColor !== undefined) {
            const fc = ensureChild(layer, 'fillColor');
            fc.attrs.value = normalizeHexColor(updates.fillColor);
        }
        if (updates.text !== undefined) {
            const content = ensureChild(layer, 'content');
            content.text = updates.text;
        }
        if (updates.fontSize !== undefined)
            layer.attrs.size = formatFloat(updates.fontSize);
        if (updates.font !== undefined)
            layer.attrs.font = updates.font;
        if (updates.align !== undefined)
            layer.attrs.align = updates.align;
        if (updates.size !== undefined) {
            let sizeProp = layer.children.find((c) => c.tag === 'property' && c.attrs.name === 'size');
            if (!sizeProp) {
                sizeProp = { tag: 'property', attrs: { name: 'size', type: 'vec2' }, children: [] };
                layer.children.push(sizeProp);
            }
            sizeProp.attrs.value = `${formatFloat(updates.size[0])},${formatFloat(updates.size[1])}`;
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `update_layer_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('delete_layer', 'Remove a layer from a project by its ID (auto-backed up before removal).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Layer ID to remove'),
    }, async ({ project, layerId }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        found.parentScene.children.splice(found.index, 1);
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `delete_layer_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, deletedLayerId: layerId, ...saved }, null, 2) }],
        };
    });
    server.tool('duplicate_layer', 'Duplicate a layer (with all its transforms, keyframes, and effects) with optional time offset.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Layer ID to duplicate'),
        labelSuffix: z.string().optional().default(' Copy'),
        timeOffsetMs: z.number().optional().default(0).describe('Shift duplicated layer start/end by this many ms'),
    }, async ({ project, layerId, labelSuffix, timeOffsetMs }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const copy = duplicateLayer(scene, layerId, labelSuffix, timeOffsetMs);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `duplicate_layer_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(copy), ...saved }, null, 2) }],
        };
    });
    server.tool('split_layer', 'Split a layer into two consecutive layers at a specific timestamp (ms).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Layer ID to split'),
        splitTimeMs: z.number().describe('Timestamp in ms where the layer will be cut'),
    }, async ({ project, layerId, splitTimeMs }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const { left, right } = splitLayerAt(scene, layerId, splitTimeMs);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `split_layer_${layerId}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, left: summarizeLayer(left), right: summarizeLayer(right), ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('reorder_layer', 'Move a layer to a new z-order index (0 = bottom-most background layer, higher = on top).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Layer ID to move'),
        newIndex: z.number().int().min(0).describe('Target visual layer z-index (0 = bottom)'),
    }, async ({ project, layerId, newIndex }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const container = found.parentScene;
        const [removed] = container.children.splice(found.index, 1);
        const visualIndices = [];
        container.children.forEach((c, idx) => {
            if (VISUAL_LAYER_TAGS.has(c.tag))
                visualIndices.push(idx);
        });
        if (newIndex <= 0) {
            const first = visualIndices[0] ?? container.children.length;
            container.children.splice(first, 0, removed);
        }
        else if (newIndex >= visualIndices.length) {
            container.children.push(removed);
        }
        else {
            container.children.splice(visualIndices[newIndex], 0, removed);
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `reorder_layer_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layerId, newIndex, ...saved }, null, 2) }],
        };
    });
    server.tool('group_layers', 'Group multiple layers into an embedded pre-composition (<embedScene>).', {
        project: z.string().describe('Project ID or title'),
        layerIds: z.array(z.string()).min(1).describe('Layer IDs to group together'),
        label: z.string().optional().default('Group').describe('Group name'),
    }, async ({ project, layerIds, label }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const group = groupLayers(scene, layerIds, label);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `group_layers` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, group: summarizeLayer(group), ...saved }, null, 2) }],
        };
    });
}
