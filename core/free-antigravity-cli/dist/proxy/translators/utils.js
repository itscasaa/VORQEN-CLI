"use strict";
/**
 * Shared translator utility functions.
 * Extracted from proxy.js to avoid duplication across translator modules.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeToolArgs = normalizeToolArgs;
exports.fixParamTypes = fixParamTypes;
exports.fixNumericSchemaKeywords = fixNumericSchemaKeywords;
exports.translateToolCallToNative = translateToolCallToNative;
exports.formatTranslatedResponse = formatTranslatedResponse;
const logger_1 = require("../../logger");
// ─── Tool Parameter Normalization ──────────────────────────────────────────
const TOOL_PARAM_NORMALIZATION = {
    view_file: {
        primaryKey: 'AbsolutePath',
        aliases: [
            'absolute_path',
            'absolutePath',
            'path',
            'file_path',
            'filePath',
            'file',
            'filename',
            'FilePath',
            'FileName',
            'target',
            'source',
            'input',
            'uri',
        ],
    },
    list_dir: {
        primaryKey: 'DirectoryPath',
        aliases: [
            'directory_path',
            'directoryPath',
            'path',
            'dir_path',
            'dirPath',
            'dir',
            'directory',
            'folder',
            'FolderPath',
            'folder_path',
            'target',
            'root',
            'base',
        ],
    },
    grep_search: {
        primaryKey: 'Query',
        aliases: [
            'query',
            'search',
            'SearchQuery',
            'search_query',
            'searchQuery',
            'pattern',
            'Pattern',
            'regex',
            'Regex',
            'term',
            'keyword',
            'text',
            'needle',
        ],
    },
    'grep_search.SearchPath': {
        primaryKey: 'SearchPath',
        aliases: [
            'search_path',
            'searchPath',
            'path',
            'directory',
            'DirectoryPath',
            'directory_path',
            'folder',
            'dir',
            'root',
            'base',
        ],
    },
    replace_file_content: {
        primaryKey: 'TargetFile',
        aliases: [
            'target_file',
            'targetFile',
            'file',
            'AbsolutePath',
            'absolute_path',
            'filePath',
            'file_path',
            'path',
            'FilePath',
            'target',
            'filename',
            'source',
        ],
    },
    write_file: {
        primaryKey: 'Path',
        aliases: [
            'AbsolutePath',
            'absolute_path',
            'absolutePath',
            'path',
            'file_path',
            'filePath',
            'file',
            'filename',
            'FilePath',
            'FileName',
            'TargetFile',
            'target_file',
            'targetFile',
            'target',
            'dest',
            'destination',
        ],
    },
    edit_file: {
        primaryKey: 'Path',
        aliases: [
            'AbsolutePath',
            'absolute_path',
            'absolutePath',
            'path',
            'file_path',
            'filePath',
            'file',
            'filename',
            'FilePath',
            'FileName',
            'TargetFile',
            'target_file',
            'targetFile',
        ],
    },
    run_command: {
        primaryKey: 'CommandLine',
        aliases: [
            'command_line',
            'commandLine',
            'cmd',
            'command',
            'Command',
            'Cmd',
            'shell_command',
            'shellCommand',
            'script',
            'exec',
            'execute',
        ],
    },
    'run_command.Cwd': {
        primaryKey: 'Cwd',
        aliases: ['cwd', 'working_dir', 'workingDirectory', 'working_directory', 'dir', 'directory', 'path', 'folder'],
    },
    read_file: {
        primaryKey: 'Path',
        aliases: [
            'AbsolutePath',
            'absolute_path',
            'absolutePath',
            'path',
            'file_path',
            'filePath',
            'file',
            'filename',
            'FilePath',
            'FileName',
            'TargetFile',
            'target_file',
            'targetFile',
            'target',
            'source',
            'input',
        ],
    },
    search_files: {
        primaryKey: 'SearchPath',
        aliases: [
            'search_path',
            'searchPath',
            'path',
            'directory',
            'DirectoryPath',
            'directory_path',
            'folder',
            'dir',
            'root',
            'base',
        ],
    },
    create_directory: {
        primaryKey: 'DirectoryPath',
        aliases: ['directory_path', 'directoryPath', 'path', 'dir_path', 'dirPath', 'dir', 'folder', 'target', 'name'],
    },
    delete_file: {
        primaryKey: 'AbsolutePath',
        aliases: [
            'absolute_path',
            'absolutePath',
            'path',
            'file_path',
            'filePath',
            'file',
            'filename',
            'FilePath',
            'target',
        ],
    },
    move_file: {
        primaryKey: 'SourcePath',
        aliases: [
            'source_path',
            'sourcePath',
            'source',
            'from',
            'src',
            'path',
            'file_path',
            'filePath',
            'AbsolutePath',
            'absolute_path',
        ],
    },
    'move_file.DestinationPath': {
        primaryKey: 'DestinationPath',
        aliases: ['destination_path', 'destinationPath', 'dest', 'destination', 'to', 'dst', 'target'],
    },
};
/**
 * Normalizes parameter names from external models to match Antigravity's expected PascalCase format.
 */
function normalizeToolArgs(name, args) {
    if (!args || typeof args !== 'object')
        return args || {};
    // Handle array args
    if (Array.isArray(args)) {
        const config = TOOL_PARAM_NORMALIZATION[name];
        if (config && args.length > 0 && typeof args[0] === 'string') {
            return { [config.primaryKey]: args[0] };
        }
        return {};
    }
    const config = TOOL_PARAM_NORMALIZATION[name];
    if (!config) {
        return applyUniversalPathFallback(args);
    }
    const normalized = {};
    const usedKeys = new Set();
    for (const [key, value] of Object.entries(args)) {
        let matched = false;
        if (key === config.primaryKey || (config.aliases && config.aliases.includes(key))) {
            normalized[config.primaryKey] = value;
            usedKeys.add(key);
            matched = true;
        }
        if (!matched) {
            const subConfigKey = name + '.' + key;
            const subConfig = TOOL_PARAM_NORMALIZATION[subConfigKey];
            if (subConfig) {
                normalized[subConfig.primaryKey] = value;
                usedKeys.add(key);
                matched = true;
            }
        }
        if (!matched) {
            for (const [ck, cv] of Object.entries(TOOL_PARAM_NORMALIZATION)) {
                if (ck.startsWith(name + '.') && cv.aliases && cv.aliases.includes(key)) {
                    normalized[cv.primaryKey] = value;
                    usedKeys.add(key);
                    matched = true;
                    break;
                }
            }
        }
        if (!matched) {
            normalized[key] = value;
        }
    }
    if (!normalized[config.primaryKey]) {
        const unassigned = Object.entries(args).filter(([k]) => !usedKeys.has(k));
        let found = unassigned.find(([, v]) => typeof v === 'string' && (v.includes('/') || v.includes('\\') || v.includes('.')));
        if (!found)
            found = unassigned.find(([, v]) => typeof v === 'string' && v.length > 0);
        if (!found) {
            found = Object.entries(args).find(([, v]) => typeof v === 'string' && (v.includes('/') || v.includes('\\') || v.includes('.')));
            if (!found)
                found = Object.entries(args).find(([, v]) => typeof v === 'string' && v.length > 0);
        }
        if (found) {
            normalized[config.primaryKey] = found[1];
            logger_1.log.info(`[Utils] normalizeToolArgs fallback: "${name}" extracted ${config.primaryKey}=${found[1]} from key "${found[0]}"`);
        }
        else {
            logger_1.log.warn(`[Utils] normalizeToolArgs: "${name}" could not find value for "${config.primaryKey}". args=${JSON.stringify(args)}`);
        }
    }
    return normalized;
}
function applyUniversalPathFallback(args) {
    // Pass unknown/MCP tool args through unchanged — agy >= 1.4 enforces strict JSON Schema
    // (additionalProperties: false), so injecting legacy 'AbsolutePath' breaks valid tool calls.
    return { ...args };
}
// ─── Utility Functions ────────────────────────────────────────────────────
/**
 * Recursively converts Gemini parameter types (UPPERCASE) to lowercase format.
 * Gemini uses uppercase (STRING, NUMBER); OpenAI/Anthropic need lowercase.
 */
function fixParamTypes(properties) {
    if (!properties)
        return;
    for (const key of Object.keys(properties)) {
        const val = properties[key];
        if (val && typeof val === 'object') {
            const obj = val;
            if (typeof obj.type === 'string') {
                obj.type = obj.type.toLowerCase();
            }
            if (obj.properties && typeof obj.properties === 'object') {
                fixParamTypes(obj.properties);
            }
            if (obj.items && typeof obj.items === 'object') {
                const items = obj.items;
                if (typeof items.type === 'string') {
                    items.type = items.type.toLowerCase();
                }
                if (items.properties && typeof items.properties === 'object') {
                    fixParamTypes(items.properties);
                }
            }
        }
    }
}
// Gemini proto schemas encode int64 keywords (minLength, minItems, ...) as strings; JSON Schema needs numbers.
const NUMERIC_SCHEMA_KEYWORDS = new Set([
    'minLength', 'maxLength', 'minItems', 'maxItems', 'minProperties', 'maxProperties',
    'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf',
]);
/**
 * Converts stringified numeric keywords in a tool schema to numbers, in place. Properties that
 * happen to be named like a keyword (a parameter called "minLength") are left alone.
 * Needed for every provider that reads the schema as JSON Schema (#7 for Anthropic, #11 for
 * OpenAI-compatible servers such as llama.cpp).
 */
function fixNumericSchemaKeywords(node) {
    if (Array.isArray(node)) {
        node.forEach(fixNumericSchemaKeywords);
        return;
    }
    if (!node || typeof node !== 'object')
        return;
    const obj = node;
    for (const key of Object.keys(obj)) {
        const val = obj[key];
        if (NUMERIC_SCHEMA_KEYWORDS.has(key) && typeof val === 'string' && val.trim() !== '' && !isNaN(Number(val))) {
            obj[key] = Number(val);
        }
        else if (key === 'properties' && val && typeof val === 'object') {
            Object.values(val).forEach(fixNumericSchemaKeywords);
        }
        else if (val && typeof val === 'object') {
            fixNumericSchemaKeywords(val);
        }
    }
}
/**
 * Translates generic shell/terminal commands (run_command) into native Antigravity file tools.
 */
function translateToolCallToNative(name, args) {
    // agy >= 1.4 no longer exposes legacy view_file/list_dir/grep_search tools and rejects
    // AbsolutePath on write_file. Pass run_command and all other tools through unchanged.
    return { name, args: args };
}
/**
 * Formats native file tool outputs (JSON/Array) back into standard textual command-line outputs.
 */
function formatTranslatedResponse(translatedInfo, responseData) {
    const { translatedName, cmd } = translatedInfo;
    logger_1.log.info(`[Proxy] Formatting native response back to CLI for translated tool "${translatedName}" (Cmd: "${cmd}")`);
    if (translatedName === 'list_dir') {
        if (Array.isArray(responseData)) {
            return responseData
                .map((item) => {
                const typeIndicator = item.isDir ? '<DIR>' : '     ';
                const sizeStr = item.isDir ? '' : ` (${item.sizeBytes || 0} bytes)`;
                return `${typeIndicator}  ${item.name}${sizeStr}`;
            })
                .join('\n');
        }
        if (responseData && typeof responseData === 'object') {
            const data = responseData;
            const items = data.files || data.children || [];
            if (Array.isArray(items)) {
                return items.map((item) => `${item.isDir ? '<DIR>' : '     '}  ${item.name}`).join('\n');
            }
        }
        return typeof responseData === 'string' ? responseData : JSON.stringify(responseData);
    }
    if (translatedName === 'view_file') {
        if (responseData && typeof responseData === 'object') {
            const data = responseData;
            return data.content || data.CodeContent || JSON.stringify(responseData);
        }
        return typeof responseData === 'string' ? responseData : JSON.stringify(responseData);
    }
    if (translatedName === 'grep_search') {
        if (Array.isArray(responseData)) {
            return responseData
                .map((match) => `${match.Filename}:${match.LineNumber}:${match.LineContent}`)
                .join('\n');
        }
        return typeof responseData === 'string' ? responseData : JSON.stringify(responseData);
    }
    if (translatedName === 'write_file') {
        if (responseData && typeof responseData === 'object') {
            const data = responseData;
            if (data.success)
                return `File written successfully: ${data.path || 'unknown'}`;
            return `Failed to write file: ${data.error || 'Unknown error'}`;
        }
        return typeof responseData === 'string' ? responseData : JSON.stringify(responseData);
    }
    return typeof responseData === 'string' ? responseData : JSON.stringify(responseData);
}
//# sourceMappingURL=utils.js.map