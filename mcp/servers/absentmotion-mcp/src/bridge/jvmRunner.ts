import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PATHS } from '../config.js';

export interface ParsedCfg {
  classpath: string[];
  javaOptions: string[];
  mainClass: string;
}

export function parseAbsentMotionCfg(): ParsedCfg {
  const classpath: string[] = [];
  const javaOptions: string[] = [];
  let mainClass = 'app.absentmotion.pc.MainKt';

  if (fs.existsSync(PATHS.absentMotionCfg)) {
    const lines = fs.readFileSync(PATHS.absentMotionCfg, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith('app.classpath=')) {
        const val = line.slice('app.classpath='.length).replace(/\$APPDIR/g, PATHS.appDir);
        classpath.push(val);
      } else if (line.startsWith('app.mainclass=')) {
        mainClass = line.slice('app.mainclass='.length);
      } else if (line.startsWith('java-options=')) {
        const val = line.slice('java-options='.length).replace(/\$APPDIR/g, PATHS.appDir);
        // Skip CDS shared archive options when adding custom helper jar to avoid archive mismatch warnings
        if (val.includes('SharedArchive') || val.includes('VerifySharedSpaces') || val.includes('am.cdsArchive')) {
          continue;
        }
        javaOptions.push(val);
      }
    }
  }

  return { classpath, javaOptions, mainClass };
}

export function runCommandAsync(
  exe: string,
  args: string[],
  opts: { cwd?: string; timeoutMs?: number } = {}
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, {
      cwd: opts.cwd || PATHS.installDir,
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer =
      opts.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            if (!settled) {
              settled = true;
              child.kill('SIGKILL');
              reject(new Error(`Command timed out after ${opts.timeoutMs}ms`));
            }
          }, opts.timeoutMs)
        : null;

    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });
    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve({ code: code ?? -1, stdout, stderr });
      }
    });
  });
}

/**
 * Renders a frame from any AbsentMotion project XML to PNG.
 * Uses our custom JVM Helper JAR if built (supports custom width/height/accurateBlur/multi-frame),
 * or falls back cleanly to AbsentMotion's built-in `--render <xml> <out.png> [timeMs]`.
 */
export async function renderFrameHeadless(opts: {
  xmlPath: string;
  outputPath: string;
  timeMs?: number;
  width?: number;
  height?: number;
  accurateBlur?: boolean;
}): Promise<{ outputPath: string; stdout: string; usedHelper: boolean }> {
  const outPath = path.resolve(opts.outputPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const timeMs = Math.max(0, Math.round(opts.timeMs ?? 0));

  const cfg = parseAbsentMotionCfg();
  const hasHelper = fs.existsSync(PATHS.jvmJarPath);

  if (hasHelper) {
    const cp = [PATHS.jvmJarPath, ...cfg.classpath].join(';');
    const args = [
      ...cfg.javaOptions,
      '-cp',
      cp,
      'AbsentMotionHelper',
      '--render-frame',
      path.resolve(opts.xmlPath),
      outPath,
      String(timeMs),
      String(opts.width ?? 0),
      String(opts.height ?? 0),
      String(opts.accurateBlur ?? true),
    ];
    const res = await runCommandAsync(PATHS.runtimeJavaExe, args, { timeoutMs: 60000 });
    if (res.code !== 0 || !fs.existsSync(outPath)) {
      throw new Error(`Headless render failed (code ${res.code}): ${res.stderr || res.stdout}`);
    }
    return { outputPath: outPath, stdout: res.stdout.trim(), usedHelper: true };
  }

  // Fallback: AbsentMotion's native --render CLI flag
  const cp = cfg.classpath.join(';');
  const args = [
    ...cfg.javaOptions,
    '-cp',
    cp,
    cfg.mainClass,
    '--render',
    path.resolve(opts.xmlPath),
    outPath,
    String(timeMs),
  ];
  const res = await runCommandAsync(PATHS.runtimeJavaExe, args, { timeoutMs: 60000 });
  if (res.code !== 0 || !fs.existsSync(outPath)) {
    throw new Error(`Native --render failed (code ${res.code}): ${res.stderr || res.stdout}`);
  }
  return { outputPath: outPath, stdout: res.stdout.trim(), usedHelper: false };
}

/**
 * Exports a project video/audio/gif/image via AbsentMotion's native Exporter engine
 * inside AbsentMotionHelper.jar (using AbsentMotion's own bundled JVM + amdesktop.dll).
 */
export async function exportProjectHeadless(opts: {
  xmlPath: string;
  outputPath: string;
  kind?: 'video' | 'gif' | 'image' | 'audio';
  shortSide?: number;
  fps?: number;
  codec?: 'h264' | 'hevc' | 'av1' | 'vp9' | 'prores';
  container?: 'mp4' | 'mov' | 'webm' | 'mkv';
  quality?: number;
  frameMs?: number;
}): Promise<{ outputPath: string; stdout: string }> {
  if (!fs.existsSync(PATHS.jvmJarPath)) {
    throw new Error(
      `JVM Helper JAR not built yet (${PATHS.jvmJarPath}). Run "npm run build:jvm" in ${PATHS.mcpRootDir}.`
    );
  }

  const outPath = path.resolve(opts.outputPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const cfg = parseAbsentMotionCfg();
  const cp = [PATHS.jvmJarPath, ...cfg.classpath].join(';');
  const args = [
    ...cfg.javaOptions,
    '-cp',
    cp,
    'AbsentMotionHelper',
    '--export',
    path.resolve(opts.xmlPath),
    outPath,
    opts.kind || 'video',
    String(opts.shortSide ?? 1080),
    String(opts.fps ?? 60),
    opts.codec || 'h264',
    opts.container || 'mp4',
    String(opts.quality ?? 0.85),
    String(opts.frameMs ?? 0),
  ];

  const res = await runCommandAsync(PATHS.runtimeJavaExe, args, { timeoutMs: 300000 });
  if (res.code !== 0) {
    throw new Error(`Headless export failed (code ${res.code}): ${res.stderr || res.stdout}`);
  }
  return { outputPath: outPath, stdout: res.stdout.trim() };
}

/**
 * Launches AbsentMotion PC in Live Bridge mode (detached GUI window + HTTP JSON Bridge on 127.0.0.1:47821).
 */
export function launchLiveAppDetached(port = PATHS.bridgePort): { pid: number | undefined; port: number } {
  if (!fs.existsSync(PATHS.jvmJarPath)) {
    throw new Error(
      `JVM Helper JAR not built yet (${PATHS.jvmJarPath}). Run "npm run build:jvm" in ${PATHS.mcpRootDir}.`
    );
  }
  const cfg = parseAbsentMotionCfg();
  const cp = [PATHS.jvmJarPath, ...cfg.classpath].join(';');
  const args = [
    ...cfg.javaOptions,
    `-Dabsentmotion.bridge.port=${port}`,
    '-cp',
    cp,
    'AbsentMotionHelper',
    '--live-bridge',
  ];

  const child = spawn(PATHS.runtimeJavaExe, args, {
    cwd: PATHS.installDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  child.unref();
  return { pid: child.pid, port };
}
