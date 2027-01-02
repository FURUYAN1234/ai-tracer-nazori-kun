import test from 'node:test';
import assert from 'node:assert/strict';
import E from '../engine.js';
import O from '../layer-organize.js';
import PSD from '../psd.js';
import S from '../layered-svg.js';
import D from '../separation.js';
import V from '../vector-ink.js';
import png from '../png.cjs';

// Decode PackBits or raw PSD channel stream for one layer plane.
function decodePsdChannel(buffer, offset, width, height) {
  const compression = buffer.readUInt16BE(offset);
  const out = new Uint8Array(width * height);
  if (!width || !height) return out;
  if (compression === 0) {
    out.set(buffer.subarray(offset + 2, offset + 2 + width * height));
    return out;
  }
  assert.equal(compression, 1, 'unsupported PSD channel compression: ' + compression);
  let src = offset + 2 + height * 2;
  for (let row = 0; row < height; row++) {
    const rowLen = buffer.readUInt16BE(offset + 2 + row * 2);
    const rowEnd = src + rowLen;
    let dst = row * width;
    while (src < rowEnd) {
      const header = buffer.readInt8(src++);
      if (header >= 0) {
        const n = header + 1;
        out.set(buffer.subarray(src, src + n), dst);
        src += n;
        dst += n;
      } else if (header !== -128) {
        const n = 1 - header;
        out.fill(buffer[src++], dst, dst + n);
        dst += n;
      }
    }
  }
  return out;
}

// Minimal binary PSD layer/folder reader that also decodes per-layer compatibility
// preview pixels and the merged trailing composite image.
function inspectPsd(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), '8BPS');
  const height = buffer.readUInt32BE(14);
  const width = buffer.readUInt32BE(18);
  let offset = 26;
  const colorModeLen = buffer.readUInt32BE(offset); offset += 4 + colorModeLen;
  const resourcesLen = buffer.readUInt32BE(offset); offset += 4 + resourcesLen;
  const layerMaskLen = buffer.readUInt32BE(offset); offset += 4;
  const layerMaskEnd = offset + layerMaskLen;
  const layerInfoLen = buffer.readUInt32BE(offset); offset += 4;
  assert.ok(layerMaskLen >= layerInfoLen);
  const count = Math.abs(buffer.readInt16BE(offset)); offset += 2;
  const records = [];
  for (let i = 0; i < count; i++) {
    const top = buffer.readInt32BE(offset);
    const left = buffer.readInt32BE(offset + 4);
    const bottom = buffer.readInt32BE(offset + 8);
    const right = buffer.readInt32BE(offset + 12);
    const channels = buffer.readUInt16BE(offset + 16);
    const channelMeta = [];
    for (let c = 0; c < channels; c++) {
      channelMeta.push({
        id: buffer.readInt16BE(offset + 18 + c * 6),
        size: buffer.readUInt32BE(offset + 20 + c * 6),
      });
    }
    offset += 18 + channels * 6;
    assert.equal(buffer.toString('ascii', offset, offset + 4), '8BIM');
    const opacity = buffer[offset + 8];
    const flags = buffer[offset + 10];
    const extraLen = buffer.readUInt32BE(offset + 12);
    offset += 16;
    const extraEnd = offset + extraLen;
    const maskLen = buffer.readUInt32BE(offset); offset += 4 + maskLen;
    const blendLen = buffer.readUInt32BE(offset); offset += 4 + blendLen;
    const nameLen = buffer[offset];
    const asciiName = buffer.toString('ascii', offset + 1, offset + 1 + nameLen);
    offset += Math.ceil((nameLen + 1) / 4) * 4;
    let label = asciiName;
    let divider = 0;
    let hasVmsk = false;
    let vmskFirstPoint = null;
    while (offset + 12 <= extraEnd) {
      const sig = buffer.toString('ascii', offset, offset + 4);
      const key = buffer.toString('ascii', offset + 4, offset + 8);
      const len = buffer.readUInt32BE(offset + 8);
      offset += 12;
      if (sig === '8BIM' && key === 'luni') {
        const chars = buffer.readUInt32BE(offset);
        let text = '';
        for (let c = 0; c < chars; c++) text += String.fromCharCode(buffer.readUInt16BE(offset + 4 + c * 2));
        label = text;
      } else if (sig === '8BIM' && key === 'lsct') {
        divider = buffer.readUInt32BE(offset);
      } else if (sig === '8BIM' && key === 'vmsk') {
        hasVmsk = true;
        if (len >= 86) {
          const yFixed = buffer.readInt32BE(offset + 60 + 26 + 2);
          const xFixed = buffer.readInt32BE(offset + 60 + 26 + 6);
          vmskFirstPoint = [xFixed / 0x1000000 * width, yFixed / 0x1000000 * height];
        }
      }
      offset += len;
    }
    offset = extraEnd;
    records.push({
      asciiName, label, top, left, bottom, right,
      width: right - left, height: bottom - top,
      opacity, hidden: Boolean(flags & 2), divider, hasVmsk, vmskFirstPoint, channelMeta,
    });
  }
  // Decode each layer's channel image data.
  for (const rec of records) {
    const planes = new Map();
    for (const ch of rec.channelMeta) {
      planes.set(ch.id, decodePsdChannel(buffer, offset, rec.width, rec.height));
      offset += ch.size;
    }
    const pixels = new Uint8ClampedArray(rec.width * rec.height * 4);
    const a = planes.get(-1), r = planes.get(0), g = planes.get(1), b = planes.get(2);
    for (let i = 0; i < rec.width * rec.height; i++) {
      pixels[4 * i] = r ? r[i] : 0;
      pixels[4 * i + 1] = g ? g[i] : 0;
      pixels[4 * i + 2] = b ? b[i] : 0;
      pixels[4 * i + 3] = a ? a[i] : 255;
    }
    rec.pixels = pixels;
  }
  // Decode merged trailing raw RGB composite image.
  const imgOffset = layerMaskEnd;
  assert.equal(buffer.readUInt16BE(imgOffset), 0, 'merged PSD preview should be raw RGB');
  const planeSize = width * height;
  const flatStart = imgOffset + 2;
  const flat = new Uint8ClampedArray(planeSize * 4);
  for (let i = 0; i < planeSize; i++) {
    flat[4 * i] = buffer[flatStart + i];
    flat[4 * i + 1] = buffer[flatStart + planeSize + i];
    flat[4 * i + 2] = buffer[flatStart + 2 * planeSize + i];
    flat[4 * i + 3] = 255;
  }
  // Build top-to-bottom nested tree from PSD's bottom-to-top record stream.
  const root = { label: '<root>', children: [] };
  const stack = [root];
  for (let i = records.length - 1; i >= 0; i--) {
    const rec = records[i];
    if (rec.divider === 1 || rec.divider === 2) {
      const folder = { label: rec.label, folder: true, hidden: rec.hidden, children: [] };
      stack.at(-1).children.push(folder);
      stack.push(folder);
    } else if (rec.divider === 3) {
      assert.ok(stack.length > 1, 'unbalanced PSD divider');
      stack.pop();
    } else {
      stack.at(-1).children.push(rec);
    }
  }
  assert.equal(stack.length, 1, 'unclosed PSD folder');
  return { width, height, records, tree: root.children, flat };
}

// Compute document-space bounding box of an SVG path d string + optional translate(tx ty).
function pathBounds(d, tx = 0, ty = 0) {
  const tokens = d.match(/[MLQCChvZz]|[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?/g) || [];
  let i = 0, cx = 0, cy = 0;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (x, y) => {
    minX = Math.min(minX, x + tx); maxX = Math.max(maxX, x + tx);
    minY = Math.min(minY, y + ty); maxY = Math.max(maxY, y + ty);
  };
  let cmd = '';
  while (i < tokens.length) {
    if (/^[A-Za-z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') continue;
    }
    if (cmd === 'M' || cmd === 'L') {
      cx = Number(tokens[i++]); cy = Number(tokens[i++]);
      add(cx, cy);
    } else if (cmd === 'h') {
      cx += Number(tokens[i++]);
      add(cx, cy);
    } else if (cmd === 'v') {
      cy += Number(tokens[i++]);
      add(cx, cy);
    } else if (cmd === 'Q') {
      const x1 = Number(tokens[i++]), y1 = Number(tokens[i++]);
      cx = Number(tokens[i++]); cy = Number(tokens[i++]);
      add(x1, y1); add(cx, cy);
    } else if (cmd === 'C') {
      const x1 = Number(tokens[i++]), y1 = Number(tokens[i++]);
      const x2 = Number(tokens[i++]), y2 = Number(tokens[i++]);
      cx = Number(tokens[i++]); cy = Number(tokens[i++]);
      add(x1, y1); add(x2, y2); add(cx, cy);
    } else {
      throw new Error('Unexpected SVG path command: ' + cmd);
    }
  }
  return { minX, minY, maxX, maxY };
}

// Extract the XML slice of a <g id="..."> element (matching nested <g> tags).
function extractSvgGroup(svg, id) {
  const start = svg.indexOf('id="' + id + '"');
  assert.ok(start >= 0, 'missing SVG group id="' + id + '"');
  const openTag = svg.lastIndexOf('<g', start);
  let pos = openTag, depth = 0;
  while (pos < svg.length) {
    const nextOpen = svg.indexOf('<g', pos);
    const nextClose = svg.indexOf('</g>', pos);
    assert.ok(nextClose >= 0, 'unclosed SVG <g> for ' + id);
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth++;
      pos = nextOpen + 2;
    } else {
      depth--;
      pos = nextClose + 4;
      if (depth === 0) return svg.slice(openTag, pos);
    }
  }
  throw new Error('unbalanced SVG group ' + id);
}

function parseSvgElements(fragment) {
  const out = [];
  for (const m of fragment.matchAll(/<(path|image)\b([^>]*?)\/>/g)) {
    const tag = m[1], attrs = m[2];
    const attr = name => attrs.match(new RegExp('(?:^|\\s)' + name.replace(':', '\\:') + '="([^"]*)"'))?.[1] ?? null;
    if (tag === 'image') {
      const x = Number(attr('x') || 0), y = Number(attr('y') || 0);
      const w = Number(attr('width') || 0), h = Number(attr('height') || 0);
      out.push({ tag, id: attr('id'), bounds: { minX: x, minY: y, maxX: x + w, maxY: y + h } });
    } else {
      const tr = attr('transform')?.match(/translate\(([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\)/);
      const tx = tr ? Number(tr[1]) : 0, ty = tr ? Number(tr[2]) : 0;
      const d = attr('d');
      const origD = attr('inkscape:original-d');
      out.push({
        tag, id: attr('id'), fill: attr('fill'), tx, ty,
        bounds: d ? pathBounds(d, tx, ty) : null,
        centerBounds: origD ? pathBounds(origD, tx, ty) : null,
      });
    }
  }
  return out;
}

function makeMangaPage() {
  const width = 120, height = 120;
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  const paintPx = (x, y, r, g, b) => rgba.set([r, g, b, 255], (y * width + x) * 4);
  // Panel 1 (top-left: 8..56, 8..56): red fill + dark ink stroke + shadow
  for (let y = 12; y < 52; y++) for (let x = 12; x < 52; x++) {
    paintPx(x, y, x < 34 ? 215 : 150, x < 34 ? 95 : 55, x < 34 ? 90 : 50);
  }
  for (let x = 14; x < 50; x++) {
    paintPx(x, 22, 0, 0, 0);
    paintPx(x, 23, 0, 0, 0);
  }
  // Panel 2 (bottom-right: 64..112, 64..112): blue fill + screen dots + ink stroke
  for (let y = 68; y < 108; y++) for (let x = 68; x < 108; x++) {
    paintPx(x, y, 85, 145, 210);
  }
  for (let y = 72; y < 104; y += 5) for (let x = 72; x < 104; x += 5) {
    paintPx(x, y, 0, 0, 0);
  }
  for (let y = 70; y < 106; y++) {
    paintPx(90, y, 0, 0, 0);
    paintPx(91, y, 0, 0, 0);
  }
  // Margin / gutter stroke at (4..116, 60): crosses margin (id 0)
  for (let x = 4; x < 116; x++) paintPx(x, 60, 0, 0, 0);
  return E.inspectRaster(rgba, width, height);
}

test('vector PSD keeps pale ink when a panel edge separates it from the dark stroke', () => {
  const width = 120, height = 120;
  for (const paleRows of [1, 52]) {
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    for (let y = 76 - paleRows; y < 82; y++) for (let x = 16; x < 104; x++) {
      const v = y < 76 ? 211 : 0;
      rgba.set([v, v, v, 255], (y * width + x) * 4);
    }
    const image = E.inspectRaster(rgba, width, height);
    const layout = E.segment(image, 180), colors = new Map();
    const base = E.makeLayers(image, layout, colors, []);
    const flat = E.paint(image, layout, colors, {}), contours = E.vectorContours(image, 192);
    for (const top of [75, 76, 77]) {
      const org = {mode:'panels',panels:[{x:0,y:top,width,height:height-top}]};
      const result = E.makeVectorPsd(image, base, flat, contours, org, image, 192);
      const file = inspectPsd(Buffer.concat(PSD(image, result.stack, flat, result.activeLayer)));
      const rendered = D.render(width, height, file.records.slice().reverse());
      assert.equal(rendered[4 * (75 * width + 42)], 211, 'orphan ink must not turn white');
      assert.equal(rendered.reduce((n,v,i) => n + (v !== file.flat[i]), 0), 0);
      if (top === 76 && paleRows === 1) {
        for (const threshold of [180, 212, 230]) {
          const separated = D.prepare(E, image, threshold);
          const psd = inspectPsd(Buffer.concat(D.psd(E, PSD, image, separated, true, org)));
          const merged = D.render(width, height, psd.records.slice().reverse());
          assert.equal(merged[4 * (75 * width + 42)], 211, 'separated edge at threshold ' + threshold);
          assert.deepEqual(merged, psd.flat);
        }
      }
    }
  }
});

test('panel map enforces single pixel ownership, inset precedence, scaling, and crossing stroke detection', () => {
  const panels = [
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 35, y: 35, width: 30, height: 30 }, // Inset panel inside panel 1
  ];
  const pm = O.buildPanelMap(panels, 120, 120);
  assert.equal(pm.map[10 * 120 + 10], 1);
  assert.equal(pm.map[45 * 120 + 45], 2);
  assert.equal(pm.map[110 * 120 + 110], 0);
  assert.equal(pm.hasCommon, true);

  // Stroke fully inside panel 1
  assert.equal(O.strokeOwner(pm, [{ x: 10, y: 10 }, { x: 90, y: 10 }]), 1);
  // Stroke fully inside inset panel 2
  assert.equal(O.strokeOwner(pm, [{ x: 40, y: 40 }, { x: 55, y: 55 }]), 2);
  // Stroke with endpoints in panel 1 that crosses through inset panel 2 -> ページ共通 (0)
  assert.equal(O.strokeOwner(pm, [{ x: 10, y: 50 }, { x: 90, y: 50 }]), 0);
  // Stroke crossing panel 1 into margin -> ページ共通 (0)
  assert.equal(O.strokeOwner(pm, [{ x: 50, y: 50 }, { x: 115, y: 50 }]), 0);

  // Completely occluded panel throws
  assert.throws(() => O.buildPanelMap([
    { x: 10, y: 10, width: 20, height: 20 },
    { x: 10, y: 10, width: 20, height: 20 },
  ], 100, 100), /空になるコマ/);

  // Oversized panel count throws
  const tooMany = Array.from({ length: O.MAX_PANELS + 1 }, (_, i) => ({ x: i * 5, y: 0, width: 4, height: 4 }));
  assert.throws(() => O.buildPanelMap(tooMany, 200, 200), /1〜12個/);

  // Scaling from preview to original size keeps bounds valid
  const scaled = O.scalePanels([{ x: 10, y: 20, width: 30, height: 40 }], 100, 200, 400, 800);
  assert.deepEqual(scaled, [{ x: 40, y: 80, width: 120, height: 160 }]);
});

test('raster and vector PSD organize by materials and panels while keeping visual identity and valid vmsk coordinates', async () => {
  const image = makeMangaPage();
  const panels = [
    { x: 8, y: 8, width: 48, height: 48 },
    { x: 64, y: 64, width: 48, height: 48 },
    { x: 64, y: 8, width: 48, height: 48 }, // Empty white panel
  ];
  const sep = D.prepare(E, image, 180);

  // 1) Separation PSD: materials mode
  const matBytes = Buffer.concat(D.psd(E, PSD, image, sep, true, { mode: 'materials' }));
  const matPsd = inspectPsd(matBytes);
  assert.deepEqual(matPsd.tree.map(n => n.label), ['線画', 'ベタ・トーン', '塗り・影', 'ガイド', '元絵', '用紙']);
  assert.equal(matPsd.tree[0].children[0].label, '主線');
  assert.equal(matPsd.tree[0].children[0].hasVmsk, true);
  assert.equal(matPsd.tree[3].children[0].hidden, true); // 影の境界線 hidden
  assert.equal(matPsd.tree[4].hidden, true); // 元絵 hidden

  // 2) Separation PSD: panels + materials mode (including empty panel 03)
  const panBytes = Buffer.concat(D.psd(E, PSD, image, sep, true, { mode: 'panels', panels }));
  const panPsd = inspectPsd(panBytes);
  assert.deepEqual(panPsd.tree.map(n => n.label), ['ページ共通', '01コマ目', '02コマ目', '03コマ目', '元絵', '用紙']);
  const p1 = panPsd.tree.find(n => n.label === '01コマ目');
  const p2 = panPsd.tree.find(n => n.label === '02コマ目');
  const p3 = panPsd.tree.find(n => n.label === '03コマ目');
  assert.ok(p1.children.some(c => c.label === '線画'));
  assert.ok(p1.children.some(c => c.label === '塗り・影'));
  assert.ok(p2.children.some(c => c.label === '線画'));
  assert.ok(p2.children.some(c => c.label === '塗り・影'));
  // Empty panel 03 still has an editable child inside 線画
  assert.deepEqual(p3.children.map(c => c.label), ['線画']);
  assert.equal(p3.children[0].children.length, 1);

  // Verify panel 2 vector mask stays in document coordinates (>= 64px) even though layer pixel bounds are cropped!
  const p2Ink = p2.children.find(c => c.label === '線画').children[0];
  assert.equal(p2Ink.hasVmsk, true);
  assert.ok(p2Ink.left >= 64 && p2Ink.top >= 64, 'cropped raster bounds inside panel 2');
  assert.ok(p2Ink.vmskFirstPoint[0] >= 64 && p2Ink.vmskFirstPoint[1] >= 64, 'vmsk uses document coordinates');

  // 3) Normal trace PSD (raster + vector): materials and panels preserve exact pixel composite
  const layout = E.segment(image, 180);
  const roles = image.palette.map(E.swatchHex).filter(hex => hex !== '#ffffff').map((hex, i) => ({ id: 'c' + i, name: '色 ' + hex, hex }));
  const sourceRoles = image.palette.map(E.swatchHex).map(hex => roles.find(r => r.hex === hex)?.id ?? null);
  const assignments = E.resolveColors(layout, [], sourceRoles);
  const base = E.makeLayers(image, layout, assignments, roles);
  const flat = E.paint(image, layout, assignments, Object.fromEntries(roles.map(r => [r.id, r.hex])));

  const legacyStack = E.rasterPsdLayers(base, false);
  const matStack = E.rasterPsdLayers(base, false, { mode: 'materials' });
  const panStack = E.rasterPsdLayers(base, false, { mode: 'panels', panels });
  assert.deepEqual(D.render(image.width, image.height, matStack), D.render(image.width, image.height, legacyStack));
  assert.deepEqual(D.render(image.width, image.height, panStack), D.render(image.width, image.height, legacyStack));

  // Verify hidden colors in ink mode stay hidden inside each panel's 塗り（色別） folder
  const panInkStack = E.rasterPsdLayers(base, true, { mode: 'panels', panels });
  const panInkPsd = inspectPsd(Buffer.concat(PSD(image, panInkStack, flat)));
  const p1Colors = panInkPsd.tree.find(n => n.label === '01コマ目').children.find(c => c.label === '塗り（色別）');
  assert.equal(p1Colors.hidden, true);
  assert.deepEqual(D.render(image.width, image.height, panInkStack), D.render(image.width, image.height, E.rasterPsdLayers(base, true)));

  // 4) Precision vector-ink.js PSD in panels mode keeps crossing stroke unbroken in ページ共通
  const fit = V.geometry(image, {
    residual: new Uint8Array(image.width * image.height),
    strokes: [
      [4, [[16, 22, 1.0], [46, 22, 1.0]]],   // panel 1
      [4, [[90, 72, 1.0], [90, 102, 1.0]]],  // panel 2
      [2, [[20, 40, 0.8], [90, 90, 0.8]]],   // crosses panel 1 -> margin -> panel 2 => ページ共通
    ],
  });
  const precPsdBlob = await V.exportInk(image, base, 'vector-psd', false, true, null, fit, { mode: 'panels', panels });
  const precPsd = inspectPsd(Buffer.from(await precPsdBlob.arrayBuffer()));
  assert.deepEqual(precPsd.tree.map(n => n.label), ['ページ共通', '01コマ目', '02コマ目', '03コマ目', '元絵', '用紙']);
  const commonLine = precPsd.tree[0].children.find(c => c.label === '線画').children[0];
  assert.equal(commonLine.label, '線（ベクター） 50%');
  assert.equal(commonLine.hasVmsk, true);
});

test('layered SVG organizes by materials and panels with unique IDs and preserved powerstrokes', async () => {
  const image = makeMangaPage();
  const panels = [
    { x: 8, y: 8, width: 48, height: 48 },
    { x: 64, y: 64, width: 48, height: 48 },
  ];
  const sourcePng = 'data:image/png;base64,' + png.encode(image.width, image.height, image.rgba).toString('base64');
  const toPng = async (w, h, pixels) => 'data:image/png;base64,' + png.encode(w, h, pixels).toString('base64');

  // 1) Normal trace layered SVG in materials and panels modes
  const layout = E.segment(image, 180);
  const roles = image.palette.map(E.swatchHex).filter(hex => hex !== '#ffffff').map((hex, i) => ({ id: 'c' + i, name: '色 ' + hex, hex }));
  const sourceRoles = image.palette.map(E.swatchHex).map(hex => roles.find(r => r.hex === hex)?.id ?? null);
  const layers = E.makeLayers(image, layout, E.resolveColors(layout, [], sourceRoles), roles);

  const matSvg = S.makeLayeredSvg(E, image, 180, layers, sourcePng, true, Infinity, null, { mode: 'materials' });
  assert.match(matSvg, /inkscape:label="塗り（色別）"/);
  assert.match(matSvg, /inkscape:label="線画"/);
  assert.match(matSvg, /id="source"[^>]+display:none/);

  const panSvg = S.makeLayeredSvg(E, image, 180, layers, sourcePng, true, Infinity, null, { mode: 'panels', panels });
  assert.match(panSvg, /id="panel-1"[^>]+inkscape:label="01コマ目"/);
  assert.match(panSvg, /id="panel-2"[^>]+inkscape:label="02コマ目"/);
  assert.match(panSvg, /id="panel-0"[^>]+inkscape:label="ページ共通"/);
  // ページ共通 must appear after 01コマ目/02コマ目 in SVG DOM so it paints on top
  assert.ok(panSvg.indexOf('id="panel-2"') < panSvg.indexOf('id="panel-1"'));
  assert.ok(panSvg.indexOf('id="panel-1"') < panSvg.indexOf('id="panel-0"'));
  // Every element id in the SVG must be strictly unique
  const ids = [...panSvg.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate SVG ids: ' + ids.join(','));

  // 2) Separation SVG in materials and panels modes
  const sep = D.prepare(E, image, 180);
  const sepMatSvg = await D.svg(E, S, image, sep, toPng, true, null, { mode: 'materials' });
  assert.match(sepMatSvg, /inkscape:label="線画"/);
  assert.match(sepMatSvg, /inkscape:label="ベタ・トーン"/);
  assert.match(sepMatSvg, /inkscape:label="塗り・影"/);
  assert.match(sepMatSvg, /inkscape:label="ガイド"/);

  const sepPanSvg = await D.svg(E, S, image, sep, toPng, true, null, { mode: 'panels', panels });
  assert.match(sepPanSvg, /id="panel-1"[^>]+inkscape:label="01コマ目"/);
  assert.match(sepPanSvg, /id="panel-0"[^>]+inkscape:label="ページ共通"/);
  const sepIds = [...sepPanSvg.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(sepIds).size, sepIds.length);

  // 3) Precision vector-ink.js layered SVG in panels mode preserves powerstroke path-effects across panels
  const fit = V.geometry(image, {
    residual: new Uint8Array(image.width * image.height),
    strokes: [
      [4, [[16, 22, 1.0], [32, 22, 1.5], [46, 22, 1.0]]],
      [4, [[90, 72, 1.0], [90, 88, 1.4], [90, 102, 1.0]]],
      [2, [[10, 60, 0.7], [60, 60, 1.1], [110, 60, 0.7]]],
    ],
  });
  const precSvgBlob = await V.exportInk(image, layers, 'layered-svg', false, true, { sourcePng }, fit, { mode: 'panels', panels });
  const precSvg = await precSvgBlob.text();
  assert.match(precSvg, /id="p1-width-1" effect="powerstroke"/);
  assert.match(precSvg, /id="p2-width-1" effect="powerstroke"/);
  assert.match(precSvg, /id="p0-width-1" effect="powerstroke"/);
  const precIds = [...precSvg.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(precIds).size, precIds.length);
});

test('CLIP payload carries optional organization metadata and rejects invalid panel plans early', async () => {
  const image = { width: 40, height: 40, rgba: new Uint8ClampedArray(40 * 40 * 4).fill(255) };
  const layers = [
    { label: 'ペン', left: 0, top: 0, width: 40, height: 40, pixels: new Uint8ClampedArray(40 * 40 * 4) },
    { label: '用紙', left: 0, top: 0, width: 40, height: 40, pixels: new Uint8ClampedArray(40 * 40 * 4).fill(255) },
  ];
  const panels = [{ x: 2, y: 2, width: 16, height: 16 }, { x: 22, y: 22, width: 16, height: 16 }];
  const payload = await E.clipPayload(image, layers, false, { mode: 'panels', panels });
  const data = await new Response(payload.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const size = new DataView(data).getUint32(0, true);
  const descriptor = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)));
  assert.deepEqual(descriptor.organization, { mode: 'panels', panels });

  // Legacy mode omits organization field for backward compatibility
  const legacyPayload = await E.clipPayload(image, layers, false, { mode: 'legacy' });
  const legacyData = await new Response(legacyPayload.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const legacyDesc = JSON.parse(new TextDecoder().decode(new Uint8Array(legacyData, 4, new DataView(legacyData).getUint32(0, true))));
  assert.equal(legacyDesc.organization, undefined);

  // Occluded panel fails before encoding
  await assert.rejects(E.clipPayload(image, layers, false, {
    mode: 'panels', panels: [{ x: 0, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 10, height: 10 }],
  }), /空になるコマ/);

  // Oversized projected layer count fails early before gzipping/uploading
  const manyPanels = Array.from({ length: 12 }, (_, i) => ({ x: i * 3, y: 0, width: 3, height: 40 }));
  const fullFill = new Uint8ClampedArray(40 * 40 * 4);
  for (let i = 0; i < 40 * 40; i++) fullFill.set([200, 100, 100, 255], i * 4);
  const manyColorLayers = [
    layers[0],
    ...Array.from({ length: 35 }, (_, i) => ({
      name: 'Color ' + (i + 1), label: '色 ' + (i + 1), hex: '#c86464',
      left: 0, top: 0, width: 40, height: 40, pixels: fullFill,
    })),
    layers[1],
  ];
  await assert.rejects(E.clipPayload(image, manyColorLayers, false, { mode: 'panels', panels: manyPanels }), /上限（400）/);
});

test('strokeOwner includes stroke width and AA margin so boundary strokes never get occluded by upper panels', async () => {
  const w = 120, h = 120;
  // Adjacent left/right panels with RIGHT as Panel 01 (painted ABOVE Panel 02) and blue margin outside.
  const panels = [
    { x: 60, y: 10, width: 50, height: 100 }, // 01 = RIGHT (top)
    { x: 10, y: 10, width: 50, height: 100 }, // 02 = LEFT (below)
  ];
  const pm = O.buildPanelMap(panels, w, h);

  // Thick stroke whose centerline lies in Panel 02 (x=58.5) but radius=3 spills into Panel 01 (x>=60) -> ページ共通 (0)
  assert.equal(O.strokeOwner(pm, [{ x: 58.5, y: 20, r: 3.0 }, { x: 58.5, y: 100, r: 3.0 }]), 0);
  // Thin stroke within AA margin of boundary (x=59.2, r=0.5, boundary=60) -> ページ共通 (0)
  assert.equal(O.strokeOwner(pm, [{ x: 59.2, y: 20, r: 0.5 }, { x: 59.2, y: 100, r: 0.5 }]), 0);
  // Stroke whose edge spills into top margin (y=11.5, r=2.5, margin y<10) -> ページ共通 (0)
  assert.equal(O.strokeOwner(pm, [{ x: 20, y: 11.5, r: 2.5 }, { x: 50, y: 11.5, r: 2.5 }]), 0);
  // Stroke safely inside Panel 02 -> stays 2
  assert.equal(O.strokeOwner(pm, [{ x: 30, y: 25, r: 2.0 }, { x: 30, y: 95, r: 2.0 }]), 2);

  // Narrow 2px inset panel between distant endpoints is never skipped
  const narrowPm = O.buildPanelMap([
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 50, y: 40, width: 2, height: 20 },
  ], 100, 100);
  assert.equal(O.strokeOwner(narrowPm, [{ x: 10, y: 50, r: 0.5 }, { x: 90, y: 50, r: 0.5 }]), 0);
  // Diagonal stroke whose bbox overlaps an inset corner without touching the inset stays in panel 1
  const cornerPm = O.buildPanelMap([
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 65, y: 10, width: 25, height: 25 },
  ], 100, 100);
  assert.equal(O.strokeOwner(cornerPm, [{ x: 10, y: 10, r: 1.0 }, { x: 90, y: 90, r: 1.0 }]), 1);

  // Full end-to-end check: blue margin + full blue fill + thick boundary stroke -> zero occluded pixels in PSD & SVG
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([90, 160, 230, 255], i * 4);
  for (let y = 15; y < 105; y++) for (let x = 56; x <= 61; x++) rgba.set([0, 0, 0, 255], (y * w + x) * 4);
  const synImg = E.inspectRaster(rgba, w, h);
  const solidBlue = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) solidBlue.set([90, 160, 230, 255], i * 4);
  const baseLayers = [
    { name: 'Pen', label: 'ペン', left: 0, top: 0, width: w, height: h, pixels: new Uint8ClampedArray(w * h * 4) },
    { name: 'Color 1', label: '青', hex: '#5aa0e6', left: 0, top: 0, width: w, height: h, pixels: solidBlue },
    { name: 'Paper', label: '用紙', left: 0, top: 0, width: w, height: h, pixels: new Uint8ClampedArray(w * h * 4).fill(255) },
  ];
  const fit = V.geometry(synImg, {
    residual: new Uint8Array(w * h),
    strokes: [
      [4, [[58.5, 20, 3.0], [58.5, 100, 3.0]]],
      [4, [[20, 11.5, 2.5], [50, 11.5, 2.5]]],
      [4, [[30, 30, 1.5], [30, 90, 1.5]]],
    ],
  });

  // 1) Precision vector-psd: binary flat preview AND re-rendered decoded binary layers match legacy exactly
  const legPsd = inspectPsd(Buffer.from(await (await V.exportInk(synImg, baseLayers, 'vector-psd', false, true, null, fit, null)).arrayBuffer()));
  const panPsd = inspectPsd(Buffer.from(await (await V.exportInk(synImg, baseLayers, 'vector-psd', false, true, null, fit, { mode: 'panels', panels })).arrayBuffer()));
  assert.deepEqual(panPsd.flat, legPsd.flat, 'boundary strokes must not be hidden behind Panel 01 fill in PSD preview');
  // Re-composite directly from decoded binary PSD layer records (verifying every compatibility pixel plane)
  const legRecomp = D.render(w, h, legPsd.records.slice().reverse());
  const panRecomp = D.render(w, h, panPsd.records.slice().reverse());
  assert.deepEqual(panRecomp, legRecomp, 're-composited binary PSD layers must match legacy');
  // Both boundary strokes must be in ページ共通, while the interior stroke stays in 02コマ目
  assert.ok(panPsd.tree[0].label === 'ページ共通' && panPsd.tree[0].children.some(c => c.label === '線画'));
  assert.ok(panPsd.tree.find(n => n.label === '02コマ目').children.some(c => c.label === '線画'));

  // 2) Precision layered-svg: both boundary strokes live in panel-0 (painted last / on top) with exact coordinates
  const sourcePng = 'data:image/png;base64,' + png.encode(w, h, rgba).toString('base64');
  const panSvg = await (await V.exportInk(synImg, baseLayers, 'layered-svg', false, true, { sourcePng }, fit, { mode: 'panels', panels })).text();
  const commonPaths = parseSvgElements(extractSvgGroup(panSvg, 'panel-0-lines'));
  assert.equal(commonPaths.length, 2, 'both boundary-touching strokes belong in panel-0 (ページ共通)');
  assert.ok(commonPaths.some(el => el.bounds.minX <= 56 && el.bounds.maxX >= 61), 'vertical boundary stroke keeps exact x coords');
  assert.ok(commonPaths.some(el => el.bounds.minY <= 10 && el.bounds.maxY >= 13), 'top margin stroke keeps exact y coords');
  const p2Paths = parseSvgElements(extractSvgGroup(panSvg, 'panel-2-lines'));
  assert.equal(p2Paths.length, 1, 'interior stroke stays in 02コマ目');
  assert.ok(p2Paths[0].bounds.minX >= 27 && p2Paths[0].bounds.maxX <= 33);
});

test('variable-width SVG, separation SVG, and line-extraction PSD keep exact line/fill coordinates and preview pixels', async () => {
  const image = makeMangaPage();
  const panels = [
    { x: 8, y: 8, width: 48, height: 48 },
    { x: 64, y: 64, width: 48, height: 48 }, // Offset at (64, 64) to catch missing or doubled transforms
  ];
  const sourcePng = 'data:image/png;base64,' + png.encode(image.width, image.height, image.rgba).toString('base64');
  const toPng = async (w, h, pixels) => 'data:image/png;base64,' + png.encode(w, h, pixels).toString('base64');

  // 1) Normal variable-width layered SVG: check Panel 2 line & fill document-space bounds
  const layout = E.segment(image, 180);
  const roles = image.palette.map(E.swatchHex).filter(hex => hex !== '#ffffff').map((hex, i) => ({ id: 'c' + i, name: '色 ' + hex, hex }));
  const sourceRoles = image.palette.map(E.swatchHex).map(hex => roles.find(r => r.hex === hex)?.id ?? null);
  const layers = E.makeLayers(image, layout, E.resolveColors(layout, [], sourceRoles), roles);
  const panSvg = S.makeLayeredSvg(E, image, 180, layers, sourcePng, true, Infinity, null, { mode: 'panels', panels });

  const p2LineEls = parseSvgElements(extractSvgGroup(panSvg, 'panel-2-lines'));
  assert.ok(p2LineEls.length >= 1, 'panel 2 must have vector line path(s)');
  const p2Powerstroke = p2LineEls.find(el => el.centerBounds);
  assert.ok(p2Powerstroke, 'panel 2 must have a fitted variable-width powerstroke');
  assert.ok(p2Powerstroke.bounds.minX >= 88 && p2Powerstroke.bounds.maxX <= 94, 'powerstroke outline x aligned at ~90..92, got ' + JSON.stringify(p2Powerstroke.bounds));
  assert.ok(p2Powerstroke.bounds.minY >= 68 && p2Powerstroke.bounds.maxY <= 108, 'powerstroke outline y aligned at ~70..106, got ' + JSON.stringify(p2Powerstroke.bounds));
  assert.ok(p2Powerstroke.centerBounds.minX >= 88 && p2Powerstroke.centerBounds.maxX <= 94, 'powerstroke original-d x aligned');
  assert.ok(p2Powerstroke.centerBounds.minY >= 68 && p2Powerstroke.centerBounds.maxY <= 108, 'powerstroke original-d y aligned');
  for (const el of p2LineEls) {
    assert.ok(el.bounds.minX >= 64 && el.bounds.maxX <= 112, 'panel 2 line x inside panel 2, got ' + JSON.stringify(el.bounds));
    assert.ok(el.bounds.minY >= 64 && el.bounds.maxY <= 112, 'panel 2 line y inside panel 2, got ' + JSON.stringify(el.bounds));
  }
  const p2FillEls = parseSvgElements(extractSvgGroup(panSvg, 'panel-2-fills'));
  assert.ok(p2FillEls.length >= 1, 'panel 2 must have fill path(s)');
  for (const el of p2FillEls) {
    assert.ok(el.bounds.minX >= 64 && el.bounds.minX <= 72, 'panel 2 fill minX aligned at ~68, got ' + JSON.stringify(el.bounds));
    assert.ok(el.bounds.maxX >= 104 && el.bounds.maxX <= 112, 'panel 2 fill maxX aligned at ~108, got ' + JSON.stringify(el.bounds));
    assert.ok(el.bounds.minY >= 64 && el.bounds.minY <= 72, 'panel 2 fill minY aligned at ~68, got ' + JSON.stringify(el.bounds));
    assert.ok(el.bounds.maxY >= 104 && el.bounds.maxY <= 112, 'panel 2 fill maxY aligned at ~108, got ' + JSON.stringify(el.bounds));
  }

  // 2) Separation SVG (both outline variable=false AND variable-width variable=true): check Panel 2 line & fill bounds
  const sep = D.prepare(E, image, 180);
  for (const variable of [false, true]) {
    const sepPanSvg = await D.svg(E, S, image, sep, toPng, variable, null, { mode: 'panels', panels });
    const sepP2Lines = parseSvgElements(extractSvgGroup(sepPanSvg, 'panel-2-mat-lines'));
    assert.ok(sepP2Lines.length >= 1, 'separation panel 2 lines (variable=' + variable + ')');
    for (const el of sepP2Lines) {
      assert.ok(el.bounds.minX >= 64 && el.bounds.maxX <= 112, 'sep line x inside panel 2: ' + JSON.stringify(el.bounds));
      assert.ok(el.bounds.minY >= 64 && el.bounds.maxY <= 112, 'sep line y inside panel 2: ' + JSON.stringify(el.bounds));
    }
    const sepP2Fills = parseSvgElements(extractSvgGroup(sepPanSvg, 'panel-2-mat-fills'));
    assert.ok(sepP2Fills.length >= 1, 'separation panel 2 fills (variable=' + variable + ')');
    for (const el of sepP2Fills) {
      assert.ok(el.bounds.minX >= 64 && el.bounds.minX <= 72, 'sep fill minX aligned: ' + JSON.stringify(el.bounds));
      assert.ok(el.bounds.maxX >= 104 && el.bounds.maxX <= 112, 'sep fill maxX aligned: ' + JSON.stringify(el.bounds));
      assert.ok(el.bounds.minY >= 64 && el.bounds.minY <= 72, 'sep fill minY aligned: ' + JSON.stringify(el.bounds));
      assert.ok(el.bounds.maxY >= 104 && el.bounds.maxY <= 112, 'sep fill maxY aligned: ' + JSON.stringify(el.bounds));
    }
  }

  // 3) Line-extraction PSD preview checks: decoded layer pixels + merged flat preview + residual AA fringe
  const residual = new Uint8Array(image.width * image.height);
  // Residual block in panel 2 (76..82, 76..82) WITH anti-aliased 1px shoulder (alpha=44) at y=75!
  for (let y = 76; y < 82; y++) for (let x = 76; x < 82; x++) residual[y * image.width + x] = 255;
  for (let x = 76; x < 82; x++) residual[75 * image.width + x] = 44;
  const fit = V.geometry(image, {
    residual,
    strokes: [
      [4, [[16, 22, 1.0], [46, 22, 1.0]]],
      [4, [[90, 72, 1.2], [90, 102, 1.2]]],
      [2, [[10, 60, 0.8], [110, 60, 0.8]]],
    ],
  });
  const legVecPsd = inspectPsd(Buffer.from(await (await V.exportInk(image, layers, 'vector-psd', false, true, null, fit, null)).arrayBuffer()));
  const panVecPsd = inspectPsd(Buffer.from(await (await V.exportInk(image, layers, 'vector-psd', false, true, null, fit, { mode: 'panels', panels })).arrayBuffer()));
  assert.deepEqual(panVecPsd.flat, legVecPsd.flat, 'line-extraction PSD merged flat preview must match legacy');
  assert.deepEqual(
    D.render(image.width, image.height, panVecPsd.records.slice().reverse()),
    D.render(image.width, image.height, legVecPsd.records.slice().reverse()),
    'line-extraction PSD decoded layer pixels must re-composite identically to legacy',
  );
  // Verify panel 2 residual compatibility preview preserves the y=75 AA fringe (alpha=44)
  const p2LineFolder = panVecPsd.tree.find(n => n.label === '02コマ目').children.find(c => c.label === '線画');
  const p2Res = p2LineFolder.children.find(c => c.label === '残りの輪郭（ベクター）');
  assert.ok(p2Res, 'panel 2 residual vector layer must exist');
  assert.ok(p2Res.top <= 75, 'panel 2 residual preview must include y=75 AA shoulder, got top=' + p2Res.top);
  const aaAlpha = p2Res.pixels[((75 - p2Res.top) * p2Res.width + (78 - p2Res.left)) * 4 + 3];
  assert.equal(aaAlpha, 44, 'residual AA fringe pixel preserved in PSD preview');

  // Verify non-precision makeVectorPsd & separation vector PSD binary decoded previews match legacy
  const flat = E.paint(image, layout, E.resolveColors(layout, [], sourceRoles), Object.fromEntries(roles.map(r => [r.id, r.hex])));
  const legNormalVec = inspectPsd(Buffer.concat(PSD(image, E.makeVectorPsd(image, layers, flat, E.vectorContours(image, 180), null).stack, flat, 0)));
  const panNormalVecObj = E.makeVectorPsd(image, layers, flat, E.vectorContours(image, 180), { mode: 'panels', panels }, image, 180);
  const panNormalVec = inspectPsd(Buffer.concat(PSD(image, panNormalVecObj.stack, flat, panNormalVecObj.activeLayer)));
  assert.deepEqual(
    D.render(image.width, image.height, panNormalVec.records.slice().reverse()),
    D.render(image.width, image.height, legNormalVec.records.slice().reverse()),
    'makeVectorPsd decoded layer pixels must match legacy',
  );

  const legSepVec = inspectPsd(Buffer.concat(D.psd(E, PSD, image, sep, true, null)));
  const panSepVec = inspectPsd(Buffer.concat(D.psd(E, PSD, image, sep, true, { mode: 'panels', panels })));
  assert.deepEqual(
    D.render(image.width, image.height, panSepVec.records.slice().reverse()),
    D.render(image.width, image.height, legSepVec.records.slice().reverse()),
    'separation vector PSD decoded layer pixels must match legacy',
  );
});

test('CLIP line-art hideColors preserves individual fill visibility in organized modes', async () => {
  const image = { width: 32, height: 32, rgba: new Uint8ClampedArray(32 * 32 * 4).fill(255) };
  const fillA = new Uint8ClampedArray(32 * 32 * 4);
  const fillB = new Uint8ClampedArray(32 * 32 * 4);
  for (let i = 0; i < 32 * 32; i++) {
    fillA.set([220, 80, 80, 255], i * 4);
    fillB.set([80, 120, 220, 255], i * 4);
  }
  const layers = [
    { label: 'ペン', left: 0, top: 0, width: 32, height: 32, pixels: new Uint8ClampedArray(32 * 32 * 4) },
    { name: 'Color 1', label: '色 1', hex: '#dc5050', left: 0, top: 0, width: 32, height: 32, pixels: fillA, hidden: false },
    { name: 'Color 2', label: '色 2', hex: '#5078dc', left: 0, top: 0, width: 32, height: 32, pixels: fillB, hidden: true },
    { label: '用紙', left: 0, top: 0, width: 32, height: 32, pixels: new Uint8ClampedArray(32 * 32 * 4).fill(255) },
  ];
  const decodeDesc = async (blob) => {
    const data = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const size = new DataView(data).getUint32(0, true);
    return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, size)));
  };

  // Materials mode: descriptor.hideColors=true, individual fill visibility preserved (false, true)
  const matDesc = await decodeDesc(await E.clipPayload(image, layers, true, { mode: 'materials' }));
  assert.equal(matDesc.hideColors, true);
  assert.deepEqual(matDesc.layers.filter(l => l.kind === 'fill').map(l => l.hidden), [false, true]);

  // Panels mode: same folder-level hideColors behavior
  const panDesc = await decodeDesc(await E.clipPayload(image, layers, true, {
    mode: 'panels', panels: [{ x: 0, y: 0, width: 16, height: 32 }, { x: 16, y: 0, width: 16, height: 32 }],
  }));
  assert.equal(panDesc.hideColors, true);
  assert.deepEqual(panDesc.layers.filter(l => l.kind === 'fill').map(l => l.hidden), [false, true]);

  // Flat/legacy mode: no folder, so fill layers themselves stay hidden and hideColors is omitted
  const flatDesc = await decodeDesc(await E.clipPayload(image, layers, true, { mode: 'legacy' }));
  assert.equal(flatDesc.hideColors, undefined);
  assert.deepEqual(flatDesc.layers.filter(l => l.kind === 'fill').map(l => l.hidden), [true, true]);
});

test('vector-ink PSD preserves faint residual ink (0 < alpha < 64) across flat, materials, and panels', async () => {
  const image = makeMangaPage();
  const panels = [
    { x: 8, y: 8, width: 48, height: 48 },
    { x: 64, y: 64, width: 48, height: 48 },
  ];
  const layout = E.segment(image, 180);
  const roles = image.palette.map(E.swatchHex).filter(hex => hex !== '#ffffff').map((hex, i) => ({ id: 'c' + i, name: '色 ' + hex, hex }));
  const sourceRoles = image.palette.map(E.swatchHex).map(hex => roles.find(r => r.hex === hex)?.id ?? null);
  const layers = E.makeLayers(image, layout, E.resolveColors(layout, [], sourceRoles), roles);

  // Panel 1 has BOTH opaque residual (16..24, alpha=255) AND standalone faint residual (36..44, alpha=36).
  // Panel 2 has ONLY faint residual (76..84, alpha=36).
  const residual = new Uint8Array(image.width * image.height);
  const fillBox = (x0, y0, a) => {
    for (let y = y0; y < y0 + 8; y++) for (let x = x0; x < x0 + 8; x++) residual[y * image.width + x] = a;
  };
  fillBox(16, 16, 255);
  fillBox(36, 36, 36);
  fillBox(76, 76, 36);

  const fit = V.geometry(image, { residual, strokes: [[4, [[16, 48, 1.0], [46, 48, 1.0]]]] });
  const flatPsd = inspectPsd(Buffer.from(await (await V.exportInk(image, layers, 'vector-psd', false, true, null, fit, null)).arrayBuffer()));
  const matPsd = inspectPsd(Buffer.from(await (await V.exportInk(image, layers, 'vector-psd', false, true, null, fit, { mode: 'materials' })).arrayBuffer()));
  const panPsd = inspectPsd(Buffer.from(await (await V.exportInk(image, layers, 'vector-psd', false, true, null, fit, { mode: 'panels', panels })).arrayBuffer()));

  // Flat, materials, and panels must all emit a raster fallback layer for standalone faint residual ink
  assert.ok(flatPsd.records.some(r => r.label === '線の淡い部分（ラスター）' && !r.hasVmsk), 'flat PSD must retain faint residual fallback');
  const matLines = matPsd.tree.find(n => n.label === '線画');
  assert.ok(matLines.children.some(c => c.label === '線の淡い部分（ラスター）' && !c.hasVmsk), 'materials PSD must retain faint residual fallback');
  const p1Lines = panPsd.tree.find(n => n.label === '01コマ目').children.find(c => c.label === '線画');
  const p2Lines = panPsd.tree.find(n => n.label === '02コマ目').children.find(c => c.label === '線画');
  assert.ok(p1Lines.children.some(c => c.label === '線の淡い部分（ラスター）' && !c.hasVmsk), 'Panel 1 must retain faint residual coexisting with core');
  assert.ok(p2Lines.children.some(c => c.label === '線の淡い部分（ラスター）' && !c.hasVmsk), 'Panel 2 must retain faint-only residual');

  const flatComp = D.render(image.width, image.height, flatPsd.records.slice().reverse());
  const matComp = D.render(image.width, image.height, matPsd.records.slice().reverse());
  const panComp = D.render(image.width, image.height, panPsd.records.slice().reverse());
  assert.deepEqual(matComp, flatComp, 'materials PSD with faint residual must re-composite identically to flat PSD');
  assert.deepEqual(panComp, flatComp, 'panels PSD with faint residual must re-composite identically to flat PSD');
  // Verify exact alpha=36 contribution over opaque white/color (no double blending)
  const flatNoColor = inspectPsd(Buffer.from(await (await V.exportInk(image, [layers[0], layers.at(-1)], 'vector-psd', false, false, null, fit, null)).arrayBuffer()));
  const matNoColor = inspectPsd(Buffer.from(await (await V.exportInk(image, [layers[0], layers.at(-1)], 'vector-psd', false, false, null, fit, { mode: 'materials' })).arrayBuffer()));
  const panNoColor = inspectPsd(Buffer.from(await (await V.exportInk(image, [layers[0], layers.at(-1)], 'vector-psd', false, false, null, fit, { mode: 'panels', panels })).arrayBuffer()));
  for (const [label, psdObj] of [['flat', flatNoColor], ['materials', matNoColor], ['panels', panNoColor]]) {
    const comp = D.render(image.width, image.height, psdObj.records.slice().reverse());
    assert.equal(comp[4 * (40 * image.width + 40)], 219, label + ': faintWithCore must composite to 219');
    assert.equal(comp[4 * (80 * image.width + 80)], 219, label + ': faintOnly must composite to 219');
  }
});

test('normal-trace raster PSD omits Original across all layouts and flat PSD retains Color fills folder', () => {
  const image = makeMangaPage();
  const panels = [
    { x: 8, y: 8, width: 48, height: 48 },
    { x: 64, y: 64, width: 48, height: 48 },
  ];
  const layout = E.segment(image, 180);
  const roles = image.palette.map(E.swatchHex).filter(hex => hex !== '#ffffff').map((hex, i) => ({ id: 'c' + i, name: '色 ' + hex, hex }));
  const sourceRoles = image.palette.map(E.swatchHex).map(hex => roles.find(r => r.hex === hex)?.id ?? null);
  const base = E.makeLayers(image, layout, E.resolveColors(layout, [], sourceRoles), roles);
  const flat = E.paint(image, layout, E.resolveColors(layout, [], sourceRoles), Object.fromEntries(roles.map(r => [r.id, r.hex])));

  for (const [name, org] of [['legacy', { mode: 'legacy' }], ['materials', { mode: 'materials' }], ['panels', { mode: 'panels', panels }]]) {
    const stack = E.rasterPsdLayers(base, false, org);
    const parsed = inspectPsd(Buffer.concat(PSD(image, stack, flat)));
    assert.ok(!parsed.records.some(r => r.label === '元絵'), name + ': normal-trace raster PSD must not contain 元絵');
    assert.ok(parsed.records.some(r => r.label === '用紙'), name + ': normal-trace raster PSD must contain 用紙');
    assert.ok(parsed.records.some(r => r.label === '塗り（色別）' && r.divider > 0), name + ': normal-trace raster PSD keeps 塗り（色別） folder');
  }

  // Invalid organization types and 13 panels rejected
  assert.throws(() => O.normalizeOrganization({ mode: 'panels', panels: 'bad' }, 120, 120));
  assert.throws(() => O.normalizeOrganization({ mode: 'unknown' }, 120, 120));
  const panels13 = Array.from({ length: 13 }, (_, i) => ({ x: i * 5, y: 0, width: 5, height: 10 }));
  assert.throws(() => O.normalizeOrganization({ mode: 'panels', panels: panels13 }, 120, 120), /1〜12個/);
});
