import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, lstat, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execute = promisify(execFile);
const entry = fileURLToPath(new URL('clip_export.py', import.meta.url));
const maxUpload = 128 * 1024 * 1024;
export const clipMediaType = 'application/vnd.nazori.clip-layers';

function run(python, args, timeout) {
  return execute(python, ['-I', '-B', entry, ...args], { timeout, maxBuffer: 64 * 1024, windowsHide: true });
}

export async function checkClipPython(python, { reportTimeout = false } = {}) {
  if (!python) return false;
  try {
    if (!(await lstat(python)).isFile()) return false;
    // A cold launch can spend over 30 seconds loading native image-processing libraries.
    return (await run(python, ['--probe'], 120_000)).stdout.trim() === 'ready';
  } catch (error) {
    if (reportTimeout && error.killed) {
      throw Object.assign(new Error('The existing CLIP runtime did not finish starting. Open start_nazori.bat again.'), {
        code: 'CLIP_RUNTIME_TIMEOUT',
        cause: error,
      });
    }
    return false;
  }
}

// A single queue slot covers CLIP, browser vectors and the paired HTTP MCP.
export function createClipHandler(python, send, { timeoutMs = 120_000, runCommand = run } = {}) {
  let busy = false;
  async function convert(request, vectors) {
    if (busy) throw new Error('clip-busy');
    busy = true;
    let folder;
    try {
      await access(python);
      folder = await mkdtemp(join(tmpdir(), 'nazori-clip-'));
      const input = join(folder, 'layers.dat');
      const output = join(folder, vectors ? 'strokes.bin' : 'export.clip');
      await pipeline(request, createWriteStream(input, { flags: 'wx' }));
      const { stdout } = await runCommand(python, [input, output, ...(vectors ? ['--vectors'] : [])], timeoutMs);
      const info = JSON.parse(stdout);
      return {bytes:await readFile(output),info};
    } finally {
      busy = false;
      if (folder) await rm(folder, { recursive: true, force: true }).catch(() => {});
    }
  }

  async function handle(request, response, host, vectors = false) {
    if (request.method !== 'POST') return send(response, 405, undefined, { Allow: 'POST' });
    if (request.headers.origin !== 'http://' + host) return send(response, 403);
    if (request.headers['content-type'] !== clipMediaType) return send(response, 415);
    const size = Number(request.headers['content-length']);
    if (!Number.isSafeInteger(size) || size <= 4 || size > maxUpload)
      return send(response, 413, 'clip-size', { Connection: 'close' });
    try {
      const {bytes,info} = await convert(request, vectors);
      return send(response, 200, bytes, {
        'Content-Type': 'application/octet-stream',
        'X-Nazori-Clip-Strokes': info.strokes,
        'X-Nazori-Clip-Coverage': info.coverage,
      });
    } catch (error) {
      if (error.message === 'clip-busy') return send(response, 429, 'clip-busy', { Connection: 'close' });
      if (error.killed) return send(response, 504, 'clip-timeout', { Connection: 'close' });
      const reason = error.stderr?.trim();
      if (reason === 'ink-too-complex') return send(response, 422, 'clip-complex');
      if (reason === 'too-many-layers') return send(response, 422, 'clip-layers');
      if (reason === 'clip-capacity') return send(response, 413, 'clip-capacity');
      if (reason === 'invalid-panel-map') return send(response, 400, 'clip-panels');
      if (reason === 'invalid-image') return send(response, 400, 'clip-invalid');
      if (!await checkClipPython(python)) return send(response, 503, 'clip-setup', { Connection: 'close' });
      return send(response, 500, 'clip-failed');
    }
  }
  handle.fit = async payload => {
    if (payload.size > maxUpload) throw Error('clip-size');
    const {bytes} = await convert(payload.stream(), true);
    return new Response(bytes);
  };
  return handle;
}
