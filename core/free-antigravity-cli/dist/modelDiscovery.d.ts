export interface DiscoveredModel {
    id: string;
    displayName: string;
}
export interface EndpointDiscoveryResult {
    models: DiscoveredModel[];
    chatCompletionsUrl: string;
    modelsEndpointUrl: string;
}
export declare function normalizeCustomChatUrl(rawUrl: string): string;
export declare function parseModelsPayload(payload: unknown): DiscoveredModel[];
export declare function discoverEndpointModels(rawBaseUrl: string, apiKey: string, timeoutMs?: number): Promise<EndpointDiscoveryResult>;
//# sourceMappingURL=modelDiscovery.d.ts.map