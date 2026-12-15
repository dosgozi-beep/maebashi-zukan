// 前橋3Dさんぽ ― 本物の地形・空中写真・建物の上を歩いて、前橋図鑑の先人たちを訪ねる
import * as THREE from './lib/three.module.min.js';

const D = 'data/';
const $ = s => document.querySelector(s);
const isTouch = matchMedia('(pointer:coarse)').matches;
const lowGPU = isTouch || (navigator.hardwareConcurrency || 4) <= 4;
const hash = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

// ---------- 読み込みの進み具合 ----------
let loaded = 0, total = 1;
const prog = (msg) => { if (window.__ldProg) window.__ldProg(Math.min(.97, loaded / total), msg); else if (msg) $('#ld-msg').textContent = msg; };
async function fetchBuf(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const b = await r.arrayBuffer(); loaded++; prog(); return b; }
async function fetchJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const j = await r.json(); loaded++; prog(); return j; }
const texLoader = new THREE.TextureLoader();
function loadTex(u) { return new Promise((ok, ng) => texLoader.load(u, t => { loaded++; prog(); ok(t); }, undefined, ng)); }

// ---------- メイン ----------
const meta = await fetchJSON(D + 'meta.json');
const [EX0, EZ0, EX1, EZ1] = meta.ext;
const LL = (lat, lon) => [(lon - meta.lon0) * meta.kx, -(lat - meta.lat0) * meta.kz];
const [GX, GY] = meta.photo.grid;
total = 13 + GX * GY;
prog('地形を読みこんでいます');
const lod2P = fetch('lod2/index.json').then(r => r.ok ? r.json() : null).catch(() => null);
const [demBuf, farBuf, bldBuf, osm, spotsJ, people] = await Promise.all([
  fetchBuf(D + 'dem.bin'), fetchBuf(D + 'far.bin'), fetchBuf(D + 'bld.bin'), fetchJSON(D + 'osm.json'), fetchJSON('spots.json'), fetchJSON('people.json')
]);

// 標高
const DW = meta.dem.w, DH = meta.dem.h, dem = new Uint16Array(demBuf);
const BASE = meta.dem.min;
function H(x, z) {
  let u = (x - EX0) / (EX1 - EX0) * (DW - 1), v = (z - EZ0) / (EZ1 - EZ0) * (DH - 1);
  u = Math.max(0, Math.min(DW - 1.001, u)); v = Math.max(0, Math.min(DH - 1.001, v));
  const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * DW + i;
  const a = dem[k], b = dem[k + 1], c = dem[k + DW], d = dem[k + DW + 1];
  return ((a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv) / 100;
}

// ---------- レンダラー ----------
const renderer = new THREE.WebGLRenderer({ antialias: !lowGPU, powerPreference: 'high-performance' });
let PR = Math.min(devicePixelRatio, lowGPU ? 1.3 : 1.5); renderer.setPixelRatio(PR);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
$('#view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.1, 90000);
const SKY_H = new THREE.Color('#c4d6e6'), SKY_T = new THREE.Color('#3f78bf');
scene.fog = new THREE.FogExp2(SKY_H.getHex(), 0.0005);
const sunDir = new THREE.Vector3(-0.42, 0.58, 0.70).normalize();  // 南南西からの午後の光
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const LOD = [], LODS = [], VIS = lowGPU ? 1150 : 2000, VIS_S = lowGPU ? 420 : 700;
scene.fog.density = lowGPU ? 0.0008 : 0.00048;
const U_TIME = { value: 0 };

// 空（雲つき）
{
  const g = new THREE.SphereGeometry(80000, 48, 24);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: SKY_T }, hor: { value: SKY_H }, sun: { value: sunDir }, t: U_TIME },
    vertexShader: 'varying vec3 vd;void main(){vd=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}',
    fragmentShader: `uniform vec3 top,hor,sun;uniform float t;varying vec3 vd;
    float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+1.),f.x),f.y);}
    float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n2(p);p*=2.03;a*=.5;}return s;}
    void main(){float h=max(vd.y,0.);vec3 c=mix(hor,top,pow(h,.5));
     float s=max(dot(vd,sun),0.);c+=vec3(1.,.92,.78)*(pow(s,1200.)*40.+pow(s,10.)*.25);
     if(vd.y>0.01){vec2 p=vd.xz/vd.y*.9+vec2(t*.004,t*.0015);float cl=smoothstep(.52,.78,fbm(p*1.2));cl*=smoothstep(.02,.18,vd.y);
      vec3 cc=mix(vec3(.92,.94,.97),vec3(.62,.66,.72),smoothstep(.6,1.,fbm(p*1.2+.3)))*(1.+.4*pow(s,6.));c=mix(c,cc,cl*.85);}
     if(vd.y<0.)c=hor;gl_FragColor=vec4(c,1.);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
    }`
  });
  const sky = new THREE.Mesh(g, m); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
  scene.userData.sky = sky;
}
const hemi = new THREE.HemisphereLight(0xd9e8f7, 0x8f846c, 1.7); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.7); sun.position.copy(sunDir).multiplyScalar(300);
sun.castShadow = true; const SH = lowGPU ? 70 : 110;
sun.shadow.mapSize.set(lowGPU ? 1024 : 2048, lowGPU ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 900 }); sun.shadow.camera.updateProjectionMatrix();
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.5;
scene.add(sun, sun.target);

// 共通：細かい凹凸のノイズ
const hash2 = (a, b) => hash(a, b);
const detailTex = (() => { const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), im = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) { const r = hash(i, 11), g = hash(i, 13); const k = i * 4; im.data[k] = 110 + r * 120; im.data[k + 1] = 90 + g * 150; im.data[k + 2] = 128; im.data[k + 3] = 255; }
  x.putImageData(im, 0, 0); x.globalAlpha = .5; x.filter = 'blur(1px)'; x.drawImage(cv, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; })();
function canvasTex(w, h, draw, srgb = true) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }
const speckle = (x, w, h, base, amp, n) => { x.fillStyle = base; x.fillRect(0, 0, w, h); for (let i = 0; i < n; i++) { const v = (hash(i, 3) - .5) * amp; x.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v)})`; x.fillRect(hash(i, 5) * w, hash(i, 7) * h, 1 + hash(i, 9) * 2, 1 + hash(i, 2) * 2); } };
// 霧を遠景だけ弱めるための差し替え
const fogCap = (cap) => (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
  float fogFactor = min(1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth ), ${cap});
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  #endif`); };

// 登場シーンが終わってから、重い組み立てを始める（最大15秒待つ）
if (window.__ldGate) await Promise.race([window.__ldGate, new Promise(r => setTimeout(r, 15000))]);
// ---------- 地面（空中写真を貼った地形） ----------
const photoTex = [];
const tW = (EX1 - EX0) / GX, tH = (EZ1 - EZ0) / GY;
const GSTEP = lowGPU ? 12 : 8, GNX = Math.ceil(tW / GSTEP), GNZ = Math.ceil(tH / GSTEP), GSX = tW / GNX, GSZ = tH / GNZ;
// 描画している地面と同じ三角形で高さを求める（道・人・案内線を地面にぴったり乗せる）
function Hg(x, z) {
  let u = (x - EX0) / GSX, v = (z - EZ0) / GSZ;
  const A = Math.max(0, Math.min(GNX * GX - 1, Math.floor(u))), B = Math.max(0, Math.min(GNZ * GY - 1, Math.floor(v)));
  const fu = Math.min(1, Math.max(0, u - A)), fv = Math.min(1, Math.max(0, v - B));
  const X0 = EX0 + A * GSX, Z0 = EZ0 + B * GSZ;
  const h00 = H(X0, Z0), h10 = H(X0 + GSX, Z0), h01 = H(X0, Z0 + GSZ), h11 = H(X0 + GSX, Z0 + GSZ);
  return fu + fv <= 1 ? h00 + fu * (h10 - h00) + fv * (h01 - h00) : h11 + (1 - fu) * (h01 - h11) + (1 - fv) * (h10 - h11);
}
function groundTile(i, j, tex) {
  const x0 = EX0 + i * tW, z0 = EZ0 + j * tH, nx = GNX, nz = GNZ;
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2), idx = [];
  for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
    const k = b * (nx + 1) + a, x = x0 + a / nx * tW, z = z0 + b / nz * tH;
    pos.set([x, H(x, z), z], k * 3); uv.set([a / nx, 1 - b / nz], k * 2);
    if (a < nx && b < nz) { const q = k + nx + 1; idx.push(k, q, k + 1, k + 1, q, q + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshLambertMaterial({ map: tex });
  m.onBeforeCompile = sh => {
    sh.uniforms.det = { value: detailTex };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D det;varying vec3 vWp;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      float d1=texture2D(det,vWp.xz/2.1).r,d2=texture2D(det,vWp.xz/11.).g;float nr=1.-smoothstep(10.,80.,length(vWp-cameraPosition));
      diffuseColor.rgb*=mix(1.,.88+.24*d1*(.7+.3*d2),nr);`);
  };
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; scene.add(mesh); return mesh;
}
prog('空中写真を読みこんでいます');
const texJobs = [];
for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) texJobs.push(loadTex(`${D}photo_${j}_${i}.webp`).then(t => {
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  photoTex[j * GX + i] = t; groundTile(i, j, t);
}));
// 遠景（赤城山・榛名山）
const farTex = await loadTex(D + 'far.webp'); farTex.colorSpace = THREE.SRGBColorSpace; farTex.anisotropy = maxAniso;
{
  const F = meta.far, fd = new Uint16Array(farBuf), [fx0, fz0, fx1, fz1] = F.ext;
  const pos = new Float32Array(F.w * F.h * 3), uv = new Float32Array(F.w * F.h * 2), idx = [];
  for (let b = 0; b < F.h; b++) for (let a = 0; a < F.w; a++) {
    const k = b * F.w + a, x = fx0 + a / (F.w - 1) * (fx1 - fx0), z = fz0 + b / (F.h - 1) * (fz1 - fz0);
    let y = F.min + fd[k] / 10 - BASE;
    const inside = x > EX0 + 40 && x < EX1 - 40 && z > EZ0 + 40 && z < EZ1 - 40;
    if (inside) y -= 8; else if (x > EX0 - 300 && x < EX1 + 300 && z > EZ0 - 300 && z < EZ1 + 300) y -= 1.5;
    pos.set([x, y, z], k * 3); uv.set([a / (F.w - 1), 1 - b / (F.h - 1)], k * 2);
    if (a < F.w - 1 && b < F.h - 1) idx.push(k, k + F.w, k + 1, k + 1, k + F.w, k + F.w + 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.MeshLambertMaterial({ map: farTex, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 6 });
  m.onBeforeCompile = fogCap('0.72');
  const farM = new THREE.Mesh(g, m); farM.renderOrder = -1; scene.add(farM);
}
await Promise.all(texJobs);

const lod2 = await lod2P;
// PLATEAU LOD2 に置きかえる建物（その建物の中心点）
const L2G = new Map();
if (lod2) for (const t of lod2.tiles) for (const [x, z] of t.pts) { const k = Math.floor(x / 20) * 100003 + Math.floor(z / 20); (L2G.get(k) || L2G.set(k, []).get(k)).push([x, z]); }
function hasLod2(xs, zs, minx, maxx, minz, maxz) {
  for (let a = Math.floor(minx / 20); a <= Math.floor(maxx / 20); a++) for (let c = Math.floor(minz / 20); c <= Math.floor(maxz / 20); c++)
    for (const [x, z] of L2G.get(a * 100003 + c) || []) { if (x < minx || x > maxx || z < minz || z > maxz) continue; let ins = false; const n = xs.length;
      for (let i = 0, j = n - 1; i < n; j = i++) if ((zs[i] > z) !== (zs[j] > z) && x < (xs[j] - xs[i]) * (z - zs[i]) / (zs[j] - zs[i]) + xs[i]) ins = !ins; if (ins) return true; }
  return false;
}
// ---------- 建物 ----------
loaded += 1; prog('建物を組み立てています');
await new Promise(r => setTimeout(r, 30));

const PAL = {
  house: ['#ece6da', '#ddd5c4', '#cdbda6', '#f2efe8', '#bdb6ab', '#d6c9b2', '#e3dccd', '#a9a196', '#c9c2b4', '#8f8a82'],
  city: ['#d3d6d8', '#c2c7cb', '#e6e3dc', '#adb2b7', '#d9d1c4', '#bfb7aa', '#9ea6ad', '#b8a894', '#e8e4dc'],
  wood: ['#6a4632', '#5b3a29', '#734f39'], white: ['#efebe3', '#e7e2d7'], brick: ['#9a5a43', '#8c4f3a']
};
const bld = []; // 当たり判定用
const CELL = 24, grid = new Map();
const gkey = (a, b) => a * 100003 + b;
function addCollider(b) {
  for (let a = Math.floor(b.minx / CELL); a <= Math.floor(b.maxx / CELL); a++) for (let c = Math.floor(b.minz / CELL); c <= Math.floor(b.maxz / CELL); c++) {
    const key = gkey(a, c); (grid.get(key) || grid.set(key, []).get(key)).push(b);
  }
}
function minRect(xs, zs) {
  let best = null; const n = xs.length;
  for (let k = 0; k < n; k++) {
    const q = (k + 1) % n, dx = xs[q] - xs[k], dz = zs[q] - zs[k], L = Math.hypot(dx, dz); if (L < 0.5) continue;
    const ux = dx / L, uz = dz / L; let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
    for (let i = 0; i < n; i++) { const a = xs[i] * ux + zs[i] * uz, b = -xs[i] * uz + zs[i] * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  if (b1 - b0 > a1 - a0) { [ux, uz] = [-uz, ux]; [a0, a1, b0, b1] = [b0, b1, -a1, -a0]; }
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  return { area: best.area, ux, uz, L: a1 - a0, W: b1 - b0, cx: ca * ux - cb * uz, cz: ca * uz + cb * ux };
}
{
  const dv = new DataView(bldBuf); const n = dv.getUint32(0, true); let o = 4;
  const CH = 3, CX = GX * CH, CZ = GY * CH;
  const chunks = Array.from({ length: CX * CZ }, () => ({ p: [], n: [], c: [], w: [] }));
  const col = new THREE.Color(), v2 = [];
  const quad = (ch, a, b, c, d, nrm, cc, ww) => { ch.p.push(...a, ...b, ...c, ...a, ...c, ...d); for (let t = 0; t < 6; t++) { ch.n.push(...nrm); ch.c.push(cc.r, cc.g, cc.b); } ch.w.push(...ww); };
  const tri = (ch, a, b, c, cc, wz) => {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0]; const L = Math.hypot(nx, ny, nz) || 1;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; } if (Math.abs(ny / L) < 0.05 && wz === 4) { /* 立った三角形 */ }
    ch.p.push(...a, ...b, ...c); for (let t = 0; t < 3; t++) { ch.n.push(nx / L, ny / L, nz / L); ch.c.push(cc.r, cc.g, cc.b); ch.w.push(0, 0, wz); }
  };
  for (let bi = 0; bi < n; bi++) {
    const nv = dv.getUint16(o, true), hh = dv.getUint16(o + 2, true) / 10, mh = dv.getUint16(o + 4, true) / 10, kind = dv.getUint8(o + 6); o += 7;
    const xs = new Float32Array(nv), zs = new Float32Array(nv);
    let cx = 0, cz = 0, A = 0;
    for (let k = 0; k < nv; k++) { xs[k] = dv.getInt16(o, true) / 10; zs[k] = dv.getInt16(o + 2, true) / 10; o += 4; cx += xs[k]; cz += zs[k]; }
    cx /= nv; cz /= nv;
    for (let k = 0; k < nv; k++) { const q = (k + 1) % nv; A += xs[k] * zs[q] - xs[q] * zs[k]; }
    A /= 2; const area = Math.abs(A);
    if (area < 4) continue;
    const r = hash(bi, 7), r2 = hash(bi, 19);
    let h = hh;
    const houseLike = (kind === 6 && (!hh || hh < 11)) || (kind === 0 && area < 230 && (!hh || hh < 10.5)) || (kind === 7 && area < 150 && (!hh || hh < 10.5));
    if (!h) {
      if (kind === 10) h = 2.6 + r;
      else if (kind === 14) h = 30 + r * 30;
      else if (kind === 13) h = area < 300 ? 9 + r * 6 : area < 1500 ? 12 + r * 10 : 14 + r * 14;
      else if (kind === 2 || kind === 3) h = 7 + r * 4;
      else if (area < 40) h = 2.8 + r * 0.8;
      else if (houseLike) h = 6.3 + r * 1.3;
      else if (area < 450) h = 8.5 + r * 4;
      else if (area < 1500) h = 10 + r * 6;
      else h = 11 + r * 8;
    }
    let base = 1e9; for (let k = 0; k < nv; k++) base = Math.min(base, H(xs[k], zs[k]));
    const y0 = base - 0.4 + mh;
    if (mh < 0.5 && h > 1.6) {
      const b = { xs, zs, minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs) };
      bld.push(b); addCollider(b);
    }
    if (lod2 && hasLod2(xs, zs, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs))) continue;
    const ci = Math.max(0, Math.min(CX - 1, Math.floor((cx - EX0) / tW * CH))), cj = Math.max(0, Math.min(CZ - 1, Math.floor((cz - EZ0) / tH * CH)));
    const ch = chunks[cj * CX + ci];
    const pal = kind === 2 || kind === 3 ? PAL.wood : kind === 1 || kind === 4 ? PAL.white : kind === 11 && r2 < .3 ? PAL.brick : houseLike ? PAL.house : PAL.city;
    col.set(pal[Math.floor(r * 997) % pal.length]);
    // 外壁の種類：1=住宅（サイディング）2=ビル 3=マンション（ベランダ）0=窓なし
    let fac = kind === 2 || kind === 3 || kind === 10 || h < 3.5 ? 0 : houseLike ? 1 : (kind === 7 || (!kind && area < 900 && h > 8 && r2 < .55)) ? 3 : 2;
    if (fac === 2 && (kind === 8 || (r2 > .62 && area < 1200))) fac = 6;
    // 切妻・寄棟屋根（四角に近い住宅）
    let rect = null;
    if (houseLike && area > 35 && nv <= 12 && mh < 0.5) { const R = minRect(xs, zs); if (R && area / R.area > 0.8 && R.W > 4) rect = R; }
    const rh0 = rect ? Math.min(2.6, 0.3 * rect.W) : 0;
    const eave = rect ? (hh ? base + Math.max(2.6, hh - rh0) : base + (area < 60 ? 2.9 : 5.3 + r * 0.8)) : base + Math.max(h, mh + 1);
    const y1 = rect ? eave : eave;
    // 壁
    const sgn = A > 0 ? 1 : -1; let per = 0;
    for (let k = 0; k < nv; k++) {
      const q = (k + 1) % nv, ax = xs[k], az = zs[k], bx = xs[q], bz = zs[q];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 0.05) continue;
      const nx = sgn * dz / L, nz = -sgn * dx / L;
      const u0 = per / 3.4, u1 = (per + L) / 3.4, v0 = (y0 - base) / 3.0, v1 = (y1 - base) / 3.0; per += L;
      quad(ch, [ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], [nx, 0, nz], col, [u0, v0, fac, u1, v0, fac, u1, v1, fac, u0, v0, fac, u1, v1, fac, u0, v1, fac]);
    }
    if (rect) {
      const { ux, uz, L, W, cx: rx, cz: rz } = rect, o2 = 0.45, rh = Math.min(2.6, 0.3 * W), yr = eave + rh, ye = eave - 0.12;
      const vx = -uz, vz = ux, P = (a, b, y) => [rx + ux * a + vx * b, y, rz + uz * a + vz * b];
      const la = L / 2 + o2, wb = W / 2 + o2;
      const A1 = P(-la, -wb, ye), B1 = P(la, -wb, ye), C1 = P(la, wb, ye), D1 = P(-la, wb, ye);
      if (r2 < 0.55) { // 切妻
        const R1 = P(-la, 0, yr), R2 = P(la, 0, yr);
        tri(ch, A1, B1, R2, col, 4); tri(ch, A1, R2, R1, col, 4); tri(ch, C1, D1, R1, col, 4); tri(ch, C1, R1, R2, col, 4);
        // 妻壁
        const g1 = P(-L / 2, -W / 2, eave), g2 = P(-L / 2, W / 2, eave), g3 = P(-L / 2, 0, yr - 0.05), g4 = P(L / 2, -W / 2, eave), g5 = P(L / 2, W / 2, eave), g6 = P(L / 2, 0, yr - 0.05);
        const pushG = (a, b, c, nx, nz) => { ch.p.push(...a, ...b, ...c); for (let t = 0; t < 3; t++) { ch.n.push(nx, 0, nz); ch.c.push(col.r, col.g, col.b); ch.w.push(0, 0, 5); } };
        pushG(g1, g2, g3, -ux, -uz); pushG(g4, g5, g6, ux, uz);
      } else { // 寄棟
        const k = Math.max(0, la - wb), R1 = P(-k, 0, yr), R2 = P(k, 0, yr);
        tri(ch, A1, B1, R2, col, 4); tri(ch, A1, R2, R1, col, 4); tri(ch, C1, D1, R1, col, 4); tri(ch, C1, R1, R2, col, 4);
        tri(ch, D1, A1, R1, col, 4); tri(ch, B1, C1, R2, col, 4);
      }
      // 軒下のふた
      v2.length = 0; for (let k = 0; k < nv; k++) v2.push(new THREE.Vector2(xs[k], zs[k]));
      let tris2; try { tris2 = THREE.ShapeUtils.triangulateShape(v2, []); } catch (e) { tris2 = []; }
      for (const t of tris2) for (const k of t) { ch.p.push(xs[k], eave - 0.02, zs[k]); ch.n.push(0, -1, 0); ch.c.push(col.r * .6, col.g * .6, col.b * .6); ch.w.push(0, 0, 0); }
    } else {
      // 平らな屋根（空中写真の色）＋ふち
      v2.length = 0; for (let k = 0; k < nv; k++) v2.push(new THREE.Vector2(xs[k], zs[k]));
      let tris; try { tris = THREE.ShapeUtils.triangulateShape(v2, []); } catch (e) { tris = []; }
      for (const t of tris) for (const k of t) { ch.p.push(xs[k], y1, zs[k]); ch.n.push(0, 1, 0); ch.c.push(col.r, col.g, col.b); ch.w.push(0, 0, 4); }
    }
  }
  chunks.forEach((ch, idx) => {
    if (!ch.p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ch.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(ch.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(ch.c, 3)); g.setAttribute('aw', new THREE.Float32BufferAttribute(ch.w, 3));
    const i = Math.floor((idx % CX) / CH), j = Math.floor(Math.floor(idx / CX) / CH);
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const tile = new THREE.Vector4(EX0 + i * tW, EZ0 + j * tH, tW, tH), roofMap = photoTex[j * GX + i];
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { roofMap: { value: roofMap }, tile: { value: tile }, vis: { value: VIS } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aw;varying vec3 vAw;varying vec3 vWp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAw=aw;vWp=(modelMatrix*vec4(transformed,1.)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D roofMap;uniform vec4 tile;uniform float vis;varying vec3 vAw;varying vec3 vWp;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float ty=vAw.z;
        if(ty>3.5&&ty<4.5){vec2 ruv=vec2((vWp.x-tile.x)/tile.z,1.-(vWp.z-tile.y)/tile.w);diffuseColor.rgb=texture2D(roofMap,clamp(ruv,.001,.999)).rgb*1.12;}
        else if(ty>5.5&&ty<6.5&&vAw.y<1.){vec2 f=fract(vAw.xy);float sh=step(.06,f.x)*step(f.x,.94)*step(.08,vAw.y)*step(vAw.y,.72);
          vec3 shop=mix(vec3(.1,.12,.13),vec3(.55,.5,.42),smoothstep(.1,.7,vAw.y)*.5+.1*step(.5,fract(vAw.x*2.)));
          vec3 aw=mix(vec3(.55,.12,.1),vec3(.12,.3,.45),step(.5,fract(sin(floor(vAw.x)*7.1)*91.3)));
          diffuseColor.rgb=mix(diffuseColor.rgb*.85,shop,sh);diffuseColor.rgb=mix(diffuseColor.rgb,aw,step(.74,vAw.y)*step(vAw.y,.86));}
        else if(ty>.5&&ty<6.5){float ty2=ty>5.5?2.:ty;vec2 f=fract(vAw.xy);float fl=floor(vAw.y);
          vec3 wall=diffuseColor.rgb;
          ty=ty2;if(ty<1.5){wall*=1.-.06*step(.86,fract(vAw.y*3./.24));}
          float sx=ty<1.5?.3:ty<2.5?.16:.22,y0=ty<1.5?.36:ty<2.5?.3:.34,y1=ty<1.5?.78:.86;
          float w=step(sx,f.x)*step(f.x,1.-sx)*step(y0,f.y)*step(f.y,y1)*step(.2,vAw.y);
          if(ty<1.5)w*=step(.5,fract(sin(dot(floor(vAw.xy),vec2(12.9898,78.233)))*43758.5));
          float fr=w*(1.-step(sx+.025,f.x)*step(f.x,1.-sx-.025)*step(y0+.035,f.y)*step(f.y,y1-.035));
          vec3 glass=mix(vec3(.025,.035,.05),vec3(.16,.22,.3),smoothstep(y0,y1,f.y)*.9);
          wall=mix(wall,glass,w);wall=mix(wall,vec3(.62),fr*.7);
          if(ty>2.5){float bal=step(f.y,.3)*step(.9,vAw.y);float bars=step(.55,fract(vAw.x*3.4*5.));wall=mix(wall,mix(wall*.72,vec3(.5,.52,.54),bars*.5),bal);wall*=1.-.25*bal*step(.27,f.y);}
          wall*=1.-.16*smoothstep(.06,0.,f.y)*step(.9,vAw.y);
          diffuseColor.rgb=wall;}
        diffuseColor.rgb*=mix(.62,1.,smoothstep(0.,.8,vAw.y+step(3.5,vAw.z)*step(vAw.z,5.5)));`)
        .replace('#include <fog_fragment>', `#ifdef USE_FOG
        float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
        fogFactor=max(fogFactor,smoothstep(vis*.72,vis,vFogDepth));
        gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
        #endif`);
    };
    g.computeBoundingSphere(); const mesh = new THREE.Mesh(g, m); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); LOD.push(mesh);
  });
}
// 細い物（電柱・木の幹）の当たり判定
const pcells = new Map();
function addPost(x, z, r) { const k = gkey(Math.floor(x / CELL), Math.floor(z / CELL)); (pcells.get(k) || pcells.set(k, []).get(k)).push([x, z, r]); }
function blocked(x, z, r = 0.5) {
  const cx0 = Math.floor((x - r) / CELL), cx1 = Math.floor((x + r) / CELL), cz0 = Math.floor((z - r) / CELL), cz1 = Math.floor((z + r) / CELL);
  for (let a = cx0; a <= cx1; a++) for (let c = cz0; c <= cz1; c++) {
    for (const [qx, qz, qr] of pcells.get(gkey(a, c)) || []) if (Math.hypot(qx - x, qz - z) < qr + r * 0.6) return true;
    const cand = grid.get(gkey(a, c)); if (!cand) continue;
    for (const b of cand) {
      if (x < b.minx - r || x > b.maxx + r || z < b.minz - r || z > b.maxz + r) continue;
      const n = b.xs.length; let ins = false;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        if ((b.zs[i] > z) !== (b.zs[j] > z) && x < (b.xs[j] - b.xs[i]) * (z - b.zs[i]) / (b.zs[j] - b.zs[i]) + b.xs[i]) ins = !ins;
        // 壁までの距離
        const ax = b.xs[j], az = b.zs[j], ex = b.xs[i] - ax, ez = b.zs[i] - az, L2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2)), dx = ax + ex * t - x, dz = az + ez * t - z;
        if (dx * dx + dz * dz < r * r) return true;
      }
      if (ins) return true;
    }
  }
  return false;
}

loaded += 1; prog('道と川を描いています');
await new Promise(r => setTimeout(r, 30));
// ---------- 道路・歩道・川 ----------
const junc = new Map(); // 交差点の点
const jk = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
for (const r of osm.roads) r.p.forEach(([x, z], i) => { const k = jk(x, z); junc.set(k, (junc.get(k) || 0) + (i === 0 || i === r.p.length - 1 ? 1 : 2)); });
const isJ = (x, z) => (junc.get(jk(x, z)) || 0) >= 3;
const WID = { trunk: 12, primary: 11, secondary: 9.5, tertiary: 8, primary_link: 7, secondary_link: 6, tertiary_link: 6, residential: 5, unclassified: 5, living_street: 4, service: 3.6, pedestrian: 5 };
const dens = (p, step) => { const o = [{ x: p[0][0], z: p[0][1], j: isJ(p[0][0], p[0][1]) }]; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / step); for (let k = 1; k <= n; k++) o.push({ x: ax + (bx - ax) * k / n, z: az + (bz - az) * k / n, j: k === n && isJ(bx, bz) }); } return o; };
// 交差点までの距離（道に沿って）
function jdist(q) { let acc = 1e9; for (let i = 0; i < q.length; i++) { if (i) acc += Math.hypot(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z); if (q[i].j) acc = 0; q[i].jd = acc; }
  acc = 1e9; for (let i = q.length - 1; i >= 0; i--) { if (i < q.length - 1) acc += Math.hypot(q[i].x - q[i + 1].x, q[i].z - q[i + 1].z); if (q[i].j) acc = 0; q[i].jd = Math.min(q[i].jd, acc); } }
const roadsD = [];
for (const r0 of osm.roads) { const w = WID[r0.k]; if (!w || r0.p.length < 2) continue; const q = dens(r0.p, 5); jdist(q); roadsD.push({ k: r0.k, w, n: r0.n, q, id: roadsD.length }); }
const RG = new Map();
for (const r of roadsD) for (let i = 1; i < r.q.length; i++) { const a = r.q[i - 1], b = r.q[i]; const k = gkey(Math.floor((a.x + b.x) / 2 / CELL), Math.floor((a.z + b.z) / 2 / CELL)); (RG.get(k) || RG.set(k, []).get(k)).push([a.x, a.z, b.x, b.z, r.w / 2]); }
function onRoad(x, z, m = 0.3) {
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let a = cx - 1; a <= cx + 1; a++) for (let c = cz - 1; c <= cz + 1; c++) for (const [ax, az, bx, bz, hw] of RG.get(gkey(a, c)) || []) {
    const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
    if (Math.hypot(ax + ex * t - x, az + ez * t - z) < hw + m) return true;
  }
  return false;
}
function ribbon(B, q, w, y, dz0 = 0) {
  const hw = w / 2; let acc = 0; const base = B.P.length / 3;
  for (let i = 0; i < q.length; i++) {
    const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    if (i) acc += Math.hypot(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z);
    const lx = q[i].x - dz * hw, lz = q[i].z + dx * hw, rx = q[i].x + dz * hw, rz = q[i].z - dx * hw;
    B.P.push(lx, Hg(lx, lz) + y, lz, rx, Hg(rx, rz) + y, rz); B.U.push(0, acc, 1, acc); B.A.push(w, q[i].jd ?? 99, w, q[i].jd ?? 99);
    if (i) { const k = base + i * 2; B.I.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
}
// 一段高い歩道（縁石つき）。交差点の近くでは切って横断歩道につなぐ
function sidewalk(B, q, w, side) {
  const in0 = w / 2, out0 = w / 2 + 2.8, top = 0.17;
  let run = [];
  const flush = () => {
    if (run.length < 2) { run = []; return; }
    const base = B.P.length / 3;
    for (let i = 0; i < run.length; i++) {
      const c = run[i], a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)];
      let dx = b.x - a.x, dz = b.z - a.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      const nx = dz * side, nz = -dx * side;
      const ix = c.x + nx * in0, iz = c.z + nz * in0, ox = c.x + nx * out0, oz = c.z + nz * out0, hi = Hg(ix, iz), ho = Hg(ox, oz);
      // 上面（内→外）と縁石の立ち上がり（下→上）
      B.P.push(ix, hi + top, iz, ox, ho + top, oz, ix, hi + 0.02, iz, ix, hi + top, iz);
      B.U.push(0, 0, 1, 0, -1, 0, -1, 0); B.A.push(0, 0, 0, 0, 0, 0, 0, 0);
      if (i) { const k = base + i * 4, p = k - 4; B.I.push(p, p + 1, k, p + 1, k + 1, k, p + 2, p + 3, k + 2, p + 3, k + 3, k + 2); }
    }
    run = [];
  };
  for (const c of q) { if (c.jd > w * 0.5 + 6) run.push(c); else flush(); }
  flush();
}
const blockKey = (x, z) => Math.floor((x - EX0) / 500) * 100 + Math.floor((z - EZ0) / 500);
function buildBlocks(map, mat, order, opts = {}) {
  for (const B of map.values()) {
    if (!B.P.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.U, 2)); g.setAttribute('aRd', new THREE.Float32BufferAttribute(B.A, 2)); g.setIndex(B.I);
    g.computeVertexNormals(); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = order; mesh.receiveShadow = true; scene.add(mesh); (opts.small ? LODS : LOD).push(mesh);
  }
}
const newB = () => ({ P: [], U: [], A: [], I: [] });
{
  const asphalt = canvasTex(256, 256, (x, w, h) => speckle(x, w, h, '#55575b', .25, 9000));
  const paver = canvasTex(256, 256, (x, w, h) => { speckle(x, w, h, '#a9a49b', .18, 6000); x.strokeStyle = 'rgba(80,75,68,.35)'; x.lineWidth = 2; for (let i = 0; i <= 4; i++) { x.beginPath(); x.moveTo(i * 64, 0); x.lineTo(i * 64, h); x.stroke(); x.beginPath(); x.moveTo(0, i * 64); x.lineTo(w, i * 64); x.stroke(); } });
  const roadMat = new THREE.MeshLambertMaterial({ map: asphalt, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  roadMat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aRd;varying vec2 vRd;varying vec2 vUv2;varying vec3 vWp;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvUv2=uv;vRd=aRd;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRd;varying vec2 vUv2;varying vec3 vWp;')
      .replace('#include <map_fragment>', `vec4 sampledDiffuseColor=texture2D(map,vWp.xz/3.2);diffuseColor*=sampledDiffuseColor;
      float wv=vRd.x,jd=vRd.y,u=vUv2.x,v=vUv2.y;float ok=step(wv*.55+2.5,jd);
      float cl=step(abs(u-.5)*wv,.075)*step(fract(v/9.),.55)*step(7.4,wv);
      float el=(step(.3,u*wv)*step(u*wv,.45)+step(.3,(1.-u)*wv)*step((1.-u)*wv,.45))*step(4.4,wv);
      float sl=step(abs(u-.5)*wv,.08)*step(9.,wv)*0.;
      float zebra=(1.-step(wv*.55+1.,jd))*step(wv*.55-2.5,jd)*step(.5,fract(u*wv/.9))*step(7.4,wv)*step(.06,u)*step(u,.94);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.86,.85,.8),clamp((cl+el)*ok+zebra,0.,1.)*.9);`);
  };
  const walkMat = new THREE.MeshLambertMaterial({ map: paver, side: THREE.DoubleSide });
  walkMat.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;varying vec2 vSw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWp=(modelMatrix*vec4(transformed,1.)).xyz;vSw=uv;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;varying vec2 vSw;').replace('#include <map_fragment>', 'diffuseColor*=texture2D(map,vWp.xz/2.4);float curb=step(vSw.x,.07);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.77,.74),curb);diffuseColor.rgb*=1.-.35*step(vSw.x,-.5);'); };
  const RB = new Map(), SB = new Map();
  for (const r of roadsD) {
    const bk = blockKey(r.q[0].x, r.q[0].z);
    if (!RB.has(bk)) { RB.set(bk, newB()); SB.set(bk, newB()); }
    ribbon(RB.get(bk), r.q, r.w, 0.07);
    if (r.w >= 7.4) { sidewalk(SB.get(bk), r.q, r.w, 1); sidewalk(SB.get(bk), r.q, r.w, -1); }
  }
  buildBlocks(RB, roadMat, 1); buildBlocks(SB, walkMat, 0);
  // 川（広瀬川など）
  const waterMat = new THREE.MeshPhongMaterial({ color: 0x2f4a46, specular: 0x9fb8c0, shininess: 90, bumpMap: detailTex, bumpScale: 0.6, polygonOffset: true, polygonOffsetFactor: -2.5, polygonOffsetUnits: -5 });
  waterMat.onBeforeCompile = sh => { sh.uniforms.t = U_TIME; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float t;').replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_BUMPMAP\nvBumpMapUv=vec2(uv.x*.6,uv.y/7.)+vec2(t*.02,-t*.09);\n#endif'); };
  const WB = new Map();
  for (const wv of osm.water) {
    if (/利根川/.test(wv.n) || wv.p.length < 2) continue;
    const w = parseFloat(wv.w) || (wv.k === 'river' ? 11 : wv.k === 'canal' ? 5 : 3);
    const q = dens(wv.p, 5); const bk = blockKey(q[0].x, q[0].z); if (!WB.has(bk)) WB.set(bk, newB()); ribbon(WB.get(bk), q, w, 0.03);
    wv.q = q; wv.wd = w;
  }
  buildBlocks(WB, waterMat, 0);
}

loaded += 1; prog('電柱と並木を立てています');
await new Promise(r => setTimeout(r, 30));
// ---------- 電柱・街路樹・柳 ----------
const crownCluster = (() => { const parts = [[0, 0, 0, 1], [0.55, -0.25, 0.3, 0.72], [-0.5, -0.2, -0.35, 0.7], [0.1, 0.45, -0.3, 0.62], [-0.2, -0.35, 0.55, 0.6]];
  const P = [], N = []; for (const [x, y, z, s] of parts) { const g = new THREE.IcosahedronGeometry(s, 2).toNonIndexed(); g.translate(x, y, z); const pa = g.attributes.position.array; for (let i = 0; i < pa.length; i += 3) { const j = hash(i, Math.round(s * 100)) * 0.14 - 0.07; pa[i] += j; pa[i + 1] += j; pa[i + 2] -= j; } g.computeVertexNormals(); P.push(...pa); N.push(...g.attributes.normal.array); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); return g; })();
{
  const poleG = new THREE.CylinderGeometry(0.13, 0.19, 11, 8); poleG.translate(0, 5.5, 0);
  const armG = new THREE.BoxGeometry(1.7, 0.12, 0.12); armG.translate(0, 10.3, 0);
  const canG = new THREE.CylinderGeometry(0.28, 0.28, 0.9, 10); canG.translate(0.45, 8.6, 0);
  const trunkG = new THREE.CylinderGeometry(0.14, 0.24, 3, 7); trunkG.translate(0, 1.5, 0);
  const crownG = crownCluster;
  const PB = new Map(); const get = k => PB.get(k) || PB.set(k, { poles: [], cans: [], wires: [], trees: [], wil: [], vend: [], sig: [] }).get(k);
  const keepClear = [LL(spotsJ.start.lat, spotsJ.start.lon), ...spotsJ.spots.map(p => LL(p.lat, p.lon))];
  const sideOK = (x, z, r) => !blocked(x, z, r) && !onRoad(x, z, 0.15) && !keepClear.some(([a, c]) => Math.hypot(a - x, c - z) < 12) && x > EX0 + 10 && x < EX1 - 10 && z > EZ0 + 10 && z < EZ1 - 10;
  for (const r of roadsD) {
    const q = r.q; let acc = 0, last = -999, prev = null; const side = hash(r.id, 31) < .5 ? -1 : 1;
    const poleRoad = r.w < 9.5 && r.w >= 4 && r.k !== 'service';
    for (let i = 1; i < q.length; i++) {
      acc += Math.hypot(q[i].x - q[i - 1].x, q[i].z - q[i - 1].z);
      let dx = q[i].x - q[i - 1].x, dz = q[i].z - q[i - 1].z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      if (poleRoad && acc - last > 30 && q[i].jd > 4) {
        const off = r.w / 2 + 0.35, x = q[i].x + dz * off * side, z = q[i].z - dx * off * side;
        if (sideOK(x, z, 0.4)) {
          const yaw = Math.atan2(dx, dz), B = get(blockKey(x, z)), y = Hg(x, z);
          B.poles.push([x, y, z, yaw]); if (hash(i, r.id) < .25) B.cans.push([x, y, z, yaw]);
          if (hash(i + 7, r.id) < .07) { const vx = x + Math.sin(yaw) * 1.4, vz = z + Math.cos(yaw) * 1.4; if (sideOK(vx, vz, 0.7)) { B.vend.push([vx, Hg(vx, vz), vz, yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2), Math.floor(hash(i, 77) * 4)]); addPost(vx, vz, 0.6); } }
          addPost(x, z, 0.22);
          if (prev && Math.hypot(prev[0] - x, prev[2] - z) < 45) B.wires.push([prev, [x, y, z, yaw]]);
          prev = [x, y, z, yaw]; last = acc;
        } else prev = null;
      }
      if (r.w >= 9.5 && i % 3 === 0 && q[i].jd > 9) for (const sd of [-1, 1]) {
        const off = r.w / 2 + 2.35, x = q[i].x + dz * off * sd, z = q[i].z - dx * off * sd;
        if (sideOK(x, z, 1.2)) { get(blockKey(x, z)).trees.push([x, Hg(x, z), z, 0.9 + hash(i, sd + 5) * 0.4]); addPost(x, z, 0.25); }
      }
    }
  }
  // 信号機（太い道の交差点）
  const sigDone = new Set();
  for (const r of roadsD) if (r.w >= 9.5) for (let i = 0; i < r.q.length; i++) if (r.q[i].j) {
    const k = jk(r.q[i].x, r.q[i].z); if (sigDone.has(k)) continue; sigDone.add(k);
    const a = r.q[Math.max(0, i - 1)], b = r.q[Math.min(r.q.length - 1, i + 1)]; let dx = b.x - a.x, dz = b.z - a.z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    for (const [s1, s2] of [[1, 1], [-1, -1]]) { const off = r.w / 2 + 2.45, x = r.q[i].x + dz * off * s1 + dx * (r.w / 2 + 2) * s2, z = r.q[i].z - dx * off * s1 + dz * (r.w / 2 + 2) * s2;
      if (sideOK(x, z, 0.4)) { get(blockKey(x, z)).sig.push([x, Hg(x, z), z, Math.atan2(dx, dz) + (s2 > 0 ? Math.PI : 0)]); addPost(x, z, 0.2); } }
  }
  // 広瀬川の柳（詩の道）
  for (const wv of osm.water) if (/広瀬川/.test(wv.n) && wv.q) {
    const q = wv.q; for (let i = 1; i < q.length; i += 2) {
      let dx = q[i].x - q[i - 1].x, dz = q[i].z - q[i - 1].z; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      for (const sd of [-1, 1]) { const off = wv.wd / 2 + 2.2, x = q[i].x + dz * off * sd, z = q[i].z - dx * off * sd;
        if (hash(i, sd + 40) < .75 && sideOK(x, z, 1)) { get(blockKey(x, z)).wil.push([x, Hg(x, z), z, 0.85 + hash(i, 9) * 0.35]); addPost(x, z, 0.25); } }
    }
  }
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x9d9a94 }), darkMat = new THREE.MeshLambertMaterial({ color: 0x55575a });
  const mergeG = (parts) => { const P = [], N = [], Cc = []; for (const [g, c] of parts) { const h = g.toNonIndexed(); P.push(...h.attributes.position.array); N.push(...h.attributes.normal.array); for (let i = 0; i < h.attributes.position.count; i++) Cc.push(...c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3)); return g; };
  const bx = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
  const vendG = mergeG([[bx(1, 1.83, .75, 0, .915, 0), [1, 1, 1]], [bx(.86, .75, .02, 0, 1.25, .38), [1.6, 1.6, 1.5]], [bx(.86, .5, .02, 0, .55, .38), [.25, .25, .27]]]);
  const vendMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const sigPoleG = mergeG([[new THREE.CylinderGeometry(.11, .13, 5.4, 8).translate(0, 2.7, 0), [1, 1, 1]], [bx(.08, .08, 3.6, 0, 5.2, -1.8), [1, 1, 1]]]);
  const sigHeadG = mergeG([[bx(1.25, .42, .3, 0, 5.05, -3.3), [.3, .3, .32]], [bx(.28, .28, .04, -.4, 5.05, -3.14), [0.1, 1.4, 0.6]], [bx(.28, .28, .04, 0, 5.05, -3.14), [.35, .3, .1]], [bx(.28, .28, .04, .4, 5.05, -3.14), [.35, .08, .06]]]);
  const sigMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const barkMat = new THREE.MeshLambertMaterial({ color: 0x5b4a3b });
  const leafMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const wireMat = new THREE.LineBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: .85 });
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), Pp = new THREE.Vector3(), E = new THREE.Euler(), C = new THREE.Color();
  const inst = (geo, mat, list, f, shadow = true) => { if (!list.length) return null; const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((it, i) => { f(it, i); im.setMatrixAt(i, M); }); im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); LODS.push(im); return im; };
  for (const B of PB.values()) {
    inst(poleG, poleMat, B.poles, ([x, y, z]) => M.compose(Pp.set(x, y - .1, z), Q.identity(), S.set(1, 1, 1)));
    inst(armG, darkMat, B.poles, ([x, y, z, yaw]) => M.compose(Pp.set(x, y, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(1, 1, 1)), false);
    inst(canG, darkMat, B.cans, ([x, y, z, yaw]) => M.compose(Pp.set(x, y, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(1, 1, 1)), false);
    if (B.wires.length) {
      const P = [];
      for (const [a, b] of B.wires) for (const [lo, hy] of [[-0.75, 10.3], [0.75, 10.3], [0, 8.9]]) {
        const ax = a[0] + Math.cos(a[3]) * lo, az = a[2] - Math.sin(a[3]) * lo;
        const bx = b[0] + Math.cos(b[3]) * lo, bz = b[2] - Math.sin(b[3]) * lo;
        const N = 6; for (let k = 0; k < N; k++) { const t0 = k / N, t1 = (k + 1) / N, sag = t => 4 * t * (1 - t) * 0.45;
          P.push(ax + (bx - ax) * t0, a[1] + (b[1] - a[1]) * t0 + hy - sag(t0), az + (bz - az) * t0, ax + (bx - ax) * t1, a[1] + (b[1] - a[1]) * t1 + hy - sag(t1), az + (bz - az) * t1); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeBoundingSphere();
      const ls = new THREE.LineSegments(g, wireMat); scene.add(ls); LODS.push(ls);
    }
    const VCOL = ['#c8262c', '#1f5fae', '#f2f2ee', '#2b8a4a'];
    const vm = inst(vendG, vendMat, B.vend, ([x, y, z, yaw]) => M.compose(Pp.set(x, y, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(1, 1, 1)));
    if (vm) B.vend.forEach((v, i) => vm.setColorAt(i, C.set(VCOL[v[4]])));
    inst(sigPoleG, poleMat, B.sig, ([x, y, z, yaw]) => M.compose(Pp.set(x, y, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(1, 1, 1)));
    inst(sigHeadG, sigMat, B.sig, ([x, y, z, yaw]) => M.compose(Pp.set(x, y, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(1, 1, 1)), false);
    const keyaki = ['#6f8f45', '#5f7f3d', '#7a9a4c', '#678843'];
    inst(trunkG, barkMat, B.trees, ([x, y, z, s]) => M.compose(Pp.set(x, y, z), Q.identity(), S.set(s, s * 1.3, s)));
    const tc = inst(crownG, leafMat, B.trees, ([x, y, z, s], i) => M.compose(Pp.set(x, y + 5.2 * s, z), Q.setFromEuler(E.set(0, i, 0)), S.set(3 * s, 2.6 * s, 3 * s)));
    if (tc) { B.trees.forEach((t, i) => tc.setColorAt(i, C.set(keyaki[i % 4]))); }
    inst(trunkG, barkMat, B.wil, ([x, y, z, s]) => M.compose(Pp.set(x, y, z), Q.identity(), S.set(s, s * 1.1, s)));
    const wc = inst(crownG, leafMat, B.wil, ([x, y, z, s], i) => M.compose(Pp.set(x, y + 3.3 * s, z), Q.setFromEuler(E.set(0, i, 0)), S.set(2.4 * s, 3.1 * s, 2.4 * s)));
    if (wc) B.wil.forEach((t, i) => wc.setColorAt(i, C.set(i % 2 ? '#8faa4e' : '#9cb85a')));
  }
}

loaded += 1; prog('公園に木を植えています');
await new Promise(r => setTimeout(r, 30));
// ---------- 公園の木 ----------
{
  const pts = [...osm.trees];
  const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) ins = !ins; } return ins; };
  for (const pk of osm.parks) {
    const p = pk.p; if (p.length < 4) continue;
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9; for (const [x, z] of p) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
    const dens = pk.k === 'forest' || pk.k === 'wood' ? 60 : pk.k === 'grass' ? 500 : pk.k === 'cemetery' ? 350 : 140;
    const cnt = Math.min(900, ((mxx - mnx) * (mxz - mnz)) / dens);
    for (let t = 0; t < cnt; t++) {
      const x = mnx + hash(t, pts.length + 1) * (mxx - mnx), z = mnz + hash(t + 99, pts.length + 3) * (mxz - mnz);
      if (inPoly(x, z, p) && !blocked(x, z, 1.5) && !onRoad(x, z, 1)) pts.push([x, z]);
    }
  }
  const TB = new Map(); for (const [x, z] of pts) { const k = blockKey(x, z); (TB.get(k) || TB.set(k, []).get(k)).push([x, z]); }
  const trunkG = new THREE.CylinderGeometry(0.16, 0.26, 2.8, 6); trunkG.translate(0, 1.4, 0);
  const crownG = crownCluster;
  const tm = new THREE.MeshLambertMaterial({ color: 0x584736 }), cm = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color(), e = new THREE.Euler();
  const greens = ['#617f3f', '#6f8c46', '#55733a', '#7d9850', '#66843f', '#587a3e'];
  let gi = 0;
  for (const list of TB.values()) {
    const N = list.length, trunks = new THREE.InstancedMesh(trunkG, tm, N), crowns = new THREE.InstancedMesh(crownG, cm, N);
    list.forEach(([x, z], i) => {
      const r = hash(gi++, 5), y = Hg(x, z) - 0.1, sc = 0.8 + r * 0.9; addPost(x, z, 0.3);
      M.compose(p.set(x, y, z), q.identity(), s.set(sc, sc, sc)); trunks.setMatrixAt(i, M);
      M.compose(p.set(x, y + 3.9 * sc, z), q.setFromEuler(e.set(r, r * 3, 0)), s.set(2.4 * sc, (2.5 + r) * sc, 2.4 * sc)); crowns.setMatrixAt(i, M);
      crowns.setColorAt(i, c.set(greens[gi % greens.length]).offsetHSL(0, 0, (r - .5) * .08));
    });
    for (const m of [trunks, crowns]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); LODS.push(m); }
  }
}

loaded += 1; prog('先人たちを迎える準備をしています');
await new Promise(r => setTimeout(r, 30));
// ---------- ゆかりの地（スポット） ----------
const byId = Object.fromEntries(people.map(p => [p.id, p]));
const spots = spotsJ.spots.map((s, i) => { const [x, z] = LL(s.lat, s.lon); return { ...s, i, x, z }; });
const far = spotsJ.far.map(s => { const [x, z] = LL(s.lat, s.lon); return { ...s, x, z }; });
const COL = { bu: '#c0463a', ma: '#1f7a6d', it: '#c8922b', sh: '#3f5fb0' };
function labelTex(text, sub) {
  const cv = document.createElement('canvas'), W = 512, Hh = 150; cv.width = W; cv.height = Hh; const x = cv.getContext('2d');
  x.fillStyle = 'rgba(20,40,36,.82)'; x.beginPath(); x.roundRect(6, 6, W - 12, Hh - 12, 26); x.fill();
  x.strokeStyle = '#e8c97a'; x.lineWidth = 4; x.stroke();
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = 'bold 50px "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif';
  let fs = 50; while (x.measureText(text).width > W - 50 && fs > 26) { fs -= 2; x.font = `bold ${fs}px "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif`; }
  x.fillText(text, W / 2, sub ? 72 : 92);
  if (sub) { let f2 = 30; x.font = `${f2}px "Hiragino Sans","Yu Gothic",sans-serif`; while (x.measureText(sub).width > W - 50 && f2 > 16) { f2 -= 1; x.font = `${f2}px "Hiragino Sans","Yu Gothic",sans-serif`; } x.fillStyle = '#e8c97a'; x.fillText(sub, W / 2, 118); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const beamMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  uniforms: { t: { value: 0 }, c: { value: new THREE.Color('#ffd98a') } },
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform float t;uniform vec3 c;varying vec2 vUv;void main(){float a=pow(1.-vUv.y,1.6)*.55*(.8+.2*sin(t*2.+vUv.y*20.));gl_FragColor=vec4(c*a,a);}'
});
const ringMat = new THREE.MeshBasicMaterial({ color: '#ffd98a', transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
function freeNear(x, z, r = 2.5) {
  if (!blocked(x, z, r)) return [x, z];
  for (let d = 3; d < 90; d += 3) for (let a = 0; a < 24; a++) {
    const nx = x + Math.cos(a / 24 * 6.283) * d, nz = z + Math.sin(a / 24 * 6.283) * d;
    if (!blocked(nx, nz, r) && !blocked(nx, nz, r + 3)) return [nx, nz];
  }
  return [x, z];
}
for (const s of spots) { [s.x, s.z] = freeNear(s.x, s.z, 3.5); }
const spotObjs = [];
for (const s of spots) {
  const g = new THREE.Group(), y = Hg(s.x, s.z); g.position.set(s.x, y, s.z);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 90, 20, 1, true), beamMat); beam.position.y = 45; g.add(beam);
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.0, 3.25, 64), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.15; g.add(ring);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, 0.9, 24), new THREE.MeshLambertMaterial({ color: '#3a4b45' })); ped.position.y = 0.45; g.add(ped);
  const n = s.who.length;
  s.who.forEach((id, k) => {
    const tex = texLoader.load('../img/bust/' + id + '.webp?v=1'); tex.colorSpace = THREE.SRGBColorSpace;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, fog: false, transparent: true, alphaTest: .04 }));
    const ang = k - (n - 1) / 2; sp.userData.ang = ang;
    const sc = n > 3 ? 1.9 : 2.3; sp.scale.set(sc, sc, 1); sp.position.set(ang * sc * 0.82, 2.3 + (k % 2) * 0.22, -Math.abs(ang) * 0.35); g.add(sp); sp.userData.id = id;
  });
  const lab = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(s.n, s.who.map(id => byId[id]?.name).join('・')), fog: false, depthTest: false, transparent: true }));
  lab.scale.set(6.8, 2.0, 1); lab.position.y = 5.0; lab.renderOrder = 5; g.add(lab);
  g.userData = { beam, ring, lab }; scene.add(g); spotObjs.push(g);
}

// ---------- 道（経路さがし用） ----------
const nodes = new Map(), adj = [];
const nkey = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
const NP = [];
function nid(x, z) { const k = nkey(x, z); let i = nodes.get(k); if (i === undefined) { i = NP.length; NP.push([x, z]); adj.push([]); nodes.set(k, i); } return i; }
for (const r of osm.roads) {
  if (['motorway', 'motorway_link', 'trunk_link'].includes(r.k)) continue;
  let prev = -1; const w = WID[r.k] || 4;
  for (const [x, z] of r.p) { const i = nid(x, z); if (prev >= 0 && prev !== i) { const d = Math.hypot(NP[i][0] - NP[prev][0], NP[i][1] - NP[prev][1]); adj[i].push([prev, d, w]); adj[prev].push([i, d, w]); } prev = i; }
}
// いちばん大きくつながった道のまとまりだけを使う（駅前広場の切れた通路などに吸い付かないように）
const mainNet = (() => { const comp = new Int32Array(NP.length).fill(-1); let best = -1, bestN = 0, c = 0;
  for (let i = 0; i < NP.length; i++) { if (comp[i] >= 0 || !adj[i].length) continue; let n = 0; const st = [i]; comp[i] = c;
    while (st.length) { const u = st.pop(); n++; for (const e of adj[u]) if (comp[e[0]] < 0) { comp[e[0]] = c; st.push(e[0]); } }
    if (n > bestN) { bestN = n; best = c; } c++; }
  return i => comp[i] === best; })();
const ngrid = new Map(); NP.forEach(([x, z], i) => { const k = gkey(Math.floor(x / 60), Math.floor(z / 60)); (ngrid.get(k) || ngrid.set(k, []).get(k)).push(i); });
function nearNode(x, z) {
  let best = -1, bd = 1e9; const a0 = Math.floor(x / 60), b0 = Math.floor(z / 60);
  for (let r = 1; r <= 8 && best < 0; r++) for (let a = a0 - r; a <= a0 + r; a++) for (let b = b0 - r; b <= b0 + r; b++) {
    for (const i of ngrid.get(gkey(a, b)) || []) { const d = Math.hypot(NP[i][0] - x, NP[i][1] - z); if (d < bd && adj[i].length && mainNet(i)) { bd = d; best = i; } }
  }
  return best;
}
function route(x, z, tx, tz) {
  const s = nearNode(x, z), t = nearNode(tx, tz); if (s < 0 || t < 0) return [[x, z], [tx, tz]];
  const dist = new Float64Array(NP.length).fill(Infinity), prev = new Int32Array(NP.length).fill(-1), prevW = new Float32Array(NP.length); dist[s] = 0;
  const heap = [[Math.hypot(NP[s][0] - tx, NP[s][1] - tz), s]];
  const push = (e) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  let guard = 0;
  while (heap.length && guard++ < 400000) {
    const [, u] = pop(); if (u === t) break;
    for (const [v, w, rw] of adj[u]) { const nd = dist[u] + w; if (nd < dist[v]) { dist[v] = nd; prev[v] = u; prevW[v] = rw; push([nd + Math.hypot(NP[v][0] - tx, NP[v][1] - tz), v]); } }
  }
  if (prev[t] < 0 && s !== t) return [[x, z], [tx, tz]];
  const path = [], ws = []; for (let v = t; v >= 0; v = prev[v]) { path.push(NP[v]); ws.push(prevW[v]); if (v === s) break; }
  path.reverse(); ws.reverse(); ws.shift();   // ws[k] = path[k]→path[k+1] の道幅
  return [[x, z], ...walkSide(path, ws), [tx, tz]];
}
// 歩道（歩道のない道は道の端）を歩くように、道の右側へずらす
const sideOff = w => w >= 7.4 ? w / 2 + 1.1 : Math.max(0.9, w / 2 - 0.6);
function walkSide(p, ws) {
  if (p.length < 2) return p;
  const seg = []; let lastSide = 1;
  for (let k = 0; k < p.length - 1; k++) {
    let dx = p[k + 1][0] - p[k][0], dz = p[k + 1][1] - p[k][1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L; const w = ws[k] || 4, o = sideOff(w);
    let sd = lastSide;
    if (w >= 7.4) { // 中央分離帯や反対車線に出ないよう、車道でない側を選ぶ
      const mx = (p[k][0] + p[k + 1][0]) / 2, mz = (p[k][1] + p[k + 1][1]) / 2;
      const bad = side => onRoad(mx - dz * o * side, mz + dx * o * side, -0.2) || blocked(mx - dz * o * side, mz + dx * o * side, 0.5);
      const r = bad(1), l = bad(-1); sd = r && !l ? -1 : l && !r ? 1 : lastSide;
    }
    lastSide = sd; seg.push({ dx, dz, nx: -dz * o * sd, nz: dx * o * sd, o });
  }
  const out = [[p[0][0] + seg[0].nx, p[0][1] + seg[0].nz]];
  for (let k = 1; k < p.length - 1; k++) {
    const a = seg[k - 1], b = seg[k], P1 = [p[k][0] + a.nx, p[k][1] + a.nz], P2 = [p[k][0] + b.nx, p[k][1] + b.nz];
    const cr = a.dx * b.dz - a.dz * b.dx;
    if (Math.abs(cr) < 0.25) { out.push(Math.abs(cr) < 0.05 ? P1 : [(P1[0] + P2[0]) / 2, (P1[1] + P2[1]) / 2]); continue; }
    // 2本のずらした線の交点（交差点の角）
    const t = ((P2[0] - P1[0]) * b.dz - (P2[1] - P1[1]) * b.dx) / cr, X = [P1[0] + a.dx * t, P1[1] + a.dz * t];
    if (Math.hypot(X[0] - p[k][0], X[1] - p[k][1]) < Math.max(a.o, b.o) * 2.2) out.push(X); else out.push(P1, P2);
  }
  const L = seg[seg.length - 1]; out.push([p[p.length - 1][0] + L.nx, p[p.length - 1][1] + L.nz]);
  return out;
}
// 地面に描く案内の帯
const pathMat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -8, uniforms: { t: { value: 0 } },
  vertexShader: 'attribute float d;varying float vd;void main(){vd=d;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform float t;varying float vd;void main(){float k=fract(vd/6.-t*.6);float a=.35+.5*smoothstep(.0,.25,k)*(1.-smoothstep(.45,.6,k));gl_FragColor=vec4(1.,.82,.4,a);}'
});
let pathMesh = null, curPath = null;
function showPath(pts0) {
  const pts = []; for (let i = 0; i < pts0.length; i++) { if (i) { const [ax, az] = pts0[i - 1], [bx, bz] = pts0[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 5); for (let k = 1; k < n; k++) pts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } pts.push(pts0[i]); }
  if (pathMesh) { scene.remove(pathMesh); pathMesh.geometry.dispose(); }
  curPath = pts0; const P = [], Dd = [], idx = []; let acc = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i], [ax, az] = pts[Math.max(0, i - 1)], [bx, bz] = pts[Math.min(pts.length - 1, i + 1)];
    let dx = bx - ax, dz = bz - az; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    if (i) acc += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    const y = Hg(x, z) + 0.12, w = 0.9;
    P.push(x - dz * w, y, z + dx * w, x + dz * w, y, z - dx * w); Dd.push(acc, acc);
    if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('d', new THREE.Float32BufferAttribute(Dd, 1)); g.setIndex(idx);
  pathMesh = new THREE.Mesh(g, pathMat); pathMesh.renderOrder = 3; pathMesh.frustumCulled = false; scene.add(pathMesh);
}

// ---------- PLATEAU LOD2（写真を貼った本物の建物） ----------
const L2 = [];
if (lod2) (async () => {
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([import('./lib/jsm/loaders/GLTFLoader.js'), import('./lib/jsm/loaders/DRACOLoader.js')]);
  const dl = new DRACOLoader().setDecoderPath('./lib/draco/').setDecoderConfig({ type: 'wasm' });
  const gl = new GLTFLoader().setDRACOLoader(dl);
  const todo = lod2.tiles.map(t => { const xs = t.pts.map(p => p[0]), zs = t.pts.map(p => p[1]); return { t, x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 }; });
  for (;;) {
    let bi = -1, bd = 1e9; todo.forEach((o, i) => { const d = Math.hypot(o.x - px, o.z - pz); if (d < bd) { bd = d; bi = i; } });
    if (bi < 0) break;
    if (bd > (lowGPU ? 650 : 950)) { await new Promise(r => setTimeout(r, 1500)); continue; }
    const { t } = todo.splice(bi, 1)[0];
    try {
      const g = await gl.loadAsync('lod2/' + t.file);
      const root = g.scene; root.matrixAutoUpdate = false; root.matrix.fromArray(t.matrix); root.updateMatrixWorld(true);
      root.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true;
        const fix = m => { m.metalness = 0; m.roughness = 1; if (m.map) { m.map.anisotropy = maxAniso; m.map.colorSpace = THREE.SRGBColorSpace; } m.side = THREE.DoubleSide; m.needsUpdate = true; };
        Array.isArray(o.material) ? o.material.forEach(fix) : fix(o.material); } });
      const box = new THREE.Box3().setFromObject(root), c = box.getCenter(new THREE.Vector3());
      root.userData.c = c; root.userData.r = box.getSize(new THREE.Vector3()).length() / 2;
      scene.add(root); L2.push(root);
    } catch (e) { console.warn('lod2', t.file, e); }
  }
})();

// ---------- 車（左側通行） ----------
const carLanes = roadsD.filter(r => r.w >= 7.4 && r.q.length > 3).map(r => { let acc = 0; const d = [0]; for (let i = 1; i < r.q.length; i++) { acc += Math.hypot(r.q[i].x - r.q[i - 1].x, r.q[i].z - r.q[i - 1].z); d.push(acc); } return { r, d, len: acc }; });
const NCAR = carLanes.length ? (lowGPU ? 28 : 60) : 0;
const carMesh = (() => {
  const parts = []; const box = (w, h, l, x, y, z, c) => { const g = new THREE.BoxGeometry(w, h, l).toNonIndexed(); g.translate(x, y, z); const n = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n).fill(0).flatMap(() => c), 3)); parts.push(g); };
  box(1.72, 0.72, 4.3, 0, 0.62, 0, [1, 1, 1]); box(1.52, 0.62, 2.3, 0, 1.28, -0.25, [0.16, 0.18, 0.21]);
  for (const [x, z] of [[-.78, 1.35], [.78, 1.35], [-.78, -1.35], [.78, -1.35]]) box(0.26, 0.62, 0.62, x, 0.31, z, [0.05, 0.05, 0.05]);
  box(1.5, 0.12, 0.05, 0, 0.75, 2.16, [0.95, 0.95, 0.85]); box(1.5, 0.12, 0.05, 0, 0.75, -2.16, [0.7, 0.08, 0.06]);
  const P = [], N = [], C = []; for (const g of parts) { P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); C.push(...g.attributes.color.array); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  const m = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, NCAR)); m.castShadow = true; m.frustumCulled = false; m.count = NCAR; scene.add(m); return m;
})();
const CARCOL = ['#f2f2f0', '#f2f2f0', '#1c1d20', '#9ea3a8', '#c9ccd0', '#2e3e5c', '#8c1f1f', '#3f4a3a', '#f2f2f0', '#bfa98a'];
const cars = [];
function spawnCar(c, near) {
  for (let tries = 0; tries < 30; tries++) {
    const L = carLanes[Math.floor(Math.random() * carLanes.length)];
    const s = Math.random() * L.len; const i = L.d.findIndex(v => v >= s); const p = L.r.q[Math.max(0, i)];
    if (near && Math.hypot(p.x - px, p.z - pz) > VIS_S * 0.9) continue;
    Object.assign(c, { L, s, dir: Math.random() < .5 ? 1 : -1, v: 8 + Math.random() * 6, ok: true }); return;
  }
  c.ok = false;
}
for (let i = 0; i < NCAR; i++) { const c = {}; cars.push(c); carMesh.setColorAt(i, new THREE.Color(CARCOL[i % CARCOL.length])); }
const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _P = new THREE.Vector3(), _S = new THREE.Vector3(1, 1, 1), _E = new THREE.Euler();
function updateCars(dt) {
  cars.forEach((c, i) => {
    if (!c.ok || c.s < 0 || c.s > c.L.len || (frameN % 60 === i % 60 && Math.hypot(c.x - px, c.z - pz) > VIS_S)) spawnCar(c, true);
    if (!c.ok) { _M.makeScale(0, 0, 0); carMesh.setMatrixAt(i, _M); return; }
    c.s += c.v * c.dir * dt; const { d, r } = c.L; let k = 1; while (k < d.length - 1 && d[k] < c.s) k++;
    const a = r.q[k - 1], b = r.q[k], t = Math.max(0, Math.min(1, (c.s - d[k - 1]) / ((d[k] - d[k - 1]) || 1)));
    let dx = (b.x - a.x) * c.dir, dz = (b.z - a.z) * c.dir; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const lane = r.w / 4; const x = a.x + (b.x - a.x) * t + dz * lane, z = a.z + (b.z - a.z) * t - dx * lane;
    c.x = x; c.z = z;
    _M.compose(_P.set(x, Hg(x, z) + 0.05, z), _Q.setFromEuler(_E.set(0, Math.atan2(dx, dz), 0)), _S); carMesh.setMatrixAt(i, _M);
  });
  carMesh.instanceMatrix.needsUpdate = true;
}

// ---------- 歩く人 ----------
const pedLanes = roadsD.filter(r => r.w >= 4 && r.q.length > 3 && r.k !== 'service').map(r => { let acc = 0; const d = [0]; for (let i = 1; i < r.q.length; i++) { acc += Math.hypot(r.q[i].x - r.q[i - 1].x, r.q[i].z - r.q[i - 1].z); d.push(acc); } return { r, d, len: acc }; });
const NPED = lowGPU ? 26 : 60;
const pedMesh = (() => {
  const mk = (parts) => { const P = [], N = [], C = []; for (const [g, c] of parts) { const h = g.toNonIndexed(); P.push(...h.attributes.position.array); N.push(...h.attributes.normal.array); for (let i = 0; i < h.attributes.position.count; i++) C.push(...c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return g; };
  const B = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const top = mk([[new THREE.CylinderGeometry(.2, .17, .62, 8).translate(0, 1.18, 0), [1, 1, 1]], [new THREE.CylinderGeometry(.07, .06, .55, 6).translate(.25, 1.12, 0), [1, 1, 1]], [new THREE.CylinderGeometry(.07, .06, .55, 6).translate(-.25, 1.12, 0), [1, 1, 1]]]);
  const rest = mk([[new THREE.SphereGeometry(.12, 10, 8).translate(0, 1.62, 0), [.93, .76, .62]], [new THREE.SphereGeometry(.13, 10, 6, 0, 6.3, 0, 1.6).translate(0, 1.65, 0), [.08, .07, .07]],
    [B(.13, .84, .15, .1, .43, 0), [.16, .17, .2]], [B(.13, .84, .15, -.1, .43, 0), [.16, .17, .2]], [B(.13, .07, .26, .1, .03, .05), [.1, .1, .1]], [B(.13, .07, .26, -.1, .03, .05), [.1, .1, .1]]]);
  const m1 = new THREE.InstancedMesh(top, new THREE.MeshLambertMaterial({ vertexColors: true }), NPED), m2 = new THREE.InstancedMesh(rest, new THREE.MeshLambertMaterial({ vertexColors: true }), NPED);
  for (const m of [m1, m2]) { m.castShadow = true; m.frustumCulled = false; scene.add(m); }
  const CL = ['#2c3e5c', '#e8e4da', '#7a2f2f', '#3d5a40', '#1d1d1f', '#b8a07a', '#6f87a8', '#d2a5a0', '#454b52', '#f0f0ea'];
  for (let i = 0; i < NPED; i++) m1.setColorAt(i, new THREE.Color(CL[i % CL.length]));
  return [m1, m2];
})();
const peds = Array.from({ length: NPED }, () => ({}));
function spawnPed(c) {
  for (let tries = 0; tries < 30; tries++) {
    const L = pedLanes[Math.floor(Math.random() * pedLanes.length)]; const s = Math.random() * L.len; const i = Math.max(0, L.d.findIndex(v => v >= s)); const p = L.r.q[i];
    if (Math.hypot(p.x - px, p.z - pz) > VIS_S * 0.6) continue;
    Object.assign(c, { L, s, dir: Math.random() < .5 ? 1 : -1, v: 1.1 + Math.random() * .5, side: Math.random() < .5 ? 1 : -1, ok: true, ph: Math.random() * 6 }); return;
  }
  c.ok = false;
}
function updatePeds(dt, t) {
  const [m1, m2] = pedMesh;
  peds.forEach((c, i) => {
    if (!c.ok || c.s < 0 || c.s > c.L.len || (frameN % 60 === i % 60 && Math.hypot(c.x - px, c.z - pz) > VIS_S * .7)) spawnPed(c);
    if (!c.ok) { _M.makeScale(0, 0, 0); m1.setMatrixAt(i, _M); m2.setMatrixAt(i, _M); return; }
    c.s += c.v * c.dir * dt; const { d, r } = c.L; let k = 1; while (k < d.length - 1 && d[k] < c.s) k++;
    const a = r.q[k - 1], b = r.q[k], tt = Math.max(0, Math.min(1, (c.s - d[k - 1]) / ((d[k] - d[k - 1]) || 1)));
    let dx = (b.x - a.x) * c.dir, dz = (b.z - a.z) * c.dir; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const off = r.w >= 7.4 ? r.w / 2 + 1.4 + (c.side > 0 ? .5 : 0) : r.w / 2 - 0.5;
    const x = a.x + (b.x - a.x) * tt + dz * off * c.side, z = a.z + (b.z - a.z) * tt - dx * off * c.side;
    c.x = x; c.z = z; const bob = Math.abs(Math.sin(t * 6 * c.v + c.ph)) * 0.04;
    _M.compose(_P.set(x, Hg(x, z) + bob + (r.w >= 7.4 ? 0.17 : 0), z), _Q.setFromEuler(_E.set(0, Math.atan2(dx, dz), 0)), _S); m1.setMatrixAt(i, _M); m2.setMatrixAt(i, _M);
  });
  m1.instanceMatrix.needsUpdate = true; m2.instanceMatrix.needsUpdate = true;
}

// ---------- 音（足音・鳥・風） ----------
let AC = null, soundOn = true, nextStep = 0, nextBird = 3;
function audioInit() { if (AC) { if (AC.state === 'suspended') AC.resume(); return; } try { AC = new (window.AudioContext || window.webkitAudioContext)();
  const n = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = n.getChannelData(0); let last = 0; for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
  const src = AC.createBufferSource(); src.buffer = n; src.loop = true; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; const g = AC.createGain(); g.gain.value = 0.05; src.connect(f).connect(g).connect(AC.destination); src.start(); AC._amb = g;
} catch (e) { AC = null; } }
function footstep() { if (!AC || !soundOn) return; const t = AC.currentTime, len = 0.09, b = AC.createBuffer(1, AC.sampleRate * len, AC.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const s = AC.createBufferSource(); s.buffer = b; const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900 + Math.random() * 500; f.Q.value = 0.8; const g = AC.createGain(); g.gain.value = 0.22;
  s.connect(f).connect(g).connect(AC.destination); s.start(t); }
function bird() { if (!AC || !soundOn) return; const t0 = AC.currentTime, n = 2 + Math.floor(Math.random() * 3);
  for (let k = 0; k < n; k++) { const o = AC.createOscillator(), g = AC.createGain(), t = t0 + k * 0.13, f0 = 3600 + Math.random() * 1500;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + 0.08); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.045, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.09);
    const pan = AC.createStereoPanner ? AC.createStereoPanner() : null; if (pan) { pan.pan.value = Math.random() * 1.6 - .8; o.connect(g).connect(pan).connect(AC.destination); } else o.connect(g).connect(AC.destination); o.start(t); o.stop(t + 0.1); } }
addEventListener('pointerdown', audioInit); addEventListener('keydown', audioInit);
$('#b-snd').onclick = () => { soundOn = !soundOn; $('#b-snd').textContent = soundOn ? '🔊' : '🔈'; if (AC && AC._amb) AC._amb.gain.value = soundOn ? 0.05 : 0; audioInit(); };

// ---------- 歩く ----------
const start = spotsJ.start; let [px, pz] = LL(start.lat, start.lon);
[px, pz] = freeNear(px, pz, 1);
let yaw = start.yaw ?? 0, pitch = 0.02, eye = 1.58;
const keys = {}; let joy = { x: 0, y: 0 }, auto = false, autoI = 1, run = false;
addEventListener('keydown', e => { if (e.target.closest('input,textarea')) return; keys[e.code] = true; if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') run = true; if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) stopAuto(); });
addEventListener('keyup', e => { keys[e.code] = false; if (e.code.startsWith('Shift')) run = false; });
// 視点：ドラッグ
{
  const el = renderer.domElement; let drag = null;
  el.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => { if (!drag || drag.id !== e.pointerId) return; yaw -= (e.clientX - drag.x) * 0.0042; pitch = Math.max(-1.2, Math.min(1.2, pitch - (e.clientY - drag.y) * 0.0035)); drag.x = e.clientX; drag.y = e.clientY; });
  el.addEventListener('pointerup', () => drag = null); el.addEventListener('pointercancel', () => drag = null);
}
// スティック（スマホ）
{
  const pad = $('#joy'), knob = $('#joy i'); let id = null, cx = 0, cy = 0;
  pad.addEventListener('pointerdown', e => { id = e.pointerId; pad.setPointerCapture(id); const r = pad.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; mv(e); stopAuto(); });
  const mv = e => { if (e.pointerId !== id) return; let dx = e.clientX - cx, dy = e.clientY - cy; const L = Math.hypot(dx, dy), R = 46; if (L > R) { dx *= R / L; dy *= R / L; } joy = { x: dx / R, y: dy / R }; knob.style.transform = `translate(${dx}px,${dy}px)`; };
  pad.addEventListener('pointermove', mv);
  const up = e => { if (e.pointerId !== id) return; id = null; joy = { x: 0, y: 0 }; knob.style.transform = ''; };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
}

// ---------- ツアー ----------
let target = 0;
const visited = new Set(JSON.parse(localStorage.getItem('mz-walk-v') || '[]'));
function setTarget(i) {
  target = (i + spots.length) % spots.length;
  const s = spots[target];
  showPath(route(px, pz, s.x, s.z)); autoI = 1;
  $('#nx-name').textContent = s.n; $('#nx-who').textContent = s.who.map(id => byId[id]?.name).join('・');
  $('#nx-no').textContent = `${target + 1} / ${spots.length}`;
  renderList();
}
function stopAuto() { if (auto) { auto = false; $('#b-auto').classList.remove('on'); $('#b-auto').textContent = '案内して歩く'; } }
$('#b-auto').onclick = () => { auto = !auto; $('#b-auto').classList.toggle('on', auto); $('#b-auto').textContent = auto ? '止まる' : '案内して歩く'; if (auto) { showPath(route(px, pz, spots[target].x, spots[target].z)); autoI = 1; } };
$('#b-warp').onclick = () => { const s = spots[target]; let best = null;
  for (let k = 0; k < 16; k++) { const a = k / 16 * 6.283, x = s.x + Math.sin(a) * 9, z = s.z + Math.cos(a) * 9; if (!blocked(x, z, 0.8)) { best = [x, z]; break; } }
  [px, pz] = best || freeNear(s.x + 9, s.z, 0.8); yaw = Math.atan2(-(s.x - px), -(s.z - pz)); pitch = 0.05; stopAuto(); showPath([[px, pz], [s.x, s.z]]); };
$('#b-next').onclick = () => { stopAuto(); setTarget(target + 1); };
$('#b-prev').onclick = () => { stopAuto(); setTarget(target - 1); };

// 人物パネル
let openSpot = -1, audio = null;
function openPanel(s) {
  openSpot = s.i; visited.add(s.id); try { localStorage.setItem('mz-walk-v', JSON.stringify([...visited])); } catch (e) {}
  const P = $('#panel');
  P.innerHTML = `<button class="x" aria-label="閉じる">×</button><div class="ph"><b>${s.n}</b><span>${s.addr || ''}</span></div><p class="sd">${s.t || ''}</p>` +
    s.who.map(id => { const p = byId[id]; return `<article style="--c:${COL[p.g]}"><img src="../img/${id}.webp?v=1" alt=""><div><small>${p.era}　${p.yr}</small><h3>${p.name}</h3><em>${p.catch.replace(/[|｜]/g, '')}</em>
    <p>${s.why?.[id] || p.body}</p><div class="bt"><button data-say="${id}">▶ 音声で聞く</button><a href="../#${id}" target="_blank" rel="noopener">図鑑で見る</a></div></div></article>`; }).join('') +
    (target === s.i ? `<button class="go" id="p-next">次のゆかりの地へ →</button>` : '');
  P.classList.add('on'); renderList();
  P.querySelector('.x').onclick = () => { P.classList.remove('on'); stopAudio(); };
  P.querySelectorAll('[data-say]').forEach(b => b.onclick = () => {
    const id = b.dataset.say; if (audio && audio.dataset.id === id && !audio.paused) { stopAudio(); return; }
    stopAudio(); audio = new Audio(`../audio/p_${id}.mp3?v=2`); audio.dataset.id = id; audio.play(); b.textContent = '■ 止める';
    audio.onended = () => { b.textContent = '▶ 音声で聞く'; };
  });
  const nb = P.querySelector('#p-next'); if (nb) nb.onclick = () => { P.classList.remove('on'); stopAudio(); setTarget(target + 1); $('#b-auto').click(); };
}
function stopAudio() { if (audio) { audio.pause(); audio = null; } $('#panel').querySelectorAll('[data-say]').forEach(b => b.textContent = '▶ 音声で聞く'); }

// 一覧
function renderList() {
  $('#list').innerHTML = spots.map(s => `<button data-i="${s.i}" class="${s.i === target ? 'cur' : ''} ${visited.has(s.id) ? 'done' : ''}"><span>${s.i + 1}</span><b>${s.n}</b><i>${s.who.map(id => byId[id]?.name).join('・')}</i></button>`).join('') +
    `<div class="farh">遠くのゆかりの地（この範囲の外）</div>` + far.map(f => `<div class="far"><b>${f.n}</b><i>${f.who.map(id => byId[id]?.name).join('・')}</i><span>${f.note || ''}</span></div>`).join('');
  $('#list').querySelectorAll('[data-i]').forEach(b => b.onclick = () => { stopAuto(); setTarget(+b.dataset.i); $('#menu').classList.remove('on'); });
  $('#v-count').textContent = `${[...visited].filter(id => spots.some(s => s.id === id)).length} / ${spots.length}`;
}
$('#b-menu').onclick = () => $('#menu').classList.toggle('on');
$('#menu .x').onclick = () => $('#menu').classList.remove('on');

// 遠くのゆかりの地：道しるべ
for (const f of far) {
  const a = Math.atan2(f.x, f.z); // 中心から見た向き
  const [sx, sz] = LL(spotsJ.start.lat, spotsJ.start.lon);
  const dx = f.x - sx, dz = f.z - sz, L = Math.hypot(dx, dz);
  const gx = sx + dx / L * 14, gz = sz + dz / L * 14;
  f.km = (Math.hypot(f.x - sx, f.z - sz) / 1000).toFixed(1);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex(`→ ${f.n}`, `${f.who.map(id => byId[id]?.name).join('・')}　約${f.km}km`), transparent: true, fog: false }));
  sp.scale.set(5.2, 1.5, 1); sp.position.set(gx, Hg(gx, gz) + 2.4, gz); scene.add(sp);
}

// ---------- ミニマップ ----------
const mm = $('#mini'), mx = mm.getContext('2d'); const mmImg = new Image(); mmImg.src = D + 'photo_low.webp';
function drawMini() {
  const W = mm.width, Hh = mm.height, R = 380; // 半径380mの範囲
  mx.save(); mx.clearRect(0, 0, W, Hh); mx.beginPath(); mx.arc(W / 2, Hh / 2, W / 2 - 2, 0, 7); mx.clip();
  mx.fillStyle = '#556'; mx.fillRect(0, 0, W, Hh);
  const sc = W / (2 * R);
  if (mmImg.complete) {
    const iw = mmImg.width, ih = mmImg.height, kx = iw / (EX1 - EX0), kz = ih / (EZ1 - EZ0);
    mx.drawImage(mmImg, (px - R - EX0) * kx, (pz - R - EZ0) * kz, 2 * R * kx, 2 * R * kz, 0, 0, W, Hh);
  }
  const P = (x, z) => [W / 2 + (x - px) * sc, Hh / 2 + (z - pz) * sc];
  if (curPath) { mx.strokeStyle = 'rgba(255,215,120,.95)'; mx.lineWidth = 3; mx.beginPath(); curPath.forEach(([x, z], i) => { const [a, b] = P(x, z); i ? mx.lineTo(a, b) : mx.moveTo(a, b); }); mx.stroke(); }
  for (const s of spots) { const [a, b] = P(s.x, s.z); mx.fillStyle = s.i === target ? '#ffcf5a' : visited.has(s.id) ? '#8fd3c1' : '#fff'; mx.beginPath(); mx.arc(a, b, s.i === target ? 6 : 4, 0, 7); mx.fill(); mx.strokeStyle = '#123'; mx.lineWidth = 1.5; mx.stroke(); }
  mx.translate(W / 2, Hh / 2); mx.rotate(-yaw); mx.fillStyle = '#ff5b4a'; mx.beginPath(); mx.moveTo(0, -9); mx.lineTo(6, 7); mx.lineTo(0, 3); mx.lineTo(-6, 7); mx.closePath(); mx.fill();
  mx.restore(); mx.strokeStyle = 'rgba(255,255,255,.9)'; mx.lineWidth = 3; mx.beginPath(); mx.arc(W / 2, Hh / 2, W / 2 - 2, 0, 7); mx.stroke();
  mx.fillStyle = '#fff'; mx.font = 'bold 12px sans-serif'; mx.textAlign = 'center'; mx.fillText('北', W / 2, 14);
}

// ---------- ループ ----------
const clock = new THREE.Clock(); let near = -1, lastT = 0, frameN = 0, fpsN = 0, fpsT = 0;
let stuckT = 0;
function step(dt) {
  const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - joy.y;
  const str = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
  if (keys.ArrowLeft) yaw += dt * 1.6; if (keys.ArrowRight) yaw -= dt * 1.6;
  let vx = 0, vz = 0;
  if (auto && curPath) {
    const sp = 5;
    while (autoI < curPath.length && Math.hypot(curPath[autoI][0] - px, curPath[autoI][1] - pz) < 1.5) autoI++;
    if (autoI >= curPath.length || Math.hypot(spots[target].x - px, spots[target].z - pz) < 8) { stopAuto(); }
    else {
      const [tx, tz] = curPath[autoI]; const dx = tx - px, dz = tz - pz, L = Math.hypot(dx, dz);
      vx = dx / L * sp; vz = dz / L * sp;
      const want = Math.atan2(-dx, -dz); let d = want - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * Math.min(1, dt * 3);
      pitch += (0.0 - pitch) * Math.min(1, dt * 2);
    }
  } else if (fwd || str) {
    const sp = (run ? 4.2 : 1.5) * (isTouch && Math.hypot(joy.x, joy.y) > .9 ? 1.7 : 1);
    const sx = -Math.sin(yaw), sz = -Math.cos(yaw);
    vx = (sx * fwd + Math.cos(yaw) * str) * sp; vz = (sz * fwd - Math.sin(yaw) * str) * sp;
    const L = Math.hypot(fwd, str); if (L > 1) { vx /= L; vz /= L; }
  }
  // 小きざみに動かして、壁をすり抜けないようにする
  const inside = (x, z) => x > EX0 + 5 && x < EX1 - 5 && z > EZ0 + 5 && z < EZ1 - 5;
  const R = 0.5, dist = Math.hypot(vx, vz) * dt, n = Math.max(1, Math.ceil(dist / 0.2));
  const ox = px, oz = pz;
  for (let k = 0; k < n; k++) {
    const nx = px + vx * dt / n, nz = pz + vz * dt / n;
    if (!blocked(nx, nz, R) && inside(nx, nz)) { px = nx; pz = nz; }
    else if (!blocked(nx, pz, R) && inside(nx, pz)) px = nx;
    else if (!blocked(px, nz, R) && inside(px, nz)) pz = nz;
    else break;
  }
  if (auto && curPath) { // 自動歩行で引っかかったら、次の曲がり角へ進む
    if (Math.hypot(px - ox, pz - oz) < dist * 0.2) stuckT += dt; else stuckT = 0;
    if (stuckT > 0.8) { stuckT = 0; const [tx, tz] = curPath[Math.min(autoI, curPath.length - 1)]; [px, pz] = freeNear(tx, tz, R); autoI++; }
  }
  const moved = Math.hypot(px - ox, pz - oz); walkDist += moved;
  if (walkDist > (run || auto ? 1.6 : 0.75)) { walkDist = 0; footstep(); }
  const bob = moved > 0.001 ? Math.sin(performance.now() / (run || auto ? 110 : 170)) * 0.03 : 0;
  camera.position.set(px, Hg(px, pz) + eye + bob, pz);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  // 影は歩く人のまわりだけ
  const sx = Math.round(px / 4) * 4, sz = Math.round(pz / 4) * 4, sy = Hg(px, pz);
  sun.target.position.set(sx, sy, sz); sun.position.set(sx + sunDir.x * 400, sy + sunDir.y * 400, sz + sunDir.z * 400);
}
let walkDist = 0;
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime;
  step(dt);
  if (window.__camHook) window.__camHook(camera);
  beamMat.uniforms.t.value = t; pathMat.uniforms.t.value = t; U_TIME.value = t;
  if (NCAR) updateCars(dt);
  if (pedLanes.length) updatePeds(dt, t);
  if (t > nextBird) { nextBird = t + 4 + Math.random() * 9; bird(); }
  ringMat.opacity = .4 + .2 * Math.sin(t * 2.4);
  if (!(frameN++ % 10)) for (const m of LOD) { const c = m.geometry.boundingSphere.center; m.visible = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) - m.geometry.boundingSphere.radius < VIS; }
  if (frameN % 10 === 7) for (const o of L2) o.visible = Math.hypot(o.userData.c.x - camera.position.x, o.userData.c.z - camera.position.z) - o.userData.r < VIS;
  if (frameN % 10 === 5) for (const m of LODS) { const bs = m.boundingSphere || m.geometry.boundingSphere; m.visible = Math.hypot(bs.center.x - camera.position.x, bs.center.z - camera.position.z) - bs.radius < VIS_S; }
  // 近くのスポット
  let ni = -1, nd = 1e9;
  spots.forEach((s, i) => {
    const d = Math.hypot(s.x - px, s.z - pz); if (d < nd) { nd = d; ni = i; }
    const g = spotObjs[i]; g.userData.beam.visible = d > 25; g.userData.lab.visible = d < 900;
    const k = Math.min(1, Math.max(.6, d / 60)); g.userData.lab.scale.set(6.8 * k, 2 * k, 1); g.userData.lab.position.y = 5 + (k - .6) * 3;
    g.rotation.y = Math.atan2(px - s.x, pz - s.z);
    g.children.forEach(c => { if (c.userData.id) c.position.y = 2.3 + (Math.abs(c.userData.ang) % 2 ? .22 : 0) + Math.sin(t * 1.3 + c.userData.ang * 3) * 0.1; });
  });
  if (nd < 13 && near !== ni) { near = ni; openPanel(spots[ni]); }
  if (nd > 22 && near === ni) near = -1;
  // 次の目的地まで
  const s = spots[target], d = Math.hypot(s.x - px, s.z - pz);
  $('#nx-dist').textContent = d < 15 ? '到着！' : d < 1000 ? `あと ${Math.round(d / 10) * 10}m` : `あと ${(d / 1000).toFixed(1)}km`;
  const bear = Math.atan2(-(s.x - px), -(s.z - pz)) - yaw;
  $('#nx-arrow').style.transform = `rotate(${-bear}rad)`;
  if (t - lastT > 0.1) { drawMini(); lastT = t; }
  // 重いときは自動で解像度を下げる
  fpsN++; if (t - fpsT > 2.5) { const fps = fpsN / (t - fpsT); fpsN = 0; fpsT = t;
    if (!document.hidden && fps < 32 && PR > 0.7) { PR = Math.max(0.7, PR - 0.2); renderer.setPixelRatio(PR); renderer.setSize(innerWidth, innerHeight); }
    else if (fps > 57 && PR < Math.min(devicePixelRatio, lowGPU ? 1.3 : 1.5) - 0.05) { PR += 0.1; renderer.setPixelRatio(PR); renderer.setSize(innerWidth, innerHeight); } }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
$('#credit').textContent = meta.attribution;
setTarget(0);
yaw = start.yaw ?? Math.atan2(-(spots[0].x - px), -(spots[0].z - pz));
const startWalk = () => { audioInit(); $('#loading').classList.add('done'); setTimeout(() => $('#loading')?.remove(), 900); };
if (window.__ldReady) window.__ldReady(startWalk); else startWalk();
window.__walk = { renderer, camera, scene, Hg, route, onRoad, roadsD, nearNode, adj, NP, get pos() { return [px, pz, yaw]; }, spots, blocked, H, setTarget, openPanel, counts: meta.counts, bld: bld.length };
frame();
