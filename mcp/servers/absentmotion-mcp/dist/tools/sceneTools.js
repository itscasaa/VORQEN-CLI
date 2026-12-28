import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { normalizeHexColor, summarizeScene } from '../xml/operations.js';
export function registerSceneTools(server) {
    server.tool('update_scene_settings', 'Update project scene settings: title, resolution (width/height), fps, totalTime (ms), or background color.', {
        project: z.string().describe('Project ID or title'),
        title: z.string().optional().describe('New project title'),
        width: z.number().int().min(64).max(7680).optional().describe('New canvas width'),
        height: z.number().int().min(64).max(7680).optional().describe('New canvas height'),
        fps: z.number().int().min(1).max(240).optional().describe('New FPS'),
        totalTime: z.number().int().min(100).optional().describe('New duration in milliseconds'),
        bgcolor: z.string().optional().describe('New background color (#AARRGGBB or #RRGGBB)'),
    }, async ({ project, title, width, height, fps, totalTime, bgcolor }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        if (title !== undefined)
            scene.attrs.title = title;
        if (width !== undefined) {
            scene.attrs.width = String(width);
            scene.attrs.exportWidth = String(width);
        }
        if (height !== undefined) {
            scene.attrs.height = String(height);
            scene.attrs.exportHeight = String(height);
        }
        if (fps !== undefined)
            scene.attrs.fps = String(fps);
        if (totalTime !== undefined)
            scene.attrs.totalTime = String(totalTime);
        if (bgcolor !== undefined)
            scene.attrs.bgcolor = normalizeHexColor(bgcolor);
        const saved = await projectStore.saveScene(projectId, scene, { reason: 'update_scene_settings' });
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, ...saved, scene: summarizeScene(scene) }, null, 2),
                },
            ],
        };
    });
    server.tool('manage_bookmarks', 'Add, replace, generate by BPM, or clear beat bookmarks (<bookmark t="ms" />) on a project timeline.', {
        project: z.string().describe('Project ID or title'),
        action: z.enum(['add', 'replace', 'generate_bpm', 'clear']).describe('Bookmark operation'),
        timesMs: z.array(z.number().nonnegative()).optional().describe('List of timestamps in ms (for add/replace)'),
        bpm: z.number().positive().optional().describe('Beats per minute (for generate_bpm)'),
        offsetMs: z.number().nonnegative().optional().default(0).describe('First beat offset in ms (for generate_bpm)'),
        endTimeMs: z.number().positive().optional().describe('Stop generating at this ms (defaults to scene totalTime)'),
        subdivision: z.number().positive().optional().default(1).describe('Beats multiplier: 1=quarter, 2=eighth, 0.5=half note'),
    }, async ({ project, action, timesMs, bpm, offsetMs, endTimeMs, subdivision }) => {
        const { projectId, scene } = await projectStore.loadScene(project);
        if (action === 'clear' || action === 'replace' || action === 'generate_bpm') {
            scene.children = scene.children.filter((c) => c.tag !== 'bookmark');
        }
        const toAdd = [];
        if (action === 'add' || action === 'replace') {
            toAdd.push(...(timesMs || []));
        }
        else if (action === 'generate_bpm') {
            if (!bpm)
                throw new Error('bpm is required for generate_bpm');
            const limit = endTimeMs ?? Number(scene.attrs.totalTime || 5000);
            const stepMs = 60000 / (bpm * subdivision);
            for (let t = offsetMs; t <= limit; t += stepMs) {
                toAdd.push(Math.round(t));
            }
        }
        const existingSet = new Set(scene.children.filter((c) => c.tag === 'bookmark').map((c) => Math.round(Number(c.attrs.t))));
        // Insert bookmarks right after <media> declarations
        const insertPos = (() => {
            let idx = 0;
            while (idx < scene.children.length && (scene.children[idx].tag === 'media' || scene.children[idx].tag === 'bookmark')) {
                idx++;
            }
            return idx;
        })();
        const newNodes = [];
        for (const t of toAdd) {
            const rounded = Math.round(t);
            if (!existingSet.has(rounded)) {
                existingSet.add(rounded);
                newNodes.push({ tag: 'bookmark', attrs: { t: String(rounded) }, children: [] });
            }
        }
        scene.children.splice(insertPos, 0, ...newNodes);
        const saved = await projectStore.saveScene(projectId, scene, { reason: `bookmarks_${action}` });
        const bookmarks = scene.children
            .filter((c) => c.tag === 'bookmark')
            .map((c) => Number(c.attrs.t))
            .sort((a, b) => a - b);
        return {
            content: [
                {
                    type: 'text',
                    text: JSON.stringify({ ok: true, projectId, bookmarkCount: bookmarks.length, bookmarks, ...saved }, null, 2),
                },
            ],
        };
    });
}
