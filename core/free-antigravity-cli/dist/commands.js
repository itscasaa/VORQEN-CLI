"use strict";
/**
 * Decides which invocations the wrapper answers itself and which it hands to agy.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.routeCommand = routeCommand;
const MODELS_SUBCOMMANDS = ['list', 'add', 'remove', 'import'];
/**
 * `custom-models` is the wrapper's own command. `models list|add|remove|import` is kept as its
 * older spelling; every other `models ...` invocation belongs to agy. Arguments after `--` always
 * go to agy.
 */
function routeCommand(args) {
    const [command, sub, ...rest] = args;
    if (command === '--')
        return { kind: 'agy', args: args.slice(1) };
    if (command === 'custom-models' || command === 'models') {
        if (sub !== undefined && MODELS_SUBCOMMANDS.includes(sub)) {
            return { kind: 'models', sub: sub, rest };
        }
        return command === 'custom-models' ? { kind: 'models-usage' } : { kind: 'agy', args };
    }
    if (command === 'configure')
        return { kind: 'configure' };
    if (command === 'restore')
        return { kind: 'restore' };
    if (command === 'version' || command === '--version' || command === '-V' || command === '-v')
        return { kind: 'version' };
    if (command === 'help' || command === '--help' || command === '-h')
        return { kind: 'help' };
    if (command === 'chat')
        return { kind: 'agy', args: args.slice(1) };
    return { kind: 'agy', args };
}
//# sourceMappingURL=commands.js.map