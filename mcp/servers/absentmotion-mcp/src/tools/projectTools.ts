import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { projectStore } from '../store/projectStore.js';
import { summarizeScene } from '../xml/operations.js';
import { parseXml, serializeXml } from '../xml/parser.js';

export function registerProjectTools(server: McpServer): void {
  server.tool(
    'list_projects',
    'List all AbsentMotion projects installed on this PC with metadata (id, title, resolution, fps, duration, size, modified time).',
    {
      query: z.string().optional().describe('Optional filter by title or ID'),
    },
    async ({ query }) => {
      let projects = projectStore.listProjects();
      if (query) {
        const q = query.toLowerCase();
        projects = projects.filter((p) => p.title.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ count: projects.length, projects }, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    'inspect_project',
    'Inspect a project in full detail: scene settings, bookmarks, media files, layers, transforms, keyframes, and effect stacks.',
    {
      project: z.string().describe('Project ID (e.g. "p1797877373589") or project title'),
      includeRawXml: z.boolean().optional().default(false).describe('Include raw XML string (useful for deep debugging)'),
    },
    async ({ project, includeRawXml }) => {
      const { projectId, scene, source } = await projectStore.loadScene(project);
      const summary = summarizeScene(scene);
      const result: Record<string, unknown> = {
        projectId,
        source,
        ...summary,
      };
      if (includeRawXml) {
        result.rawXml = serializeXml(scene, true);
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.tool(
    'create_project',
    'Create a new blank AbsentMotion project and register it in projects.index.',
    {
      title: z.string().describe('Project title'),
      width: z.number().int().min(64).max(7680).optional().default(1080).describe('Canvas width in px (default 1080)'),
      height: z.number().int().min(64).max(7680).optional().default(1920).describe('Canvas height in px (default 1920)'),
      fps: z.number().int().min(1).max(240).optional().default(60).describe('Frames per second (default 60)'),
      totalTime: z.number().int().min(100).optional().default(5000).describe('Project duration in ms (default 5000)'),
      bgcolor: z.string().optional().default('#ff000000').describe('Background color in #AARRGGBB or #RRGGBB'),
    },
    async (args) => {
      const created = await projectStore.createProject(args);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                ok: true,
                projectId: created.projectId,
                xmlPath: created.xmlPath,
                scene: summarizeScene(created.scene),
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
    'duplicate_project',
    'Duplicate an existing project (including all its media files) under a new project ID.',
    {
      project: z.string().describe('Source project ID or title'),
      newTitle: z.string().optional().describe('Title for the duplicated project'),
    },
    async ({ project, newTitle }) => {
      const res = await projectStore.duplicateProject(project, newTitle);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, ...res }, null, 2) }],
      };
    }
  );

  server.tool(
    'backup_project',
    'Create a manual version snapshot of a project XML in AbsentMotion versions directory.',
    {
      project: z.string().describe('Project ID or title'),
      note: z.string().optional().default('manual').describe('Short label for the backup'),
    },
    async ({ project, note }) => {
      const projectId = projectStore.resolveProjectId(project);
      const backupPath = projectStore.createBackup(projectId, note);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, projectId, backupPath }, null, 2) }],
      };
    }
  );

  server.tool(
    'list_project_backups',
    'List available version backups for a project.',
    {
      project: z.string().describe('Project ID or title'),
    },
    async ({ project }) => {
      const backups = projectStore.listBackups(project);
      return {
        content: [{ type: 'text', text: JSON.stringify({ count: backups.length, backups }, null, 2) }],
      };
    }
  );

  server.tool(
    'restore_project_backup',
    'Restore a project from a specific backup filename (creates a safety pre_restore backup first).',
    {
      project: z.string().describe('Project ID or title'),
      backupFile: z.string().describe('Backup filename returned by list_project_backups'),
    },
    async ({ project, backupFile }) => {
      const res = await projectStore.restoreBackup(project, backupFile);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, ...res }, null, 2) }],
      };
    }
  );

  server.tool(
    'import_xml_project',
    'Import an external AbsentMotion / Alight Motion .xml file as a new project in AbsentMotion.',
    {
      xmlPath: z.string().describe('Absolute path to source .xml file'),
      title: z.string().optional().describe('Optional override title'),
    },
    async ({ xmlPath, title }) => {
      const res = await projectStore.importXmlProject(xmlPath, title);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, ...res }, null, 2) }],
      };
    }
  );

  server.tool(
    'export_xml_project',
    'Export a project to a standalone .xml file on disk.',
    {
      project: z.string().describe('Project ID or title'),
      outputPath: z.string().describe('Absolute path for output .xml file'),
    },
    async ({ project, outputPath }) => {
      const res = await projectStore.exportXmlProject(project, outputPath);
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: true, ...res }, null, 2) }],
      };
    }
  );

  server.tool(
    'replace_project_xml',
    'Advanced: replace the full XML of a project directly (validated by parser, auto-backed up, synced to live app if open).',
    {
      project: z.string().describe('Project ID or title'),
      xml: z.string().describe('Complete valid <scene>...</scene> XML string'),
      reason: z.string().optional().default('raw_xml_replace').describe('Reason label for backup/undo'),
    },
    async ({ project, xml, reason }) => {
      const projectId = projectStore.resolveProjectId(project);
      const parsed = parseXml(xml);
      if (parsed.tag !== 'scene') {
        throw new Error(`Root tag must be <scene>, got <${parsed.tag}>`);
      }
      const saved = await projectStore.saveScene(projectId, parsed, { reason });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ ok: true, projectId, ...saved, summary: summarizeScene(parsed) }, null, 2),
          },
        ],
      };
    }
  );
}
