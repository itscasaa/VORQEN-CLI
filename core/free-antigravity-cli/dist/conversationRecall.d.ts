export interface RecallBodyShape {
    systemInstruction?: {
        parts: {
            text?: string;
        }[];
    };
    contents?: {
        role?: string;
        parts?: {
            text?: string;
            functionCall?: unknown;
            functionResponse?: unknown;
            thought?: boolean;
        }[];
    }[];
}
export interface RecallOptions {
    binaryPath?: string;
    brainDir?: string;
    topN?: number;
}
export declare function extractPlainUserPrompt(rawText: string): string;
export declare function hasRecallIntent(text: string): boolean;
export declare function injectConversationRecallIfNeeded<T extends RecallBodyShape>(geminiBody: T, options?: RecallOptions): T;
//# sourceMappingURL=conversationRecall.d.ts.map