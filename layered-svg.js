(function (root) {
  'use strict';

  function thin(mask, w, h) {
    const stride = w + 2, skeleton = new Uint8Array(stride * (h + 2));
    for (let y=0;y<h;y++) skeleton.set(mask.subarray(y*w,(y+1)*w),(y+1)*stride+1);
    const dirs = [-stride,1-stride,1,stride+1,stride,stride-1,-1,-stride-1];
    const erase = new Int32Array(w*h);
    let changed;
    do {
      changed = false;
      for (let pass=0;pass<2;pass++) {
        let count = 0;
        for (let y=1;y<=h;y++) for (let x=1;x<=w;x++) {
          const p=y*stride+x;
          if (!skeleton[p]) continue;
          let n=0, transitions=0, prev=skeleton[p+dirs[7]];
          for (const offset of dirs) {
            const v=skeleton[p+offset];
            n+=v;
            if (v && !prev) transitions++;
            prev=v;
          }
          if (n<2 || n>6 || transitions!==1) continue;
          const north=skeleton[p-stride], east=skeleton[p+1], south=skeleton[p+stride], west=skeleton[p-1];
          if (pass ? (north*east*west || north*south*west) : (north*east*south || east*south*west)) continue;
          erase[count++]=p;
        }
        for (let k=0;k<count;k++) skeleton[erase[k]]=0;
        changed ||= count!==0;
      }
    } while (changed);
    return {skeleton, stride, dirs};
  }

  const decimal = (n) => String(Math.round(n * 100) / 100);

  // A connected component with four tips may contain two through strokes.
  // Keep only a pairing whose swept bands reproduce the component. In
  // particular, a T, a loop or disconnected ink cannot qualify by angle alone.
  function crossing(mask,w,h,tips,stride,engine) {
    if(tips.length!==4) return null;
    const xy=tips.map(p=>[p%stride-.5,Math.floor(p/stride)-.5]);
    const at=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&mask[Math.floor(y)*w+Math.floor(x)];
    const contours=typeof module!=='undefined'&&module.exports?require('./contour-fit.js'):root.NazoriContours;
    function span(i,j) {
      const [x,y]=xy[i],dx=xy[j][0]-x,dy=xy[j][1]-y,L=Math.hypot(dx,dy);
      if(L<14) return null;
      const nx=-dy/L,ny=dx/L;
      const samples=[];
      for(let k=0;k<=16;k++) {
        const a=x+dx*k/16,b=y+dy*k/16;
        if(!at(a,b)) return null;
        let l=0,r=0;
        while(l<24&&at(a+nx*l,b+ny*l)) l+=.25;
        while(r<24&&at(a-nx*r,b-ny*r)) r+=.25;
        samples.push({x:a,y:b,r:(l+r)/2});
      }
      const radius=samples.map(p=>p.r).sort((a,b)=>a-b)[6];
      if(L<radius*8) return null;
      const local=new Uint8Array(mask.length).fill(255);
      let outside=0;
      for(let p=0;p<mask.length;p++){
        const a=p%w+.5-x,b=Math.floor(p/w)+.5-y;
        const t=Math.min(1,Math.max(0,(a*dx+b*dy)/(L*L)));
        if((a-t*dx)**2+(b-t*dy)**2<=radius**2) {
          if(mask[p]) local[p]=0;
          else outside++;
        }
      }
      for(const sample of samples) sample.r=radius;
      return {local,outside,samples};
    }
    let best=null,loss=Infinity;
    const area=mask.reduce((a,b)=>a+b,0);
    for(const [a,b,c] of [[1,2,3],[2,1,3],[3,1,2]]) {
      const first=span(0,a),second=span(b,c);
      if(!first||!second) continue;
      let overlap=0,miss=0;
      for(let p=0;p<mask.length;p++) {
        if(!first.local[p]&&!second.local[p]) overlap++;
        if(mask[p]&&first.local[p]&&second.local[p]) miss++;
      }
      const error=miss+first.outside+second.outside;
      if(!overlap||error>area*.23||error>=loss) continue;
      best=[first,second];loss=error;
    }
    if(!best) return null;
    // Assign fringe pixels to the closer stroke to retain the exact silhouette.
    for(let p=0;p<mask.length;p++) if(mask[p]&&best[0].local[p]&&best[1].local[p]) {
      const d=best.map(({samples})=>{
        const a=samples[0],b=samples.at(-1);
        return Math.abs((p%w+.5-a.x)*(b.y-a.y)-(Math.floor(p/w)+.5-a.y)*(b.x-a.x))/Math.hypot(b.y-a.y,b.x-a.x);
      });
      best[Number(d[1]<d[0])].local[p]=0;
    }
    return best.map(({local,samples})=>({...contours.fitStroke(samples),
      outline:engine.contourPathData(engine.traceInk({width:w,height:h,ink:local},128))}));
  }

  function pressureStroke(mask, width, height, engine) {
    const area = mask.reduce((n,v)=>n+Number(!!v),0);
    if (area < 11 || area > 16000 || width*height > 180000) return null;
    const {skeleton, stride, dirs}=thin(mask,width,height);
    function neighbors(p, skip) {
      const result=[];
      for (let k=0;k<8;k++) {
        const q=p+dirs[k];
        if (!skeleton[q] || q===skip) continue;
        if (k%2 && (skeleton[p+dirs[k-1]] || skeleton[p+dirs[(k+1)%8]])) continue;
        result.push(q);
      }
      return result;
    }
    const tips=[];
    let count=0, branched=false;
    for (let p=0;p<skeleton.length;p++) {
      if (!skeleton[p]) continue;
      const degree=neighbors(p,-1).length;
      if (!degree) return null;
      if (degree>2) branched=true;
      if (degree===1) tips.push(p);
      count++;
    }
    if(branched) return crossing(mask,width,height,tips,stride,engine);
    if (tips.length!==2 || count<8) return null;
    const route=[];
    let p=tips[0],previous=-1,total=0;
    while (p!==undefined && route.length<=count) {
      const x=p%stride-.5, y=Math.floor(p/stride)-.5;
      const last=route.at(-1);
      if (last) total+=Math.hypot(x-last.x,y-last.y);
      route.push({x,y,length:total});
      const next=neighbors(p,previous)[0];previous=p;p=next;
    }
    if (route.length!==count || total*total<area*5) return null;
    function marked(x,y) {
      const col=Math.floor(x),row=Math.floor(y);
      return col>=0 && col<width && row>=0 && row<height && mask[row*width+col];
    }
    const spacing=Math.max(2.5,Math.min(6,total/24));
    const samples=[];
    let nextLength=0, impliedArea=0;
    for (let i=0;i<route.length;i++) {
      const center=route[i];
      if (i+1!==route.length && center.length<nextLength) continue;
      nextLength=center.length+spacing;
      const a=route[Math.max(0,i-2)], b=route[Math.min(route.length-1,i+2)];
      const dx=b.x-a.x, dy=b.y-a.y, length=Math.hypot(dx,dy);
      if (!length) continue;
      const nx=-dy/length, ny=dx/length;
      let left=0, right=0;
      while (left<32 && marked(center.x+nx*(left+.2),center.y+ny*(left+.2))) left+=.25;
      while (right<32 && marked(center.x-nx*(right+.2),center.y-ny*(right+.2))) right+=.25;
      if (left>=32 || right>=32) return null;
      const radius=Math.max(.35,(left+right)/2);
      const sample={x:center.x+nx*(left-right)/2,y:center.y+ny*(left-right)/2,r:radius};
      const last=samples.at(-1);
      if (last) impliedArea+=Math.hypot(sample.x-last.x,sample.y-last.y)*(last.r+sample.r);
      samples.push(sample);
    }
    if (samples.length<3 || impliedArea/area<.72 || impliedArea/area>1.24) return null;
    const contours = typeof module !== 'undefined' && module.exports ? require('./contour-fit.js') : root.NazoriContours;
    return {...contours.fitStroke(samples),outline:engine.contourPathData(engine.traceInk({width, height, ink: Uint8Array.from(mask, value => value ? 0 : 255)}, 128))};
  }

  // Each visitor receives the reusable queue synchronously. Only accepted regions keep a copy.
  function components(flags, width, height, diagonal, visit) {
    const seen = new Uint8Array(flags.length), queue = new Int32Array(flags.length);
    for (let i=0;i<flags.length;i++) {
      if (!flags[i] || seen[i]) continue;
      let head=0,tail=1,left=i%width,right=left,top=Math.floor(i/width),bottom=top;
      seen[i]=1;queue[0]=i;
      while (head<tail) {
        const p=queue[head++],x=p%width,y=Math.floor(p/width);
        left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
        const x0=Math.max(0,x-1),x1=Math.min(width-1,x+1),y0=Math.max(0,y-1),y1=Math.min(height-1,y+1);
        for (let row=y0;row<=y1;row++) for (let col=x0;col<=x1;col++) {
          if (!diagonal && x!==col && y!==row) continue;
          const q=row*width+col;
          if (!seen[q] && flags[q]) {seen[q]=1;queue[tail++]=q;}
        }
      }
      visit({x:left,y:top,w:right-left+1,h:bottom-top+1},queue.subarray(0,tail));
    }
  }

  function makeLinePaths(engine, inkImage, threshold, edgeLimit, options = {}) {
    const { idPrefix = '', offsetX = 0, offsetY = 0 } = options;
    const { width, height, ink } = inkImage;
    const mask = Uint8Array.from(ink, shade => Number(shade < threshold));
    const remaining = ink.slice();
    const definitions = [];
    const strokes = [];
    let edgeCount = 0;
    components(mask, width, height, true, (box, pixels) => {
      if (pixels.length < 11 || pixels.length > 16000 || box.w * box.h > 180000) return;
      const local = new Uint8Array(box.w * box.h);
      for (const p of pixels) local[(Math.floor(p / width) - box.y) * box.w + p % width - box.x] = 1;
      const fit = pressureStroke(local, box.w, box.h, engine);
      if (!fit) return;
      for (const stroke of Array.isArray(fit)?fit:[fit]) {
        const id = idPrefix + 'width-' + (definitions.length + 1);
        const offsets = stroke.samples.map((point, index, samples) => {
          const position = Math.max(.01, Math.min(index, samples.length - 1.01));
          return decimal(position) + ',' + decimal(point.r);
        }).join(' | ');
        definitions.push('<inkscape:path-effect id="' + id + '" effect="powerstroke" is_visible="true" lpeversion="1" offset_points="'
          + offsets + '" sort_points="true" interpolator_type="CentripetalCatmullRom" interpolator_beta="0.5"'
          + ' start_linecap_type="round" end_linecap_type="round" linejoin_type="bevel" miter_limit="4"/>');
        strokes.push('<path id="' + idPrefix + 'stroke-' + (definitions.length) + '" transform="translate(' + (box.x + offsetX) + ' ' + (box.y + offsetY) + ')" inkscape:original-d="' + stroke.center
          + '" inkscape:path-effect="#' + id + '" d="' + stroke.outline + '"/>');
      }
      for (const p of pixels) {
        remaining[p] = 255;
        const x = p % width;
        edgeCount += Number(!x || !mask[p - 1]) + Number(x + 1 === width || !mask[p + 1]);
        edgeCount += Number(p < width || !mask[p - width]) + Number(p >= ink.length - width || !mask[p + width]);
      }
      if (edgeCount > edgeLimit) throw new Error('線が複雑なため、プレビュー寸法で保存してください。');
    });
    // Keep junctions, filled shapes and counters at their traced silhouette.
    const contours = engine.vectorContours({ width, height, ink: remaining }, threshold, edgeLimit - edgeCount);
    const outlines = engine.contourPathData(contours);
    const outlineTransform = offsetX || offsetY ? ' transform="translate(' + offsetX + ' ' + offsetY + ')"' : '';
    if (outlines) strokes.push('<path id="' + idPrefix + 'ink-outlines" fill-rule="nonzero"' + outlineTransform + ' d="' + outlines + '"/>');
    return { definitions: definitions.join(''), paths: strokes.join('') };
  }

  function makeLayeredSvg(engine, inkImage, threshold, layers, sourcePng, includeFills, edgeLimit = Infinity, fitted, organization = null) {
    const { width, height } = inkImage;
    if (typeof sourcePng !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(sourcePng))
      throw new Error('元絵をPNGとして読み込めませんでした。');
    const org = organization && organization.mode !== 'legacy'
      ? (typeof module !== 'undefined' && module.exports ? require('./layer-organize.js') : root.NazoriOrganize)
      : null;
    const normalized = org ? org.normalizeOrganization(organization, width, height) : null;
    const raster = '<g id="source" inkscape:groupmode="layer" inkscape:label="元絵（ラスター）" style="display:none">'
      + '<image width="' + width + '" height="' + height + '" xlink:href="' + sourcePng + '"/></g>';
    if (!normalized) {
      const { definitions, paths } = fitted ?? makeLinePaths(engine, inkImage, threshold, edgeLimit);
      const fills = includeFills ? '<g id="fills" inkscape:groupmode="layer" inkscape:label="塗り（ベクター）" fill-rule="nonzero">'
        + engine.svgColorPaths(layers, edgeLimit, true) + '</g>' : '';
      const lines = '<g id="lines" inkscape:groupmode="layer" inkscape:label="線（ベクター）" fill="#000">' + paths + '</g>';
      return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'
        + ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="' + width + '" height="' + height
        + '" viewBox="0 0 ' + width + ' ' + height + '"><defs>' + definitions + '</defs>' + raster + fills + lines + '</svg>';
    }
    if (normalized.mode === 'materials') {
      const { definitions, paths } = fitted ?? makeLinePaths(engine, inkImage, threshold, edgeLimit);
      const fillBody = includeFills ? engine.svgColorPaths(layers, edgeLimit, true) : '';
      const fills = fillBody ? org.svgLayer('mat-fills', '塗り（色別）', fillBody, { attrs: 'fill-rule="nonzero"' }) : '';
      const lines = org.svgLayer('mat-lines', '線画',
        org.svgLayer('lines', '線（ベクター）', paths), { attrs: 'fill="#000"' });
      return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'
        + ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="' + width + '" height="' + height
        + '" viewBox="0 0 ' + width + ' ' + height + '"><defs>' + definitions + '</defs>' + raster + fills + lines + '</svg>';
    }
    // Panels + material folders mode.
    const panelMap = org.buildPanelMap(normalized.panels, width, height);
    const colorsByPanel = new Map();
    if (includeFills) {
      for (const layer of layers.filter(item => item.hex)) {
        for (const [id, piece] of org.splitRasterLayer(panelMap, layer)) {
          if (!colorsByPanel.has(id)) colorsByPanel.set(id, []);
          colorsByPanel.get(id).push(piece);
        }
      }
    }
    const penLayer = layers.find(item => item.name === 'Pen');
    const penByPanel = penLayer ? org.splitRasterLayer(panelMap, penLayer) : new Map();
    const linesByPanel = new Map();
    const definitions = [];
    if (fitted instanceof Map) {
      for (const [id, part] of fitted) {
        if (part.definitions) definitions.push(part.definitions);
        if (part.paths) linesByPanel.set(id, part.paths);
      }
    } else {
      const inkPieces = org.splitInkMask(panelMap, inkImage, threshold);
      for (const [id, subInk] of inkPieces) {
        const part = makeLinePaths(engine, subInk, threshold, edgeLimit, {
          idPrefix: 'p' + id + '-', offsetX: subInk.left, offsetY: subInk.top,
        });
        if (part.definitions) definitions.push(part.definitions);
        if (part.paths) linesByPanel.set(id, part.paths);
      }
    }
    // SVG paints later groups on top: render panels NN..01 first, then ページ共通 (0) on top.
    const hasCommon = (colorsByPanel.get(0)?.length || 0) > 0 || Boolean(linesByPanel.get(0));
    const order = [...panelMap.panelIds.slice().reverse(), ...(hasCommon ? [0] : [])];
    const groups = [raster];
    for (const id of order) {
      const children = [];
      const pColors = colorsByPanel.get(id) || [];
      if (pColors.length) {
        const left = Math.min(...pColors.map(l => l.left));
        const top = Math.min(...pColors.map(l => l.top));
        const right = Math.max(...pColors.map(l => l.left + l.width));
        const bottom = Math.max(...pColors.map(l => l.top + l.height));
        const localW = right - left, localH = bottom - top;
        const shiftedColors = pColors.map(l => ({ ...l, left: l.left - left, top: l.top - top }));
        const pPen = penByPanel.get(id);
        let localPen = null;
        if (pPen) {
          const penPixels = new Uint8ClampedArray(localW * localH * 4);
          const x0 = Math.max(left, pPen.left), y0 = Math.max(top, pPen.top);
          const x1 = Math.min(right, pPen.left + pPen.width), y1 = Math.min(bottom, pPen.top + pPen.height);
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const src = ((y - pPen.top) * pPen.width + (x - pPen.left)) * 4 + 3;
              penPixels[((y - top) * localW + (x - left)) * 4 + 3] = pPen.pixels[src];
            }
          }
          localPen = { name: 'Pen', left: 0, top: 0, width: localW, height: localH, pixels: penPixels };
        }
        const fillInput = localPen ? [localPen, ...shiftedColors] : shiftedColors;
        const fillBody = engine.svgColorPaths(fillInput, edgeLimit, true, { idPrefix: 'p' + id + '-', offsetX: left, offsetY: top });
        if (fillBody) children.push(org.svgLayer('panel-' + id + '-fills', '塗り（色別）', fillBody, { attrs: 'fill-rule="nonzero"' }));
      }
      const lineBody = linesByPanel.get(id) || '';
      if (lineBody || (id > 0 && !children.length)) {
        children.push(org.svgLayer('panel-' + id + '-lines', '線画',
          org.svgLayer('panel-' + id + '-vector', '線（ベクター）', lineBody), { attrs: 'fill="#000"' }));
      }
      groups.push(org.svgLayer('panel-' + id, org.panelName(id), children.join('')));
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"'
      + ' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="' + width + '" height="' + height
      + '" viewBox="0 0 ' + width + ' ' + height + '"><defs>' + definitions.join('') + '</defs>' + groups.join('') + '</svg>';
  }

  async function pngBlobDataUrl(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const chunks = [];
    for (let start = 0; start < bytes.length; start += 32768)
      chunks.push(String.fromCharCode(...bytes.subarray(start, start + 32768)));
    return 'data:image/png;base64,' + btoa(chunks.join(''));
  }

  const api = { makeLinePaths, makeLayeredSvg, pngBlobDataUrl };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NazoriSvg = api;
})(globalThis);
