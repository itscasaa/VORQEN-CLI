/**
 * Fast Context & Tool Optimizer for custom OpenAI-compatible models.
 *
 * Cuts ~55 KB per-turn overhead down to ~10-14 KB by:
 * 1. Dynamically filtering <skills> (60 skills -> top relevant skills for the user's prompt)
 *    and removing ceremonial meta-skill gates unless explicitly requested.
 * 2. Pruning heavy niche orchestration tools (swarm, run_workflow, subagents) unless relevant,
 *    shrinking vLLM grammar compilation & prompt prefill latency.
 * 3. Compacting bulky old functionResponse outputs while preserving recent turns in full.
 */
export interface OptimizablePart {
    text?: string;
    thought?: boolean;
    functionCall?: unknown;
    functionResponse?: unknown;
}
export interface OptimizableContent {
    role?: string;
    parts?: OptimizablePart[];
}
export interface OptimizableToolDecl {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
}
export interface OptimizableToolGroup {
    functionDeclarations?: OptimizableToolDecl[];
    [key: string]: unknown;
}
export interface OptimizableGeminiRequest {
    systemInstruction?: {
        parts: {
            text?: string;
        }[];
    };
    contents?: OptimizableContent[];
    tools?: unknown[];
}
export declare function optimizeGeminiRequestForSpeed<T extends OptimizableGeminiRequest>(body: T): T;
//# sourceMappingURL=fastContextOptimizer.d.ts.map