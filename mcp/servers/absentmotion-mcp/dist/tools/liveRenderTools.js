import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { PATHS } from '../config.js';
import { projectStore } from '../store/projectStore.js';
import { liveClient } from '../bridge/liveClient.js';
import { exportProjectHeadless, launchLiveAppDetached, renderFrameHeadless } from '../bridge/jvmRunner.js';
export function registerLiveRenderTools(server) {
    server.tool('render_frame', 'Render a visual PNG preview of a project at a specific timestamp (ms) using AbsentMotion\'s native C++ engine (amdesktop.dll). Returns file path AND inline image so AI can visually inspect its edit.', {
        project: z.string().describe('Project ID or title'),
        timeMs: z.number().nonnegative().optional().default(0).describe('Timestamp in milliseconds to render'),
        width: z.number().int().min(0).max(4096).optional().default(0).describe('Optional output width (0 = auto fit up to 1200px)'),
        height: z.number().int().min(0).max(4096).optional().default(0).describe('Optional output height (0 = auto)'),
        outputPath: z.string().optional().describe('Optional custom PNG save path (defaults to AbsentMotion cache/export folder)'),
        returnImage: z.boolean().optional().default(true).describe('Return inline base64 PNG image content so vision models can see the frame'),
    }, async ({ project, timeMs, width, height, outputPath, returnImage }) => {
        const projectId = projectStore.resolveProjectId(project);
        const xmlPath = projectStore.getProjectXmlPath(projectId);
        const outPath = outputPath ||
            path.join(PATHS.exportCacheDir, `mcp_preview_${projectId}_${Math.round(timeMs)}ms.png`);
        fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
        // Prefer Live Bridge if this project is open in Live mode (instant in-memory render!)
        const liveStatus = await liveClient.getStatusSafe();
        let mode = 'headless_helper';
        let extraLog = '';
        if (liveStatus.connected && liveStatus.openProjectId === projectId) {
            try {
                await liveClient.renderLiveFrame({ timeMs: Math.round(timeMs), width, height, outputPath: outPath });
                mode = 'live';
            }
            catch {
                const res = await renderFrameHeadless({ xmlPath, outputPath: outPath, timeMs, width, height });
                mode = res.usedHelper ? 'headless_helper' : 'native_cli';
                extraLog = res.stdout;
            }
        }
        else {
            const res = await renderFrameHeadless({ xmlPath, outputPath: outPath, timeMs, width, height });
            mode = res.usedHelper ? 'headless_helper' : 'native_cli';
            extraLog = res.stdout;
        }
        const stat = fs.statSync(outPath);
        const content = [
            {
                type: 'text',
                text: JSON.stringify({
                    ok: true,
                    projectId,
                    timeMs: Math.round(timeMs),
                    mode,
                    outputPath: path.resolve(outPath),
                    bytes: stat.size,
                    ...(extraLog ? { engineLog: extraLog } : {}),
                }, null, 2),
            },
        ];
        if (returnImage && stat.size <= 8 * 1024 * 1024) {
            const base64 = fs.readFileSync(outPath).toString('base64');
            content.push({
                type: 'image',
                data: base64,
                mimeType: 'image/png',
            });
        }
        return { content };
    });
    server.tool('export_project', 'Export a project to video (MP4/MOV/WebM/MKV), GIF, Audio, or high-res PNG using AbsentMotion\'s native Exporter engine.', {
        project: z.string().describe('Project ID or title'),
        outputPath: z.string().describe('Absolute path for output file (e.g. C:\\Users\\ndenz\\Videos\\AbsentMotion\\out.mp4)'),
        kind: z.enum(['video', 'gif', 'image', 'audio']).optional().default('video'),
        shortSide: z.number().int().min(240).max(2160).optional().default(1080).describe('Short-side resolution (e.g. 720, 1080, 1440, 2160)'),
        fps: z.number().int().min(1).max(120).optional().default(60),
        codec: z.enum(['h264', 'hevc', 'av1', 'vp9', 'prores']).optional().default('h264'),
        container: z.enum(['mp4', 'mov', 'webm', 'mkv']).optional().default('mp4'),
        quality: z.number().min(0.1).max(1.0).optional().default(0.85),
        frameMs: z.number().nonnegative().optional().default(0).describe('Frame timestamp in ms (only for kind="image")'),
    }, async ({ project, outputPath, kind, shortSide, fps, codec, container, quality, frameMs }) => {
        const projectId = projectStore.resolveProjectId(project);
        const xmlPath = projectStore.getProjectXmlPath(projectId);
        const res = await exportProjectHeadless({
            xmlPath,
            outputPath,
            kind,
            shortSide,
            fps,
            codec,
            container,
            quality,
            frameMs,
        });
        return {
            content: [{ type: 'text', text: JSON.stringify({ ...res, projectId }, null, 2) }],
        };
    });
    server.tool('launch_live_absentmotion', 'Launch AbsentMotion PC desktop app with the Live MCP Bridge enabled (http://127.0.0.1:47821) so edits sync in real time to the open canvas.', {
        waitForReadyMs: z.number().int().min(0).max(30000).optional().default(10000).describe('Wait up to N ms for the live bridge HTTP server to respond'),
    }, async ({ waitForReadyMs }) => {
        const existing = await liveClient.getStatusSafe();
        if (existing.connected) {
            return {
                content: [{ type: 'text', text: JSON.stringify({ ok: true, alreadyRunning: true, status: existing }, null, 2) }],
            };
        }
        const launched = launchLiveAppDetached(PATHS.bridgePort);
        const deadline = Date.now() + waitForReadyMs;
        let status = await liveClient.getStatusSafe();
        while (!status.connected && Date.now() < deadline) {
            await new Promise((r) => setTimeout(r, 500));
            status = await liveClient.getStatusSafe();
        }
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, launched, ready: status.connected, status }, null, 2),
                },
            ],
        };
    });
    server.tool('live_status', 'Get real-time status of the running AbsentMotion Live App Bridge (open project, playhead frame, playing state, selected layer, undo/redo availability).', {}, async () => {
        const status = await liveClient.getStatusSafe();
        return {
            content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
        };
    });
    server.tool('live_open_project', 'Open a project directly inside the running AbsentMotion Live UI window.', {
        project: z.string().describe('Project ID or title to open in the live editor'),
    }, async ({ project }) => {
        const projectId = projectStore.resolveProjectId(project);
        const res = await liveClient.openProject(projectId);
        return {
            content: [{ type: 'text', text: JSON.stringify({ ...res, projectId }, null, 2) }],
        };
    });
    server.tool('live_close_editor', 'Close the currently open project in the running AbsentMotion Live UI and return to the Home screen.', {}, async () => {
        const res = await liveClient.closeEditor();
        return {
            content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        };
    });
    server.tool('live_set_playhead', 'Move the timeline playhead to a specific timestamp (ms) in the running AbsentMotion Live UI.', {
        timeMs: z.number().nonnegative().describe('Target playhead time in milliseconds'),
    }, async ({ timeMs }) => {
        const res = await liveClient.setPlayhead(timeMs);
        return {
            content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        };
    });
    server.tool('live_playback', 'Control live preview playback (play, pause, or toggle) in the running AbsentMotion Live UI.', {
        action: z.enum(['play', 'pause', 'toggle']),
    }, async ({ action }) => {
        const res = await liveClient.setPlayback(action);
        return {
            content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        };
    });
    server.tool('live_select_layer', 'Select a specific layer (or clear selection with null) in the running AbsentMotion Live UI.', {
        layerId: z.string().nullable().describe('Layer ID to select, or null to deselect'),
    }, async ({ layerId }) => {
        const res = await liveClient.selectLayer(layerId);
        return {
            content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        };
    });
    server.tool('live_undo_redo', 'Trigger Undo or Redo directly inside the running AbsentMotion Live UI.', {
        action: z.enum(['undo', 'redo']),
    }, async ({ action }) => {
        const res = action === 'undo' ? await liveClient.undo() : await liveClient.redo();
        return {
            content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        };
    });
    server.tool('live_step_frame', 'Step the live playhead forward/backward by ms, jump to start, or skip to next/previous keyframe or bookmark.', {
        action: z.enum(['delta', 'skip_back', 'skip_forward', 'start']).default('delta'),
        deltaMs: z.number().optional().default(17).describe('Milliseconds to step (negative = backward, positive = forward, e.g. 17ms = ~1 frame at 60fps)'),
    }, async (args) => {
        const res = await liveClient.stepFrame(args);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
    });
    server.tool('live_group_nav', 'Enter an <embedScene> group, exit one group level, or return to the root scene in the running AbsentMotion Live UI.', {
        action: z.enum(['enter', 'exit', 'leave_all']),
        layerId: z.string().optional().describe('Group layer ID (required when action="enter")'),
    }, async (args) => {
        const res = await liveClient.groupNav(args);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
    });
    server.tool('live_canvas_view', 'Control live canvas zoom, timeline zoom, and active camera view toggle in AbsentMotion.', {
        canvasZoom: z.number().positive().optional(),
        timelineZoom: z.number().positive().optional(),
        cameraMode: z.boolean().optional(),
    }, async (args) => {
        const res = await liveClient.setCanvasView(args);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
    });
    server.tool('live_native_action', 'Execute an official built-in AbsentMotion EditorAction directly on the currently selected layer & playhead in the live open window (split, trim_start, trim_end, freeze_frame, flip_h, flip_v, toggle_mask, toggle_ignore_camera, ungroup, extract_audio, reverse_remap, stretch_end_to_playhead, toggle_keyframe, select_all, deselect, duplicate, delete, add_null, add_camera, add_light).', {
        action: z.enum([
            'split',
            'trim_start',
            'trim_end',
            'freeze_frame',
            'flip_h',
            'flip_v',
            'toggle_mask',
            'toggle_ignore_camera',
            'ungroup',
            'extract_audio',
            'reverse_remap',
            'stretch_end_to_playhead',
            'toggle_keyframe',
            'select_all',
            'deselect',
            'duplicate',
            'delete',
            'add_null',
            'add_camera',
            'add_light',
        ]),
        durationSec: z.number().positive().optional().describe('Hold duration in seconds (only for freeze_frame, default 1.5s)'),
    }, async ({ action, durationSec }) => {
        const res = await liveClient.execNativeAction(action, durationSec);
        return { content: [{ type: 'text', text: JSON.stringify(res, null, 2) }] };
    });
}
