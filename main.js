import * as THREE from 'three';

/* ============================================================
   Harvard Simulator
   Units are metres. +x = east, -z = north.
   Harvard Yard is centred on the origin.
   ============================================================ */

const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
let seed = 1636;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rr = (a, b) => a + rnd() * (b - a);

/* ---------------- renderer / scene ---------------- */
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
$('#app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9cbe8);
scene.fog = new THREE.Fog(0xc6dbec, 180, 820);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 2500);

scene.add(new THREE.HemisphereLight(0xe4f0ff, 0x56663a, 1.0));
const sun = new THREE.DirectionalLight(0xfff0d2, 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 500 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);
const SUN_OFF = new THREE.Vector3(130, 210, 90);

/* ---------------- textures & materials ---------------- */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
function speckle(g, w, h, a, n = w * h / 5) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = Math.random() < .5 ? `rgba(0,0,0,${Math.random() * a})` : `rgba(255,255,255,${Math.random() * a * .6})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}
const FACADES = {
  brick:     { wall: '#8f3c2b', mortar: '#73301f', trim: '#f1ede3', glass: '#28313c', bricks: true },
  darkbrick: { wall: '#6f2e24', mortar: '#5a241c', trim: '#ece6d8', glass: '#28313c', bricks: true },
  granite:   { wall: '#d6d3c8', trim: '#f4f2ea', glass: '#28313c', blocks: true },
  limestone: { wall: '#ddd2b8', trim: '#f2ead6', glass: '#28313c', blocks: true },
  stucco:    { wall: '#e9dfc6', trim: '#ffffff', glass: '#2a3742' },
  modern:    { wall: '#b8b7b0', trim: '#8d8c86', glass: '#3a4b5a', modern: true },
  concrete:  { wall: '#c9c6bd', trim: '#aaa79f', glass: '#33414f', modern: true },
  tan:       { wall: '#c9a77c', trim: '#f4efe6', glass: '#28313c', shop: '#2f5d50' },
  cream:     { wall: '#e8dcc0', trim: '#ffffff', glass: '#28313c', shop: '#7a1222' },
  slate:     { wall: '#7d8790', trim: '#eef0f2', glass: '#28313c', shop: '#d29a2a' },
  shopbrick: { wall: '#9a4732', mortar: '#7c3423', trim: '#f1ede3', glass: '#28313c', bricks: true, shop: '#1d3b5c' },
};
const facadeCache = {};
function facade(style) {
  if (facadeCache[style]) return facadeCache[style];
  const S = FACADES[style];
  const t = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = S.wall; g.fillRect(0, 0, w, h);
    if (S.bricks) {
      g.fillStyle = S.mortar;
      for (let y = 0; y < h; y += 5) { g.fillRect(0, y, w, 1); const off = (y / 5) % 2 ? 0 : 6; for (let x = off; x < w; x += 12) g.fillRect(x, y, 1, 5); }
    }
    if (S.blocks) { g.fillStyle = 'rgba(0,0,0,.08)'; for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 1); for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 1, h); }
    speckle(g, w, h, .1);
    if (S.modern) {
      g.fillStyle = S.glass; g.fillRect(0, 44, w, 46);
      g.fillStyle = S.trim; for (let x = 0; x < w; x += 32) g.fillRect(x, 44, 5, 46);
      g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(8, 48, 18, 20);
    } else {
      g.fillStyle = S.trim; g.fillRect(40, 26, 48, 78);
      g.fillStyle = S.glass; g.fillRect(46, 32, 36, 66);
      g.fillStyle = S.trim; g.fillRect(62, 32, 4, 66); g.fillRect(46, 62, 36, 4);
      g.fillStyle = 'rgba(255,255,255,.16)'; g.fillRect(48, 34, 12, 26);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(38, 104, 52, 4);
    }
  });
  return (facadeCache[style] = t);
}
function shopFront(style) {
  const key = style + '_shop';
  if (facadeCache[key]) return facadeCache[key];
  const S = FACADES[style];
  const t = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = S.shop; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e9e2d0'; g.fillRect(6, 14, w - 12, 10);
    g.fillStyle = '#9fc2d6'; g.fillRect(10, 34, w - 20, 70);
    g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(14, 38, 30, 40);
    g.fillStyle = S.shop; g.fillRect(58, 34, 12, 94);
  });
  return (facadeCache[key] = t);
}

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, ...o });
const MAT = {
  roof: M(0x4b5058), roofRed: M(0xa24a30), roofMem: M(0x6e4b4a), roofGreen: M(0x5f7d6e),
  white: M(0xf6f4ee, { roughness: .6 }), stone: M(0xcfcabd), granite: M(0xbab6ab), trim: M(0xeeeae0),
  gold: M(0xd8ad44, { metalness: .85, roughness: .28 }), bronze: M(0x4a3b2a, { metalness: .6, roughness: .45 }),
  iron: M(0x1e1e1e, { roughness: .5, metalness: .4 }), wood: M(0x7b5434), darkwood: M(0x4d3322),
  asphalt: M(0x46484b, { roughness: .95 }), sidewalk: M(0xb9b3a6), path: M(0xc9b89a, { roughness: 1 }),
  brickPath: M(0x9a5a45, { roughness: 1 }), plaza: M(0xb7b2a9), blue: M(0x6fb1c8, { roughness: .5 }),
  dunsterRed: M(0xb43a2c, { roughness: .5 }), navy: M(0x2b4a6b, { roughness: .5 }), copper: M(0x5e9e8a, { roughness: .6 }),
  rock: M(0x8a8478, { roughness: 1 }), wall: M(0x8c3b2b), field: M(0x4f8a3c),
};

/* ---------------- world bookkeeping ---------------- */
const colliders = [];        // {minX,maxX,minZ,maxZ,top,bottom}
const mapRects = [];         // for the minimap
const mapLines = [];         // roads/paths for the minimap
const walkSegs = [];         // NPC walking routes
function addCollider(x, z, w, d, top = 999, bottom = -100) {
  colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, top, bottom });
}
function box(w, h, d, mat, x, y, z, parent = scene, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  if (shadow) { m.castShadow = true; m.receiveShadow = true; }
  parent.add(m); return m;
}
function cyl(rt, rb, h, mat, x, y, z, seg = 16, parent = scene) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
function facadeMats(style, w, d, h, floor = 4, shop = false) {
  const base = facade(style);
  const mk = len => {
    const t = base.clone(); t.needsUpdate = true;
    t.repeat.set(Math.max(1, Math.round(len / 4)), Math.max(1, Math.round(h / floor)));
    return new THREE.MeshStandardMaterial({ map: t, roughness: .9 });
  };
  const mx = mk(d), mz = mk(w), top = M(0x6a6a6a);
  return [mx, mx, top, top, mz, mz];
}
function gableRoof(w, d, rh, mat, alongZ) {
  const span = alongZ ? w : d, len = alongZ ? d : w;
  const s = new THREE.Shape();
  s.moveTo(-span / 2 - .5, 0); s.lineTo(span / 2 + .5, 0); s.lineTo(0, rh); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: len + .8, bevelEnabled: false });
  g.translate(0, 0, -(len + .8) / 2);
  if (!alongZ) g.rotateY(Math.PI / 2);
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
}
function hipRoof(w, d, rh, mat) {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
  g.rotateY(Math.PI / 4); g.translate(0, .5, 0); g.scale(w + .8, rh, d + .8);
  const m = new THREE.Mesh(g, mat); m.castShadow = true; return m;
}
function cupola(parent, x, y, z, s = 1, domeMat = MAT.white) {
  box(2.6 * s, 2.2 * s, 2.6 * s, MAT.white, x, y + 1.1 * s, z, parent);
  cyl(1 * s, 1.2 * s, 2.4 * s, MAT.white, x, y + 3.4 * s, z, 8, parent);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.15 * s, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
  dome.position.set(x, y + 4.6 * s, z); dome.castShadow = true; parent.add(dome);
  cyl(.06 * s, .06 * s, 2 * s, MAT.gold, x, y + 6.4 * s, z, 6, parent);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.22 * s, 8, 6), MAT.gold);
  ball.position.set(x, y + 6 * s, z); parent.add(ball);
}

function building(o) {
  const { x, z, w, d, h, style = 'brick', roof = 'gable', mapColor = '#9c4a3a' } = o;
  const rh = o.rh ?? Math.min(w, d) * .38;
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMats(style, w, d, h, o.floor));
  body.position.y = h / 2; body.castShadow = body.receiveShadow = true; g.add(body);
  box(w + .3, .7, d + .3, MAT.stone, 0, .35, 0, g);
  box(w + .5, .45, d + .5, MAT.trim, 0, h, 0, g);
  const rmat = o.roofMat || MAT.roof;
  if (roof === 'gable') { const r = gableRoof(w, d, rh, rmat, o.ridge ? o.ridge === 'z' : d >= w); r.position.y = h + .2; g.add(r); }
  else if (roof === 'hip') { const r = hipRoof(w, d, rh, rmat); r.position.y = h + .2; g.add(r); }
  else { box(w + .2, 1, d + .2, MAT.trim, 0, h + .5, 0, g); }
  if (o.cupola) cupola(g, 0, h + (roof === 'flat' ? 1 : rh * .72), 0, o.cupolaScale || 1, o.cupolaMat);
  if (o.chimneys) for (const s of [-1, 1]) box(1.4, 3, 1.4, M(0x7c3426), (d >= w ? 0 : s * (w / 2 - 1.5)), h + rh * .6, (d >= w ? s * (d / 2 - 1.5) : 0), g);
  if (o.shop) {
    const t = shopFront(style).clone(); t.needsUpdate = true; t.repeat.set(Math.max(1, Math.round((o.shopAlongZ ? d : w) / 6)), 1);
    const sm = new THREE.MeshStandardMaterial({ map: t, roughness: .7 });
    const sw = o.shopAlongZ ? .2 : w + .02, sd = o.shopAlongZ ? d + .02 : .2;
    const f = new THREE.Mesh(new THREE.BoxGeometry(sw, 4.2, sd), sm);
    f.position.set(o.shopAlongZ ? o.shop * (w / 2 + .1) : 0, 2.1, o.shopAlongZ ? 0 : o.shop * (d / 2 + .1)); g.add(f);
  }
  if (!o.noCollide) addCollider(x, z, w, d);
  mapRects.push({ x, z, w, d, color: mapColor });
  return g;
}

/* ---------------- ground, roads, paths ---------------- */
const grassTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#6f9a4a'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    const v = Math.random();
    g.fillStyle = v < .5 ? `rgba(40,70,20,${Math.random() * .25})` : `rgba(180,210,110,${Math.random() * .18})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 3);
  }
});
grassTex.repeat.set(220, 220);
const grassMat = new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 });
function groundPlane(x, z, w, d, mat, y = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.receiveShadow = true; scene.add(m); return m;
}
const RIVER_N = 440, RIVER_S = 570, WATER_Y = -.45;
groundPlane(0, (-1400 + RIVER_N) / 2, 3000, RIVER_N + 1400, grassMat);
groundPlane(0, (RIVER_S + 1800) / 2, 3000, 1800 - RIVER_S, grassMat);
groundPlane(0, (RIVER_N + RIVER_S) / 2, 3000, RIVER_S - RIVER_N + 4, M(0x3d4a3a), -2.6);
const waterMat = new THREE.MeshStandardMaterial({ color: 0x3f6f8c, roughness: .18, metalness: .35, transparent: true, opacity: .9 });
const water = groundPlane(0, (RIVER_N + RIVER_S) / 2, 3000, RIVER_S - RIVER_N, waterMat, WATER_Y);
for (const bz of [RIVER_N, RIVER_S]) box(3000, 2.8, 1.2, MAT.granite, 0, -1.25, bz + (bz === RIVER_N ? .6 : -.6), scene, false);
mapRects.push({ x: 0, z: (RIVER_N + RIVER_S) / 2, w: 3000, d: RIVER_S - RIVER_N, color: '#3f6f8c', under: true });

function strip(x1, z1, x2, z2, width, mat, y = .03, mapColor = '#cbbd9f', walk = false) {
  const dx = x2 - x1, dz = z2 - z1, len = Math.hypot(dx, dz);
  const m = new THREE.Mesh(new THREE.BoxGeometry(width, .06, len + width * .5), mat);
  m.position.set((x1 + x2) / 2, y, (z1 + z2) / 2);
  m.rotation.y = Math.atan2(dx, dz);
  m.receiveShadow = true; scene.add(m);
  mapLines.push({ x1, z1, x2, z2, width, color: mapColor });
  if (walk) walkSegs.push([x1, z1, x2, z2]);
  return m;
}
const road = (x1, z1, x2, z2, w = 16) => {
  strip(x1, z1, x2, z2, w + 7, MAT.sidewalk, .02, '#bdb6a8');
  strip(x1, z1, x2, z2, w, MAT.asphalt, .045, '#55575a');
};
const path = (x1, z1, x2, z2, w = 4, walk = true) => strip(x1, z1, x2, z2, w, MAT.path, .035, '#d8c9a8', walk);

// Streets (Mass Ave wraps the Yard's west and south sides)
road(-172, -260, -172, 143);                 // Mass Ave / Peabody St (N–S)
road(-180, 135, 300, 135);                   // Mass Ave (E–W)
road(-180, -135, 300, -135, 14);             // Cambridge St / Broadway
road(179, -260, 179, 135, 14);               // Quincy St
road(-10, 135, -10, 434, 14);                // JFK St to the river
road(-600, 426, 600, 426, 14);               // Memorial Drive
road(60, 135, 60, 426, 10);                  // Plympton / Bow St
road(-600, 584, 600, 584, 14);               // Soldiers Field Rd
road(-10, 584, -10, 900, 14);                // N. Harvard St (Allston)
road(-260, 200, 300, 200, 10);               // Mt Auburn St

// Yard paths
path(-150, 0, -42, 0, 6);
path(-13, 0, 132, 0, 5);
path(-57, -120, -57, 120, 4);
path(75, -42, 75, 38, 5);
path(-13, -8, 64, -44, 3.5); path(-13, 8, 60, 38, 3.5);
path(86, -44, 165, -50, 3.5); path(90, 38, 165, 47, 3.5);
path(-100, -120, -100, -8, 3); path(-145, -112, -57, -60, 3); path(-145, 112, -57, 60, 3);
path(-35, 0, -35, -96, 3); path(-35, 0, -35, 92, 3);
path(105, -120, 105, -60, 3); path(127, 25, 127, 120, 3);
// North yard & plazas
groundPlane(-30, -185, 190, 70, MAT.plaza, .03);
mapRects.push({ x: -30, z: -185, w: 190, d: 70, color: '#bdb8ae', under: true });
path(-57, -120, -57, -165, 5); path(-57, -165, 20, -170, 4); path(105, -120, 105, -180, 4);
// Harvard Square plaza
groundPlane(-205, 160, 60, 46, MAT.brickPath, .03);
mapRects.push({ x: -205, z: 160, w: 60, d: 46, color: '#a8705c', under: true });
// River-house paths
path(-10, 200, 35, 290, 3); path(60, 290, 105, 290, 3); path(-60, 330, -10, 330, 3);
path(-150, 434, 300, 434, 4); path(-150, 576, 300, 576, 4);

/* ---------------- Harvard Yard walls & gates ---------------- */
const YARD = { minX: -150, maxX: 165, minZ: -120, maxZ: 120 };
function wallRun(x1, z1, x2, z2, gaps) {
  // axis-aligned brick-and-iron fence with gaps [a,b] along its length
  const horiz = z1 === z2, a0 = horiz ? x1 : z1, a1 = horiz ? x2 : z2;
  let cur = a0;
  const segs = [];
  for (const [g0, g1] of [...gaps, [a1, a1]]) { if (g0 > cur) segs.push([cur, g0]); cur = g1; }
  for (const [s0, s1] of segs) {
    const len = s1 - s0, mid = (s0 + s1) / 2;
    const [x, z, w, d] = horiz ? [mid, z1, len, .8] : [x1, mid, .8, len];
    box(w, 1.1, d, MAT.wall, x, .55, z);
    // iron railing
    box(horiz ? len : .12, .08, horiz ? .12 : len, MAT.iron, x, 2.2, z, scene, false);
    const n = Math.floor(len / .6);
    const pickets = new THREE.InstancedMesh(new THREE.BoxGeometry(.05, 1.1, .05), MAT.iron, n);
    const mtx = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const t = s0 + (i + .5) * (len / n);
      mtx.makeTranslation(horiz ? t : x1, 1.65, horiz ? z1 : t); pickets.setMatrixAt(i, mtx);
    }
    scene.add(pickets);
    for (let t = s0; t <= s1 + .01; t += Math.max(len / Math.ceil(len / 14), 1)) box(1.1, 2.6, 1.1, MAT.wall, horiz ? t : x1, 1.3, horiz ? z1 : t);
    addCollider(x, z, w, d, 2.3);
  }
  for (const [g0, g1] of gaps) for (const t of [g0, g1]) {
    const gx = horiz ? t : x1, gz = horiz ? z1 : t;
    box(1.6, 4.2, 1.6, MAT.wall, gx, 2.1, gz); box(1.9, .4, 1.9, MAT.stone, gx, 4.3, gz);
    addCollider(gx, gz, 1.6, 1.6);
  }
  mapLines.push({ x1, z1, x2, z2, width: 1.5, color: '#7a2f22' });
}
wallRun(YARD.minX, YARD.minZ, YARD.maxX, YARD.minZ, [[-65, -50], [-104, -96], [100, 110]]);
wallRun(YARD.minX, YARD.maxZ, YARD.maxX, YARD.maxZ, [[-65, -50], [122, 132]]);
wallRun(YARD.minX, YARD.minZ, YARD.minX, YARD.maxZ, [[-8, 8], [-110, -104], [104, 110]]);
wallRun(YARD.maxX, YARD.minZ, YARD.maxX, YARD.maxZ, [[-54, -42], [40, 54]]);
// Johnston Gate arch
{
  const gx = YARD.minX;
  for (const s of [-1, 1]) { box(2.6, 7, 2.6, MAT.wall, gx, 3.5, s * 9); box(3, .6, 3, MAT.stone, gx, 7.3, s * 9); addCollider(gx, s * 9, 2.6, 2.6); }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(8, .25, 6, 24, Math.PI), MAT.iron);
  arch.rotation.y = Math.PI / 2; arch.position.set(gx, 5.4, 0); scene.add(arch);
  box(.2, .2, 16, MAT.iron, gx, 5.4, 0);
}

/* ---------------- Old Yard ---------------- */
building({ x: -125, z: -35, w: 30, d: 14, h: 13, roof: 'gable', chimneys: true });                 // Massachusetts Hall
building({ x: -125, z: 35, w: 32, d: 16, h: 14, roof: 'gable', cupola: true });                    // Harvard Hall
building({ x: -120, z: -100, w: 30, d: 12, h: 13, roof: 'gable', chimneys: true });                // Hollis
building({ x: -80, z: -100, w: 30, d: 12, h: 13, roof: 'gable', chimneys: true });                 // Stoughton
building({ x: -25, z: -105, w: 40, d: 12, h: 13, roof: 'gable', chimneys: true });                 // Holworthy
building({ x: -130, z: 100, w: 24, d: 12, h: 15, style: 'darkbrick', roof: 'gable' });              // Weld Hall
building({ x: -90, z: 100, w: 36, d: 12, h: 14, roof: 'gable', chimneys: true });                  // Grays
building({ x: -30, z: 100, w: 36, d: 14, h: 15, style: 'darkbrick', roof: 'gable' });              // Matthews
building({ x: -20, z: 0, w: 14, d: 46, h: 15, style: 'granite', roof: 'hip', rh: 4, mapColor: '#cfcabd', cupola: false }); // University Hall
building({ x: 20, z: -75, w: 14, d: 50, h: 14, roof: 'gable' });                                   // Thayer
building({ x: 20, z: 100, w: 14, d: 30, h: 13, style: 'granite', roof: 'hip', rh: 3, mapColor: '#cfcabd' }); // Boylston

/* ---------------- John Harvard statue ---------------- */
const statue = new THREE.Group(); statue.position.set(-38, 0, 0); statue.rotation.y = -Math.PI / 2; scene.add(statue);
box(2.6, 2.4, 3.4, MAT.granite, 0, 1.2, 0, statue); box(3, .3, 3.8, MAT.granite, 0, 2.55, 0, statue);
box(1.6, .5, 1.4, MAT.bronze, 0, 3.1, -.1, statue);                // chair seat
box(1.6, 1.8, .25, MAT.bronze, 0, 3.9, -.8, statue);               // chair back
box(1.1, 1.3, .9, MAT.bronze, 0, 3.9, -.2, statue);                // torso
const head = new THREE.Mesh(new THREE.SphereGeometry(.36, 12, 10), MAT.bronze); head.position.set(0, 4.85, -.15); statue.add(head);
box(.9, .3, .9, MAT.bronze, 0, 5.15, -.15, statue);
box(.9, .4, .9, MAT.bronze, 0, 3.4, .45, statue);                  // lap
box(.3, .9, .35, MAT.bronze, .25, 2.95, .85, statue);              // right shin
box(.3, .9, .35, MAT.bronze, -.25, 2.95, .85, statue);
box(.32, .2, .6, MAT.bronze, .25, 2.6, 1.05, statue);
const goldFoot = box(.34, .22, .66, MAT.gold, -.25, 2.62, 1.12, statue);  // the rubbed left foot
box(.5, .1, .7, M(0xe8e2d0), .35, 3.65, .55, statue);              // book
addCollider(-38, 0, 3.6, 2.8);

/* ---------------- Tercentenary Theatre ---------------- */
// Widener Library (faces north)
{
  building({ x: 75, z: 75, w: 70, d: 45, h: 20, roof: 'flat', mapColor: '#9c4a3a', floor: 5 });
  const front = 52.5, top = 2.4;
  for (let i = 0; i < 8; i++) {
    const z0 = 38 + i, sh = (i + 1) * .3;
    box(52, sh, 1, MAT.stone, 75, sh / 2, z0 + .5);
    addCollider(75, z0 + .5, 52, 1, sh);
  }
  box(52, top, front - 46, MAT.stone, 75, top / 2, (46 + front) / 2); addCollider(75, (46 + front) / 2, 52, front - 46, top);
  for (let i = 0; i < 12; i++) {
    const cx = 52 + i * (46 / 11);
    cyl(.75, .85, 14, MAT.limestone ?? MAT.stone, cx, top + 7, 49.5, 14);
    box(1.9, .5, 1.9, MAT.stone, cx, top + .25, 49.5);
    box(1.9, .5, 1.9, MAT.stone, cx, top + 13.9, 49.5);
    addCollider(cx, 49.5, 1.6, 1.6);
  }
  box(52, 2.4, 7, MAT.stone, 75, top + 15.3, 49.5);
  box(54, .6, 8, MAT.trim, 75, top + 16.8, 49.5);
  // dark doors
  box(6, 7, .3, MAT.darkwood, 75, top + 3.5, front + .05, scene, false);
}
// Memorial Church (faces south toward Widener)
{
  const cx = 75, cz = -80, w = 22, d = 50, h = 14;
  building({ x: cx, z: cz, w, d, h, roof: 'gable', rh: 7, ridge: 'z' });
  const face = cz + d / 2; // -55
  for (let i = 0; i < 5; i++) { const sh = (i + 1) * .3, z0 = face + 7 - i - 1; box(20, sh, 1, MAT.stone, cx, sh / 2, z0 + .5); addCollider(cx, z0 + .5, 20, 1, sh); }
  box(20, 1.5, 2, MAT.stone, cx, .75, face + 1); addCollider(cx, face + 1, 20, 2, 1.5);
  for (let i = 0; i < 6; i++) { const px = cx - 7.5 + i * 3; cyl(.5, .55, 10, MAT.white, px, 6.5, face + 1.2, 12); addCollider(px, face + 1.2, 1, 1); }
  box(19, 1.4, 3, MAT.white, cx, 12.2, face + 1.2);
  const ped = gableRoof(19, 3, 3.5, MAT.white, false); ped.rotation.y = Math.PI / 2; ped.position.set(cx, 12.9, face + 1.2); scene.add(ped);
  // steeple
  const sz = face - 4;
  box(8, 8, 8, MAT.white, cx, h + 4, sz); box(8.6, .6, 8.6, MAT.trim, cx, h + 8.2, sz);
  box(6.4, 6, 6.4, MAT.white, cx, h + 11.2, sz); box(7, .5, 7, MAT.trim, cx, h + 14.4, sz);
  for (const [ux, uz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) { const u = new THREE.Mesh(new THREE.SphereGeometry(.35, 8, 6), MAT.white); u.position.set(cx + ux, h + 15, sz + uz); scene.add(u); }
  cyl(2.4, 2.6, 5, MAT.white, cx, h + 17, sz, 8);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(2.2, 18, 8), MAT.white); spire.position.set(cx, h + 28.5, sz); spire.castShadow = true; scene.add(spire);
  cyl(.06, .06, 3, MAT.gold, cx, h + 38.5, sz, 6);
}
building({ x: 140, z: 0, w: 16, d: 50, h: 16, style: 'darkbrick', roof: 'hip', rh: 7 });           // Sever Hall
{ const arch = new THREE.Mesh(new THREE.TorusGeometry(2.6, .7, 8, 16, Math.PI), MAT.stone); arch.rotation.y = Math.PI / 2; arch.position.set(131.9, 3.6, 0); scene.add(arch); box(.3, 6, 5, MAT.darkwood, 131.8, 3, 0, scene, false); }
// Commencement stage on Widener steps & the Yard's colourful chairs
{
  const chairColors = [0xd8433a, 0xf2b33d, 0x3d7fc4, 0x48a05a, 0xe07b2f, 0x8a5bb5, 0xe85d9b];
  const N = 140;
  const seat = new THREE.InstancedMesh(new THREE.BoxGeometry(.7, .12, .7), M(0xffffff, { roughness: .6 }), N);
  const back = new THREE.InstancedMesh(new THREE.BoxGeometry(.7, .9, .1), M(0xffffff, { roughness: .6 }), N);
  const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(.66, .45, .66), M(0x222222), N);
  const o = new THREE.Object3D(), c = new THREE.Color();
  let n = 0;
  while (n < N) {
    const x = rr(-140, 155), z = rr(-112, 112);
    if (Math.abs(z) < 5 || Math.abs(x + 57) < 4 || Math.abs(x - 75) < 4 || insideCollider(x, z, 2)) continue;
    const cluster = 1 + Math.floor(rnd() * 3), ang = rnd() * Math.PI * 2;
    for (let k = 0; k < cluster && n < N; k++, n++) {
      const a = ang + k * 2.1, px = x + Math.cos(a) * 1.4 * (k > 0), pz = z + Math.sin(a) * 1.4 * (k > 0);
      o.position.set(px, .5, pz); o.rotation.set(0, -a + Math.PI, 0); o.updateMatrix(); seat.setMatrixAt(n, o.matrix);
      o.position.set(px, .26, pz); o.updateMatrix(); legs.setMatrixAt(n, o.matrix);
      o.translateZ(-.33); o.position.y = .95; o.rotation.x = -.2; o.updateMatrix(); back.setMatrixAt(n, o.matrix);
      c.setHex(chairColors[Math.floor(rnd() * chairColors.length)]); seat.setColorAt(n, c); back.setColorAt(n, c);
    }
  }
  for (const m of [seat, back, legs]) { m.castShadow = true; scene.add(m); }
}

/* ---------------- North of the Yard ---------------- */
// Science Center: stepped modern block
building({ x: -40, z: -192, w: 70, d: 26, h: 20, style: 'modern', roof: 'flat', mapColor: '#9a9993' });
building({ x: -40, z: -172, w: 70, d: 14, h: 12, style: 'modern', roof: 'flat', noCollide: true, mapColor: '#9a9993' });
addCollider(-40, -172, 70, 14, 999);
{ const lens = cyl(5, 5, 3, MAT.iron, -40, 21.5, -192, 20); lens.rotation.z = Math.PI / 2; }
// Tanner Fountain: 159 boulders in a ring with mist
const tanner = { x: -105, z: -168 };
{
  const rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(.6, 0), MAT.rock, 159);
  const o = new THREE.Object3D();
  for (let i = 0; i < 159; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 15;
    o.position.set(tanner.x + Math.cos(a) * r, .2, tanner.z + Math.sin(a) * r);
    o.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); const s = rr(.7, 1.4); o.scale.set(s, s * .7, s); o.updateMatrix(); rock.setMatrixAt(i, o.matrix);
  }
  rock.castShadow = rock.receiveShadow = true; scene.add(rock);
  const disc = groundPlane(tanner.x, tanner.z, 1, 1, M(0x7d7a72), .04); disc.geometry = new THREE.CircleGeometry(16.5, 40);
  mapRects.push({ x: tanner.x, z: tanner.z, r: 16.5, color: '#8b8a85', under: true });
}
const mistGeo = new THREE.BufferGeometry();
const MIST_N = 600, mistPos = new Float32Array(MIST_N * 3), mistSeed = new Float32Array(MIST_N);
for (let i = 0; i < MIST_N; i++) { mistSeed[i] = Math.random(); }
mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
const mist = new THREE.Points(mistGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, transparent: true, opacity: .35, depthWrite: false }));
scene.add(mist);
// Memorial Hall (Annenberg + Sanders Theatre) with its tower
{
  building({ x: 60, z: -195, w: 90, d: 28, h: 20, style: 'darkbrick', roof: 'gable', rh: 13, ridge: 'x', roofMat: MAT.roofMem, floor: 5 });
  const tx = 113, tz = -195;
  box(14, 40, 14, facadeMats('darkbrick', 14, 14, 40, 5), tx, 20, tz); addCollider(tx, tz, 14, 14);
  box(15, 1, 15, MAT.stone, tx, 40.5, tz);
  const spire = hipRoof(14, 14, 22, MAT.roofMem); spire.position.set(tx, 41, tz); scene.add(spire);
  for (const [dx, dz] of [[-6.5, -6.5], [6.5, -6.5], [-6.5, 6.5], [6.5, 6.5]]) { const p = new THREE.Mesh(new THREE.ConeGeometry(1, 6, 6), MAT.roofMem); p.position.set(tx + dx, 44, tz + dz); scene.add(p); }
  // clock
  const clock = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24), MAT.white); clock.position.set(tx - 7.05, 33, tz); clock.rotation.y = -Math.PI / 2; scene.add(clock);
  mapRects.push({ x: tx, z: tz, w: 14, d: 14, color: '#6f2e24' });
}
// Quincy St: Carpenter Center & art museums
building({ x: 212, z: -40, w: 30, d: 26, h: 14, style: 'concrete', roof: 'flat', mapColor: '#a9a69e' });
building({ x: 212, z: 40, w: 42, d: 42, h: 17, roof: 'hip', rh: 6, mapColor: '#9c4a3a' });           // Harvard Art Museums
building({ x: 212, z: -110, w: 30, d: 50, h: 15, style: 'limestone', roof: 'hip', rh: 5, mapColor: '#cbbf9f' }); // Barker Center
// Lamont & Houghton just inside/near the Yard's SE
building({ x: 140, z: 95, w: 26, d: 26, h: 14, style: 'brick', roof: 'flat' });                    // Lamont
building({ x: 105, z: 108, w: 18, d: 14, h: 13, style: 'brick', roof: 'hip', rh: 3 });             // Houghton

/* ---------------- Harvard Square ---------------- */
{
  const styles = ['tan', 'cream', 'slate', 'shopbrick', 'brick', 'tan', 'cream'];
  let z = -240;
  while (z < 130) {
    const d = rr(16, 30), h = rr(10, 22), s = styles[Math.floor(rnd() * styles.length)];
    building({ x: -200, z: z + d / 2, w: 24, d: d - 1, h, style: s, roof: 'flat', shop: 1, shopAlongZ: true, mapColor: '#b5917a' });
    z += d;
  }
  let x = -150;
  while (x < 280) {
    const w = rr(18, 34);
    if ((x < -10 + 14 && x + w > -10 - 14) || (x < 60 + 11 && x + w > 60 - 11)) { x += 6; continue; }
    const s = styles[Math.floor(rnd() * styles.length)];
    building({ x: x + w / 2, z: 158, w: w - 1, d: 22, h: rr(10, 20), style: s, roof: 'flat', shop: -1, mapColor: '#b5917a' });
    x += w;
  }
  // The Coop
  building({ x: -205, z: 205, w: 34, d: 24, h: 16, style: 'brick', roof: 'flat', shop: -1, mapColor: '#9c4a3a' });
  // The Kiosk
  const kx = -205, kz = 160;
  box(14, 4, 6, MAT.white, kx, 2, kz); box(16, .6, 8, MAT.copper, kx, 4.3, kz);
  box(13, 2.5, 6.2, M(0x3a5f7a), kx, 1.6, kz, scene, false);
  const sign = canvasTex(256, 40, (g, w, h) => { g.fillStyle = '#7a1222'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 22px Georgia'; g.textAlign = 'center'; g.fillText('HARVARD SQUARE', w / 2, 28); });
  const sm = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.4), new THREE.MeshBasicMaterial({ map: sign }));
  sm.position.set(kx, 3.4, kz - 3.12); sm.rotation.y = Math.PI; scene.add(sm);
  const sm2 = sm.clone(); sm2.position.z = kz + 3.12; sm2.rotation.y = 0; scene.add(sm2);
  addCollider(kx, kz, 14, 6);
  mapRects.push({ x: kx, z: kz, w: 14, d: 6, color: '#ffffff' });
  // T entrance
  box(6, 3, 4, M(0x3a5f7a, { roughness: .3, metalness: .3 }), -186, 1.5, 178); addCollider(-186, 178, 6, 4);
}

/* ---------------- River Houses ---------------- */
function houseQuad(cx, cz, w, d, h, opts = {}) {
  const t = 13;
  building({ x: cx, z: cz - d / 2 + t / 2, w, d: t, h, roof: 'gable', ridge: 'x', chimneys: false });
  const gap = 9, half = (w - gap) / 2;
  for (const s of [-1, 1]) building({ x: cx + s * (gap / 2 + half / 2), z: cz + d / 2 - t / 2, w: half, d: t, h, roof: 'gable', ridge: 'x' });
  for (const s of [-1, 1]) building({ x: cx + s * (w / 2 - t / 2), z: cz, w: t, d: d - 2 * t, h, roof: 'gable', ridge: 'z' });
  groundPlane(cx, cz, w - 2 * t, d - 2 * t, grassMat, .01);
}
function tower(x, z, s, h, top, topMat) {
  box(s, h, s, facadeMats('brick', s, s, h, 4), x, h / 2, z); addCollider(x, z, s, s);
  box(s + .8, .8, s + .8, MAT.trim, x, h + .4, z);
  box(s * .7, 5, s * .7, MAT.white, x, h + 3.3, z);
  if (top === 'dome') {
    cyl(s * .38, s * .4, 3, MAT.white, x, h + 7.3, z, 12);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(s * .42, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), topMat);
    dome.position.set(x, h + 8.8, z); dome.castShadow = true; scene.add(dome);
    const lan = cyl(.8, .9, 2.5, MAT.white, x, h + 8.8 + s * .42 + 1, z, 8);
    const c = new THREE.Mesh(new THREE.ConeGeometry(1, 2.2, 8), topMat); c.position.set(x, h + 8.8 + s * .42 + 3.3, z); scene.add(c);
    cyl(.07, .07, 2, MAT.gold, x, h + 8.8 + s * .42 + 5, z, 6);
  } else {
    cyl(s * .32, s * .34, 4, MAT.white, x, h + 7.8, z, 8);
    const sp = new THREE.Mesh(new THREE.ConeGeometry(s * .34, 10, 8), topMat); sp.position.set(x, h + 14.8, z); sp.castShadow = true; scene.add(sp);
  }
  mapRects.push({ x, z, w: s, d: s, color: '#6f2e24' });
}
houseQuad(80, 290, 70, 66, 15); tower(80, 257, 9, 30, 'dome', MAT.blue);         // Lowell
houseQuad(-95, 340, 66, 60, 15); tower(-95, 310, 8, 27, 'spire', MAT.navy);      // Eliot
houseQuad(215, 340, 66, 60, 15); tower(215, 370, 9, 28, 'dome', MAT.dunsterRed); // Dunster
houseQuad(-95, 245, 54, 50, 14);                                                  // Kirkland
houseQuad(215, 250, 60, 50, 14);                                                  // Leverett
building({ x: 120, z: 228, w: 40, d: 30, h: 15, roof: 'hip', rh: 5, cupola: true, cupolaMat: MAT.gold }); // Adams
building({ x: -170, z: 300, w: 40, d: 60, h: 14, roof: 'gable', ridge: 'z' });   // Winthrop

/* ---------------- The Charles ---------------- */
function bridgeY(z) { return z < 434 || z > 576 ? 0 : Math.max(0, 3.8 * Math.sin(Math.PI * (z - 434) / 142)); }
const BRIDGES = [{ x: -10, w: 20, name: 'Anderson Memorial Bridge', mat: M(0x8f4a35) }, { x: 120, w: 6, name: 'Weeks Footbridge', mat: M(0x9a5440) }];
for (const b of BRIDGES) {
  const segs = 36;
  for (let i = 0; i < segs; i++) {
    const z0 = 434 + i * 142 / segs, z1 = z0 + 142 / segs, y0 = bridgeY(z0), y1 = bridgeY(z1);
    const len = Math.hypot(z1 - z0, y1 - y0);
    const m = box(b.w, .6, len + .1, MAT.sidewalk, b.x, (y0 + y1) / 2 - .3, (z0 + z1) / 2);
    m.rotation.x = -Math.atan2(y1 - y0, z1 - z0);
    for (const s of [-1, 1]) { const r = box(.5, 1.2, len + .1, b.mat, b.x + s * (b.w / 2 - .25), (y0 + y1) / 2 + .6, (z0 + z1) / 2); r.rotation.x = m.rotation.x; }
  }
  // fascia & arches
  for (let k = 0; k < 4; k++) {
    const pz = 434 + 142 * (k + .5) / 4;
    for (const s of [-1, 1]) {
      const arch = new THREE.Mesh(new THREE.TorusGeometry(13, 1, 6, 20, Math.PI), b.mat);
      arch.rotation.y = Math.PI / 2; arch.position.set(b.x + s * (b.w / 2 - .3), bridgeY(pz) - 15, pz); scene.add(arch);
    }
    if (k > 0) { const pzz = 434 + 142 * k / 4; box(b.w, 6, 3, b.mat, b.x, bridgeY(pzz) - 3.4, pzz); addCollider(b.x, pzz, b.w, 3, bridgeY(pzz) - .7); }
  }
  for (const s of [-1, 1]) addCollider(b.x + s * (b.w / 2 - .25), 505, .5, 142, 999, .4);
  mapLines.push({ x1: b.x, z1: 430, x2: b.x, z2: 580, width: b.w, color: '#a88f80' });
}
// Weld Boathouse (north bank) and Newell (south bank)
building({ x: -70, z: 446, w: 30, d: 16, h: 9, style: 'stucco', roof: 'hip', rh: 5, roofMat: MAT.roofRed, mapColor: '#e0d4b5', cupola: true, cupolaScale: .7 });
for (let i = 0; i < 3; i++) { box(6, .3, 18, MAT.wood, -82 + i * 12, .15, 463); addCollider(-82 + i * 12, 463, 6, 18, .3); }
box(36, .3, 5, MAT.wood, -70, .15, 455.5); addCollider(-70, 455.5, 36, 5, .3);
building({ x: 60, z: 562, w: 30, d: 16, h: 10, style: 'brick', roof: 'gable', ridge: 'x', roofMat: MAT.roofRed });
// Rowing shells
const shells = [];
for (let i = 0; i < 5; i++) {
  const g = new THREE.Group();
  box(.6, .3, 17, MAT.white, 0, 0, 0, g, false);
  const rowers = [];
  for (let r = 0; r < 8; r++) {
    const rw = box(.45, .8, .35, M(r % 2 ? 0xa51c30 : 0xf2f2f2), 0, .5, -6 + r * 1.6, g, false);
    const oar = box(5.5, .06, .1, M(0xe9e3d3), 0, .5, -6 + r * 1.6, g, false);
    rowers.push({ rw, oar, side: r % 2 ? 1 : -1 });
  }
  g.rotation.y = Math.PI / 2;
  g.position.set(rr(-600, 600), WATER_Y + .15, rr(460, 550));
  scene.add(g); shells.push({ g, rowers, speed: rr(4, 6.5) * (i % 2 ? 1 : -1) });
}

/* ---------------- Allston ---------------- */
{
  // Harvard Stadium (1903 horseshoe)
  const sx = 170, sz = 760, R = 70;
  groundPlane(sx, sz, 50, 110, MAT.field, .03);
  for (let i = 0; i <= 20; i++) {
    const a = Math.PI * i / 20, x = sx + Math.cos(a) * 38, z = sz - 40 - Math.sin(a) * 38;
    const s = box(9, 14, 9, MAT.concrete ?? M(0xc9c6bd), x, 7, z); s.rotation.y = -a;
    addCollider(x, z, 8, 8);
  }
  for (const side of [-1, 1]) { building({ x: sx + side * 38, z: sz + 25, w: 9, d: 130, h: 14, style: 'concrete', roof: 'flat', mapColor: '#c9c6bd' }); }
  mapRects.push({ x: sx, z: sz - 40, r: 42, color: '#c9c6bd', under: true });
  // HBS Baker Library with its bell tower
  building({ x: -80, z: 700, w: 60, d: 30, h: 16, roof: 'gable', ridge: 'x' });
  const bt = new THREE.Group(); scene.add(bt);
  box(7, 6, 7, MAT.white, -80, 26, 700); cupola(bt, -80, 29, 700, 1.4);
  building({ x: -150, z: 650, w: 30, d: 40, h: 13, roof: 'gable' });
  building({ x: -150, z: 760, w: 30, d: 40, h: 13, roof: 'gable' });
  building({ x: -10 - 40, z: 800, w: 40, d: 30, h: 14, roof: 'hip', rh: 5 });
}

/* ---------------- trees, lamps ---------------- */
function insideCollider(x, z, pad = 0) {
  for (const c of colliders) if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) return true;
  return false;
}
function nearLine(x, z, pad) {
  for (const l of mapLines) {
    const dx = l.x2 - l.x1, dz = l.z2 - l.z1, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - l.x1) * dx + (z - l.z1) * dz) / L2));
    if (Math.hypot(x - (l.x1 + t * dx), z - (l.z1 + t * dz)) < l.width / 2 + pad) return true;
  }
  return false;
}
{
  const zones = [
    [-148, 163, -118, 118, 180], [-300, 300, -260, -150, 50], [160, 300, -130, 130, 30],
    [-300, 320, 165, 420, 140], [-600, 600, 412, 438, 80], [-600, 600, 572, 600, 70], [-300, 320, 600, 900, 90],
    [-320, -230, -260, 420, 40],
  ];
  const pts = [];
  for (const [x0, x1, z0, z1, n] of zones) {
    let tries = 0, k = 0;
    while (k < n && tries++ < n * 40) {
      const x = rr(x0, x1), z = rr(z0, z1);
      if (insideCollider(x, z, 3) || nearLine(x, z, 2.5)) continue;
      if (Math.hypot(x - tanner.x, z - tanner.z) < 20) continue;
      if (z > RIVER_N - 2 && z < RIVER_S + 2) continue;
      pts.push([x, z]); k++;
    }
  }
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.25, .4, 1, 6), M(0x5a4030), pts.length);
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), M(0xffffff, { roughness: .9, flatShading: true }), pts.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  pts.forEach(([x, z], i) => {
    const h = rr(5, 10), r = rr(3.2, 5.5);
    o.position.set(x, h / 2, z); o.rotation.set(0, 0, 0); o.scale.set(1, h, 1); o.updateMatrix(); trunk.setMatrixAt(i, o.matrix);
    o.position.set(x, h + r * .55, z); o.rotation.set(0, rnd() * 6, 0); o.scale.set(r, r * rr(.8, 1.05), r); o.updateMatrix(); crown.setMatrixAt(i, o.matrix);
    c.setHSL(rr(.22, .3), rr(.35, .55), rr(.26, .38)); crown.setColorAt(i, c);
    colliders.push({ minX: x - .45, maxX: x + .45, minZ: z - .45, maxZ: z + .45, top: 999, bottom: -100, tree: true });
  });
  trunk.castShadow = crown.castShadow = true; crown.receiveShadow = true;
  scene.add(trunk, crown);
  // lamp posts along main paths
  const lampN = 70, post = new THREE.InstancedMesh(new THREE.CylinderGeometry(.08, .12, 4, 6), MAT.iron, lampN);
  const globe = new THREE.InstancedMesh(new THREE.SphereGeometry(.28, 8, 6), M(0xfff6dd, { emissive: 0xfff0c0, emissiveIntensity: .4 }), lampN);
  let n = 0;
  for (const [x1, z1, x2, z2] of walkSegs) {
    const len = Math.hypot(x2 - x1, z2 - z1);
    for (let t = 12; t < len - 6 && n < lampN; t += 24) {
      const x = x1 + (x2 - x1) * t / len + (z2 - z1) / len * 3, z = z1 + (z2 - z1) * t / len - (x2 - x1) / len * 3;
      if (insideCollider(x, z, 1)) continue;
      o.position.set(x, 2, z); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); post.setMatrixAt(n, o.matrix);
      o.position.y = 4.1; o.updateMatrix(); globe.setMatrixAt(n, o.matrix); n++;
    }
  }
  post.count = globe.count = n; scene.add(post, globe);
}

/* ---------------- landmarks ---------------- */
const LANDMARKS = [
  { name: 'Johnston Gate', x: -152, z: 0, r: 14, info: 'The Yard\'s main gate, built in 1889. Tradition says undergrads walk out through it only once, at Commencement.' },
  { name: 'Massachusetts Hall', x: -125, z: -25, r: 16, info: 'Built in 1720, it\'s Harvard\'s oldest surviving building. The President\'s office is on the lower floors and first-years live upstairs.' },
  { name: 'Harvard Hall', x: -125, z: 25, r: 16, info: 'Rebuilt after the 1764 fire that destroyed almost all of John Harvard\'s bequeathed library.' },
  { name: 'John Harvard Statue', x: -40, z: 0, r: 10, info: 'Known as the "statue of three lies": it isn\'t John Harvard, he wasn\'t the founder, and the date is wrong. Press E to rub the foot for luck.', ly: 7 },
  { name: 'University Hall', x: -20, z: 0, r: 26, info: 'Charles Bulfinch designed it in 1813, in Chelmsford granite. It divides the Old Yard from Tercentenary Theatre.' },
  { name: 'Widener Library', x: 75, z: 44, r: 22, info: 'Harvard\'s flagship library, holding millions of volumes. Climb the steps; Commencement is held right here.' },
  { name: 'Memorial Church', x: 75, z: -50, r: 18, info: 'Dedicated in 1932 to Harvard\'s World War I dead. Its steeple stands across Tercentenary Theatre from Widener.' },
  { name: 'Sever Hall', x: 128, z: 0, r: 14, info: 'H. H. Richardson, 1880. Whisper into one side of the arched entrance and someone at the other side hears you.' },
  { name: 'Science Center', x: -40, z: -160, r: 22, info: 'Josep Lluís Sert, 1973. People like to say it looks like a Polaroid camera.' },
  { name: 'Tanner Fountain', x: tanner.x, z: tanner.z, r: 20, info: '159 boulders laid in a circle, with a mist that rises from the stones. Stand in the middle.' },
  { name: 'Memorial Hall', x: 60, z: -176, r: 26, info: 'A Civil War memorial that houses Annenberg, the first-year dining hall, and Sanders Theatre.' },
  { name: 'Carpenter Center', x: 194, z: -40, r: 16, info: 'Le Corbusier\'s only building in North America (1963).' },
  { name: 'Harvard Square', x: -205, z: 152, r: 24, info: 'The Kiosk, the Red Line, the Coop, and a lot of chess players.' },
  { name: 'Lowell House', x: 80, z: 250, r: 20, info: 'Known for its blue-domed bell tower, which holds bells brought from a Moscow monastery.' },
  { name: 'Eliot House', x: -95, z: 304, r: 18, info: 'A river House known for its spired tower and for the Eliot Fete.' },
  { name: 'Dunster House', x: 215, z: 378, r: 18, info: 'Its red-domed tower was modelled on Tom Tower at Christ Church, Oxford.' },
  { name: 'Weld Boathouse', x: -70, z: 434, r: 22, info: 'Home of Radcliffe rowing. Every October the Head of the Charles passes by here.' },
  { name: 'Anderson Memorial Bridge', x: -10, z: 505, r: 16, info: 'Connects Cambridge with Allston. Its brick arches sit right next to Weld.' },
  { name: 'Weeks Footbridge', x: 120, z: 505, r: 12, info: 'A pedestrian bridge (1927). Best sunset view on the Charles.' },
  { name: 'Harvard Stadium', x: 170, z: 712, r: 30, info: 'Built in 1903, the first large reinforced-concrete stadium in the US. Home of The Game.' },
  { name: 'Baker Library', x: -80, z: 683, r: 20, info: 'The heart of Harvard Business School, crowned with a bell tower.' },
];

/* ---------------- people ---------------- */
const SKIN = [0xf1c9a5, 0xd8a47f, 0xb07a52, 0x8a5634, 0x5e3a22, 0xf5d7bd];
const HAIR = [0x2b1d14, 0x4a2e1a, 0x7a5532, 0xc9a05a, 0x111111, 0x8a3b1e];
const SWEATERS = { Crimson: 0xa51c30, Navy: 0x24355e, Heather: 0x9a9a9a, Black: 0x1f1f1f, Cream: 0xeee6d3, Forest: 0x2f5d45 };
function hTex(col) {
  return canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#' + col.toString(16).padStart(6, '0'); g.fillRect(0, 0, w, h);
    g.fillStyle = col === 0xeee6d3 ? '#a51c30' : '#f4efe4'; g.font = 'bold 40px Georgia'; g.textAlign = 'center'; g.fillText('H', w / 2, 46);
  });
}
function makePerson(sweater, opts = {}) {
  const g = new THREE.Group();
  const skin = M(opts.skin ?? SKIN[Math.floor(Math.random() * SKIN.length)]);
  const pants = M(opts.pants ?? [0x3b3a36, 0x2c3e5a, 0x6b5d45, 0x222222][Math.floor(Math.random() * 4)]);
  const sw = M(sweater);
  const torsoMats = [sw, sw, sw, sw, opts.logo ? new THREE.MeshStandardMaterial({ map: hTex(sweater), roughness: .9 }) : sw, sw];
  const hips = new THREE.Group(); hips.position.y = .95; g.add(hips);
  const legL = new THREE.Group(), legR = new THREE.Group();
  for (const [L, s] of [[legL, -1], [legR, 1]]) {
    L.position.set(s * .14, 0, 0); hips.add(L);
    box(.22, .88, .24, pants, 0, -.46, 0, L);
    box(.24, .12, .34, M(0x2a2a2a), 0, -.88, .05, L);
  }
  const torso = new THREE.Mesh(new THREE.BoxGeometry(.56, .66, .3), torsoMats); torso.position.y = .34; torso.castShadow = true; hips.add(torso);
  const armL = new THREE.Group(), armR = new THREE.Group();
  for (const [A, s] of [[armL, -1], [armR, 1]]) {
    A.position.set(s * .37, .62, 0); hips.add(A);
    box(.17, .62, .2, sw, 0, -.3, 0, A); box(.15, .14, .17, skin, 0, -.66, 0, A);
  }
  const headG = new THREE.Group(); headG.position.y = .86; hips.add(headG);
  const hd = new THREE.Mesh(new THREE.BoxGeometry(.36, .38, .36), skin); hd.position.y = .14; hd.castShadow = true; headG.add(hd);
  box(.4, .14, .4, M(opts.hair ?? HAIR[Math.floor(Math.random() * HAIR.length)]), 0, .36, -.02, headG);
  box(.06, .06, .02, M(0x111111), -.08, .17, .185, headG, false); box(.06, .06, .02, M(0x111111), .08, .17, .185, headG, false);
  return { g, hips, legL, legR, armL, armR, torso, sweaterMat: sw, torsoMats };
}
function animatePerson(p, phase, amt, seated = false) {
  if (seated) {
    p.legL.rotation.x = -1.2 + Math.sin(phase) * .5; p.legR.rotation.x = -1.2 - Math.sin(phase) * .5;
    p.armL.rotation.x = p.armR.rotation.x = -1.0; p.hips.position.y = .95; p.hips.rotation.x = .25; return;
  }
  p.hips.rotation.x = 0;
  const s = Math.sin(phase) * amt;
  p.legL.rotation.x = s; p.legR.rotation.x = -s; p.armL.rotation.x = -s * .8; p.armR.rotation.x = s * .8;
  p.hips.position.y = .95 + Math.abs(Math.cos(phase)) * .05 * amt;
}

// NPC students walking the paths
const npcs = [];
{
  const yardSegs = walkSegs.filter(([x1, z1, x2, z2]) => Math.hypot(x2 - x1, z2 - z1) > 20);
  for (let i = 0; i < 46; i++) {
    const seg = yardSegs[i % yardSegs.length];
    const colors = Object.values(SWEATERS).concat([0x5b7fa8, 0xc9772b, 0x7a4c8a, 0x3f7f6f]);
    const p = makePerson(colors[Math.floor(Math.random() * colors.length)], { logo: Math.random() < .5 });
    scene.add(p.g);
    npcs.push({ p, seg, t: Math.random(), dir: Math.random() < .5 ? 1 : -1, off: rr(-1.2, 1.2), speed: rr(1.1, 1.7), phase: rnd() * 6 });
  }
}

/* ---------------- player ---------------- */
const settings = store.get('hs_settings', { name: '', sweater: 'Crimson' });
let player = makePerson(SWEATERS[settings.sweater] ?? SWEATERS.Crimson, { logo: true, skin: 0xe0b48e, hair: 0x3a2616 });
scene.add(player.g);
function setSweater(name) {
  const col = SWEATERS[name];
  player.sweaterMat.color.setHex(col);
  player.torsoMats[4].map?.dispose(); player.torsoMats[4].map = hTex(col); player.torsoMats[4].needsUpdate = true;
  player.armL.children[0].material = player.sweaterMat; player.armR.children[0].material = player.sweaterMat;
}
// bike
const bike = new THREE.Group();
{
  const frameMat = M(0xa51c30, { metalness: .4, roughness: .4 });
  for (const z of [-.55, .55]) {
    const wh = new THREE.Mesh(new THREE.TorusGeometry(.34, .05, 6, 18), MAT.iron); wh.rotation.y = Math.PI / 2; wh.position.set(0, .36, z); bike.add(wh);
  }
  const bar = (len, x, y, z, rx) => { const m = box(.05, .05, len, frameMat, x, y, z, bike, false); m.rotation.x = rx; return m; };
  bar(1.0, 0, .62, 0, 0); bar(.7, 0, .5, -.25, .8); bar(.7, 0, .5, .3, -.7);
  box(.24, .06, .3, M(0x111111), 0, .78, -.25, bike, false);
  box(.6, .04, .04, MAT.iron, 0, .95, .5, bike, false);
  bar(.5, 0, .72, .48, .3);
}
bike.visible = false; scene.add(bike);

const nameTag = document.createElement('div'); nameTag.className = 'tag'; document.body.appendChild(nameTag);
const SPAWN = { x: -140, z: 0 };
const P = { x: SPAWN.x, y: 0, z: SPAWN.z, vy: 0, facing: Math.PI / 2, speed: 0, biking: false, swimming: false, phase: 0, grounded: true };
const cam = { yaw: -Math.PI / 2, pitch: .32, dist: innerWidth < 600 ? 12 : 9 }; // camera west of the player, looking east

/* ---------------- input ---------------- */
const keys = new Set();
let paused = true;
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (!keys.has(e.code)) onPress(e.code);
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function onPress(code) {
  if (code === 'Escape') {
    if (!$('#bigmap').classList.contains('hidden')) return toggleMap(false);
    if (gameStarted && $('#start').classList.contains('hidden') && $('#finish').classList.contains('hidden')) togglePause();
    return;
  }
  if (paused && code !== 'KeyM') return;
  if (code === 'KeyB') toggleBike();
  if (code === 'KeyE') interact();
  if (code === 'KeyM' && gameStarted) toggleMap();
  if (code === 'KeyR' && dash.active) startDash();
}
let dragging = null;
renderer.domElement.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch' && e.clientX < innerWidth * .45) return;
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', e => {
  if (!dragging || dragging.id !== e.pointerId) return;
  cam.yaw -= (e.clientX - dragging.x) * .005; cam.pitch = Math.max(-.15, Math.min(1.35, cam.pitch + (e.clientY - dragging.y) * .004));
  dragging.x = e.clientX; dragging.y = e.clientY;
});
const endDrag = e => { if (dragging && dragging.id === e.pointerId) dragging = null; };
renderer.domElement.addEventListener('pointerup', endDrag);
renderer.domElement.addEventListener('pointercancel', endDrag);
renderer.domElement.addEventListener('wheel', e => { cam.dist = Math.max(3, Math.min(40, cam.dist * (1 + Math.sign(e.deltaY) * .1))); }, { passive: true });
// touch joystick
const stick = { x: 0, y: 0, id: null };
{
  const el = $('#stick'), knob = $('#knob');
  const upd = e => {
    const r = el.getBoundingClientRect(); let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const L = Math.hypot(dx, dy), max = 45; if (L > max) { dx *= max / L; dy *= max / L; }
    stick.x = dx / max; stick.y = dy / max; knob.style.transform = `translate(${dx}px,${dy}px)`;
  };
  el.addEventListener('pointerdown', e => { stick.id = e.pointerId; el.setPointerCapture(e.pointerId); upd(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === stick.id) upd(e); });
  const end = e => { if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; knob.style.transform = ''; } };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  document.querySelectorAll('.tbtns button').forEach(b => {
    b.addEventListener('pointerdown', e => { e.preventDefault(); onPress(b.dataset.k); keys.add(b.dataset.k); });
    b.addEventListener('pointerup', () => keys.delete(b.dataset.k));
    b.addEventListener('pointerleave', () => keys.delete(b.dataset.k));
  });
}

/* ---------------- HUD helpers ---------------- */
let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
let audio;
function beep(f = 880, d = .12) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f; o.type = 'triangle'; g.gain.setValueAtTime(.15, audio.currentTime); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + d);
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + d);
  } catch { /* no audio */ }
}
function zoneName(x, z) {
  if (z > RIVER_N - 8 && z < RIVER_S + 8) return P.swimming ? 'Swimming in the Charles (ew)' : 'The Charles River';
  if (z >= RIVER_S + 8) return 'Allston';
  if (x < -180) return 'Harvard Square';
  if (x >= YARD.minX && x <= YARD.maxX && z >= YARD.minZ && z <= YARD.maxZ) return x < 0 ? 'Harvard Yard · Old Yard' : 'Harvard Yard · Tercentenary Theatre';
  if (z < YARD.minZ) return 'North Yard';
  if (z > 145) return 'The River Houses';
  return 'Cambridge';
}
function toggleBike() {
  if (P.swimming) return toast('You can\'t bike in the Charles.');
  P.biking = !P.biking; bike.visible = P.biking;
  toast(P.biking ? 'Bike on (B to hop off)' : 'Back on foot', 1400);
}
let footRubs = store.get('hs_rubs', 0);
function interact() {
  if (Math.hypot(P.x - -38, P.z - 0) < 6.5) {
    footRubs++; store.set('hs_rubs', footRubs);
    goldFoot.scale.set(1.2, 1.2, 1.2); setTimeout(() => goldFoot.scale.set(1, 1, 1), 250);
    beep(1320, .2);
    const lines = ['Good luck on your p-set.', 'Your thesis advisor answers your email.', 'You get into CS 50 office hours.', 'Your Annenberg lunch has a seat open.', 'You pass the swim test.'];
    toast(`You rubbed John Harvard's foot. ${lines[footRubs % lines.length]} (${footRubs} rub${footRubs > 1 ? 's' : ''})`, 3200);
    return;
  }
  if (Math.hypot(P.x - tanner.x, P.z - tanner.z) < 16) { toast('You sit on a boulder in the mist. Very reflective.', 2200); return; }
  if (Math.hypot(P.x - 75, P.z - 46) < 14 && P.y > 1.5) { toast('You stand on the Widener steps and mouth along to the Commencement speech.', 2600); return; }
  toast('Nothing to do here. Find a landmark.', 1300);
}

/* ---------------- minimap ---------------- */
const MAP = { minX: -320, maxX: 330, minZ: -280, maxZ: 860 };
const baseMap = document.createElement('canvas'); baseMap.width = MAP.maxX - MAP.minX; baseMap.height = MAP.maxZ - MAP.minZ;
function drawBase(g) {
  g.fillStyle = '#7aa456'; g.fillRect(0, 0, baseMap.width, baseMap.height);
  const X = x => x - MAP.minX, Z = z => z - MAP.minZ;
  for (const r of mapRects.filter(r => r.under)) { g.fillStyle = r.color; if (r.r) { g.beginPath(); g.arc(X(r.x), Z(r.z), r.r, 0, 7); g.fill(); } else g.fillRect(X(r.x - r.w / 2), Z(r.z - r.d / 2), r.w, r.d); }
  g.lineCap = 'round';
  for (const l of mapLines) { g.strokeStyle = l.color; g.lineWidth = l.width; g.beginPath(); g.moveTo(X(l.x1), Z(l.z1)); g.lineTo(X(l.x2), Z(l.z2)); g.stroke(); }
  for (const r of mapRects.filter(r => !r.under)) { g.fillStyle = r.color; g.fillRect(X(r.x - r.w / 2), Z(r.z - r.d / 2), r.w, r.d); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.strokeRect(X(r.x - r.w / 2), Z(r.z - r.d / 2), r.w, r.d); }
}
const mm = $('#minimap'), mmc = mm.getContext('2d');
function drawMinimap() {
  const S = 170, scale = 1.6, view = S * scale;
  mmc.save();
  mmc.clearRect(0, 0, S, S);
  mmc.beginPath(); mmc.arc(S / 2, S / 2, S / 2, 0, 7); mmc.clip();
  mmc.fillStyle = '#7aa456'; mmc.fillRect(0, 0, S, S);
  mmc.drawImage(baseMap, P.x - MAP.minX - view / 2, P.z - MAP.minZ - view / 2, view, view, 0, 0, S, S);
  if (dash.active && dash.idx < DASH.length) {
    const c = DASH[dash.idx]; let dx = (c.x - P.x) / scale, dz = (c.z - P.z) / scale; const L = Math.hypot(dx, dz);
    if (L > S / 2 - 8) { dx *= (S / 2 - 8) / L; dz *= (S / 2 - 8) / L; }
    mmc.fillStyle = '#ffcf5a'; mmc.strokeStyle = '#7a1222'; mmc.lineWidth = 2; mmc.beginPath(); mmc.arc(S / 2 + dx, S / 2 + dz, 6, 0, 7); mmc.fill(); mmc.stroke();
  }
  mmc.translate(S / 2, S / 2); mmc.rotate(-P.facing + Math.PI);
  mmc.fillStyle = '#a51c30'; mmc.strokeStyle = '#fff'; mmc.lineWidth = 2;
  mmc.beginPath(); mmc.moveTo(0, -8); mmc.lineTo(6, 6); mmc.lineTo(0, 3); mmc.lineTo(-6, 6); mmc.closePath(); mmc.fill(); mmc.stroke();
  mmc.restore();
  mmc.fillStyle = '#fff'; mmc.font = 'bold 11px system-ui'; mmc.textAlign = 'center'; mmc.fillText('N', S / 2, 13);
}
function drawBigMap() {
  const c = $('#bigCanvas'), g = c.getContext('2d');
  g.drawImage(baseMap, 0, 0);
  g.font = 'bold 12px Georgia'; g.textAlign = 'center';
  for (const l of LANDMARKS) {
    const x = l.x - MAP.minX, z = l.z - MAP.minZ;
    g.fillStyle = '#a51c30'; g.beginPath(); g.arc(x, z, 6, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(l.name, x, z - 10); g.fillStyle = '#2a1015'; g.fillText(l.name, x, z - 10);
  }
  g.fillStyle = '#ffcf5a'; g.strokeStyle = '#000'; g.beginPath(); g.arc(P.x - MAP.minX, P.z - MAP.minZ, 7, 0, 7); g.fill(); g.stroke();
}
$('#bigCanvas').addEventListener('click', e => {
  const c = e.currentTarget, r = c.getBoundingClientRect();
  const x = (e.clientX - r.left) * c.width / r.width + MAP.minX, z = (e.clientY - r.top) * c.height / r.height + MAP.minZ;
  let best = null, bd = 30;
  for (const l of LANDMARKS) { const d = Math.hypot(l.x - x, l.z - z); if (d < bd) { bd = d; best = l; } }
  if (!best) return;
  if (dash.active) { dash.active = false; $('#dash').classList.add('hidden'); toast('Fast travel ends the Yard Dash run.'); }
  teleport(best.x, best.z); toggleMap(false); toast(`Travelled to ${best.name}`);
});
function teleport(x, z) {
  // find nearest free spot
  for (let r = 0; r < 40; r += 2) for (let a = 0; a < 6.28; a += .5) {
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    if (!insideCollider(px, pz, .6) && !(pz > RIVER_N && pz < RIVER_S && !onBridge(px, pz))) { P.x = px; P.z = pz; P.y = groundAt(px, pz, 50); P.vy = 0; return; }
  }
}
function toggleMap(force) {
  const el = $('#bigmap'); const show = force ?? el.classList.contains('hidden');
  el.classList.toggle('hidden', !show); if (show) drawBigMap();
  paused = show || !$('#pause').classList.contains('hidden');
}

/* ---------------- physics ---------------- */
const RAD = .4, H = 1.75, STEP = .4;
function onBridge(x, z) { return BRIDGES.find(b => Math.abs(x - b.x) < b.w / 2 && z >= 434 && z <= 576); }
function groundAt(x, z, y) {
  let g = (z > RIVER_N && z < RIVER_S) ? -1.3 : 0;
  const b = onBridge(x, z);
  if (b) { const by = bridgeY(z); if (y >= by - .8) g = Math.max(g, by); }
  for (const c of colliders) {
    if (c.top > 900) continue;
    if (x + RAD > c.minX && x - RAD < c.maxX && z + RAD > c.minZ && z - RAD < c.maxZ && c.top <= y + STEP) g = Math.max(g, c.top);
  }
  return g;
}
function blocked(x, z, y) {
  for (const c of colliders) {
    if (x + RAD > c.minX && x - RAD < c.maxX && z + RAD > c.minZ && z - RAD < c.maxZ) {
      if (y < c.top - STEP && y + H > c.bottom) return true;
    }
  }
  return false;
}

/* ---------------- Yard Dash ---------------- */
const DASH = [
  { name: 'John Harvard Statue', x: -44, z: 0 },
  { name: 'Widener steps', x: 75, z: 47 },
  { name: 'Memorial Church', x: 75, z: -46 },
  { name: 'Tanner Fountain', x: tanner.x, z: tanner.z },
  { name: 'Memorial Hall', x: 40, z: -176 },
  { name: 'Harvard Square Kiosk', x: -205, z: 150 },
  { name: 'Weld Boathouse dock', x: -70, z: 462 },
  { name: 'Top of Weeks Footbridge', x: 120, z: 505 },
  { name: 'Dunster House', x: 215, z: 382 },
];
const dash = { active: false, started: false, t0: 0, idx: 0, time: 0 };
const beacon = new THREE.Group();
{
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 60, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffcf5a, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 30; beacon.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3, .25, 8, 32), new THREE.MeshBasicMaterial({ color: 0xa51c30 })); ring.rotation.x = Math.PI / 2; ring.position.y = .3; beacon.add(ring);
  beacon.visible = false; scene.add(beacon);
}
function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; }
function startDash() {
  dash.active = true; dash.started = false; dash.idx = 0; dash.time = 0;
  P.x = SPAWN.x - 4; P.z = SPAWN.z; P.y = 0; P.vy = 0; P.facing = Math.PI / 2; cam.yaw = -Math.PI / 2; P.biking = false; bike.visible = false;
  $('#dash').classList.remove('hidden');
  updateDashHud();
  toast('Yard Dash: hit all 9 checkpoints. The clock starts when you move. Biking allowed. R restarts.', 3800);
}
function updateDashHud() {
  $('#dashTime').textContent = fmt(dash.time);
  $('#dashNext').textContent = dash.idx < DASH.length ? `${dash.idx + 1}/${DASH.length} · ${DASH[dash.idx].name}` : 'Done!';
}
function finishDash() {
  dash.active = false; beacon.visible = false; $('#dash').classList.add('hidden');
  const best = store.get('hs_best', null);
  const isBest = best == null || dash.time < best;
  if (isBest) store.set('hs_best', dash.time);
  $('#finishTime').textContent = fmt(dash.time);
  $('#finishBest').textContent = isBest ? 'New personal best!' : `Personal best: ${fmt(best)}`;
  $('#finish').classList.remove('hidden'); paused = true; beep(660, .15); setTimeout(() => beep(990, .3), 150);
  refreshBest();
}

/* ---------------- labels ---------------- */
const lmTags = LANDMARKS.map(l => { const d = document.createElement('div'); d.className = 'tag lm'; d.textContent = l.name; d.style.display = 'none'; document.body.appendChild(d); return d; });
const v3 = new THREE.Vector3();
function placeTag(el, x, y, z, maxD) {
  v3.set(x, y, z);
  const d = v3.distanceTo(camera.position);
  v3.project(camera);
  if (v3.z > 1 || d > maxD || Math.abs(v3.x) > 1.1 || Math.abs(v3.y) > 1.1) { el.style.display = 'none'; return; }
  el.style.display = 'block';
  el.style.transform = `translate(-50%,-100%) translate(${(v3.x * .5 + .5) * innerWidth}px,${(-v3.y * .5 + .5) * innerHeight}px)`;
}

/* ---------------- main loop ---------------- */
const clock = new THREE.Clock();
let lastCard = null, gameStarted = false, lastZone = '';
const camTarget = new THREE.Vector3(), camPos = new THREE.Vector3();
function update(dt) {
  // input direction relative to camera
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  ix += stick.x; iz += stick.y;
  const il = Math.hypot(ix, iz); if (il > 1) { ix /= il; iz /= il; }
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
  let mx = rx * ix + fx * -iz, mz = rz * ix + fz * -iz;
  const mag = Math.hypot(mx, mz);
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(stick.x, stick.y) > .95;
  const maxSpeed = P.swimming ? 1.8 : P.biking ? (sprint ? 19 : 13) : (sprint ? 8.5 : 4.5);
  const target = mag > .05 ? maxSpeed * Math.min(1, mag) : 0;
  const accel = P.biking ? 9 : 22;
  P.speed += Math.sign(target - P.speed) * Math.min(Math.abs(target - P.speed), accel * dt);
  if (mag > .05) {
    const want = Math.atan2(mx, mz);
    let diff = ((want - P.facing + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const turn = (P.biking ? 4 : 12) * dt;
    P.facing += Math.max(-turn, Math.min(turn, diff));
  }
  const dirX = Math.sin(P.facing), dirZ = Math.cos(P.facing);
  const vx = (P.biking ? dirX : (mag > .05 ? mx / mag : dirX)) * P.speed, vz = (P.biking ? dirZ : (mag > .05 ? mz / mag : dirZ)) * P.speed;
  if (dash.active && !dash.started && P.speed > .3) { dash.started = true; dash.t0 = performance.now(); }

  // horizontal movement with axis-separated collision
  const nx = P.x + vx * dt; if (!blocked(nx, P.z, P.y)) P.x = nx; else if (P.biking) P.speed *= .5;
  const nz = P.z + vz * dt; if (!blocked(P.x, nz, P.y)) P.z = nz; else if (P.biking) P.speed *= .5;
  P.x = Math.max(-900, Math.min(900, P.x)); P.z = Math.max(-700, Math.min(1100, P.z));

  // vertical
  const g = groundAt(P.x, P.z, P.y);
  const inRiver = P.z > RIVER_N && P.z < RIVER_S && !onBridge(P.x, P.z) && g <= -1.29;
  if ((keys.has('Space')) && P.grounded && !P.swimming) { P.vy = P.biking ? 4.2 : 6.2; P.grounded = false; if (P.biking) beep(500, .05); }
  P.vy -= 20 * dt; P.y += P.vy * dt;
  if (P.y <= g) {
    if (g - P.y > STEP + .2 && !inRiver && P.y < g - 1) P.y = g; // climbed out of river etc.
    P.y = g; P.vy = 0; P.grounded = true;
  } else if (P.y - g > .05) P.grounded = false;
  const wasSwimming = P.swimming;
  P.swimming = inRiver && P.y < -.9;
  if (P.swimming && !wasSwimming) { if (P.biking) { P.biking = false; bike.visible = false; } toast('You fell into the Charles. Harvard\'s swim test was good prep.', 2800); }

  // animate player
  P.phase += dt * (P.biking ? P.speed * 1.1 : P.speed * 2.1);
  player.g.position.set(P.x, P.y + (P.biking ? .42 : 0), P.z);
  player.g.rotation.y = P.facing;
  if (P.swimming) { animatePerson(player, P.phase, .6); player.hips.rotation.x = 0; }
  else animatePerson(player, P.phase, P.biking ? 0 : Math.min(1, P.speed / 4) * .7, P.biking);
  if (!P.grounded && !P.biking && !P.swimming) { player.legL.rotation.x = -.5; player.legR.rotation.x = .3; player.armL.rotation.x = player.armR.rotation.x = -2.6; }
  if (P.biking) {
    bike.position.set(P.x, P.y, P.z); bike.rotation.y = P.facing;
    bike.children[0].rotation.x = bike.children[1].rotation.x = 0;
    bike.rotation.z = Math.max(-.25, Math.min(.25, -((cam._lastFacing ?? P.facing) - P.facing) * 8));
  }
  cam._lastFacing = P.facing;

  // camera
  camTarget.set(P.x, P.y + 1.6, P.z);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  camPos.set(P.x + Math.sin(cam.yaw) * cp * cam.dist, P.y + 1.6 + sp * cam.dist, P.z + Math.cos(cam.yaw) * cp * cam.dist);
  // keep the camera out of buildings by pulling it in
  for (let k = 0; k < 12 && insideCamBlock(camPos); k++) camPos.lerp(camTarget, .2);
  camPos.y = Math.max(camPos.y, (camPos.z > RIVER_N && camPos.z < RIVER_S ? WATER_Y : 0) + .4);
  camera.position.lerp(camPos, 1 - Math.pow(.0001, dt));
  camera.lookAt(camTarget);
  // auto-follow when biking
  if (P.biking && !dragging && P.speed > 2) {
    const want = P.facing + Math.PI;
    let diff = ((want - cam.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    cam.yaw += diff * Math.min(1, dt * 1.8);
  }

  sun.position.set(P.x + SUN_OFF.x, SUN_OFF.y, P.z + SUN_OFF.z); sun.target.position.set(P.x, 0, P.z);

  // NPCs
  for (const n of npcs) {
    const [x1, z1, x2, z2] = n.seg, L = Math.hypot(x2 - x1, z2 - z1);
    n.t += n.dir * n.speed * dt / L;
    if (n.t > 1 || n.t < 0) { n.dir *= -1; n.t = Math.max(0, Math.min(1, n.t)); }
    const ux = (x2 - x1) / L, uz = (z2 - z1) / L, side = n.off * n.dir;
    const x = x1 + (x2 - x1) * n.t - uz * side, z = z1 + (z2 - z1) * n.t + ux * side;
    n.p.g.position.set(x, 0, z); n.p.g.rotation.y = Math.atan2(ux * n.dir, uz * n.dir);
    n.phase += dt * n.speed * 4.2; animatePerson(n.p, n.phase, .55);
    const far = Math.abs(x - P.x) + Math.abs(z - P.z) > 320; n.p.g.visible = !far;
  }
  // shells
  for (const s of shells) {
    s.g.position.x += s.speed * dt; if (s.g.position.x > 700) s.g.position.x = -700; if (s.g.position.x < -700) s.g.position.x = 700;
    s.g.rotation.y = s.speed > 0 ? Math.PI / 2 : -Math.PI / 2;
    const ph = performance.now() * .004 * Math.abs(s.speed) / 5;
    for (const r of s.rowers) { r.oar.rotation.y = Math.sin(ph) * .5; r.rw.rotation.x = Math.sin(ph) * .3; }
  }
  // mist
  const tt = performance.now() * .001;
  for (let i = 0; i < MIST_N; i++) {
    const s = mistSeed[i], life = (tt * .25 + s * 7) % 1, a = s * 50, r = 2 + (s * 13.7 % 1) * 13;
    mistPos[i * 3] = tanner.x + Math.cos(a) * r + Math.sin(tt + s * 9) * .6;
    mistPos[i * 3 + 1] = life * 4;
    mistPos[i * 3 + 2] = tanner.z + Math.sin(a) * r;
  }
  mistGeo.attributes.position.needsUpdate = true;
  water.position.y = WATER_Y + Math.sin(tt * .8) * .03;

  // Yard Dash
  if (dash.active) {
    if (dash.started) dash.time = (performance.now() - dash.t0) / 1000;
    const c = DASH[dash.idx];
    beacon.visible = true; beacon.position.set(c.x, c.name.startsWith('Top of') ? bridgeY(c.z) : 0, c.z);
    beacon.children[1].scale.setScalar(1 + Math.sin(tt * 4) * .08);
    const ang = Math.atan2(c.x - P.x, c.z - P.z) - (cam.yaw + Math.PI);
    $('#dashArrow').style.transform = `rotate(${-ang * 180 / Math.PI + 180}deg)`;
    if (Math.hypot(c.x - P.x, c.z - P.z) < 4.5) {
      dash.idx++; beep(880 + dash.idx * 60, .15);
      if (dash.idx >= DASH.length) finishDash(); else toast(`Checkpoint ${dash.idx}/${DASH.length}! Next: ${DASH[dash.idx].name}`, 1600);
    }
    updateDashHud();
  }

  // landmark proximity card
  let near = null, nd = 1e9;
  for (const l of LANDMARKS) { const d = Math.hypot(l.x - P.x, l.z - P.z); if (d < l.r && d < nd) { nd = d; near = l; } }
  if (near !== lastCard) {
    lastCard = near; $('#card').classList.toggle('hidden', !near);
    if (near) { $('#cardTitle').textContent = near.name; $('#cardText').textContent = near.info; }
  }
  const zn = zoneName(P.x, P.z); if (zn !== lastZone) { lastZone = zn; $('#zone').textContent = zn; }
  $('#speed').textContent = `${(P.speed * 2.237).toFixed(0)} mph${P.biking ? ' 🚲' : ''}`;
}
function insideCamBlock(p) {
  for (const c of colliders) { if (c.tree || c.top < 900) continue; if (p.x > c.minX - .3 && p.x < c.maxX + .3 && p.z > c.minZ - .3 && p.z < c.maxZ + .3 && p.y < 30) return true; }
  return false;
}
function updateTags() {
  placeTag(nameTag, P.x, P.y + 2.35, P.z, 60);
  LANDMARKS.forEach((l, i) => placeTag(lmTags[i], l.x, l.ly ?? 14, l.z, 150));
}
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), .05);
  if (!paused) update(dt);
  else if (!gameStarted) { // attract-mode orbit on the start screen
    const t = performance.now() * .00005;
    camera.position.set(-10 + Math.cos(t) * 190, 75, Math.sin(t) * 190); camera.lookAt(10, 0, -10);
    sun.position.set(SUN_OFF.x, SUN_OFF.y, SUN_OFF.z); sun.target.position.set(0, 0, 0);
  }
  if (gameStarted) updateTags();
  renderer.render(scene, camera);
  if (gameStarted && !paused) drawMinimap();
}

/* ---------------- menus ---------------- */
function refreshBest() {
  const b = store.get('hs_best', null);
  $('#bestLine').textContent = (b != null ? `Yard Dash personal best: ${fmt(b)}` : '') + (footRubs ? `${b != null ? ' · ' : ''}Foot rubs: ${footRubs}` : '');
}
function buildMenu() {
  $('#nameInput').value = settings.name;
  const sw = $('#swatches'); sw.innerHTML = '';
  for (const [n, c] of Object.entries(SWEATERS)) {
    const b = document.createElement('button'); b.title = n; b.style.background = '#' + c.toString(16).padStart(6, '0');
    if (n === settings.sweater) b.classList.add('on');
    b.onclick = () => { settings.sweater = n; sw.querySelectorAll('button').forEach(x => x.classList.remove('on')); b.classList.add('on'); setSweater(n); };
    sw.appendChild(b);
  }
  refreshBest();
}
function begin(mode) {
  settings.name = $('#nameInput').value.trim().slice(0, 18); store.set('hs_settings', settings);
  nameTag.textContent = settings.name || 'Freshman';
  setSweater(settings.sweater);
  $('#start').classList.add('hidden'); $('#hud').classList.remove('hidden');
  const first = !gameStarted; gameStarted = true; paused = false;
  if (!drawBase.done) { drawBase(baseMap.getContext('2d')); drawBase.done = true; }
  if (first) camera.position.set(P.x - 9, 4, P.z);
  if (mode === 'dash') startDash();
  else { dash.active = false; beacon.visible = false; $('#dash').classList.add('hidden'); if (first) toast(`Welcome to Harvard Yard, ${settings.name || 'Freshman'}. Head for the statue and press E.`, 3600); }
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch { /* ignore */ }
}
function togglePause(force) {
  const el = $('#pause'); const show = force ?? el.classList.contains('hidden');
  el.classList.toggle('hidden', !show); paused = show; keys.clear();
}
$('#playFree').onclick = () => begin('free');
$('#playDash').onclick = () => begin('dash');
$('#resume').onclick = () => togglePause(false);
$('#toDash').onclick = () => { togglePause(false); startDash(); };
$('#toFree').onclick = () => { togglePause(false); dash.active = false; beacon.visible = false; $('#dash').classList.add('hidden'); };
$('#toMenu').onclick = () => { togglePause(false); paused = true; buildMenu(); $('#start').classList.remove('hidden'); };
$('#again').onclick = () => { $('#finish').classList.add('hidden'); paused = false; startDash(); };
$('#finishFree').onclick = () => { $('#finish').classList.add('hidden'); paused = false; };
$('#closeMap').onclick = () => toggleMap(false);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

buildMenu();
setSweater(settings.sweater);
player.g.position.set(P.x, 0, P.z); player.g.rotation.y = P.facing;
loop();
// expose for debugging / automated checks
window.__hs = { P, cam, dash, colliders, teleport, startDash };
