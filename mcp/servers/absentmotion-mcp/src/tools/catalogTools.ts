import fs from 'node:fs';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { catalog, EASING_PRESETS } from '../catalog/catalog.js';
import { PATHS } from '../config.js';
import { projectStore } from '../store/projectStore.js';
import { liveClient } from '../bridge/liveClient.js';

export function registerCatalogTools(server: McpServer): void {
  server.tool(
    'get_system_status',
    'Check AbsentMotion installation, available projects, effect catalog size, JVM helper JAR status, and Live App Bridge connectivity.',
    {},
    async () => {
      const effectsMap = catalog.loadEffects();
      let builtinCount = 0;
      let communityCount = 0;
      for (const e of effectsMap.values()) {
        if (e.source === 'builtin') builtinCount++;
        else communityCount++;
      }

      const liveStatus = await liveClient.getStatusSafe();
      const status = {
        installDir: PATHS.installDir,
        installFound: fs.existsSync(PATHS.absentMotionJar),
        dataDir: PATHS.dataDir,
        runtimeJavaExe: PATHS.runtimeJavaExe,
        runtimeJavaFound: fs.existsSync(PATHS.runtimeJavaExe),
        jvmHelperBuilt: fs.existsSync(PATHS.jvmJarPath),
        jvmHelperPath: PATHS.jvmJarPath,
        projectCount: projectStore.listProjects().length,
        builtinEffectCount: builtinCount,
        communityEffectCount: communityCount,
        shapeCount: catalog.loadShapes().length,
        liveBridgeUrl: `http://${PATHS.bridgeHost}:${PATHS.bridgePort}`,
        liveBridge: liveStatus,
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
      };
    }
  );

  server.tool(
    'list_effect_categories',
    'List all built-in effect categories and how many effects exist in each.',
    {},
    async () => {
      return {
        content: [{ type: 'text', text: JSON.stringify(catalog.listEffectCategories(), null, 2) }],
      };
    }
  );

  server.tool(
    'list_shapes',
    'List all built-in AbsentMotion vector shape presets and their default properties.',
    {},
    async () => {
      const shapes = catalog.loadShapes();
      return {
        content: [{ type: 'text', text: JSON.stringify({ count: shapes.length, shapes }, null, 2) }],
      };
    }
  );

  server.tool(
    'list_fonts',
    'List all installed fonts in AbsentMotion (builtin, google, and imported).',
    {},
    async () => {
      const fonts = catalog.listFonts();
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                note: 'For imported fonts use "imported?name=<filename>" in add_text_layer / update_layer.',
                ...fonts,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    'list_easing_presets',
    'List named easing curve presets supported by set_transform_keyframes, add_effect, and apply_motion_preset.',
    {},
    async () => {
      return {
        content: [{ type: 'text', text: JSON.stringify(Object.values(EASING_PRESETS), null, 2) }],
      };
    }
  );
}
