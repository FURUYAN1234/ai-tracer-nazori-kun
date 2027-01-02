// Shared Windows vector output. The local CLIP fitter owns stroke extraction.
// Keep the static Web app independent of the loopback runtime.
(function (root) {
  'use strict';
  const node = typeof module!=='undefined' && module.exports;
  const E = node ? require('./engine.js') : root.KomaEngine;
  const fitter = node ? require('./contour-fit.js') : root.NazoriContours;
  const S = node ? require('./separation.js') : root.NazoriSeparation;
  const svg = node ? require('./layered-svg.js') : root.NazoriSvg;
  const encode = node ? require('./psd.js') : root.KomaPSD;
  const org = node ? require('./layer-organize.js') : root.NazoriOrganize;
  const edgeLimit = 1500000;
  const fmt = n => String(Math.round(n * 1000) / 1000);

  async function fit(image, layers, convert) {
    const payload = await E.clipPayload(image, layers);
    let response;
    try {
      response = convert ? await convert(payload) : await fetch('/vector-ink', {
        method: 'POST', body: payload, signal: AbortSignal.timeout(135000),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
        throw new Error('線の解析が時間内に終わりませんでした。プレビュー寸法でお試しください。 / Stroke fitting timed out. Try Preview size.');
      }
      throw error;
    }
    if (!response.ok) {
      const errors = {
        413: '容量上限です。プレビュー寸法を選んでください。 / Use Preview size.',
        422: '線が複雑すぎます。 / Ink too complex. Try Preview size.',
        429: '別の線を解析中です。 / Another export is in progress.',
        503: '起動バッチから再起動してください。 / Reopen start_nazori.bat.',
        504: '線の解析が時間内に終わりませんでした。プレビュー寸法でお試しください。 / Stroke fitting timed out. Try Preview size.',
      };
      throw new Error(errors[response.status] || '線の解析に失敗しました。 / Stroke fitting failed.');
    }
    const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const size = new DataView(data).getUint32(0, true);
    const {width,height,planes,strokes} = JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,size)));
    if (width !== image.width || height !== image.height || planes[0] !== 0) throw Error('Invalid ink dimensions');
    let offset = 4 + size;
    for (const index of planes) {
      const layer = layers[index];
      const alpha = new Uint8Array(data, offset, layer.width * layer.height);
      offset += alpha.length;
      if (!index) continue; // Preserve original ink for colour underlap.
      for (let i=0; i<alpha.length; i++) layer.pixels[i*4+3] = alpha[i];
    }
    if (offset !== data.byteLength) throw Error('Invalid ink planes');
    const residual = new Uint8Array(data, 4+size, width*height);
    return {strokes,residual};
  }

  // Sweep the two sides in opposite directions. Round caps are two
  // quadratics each so the SVG outline and native PSD knots agree.
  function outline(points) {
    const pair = (x,y) => fmt(x)+' '+fmt(y);
    const side = [], back = [], n = points.length;
    const tangents = [];
    for (let i=0; i<n; i++) {
      const a=points[Math.max(0,i-1)], b=points[Math.min(n-1,i+1)];
      const {x,y,r}=points[i];
      const norm=Math.hypot(b.x-a.x,b.y-a.y) || 1;
      const u=r*(b.x-a.x)/norm, v=r*(b.y-a.y)/norm;
      tangents.push([u,v]);
      side.push(pair(x+v,y-u));
      back.push(pair(x-v,y+u));
    }
    function cap(i, sign, end) {
      const {x,y}=points[i], [u,v]=tangents[i];
      return 'Q'+pair(x+sign*(u+v), y+sign*(v-u))+' '+pair(x+sign*u,y+sign*v)
        +'Q'+pair(x+sign*(u-v),y+sign*(v+u))+' '+end;
    }
    return 'M'+side.join('L')+cap(n-1,1,back[n-1])+back.slice(0,-1).reverse().map(p=>'L'+p).join('')
      +cap(0,-1,side[0])+'Z';
  }

  function geometry(image, {strokes,residual}) {
    const {width,height}=image;
    const ink=Uint8Array.from(residual, a=>255-a);
    const rings=E.vectorContours({width,height,ink},192,edgeLimit);
    const groups=new Map();
    for (const [level,line] of strokes) {
      const points=line.map(([x,y,r])=>({x,y,r}));
      if (points.length < 2 || !points.every(p=>Number.isFinite(p.x+p.y+p.r) && p.r>0))
        throw Error('Invalid stroke');
      if (!groups.has(level)) groups.set(level,[]);
      groups.get(level).push({points,path:outline(points),combine:true});
    }
    return {rings,groups,residual};
  }

  function svgInk({rings,groups},variable,idPrefix='') {
    const definitions=[], paths=[];
    if (rings.length) paths.push('<path id="'+idPrefix+'ink-outlines" fill-rule="nonzero" d="'+E.contourPathData(rings)+'"/>');
    let id=0;
    for (const [level,lines] of groups) for (const {points,path} of lines) {
      id++;
      let effect='';
      if (variable) {
        const {center}=fitter.fitStroke(points,true);
        const offsets=points.map((p,i)=>fmt(Math.max(.01,Math.min(i,points.length-1.01)))+','+fmt(p.r)).join(' | ');
        definitions.push('<inkscape:path-effect id="'+idPrefix+'width-'+id+'" effect="powerstroke" is_visible="true" lpeversion="1" offset_points="'
          +offsets+'" sort_points="true" interpolator_type="CentripetalCatmullRom" interpolator_beta="0.5"'
          +' start_linecap_type="round" end_linecap_type="round" linejoin_type="bevel" miter_limit="4"/>');
        effect=' inkscape:original-d="'+center+'" inkscape:path-effect="#'+idPrefix+'width-'+id+'"';
      }
      paths.push('<path id="'+idPrefix+'stroke-'+id+'" fill-opacity="'+level/4+'"'+effect+' d="'+path+'"/>');
    }
    return {definitions:definitions.join(''), paths:paths.join('')};
  }

  // Node has no canvas. Rasterize the compatibility preview from the same
  // variable-width samples; Photoshop edits the native mask in either case.
  function paintStroke(pixels,width,height,points,offsetX=0,offsetY=0) {
    for (let j=1;j<points.length;j++) {
      const a=points[j-1], b=points[j], dx=b.x-a.x, dy=b.y-a.y;
      const den=dx*dx+dy*dy || 1, r=Math.max(a.r,b.r)+.5;
      const right=Math.min(width,Math.ceil(Math.max(a.x,b.x)+r-offsetX));
      const bottom=Math.min(height,Math.ceil(Math.max(a.y,b.y)+r-offsetY));
      for (let y=Math.max(0,Math.floor(Math.min(a.y,b.y)-r-offsetY));y<bottom;y++) {
        for (let x=Math.max(0,Math.floor(Math.min(a.x,b.x)-r-offsetX));x<right;x++) {
          const u=x+offsetX+.5-a.x, v=y+offsetY+.5-a.y, t=Math.min(1,Math.max(0,(u*dx+v*dy)/den));
          const coverage=a.r+t*(b.r-a.r)+.5-Math.hypot(u-t*dx,v-t*dy);
          const p=4*(y*width+x)+3;
          pixels[p]=Math.max(pixels[p],255*coverage);
        }
      }
    }
  }

  function strokeBounds(lines,width,height) {
    let x0=width, y0=height, x1=0, y1=0;
    for (const {points} of lines) for (const {x,y,r} of points) {
      const pad=r+1;
      x0=Math.min(x0,Math.floor(x-pad)); y0=Math.min(y0,Math.floor(y-pad));
      x1=Math.max(x1,Math.ceil(x+pad)); y1=Math.max(y1,Math.ceil(y+pad));
    }
    x0=Math.max(0,x0); y0=Math.max(0,y0); x1=Math.min(width,x1); y1=Math.min(height,y1);
    return x1>x0 && y1>y0 ? {left:x0,top:y0,width:x1-x0,height:y1-y0} : {left:0,top:0,width:0,height:0};
  }

  // Partition residual alpha into disjoint vector-contour core (+ immediate 8-neighbor AA fringe)
  // and standalone faint residual pixels (0 < alpha < 64) that cannot be represented by threshold-192 contours.
  function partitionResidual(residual,width,height,panelMap=null) {
    const core=new Uint8Array(residual.length);
    const faint=new Uint8Array(residual.length);
    const map=panelMap?.map ?? null;
    for (let y=0;y<height;y++) {
      const row=y*width;
      const y0=Math.max(0,y-1), y1=Math.min(height-1,y+1);
      for (let x=0;x<width;x++) {
        const i=row+x, a=residual[i];
        if (!a) continue;
        if (a>=64) { core[i]=a; continue; }
        const owner=map ? map[i] : 0;
        const x0=Math.max(0,x-1), x1=Math.min(width-1,x+1);
        let nearCore=false;
        for (let ny=y0;ny<=y1 && !nearCore;ny++) {
          const nrow=ny*width;
          for (let nx=x0;nx<=x1;nx++) {
            const ni=nrow+nx;
            if (residual[ni]>=64 && (!map || map[ni]===owner)) { nearCore=true; break; }
          }
        }
        if (nearCore) core[i]=a;
        else faint[i]=a;
      }
    }
    return {core,faint};
  }

  function trimRgba(pixels,left,top,width,height) {
    let x0=width, y0=height, x1=-1, y1=-1;
    for (let y=0;y<height;y++) {
      const row=y*width;
      for (let x=0;x<width;x++) {
        if (!pixels[(row+x)*4+3]) continue;
        if (x<x0) x0=x; if (x>x1) x1=x;
        if (y<y0) y0=y; if (y>y1) y1=y;
      }
    }
    if (x1<x0) return {left,top,width:0,height:0,pixels:new Uint8ClampedArray(0)};
    if (x0===0 && y0===0 && x1===width-1 && y1===height-1) return {left,top,width,height,pixels};
    const cw=x1-x0+1, ch=y1-y0+1;
    const out=new Uint8ClampedArray(cw*ch*4);
    for (let y=y0;y<=y1;y++) {
      const src=(y*width+x0)*4;
      out.set(pixels.subarray(src,src+cw*4),(y-y0)*cw*4);
    }
    return {left:left+x0,top:top+y0,width:cw,height:ch,pixels:out};
  }

  function cropAlphaLayer(alpha,width,height) {
    let x0=width, y0=height, x1=-1, y1=-1;
    for (let y=0;y<height;y++) {
      const row=y*width;
      for (let x=0;x<width;x++) {
        if (!alpha[row+x]) continue;
        if (x<x0) x0=x; if (x>x1) x1=x;
        if (y<y0) y0=y; if (y>y1) y1=y;
      }
    }
    if (x1<x0) return null;
    const cw=x1-x0+1, ch=y1-y0+1;
    const pixels=new Uint8ClampedArray(cw*ch*4);
    for (let y=y0;y<=y1;y++) {
      const srcRow=y*width, dstRow=(y-y0)*cw;
      for (let x=x0;x<=x1;x++) pixels[(dstRow+x-x0)*4+3]=alpha[srcRow+x];
    }
    return {left:x0,top:y0,width:cw,height:ch,pixels};
  }

  function splitGeometryByPanels(image,{groups,residual},panelMap) {
    const {width,height}=image;
    const perPanel=new Map();
    const ensure=id=>{
      if (!perPanel.has(id)) perPanel.set(id,{rings:[],groups:new Map(),residualBox:null,residualFallback:null});
      return perPanel.get(id);
    };
    for (const [level,lines] of groups) {
      for (const line of lines) {
        const owner=org.strokeOwner(panelMap,line.points);
        const bucket=ensure(owner).groups;
        if (!bucket.has(level)) bucket.set(level,[]);
        bucket.get(level).push(line);
      }
    }
    const {core,faint}=partitionResidual(residual,width,height,panelMap);
    const ink=Uint8Array.from(core,a=>255-a);
    const faintRgba=new Uint8ClampedArray(width*height*4);
    for (let i=0;i<faint.length;i++) faintRgba[i*4+3]=faint[i];
    const faintPieces=org.splitRasterLayer(panelMap,{left:0,top:0,width,height,pixels:faintRgba});
    const pieces=org.splitInkMask(panelMap,{width,height,ink},192);
    let remaining=edgeLimit;
    for (const [id,sub] of pieces) {
      const localRings=E.vectorContours(sub,192,remaining);
      remaining-=localRings.reduce((sum,ring)=>sum+ring.length,0);
      if (!localRings.length) continue;
      const entry=ensure(id);
      entry.rings=org.offsetContours(localRings,sub.left,sub.top);
      entry.residualBox=sub;
    }
    for (const [id,piece] of faintPieces) {
      ensure(id).residualFallback=piece;
    }
    return perPanel;
  }

  function psd(image,layers,geometryData,separate,organization=null) {
    const {width,height}=image;
    const {groups,rings,residual}=geometryData;
    const normalized=organization && organization.mode!=='legacy'
      ? org.normalizeOrganization(organization,width,height) : null;
    const ctx=node ? null : new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
    const fullSplit=normalized?.mode==='panels' ? null : partitionResidual(residual,width,height,null);
    const fullFaintCrop=fullSplit ? cropAlphaLayer(fullSplit.faint,width,height) : null;
    function renderShapeLayer(contours,opacity,label,bounds=null,residualBox=null) {
      if (!contours.length) return null;
      const left=bounds?.left ?? 0, top=bounds?.top ?? 0;
      const w=bounds?.width ?? width, h=bounds?.height ?? height;
      if (!w || !h) return null;
      let pixels;
      if (node) {
        pixels=new Uint8ClampedArray(w*h*4);
        if (residualBox) {
          for (let i=0;i<residualBox.ink.length;i++) pixels[4*i+3]=255-residualBox.ink[i];
        } else if (contours===rings) {
          const src=fullSplit ? fullSplit.core : residual;
          for (let i=0;i<src.length;i++) pixels[4*i+3]=src[i];
        } else for (const {points} of contours) paintStroke(pixels,w,h,points,left,top);
      } else {
        const surface=bounds ? new OffscreenCanvas(w,h) : null;
        const target=surface ? surface.getContext('2d',{willReadFrequently:true}) : ctx;
        target.clearRect(0,0,w,h);
        target.save();
        if (left || top) target.translate(-left,-top);
        if (residualBox || contours===rings) target.fill(new Path2D(E.contourPathData(contours)));
        else for (const {path} of contours) target.fill(new Path2D(path));
        target.restore();
        pixels=target.getImageData(0,0,w,h).data;
      }
      const trimmed=trimRgba(pixels,left,top,w,h);
      return {...layers[0],label,...trimmed,opacity,penContours:contours};
    }

    if (!normalized) {
      const stack=E.makeVectorPsd(image,layers,null,[]).stack;
      stack.shift();
      if (separate) stack.splice(0, stack.length-2, ...layers.slice(1,-1));
      const strokeLayers=[];
      for (const [level,lines] of [...groups].sort(([a],[b])=>b-a)) {
        const layer=renderShapeLayer(lines,Math.round(level*255/4),'線（ベクター） '+level*25+'%');
        if (layer) strokeLayers.push(layer);
      }
      const ringLayer=renderShapeLayer(rings,255,'残りの輪郭（ベクター）');
      const faintLayer=fullFaintCrop
        ? {...layers[0],...fullFaintCrop,label:'線の淡い部分（ラスター）',opacity:255,penContours:null}
        : null;
      // Keep highest opacity strokes on top and residual outlines/faint fallback below them.
      stack.unshift(...strokeLayers,...(ringLayer?[ringLayer]:[]),...(faintLayer?[faintLayer]:[]));
      const flat=S.render(width,height,stack);
      return new Blob(encode(image,stack,flat,0),{type:'image/vnd.adobe.photoshop'});
    }

    const original={name:'Original',label:'元絵',top:0,left:0,width,height,hidden:true,
      pixels:image.sourceRgba ?? image.rgba};
    const otherLayers=layers.slice(1,-1);
    const paperLayer=layers.at(-1);

    if (normalized.mode==='materials') {
      const penLayers=[];
      for (const [level,lines] of [...groups].sort(([a],[b])=>b-a)) {
        const layer=renderShapeLayer(lines,Math.round(level*255/4),'線（ベクター） '+level*25+'%');
        if (layer) penLayers.push(layer);
      }
      const ringLayer=renderShapeLayer(rings,255,'残りの輪郭（ベクター）');
      if (ringLayer) penLayers.push(ringLayer);
      if (fullFaintCrop) {
        penLayers.push({...layers[0],...fullFaintCrop,label:'線の淡い部分（ラスター）',opacity:255,penContours:null});
      }
      const organized=org.organizePsd({
        image,penLayers,otherLayers,originalLayer:original,paperLayer,separate,hideColors:false,organization:normalized,
      });
      const flat=S.render(width,height,organized.stack);
      return new Blob(encode(image,organized.stack,flat,organized.activeLayer),{type:'image/vnd.adobe.photoshop'});
    }

    const panelMap=org.buildPanelMap(normalized.panels,width,height);
    const split=splitGeometryByPanels(image,geometryData,panelMap);
    const penByPanel=new Map();
    for (const [id,data] of split) {
      const panelShapes=[];
      for (const [level,lines] of [...data.groups].sort(([a],[b])=>b-a)) {
        const bounds=strokeBounds(lines,width,height);
        const layer=renderShapeLayer(lines,Math.round(level*255/4),'線（ベクター） '+level*25+'%',bounds);
        if (layer) panelShapes.push(layer);
      }
      if (data.rings.length && data.residualBox) {
        const {left,top,width:rw,height:rh}=data.residualBox;
        const layer=renderShapeLayer(data.rings,255,'残りの輪郭（ベクター）',{left,top,width:rw,height:rh},data.residualBox);
        if (layer) panelShapes.push(layer);
      }
      if (data.residualFallback) {
        panelShapes.push({...layers[0],...data.residualFallback,label:'線の淡い部分（ラスター）',opacity:255,penContours:null});
      }
      if (panelShapes.length) penByPanel.set(id,panelShapes);
    }
    const organized=org.organizePsd({
      image,penLayers:[],otherLayers,originalLayer:original,paperLayer,separate,hideColors:false,
      organization:normalized,penByPanel,
    });
    const flat=S.render(width,height,organized.stack);
    return new Blob(encode(image,organized.stack,flat,organized.activeLayer),{type:'image/vnd.adobe.photoshop'});
  }

  async function exportInk(image,layers,type,separate,includeFills,source,prepared,organization=null) {
    const geometryData=prepared ?? geometry(image,await fit(image,layers));
    if (type==='vector-psd') return psd(image,layers,geometryData,separate,organization);
    const variable=type==='layered-svg';
    const {width,height}=image;
    const normalized=organization && organization.mode!=='legacy'
      ? org.normalizeOrganization(organization,width,height) : null;
    async function toPng(w,h,pixels) {
      if (node) {
        if (source?.toPng) return source.toPng(w,h,pixels);
        if (source?.sourcePng && pixels===(image.sourceRgba??image.rgba)) return source.sourcePng;
        return 'data:image/png;base64,' + require('./png.cjs').encode(w,h,pixels).toString('base64');
      }
      if (source?.sourcePng && pixels===image.sourceRgba) return svg.pngBlobDataUrl(source.sourcePng);
      const canvas=new OffscreenCanvas(w,h);
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels),w,h),0,0);
      return svg.pngBlobDataUrl(await canvas.convertToBlob());
    }
    let fitted;
    if (normalized?.mode==='panels' && (separate || variable)) {
      const panelMap=org.buildPanelMap(normalized.panels,width,height);
      const split=splitGeometryByPanels(image,geometryData,panelMap);
      fitted=new Map();
      for (const [id,data] of split) fitted.set(id,svgInk(data,variable,'p'+id+'-'));
    } else {
      fitted=svgInk(geometryData,variable);
    }
    let xml;
    if (separate) xml=await S.svg(E,svg,image,{layers},toPng,variable,fitted,normalized);
    else if (variable) {
      const png=await toPng(width,height,image.sourceRgba??image.rgba);
      xml=svg.makeLayeredSvg(E,image,192,layers,png,includeFills,edgeLimit,fitted,normalized);
    } else {
      xml='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height
        +'"><g id="colors" fill-rule="nonzero">'+E.svgColorPaths(layers,edgeLimit)+'</g><g id="pen" fill="black">'+fitted.paths+'</g></svg>';
    }
    return new Blob([xml],{type:'image/svg+xml'});
  }

  const api={outline,geometry,svgInk,splitGeometryByPanels,exportInk,fit};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else root.NazoriVector=api;
})(globalThis);
