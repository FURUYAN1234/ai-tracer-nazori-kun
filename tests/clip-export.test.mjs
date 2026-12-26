import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPublic } from '../scripts/build-public.mjs';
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
