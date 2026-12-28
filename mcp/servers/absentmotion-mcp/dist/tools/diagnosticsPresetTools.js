import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PATHS } from '../config.js';
import { catalog } from '../catalog/catalog.js';
import { projectStore } from '../store/projectStore.js';
import { addEffectToLayer, findLayerById, formatFloat, getLayers, normalizeHexColor, setTransformProperty, summarizeLayer, touchScene, } from '../xml/operations.js';
import { ensureChild, findChild, parseXml, serializeXml } from '../xml/parser.js';
import { renderFrameHeadless } from '../bridge/jvmRunner.js';
import { VISUAL_LAYER_TAGS } from '../xml/types.js';
function getPresetsDir() {
    const dir = path.join(PATHS.filesDir, 'mcp_presets');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
function getPalettesFile() {
    const dir = path.join(PATHS.filesDir, 'mcp_presets');
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, 'palettes.json');
}
function uriToLocalPath(uri) {
    if (!uri || !uri.startsWith('file:'))
        return null;
    try {
        const normalized = uri.replace(/^file:\/([A-Za-z]:)/, 'file:///$1');
        return decodeURIComponent(new URL(normalized).pathname).replace(/^\/([A-Za-z]:)/, '$1');
    }
    catch {
        return null;
    }
}
export function registerDiagnosticsPresetTools(server) {
    server.tool('audit_project', 'Run a comprehensive health check on a project: detects missing media files, unused <media> entries, broken parent IDs, duplicate layer IDs, zero-duration layers, and unknown effect IDs.', {
        project: z.string().describe('Project ID or title'),
    }, async ({ project }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const referencedUris = new Set();
        const layerIds = new Set();
        const duplicateIds = [];
        const brokenParents = [];
        const zeroDurationLayers = [];
        const unknownEffects = [];
        const missingMedia = [];
        const unusedMedia = [];
        const allLayers = [];
        function walk(node) {
            if (VISUAL_LAYER_TAGS.has(node.tag)) {
                allLayers.push(node);
                const id = node.attrs.id;
                if (id) {
                    if (layerIds.has(id))
                        duplicateIds.push(id);
                    layerIds.add(id);
                }
                if (node.attrs.fillImage)
                    referencedUris.add(node.attrs.fillImage);
                if (node.attrs.src)
                    referencedUris.add(node.attrs.src);
                const s = Number(node.attrs.startTime || 0);
                const e = Number(node.attrs.endTime || 0);
                if (e <= s)
                    zeroDurationLayers.push(id || node.tag);
                for (const eff of node.children.filter((c) => c.tag === 'effect')) {
                    const effId = eff.attrs.id || '';
                    if (effId && !catalog.getEffect(effId)) {
                        unknownEffects.push({ layerId: id || '?', effectId: effId });
                    }
                }
            }
            for (const ch of node.children)
                walk(ch);
        }
        walk(scene);
        for (const l of allLayers) {
            if (l.attrs.parent && !layerIds.has(l.attrs.parent)) {
                brokenParents.push({ layerId: l.attrs.id, parent: l.attrs.parent });
            }
        }
        for (const m of scene.children.filter((c) => c.tag === 'media')) {
            const uri = m.attrs.uri || '';
            const local = uriToLocalPath(uri);
            if (local && !fs.existsSync(local)) {
                missingMedia.push({ uri, expectedPath: local });
            }
            if (uri && !referencedUris.has(uri)) {
                unusedMedia.push(uri);
            }
        }
        const healthy = missingMedia.length === 0 &&
            brokenParents.length === 0 &&
            duplicateIds.length === 0 &&
            zeroDurationLayers.length === 0;
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({
                        projectId,
                        healthy,
                        totalLayers: allLayers.length,
                        missingMedia,
                        unusedMedia,
                        brokenParents,
                        duplicateIds,
                        zeroDurationLayers,
                        unknownEffects,
                    }, null, 2),
                },
            ],
        };
    });
    server.tool('relink_media', 'Replace an old/missing media URI in a project with a new local file (copies the new file into project media folder and updates <media> and all referencing layers).', {
        project: z.string().describe('Project ID or title'),
        oldUriOrFilename: z.string().describe('Old media URI or filename substring to replace'),
        newFilePath: z.string().describe('Absolute path to the replacement local media file'),
    }, async ({ project, oldUriOrFilename, newFilePath }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const copied = projectStore.copyMediaIntoProject(projectId, newFilePath);
        const needle = oldUriOrFilename.toLowerCase();
        let updatedRefs = 0;
        function replaceWalk(node) {
            for (const attr of ['uri', 'fillImage', 'src']) {
                const val = node.attrs[attr];
                if (val && val.toLowerCase().includes(needle)) {
                    node.attrs[attr] = copied.mediaUri;
                    if (node.tag === 'media') {
                        node.attrs.filename = copied.filename;
                        node.attrs.title = copied.filename;
                        node.attrs.type = copied.mimeType;
                        node.attrs.size = String(copied.fileSize);
                    }
                    updatedRefs++;
                }
            }
            for (const ch of node.children)
                replaceWalk(ch);
        }
        replaceWalk(scene);
        if (updatedRefs === 0) {
            throw new Error(`No media references matched "${oldUriOrFilename}"`);
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: 'relink_media' });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, updatedRefs, newMedia: copied, ...saved }, null, 2) }],
        };
    });
    server.tool('cleanup_unused_media', 'Remove unreferenced <media> declarations from a project XML to keep the project clean.', {
        project: z.string().describe('Project ID or title'),
    }, async ({ project }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const used = new Set();
        function collect(n) {
            if (n.attrs.fillImage)
                used.add(n.attrs.fillImage);
            if (n.attrs.src)
                used.add(n.attrs.src);
            for (const c of n.children)
                collect(c);
        }
        collect(scene);
        const before = scene.children.length;
        scene.children = scene.children.filter((c) => !(c.tag === 'media' && c.attrs.uri && !used.has(c.attrs.uri)));
        const removed = before - scene.children.length;
        const saved = await projectStore.saveScene(projectId, scene, { reason: 'cleanup_unused_media' });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, removedMediaDeclarations: removed, ...saved }, null, 2) }],
        };
    });
    server.tool('search_layers', 'Search and filter layers inside a project by label, tag type, text content, effect ID, parent ID, or active timestamp.', {
        project: z.string().describe('Project ID or title'),
        query: z.string().optional().describe('Matches label or text content'),
        tag: z.enum(['shape', 'text', 'audio', 'nullobj', 'camera', 'light', 'embedScene']).optional(),
        effectId: z.string().optional().describe('Filter layers that have this effect ID'),
        activeAtMs: z.number().nonnegative().optional().describe('Only layers visible at this timestamp (ms)'),
        parentId: z.string().optional(),
    }, async ({ project, query, tag, effectId, activeAtMs, parentId }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const q = query?.toLowerCase();
        const fx = effectId?.toLowerCase();
        const matches = getLayers(scene)
            .map((l, idx) => ({ l, idx }))
            .filter(({ l }) => {
            if (tag && l.tag !== tag)
                return false;
            if (parentId && l.attrs.parent !== parentId)
                return false;
            if (activeAtMs !== undefined) {
                const s = Number(l.attrs.startTime || 0);
                const e = Number(l.attrs.endTime || 0);
                if (activeAtMs < s || activeAtMs > e)
                    return false;
            }
            if (fx) {
                const has = l.children.some((c) => c.tag === 'effect' && (c.attrs.id || '').toLowerCase().includes(fx));
                if (!has)
                    return false;
            }
            if (q) {
                const lbl = (l.attrs.label || '').toLowerCase();
                const txt = (findChild(l, 'content')?.text || '').toLowerCase();
                if (!lbl.includes(q) && !txt.includes(q))
                    return false;
            }
            return true;
        })
            .map(({ l, idx }) => summarizeLayer(l, idx));
        return {
            content: [{ type: 'text', text: JSON.stringify({ projectId, count: matches.length, layers: matches }, null, 2) }],
        };
    });
    server.tool('batch_modify_layers', 'Apply bulk operations across multiple layers in ONE atomic save & backup (shift time, toggle hidden/locked, set parent, set blending, set opacity, or add an effect).', {
        project: z.string().describe('Project ID or title'),
        layerIds: z.array(z.string()).min(1).describe('Target layer IDs'),
        shiftTimeMs: z.number().optional().describe('Shift startTime & endTime by this delta (ms)'),
        hidden: z.boolean().optional(),
        locked: z.boolean().optional(),
        parent: z.string().nullable().optional(),
        blending: z.string().nullable().optional(),
        opacity: z.number().min(0).max(1).optional(),
        addEffectId: z.string().optional().describe('Optional effect ID to add to every listed layer'),
        addEffectParams: z.record(z.unknown()).optional(),
    }, async ({ project, layerIds, shiftTimeMs, hidden, locked, parent, blending, opacity, addEffectId, addEffectParams }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        let modified = 0;
        for (const id of layerIds) {
            const found = findLayerById(scene, id);
            if (!found)
                continue;
            const l = found.layer;
            modified++;
            if (shiftTimeMs !== undefined && shiftTimeMs !== 0) {
                const s = Math.max(0, Number(l.attrs.startTime || 0) + Math.round(shiftTimeMs));
                const e = Math.max(s + 1, Number(l.attrs.endTime || 0) + Math.round(shiftTimeMs));
                l.attrs.startTime = String(s);
                l.attrs.endTime = String(e);
            }
            if (hidden !== undefined) {
                if (hidden)
                    l.attrs.hidden = 'true';
                else
                    delete l.attrs.hidden;
            }
            if (locked !== undefined) {
                if (locked)
                    l.attrs.locked = 'true';
                else
                    delete l.attrs.locked;
            }
            if (parent !== undefined) {
                if (parent === null || parent === '')
                    delete l.attrs.parent;
                else
                    l.attrs.parent = parent;
            }
            if (blending !== undefined) {
                if (blending === null || blending === '' || blending === 'normal')
                    delete l.attrs.blending;
                else
                    l.attrs.blending = blending;
            }
            if (opacity !== undefined) {
                setTransformProperty(l, 'opacity', formatFloat(opacity));
            }
            if (addEffectId) {
                addEffectToLayer(l, { effectId: addEffectId, params: addEffectParams });
            }
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `batch_modify_${modified}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, modifiedCount: modified, ...saved }, null, 2) }],
        };
    });
    server.tool('save_layer_preset', 'Save a layer\'s effects, transform animations, and style as a reusable preset that can be applied to any layer in any project.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Source layer ID'),
        presetName: z.string().min(1).describe('Name for the saved preset'),
        includeTransform: z.boolean().optional().default(true),
        includeEffects: z.boolean().optional().default(true),
        includeStyle: z.boolean().optional().default(true),
    }, async ({ project, layerId, presetName, includeTransform, includeEffects, includeStyle }) => {
        const { scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const safeName = presetName.replace(/[^a-zA-Z0-9_-]/g, '_');
        const presetData = {
            name: presetName,
            createdAt: new Date().toISOString(),
            transformXml: includeTransform && findChild(found.layer, 'transform') ? serializeXml(findChild(found.layer, 'transform'), false) : null,
            effectsXml: includeEffects
                ? found.layer.children.filter((c) => c.tag === 'effect').map((e) => serializeXml(e, false))
                : [],
            styleXml: includeStyle
                ? found.layer.children
                    .filter((c) => ['fillColor', 'gradient', 'border', 'shadow'].includes(c.tag))
                    .map((s) => serializeXml(s, false))
                : [],
        };
        const filePath = path.join(getPresetsDir(), `${safeName}.json`);
        fs.writeFileSync(filePath, JSON.stringify(presetData, null, 2), 'utf8');
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, presetName, filePath, effectsSaved: presetData.effectsXml.length }, null, 2) }],
        };
    });
    server.tool('list_saved_presets', 'List all reusable MCP layer presets saved via save_layer_preset.', {}, async () => {
        const dir = getPresetsDir();
        const presets = fs
            .readdirSync(dir)
            .filter((f) => f.endsWith('.json') && f !== 'palettes.json')
            .map((f) => {
            const data = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
            return {
                file: f,
                name: data.name || path.basename(f, '.json'),
                createdAt: data.createdAt,
                hasTransform: Boolean(data.transformXml),
                effectsCount: Array.isArray(data.effectsXml) ? data.effectsXml.length : 0,
                stylesCount: Array.isArray(data.styleXml) ? data.styleXml.length : 0,
            };
        });
        return { content: [{ type: 'text', text: JSON.stringify({ count: presets.length, presets }, null, 2) }] };
    });
    server.tool('apply_saved_preset', 'Apply a saved reusable preset onto one or multiple target layers in any project.', {
        project: z.string().describe('Target project ID or title'),
        layerIds: z.array(z.string()).min(1).describe('Target layer IDs'),
        presetName: z.string().describe('Preset name or filename'),
        replaceEffects: z.boolean().optional().default(false),
    }, async ({ project, layerIds, presetName, replaceEffects }) => {
        const dir = getPresetsDir();
        const safeName = presetName.endsWith('.json') ? presetName : `${presetName.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
        const filePath = path.join(dir, safeName);
        if (!fs.existsSync(filePath))
            throw new Error(`Preset not found: ${presetName}`);
        const preset = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const { projectId, scene } = await projectStore.loadScene(project);
        let applied = 0;
        for (const id of layerIds) {
            const found = findLayerById(scene, id);
            if (!found)
                continue;
            const l = found.layer;
            applied++;
            if (preset.transformXml) {
                l.children = l.children.filter((c) => c.tag !== 'transform');
                l.children.unshift(parseXml(preset.transformXml));
            }
            if (Array.isArray(preset.effectsXml) && preset.effectsXml.length > 0) {
                if (replaceEffects)
                    l.children = l.children.filter((c) => c.tag !== 'effect');
                const insertIdx = l.children.findIndex((c) => c.tag === 'property');
                const effNodes = preset.effectsXml.map((x) => parseXml(x));
                if (insertIdx === -1)
                    l.children.push(...effNodes);
                else
                    l.children.splice(insertIdx, 0, ...effNodes);
            }
            if (Array.isArray(preset.styleXml) && preset.styleXml.length > 0) {
                const styleTags = new Set(['fillColor', 'gradient', 'border', 'shadow']);
                l.children = l.children.filter((c) => !styleTags.has(c.tag));
                for (const sx of preset.styleXml)
                    l.children.push(parseXml(sx));
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `apply_preset_${presetName}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, presetName, appliedCount: applied, ...saved }, null, 2) }],
        };
    });
    server.tool('manage_palettes', 'Manage reusable color palettes (list, save, or apply a palette of colors across multiple layers in a project).', {
        action: z.enum(['list', 'save', 'apply']),
        paletteName: z.string().optional(),
        colors: z.array(z.string()).optional().describe('Array of hex colors (for save or direct apply)'),
        project: z.string().optional().describe('Target project ID or title (for apply)'),
        layerIds: z.array(z.string()).optional().describe('Target layer IDs to colorize (for apply)'),
    }, async ({ action, paletteName, colors, project, layerIds }) => {
        const pFile = getPalettesFile();
        const store = fs.existsSync(pFile)
            ? JSON.parse(fs.readFileSync(pFile, 'utf8'))
            : {
                cyberpunk: ['#ff0f172a', '#ffec4899', '#ff06b6d4', '#fffacc15', '#ffffffff'],
                sunset_warm: ['#ff1e1b4b', '#fff97316', '#fff43f5e', '#fffde047', '#ffffedd5'],
                minimal_dark: ['#ff09090b', '#ff18181b', '#ff27272a', '#ffa1a1aa', '#fffafafa'],
            };
        if (action === 'list') {
            return { content: [{ type: 'text', text: JSON.stringify(store, null, 2) }] };
        }
        if (action === 'save') {
            if (!paletteName || !colors || colors.length === 0)
                throw new Error('paletteName and colors[] are required for save');
            store[paletteName] = colors.map(normalizeHexColor);
            fs.writeFileSync(pFile, JSON.stringify(store, null, 2), 'utf8');
            return { content: [{ type: 'text', text: JSON.stringify({ ok: true, paletteName, colors: store[paletteName] }, null, 2) }] };
        }
        // Apply palette
        if (!project || !layerIds || layerIds.length === 0)
            throw new Error('project and layerIds[] are required for apply');
        const palette = colors?.map(normalizeHexColor) || (paletteName ? store[paletteName] : undefined);
        if (!palette || palette.length === 0)
            throw new Error(`Palette "${paletteName}" not found`);
        const { projectId, scene } = await projectStore.loadScene(project);
        layerIds.forEach((id, i) => {
            const found = findLayerById(scene, id);
            if (!found)
                return;
            const fc = ensureChild(found.layer, 'fillColor');
            fc.attrs.value = palette[i % palette.length];
        });
        const saved = await projectStore.saveScene(projectId, scene, { reason: `palette_${paletteName || 'custom'}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, appliedTo: layerIds.length, palette, ...saved }, null, 2) }],
        };
    });
    server.tool('render_storyboard', 'Render multiple preview frames evenly spaced across a project (or custom timestamps) so AI can visually inspect the entire animation sequence in one call.', {
        project: z.string().describe('Project ID or title'),
        count: z.number().int().min(2).max(8).optional().default(4).describe('Number of evenly-spaced frames to render (2..8)'),
        timesMs: z.array(z.number().nonnegative()).max(8).optional().describe('Optional explicit list of timestamps (ms)'),
        width: z.number().int().min(120).max(1080).optional().default(360).describe('Preview width per frame (default 360px for fast multi-frame review)'),
        returnImages: z.boolean().optional().default(true).describe('Return inline PNG images so vision AI sees all frames'),
    }, async ({ project, count, timesMs, width, returnImages }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const xmlPath = projectStore.getProjectXmlPath(projectId);
        const total = Math.max(100, Number(scene.attrs.totalTime || 2000));
        const stamps = timesMs && timesMs.length > 0
            ? timesMs.map((t) => Math.round(t))
            : Array.from({ length: count }, (_, i) => Math.round((total * i) / Math.max(1, count - 1)));
        const rendered = [];
        const content = [];
        for (const t of stamps) {
            const outPath = path.join(PATHS.exportCacheDir, `mcp_story_${projectId}_${t}ms.png`);
            await renderFrameHeadless({ xmlPath, outputPath: outPath, timeMs: t, width, height: 0, accurateBlur: false });
            const stat = fs.statSync(outPath);
            rendered.push({ timeMs: t, outputPath: outPath, bytes: stat.size });
            if (returnImages && stat.size <= 4 * 1024 * 1024) {
                content.push({ type: 'image', data: fs.readFileSync(outPath).toString('base64'), mimeType: 'image/png' });
            }
        }
        content.unshift({
            type: 'text',
            text: JSON.stringify({ ok: true, projectId, frameCount: rendered.length, frames: rendered }, null, 2),
        });
        return { content };
    });
}
