import { z } from "zod";
import { okResult, toErrorResult } from "../errors.js";
export function registerYouTubeTools(server, deps) {
    server.tool("youtube_transcript", "Extract transcript from a YouTube video. Returns timestamped text. No tab required.", {
        url: z.string().describe("YouTube video URL"),
        languages: z.array(z.string()).optional().describe("Preferred languages (default: [\"en\"])")
    }, async (input) => {
        try {
            const parsed = z
                .object({
                url: z.string().describe("YouTube video URL"),
                languages: z.array(z.string()).optional().describe("Preferred languages (default: [\"en\"])")
            })
                .parse(input);
            const result = await deps.client.youtubeTranscript(parsed.url, parsed.languages);
            return okResult(result);
        }
        catch (error) {
            return toErrorResult(error);
        }
    });
}
//# sourceMappingURL=youtube.js.map