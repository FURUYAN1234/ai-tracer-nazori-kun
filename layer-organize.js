// Local layer organization for material folders and manual manga panel folders.
// Uses one pixel owner per point in original document coordinates.
(function (root) {
  'use strict';

  const MAX_PANELS = 12;
  const MAX_PSD_LAYERS = 600;
  const MAX_LAYER_BYTES = 240 * 1024 * 1024;
  const MAX_CLIP_LAYERS = 400;
  const MAX_CLIP_RASTER_PIXELS = 80_000_000;
  const STROKE_AA_MARGIN = 1.5;
  const COMMON_NAME = 'ページ共通';
  const COMMON_ASCII = 'Common';
  const MATERIAL_ORDER = ['lines', 'tones', 'fills', 'guides'];
  const MATERIAL_META = {
    lines: { name: 'Line art', label: '線画' },
    tones: { name: 'Tones', label: 'ベタ・トーン' },
    fills: { name: 'Fills and shadows', label: '塗り・影' },
    colors: { name: 'Color fills', label: '塗り（色別）' },
    guides: { name: 'Guides', label: 'ガイド' },
  };
  const SEPARATION_GROUP = {
    1: 'lines', 11: 'lines',
    2: 'tones', 3: 'tones', 4: 'tones', 5: 'tones', 6: 'tones',
    7: 'fills', 8: 'fills', 9: 'fills', 10: 'fills',
    12: 'guides',
  };
  const SEPARATION_TOP_ORDER = {
    1: 0, 11: 1,
    2: 0, 3: 1, 4: 2, 5: 3, 6: 4,
    10: 0, 9: 1, 8: 2, 7: 3,
    12: 0,
  };

  function panelName(id) {
    return id === 0 ? COMMON_NAME : String(id).padStart(2, '0') + 'コマ目';
  }

  function panelAsciiName(id) {
    return id === 0 ? COMMON_ASCII : 'Panel ' + String(id).padStart(2, '0');
  }

  function materialMeta(key, separate) {
    if (key === 'fills' && !separate) return MATERIAL_META.colors;
    return MATERIAL_META[key];
  }

  function materialKey(layer, separate) {
    if (layer.materialGroup) return layer.materialGroup;
    if (separate && Number.isInteger(layer.id)) return SEPARATION_GROUP[layer.id] || 'tones';
    if (layer.penContours || layer.name === 'Pen' || layer.id === 1) return 'lines';
    if (layer.hex || layer.name?.startsWith('Color ')) return 'fills';
    return 'tones';
  }

  function escapeXml(value) {
    return String(value ?? '')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '\uFFFD')
      .replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]);
  }

  function svgLayer(id, label, body, { hidden = false, attrs = '' } = {}) {
    return '<g id="' + escapeXml(id) + '" inkscape:groupmode="layer" inkscape:label="' + escapeXml(label) + '"'
      + (attrs ? ' ' + attrs : '') + (hidden ? ' style="display:none"' : '') + '>' + body + '</g>';
  }

  function normalizeOrganization(organization, width, height) {
    if (!organization || organization.mode === 'legacy') return null;
    if (organization.mode === 'materials') return { mode: 'materials' };
    if (organization.mode !== 'panels') throw new Error('レイヤーの整理方法が不正です。');
    const raw = organization.panels;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
      throw new Error('画像の寸法が不正です。');
    }
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_PANELS) {
      throw new Error('コマは1〜' + MAX_PANELS + '個の範囲で指定してください。');
    }
    const panels = raw.map(rect => {
      if (!rect || typeof rect !== 'object') throw new Error('コマの矩形データが不正です。');
      const { x, y, width: w, height: h } = rect;
      if (![x, y, w, h].every(Number.isSafeInteger) || x < 0 || y < 0 || w < 1 || h < 1
          || x + w > width || y + h > height) {
        throw new Error('コマの矩形が画像の範囲外です。');
      }
      return { x, y, width: w, height: h };
    });
    return { mode: 'panels', panels };
  }

  function scalePanels(panels, fromWidth, fromHeight, toWidth, toHeight) {
    if (!Array.isArray(panels) || !panels.length) return [];
    if (fromWidth === toWidth && fromHeight === toHeight) {
      return panels.map(({ x, y, width, height }) => ({ x, y, width, height }));
    }
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    return panels.map(({ x, y, width, height }) => {
      const left = clamp(Math.round(x * toWidth / fromWidth), 0, toWidth - 1);
      const top = clamp(Math.round(y * toHeight / fromHeight), 0, toHeight - 1);
      const right = clamp(Math.round((x + width) * toWidth / fromWidth), left + 1, toWidth);
      const bottom = clamp(Math.round((y + height) * toHeight / fromHeight), top + 1, toHeight);
      return { x: left, y: top, width: right - left, height: bottom - top };
    });
  }

  function buildPanelMap(panels, width, height) {
    const normalized = normalizeOrganization({ mode: 'panels', panels }, width, height);
    if (width * height > 32_000_000) throw new Error('コマ分割の上限画素数を超えています。');
    const map = new Uint8Array(width * height);
    const items = normalized.panels.map((rect, index) => ({ id: index + 1, rect }));
    // Fill larger rectangles first so an inset panel retains ownership of its area.
    items.sort((a, b) => (b.rect.width * b.rect.height) - (a.rect.width * a.rect.height) || a.id - b.id);
    for (const { id, rect } of items) {
      const right = rect.x + rect.width;
      const bottom = rect.y + rect.height;
      for (let row = rect.y; row < bottom; row++) {
        map.fill(id, row * width + rect.x, row * width + right);
      }
    }
    const present = new Uint8Array(normalized.panels.length + 1);
    for (let i = 0; i < map.length; i++) present[map[i]] = 1;
    for (let id = 1; id <= normalized.panels.length; id++) {
      if (!present[id]) throw new Error('重なりで空になるコマがあります。矩形を調整してください。');
    }
    const panelIds = Array.from({ length: normalized.panels.length }, (_, i) => i + 1);
    return { map, width, height, panelIds, hasCommon: Boolean(present[0]), panels: normalized.panels };
  }

  function strokeOwner(panelMap, points, aaMargin = STROKE_AA_MARGIN) {
    if (!Array.isArray(points) || !points.length) return 0;
    const { map, width, height } = panelMap;
    const margin = Number.isFinite(aaMargin) && aaMargin >= 0 ? aaMargin : STROKE_AA_MARGIN;
    let owner = -1;

    function checkSegment(ax, ay, ar, bx, by, br) {
      const dx = bx - ax;
      const dy = by - ay;
      const dist = Math.hypot(dx, dy);
      const chunks = Math.max(1, Math.ceil(dist / 8));
      for (let c = 0; c < chunks; c++) {
        const t0 = c / chunks;
        const t1 = (c + 1) / chunks;
        const sx0 = ax + dx * t0;
        const sy0 = ay + dy * t0;
        const sr0 = ar + (br - ar) * t0;
        const sx1 = ax + dx * t1;
        const sy1 = ay + dy * t1;
        const sr1 = ar + (br - ar) * t1;
        const maxR = Math.max(sr0, sr1) + margin;
        const x0 = Math.max(0, Math.floor(Math.min(sx0, sx1) - maxR));
        const x1 = Math.min(width - 1, Math.floor(Math.max(sx0, sx1) + maxR));
        const y0 = Math.max(0, Math.floor(Math.min(sy0, sy1) - maxR));
        const y1 = Math.min(height - 1, Math.floor(Math.max(sy0, sy1) + maxR));
        const sdx = sx1 - sx0;
        const sdy = sy1 - sy0;
        const len2 = sdx * sdx + sdy * sdy;
        for (let y = y0; y <= y1; y++) {
          const py = y + 0.5;
          const row = y * width;
          for (let x = x0; x <= x1; x++) {
            const id = map[row + x];
            if (owner !== -1 && id === owner) continue;
            const px = x + 0.5;
            const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - sx0) * sdx + (py - sy0) * sdy) / len2)) : 0;
            const ex = px - (sx0 + t * sdx);
            const ey = py - (sy0 + t * sdy);
            const reach = sr0 + (sr1 - sr0) * t + margin;
            if (ex * ex + ey * ey <= reach * reach) {
              if (owner === -1) {
                owner = id;
                if (owner === 0) return true;
              } else if (owner !== id) {
                owner = 0;
                return true;
              }
            }
          }
        }
      }
      return owner === 0;
    }

    const radiusOf = p => (Number.isFinite(p?.r) && p.r > 0 ? p.r : 0);
    if (points.length === 1) {
      const p0 = points[0];
      checkSegment(p0.x, p0.y, radiusOf(p0), p0.x, p0.y, radiusOf(p0));
      return owner === -1 ? 0 : owner;
    }
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (checkSegment(a.x, a.y, radiusOf(a), b.x, b.y, radiusOf(b))) return 0;
    }
    return owner === -1 ? 0 : owner;
  }

  function splitRasterLayer(panelMap, layer) {
    const { map, width: canvasWidth } = panelMap;
    const { left = 0, top = 0, width: w, height: h, pixels } = layer;
    const bounds = new Map();
    for (let y = 0; y < h; y++) {
      const rowOffset = (y + top) * canvasWidth + left;
      const srcRow = y * w;
      for (let x = 0; x < w; x++) {
        if (!pixels[(srcRow + x) * 4 + 3]) continue;
        const id = map[rowOffset + x];
        let box = bounds.get(id);
        if (!box) {
          box = { x0: x, y0: y, x1: x, y1: y };
          bounds.set(id, box);
        } else {
          if (x < box.x0) box.x0 = x;
          if (x > box.x1) box.x1 = x;
          if (y > box.y1) box.y1 = y;
        }
      }
    }
    const pieces = new Map();
    for (const [id, box] of bounds) {
      const cw = box.x1 - box.x0 + 1;
      const ch = box.y1 - box.y0 + 1;
      const out = new Uint8ClampedArray(cw * ch * 4);
      for (let y = box.y0; y <= box.y1; y++) {
        const mapRow = (y + top) * canvasWidth + left;
        const srcRow = y * w;
        const dstRow = (y - box.y0) * cw;
        for (let x = box.x0; x <= box.x1; x++) {
          if (map[mapRow + x] !== id) continue;
          const src = (srcRow + x) * 4;
          if (!pixels[src + 3]) continue;
          const dst = (dstRow + x - box.x0) * 4;
          out[dst] = pixels[src];
          out[dst + 1] = pixels[src + 1];
          out[dst + 2] = pixels[src + 2];
          out[dst + 3] = pixels[src + 3];
        }
      }
      pieces.set(id, { ...layer, left: left + box.x0, top: top + box.y0, width: cw, height: ch, pixels: out });
    }
    return pieces;
  }

  // Split an ink luminance plane (0=black, 255=white) into tight cropped boxes per panel.
  // Keep anti-aliased fringe pixels (< 255) for any panel that has core ink (< threshold)
  // so subpixel edgeCrossings and compatibility previews never clip at the cropped box edge.
  function splitInkMask(panelMap, inkImage, threshold) {
    const { map, width, height } = panelMap;
    const { ink } = inkImage;
    const bounds = new Map();
    const hasCore = new Set();
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const i = row + x;
        const v = ink[i];
        if (v >= 255) continue;
        const id = map[i];
        if (v < threshold) hasCore.add(id);
        let box = bounds.get(id);
        if (!box) {
          box = { x0: x, y0: y, x1: x, y1: y };
          bounds.set(id, box);
        } else {
          if (x < box.x0) box.x0 = x;
          if (x > box.x1) box.x1 = x;
          if (y > box.y1) box.y1 = y;
        }
      }
    }
    const pieces = new Map();
    for (const id of hasCore) {
      const box = bounds.get(id);
      const cw = box.x1 - box.x0 + 1;
      const ch = box.y1 - box.y0 + 1;
      const sub = new Uint8Array(cw * ch).fill(255);
      for (let y = box.y0; y <= box.y1; y++) {
        const row = y * width;
        const dstRow = (y - box.y0) * cw;
        for (let x = box.x0; x <= box.x1; x++) {
          if (map[row + x] === id) sub[dstRow + x - box.x0] = ink[row + x];
        }
      }
      pieces.set(id, { left: box.x0, top: box.y0, width: cw, height: ch, ink: sub });
    }
    return pieces;
  }

  // A panel can contain only the pale fringe of a stroke. It has real coverage
  // but no contour at the vector threshold. Do not attach an empty vector mask.
  function rasterInkFallbacks(rasterPieces) {
    const result = new Map();
    for (const [id, piece] of rasterPieces) {
      result.set(id, [{ ...piece, label: '線の淡い部分（ラスター）', penContours: null }]);
    }
    return result;
  }

  // Translate contour geometry from cropped panel coordinates back to document space.
  function offsetContours(contours, dx, dy) {
    if (!dx && !dy) return contours;
    return contours.map(ring => {
      const moved = {
        ...ring,
        points: ring.points.map(([x, y]) => [x + dx, y + dy]),
      };
      if (ring.path) {
        moved.path = ring.path.replace(/([ML])([-+]?\d*\.?\d+) ([-+]?\d*\.?\d+)/g,
          (_, cmd, x, y) => cmd + (Math.round((Number(x) + dx) * 1000) / 1000) + ' ' + (Math.round((Number(y) + dy) * 1000) / 1000));
      }
      if (ring.edgeCrossing) {
        const base = ring.edgeCrossing;
        moved.edgeCrossing = (x, y, u, v) => {
          const [cx, cy] = base(x - dx, y - dy, u - dx, v - dy);
          return [cx + dx, cy + dy];
        };
      }
      return moved;
    });
  }

  function psdFolder(name, label, children, { hidden = false, opened = false } = {}) {
    if (!children.length) return [];
    const empty = { top: 0, left: 0, width: 0, height: 0, pixels: new Uint8Array(0) };
    return [
      { ...empty, name, label, divider: opened ? 1 : 2, hidden },
      ...children,
      { ...empty, name: '</Layer group>', label: '</Layer group>', divider: 3 },
    ];
  }

  function sortSeparationTopToBottom(layers) {
    return [...layers].sort((a, b) => (SEPARATION_TOP_ORDER[a.id] ?? 99) - (SEPARATION_TOP_ORDER[b.id] ?? 99));
  }

  function groupIntoMaterialsPsd(penLayers, otherLayers, { separate, hideColors, openLines = true }) {
    const buckets = { lines: [...penLayers], tones: [], fills: [], guides: [] };
    for (const layer of otherLayers) {
      const key = materialKey(layer, separate);
      buckets[key].push(layer);
    }
    if (separate) {
      buckets.tones = sortSeparationTopToBottom(buckets.tones);
      buckets.fills = sortSeparationTopToBottom(buckets.fills);
      buckets.guides = sortSeparationTopToBottom(buckets.guides);
      // Color lines stay below main pen layers inside Line art.
      const colorLines = buckets.lines.filter(l => l.id === 11);
      const mainLines = buckets.lines.filter(l => l.id !== 11);
      buckets.lines = [...mainLines, ...colorLines];
    }
    const stack = [];
    for (const key of MATERIAL_ORDER) {
      const items = buckets[key];
      if (!items.length) continue;
      const meta = materialMeta(key, separate);
      const hidden = key === 'fills' && !separate && Boolean(hideColors);
      stack.push(...psdFolder(meta.name, meta.label, items, { hidden, opened: key === 'lines' && openLines }));
    }
    return stack;
  }

  function organizePsd({ image, penLayers, otherLayers, originalLayer, paperLayer, separate, hideColors = false,
    organization, penByPanel = null }) {
    const org = normalizeOrganization(organization, image.width, image.height);
    if (!org) return null;

    let body = [];
    if (org.mode === 'materials') {
      body = groupIntoMaterialsPsd(penLayers, otherLayers, { separate, hideColors, openLines: true });
    } else {
      const panelMap = buildPanelMap(org.panels, image.width, image.height);
      const perPanelPen = new Map();
      const perPanelOther = new Map();
      const ensure = id => {
        if (!perPanelPen.has(id)) perPanelPen.set(id, []);
        if (!perPanelOther.has(id)) perPanelOther.set(id, []);
      };
      for (const id of panelMap.panelIds) ensure(id);

      if (penByPanel) {
        for (const [id, layers] of penByPanel) {
          ensure(id);
          perPanelPen.get(id).push(...layers);
        }
      } else {
        for (const penLayer of penLayers) {
          for (const [id, piece] of splitRasterLayer(panelMap, penLayer)) {
            ensure(id);
            perPanelPen.get(id).push(piece);
          }
        }
      }
      for (const layer of otherLayers) {
        for (const [id, piece] of splitRasterLayer(panelMap, layer)) {
          ensure(id);
          perPanelOther.get(id).push(piece);
        }
      }

      // Display ページ共通 at top (so crossing strokes paint above panels), then 01コマ目..NNコマ目.
      const order = [];
      if ((perPanelPen.get(0)?.length || 0) + (perPanelOther.get(0)?.length || 0) > 0) order.push(0);
      for (const id of panelMap.panelIds) order.push(id);

      for (const id of order) {
        let pPen = perPanelPen.get(id) || [];
        const pOther = perPanelOther.get(id) || [];
        if (id > 0 && !pPen.length && !pOther.length) {
          // Keep every requested panel folder non-empty and immediately editable.
          pPen = [{ name: 'Pen', label: separate ? '主線' : 'ペン', left: 0, top: 0, width: 0, height: 0,
            pixels: new Uint8Array(0), materialGroup: 'lines' }];
        }
        const children = groupIntoMaterialsPsd(pPen, pOther, { separate, hideColors, openLines: false });
        body.push(...psdFolder(panelAsciiName(id), panelName(id), children, { opened: false }));
      }
    }

    const stack = [...body];
    if (originalLayer) stack.push(originalLayer);
    if (paperLayer) stack.push(paperLayer);

    if (stack.length > MAX_PSD_LAYERS) {
      throw new Error('レイヤー数が上限（' + MAX_PSD_LAYERS + '）を超えています。コマ数や色数を減らすか、「フォルダー分けなし」を選んでください。');
    }
    const totalBytes = stack.reduce((sum, l) => sum + (l.pixels?.byteLength || 0), 0);
    if (totalBytes > MAX_LAYER_BYTES) {
      throw new Error('保存レイヤーの容量上限です。プレビュー寸法か「フォルダー分けなし」を選んでください。');
    }
    let activeLayer = stack.findIndex(layer => layer.penContours);
    if (activeLayer < 0) activeLayer = stack.findIndex(layer => !layer.divider);
    if (activeLayer < 0) activeLayer = 0;
    return { stack, activeLayer };
  }

  // Pre-check CLIP organized layer count and raster pixel budget before uploading.
  function checkClipBudget(stack, width, height, normalizedOrg) {
    if (!normalizedOrg) return;
    const middle = stack.slice(1, -2);
    const separate = Number.isInteger(stack[0]?.id) && stack[0]?.name === 'Ink';
    if (normalizedOrg.mode === 'materials') {
      const groups = new Set(['lines']);
      let rasterPixels = 2 * width * height; // paper + source
      for (const layer of middle) {
        groups.add(materialKey(layer, separate));
        rasterPixels += layer.width * layer.height;
      }
      // paper + source + material folders + pen vector + optional residual + middle layers
      const projected = 2 + groups.size + 1 + middle.length;
      if (projected > MAX_CLIP_LAYERS) {
        throw new Error('レイヤー数が上限（' + MAX_CLIP_LAYERS + '）を超えています。色数を減らすか、「フォルダー分けなし」を選んでください。 / Layer count exceeds limit. Choose No folders or fewer colors.');
      }
      if (rasterPixels > MAX_CLIP_RASTER_PIXELS) {
        throw new Error('CLIP保存のレイヤー容量上限を超えています。プレビュー寸法を選ぶか、「フォルダー分けなし」を選んでください。 / CLIP layer capacity exceeds limit. Choose Preview size or No folders.');
      }
      return;
    }
    const panelMap = buildPanelMap(normalizedOrg.panels, width, height);
    const { map } = panelMap;
    const panelCount = panelMap.panelIds.length;
    const groupsByPanel = Array.from({ length: panelCount + 1 }, () => new Set());
    let layerCount = 2; // paper + source
    let rasterPixels = 2 * width * height; // paper + source
    // Count middle layers split per panel using tight bounding boxes.
    for (const layer of middle) {
      const { left = 0, top = 0, width: lw, height: lh, pixels } = layer;
      const key = materialKey(layer, separate);
      const boxes = new Map();
      for (let y = 0; y < lh; y++) {
        const mapRow = (y + top) * width + left;
        const srcRow = y * lw;
        for (let x = 0; x < lw; x++) {
          if (!pixels[(srcRow + x) * 4 + 3]) continue;
          const id = map[mapRow + x];
          let box = boxes.get(id);
          if (!box) {
            box = { x0: x, y0: y, x1: x, y1: y };
            boxes.set(id, box);
          } else {
            if (x < box.x0) box.x0 = x;
            if (x > box.x1) box.x1 = x;
            if (y > box.y1) box.y1 = y;
          }
        }
      }
      for (const [id, box] of boxes) {
        groupsByPanel[id].add(key);
        layerCount++;
        rasterPixels += (box.x1 - box.x0 + 1) * (box.y1 - box.y0 + 1);
      }
    }
    // Check ink pixels per panel (minimum 1 line layer per panel that has ink; empty panels get 1 editable vector layer).
    const inkLayer = stack[0];
    if (inkLayer?.pixels) {
      const inkPixels = inkLayer.pixels;
      for (let i = 0; i < width * height; i++) {
        if (inkPixels[i * 4 + 3]) groupsByPanel[map[i]].add('lines');
      }
    }
    for (let id = 0; id <= panelCount; id++) {
      const groups = groupsByPanel[id];
      if (id === 0 && !groups.size) continue;
      if (id > 0 && !groups.size) groups.add('lines');
      layerCount += 1 + groups.size + (groups.has('lines') ? 1 : 0);
    }
    if (layerCount > MAX_CLIP_LAYERS) {
      throw new Error('レイヤー数が上限（' + MAX_CLIP_LAYERS + '）を超えています。コマ数や色数を減らすか、「素材別フォルダー」「フォルダー分けなし」を選んでください。 / Layer count exceeds limit.');
    }
    if (rasterPixels > MAX_CLIP_RASTER_PIXELS) {
      throw new Error('CLIP保存のレイヤー容量上限を超えています。プレビュー寸法を選ぶか、コマ数や色数を減らす、または「素材別フォルダー」「フォルダー分けなし」を選んでください。 / CLIP layer capacity exceeds limit.');
    }
  }

  const api = {
    MAX_PANELS,
    MAX_PSD_LAYERS,
    MAX_LAYER_BYTES,
    MAX_CLIP_LAYERS,
    MAX_CLIP_RASTER_PIXELS,
    STROKE_AA_MARGIN,
    COMMON_NAME,
    MATERIAL_ORDER,
    SEPARATION_GROUP,
    panelName,
    panelAsciiName,
    materialMeta,
    materialKey,
    escapeXml,
    svgLayer,
    normalizeOrganization,
    scalePanels,
    buildPanelMap,
    strokeOwner,
    splitRasterLayer,
    splitInkMask,
    rasterInkFallbacks,
    offsetContours,
    psdFolder,
    sortSeparationTopToBottom,
    organizePsd,
    checkClipBudget,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NazoriOrganize = api;
})(globalThis);
