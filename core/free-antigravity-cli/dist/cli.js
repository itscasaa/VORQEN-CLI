#!/usr/bin/env node
"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Free Antigravity CLI - Community Edition
 * Wraps the official agy CLI with custom model support via a local proxy.
 */
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const os = __importStar(require("os"));
const config_1 = require("./config");
const customModelWizard_1 = require("./customModelWizard");
const proxy_1 = require("./proxy");
const logger_1 = require("./logger");
const manifest_1 = require("./manifest");
const agy_1 = require("./agy");
const agyPatch_1 = require("./agyPatch");
const commands_1 = require("./commands");
/** The agy binary to use, or null after printing why there is none to use. */
function getAgyBin() {
    const location = (0, agy_1.locateAgy)();
    if ('error' in location) {
        console.error(`[Error] ${location.error}`);
        process.exitCode = 1;
        return null;
    }
    return location.path;
}
async function ensureProxy() {
    try {
        return await (0, proxy_1.startProxy)();
    }
    catch (e) {
        if (process.env.ANTIGRAVITY_DEBUG === 'true') {
            console.warn('[Warn] startProxy failed, using cached port:', e.message);
        }
        return (0, proxy_1.getProxyPort)() || 50998;
    }
}
function getVersion() {
    try {
        const pkgPath = path.join(__dirname, '..', 'package.json');
        if (fs.existsSync(pkgPath)) {
            const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
            return pkg.version || '1.0.4';
        }
    }
    catch (e) {
        if (process.env.ANTIGRAVITY_DEBUG === 'true') {
            console.debug('[Debug] getVersion failed:', e.message);
        }
    }
    return '1.0.4';
}
async function startAndDelegate(agyArgs) {
    // agy starts interactive mode by default when no flags are given
    const agyBin = getAgyBin();
    if (agyBin === null)
        return;
    if (!fs.existsSync(agyBin)) {
        console.error(`\n[Error] agy CLI not found!`);
        console.error(`Search location checked: ${agyBin}`);
        console.error('\nPlease install the official Antigravity CLI first.');
        console.error('If installed in a custom location, set the AGY_BIN environment variable:');
        console.error('  export AGY_BIN=/path/to/agy\n');
        process.exit(1);
    }
    const version = (0, agy_1.readAgyVersion)(agyBin);
    if (version) {
        await (0, manifest_1.checkAgyCompatibility)(version);
    }
    // From here on stdout belongs to agy: it has machine-readable modes (--output-format json,
    // stream-json, the acp server). What the wrapper says itself goes to stderr.
    const patch = (0, agyPatch_1.ensureAgyPatched)(agyBin);
    if (patch.status === 'patched') {
        console.error('[ok] agy binary patched for custom model support.');
        console.error('     While it is patched, start agy through "antigravity". "antigravity restore" undoes the patch.');
    }
    else if (patch.status === 'failed' || patch.status === 'unsupported') {
        console.error(`[Error] ${patch.message}`);
    }
    const port = await ensureProxy();
    console.error(`Starting proxy... ready (port ${port})\n`);
    (0, logger_1.setTuiQuietMode)(true);
    const child = (0, agy_1.launchAgy)(agyBin, agyArgs);
    child.on('error', async (error) => {
        console.error(`[Error] Could not start agy: ${error.message}`);
        await (0, proxy_1.stopProxy)();
        process.exit(1);
    });
    child.on('exit', async (code) => { await (0, proxy_1.stopProxy)(); process.exit(code || 0); });
    process.on('SIGINT', async () => { child.kill(); await (0, proxy_1.stopProxy)(); process.exit(0); });
}
const MODELS_USAGE = 'Usage: antigravity custom-models <list|add|remove|import>';
async function manageModels(sub, rest) {
    if (sub === 'list') {
        const models = (0, config_1.listModels)();
        if (models.length === 0) {
            console.log('No models. Use "antigravity custom-models add".');
            return;
        }
        console.log('\nCustom Models:\n' + '='.repeat(50));
        for (const m of models) {
            console.log(`  ${m.displayName || m.name}`);
            console.log(`  Provider: ${m.provider}  |  Model: ${m.externalModelName}`);
            console.log(`  URL: ${m.apiUrl}\n`);
        }
        return;
    }
    if (sub === 'add') {
        await (0, customModelWizard_1.runAddModelWizard)();
        return;
    }
    if (sub === 'remove') {
        const name = rest[0];
        if (!name) {
            console.log('Usage: antigravity custom-models remove <name>');
            return;
        }
        (0, config_1.removeModel)(name);
        console.log(`Model "${name}" removed.`);
        return;
    }
    // sub === 'import'
    const desktopPath = path.join(os.homedir(), '.gemini', 'antigravity', 'custom_models.json');
    if (!fs.existsSync(desktopPath)) {
        console.log('Desktop Antigravity models not found.\nUse "antigravity custom-models add" instead.');
        return;
    }
    try {
        const models = JSON.parse(fs.readFileSync(desktopPath, 'utf-8')).models || [];
        if (models.length === 0) {
            console.log('No models in desktop config.');
            return;
        }
        const { models: imported, needKey } = (0, config_1.fromDesktopModels)(models);
        (0, config_1.saveModels)(imported);
        console.log(`Imported ${imported.length} model(s).`);
        if (needKey.length > 0) {
            console.log('The desktop app encrypts these keys for itself, so they could not be copied.');
            console.log(`Enter the API key again with "antigravity custom-models add" for: ${needKey.join(', ')}`);
        }
    }
    catch (e) {
        console.error('Import failed:', e.message);
    }
}
async function main() {
    const argv = process.argv.slice(2);
    // --verbose / --debug belong to the wrapper; arguments after "--" are agy's and stay as they are.
    const separator = argv.indexOf('--');
    const own = separator === -1 ? argv : argv.slice(0, separator);
    const passthrough = separator === -1 ? [] : argv.slice(separator);
    const isDebug = own.includes('--verbose') || own.includes('--debug') || process.env.ANTIGRAVITY_DEBUG === 'true';
    if (isDebug) {
        process.env.ANTIGRAVITY_DEBUG = 'true';
    }
    const args = [...own.filter(a => a !== '--verbose' && a !== '--debug'), ...passthrough];
    const route = (0, commands_1.routeCommand)(args);
    if (route.kind === 'models') {
        await manageModels(route.sub, route.rest);
        return;
    }
    if (route.kind === 'models-usage') {
        console.log(MODELS_USAGE);
        return;
    }
    if (route.kind === 'configure') {
        console.log(`Models file: ${(0, config_1.getModelsPath)()}`);
        console.log(`Models configured: ${(0, config_1.listModels)().length}`);
        console.log(`Proxy: ${(0, proxy_1.getProxyPort)() ? `port ${(0, proxy_1.getProxyPort)()}` : 'not running'}`);
        const location = (0, agy_1.locateAgy)();
        console.log(`agy binary: ${'error' in location ? `none (${location.error})` : location.path}`);
        const dataDirName = (process.env.AGY_DATA_DIR_NAME || '').trim() || 'antigravity-cli';
        console.log(`Session dir: ${path.join(os.homedir(), '.gemini', dataDirName)}`);
        return;
    }
    if (route.kind === 'restore') {
        const agyBin = getAgyBin();
        if (agyBin === null)
            return;
        const result = (0, agyPatch_1.restoreAgy)(agyBin);
        if (result.status === 'restored')
            console.log(`agy was restored from ${result.backup}.`);
        else if (result.status === 'not-patched')
            console.log('agy is not patched; there is nothing to restore.');
        else {
            console.error(`[Error] ${result.message}`);
            process.exitCode = 1;
        }
        return;
    }
    if (route.kind === 'version') {
        console.log(`Free Antigravity CLI v${getVersion()} (Community Edition)`);
        return;
    }
    if (route.kind === 'help') {
        console.log(`Free Antigravity CLI v${getVersion()} - Community Edition
Wraps the official agy CLI with custom model support.

Commands:
  (no args)                   Start interactive chat with custom model support
  chat                        Same as above
  custom-models list          List custom models
  custom-models add           Add a custom model
  custom-models remove <name> Remove a custom model
  custom-models import        Import models from desktop Antigravity
  restore                     Put the original agy binary back
  configure                   Show configuration
  version                     Show version
  help                        This help

"models list|add|remove|import" still works as the older name for custom-models.
Any other arguments are passed directly to agy, including "models".
Use "--" to pass an argument that the wrapper would otherwise handle:
  antigravity -- --help`);
        return;
    }
    await startAndDelegate(route.args);
}
main().catch((error) => {
    console.error(error instanceof Error ? `[Error] ${error.message}` : error);
    process.exitCode = 1;
});
//# sourceMappingURL=cli.js.map