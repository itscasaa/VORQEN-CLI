import { PATHS } from '../config.js';

export interface LiveBridgeStatus {
  connected: boolean;
  appVersion?: string;
  openProjectId?: string | null;
  projectTitle?: string | null;
  frame?: number;
  playing?: boolean;
  selectedId?: string | null;
  canUndo?: boolean;
  canRedo?: boolean;
  inGroup?: boolean;
  canvasZoom?: number;
  exportRunning?: boolean;
  exportProgress?: number;
  error?: string;
}

class LiveBridgeClient {
  private get baseUrl(): string {
    return `http://${PATHS.bridgeHost}:${PATHS.bridgePort}`;
  }

  private async request<T>(method: string, endpoint: string, body?: unknown, timeoutMs = 4000): Promise<T> {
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
      let parsed: unknown;
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        parsed = { raw: text };
      }
      if (!res.ok) {
        const errMsg = typeof parsed === 'object' && parsed !== null && 'error' in parsed
          ? String((parsed as Record<string, unknown>).error)
          : `HTTP ${res.status}: ${text}`;
        throw new Error(errMsg);
      }
      return parsed as T;
    } finally {
      clearTimeout(timer);
    }
  }

  public async getStatusSafe(): Promise<LiveBridgeStatus> {
    try {
      const data = await this.request<Omit<LiveBridgeStatus, 'connected'>>('GET', '/api/status', undefined, 1200);
      return { connected: true, ...data };
    } catch {
      return { connected: false };
    }
  }

  public async getLiveSceneXml(): Promise<string | null> {
    try {
      const data = await this.request<{ ok: boolean; xml?: string }>('GET', '/api/scene', undefined, 4000);
      return data.ok && data.xml ? data.xml : null;
    } catch {
      return null;
    }
  }

  public async applyLiveSceneXml(xml: string, reason = 'MCP Edit'): Promise<{ ok: boolean; error?: string }> {
    return this.request('POST', '/api/scene', { xml, reason }, 8000);
  }

  public async openProject(projectId: string): Promise<{ ok: boolean; projectId?: string; error?: string }> {
    return this.request('POST', '/api/open', { projectId }, 10000);
  }

  public async closeEditor(): Promise<{ ok: boolean }> {
    return this.request('POST', '/api/close', {}, 6000);
  }

  public async setPlayhead(frameMs: number): Promise<{ ok: boolean; frame?: number }> {
    return this.request('POST', '/api/playhead', { frame: Math.round(frameMs) }, 4000);
  }

  public async setPlayback(action: 'play' | 'pause' | 'toggle'): Promise<{ ok: boolean; playing?: boolean }> {
    return this.request('POST', '/api/playback', { action }, 4000);
  }

  public async selectLayer(layerId: string | null): Promise<{ ok: boolean; selectedId?: string | null }> {
    return this.request('POST', '/api/select', { layerId }, 4000);
  }

  public async undo(): Promise<{ ok: boolean; canUndo?: boolean; canRedo?: boolean }> {
    return this.request('POST', '/api/undo', {}, 4000);
  }

  public async redo(): Promise<{ ok: boolean; canUndo?: boolean; canRedo?: boolean }> {
    return this.request('POST', '/api/redo', {}, 4000);
  }

  public async renderLiveFrame(opts: {
    timeMs?: number;
    width?: number;
    height?: number;
    outputPath: string;
  }): Promise<{ ok: boolean; outputPath: string; width?: number; height?: number; timeMs?: number }> {
    return this.request('POST', '/api/render-frame', opts, 20000);
  }

  public async stepFrame(opts: { action?: 'delta' | 'skip_back' | 'skip_forward' | 'start'; deltaMs?: number }): Promise<{ ok: boolean; frame?: number }> {
    return this.request('POST', '/api/step-frame', opts, 4000);
  }

  public async groupNav(opts: { action: 'enter' | 'exit' | 'leave_all'; layerId?: string }): Promise<{ ok: boolean; inGroup?: boolean }> {
    return this.request('POST', '/api/group', opts, 4000);
  }

  public async setCanvasView(opts: { canvasZoom?: number; timelineZoom?: number; cameraMode?: boolean }): Promise<{ ok: boolean; canvasZoom?: number; timelineZoom?: number; cameraMode?: boolean }> {
    return this.request('POST', '/api/view', opts, 4000);
  }

  public async execNativeAction(action: string, durationSec?: number): Promise<{ ok: boolean; action?: string; frame?: number; canUndo?: boolean }> {
    return this.request('POST', '/api/action', { action, ...(durationSec !== undefined ? { durationSec } : {}) }, 8000);
  }
}

export const liveClient = new LiveBridgeClient();
