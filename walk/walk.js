// 前橋3Dさんぽ ― 本物の地形・空中写真・建物の上を歩いて、前橋図鑑の先人たちを訪ねる
import * as THREE from './lib/three.module.min.js';

const D = 'data/';
const $ = s => document.querySelector(s);
const isTouch = matchMedia('(pointer:coarse)').matches;
const lowGPU = isTouch || (navigator.hardwareConcurrency || 4) <= 4;
const hash = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };

// ---------- 読み込みの進み具合 ----------
let loaded = 0, total = 1;
const prog = (msg) => { $('#ld-bar i').style.width = Math.min(100, loaded / total * 100) + '%'; if (msg) $('#ld-msg').textContent = msg; };
async function fetchBuf(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const b = await r.arrayBuffer(); loaded++; prog(); return b; }
async function fetchJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const j = await r.json(); loaded++; prog(); return j; }
const texLoader = new THREE.TextureLoader();
function loadTex(u) { return new Promise((ok, ng) => texLoader.load(u, t => { loaded++; prog(); ok(t); }, undefined, ng)); }

// ---------- メイン ----------
const meta = await fetchJSON(D + 'meta.json');
const [EX0, EZ0, EX1, EZ1] = meta.ext;
const [GX, GY] = meta.photo.grid;
total = 8 + GX * GY;
prog('地形を読みこんでいます');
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
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
$('#view').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.3, 90000);
const SKY_H = new THREE.Color('#cfe0ec'), SKY_T = new THREE.Color('#5d8fc4');
scene.fog = new THREE.FogExp2(SKY_H.getHex(), 0.00028);
const sunDir = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();  // 南西寄りの午後の光
const maxAniso = renderer.capabilities.getMaxAnisotropy();
const LOD = [], VIS = lowGPU ? 1150 : 2000;
scene.fog.density = lowGPU ? 0.0008 : 0.00048;

// 空
{
  const g = new THREE.SphereGeometry(80000, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: SKY_T }, hor: { value: SKY_H }, sun: { value: sunDir } },
    vertexShader: 'varying vec3 vd;void main(){vd=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w;}',
    fragmentShader: 'uniform vec3 top,hor,sun;varying vec3 vd;void main(){float h=max(vd.y,0.);vec3 c=mix(hor,top,pow(h,.55));float s=max(dot(vd,sun),0.);c+=vec3(1.,.93,.8)*(pow(s,900.)*3.+pow(s,12.)*.18);if(vd.y<0.)c=hor*.96;gl_FragColor=vec4(c,1.);}'
  });
  const sky = new THREE.Mesh(g, m); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
  scene.userData.sky = sky;
}
scene.add(new THREE.HemisphereLight(0xdde8f4, 0x6b6250, 1.15));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.1); sun.position.copy(sunDir); scene.add(sun);

// ---------- 地面（空中写真を貼った地形） ----------
const detailTex = (() => { const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N; const x = cv.getContext('2d'), im = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) { const r = hash(i, 11), g = hash(i, 13); const k = i * 4; im.data[k] = 110 + r * 120; im.data[k + 1] = 90 + g * 150; im.data[k + 2] = 128; im.data[k + 3] = 255; }
  x.putImageData(im, 0, 0); x.globalAlpha = .5; x.filter = 'blur(1px)'; x.drawImage(cv, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; })();
const photoTex = [];
const tW = (EX1 - EX0) / GX, tH = (EZ1 - EZ0) / GY;
const GSTEP = lowGPU ? 14 : 9, GNX = Math.ceil(tW / GSTEP), GNZ = Math.ceil(tH / GSTEP), GSX = tW / GNX, GSZ = tH / GNZ;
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
  const x0 = EX0 + i * tW, z0 = EZ0 + j * tH;
  const nx = GNX, nz = GNZ;
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2), idx = [];
  for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) {
    const k = b * (nx + 1) + a, x = x0 + a / nx * tW, z = z0 + b / nz * tH;
    pos.set([x, H(x, z), z], k * 3); uv.set([a / nx, 1 - b / nz], k * 2);
    if (a < nx && b < nz) { const q = k + nx + 1; idx.push(k, q, k + 1, k + 1, q, q + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, det: { value: detailTex }, sunD: { value: sunDir }, fogC: { value: SKY_H }, fogD: { value: scene.fog.density } },
    vertexShader: 'varying vec2 vUv;varying vec3 vP,vN;varying float vFog;void main(){vUv=uv;vP=position;vN=normal;vec4 mv=modelViewMatrix*vec4(position,1.);vFog=-mv.z;gl_Position=projectionMatrix*mv;}',
    fragmentShader: `uniform sampler2D map,det;uniform vec3 sunD,fogC;uniform float fogD;varying vec2 vUv;varying vec3 vP,vN;varying float vFog;
    void main(){vec3 c=pow(texture2D(map,vUv).rgb,vec3(2.2));
     float d1=texture2D(det,vP.xz/2.3).r,d2=texture2D(det,vP.xz/9.).g;float near=1.-smoothstep(8.,70.,vFog);
     c*=mix(1.,.9+.2*d1*(.7+.3*d2),near);
     float lit=.78+.32*max(dot(normalize(vN),sunD),0.);c*=lit*1.06;
     float fg=1.-exp(-fogD*fogD*vFog*vFog);c=mix(c,pow(fogC,vec3(2.2)),fg);gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);}` });
  const mesh = new THREE.Mesh(g, m); scene.add(mesh); return mesh;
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
    if (inside) y -= 6; else if (x > EX0 - 300 && x < EX1 + 300 && z > EZ0 - 300 && z < EZ1 + 300) y -= 1.2;
    pos.set([x, y, z], k * 3); uv.set([a / (F.w - 1), 1 - b / (F.h - 1)], k * 2);
    if (a < F.w - 1 && b < F.h - 1) idx.push(k, k + F.w, k + 1, k + 1, k + F.w, k + F.w + 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const far = new THREE.Mesh(g, new THREE.ShaderMaterial({ polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 6,
    uniforms: { map: { value: farTex }, sunD: { value: sunDir }, fogC: { value: SKY_H }, fd: { value: scene.fog.density } },
    vertexShader: 'varying vec2 vUv;varying vec3 vN;varying float vD;void main(){vUv=uv;vN=normal;vec4 mv=modelViewMatrix*vec4(position,1.);vD=-mv.z;gl_Position=projectionMatrix*mv;}',
    fragmentShader: 'uniform sampler2D map;uniform vec3 sunD,fogC;uniform float fd;varying vec2 vUv;varying vec3 vN;varying float vD;void main(){vec3 c=pow(texture2D(map,vUv).rgb,vec3(2.2))*(.7+.45*max(dot(normalize(vN),sunD),0.));float k=vD*fd;float f=min(1.-exp(-k*k),.62+.18*smoothstep(8000.,30000.,vD));c=mix(c,pow(fogC,vec3(2.2)),f);gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);}' }));
  far.renderOrder = -1; scene.add(far);
}
await Promise.all(texJobs);

// ---------- 建物 ----------
prog('建物を組み立てています');
const PAL = {
  house: ['#ece6da', '#ddd5c4', '#cdbda6', '#f2efe8', '#bdb6ab', '#d6c9b2', '#e3dccd', '#a9a196'],
  city: ['#d3d6d8', '#c2c7cb', '#e6e3dc', '#adb2b7', '#d9d1c4', '#bfb7aa', '#9ea6ad'],
  wood: ['#6a4632', '#5b3a29', '#734f39'], white: ['#efebe3', '#e7e2d7']
};
const bld = []; // 当たり判定用：{xs:Float32Array, zs, minx,maxx,minz,maxz}
const CELL = 24, grid = new Map();
const gkey = (a, b) => a * 100003 + b;
{
  const dv = new DataView(bldBuf); const n = dv.getUint32(0, true); let o = 4;
  const CH = 3, CX = GX * CH, CZ = GY * CH;
  const chunks = Array.from({ length: CX * CZ }, () => ({ p: [], n: [], c: [], w: [] }));
  const col = new THREE.Color(), v2 = [];
  for (let bi = 0; bi < n; bi++) {
    const nv = dv.getUint16(o, true), hh = dv.getUint16(o + 2, true) / 10, mh = dv.getUint16(o + 4, true) / 10, kind = dv.getUint8(o + 6); o += 7;
    const xs = new Float32Array(nv), zs = new Float32Array(nv);
    let cx = 0, cz = 0, A = 0;
    for (let k = 0; k < nv; k++) { xs[k] = dv.getInt16(o, true) / 10; zs[k] = dv.getInt16(o + 2, true) / 10; o += 4; cx += xs[k]; cz += zs[k]; }
    cx /= nv; cz /= nv;
    for (let k = 0; k < nv; k++) { const q = (k + 1) % nv; A += xs[k] * zs[q] - xs[q] * zs[k]; }
    A /= 2; const area = Math.abs(A);
    if (area < 4) continue;
    const r = hash(bi, 7);
    let h = hh;
    if (!h) {
      if (kind === 10) h = 2.6 + r;
      else if (kind === 6) h = 6 + r * 2.2;
      else if (kind === 2 || kind === 3) h = 7 + r * 4;
      else if (area < 45) h = 3 + r * 1.2;
      else if (area < 160) h = 6.2 + r * 2.6;
      else if (area < 450) h = 8.5 + r * 5;
      else if (area < 1500) h = 11 + r * 8;
      else h = 13 + r * 10;
    }
    let base = 1e9; for (let k = 0; k < nv; k++) base = Math.min(base, H(xs[k], zs[k]));
    const y0 = base - 0.4 + mh, y1 = base + Math.max(h, mh + 1);
    if (mh < 0.5 && h > 1.6) {
      const b = { xs, zs, minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs) };
      bld.push(b);
      for (let a = Math.floor(b.minx / CELL); a <= Math.floor(b.maxx / CELL); a++) for (let c = Math.floor(b.minz / CELL); c <= Math.floor(b.maxz / CELL); c++) {
        const key = gkey(a, c); (grid.get(key) || grid.set(key, []).get(key)).push(b);
      }
    }
    const ci = Math.max(0, Math.min(CX - 1, Math.floor((cx - EX0) / tW * CH))), cj = Math.max(0, Math.min(CZ - 1, Math.floor((cz - EZ0) / tH * CH)));
    const ch = chunks[cj * CX + ci];
    const pal = kind === 2 || kind === 3 ? PAL.wood : kind === 1 || kind === 4 ? PAL.white : (kind === 6 || (kind === 0 && area < 200 && h < 9)) ? PAL.house : PAL.city;
    col.set(pal[Math.floor(r * pal.length) % pal.length]);
    const win = kind === 2 || kind === 3 || kind === 10 || h < 3.5 ? 0 : (kind === 6 || (area < 200 && h < 9)) ? 1 : 2;
    // 壁
    const sgn = A > 0 ? 1 : -1; let per = 0;
    for (let k = 0; k < nv; k++) {
      const q = (k + 1) % nv, ax = xs[k], az = zs[k], bx = xs[q], bz = zs[q];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz); if (L < 0.05) continue;
      const nx = sgn * dz / L, nz = -sgn * dx / L;
      const u0 = per / 3.4, u1 = (per + L) / 3.4, v0 = (y0 - base) / 3.1, v1 = (y1 - base) / 3.1; per += L;
      ch.p.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
      for (let t = 0; t < 6; t++) { ch.n.push(nx, 0, nz); ch.c.push(col.r, col.g, col.b); }
      ch.w.push(u0, v0, win, u1, v0, win, u1, v1, win, u0, v0, win, u1, v1, win, u0, v1, win);
    }
    // 屋根（空中写真の色をそのまま使う）
    v2.length = 0; for (let k = 0; k < nv; k++) v2.push(new THREE.Vector2(xs[k], zs[k]));
    let tris; try { tris = THREE.ShapeUtils.triangulateShape(v2, []); } catch (e) { tris = []; }
    for (const t of tris) for (const k of t) { ch.p.push(xs[k], y1, zs[k]); ch.n.push(0, 1, 0); ch.c.push(col.r, col.g, col.b); ch.w.push(0, 0, 3); }
  }
  const vs = `attribute vec3 aw;varying vec3 vN,vC,vW,vP;varying float vFog;
  void main(){vN=normal;vC=color;vW=aw;vP=position;vec4 mv=modelViewMatrix*vec4(position,1.);vFog=-mv.z;gl_Position=projectionMatrix*mv;}`;
  const fs = `uniform sampler2D map;uniform vec4 tile;uniform vec3 sunD,fogC;uniform float fogD,vis;varying vec3 vN,vC,vW,vP;varying float vFog;
  void main(){vec3 base;float lit;
   if(vW.z>2.5){vec2 uv=vec2((vP.x-tile.x)/tile.z,1.-(vP.z-tile.y)/tile.w);base=texture2D(map,clamp(uv,.001,.999)).rgb;base=pow(base,vec3(2.2))*1.08;lit=.62+.5*max(sunD.y,0.);}
   else{base=pow(vC,vec3(2.2));
    if(vW.z>.5){vec2 f=fract(vW.xy);float sx=vW.z>1.5?.2:.3,y0=vW.z>1.5?.32:.38,y1=vW.z>1.5?.8:.76;
     float w=step(sx,f.x)*step(f.x,1.-sx)*step(y0,f.y)*step(f.y,y1)*step(.9,vW.y);
     float fr=w*(1.-step(sx+.03,f.x)*step(f.x,1.-sx-.03)*step(y0+.04,f.y)*step(f.y,y1-.04));
     vec3 glass=mix(vec3(.05,.07,.09),vec3(.22,.28,.34),smoothstep(y0,y1,f.y)*.8);
     base=mix(base,glass,w);base=mix(base,base*0.+vec3(.55),fr*.6);
     base*=1.-.18*step(.9,f.y)*step(.9,vW.y);}
    base*=mix(.55,1.,smoothstep(0.,.9,vW.y));
    lit=.55+.75*max(dot(normalize(vN),sunD),0.)+.08*vN.x;}
   vec3 c=base*lit;float fg=1.-exp(-fogD*fogD*vFog*vFog);fg=max(fg,smoothstep(vis*.72,vis,vFog));c=mix(c,pow(fogC,vec3(2.2)),fg);
   gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);}`;
  chunks.forEach((ch, idx) => {
    if (!ch.p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(ch.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(ch.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(ch.c, 3)); g.setAttribute('aw', new THREE.Float32BufferAttribute(ch.w, 3));
    const i = Math.floor((idx % CX) / CH), j = Math.floor(Math.floor(idx / CX) / CH);
    const m = new THREE.ShaderMaterial({
      vertexColors: true, side: THREE.DoubleSide,
      uniforms: { map: { value: photoTex[j * GX + i] }, tile: { value: new THREE.Vector4(EX0 + i * tW, EZ0 + j * tH, tW, tH) }, sunD: { value: sunDir }, fogC: { value: SKY_H }, fogD: { value: scene.fog.density }, vis: { value: VIS } },
      vertexShader: vs, fragmentShader: fs
    });
    g.computeBoundingSphere(); const mesh = new THREE.Mesh(g, m); scene.add(mesh); LOD.push(mesh);
  });
}
function blocked(x, z, r = 0.45) {
  const cand = grid.get(gkey(Math.floor(x / CELL), Math.floor(z / CELL)));
  if (!cand) return false;
  for (const b of cand) {
    if (x < b.minx - r || x > b.maxx + r || z < b.minz - r || z > b.maxz + r) continue;
    for (const [ox, oz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const px = x + ox, pz = z + oz; let ins = false; const n = b.xs.length;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        if ((b.zs[i] > pz) !== (b.zs[j] > pz) && px < (b.xs[j] - b.xs[i]) * (pz - b.zs[i]) / (b.zs[j] - b.zs[i]) + b.xs[i]) ins = !ins;
      }
      if (ins) return true;
    }
  }
  return false;
}

// ---------- 木 ----------
{
  const pts = [...osm.trees];
  const inPoly = (x, z, p) => { let ins = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) ins = !ins; } return ins; };
  for (const pk of osm.parks) {
    const p = pk.p; if (p.length < 4) continue;
    let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9; for (const [x, z] of p) { mnx = Math.min(mnx, x); mxx = Math.max(mxx, x); mnz = Math.min(mnz, z); mxz = Math.max(mxz, z); }
    const dens = pk.k === 'forest' || pk.k === 'wood' ? 70 : pk.k === 'grass' ? 600 : pk.k === 'cemetery' ? 400 : 160;
    const cnt = Math.min(900, ((mxx - mnx) * (mxz - mnz)) / dens);
    for (let t = 0; t < cnt; t++) {
      const x = mnx + hash(t, pts.length + 1) * (mxx - mnx), z = mnz + hash(t + 99, pts.length + 3) * (mxz - mnz);
      if (inPoly(x, z, p) && !blocked(x, z, 1.5)) pts.push([x, z]);
    }
  }
  const N = Math.min(pts.length, lowGPU ? 3000 : 7000);
  const trunkG = new THREE.CylinderGeometry(0.16, 0.24, 2.6, 6); trunkG.translate(0, 1.3, 0);
  const crownG = new THREE.IcosahedronGeometry(1, 0); crownG.translate(0, 0, 0);
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: 0x5a4636 }), N);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), N);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  const greens = ['#4f6b35', '#5d7a3c', '#3f5c31', '#6b8446', '#557640'];
  for (let i = 0; i < N; i++) {
    const [x, z] = pts[i], r = hash(i, 5), y = Hg(x, z) - 0.1, sc = 0.8 + r * 0.9;
    s.set(sc, sc, sc); p.set(x, y, z); M.compose(p, q, s); trunks.setMatrixAt(i, M);
    s.set(2.2 * sc, (2.4 + r) * sc, 2.2 * sc); p.set(x, y + 3.6 * sc, z); M.compose(p, q, s); crowns.setMatrixAt(i, M);
    crowns.setColorAt(i, c.set(greens[i % greens.length]).offsetHSL(0, 0, (r - .5) * .08));
  }
  scene.add(trunks, crowns);
}

// ---------- ゆかりの地（スポット） ----------
const LL = (lat, lon) => [(lon - meta.lon0) * meta.kx, -(lat - meta.lat0) * meta.kz];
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

// ---------- 道路（アスファルト） ----------
{
  const WID = { primary: 11, secondary: 9.5, tertiary: 8, primary_link: 7, secondary_link: 6, tertiary_link: 6, trunk: 12, residential: 5, unclassified: 5, living_street: 4, service: 3.6, pedestrian: 5 };
  const RB = new Map();
  const dens = (p) => { const o = [p[0]]; for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i], L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 6); for (let k = 1; k <= n; k++) o.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } return o; };
  for (const r0 of osm.roads) {
    const w = WID[r0.k]; if (!w || r0.p.length < 2) continue; const r = { p: dens(r0.p) };
    const bk = Math.floor((r.p[0][0] - EX0) / 500) * 100 + Math.floor((r.p[0][1] - EZ0) / 500);
    if (!RB.has(bk)) RB.set(bk, { P: [], C: [], U: [], idx: [], vi: 0 });
    const { P, C, U, idx } = RB.get(bk); const vi = RB.get(bk).vi;
    const hw = w / 2; let acc = 0;
    for (let i = 0; i < r.p.length; i++) {
      const [x, z] = r.p[i], [ax, az] = r.p[Math.max(0, i - 1)], [bx, bz] = r.p[Math.min(r.p.length - 1, i + 1)];
      let dx = bx - ax, dz = bz - az; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
      if (i) acc += Math.hypot(x - r.p[i - 1][0], z - r.p[i - 1][1]);
      const lx = x - dz * hw, lz = z + dx * hw, rx = x + dz * hw, rz = z - dx * hw;
      P.push(lx, Hg(lx, lz) + 0.05, lz, rx, Hg(rx, rz) + 0.05, rz);
      U.push(0, acc, 1, acc); C.push(w, w);
      if (i) { const k = vi + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    }
    RB.get(bk).vi += r.p.length * 2;
  }
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    uniforms: { det: { value: detailTex }, fogC: { value: SKY_H }, fogD: { value: scene.fog.density } },
    vertexShader: 'attribute float w;varying vec2 vUv;varying vec3 vP;varying float vW,vFog;void main(){vUv=uv;vW=w;vP=position;vec4 mv=modelViewMatrix*vec4(position,1.);vFog=-mv.z;gl_Position=projectionMatrix*mv;}',
    fragmentShader: `uniform sampler2D det;uniform vec3 fogC;uniform float fogD;varying vec2 vUv;varying vec3 vP;varying float vW,vFog;
    void main(){float n=texture2D(det,vP.xz/1.7).r*.6+texture2D(det,vP.xz/13.).g*.4;vec3 c=vec3(.34,.35,.37)*(.86+.28*n);
     float cl=abs(vUv.x-.5)*vW; float dash=step(fract(vUv.y/9.),.55); c=mix(c,vec3(.92,.9,.84),step(cl,.08)*dash*step(7.5,vW));
     c=pow(c,vec3(2.2));float fg=1.-exp(-fogD*fogD*vFog*vFog);c=mix(c,pow(fogC,vec3(2.2)),fg);gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);}` });
  for (const B of RB.values()) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.U, 2)); g.setAttribute('w', new THREE.Float32BufferAttribute(B.C, 1)); g.setIndex(B.idx); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 1; scene.add(mesh); LOD.push(mesh);
  }
}

// ---------- 道（経路さがし用） ----------
const nodes = new Map(), adj = [];
const nkey = (x, z) => Math.round(x * 2) + ',' + Math.round(z * 2);
const NP = [];
function nid(x, z) { const k = nkey(x, z); let i = nodes.get(k); if (i === undefined) { i = NP.length; NP.push([x, z]); adj.push([]); nodes.set(k, i); } return i; }
for (const r of osm.roads) {
  if (['motorway', 'motorway_link', 'trunk_link'].includes(r.k)) continue;
  let prev = -1;
  for (const [x, z] of r.p) { const i = nid(x, z); if (prev >= 0 && prev !== i) { const d = Math.hypot(NP[i][0] - NP[prev][0], NP[i][1] - NP[prev][1]); adj[i].push([prev, d]); adj[prev].push([i, d]); } prev = i; }
}
const ngrid = new Map(); NP.forEach(([x, z], i) => { const k = gkey(Math.floor(x / 60), Math.floor(z / 60)); (ngrid.get(k) || ngrid.set(k, []).get(k)).push(i); });
function nearNode(x, z) {
  let best = -1, bd = 1e9; const a0 = Math.floor(x / 60), b0 = Math.floor(z / 60);
  for (let r = 1; r <= 4 && best < 0; r++) for (let a = a0 - r; a <= a0 + r; a++) for (let b = b0 - r; b <= b0 + r; b++) {
    for (const i of ngrid.get(gkey(a, b)) || []) { const d = Math.hypot(NP[i][0] - x, NP[i][1] - z); if (d < bd && adj[i].length) { bd = d; best = i; } }
  }
  return best;
}
function route(x, z, tx, tz) {
  const s = nearNode(x, z), t = nearNode(tx, tz); if (s < 0 || t < 0) return [[x, z], [tx, tz]];
  const dist = new Float64Array(NP.length).fill(Infinity), prev = new Int32Array(NP.length).fill(-1); dist[s] = 0;
  const heap = [[Math.hypot(NP[s][0] - tx, NP[s][1] - tz), s]];
  const push = (e) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  let guard = 0;
  while (heap.length && guard++ < 400000) {
    const [, u] = pop(); if (u === t) break;
    for (const [v, w] of adj[u]) { const nd = dist[u] + w; if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push([nd + Math.hypot(NP[v][0] - tx, NP[v][1] - tz), v]); } }
  }
  if (prev[t] < 0 && s !== t) return [[x, z], [tx, tz]];
  const path = []; for (let v = t; v >= 0; v = prev[v]) { path.push(NP[v]); if (v === s) break; }
  path.reverse(); return [[x, z], ...path, [tx, tz]];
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

// ---------- 歩く ----------
const start = spotsJ.start; let [px, pz] = LL(start.lat, start.lon);
[px, pz] = freeNear(px, pz, 1);
let yaw = start.yaw ?? 0, pitch = 0.02, eye = 1.6;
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
function step(dt) {
  const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - joy.y;
  const str = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + joy.x;
  if (keys.ArrowLeft) yaw += dt * 1.6; if (keys.ArrowRight) yaw -= dt * 1.6;
  let vx = 0, vz = 0;
  if (auto && curPath) {
    const sp = 7.5;
    while (autoI < curPath.length && Math.hypot(curPath[autoI][0] - px, curPath[autoI][1] - pz) < 1.2) autoI++;
    if (autoI >= curPath.length || Math.hypot(spots[target].x - px, spots[target].z - pz) < 8) { stopAuto(); }
    else {
      const [tx, tz] = curPath[autoI]; const dx = tx - px, dz = tz - pz, L = Math.hypot(dx, dz);
      vx = dx / L * sp; vz = dz / L * sp;
      const want = Math.atan2(-dx, -dz); let d = want - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); yaw += d * Math.min(1, dt * 3);
      pitch += (0.0 - pitch) * Math.min(1, dt * 2);
    }
  } else if (fwd || str) {
    const sp = (run ? 5.5 : 2.2) * (isTouch && Math.hypot(joy.x, joy.y) > .9 ? 1.8 : 1);
    const sx = -Math.sin(yaw), sz = -Math.cos(yaw);
    vx = (sx * fwd + Math.cos(yaw) * str) * sp; vz = (sz * fwd - Math.sin(yaw) * str) * sp;
    const L = Math.hypot(fwd, str); if (L > 1) { vx /= L; vz /= L; }
  }
  const nx = px + vx * dt, nz = pz + vz * dt;
  const inside = (x, z) => x > EX0 + 5 && x < EX1 - 5 && z > EZ0 + 5 && z < EZ1 - 5;
  if (auto) { px = nx; pz = nz; }
  else if (!blocked(nx, nz) && inside(nx, nz)) { px = nx; pz = nz; }
  else if (!blocked(nx, pz) && inside(nx, pz)) px = nx;
  else if (!blocked(px, nz) && inside(px, nz)) pz = nz;
  const moving = Math.hypot(vx, vz) > 0.1;
  const bob = moving ? Math.sin(performance.now() / 160) * 0.035 : 0;
  camera.position.set(px, Hg(px, pz) + eye + bob, pz);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
}
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1), t = clock.elapsedTime;
  step(dt);
  if (window.__camHook) window.__camHook(camera);
  beamMat.uniforms.t.value = t; pathMat.uniforms.t.value = t;
  ringMat.opacity = .4 + .2 * Math.sin(t * 2.4);
  if (!(frameN++ % 10)) for (const m of LOD) { const c = m.geometry.boundingSphere.center; m.visible = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) - m.geometry.boundingSphere.radius < VIS; }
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
$('#loading').classList.add('done');
setTimeout(() => $('#loading').remove(), 900);
window.__walk = { renderer, camera, scene, Hg, get pos() { return [px, pz, yaw]; }, spots, blocked, H, setTarget, openPanel, counts: meta.counts, bld: bld.length };
frame();
