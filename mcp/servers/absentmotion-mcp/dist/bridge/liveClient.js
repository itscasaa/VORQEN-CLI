import { PATHS } from '../config.js';
class LiveBridgeClient {
    get baseUrl() {
        return `http://${PATHS.bridgeHost}:${PATHS.bridgePort}`;
    }
    async request(method, endpoint, body, timeoutMs = 4000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(`${this.baseUrl}${endpoint}`, {
                method,
                headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
                body: body !== undefined ? JSON.stringify(body) : undefined,
                signal: controller.signal,
            });
            const text = await res.text();
            let parsed;
            try {
                parsed = text ? JSON.parse(text) : {};
            }
            catch {
                parsed = { raw: text };
            }
            if (!res.ok) {
                const errMsg = typeof parsed === 'object' && parsed !== null && 'error' in parsed
                    ? String(parsed.error)
                    : `HTTP ${res.status}: ${text}`;
                throw new Error(errMsg);
            }
            return parsed;
        }
        finally {
            clearTimeout(timer);
        }
    }
    async getStatusSafe() {
        try {
            const data = await this.request('GET', '/api/status', undefined, 1200);
            return { connected: true, ...data };
        }
        catch {
            return { connected: false };
        }
    }
    async getLiveSceneXml() {
        try {
            const data = await this.request('GET', '/api/scene', undefined, 4000);
            return data.ok && data.xml ? data.xml : null;
        }
        catch {
            return null;
        }
    }
    async applyLiveSceneXml(xml, reason = 'MCP Edit') {
        return this.request('POST', '/api/scene', { xml, reason }, 8000);
    }
    async openProject(projectId) {
        return this.request('POST', '/api/open', { projectId }, 10000);
    }
    async closeEditor() {
        return this.request('POST', '/api/close', {}, 6000);
    }
    async setPlayhead(frameMs) {
        return this.request('POST', '/api/playhead', { frame: Math.round(frameMs) }, 4000);
    }
    async setPlayback(action) {
        return this.request('POST', '/api/playback', { action }, 4000);
    }
    async selectLayer(layerId) {
        return this.request('POST', '/api/select', { layerId }, 4000);
    }
    async undo() {
        return this.request('POST', '/api/undo', {}, 4000);
    }
    async redo() {
        return this.request('POST', '/api/redo', {}, 4000);
    }
    async renderLiveFrame(opts) {
        return this.request('POST', '/api/render-frame', opts, 20000);
    }
    async stepFrame(opts) {
        return this.request('POST', '/api/step-frame', opts, 4000);
    }
    async groupNav(opts) {
        return this.request('POST', '/api/group', opts, 4000);
    }
    async setCanvasView(opts) {
        return this.request('POST', '/api/view', opts, 4000);
    }
    async execNativeAction(action, durationSec) {
        return this.request('POST', '/api/action', { action, ...(durationSec !== undefined ? { durationSec } : {}) }, 8000);
    }
}
export const liveClient = new LiveBridgeClient();
