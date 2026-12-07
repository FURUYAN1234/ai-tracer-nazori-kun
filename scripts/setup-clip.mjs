import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkClipPython } from './clip-backend.mjs';

const manifest = JSON.parse(readFileSync(new URL('windows-runtimes.json', import.meta.url), 'utf8'));
const setup = fileURLToPath(new URL('setup-windows-runtime.ps1', import.meta.url));

function legacyRuntime(dataDir) {
  return join(dataDir, 'clip-runtime-v1', 'Scripts', 'python.exe');
}

export async function clipRuntimePath(dataDir, { reportTimeout = false } = {}) {
  const manga = join(dirname(dataDir), 'SuperFURU-Manga');
  const installed = process.platform === 'win32' ? (process.env.PATH || '').split(delimiter)
    .map(directory => directory.trim().replace(/^"(.*)"$/, '$1'))
    .filter(directory => isAbsolute(directory) && !/[\\/]WindowsApps(?:[\\/]|$)/i.test(directory))
    .map(directory => join(directory, 'python.exe')) : [];
  const candidates = new Set([
    join(dataDir, manifest.clip.directory, 'python.exe'),
    join(manga, 'clip-runtime-v2', 'tools', 'python.exe'),
    legacyRuntime(dataDir),
    legacyRuntime(manga),
    ...installed,
  ]);
  let timedOut;
  for (const python of candidates) {
    try {
      if (await checkClipPython(python, { reportTimeout })) return python;
    } catch (error) {
      if (error.code !== 'CLIP_RUNTIME_TIMEOUT') throw error;
      timedOut ??= error;
    }
  }
  if (timedOut) throw timedOut;
  return null;
}

export async function setupClip(dataDir, { offline = false } = {}) {
  const existing = await clipRuntimePath(dataDir, { reportTimeout: true });
  if (existing) return existing;
  const managed = join(dataDir, manifest.clip.directory, 'python.exe');

  const powershell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', setup,
    '-Runtime', 'Clip', '-DataDir', dataDir, ...(offline ? ['-Offline'] : [])],
  { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
  const code = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (code !== 0 || !await checkClipPython(managed))
    throw new Error('CLIP setup did not finish. Check the setup message and open start_nazori.bat again.');
  return managed;
}
