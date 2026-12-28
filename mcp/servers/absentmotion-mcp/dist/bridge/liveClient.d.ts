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
declare class LiveBridgeClient {
    private get baseUrl();
    private request;
    getStatusSafe(): Promise<LiveBridgeStatus>;
    getLiveSceneXml(): Promise<string | null>;
    applyLiveSceneXml(xml: string, reason?: string): Promise<{
        ok: boolean;
        error?: string;
    }>;
    openProject(projectId: string): Promise<{
        ok: boolean;
        projectId?: string;
        error?: string;
    }>;
    closeEditor(): Promise<{
        ok: boolean;
    }>;
    setPlayhead(frameMs: number): Promise<{
        ok: boolean;
        frame?: number;
    }>;
    setPlayback(action: 'play' | 'pause' | 'toggle'): Promise<{
        ok: boolean;
        playing?: boolean;
    }>;
    selectLayer(layerId: string | null): Promise<{
        ok: boolean;
        selectedId?: string | null;
    }>;
    undo(): Promise<{
        ok: boolean;
        canUndo?: boolean;
        canRedo?: boolean;
    }>;
    redo(): Promise<{
        ok: boolean;
        canUndo?: boolean;
        canRedo?: boolean;
    }>;
    renderLiveFrame(opts: {
        timeMs?: number;
        width?: number;
        height?: number;
        outputPath: string;
    }): Promise<{
        ok: boolean;
        outputPath: string;
        width?: number;
        height?: number;
        timeMs?: number;
    }>;
    stepFrame(opts: {
        action?: 'delta' | 'skip_back' | 'skip_forward' | 'start';
        deltaMs?: number;
    }): Promise<{
        ok: boolean;
        frame?: number;
    }>;
    groupNav(opts: {
        action: 'enter' | 'exit' | 'leave_all';
        layerId?: string;
    }): Promise<{
        ok: boolean;
        inGroup?: boolean;
    }>;
    setCanvasView(opts: {
        canvasZoom?: number;
        timelineZoom?: number;
        cameraMode?: boolean;
    }): Promise<{
        ok: boolean;
        canvasZoom?: number;
        timelineZoom?: number;
        cameraMode?: boolean;
    }>;
    execNativeAction(action: string, durationSec?: number): Promise<{
        ok: boolean;
        action?: string;
        frame?: number;
        canUndo?: boolean;
    }>;
}
export declare const liveClient: LiveBridgeClient;
export {};
