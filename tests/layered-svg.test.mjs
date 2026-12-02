import test from 'node:test';
import assert from 'node:assert/strict';
import contour from '../contour-fit.js';
const { fitStroke } = contour;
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
  const layers = [{ label: '赤 & "白"\u0000', hex: '#cc8899', left: 0, top: 0, width: 1, height: 1, pixels: [204,136,153,255], hidden: true }];
  const image = { width, height, ink };
  const xml = svgExport.makeLayeredSvg(engine, image, 128, layers, source, true);
  assert.match(xml, /id="width-1" effect="powerstroke"/);
  assert.match(xml, /inkscape:original-d="M[^"]+C[^"]+" inkscape:path-effect="#width-1" d="M/);
  assert.match(xml, /id="ink-outlines"[^>]+d="M[^"]+ZM/);
  assert.equal((xml.match(/inkscape:groupmode="layer"/g) || []).length, 3);
  assert.equal((xml.match(/<image /g) || []).length, 1);
  assert.match(xml, /id="source"[^>]+display:none/);
  assert.match(xml, /id="color-1"[^>]+display="none"/);
  assert.match(xml, /id="fills"[^>]+inkscape:label="塗り（ベクター）"[^>]*><path id="color-1" inkscape:label="赤 &amp; &quot;白&quot;\uFFFD"/);
  const inkXml = svgExport.makeLayeredSvg(engine, image, 128, [], source, false);
  assert.doesNotMatch(inkXml, /id="fills"/);
  assert.match(inkXml, /id="lines"/);
  assert.throws(() => svgExport.makeLayeredSvg(engine, image, 128, [], 'https://example.invalid/image.png', false));
  assert.throws(() => svgExport.makeLayeredSvg(engine, image, 128, [], source, false, 2));
});

test('both SVG choices fit a sloping coloured ring without filling its counter or the clear margin', () => {
  const width=80, height=66, ink=new Uint8Array(width*height).fill(255);
  const pixels=new Uint8Array(ink.length*4);
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const radius=Math.hypot((x-39)/1.3,y-31);
    if (radius<12 || radius>18) continue;
    ink[y*width+x]=0;
    pixels.set([178,58,74,255],4*(y*width+x));
  }
  const art={width,height,ink};
  const colors=[{name:'Selected red',hex:'#b23a4a',left:0,top:0,width,height,pixels}];
  const source='data:image/png;base64,'+png.encode(width,height,pixels).toString('base64');
  const flat=engine.makeSvg(art,engine.traceInk(art,128),colors);
  const layered=svgExport.makeLayeredSvg(engine,art,128,colors,source,true);
  assert.doesNotMatch(flat, /inkscape:label/);
  assert.match(layered, /inkscape:label="Selected red"/);
  for (const [xml,id] of [[flat,'pen'],[layered,'ink-outlines']]) {
    for (const pathId of ['color-1',id]) {
      const path=xml.match(new RegExp('<path id="'+pathId+'"[^>]* d="([^"]+)"'));
      assert.ok(path,pathId);
      assert.match(path[1],/Q/);
      assert.equal((path[1].match(/M/g)||[]).length,2,pathId+' loses its counter');
    }
  }
});

test('a long taper keeps its endpoints and peak with a small set of width handles', () => {
  const samples = Array.from({ length: 121 }, (_, i) => ({
    x: i * 5,
    y: i * 2 + (i % 2) * 0.12,
    r: 1 + 6 * (1 - Math.abs(i - 60) / 60)
  }));
  const result = fitStroke(samples);
  assert.deepEqual(result.samples[0], samples[0]);
  assert.deepEqual(result.samples.at(-1), samples.at(-1));
  assert.ok(result.samples.length > 3 && result.samples.length < 25);
  assert.ok(Math.max(...result.samples.map(p => p.r)) > 6.7);
  assert.equal((result.center.match(/C/g) || []).length, result.samples.length - 1);
});
