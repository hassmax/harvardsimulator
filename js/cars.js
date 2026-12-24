// Vehicles. The sports car is Khronos' "Car Concept" (CC-BY 4.0, see tools/build_car.mjs); the everyday traffic is lofted
// in code from side profiles. Each body is one draw call: a part id per vertex picks paint, trim, glass or lamps in the shader.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const PART = { paint: 0, paint2: 1, black: 2, chrome: 3, leather: 4, head: 5, tail: 6, signal: 7, glass: 8, rim: 9, tire: 10, red: 11, blue: 12, sign: 13 };
const G = {}; // geometries

const FX = {
  key: 'car', vpars: 'attribute float aPart; flat varying float vP; varying vec3 vO;', vmain: 'vP = aPart; vO = position;',
  pars: `flat varying float vP; varying vec3 vO; uniform vec3 uPaint, uPaint2; uniform vec4 uL; uniform vec4 uDoor; uniform float uLiv, uDirt; float gM, gR, gCC; vec3 gE;`,
  color: `{ int p = int(vP + .5); vec3 c = uPaint; gM = .55; gR = .34; gCC = 1.; gE = vec3(0.);
    if (p == 0) { if (uLiv > .5 && uLiv < 1.5 && abs(vO.z + .15) < 1.02 && vO.y < 1.5) c = vec3(.86); if (uLiv > 1.5 && vO.y > .62 && vO.y < .74) c = step(.5, fract(vO.z * 3. + floor((vO.y - .62) / .06) * .5)) > .5 ? vec3(.02) : vec3(.8);
      if (uDoor.w > 0. && vO.y > .34) { float dl = min(abs(vO.z - uDoor.x), min(abs(vO.z - uDoor.y), abs(vO.z - uDoor.z))); float side = step(uDoor.w, abs(vO.x)); c *= 1. - .82 * side * smoothstep(.009, .004, dl); float han = side * step(abs(vO.y - .83), .013) * (step(abs(vO.z - uDoor.y - .18), .085) + step(abs(vO.z - uDoor.x - .18), .085)); c = mix(c, vec3(.03), han); }
      float d = nz(vO.zy * .4 + vO.x).r * smoothstep(.75, .2, vO.y) * uDirt; c = mix(c, vec3(.10, .085, .07), d); gR += d * .5; gCC = 1. - d; }
    else if (p == 1) { c = uPaint2; gM = .2; }
    else if (p == 2) { c = vec3(.018); gM = 0.; gR = .62; gCC = 0.; }
    else if (p == 3) { c = vec3(.8); gM = 1.; gR = .16; gCC = 0.; }
    else if (p == 4) { c = vec3(.13, .035, .03); gM = 0.; gR = .55; gCC = 0.; }
    else if (p == 5) { c = vec3(.8); gM = .3; gR = .1; gE = vec3(1., .93, .82) * (.25 + uL.x * 9.); }
    else if (p == 6) { c = vec3(.35, .01, .01); gM = .0; gR = .15; gE = vec3(1., .03, .02) * (.05 + uL.x * 1.3 + uL.y * 7.); }
    else if (p == 7) { c = vec3(.5, .2, .02); gM = 0.; gR = .2; gE = vec3(1., .42, .03) * uL.z * 5.; }
    else if (p == 8) { c = vec3(.012, .016, .018); gM = 0.; gR = .03; }
    else if (p == 9) { c = vec3(.42); gM = 1.; gR = .25; gCC = 0.; }
    else if (p == 10) { c = vec3(.022); gM = 0.; gR = .85; gCC = 0.; }
    else if (p == 11) { c = vec3(.4, .0, .02); gM = 0.; gE = vec3(1., .02, .05) * step(.5, uL.w) * step(.5, fract(uTime * 2.6)) * 26.; }
    else if (p == 12) { c = vec3(.0, .05, .4); gM = 0.; gE = vec3(.04, .15, 1.) * step(.5, uL.w) * step(fract(uTime * 2.6), .5) * 32.; }
    else { c = vec3(.9, .8, .4); gM = 0.; gE = vec3(1., .78, .3) * uL.x * 2.5; }
    diffuseColor.rgb = c; }`,
  rough: 'roughnessFactor = gR; metalnessFactor = gM;', phys: 'material.clearcoat = gCC;', emit: 'totalEmissiveRadiance += gE;',
};

function partGeo(chunks) { // [{pos, nor, idx, part}] -> one geometry
  const P = [], N = [], A = [], I = []; let o = 0;
  for (const c of chunks) { for (const v of c.pos) P.push(v); for (const v of c.nor) N.push(v); const n = c.pos.length / 3; for (let i = 0; i < n; i++) A.push(c.part); for (const v of c.idx) I.push(v + o); o += n; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(A, 1)); g.setIndex(I); g.computeBoundingSphere(); return g;
}
const fromGeo = (g, part, m = new THREE.Matrix4()) => { g = g.clone().applyMatrix4(m); const n = g.attributes.position.count; return { pos: g.attributes.position.array, nor: g.attributes.normal.array, idx: g.index ? g.index.array : [...Array(n).keys()], part }; };
const boxAt = (part, w, h, d, x, y, z, ry = 0) => fromGeo(new THREE.BoxGeometry(w, h, d, 1, 1, 1), part, new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z));
const ellAt = (part, rx, ry, rz, x, y, z) => { const g = new THREE.SphereGeometry(1, 18, 12); g.scale(rx, ry, rz); return fromGeo(g, part, new THREE.Matrix4().makeTranslation(x, y, z)); };

export async function loadCars(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  for (const name of ['body0', 'body1', 'wheel0', 'wheel1']) {
    const node = gltf.scene.getObjectByName(name), list = [], glass = [];
    node.traverse(m => { if (!m.isMesh) return; const s = m.geometry, n = s.attributes.position.count, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld), pos = [], nor = [];
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(s.attributes.position, i).applyMatrix4(m.matrixWorld); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(s.attributes.normal, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); }
      const c = { pos, nor, idx: s.index.array, part: PART[m.material.name] ?? 2 }; (c.part === 8 && name === 'body0' ? glass : list).push(c); });
    G[name] = partGeo(list); if (glass.length) G.glass0 = partGeo(glass);
  }
}

/* ---- lofted everyday cars ---- */
const spline = (pts, z) => { if (z <= pts[0][0]) return pts[0][1]; for (let i = 0; i < pts.length - 1; i++) if (z <= pts[i + 1][0]) { const [a, y0] = pts[i], [b, y1] = pts[i + 1], p = pts[i - 1] || pts[i], q = pts[i + 2] || pts[i + 1], t = (z - a) / (b - a), m0 = (y1 - p[1]) / (b - p[0]) * (b - a) * .6, m1 = (q[1] - y0) / (q[0] - a) * (b - a) * .6, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * m1; } return pts.at(-1)[1]; };
// top: side profile (z, y); belt: shoulder line; cab: [rear window base, roof rear, roof front, windscreen base]
const LOFT = {
  sedan: { L: 4.75, W: 1.84, r: .335, wz: [-1.42, 1.42], bot: .2, top: [[-2.37, .86], [-2.25, 1.0], [-1.55, 1.06], [-1.35, 1.09], [-.72, 1.4], [-.1, 1.46], [.35, 1.42], [1.12, 1.03], [1.35, .97], [2.1, .84], [2.37, .66]], belt: [[-2.37, .84], [-1.4, .97], [1.1, .93], [2.1, .8], [2.37, .64]], cab: [-1.4, -.72, .35, 1.12], wr: .56, door: [-.98, -.12, .95] },
  suv: { L: 4.8, W: 1.94, r: .385, wz: [-1.42, 1.44], bot: .27, top: [[-2.4, 1.0], [-2.34, 1.1], [-2.22, 1.62], [-1.9, 1.74], [-.4, 1.78], [.35, 1.73], [1.05, 1.18], [1.3, 1.1], [2.15, .98], [2.4, .76]], belt: [[-2.4, 1.0], [1.05, 1.06], [2.15, .94], [2.4, .74]], cab: [-2.36, -2.1, .35, 1.05], wr: .62, door: [-1.0, -.1, .98] },
  van: { L: 5.3, W: 2.0, r: .36, wz: [-1.6, 1.7], bot: .25, top: [[-2.65, 1.1], [-2.62, 1.5], [-2.55, 2.2], [-2.2, 2.3], [1.0, 2.28], [1.3, 2.18], [2.05, 1.24], [2.2, 1.14], [2.55, 1.0], [2.65, .7]], belt: [[-2.65, 1.1], [2.0, 1.12], [2.55, .92], [2.65, .68]], cab: [-9, -8, 1.2, 2.05], wr: .8, door: [.35, 1.35, 9], blind: .6 },
  hatch: { L: 4.05, W: 1.78, r: .325, wz: [-1.25, 1.27], bot: .2, top: [[-2.02, .9], [-1.95, 1.05], [-1.62, 1.4], [-1.1, 1.5], [-.1, 1.51], [.4, 1.46], [1.15, 1.06], [1.35, 1.0], [1.85, .86], [2.02, .66]], belt: [[-2.02, .9], [-1.6, .98], [1.15, .95], [1.85, .82], [2.02, .64]], cab: [-2.0, -1.45, .4, 1.15], wr: .58, door: [-.92, .1, 1.0] },
  bus: { L: 11.5, W: 2.55, r: .5, wz: [-3.4, 3.7], bot: .32, top: [[-5.75, 2.2], [-5.7, 3.0], [-5.4, 3.12], [5.3, 3.12], [5.62, 2.9], [5.75, 1.6]], belt: [[-5.75, 1.25], [5.75, 1.25]], cab: [-5.72, -5.5, 5.35, 5.74], wr: 1.14, door: [4.0, 5.1, -.4] },
};
function loft(name) {
  if (G[name]) return G[name];
  const S = LOFT[name], N = name === 'bus' ? 150 : 96, w0 = S.W / 2, ra = S.r + .06, wy = S.r, V = [], M = 13, chunks = {};
  for (let i = 0; i <= N; i++) {
    const zn = i / N * 2 - 1, z = Math.sign(zn) * (1 - Math.pow(1 - Math.abs(zn), 1.25)) * S.L / 2, top = spline(S.top, z), belt = Math.min(spline(S.belt, z), top - .008);
    const w = w0 * (1 - .13 * Math.pow(Math.abs(zn), 7) - (name === 'bus' ? 0 : .05 * Math.pow(Math.max(0, zn), 2))), gh = THREE.MathUtils.smoothstep(top - belt, .06, .34), wr = Math.min(w * .93, S.wr + (w0 * .92 - S.wr) * (1 - gh));
    let arch = 0; for (const c of S.wz) { const d = Math.abs(z - c); if (d < ra) arch = Math.max(arch, wy + Math.sqrt(ra * ra - d * d)); }
    const lift = .1 * Math.pow(Math.abs(zn), 10), yb = S.bot + lift, a = y => Math.max(y, arch);
    const row = [[0, a(yb)], [w * .84, a(yb)], [w * .955, a(yb + .05)], [w * .99, a(yb + .16)], [w, a(Math.min(.6, belt * .72))], [w * .992, Math.max(arch, belt - .13)], [w * .965, Math.max(arch + .005, belt - .02)]];
    const P = (x, y) => row.push([x, y]), H = top - belt; // hood and cabin share vertices, blended by how tall the glasshouse is here
    const hx = [.955, .93, .88, .7, .4, 0].map(k => k * w), hy = hx.map(x => belt + H * (1 - Math.pow(x / w, 2.6) * .98)), e = Math.min(.07, H * .3);
    const cx = [w * .935, wr + (w * .935 - wr) * .5, wr + .012, wr - .05, wr * .55, 0], cy = [belt + .012, belt + H * .5, top - e, top - .012, top + .008, top + .016];
    for (let k = 0; k < 6; k++) P(hx[k] + (cx[k] - hx[k]) * gh, hy[k] + (cy[k] - hy[k]) * gh);
    V.push(row.map(([x, y]) => [x, y, z]));
  }
  // smooth normals on the shared grid (right half; the left is mirrored)
  const Nn = V.map(r => r.map(() => new THREE.Vector3())), a = new THREE.Vector3(), b = new THREE.Vector3(), q = new THREE.Vector3();
  const tri = (p, r, s) => { a.set(...V[r[0]][r[1]]).sub(q.set(...V[p[0]][p[1]])); b.set(...V[s[0]][s[1]]).sub(q); a.cross(b); for (const t of [p, r, s]) Nn[t[0]][t[1]].add(a); };
  for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) { tri([i, j], [i + 1, j], [i + 1, j + 1]); tri([i, j], [i + 1, j + 1], [i, j + 1]); }
  Nn.forEach(r => { r[0].x = 0; r[M - 1].x = 0; r.forEach(n => n.normalize()); });
  const flip = Nn[N >> 1][4].x < 0 ? -1 : 1;
  const [c0, c1, c2, c3] = S.cab, bp = S.door;
  const partOf = (i, j) => { const z = (V[i][6][2] + V[i + 1][6][2]) / 2, H = spline(S.top, z) - spline(S.belt, z); if (j < 2) return 2; if (j < 3 && name !== 'bus') return 2;
    if (j >= 7 && j <= 8) { if (H < .16 || z < c0 + .1 || z > c3 - .1) return 0; if (S.blind && z < S.blind) return 0; if (name === 'bus') return Math.abs(((z + 50) % 1.5) - .75) > .68 ? 2 : 8; for (const p of bp) if (Math.abs(z - p) < .05 && z > c1 && z < c2) return 2; if (z > c2 + (c3 - c2) * (j === 7 ? .8 : .42)) return 0; if (z < c0 + (c1 - c0) * (j === 7 ? .3 : .75)) return 0; return 8; }
    if (j >= 10 && ((z > c2 + .02 && z < c3 - .03) || (z > c0 + .05 && z < c1 - .03 && !S.blind))) return 8; return 0; };
  const sink = p => chunks[p] || (chunks[p] = { pos: [], nor: [], idx: [], part: p, m: new Map() });
  const vert = (p, i, j, s) => { const C = sink(p), k = (i * 64 + j) * 2 + (s < 0 ? 1 : 0); let t = C.m.get(k); if (t === undefined) { t = C.pos.length / 3; C.m.set(k, t); const v = V[i][j], n = Nn[i][j]; C.pos.push(v[0] * s, v[1], v[2]); C.nor.push(n.x * s * flip, n.y * flip, n.z * flip); } return t; };
  for (let i = 0; i < N; i++) for (let j = 0; j < M - 1; j++) { const p = partOf(i, j); for (const s of [1, -1]) { const t = [vert(p, i, j, s), vert(p, i + 1, j, s), vert(p, i + 1, j + 1, s), vert(p, i, j + 1, s)]; const o = (s > 0) === (flip > 0); sink(p).idx.push(...(o ? [t[0], t[1], t[2], t[0], t[2], t[3]] : [t[0], t[2], t[1], t[0], t[3], t[2]])); } }
  for (const e of [0, N]) { const C = sink(0), s = e ? 1 : -1, base = C.pos.length / 3, r = V[e], loop = [...r.map(p => [p[0], p[1]]), ...[...r].reverse().slice(1, -1).map(p => [-p[0], p[1]])]; const cyy = r.reduce((q, p) => q + p[1], 0) / M; C.pos.push(0, cyy, r[0][2] + s * .03); C.nor.push(0, 0, s); for (const [x, y] of loop) { C.pos.push(x, y, r[0][2]); C.nor.push(0, 0, s); } for (let k = 0; k < loop.length; k++) { const u = base + 1 + k, v = base + 1 + (k + 1) % loop.length; s > 0 ? C.idx.push(base, u, v) : C.idx.push(base, v, u); } }
  const L2 = S.L / 2, X = [...Object.values(chunks)], fy = spline(S.top, L2 - .12), ry = spline(S.belt, -L2 + .05), big = name === 'bus' || name === 'van';
  for (const s of [-1, 1]) {
    X.push(ellAt(5, .24, .062, .13, s * (w0 * .72), (name === 'bus' ? .95 : fy - .09), L2 - .12), ellAt(6, big ? .07 : .2, big ? .26 : .07, .09, s * (w0 * (big ? .86 : .7)), (name === 'bus' ? 1.2 : ry - .06), -L2 + .055), ellAt(7, .07, .04, .1, s * w0 * .9, (name === 'bus' ? .8 : fy - .13), L2 - .22));
    const mz = c3 - .16, my = spline(S.belt, mz) + .1; X.push(ellAt(name === 'bus' ? 2 : 0, .09, .065, .06, s * (w0 + .1), my, mz), boxAt(2, .12, .03, .04, s * (w0 - .0), my - .04, mz));
    for (const z of S.wz) X.push(fromGeo(new THREE.CylinderGeometry(S.r * 1.02, S.r * 1.02, .3, 20), 2, new THREE.Matrix4().makeRotationZ(Math.PI / 2).setPosition(s * (w0 - .32), S.r + .02, z))); // dark wells
  }
  X.push(boxAt(2, w0 * 1.1, name === 'bus' ? .3 : .2, .1, 0, name === 'bus' ? .7 : fy - .26, L2 - .03), boxAt(3, w0 * .5, .025, .1, 0, name === 'bus' ? .9 : fy - .15, L2 - .012), boxAt(2, w0 * 1.5, .16, .12, 0, .36, L2 - .05), boxAt(2, w0 * 1.5, .18, .12, 0, .38, -L2 + .05), boxAt(3, .46, .11, .02, 0, ry - .26, -L2 - .02), boxAt(6, w0 * .9, .02, .04, 0, ry - .06, -L2 - .005));
  return (G[name] = partGeo(X));
}
const barGeo = y => G['bar' + y] || (G['bar' + y] = partGeo([boxAt(2, 1.1, .05, .26, 0, y, -.1), boxAt(11, .46, .1, .2, -.3, y + .07, -.1), boxAt(12, .46, .1, .2, .3, y + .07, -.1)]));
const signGeo = y => G['sign' + y] || (G['sign' + y] = partGeo([boxAt(13, .6, .16, .2, 0, y + .06, -.1)]));
let decal;
const policeDecal = () => decal || (decal = (() => { const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#10131a'; g.font = '900 92px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.fillText('POLICE', 256, 92, 480); g.fillStyle = '#a51c30'; g.fillRect(20, 108, 472, 10); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, alphaTest: .4, roughness: .4 }); })());

export const SPECS = {
  sport: { name: 'Crimson GT', L: 4.36, W: 2.1, H: 1.15, top: 62, acc: 13.5, grip: 1.25, r: .385, wx: [.98, .98], wz: [-1.31, 1.49], mass: 1, seat: [.4, .1, -.12] },
  sedan: { name: 'Quincy', L: 4.75, W: 1.84, H: 1.46, top: 46, acc: 8, grip: 1, r: .335, mass: 1.1 }, hatch: { name: 'Allston', L: 4.05, W: 1.78, H: 1.5, top: 42, acc: 7.5, grip: 1.05, r: .325, mass: .9 },
  suv: { name: 'Fenway XL', L: 4.8, W: 1.94, H: 1.78, top: 44, acc: 7.6, grip: .9, r: .385, mass: 1.5 }, van: { name: 'Storrow Van', L: 5.3, W: 2, H: 2.3, top: 36, acc: 5.6, grip: .8, r: .36, mass: 1.8 },
  taxi: { name: 'Cab', base: 'sedan', L: 4.75, W: 1.84, H: 1.46, top: 46, acc: 8, grip: 1, r: .335, mass: 1.1 }, police: { name: 'Campus Interceptor', base: 'sedan', L: 4.75, W: 1.84, H: 1.46, top: 55, acc: 11, grip: 1.15, r: .345, mass: 1.25 },
  swat: { name: 'Enforcer', base: 'suv', L: 4.8, W: 1.94, H: 1.78, top: 52, acc: 10, grip: 1.05, r: .39, mass: 2 }, bus: { name: 'Route 1 Bus', L: 11.5, W: 2.55, H: 3.1, top: 26, acc: 3.6, grip: .7, r: .5, mass: 5 },
};
export const PAINTS = [0xc0101c, 0x0c1a33, 0xd9d9d6, 0x0b0b0d, 0x5e6468, 0x9aa0a4, 0x174a4a, 0xc8641b, 0x5a1650, 0x1a4d8f, 0x3d2a1c, 0xe3b51c];
let glassMat;
export function makeCar(type, color, simple = false) {
  const S = SPECS[type], base = S.base || type, sport = type === 'sport';
  const u = { uPaint: { value: new THREE.Color(color) }, uPaint2: { value: new THREE.Color(0x0c0c0e) }, uL: { value: new THREE.Vector4() }, uDoor: { value: new THREE.Vector4(0, 0, 0, 0) }, uLiv: { value: type === 'police' ? 1 : type === 'taxi' ? 2 : 0 }, uDirt: { value: .2 + Math.random() * .7 } };
  if (!sport) { const D = LOFT[base].door; u.uDoor.value.set(D[0], D[1], D[2], S.W / 2 * .86); }
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, clearcoat: 1, clearcoatRoughness: .04, side: sport ? THREE.DoubleSide : THREE.FrontSide }); mat.userData.fx = { ...FX, uniforms: u };
  const g = new THREE.Group(), tilt = new THREE.Group(); g.add(tilt); const add = (geo, m = mat, parent = tilt) => { const e = new THREE.Mesh(geo, m); e.castShadow = e.receiveShadow = true; parent.add(e); return e; };
  const hi = [], lo = [];
  if (sport) {
    glassMat = glassMat || new THREE.MeshPhysicalMaterial({ color: 0x0a1014, transparent: true, opacity: .42, roughness: .02, metalness: 0, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
    if (!simple) { hi.push(add(G.body0)); const gl = add(G.glass0, glassMat); gl.castShadow = false; hi.push(gl); } lo.push(add(G.body1));
  } else add(loft(base));
  if (type === 'police' || type === 'swat') add(barGeo(S.H + (type === 'swat' ? .0 : -.0)));
  if (type === 'taxi') add(signGeo(S.H));
  if (type === 'police') for (const s of [-1, 1]) { const d = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .37), policeDecal()); d.position.set(s * (S.W / 2 + .006), .62, -.12); d.rotation.y = s * Math.PI / 2; tilt.add(d); }
  const wx = S.wx || [S.W / 2 - .13, S.W / 2 - .13], wz = S.wz || LOFT[base].wz, wheels = [];
  for (const [i, z] of [[0, wz[0]], [1, wz[1]]]) for (const s of [1, -1]) { const st = new THREE.Group(), sp = new THREE.Group(); st.position.set(s * wx[i], S.r, z); st.scale.set(s * (sport ? 1 : .82), S.r / .385, S.r / .385); st.add(sp); g.add(st); if (!simple && sport) hi.push(add(G.wheel0, mat, sp)); lo.push(add(G.wheel1, mat, sp)); wheels.push({ st, sp, front: i === 1 }); }
  const car = { g, tilt, wheels, u, mat, type, S, spin: 0, roll: 0, pitch: 0,
    lod(d) { const n = hi.length && d < 22; for (const m of hi) m.visible = n; for (const m of lo) m.visible = !n || !hi.length || (!sport); },
    lights(head, brake = 0, blink = 0, siren = 0) { u.uL.value.set(head, brake, blink, siren); },
    animate(dt, v, steer, ax = 0, lat = 0) { this.spin += v / S.r * dt; for (const w of wheels) { w.sp.rotation.x = this.spin; w.st.rotation.y = w.front ? steer * .55 : 0; } const k = Math.min(1, dt * 7); this.roll += (THREE.MathUtils.clamp(lat * .011, -.09, .09) - this.roll) * k; this.pitch += (THREE.MathUtils.clamp(-ax * .006, -.05, .06) - this.pitch) * k; tilt.rotation.set(this.pitch, 0, this.roll); },
    dispose() { mat.dispose(); g.removeFromParent(); } };
  car.lod(99); return car;
}
