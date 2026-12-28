import * as path from 'path';
import { mapGeminiToOpenAI, mapOpenAIToGemini, mapOpenAIChunkToGemini } from '../src/proxy/translators/openai';
import {
  mapGeminiToAnthropic,
  mapAnthropicToGemini,
  fixNumericSchemaKeywords,
  applyAnthropicPromptCaching,
} from '../src/proxy/translators/anthropic';
import { translateToolCallToNative, normalizeToolArgs } from '../src/proxy/translators/utils';
import { stopCleanupInterval } from '../src/proxy/shared';

describe('OpenAI Translator', () => {
  test('mapGeminiToOpenAI converts simple chat request', () => {
    const geminiBody = {
      contents: [
        { role: 'user', parts: [{ text: 'Hello' }] }
      ]
    };
    const result = mapGeminiToOpenAI(geminiBody, 'gpt-4o');
    expect(result.model).toBe('gpt-4o');
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toEqual({ role: 'user', content: 'Hello' });
  });

  test('mapOpenAIToGemini converts simple chat response', () => {
    const openaiRes = {
      choices: [
        {
          message: { content: 'Hi there!' },
          finish_reason: 'stop'
        }
      ],
      usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 }
    };
    const result = mapOpenAIToGemini(openaiRes, 'gpt-4o');
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].content.parts[0].text).toBe('Hi there!');
    expect(result.candidates[0].finishReason).toBe('STOP');
    expect(result.usageMetadata?.totalTokenCount).toBe(10);
  });

  // #11: agy sends Gemini proto schemas, where int64 keywords are strings ("minLength": "1").
  // Servers that build a grammar from the schema, such as llama.cpp, reject that with a 400.
  test('sends schema keywords such as minLength as numbers', () => {
    const declaration = {
      name: 'notify_user',
      description: 'Send a message',
      parameters: {
        type: 'OBJECT',
        properties: {
          Message: { type: 'STRING', minLength: '1' },
          Paths: { type: 'ARRAY', minItems: '1', maxItems: '20', items: { type: 'STRING', maxLength: '4096' } },
          minLength: { type: 'STRING', description: 'a property literally named minLength' },
        },
        required: ['Message'],
      },
    };
    const geminiBody = {
      contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
      tools: [{ functionDeclarations: [declaration] }],
    };

    const result = mapGeminiToOpenAI(geminiBody, 'local-model');

    const parameters = result.tools![0].function.parameters as any;
    expect(parameters.properties.Message.minLength).toBe(1);
    expect(parameters.properties.Paths.minItems).toBe(1);
    expect(parameters.properties.Paths.maxItems).toBe(20);
    expect(parameters.properties.Paths.items.maxLength).toBe(4096);
    expect(parameters.properties.minLength).toEqual({ type: 'string', description: 'a property literally named minLength' });
    expect(parameters.required).toEqual(['Message']);
    // The request agy sent is not changed.
    expect(declaration.parameters.properties.Message.minLength).toBe('1');
  });

  test('mapOpenAIChunkToGemini does not duplicate function.name when provider repeats it across SSE delta chunks', () => {
    const streamId = 'chatcmpl-repeat-name-1';
    const chunks = [
      { id: streamId, choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'write_file', arguments: '{"Path":' } }] } }] },
      { id: streamId, choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'write_file', arguments: '"/tmp/a.env",' } }] } }] },
      { id: streamId, choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'write_file', arguments: '"Content":"OK"}' } }] } }] },
      { id: streamId, choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
    ];

    let finalCandidate: any = null;
    for (const chunk of chunks) {
      const out = mapOpenAIChunkToGemini(chunk as any, 'apimurah/deepseek-v4.1-flash-1017');
      if (out) finalCandidate = out;
    }

    expect(finalCandidate).not.toBeNull();
    expect(finalCandidate.finishReason).toBe('TOOL_CALL');
    expect(finalCandidate.content.parts[0].functionCall.name).toBe('write_file');
  });

  test('mapOpenAIChunkToGemini emits accumulated tool calls even when final chunk carries trailing reasoning_content', () => {
    const streamId = 'chatcmpl-reasoning-tool-1';
    mapOpenAIChunkToGemini(
      {
        id: streamId,
        choices: [
          {
            delta: {
              reasoning_content: 'Checking cwd...',
              tool_calls: [{ index: 0, id: 'call_9', function: { name: 'read_file', arguments: '{"Path":"/etc/hosts"}' } }],
            },
          },
        ],
      } as any,
      'deepseek-reasoner',
    );

    const finalOut = mapOpenAIChunkToGemini(
      {
        id: streamId,
        choices: [{ delta: { reasoning_content: '\n' }, finish_reason: 'tool_calls' }],
      } as any,
      'deepseek-reasoner',
    );

    expect(finalOut).not.toBeNull();
    expect(finalOut!.finishReason).toBe('TOOL_CALL');
    const fnPart = finalOut!.content.parts.find((p: any) => p.functionCall);
    expect(fnPart?.functionCall?.name).toBe('read_file');
  });

  test('mapGeminiToOpenAI preserves assistant text alongside tool calls and pairs sequential tool_call_ids without ids', () => {
    const geminiBody = {
      contents: [
        { role: 'user', parts: [{ text: 'Cek dua file' }] },
        {
          role: 'model',
          parts: [
            { text: 'Saya baca file pertama dulu.', thought: true },
            { text: 'Membaca file A dan B.' },
            { functionCall: { name: 'read_file', args: { Path: '/a.txt' } } },
            { functionCall: { name: 'read_file', args: { Path: '/b.txt' } } },
          ],
        },
        {
          role: 'user',
          parts: [
            { functionResponse: { name: 'read_file', response: { output: 'isi A' } } },
            { functionResponse: { name: 'read_file', response: { output: 'isi B' } } },
          ],
        },
      ],
    };

    const result = mapGeminiToOpenAI(geminiBody as any, 'fresh-resumed-model');
    const assistantMsg = result.messages[1];
    expect(assistantMsg.role).toBe('assistant');
    expect(assistantMsg.content).toBe('Membaca file A dan B.');
    expect(assistantMsg.reasoning_content).toBe('Saya baca file pertama dulu.');
    expect(assistantMsg.tool_calls).toHaveLength(2);

    const idA = assistantMsg.tool_calls![0].id;
    const idB = assistantMsg.tool_calls![1].id;
    expect(idA).not.toBe(idB);
    expect(result.messages[2]).toMatchObject({ role: 'tool', tool_call_id: idA });
    expect(result.messages[3]).toMatchObject({ role: 'tool', tool_call_id: idB });
  });
});

describe('Anthropic Translator', () => {
  test('mapGeminiToAnthropic converts simple chat request', () => {
    const geminiBody = {
      contents: [
        { role: 'user', parts: [{ text: 'Hello Claude' }] }
      ],
      generationConfig: { maxOutputTokens: 100 }
    };
    const result = mapGeminiToAnthropic(geminiBody, 'claude-3-5-sonnet');
    expect(result.model).toBe('claude-3-5-sonnet');
    expect(result.messages[0].role).toBe('user');
    expect(result.messages[0].content).toBe('Hello Claude');
    expect(result.max_tokens).toBe(100);
  });

  test('mapAnthropicToGemini converts simple chat response', () => {
    const anthRes = {
      content: [{ type: 'text', text: 'Hello human!' } as any],
      stop_reason: 'end_turn',
      usage: { input_tokens: 10, output_tokens: 10 }
    };
    const result = mapAnthropicToGemini(anthRes, 'claude-3-5-sonnet');
    expect(result.candidates[0].content.parts[0].text).toBe('Hello human!');
    expect(result.candidates[0].finishReason).toBe('STOP');
  });
});

describe('Tool & Args Utilities', () => {
  test('normalizeToolArgs maps snake_case parameters to PascalCase', () => {
    const rawArgs = { absolute_path: '/some/file.txt' };
    const normalized = normalizeToolArgs('view_file', rawArgs);
    expect(normalized).toEqual({ AbsolutePath: '/some/file.txt' });
  });

  test('translateToolCallToNative maps bash commands to native tools', () => {
    const resultCat = translateToolCallToNative('run_command', { CommandLine: 'cat memo.txt', Cwd: '/home' });
    expect(resultCat.name).toBe('view_file');
    expect(resultCat.args).toEqual({ AbsolutePath: path.resolve('/home', 'memo.txt') });

    const resultLs = translateToolCallToNative('run_command', { CommandLine: 'ls subdir', Cwd: '/home' });
    expect(resultLs.name).toBe('list_dir');
    expect(resultLs.args).toEqual({ DirectoryPath: path.resolve('/home', 'subdir') });
  });

  afterAll(() => {
    stopCleanupInterval();
  });
});

describe('Anthropic schema keywords', () => {
  test('fixNumericSchemaKeywords converts stringified int64 keywords to numbers', () => {
    const schema = {
      type: 'object',
      properties: {
        Message: { type: 'string', minLength: '1' },
        Items: { type: 'array', minItems: '2', items: { type: 'string', maxLength: '10' } },
        minLength: { type: 'string', description: 'a property literally named minLength' },
      },
    };
    fixNumericSchemaKeywords(schema);
    expect(schema.properties.Message.minLength).toBe(1);
    expect(schema.properties.Items.minItems).toBe(2);
    expect(schema.properties.Items.items.maxLength).toBe(10);
    expect(schema.properties.minLength).toEqual({ type: 'string', description: 'a property literally named minLength' });
  });
});

describe('Anthropic tool calls', () => {
  test('mapAnthropicToGemini passes tool_use input through unchanged', () => {
    const res = mapAnthropicToGemini({
      id: 'msg_1',
      content: [{ type: 'tool_use', id: 'toolu_1', name: 'read_file', input: { Path: '/tmp/a.txt' } }],
      stop_reason: 'tool_use',
      usage: { input_tokens: 1, output_tokens: 1 },
    } as any, 'models/test');
    const call = res.candidates[0].content.parts[0].functionCall;
    expect(call).toEqual({ name: 'read_file', args: { Path: '/tmp/a.txt' }, id: 'toolu_1' });
  });
});

describe('Anthropic prompt caching', () => {
  test('applyAnthropicPromptCaching marks the system prompt and enables automatic caching', () => {
    const body = mapGeminiToAnthropic({
      systemInstruction: { parts: [{ text: 'You are a coding agent.' }] },
      contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
    } as any, 'claude-opus-5-5');
    applyAnthropicPromptCaching(body);
    expect(body.system).toEqual([{ type: 'text', text: 'You are a coding agent.', cache_control: { type: 'ephemeral' } }]);
    expect(body.cache_control).toEqual({ type: 'ephemeral' });
  });

  test('applyAnthropicPromptCaching leaves an absent system prompt absent', () => {
    const body = mapGeminiToAnthropic({ contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] } as any, 'claude-opus-5-5');
    applyAnthropicPromptCaching(body);
    expect(body.system).toBeUndefined();
    expect(body.cache_control).toEqual({ type: 'ephemeral' });
  });
});

describe('Anthropic sampling parameters', () => {
  const request = (model: string) =>
    mapGeminiToAnthropic(
      { contents: [{ role: 'user', parts: [{ text: 'Hi' }] }], generationConfig: { temperature: 0.2 } } as any,
      model,
    );

  // Current Claude models reject sampling parameters with a 400.
  test.each(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2', 'claude-opus-4-8', 'claude-sonnet-4-6'])(
    'does not forward temperature to %s',
    (model) => {
      expect(request(model).temperature).toBeUndefined();
    },
  );

  test.each(['deepseek-chat', 'kimi-k2', 'claude-haiku-4-5'])('still forwards temperature to %s', (model) => {
    expect(request(model).temperature).toBe(0.2);
  });
});

