import * as fs from 'fs';
import * as https from 'https';
import { EventEmitter } from 'events';
import supertest from 'supertest';
import { getModelsPath, getConfigDir } from '../src/config';
import { log, setTuiQuietMode } from '../src/logger';

jest.mock('https', () => {
  const originalHttps = jest.requireActual('https');
  return {
    ...originalHttps,
    request: jest.fn(),
  };
});

import { startProxy, stopProxy } from '../src/proxy';
import { stopCleanupInterval } from '../src/proxy/shared';

describe('Network outage & high-latency resilience', () => {
  const mockedHttpsRequest = https.request as unknown as jest.Mock;

  beforeEach(() => {
    mockedHttpsRequest.mockReset();
    setTuiQuietMode(false);
    fs.writeFileSync(
      getModelsPath(),
      JSON.stringify({
        models: [
          {
            name: 'models/apimurah/deepseek-v4.1-flash-uncensored',
            displayName: 'apimurah/deepseek-v4.1-flash-uncensored',
            description: '',
            provider: 'custom',
            apiKey: 'sk-test',
            apiUrl: 'http://127.0.0.1:9/v1/chat/completions',
            externalModelName: 'apimurah/deepseek-v4.1-flash-uncensored',
          },
        ],
      }),
    );
  });

  afterEach(async () => {
    setTuiQuietMode(false);
    await stopProxy();
    stopCleanupInterval();
  });

  test('includes agentModelSorts when fetchAvailableModels fails with ETIMEDOUT/ENOTFOUND so custom models stay selectable', async () => {
    mockedHttpsRequest.mockImplementation(() => {
      const req = new EventEmitter() as EventEmitter & {
        write: () => void;
        end: () => void;
        setTimeout: () => void;
        destroy: () => void;
      };
      req.write = () => undefined;
      req.setTimeout = () => undefined;
      req.destroy = () => undefined;
      req.end = () => {
        setImmediate(() => {
          const err = Object.assign(new Error('connect ETIMEDOUT 172.217.114.4:443'), { code: 'ETIMEDOUT' });
          req.emit('error', err);
        });
      };
      return req;
    });

    const port = await startProxy(0);
    const res = await supertest(`http://127.0.0.1:${port}`).post('/v1internal:fetchAvailableModels').send({});

    expect(res.status).toBe(200);
    const slug = 'custom-apimurah-deepseek-v4-1-flash-uncensored';
    expect(res.body.models[slug]).toBeDefined();
    expect(res.body.models[slug].displayName).toBe('apimurah/deepseek-v4.1-flash-uncensored');
    // Crucial: without agentModelSorts, agy reports "Model unavailable (attempt 1/9)"!
    expect(res.body.agentModelSorts).toEqual([{ groups: [{ modelIds: [slug] }] }]);
  });

  test('writes proxy errors to proxy.log instead of corrupting stderr when TUI quiet mode is active', () => {
    const stderrLines: string[] = [];
    const spy = jest.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      stderrLines.push(args.map(String).join(' '));
    });

    try {
      setTuiQuietMode(true);
      log.error('[Proxy] Google Forwarding Error:', new Error('connect ETIMEDOUT 172.217.114.4:443'));

      expect(stderrLines).toEqual([]);
      const logFile = `${getConfigDir()}/proxy.log`;
      expect(fs.existsSync(logFile)).toBe(true);
      const logContent = fs.readFileSync(logFile, 'utf-8');
      expect(logContent).toContain('Google Forwarding Error');
      expect(logContent).toContain('ETIMEDOUT');
    } finally {
      spy.mockRestore();
    }
  });
});
