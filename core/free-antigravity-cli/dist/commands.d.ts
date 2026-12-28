/**
 * Decides which invocations the wrapper answers itself and which it hands to agy.
 */
export type ModelsSubcommand = 'list' | 'add' | 'remove' | 'import';
export type Route = {
    kind: 'models';
    sub: ModelsSubcommand;
    rest: string[];
} | {
    kind: 'models-usage';
} | {
    kind: 'configure';
} | {
    kind: 'restore';
} | {
    kind: 'version';
} | {
    kind: 'help';
} | {
    kind: 'agy';
    args: string[];
};
/**
 * `custom-models` is the wrapper's own command. `models list|add|remove|import` is kept as its
 * older spelling; every other `models ...` invocation belongs to agy. Arguments after `--` always
 * go to agy.
 */
export declare function routeCommand(args: string[]): Route;
//# sourceMappingURL=commands.d.ts.map