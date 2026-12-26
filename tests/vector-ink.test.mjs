import test from 'node:test';
import assert from 'node:assert/strict';
import E from '../engine.js';
import V from '../vector-ink.js';
import PSD from '../psd.js';

test('subpixel edges preserve isolated ink mass, counters and edge budgets', () => {
  const ink = new Uint8Array(40*40).fill(255);
  for (let y=3;y<37;y++) for (let x=3;x<37;x++)
    if (x<8 || x>=32 || y<8 || y>=32) ink[y*40+x]=x===3 ? 55 : 0;
  ink[20*40+20]=80;
  const image={width:40,height:40,ink};
  const rings=E.vectorContours(image,192,1000);
  assert.equal(rings.length,3);
  assert.match(E.contourPathData(rings),/3\.1[0-9]/);
  const points=rings.at(-1).path.match(/[\d.]+/g).map(Number);
  assert.ok(Math.abs((points[2]-points[0])**2-175/255)<.002);
  assert.throws(()=>E.vectorContours(image,192,5),/輪郭/);
  assert.deepEqual(E.vectorContours({...image,ink:ink.fill(255)},192),[]);
});

test('crossed strokes keep separate width handles and additive native PSD paths',async()=>{
  const width=32,height=32,rgba=new Uint8ClampedArray(width*height*4).fill(255);
  const image={width,height,rgba};
  const layers=E.makeLayers({...image,ink:new Uint8Array(width*height).fill(255)},
    {labels:new Int32Array(width*height),regions:[]},new Map(),[]);
  const fit=V.geometry(image,{residual:new Uint8Array(width*height),strokes:[
    [4,[[2,16,.4],[16,16,1.5],[30,16,.4]]],
    [4,[[16,2,1],[16,30,1]]],
    [2,[[3,3,.5],[11,11,.5]]]
  ]});
  const {definitions,paths}=V.svgInk(fit,true);
  assert.equal((definitions.match(/effect="powerstroke"/g)||[]).length,3);
  assert.match(paths,/fill-opacity="0.5"/);
  assert.match(definitions,/0.01,0.4 \| 1,1.5 \| 1.99,0.4/);
  assert.doesNotMatch(paths,/NaN|Infinity/);
  assert.equal(V.svgInk(fit,false).definitions,'');
  const blob=await V.exportInk(image,layers,'vector-psd',false,false,null,fit);
  const bytes=Buffer.from(await blob.arrayBuffer());
  const start=bytes.indexOf('8BIMvmsk')+12;
  assert.ok(start>=12);
  assert.equal(bytes.readUInt32BE(start),3);
  assert.equal(bytes.toString('latin1').split('8BIMvmsk').length-1,2);
  const data=Buffer.concat(PSD(image,[{...layers[0],penContours:fit.groups.get(4)}],rgba));
  const pos=data.indexOf('8BIMvmsk')+12+60;
  const second=pos+26*(1+data.readUInt16BE(pos+2));
  assert.equal(data.readInt16BE(pos+4),1);
  assert.equal(data.readInt16BE(second+4),1);
  assert.throws(()=>V.geometry(image,{residual:new Uint8Array(1024),strokes:[[1,[[0,0,-1],[1,1,.5]]]]}),/Invalid stroke/);
});
