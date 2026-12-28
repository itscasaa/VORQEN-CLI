import type { ClickParams, ClickResponse, Config, CreateTabParams, HealthResponse, LinkResponse, NavigationActionResponse, NavigateResponse, PresetsResponse, SnapshotResponse, StatsResponse, TabResponse, ToggleDisplayResponse, YouTubeTranscriptResponse } from "./types.js";
export declare class CamofoxClient {
    private readonly baseUrl;
    private readonly timeout;
    private readonly apiKey?;
    constructor(config: Config);
    healthCheck(): Promise<HealthResponse>;
    listPresets(): Promise<PresetsResponse>;
    createTab(params: CreateTabParams): Promise<TabResponse>;
    closeTab(tabId: string, userId: string): Promise<void>;
    navigate(tabId: string, url: string, userId: string): Promise<NavigateResponse>;
    navigateMacro(tabId: string, macro: string, query: string, userId: string): Promise<NavigateResponse>;
    goBack(tabId: string, userId: string): Promise<NavigationActionResponse>;
    goForward(tabId: string, userId: string): Promise<NavigationActionResponse>;
    refresh(tabId: string, userId: string): Promise<NavigationActionResponse>;
    click(tabId: string, params: ClickParams, userId: string): Promise<ClickResponse>;
    typeText(tabId: string, locator: {
        ref?: string;
        selector?: string;
    }, text: string, userId: string): Promise<void>;
    smartTypeText(tabId: string, locator: {
        ref?: string;
        selector?: string;
    }, text: string, userId: string): Promise<void>;
    pressKey(tabId: string, key: string, userId: string): Promise<void>;
    scroll(tabId: string, direction: string, amount: number | undefined, userId: string): Promise<void>;
    scrollElement(tabId: string, params: {
        selector?: string;
        ref?: string;
        deltaX?: number;
        deltaY?: number;
        scrollTo?: {
            top?: number;
            left?: number;
        };
    }, userId: string): Promise<{
        ok: boolean;
        scrollPosition: {
            scrollTop: number;
            scrollLeft: number;
            scrollHeight: number;
            clientHeight: number;
            scrollWidth: number;
            clientWidth: number;
        };
    }>;
    evaluate(tabId: string, expression: string, userId: string, timeout?: number): Promise<{
        ok: boolean;
        result?: unknown;
        resultType?: string;
        truncated?: boolean;
        error?: string;
        errorType?: string;
    }>;
    waitForReady(tabId: string, userId: string, timeout?: number, waitForNetwork?: boolean): Promise<{
        ready: boolean;
    }>;
    hover(tabId: string, params: {
        ref?: string;
        selector?: string;
    }, userId: string): Promise<void>;
    waitForText(tabId: string, userId: string, text: string, timeoutMs?: number): Promise<void>;
    closeSession(userId: string): Promise<void>;
    toggleDisplay(userId: string, headless: boolean | "virtual"): Promise<ToggleDisplayResponse>;
    snapshot(tabId: string, userId: string, offset?: number): Promise<SnapshotResponse>;
    youtubeTranscript(url: string, languages?: string[]): Promise<YouTubeTranscriptResponse>;
    screenshot(tabId: string, userId: string, fullPage?: boolean): Promise<Buffer>;
    getLinks(tabId: string, userId: string): Promise<LinkResponse>;
    getLinksWithOptions(tabId: string, userId: string, options?: {
        scope?: string;
        extension?: string;
        downloadOnly?: boolean;
    }): Promise<LinkResponse>;
    listTabDownloads(tabId: string, userId: string, filters?: {
        status?: string;
        extension?: string;
        mimeType?: string;
        minSize?: number;
        maxSize?: number;
        sort?: string;
        limit?: number;
        offset?: number;
    }): Promise<any>;
    listUserDownloads(userId: string, filters?: {
        status?: string;
        extension?: string;
        mimeType?: string;
        minSize?: number;
        maxSize?: number;
        sort?: string;
        limit?: number;
        offset?: number;
    }): Promise<any>;
    getDownload(downloadId: string, userId: string): Promise<any>;
    getDownloadContent(downloadId: string, userId: string): Promise<Buffer>;
    deleteDownload(downloadId: string, userId: string): Promise<any>;
    extractResources(tabId: string, params: {
        userId: string;
        selector?: string;
        ref?: string;
        types?: string[];
        extensions?: string[];
        resolveBlobs?: boolean;
        triggerLazyLoad?: boolean;
        maxDepth?: number;
    }): Promise<any>;
    extractStructured(tabId: string, params: {
        userId: string;
        schema: Record<string, unknown>;
    }): Promise<any>;
    batchDownload(tabId: string, params: {
        userId: string;
        selector?: string;
        ref?: string;
        types?: string[];
        extensions?: string[];
        resolveBlobs?: boolean;
        concurrency?: number;
        maxFiles?: number;
    }): Promise<any>;
    resolveBlobs(tabId: string, userId: string, urls: string[]): Promise<any>;
    getStats(tabId: string, userId: string): Promise<StatsResponse>;
    exportCookies(tabId: string, userId: string): Promise<unknown[]>;
    importCookies(userId: string, cookies: unknown[], tabId?: string): Promise<void>;
    private requestJson;
    private requestBinary;
    private requestNoContent;
    private request;
    private buildHttpError;
}
//# sourceMappingURL=client.d.ts.map