import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CamofoxClient } from "./client.js";
import type { Config } from "./types.js";
export interface ToolDeps {
    client: CamofoxClient;
    config: Config;
}
export declare function createServer(config: Config): {
    server: McpServer;
    client: CamofoxClient;
};
//# sourceMappingURL=server.d.ts.map