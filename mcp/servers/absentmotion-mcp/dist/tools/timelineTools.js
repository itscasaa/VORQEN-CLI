import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { allocateLayerId, applyKeyframesToNode, findLayerById, formatFloat, getLayers, summarizeLayer, touchScene, } from '../xml/operations.js';
import { cloneNode, ensureChild, findChild } from '../xml/parser.js';
import { VISUAL_LAYER_TAGS } from '../xml/types.js';
const keyframeSchema = z.object({
    t: z.number().min(0).max(1).optional(),
    timeMs: z.number().nonnegative().optional(),
    v: z.string(),
    e: z.string().optional(),
});
const SPEED_RAMP_PRESETS = {
    montage: [
        { t: 0.0, v: '3.000000', e: 'easeOut' },
        { t: 0.25, v: '0.400000', e: 'easeInOut' },
        { t: 0.75, v: '0.400000', e: 'easeIn' },
        { t: 1.0, v: '3.000000' },
    ],
    hero: [
        { t: 0.0, v: '2.500000', e: 'snappyOut' },
        { t: 0.35, v: '0.250000', e: 'easeInOut' },
        { t: 0.65, v: '0.250000', e: 'snappyIn' },
        { t: 1.0, v: '2.500000' },
    ],
    bullet: [
        { t: 0.0, v: '1.500000', e: 'snappyOut' },
        { t: 0.2, v: '0.150000', e: 'linear' },
        { t: 0.8, v: '0.150000', e: 'snappyIn' },
        { t: 1.0, v: '2.000000' },
    ],
    jump_in: [
        { t: 0.0, v: '4.000000', e: 'snappyOut' },
        { t: 0.3, v: '1.000000' },
    ],
    jump_out: [
        { t: 0.7, v: '1.000000', e: 'snappyIn' },
        { t: 1.0, v: '4.000000' },
    ],
    flash_in: [
        { t: 0.0, v: '5.000000', e: 'expoOut' },
        { t: 0.2, v: '0.500000', e: 'easeOut' },
        { t: 1.0, v: '1.000000' },
    ],
};
function reverseKeyframesInNode(node) {
    const kfs = node.children.filter((c) => c.tag === 'kf');
    if (kfs.length > 0) {
        for (const kf of kfs) {
            const t = Number(kf.attrs.t || 0);
            kf.attrs.t = formatFloat(Math.max(0, Math.min(1, 1 - t)));
        }
        node.children.sort((a, b) => {
            if (a.tag !== 'kf' || b.tag !== 'kf')
                return 0;
            return Number(a.attrs.t) - Number(b.attrs.t);
        });
    }
    for (const child of node.children) {
        if (child.tag !== 'kf' && child.tag !== 'scene') {
            reverseKeyframesInNode(child);
        }
    }
}
function splitSingleLayerClean(scene, layer, parentScene, index, splitMs) {
    const start = Number(layer.attrs.startTime || 0);
    const end = Number(layer.attrs.endTime || 0);
    const split = Math.round(splitMs);
    if (split <= start || split >= end) {
        throw new Error(`splitTimeMs (${split}) must be strictly between layer startTime (${start}) and endTime (${end})`);
    }
    const leftDur = split - start;
    const oldIn = Number(layer.attrs.inTime || 0);
    const speed = Number(layer.attrs.speed || 1) || 1;
    const mediaOffset = Math.round(leftDur * speed);
    const right = cloneNode(layer);
    right.attrs.id = allocateLayerId(scene);
    layer.attrs.endTime = String(split);
    right.attrs.startTime = String(split);
    right.attrs.endTime = String(end);
    // Preserve video/audio media inTime/outTime continuity
    if (layer.attrs.outTime !== undefined || layer.tag === 'audio' || layer.attrs.fillImage?.match(/\.(mp4|mov|mkv|webm)$/i) || layer.tag === 'embedScene') {
        layer.attrs.outTime = String(oldIn + mediaOffset);
        right.attrs.inTime = String(oldIn + mediaOffset);
        right.attrs.outTime = String(oldIn + Math.round((end - start) * speed));
    }
    parentScene.children.splice(index + 1, 0, right);
    return { left: layer, right };
}
export function registerTimelineTools(server) {
    server.tool('trim_layer', 'Trim the start and/or end of a layer cleanly (updates startTime, endTime, and video/audio inTime/outTime).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        newStartTime: z.number().nonnegative().optional().describe('New start timestamp in ms'),
        newEndTime: z.number().positive().optional().describe('New end timestamp in ms'),
    }, async ({ project, layerId, newStartTime, newEndTime }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const oldStart = Number(layer.attrs.startTime || 0);
        const oldEnd = Number(layer.attrs.endTime || 1000);
        const speed = Number(layer.attrs.speed || 1) || 1;
        const oldIn = Number(layer.attrs.inTime || 0);
        const finalStart = newStartTime !== undefined ? Math.round(newStartTime) : oldStart;
        const finalEnd = newEndTime !== undefined ? Math.round(newEndTime) : oldEnd;
        if (finalEnd <= finalStart) {
            throw new Error(`newEndTime (${finalEnd}) must be greater than newStartTime (${finalStart})`);
        }
        const startDelta = finalStart - oldStart;
        layer.attrs.startTime = String(finalStart);
        layer.attrs.endTime = String(finalEnd);
        if (layer.attrs.inTime !== undefined || layer.attrs.outTime !== undefined || layer.tag === 'audio' || layer.tag === 'embedScene') {
            const newIn = Math.max(0, oldIn + Math.round(startDelta * speed));
            layer.attrs.inTime = String(newIn);
            layer.attrs.outTime = String(newIn + Math.round((finalEnd - finalStart) * speed));
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `trim_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('cut_range', 'Cut/remove a time segment [startMs..endMs] from specific layers or the entire timeline, with optional ripple delete to close the gap automatically.', {
        project: z.string().describe('Project ID or title'),
        startMs: z.number().nonnegative().describe('Start of cut range in ms'),
        endMs: z.number().positive().describe('End of cut range in ms'),
        layerIds: z.array(z.string()).optional().describe('Target layer IDs; omit to cut across ALL layers on the timeline'),
        ripple: z.boolean().optional().default(true).describe('If true, shifts everything after endMs left by (endMs - startMs) to close the gap'),
    }, async ({ project, startMs, endMs, layerIds, ripple }) => {
        const cutStart = Math.round(startMs);
        const cutEnd = Math.round(endMs);
        if (cutEnd <= cutStart)
            throw new Error('endMs must be greater than startMs');
        const cutDur = cutEnd - cutStart;
        const { projectId, scene } = await projectStore.loadScene(project);
        const targetSet = layerIds && layerIds.length > 0 ? new Set(layerIds) : null;
        const newChildren = [];
        let affected = 0;
        for (const child of scene.children) {
            if (child.tag === 'bookmark' && ripple && !targetSet) {
                const bt = Number(child.attrs.t || 0);
                if (bt >= cutStart && bt < cutEnd)
                    continue;
                if (bt >= cutEnd)
                    child.attrs.t = String(bt - cutDur);
                newChildren.push(child);
                continue;
            }
            if (!VISUAL_LAYER_TAGS.has(child.tag) || (targetSet && !targetSet.has(child.attrs.id))) {
                newChildren.push(child);
                continue;
            }
            const ls = Number(child.attrs.startTime || 0);
            const le = Number(child.attrs.endTime || 0);
            const speed = Number(child.attrs.speed || 1) || 1;
            const oldIn = Number(child.attrs.inTime || 0);
            if (le <= cutStart) {
                // Completely before cut
                newChildren.push(child);
            }
            else if (ls >= cutEnd) {
                // Completely after cut
                if (ripple) {
                    child.attrs.startTime = String(ls - cutDur);
                    child.attrs.endTime = String(le - cutDur);
                    affected++;
                }
                newChildren.push(child);
            }
            else if (ls >= cutStart && le <= cutEnd) {
                // Completely inside cut -> remove
                affected++;
            }
            else if (ls < cutStart && le > cutEnd) {
                // Spans across entire cut -> split into left + right!
                affected++;
                const right = cloneNode(child);
                right.attrs.id = allocateLayerId(scene);
                child.attrs.endTime = String(cutStart);
                const rightStart = ripple ? cutStart : cutEnd;
                const rightEnd = ripple ? le - cutDur : le;
                right.attrs.startTime = String(rightStart);
                right.attrs.endTime = String(rightEnd);
                if (child.attrs.outTime !== undefined || child.tag === 'audio' || child.tag === 'embedScene') {
                    child.attrs.outTime = String(oldIn + Math.round((cutStart - ls) * speed));
                    right.attrs.inTime = String(oldIn + Math.round((cutEnd - ls) * speed));
                    right.attrs.outTime = String(oldIn + Math.round((le - ls) * speed));
                }
                newChildren.push(child, right);
            }
            else if (ls < cutStart && le > cutStart && le <= cutEnd) {
                // Right edge clipped
                affected++;
                child.attrs.endTime = String(cutStart);
                if (child.attrs.outTime !== undefined || child.tag === 'audio') {
                    child.attrs.outTime = String(oldIn + Math.round((cutStart - ls) * speed));
                }
                newChildren.push(child);
            }
            else if (ls >= cutStart && ls < cutEnd && le > cutEnd) {
                // Left edge clipped
                affected++;
                const trimAmt = cutEnd - ls;
                child.attrs.startTime = String(ripple ? cutStart : cutEnd);
                child.attrs.endTime = String(ripple ? le - cutDur : le);
                if (child.attrs.inTime !== undefined || child.attrs.outTime !== undefined || child.tag === 'audio') {
                    child.attrs.inTime = String(oldIn + Math.round(trimAmt * speed));
                }
                newChildren.push(child);
            }
        }
        scene.children = newChildren;
        if (ripple && !targetSet) {
            const oldTotal = Number(scene.attrs.totalTime || 0);
            scene.attrs.totalTime = String(Math.max(100, oldTotal - cutDur));
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `cut_range_${cutStart}_${cutEnd}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, cutStart, cutEnd, cutDur, ripple, affectedLayers: affected, ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('split_layers_at', 'Split one, several, or all active layers at one or multiple timestamps (or automatically at all timeline <bookmark> beat markers!).', {
        project: z.string().describe('Project ID or title'),
        timesMs: z.array(z.number().positive()).optional().describe('Timestamps in ms where to slice'),
        atBookmarks: z.boolean().optional().default(false).describe('If true, slices at every <bookmark> beat marker on the timeline'),
        layerIds: z.array(z.string()).optional().describe('Restrict splitting to these layer IDs (omit to split all active layers at each cut point)'),
    }, async ({ project, timesMs, atBookmarks, layerIds }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const cuts = new Set();
        if (timesMs)
            timesMs.forEach((t) => cuts.add(Math.round(t)));
        if (atBookmarks) {
            for (const c of scene.children) {
                if (c.tag === 'bookmark' && c.attrs.t !== undefined)
                    cuts.add(Math.round(Number(c.attrs.t)));
            }
        }
        const sortedCuts = [...cuts].sort((a, b) => a - b);
        if (sortedCuts.length === 0)
            throw new Error('Provide timesMs or set atBookmarks=true on a project with bookmarks');
        const targetIds = layerIds && layerIds.length > 0 ? new Set(layerIds) : null;
        let splitsDone = 0;
        for (const cutMs of sortedCuts) {
            for (let i = scene.children.length - 1; i >= 0; i--) {
                const child = scene.children[i];
                if (!VISUAL_LAYER_TAGS.has(child.tag))
                    continue;
                if (targetIds && !targetIds.has(child.attrs.id))
                    continue;
                const ls = Number(child.attrs.startTime || 0);
                const le = Number(child.attrs.endTime || 0);
                if (cutMs > ls && cutMs < le) {
                    const { right } = splitSingleLayerClean(scene, child, scene, i, cutMs);
                    if (targetIds)
                        targetIds.add(right.attrs.id);
                    splitsDone++;
                }
            }
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `split_batch_${splitsDone}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, cutPoints: sortedCuts, splitsDone, totalLayers: getLayers(scene).length, ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('stretch_layer_timing', 'Stretch or compress a layer to a new duration in ms (keeps startTime fixed and adjusts endTime; normalized keyframes scale automatically).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        newDurationMs: z.number().min(16).describe('New duration in milliseconds'),
    }, async ({ project, layerId, newDurationMs }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const start = Number(found.layer.attrs.startTime || 0);
        found.layer.attrs.endTime = String(start + Math.round(newDurationMs));
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `stretch_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(found.layer), ...saved }, null, 2) }],
        };
    });
    server.tool('align_clip_times', 'Align or arrange multiple layers in time: align_start, align_end, stack_sequential (back-to-back montage), or extend_end_to.', {
        project: z.string().describe('Project ID or title'),
        layerIds: z.array(z.string()).min(1).describe('Ordered layer IDs to arrange'),
        mode: z.enum(['align_start', 'align_end', 'stack_sequential', 'extend_end_to']),
        targetTimeMs: z.number().nonnegative().optional().describe('Reference time in ms (defaults to first layer start / scene end)'),
        gapMs: z.number().optional().default(0).describe('Gap (positive) or overlap (negative) in ms for stack_sequential'),
    }, async ({ project, layerIds, mode, targetTimeMs, gapMs }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const layers = layerIds.map((id) => {
            const f = findLayerById(scene, id);
            if (!f)
                throw new Error(`Layer ${id} not found`);
            return f.layer;
        });
        if (mode === 'align_start') {
            const ref = Math.round(targetTimeMs ?? Number(layers[0].attrs.startTime || 0));
            for (const l of layers) {
                const dur = Math.max(1, Number(l.attrs.endTime || 0) - Number(l.attrs.startTime || 0));
                l.attrs.startTime = String(ref);
                l.attrs.endTime = String(ref + dur);
            }
        }
        else if (mode === 'align_end') {
            const ref = Math.round(targetTimeMs ?? Number(layers[0].attrs.endTime || 0));
            for (const l of layers) {
                const dur = Math.max(1, Number(l.attrs.endTime || 0) - Number(l.attrs.startTime || 0));
                l.attrs.startTime = String(Math.max(0, ref - dur));
                l.attrs.endTime = String(ref);
            }
        }
        else if (mode === 'stack_sequential') {
            let cursor = Math.round(targetTimeMs ?? Number(layers[0].attrs.startTime || 0));
            for (const l of layers) {
                const dur = Math.max(1, Number(l.attrs.endTime || 0) - Number(l.attrs.startTime || 0));
                l.attrs.startTime = String(Math.max(0, cursor));
                l.attrs.endTime = String(Math.max(1, cursor + dur));
                cursor += dur + Math.round(gapMs);
            }
        }
        else if (mode === 'extend_end_to') {
            const ref = Math.round(targetTimeMs ?? Number(scene.attrs.totalTime || 5000));
            for (const l of layers) {
                const s = Number(l.attrs.startTime || 0);
                if (ref > s)
                    l.attrs.endTime = String(ref);
            }
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `align_clips_${mode}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, mode, layers: layers.map((l) => summarizeLayer(l)), ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('freeze_frame', 'Pause / Freeze Frame a video or group layer at a specific timestamp (ms) for a chosen duration. Supports inserting a frozen clip segment (with optional ripple) or freezing in place via <timeRemap>.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target video or embedScene layer ID'),
        freezeAtMs: z.number().nonnegative().describe('Timeline timestamp (ms) of the frame to freeze/pause'),
        holdDurationMs: z.number().positive().default(1500).describe('How long to hold the frozen frame in ms (default 1500ms)'),
        mode: z.enum(['insert_freeze', 'hold_in_place']).optional().default('insert_freeze').describe('"insert_freeze" splits & inserts a frozen hold segment; "hold_in_place" freezes via <timeRemap> keyframes without splitting'),
        rippleAfter: z.boolean().optional().default(true).describe('For insert_freeze: shift the right half of the clip (and optionally downstream layers) forward by holdDurationMs'),
    }, async ({ project, layerId, freezeAtMs, holdDurationMs, mode, rippleAfter }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const start = Number(layer.attrs.startTime || 0);
        const end = Number(layer.attrs.endTime || 1000);
        const dur = Math.max(1, end - start);
        const freezeAt = Math.round(freezeAtMs);
        const holdDur = Math.round(holdDurationMs);
        if (freezeAt < start || freezeAt > end) {
            throw new Error(`freezeAtMs (${freezeAt}) must be inside layer range [${start}..${end}]`);
        }
        const speed = Number(layer.attrs.speed || 1) || 1;
        const oldIn = Number(layer.attrs.inTime || 0);
        const frozenMediaSec = (oldIn + (freezeAt - start) * speed) / 1000;
        if (mode === 'hold_in_place') {
            const newEnd = end + holdDur;
            const newDur = newEnd - start;
            const tFreezeStart = (freezeAt - start) / newDur;
            const tFreezeEnd = (freezeAt - start + holdDur) / newDur;
            const startSec = oldIn / 1000;
            const endSec = (oldIn + dur * speed) / 1000;
            layer.attrs.endTime = String(newEnd);
            const remap = ensureChild(layer, 'timeRemap');
            const kfs = [
                { t: 0, v: formatFloat(startSec) },
                { t: tFreezeStart, v: formatFloat(frozenMediaSec) },
                { t: tFreezeEnd, v: formatFloat(frozenMediaSec) },
                { t: 1, v: formatFloat(endSec) },
            ];
            applyKeyframesToNode(layer, remap, kfs, true);
            touchScene(scene);
            const saved = await projectStore.saveScene(projectId, scene, { reason: `freeze_hold_${layerId}` });
            return {
                content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, mode, frozenMediaSec, layer: summarizeLayer(layer), ...saved }, null, 2) }],
            };
        }
        // insert_freeze mode: split into [left] [frozenClip] [right]
        const frozenClip = cloneNode(layer);
        frozenClip.attrs.id = allocateLayerId(scene);
        frozenClip.attrs.label = `${layer.attrs.label || 'Clip'} (Freeze)`;
        frozenClip.attrs.startTime = String(freezeAt);
        frozenClip.attrs.endTime = String(freezeAt + holdDur);
        frozenClip.attrs.retime = 'freeze';
        const frozenRemap = ensureChild(frozenClip, 'timeRemap');
        applyKeyframesToNode(frozenClip, frozenRemap, [
            { t: 0, v: formatFloat(frozenMediaSec) },
            { t: 1, v: formatFloat(frozenMediaSec) },
        ], true);
        let rightClip = null;
        if (freezeAt > start && freezeAt < end) {
            rightClip = cloneNode(layer);
            rightClip.attrs.id = allocateLayerId(scene);
            layer.attrs.endTime = String(freezeAt);
            layer.attrs.outTime = String(oldIn + Math.round((freezeAt - start) * speed));
            const rightStart = rippleAfter ? freezeAt + holdDur : freezeAt + holdDur;
            const rightDur = end - freezeAt;
            rightClip.attrs.startTime = String(rightStart);
            rightClip.attrs.endTime = String(rightStart + rightDur);
            rightClip.attrs.inTime = String(oldIn + Math.round((freezeAt - start) * speed));
            rightClip.attrs.outTime = String(oldIn + Math.round(dur * speed));
            found.parentScene.children.splice(found.index + 1, 0, frozenClip, rightClip);
        }
        else {
            // Freeze at very start or very end -> insert frozenClip next to it
            found.parentScene.children.splice(found.index + 1, 0, frozenClip);
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `freeze_frame_${layerId}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({
                        ok: true,
                        projectId,
                        mode,
                        frozenMediaSec,
                        frozenLayer: summarizeLayer(frozenClip),
                        ...(rightClip ? { rightLayer: summarizeLayer(rightClip) } : {}),
                        ...saved,
                    }, null, 2),
                },
            ],
        };
    });
    server.tool('set_video_speed', 'Set constant playback speed (0.05x..16x) or apply a Speed Ramp curve (<speedMap>) with built-in presets (montage, hero, bullet, jump_in, jump_out, flash_in) or custom keyframes.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target video/audio/group layer ID'),
        speed: z.number().min(0.05).max(16).optional().describe('Constant speed multiplier (e.g. 0.5 for 2x slowmo, 2.0 for 2x fast)'),
        rampPreset: z.enum(['montage', 'hero', 'bullet', 'jump_in', 'jump_out', 'flash_in']).optional().describe('Apply a speed ramp preset'),
        keyframes: z.array(keyframeSchema).optional().describe('Custom speedMap keyframes (v = speed multiplier e.g. "0.250000")'),
        adjustDuration: z.boolean().optional().default(true).describe('For constant speed: adjust layer endTime proportionally'),
    }, async ({ project, layerId, speed, rampPreset, keyframes, adjustDuration }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const kfs = keyframes || (rampPreset ? SPEED_RAMP_PRESETS[rampPreset] : undefined);
        const speedMap = ensureChild(layer, 'speedMap');
        if (kfs && kfs.length > 0) {
            delete layer.attrs.speed;
            applyKeyframesToNode(layer, speedMap, kfs, true);
        }
        else if (speed !== undefined) {
            const oldSpeed = Number(layer.attrs.speed || 1) || 1;
            layer.attrs.speed = formatFloat(speed);
            speedMap.children = [];
            speedMap.attrs.value = formatFloat(speed);
            if (adjustDuration) {
                const start = Number(layer.attrs.startTime || 0);
                const oldDur = Math.max(1, Number(layer.attrs.endTime || 1000) - start);
                const mediaDur = oldDur * oldSpeed;
                const newDur = Math.max(16, Math.round(mediaDur / speed));
                layer.attrs.endTime = String(start + newDur);
            }
        }
        else {
            throw new Error('Specify speed, rampPreset, or keyframes');
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `speed_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('set_time_remap', 'Enable, configure, or disable <timeRemap> on a video/group layer (presets: normal, reverse, boomerang, freeze, or custom keyframes where v is media time in seconds).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        action: z.enum(['set', 'preset', 'disable']).default('preset'),
        preset: z.enum(['normal', 'reverse', 'boomerang', 'freeze']).optional(),
        keyframes: z.array(keyframeSchema).optional().describe('Custom timeRemap keyframes (v = media seconds e.g. "1.500000")'),
    }, async ({ project, layerId, action, preset, keyframes }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        if (action === 'disable') {
            layer.children = layer.children.filter((c) => c.tag !== 'timeRemap');
        }
        else {
            const remap = ensureChild(layer, 'timeRemap');
            const start = Number(layer.attrs.startTime || 0);
            const end = Number(layer.attrs.endTime || 1000);
            const inSec = Number(layer.attrs.inTime || 0) / 1000;
            const outSec = Number(layer.attrs.outTime || end - start) / 1000;
            let kfs;
            if (action === 'set' && keyframes && keyframes.length > 0) {
                kfs = keyframes;
            }
            else {
                switch (preset || 'normal') {
                    case 'reverse':
                        kfs = [
                            { t: 0, v: formatFloat(outSec) },
                            { t: 1, v: formatFloat(inSec) },
                        ];
                        break;
                    case 'boomerang':
                        kfs = [
                            { t: 0, v: formatFloat(inSec), e: 'easeInOut' },
                            { t: 0.5, v: formatFloat(outSec), e: 'easeInOut' },
                            { t: 1, v: formatFloat(inSec) },
                        ];
                        break;
                    case 'freeze':
                        kfs = [
                            { t: 0, v: formatFloat(inSec) },
                            { t: 1, v: formatFloat(inSec) },
                        ];
                        break;
                    default:
                        kfs = [
                            { t: 0, v: formatFloat(inSec) },
                            { t: 1, v: formatFloat(outSec) },
                        ];
                }
            }
            applyKeyframesToNode(layer, remap, kfs, true);
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `time_remap_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('reverse_layer', 'Reverse a layer in time: reverses all transform/effect keyframes and optionally reverses video playback via <timeRemap>.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        reverseKeyframes: z.boolean().optional().default(true),
        reverseVideoPlayback: z.boolean().optional().default(true),
    }, async ({ project, layerId, reverseKeyframes, reverseVideoPlayback }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        if (reverseKeyframes) {
            reverseKeyframesInNode(layer);
        }
        if (reverseVideoPlayback) {
            const existingRemap = findChild(layer, 'timeRemap');
            if (!existingRemap) {
                const start = Number(layer.attrs.startTime || 0);
                const end = Number(layer.attrs.endTime || 1000);
                const inSec = Number(layer.attrs.inTime || 0) / 1000;
                const outSec = Number(layer.attrs.outTime || end - start) / 1000;
                const remap = ensureChild(layer, 'timeRemap');
                applyKeyframesToNode(layer, remap, [
                    { t: 0, v: formatFloat(outSec) },
                    { t: 1, v: formatFloat(inSec) },
                ], true);
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `reverse_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('apply_cycle_loop', 'Loop existing keyframes on a transform property (location, scale, rotation, opacity) using Repeat or PingPong cycles across the rest of the layer.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target layer ID'),
        property: z.enum(['location', 'scale', 'rotation', 'pivot', 'opacity']),
        mode: z.enum(['repeat', 'pingpong']).default('pingpong'),
        cycles: z.number().int().min(2).max(64).default(4).describe('Total number of cycles across the layer duration'),
    }, async ({ project, layerId, property, mode, cycles }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        const propNode = findChild(layer, 'transform')?.children.find((c) => c.tag === property);
        const origKfs = propNode?.children.filter((c) => c.tag === 'kf') || [];
        if (!propNode || origKfs.length < 2) {
            throw new Error(`Transform property "${property}" needs at least 2 keyframes before looping.`);
        }
        const tMin = Number(origKfs[0].attrs.t);
        const tMax = Number(origKfs[origKfs.length - 1].attrs.t);
        const span = Math.max(0.0001, tMax - tMin);
        const cycleSpan = 1.0 / cycles;
        const generated = [];
        for (let c = 0; c < cycles; c++) {
            const base = c * cycleSpan;
            const reverse = mode === 'pingpong' && c % 2 === 1;
            const seq = reverse ? [...origKfs].reverse() : origKfs;
            for (let i = 0; i < seq.length; i++) {
                if (c > 0 && i === 0)
                    continue; // avoid duplicate seam keyframe
                const norm = reverse
                    ? 1 - (Number(seq[i].attrs.t) - tMin) / span
                    : (Number(seq[i].attrs.t) - tMin) / span;
                generated.push({
                    t: Math.min(1, Math.max(0, base + norm * cycleSpan)),
                    v: seq[i].attrs.v,
                    e: seq[i].attrs.e,
                });
            }
        }
        applyKeyframesToNode(layer, propNode, generated, true);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `loop_${property}_${layerId}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, property, mode, cycles, keyframeCount: generated.length, ...saved }, null, 2),
                },
            ],
        };
    });
}
