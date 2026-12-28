import inquirer from 'inquirer';
import ora from 'ora';
import { addModel, addModels, CustomModelEntry } from './config';
import { discoverEndpointModels, DiscoveredModel, normalizeCustomChatUrl } from './modelDiscovery';

type PromptFn = typeof inquirer.prompt;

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

function validateHttpUrl(value: string): true | string {
  const trimmed = (value || '').trim();
  if (!trimmed) return 'Base URL wajib diisi.';
  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return 'Base URL harus diawali http:// atau https://';
    }
    return true;
  } catch {
    return 'Format URL tidak valid (contoh: https://api.domain.com/v1)';
  }
}

export async function runAddModelWizard(prompt: PromptFn = inquirer.prompt): Promise<void> {
  console.log('\n  Add Custom AI Model\n' + '─'.repeat(40));

  const { provider } = (await prompt([
    {
      type: 'list',
      name: 'provider',
      message: 'Provider:',
      choices: PROVIDERS,
    },
  ])) as { provider: string };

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
    ])) as { baseUrl: string; apiKey: string };

    const cleanKey = (apiKey || '').trim() || 'none';
    const useSpinner = Boolean(process.stdout.isTTY) && prompt === inquirer.prompt;
    const spinner = useSpinner ? ora('Mendeteksi daftar model dari Base URL...').start() : null;

    let discovered: DiscoveredModel[] = [];
    let chatCompletionsUrl = '';

    try {
      const result = await discoverEndpointModels(baseUrl, cleanKey);
      discovered = result.models;
      chatCompletionsUrl = result.chatCompletionsUrl;
      if (discovered.length > 0) {
        spinner?.succeed(`Terdeteksi ${discovered.length} model dari ${result.modelsEndpointUrl}`);
      } else {
        spinner?.warn(`Endpoint ${result.modelsEndpointUrl} merespons tanpa daftar model.`);
      }
    } catch (err) {
      const msg = (err as Error).message;
      if (spinner) spinner.warn(`Gagal deteksi model otomatis (${msg})`);
      else console.warn(`[Warn] Gagal deteksi model otomatis (${msg})`);
      chatCompletionsUrl = normalizeCustomChatUrl(baseUrl);
    }

    if (discovered.length > 0) {
      const choices: unknown[] = [];
      if (discovered.length > 1) {
        choices.push({
          name: `★ Pilih SEMUA model (${discovered.length} model)`,
          value: '__ALL__',
        });
        choices.push(new inquirer.Separator('── Daftar Model Terdeteksi ──'));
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
          validate: (selected: string[]) =>
            selected.length > 0 || 'Tekan <Spasi> untuk mencentang minimal 1 model terlebih dahulu.',
        },
      ])) as { selectedModels: string[] };

      const chosen = selectedModels.includes('__ALL__')
        ? discovered
        : discovered.filter((m) => selectedModels.includes(m.id));

      const entries: CustomModelEntry[] = chosen.map((m) => ({
        name: 'models/' + m.id,
        displayName: m.displayName || m.id,
        description: '',
        provider: 'custom',
        apiKey: cleanKey,
        apiUrl: chatCompletionsUrl,
        externalModelName: m.id,
      }));

      const res = addModels(entries);
      if (res.success) {
        console.log(`\nBerhasil menambahkan ${entries.length} model dari ${baseUrl.trim()}!\n`);
      } else {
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
        validate: (v: string) => (v && v.trim().length > 0) || 'Model ID wajib diisi.',
      },
    ])) as { modelId: string };

    const cleanId = modelId.trim();
    const fallbackRes = addModel({
      name: 'models/' + cleanId,
      displayName: cleanId,
      description: '',
      provider: 'custom',
      apiKey: cleanKey,
      apiUrl: chatCompletionsUrl || normalizeCustomChatUrl(baseUrl),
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
      validate: (v: string) => v.length > 0,
    },
    { type: 'input', name: 'displayName', message: 'Display name:' },
    { type: 'password', name: 'apiKey', message: 'API Key:', mask: '*' },
    {
      type: 'input',
      name: 'apiUrl',
      message: 'API URL:',
      default: (a: { modelId: string }) => {
        const defaults: Record<string, string> = {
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
  ])) as { modelId: string; displayName: string; apiKey: string; apiUrl: string };

  const r = addModel({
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
