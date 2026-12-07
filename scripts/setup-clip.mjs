import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkClipPython } from './clip-backend.mjs';

const manifest = JSON.parse(readFileSync(new URL('windows-runtimes.json', import.meta.url), 'utf8'));
const setup = fileURLToPath(new URL('setup-windows-runtime.ps1', import.meta.url));

function legacyRuntime(dataDir) {
  return join(dataDir, 'clip-runtime-v1', 'Scripts', 'python.exe');
}

export function clipRuntimePath(dataDir) {
  const managed = join(dataDir, manifest.clip.directory, 'python.exe');
  return existsSync(managed) ? managed : legacyRuntime(dataDir);
}

export async function setupClip(dataDir, { offline = false } = {}) {
  const managed = join(dataDir, manifest.clip.directory, 'python.exe');
  if (await checkClipPython(managed)) return managed;
  const legacy = legacyRuntime(dataDir);
  if (await checkClipPython(legacy)) return legacy;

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
