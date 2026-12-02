import test from 'node:test';
import assert from 'node:assert/strict';
import engine from '../engine.js';
import svgExport from '../layered-svg.js';
import png from '../png.cjs';

test('a colour SVG keeps both tapered width handles and the ordinary silhouette; strokes never cover the hidden original twice', () => {
  const width = 160, height = 55;
  const ink = new Uint8Array(width * height).fill(255);
  for (let x = 10; x < 129; x++) {
    const radius = 1 + Math.round(4 * Math.sin(Math.PI * (x - 10) / 119));
    for (let y = 27 - radius; y <= 27 + radius; y++) ink[y * width + x] = 0;
  }
  for (let y = 12; y < 30; y++) for (let x = 136; x < 154; x++) {
    if (x < 139 || x > 150 || y < 15 || y > 26) ink[y * width + x] = 0;
  }
  const source = 'data:image/png;base64,' + png.encode(width, height, new Uint8Array(width * height * 4)).toString('base64');
  const layers = [{ hex: '#cc8899', left: 0, top: 0, width: 1, height: 1, pixels: [204,136,153,255], hidden: true }];
  const image = { width, height, ink };
  const xml = svgExport.makeLayeredSvg(engine, image, 128, layers, source, true);
  assert.match(xml, /id="width-1" effect="powerstroke"/);
  assert.match(xml, /inkscape:original-d="M[^"]+C[^"]+" inkscape:path-effect="#width-1" d="M/);
  assert.match(xml, /id="ink-outlines"[^>]+d="M[^"]+ZM/);
  assert.equal((xml.match(/inkscape:groupmode="layer"/g) || []).length, 3);
  assert.equal((xml.match(/<image /g) || []).length, 1);
  assert.match(xml, /id="source"[^>]+display:none/);
  assert.match(xml, /id="color-1"[^>]+display="none"/);
  const inkXml = svgExport.makeLayeredSvg(engine, image, 128, [], source, false);
  assert.doesNotMatch(inkXml, /id="fills"/);
  assert.match(inkXml, /id="lines"/);
  assert.throws(() => svgExport.makeLayeredSvg(engine, image, 128, [], 'https://example.invalid/image.png', false));
  assert.throws(() => svgExport.makeLayeredSvg(engine, image, 128, [], source, false, 2));
});
