// People: bodies, heads, hands and hair are signed-distance fields turned into meshes once at load (surface nets),
// skinned to a 17-bone skeleton and dressed in the shader. Animation is procedural.
import * as THREE from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const cap = (x, y, z, ax, ay, az, bx, by, bz, r1, r2) => { const dx = bx - ax, dy = by - ay, dz = bz - az, h = clamp(((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1); return Math.hypot(x - ax - dx * h, y - ay - dy * h, z - az - dz * h) - mix(r1, r2, h); };
const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => { x -= cx; y -= cy; z -= cz; const a = Math.hypot(x / rx, y / ry, z / rz), b = Math.hypot(x / rx / rx, y / ry / ry, z / rz / rz); return b < 1e-6 ? -Math.min(rx, ry, rz) : a * (a - 1) / b; };

const AD = [Math.sin(.6), -Math.cos(.6)]; // arm direction in the bind pose
const SH = [.178, 1.4, -.015], EL = [SH[0] + AD[0] * .28, SH[1] + AD[1] * .28, -.02], WR = [EL[0] + AD[0] * .25, EL[1] + AD[1] * .25, -.005];
const HIP = [.092, .93, 0], KN = [.1, .5, .012], AN = [.105, .09, -.022];

const bodySdf = f => (x, y, z) => {
  const ax = Math.abs(x); let d;
  if (f) {
    d = smin(ell(ax, y, z, 0, 1.31, -.012, .155, .17, .1), ell(ax, y, z, 0, 1.12, 0, .118, .17, .092), .07);
    d = smin(d, ell(ax, y, z, 0, .945, -.012, .168, .125, .122), .08); d = smin(d, ell(ax, y, z, .068, 1.285, .068, .062, .062, .056), .035);
  } else {
    d = smin(ell(ax, y, z, 0, 1.31, -.01, .185, .185, .122), ell(ax, y, z, 0, 1.1, 0, .148, .17, .108), .07);
    d = smin(d, ell(ax, y, z, 0, .95, -.005, .158, .115, .115), .06); d = smin(d, ell(ax, y, z, .075, 1.35, .062, .08, .06, .055), .05);
  }
  d = smin(d, cap(ax, y, z, 0, 1.43, -.02, f ? .142 : .16, 1.398, -.015, .058, f ? .048 : .06), .06);
  d = smin(d, cap(ax, y, z, 0, 1.42, -.03, 0, 1.57, -.004, f ? .062 : .078, f ? .043 : .054), .06);
  let leg = smin(cap(ax, y, z, ...HIP, ...KN, f ? .092 : .088, f ? .058 : .064), cap(ax, y, z, ...KN, ...AN, f ? .056 : .062, f ? .043 : .054), .03);
  leg = smin(leg, ell(ax, y, z, .1, .36, -.03, .048, .11, .05), .03);
  d = smin(d, leg, .035); d = smin(d, ell(ax, y, z, .085, .92, -.07, .085, .09, .08), .05);
  const k = f ? .85 : 1;
  const arm = smin(cap(ax, y, z, ...SH, ...EL, .054 * k, .046 * k), cap(ax, y, z, ...EL, ...WR, .046 * k, .032 * k), .02);
  d = smin(d, arm, .045);
  let shoe = smin(cap(ax, y, z, .106, .055, -.05, .122, .042, .13, .046, .041), cap(ax, y, z, ...AN, .107, .07, -.02, .05, .048), .03); shoe = smax(shoe, -y, .012);
  return smin(d, shoe, .012);
};
const headSdf = f => (x, y, z) => {
  const ax = Math.abs(x);
  let d = smin(ell(ax, y, z, 0, 1.7, -.012, .077, .093, .095), ell(ax, y, z, 0, 1.632, .022, f ? .053 : .058, .064, .064), .04);
  d = smin(d, ell(ax, y, z, 0, 1.584, .062, f ? .017 : .024, .017, .02), .035); d = smin(d, ell(ax, y, z, .042, 1.645, .05, .026, .025, .025), .03);
  d = smin(d, cap(ax, y, z, 0, 1.699, .078, .036, 1.7, .066, .011, f ? .008 : .012), .02);
  d = smax(d, -ell(ax, y, z, .032, 1.678, .104, .02, .0145, .02), .014);
  d = smin(d, cap(ax, y, z, 0, 1.682, .083, 0, 1.647, .101, .006, f ? .0085 : .0105), .014); d = smin(d, ell(ax, y, z, .011, 1.644, .09, .008, .006, .009), .008);
  d = smin(d, ell(ax, y, z, 0, 1.6155, .083, .022, .0055, .0095), .007); d = smin(d, ell(ax, y, z, 0, 1.606, .082, .018, .006, .009), .006);
  d = smin(d, smax(ell(ax, y, z, .079, 1.664, -.006, .013, .032, .019), -ell(ax, y, z, .09, 1.667, .001, .008, .018, .009), .006), .006);
  d = Math.min(d, Math.hypot(ax - .032, y - 1.678, z - .0755) - .0136);
  return smin(d, cap(ax, y, z, 0, 1.5, -.018, 0, 1.6, -.005, f ? .043 : .055, f ? .042 : .052), .03);
};
const handSdf = (x, y, z) => { // built along the arm, mirrored
  const ax = Math.abs(x) - WR[0], ay = y - WR[1], az = z - WR[2], l = ax * AD[0] + ay * AD[1], t = ax * AD[1] * -1 + ay * AD[0]; // l along the arm, t across the palm
  let d = smin(cap(l, t, az, -.03, 0, 0, .02, 0, 0, .027, .021), ell(l, t, az, .055, 0, .003, .045, .0145, .038), .02);
  for (let i = 0; i < 4; i++) { const o = -.028 + i * .0195, L = [.07, .082, .088, .078][i]; d = smin(d, smin(cap(l, t, az, .085, 0, o, .085 + L * .5, -.006, o * .95, .0092, .0085), cap(l, t, az, .085 + L * .5, -.006, o * .95, .08 + L * .9, -.022, o * .9, .0085, .0072), .004), .006); }
  return smin(d, smin(cap(l, t, az, .025, -.002, .03, .062, -.012, .055, .0135, .0105), cap(l, t, az, .062, -.012, .055, .1, -.02, .058, .0105, .008), .006), .012);
};
const strands = (x, y, z, a) => Math.sin(x * 210 + Math.sin(y * 40) * 2) * Math.sin(z * 190 + y * 30) * a;
const HAIRS = {
  short: (x, y, z) => { const d = ell(x, y, z, 0, 1.714, -.02, .087, .1, .104); return smax(smax(d, -ell(x, y, z, 0, 1.645, .115, .078, .098, .115), .02), 1.625 - y - Math.max(0, z) * 1.6, .02) + strands(x, y, z, .0022); },
  swept: (x, y, z) => { let d = ell(x, y, z, 0, 1.718, -.02, .086, .1, .104); d = smin(d, ell(x, y, z, .012, 1.79, .035, .066, .03, .06), .03); return smax(smax(d, -ell(x, y, z, 0, 1.65, .118, .076, .1, .11), .015), 1.63 - y - Math.max(0, z) * 1.6, .02) + strands(x, y, z, .003); },
  long: (x, y, z) => { let d = ell(x, y, z, 0, 1.716, -.018, .09, .102, .106); d = smin(d, ell(x, y, z, 0, 1.56, -.07, .092, .2, .048), .05); d = smin(d, cap(Math.abs(x), y, z, .078, 1.7, .01, .086, 1.5, .01, .022, .018), .03); return smax(d, -ell(x, y, z, 0, 1.64, .125, .066, .108, .118), .015) + strands(x, y * .3, z, .003); },
  bun: (x, y, z) => { let d = smax(ell(x, y, z, 0, 1.712, -.02, .086, .098, .103), 1.63 - y - Math.max(0, z) * 1.8, .02); d = smax(d, -ell(x, y, z, 0, 1.642, .118, .074, .108, .113), .015); return smin(d, Math.hypot(x, y - 1.8, z + .07) - .044, .015) + strands(x, y, z, .0022); },
  curly: (x, y, z) => { const d = ell(x, y, z, 0, 1.735, -.025, .118, .122, .125); return smax(smax(d, -ell(x, y, z, 0, 1.64, .135, .08, .106, .128), .02), 1.63 - y, .03) + Math.sin(x * 130) * Math.sin(y * 130) * Math.sin(z * 130) * .009; },
  cap: (x, y, z) => { const dome = smax(ell(x, y, z, 0, 1.722, -.012, .09, .098, .105), 1.728 - y, .008), brim = smax(ell(x, y, z, 0, 1.738, .095, .075, .009, .085), .06 - z, .01); return Math.min(smin(dome, brim, .012), smax(smax(ell(x, y, z, 0, 1.7, -.02, .084, .09, .1), z - .02, .01), 1.635 - y, .01)); },
};

// Surface nets over a grid; whole 4-cell blocks far from the surface are skipped.
function mesh(sdf, [x0, y0, z0, x1, y1, z1], c) {
  const nx = Math.ceil((x1 - x0) / c / 4) * 4 + 1, ny = Math.ceil((y1 - y0) / c / 4) * 4 + 1, nz = Math.ceil((z1 - z0) / c / 4) * 4 + 1;
  const F = new Float32Array(nx * ny * nz).fill(1), id = (i, j, k) => i + nx * (j + ny * k), diag = c * 4 * .9 + .02;
  for (let k = 0; k < nz; k += 4) for (let j = 0; j < ny; j += 4) for (let i = 0; i < nx; i += 4) {
    const m = sdf(x0 + (i + 2) * c, y0 + (j + 2) * c, z0 + (k + 2) * c); const near = Math.abs(m) < diag;
    for (let kk = k; kk < Math.min(nz, k + 4); kk++) for (let jj = j; jj < Math.min(ny, j + 4); jj++) for (let ii = i; ii < Math.min(nx, i + 4); ii++) F[id(ii, jj, kk)] = near ? sdf(x0 + ii * c, y0 + jj * c, z0 + kk * c) : m;
  }
  const V = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0; const v = []; for (let q = 0; q < 8; q++) { const f = F[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; v.push(f); if (f < 0) mask |= 1 << q; }
    if (!mask || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b) && (v[a] < 0) !== (v[a | b] < 0)) { const t = v[a] / (v[a] - v[a | b]); sx += (a & 1) + (b === 1 ? t : 0); sy += (a >> 1 & 1) + (b === 2 ? t : 0); sz += (a >> 2) + (b === 4 ? t : 0); n++; }
    V[id(i, j, k)] = pos.length / 3; pos.push(x0 + (i + sx / n) * c, y0 + (j + sy / n) * c, z0 + (k + sz / n) * c);
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = F[id(i, j, k)] < 0; const q = (a, b, cc, d, fl) => { if (Math.min(a, b, cc, d) < 0) return; fl ? idx.push(a, b, cc, a, cc, d) : idx.push(a, cc, b, a, d, cc); };
    if (s !== F[id(i + 1, j, k)] < 0) q(V[id(i, j - 1, k - 1)], V[id(i, j, k - 1)], V[id(i, j, k)], V[id(i, j - 1, k)], s);
    if (s !== F[id(i, j + 1, k)] < 0) q(V[id(i - 1, j, k - 1)], V[id(i - 1, j, k)], V[id(i, j, k)], V[id(i, j, k - 1)], s);
    if (s !== F[id(i, j, k + 1)] < 0) q(V[id(i - 1, j - 1, k)], V[id(i, j - 1, k)], V[id(i, j, k)], V[id(i - 1, j, k)], s);
  }
  const nor = [], e = .002; for (let i = 0; i < pos.length; i += 3) { const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]]; let a = sdf(x + e, y, z) - sdf(x - e, y, z), b = sdf(x, y + e, z) - sdf(x, y - e, z), d = sdf(x, y, z + e) - sdf(x, y, z - e); const L = Math.hypot(a, b, d) || 1; nor.push(a / L, b / L, d / L); }
  return { pos, nor, idx };
}

/* bones: name, parent, joint position, segment end, influence radius */
const BONES = [
  ['hips', -1, [0, .96, 0], [0, 1.0, 0], .15], ['spine', 0, [0, 1.06, 0], [0, 1.18, 0], .14], ['chest', 1, [0, 1.22, -.01], [0, 1.4, -.02], .17], ['neck', 2, [0, 1.47, -.02], [0, 1.55, -.01], .055], ['head', 3, [0, 1.58, -.005], [0, 1.72, 0], .09],
];
for (const [s, k] of [['L', 1], ['R', -1]]) {
  const b = BONES.length, m = p => [p[0] * k, p[1], p[2]];
  BONES.push(['arm' + s, 2, m(SH), m(EL), .055], ['fore' + s, b, m(EL), m(WR), .042], ['hand' + s, b + 1, m(WR), m([WR[0] + AD[0] * .15, WR[1] + AD[1] * .15, 0]), .04],
    ['thigh' + s, 0, m(HIP), m(KN), .085], ['shin' + s, b + 3, m(KN), m(AN), .056], ['foot' + s, b + 4, m(AN), m([.122, .035, .12]), .045]);
}
const segD = (p, a, b) => cap(p[0], p[1], p[2], a[0], a[1], a[2], b[0], b[1], b[2], 0, 0);
function skinWeights(pos, kind) {
  const si = [], sw = [];
  for (let i = 0; i < pos.length; i += 3) {
    const p = [pos[i], pos[i + 1], pos[i + 2]]; let w;
    if (kind === 2 || (kind === 1 && p[1] > 1.6)) w = [[4, 1]];
    else {
      w = BONES.map(([n, , a, b, r], j) => { const side = /L$/.test(n) ? 1 : /R$/.test(n) ? -1 : 0; if (side * p[0] < -.004) return [j, 0]; if (kind === 3 && !/hand|fore/.test(n)) return [j, 0]; if (kind === 1 && j > 4) return [j, 0]; const d = segD(p, a, b) / r; return [j, Math.pow(1 / (d * d + .03), 3)]; });
      w.sort((a, b) => b[1] - a[1]); w = w.slice(0, 4);
    }
    const t = w.reduce((s, q) => s + q[1], 0) || 1; for (let q = 0; q < 4; q++) { si.push(w[q]?.[0] ?? 0); sw.push((w[q]?.[1] ?? 0) / t); }
  }
  return [si, sw];
}
const parts = {};
function part(key, sdf, box, c, kind) { return parts[key] || (parts[key] = (() => { const m = mesh(sdf, box, c), [si, sw] = skinWeights(m.pos, kind); return { ...m, si, sw, kind }; })()); }
const geos = {};
function geometry(female, hair, lod) {
  const key = `${female}${hair}${lod}`; if (geos[key]) return geos[key];
  const c = lod ? .034 : .0165, h = lod ? .016 : .0068;
  const list = [part('b' + female + lod, bodySdf(female), [-.62, -.03, -.22, .62, 1.56, .26], c, 0), part('h' + female + lod, headSdf(female), [-.115, 1.49, -.14, .115, 1.82, .14], h, 1),
    part('n' + lod, handSdf, [-.63, .76, -.09, .63, 1.05, .11], lod ? .022 : .0088, 3), part('r' + hair + lod, HAIRS[hair], [-.15, 1.33, -.17, .15, 1.88, .2], lod ? .018 : .0085, 2)];
  const P = [], N = [], I = [], S = [], W = [], K = []; let o = 0;
  for (const m of list) { for (const v of m.pos) P.push(v); for (const v of m.nor) N.push(v); for (const v of m.idx) I.push(v + o); for (const v of m.si) S.push(v); for (const v of m.sw) W.push(v); const n = m.pos.length / 3; for (let i = 0; i < n; i++) K.push(m.kind); o += n; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(S, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(W, 4)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1));
  g.setIndex(I); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 1.4); g.boundingBox = new THREE.Box3(new THREE.Vector3(-1, -.5, -1), new THREE.Vector3(1, 2.2, 1));
  return (geos[key] = g);
}

const FX_PARS = `varying vec3 vB; varying float vK; uniform vec3 uSkin, uTop, uTop2, uBot, uShoe, uHairC, uIris; uniform vec4 uSty; uniform float uSplat; float gRgh;`;
const FX_COLOR = `
  { vec3 b = vB; float ax = abs(b.x), wr = nz(b.xy * 2.3).r, fine = nz(b.xy * 21. + b.z * 9.).g; vec3 c = uSkin; gRgh = .52; float k = floor(vK + .5);
  if (k == 2.) { float s = nz(vec2(b.x * 26. + b.z * 14., b.y * 1.6)).a; c = uHairC * (.5 + 1.0 * s); gRgh = .42; }
  else if (k == 3.) { c = uSkin * (.93 + .12 * wr); }
  else if (k == 1.) {
    c *= .9 + .16 * wr; vec2 f = vec2(ax, b.y); float front = step(.03, b.z);
    c = mix(c, c * vec3(1.16, .82, .78), .55 * exp(-dot(f - vec2(.045, 1.64), f - vec2(.045, 1.64)) * 1500.) * front);
    c = mix(c, c * vec3(1.12, .82, .8), exp(-dot(b - vec3(0., 1.646, .11), b - vec3(0., 1.646, .11)) * 4500.));
    vec2 lp = vec2(b.x / .0245, (b.y - 1.6115) / (.0085 * (1.12 - .3 * abs(b.x) / .0245))); float lip = smoothstep(1.12, .85, length(lp)) * step(.066, b.z); c = mix(c, c * vec3(1.02, .56, .58), lip * (.55 + .4 * uSty.w)); c *= 1. - .6 * lip * smoothstep(.0014, .0004, abs(b.y - 1.6112)); gRgh = mix(gRgh, .3, lip);
    float br = smoothstep(.0052, .003, abs(b.y - (1.7035 - 9. * (ax - .034) * (ax - .034) - .1 * max(0., ax - .036)))) * smoothstep(.012, .016, ax) * smoothstep(.053, .046, ax) * front; c = mix(c, uHairC * .55, br * .88);
    float ed = length(b - vec3(sign(b.x) * .032, 1.678, .0755));
    if (ed < .0153 && b.z > .076) { vec2 e = vec2(b.x - sign(b.x) * .0315, b.y - 1.678); float r = length(e); c = vec3(.5, .47, .45); c = mix(c, uIris, smoothstep(.0062, .0054, r)); c = mix(c, vec3(.01), smoothstep(.0033, .0025, r)); c *= 1. - .85 * smoothstep(.0030, .0052, abs(e.y + .0008) + .2 * abs(e.x)); gRgh = .08; }
    else { float li = exp(-pow((length((f - vec2(.032, 1.6785)) * vec2(1., 1.75)) - .0155) * 520., 2.)) * front; c *= 1. - li * (.45 + .3 * uSty.w) ; }
    c *= mix(1., .82 + .3 * fine, (1. - uSty.w) * smoothstep(1.63, 1.6, b.y) * step(.0, b.z) * .8);
    if (b.y < 1.515) { c = mix(uTop, uTop * .8, step(uSty.x, .3)); gRgh = .92; }
  } else {
    float t = (ax - ${SH[0].toFixed(3)}) * ${AD[0].toFixed(4)} + (b.y - ${SH[1].toFixed(3)}) * ${AD[1].toFixed(4)}; bool arm = t > .05 && b.y > .97 && ax > .2;
    float fold = nz(vec2(b.x * 1.9 + b.z, b.y * 3.7)).a; float neckl = 1.487 + (uSty.x < .3 ? -.028 : 0.) - (b.z > 0. ? .06 * uSty.w * smoothstep(.09, 0., ax) : 0.);
    if (b.y > neckl && ax < .095) { c = uSkin * (.93 + .1 * wr); }
    else if (arm || b.y > .985) { c = uTop; gRgh = .9;
      if (arm && t > uSty.x) { c = uSkin * (.93 + .1 * wr); gRgh = .52; } else {
        if (arm && t > uSty.x - .012) c *= .78;
        if (uSty.z > .5 && uSty.z < 1.5) { c = mix(c, uTop2, step(.5, fract(b.y * 11.))); }
        else if (uSty.z > 1.5 && uSty.z < 2.5 && b.z > 0. && ax < .036 + .02 * (b.y - 1.) && !arm) { c = uTop2; }
        else if (uSty.z > 2.5 && uSty.z < 3.5) { c = mix(c, uTop2, .75 * step(.62, nz(b.xy * 3.1 + b.z * 2.).r)); }
        else if (uSty.z > 3.5 && !arm && b.z > 0.) { vec2 h = (vec2(b.x, b.y - 1.32)) / vec2(.055, .06); float H = step(abs(h.y), 1.) * step(abs(abs(h.x) - .72), .28) + step(abs(h.y), .2) * step(abs(h.x), .72); H = max(H, step(abs(abs(h.y) - .9), .1) * step(abs(abs(h.x) - .72), .42)); c = mix(c, uTop2, min(H, 1.)); }
        c *= (.78 + .4 * fold) * (.94 + .12 * fine); if (b.y < 1.0 && !arm) c *= .7; } }
    else if (b.y < .098) { c = uShoe * (.85 + .2 * fine); gRgh = .55; if (b.y < .024) c = vec3(.72); else if (b.z > .02 && ax > .09 && ax < .135 && fract(b.z * 45.) > .6 && b.y > .06) c = vec3(.75); }
    else if (b.y < uSty.y) { c = uSkin * (.93 + .1 * wr); if (b.y < .16) c = vec3(.8); }
    else { c = uBot * (.72 + .5 * fold) * (.9 + .2 * fine); gRgh = .92; if (b.y > .955) c = mix(c, vec3(.05, .035, .025), .85); if (abs(ax - .1) < .002) c *= .75; if (b.y < uSty.y + .02) c *= .8; }
  }
  float sp = smoothstep(.62, .66, nz(b.xy * 1.35 + uSplat * 3.7).a) * step(.01, uSplat); c = mix(c, vec3(.55, .01, .05), sp); gRgh = mix(gRgh, .2, sp);
  diffuseColor.rgb = c; }`;
const FX = {
  key: 'human', vpars: 'attribute float aKind; varying vec3 vB; varying float vK;', vmain: 'vB = position; vK = aKind;', pars: FX_PARS, color: FX_COLOR, rough: 'roughnessFactor = gRgh;',
  normal: `{ float sk = step(.6, gRgh); vec3 q = vB * vec3(5.2, 7.5, 5.); float a = nz(q.xy + q.z).a, bx = nz(q.xy + q.z + vec2(.02, 0.)).a, by = nz(q.xy + q.z + vec2(0., .02)).a; normal = normalize(normal + sk * (vec3(a - bx, a - by, 0.)) * 1.5); }`,
  emit: `{ float rim = pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 3.); totalEmissiveRadiance += diffuseColor.rgb * rim * (uHor * .35 + uSunCol * .1 * max(0., dot(gDir, uSun))); if (gRgh < .6 && vK > .5) totalEmissiveRadiance += diffuseColor.rgb * vec3(.10, .03, .02) * uSunCol; }`,
};

const col = h => new THREE.Color(h);
export const SKINS = [0xe8b894, 0xd19a74, 0xa86f4a, 0x7c4c30, 0x53301e, 0xf0cdb0], HAIRC = [0x17100c, 0x2e1c10, 0x5a3a1e, 0xb08648, 0x0a0a0c, 0x6e2a14, 0x8a8a8a];
const rp = a => a[Math.floor(Math.random() * a.length)];
export function randomLook() {
  const female = Math.random() < .5, warm = Math.random();
  return { female, skin: rp(SKINS), hair: rp(HAIRC), style: female ? rp(['long', 'long', 'bun', 'curly', 'cap']) : rp(['short', 'short', 'swept', 'curly', 'cap']),
    top: rp([0xa51c30, 0x24355e, 0xeae6dc, 0x1f1f1f, 0x3a7a78, 0xe0703a, 0xe86a92, 0x5b7fa8, 0x7a4c8a, 0xd8c23a, 0x2f5d45, 0xffffff]), top2: rp([0xffffff, 0x111111, 0xffc46b, 0x9fe0d8, 0xa51c30]), bottom: rp([0x25334d, 0x39517a, 0x1c1c20, 0x6d5d45, 0xc9bda2, 0x55606a]), shoe: rp([0xe8e8e8, 0x1a1a1a, 0xa51c30, 0x7a5a3a]),
    sleeve: warm < .55 ? .15 : warm < .7 ? .04 : .6, legs: warm < .45 ? .56 : 0, pattern: rp([0, 0, 1, 2, 3, 4]) };
}
export function makeHuman(o = {}) {
  o = { ...randomLook(), ...o };
  const u = { uSkin: { value: col(o.skin) }, uTop: { value: col(o.top) }, uTop2: { value: col(o.top2) }, uBot: { value: col(o.bottom) }, uShoe: { value: col(o.shoe) }, uHairC: { value: col(o.hair) }, uIris: { value: col(rp([0x3a2210, 0x4a6a80, 0x3d5a34, 0x1c120a])) }, uSty: { value: new THREE.Vector4(o.sleeve, o.legs, o.pattern, o.female ? 1 : 0) }, uSplat: { value: 0 } };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .8 }); mat.userData.fx = { ...FX, uniforms: u };
  const bones = BONES.map(([n]) => { const b = new THREE.Bone(); b.name = n; return b; }), B = {};
  BONES.forEach(([n, p, j], i) => { B[n] = bones[i]; if (p < 0) bones[i].position.set(...j); else { const q = BONES[p][2]; bones[i].position.set(j[0] - q[0], j[1] - q[1], j[2] - q[2]); bones[p].add(bones[i]); } });
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body); body.add(bones[0]);
  const h = o.female ? .955 : 1; body.scale.setScalar(h * (o.scale || 1)); body.updateMatrixWorld(true);
  const inv = BONES.map(([, , j]) => new THREE.Matrix4().makeTranslation(-j[0], -j[1], -j[2])), skel = new THREE.Skeleton(bones, inv);
  const meshes = [0, 1].map(l => { const m = new THREE.SkinnedMesh(geometry(!!o.female, o.style, l), mat); m.bindMode = 'attached'; m.bind(skel, new THREE.Matrix4()); m.castShadow = m.receiveShadow = true; m.frustumCulled = true; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .9, 0), 1.6); body.add(m); return m; });
  meshes[0].visible = false;
  const p = { g, body, B, u, mat, meshes, look: o, phase: Math.random() * 6, t: Math.random() * 10, k: {}, lod: d => { meshes[0].visible = d < 16; meshes[1].visible = d >= 16; meshes[1].castShadow = d < 60; }, setTop: c => u.uTop.value.set(c), dispose() { mat.dispose(); skel.dispose(); g.removeFromParent(); } };
  p.held = new THREE.Group(); p.held.position.set(-(AD[0] * .07), AD[1] * .07, .0); B.handR.add(p.held);
  return p;
}

/* pose: mode = walk | air | swim | drive | bike | aim | down | hands | cower | talk */
const RELAX = .5; // brings the bind pose's raised arms down to the sides
export function pose(p, dt, { speed = 0, mode = 'walk', aim = 0, punch = 0, steer = 0, down = 0, think = false } = {}) {
  p.t += dt; const b = p.B, t = p.t, run = clamp((speed - 1.8) / 4.5, 0, 1), mv = clamp(speed / 1.2, 0, 1);
  p.phase += dt * speed * mix(4.3, 1.75, run); const f = p.phase, K = 1 - Math.exp(-dt * 14), T = {};
  const set = (n, x, y = 0, z = 0) => { T[n] = [x, y, z]; };
  for (const s of ['L', 'R']) {
    const k = s === 'L' ? 1 : -1, ph = f + (s === 'L' ? 0 : Math.PI), A = mix(.42, .85, run) * mv, sn = Math.sin(ph);
    set('thigh' + s, -A * sn - .12 * run - .02, 0, k * .015); set('shin' + s, .06 + mv * (mix(.95, 1.75, run) * Math.pow(Math.max(0, Math.cos(ph + .45)), 1.4) + .14 * Math.max(0, -Math.cos(ph)))); set('foot' + s, mv * (.32 * Math.max(0, -Math.sin(ph - .5)) - .14 * Math.max(0, sn)));
    set('arm' + s, A * .75 * sn + .04 + (1 - mv) * Math.sin(t * 1.1 + k) * .025, 0, -k * (RELAX - .04 * run)); set('fore' + s, -mix(.18, 1.45, run) - mv * .18 * Math.max(0, -sn), 0, k * .1 * run); set('hand' + s, -.1, 0, 0);
  }
  let hy = .96 - .012 * mv + Math.abs(Math.cos(f)) * mix(.022, .055, run) * mv - .02 * run, hx = mix(0, .06, run), lie = 0;
  set('hips', hx, Math.sin(f) * .09 * mv, Math.cos(f) * .035 * mv); set('spine', .03 + .1 * run, -Math.sin(f) * .08 * mv); set('chest', .02 + Math.sin(t * 1.5) * .012, -Math.sin(f) * .13 * mv); set('neck', -.04 - .06 * run); set('head', -.02 - .08 * run, Math.sin(t * .37) * .12 * (1 - run));
  if (mode === 'air') { set('thighL', -.75); set('shinL', .95); set('thighR', .15); set('shinR', .7); set('armL', -.5, 0, .15); set('armR', -.4, 0, -.15); }
  else if (mode === 'swim') { lie = 1.15; for (const [s, q] of [['L', 0], ['R', Math.PI]]) { set('arm' + s, -Math.PI + ((t * 3.4 + q) % 6.283) * -1, 0, 0); set('fore' + s, -.3); set('thigh' + s, Math.sin(t * 7 + q) * .3); set('shin' + s, .3); } set('head', -.7); hy = .75; }
  else if (mode === 'drive') { hy = .62; set('hips', -.28); set('spine', .06); set('chest', .1, 0, -steer * .05); set('neck', .1); set('head', .06, steer * .3); for (const s of ['L', 'R']) { const k = s === 'L' ? 1 : -1; set('thigh' + s, -1.22, 0, k * .1); set('shin' + s, .95); set('foot' + s, .1); set('arm' + s, -.95 + k * steer * .3, 0, -k * .52); set('fore' + s, -.62 - k * steer * .25); } }
  else if (mode === 'bike') { hy = 1.02; set('hips', .32); set('spine', .22); set('chest', .15); set('head', -.5); for (const s of ['L', 'R']) { const q = f + (s === 'L' ? 0 : Math.PI); set('thigh' + s, -1.25 + Math.sin(q) * .42); set('shin' + s, 1.35 + Math.sin(q + .9) * .42); set('foot' + s, -.1); set('arm' + s, -1.3, 0, s === 'L' ? -.42 : .42); set('fore' + s, -.35); } }
  if (aim > 0) { T.armR = [mix(T.armR[0], -1.52 - (p.aimPitch || 0), aim), mix(0, -.02, aim), mix(T.armR[2], .56, aim)]; T.foreR = [-.05, 0, 0]; T.handR = [0, 0, 0]; T.armL = [mix(T.armL[0], -1.42 - (p.aimPitch || 0), aim), mix(0, -.0, aim), mix(T.armL[2], -.98, aim)]; T.foreL = [-.22, 0, -.2 * aim]; T.chest = [T.chest[0], 0, 0]; T.head = [0, 0, 0]; }
  if (punch > 0) { const s = p.punchSide ? 'L' : 'R', k = s === 'L' ? 1 : -1, e = Math.sin(punch * Math.PI); T['arm' + s] = [-1.5 * e, 0, -k * (.5 + .1 * e)]; T['fore' + s] = [-1.9 * (1 - e) - .05, 0, 0]; T.chest = [.1, -k * .5 * e, 0]; const o = s === 'L' ? 'R' : 'L'; T['arm' + o] = [-.75, 0, k * .35]; T['fore' + o] = [-2.1, 0, 0]; }
  if (mode === 'hands') for (const s of ['L', 'R']) { const k = s === 'L' ? 1 : -1; set('arm' + s, -.2, 0, k * 1.55); set('fore' + s, -.3, 0, k * .9); }
  if (mode === 'cower') { hy = .55; set('hips', .25); set('spine', .35); set('head', .4); for (const s of ['L', 'R']) { const k = s === 'L' ? 1 : -1; set('thigh' + s, -1.75); set('shin' + s, 2.1); set('foot' + s, -.3); set('arm' + s, -2.4, 0, -k * .2); set('fore' + s, -1.9, 0, 0); } }
  if (mode === 'talk') { set('armR', -.35 + Math.sin(t * (think ? 7 : 1.7)) * (think ? .25 : .1), 0, .4); set('foreR', -1.2 + Math.sin(t * 2.3) * .2); }
  if (down > 0) { lie = -1.52 * Math.min(1, down * 1.25); hy = mix(hy, .14, Math.min(1, down)); for (const s of ['L', 'R']) { const k = s === 'L' ? 1 : -1; set('arm' + s, -.2 * k, 0, k * (.55 + .35 * (k > 0))); set('fore' + s, -.5); set('thigh' + s, k > 0 ? -.35 : .05, 0, k * .16); set('shin' + s, k > 0 ? .7 : .1); } set('head', 0, .6); set('spine', 0); set('chest', 0); set('hips', 0, .2, 0); }
  for (const n in T) { const r = b[n].rotation, q = T[n], kk = punch > 0 ? Math.min(1, K * 2) : K; r.x += (q[0] - r.x) * (mode === 'swim' && /arm/.test(n) ? 1 : kk); r.y += (q[1] - r.y) * kk; r.z += (q[2] - r.z) * kk; }
  p.k.lie = (p.k.lie || 0) + (lie - (p.k.lie || 0)) * Math.min(1, K * .8); p.k.hy = (p.k.hy ?? hy) + (hy - (p.k.hy ?? hy)) * K;
  b.hips.position.y = p.k.hy; if (Math.abs(p.k.lie) > .001) b.hips.rotation.x = T.hips[0] + p.k.lie;
}
