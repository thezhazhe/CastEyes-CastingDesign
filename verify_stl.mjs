// 用 CastEyes 相同的读取路径验证生成的 STL：STLLoader 解析 + 有符号体积 + 表面积
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import fs from 'fs';
import path from 'path';

const files = ['cube50','plate20','cylinder100','tube_wall10'];

function meshVol(g){
  const idx=g.index, pa=g.attributes.position;
  let v=0; const va=new THREE.Vector3(),vb=new THREE.Vector3(),vc=new THREE.Vector3();
  for(let i=0;i<idx.count;i+=3){
    va.fromBufferAttribute(pa,idx.getX(i));vb.fromBufferAttribute(pa,idx.getX(i+1));vc.fromBufferAttribute(pa,idx.getX(i+2));
    v+=va.x*(vb.y*vc.z-vb.z*vc.y)-va.y*(vb.x*vc.z-vb.z*vc.x)+va.z*(vb.x*vc.y-vb.y*vc.x);
  }
  return Math.abs(v)/6;
}
function meshArea(g){
  const idx=g.index,pa=g.attributes.position;
  let a=0; const va=new THREE.Vector3(),vb=new THREE.Vector3(),vc=new THREE.Vector3(),e1=new THREE.Vector3(),e2=new THREE.Vector3(),vn=new THREE.Vector3();
  for(let i=0;i<idx.count;i+=3){
    va.fromBufferAttribute(pa,idx.getX(i));vb.fromBufferAttribute(pa,idx.getX(i+1));vc.fromBufferAttribute(pa,idx.getX(i+2));
    e1.subVectors(vb,va);e2.subVectors(vc,va);vn.crossVectors(e1,e2);a+=vn.length();
  }
  return a/2;
}
// 反向检查：有符号体积若不翻转就为负，说明 STL 方向整体反向
function signedVol(g){
  const idx=g.index,pa=g.attributes.position;
  let v=0; const va=new THREE.Vector3(),vb=new THREE.Vector3(),vc=new THREE.Vector3();
  for(let i=0;i<idx.count;i+=3){
    va.fromBufferAttribute(pa,idx.getX(i));vb.fromBufferAttribute(pa,idx.getX(i+1));vc.fromBufferAttribute(pa,idx.getX(i+2));
    v+=va.x*(vb.y*vc.z-vb.z*vc.y)-va.y*(vb.x*vc.z-vb.z*vc.x)+va.z*(vb.x*vc.y-vb.y*vc.x);
  }
  return v/6;
}

const expect = {
  cube50:      {V:125000,  A:15000},
  plate20:     {V:800000,  A:96000},
  cylinder100: {V:392699,  A:31416},
  tube_wall10: {V:141372,  A:33929},
};
let allOk = true;
for (const f of files) {
  const buf = fs.readFileSync(path.join('test_parts', f + '.stl'));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const g = new STLLoader().parse(ab);
  // 建索引
  if(!g.index){const n=g.attributes.position.count/3,idx=new Uint32Array(n*3);for(let i=0;i<n;i++){idx[i*3]=i*3;idx[i*3+1]=i*3+1;idx[i*3+2]=i*3+2};g.setIndex(new THREE.BufferAttribute(idx,1));}
  const V = meshVol(g), A = meshArea(g), sV = signedVol(g);
  const e = expect[f];
  const vOk = Math.abs(V - e.V)/e.V < 0.02;
  const aOk = Math.abs(A - e.A)/e.A < 0.02;
  const sOk = sV > 0; // 有符号体积应为正（方向朝外一致）
  if(!(vOk&&aOk&&sOk)) allOk = false;
  console.log((vOk&&aOk&&sOk?'✅':'❌') + ' ' + f
    + '  V=' + (V/1000).toFixed(1) + 'cm³(理论' + (e.V/1000).toFixed(0) + ')'
    + '  A=' + (A/100).toFixed(1) + 'cm²(理论' + (e.A/100).toFixed(0) + ')'
    + '  有符号=' + sV.toFixed(0) + (sV>0?'(朝外✓)':'(反向✗)'));
}
console.log(allOk ? '\n全部通过' : '\n有失败');
process.exit(allOk?0:1);
