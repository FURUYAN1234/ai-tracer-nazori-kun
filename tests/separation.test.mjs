import test from 'node:test';
import assert from 'node:assert/strict';
import E from '../engine.js';
import S from '../layered-svg.js';
import D from '../separation.js';

function sample(w,h,fn) {
  const rgba=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const val=fn(x,y);
    rgba.set(Array.isArray(val)?[...val,255]:[val,val,val,255],(y*w+x)*4);
  }
  return E.inspectRaster(rgba,w,h);
}

test('X crossings yield two distinct editable width paths even after source separation',()=>{
  for(const deg of [10,15,20,25,30,45,60,90]){
    const a=deg*Math.PI/180,ink=new Uint8Array(201*201).fill(255);
    for(let y=-100;y<=100;y++)for(let x=-100;x<=100;x++)
     if((Math.abs(y)<=1&&Math.abs(x)<=80)||(Math.abs(y*Math.cos(a)-x*Math.sin(a))<1.5&&x*x+y*y<=6400))ink[(y+100)*201+x+100]=0;
    const image={ink,width:201,height:201,rgba:Uint8ClampedArray.from({length:ink.length*4},(_,i)=>i%4===3?255:ink[i>>2])};
    const sep=D.prepare(E,image,180);
    for(const img of [image,sep.pen]){
      const result=S.makeLinePaths(E,img,192,1500000);
      assert.equal(result.definitions.split('powerstroke').length-1,2,'angle '+deg);
      assert.match(result.paths,/stroke-2/);
    }
  }
});

test('dots, parallel ink, black fills and isolated accents survive recomposition',()=>{
  const pic=sample(136,96,(x,y)=>{
    if(x<44&&y<44&&x%6===3&&y%6===3)return 0;
    if(x>55&&y<44&&y%6===2)return 0;
    if(x>12&&x<48&&y>54&&y<90&&!(x===26&&y===64))return 0;
    if(x===85&&y===76)return 0;
    return 255;
  });
  const {flat,stats,layers}=D.prepare(E,pic,180);
  assert.deepEqual(flat,pic.rgba);
  for(const id of [2,3,4,6])assert.ok(stats.counts[id]>0,D.names[id]);
  const solid=D.render(136,96,layers,2);
  assert.equal(solid[(64*136+26)*4],255);
  assert.equal(solid[(72*136+32)*4],0);
  assert.equal(stats.changed,0);
});

test('adjacent cel colors, two shadows and light are separate from a hidden edge guide',()=>{
  const pic=sample(96,64,(x,y)=>x<50?[212,128,80]:x<70?[164,93,58]:x<85?[100,60,32]:[250,181,124]);
  const {stats,layers,flat}=D.prepare(E,pic,180);
  for(const id of [7,8,9,10,12])assert.ok(stats.counts[id]>0,JSON.stringify(stats));
  assert.ok(layers.find(l=>l.id===12).hidden);
  assert.deepEqual(flat,pic.rgba);
});

test('repair measures the re-rendered layers and leaves genuine white gaps open',()=>{
  const pic=sample(80,32,(x,y)=>y===15&&x>3&&x<70?x===22?199:x===45?255:0:255);
  const {stats,flat}=D.prepare(E,pic,180);
  assert.equal(stats.corrections,1);
  assert.equal(flat[(15*80+45)*4],255);
  assert.equal(stats.changed,0);
  const color=sample(40,30,(x,y)=>y===14?[25,10,0]:[200,170,110]);
  const fixed=D.prepare(E,color,180);
  assert.ok(fixed.stats.repaired>0);
  assert.equal(fixed.stats.changed,0);
});

test('empty paper is not a shadow or a stroke',()=>{
  const {stats}=D.prepare(E,sample(40,32,()=>255),180);
  assert.deepEqual(stats.counts.slice(1),Array(12).fill(0));
});