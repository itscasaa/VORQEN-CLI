import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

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

function findMainJar(appDir: string): string {
  if (!fs.existsSync(appDir)) return '';
  const jars = fs.readdirSync(appDir).filter((f) => /^AbsentMotionPC.*\.jar$/i.test(f));
  return jars.length > 0 ? path.join(appDir, jars[0]) : '';
}

function findJava21Exe(installDir: string): string {
  if (process.env.ABSENTMOTION_JAVA_EXE && fs.existsSync(process.env.ABSENTMOTION_JAVA_EXE)) {
    return process.env.ABSENTMOTION_JAVA_EXE;
  }
  const bundled = path.join(installDir, 'runtime', 'bin', 'java.exe');
  if (fs.existsSync(bundled)) return bundled;

  const candidates: string[] = [];
  if (process.env.JAVA_HOME) {
    candidates.push(path.join(process.env.JAVA_HOME, 'bin', 'java.exe'));
  }

  const roots = [
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Zulu',
    'C:\\Program Files\\Amazon Corretto',
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    try {
      const dirs = fs.readdirSync(root).sort().reverse();
      // Prefer JDK 21+ first
      for (const d of dirs) {
        if (/2[1-9]|jdk-2/i.test(d)) {
          candidates.push(path.join(root, d, 'bin', 'java.exe'));
        }
      }
      for (const d of dirs) {
        candidates.push(path.join(root, d, 'bin', 'java.exe'));
      }
    } catch {
      // Ignore permission errors
    }
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'java';
}

export function resolvePaths(): AbsentMotionPaths {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const roamingAppData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');

  const installDir =
    process.env.ABSENTMOTION_INSTALL_DIR ||
    path.join(localAppData, 'Programs', 'AbsentMotion');

  const dataDir =
    process.env.ABSENTMOTION_DATA_DIR ||
    path.join(roamingAppData, 'AbsentMotion');

  const appDir = path.join(installDir, 'app');
  const resourcesDir = path.join(appDir, 'resources');
  const assetsDir = path.join(resourcesDir, 'assets');
  const filesDir = path.join(dataDir, 'files');

  // Resolve MCP root from current module location (dist/config.js -> ..)
  const mcpRootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');

  return {
    installDir,
    appDir,
    resourcesDir,
    assetsDir,
    effectsDir: path.join(assetsDir, 'effects'),
    effectPacksJson: path.join(assetsDir, 'effect-packs.json'),
    shapesXml: path.join(assetsDir, 'shapes.xml'),
    runtimeJavaExe: findJava21Exe(installDir),
    absentMotionExe: path.join(installDir, 'AbsentMotion.exe'),
    absentMotionCfg: path.join(appDir, 'AbsentMotion.cfg'),
    absentMotionJar: findMainJar(appDir),
    dataDir,
    filesDir,
    projectsDir: path.join(filesDir, 'projects'),
    versionsDir: path.join(filesDir, 'projects', 'versions'),
    mediaDir: path.join(filesDir, 'media'),
    fontsDir: path.join(filesDir, 'fonts'),
    projectsIndex: path.join(filesDir, 'projects.index'),
    cacheDir: path.join(dataDir, 'cache'),
    exportCacheDir: path.join(dataDir, 'cache', 'export'),
    mcpRootDir,
    jvmJarPath: path.join(mcpRootDir, 'jvm', 'build', 'absentmotion-helper.jar'),
    bridgeHost: process.env.ABSENTMOTION_BRIDGE_HOST || '127.0.0.1',
    bridgePort: Number(process.env.ABSENTMOTION_BRIDGE_PORT || 47821),
  };
}

export const PATHS = resolvePaths();
