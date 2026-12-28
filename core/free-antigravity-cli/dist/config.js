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
exports.getModelsPath = exports.getConfigDir = void 0;
exports.ensureConfigDir = ensureConfigDir;
exports.loadModels = loadModels;
exports.saveModels = saveModels;
exports.addModel = addModel;
exports.addModels = addModels;
exports.fromDesktopModels = fromDesktopModels;
exports.removeModel = removeModel;
exports.getModel = getModel;
exports.listModels = listModels;
/**
 * Configuration and model storage management.
 * Stores custom models in ~/.free-antigravity/models.json
 */
const fs = __importStar(require("fs"));
const crypto_1 = require("./crypto");
const paths_1 = require("./paths");
Object.defineProperty(exports, "getConfigDir", { enumerable: true, get: function () { return paths_1.getConfigDir; } });
Object.defineProperty(exports, "getModelsPath", { enumerable: true, get: function () { return paths_1.getModelsPath; } });
function ensureConfigDir() {
    fs.mkdirSync((0, paths_1.getConfigDir)(), { recursive: true, mode: 0o700 });
}
/** Replaces the models file in one step; the file is readable only by its owner. */
function writeModelsFile(models) {
    ensureConfigDir();
    const filePath = (0, paths_1.getModelsPath)();
    const temporary = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify({ models }, null, 2), { encoding: 'utf-8', mode: 0o600 });
    fs.renameSync(temporary, filePath);
}
function protect(models) {
    return models.map((m) => m.apiKey && m.apiKey !== 'none' && !m.encrypted ? { ...m, apiKey: (0, crypto_1.encryptString)(m.apiKey), encrypted: true } : m);
}
/**
 * Returns the saved models with their keys in clear.
 * A key stored in clear or in a format of an earlier release is re-encrypted on the way.
 * A record whose key cannot be read is returned untouched with `encrypted: true`, so saving the
 * list again does not destroy it.
 */
function loadModels() {
    let stored;
    try {
        const raw = fs.readFileSync((0, paths_1.getModelsPath)(), 'utf-8').replace(/^\uFEFF/, '');
        const parsed = JSON.parse(raw);
        stored = Array.isArray(parsed.models) ? parsed.models : [];
    }
    catch (e) {
        if (e.code !== 'ENOENT')
            reportOnce(`Failed to load models: ${e.message}`);
        return [];
    }
    let outdated = false;
    const models = stored.map((m) => {
        if (!m.apiKey || m.apiKey === 'none')
            return { ...m, encrypted: false };
        const key = (0, crypto_1.decryptString)(m.apiKey);
        if (key === 'DECRYPTION_FAILED')
            return { ...m, encrypted: true };
        if ((0, crypto_1.needsProtection)(m.apiKey))
            outdated = true;
        return { ...m, apiKey: key, encrypted: false };
    });
    if (outdated) {
        try {
            writeModelsFile(protect(models));
        }
        catch (e) {
            reportOnce(`[Warn] Could not re-encrypt saved API keys: ${e.message}`);
        }
    }
    return models;
}
const reported = new Set();
/** The proxy loads the models on every request while agy owns the terminal, so a problem is printed once. */
function reportOnce(message) {
    if (reported.has(message))
        return;
    reported.add(message);
    console.error(message);
}
function saveModels(models) {
    writeModelsFile(protect(models));
}
function addModel(model) {
    return addModels([model]);
}
function addModels(entries) {
    const models = loadModels();
    for (const entry of entries) {
        const model = { ...entry };
        const existingIdx = models.findIndex((m) => m.name === model.name);
        if (existingIdx !== -1) {
            if (model.apiKey && (model.apiKey.includes('...') || model.apiKey.startsWith('***'))) {
                model.apiKey = models[existingIdx].apiKey;
                model.encrypted = models[existingIdx].encrypted;
            }
            models[existingIdx] = model;
        }
        else {
            models.push(model);
        }
    }
    try {
        saveModels(models);
    }
    catch (e) {
        return { success: false, error: e.message };
    }
    return { success: true };
}
/**
 * Converts records from the desktop app's custom_models.json.
 * Keys the desktop app encrypted are tied to that app and cannot be read here, so those models are
 * imported without a key and reported in `needKey`.
 */
function fromDesktopModels(desktopModels) {
    const needKey = [];
    const models = desktopModels.map((m) => {
        let apiKey = m.apiKey || 'none';
        if (m.encrypted && apiKey !== 'none') {
            apiKey = 'none';
            needKey.push(m.displayName || m.name);
        }
        return {
            name: m.name,
            displayName: m.displayName,
            description: m.description,
            provider: m.provider,
            apiKey,
            apiUrl: m.apiUrl,
            externalModelName: m.externalModelName,
            allowUnauthorized: m.allowUnauthorized,
        };
    });
    return { models, needKey };
}
function removeModel(modelName) {
    const models = loadModels().filter((m) => m.name !== modelName);
    saveModels(models);
    return { success: true };
}
function getModel(modelName) {
    return loadModels().find((m) => m.name === modelName || m.displayName === modelName);
}
function listModels() {
    return loadModels();
}
//# sourceMappingURL=config.js.map