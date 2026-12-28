import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { addEffectToLayer, addNullOrCameraLayer, allocateLayerId, buildTransformNode, findLayerById, formatFloat, insertLayer, normalizeHexColor, setTransformProperty, summarizeLayer, touchScene, } from '../xml/operations.js';
import { ensureChild, findChild, parseXml } from '../xml/parser.js';
export function registerVectorCameraTools(server) {
    server.tool('add_vector_path_layer', 'Add a custom SVG vector path layer (<shape s=".path"><path d="..." /></shape>) with optional fill, stroke, and animated trim-path reveal.', {
        project: z.string().describe('Project ID or title'),
        pathData: z.string().describe('SVG path "d" attribute string (e.g. "M -200 0 L 0 -200 L 200 0 Z")'),
        label: z.string().optional().default('Vector Path'),
        startTime: z.number().nonnegative().optional().default(0),
        endTime: z.number().positive().optional(),
        fillColor: z.string().nullable().optional().default(null).describe('Fill color (#AARRGGBB or #RRGGBB), or null for stroke-only'),
        strokeColor: z.string().optional().default('#ffffffff'),
        strokeWidth: z.number().positive().optional().default(12),
        strokeCap: z.enum(['butt', 'round', 'square']).optional().default('round'),
        strokeJoin: z.enum(['miter', 'round', 'bevel']).optional().default('round'),
        animateTrimRevealMs: z.number().positive().optional().describe('If set, animates stroke drawing reveal from 0% to 100% over this many ms'),
        x: z.number().optional(),
        y: z.number().optional(),
        z: z.number().optional().default(0),
        parent: z.string().optional(),
    }, async ({ project, pathData, label, startTime, endTime, fillColor, strokeColor, strokeWidth, strokeCap, strokeJoin, animateTrimRevealMs, x, y, z: zPos, parent, }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const id = allocateLayerId(scene);
        const end = endTime ?? Number(scene.attrs.totalTime || 5000);
        const children = [buildTransformNode(scene, { x, y, z: zPos })];
        if (fillColor) {
            children.push({ tag: 'fillColor', attrs: { value: normalizeHexColor(fillColor) }, children: [] });
        }
        children.push({
            tag: 'path-stroke',
            attrs: {
                direction: 'centered',
                enabled: 'true',
                cap: strokeCap,
                join: strokeJoin,
                'end-size': '1.000000',
            },
            children: [
                { tag: 'color', attrs: { value: normalizeHexColor(strokeColor) }, children: [] },
                { tag: 'size', attrs: { value: formatFloat(strokeWidth) }, children: [] },
            ],
        });
        children.push({
            tag: 'path',
            attrs: { d: pathData },
            children: [],
        });
        const layer = {
            tag: 'shape',
            attrs: {
                id,
                label,
                startTime: String(Math.round(startTime)),
                endTime: String(Math.round(end)),
                fillType: fillColor ? 'color' : 'none',
                mediaFillMode: 'fill',
                s: '.path',
                ...(parent ? { parent } : {}),
            },
            children,
        };
        if (animateTrimRevealMs) {
            const dur = Math.max(1, end - startTime);
            const frac = Math.min(1, animateTrimRevealMs / dur);
            addEffectToLayer(layer, {
                effectId: 'drawingprogress',
                keyframes: {
                    end: [
                        { t: 0, v: '0.000000', e: 'easeInOut' },
                        { t: frac, v: '1.000000' },
                    ],
                },
            });
        }
        insertLayer(scene, layer);
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `add_vector_path_${id}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('import_svg_file', 'Import an .svg file from disk into AbsentMotion native vector <shape> layers (extracts <path>, <rect>, <circle>, <ellipse>, <polygon>, <line> elements).', {
        project: z.string().describe('Project ID or title'),
        svgPath: z.string().describe('Absolute path to .svg file'),
        startTime: z.number().nonnegative().optional().default(0),
        endTime: z.number().positive().optional(),
        scale: z.number().positive().optional().default(1),
        x: z.number().optional(),
        y: z.number().optional(),
    }, async ({ project, svgPath, startTime, endTime, scale, x, y }) => {
        if (!fs.existsSync(svgPath))
            throw new Error(`SVG file not found: ${svgPath}`);
        const { projectId, scene } = await projectStore.loadScene(project);
        const svgRoot = parseXml(fs.readFileSync(svgPath, 'utf8'));
        const end = endTime ?? Number(scene.attrs.totalTime || 5000);
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        // Parse viewBox to center SVG around 0,0
        const vb = (svgRoot.attrs.viewBox || `0 0 ${svgRoot.attrs.width || 100} ${svgRoot.attrs.height || 100}`)
            .trim()
            .split(/[\s,]+/)
            .map(Number);
        const vbx = vb[0] || 0;
        const vby = vb[1] || 0;
        const vbw = vb[2] || 100;
        const vbh = vb[3] || 100;
        const ox = vbx + vbw / 2;
        const oy = vby + vbh / 2;
        const createdLayers = [];
        const baseName = path.basename(svgPath, '.svg');
        function walkSvg(node, inheritedFill, inheritedStroke) {
            const fill = node.attrs.fill || inheritedFill;
            const stroke = node.attrs.stroke || inheritedStroke;
            const strokeW = Number(node.attrs['stroke-width'] || 0);
            let d = null;
            if (node.tag === 'path' && node.attrs.d) {
                d = node.attrs.d;
            }
            else if (node.tag === 'rect') {
                const rx = Number(node.attrs.x || 0) - ox;
                const ry = Number(node.attrs.y || 0) - oy;
                const rw = Number(node.attrs.width || 0);
                const rh = Number(node.attrs.height || 0);
                if (rw > 0 && rh > 0) {
                    d = `M ${rx} ${ry} L ${rx + rw} ${ry} L ${rx + rw} ${ry + rh} L ${rx} ${ry + rh} Z`;
                }
            }
            else if (node.tag === 'circle') {
                const cx = Number(node.attrs.cx || 0) - ox;
                const cy = Number(node.attrs.cy || 0) - oy;
                const r = Number(node.attrs.r || 0);
                if (r > 0) {
                    d = `M ${cx - r} ${cy} A ${r} ${r} 0 1 0 ${cx + r} ${cy} A ${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
                }
            }
            else if (node.tag === 'line') {
                const x1 = Number(node.attrs.x1 || 0) - ox;
                const y1 = Number(node.attrs.y1 || 0) - oy;
                const x2 = Number(node.attrs.x2 || 0) - ox;
                const y2 = Number(node.attrs.y2 || 0) - oy;
                d = `M ${x1} ${y1} L ${x2} ${y2}`;
            }
            else if (node.tag === 'polygon' || node.tag === 'polyline') {
                const pts = (node.attrs.points || '').trim().split(/[\s,]+/).map(Number);
                const segs = [];
                for (let i = 0; i + 1 < pts.length; i += 2) {
                    segs.push(`${i === 0 ? 'M' : 'L'} ${pts[i] - ox} ${pts[i + 1] - oy}`);
                }
                if (segs.length > 0)
                    d = segs.join(' ') + (node.tag === 'polygon' ? ' Z' : '');
            }
            if (d) {
                const hasFill = fill && fill !== 'none' && fill !== 'transparent';
                const hasStroke = stroke && stroke !== 'none' && stroke !== 'transparent';
                const children = [
                    buildTransformNode(scene, {
                        x: x ?? sw / 2,
                        y: y ?? sh / 2,
                        scaleX: scale,
                        scaleY: scale,
                    }),
                ];
                if (hasFill) {
                    children.push({ tag: 'fillColor', attrs: { value: normalizeHexColor(fill.startsWith('#') ? fill : '#ffffffff') }, children: [] });
                }
                if (hasStroke) {
                    children.push({
                        tag: 'path-stroke',
                        attrs: { direction: 'centered', enabled: 'true', cap: 'round', join: 'round', 'end-size': '1.000000' },
                        children: [
                            { tag: 'color', attrs: { value: normalizeHexColor(stroke.startsWith('#') ? stroke : '#ffffffff') }, children: [] },
                            { tag: 'size', attrs: { value: formatFloat(strokeW > 0 ? strokeW : 4) }, children: [] },
                        ],
                    });
                }
                children.push({ tag: 'path', attrs: { d }, children: [] });
                const layer = {
                    tag: 'shape',
                    attrs: {
                        id: allocateLayerId(scene),
                        label: node.attrs.id || `${baseName}_${createdLayers.length + 1}`,
                        startTime: String(Math.round(startTime)),
                        endTime: String(Math.round(end)),
                        fillType: hasFill ? 'color' : 'none',
                        mediaFillMode: 'fill',
                        s: '.path',
                    },
                    children,
                };
                insertLayer(scene, layer);
                createdLayers.push(layer);
            }
            for (const ch of node.children)
                walkSvg(ch, fill, stroke);
        }
        walkSvg(svgRoot, '#ffffffff', 'none');
        if (createdLayers.length === 0)
            throw new Error('No vector paths or shapes found in SVG file');
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `import_svg_${baseName}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, importedLayers: createdLayers.length, layers: createdLayers.map((l) => summarizeLayer(l)), ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('camera_apply_move', 'Apply a cinematic 3D Camera move (PushIn, PullOut, Orbit, Pan, DollyZoom, Handheld) and optional FOV to a camera layer (creates a camera automatically if cameraLayerId is omitted).', {
        project: z.string().describe('Project ID or title'),
        cameraLayerId: z.string().optional().describe('Existing camera layer ID (if omitted, uses first camera or creates a new one)'),
        move: z.enum(['PushIn', 'PullOut', 'Orbit', 'Pan', 'DollyZoom', 'Handheld']),
        startTimeMs: z.number().nonnegative().optional().default(0),
        endTimeMs: z.number().positive().optional(),
        intensity: z.number().positive().optional().default(1.0).describe('Move strength multiplier (default 1.0)'),
        fov: z.number().min(10).max(150).optional().describe('Optional base FOV in degrees (default 60)'),
        easing: z.string().optional().default('easeInOut'),
    }, async ({ project, cameraLayerId, move, startTimeMs, endTimeMs, intensity, fov, easing }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        let cam;
        if (cameraLayerId) {
            cam = findLayerById(scene, cameraLayerId)?.layer;
            if (!cam)
                throw new Error(`Camera layer ${cameraLayerId} not found`);
        }
        else {
            cam = scene.children.find((c) => c.tag === 'camera');
            if (!cam) {
                cam = addNullOrCameraLayer(scene, { kind: 'camera', label: 'Camera 1', fov: fov ?? 60 });
            }
        }
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        const cx = sw / 2;
        const cy = sh / 2;
        const camStart = Number(cam.attrs.startTime || 0);
        const camEnd = Number(cam.attrs.endTime || scene.attrs.totalTime || 5000);
        const dur = Math.max(1, camEnd - camStart);
        const t0 = Math.max(0, Math.min(1, (startTimeMs - camStart) / dur));
        const t1 = Math.max(t0 + 0.01, Math.min(1, ((endTimeMs ?? camEnd) - camStart) / dur));
        if (fov !== undefined) {
            let fovProp = cam.children.find((c) => c.tag === 'property' && c.attrs.name === 'fov');
            if (!fovProp) {
                fovProp = { tag: 'property', attrs: { name: 'fov', type: 'float' }, children: [] };
                cam.children.push(fovProp);
            }
            fovProp.attrs.value = formatFloat(fov);
        }
        if (move === 'PushIn') {
            setTransformProperty(cam, 'location', undefined, [
                { t: t0, v: `${formatFloat(cx)},${formatFloat(cy)},0.000000`, e: easing },
                { t: t1, v: `${formatFloat(cx)},${formatFloat(cy)},${formatFloat(380 * intensity)}` },
            ]);
        }
        else if (move === 'PullOut') {
            setTransformProperty(cam, 'location', undefined, [
                { t: t0, v: `${formatFloat(cx)},${formatFloat(cy)},${formatFloat(380 * intensity)}`, e: easing },
                { t: t1, v: `${formatFloat(cx)},${formatFloat(cy)},0.000000` },
            ]);
        }
        else if (move === 'Pan') {
            const dx = 220 * intensity;
            setTransformProperty(cam, 'location', undefined, [
                { t: t0, v: `${formatFloat(cx - dx)},${formatFloat(cy)},0.000000`, e: easing },
                { t: t1, v: `${formatFloat(cx + dx)},${formatFloat(cy)},0.000000` },
            ]);
        }
        else if (move === 'Orbit') {
            const dx = 180 * intensity;
            setTransformProperty(cam, 'location', undefined, [
                { t: t0, v: `${formatFloat(cx - dx)},${formatFloat(cy)},${formatFloat(120 * intensity)}`, e: easing },
                { t: (t0 + t1) / 2, v: `${formatFloat(cx)},${formatFloat(cy - 60 * intensity)},${formatFloat(260 * intensity)}`, e: easing },
                { t: t1, v: `${formatFloat(cx + dx)},${formatFloat(cy)},${formatFloat(120 * intensity)}` },
            ]);
            setTransformProperty(cam, 'rotation', undefined, [
                { t: t0, v: formatFloat(-6 * intensity), e: easing },
                { t: t1, v: formatFloat(6 * intensity) },
            ]);
        }
        else if (move === 'DollyZoom') {
            setTransformProperty(cam, 'location', undefined, [
                { t: t0, v: `${formatFloat(cx)},${formatFloat(cy)},0.000000`, e: easing },
                { t: t1, v: `${formatFloat(cx)},${formatFloat(cy)},${formatFloat(420 * intensity)}` },
            ]);
            let fovProp = cam.children.find((c) => c.tag === 'property' && c.attrs.name === 'fov');
            if (!fovProp) {
                fovProp = { tag: 'property', attrs: { name: 'fov', type: 'float' }, children: [] };
                cam.children.push(fovProp);
            }
            delete fovProp.attrs.value;
            fovProp.children = [
                { tag: 'kf', attrs: { t: formatFloat(t0), v: formatFloat(50), e: 'cubicBezier 0.42 0.0 0.58 1.0' }, children: [] },
                { tag: 'kf', attrs: { t: formatFloat(t1), v: formatFloat(Math.min(120, 50 + 35 * intensity)) }, children: [] },
            ];
        }
        else if (move === 'Handheld') {
            const steps = 8;
            const locKfs = [];
            const rotKfs = [];
            for (let i = 0; i <= steps; i++) {
                const frac = t0 + ((t1 - t0) * i) / steps;
                const ox = Math.sin(i * 1.9) * 24 * intensity;
                const oy = Math.cos(i * 2.3) * 18 * intensity;
                const rot = Math.sin(i * 1.5) * 1.8 * intensity;
                locKfs.push({ t: frac, v: `${formatFloat(cx + ox)},${formatFloat(cy + oy)},0.000000`, e: 'easeInOut' });
                rotKfs.push({ t: frac, v: formatFloat(rot), e: 'easeInOut' });
            }
            setTransformProperty(cam, 'location', undefined, locKfs);
            setTransformProperty(cam, 'rotation', undefined, rotKfs);
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `camera_${move}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, move, camera: summarizeLayer(cam), ...saved }, null, 2) }],
        };
    });
    server.tool('setup_3d_parallax', 'One-click 3D Parallax Rig: spreads multiple layers along Z-depth (background farthest, foreground closest) and adds an animated 3D Camera.', {
        project: z.string().describe('Project ID or title'),
        layerIds: z.array(z.string()).min(2).describe('Ordered layer IDs from farthest background to closest foreground'),
        zSpacing: z.number().positive().optional().default(220).describe('Z distance between each layer plane (default 220)'),
        cameraMove: z.enum(['PushIn', 'PullOut', 'Orbit', 'Pan', 'Handheld']).optional().default('PushIn'),
        intensity: z.number().positive().optional().default(1.0),
    }, async ({ project, layerIds, zSpacing, cameraMove, intensity }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        layerIds.forEach((id, idx) => {
            const found = findLayerById(scene, id);
            if (!found)
                throw new Error(`Layer ${id} not found`);
            const loc = findChild(found.layer, 'transform')?.children.find((c) => c.tag === 'location');
            const parts = (loc?.attrs.value || `${sw / 2},${sh / 2},0`).split(',').map(Number);
            const zDepth = -((layerIds.length - 1 - idx) * zSpacing);
            setTransformProperty(found.layer, 'location', `${formatFloat(parts[0] ?? sw / 2)},${formatFloat(parts[1] ?? sh / 2)},${formatFloat(zDepth)}`);
        });
        let cam = scene.children.find((c) => c.tag === 'camera');
        if (!cam) {
            cam = addNullOrCameraLayer(scene, { kind: 'camera', label: '3D Parallax Camera', fov: 60 });
        }
        const cx = sw / 2;
        const cy = sh / 2;
        if (cameraMove === 'Pan') {
            setTransformProperty(cam, 'location', undefined, [
                { t: 0, v: `${formatFloat(cx - 180 * intensity)},${formatFloat(cy)},0.000000`, e: 'easeInOut' },
                { t: 1, v: `${formatFloat(cx + 180 * intensity)},${formatFloat(cy)},0.000000` },
            ]);
        }
        else {
            const zStart = cameraMove === 'PullOut' ? 360 * intensity : 0;
            const zEnd = cameraMove === 'PullOut' ? 0 : 360 * intensity;
            setTransformProperty(cam, 'location', undefined, [
                { t: 0, v: `${formatFloat(cx)},${formatFloat(cy)},${formatFloat(zStart)}`, e: 'easeInOut' },
                { t: 1, v: `${formatFloat(cx)},${formatFloat(cy)},${formatFloat(zEnd)}` },
            ]);
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: 'setup_3d_parallax' });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, parallaxLayers: layerIds.length, camera: summarizeLayer(cam), ...saved }, null, 2) }],
        };
    });
    server.tool('link_property', 'Create an AbsentMotion <valueLink> expression linking a target layer property to a source layer property with multiply, add, and time delay.', {
        project: z.string().describe('Project ID or title'),
        targetLayerId: z.string().describe('Layer whose property will be driven'),
        targetProperty: z.enum(['location', 'scale', 'rotation', 'opacity', 'pivot']).describe('Driven transform property on target layer'),
        targetComponent: z.number().int().min(0).max(2).optional().default(0).describe('Component index (0=X/scalar, 1=Y, 2=Z)'),
        sourceLayerId: z.string().describe('Driver layer ID'),
        sourceKind: z.enum(['transform', 'effect']).optional().default('transform'),
        sourceProperty: z.string().describe('Driver property name (e.g. "scale", "rotation", "location", "opacity", or effect param name)'),
        sourceEffectId: z.string().optional().describe('Driver effect ID if sourceKind="effect"'),
        sourceComponent: z.number().int().min(0).max(2).optional().default(0),
        multiply: z.number().optional().default(1.0),
        add: z.number().optional().default(0.0),
        delay: z.number().optional().default(0.0).describe('Delay in seconds (e.g. 0.1 for 100ms follow-through lag)'),
        fallback: z.number().optional().default(0.0),
    }, async ({ project, targetLayerId, targetProperty, targetComponent, sourceLayerId, sourceKind, sourceProperty, sourceEffectId, sourceComponent, multiply, add, delay, fallback, }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const target = findLayerById(scene, targetLayerId);
        if (!target)
            throw new Error(`Target layer ${targetLayerId} not found`);
        if (!findLayerById(scene, sourceLayerId))
            throw new Error(`Source layer ${sourceLayerId} not found`);
        const transform = ensureChild(target.layer, 'transform');
        const propNode = ensureChild(transform, targetProperty);
        // Remove existing link for same component
        propNode.children = propNode.children.filter((c) => !(c.tag === 'valueLink' && c.attrs.component === String(targetComponent)));
        const linkAttrs = {
            component: String(targetComponent),
            layer: sourceLayerId,
            kind: sourceKind.toLowerCase(),
            property: sourceProperty,
            sourceComponent: String(sourceComponent),
            multiply: formatFloat(multiply),
            add: formatFloat(add),
            delay: formatFloat(delay),
            fallback: formatFloat(fallback),
        };
        if (sourceEffectId)
            linkAttrs.effect = sourceEffectId;
        propNode.children.push({ tag: 'valueLink', attrs: linkAttrs, children: [] });
        const saved = await projectStore.saveScene(projectId, scene, { reason: `value_link_${targetLayerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, targetLayerId, link: linkAttrs, ...saved }, null, 2) }],
        };
    });
    server.tool('unlink_properties', 'Remove all <valueLink> property links from a layer.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
    }, async ({ project, layerId }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        let removed = 0;
        function strip(node) {
            const before = node.children.length;
            node.children = node.children.filter((c) => c.tag !== 'valueLink');
            removed += before - node.children.length;
            for (const ch of node.children)
                strip(ch);
        }
        strip(found.layer);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `unlink_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layerId, removedLinks: removed, ...saved }, null, 2) }],
        };
    });
}
