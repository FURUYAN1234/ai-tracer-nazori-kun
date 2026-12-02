(function (root) {
  'use strict';
  const previewEdge = 1600;
  const inputPixels = 32_000_000;
  const originalPixels = 16_000_000;
  const originalEdge = 8192;
  const fileLimit = 24 * 1024 * 1024;

  function sourceSize(bytes, type) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ascii = (offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));
    const size = bytes.length;
    if (type === 'image/png' && size >= 24 && view.getUint32(0) === 0x89504e47
        && view.getUint32(4) === 0x0d0a1a0a && view.getUint32(8) === 13 && ascii(12, 4) === 'IHDR') {
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (type === 'image/jpeg' && size >= 4 && view.getUint16(0) === 0xffd8) {
      let offset = 2;
      while (offset + 4 <= size && bytes[offset++] === 0xff) {
        while (bytes[offset] === 0xff) offset++;
        const marker = bytes[offset++];
        if (marker === 0xda || marker === 0xd9 || offset + 2 > size) break;
        const length = view.getUint16(offset);
        if (length < 2 || offset + length > size) break;
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && length >= 8) {
          return { width: view.getUint16(offset + 5), height: view.getUint16(offset + 3) };
        }
        offset += length;
      }
    }
    if (type === 'image/webp' && size >= 25 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
      const chunk = ascii(12, 4);
      if (chunk === 'VP8X' && size >= 30) {
        const u24 = i => bytes[i] + (bytes[i + 1] << 8) + (bytes[i + 2] << 16);
        return { width: 1 + u24(24), height: 1 + u24(27) };
      }
      if (chunk === 'VP8L' && bytes[20] === 0x2f) {
        const bits = view.getUint32(21, true);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
      }
      if (chunk === 'VP8 ' && size >= 30 && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
        return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
      }
    }
    throw new Error('画像の寸法を読み取れませんでした。');
  }

  function checkInputSize(width, height) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
      throw new Error('画像の寸法を読み取れませんでした。');
    if (width * height > inputPixels || Math.max(width, height) > originalEdge)
      throw new Error('画像は3,200万画素以下、各辺8,192px以下にしてください。');
  }

  async function inspectFile(file) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('PNG、JPEG、WebPを読み込めます。');
    if (file.size > fileLimit) throw new Error('画像は1枚あたり24 MBまでです。');
    const header = file.type === 'image/jpeg' ? file : file.slice(0, 30);
    const size = sourceSize(new Uint8Array(await header.arrayBuffer()), file.type);
    checkInputSize(size.width, size.height);
    return size;
  }

  function previewSize(width, height) {
    const scale = Math.min(1, previewEdge / Math.max(width, height));
    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
  }

  function canExportOriginal(width, height) {
    return width * height <= originalPixels && Math.max(width, height) <= originalEdge;
  }

  // Canvas uses premultiplied alpha and can change the RGB of transparent pixels.
  // Read the PNG samples for the hidden original, independently of the trace preview.
  async function readPngSource(file, width, height, retainPng = false) {
    if (file.type !== 'image/png' || file.size < 33 || file.size > fileLimit || !canExportOriginal(width, height)
        || typeof DecompressionStream !== 'function') return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    if (view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a
        || view.getUint32(16) !== width || view.getUint32(20) !== height) return;
    const depth = bytes[24], type = bytes[25], interlace = bytes[28];
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    const depths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }[type];
    if (!depths?.includes(depth) || bytes[26] || bytes[27] || interlace > 1) return;
    const datastream = [], chunks = [bytes.subarray(0, 8)];
    const kept = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND', 'gAMA', 'cHRM', 'iCCP', 'sRGB', 'cICP']);
    let palette, transparency, ended = false;
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset), end = offset + 12 + length;
      if (end > bytes.length) return;
      const key = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      const data = bytes.subarray(offset + 8, end - 4);
      // The existing bitmap decoder chooses the presentation of special PNGs.
      if (key === 'eXIf' || key === 'acTL') return;
      if (retainPng && kept.has(key)) chunks.push(bytes.subarray(offset, end));
      if (key === 'IDAT') datastream.push(data);
      if (key === 'PLTE') palette = data;
      if (key === 'tRNS') transparency = data;
      if (key === 'IEND') { ended = true; break; }
      offset = end;
    }
    if (!ended || !datastream.length || (type === 3 && !palette)) return;
    const grids = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
      : [[0, 0, 1, 1]];
    const passes = grids.map(([x, y, dx, dy]) => {
      const columns = Math.ceil((width - x) / dx), rows = Math.ceil((height - y) / dy);
      return { x, y, dx, dy, columns, rows, stride: Math.ceil(columns * channels * depth / 8) };
    }).filter(pass => pass.columns > 0 && pass.rows > 0);
    const size = passes.reduce((sum, pass) => sum + pass.rows * (pass.stride + 1), 0);
    const raw = new Uint8Array(size);
    const stream = new Blob(datastream).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
    let offset = 0;
    try {
      while (true) {
        const part = await stream.read();
        if (part.done) break;
        if (part.value.length > size - offset) { await stream.cancel(); return; }
        raw.set(part.value, offset);
        offset += part.value.length;
      }
    } catch {
      return;
    }
    if (offset !== size) return;
    const sourceRgba = new Uint8ClampedArray(width * height * 4);
    const max = (1 << depth) - 1;
    const sample = (row, index) => {
      const start = index * depth / 8;
      if (depth === 16) return row[start] * 256 + row[start + 1];
      if (depth === 8) return row[start];
      return (row[start | 0] >> (8 - depth - index * depth % 8)) & max;
    };
    const scale = value => depth === 8 ? value : depth === 16 ? value >> 8 : Math.round(value * 255 / max);
    const transparent = transparency && new DataView(transparency.buffer, transparency.byteOffset, transparency.byteLength);
    const advance = Math.ceil(channels * depth / 8);
    offset = 0;
    for (const { x, y, dx, dy, columns, rows, stride } of passes) {
      let row = new Uint8Array(stride), previous = new Uint8Array(stride);
      for (let line = 0; line < rows; line++) {
        const filter = raw[offset++];
        if (filter > 4) return;
        for (let i = 0; i < stride; i++) {
          const left = i >= advance ? row[i - advance] : 0;
          const above = previous[i], diagonal = i >= advance ? previous[i - advance] : 0;
          let add = 0;
          if (filter === 1) add = left;
          if (filter === 2) add = above;
          if (filter === 3) add = (left + above) >> 1;
          if (filter === 4) {
            const estimate = left + above - diagonal;
            const dl = Math.abs(estimate - left), da = Math.abs(estimate - above), dd = Math.abs(estimate - diagonal);
            add = dl <= da && dl <= dd ? left : da <= dd ? above : diagonal;
          }
          row[i] = raw[offset++] + add;
        }
        for (let col = 0; col < columns; col++) {
          const target = ((y + line * dy) * width + x + col * dx) * 4;
          const index = col * channels;
          const first = sample(row, index);
          let red = first, green = first, blue = first, alpha = 255;
          if (type === 3) {
            const start = first * 3;
            if (start + 2 >= palette.length) return;
            [red, green, blue] = palette.subarray(start, start + 3);
            alpha = transparency?.[first] ?? 255;
          } else if (type === 0 || type === 4) {
            if (type === 4) alpha = scale(sample(row, index + 1));
            else if (transparent?.byteLength === 2 && first === transparent.getUint16(0)) alpha = 0;
          } else {
            green = sample(row, index + 1);
            blue = sample(row, index + 2);
            if (type === 6) alpha = scale(sample(row, index + 3));
            else if (transparent?.byteLength === 6 && red === transparent.getUint16(0)
              && green === transparent.getUint16(2) && blue === transparent.getUint16(4)) alpha = 0;
          }
          sourceRgba[target] = type === 3 ? red : scale(red);
          sourceRgba[target + 1] = type === 3 ? green : scale(green);
          sourceRgba[target + 2] = type === 3 ? blue : scale(blue);
          sourceRgba[target + 3] = alpha;
        }
        [previous, row] = [row, previous];
      }
    }
    return { sourceRgba, sourcePng: retainPng ? new Blob(chunks, { type: 'image/png' }) : undefined };
  }

  function scaleEdits(panel, width, height) {
    const x = n => Math.floor((n + 0.5) * width / panel.width);
    const y = n => Math.floor((n + 0.5) * height / panel.height);
    const bx = n => panel.width === 1 ? x(n) : Math.round(n * (width - 1) / (panel.width - 1));
    const by = n => panel.height === 1 ? y(n) : Math.round(n * (height - 1) / (panel.height - 1));
    return {
      markers: panel.markers.map(mark => ({ ...mark, x: x(mark.x), y: y(mark.y) })),
      barriers: panel.barriers.map(([x0, y0, x1, y1]) => [bx(x0), by(y0), bx(x1), by(y1)]),
    };
  }

  const source = { fileLimit, originalPixels, inspectFile, sourceSize, checkInputSize, previewSize, canExportOriginal, readPngSource, scaleEdits };
  if (typeof module !== 'undefined' && module.exports) module.exports = source;
  else root.NazoriRaster = source;
})(globalThis);
