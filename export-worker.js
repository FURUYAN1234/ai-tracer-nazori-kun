'use strict';
const dependencies = ['contour-fit.js', 'engine.js', 'layer-organize.js', 'separation.js', 'layered-svg.js', 'psd.js', 'raster-source.js', 'vector-ink.js'];
importScripts(...dependencies.map(file => file + self.location.search));

const engine = self.KomaEngine;
const raster = self.NazoriRaster;
const limits = { edges: 1_500_000, regions: 150_000, layerBytes: 240 * 1024 * 1024 };

self.onmessage = async ({ data: { file, precision, separate, preview, originalWidth, originalHeight, panel, roles, threshold, pen, strength, mode, type, variant, organization } }) => {
  try {
    const { width, height } = preview || await raster.inspectFile(file);
    if (!raster.canExportOriginal(width, height)) throw new Error('元寸保存は1,600万画素以下です。');
    const bitmap = preview ? null : await createImageBitmap(file);
    const surface = new OffscreenCanvas(originalWidth, originalHeight);
    const ctx = surface.getContext('2d', { willReadFrequently: true });
    if (preview) ctx.putImageData(new ImageData(preview.rgba,width,height),0,0);
    else try {
      if (bitmap.width !== originalWidth || bitmap.height !== originalHeight)
        throw new Error('原本の寸法が一致しません。画像を取り込み直してください。');
      ctx.drawImage(bitmap, 0, 0);
    } finally {
      bitmap.close();
    }
    const org = organization && organization.mode !== 'legacy' ? organization : null;
    if (separate) {
      const S = self.NazoriSeparation;
      const image = engine.inspectRaster(ctx.getImageData(0,0,width,height).data,width,height);
      const result = S.prepare(engine,image,threshold);
      if (type === 'preview') {
        self.postMessage({ result });
        return;
      }
      const source = preview || await raster.readPngSource(file,width,height,type==='svg'||type==='layered-svg');
      if (source?.sourceRgba) image.sourceRgba = source.sourceRgba;
      let blob;
      if (precision && ['svg','layered-svg','vector-psd'].includes(type)) {
        blob = await self.NazoriVector.exportInk(image, result.layers, type, true, true, source, null, org);
      } else if (type === 'clip') blob=await engine.clipPayload(image,result.layers,false,org);
      else if (type === 'psd'||type === 'vector-psd') {
        blob=new Blob(S.psd(engine,self.KomaPSD,image,result,type==='vector-psd',org),{type:'image/vnd.adobe.photoshop'});
      } else if(type==='svg'||type==='layered-svg') {
        const toPng=async (w,h,pixels)=>{
          if (source?.sourcePng && pixels===image.sourceRgba) return self.NazoriSvg.pngBlobDataUrl(source.sourcePng);
          const layer=new OffscreenCanvas(w,h);
          layer.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels),w,h),0,0);
          return self.NazoriSvg.pngBlobDataUrl(await layer.convertToBlob());
        };
        blob=new Blob([await S.svg(engine,self.NazoriSvg,image,result,toPng,type==='layered-svg',null,org)],{type:'image/svg+xml'});
      } else throw new Error('Unsupported layer format');
      self.postMessage({blob,stats:result.stats});
      return;
    }
    if (mode === 'source') {
      self.postMessage({ blob: await surface.convertToBlob({ type: 'image/png' }) });
      return;
    }

    const image = engine.inspectRaster(ctx.getImageData(0, 0, originalWidth, originalHeight).data,
      originalWidth, originalHeight, panel.palette);
    const edits = raster.scaleEdits(panel, image.width, image.height);
    const { contours, rebuilt } = engine.rebuildInk(image, threshold, limits.edges);
    const styled = engine.stylizeInk(rebuilt, pen, strength / 100);
    const shape = { width: image.width, height: image.height };
    let blob;
    if (precision && ['svg','layered-svg','vector-psd'].includes(type)) {
      const layout = engine.segment(image, threshold, edits.barriers, limits.regions);
      const assignments = engine.resolveColors(layout, edits.markers, panel.sourceRoles);
      const selected = mode === 'ink' ? [] : roles.map(role => ({ ...role, hex: role[mode] }));
      const base = engine.makeLayers(styled, layout, assignments, selected, limits.layerBytes - image.rgba.byteLength);
      const source = preview || await raster.readPngSource(file,width,height,type === 'layered-svg');
      if (source?.sourceRgba) image.sourceRgba = source.sourceRgba;
      blob = await self.NazoriVector.exportInk(image, base, type, false, mode !== 'ink', source, null, org);
    } else if (type === 'json') {
      const inkContours = pen === 'original' ? contours : engine.traceInk(styled, 192, limits.edges);
      const data = { format: 'nazori-coordinates/1', units: 'px', origin: 'top-left', ...shape, pen, strength,
        inkContours: inkContours.map(({ points }) => ({ closed: true, points })),
        replayContours: [...contours].sort((a, b) => b.length - a.length)
          .map(({ points, length }) => ({ closed: true, length, points })),
        marks: edits.markers, sourceRoles: panel.sourceRoles, colorGroups: roles, separators: edits.barriers };
      blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    } else if (type === 'layered-svg') {
      let colors = [];
      if (mode !== 'ink') {
        const layout = engine.segment(image, threshold, edits.barriers, limits.regions);
        const assignments = engine.resolveColors(layout, edits.markers, panel.sourceRoles);
        colors = engine.makeLayers(styled, layout, assignments,
          roles.map(role => ({ ...role, hex: role[mode] })), limits.layerBytes);
      }
      const png = await self.NazoriSvg.pngBlobDataUrl(await surface.convertToBlob({ type: 'image/png' }));
      const xml = self.NazoriSvg.makeLayeredSvg(engine, pen === 'original' ? image : styled,
        pen === 'original' ? threshold : 192, colors, png, mode !== 'ink', limits.edges, null, org);
      blob = new Blob([xml], { type: 'image/svg+xml' });
    } else if (type === 'svg' && mode === 'ink') {
      const paths = engine.vectorContours(styled, 192, limits.edges);
      blob = new Blob([engine.makeSvg(shape, paths, [])], { type: 'image/svg+xml' });
    } else {
      const colorMode = mode === 'ink' && (type === 'psd' || type === 'clip') ? variant : mode;
      const layout = colorMode === 'ink'
        ? { labels: new Int32Array(styled.ink.length), regions: [] }
        : engine.segment(image, threshold, edits.barriers, limits.regions);
      const assignments = colorMode === 'ink' ? new Map() : engine.resolveColors(layout, edits.markers, panel.sourceRoles);
      const selected = colorMode === 'ink' ? [] : roles.map(role => ({ ...role, hex: role[colorMode] }));
      const colors = mode === 'ink' ? {} : Object.fromEntries(selected.filter(role => !role.hidden).map(role => [role.id, role.hex]));
      if (type === 'svg') {
        const paths = engine.vectorContours(styled, 192, limits.edges);
        const stack = engine.makeLayers(styled, layout, assignments, selected, limits.layerBytes);
        blob = new Blob([engine.makeSvg(shape, paths, stack, limits.edges)], { type: 'image/svg+xml' });
      } else if (type === 'clip') {
        const base = engine.makeLayers(styled, layout, assignments, selected, limits.layerBytes - image.rgba.byteLength);
        const source = await raster.readPngSource(file, width, height);
        blob = await engine.clipPayload({ ...image, ...source }, base, mode === 'ink', org);
      } else if (type === 'vector-psd') {
        const paths = engine.vectorContours(styled, 192, limits.edges);
        const base = engine.makeLayers(styled, layout, assignments, selected, limits.layerBytes - image.rgba.byteLength);
        const source = await raster.readPngSource(file, width, height);
        const rendered = engine.paint(styled, layout, assignments, colors);
        const { stack, flat, activeLayer } = engine.makeVectorPsd({ ...image, ...source }, base, rendered, paths, org, styled, 192, limits.edges);
        blob = new Blob(self.KomaPSD(shape, stack, flat, activeLayer), { type: 'image/vnd.adobe.photoshop' });
      } else if (type === 'psd') {
        const base = engine.makeLayers(styled, layout, assignments, selected, limits.layerBytes);
        const stack = engine.rasterPsdLayers(base, mode === 'ink', org);
        const flat = engine.paint(styled, layout, assignments, colors);
        blob = new Blob(self.KomaPSD(shape, stack, flat), { type: 'image/vnd.adobe.photoshop' });
      } else {
        ctx.putImageData(new ImageData(engine.paint(styled, layout, assignments, colors), image.width, image.height), 0, 0);
        blob = await surface.convertToBlob({ type: 'image/png' });
      }
    }
    self.postMessage({ blob });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
