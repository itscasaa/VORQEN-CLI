import * as http from 'http';
import { AddressInfo } from 'net';
import { discoverEndpointModels } from '../src/modelDiscovery';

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

describe('discoverEndpointModels', () => {
  test('fetches /v1/models with Bearer auth from trailing-slash /v1/ base URL and resolves chatCompletionsUrl', async () => {
    let seenAuth: string | undefined;
    let seenPath: string | undefined;
    const { server, baseUrl } = await startTestServer((req, res) => {
      seenAuth = req.headers.authorization;
      seenPath = req.url;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          object: 'list',
          data: [
            { id: 'deepseek-r1', object: 'model' },
            { id: 'openai/gpt-4o-mini', object: 'model', display_name: 'GPT-4o Mini' },
          ],
        }),
      );
    });

    try {
      const result = await discoverEndpointModels(`${baseUrl}/v1/`, 'sk-test-secret');
      expect(seenPath).toBe('/v1/models');
      expect(seenAuth).toBe('Bearer sk-test-secret');
      expect(result.chatCompletionsUrl).toBe(`${baseUrl}/v1/chat/completions`);
      expect(result.models).toEqual([
        { id: 'deepseek-r1', displayName: 'deepseek-r1' },
        { id: 'openai/gpt-4o-mini', displayName: 'GPT-4o Mini' },
      ]);
    } finally {
      await closeServer(server);
    }
  });

  test('falls back from /v1/models to /models on bare root URL and omits Authorization when apiKey is empty', async () => {
    const requestedPaths: string[] = [];
    let seenAuth: string | undefined;
    const { server, baseUrl } = await startTestServer((req, res) => {
      requestedPaths.push(req.url || '');
      seenAuth = req.headers.authorization;
      if (req.url === '/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'qwen-plus' }] }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'not found' }));
    });

    try {
      const result = await discoverEndpointModels(baseUrl, '');
      expect(requestedPaths).toEqual(['/v1/models', '/models']);
      expect(seenAuth).toBeUndefined();
      expect(result.chatCompletionsUrl).toBe(`${baseUrl}/chat/completions`);
      expect(result.models).toEqual([{ id: 'qwen-plus', displayName: 'qwen-plus' }]);
    } finally {
      await closeServer(server);
    }
  });

  test('strips /chat/completions suffix or preserves custom versioned prefix like /api/paas/v4', async () => {
    const { server, baseUrl } = await startTestServer((req, res) => {
      if (req.url === '/api/paas/v4/models' || req.url === '/v1/models') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'glm-4-plus' }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    try {
      const customPrefix = await discoverEndpointModels(`${baseUrl}/api/paas/v4`, 'key-1');
      expect(customPrefix.chatCompletionsUrl).toBe(`${baseUrl}/api/paas/v4/chat/completions`);
      expect(customPrefix.models).toEqual([{ id: 'glm-4-plus', displayName: 'glm-4-plus' }]);

      const fullChatUrl = await discoverEndpointModels(`${baseUrl}/v1/chat/completions`, 'key-1');
      expect(fullChatUrl.chatCompletionsUrl).toBe(`${baseUrl}/v1/chat/completions`);
    } finally {
      await closeServer(server);
    }
  });

  test('parses { models: [...] } payloads and strips leading models/ prefix from bare resource names', async () => {
    const { server, baseUrl } = await startTestServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' }],
        }),
      );
    });

    try {
      const result = await discoverEndpointModels(`${baseUrl}/v1`, 'none');
      expect(result.models).toEqual([{ id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash' }]);
    } finally {
      await closeServer(server);
    }
  });

  test('throws a descriptive error when the endpoint rejects authentication', async () => {
    const { server, baseUrl } = await startTestServer((_req, res) => {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: 'Invalid API key provided' } }));
    });

    try {
      await expect(discoverEndpointModels(`${baseUrl}/v1`, 'bad-key')).rejects.toThrow(/401.*Invalid API key provided/i);
    } finally {
      await closeServer(server);
    }
  });
});
