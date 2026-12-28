import * as fs from 'fs';
import * as http from 'http';
import { AddressInfo } from 'net';
import supertest from 'supertest';
import { startProxy, stopProxy } from '../src/proxy';
import { stopCleanupInterval } from '../src/proxy/shared';
import { getModelsPath } from '../src/config';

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

describe('Proxy SSE stream resilience (no ERR_HTTP_HEADERS_SENT crash)', () => {
  afterEach(async () => {
    await stopProxy();
    stopCleanupInterval();
  });

  test('does not retry or throw ERR_HTTP_HEADERS_SENT when upstream aborts mid-stream after chunks were sent', async () => {
    let upstreamAttempts = 0;
    const { server: upstream, baseUrl } = await startTestServer((_req, res) => {
      upstreamAttempts++;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(
        `data: ${JSON.stringify({
          choices: [{ index: 0, delta: { role: 'assistant', content: 'Halo sebagian' }, finish_reason: null }],
        })}\n\n`,
      );
      // Simulate upstream TCP abort mid-stream before chunked stream ends
      setTimeout(() => {
        res.socket?.destroy();
      }, 30);
    });

    fs.writeFileSync(
      getModelsPath(),
      JSON.stringify({
        models: [
          {
            name: 'models/apimurah/deepseek-test',
            displayName: 'apimurah/deepseek-test',
            description: '',
            provider: 'custom',
            apiKey: 'sk-test',
            apiUrl: `${baseUrl}/v1/chat/completions`,
            externalModelName: 'apimurah/deepseek-test',
            maxRetries: 2,
          },
        ],
      }),
    );

    const proxyPort = await startProxy(0);
    try {
      const res = await supertest(`http://127.0.0.1:${proxyPort}`)
        .post('/v1internal:streamGenerateContent?alt=sse')
        .timeout(4000)
        .send({
          model: 'models/apimurah/deepseek-test',
          request: { contents: [{ role: 'user', parts: [{ text: 'Halo' }] }] },
        });

      expect(res.status).toBe(200);
      expect(res.text).toContain('Halo sebagian');
      // Wait past the 1s retry timer window to verify no delayed retry crashes with ERR_HTTP_HEADERS_SENT
      await new Promise((resolve) => setTimeout(resolve, 1300));
      expect(upstreamAttempts).toBe(1);

      const health = await supertest(`http://127.0.0.1:${proxyPort}`).get('/health');
      expect(health.status).toBe(200);
    } finally {
      await closeServer(upstream);
    }
  });

  test('transparently retries when upstream sends 200 headers then aborts before any SSE data chunk arrives', async () => {
    let upstreamAttempts = 0;
    const { server: upstream, baseUrl } = await startTestServer((_req, res) => {
      upstreamAttempts++;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (upstreamAttempts === 1) {
        // Abort before writing any SSE event
        setTimeout(() => res.socket?.destroy(), 20);
        return;
      }
      res.write(
        `data: ${JSON.stringify({
          choices: [{ index: 0, delta: { role: 'assistant', content: 'Sukses di retry ke-2' }, finish_reason: 'stop' }],
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    fs.writeFileSync(
      getModelsPath(),
      JSON.stringify({
        models: [
          {
            name: 'models/apimurah/retry-empty-stream',
            displayName: 'apimurah/retry-empty-stream',
            description: '',
            provider: 'custom',
            apiKey: 'sk-test',
            apiUrl: `${baseUrl}/v1/chat/completions`,
            externalModelName: 'apimurah/retry-empty-stream',
            maxRetries: 2,
          },
        ],
      }),
    );

    const proxyPort = await startProxy(0);
    try {
      const res = await supertest(`http://127.0.0.1:${proxyPort}`)
        .post('/v1internal:streamGenerateContent?alt=sse')
        .send({
          model: 'models/apimurah/retry-empty-stream',
          request: { contents: [{ role: 'user', parts: [{ text: 'Halo' }] }] },
        });

      expect(res.status).toBe(200);
      expect(upstreamAttempts).toBe(2);
      expect(res.text).toContain('Sukses di retry ke-2');
    } finally {
      await closeServer(upstream);
    }
  });

  test('aborts upstream request and does not retry when local client cancels (Esc)', async () => {
    let upstreamAttempts = 0;
    let upstreamClosed = false;
    const { server: upstream, baseUrl } = await startTestServer((req, res) => {
      upstreamAttempts++;
      req.on('close', () => {
        upstreamClosed = true;
      });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      // Hold stream open until client cancels
    });

    fs.writeFileSync(
      getModelsPath(),
      JSON.stringify({
        models: [
          {
            name: 'models/apimurah/cancel-test',
            displayName: 'apimurah/cancel-test',
            description: '',
            provider: 'custom',
            apiKey: 'sk-test',
            apiUrl: `${baseUrl}/v1/chat/completions`,
            externalModelName: 'apimurah/cancel-test',
            maxRetries: 2,
          },
        ],
      }),
    );

    const proxyPort = await startProxy(0);
    try {
      await new Promise<void>((resolve) => {
        const clientReq = http.request(
          {
            host: '127.0.0.1',
            port: proxyPort,
            path: '/v1internal:streamGenerateContent?alt=sse',
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
          },
          () => {
            // If headers arrive, abort client immediately
            clientReq.destroy();
            resolve();
          },
        );
        clientReq.on('error', () => resolve());
        clientReq.write(
          JSON.stringify({
            model: 'models/apimurah/cancel-test',
            request: { contents: [{ role: 'user', parts: [{ text: 'Halo' }] }] },
          }),
        );
        clientReq.end();
        setTimeout(() => {
          clientReq.destroy();
          resolve();
        }, 80);
      });

      await new Promise((resolve) => setTimeout(resolve, 1300));
      expect(upstreamAttempts).toBe(1);
      expect(upstreamClosed).toBe(true);
    } finally {
      await closeServer(upstream);
    }
  });

  test('aborts stalled keepalive-only worker and retries onto fast worker via firstTokenTimeout', async () => {
    let upstreamAttempts = 0;
    const { server: upstream, baseUrl } = await startTestServer((_req, res) => {
      upstreamAttempts++;
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (upstreamAttempts === 1) {
        // Simulate congested vLLM worker spamming keepalive chunks with zero real tokens
        res.write('data: {"id":"chatcmpl-keepalive","choices":[{"index":0,"delta":{"role":"assistant"},"finish_reason":null}]}\n\n');
        const timer = setInterval(() => {
          if (!res.writableEnded) res.write(': keepalive\n\n');
        }, 50);
        res.on('close', () => clearInterval(timer));
        return;
      }
      res.write(
        `data: ${JSON.stringify({
          choices: [{ index: 0, delta: { role: 'assistant', content: 'Worker cepat langsung jawab!' }, finish_reason: 'stop' }],
        })}\n\n`,
      );
      res.write('data: [DONE]\n\n');
      res.end();
    });

    fs.writeFileSync(
      getModelsPath(),
      JSON.stringify({
        models: [
          {
            name: 'models/vleee/keepalive-test',
            displayName: 'vleee/keepalive-test',
            description: '',
            provider: 'custom',
            apiKey: 'sk-test',
            apiUrl: `${baseUrl}/v1/chat/completions`,
            externalModelName: 'vleee/keepalive-test',
            maxRetries: 2,
            firstTokenTimeout: 250,
          },
        ],
      }),
    );

    const proxyPort = await startProxy(0);
    try {
      const res = await supertest(`http://127.0.0.1:${proxyPort}`)
        .post('/v1internal:streamGenerateContent?alt=sse')
        .timeout(5000)
        .send({
          model: 'models/vleee/keepalive-test',
          request: { contents: [{ role: 'user', parts: [{ text: 'tes' }] }] },
        });

      expect(res.status).toBe(200);
      expect(upstreamAttempts).toBe(2);
      expect(res.text).toContain('Worker cepat langsung jawab!');
    } finally {
      await closeServer(upstream);
    }
  });

  test('preserves fast context optimization across non-keepalive upstream retries (e.g. 503)', async () => {
    const receivedToolLists: string[][] = [];
    const { server: upstream, baseUrl } = await startTestServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c.toString()));
      req.on('end', () => {
        const parsed = JSON.parse(raw);
        receivedToolLists.push((parsed.tools || []).map((t: any) => t.function.name));
        if (receivedToolLists.length === 1) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'worker busy' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(
          `data: ${JSON.stringify({
            choices: [{ index: 0, delta: { role: 'assistant', content: 'OK retry' }, finish_reason: 'stop' }],
          })}\n\n`,
        );
        res.write('data: [DONE]\n\n');
        res.end();
      });
    });

    fs.writeFileSync(
      getModelsPath(),
      JSON.stringify({
        models: [
          {
            name: 'models/vleee/retry-opt-test',
            displayName: 'vleee/retry-opt-test',
            description: '',
            provider: 'custom',
            apiKey: 'sk-test',
            apiUrl: `${baseUrl}/v1/chat/completions`,
            externalModelName: 'vleee/retry-opt-test',
            maxRetries: 2,
          },
        ],
      }),
    );

    const proxyPort = await startProxy(0);
    try {
      const res = await supertest(`http://127.0.0.1:${proxyPort}`)
        .post('/v1internal:streamGenerateContent?alt=sse')
        .timeout(5000)
        .send({
          model: 'models/vleee/retry-opt-test',
          request: {
            contents: [{ role: 'user', parts: [{ text: 'cek lokasi folder' }] }],
            tools: [
              {
                functionDeclarations: [
                  { name: 'run_command', description: 'Run cmd', parameters: { type: 'OBJECT', properties: {} } },
                  { name: 'swarm', description: 'Heavy swarm tool', parameters: { type: 'OBJECT', properties: {} } },
                ],
              },
            ],
          },
        });

      expect(res.status).toBe(200);
      expect(receivedToolLists).toHaveLength(2);
      expect(receivedToolLists[0]).toEqual(['run_command']);
      expect(receivedToolLists[1]).toEqual(['run_command']);
    } finally {
      await closeServer(upstream);
    }
  });
});
