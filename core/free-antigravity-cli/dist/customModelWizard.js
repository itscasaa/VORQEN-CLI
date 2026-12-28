"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runAddModelWizard = runAddModelWizard;
const inquirer_1 = __importDefault(require("inquirer"));
const ora_1 = __importDefault(require("ora"));
const config_1 = require("./config");
const modelDiscovery_1 = require("./modelDiscovery");
const PROVIDERS = [
    'custom',
    'openai',
    'anthropic',
    'google',
    'ollama',
    'openrouter',
    'deepseek',
    'groq',
    'mistral',
    'cerebras',
    'kimi',
    'fireworks',
    'lmstudio',
    'llamacpp',
    'nvidia',
];
function validateHttpUrl(value) {
    const trimmed = (value || '').trim();
    if (!trimmed)
        return 'Base URL wajib diisi.';
    try {
        const parsed = new URL(trimmed);
        if (!['http:', 'https:'].includes(parsed.protocol)) {
            return 'Base URL harus diawali http:// atau https://';
        }
        return true;
    }
    catch {
        return 'Format URL tidak valid (contoh: https://api.domain.com/v1)';
    }
}
async function runAddModelWizard(prompt = inquirer_1.default.prompt) {
    console.log('\n  Add Custom AI Model\n' + '─'.repeat(40));
    const { provider } = (await prompt([
        {
            type: 'list',
            name: 'provider',
            message: 'Provider:',
            choices: PROVIDERS,
        },
    ]));
    if (provider === 'custom') {
        const { baseUrl, apiKey } = (await prompt([
            {
                type: 'input',
                name: 'baseUrl',
                message: 'Base URL (contoh: https://your-endpoint.com/v1):',
                validate: validateHttpUrl,
            },
            {
                type: 'password',
                name: 'apiKey',
                message: 'API Key (kosongkan jika tidak perlu):',
                mask: '*',
            },
        ]));
        const cleanKey = (apiKey || '').trim() || 'none';
        const useSpinner = Boolean(process.stdout.isTTY) && prompt === inquirer_1.default.prompt;
        const spinner = useSpinner ? (0, ora_1.default)('Mendeteksi daftar model dari Base URL...').start() : null;
        let discovered = [];
        let chatCompletionsUrl = '';
        try {
            const result = await (0, modelDiscovery_1.discoverEndpointModels)(baseUrl, cleanKey);
            discovered = result.models;
            chatCompletionsUrl = result.chatCompletionsUrl;
            if (discovered.length > 0) {
                spinner?.succeed(`Terdeteksi ${discovered.length} model dari ${result.modelsEndpointUrl}`);
            }
            else {
                spinner?.warn(`Endpoint ${result.modelsEndpointUrl} merespons tanpa daftar model.`);
            }
        }
        catch (err) {
            const msg = err.message;
            if (spinner)
                spinner.warn(`Gagal deteksi model otomatis (${msg})`);
            else
                console.warn(`[Warn] Gagal deteksi model otomatis (${msg})`);
            chatCompletionsUrl = (0, modelDiscovery_1.normalizeCustomChatUrl)(baseUrl);
        }
        if (discovered.length > 0) {
            const choices = [];
            if (discovered.length > 1) {
                choices.push({
                    name: `★ Pilih SEMUA model (${discovered.length} model)`,
                    value: '__ALL__',
                });
                choices.push(new inquirer_1.default.Separator('── Daftar Model Terdeteksi ──'));
            }
            for (const m of discovered) {
                choices.push({
                    name: m.displayName && m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id,
                    value: m.id,
                    checked: discovered.length === 1,
                });
            }
            const { selectedModels } = (await prompt([
                {
                    type: 'checkbox',
                    name: 'selectedModels',
                    message: 'Pilih model (Spasi = centang, a = semua, Enter = simpan):',
                    pageSize: 15,
                    choices,
                    validate: (selected) => selected.length > 0 || 'Tekan <Spasi> untuk mencentang minimal 1 model terlebih dahulu.',
                },
            ]));
            const chosen = selectedModels.includes('__ALL__')
                ? discovered
                : discovered.filter((m) => selectedModels.includes(m.id));
            const entries = chosen.map((m) => ({
                name: 'models/' + m.id,
                displayName: m.displayName || m.id,
                description: '',
                provider: 'custom',
                apiKey: cleanKey,
                apiUrl: chatCompletionsUrl,
                externalModelName: m.id,
            }));
            const res = (0, config_1.addModels)(entries);
            if (res.success) {
                console.log(`\nBerhasil menambahkan ${entries.length} model dari ${baseUrl.trim()}!\n`);
            }
            else {
                console.log(`\nGagal menyimpan model: ${res.error}\n`);
            }
            return;
        }
        // Fallback: endpoint tidak menyediakan /models, tanya Model ID saja (tanpa ulangi Base URL & API Key)
        const { modelId } = (await prompt([
            {
                type: 'input',
                name: 'modelId',
                message: 'Endpoint tidak mengembalikan daftar model. Masukkan Model ID manual:',
                validate: (v) => (v && v.trim().length > 0) || 'Model ID wajib diisi.',
            },
        ]));
        const cleanId = modelId.trim();
        const fallbackRes = (0, config_1.addModel)({
            name: 'models/' + cleanId,
            displayName: cleanId,
            description: '',
            provider: 'custom',
            apiKey: cleanKey,
            apiUrl: chatCompletionsUrl || (0, modelDiscovery_1.normalizeCustomChatUrl)(baseUrl),
            externalModelName: cleanId,
        });
        console.log(fallbackRes.success ? `\nModel "${cleanId}" berhasil ditambahkan!\n` : `\nFailed: ${fallbackRes.error}\n`);
        return;
    }
    // Flow standar untuk provider non-custom
    const answers = (await prompt([
        {
            type: 'input',
            name: 'modelId',
            message: 'Model ID (e.g. gpt-4o):',
            validate: (v) => v.length > 0,
        },
        { type: 'input', name: 'displayName', message: 'Display name:' },
        { type: 'password', name: 'apiKey', message: 'API Key:', mask: '*' },
        {
            type: 'input',
            name: 'apiUrl',
            message: 'API URL:',
            default: (a) => {
                const defaults = {
                    openai: 'https://api.openai.com/v1/chat/completions',
                    anthropic: 'https://api.anthropic.com/v1/messages',
                    google: `https://generativelanguage.googleapis.com/v1beta/models/${a.modelId}:generateContent`,
                    ollama: 'http://localhost:11434/v1/chat/completions',
                    openrouter: 'https://openrouter.ai/api/v1/chat/completions',
                    deepseek: 'https://api.deepseek.com/anthropic',
                    groq: 'https://api.groq.com/openai/v1',
                    mistral: 'https://api.mistral.ai/v1',
                    cerebras: 'https://api.cerebras.ai/v1',
                    kimi: 'https://api.moonshot.ai/anthropic/v1',
                    fireworks: 'https://api.fireworks.ai/inference/v1',
                    lmstudio: 'http://localhost:1234/v1',
                    llamacpp: 'http://localhost:8080/v1',
                    nvidia: 'https://integrate.api.nvidia.com/v1',
                };
                return defaults[provider] || '';
            },
        },
    ]));
    const r = (0, config_1.addModel)({
        name: 'models/' + answers.modelId,
        displayName: answers.displayName || answers.modelId,
        description: '',
        provider,
        apiKey: answers.apiKey || 'none',
        apiUrl: answers.apiUrl,
        externalModelName: answers.modelId,
    });
    console.log(r.success ? `\nModel "${answers.displayName || answers.modelId}" added!\n` : `\nFailed: ${r.error}\n`);
}
//# sourceMappingURL=customModelWizard.js.map