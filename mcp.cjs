'use strict';
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const E = require('./engine.js');
const PNG = require('./png.cjs');
const PSD = require('./psd.js');
const { makeLayeredSvg } = require('./layered-svg.js');
const { version } = require('./package.json');

const versions = new Set(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);
const tool = {
  name: 'nazori_trace_png',
  title: 'Trace and color a local PNG',
  description: 'Rebuilds ink contours, recovers original flat colors, and creates PNG, PSD with separate ink and editable color layers, SVG and coordinate JSON in a new workspace subfolder.',
  inputSchema: {
    type: 'object',
    properties: {
      input: { type: 'string', description: 'Relative path to an 8-bit non-interlaced PNG, at most 1600x1600.' },
      pen: { type: 'string', enum: ['g', 'fine', 'brush', 'original'], default: 'g' },
      strength: { type: 'integer', minimum: 0, maximum: 100, default: 100 },
      threshold: { type: 'integer', minimum: 32, maximum: 248, default: 180 },
      includeLayeredSvg: { type: 'boolean', default: false, description: 'Also write an editable SVG with vector lines, color fills for color sources and an embedded hidden original raster.' },
      includeVectorPsd: { type: 'boolean', default: false, description: 'Also write a Photoshop PSD with vector ink, grouped raster color fills and the hidden original raster.' },
    },
    required: ['input'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
};

async function trace(workspace, convert, { input, pen = 'g', strength = 100, threshold = 180,
  includeLayeredSvg = false, includeVectorPsd = false, ...other }) {
  if (typeof input !== 'string' || !input || path.isAbsolute(input) || path.extname(input).toLowerCase() !== '.png'
      || !tool.inputSchema.properties.pen.enum.includes(pen) || !Number.isInteger(strength) || strength < 0 || strength > 100
      || !Number.isInteger(threshold) || threshold < 32 || threshold > 248 || typeof includeLayeredSvg !== 'boolean'
      || typeof includeVectorPsd !== 'boolean' || Object.keys(other).length)
    throw new Error('Specify a relative PNG path and valid pen settings.');
  const candidate = path.resolve(workspace, input);
  function inside(target) {
    const relative = path.relative(workspace, target);
    return relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
  }
  if (!inside(candidate)) throw new Error('The input must be inside the configured workspace.');
  const file = fs.realpathSync(candidate);
  if (!inside(file) || path.extname(file).toLowerCase() !== '.png') throw new Error('The PNG must resolve inside the workspace.');
  const descriptor = fs.openSync(file, 'r');
  let buffer;
  try {
    const stat = fs.fstatSync(descriptor);
    if (!stat.isFile() || stat.size > 24 * 1024 * 1024) throw new Error('The PNG must be a file under 24 MB.');
    buffer = fs.readFileSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  const { width, height, rgba } = PNG.decode(buffer);
  const image = E.inspectRaster(rgba, width, height);
  const layout = E.segment(image, threshold);
  const { contours, rebuilt } = E.rebuildInk(image, threshold);
  const outputInk = E.stylizeInk(rebuilt, pen, strength / 100);
  const sourceRoles = image.isColor ? image.palette.map(E.swatchHex).map(hex => hex === '#ffffff' ? null : hex) : [];
  const palette = Object.fromEntries(sourceRoles.filter(Boolean).map(hex => [hex, hex]));
  const assignment = E.resolveColors(layout, [], sourceRoles);
  const final = E.paint(outputInk, layout, assignment, palette);
  const roles = Object.keys(palette).map(hex => ({ id: hex, name: '原稿色 ' + hex, hex }));
  const layers = E.makeLayers(outputInk, layout, assignment, roles);
  const inkContours = pen === 'original' ? contours : E.traceInk(outputInk, 192);
  const vector = require('./vector-ink.js');
  const fitted = convert ? vector.geometry(image, await vector.fit(image,layers,convert)) : null;
  const vectorInk = fitted ? null : E.vectorContours(outputInk, 192);
  const svg = fitted
    ? await (await vector.exportInk(image,layers,'svg',false,image.isColor,null,fitted)).text()
    : E.makeSvg(image, vectorInk, layers);
  const artifacts = [
    ['trace.png', PNG.encode(width, height, final)],
    ['trace.psd', Buffer.concat(PSD(image, layers, final))],
    ['trace.svg', svg],
    ['coordinates.json', JSON.stringify({ format: 'nazori-coordinates/1', width, height, units: 'px', origin: 'top-left',
      pen, strength, inkContours, replayContours: [...contours].sort((a, b) => b.length - a.length), sourceRoles, palette })],
  ];
  if (includeLayeredSvg) {
    const sourcePng = 'data:image/png;base64,' + PNG.encode(width, height, rgba).toString('base64');
    artifacts.push(['trace-layers.svg', makeLayeredSvg(E, pen === 'original' ? image : outputInk,
      pen === 'original' ? threshold : 192, layers, sourcePng, image.isColor, Infinity, fitted ? vector.svgInk(fitted,true) : null)]);
  }
  if (includeVectorPsd && fitted) {
    const file=await vector.exportInk(image,layers,'vector-psd',false,image.isColor,null,fitted);
    artifacts.push(['trace-vector-pen.psd',Buffer.from(await file.arrayBuffer())]);
  } else if (includeVectorPsd) {
    const { stack, flat, activeLayer } = E.makeVectorPsd(image, layers, final, vectorInk);
    artifacts.push(['trace-vector-pen.psd', Buffer.concat(PSD(image, stack, flat, activeLayer))]);
  }
  const folder = fs.mkdtempSync(path.join(workspace, 'nazori-'));
  for (const [name, content] of artifacts) fs.writeFileSync(path.join(folder, name), content, { flag: 'wx' });
  return { width, height, vectorMethod: fitted ? 'clip-strokes' : 'contours', source: image.isColor ? 'color' : 'monochrome', colorLayers: layers.length - 2,
    paths: artifacts.map(([name]) => path.relative(workspace, path.join(folder, name)).split(path.sep).join('/')) };
}

function createMcpSession(directory, convert) {
  const workspace = fs.realpathSync(directory);
  if (!fs.statSync(workspace).isDirectory()) throw new Error('A workspace directory is required.');
  let phase = 'new';
  const response = data => ({ jsonrpc: '2.0', ...data });

  return message => {
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string')
      return response({ id: message?.id ?? null, error: { code: -32600, message: 'Invalid request.' } });
    if (!Object.hasOwn(message, 'id')) {
      if (message.method === 'notifications/initialized' && phase === 'initializing') phase = 'ready';
      return;
    }
    const { id, method, params } = message;
    if (method === 'initialize' && phase === 'new') {
      phase = 'initializing';
      const protocolVersion = versions.has(params?.protocolVersion) ? params.protocolVersion : '2025-11-25';
      return response({ id, result: { protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'nazori-kun', version } } });
    }
    if (method === 'ping') return response({ id, result: {} });
    if (phase !== 'ready') return response({ id, error: { code: -32002, message: 'Initialize the MCP session first.' } });
    if (method === 'tools/list') return response({ id, result: { tools: [tool] } });
    if (method === 'tools/call' && params?.name === tool.name) {
      return trace(workspace, convert, params.arguments ?? {}).then(result =>
        response({ id, result: { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result } })
      ).catch(error => {
        const message = error.code ? 'The PNG could not be opened or written inside the workspace.' : error.message;
        return response({ id, result: { isError: true, content: [{ type: 'text', text: message }] } });
      });
    }
    return response({ id, error: { code: method === 'tools/call' ? -32602 : -32601, message: 'Unknown method or tool.' } });
  };
}

module.exports = { createMcpSession };

if (require.main === module) {
  if (process.argv[2] !== '--workspace' || !process.argv[3]) {
    process.stderr.write('Usage: node mcp.cjs --workspace <input/output directory>\n');
    process.exit(2);
  }
  // Use the local, managed runtime when already installed. Never install
  // components or search an arbitrary workspace for executables on STDIO.
  const managed = process.platform==='win32' && process.env.LOCALAPPDATA &&
    path.join(process.env.LOCALAPPDATA,'NazoriKun',require('./scripts/windows-runtimes.json').clip.directory,'python.exe');
  const convert = managed && fs.existsSync(managed)
    ? require('./scripts/clip-backend.mjs').createClipHandler(managed).fit : undefined;
  const dispatch = createMcpSession(process.argv[3],convert);
  const input = readline.createInterface({ input: process.stdin, terminal: false });
  input.on('line', async line => {
    let message;
    try {
      if (line.length > 65536) throw new Error('Request too large.');
      message = JSON.parse(line);
    } catch {
      message = undefined;
    }
    const result = message === undefined
      ? { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Invalid JSON-RPC frame.' } }
      : await dispatch(message);
    if (result) process.stdout.write(JSON.stringify(result) + '\n');
  });
}
