import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PATHS } from '../config.js';
import { parseXml, serializeXml } from '../xml/parser.js';
import { createEmptyScene, touchScene } from '../xml/operations.js';
import { liveClient } from '../bridge/liveClient.js';
const MIME_MAP = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.bmp': 'image/bmp',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.webm': 'video/webm',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.aac': 'audio/aac',
    '.m4a': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
};
export function inferMimeType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return MIME_MAP[ext] || 'application/octet-stream';
}
export function inferMediaKind(mime) {
    if (mime.startsWith('video/'))
        return 'video';
    if (mime.startsWith('audio/'))
        return 'audio';
    return 'image';
}
export function toAbsentFileUri(filePath) {
    // AbsentMotion uses "file:/C:/Users/..." format (single slash after file:)
    const url = pathToFileURL(path.resolve(filePath)).href;
    return url.replace(/^file:\/\/\//, 'file:/');
}
export class ProjectStoreManager {
    ensureDirectories() {
        fs.mkdirSync(PATHS.projectsDir, { recursive: true });
        fs.mkdirSync(PATHS.versionsDir, { recursive: true });
        fs.mkdirSync(PATHS.mediaDir, { recursive: true });
    }
    getProjectXmlPath(projectId) {
        return path.join(PATHS.projectsDir, `${projectId}.xml`);
    }
    getProjectMediaDir(projectId) {
        const dir = path.join(PATHS.mediaDir, projectId);
        fs.mkdirSync(dir, { recursive: true });
        return dir;
    }
    readIndexRaw() {
        if (!fs.existsSync(PATHS.projectsIndex))
            return {};
        try {
            return JSON.parse(fs.readFileSync(PATHS.projectsIndex, 'utf8'));
        }
        catch {
            return {};
        }
    }
    writeIndexRaw(index) {
        this.ensureDirectories();
        const tmp = `${PATHS.projectsIndex}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(index), 'utf8');
        fs.renameSync(tmp, PATHS.projectsIndex);
    }
    listProjects() {
        this.ensureDirectories();
        const raw = this.readIndexRaw();
        const files = fs.readdirSync(PATHS.projectsDir).filter((f) => f.endsWith('.xml'));
        const entries = [];
        const seen = new Set();
        for (const file of files) {
            const id = path.basename(file, '.xml');
            seen.add(id);
            const xmlPath = path.join(PATHS.projectsDir, file);
            const pngPath = path.join(PATHS.projectsDir, `${id}.png`);
            const stat = fs.statSync(xmlPath);
            const tuple = raw[id];
            if (tuple) {
                entries.push({
                    id,
                    title: tuple[0],
                    width: tuple[1],
                    height: tuple[2],
                    fps: tuple[3],
                    totalTime: tuple[4],
                    xmlBytes: stat.size,
                    modifiedTime: tuple[6] || stat.mtimeMs,
                    pinned: Boolean(tuple[7]),
                    hasThumbnail: fs.existsSync(pngPath),
                    xmlPath,
                });
            }
            else {
                // Parse header quickly
                try {
                    const scene = parseXml(fs.readFileSync(xmlPath, 'utf8'));
                    entries.push({
                        id,
                        title: scene.attrs.title || id,
                        width: Number(scene.attrs.width || 1080),
                        height: Number(scene.attrs.height || 1920),
                        fps: Number(scene.attrs.fps || 60),
                        totalTime: Number(scene.attrs.totalTime || 5000),
                        xmlBytes: stat.size,
                        modifiedTime: Number(scene.attrs.modifiedTime || stat.mtimeMs),
                        pinned: false,
                        hasThumbnail: fs.existsSync(pngPath),
                        xmlPath,
                    });
                }
                catch {
                    entries.push({
                        id,
                        title: id,
                        width: 1080,
                        height: 1920,
                        fps: 60,
                        totalTime: 0,
                        xmlBytes: stat.size,
                        modifiedTime: stat.mtimeMs,
                        pinned: false,
                        hasThumbnail: fs.existsSync(pngPath),
                        xmlPath,
                    });
                }
            }
        }
        entries.sort((a, b) => b.modifiedTime - a.modifiedTime);
        return entries;
    }
    resolveProjectId(idOrTitle) {
        const xmlPath = this.getProjectXmlPath(idOrTitle);
        if (fs.existsSync(xmlPath))
            return idOrTitle;
        const all = this.listProjects();
        const q = idOrTitle.trim().toLowerCase();
        const exact = all.find((p) => p.title.toLowerCase() === q);
        if (exact)
            return exact.id;
        const partial = all.find((p) => p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
        if (partial)
            return partial.id;
        throw new Error(`Project not found: "${idOrTitle}". Use list_projects to see available project IDs.`);
    }
    async loadScene(projectIdOrTitle) {
        const projectId = this.resolveProjectId(projectIdOrTitle);
        // If Live Bridge is connected and has this exact project open, read live in-memory XML!
        const liveStatus = await liveClient.getStatusSafe();
        if (liveStatus?.connected && liveStatus.openProjectId === projectId) {
            const liveXml = await liveClient.getLiveSceneXml();
            if (liveXml) {
                return { projectId, scene: parseXml(liveXml), source: 'live' };
            }
        }
        const xmlPath = this.getProjectXmlPath(projectId);
        const xmlText = fs.readFileSync(xmlPath, 'utf8');
        return { projectId, scene: parseXml(xmlText), source: 'disk' };
    }
    createBackup(projectId, note = 'mcp') {
        const xmlPath = this.getProjectXmlPath(projectId);
        if (!fs.existsSync(xmlPath))
            return null;
        const dir = path.join(PATHS.versionsDir, projectId);
        fs.mkdirSync(dir, { recursive: true });
        const ts = Date.now();
        const safeNote = note.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
        const backupFile = path.join(dir, `${ts}_${safeNote}.xml`);
        fs.copyFileSync(xmlPath, backupFile);
        return backupFile;
    }
    listBackups(projectIdOrTitle) {
        const projectId = this.resolveProjectId(projectIdOrTitle);
        const dir = path.join(PATHS.versionsDir, projectId);
        if (!fs.existsSync(dir))
            return [];
        return fs
            .readdirSync(dir)
            .filter((f) => f.endsWith('.xml'))
            .map((f) => {
            const full = path.join(dir, f);
            const stat = fs.statSync(full);
            return { file: f, path: full, size: stat.size, modifiedTime: stat.mtimeMs };
        })
            .sort((a, b) => b.modifiedTime - a.modifiedTime);
    }
    async restoreBackup(projectIdOrTitle, backupFilename) {
        const projectId = this.resolveProjectId(projectIdOrTitle);
        const backupPath = path.join(PATHS.versionsDir, projectId, backupFilename);
        if (!fs.existsSync(backupPath)) {
            throw new Error(`Backup file not found: ${backupFilename}`);
        }
        this.createBackup(projectId, 'pre_restore');
        const xml = fs.readFileSync(backupPath, 'utf8');
        const scene = parseXml(xml);
        const saveRes = await this.saveScene(projectId, scene, { backup: false, reason: `restore:${backupFilename}` });
        return { projectId, restoredFrom: backupPath, syncedToLive: saveRes.syncedToLive };
    }
    async saveScene(projectId, scene, opts = {}) {
        this.ensureDirectories();
        touchScene(scene);
        let backupPath = null;
        if (opts.backup !== false) {
            backupPath = this.createBackup(projectId, opts.reason || 'edit');
        }
        const xmlString = serializeXml(scene, true);
        const xmlPath = this.getProjectXmlPath(projectId);
        const tmpPath = `${xmlPath}.tmp`;
        fs.writeFileSync(tmpPath, xmlString, 'utf8');
        fs.renameSync(tmpPath, xmlPath);
        const bytes = Buffer.byteLength(xmlString, 'utf8');
        this.syncProjectIndexEntry(projectId, scene, bytes);
        // If Live Bridge is running and currently editing this project, push directly into EditorState (with Undo/Redo!)
        let syncedToLive = false;
        if (opts.syncLive !== false) {
            const liveStatus = await liveClient.getStatusSafe();
            if (liveStatus?.connected && liveStatus.openProjectId === projectId) {
                const res = await liveClient.applyLiveSceneXml(xmlString, opts.reason || 'MCP Edit');
                syncedToLive = Boolean(res?.ok);
            }
        }
        return { xmlPath, xmlBytes: bytes, backupPath, syncedToLive };
    }
    syncProjectIndexEntry(projectId, scene, xmlBytes) {
        const raw = this.readIndexRaw();
        const existing = raw[projectId];
        raw[projectId] = [
            scene.attrs.title || existing?.[0] || 'Untitled',
            Number(scene.attrs.width || 1080),
            Number(scene.attrs.height || 1920),
            Number(scene.attrs.fps || 60),
            Number(scene.attrs.totalTime || 5000),
            xmlBytes,
            Number(scene.attrs.modifiedTime || Date.now()),
            existing ? Boolean(existing[7]) : false,
        ];
        this.writeIndexRaw(raw);
    }
    async createProject(opts) {
        this.ensureDirectories();
        const projectId = `p${Date.now()}`;
        const scene = createEmptyScene(opts);
        const { xmlPath } = await this.saveScene(projectId, scene, { backup: false, syncLive: false });
        return { projectId, xmlPath, scene };
    }
    async duplicateProject(projectIdOrTitle, newTitle) {
        const srcId = this.resolveProjectId(projectIdOrTitle);
        const { scene } = await this.loadScene(srcId);
        const newId = `p${Date.now()}`;
        const title = newTitle || `${scene.attrs.title || srcId} (Copy)`;
        scene.attrs.title = title;
        // Copy media folder if present and rewrite URIs
        const srcMediaDir = path.join(PATHS.mediaDir, srcId);
        const dstMediaDir = path.join(PATHS.mediaDir, newId);
        if (fs.existsSync(srcMediaDir)) {
            fs.cpSync(srcMediaDir, dstMediaDir, { recursive: true });
            const xmlStr = serializeXml(scene, true).replaceAll(`/media/${srcId}/`, `/media/${newId}/`);
            const rewritten = parseXml(xmlStr);
            const { xmlPath } = await this.saveScene(newId, rewritten, { backup: false, syncLive: false });
            return { projectId: newId, xmlPath, title };
        }
        const { xmlPath } = await this.saveScene(newId, scene, { backup: false, syncLive: false });
        return { projectId: newId, xmlPath, title };
    }
    async importXmlProject(xmlFilePath, customTitle) {
        if (!fs.existsSync(xmlFilePath)) {
            throw new Error(`XML file not found: ${xmlFilePath}`);
        }
        const xmlText = fs.readFileSync(xmlFilePath, 'utf8');
        const scene = parseXml(xmlText);
        if (scene.tag !== 'scene') {
            throw new Error(`Invalid AbsentMotion XML: root tag is <${scene.tag}>, expected <scene>`);
        }
        if (customTitle)
            scene.attrs.title = customTitle;
        const projectId = `p${Date.now()}`;
        const { xmlPath } = await this.saveScene(projectId, scene, { backup: false, syncLive: false });
        return { projectId, xmlPath, title: scene.attrs.title || projectId };
    }
    async exportXmlProject(projectIdOrTitle, outputPath) {
        const { projectId, scene } = await this.loadScene(projectIdOrTitle);
        fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
        const xml = serializeXml(scene, true);
        fs.writeFileSync(outputPath, xml, 'utf8');
        return { projectId, outputPath: path.resolve(outputPath), bytes: Buffer.byteLength(xml, 'utf8') };
    }
    copyMediaIntoProject(projectId, sourceFilePath) {
        const absSrc = path.resolve(sourceFilePath);
        if (!fs.existsSync(absSrc)) {
            throw new Error(`Media file not found: ${absSrc}`);
        }
        const mediaDir = this.getProjectMediaDir(projectId);
        const filename = path.basename(absSrc);
        const destPath = path.join(mediaDir, filename);
        if (path.resolve(destPath).toLowerCase() !== absSrc.toLowerCase()) {
            fs.copyFileSync(absSrc, destPath);
        }
        const stat = fs.statSync(destPath);
        const mimeType = inferMimeType(destPath);
        return {
            destPath,
            mediaUri: toAbsentFileUri(destPath),
            filename,
            mimeType,
            kind: inferMediaKind(mimeType),
            fileSize: stat.size,
        };
    }
}
export const projectStore = new ProjectStoreManager();
