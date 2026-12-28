#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerProjectTools } from './tools/projectTools.js';
import { registerSceneTools } from './tools/sceneTools.js';
import { registerLayerTools } from './tools/layerTools.js';
import { registerAnimationTools } from './tools/animationTools.js';
import { registerEffectTools } from './tools/effectTools.js';
import { registerCatalogTools } from './tools/catalogTools.js';
import { registerLiveRenderTools } from './tools/liveRenderTools.js';
import { registerTimelineTools } from './tools/timelineTools.js';
import { registerAudioTransitionTools } from './tools/audioTransitionTools.js';
import { registerStyleGeometryTools } from './tools/styleGeometryTools.js';
import { registerVectorCameraTools } from './tools/vectorCameraTools.js';
import { registerCaptionSpeechKeyframeTools } from './tools/captionSpeechKeyframeTools.js';
import { registerDiagnosticsPresetTools } from './tools/diagnosticsPresetTools.js';
import { catalog } from './catalog/catalog.js';
import { projectStore } from './store/projectStore.js';
const server = new McpServer({
    name: 'absentmotion-mcp',
    version: '1.2.0',
});
// Register all tool groups (98 comprehensive tools)
registerCatalogTools(server);
registerProjectTools(server);
registerSceneTools(server);
registerLayerTools(server);
registerTimelineTools(server);
registerAnimationTools(server);
registerEffectTools(server);
registerAudioTransitionTools(server);
registerStyleGeometryTools(server);
registerVectorCameraTools(server);
registerCaptionSpeechKeyframeTools(server);
registerDiagnosticsPresetTools(server);
registerLiveRenderTools(server);
// Register MCP Resources so AI clients can browse live context directly
server.resource('projects-list', 'absentmotion://projects', async (uri) => ({
    contents: [
        {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(projectStore.listProjects(), null, 2),
        },
    ],
}));
server.resource('effect-categories', 'absentmotion://effects/categories', async (uri) => ({
    contents: [
        {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(catalog.listEffectCategories(), null, 2),
        },
    ],
}));
server.resource('shapes-catalog', 'absentmotion://shapes', async (uri) => ({
    contents: [
        {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(catalog.loadShapes(), null, 2),
        },
    ],
}));
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
}
main().catch((err) => {
    console.error('[absentmotion-mcp] Fatal error:', err);
    process.exit(1);
});
