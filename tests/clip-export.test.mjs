import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { buildPublic } from '../scripts/build-public.mjs';
import { clipMediaType, createClipHandler } from '../scripts/clip-backend.mjs';
import { startLocalServer } from '../scripts/local-server.mjs';
import E from '../engine.js';

test('local CLIP route rejects foreign requests and explains missing Python; public build stays offline', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nazori-clip-test-'));
  try {
    const dist = join(folder, 'dist');
    const publicHtml = await buildPublic(dist);
    assert.match(publicHtml, /connect-src 'none'/);
    assert.doesNotMatch(publicHtml, /data-clip-export/);
    const local = await startLocalServer({ dist, workspace: folder, port: 0, clipPython: join(folder, 'missing.exe') });
    try {
      const html = await (await fetch(local.url)).text();
      assert.match(html, /connect-src 'self'/);
      assert.match(html, /data-clip-export/);
      const endpoint = local.url + 'clip-export';
      const request = (headers, route = endpoint) => fetch(route, { method: 'POST', headers,
        body: new Blob([Uint8Array.of(1, 2, 3, 4, 5)], { type: 'application/vnd.nazori.clip-layers' }) });
      assert.equal((await request({ Origin: 'http://example.com' })).status, 403);
      assert.equal((await request({})).status, 403);
      const vector = local.url + 'vector-ink';
      assert.equal((await request({Origin:'https://example.invalid'}, vector)).status,403);
      assert.equal((await request({Origin:new URL(local.url).origin}, vector)).status,503);
      assert.equal((await fetch(vector)).status,405);
      const offline = await request({ Origin: new URL(local.url).origin });
      assert.equal(offline.status, 503);
      assert.equal(await offline.text(), 'clip-setup');
    } finally {
      await new Promise(resolve => local.http.close(resolve));
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('CLIP payload carries editable-profile pixels, retained paint and a hidden original', async () => {
  const layer = (label, value) => ({ label, left: 0, top: 0, width: 1, height: 1, pixels: new Uint8Array(4).fill(value) });
  const image = { width: 1, height: 1, rgba: new Uint8Array(4).fill(3) };
  const payload = await E.clipPayload(image, [
    { ...layer('ink\ud800🐦', 1), id: 0, name: 'Ink' },
    { ...layer('color', 2), id: 1, name: 'Hatching' }, layer('paper', 4)
  ], true);
  const data = await new Response(payload.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const size = new DataView(data).getUint32(0, true);
  const descriptor = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)));
  assert.deepEqual(descriptor.layers.map(layer => layer.separation),
    ['Ink', 'Hatching', undefined, undefined]);
  assert.equal(descriptor.layers[0].name, 'ink 🐦');
  await assert.rejects(E.clipPayload({ ...image, width: 8193 }, [layer('ink', 1), layer('paper', 4)]), /Preview size/);
  assert.deepEqual(descriptor.layers.map(({ kind, hidden }) => [kind, hidden]),
    [['ink', false], ['fill', true], ['source', true], ['paper', false]]);
  assert.deepEqual([...new Uint8Array(data, size + 4)],
    [1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4]);
});

test('CLIP backend returns dedicated timeout (504) and capacity (413) error codes without relaxing limits', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nazori-clip-err-'));
  try {
    const fakePy = join(folder, 'python.exe');
    await writeFile(fakePy, 'stub');
    const host = '127.0.0.1:8765';
    const invoke = async (runCommand) => {
      let result;
      const handler = createClipHandler(fakePy, (_res, status, body, headers) => {
        result = { status, body, headers };
      }, { runCommand });
      const req = Readable.from([Buffer.from([1, 2, 3, 4, 5])]);
      req.method = 'POST';
      req.headers = { origin: 'http://' + host, 'content-type': clipMediaType, 'content-length': '5' };
      await handler(req, {}, host, false);
      return result;
    };

    const timedOut = await invoke(async (_py, _args, timeout) => {
      assert.equal(timeout, 120_000, 'default 120s timeout must stay enforced');
      throw Object.assign(new Error('Command timed out'), { killed: true, signal: 'SIGTERM' });
    });
    assert.equal(timedOut.status, 504);
    assert.equal(timedOut.body, 'clip-timeout');

    const overCap = await invoke(async () => {
      throw Object.assign(new Error('Command failed'), { stderr: 'clip-capacity\n' });
    });
    assert.equal(overCap.status, 413);
    assert.equal(overCap.body, 'clip-capacity');

    const tooMany = await invoke(async () => {
      throw Object.assign(new Error('Command failed'), { stderr: 'too-many-layers\n' });
    });
    assert.equal(tooMany.status, 422);
    assert.equal(tooMany.body, 'clip-layers');
    const invalidMap = await invoke(async () => {
      throw Object.assign(new Error('Command failed'), { stderr: 'invalid-panel-map\n' });
    });
    assert.equal(invalidMap.status, 400);
    assert.equal(invalidMap.body, 'clip-panels');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
