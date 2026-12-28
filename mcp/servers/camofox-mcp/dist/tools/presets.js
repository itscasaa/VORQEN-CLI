import { okResult, toErrorResult } from "../errors.js";
// Tool: list_presets - Lists all available geo presets from the CamoFox Browser Server (camofox-browser v2.0.0+)
export function registerPresetTools(server, deps) {
    server.tool("list_presets", "List all available geo presets supported by the CamoFox server. Presets include locale, timezone, and optional geolocation.", {}, async () => {
        try {
            const response = await deps.client.listPresets();
            const presets = Object.entries(response.presets ?? {})
                .map(([name, info]) => ({ name, ...info }))
                .sort((a, b) => a.name.localeCompare(b.name));
            return okResult({
                count: presets.length,
                presets
            });
        }
        catch (error) {
            return toErrorResult(error);
        }
    });
}
//# sourceMappingURL=presets.js.map