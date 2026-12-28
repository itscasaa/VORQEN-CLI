export interface ParsedCfg {
    classpath: string[];
    javaOptions: string[];
    mainClass: string;
}
export declare function parseAbsentMotionCfg(): ParsedCfg;
export declare function runCommandAsync(exe: string, args: string[], opts?: {
    cwd?: string;
    timeoutMs?: number;
}): Promise<{
    code: number;
    stdout: string;
    stderr: string;
}>;
/**
 * Renders a frame from any AbsentMotion project XML to PNG.
 * Uses our custom JVM Helper JAR if built (supports custom width/height/accurateBlur/multi-frame),
 * or falls back cleanly to AbsentMotion's built-in `--render <xml> <out.png> [timeMs]`.
 */
export declare function renderFrameHeadless(opts: {
    xmlPath: string;
    outputPath: string;
    timeMs?: number;
    width?: number;
    height?: number;
    accurateBlur?: boolean;
}): Promise<{
    outputPath: string;
    stdout: string;
    usedHelper: boolean;
}>;
/**
 * Exports a project video/audio/gif/image via AbsentMotion's native Exporter engine
 * inside AbsentMotionHelper.jar (using AbsentMotion's own bundled JVM + amdesktop.dll).
 */
export declare function exportProjectHeadless(opts: {
    xmlPath: string;
    outputPath: string;
    kind?: 'video' | 'gif' | 'image' | 'audio';
    shortSide?: number;
    fps?: number;
    codec?: 'h264' | 'hevc' | 'av1' | 'vp9' | 'prores';
    container?: 'mp4' | 'mov' | 'webm' | 'mkv';
    quality?: number;
    frameMs?: number;
}): Promise<{
    outputPath: string;
    stdout: string;
}>;
/**
 * Launches AbsentMotion PC in Live Bridge mode (detached GUI window + HTTP JSON Bridge on 127.0.0.1:47821).
 */
export declare function launchLiveAppDetached(port?: number): {
    pid: number | undefined;
    port: number;
};
