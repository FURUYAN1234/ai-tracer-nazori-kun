import { execFile } from 'node:child_process';
import { mkdir, open, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { checkClipPython } from './clip-backend.mjs';

const run = promisify(execFile);
const requirements = fileURLToPath(new URL('clip-requirements.txt', import.meta.url));

export function clipRuntimePath(dataDir) {
  return join(dataDir, 'clip-runtime-v1', 'Scripts', 'python.exe');
}

export async function setupClip(dataDir) {
  await mkdir(dataDir, { recursive: true });
  const marker = join(dataDir, '.clip-setup.lock');
  const lock = await open(marker, 'wx');
  try {
    const python = clipRuntimePath(dataDir);
    if (await checkClipPython(python)) return;
    const candidates = ['-3.13', '-3.12', '-3.11', '-3.10'];
    let chosen;
    for (const candidate of candidates) {
      try {
        await run('py.exe', [candidate, '-c', 'import struct; assert struct.calcsize("P") == 8'], { windowsHide: true });
        chosen = candidate;
        break;
      } catch {
        // Try the next supported version.
      }
    }
    if (!chosen) throw new Error('CLIPの初回設定には64ビット版 Python 3.10〜3.13 と Windowsの Python Launcher が必要です。');
    await run('py.exe', [chosen, '-m', 'venv', join(dataDir, 'clip-runtime-v1')], { windowsHide: true, timeout: 120000 });
    await run(python, ['-m', 'pip', '--disable-pip-version-check', 'install', '--only-binary=:all:', '-r', requirements],
      { windowsHide: true, timeout: 300000 });
    if (!await checkClipPython(python)) throw new Error('CLIP保存の初回設定を読み戻せませんでした。');
  } finally {
    await lock.close();
    await unlink(marker);
  }
}
