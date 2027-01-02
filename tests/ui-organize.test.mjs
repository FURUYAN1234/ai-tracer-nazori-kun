import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildPublic } from '../scripts/build-public.mjs';
import { startLocalServer } from '../scripts/local-server.mjs';

const require = createRequire(import.meta.url);

function loadPlaywright() {
  const candidates = ['playwright'];
  if (process.env.LOCALAPPDATA) {
    candidates.push(join(process.env.LOCALAPPDATA, 'npm-cache', '_npx', '31e32ef8478fbf80', 'node_modules', 'playwright'));
  }
  for (const id of candidates) {
    try {
      return require(id);
    } catch { /* try next */ }
  }
  return null;
}

// Minimal PSD layer/folder label reader for browser-downloaded normal-trace PSD checks.
function readPsdLabels(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), '8BPS');
  let off = 26;
  off += 4 + buffer.readUInt32BE(off); // color mode
  off += 4 + buffer.readUInt32BE(off); // resources
  off += 4; // layerMaskLen
  off += 4; // layerInfoLen
  const count = Math.abs(buffer.readInt16BE(off));
  off += 2;
  const records = [];
  for (let i = 0; i < count; i++) {
    const chCount = buffer.readUInt16BE(off + 16);
    off += 18 + chCount * 6;
    assert.equal(buffer.toString('ascii', off, off + 4), '8BIM');
    const extraLen = buffer.readUInt32BE(off + 12);
    off += 16;
    const extraEnd = off + extraLen;
    off += 4 + buffer.readUInt32BE(off); // mask
    off += 4 + buffer.readUInt32BE(off); // blend
    const nlen = buffer[off];
    let label = buffer.toString('ascii', off + 1, off + 1 + nlen);
    off += Math.ceil((nlen + 1) / 4) * 4;
    let divider = 0;
    while (off + 12 <= extraEnd) {
      const sig = buffer.toString('ascii', off, off + 4);
      const key = buffer.toString('ascii', off + 4, off + 8);
      const len = buffer.readUInt32BE(off + 8);
      off += 12;
      if (sig === '8BIM' && key === 'luni') {
        const chars = buffer.readUInt32BE(off);
        let text = '';
        for (let c = 0; c < chars; c++) text += String.fromCharCode(buffer.readUInt16BE(off + 4 + c * 2));
        label = text;
      } else if (sig === '8BIM' && key === 'lsct') {
        divider = buffer.readUInt32BE(off);
      }
      off += len;
    }
    off = extraEnd;
    records.push({ label, divider });
  }
  return records;
}

test('browser UI regression: entry hints, normal-trace exports, panel undo/reopen, drag-during-split, faint residual PSD, English UI, spacing', async (t) => {
  const pw = loadPlaywright();
  if (!pw) {
    t.skip('Playwright is not installed in this environment');
    return;
  }
  let browser;
  try {
    browser = await pw.chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    try {
      browser = await pw.chromium.launch({ headless: true });
    } catch {
      t.skip('No headless Chromium/Edge browser available');
      return;
    }
  }

  const scratch = await mkdtemp(join(tmpdir(), 'nazori-ui-test-'));
  const dist = join(scratch, 'dist');
  await buildPublic(dist);
  const clipPyCandidate = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'NazoriKun', 'clip-runtime-3.13.17-2', 'python.exe')
    : '';
  const server = await startLocalServer({
    dist,
    workspace: scratch,
    clipPython: clipPyCandidate && existsSync(clipPyCandidate) ? clipPyCandidate : undefined,
    port: 0,
  });

  const pageErrors = [];
  const externalHosts = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
    const serverHost = new URL(server.url).host;
    await context.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.host !== serverHost) {
        externalHosts.push(u.host);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('dialog', dialog => dialog.accept());
    await page.addInitScript(() => {
      window.__workerCount = 0;
      const OrigWorker = window.Worker;
      window.Worker = class CountingWorker extends OrigWorker {
        constructor(...args) {
          window.__workerCount++;
          super(...args);
        }
      };
    });

    await page.goto(server.url);
    const L = s => page.locator(s);
    await L('.art-save:visible').first().waitFor({ state: 'visible' });

    // 1) PNG initial screen opened from untraced source (元絵) shows source-separation entry hint
    await L('.art-save:visible').first().click();
    await L('#export-type').waitFor({ state: 'visible' });
    const sourceEntry = await page.evaluate(() => ({
      type: document.getElementById('export-type').value,
      controlsHidden: document.getElementById('organize-controls').hidden,
      hintHidden: document.getElementById('organize-entry-hint').hidden,
      hintText: document.getElementById('organize-entry-hint').textContent,
    }));
    assert.equal(sourceEntry.type, 'png');
    assert.equal(sourceEntry.controlsHidden, true);
    assert.equal(sourceEntry.hintHidden, false);
    assert.match(sourceEntry.hintText, /元絵をレイヤー分解/);
    await L('#close-export').click();

    // 2) Trace bundled color sample -> open Palette A (normal trace) -> check PNG initial screen entry hint
    await L('#trace').click();
    await L('#replay-close').click();
    await L('#result-view').waitFor({ state: 'visible' });
    await L('.art-save:visible').last().click();
    const traceEntry = await page.evaluate(() => ({
      type: document.getElementById('export-type').value,
      controlsHidden: document.getElementById('organize-controls').hidden,
      hintHidden: document.getElementById('organize-entry-hint').hidden,
      hintText: document.getElementById('organize-entry-hint').textContent,
      helpText: document.getElementById('export-help').textContent,
    }));
    assert.equal(traceEntry.type, 'png');
    assert.equal(traceEntry.controlsHidden, true);
    assert.equal(traceEntry.hintHidden, false);
    assert.match(traceEntry.hintText, /保存形式.*PSD/);
    assert.ok(traceEntry.helpText.length > 0, 'PNG help text should not be empty on normal trace');

    // 3) Normal-trace raster PSD preview & real exported PSDs (materials, panels, legacy)
    await L('#export-type').selectOption('psd');
    await L('#export-organize').selectOption('materials');
    const matNormalPreview = await L('#organize-preview').innerText();
    assert.ok(!matNormalPreview.includes('元絵（非表示）'), 'Normal-trace raster PSD preview must not claim 元絵（非表示）');
    assert.match(matNormalPreview, /用紙/);

    const downloadToBuffer = async (name) => {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), L('#export').click()]);
      const outPath = join(scratch, name);
      await dl.saveAs(outPath);
      return readFile(outPath);
    };

    const matPsdLabels = readPsdLabels(await downloadToBuffer('normal-mat.psd'));
    assert.ok(!matPsdLabels.some(r => r.label === '元絵'), 'Normal-trace materials raster PSD must not contain 元絵');
    assert.ok(matPsdLabels.some(r => r.label === '線画' && r.divider > 0));
    assert.ok(matPsdLabels.some(r => r.label === '塗り（色別）' && r.divider > 0));

    // Legacy (no-folders) preview & export on normal-trace raster PSD
    await L('#export-organize').selectOption('legacy');
    const flatNormalText = await L('#organize-controls').innerText();
    assert.match(flatNormalText, /塗り（色別）/);
    assert.ok(!flatNormalText.includes('従来方式'));
    const flatPsdLabels = readPsdLabels(await downloadToBuffer('normal-flat.psd'));
    assert.ok(!flatPsdLabels.some(r => r.label === '元絵'));
    assert.ok(flatPsdLabels.some(r => r.label === '塗り（色別）' && r.divider > 0), 'Flat normal-trace raster PSD retains 塗り（色別） folder');

    // 4) Panel mode: undo across add, reorder, single delete, clear-all, Esc cancel, AND reopen persistence
    await L('#export-organize').selectOption('panels');
    assert.equal(await L('#export').isDisabled(), true);
    const drag = async (x1, y1, x2, y2, release = true) => {
      const overlay = L('#export-image .panel-overlay');
      await overlay.scrollIntoViewIfNeeded();
      const box = await overlay.boundingBox();
      await page.mouse.move(box.x + x1 * box.width, box.y + y1 * box.height);
      await page.mouse.down();
      await page.mouse.move(box.x + x2 * box.width, box.y + y2 * box.height, { steps: 5 });
      if (release) await page.mouse.up();
      return box;
    };
    const readCoords = () => page.evaluate(() => [...document.querySelectorAll('#panel-list li small')].map(s => s.textContent));

    await drag(0.55, 0.04, 0.95, 0.45, false);
    const dashed = L('.panel-overlay [stroke-dasharray]');
    assert.ok(await dashed.count() > 0);
    await page.keyboard.press('Escape');
    assert.equal(await dashed.count(), 0);
    await page.mouse.up();
    assert.deepEqual(await readCoords(), []);
    assert.ok(await L('#export-organize').isVisible());

    await drag(0.55, 0.04, 0.95, 0.45);
    await drag(0.05, 0.04, 0.45, 0.45);
    await drag(0.05, 0.55, 0.95, 0.95);
    const coords3 = await readCoords();
    assert.equal(coords3.length, 3);

    // Reorder -> undo
    await L('#panel-list li').nth(0).locator('button', { hasText: '↓' }).click();
    assert.deepEqual(await readCoords(), [coords3[1], coords3[0], coords3[2]]);
    await L('#panel-undo').click();
    assert.deepEqual(await readCoords(), coords3);

    // Delete first -> undo restores first (not pop tail)
    await L('#panel-list li').nth(0).locator('button', { hasText: '×' }).click();
    assert.deepEqual(await readCoords(), [coords3[1], coords3[2]]);
    await L('#panel-undo').click();
    assert.deepEqual(await readCoords(), coords3);

    // Clear all -> undo restores all 3
    await L('#panel-clear').click();
    assert.deepEqual(await readCoords(), []);
    assert.equal(await L('#panel-undo').isDisabled(), false);
    await L('#panel-undo').click();
    assert.deepEqual(await readCoords(), coords3);

    // Close & reopen Image Preview -> panelRegions AND #panel-undo history must persist
    await L('#close-export').click();
    await L('.art-save:visible').last().click();
    await L('#export-type').selectOption('psd');
    assert.equal(await L('#panel-list li').count(), 3);
    assert.equal(await L('#panel-undo').isDisabled(), false, '#panel-undo must remain enabled after reopening Image preview');
    await L('#panel-undo').click();
    assert.equal(await L('#panel-list li').count(), 2, '#panel-undo after reopen restores snapshot before 3rd drag');
    await drag(0.52, 0.05, 0.96, 0.95);
    await drag(0.04, 0.05, 0.48, 0.95);

    // 4b) Normal-trace panels raster PSD + variable-width SVG + 2-panel vector PSD (both margin-limit guidance & passing 2-panel export) + material vector PSD + line-art CLIP on bundled color courier (examples/color.png)
    await L('#close-export').click();
    await L('#image-screen').click();
    await L('.work-card').nth(3).locator('.work-edit').click();
    await L('#trace').click();
    await L('#replay-close').click();
    await L('#result-view').waitFor({ state: 'visible' });
    await L('.art-save:visible').last().click();
    await L('#export-type').selectOption('psd');
    await L('#export-organize').selectOption('panels');
    await drag(0.52, 0.05, 0.95, 0.95);
    await drag(0.05, 0.05, 0.48, 0.95);
    const panPsdLabels = readPsdLabels(await downloadToBuffer('normal-pan.psd'));
    assert.ok(!panPsdLabels.some(r => r.label === '元絵'), 'Normal-trace panels raster PSD must not contain 元絵');
    assert.ok(panPsdLabels.some(r => r.label === '01コマ目' && r.divider > 0));
    assert.ok(panPsdLabels.some(r => r.label === '02コマ目' && r.divider > 0));
    await L('#export-type').selectOption('layered-svg');
    const panSvgText = (await downloadToBuffer('normal-pan.svg')).toString('utf8');
    assert.match(panSvgText, /inkscape:label="01コマ目"/);
    assert.match(panSvgText, /inkscape:label="02コマ目"/);

    // Parent's exact 5%-outer-margin 2-panel condition on vector-psd:
    // #export-size-control is hidden (no Preview size option), so when 240 MiB cap triggers,
    // error guidance must NOT mention プレビュー寸法 / Preview size and must offer valid selectable alternatives.
    await L('#export-type').selectOption('vector-psd');
    assert.equal(await L('#export-size-control').isHidden(), true, 'Bundled sample has no Output size selector');
    if (clipPyCandidate && existsSync(clipPyCandidate)) {
      await L('#export').click();
      await page.waitForFunction(() => !document.getElementById('export').disabled && document.getElementById('export-status').textContent.includes('240 MiB'), null, { timeout: 60000 });
      const capJa = await L('#export-status').textContent();
      assert.ok(!capJa.includes('プレビュー寸法'), 'Must not suggest Preview size when unavailable: ' + capJa);
      assert.match(capJa, /素材別フォルダー/);
      assert.match(capJa, /フォルダー分けなし/);
      assert.match(capJa, /PSD（ラスターのペン線）/);
      assert.match(capJa, /余白を減らして/);
      // Live language switch to EN must translate capacity error without mentioning Preview size
      await L('#language').selectOption('en');
      const capEn = await L('#export-status').textContent();
      assert.ok(!/[ぁ-んァ-ヶ一-龥]/.test(capEn), 'English capacity error must not contain Japanese: ' + capEn);
      assert.ok(!/Preview size/i.test(capEn), 'English capacity error must not suggest Preview size when unavailable: ' + capEn);
      assert.match(capEn, /Material folders/);
      assert.match(capEn, /No folders/);
      assert.match(capEn, /PSD \(raster ink\)/);
      await L('#language').selectOption('ja');
    }

    // Valid alternative 1: widen 2 panels to outer edges (no 4-sided full-bleed margin in ページ共通) -> 2-panel vector PSD SUCCEEDS!
    await L('#panel-clear').click();
    await drag(0.52, 0.0, 1.0, 1.0);
    await drag(0.0, 0.0, 0.48, 1.0);
    const panVecPsdLabels = readPsdLabels(await downloadToBuffer('normal-pan-vec.psd'));
    assert.ok(panVecPsdLabels.some(r => r.label === '元絵'), 'Normal-trace 2-panel vector PSD includes hidden 元絵');
    assert.ok(panVecPsdLabels.some(r => r.label === '01コマ目' && r.divider > 0), '2-panel vector PSD has 01コマ目');
    assert.ok(panVecPsdLabels.some(r => r.label === '02コマ目' && r.divider > 0), '2-panel vector PSD has 02コマ目');

    // Valid alternative 2: Material folders vector PSD SUCCEEDS!
    await L('#export-organize').selectOption('materials');
    const matVecPsdLabels = readPsdLabels(await downloadToBuffer('normal-mat-vec.psd'));
    assert.ok(matVecPsdLabels.some(r => r.label === '元絵'), 'Normal-trace materials vector PSD includes hidden 元絵');
    assert.ok(matVecPsdLabels.some(r => r.label === '線画' && r.divider > 0));
    assert.ok(matVecPsdLabels.some(r => r.label === '塗り（色別）' && r.divider > 0));
    if (clipPyCandidate && existsSync(clipPyCandidate)) {
      for (const [status, hint] of [[429, 'Another export'], [503, 'start_nazori.bat'], [500, 'Stroke fitting failed']]) {
        await page.route('**/vector-ink', route => route.fulfill({status, body: ''}), {times: 1});
        await L('#export').click();
        await page.waitForFunction(() => !document.getElementById('export').disabled);
        const ja = await L('#export-status').innerText();
        assert.match(ja, /[ぁ-んァ-ヶ一-龥]/);
        assert.ok(!ja.includes(' / '));
        await L('#language').selectOption('en');
        const en = await L('#export-status').innerText();
        assert.ok(en.includes(hint), en);
        assert.doesNotMatch(en, /[ぁ-んァ-ヶ一-龥]/);
        await L('#language').selectOption('ja');
      }
    }
    await L('#close-export').click();

    // Line-art view -> organized CLIP export verifies hideColors folder visibility in real CLIP flow
    await L('[data-view="ink"]').click();
    await L('.art-save:visible').last().click();
    if (clipPyCandidate && existsSync(clipPyCandidate)) {
      let clipPayloadBuf = null;
      await page.route('**/clip-export', async route => {
        clipPayloadBuf = route.request().postDataBuffer();
        await route.continue();
      });
      await L('#export-type').selectOption('clip');
      await L('#export-organize').selectOption('materials');
      const clipBytes = await downloadToBuffer('line-art-mat.clip');
      assert.ok(clipBytes.length > 1024, 'Organized line-art CLIP must download non-empty .clip');
      assert.ok(clipPayloadBuf && clipPayloadBuf.length > 0);
      const { gunzipSync } = await import('node:zlib');
      const raw = gunzipSync(clipPayloadBuf);
      const desc = JSON.parse(raw.subarray(4, 4 + raw.readUInt32LE(0)).toString('utf8'));
      assert.equal(desc.hideColors, true);
      assert.ok(desc.layers.some(l => l.kind === 'fill' && l.hidden === false), 'Individual visible fills must stay hidden=false');
      await page.unroute('**/clip-export');
    }
    await L('#close-export').click();

    // Return to first sample (detailed-color) for separation analysis & drag-during-split checks
    await L('#image-screen').click();
    await L('.work-card').nth(0).locator('.work-edit').click();
    await L('.art-save:visible').last().click();
    await L('#export-type').selectOption('psd');
    await L('#export-organize').selectOption('panels');

    // 5) Rapid #separate toggle (single Worker, #export never stuck) + drag during split completion (no stuck dashed box)
    const workersBefore = await page.evaluate(() => window.__workerCount);
    await L('#separate').check();
    await L('#separate').uncheck();
    assert.equal(await L('#export').isDisabled(), false, '#export must not stay disabled after unchecking #separate');
    await L('#separate').check();
    const workersAfterToggle = await page.evaluate(() => window.__workerCount);
    assert.equal(workersAfterToggle - workersBefore, 1, 'Rapid #separate toggle must reuse single Worker');

    await L('#export-type').selectOption('psd');
    const dragBox = await drag(0.12, 0.12, 0.35, 0.35, false);
    await page.waitForFunction(() => document.getElementById('split-plane').options.length > 1, null, { timeout: 60000 });
    // Release outside overlay after setExportPreview replaced the SVG
    await page.mouse.move(dragBox.x - 40, dragBox.y + 20);
    await page.mouse.up();
    const dashedAfterRelease = await page.evaluate(() => document.querySelectorAll('.panel-overlay [stroke-dasharray]').length);
    assert.equal(dashedAfterRelease, 0, 'Dashed drag box must not stick after split preview replacement');
    await page.mouse.move(dragBox.x + 0.7 * dragBox.width, dragBox.y + 0.7 * dragBox.height);
    const dashedOnHover = await page.evaluate(() => document.querySelectorAll('.panel-overlay [stroke-dasharray]').length);
    assert.equal(dashedOnHover, 0, 'Hover without mouse button must not drag a stuck box');

    // 6) Real browser vector-ink.js faint residual PSD across flat, materials, and panels
    await page.addScriptTag({ url: new URL('vector-ink.js', server.url).href });
    const faintResult = await page.evaluate(async () => {
      const E = window.KomaEngine;
      const V = window.NazoriVector;
      const S = window.NazoriSeparation;
      const w = 120, h = 120;
      const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
      const image = { ...E.inspectRaster(rgba, w, h) };
      const residual = new Uint8Array(w * h);
      const box = (x0, y0, a) => { for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) residual[y * w + x] = a; };
      box(15, 15, 255);
      box(35, 35, 36);
      box(80, 80, 36);
      const px = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) px[4 * i + 3] = residual[i];
      const layers = [
        { name: 'Pen', label: 'ペン', left: 0, top: 0, width: w, height: h, pixels: px },
        { name: 'Paper', label: '用紙', left: 0, top: 0, width: w, height: h, pixels: new Uint8ClampedArray(w * h * 4).fill(255) },
      ];
      const fit = V.geometry(image, { residual, strokes: [] });
      const origRender = S.render;
      const out = {};
      try {
        for (const [name, org] of [
          ['flat', null],
          ['materials', { mode: 'materials' }],
          ['panels', { mode: 'panels', panels: [{ x: 4, y: 4, width: 52, height: 52 }, { x: 64, y: 64, width: 52, height: 52 }] }],
        ]) {
          let flat;
          S.render = (...args) => { flat = origRender(...args); return flat; };
          await V.exportInk(image, layers, 'vector-psd', false, true, null, fit, org);
          const at = (x, y) => flat[4 * (y * w + x)];
          out[name] = { core: at(18, 18), faintWithCore: at(38, 38), faintOnly: at(84, 84) };
        }
      } finally {
        S.render = origRender;
      }
      return out;
    });
    for (const mode of ['flat', 'materials', 'panels']) {
      assert.deepEqual(faintResult[mode], { core: 0, faintWithCore: 219, faintOnly: 219 },
        `Browser vector-ink PSD (${mode}) must preserve faint residual: ${JSON.stringify(faintResult)}`);
    }

    // 7) No 「左の画像上を」 anywhere in JA UI, English UI has zero Japanese leaks, and spacing holds at 1366 & 420
    const jaText = await L('#export-page').innerText();
    assert.ok(!jaText.includes('左の画像上を'), 'JA UI must not say 左の画像上を');

    await L('#language').selectOption('en');
    const hasJapanese = str => /[ぁ-んァ-ヶ一-龥]/.test(str);
    for (const mode of ['materials', 'panels', 'legacy']) {
      await L('#export-organize').selectOption(mode);
      const enText = await L('#organize-controls').innerText();
      assert.ok(!hasJapanese(enText), `English ${mode} controls leaked Japanese: ${enText}`);
      assert.ok(!enText.includes('Legacy'), `English ${mode} controls contain Legacy`);
    }
    await L('#separate').uncheck();
    await L('#export-type').selectOption('png');
    const enEntryHint = await L('#organize-entry-hint').innerText();
    assert.ok(enEntryHint.length > 0 && !hasJapanese(enEntryHint), 'English PNG entry hint must be translated');

    await L('#language').selectOption('ja');
    await L('#export-type').selectOption('psd');
    await L('#export-organize').selectOption('panels');
    for (const [w, h] of [[1366, 940], [420, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      const m = await page.evaluate(() => {
        const gapsOf = (sel) => {
          const rects = [...document.querySelectorAll(sel)].filter(e => e.offsetParent).map(e => e.getBoundingClientRect());
          const out = [];
          for (let i = 1; i < rects.length; i++) {
            const a = rects[i - 1], b = rects[i];
            out.push(Math.abs(b.top - a.top) < 12 ? b.left - a.right : b.top - a.bottom);
          }
          return out;
        };
        return {
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          toolbar: gapsOf('.toolbar button, .toolbar a, .toolbar select'),
          panelRowActions: gapsOf('.panel-row:first-child .panel-row-actions button'),
          panelActions: gapsOf('.panel-actions button'),
        };
      });
      assert.ok(m.overflowX <= 1, `${w}px overflowX=${m.overflowX}`);
      for (const d of m.toolbar) assert.ok(d >= 9.5, `${w}px toolbar gap=${d}`);
      for (const d of m.panelRowActions) assert.ok(d >= 7.5, `${w}px panel-row-actions gap=${d}`);
      for (const d of m.panelActions) assert.ok(d >= 9.5, `${w}px panel-actions gap=${d}`);
    }

    assert.deepEqual(externalHosts, [], 'No external requests allowed');
    assert.deepEqual(pageErrors, [], 'No runtime page errors allowed');
    await context.close();
  } finally {
    await browser.close();
    server.http.closeAllConnections();
    server.http.close();
    await rm(scratch, { recursive: true, force: true });
  }
});
