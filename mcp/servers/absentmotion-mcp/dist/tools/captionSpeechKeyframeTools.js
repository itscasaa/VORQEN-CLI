import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { addEffectToLayer, addMediaLayer, addTextLayer, findLayerById, formatFloat, setTransformProperty, summarizeLayer, touchScene, } from '../xml/operations.js';
import { cloneNode, ensureChild, findChild } from '../xml/parser.js';
import { resolveEasing } from '../catalog/catalog.js';
import { runCommandAsync } from '../bridge/jvmRunner.js';
function parseSrtTimeToMs(ts) {
    const m = ts.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m)
        return 0;
    return Number(m[1]) * 3600000 + Number(m[2]) * 60000 + Number(m[3]) * 1000 + Number(m[4].padEnd(3, '0').slice(0, 3));
}
function parseSrtContent(srt) {
    const blocks = srt.replace(/\r\n/g, '\n').trim().split(/\n\s*\n/);
    const items = [];
    for (const block of blocks) {
        const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
        const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
        if (timeLineIdx === -1)
            continue;
        const [startStr, endStr] = lines[timeLineIdx].split('-->');
        const text = lines.slice(timeLineIdx + 1).join('\n').trim();
        if (!text)
            continue;
        items.push({
            startMs: parseSrtTimeToMs(startStr),
            endMs: parseSrtTimeToMs(endStr),
            text,
        });
    }
    return items;
}
export function registerCaptionSpeechKeyframeTools(server) {
    server.tool('import_srt_captions', 'Import subtitles/lyrics from an .srt file or timed entries array into styled AbsentMotion <text> layers with optional pop_in / fade / slide_up animation.', {
        project: z.string().describe('Project ID or title'),
        srtPath: z.string().optional().describe('Absolute path to .srt file'),
        srtText: z.string().optional().describe('Raw SRT content string'),
        entries: z
            .array(z.object({ startMs: z.number().nonnegative(), endMs: z.number().positive(), text: z.string() }))
            .optional()
            .describe('Direct array of timed caption entries'),
        fontSize: z.number().positive().optional().default(58),
        font: z.string().optional().default('sans-serif'),
        color: z.string().optional().default('#ffffffff'),
        strokeColor: z.string().optional().default('#ff000000'),
        strokeWidth: z.number().nonnegative().optional().default(8),
        shadowColor: z.string().optional().default('#aa000000'),
        shadowSize: z.number().nonnegative().optional().default(14),
        yPositionRatio: z.number().min(0.05).max(0.95).optional().default(0.78).describe('Vertical placement 0=top..1=bottom (default 0.78 subtitle zone)'),
        animation: z.enum(['none', 'pop_in', 'fade', 'slide_up']).optional().default('pop_in'),
        uppercase: z.boolean().optional().default(false),
    }, async ({ project, srtPath, srtText, entries, fontSize, font, color, strokeColor, strokeWidth, shadowColor, shadowSize, yPositionRatio, animation, uppercase, }) => {
        let captions = entries || [];
        if (srtPath) {
            if (!fs.existsSync(srtPath))
                throw new Error(`SRT file not found: ${srtPath}`);
            captions = parseSrtContent(fs.readFileSync(srtPath, 'utf8'));
        }
        else if (srtText) {
            captions = parseSrtContent(srtText);
        }
        if (captions.length === 0)
            throw new Error('No caption entries provided or parsed');
        const { projectId, scene } = await projectStore.loadScene(project);
        const sw = Number(scene.attrs.width || 1080);
        const sh = Number(scene.attrs.height || 1920);
        const cx = sw / 2;
        const cy = sh * yPositionRatio;
        const createdIds = [];
        for (let i = 0; i < captions.length; i++) {
            const cap = captions[i];
            const text = uppercase ? cap.text.toUpperCase() : cap.text;
            const layer = addTextLayer(scene, {
                text,
                label: `Caption ${i + 1}: ${text.slice(0, 20)}`,
                startTime: cap.startMs,
                endTime: cap.endMs,
                fontSize,
                font,
                color,
                align: 'center',
                x: cx,
                y: cy,
                strokeColor: strokeWidth > 0 ? strokeColor : undefined,
                strokeWidth: strokeWidth > 0 ? strokeWidth : undefined,
                shadowColor: shadowSize > 0 ? shadowColor : undefined,
                shadowSize: shadowSize > 0 ? shadowSize : undefined,
            });
            const dur = Math.max(1, cap.endMs - cap.startMs);
            const animFrac = Math.min(0.45, 180 / dur);
            if (animation === 'pop_in') {
                setTransformProperty(layer, 'scale', undefined, [
                    { t: 0, v: '0.650000,0.650000', e: 'overshoot' },
                    { t: animFrac, v: '1.000000,1.000000' },
                ]);
            }
            else if (animation === 'fade') {
                setTransformProperty(layer, 'opacity', undefined, [
                    { t: 0, v: '0.000000', e: 'easeOut' },
                    { t: animFrac, v: '1.000000' },
                    { t: Math.max(animFrac, 1 - animFrac), v: '1.000000', e: 'easeIn' },
                    { t: 1, v: '0.000000' },
                ]);
            }
            else if (animation === 'slide_up') {
                setTransformProperty(layer, 'location', undefined, [
                    { t: 0, v: `${formatFloat(cx)},${formatFloat(cy + 60)},0.000000`, e: 'snappyOut' },
                    { t: animFrac, v: `${formatFloat(cx)},${formatFloat(cy)},0.000000` },
                ]);
            }
            createdIds.push(layer.attrs.id);
        }
        touchScene(scene);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `import_captions_${captions.length}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, captionCount: createdIds.length, layerIds: createdIds, ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('apply_text_style_preset', 'Apply a ready-made pro typography preset to an existing text layer (tiktok_bold, neon_glow, cinematic_minimal, comic_pop, karaoke_yellow, glass_subtitle).', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string().describe('Target text layer ID'),
        style: z.enum(['tiktok_bold', 'neon_glow', 'cinematic_minimal', 'comic_pop', 'karaoke_yellow', 'glass_subtitle']),
    }, async ({ project, layerId, style }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const layer = found.layer;
        if (layer.tag !== 'text')
            throw new Error(`Layer ${layerId} is <${layer.tag}>, expected <text>`);
        layer.children = layer.children.filter((c) => c.tag !== 'border' && c.tag !== 'shadow');
        const fc = ensureChild(layer, 'fillColor');
        switch (style) {
            case 'tiktok_bold':
                fc.attrs.value = '#ffffffff';
                layer.attrs.size = formatFloat(68);
                layer.children.push({ tag: 'border', attrs: { direction: 'outside', id: '1' }, children: [{ tag: 'color', attrs: { value: '#ff000000' }, children: [] }, { tag: 'size', attrs: { value: '12.000000' }, children: [] }] }, { tag: 'shadow', attrs: { direction: 'outside' }, children: [{ tag: 'color', attrs: { value: '#cc000000' }, children: [] }, { tag: 'size', attrs: { value: '16.000000' }, children: [] }, { tag: 'offset', attrs: { value: '0.000000,8.000000' }, children: [] }] });
                break;
            case 'neon_glow':
                fc.attrs.value = '#ff67e8f9';
                layer.attrs.size = formatFloat(72);
                layer.children.push({
                    tag: 'border',
                    attrs: { direction: 'outside', id: '1' },
                    children: [{ tag: 'color', attrs: { value: '#ffffffff' }, children: [] }, { tag: 'size', attrs: { value: '4.000000' }, children: [] }],
                });
                addEffectToLayer(layer, { effectId: 'glow', params: { radius: 45, alpha: 1.0 } });
                break;
            case 'cinematic_minimal':
                fc.attrs.value = '#fff8fafc';
                layer.attrs.size = formatFloat(46);
                layer.children.push({
                    tag: 'shadow',
                    attrs: { direction: 'outside' },
                    children: [{ tag: 'color', attrs: { value: '#88000000' }, children: [] }, { tag: 'size', attrs: { value: '24.000000' }, children: [] }, { tag: 'offset', attrs: { value: '0.000000,4.000000' }, children: [] }],
                });
                break;
            case 'comic_pop':
                fc.attrs.value = '#fffacc15';
                layer.attrs.size = formatFloat(78);
                layer.children.push({ tag: 'border', attrs: { direction: 'outside', id: '1' }, children: [{ tag: 'color', attrs: { value: '#ff111827' }, children: [] }, { tag: 'size', attrs: { value: '14.000000' }, children: [] }] }, { tag: 'shadow', attrs: { direction: 'outside' }, children: [{ tag: 'color', attrs: { value: '#ffef4444' }, children: [] }, { tag: 'size', attrs: { value: '2.000000' }, children: [] }, { tag: 'offset', attrs: { value: '8.000000,8.000000' }, children: [] }] });
                break;
            case 'karaoke_yellow':
                fc.attrs.value = '#fffde047';
                layer.attrs.size = formatFloat(64);
                layer.children.push({
                    tag: 'border',
                    attrs: { direction: 'outside', id: '1' },
                    children: [{ tag: 'color', attrs: { value: '#ff000000' }, children: [] }, { tag: 'size', attrs: { value: '10.000000' }, children: [] }],
                });
                break;
            case 'glass_subtitle':
                fc.attrs.value = '#e6ffffff';
                layer.attrs.size = formatFloat(50);
                layer.children.push({
                    tag: 'shadow',
                    attrs: { direction: 'outside' },
                    children: [{ tag: 'color', attrs: { value: '#aa0f172a' }, children: [] }, { tag: 'size', attrs: { value: '20.000000' }, children: [] }, { tag: 'offset', attrs: { value: '0.000000,6.000000' }, children: [] }],
                });
                break;
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `text_style_${style}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, style, layer: summarizeLayer(layer), ...saved }, null, 2) }],
        };
    });
    server.tool('list_tts_voices', 'List installed Windows Text-to-Speech (SAPI) voices available for generate_tts_voiceover.', {}, async () => {
        const ps = `Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).GetInstalledVoices() | ForEach-Object { $v=$_.VoiceInfo; [PSCustomObject]@{ name=$v.Name; culture=$v.Culture.Name; gender=$v.Gender.ToString() } } | ConvertTo-Json -Compress`;
        const res = await runCommandAsync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { timeoutMs: 15000 });
        if (res.code !== 0)
            throw new Error(`Failed to list TTS voices: ${res.stderr}`);
        const parsed = res.stdout.trim() ? JSON.parse(res.stdout.trim()) : [];
        const voices = Array.isArray(parsed) ? parsed : [parsed];
        return { content: [{ type: 'text', text: JSON.stringify({ count: voices.length, voices }, null, 2) }] };
    });
    server.tool('generate_tts_voiceover', 'Synthesize a WAV voiceover using Windows TTS, copy it into the project media folder, and add it as an <audio> layer on the timeline.', {
        project: z.string().describe('Project ID or title'),
        text: z.string().min(1).describe('Script text to speak'),
        voice: z.string().optional().describe('Voice name from list_tts_voices (optional, uses default voice if omitted)'),
        rate: z.number().int().min(-10).max(10).optional().default(0).describe('Speech rate -10 (slow) to +10 (fast)'),
        startTime: z.number().nonnegative().optional().default(0).describe('Timeline placement in ms'),
        label: z.string().optional().describe('Audio layer label'),
    }, async ({ project, text, voice, rate, startTime, label }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const mediaDir = projectStore.getProjectMediaDir(projectId);
        const filename = `tts_${Date.now()}.wav`;
        const outWav = path.join(mediaDir, filename);
        const safeText = text.replace(/'/g, "''");
        const safeOut = outWav.replace(/'/g, "''");
        const selectVoice = voice ? `$s.SelectVoice('${voice.replace(/'/g, "''")}');` : '';
        const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ${selectVoice} $s.Rate = ${rate}; $s.SetOutputToWaveFile('${safeOut}'); $s.Speak('${safeText}'); $s.Dispose()`;
        const res = await runCommandAsync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { timeoutMs: 30000 });
        if (res.code !== 0 || !fs.existsSync(outWav)) {
            throw new Error(`TTS synthesis failed: ${res.stderr || res.stdout}`);
        }
        // Compute exact WAV duration from RIFF header (bytes 28..31 = byteRate, 40..43 = data size)
        const buf = fs.readFileSync(outWav);
        const byteRate = buf.length >= 32 ? buf.readUInt32LE(28) : 44100;
        const dataSize = Math.max(0, buf.length - 44);
        const durationMs = Math.max(500, Math.round((dataSize / Math.max(1, byteRate)) * 1000));
        const copied = projectStore.copyMediaIntoProject(projectId, outWav);
        const audioLayer = addMediaLayer(scene, {
            kind: 'audio',
            mediaUri: copied.mediaUri,
            filename: copied.filename,
            mimeType: 'audio/wav',
            fileSize: copied.fileSize,
            durationUs: durationMs * 1000,
            label: label || `TTS: ${text.slice(0, 24)}`,
            startTime,
            endTime: startTime + durationMs,
        });
        const saved = await projectStore.saveScene(projectId, scene, { reason: `tts_${audioLayer.attrs.id}` });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, durationMs, wavPath: outWav, audioLayer: summarizeLayer(audioLayer), ...saved }, null, 2),
                },
            ],
        };
    });
    server.tool('copy_keyframes', 'Copy keyframes (and easing curves) of a transform property from one layer to another layer.', {
        project: z.string().describe('Project ID or title'),
        sourceLayerId: z.string(),
        targetLayerId: z.string(),
        property: z.enum(['location', 'scale', 'rotation', 'pivot', 'opacity']),
    }, async ({ project, sourceLayerId, targetLayerId, property }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const src = findLayerById(scene, sourceLayerId);
        const dst = findLayerById(scene, targetLayerId);
        if (!src)
            throw new Error(`Source layer ${sourceLayerId} not found`);
        if (!dst)
            throw new Error(`Target layer ${targetLayerId} not found`);
        const srcProp = findChild(src.layer, 'transform')?.children.find((c) => c.tag === property);
        if (!srcProp)
            throw new Error(`Source layer has no "${property}" property`);
        const dstTransform = ensureChild(dst.layer, 'transform');
        dstTransform.children = dstTransform.children.filter((c) => c.tag !== property);
        dstTransform.children.push(cloneNode(srcProp));
        const saved = await projectStore.saveScene(projectId, scene, { reason: `copy_kf_${property}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, property, targetLayer: summarizeLayer(dst.layer), ...saved }, null, 2) }],
        };
    });
    server.tool('shift_or_clear_keyframes', 'Shift all keyframes in normalized time (deltaT) OR clear/flatten keyframes on a layer property back to a single static value.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string(),
        action: z.enum(['shift', 'clear']),
        property: z.enum(['location', 'scale', 'rotation', 'pivot', 'opacity', 'all']).default('all'),
        deltaT: z.number().optional().default(0).describe('Normalized time shift (-1.0..1.0) for action="shift"'),
        staticValue: z.string().optional().describe('Optional static value when clearing a single property (defaults to first keyframe value)'),
    }, async ({ project, layerId, action, property, deltaT, staticValue }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const transform = findChild(found.layer, 'transform');
        if (!transform)
            throw new Error(`Layer ${layerId} has no transform`);
        const targets = property === 'all' ? transform.children : transform.children.filter((c) => c.tag === property);
        let modified = 0;
        for (const propNode of targets) {
            const kfs = propNode.children.filter((c) => c.tag === 'kf');
            if (kfs.length === 0)
                continue;
            if (action === 'shift') {
                for (const kf of kfs) {
                    const nt = Math.max(0, Math.min(1, Number(kf.attrs.t || 0) + deltaT));
                    kf.attrs.t = formatFloat(nt);
                    modified++;
                }
            }
            else {
                const keepVal = staticValue ?? kfs[0].attrs.v;
                propNode.children = propNode.children.filter((c) => c.tag !== 'kf');
                propNode.attrs.value = keepVal;
                modified += kfs.length;
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `kf_${action}_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, action, modifiedKeyframes: modified, ...saved }, null, 2) }],
        };
    });
    server.tool('set_easing_all', 'Apply a unified easing curve preset (e.g. snappyOut, easeInOut, overshoot, bounceBack) or raw cubicBezier across all keyframes on a property or entire layer.', {
        project: z.string().describe('Project ID or title'),
        layerId: z.string(),
        easing: z.string().describe('Easing preset name or "cubicBezier x1 y1 x2 y2" or "linear"'),
        scope: z.enum(['transform', 'effects', 'all']).optional().default('all'),
    }, async ({ project, layerId, easing, scope }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        const found = findLayerById(scene, layerId);
        if (!found)
            throw new Error(`Layer ${layerId} not found`);
        const resolved = resolveEasing(easing);
        let updated = 0;
        function applyRec(node) {
            const kfs = node.children.filter((c) => c.tag === 'kf');
            for (let i = 0; i < kfs.length - 1; i++) {
                if (resolved)
                    kfs[i].attrs.e = resolved;
                else
                    delete kfs[i].attrs.e;
                updated++;
            }
            for (const ch of node.children) {
                if (ch.tag !== 'kf' && ch.tag !== 'scene')
                    applyRec(ch);
            }
        }
        if (scope === 'transform' || scope === 'all') {
            const tr = findChild(found.layer, 'transform');
            if (tr)
                applyRec(tr);
        }
        if (scope === 'effects' || scope === 'all') {
            for (const eff of found.layer.children.filter((c) => c.tag === 'effect')) {
                applyRec(eff);
            }
        }
        const saved = await projectStore.saveScene(projectId, scene, { reason: `set_easing_all_${layerId}` });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, easing: resolved || 'linear', updatedKeyframes: updated, ...saved }, null, 2) }],
        };
    });
}
