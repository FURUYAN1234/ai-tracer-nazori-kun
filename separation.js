// Local, deterministic source separation. Pixels always have exactly one owner.
// Only the optional guide overlaps the artwork. Never sample the hidden original
// to conceal a missing layer.
(function(root) {
  'use strict';
  const names = ['用紙','主線','黒ベタ','網点トーン','ハッチング','濃淡トーン','保留・細部',
    '基本色','1影','2影','ハイライト','色トレス線','影の境界線'];
  const keys = ['Paper','Ink','Solid','Dots','Hatching','Wash','Detail','Base','Shadow 1','Shadow 2','Light','Color line','Shadow guide'];
  const luma = (r,g,b) => (54*r+183*g+19*b)/256;

  // Bidirectional chord lengths distinguish a broad ribbon from an area.
  function measure(mask,w,h) {
    const short = new Uint8Array(mask.length);
    const long = new Uint8Array(mask.length);
    const histogram = new Uint32Array(65);
    for (let i=0; i<mask.length; i++) {
      if (!mask[i]) continue;
      const x=i%w,y=(i-x)/w;
      let min=65,max=0;
      for (const [dx,dy] of axes) {
        let length=1;
        for (const sign of [-1,1]) {
          for (let k=1;k<=32;k++) {
            const a=x+dx*sign*k,b=y+dy*sign*k;
            if(a<0||a>=w||b<0||b>=h||!mask[b*w+a]) break;
            length++;
          }
        }
        length=Math.round(length*(dy&&dx?Math.SQRT2:1));
        min=Math.min(min,length); max=Math.max(max,length);
      }
      short[i]=min; long[i]=max;
      if(max>=Math.max(7,min*3)&&min<=64) histogram[min]++;
    }
    let width=2, best=0;
    for(let i=1;i<=64;i++) {
      const score=histogram[i]/Math.sqrt(i);
      if(score>best) {width=i;best=score;}
    }
    return {short,long,width};
  }
  const axes=[[1,0],[0,1],[1,1],[1,-1]];

  // Look for repeated separated marks along two axes (dots) or parallel
  // strokes with a repeated gap perpendicular to the long direction.
  function repeats(mask,i,w,h,dx,dy) {
    const x=i%w,y=(i-x)/w;
    let count=0, period=0;
    for(const sign of [-1,1]) {
      let last=0, on=true;
      for(let k=1;k<=32;k++){
        const a=x+sign*k*dx,b=y+sign*k*dy;
        if(a<0||a>=w||b<0||b>=h) break;
        const next=!!mask[b*w+a];
        if(next&&!on) {
          const gap=k-last;
          if(!period) period=gap;
          if(Math.abs(period-gap)>Math.max(1,period*.28)) break;
          last=k;
          if(++count>=2) return true;
        }
        on=next;
      }
    }
    return false;
  }

  function shadeMap(image,mask) {
    const {palette, colorClasses:ids,width:w}=image;
    const colors=palette.map(([r,g,b])=>{
      const angle=Math.atan2(Math.sqrt(3)*(g-b),2*r-g-b);
      return {angle,saturation:(Math.max(r,g,b)-Math.min(r,g,b))/Math.max(1,r,g,b),gray:Math.max(r,g,b)-Math.min(r,g,b)<18,
        light:luma(r,g,b),area:0,neighbors:new Set()};
    });
    for(let i=0;i<mask.length;i++) if(!mask[i]) {
      const c=colors[ids[i]];
      c.area++;
      for(const j of [i%w?i-1:-1,i-w]) if(j>=0&&!mask[j]&&ids[i]!==ids[j]) {
        c.neighbors.add(ids[j]); colors[ids[j]].neighbors.add(ids[i]);
      }
    }
    // Compare only adjacent shades of the same family, never all dark colors
    // against a single global "skin" or background sample.
    const families=colors.map((c,i)=>colors.map((d,j)=>j).filter(j=>{
      const d=colors[j];
      return i===j || (d.light<248 && c.gray===d.gray && (c.gray||
        (Math.cos(c.angle-d.angle)>.91 && Math.abs(c.saturation-d.saturation)<.29)));
    }));
    // Overlapping neighbourhoods keep e.g. bright skin from becoming the
    // reference swatch for the entire brown roof. Cache a vote per swatch/cell.
    const cell=48, cols=Math.ceil(w/cell), rows=Math.ceil(ids.length/w/cell);
    const size=colors.length, votes=new Uint32Array(cols*rows*size), cache=new Uint8Array(votes.length);
    for(let i=0;i<ids.length;i++) if(!mask[i])
      votes[(Math.floor(i/w/cell)*cols+Math.floor(i%w/cell))*size+ids[i]]++;
    return i=>{
      const x=Math.floor(i%w/cell),y=Math.floor(i/w/cell),id=ids[i],key=(y*cols+x)*size+id;
      if(cache[key]) return cache[key];
      const c=colors[id];
      let base=c,best=-1;
      const group=[];
      for(const j of families[id]) {
        let score=0;
        for(let b=Math.max(0,y-1);b<=Math.min(rows-1,y+1);b++)
          for(let a=Math.max(0,x-1);a<=Math.min(cols-1,x+1);a++)
            score+=votes[(b*cols+a)*size+j]*(a===x&&b===y?3:1);
        if(score<1) continue;
        const d=colors[j];
        if(!c.neighbors.has(j)&&id!==j&&![...c.neighbors].some(k=>colors[k].neighbors.has(j))) continue;
        if(score>best) {base=d;best=score;}
        group.push({d,score});
      }
      const delta=c.light-base.light;
      const middle=group.some(({d,score})=>score>best*.08&&d.light>c.light+13&&d.light<base.light-13);
      return cache[key]=delta>22?10:delta>=-15?7:middle?9:8;
    };
  }

  function analyze(image,threshold=180) {
    const {width:w,height:h,rgba,isColor,ink}=image, n=w*h;
    const mask=new Uint8Array(n), owner=new Uint8Array(n), guide=new Uint8Array(n);
    const flat=new Uint8ClampedArray(n*4);
    for(let i=0;i<n;i++) {
      const p=i*4,a=rgba[p+3]/255;
      for(let c=0;c<3;c++) flat[p+c]=255+(rgba[p+c]-255)*a;
      flat[p+3]=255;
      mask[i]=Number(ink[i]<threshold);
    }
    const {short,long,width}=measure(mask,w,h);
    const shades=isColor?shadeMap(image,mask):null;
    const solidCut=Math.max(6,Math.ceil(2.3*width));
    for(let i=0;i<n;i++) {
      const p=i*4,r=flat[p],g=flat[p+1],b=flat[p+2],x=i%w,y=(i-x)/w;
      const chroma=Math.max(r,g,b)-Math.min(r,g,b);
      if(!mask[i]){
        if(Math.min(r,g,b)>=250) {
          if(isColor&&x>=3&&x<w-3&&y>=3&&y<h-3 &&
             [1,w].some(d=>ink[i-3*d]<threshold&&ink[i+3*d]<threshold)) owner[i]=10;
          continue;
        }
        owner[i]=isColor?shades(i):5;
        continue;
      }
      if(isColor&&chroma>30) {owner[i]=11;continue;}
      if(short[i]>=solidCut&&long[i]<short[i]*3) {owner[i]=luma(r,g,b)<95?2:5;continue;}
      if(long[i]<Math.max(6,width*2)&&short[i]<=5) {
        owner[i]=axes.filter(([dx,dy])=>repeats(mask,i,w,h,dx,dy)).length>=2?3:6;
        continue;
      }
      owner[i]=1;
      if(short[i]<=Math.min(5,width+1)&&long[i]>=8) {
        for(const [dx,dy] of axes) {
          if(x<4*Math.abs(dx)||x+4*Math.abs(dx)>=w||y<4*Math.abs(dy)||y+4*Math.abs(dy)>=h) continue;
          const step=dx+dy*w;
          if(mask[i+step*4]&&mask[i-step*4]&&mask[i+step*2]&&mask[i-step*2]&&
             repeats(mask,i,w,h,-dy,dx)) {owner[i]=4;break;}
        }
      }
    }
    // A curved line may be short along all four measurement axes. Propagate
    // the classification along connected tips, without swallowing isolated dots.
    for(let pass=0;pass<4;pass++) {
      const prior=owner.slice();
      for(let i=0;i<n;i++) {
        if(prior[i]!==6&&prior[i]!==3&&prior[i]!==2) continue;
        const x=i%w;
        let line=0,solid=0;
        for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
          if(x+dx<0||x+dx>=w) continue;
          const label=prior[i+dx+w*dy];
          if(label===1) line++;
          if(label===2) solid++;
        }
        if(line&&(prior[i]!==2||solid<=2)) owner[i]=1;
      }
    }
    // A single connected flat swatch should not show a grid of local votes.
    if(isColor) {
      const seen=new Uint8Array(n), queue=new Int32Array(n), ids=image.colorClasses;
      const votes=new Uint32Array(11);
      for(let start=0;start<n;start++) {
        if(seen[start]||owner[start]<7||owner[start]>10) continue;
        let size=1;
        queue[0]=start; seen[start]=1; votes.fill(0);
        for(let head=0;head<size;head++) {
          const i=queue[head]; votes[owner[i]]++;
          for(const j of [i%w?i-1:-1,(i+1)%w?i+1:-1,i-w,i+w]) {
            if(j<0||j>=n||seen[j]||ids[j]!==ids[i]||owner[j]<7||owner[j]>10) continue;
            seen[j]=1; queue[size++]=j;
          }
        }
        let most=7;
        for(let j=8;j<=10;j++) if(votes[j]>votes[most]) most=j;
        for(let j=0;j<size;j++) owner[queue[j]]=most;
      }
    }
    // Reconcile a proposed local cleanup against actual source contrasts.
    // Only bridge a one-pixel break when two aligned strokes support it.
    const before=owner.slice();
    let corrections=0;
    for(let y=2;y<h-2;y++) for(let x=2;x<w-2;x++) {
      const i=y*w+x;
      if(mask[i]||ink[i]>=245||ink[i]>threshold+48) continue;
      for(const d of [1,w,w-1,w+1]) {
        if(before[i-d]===1&&before[i+d]===1&&before[i-2*d]===1&&before[i+2*d]===1
           &&Math.abs(ink[i-2*d]-ink[i+2*d])<48) {
          owner[i]=1; corrections++; break;
        }
      }
    }
    if(isColor) for(let i=0;i<n;i++) {
      if(owner[i]!==8&&owner[i]!==9) continue;
      for(const j of [i%w?i-1:-1,(i+1)%w?i+1:-1,i-w,i+w])
        if(owner[j]>=7&&owner[j]<=10&&owner[j]!==owner[i]) {guide[i]=1; break;}
    }
    const counts=new Array(names.length).fill(0);
    for(let i=0;i<n;i++) {counts[owner[i]]++;counts[12]+=guide[i];}
    return {owner,guide,flat,stats:{width,counts,corrections}};
  }

  function separate(image,analysis,limit=240*1024*1024) {
    const {width,height,rgba}=image,{owner,guide,flat}=analysis;
    const boxes=names.map((label,id)=>({label,id,name:keys[id],left:width,top:height,right:0,bottom:0}));
    function mark(s,x,y) {
      s.left=Math.min(s.left,x); s.right=Math.max(s.right,x+1);
      s.top=Math.min(s.top,y); s.bottom=Math.max(s.bottom,y+1);
    }
    for(let i=0;i<owner.length;i++) {
      const x=i%width,y=(i-x)/width;
      if(owner[i]) mark(boxes[owner[i]],x,y);
      if(guide[i]) mark(boxes[12],x,y);
    }
    for(const id of [0,1]) Object.assign(boxes[id],{left:0,top:0,right:width,bottom:height});
    let bytes=rgba.length;
    for(const s of boxes) {
      if(!s.right) continue;
      s.width=s.right-s.left; s.height=s.bottom-s.top;
      bytes+=4*s.width*s.height;
      if(bytes>limit) throw new Error('分解レイヤーの容量上限です。プレビュー寸法を選んでください。 / Use Preview size.');
      s.pixels=new Uint8ClampedArray(4*s.width*s.height);
    }
    boxes[0].pixels.fill(255);
    boxes[12].hidden=true;
    const offset=(s,x,y)=>4*((y-s.top)*s.width+x-s.left);
    for(let i=0;i<owner.length;i++) {
      const x=i%width,y=(i-x)/width,s=boxes[owner[i]],p=i*4;
      if(s.id===1) s.pixels[p+3]=255-Math.round(luma(flat[p],flat[p+1],flat[p+2]));
      else if(s.id) s.pixels.set(flat.subarray(p,p+4),offset(s,x,y));
      if(guide[i]) boxes[12].pixels.set([62,110,245,255],offset(boxes[12],x,y));
    }
    return [...boxes.slice(1).filter(s=>s.pixels),boxes[0]];
  }

  function render(width,height,stack,solo=-1) {
    const data=new Uint8ClampedArray(width*height*4).fill(255);
    // Track PSD folder visibility top-down so hidden folders hide their children in flat composites.
    const visible=[];
    if(solo<0) {
      const hiddenStack=[];
      let hiddenCount=0;
      for(let i=0;i<stack.length;i++) {
        const s=stack[i];
        if(s.divider===1||s.divider===2) {
          const isHidden=Boolean(s.hidden);
          hiddenStack.push(isHidden);
          if(isHidden) hiddenCount++;
          visible.push(false);
        } else if(s.divider===3) {
          if(hiddenStack.pop()) hiddenCount--;
          visible.push(false);
        } else {
          visible.push(!s.hidden && hiddenCount===0);
        }
      }
    }
    for(let idx=stack.length-1;idx>=0;idx--) {
      const s=stack[idx];
      if(s.divider) continue;
      if(solo<0?!visible[idx]:s.id!==solo) continue;
      for(let y=0;y<s.height;y++) for(let x=0;x<s.width;x++) {
        const p=4*(y*s.width+x),q=4*((s.top+y)*width+s.left+x),a=s.pixels[p+3]/255*((s.opacity ?? 255)/255);
        if(!a) continue;
        for(let c=0;c<3;c++) data[q+c]=s.pixels[p+c]*a+data[q+c]*(1-a);
      }
    }
    return data;
  }

  function prepare(engine,image,threshold) {
    const analysis=analyze(image,threshold);
    const {width,height}=image;
    let layers=separate(image,analysis);
    let flat=render(width,height,layers);
    // Re-rendering neutral ink can lose a coloured edge. Return just the
    // affected samples to a colour layer, then measure the corrected stack.
    let repaired=0;
    for(let i=0;i<analysis.owner.length;i++) {
      const p=i*4;
      if(analysis.owner[i]===1 && [0,1,2].some(c=>Math.abs(flat[p+c]-analysis.flat[p+c])>8)) {
        analysis.stats.counts[1]--;
        const id=image.isColor?11:6;
        analysis.owner[i]=id; analysis.stats.counts[id]++; repaired++;
      }
    }
    if(repaired) {
      layers=separate(image,analysis);
      flat=render(width,height,layers);
    }
    let changed=0, total=0;
    for(let p=0;p<flat.length;p+=4) {
      const error=Math.max(...[0,1,2].map(c=>Math.abs(flat[p+c]-analysis.flat[p+c])));
      total+=error;
      if(error>8) changed++;
    }
    const ink=new Uint8Array(width*height);
    for(let i=0;i<ink.length;i++) ink[i]=255-layers[0].pixels[4*i+3];
    const stats={...analysis.stats,repaired,changed,meanError:total/ink.length};
    return {layers,flat,stats,pen:{width,height,ink}};
  }

  function getOrganizer() {
    return typeof module!=='undefined'&&module.exports ? require('./layer-organize.js') : root.NazoriOrganize;
  }

  function psd(engine,writer,image,result,vector,organization=null) {
    const {layers,flat,pen}=result;
    const source={name:'Original',label:'元絵',left:0,top:0,width:image.width,height:image.height,
      hidden:true,pixels:image.sourceRgba??image.rgba};
    const org=organization && organization.mode!=='legacy' ? getOrganizer() : null;
    const normalized=org ? org.normalizeOrganization(organization,image.width,image.height) : null;
    if(!normalized) {
      const top={...layers[0]};
      if(vector) top.penContours=engine.vectorContours(pen,192,1500000);
      return writer(image,[top,...layers.slice(1,-1),source,layers.at(-1)],flat,0);
    }
    if(normalized.mode==='materials') {
      const top={...layers[0]};
      if(vector) top.penContours=engine.vectorContours(pen,192,1500000);
      const organized=org.organizePsd({
        image,penLayers:[top],otherLayers:layers.slice(1,-1),originalLayer:source,paperLayer:layers.at(-1),
        separate:true,hideColors:false,organization:normalized,
      });
      return writer(image,organized.stack,flat,organized.activeLayer);
    }
    const panelMap=org.buildPanelMap(normalized.panels,image.width,image.height);
    let penByPanel=null;
    if(vector) {
      const inkPieces=org.splitInkMask(panelMap,pen,192);
      const rasterPieces=org.splitRasterLayer(panelMap,layers[0]);
      penByPanel=org.rasterInkFallbacks(rasterPieces);
      let remaining=1500000;
      for(const [id,subInk] of inkPieces) {
        const localContours=engine.vectorContours(subInk,192,remaining);
        if(!localContours.length) continue;
        remaining-=localContours.reduce((sum,ring)=>sum+ring.length,0);
        const docContours=org.offsetContours(localContours,subInk.left,subInk.top);
        const raster=rasterPieces.get(id);
        const pixels=raster?.pixels ?? Uint8ClampedArray.from({length:subInk.width*subInk.height*4},
          (_,idx)=>idx%4===3?255-subInk.ink[idx>>2]:0);
        const bounds=raster ? {left:raster.left,top:raster.top,width:raster.width,height:raster.height}
          : {left:subInk.left,top:subInk.top,width:subInk.width,height:subInk.height};
        penByPanel.set(id,[{...layers[0],...bounds,pixels,penContours:docContours}]);
      }
    }
    const organized=org.organizePsd({
      image,penLayers:vector?[]:[layers[0]],otherLayers:layers.slice(1,-1),originalLayer:source,paperLayer:layers.at(-1),
      separate:true,hideColors:false,organization:normalized,penByPanel,
    });
    return writer(image,organized.stack,flat,organized.activeLayer);
  }

  async function svg(engine,svgTools,image,result,toPng,variable,fitted,organization=null) {
    const {width,height}=image,{layers,pen}=result;
    const embed=async s=>{
      const url=await toPng(s.width,s.height,s.pixels);
      if(!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(url)) throw new Error('Invalid PNG');
      return '<image x="'+s.left+'" y="'+s.top+'" width="'+s.width+'" height="'+s.height+'" xlink:href="'+url+'"/>';
    };
    const group=(id,label,data,hidden=false,attrs='')=>'<g inkscape:groupmode="layer" inkscape:label="'+label+
      '" id="'+id+'"'+(attrs?' '+attrs:'')+(hidden?' style="display:none"':'')+'>'+data+'</g>';
    const renderPlane=async s=>{
      // Flat paint remains an editable path. Multi-colour and textured planes
      // keep their own lossless RGBA instead of destroying gradients.
      let first=-1,uniform=true;
      const bytes=new Uint8Array(s.width*s.height).fill(255);
      for(let p=0;p<s.pixels.length;p+=4) {
        if(!s.pixels[p+3]) continue;
        if(s.pixels[p+3]!==255) {uniform=false;break;}
        const rgb=s.pixels[p]*65536+s.pixels[p+1]*256+s.pixels[p+2];
        if(first<0) first=rgb;
        if(first!==rgb) {uniform=false;break;}
        bytes[p/4]=0;
      }
      if(uniform&&first>=0&&[2,7,8,9,10,11,12].includes(s.id)) {
        const paths=engine.traceInk({...s,ink:bytes},128,1500000);
        return '<path transform="translate('+s.left+' '+s.top+')" fill="#'+first.toString(16).padStart(6,'0')+
          '" fill-rule="evenodd" d="'+engine.contourPathData(paths)+'"/>';
      }
      return embed(s);
    };
    const sourceGroup=group('source','元絵',await embed({left:0,top:0,width,height,pixels:image.sourceRgba??image.rgba}),true);
    const org=organization && organization.mode!=='legacy' ? getOrganizer() : null;
    const normalized=org ? org.normalizeOrganization(organization,width,height) : null;

    if(!normalized) {
      const groups=[sourceGroup];
      for(const s of layers.slice(1,-1).reverse()) {
        groups.push(group('plane-'+s.id,s.label,await renderPlane(s),s.hidden));
      }
      const lines=fitted ?? (variable?svgTools.makeLinePaths(engine,pen,192,1500000):
        {definitions:'',paths:'<path fill-rule="evenodd" d="'+engine.contourPathData(engine.vectorContours(pen,192,1500000))+'"/>'});
      groups.push(group('lines',names[1],lines.paths));
      return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'"><defs>'+lines.definitions+'</defs>'+groups.join('')+'</svg>';
    }

    async function materialGroups(prefix,otherLayers,linePaths,allowEmptyLine=false) {
      const buckets={guides:[],fills:[],tones:[],lines:[]};
      for(const s of otherLayers) buckets[org.materialKey(s,true)].push(s);
      // Paint bottom-to-top inside SVG: guides -> fills -> tones -> lines.
      const out=[];
      for(const key of ['guides','fills','tones','lines']) {
        const sorted=org.sortSeparationTopToBottom(buckets[key]).reverse();
        const items=[];
        for(const s of sorted) {
          items.push(org.svgLayer(prefix+'plane-'+s.id,s.label,await renderPlane(s),{hidden:Boolean(s.hidden)}));
        }
        if(key==='lines'&&(linePaths||allowEmptyLine)) {
          items.push(org.svgLayer(prefix+'lines',names[1],linePaths,{attrs:'fill="#000"'}));
        }
        if(!items.length) continue;
        const meta=org.materialMeta(key,true);
        out.push(org.svgLayer(prefix+'mat-'+key,meta.label,items.join('')));
      }
      return out.join('');
    }

    if(normalized.mode==='materials') {
      const lines=fitted ?? (variable?svgTools.makeLinePaths(engine,pen,192,1500000):
        {definitions:'',paths:'<path fill-rule="evenodd" d="'+engine.contourPathData(engine.vectorContours(pen,192,1500000))+'"/>'});
      const body=await materialGroups('',layers.slice(1,-1),lines.paths,true);
      return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'"><defs>'+lines.definitions+'</defs>'+sourceGroup+body+'</svg>';
    }

    // Panels + material folders mode.
    const panelMap=org.buildPanelMap(normalized.panels,width,height);
    const otherByPanel=new Map();
    for(const s of layers.slice(1,-1)) {
      for(const [id,piece] of org.splitRasterLayer(panelMap,s)) {
        if(!otherByPanel.has(id)) otherByPanel.set(id,[]);
        otherByPanel.get(id).push(piece);
      }
    }
    const definitions=[];
    const linesByPanel=new Map();
    if(fitted instanceof Map) {
      for(const [id,part] of fitted) {
        if(part.definitions) definitions.push(part.definitions);
        if(part.paths) linesByPanel.set(id,part.paths);
      }
    } else {
      const inkPieces=org.splitInkMask(panelMap,pen,192);
      for(const [id,subInk] of inkPieces) {
        const part=variable
          ? svgTools.makeLinePaths(engine,subInk,192,1500000,{idPrefix:'p'+id+'-',offsetX:subInk.left,offsetY:subInk.top})
          : {definitions:'',paths:'<path id="p'+id+'-ink" fill-rule="evenodd" transform="translate('+subInk.left+' '+subInk.top+')" d="'+
              engine.contourPathData(engine.vectorContours(subInk,192,1500000))+'"/>'};
        if(part.definitions) definitions.push(part.definitions);
        if(part.paths) linesByPanel.set(id,part.paths);
      }
    }
    const hasCommon=(otherByPanel.get(0)?.length||0)>0||Boolean(linesByPanel.get(0));
    const order=[...panelMap.panelIds.slice().reverse(),...(hasCommon?[0]:[])];
    const groups=[sourceGroup];
    for(const id of order) {
      const pOther=otherByPanel.get(id)||[];
      const pLines=linesByPanel.get(id)||'';
      const emptyPanel=id>0&&!pOther.length&&!pLines;
      const body=await materialGroups('panel-'+id+'-',pOther,pLines,emptyPanel);
      groups.push(org.svgLayer('panel-'+id,org.panelName(id),body));
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'"><defs>'+definitions.join('')+'</defs>'+groups.join('')+'</svg>';
  }

  const api={names,keys,prepare,render,psd,svg};
  if(typeof module!=='undefined'&&module.exports) module.exports=api;
  else root.NazoriSeparation=api;
})(globalThis);
