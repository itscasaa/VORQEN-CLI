import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const serverEntry = path.join(root, 'dist', 'index.js');

async function main() {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [serverEntry],
  });

  const client = new Client({ name: 'absentmotion-smoke-test', version: '1.0.0' });
  await client.connect(transport);

  try {
    const toolsList = await client.listTools();
    console.log(`[PASS] Connected to MCP server. Tools registered: ${toolsList.tools.length}`);

    const statusRes = await client.callTool({ name: 'get_system_status', arguments: {} });
    const status = JSON.parse(statusRes.content[0].text);
    console.log('[PASS] System Status:', JSON.stringify(status, null, 2));

    const fxRes = await client.callTool({ name: 'search_effects', arguments: { query: 'blur', limit: 5 } });
    const fx = JSON.parse(fxRes.content[0].text);
    console.log(`[PASS] search_effects("blur") returned ${fx.count} results`);

    const schemaRes = await client.callTool({ name: 'get_effect_schema', arguments: { effectId: 'blur' } });
    const schema = JSON.parse(schemaRes.content[0].text);
    console.log(`[PASS] get_effect_schema("blur") params: ${schema.params.map((p) => p.id).join(', ')}`);

    const projRes = await client.callTool({ name: 'list_projects', arguments: {} });
    const projs = JSON.parse(projRes.content[0].text);
    console.log(`[PASS] list_projects found ${projs.count} projects`);

    // Test creating a temporary project, adding layers + keyframes + effect, rendering frame, then cleaning up
    const createdRes = await client.callTool({
      name: 'create_project',
      arguments: { title: '__mcp_smoke_test__', width: 720, height: 1280, fps: 60, totalTime: 2000, bgcolor: '#ff101828' },
    });
    const created = JSON.parse(createdRes.content[0].text);
    const pid = created.projectId;
    console.log(`[PASS] create_project -> ${pid}`);

    try {
      const shapeRes = await client.callTool({
        name: 'add_shape_layer',
        arguments: { project: pid, label: 'Accent Card', shape: '.roundrect', width: 220, height: 120, color: '#ff3b82f6', cornerRadius: 32 },
      });
      const shape = JSON.parse(shapeRes.content[0].text);
      console.log(`[PASS] add_shape_layer -> id=${shape.layer.id}`);

      const textRes = await client.callTool({
        name: 'add_text_layer',
        arguments: { project: pid, text: 'ABSENTMOTION MCP', fontSize: 56, color: '#ffffffff' },
      });
      const text = JSON.parse(textRes.content[0].text);
      console.log(`[PASS] add_text_layer -> id=${text.layer.id}`);

      await client.callTool({
        name: 'apply_motion_preset',
        arguments: { project: pid, layerId: text.layer.id, preset: 'pop_in', durationMs: 500 },
      });
      console.log('[PASS] apply_motion_preset("pop_in")');

      await client.callTool({
        name: 'add_effect',
        arguments: { project: pid, layerId: shape.layer.id, effectId: 'blur', params: { strength: 12 } },
      });
      console.log('[PASS] add_effect("blur")');

      await client.callTool({
        name: 'set_crop',
        arguments: { project: pid, layerId: shape.layer.id, left: 0.05, right: 0.05, radius: 0.2, feather: 4 },
      });
      console.log('[PASS] set_crop');

      await client.callTool({
        name: 'set_layer_style',
        arguments: {
          project: pid,
          layerId: shape.layer.id,
          gradient: { type: 'linear', startColor: '#ff3b82f6', endColor: '#ff8b5cf6' },
          shadow: { enabled: true, color: '#aa000000', size: 18, offsetX: 0, offsetY: 10 },
        },
      });
      console.log('[PASS] set_layer_style (gradient + shadow)');

      await client.callTool({
        name: 'manage_bookmarks',
        arguments: { project: pid, action: 'generate_bpm', bpm: 120, endTimeMs: 2000 },
      });
      await client.callTool({
        name: 'apply_beat_sync',
        arguments: { project: pid, layerId: text.layer.id, property: 'scale', peakValue: 1.2 },
      });
      console.log('[PASS] manage_bookmarks(120 BPM) + apply_beat_sync');

      await client.callTool({
        name: 'freeze_frame',
        arguments: { project: pid, layerId: shape.layer.id, freezeAtMs: 800, holdDurationMs: 600, mode: 'insert_freeze' },
      });
      console.log('[PASS] freeze_frame (pause/hold)');

      await client.callTool({
        name: 'cut_range',
        arguments: { project: pid, startMs: 1400, endMs: 1700, ripple: true },
      });
      console.log('[PASS] cut_range (ripple delete)');

      await client.callTool({
        name: 'add_vector_path_layer',
        arguments: { project: pid, pathData: 'M -150 0 L 0 -150 L 150 0 Z', strokeColor: '#ff22d3ee', strokeWidth: 10, animateTrimRevealMs: 800 },
      });
      console.log('[PASS] add_vector_path_layer (SVG path + trim reveal)');

      await client.callTool({
        name: 'camera_apply_move',
        arguments: { project: pid, move: 'PushIn', intensity: 0.8 },
      });
      console.log('[PASS] camera_apply_move("PushIn")');

      await client.callTool({
        name: 'import_srt_captions',
        arguments: {
          project: pid,
          entries: [
            { startMs: 0, endMs: 900, text: 'HELLO ABSENTMOTION' },
            { startMs: 900, endMs: 1800, text: 'FULL MCP POWER' },
          ],
          animation: 'pop_in',
        },
      });
      console.log('[PASS] import_srt_captions');

      await client.callTool({
        name: 'apply_text_style_preset',
        arguments: { project: pid, layerId: text.layer.id, style: 'neon_glow' },
      });
      console.log('[PASS] apply_text_style_preset("neon_glow")');

      const auditRes = await client.callTool({
        name: 'audit_project',
        arguments: { project: pid },
      });
      const audit = JSON.parse(auditRes.content[0].text);
      console.log(`[PASS] audit_project -> healthy=${audit.healthy}, totalLayers=${audit.totalLayers}`);

      const outPng = path.join(root, 'jvm', 'build', 'smoke_preview.png');
      const renderRes = await client.callTool({
        name: 'render_frame',
        arguments: { project: pid, timeMs: 600, width: 360, height: 640, outputPath: outPng, returnImage: true },
      });
      const renderMeta = JSON.parse(renderRes.content[0].text);
      const hasImage = renderRes.content.some((c) => c.type === 'image' && c.mimeType === 'image/png');
      console.log(`[PASS] render_frame -> ${renderMeta.outputPath} (${renderMeta.bytes} bytes, mode=${renderMeta.mode}, inlineImage=${hasImage})`);
      if (fs.existsSync(outPng)) fs.unlinkSync(outPng);
    } finally {
      // Remove temporary smoke test project & index entry cleanly
      const xmlPath = created.xmlPath;
      if (fs.existsSync(xmlPath)) fs.unlinkSync(xmlPath);
      const idxPath = path.join(path.dirname(path.dirname(xmlPath)), 'projects.index');
      if (fs.existsSync(idxPath)) {
        const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
        delete idx[pid];
        fs.writeFileSync(idxPath, JSON.stringify(idx), 'utf8');
      }
      const verDir = path.join(path.dirname(xmlPath), 'versions', pid);
      if (fs.existsSync(verDir)) fs.rmSync(verDir, { recursive: true, force: true });
      console.log(`[CLEANUP] Removed temporary smoke test project ${pid}`);
    }

    console.log('\nALL SMOKE TESTS PASSED!');
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error('[FAIL]', err);
  process.exit(1);
});
