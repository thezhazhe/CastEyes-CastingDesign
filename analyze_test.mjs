// 用 CastEyes 真实算法（提取自 CastEyes.html）实测 4 个标准验证件
// 复现 runA：BVH 三射线投票距离场 + sm3平滑 + findHS多热节 + wallStats壁厚
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { MeshBVH } from 'three-mesh-bvh';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, 'CastEyes.html'), 'utf8');
function extract(name) {
  const i = src.indexOf('function ' + name + '(');
  if (i < 0) throw new Error('not found: ' + name);
  let depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
const sm3 = eval('(' + extract('sm3') + ')');
const grow = eval('(' + extract('grow') + ')');
const findHS = eval('(' + extract('findHS') + ')');
const wallStats = eval('(' + extract('wallStats') + ')');
const refineMax = eval('(' + extract('refineMax') + ')');

// 预期（理论）：Mcmm, 壁厚主体mm, 热节数
const expect = {
  cube50:      { mc: 25, wall: null,  hs: 1 },
  plate20:     { mc: 10, wall: 20,    hs: 1 },
  cylinder100: { mc: 25, wall: null,  hs: 1 },
  tube_wall10: { mc: 5,  wall: 10,    hs: 1 },
};

let allOk = true;
for (const f of Object.keys(expect)) {
  const buf = fs.readFileSync(path.join('test_parts', f + '.stl'));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const g = new STLLoader().parse(ab);
  g.computeBoundingBox();
  const c = new THREE.Vector3(); g.boundingBox.getCenter(c);
  const pa = g.attributes.position;
  for (let i = 0; i < pa.count; i++) { pa.array[i*3]-=c.x; pa.array[i*3+1]-=c.y; pa.array[i*3+2]-=c.z; }
  pa.needsUpdate = true;
  if (!g.index) { const n = pa.count/3, idx = new Uint32Array(n*3); for (let i=0;i<n;i++){idx[i*3]=i*3;idx[i*3+1]=i*3+1;idx[i*3+2]=i*3+2} g.setIndex(new THREE.BufferAttribute(idx,1)); }
  const bb = new THREE.Box3().setFromBufferAttribute(pa);
  const sz = new THREE.Vector3(); bb.getSize(sz);
  const bvh = new MeshBVH(g);

  const gs = 48, mdim = Math.max(sz.x, sz.y, sz.z);
  const vs = mdim/gs, he = vs*gs/2, tot = gs*gs*gs;
  const df = new Float32Array(tot), pt = new THREE.Vector3(), ht = {};
  let ic = 0, maxD = 0;
  const ray = new THREE.Ray(), dA = new THREE.Vector3(1,0.131,0.273).normalize(), dB = new THREE.Vector3(0.273,1,0.131).normalize(), dC = new THREE.Vector3(0.131,0.273,1).normalize();
  for (let i = 0; i < tot; i++) {
    const ix = i%gs, iy = Math.floor(i/gs)%gs, iz = Math.floor(i/(gs*gs));
    pt.set(-he+(ix+0.5)*vs, -he+(iy+0.5)*vs, -he+(iz+0.5)*vs);
    ray.origin.copy(pt); ray.direction.copy(dA); const o1 = ((bvh.raycast(ray, THREE.DoubleSide, 0.001, Infinity).length)%2)===1;
    ray.direction.copy(dB); const o2 = ((bvh.raycast(ray, THREE.DoubleSide, 0.001, Infinity).length)%2)===1;
    let inSide;
    if (o1===o2) inSide = o1;
    else { ray.direction.copy(dC); const o3 = ((bvh.raycast(ray, THREE.DoubleSide, 0.001, Infinity).length)%2)===1; inSide = (o1?1:0)+(o2?1:0)+(o3?1:0) >= 2; }
    if (inSide) { bvh.closestPointToPoint(pt, ht); const d = ht.distance; if (d > 0.001) { const toBox = Math.min(he-Math.abs(pt.x), he-Math.abs(pt.y), he-Math.abs(pt.z)); if (d <= toBox + 0.5*vs) { df[i] = d; ic++; if (d > maxD) maxD = d; } } }
  }
  if (ic === 0) { console.log('❌ ' + f + ' 未找到内部体素'); allOk = false; continue; }

  const sf = sm3(df, gs);
  // 亚体素精化最大距离（与浏览器一致）
  let argi=-1;for(let i=0;i<tot;i++){if(df[i]>0.001&&(argi<0||df[i]>df[argi]))argi=i}
  let maxDr=maxD;
  if(argi>=0){const gx=argi%gs,gy=Math.floor(argi/gs)%gs,gz=Math.floor(argi/(gs*gs));const rm=refineMax(bvh,-he+(gx+0.5)*vs,-he+(gy+0.5)*vs,-he+(gz+0.5)*vs,vs);if(rm>maxDr)maxDr=rm;}
  const hs = findHS(sf, df, gs, vs, he, maxDr, (cx,cy,cz)=>refineMax(bvh,cx,cy,cz,vs));
  const ws = wallStats(df, gs, vs, maxDr);
  const e = expect[f];
  const mcComp = hs.length ? hs[0].mc : maxDr; // 与浏览器一致：默认热节的精化Mc
  const mcErr = Math.abs(mcComp - e.mc);
  const mcOk = mcErr < vs * 1.5;
  const wallOk = e.wall === null || (ws && Math.abs(ws.mode - e.wall) < Math.max(2, vs*1.2));
  const hsOk = hs.length >= e.hs;
  const line = (mcOk && wallOk && hsOk ? '✅' : '❌') + ' ' + f
    + '  Mc=' + mcComp.toFixed(1) + 'mm(理论' + e.mc + ', 误差' + mcErr.toFixed(1) + ')'
    + '  壁厚主体=' + (ws ? ws.mode.toFixed(1) : '?') + 'mm(理论' + (e.wall ?? '—') + ')'
    + '  热节=' + hs.length + '个'
    + '  内部体素=' + ic + '(' + (ic/tot*100).toFixed(1) + '%)';
  console.log(line);
  hs.forEach((h, i) => console.log('    #' + (i+1) + ' Mc=' + h.mc.toFixed(1) + ' 位置(' + h.worldX.toFixed(0) + ',' + h.worldY.toFixed(0) + ',' + h.worldZ.toFixed(0) + ') 区域=' + h.vc + '体素'));
  if (!(mcOk && wallOk && hsOk)) allOk = false;
}
console.log(allOk ? '\n=== 全部测试件通过 ===' : '\n=== 有未达标 ===');
process.exit(allOk ? 0 : 1);
