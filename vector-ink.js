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
  const edgeLimit = 1500000;
  const fmt = n => String(Math.round(n * 1000) / 1000);

  async function fit(image, layers, convert) {
    const payload = await E.clipPayload(image, layers);
    const response = convert ? await convert(payload) : await fetch('/vector-ink', {
      method: 'POST', body: payload, signal: AbortSignal.timeout(135000),
    });
    if (!response.ok) {
      const errors = {
        413: '容量上限です。プレビュー寸法を選んでください。 / Use Preview size.',
        422: '線が複雑すぎます。 / Ink too complex. Try Preview size.',
        429: '別の線を解析中です。 / Another export is in progress.',
        503: '起動バッチから再起動してください。 / Reopen start_nazori.bat.',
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

  function svgInk({rings,groups},variable) {
    const definitions=[], paths=[];
    if (rings.length) paths.push('<path id="ink-outlines" fill-rule="nonzero" d="'+E.contourPathData(rings)+'"/>');
    let id=0;
    for (const [level,lines] of groups) for (const {points,path} of lines) {
      id++;
      let effect='';
      if (variable) {
        const {center}=fitter.fitStroke(points,true);
        const offsets=points.map((p,i)=>fmt(Math.max(.01,Math.min(i,points.length-1.01)))+','+fmt(p.r)).join(' | ');
        definitions.push('<inkscape:path-effect id="width-'+id+'" effect="powerstroke" is_visible="true" lpeversion="1" offset_points="'
          +offsets+'" sort_points="true" interpolator_type="CentripetalCatmullRom" interpolator_beta="0.5"'
          +' start_linecap_type="round" end_linecap_type="round" linejoin_type="bevel" miter_limit="4"/>');
        effect=' inkscape:original-d="'+center+'" inkscape:path-effect="#width-'+id+'"';
      }
      paths.push('<path id="stroke-'+id+'" fill-opacity="'+level/4+'"'+effect+' d="'+path+'"/>');
    }
    return {definitions:definitions.join(''), paths:paths.join('')};
  }

  // Node has no canvas. Rasterize the compatibility preview from the same
  // variable-width samples; Photoshop edits the native mask in either case.
  function paintStroke(pixels,width,height,points) {
    for (let j=1;j<points.length;j++) {
      const a=points[j-1], b=points[j], dx=b.x-a.x, dy=b.y-a.y;
      const den=dx*dx+dy*dy || 1, r=Math.max(a.r,b.r)+.5;
      const right=Math.min(width,Math.ceil(Math.max(a.x,b.x)+r));
      const bottom=Math.min(height,Math.ceil(Math.max(a.y,b.y)+r));
      for (let y=Math.max(0,Math.floor(Math.min(a.y,b.y)-r));y<bottom;y++) {
        for (let x=Math.max(0,Math.floor(Math.min(a.x,b.x)-r));x<right;x++) {
          const u=x+.5-a.x, v=y+.5-a.y, t=Math.min(1,Math.max(0,(u*dx+v*dy)/den));
          const coverage=a.r+t*(b.r-a.r)+.5-Math.hypot(u-t*dx,v-t*dy);
          const p=4*(y*width+x)+3;
          pixels[p]=Math.max(pixels[p],255*coverage);
        }
      }
    }
  }

  function psd(image,layers,{groups,rings,residual},separate) {
    const {width,height}=image;
    const stack=E.makeVectorPsd(image,layers,null,[]).stack;
    stack.shift();
    if (separate) stack.splice(0, stack.length-2, ...layers.slice(1,-1));
    const ctx=node ? null : new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
    function shape(contours,opacity,label) {
      if (!contours.length) return;
      let pixels;
      if (node) {
        pixels=new Uint8ClampedArray(width*height*4);
        if (contours===rings) {
          for (let i=0;i<residual.length;i++) pixels[4*i+3]=residual[i];
        } else for (const {points} of contours) paintStroke(pixels,width,height,points);
      } else {
        ctx.clearRect(0,0,width,height);
        if (contours===rings) ctx.fill(new Path2D(E.contourPathData(rings)));
        else for (const {path} of contours) ctx.fill(new Path2D(path));
        pixels=ctx.getImageData(0,0,width,height).data;
      }
      stack.unshift({...layers[0],label,pixels,opacity,penContours:contours});
    }
    shape(rings,255,'残りの輪郭（ベクター）');
    for (const [level,lines] of [...groups].sort(([a],[b])=>a-b))
      shape(lines,Math.round(level*255/4),'線（ベクター） '+level*25+'%');
    const flat=S.render(width,height,stack);
    return new Blob(encode(image,stack,flat,0),{type:'image/vnd.adobe.photoshop'});
  }

  async function exportInk(image,layers,type,separate,includeFills,source,prepared) {
    const geometryData=prepared ?? geometry(image,await fit(image,layers));
    if (type==='vector-psd') return psd(image,layers,geometryData,separate);
    const variable=type==='layered-svg';
    const fitted=svgInk(geometryData,variable);
    const {width,height}=image;
    async function toPng(w,h,pixels) {
      if (node) return source.sourcePng;
      if (source?.sourcePng && pixels===image.sourceRgba) return svg.pngBlobDataUrl(source.sourcePng);
      const canvas=new OffscreenCanvas(w,h);
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels),w,h),0,0);
      return svg.pngBlobDataUrl(await canvas.convertToBlob());
    }
    let xml;
    if (separate) xml=await S.svg(E,svg,image,{layers},toPng,variable,fitted);
    else if (variable) {
      const png=await toPng(width,height,image.sourceRgba??image.rgba);
      xml=svg.makeLayeredSvg(E,image,192,layers,png,includeFills,edgeLimit,fitted);
    } else {
      xml='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height
        +'"><g id="colors" fill-rule="nonzero">'+E.svgColorPaths(layers,edgeLimit)+'</g><g id="pen" fill="black">'+fitted.paths+'</g></svg>';
    }
    return new Blob([xml],{type:'image/svg+xml'});
  }

  const api={outline,geometry,svgInk,exportInk,fit};
  if (typeof module!=='undefined' && module.exports) module.exports=api;
  else root.NazoriVector=api;
})(globalThis);
