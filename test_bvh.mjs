// CastEyes BVH 引擎验证脚本 v5
// 关键修复：BVH 构建可能修改 geometry index → 必须在 BVH 构建后取法线
import * as THREE from 'three';
import { MeshBVH, getTriangleHitPointInfo } from 'three-mesh-bvh';
import fs from 'fs';

// ============================================
// 1. STL 解析
// ============================================
function parseSTL(filepath) {
  const buf = fs.readFileSync(filepath);
  const count = buf.readUInt32LE(80);
  console.log(`STL: ${filepath}`);
  console.log(`  文件大小: ${buf.length} 字节  三角面: ${count}`);
  const pos = [];
  let offset = 84;
  for (let i = 0; i < count; i++) {
    offset += 12;
    for (let j = 0; j < 3; j++) {
      pos.push(buf.readFloatLE(offset), buf.readFloatLE(offset+4), buf.readFloatLE(offset+8));
      offset += 12;
    }
    offset += 2;
  }
  return new Float32Array(pos);
}

// ============================================
// 2. 几何体 + BVH + 法线
// ============================================
function prepare(positions) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeBoundingBox();

  // 信息
  const bb = geo.boundingBox;
  const size = new THREE.Vector3(); bb.getSize(size);
  const c = new THREE.Vector3(); bb.getCenter(c);
  console.log(`  原始: X[${bb.min.x.toFixed(1)},${bb.max.x.toFixed(1)}] 尺寸 ${size.x.toFixed(1)}×${size.y.toFixed(1)}×${size.z.toFixed(1)}`);

  // 居中
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    p.array[i*3] -= c.x; p.array[i*3+1] -= c.y; p.array[i*3+2] -= c.z;
  }
  p.needsUpdate = true;

  // 索引（STL 需要）
  const nTri = p.count / 3;
  const idx = new Uint32Array(nTri * 3);
  for (let i = 0; i < nTri; i++) { idx[i*3]=i*3; idx[i*3+1]=i*3+1; idx[i*3+2]=i*3+2; }
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingBox();

  // ★★★ 先建立 BVH — 它可能修改 geometry.index ★★★
  const t0 = performance.now();
  const bvh = new MeshBVH(geo);
  console.log(`  BVH: ${(performance.now()-t0).toFixed(0)}ms`);

  // ★★★ BVH 构建后，再从 geometry 取面法线 ★★★
  // 此时 geometry.index 已经和 BVH 的 faceIndex 一致
  const numTris = geo.index.count / 3;
  const fnormals = new Float32Array(numTris * 3);
  const tmpPt = new THREE.Vector3();
  const info = { face: { normal: new THREE.Vector3() } };
  for (let i = 0; i < numTris; i++) {
    getTriangleHitPointInfo(tmpPt, geo, i, info);
    fnormals[i*3] = info.face.normal.x;
    fnormals[i*3+1] = info.face.normal.y;
    fnormals[i*3+2] = info.face.normal.z;
  }

  return { geo, bvh, size, fnormals };
}

// ============================================
// 3. 单点测试
// ============================================
function testPt(bvh, geo, fnormals, label, wx, wy, wz) {
  const hit = bvh.closestPointToPoint(new THREE.Vector3(wx, wy, wz), {});
  if (!hit) { console.log(`  ${label}: → 无命中`); return; }
  const fi = hit.faceIndex;
  const nx = fnormals[fi*3], ny = fnormals[fi*3+1], nz = fnormals[fi*3+2];
  const dx = wx - hit.point.x, dy = wy - hit.point.y, dz = wz - hit.point.z;
  const dot = dx*nx + dy*ny + dz*nz;
  const inside = dot < 0;
  console.log(`  ${label}: (${wx.toFixed(1)},${wy.toFixed(1)},${wz.toFixed(1)})`);
  console.log(`    fi=${fi} 最近=(${hit.point.x.toFixed(4)},${hit.point.y.toFixed(4)},${hit.point.z.toFixed(4)})  dist=${hit.distance.toFixed(4)}`);
  console.log(`    法线=(${nx.toFixed(4)},${ny.toFixed(4)},${nz.toFixed(4)})  dot=${dot.toFixed(4)}  ${inside?'✅ 内部':'外部'}`);
  return { inside, dist: hit.distance };
}

// ============================================
// 4. 距离场
// ============================================
function computeDF(bvh, geo, fnormals, bboxSize, gs) {
  const maxDim = Math.max(bboxSize.x, bboxSize.y, bboxSize.z);
  const vs = maxDim / gs;
  const halfSz = vs * gs / 2;
  const total = gs * gs * gs;
  console.log(`\n  网格: ${gs}³  体素: ${vs.toFixed(4)}mm  半长: ${halfSz.toFixed(4)}mm  点数: ${total}`);

  const df = new Float32Array(total);
  const pt = new THREE.Vector3();
  let intCnt = 0, maxD = 0;

  for (let i = 0; i < total; i++) {
    const x = i % gs, y = Math.floor(i/gs) % gs, z = Math.floor(i/(gs*gs));
    pt.set(-halfSz + (x+0.5)*vs, -halfSz + (y+0.5)*vs, -halfSz + (z+0.5)*vs);
    const hit = bvh.closestPointToPoint(pt, {});
    if (!hit || hit.distance <= 0.001) continue;
    const fi = hit.faceIndex;
    const dot = (pt.x-hit.point.x)*fnormals[fi*3] + (pt.y-hit.point.y)*fnormals[fi*3+1] + (pt.z-hit.point.z)*fnormals[fi*3+2];
    if (dot < 0) { df[i] = hit.distance; intCnt++; if (hit.distance > maxD) maxD = hit.distance; }
  }
  console.log(`  内部体素: ${intCnt} (${(intCnt/total*100).toFixed(1)}%)  最大距离: ${maxD.toFixed(4)}`);
  return { df, vs, halfSz, maxD, intCnt };
}

// ============================================
// 5. 热节
// ============================================
function findHS(df, gs, vs, halfSz, th=0.7) {
  let maxD = 0;
  for (let i = 0; i < df.length; i++) if (df[i] > maxD) maxD = df[i];
  const thr = maxD * th;
  let sx=0, sy=0, szSum=0, sw=0, cnt=0;
  for (let x=0; x<gs; x++) for (let y=0; y<gs; y++) for (let z=0; z<gs; z++) {
    const i = (x*gs + y)*gs + z;
    if (df[i] >= thr) { sx+=x*df[i]; sy+=y*df[i]; szSum+=z*df[i]; sw+=df[i]; cnt++; }
  }
  if (sw===0) { console.log('  无热节'); return []; }
  const cx=sx/sw, cy=sy/sw, cz=szSum/sw;
  return [{wx:-halfSz+(cx+0.5)*vs, wy:-halfSz+(cy+0.5)*vs, wz:-halfSz+(cz+0.5)*vs, mc:maxD}];
}

// =============== MAIN ===============
console.log('='.repeat(60));
console.log('  CastEyes BVH 引擎 — 自动化验证 v5');
console.log('='.repeat(60));
const STL = 'D:/STL文件/测试v.123555.stl';
const GS = 64;

const positions = parseSTL(STL);
const { geo, bvh, size, fnormals } = prepare(positions);
console.log();

console.log('单点测试:'); console.log('-'.repeat(40));
testPt(bvh, geo, fnormals, '原点', 0,0,0);
testPt(bvh, geo, fnormals, 'X表面', 25.5,0,0);
testPt(bvh, geo, fnormals, 'X+10', 10,0,0);
testPt(bvh, geo, fnormals, 'Z+10', 0,0,10);
testPt(bvh, geo, fnormals, '外部', 50,50,50);
testPt(bvh, geo, fnormals, 'X-10', -10,0,0);
testPt(bvh, geo, fnormals, 'Y+20', 0,20,0);
console.log();

console.log('距离场:'); console.log('-'.repeat(40));
const { df, vs, halfSz, maxD } = computeDF(bvh, geo, fnormals, size, GS);
console.log();

console.log('热节:'); console.log('-'.repeat(40));
const hs = findHS(df, GS, vs, halfSz, 0.7);
if (hs.length) {
  console.log(`  位置: (${hs[0].wx.toFixed(4)}, ${hs[0].wy.toFixed(4)}, ${hs[0].wz.toFixed(4)})  Mc=${hs[0].mc.toFixed(4)}`);
}

// 验证
console.log('\n' + '='.repeat(60));
const expMc = Math.min(size.x, size.y, size.z) / 2;
const ok = hs.length > 0 &&
  Math.abs(hs[0].wx) < vs && Math.abs(hs[0].wy) < vs && Math.abs(hs[0].wz) < vs &&
  Math.abs(hs[0].mc - expMc) < vs;
console.log(`  预期中心: (0, 0, 0)  Mc=${expMc.toFixed(2)}`);
console.log(`  实际: (${hs[0]?.wx.toFixed(2)}, ${hs[0]?.wy.toFixed(2)}, ${hs[0]?.wz.toFixed(2)})  Mc=${hs[0]?.mc.toFixed(2)}`);
console.log(`  误差容限: ${vs.toFixed(4)}mm (1体素)`);
console.log(ok ? '  ✅ 全部通过！算法正确' : '  ❌ 需要排查');
console.log('='.repeat(60));
