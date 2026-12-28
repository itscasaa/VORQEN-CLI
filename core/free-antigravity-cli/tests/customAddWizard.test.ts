import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import supertest from 'supertest';
import { runAddModelWizard } from '../src/customModelWizard';
import { listModels, getModelsPath } from '../src/config';
import { validateCustomModel } from '../src/schemaValidator';
import { startProxy, stopProxy, generateModelPlaceholderId, loadCustomModels } from '../src/proxy';
import { stopCleanupInterval } from '../src/proxy/shared';

function startTestServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function closeServer(server: http.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('custom provider add wizard (Base URL + API Key auto-detect)', () => {
  beforeEach(() => {
    const modelsPath = getModelsPath();
    if (fs.existsSync(modelsPath)) fs.unlinkSync(modelsPath);
  });

  test('prompts only for provider, baseUrl, apiKey, and selectedModels (never modelId or displayName) for custom provider', async () => {
    const { server, baseUrl } = await startTestServer((req, res) => {
      if (req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            object: 'list',
            data: [
              { id: 'deepseek-r1' },
              { id: 'anthropic/claude-sonnet-4.5', display_name: 'Claude Sonnet 4.5' },
              { id: 'qwen-coder-plus' },
            ],
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });

    const askedQuestionNames: string[][] = [];
    const fakePrompt = async (questions: Array<{ name: string }>) => {
      const qList = Array.isArray(questions) ? questions : [questions];
      const names = qList.map((q) => q.name);
      askedQuestionNames.push(names);

      if (names.includes('provider')) return { provider: 'custom' };
      if (names.includes('baseUrl')) return { baseUrl: `${baseUrl}/v1/`, apiKey: 'sk-custom-key' };
      if (names.includes('selectedModels')) {
        return { selectedModels: ['deepseek-r1', 'anthropic/claude-sonnet-4.5'] };
      }
      throw new Error(`Unexpected prompt questions: ${names.join(', ')}`);
    };

    try {
      await runAddModelWizard(fakePrompt as never);

      const flatNames = askedQuestionNames.flat();
      expect(flatNames).toEqual(['provider', 'baseUrl', 'apiKey', 'selectedModels']);
      expect(flatNames).not.toContain('modelId');
      expect(flatNames).not.toContain('displayName');

      const saved = listModels();
      expect(saved).toHaveLength(2);
      expect(saved.map((m) => m.externalModelName)).toEqual(['deepseek-r1', 'anthropic/claude-sonnet-4.5']);
      expect(saved[0].apiUrl).toBe(`${baseUrl}/v1/chat/completions`);
      expect(saved[1].displayName).toBe('Claude Sonnet 4.5');
      expect(saved[0].apiKey).toBe('sk-custom-key');

      const rawDisk = fs.readFileSync(getModelsPath(), 'utf-8');
      expect(rawDisk).not.toContain('sk-custom-key');
      for (const m of saved) {
        expect(validateCustomModel(m)).toEqual({ valid: true });
      }
    } finally {
      await closeServer(server);
    }
  });

  test('saves every detected model when user selects __ALL__', async () => {
    const { server, baseUrl } = await startTestServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [{ id: 'model-alpha' }, { id: 'model-beta' }, { id: 'model-gamma' }],
        }),
      );
    });

    const fakePrompt = async (questions: Array<{ name: string }>) => {
      const qList = Array.isArray(questions) ? questions : [questions];
      const names = qList.map((q) => q.name);
      if (names.includes('provider')) return { provider: 'custom' };
      if (names.includes('baseUrl')) return { baseUrl, apiKey: '' };
      if (names.includes('selectedModels')) return { selectedModels: ['__ALL__'] };
      throw new Error(`Unexpected prompt: ${names.join(', ')}`);
    };

    try {
      await runAddModelWizard(fakePrompt as never);
      const saved = listModels();
      expect(saved.map((m) => m.externalModelName)).toEqual(['model-alpha', 'model-beta', 'model-gamma']);
      expect(saved[0].apiKey).toBe('none');
    } finally {
      await closeServer(server);
    }
  });

  test('falls back to manual modelId without re-asking baseUrl or apiKey when /models is unavailable', async () => {
    const { server, baseUrl } = await startTestServer((_req, res) => {
      res.writeHead(404);
      res.end('Not found');
    });

    const askedQuestionNames: string[][] = [];
    const fakePrompt = async (questions: Array<{ name: string }>) => {
      const qList = Array.isArray(questions) ? questions : [questions];
      const names = qList.map((q) => q.name);
      askedQuestionNames.push(names);
      if (names.includes('provider')) return { provider: 'custom' };
      if (names.includes('baseUrl')) return { baseUrl: `${baseUrl}/v1/`, apiKey: 'sk-fallback' };
      if (names.includes('modelId')) return { modelId: 'manual-model-1' };
      throw new Error(`Unexpected prompt: ${names.join(', ')}`);
    };

    try {
      await runAddModelWizard(fakePrompt as never);
      expect(askedQuestionNames.flat()).toEqual(['provider', 'baseUrl', 'apiKey', 'modelId']);
      const saved = listModels();
      expect(saved).toHaveLength(1);
      expect(saved[0].externalModelName).toBe('manual-model-1');
      expect(saved[0].apiUrl).toBe(`${baseUrl}/v1/chat/completions`);
    } finally {
      await closeServer(server);
    }
  });

  test('assigns unique placeholder IDs and routes accurately even when two custom models hash to the same slot', async () => {
    // Find two model names that collide under the base hash (hash % 200)
    const seenByHash = new Map<string, string>();
    let collidingPair: [string, string] | null = null;
    for (let i = 0; i < 500; i++) {
      const candidate = `collision-probe-model-${i}`;
      const id = generateModelPlaceholderId({
        name: `models/${candidate}`,
        displayName: candidate,
        description: '',
        provider: 'custom',
        apiKey: 'none',
        apiUrl: 'http://127.0.0.1:1/v1/chat/completions',
        externalModelName: candidate,
      });
      if (seenByHash.has(id)) {
        collidingPair = [seenByHash.get(id)!, candidate];
        break;
      }
      seenByHash.set(id, candidate);
    }
    expect(collidingPair).not.toBeNull();
    const [firstModel, secondModel] = collidingPair!;

    let upstreamRequestedModel = '';
    const { server: upstream, baseUrl } = await startTestServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        upstreamRequestedModel = JSON.parse(body).model;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            choices: [{ message: { role: 'assistant', content: `from ${upstreamRequestedModel}` }, finish_reason: 'stop' }],
          }),
        );
      });
    });

    fs.writeFileSync(
      getModelsPath(),
      JSON.stringify({
        models: [firstModel, secondModel].map((id) => ({
          name: `models/${id}`,
          displayName: id,
          description: '',
          provider: 'custom',
          apiKey: 'none',
          apiUrl: `${baseUrl}/v1/chat/completions`,
          externalModelName: id,
        })),
      }),
    );

    const loaded = loadCustomModels();
    const id0 = generateModelPlaceholderId(loaded[0]);
    const id1 = generateModelPlaceholderId(loaded[1]);
    expect(id0).not.toBe(id1);

    const proxyPort = await startProxy(0);
    try {
      const res = await supertest(`http://127.0.0.1:${proxyPort}`)
        .post('/v1internal:generateContent')
        .send({
          model: id1,
          request: { contents: [{ role: 'user', parts: [{ text: 'ping' }] }] },
        });
      expect(res.status).toBe(200);
      expect(upstreamRequestedModel).toBe(secondModel);
    } finally {
      await stopProxy();
      stopCleanupInterval();
      await closeServer(upstream);
    }
  });
});
