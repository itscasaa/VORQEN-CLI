import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { catalog } from '../catalog/catalog.js';
import { projectStore } from '../store/projectStore.js';
import { addEffectToLayer, findLayerById, summarizeLayer, updateEffectOnLayer } from '../xml/operations.js';
import { cloneNode } from '../xml/parser.js';
import type { KeyframeInput } from '../xml/types.js';

const keyframeSchema = z.object({
  t: z.number().min(0).max(1).optional(),
  timeMs: z.number().nonnegative().optional(),
  v: z.string(),
  e: z.string().optional(),
});

export function registerEffectTools(server: McpServer): void {
  server.tool(
    'search_effects',
    'Search AbsentMotion\'s 256+ built-in effects and community effect packs by keyword or category.',
    {
      query: z.string().optional().describe('Search text (e.g. "blur", "shake", "glow", "tiles", "glitch", "3d", "color")'),
      category: z.string().optional().describe('Filter by category (use list_effect_categories)'),
      source: z.enum(['builtin', 'community', 'all']).optional().default('builtin'),
      limit: z.number().int().min(1).max(200).optional().default(30),
    },
    async (args) => {
      const results = catalog.searchEffects(args).map((e) => ({
        id: e.id,
        xmlId: e.xmlId,
        name: e.name,
        category: e.category,
        source: e.source,
        pack: e.pack,
        description: e.description,
        paramNames: e.params.map((p) => p.id),
      }));
      return {
        content: [{ type: 'text', text: JSON.stringify({ count: results.length, effects: results }, null, 2) }],
      };
    }
  );

  server.tool(
    'get_effect_schema',
    'Get full parameter definitions (id, label, type, default, min, max, options) for a specific AbsentMotion effect.',
    {
      effectId: z.string().describe('Effect ID or name (e.g. "blur", "absent.tiles", "oscillate", "glow", "autoshake")'),
    },
    async ({ effectId }) => {
      const schema = catalog.getEffect(effectId);
      if (!schema) {
        const suggestions = catalog.searchEffects({ query: effectId, source: 'all', limit: 8 }).map((e) => e.xmlId);
        throw new Error(`Effect "${effectId}" not found. Did you mean: ${suggestions.join(', ') || 'none'}?`);
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(schema, null, 2) }],
      };
    }
  );

  server.tool(
    'add_effect',
    'Add an AbsentMotion effect to a layer. Automatically fills default parameters from AbsentMotion\'s effect schema and applies your custom params and keyframes.',
    {
      project: z.string().describe('Project ID or title'),
      layerId: z.string().describe('Target layer ID'),
      effectId: z.string().describe('Effect ID or name (e.g. "blur", "absent.tiles", "absent.oscillate", "autoshake", "glow")'),
      params: z.record(z.unknown()).optional().describe('Static parameter overrides as { paramId: value }'),
      keyframes: z.record(z.array(keyframeSchema)).optional().describe('Animated parameters as { paramId: [{ t/timeMs, v, e }] }'),
      locallyApplied: z.boolean().optional().default(true),
      hidden: z.boolean().optional().default(false),
    },
    async ({ project, layerId, effectId, params, keyframes, locallyApplied, hidden }) => {
      const { projectId, scene } = await projectStore.loadScene(project);
      const found = findLayerById(scene, layerId);
      if (!found) throw new Error(`Layer ${layerId} not found`);

      const { effectIndex, resolvedId } = addEffectToLayer(found.layer, {
        effectId,
        params,
        keyframes: keyframes as Record<string, KeyframeInput[]> | undefined,
        locallyApplied,
        hidden,
      });

      const saved = await projectStore.saveScene(projectId, scene, { reason: `add_fx_${resolvedId}` });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { ok: true, projectId, layerId, effectId: resolvedId, effectIndex, layer: summarizeLayer(found.layer), ...saved },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    'update_effect',
    'Update parameters, keyframes, or hidden toggle on an existing effect on a layer.',
    {
      project: z.string().describe('Project ID or title'),
      layerId: z.string().describe('Target layer ID'),
      effectIndex: z.number().int().min(0).describe('0-based index of the effect on the layer (from inspect_project)'),
      params: z.record(z.unknown()).optional().describe('Parameter overrides { paramId: value }'),
      keyframes: z.record(z.array(keyframeSchema)).optional().describe('Keyframe overrides { paramId: [...] }'),
      replaceKeyframes: z.boolean().optional().default(true),
      hidden: z.boolean().optional().describe('Set true to mute/disable effect, false to enable'),
    },
    async ({ project, layerId, effectIndex, params, keyframes, replaceKeyframes, hidden }) => {
      const { projectId, scene } = await projectStore.loadScene(project);
      const found = findLayerById(scene, layerId);
      if (!found) throw new Error(`Layer ${layerId} not found`);

      updateEffectOnLayer(found.layer, effectIndex, {
        params,
        keyframes: keyframes as Record<string, KeyframeInput[]> | undefined,
        replaceKeyframes,
        hidden,
      });

      const saved = await projectStore.saveScene(projectId, scene, { reason: `update_fx_${layerId}_${effectIndex}` });
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layer: summarizeLayer(found.layer), ...saved }, null, 2) }],
      };
    }
  );

  server.tool(
    'remove_effect',
    'Remove an effect from a layer by its 0-based effectIndex.',
    {
      project: z.string().describe('Project ID or title'),
      layerId: z.string().describe('Target layer ID'),
      effectIndex: z.number().int().min(0).describe('0-based index of the effect to remove'),
    },
    async ({ project, layerId, effectIndex }) => {
      const { projectId, scene } = await projectStore.loadScene(project);
      const found = findLayerById(scene, layerId);
      if (!found) throw new Error(`Layer ${layerId} not found`);

      let currentIdx = 0;
      let removedId: string | undefined;
      found.layer.children = found.layer.children.filter((c) => {
        if (c.tag === 'effect') {
          if (currentIdx === effectIndex) {
            removedId = c.attrs.id;
            currentIdx++;
            return false;
          }
          currentIdx++;
        }
        return true;
      });

      if (removedId === undefined) {
        throw new Error(`Effect index ${effectIndex} not found on layer ${layerId}`);
      }

      const saved = await projectStore.saveScene(projectId, scene, { reason: `remove_fx_${layerId}` });
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, layerId, removedEffectId: removedId, ...saved }, null, 2) }],
      };
    }
  );

  server.tool(
    'copy_effects',
    'Copy the entire effect stack from one layer to another layer (can copy within the same project or across two different projects!).',
    {
      sourceProject: z.string().describe('Source project ID or title'),
      sourceLayerId: z.string().describe('Source layer ID'),
      targetProject: z.string().describe('Target project ID or title'),
      targetLayerId: z.string().describe('Target layer ID'),
      replaceTargetEffects: z.boolean().optional().default(false).describe('If true, replaces existing effects on target layer'),
    },
    async ({ sourceProject, sourceLayerId, targetProject, targetLayerId, replaceTargetEffects }) => {
      const src = await projectStore.loadScene(sourceProject);
      const srcLayer = findLayerById(src.scene, sourceLayerId);
      if (!srcLayer) throw new Error(`Source layer ${sourceLayerId} not found`);

      const copiedEffects = srcLayer.layer.children.filter((c) => c.tag === 'effect').map(cloneNode);
      if (copiedEffects.length === 0) {
        throw new Error(`Source layer ${sourceLayerId} has no effects to copy`);
      }

      const dst = src.projectId === projectStore.resolveProjectId(targetProject)
        ? src
        : await projectStore.loadScene(targetProject);
      const dstLayer = findLayerById(dst.scene, targetLayerId);
      if (!dstLayer) throw new Error(`Target layer ${targetLayerId} not found`);

      if (replaceTargetEffects) {
        dstLayer.layer.children = dstLayer.layer.children.filter((c) => c.tag !== 'effect');
      }

      const insertIdx = dstLayer.layer.children.findIndex((c) => c.tag === 'property');
      if (insertIdx === -1) {
        dstLayer.layer.children.push(...copiedEffects);
      } else {
        dstLayer.layer.children.splice(insertIdx, 0, ...copiedEffects);
      }

      const saved = await projectStore.saveScene(dst.projectId, dst.scene, { reason: `copy_fx_to_${targetLayerId}` });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { ok: true, copiedCount: copiedEffects.length, targetProjectId: dst.projectId, targetLayer: summarizeLayer(dstLayer.layer), ...saved },
              null,
              2
            ),
          },
        ],
      };
    }
  );
}
