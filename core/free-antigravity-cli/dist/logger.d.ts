type LogFn = (message: string, ...args: unknown[]) => void;
/**
 * Enables quiet TUI mode once agy owns the terminal: warnings and errors go to
 * ~/.free-antigravity/proxy.log instead of printing multi-line stack traces over agy's TUI.
 * Passing --verbose / --debug still prints to the terminal.
 */
export declare function setTuiQuietMode(enabled: boolean): void;
export declare const log: {
    info: LogFn;
    warn: LogFn;
    error: LogFn;
    debug: LogFn;
};
/** Request headers for a log line, with the values of credential headers removed. */
export declare function describeHeaders(headers: Record<string, string | string[] | undefined>): string;
/** Request target for a log line, with credential query parameters removed. */
export declare function describeTarget(target: string | undefined): string;
export {};
//# sourceMappingURL=logger.d.ts.map