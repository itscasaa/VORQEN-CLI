import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { hasRecallIntent, injectConversationRecallIfNeeded } from '../src/conversationRecall';

const RUST_BIN = path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'agy2-recall.exe' : 'agy2-recall');

describe('Rust-backed automatic conversation recall', () => {
  test('detects natural Indonesian and English recall/continuation prompts and ignores normal prompts', () => {
    expect(hasRecallIntent('saya ingin melanjutkan percakapan yg tentang tools sebelumnya')).toBe(true);
    expect(hasRecallIntent('lanjutin bahasan cve mcp tadi dong')).toBe(true);
    expect(hasRecallIntent('sambung obrolan kemarin soal apikey')).toBe(true);
    expect(hasRecallIntent('di chat sebelumnya kita bahas apa?')).toBe(true);
    expect(hasRecallIntent('lanjutkan progress tadi')).toBe(true);
    expect(hasRecallIntent('lanjutin kerjaan kemarin')).toBe(true);
    expect(hasRecallIntent('continue previous conversation about pentest')).toBe(true);
    expect(hasRecallIntent('continue previous progress')).toBe(true);

    expect(hasRecallIntent('tolong buatkan script python sederhana')).toBe(false);
    expect(hasRecallIntent('lanjutkan fungsi login di file auth.ts')).toBe(false);
    expect(hasRecallIntent('halo tes 123')).toBe(false);
  });

  test('executes real Rust agy2-recall binary and injects matching past conversation context while excluding current conversation ID', () => {
    const tmpBrain = fs.mkdtempSync(path.join(os.tmpdir(), 'agy2-recall-int-'));
    try {
      const pastLogs = path.join(tmpBrain, 'past-conv-1111-2222', '.system_generated', 'logs');
      const currLogs = path.join(tmpBrain, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', '.system_generated', 'logs');
      fs.mkdirSync(pastLogs, { recursive: true });
      fs.mkdirSync(currLogs, { recursive: true });

      fs.writeFileSync(
        path.join(pastLogs, 'transcript.jsonl'),
        [
          JSON.stringify({
            step_index: 0,
            type: 'USER_INPUT',
            status: 'DONE',
            created_at: '2026-12-04T03:00:00Z',
            content: '<USER_REQUEST>\npasang cve-mcp-server dan integrasi pentest tools\n</USER_REQUEST>',
          }),
          JSON.stringify({
            step_index: 1,
            type: 'PLANNER_RESPONSE',
            status: 'DONE',
            created_at: '2026-12-04T03:02:00Z',
            content: 'cve-mcp sudah terpasang dan tinggal mengisi NVD_API_KEY serta SHODAN_KEY.',
          }),
        ].join('\n') + '\n',
      );

      fs.writeFileSync(
        path.join(currLogs, 'transcript.jsonl'),
        JSON.stringify({
          step_index: 0,
          type: 'USER_INPUT',
          status: 'DONE',
          created_at: '2026-12-04T08:00:00Z',
          content: '<USER_REQUEST>\nsaya ingin melanjutkan percakapan yg tentang tools sebelumnya\n</USER_REQUEST>',
        }) + '\n',
      );

      const body = {
        systemInstruction: {
          parts: [{ text: 'System base.\nConversation ID: aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\n' }],
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: '<USER_REQUEST>\nsaya ingin melanjutkan percakapan yg tentang tools sebelumnya\n</USER_REQUEST>',
              },
            ],
          },
        ],
      };

      const enriched = injectConversationRecallIfNeeded(body, {
        binaryPath: RUST_BIN,
        brainDir: tmpBrain,
      });

      const sysText = enriched.systemInstruction!.parts.map((p) => p.text || '').join('\n');
      expect(sysText).toContain('PREVIOUS_CONVERSATION_MEMORY');
      expect(sysText).toContain('past-conv-1111-2222');
      expect(sysText).toContain('NVD_API_KEY');
      // Must exclude the active conversation ID from recalling itself
      expect(sysText).not.toContain('=== Percakapan #1 (ID: aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    } finally {
      fs.rmSync(tmpBrain, { recursive: true, force: true });
    }
  });
});
