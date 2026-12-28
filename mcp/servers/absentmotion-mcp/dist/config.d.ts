export interface AbsentMotionPaths {
    installDir: string;
    appDir: string;
    resourcesDir: string;
    assetsDir: string;
    effectsDir: string;
    effectPacksJson: string;
    shapesXml: string;
    runtimeJavaExe: string;
    absentMotionExe: string;
    absentMotionCfg: string;
    absentMotionJar: string;
    dataDir: string;
    filesDir: string;
    projectsDir: string;
    versionsDir: string;
    mediaDir: string;
    fontsDir: string;
    projectsIndex: string;
    cacheDir: string;
    exportCacheDir: string;
    mcpRootDir: string;
    jvmJarPath: string;
    bridgeHost: string;
    bridgePort: number;
}
export declare function resolvePaths(): AbsentMotionPaths;
export declare const PATHS: AbsentMotionPaths;
