// =========================================================
// Sreeram's Pond: a low-poly, early-2000s 3D landing page.
// The beaver paddles by its lodge; "Dive into the Lodge"
// plays a short cinematic through the underwater entrance
// (real beaver lodges have one) and lands on lodge.html.
// =========================================================
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LODGE_URL = 'lodge.html#from-pond';

// ---------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------
const canvas = $('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
} catch (e) {
  // No WebGL: keep the title card, make the dive a plain link
  $('loader')?.remove();
  // No WebGL: the toolbar still links to the Lodge, Portfolio and Home
  $('btnDive2').addEventListener('click', () => (location.href = LODGE_URL));
  throw e;
}

let pixelMode = true;
function applyPixelRatio() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pixelMode ? 0.5 : dpr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
}
applyPixelRatio();

const SKY = new THREE.Color('#9fd6f5');
const DEEP = new THREE.Color('#0e4f80');
const scene = new THREE.Scene();
scene.background = SKY.clone();
scene.fog = new THREE.Fog(SKY.clone(), 45, 160);

const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 400);

scene.add(new THREE.HemisphereLight('#dff3ff', '#5a7a3a', 1.1));
const sun = new THREE.DirectionalLight('#fff3d6', 1.6);
sun.position.set(-30, 50, 20);
scene.add(sun);

const lam = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });

// Static scenery is marked with inst() and merged into InstancedMeshes at the end,
// so hundreds of trees/sticks/logs cost a handful of draw calls.
const inst = (mesh) => { mesh.userData.inst = true; return mesh; };
function batchStatic() {
  scene.updateMatrixWorld(true);
  const groups = new Map();
  const found = [];
  scene.traverse((o) => { if (o.isMesh && o.userData.inst) found.push(o); });
  for (const m of found) {
    const key = m.geometry.uuid + '|' + m.material.uuid;
    if (!groups.has(key)) groups.set(key, { geo: m.geometry, mat: m.material, mats: [] });
    groups.get(key).mats.push(m.matrixWorld.clone());
    m.parent.remove(m);
  }
  for (const { geo, mat, mats } of groups.values()) {
    const im = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((mx, i) => im.setMatrixAt(i, mx));
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
  }
}

// ---------------------------------------------------------
// Terrain + water
// ---------------------------------------------------------
const LODGE_Z = -24;
// the pond: an irregular round basin with the lodge in the middle
function pondR(a) { return 21 + Math.sin(a * 3 + 0.7) * 2.4 + Math.sin(a * 5 - 1.3) * 1.3; }
function pondEdge(x, z) { // < 0 inside the pond, > 0 on land (distance past the shoreline)
  const dz = z - LODGE_Z;
  return Math.hypot(x, dz) - pondR(Math.atan2(dz, x));
}
const POND_BACK = pondR(-Math.PI / 2);
const DAM_Z = LODGE_Z - POND_BACK - 0.6;
const STREAM_HALF = 3.4;

// Streams: a creek winds in from the woods, the outlet winds away below the dam.
// Each starts straight where it meets the pond/dam, then meanders in uneven S-bends
// that grow wider downstream, the way real streams do.
function makeStream({ x0, z0, angle, length, half, level0, level1, amp, seed }) {
  const N = 48, pts = [];
  const dx = Math.cos(angle), dz = Math.sin(angle), nx = -dz, nz = dx;
  for (let i = 0; i <= N; i++) {
    const t = i / N, along = t * length;
    const ramp = Math.min(1, Math.max(0, (along - 5) / 18));      // straight near the pond/dam
    const wig = (Math.sin(along * 0.075 + seed) * 1.0 + Math.sin(along * 0.16 + seed * 2.3) * 0.38) * amp * ramp * (0.6 + t * 0.6);
    pts.push({ x: x0 + dx * along + nx * wig, z: z0 + dz * along + nz * wig, y: level0 + (level1 - level0) * t });
  }
  return { pts, half };
}
const A_IN = -0.95; // the creek enters at the back-right of the pond
const STREAMS = [
  (() => { const r = pondR(A_IN) - 2.5; return makeStream({ x0: Math.cos(A_IN) * r, z0: LODGE_Z + Math.sin(A_IN) * r, angle: A_IN, length: 95, half: 2.1, level0: 0.02, level1: 2.6, amp: 6.5, seed: 0.6 }); })(),
  makeStream({ x0: 0, z0: DAM_Z - 0.8, angle: -Math.PI / 2, length: 115, half: STREAM_HALF - 0.4, level0: -1.3, level1: -3.2, amp: 7.5, seed: 2.1 }),
];
// nearest point on a stream: distance from its centreline, water level there
function streamHit(x, z) {
  let best = { d: Infinity, y: 0, half: 0 };
  for (const st of STREAMS) {
    const p = st.pts;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      const vx = b.x - a.x, vz = b.z - a.z, wx = x - a.x, wz = z - a.z;
      const u = Math.max(0, Math.min(1, (wx * vx + wz * vz) / (vx * vx + vz * vz)));
      const d = Math.hypot(wx - vx * u, wz - vz * u);
      if (d < best.d) best = { d, y: a.y + (b.y - a.y) * u, half: st.half };
    }
  }
  return best;
}

function groundH(x, z) {
  const e = pondEdge(x, z);
  let h;
  if (e < 0) h = -0.7 - 2.9 * Math.min(1, -e / 6);            // shallow edge, deep middle
  else h = -0.7 + Math.min(1, e / 3) * 1.0;                     // gentle shore
  if (e > 7) h += Math.min(1, (e - 7) / 20) * (3 + Math.sin(x * 0.09 + z * 0.05) * 2 + Math.sin(z * 0.04 - x * 0.07) * 2.4);
  // stream beds: a channel a metre below the water, with sloped banks
  if (e > -1.5) {
    const s = streamHit(x, z);
    if (s.d < s.half + 6) {
      const bed = s.y - 1.1;
      const sh = s.d < s.half ? bed : bed + Math.min(1, (s.d - s.half) / 3.2) * 3.2;
      h = Math.min(h, sh);
    }
  }
  return h;
}

{
  const g = new THREE.PlaneGeometry(240, 240, 120, 120);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, LODGE_Z - 20);
  const pos = g.attributes.position;
  const colors = [];
  const sand = new THREE.Color('#dcc78f'), grass = new THREE.Color('#6fb54a'), dark = new THREE.Color('#4c9338'), top = new THREE.Color('#9ccf68'), bed = new THREE.Color('#5d6b4a'), mud = new THREE.Color('#8a7a52');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = groundH(x, z);
    pos.setY(i, y);
    const e = pondEdge(x, z);
    const sh = e > -1.5 ? streamHit(x, z) : null;
    if (y < -1.2 || (sh && sh.d < sh.half)) c.copy(bed);
    else if (sh && sh.d < sh.half + 1.8) c.copy(sand);
    else if (e < 0.4) c.copy(mud);
    else if (e < 2.6) c.copy(sand);
    else if (y > 5.5) c.copy(top);
    else c.copy(grass).lerp(dark, (Math.sin(x * 0.7) * Math.cos(z * 0.5) + 1) / 3);
    colors.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
}

const waterMat = new THREE.MeshPhongMaterial({ color: '#3f9fe2', flatShading: true, shininess: 60, specular: '#8fc4e8', transparent: true, opacity: 0.88, side: THREE.DoubleSide });
const waterGeo = new THREE.CircleGeometry(POND_BACK + 6, 40, 0, Math.PI * 2);
waterGeo.rotateX(-Math.PI / 2);
waterGeo.translate(0, 0, LODGE_Z);
const waterBase = Float32Array.from(waterGeo.attributes.position.array);
const water = new THREE.Mesh(waterGeo, waterMat);
scene.add(water);
// a ribbon of water along each stream's meandering path
for (const st of STREAMS) {
  const p = st.pts, w = st.half + 0.8, verts = [], idx = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)];
    const tx = b.x - a.x, tz = b.z - a.z, L = Math.hypot(tx, tz) || 1;
    const nx = -tz / L, nz = tx / L;
    verts.push(p[i].x + nx * w, p[i].y, p[i].z + nz * w, p[i].x - nx * w, p[i].y, p[i].z - nz * w);
    if (i > 0) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  scene.add(new THREE.Mesh(g, waterMat));
}

function waveAt(x, z, t) {
  if (reduceMotion) return 0;
  return Math.sin(x * 0.7 + t * 1.3) * 0.08 + Math.sin(z * 0.5 + t * 0.9) * 0.1;
}
function animateWater(t) {
  const p = waterGeo.attributes.position;
  for (let i = 0; i < p.count; i++) p.array[i * 3 + 1] = waveAt(waterBase[i * 3], waterBase[i * 3 + 2], t);
  p.needsUpdate = true;
}

// a point at angle a, `off` units past the shoreline (negative = in the water)
function shorePoint(a, off) {
  const r = pondR(a) + off;
  return [Math.cos(a) * r, LODGE_Z + Math.sin(a) * r];
}
const nearDam = (x, z) => z < DAM_Z + 4 && Math.abs(x) < STREAM_HALF + 4;

// lily pads, scattered around the edges of the pond
{
  const padG = new THREE.CircleGeometry(0.7, 7, 0.4, Math.PI * 2 - 0.4);
  padG.rotateX(-Math.PI / 2);
  const padM = lam('#5fae3e', { side: THREE.DoubleSide });
  const flowerG = new THREE.OctahedronGeometry(0.22, 0);
  const flowerM = lam('#ffd1e6');
  for (let i = 0; i < 34; i++) {
    const [x, z] = shorePoint(Math.random() * Math.PI * 2, -1.5 - Math.random() * 6);
    if (nearDam(x, z) || Math.hypot(x, z - LODGE_Z) < 8) continue;
    const p = inst(new THREE.Mesh(padG, padM));
    p.position.set(x, 0.06, z);
    p.rotation.y = Math.random() * 6;
    p.scale.setScalar(0.8 + Math.random() * 0.6);
    scene.add(p);
    if (i % 3 === 0) {
      const f = inst(new THREE.Mesh(flowerG, flowerM));
      f.position.set(x, 0.2, z);
      scene.add(f);
    }
  }
}

// reeds + cattails along the shore
{
  const reedG = new THREE.ConeGeometry(0.09, 2.2, 4);
  const reedM = lam('#5f9a3a');
  const headG = new THREE.CylinderGeometry(0.13, 0.13, 0.55, 5);
  const headM = lam('#6b4426');
  for (let c = 0; c < 26; c++) {
    const a = Math.random() * Math.PI * 2;
    const [cx, cz] = shorePoint(a, -0.6 + Math.random() * 1.4);
    if (nearDam(cx, cz)) continue;
    for (let k = 0; k < 5; k++) {
      const x = cx + (Math.random() - 0.5) * 1.4, z = cz + (Math.random() - 0.5) * 1.4;
      const y = Math.max(-0.1, groundH(x, z));
      const r = inst(new THREE.Mesh(reedG, reedM));
      const sc = 0.7 + Math.random() * 0.6;
      r.scale.setScalar(sc);
      r.position.set(x, y + 1.1 * sc, z);
      r.rotation.set((Math.random() - 0.5) * 0.25, 0, (Math.random() - 0.5) * 0.25);
      scene.add(r);
      if (k < 2) {
        const h = inst(new THREE.Mesh(headG, headM));
        h.position.set(x, y + 1.9 * sc, z);
        scene.add(h);
      }
    }
  }
}

// sun disc + clouds
{
  const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(9, 12), new THREE.MeshBasicMaterial({ color: '#fff6c2', fog: false }));
  sunDisc.position.set(-70, 70, -230);
  sunDisc.lookAt(0, 0, 0);
  scene.add(sunDisc);
  const cloudMat = lam('#ffffff');
  const puff = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 14; i++) {
    const cl = new THREE.Group();
    for (let j = 0; j < 4; j++) {
      const m = inst(new THREE.Mesh(puff, cloudMat));
      m.position.set(j * 2.2 - 3, Math.random() * 1.2, Math.random() * 1.5);
      m.scale.setScalar(1.6 + Math.random() * 1.4);
      cl.add(m);
    }
    cl.position.set((Math.random() - 0.5) * 160, 26 + Math.random() * 14, 30 - Math.random() * 220);
    scene.add(cl);
  }
}

// trees + rocks: woods behind and beside the pond, an open meadow in front for the view
{
  const trunkG = new THREE.CylinderGeometry(0.22, 0.32, 1.4, 5);
  const coneG = new THREE.ConeGeometry(1.3, 2.8, 6);
  const trunkM = lam('#7a4a26');
  const leafMs = ['#3f8f3a', '#4ea345', '#2f7a34', '#5bb04c'].map((c) => lam(c));
  let placed = 0;
  for (let tries = 0; placed < 190 && tries < 2000; tries++) {
    const a = Math.random() * Math.PI * 2;
    const dist = 26 + Math.random() * 70;
    const x = Math.cos(a) * dist, z = LODGE_Z + Math.sin(a) * dist;
    if (pondEdge(x, z) < 4) continue;
    if (z > DAM_Z - 1 && z > LODGE_Z && Math.abs(Math.atan2(x, z - LODGE_Z)) < 1.75 && dist < 56) continue; // meadow
    { const sh = streamHit(x, z); if (sh.d < sh.half + 4) continue; } // keep the streams clear
    const y = groundH(x, z);
    const tree = new THREE.Group();
    const trunk = inst(new THREE.Mesh(trunkG, trunkM));
    trunk.position.y = 0.7;
    const leaf = leafMs[placed % leafMs.length];
    const c1 = inst(new THREE.Mesh(coneG, leaf));
    c1.position.y = 2.6;
    const c2 = inst(new THREE.Mesh(coneG, leaf));
    c2.position.y = 3.8;
    c2.scale.setScalar(0.72);
    tree.add(trunk, c1, c2);
    tree.scale.setScalar(0.8 + Math.random() * 0.9);
    tree.position.set(x, y - 0.1, z);
    tree.rotation.y = Math.random() * Math.PI;
    scene.add(tree);
    placed++;
  }
  const rockG = new THREE.DodecahedronGeometry(0.7, 0);
  const rockM = lam('#9aa3a8');
  // boulders along the stream banks
  for (const st of STREAMS) {
    for (let i = 3; i < st.pts.length; i += 2) {
      if (Math.random() < 0.45) continue;
      const a = st.pts[i], b = st.pts[i - 1];
      const tx = a.x - b.x, tz = a.z - b.z, L = Math.hypot(tx, tz) || 1;
      const side = Math.random() < 0.5 ? -1 : 1, off = st.half + 0.6 + Math.random() * 1.2;
      const x = a.x - (tz / L) * off * side, z = a.z + (tx / L) * off * side;
      const r = inst(new THREE.Mesh(rockG, rockM));
      r.position.set(x, groundH(x, z) + 0.15, z);
      r.scale.set(0.6 + Math.random() * 0.9, 0.4 + Math.random() * 0.5, 0.6 + Math.random() * 0.9);
      r.rotation.set(Math.random(), Math.random(), Math.random());
      scene.add(r);
    }
  }
  for (let i = 0; i < 34; i++) {
    const [x, z] = shorePoint(Math.random() * Math.PI * 2, 0.3 + Math.random() * 2);
    if (nearDam(x, z)) continue;
    const r = inst(new THREE.Mesh(rockG, rockM));
    r.position.set(x, groundH(x, z) + 0.1, z);
    r.scale.set(0.6 + Math.random(), 0.4 + Math.random() * 0.6, 0.6 + Math.random());
    r.rotation.set(Math.random(), Math.random(), Math.random());
    scene.add(r);
  }
}

// ---------------------------------------------------------
// Signs (canvas textures, glossy Web 2.0 style)
// ---------------------------------------------------------
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, v + amt));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function signTexture(title, sub, color, aspect = 2) {
  const H = 256, W = Math.round(H * aspect);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const rr = (x, y, w, h, rad) => { g.beginPath(); g.roundRect(x, y, w, h, rad); };
  g.fillStyle = '#5c3517'; rr(4, 4, W - 8, H - 8, 36); g.fill();
  const grad = g.createLinearGradient(0, 14, 0, H - 14);
  grad.addColorStop(0, shade(color, 40)); grad.addColorStop(0.5, color); grad.addColorStop(0.51, shade(color, -18)); grad.addColorStop(1, color);
  g.fillStyle = grad; rr(16, 16, W - 32, H - 32, 26); g.fill();
  g.fillStyle = 'rgba(255,255,255,.28)'; rr(24, 22, W - 48, 96, 26); g.fill();
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowOffsetY = 4; g.shadowBlur = 4;
  let size = sub ? 72 : 96;
  g.font = `bold ${size}px "Trebuchet MS", Verdana, sans-serif`;
  while (g.measureText(title).width > W - 72 && size > 30) { size -= 4; g.font = `bold ${size}px "Trebuchet MS", Verdana, sans-serif`; }
  g.fillText(title, W / 2, sub ? 135 : 160);
  if (sub) {
    g.font = 'bold 34px Verdana, sans-serif';
    g.fillStyle = 'rgba(255,255,255,.9)';
    g.fillText(sub, W / 2, 195);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
function makeSign(title, sub, color, w = 5.2) {
  const grp = new THREE.Group();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 2), new THREE.MeshBasicMaterial({ map: signTexture(title, sub, color), side: THREE.DoubleSide }));
  face.position.y = 3.2;
  const postG = new THREE.CylinderGeometry(0.12, 0.14, 3.4, 5);
  const postM = lam('#5c3517');
  for (const sx of [-w * 0.38, w * 0.38]) {
    const p = new THREE.Mesh(postG, postM);
    p.position.set(sx, 1.7, -0.06);
    grp.add(p);
  }
  grp.add(face);
  return grp;
}

// ---------------------------------------------------------
// The lodge (hero), the sign, the dam
// ---------------------------------------------------------
const stickG = new THREE.CylinderGeometry(0.08, 0.09, 3.4, 4);
const stickM = lam('#6e4424');
const lodge = new THREE.Group();
const smoke = [];
const flagMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1), lam('#8fcf2c', { side: THREE.DoubleSide }));
const LODGE_R = 5, LODGE_SY = 0.75, LODGE_Y = 0.2;
const TUNNEL = new THREE.Vector3(0, -2.0, LODGE_Z + 4.1);
{
  const dome = new THREE.Mesh(new THREE.SphereGeometry(LODGE_R, 10, 8), lam('#7a4c28'));
  dome.scale.y = LODGE_SY;
  lodge.add(dome);
  for (let i = 0; i < 120; i++) {
    const a = Math.random() * Math.PI * 2, el = -0.5 + Math.random() * 1.9;
    const r = LODGE_R * 0.95;
    const s = inst(new THREE.Mesh(stickG, stickM));
    s.position.set(Math.cos(a) * r * Math.cos(el), Math.sin(el) * r * LODGE_SY, Math.sin(a) * r * Math.cos(el));
    s.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    lodge.add(s);
  }
  const mudG = new THREE.IcosahedronGeometry(1, 0);
  const mudM = lam('#5a361b');
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2, el = Math.random() * 1.2;
    const m = inst(new THREE.Mesh(mudG, mudM));
    m.position.set(Math.cos(a) * LODGE_R * 0.85 * Math.cos(el), Math.sin(el) * LODGE_R * LODGE_SY * 0.9, Math.sin(a) * LODGE_R * 0.85 * Math.cos(el));
    m.scale.setScalar(0.9 + Math.random() * 0.6);
    lodge.add(m);
  }
  // chimney (artistic licence) with smoke puffs
  const chim = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 1.6, 6), lam('#8f8f8f'));
  chim.position.set(1.6, LODGE_R * LODGE_SY + 0.2, -0.8);
  lodge.add(chim);
  const puffG = new THREE.IcosahedronGeometry(0.4, 0);
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(puffG, new THREE.MeshLambertMaterial({ color: '#f4f4f4', flatShading: true, transparent: true, opacity: 0.8 }));
    m.userData.phase = i / 6;
    lodge.add(m);
    smoke.push(m);
  }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.2, 5), lam('#e8e8e8'));
  pole.position.set(-1.2, LODGE_R * LODGE_SY + 1.1, 0.4);
  flagMesh.position.set(-0.4, LODGE_R * LODGE_SY + 2.2, 0.4);
  lodge.add(pole, flagMesh);
  // the underwater entrance: a dark tunnel ringed with sticks
  const hole = new THREE.Mesh(new THREE.CircleGeometry(1.15, 10), new THREE.MeshBasicMaterial({ color: '#120a04' }));
  hole.position.set(0, TUNNEL.y - LODGE_Y, 4.12);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.22, 5, 12), lam('#4a2c15'));
  rim.position.copy(hole.position);
  lodge.add(hole, rim);
  lodge.position.set(0, LODGE_Y, LODGE_Z);
  scene.add(lodge);
}
{
  const sign = makeSign("SREERAM'S LODGE", 'projects inside', '#2f8ccc', 6);
  const [sx, sz] = shorePoint(Math.PI + 0.25, 2.4); // back-left shore
  sign.position.set(sx, groundH(sx, sz), sz);
  sign.rotation.y = Math.atan2(4 - sx, LODGE_Z + 30 - sz); // face the viewer
  scene.add(sign);
}
{
  const dam = new THREE.Group();
  const logG = new THREE.CylinderGeometry(0.55, 0.55, STREAM_HALF * 2 + 5, 8);
  const logM = lam('#7a4c28');
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k < 2; k++) {
      const l = inst(new THREE.Mesh(logG, logM));
      l.rotation.z = Math.PI / 2;
      l.position.set((Math.random() - 0.5) * 0.6, -3 + row * 0.95, k * 1.0 - row * 0.2);
      dam.add(l);
    }
  }
  for (let i = 0; i < 50; i++) {
    const s = inst(new THREE.Mesh(stickG, stickM));
    s.position.set((Math.random() - 0.5) * (STREAM_HALF * 2 + 4), 1.4 + Math.random(), Math.random() * 1.2);
    s.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    dam.add(s);
  }
  dam.position.set(0, 0, DAM_Z);
  scene.add(dam);
}

batchStatic();

// ---------------------------------------------------------
// The beaver
// ---------------------------------------------------------
const beaver = new THREE.Group();
const tailPivot = new THREE.Group();
{
  const fur = lam('#9a5e2c'), furDark = lam('#7a4622'), cream = lam('#f2d3ae');
  const black = lam('#24160c'), white = lam('#ffffff'), pink = lam('#e9a98f');
  const add = (geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, parent = beaver) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    parent.add(m);
    return m;
  };
  const sph = new THREE.SphereGeometry(1, 9, 7);
  add(sph, fur, 0, 0, 0, 0.95, 0.72, 1.35);
  add(sph, cream, 0, -0.12, -0.35, 0.62, 0.5, 0.8);
  add(sph, fur, 0, 0.42, -1.2, 0.68, 0.62, 0.66);
  add(sph, cream, 0, 0.27, -1.72, 0.36, 0.27, 0.28);
  add(sph, black, 0, 0.45, -1.98, 0.13, 0.1, 0.1);
  add(new THREE.BoxGeometry(0.11, 0.2, 0.06), white, -0.06, 0.08, -1.93);
  add(new THREE.BoxGeometry(0.11, 0.2, 0.06), white, 0.06, 0.08, -1.93);
  for (const s of [-1, 1]) {
    add(sph, black, s * 0.27, 0.66, -1.66, 0.1, 0.11, 0.08);
    add(sph, white, s * 0.24, 0.7, -1.73, 0.035, 0.035, 0.03);
    add(sph, furDark, s * 0.45, 0.95, -1.05, 0.17, 0.17, 0.12);
    add(sph, pink, s * 0.45, 0.95, -1.12, 0.09, 0.09, 0.05);
    add(sph, furDark, s * 0.7, -0.35, -0.7, 0.22, 0.14, 0.32);
  }
  tailPivot.position.set(0, -0.05, 1.15);
  add(new THREE.BoxGeometry(0.85, 0.13, 1.3), lam('#4a2c15'), 0, 0, 0.62, 1, 1, 1, tailPivot);
  beaver.add(tailPivot);
}
beaver.scale.setScalar(1.25);
scene.add(beaver);

// wake rings + bubbles
const rings = [];
{
  const g = new THREE.RingGeometry(0.55, 0.75, 14);
  g.rotateX(-Math.PI / 2);
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
    m.visible = false;
    scene.add(m);
    rings.push({ m, life: 0, big: false });
  }
}
let ringIdx = 0;
function spawnRing(x, z, big = false) {
  const r = rings[ringIdx++ % rings.length];
  r.m.position.set(x, 0.08, z);
  r.m.visible = true;
  r.life = 1;
  r.big = big;
}
const bubbles = [];
{
  const g = new THREE.IcosahedronGeometry(0.12, 0);
  const m = new THREE.MeshBasicMaterial({ color: '#dff6ff', transparent: true, opacity: 0.75 });
  for (let i = 0; i < 60; i++) {
    const b = new THREE.Mesh(g, m);
    b.visible = false;
    scene.add(b);
    bubbles.push({ b, v: 0 });
  }
}
let bubbleIdx = 0;
function spawnBubbles(pos, n = 4) {
  for (let i = 0; i < n; i++) {
    const o = bubbles[bubbleIdx++ % bubbles.length];
    o.b.position.set(pos.x + (Math.random() - 0.5) * 1.2, pos.y + Math.random() * 0.4, pos.z + (Math.random() - 0.5) * 1.2);
    o.b.scale.setScalar(0.6 + Math.random() * 1.4);
    o.v = 1.2 + Math.random() * 1.5;
    o.b.visible = true;
  }
}

// ---------------------------------------------------------
// State + dive choreography
// ---------------------------------------------------------
const state = { mode: 'explore', diveT: 0, heading: 0, navigated: false };
const mouse = { x: 0, y: 0 };
// explore mode: orbit around the lodge
const LOOK = new THREE.Vector3(0, -3.2, LODGE_Z + 4);
// tall phone screens crop the sides, so back the camera off to keep the whole pond in frame
const fit = () => (camera.aspect < 1 ? 1 + (1 - camera.aspect) * 0.75 : 1);
const view = { yaw: 0, elev: 0.53, dist: 37.5 * fit(), tYaw: 0, tElev: 0.53, tDist: 37.5 * fit() };
const drag = { on: false, x: 0, y: 0, moved: 0 };
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), look = new THREE.Vector3();
const DIVE_LEN = 4.0;

let dive = null;
function startDive() {
  if (state.mode === 'dive') return;
  if (reduceMotion) { location.href = LODGE_URL; return; }
  state.mode = 'dive';
  state.diveT = 0;
  document.body.classList.add('diving');
  document.body.classList.remove('hover-lodge', 'exploring', 'dragging');
  $('exploreBar').hidden = true;
  $('skipDive').hidden = false;
  dive = {
    b0: beaver.position.clone(),
    h0: beaver.rotation.y,
    swimTo: new THREE.Vector3(0, 0, LODGE_Z + 9.5),
    curve: new THREE.CatmullRomCurve3([
      camera.position.clone(),
      new THREE.Vector3(camera.position.x * 0.4, 6, LODGE_Z + 24),
      new THREE.Vector3(0, 3.2, LODGE_Z + 19),
    ]),
    slapped: false,
    portal: false,
  };
}
function goInside() {
  if (state.navigated) return;
  state.navigated = true;
  location.href = LODGE_URL;
}
function resetDive() {
  state.mode = 'explore';
  document.body.classList.add('exploring');
  document.body.classList.remove('dragging');
  $('exploreBar').hidden = false;
  state.navigated = false;
  dive = null;
  document.body.classList.remove('diving');
  $('portal').classList.remove('is-on');
  $('portalFill').style.width = '0';
  $('skipDive').hidden = true;
  beaver.visible = true;
  setUnderwater(false);
}

let underwater = false;
function setUnderwater(on) {
  if (on === underwater) return;
  underwater = on;
  scene.background.copy(on ? DEEP : SKY);
  scene.fog.color.copy(on ? DEEP : SKY);
  scene.fog.near = on ? 1 : 45;
  scene.fog.far = on ? 18 : 160;
}

// ---------------------------------------------------------
// Input
// ---------------------------------------------------------
$('btnDive2').addEventListener('click', startDive);
document.body.classList.add('exploring');
$('skipDive').addEventListener('click', goInside);
$('btnPixel').addEventListener('click', (e) => {
  pixelMode = !pixelMode;
  e.currentTarget.textContent = `PS1 pixels: ${pixelMode ? 'on' : 'off'}`;
  e.currentTarget.setAttribute('aria-pressed', String(pixelMode));
  document.body.classList.toggle('crisp', !pixelMode);
  applyPixelRatio();
});
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && state.mode === 'dive') goInside();
  if (state.mode !== 'explore') return;
  if (e.code === 'ArrowLeft') view.tYaw -= 0.15;
  if (e.code === 'ArrowRight') view.tYaw += 0.15;
  if (e.code === 'ArrowUp') view.tElev += 0.08;
  if (e.code === 'ArrowDown') view.tElev -= 0.08;
});

// click / hover the lodge or the beaver to dive
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const pickables = [];
lodge.traverse((o) => { if (o.isMesh) pickables.push(o); });
beaver.traverse((o) => { if (o.isMesh) pickables.push(o); });
function pick(ev) {
  ndc.set((ev.clientX / innerWidth) * 2 - 1, -(ev.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.intersectObjects(pickables, false).length > 0;
}
canvas.addEventListener('pointerdown', (ev) => {
  if (state.mode !== 'explore') return;
  drag.on = true; drag.x = ev.clientX; drag.y = ev.clientY; drag.moved = 0;
  canvas.setPointerCapture(ev.pointerId);
  document.body.classList.add('dragging');
});
canvas.addEventListener('pointermove', (ev) => {
  mouse.x = (ev.clientX / innerWidth) * 2 - 1;
  mouse.y = (ev.clientY / innerHeight) * 2 - 1;
  if (drag.on) {
    const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
    drag.x = ev.clientX; drag.y = ev.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
    view.tYaw -= dx * 0.006;
    view.tElev += dy * 0.004;
    return;
  }
  if (state.mode === 'idle' || state.mode === 'explore') document.body.classList.toggle('hover-lodge', pick(ev));
});
const endDrag = () => { drag.on = false; document.body.classList.remove('dragging'); };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', (ev) => {
  if (state.mode !== 'explore') return;
  ev.preventDefault();
  view.tDist *= 1 + Math.sign(ev.deltaY) * 0.08;
}, { passive: false });
canvas.addEventListener('click', (ev) => {
  if (drag.moved > 6) { drag.moved = 0; return; } // that was a drag, not a click
  if ((state.mode === 'idle' || state.mode === 'explore') && pick(ev)) startDive();
});

addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  applyPixelRatio();
});
// pressing Back from the lodge can restore this page mid-dive: reset it
addEventListener('pageshow', (e) => { if (e.persisted) resetDive(); });

// ---------------------------------------------------------
// Main loop
// ---------------------------------------------------------
const clock = new THREE.Clock();
let ringTimer = 0;

function update(dt, t) {
  // chimney smoke + flag
  for (const m of smoke) {
    const k = (t * 0.35 + m.userData.phase) % 1;
    m.position.set(1.6 + Math.sin(k * 6 + t) * 0.3 + k * 1.2, LODGE_R * LODGE_SY + 1.2 + k * 4, -0.8 - k * 0.6);
    m.scale.setScalar(0.6 + k * 1.6);
    m.material.opacity = 0.8 * (1 - k);
  }
  flagMesh.rotation.y = Math.sin(t * 3) * 0.3;

  const p = beaver.position;

  if (state.mode === 'idle' || state.mode === 'explore') {
    // the beaver paddles a lazy loop in front of the lodge
    const a = t * 0.45;
    const nx = Math.cos(a) * 5.6, nz = LODGE_Z + 9 + Math.sin(a) * 2.2;
    const dx = nx - p.x, dz = nz - p.z;
    if (Math.hypot(dx, dz) > 0.0001) state.heading = Math.atan2(-dx, -dz);
    p.set(nx, waveAt(nx, nz, t) - 0.25 + Math.sin(t * 3) * 0.05, nz);
    beaver.rotation.set(0, state.heading, 0);
    tailPivot.rotation.x = Math.sin(t * 6) * 0.25;
    ringTimer -= dt;
    if (ringTimer <= 0) { ringTimer = 0.35; spawnRing(p.x + Math.sin(state.heading) * 2.2, p.z + Math.cos(state.heading) * 2.2); }

    if (state.mode === 'explore') {
      // orbit: clamp to the pretty side of the pond and keep the camera above water
      view.tYaw = Math.max(-1.45, Math.min(1.45, view.tYaw));
      view.tDist = Math.max(14, Math.min(48 * fit(), view.tDist));
      const elevMin = Math.asin(Math.min(1, 5.2 / view.tDist));
      view.tElev = Math.max(elevMin, Math.min(0.9, view.tElev));
      const k = Math.min(1, dt * 8);
      view.yaw += (view.tYaw - view.yaw) * k;
      view.elev += (view.tElev - view.elev) * k;
      view.dist += (view.tDist - view.dist) * k;
      const ce = Math.cos(view.elev);
      camera.position.set(
        LOOK.x + Math.sin(view.yaw) * ce * view.dist,
        LOOK.y + Math.sin(view.elev) * view.dist,
        LOOK.z + Math.cos(view.yaw) * ce * view.dist,
      );
      camera.lookAt(LOOK);
    } else {
      // camera sways in front of the lodge, nudged by the mouse
      const sway = (reduceMotion ? 0 : Math.sin(t * 0.12) * 0.45) + mouse.x * 0.12;
      const R = 37 * fit();
      camera.position.set(Math.sin(sway) * R, 15 * fit() - mouse.y * 1.2, LODGE_Z + Math.cos(sway) * R);
      camera.lookAt(LOOK);
    }
  } else if (state.mode === 'dive' && dive) {
    state.diveT += dt;
    const T = state.diveT;

    if (T < 1.3) {
      // swim to the front of the lodge
      const k = ease(clamp01(T / 1.3));
      p.lerpVectors(dive.b0, dive.swimTo, k);
      p.y = waveAt(p.x, p.z, t) - 0.25;
      const dh = Math.atan2(Math.sin(-dive.h0), Math.cos(-dive.h0));
      beaver.rotation.set(0, dive.h0 + dh * k, 0);
      tailPivot.rotation.x = Math.sin(t * 12) * 0.35;
      ringTimer -= dt;
      if (ringTimer <= 0) { ringTimer = 0.12; spawnRing(p.x, p.z + 2.2); }
    } else {
      if (!dive.slapped) {
        // tail slap!
        dive.slapped = true;
        spawnRing(p.x, p.z + 2.4, true);
        setTimeout(() => spawnRing(0, LODGE_Z + 12, true), 140);
        spawnBubbles(p, 12);
      }
      // dive down and into the tunnel
      const k = ease(clamp01((T - 1.3) / 1.7));
      p.set(0, -0.25 + (TUNNEL.y + 0.05) * k, THREE.MathUtils.lerp(dive.swimTo.z, TUNNEL.z - 2, k));
      const kick = clamp01((T - 1.3) / 0.35);
      tailPivot.rotation.x = -Math.sin(kick * Math.PI) * 1.2 + Math.sin(t * 14) * 0.3;
      beaver.rotation.set(-0.75 * Math.sin(Math.min(1, k * 1.3) * Math.PI), 0, 0);
      if (Math.random() < 0.6) spawnBubbles(p, 1);
      if (p.z < TUNNEL.z - 0.8) beaver.visible = false;
    }

    // camera: glide in behind the beaver, trail it under the surface, then into the tunnel
    if (T < 1.3) {
      const u = ease(clamp01(T / 1.3));
      dive.curve.getPoint(u * 0.999, camera.position);
      look.set(p.x, p.y + 0.4, p.z - 2);
    } else if (beaver.visible) {
      tmpA.set(p.x * 0.5, p.y + 1.6, p.z + 8.5);
      camera.position.lerp(tmpA, Math.min(1, dt * 3.2));
      tmpB.set(0, TUNNEL.y, TUNNEL.z - 3);
      tmpA.set(p.x, p.y + 0.3, p.z - 2);
      look.lerpVectors(tmpA, tmpB, clamp01((T - 2.0) / 0.8));
    } else {
      tmpA.set(0, TUNNEL.y, TUNNEL.z - 0.8);
      camera.position.lerp(tmpA, Math.min(1, dt * 2.6));
      look.set(0, TUNNEL.y, LODGE_Z - 3);
    }
    camera.lookAt(look);
    setUnderwater(camera.position.y < waveAt(camera.position.x, camera.position.z, t) - 0.05);

    if (T > 3.0 && !dive.portal) {
      dive.portal = true;
      $('portal').classList.add('is-on');
      requestAnimationFrame(() => ($('portalFill').style.width = '100%'));
    }
    if (T > DIVE_LEN) goInside();
  }

  // rings
  for (const r of rings) {
    if (r.life <= 0) continue;
    r.life -= dt * (r.big ? 0.8 : 1.3);
    const s = (r.big ? 4 : 1.5) * (1.2 - r.life) + 0.5;
    r.m.scale.set(s, 1, s);
    r.m.position.y = waveAt(r.m.position.x, r.m.position.z, t) + 0.06;
    r.m.material.opacity = Math.max(0, r.life) * 0.7;
    if (r.life <= 0) r.m.visible = false;
  }
  // bubbles rise and pop at the surface
  for (const o of bubbles) {
    if (!o.b.visible) continue;
    o.b.position.y += o.v * dt;
    o.b.position.x += Math.sin(t * 5 + o.v * 10) * dt * 0.3;
    if (o.b.position.y > 0) o.b.visible = false;
  }
}

function frame() {
  // catch up in small steps if frames drop, so the animation keeps its pace
  const raw = Math.min(clock.getDelta(), 0.25);
  const n = Math.max(1, Math.ceil(raw / 0.034));
  const t = clock.elapsedTime;
  for (let i = 0; i < n; i++) update(raw / n, t - raw + (raw * (i + 1)) / n);
  animateWater(t);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------
// Boot
// ---------------------------------------------------------
(async function boot() {
  update(0, 0);
  renderer.render(scene, camera); // compile shaders up front
  requestAnimationFrame(frame);
  const msgs = ['Gathering twigs…', 'Chewing logs…', 'Filling the pond…', 'Almost there… 99%'];
  const fill = $('loaderFill'), msg = $('loaderMsg');
  let seen = false;
  try { seen = !!sessionStorage.getItem('pond-loaded'); } catch (_) {}
  const steps = reduceMotion || seen ? 0 : msgs.length;
  for (let i = 0; i < steps; i++) {
    msg.textContent = msgs[i];
    fill.style.width = `${[28, 55, 82, 99][i]}%`;
    await new Promise((r) => setTimeout(r, i === steps - 1 ? 450 : 280));
  }
  try { sessionStorage.setItem('pond-loaded', '1'); } catch (_) {}
  fill.style.width = '100%';
  $('loader').classList.add('is-done');
  setTimeout(() => $('loader')?.remove(), 500);
})();
