// Everything planted around the city: trees, grass, street lamps and the light map they bake, crosswalks,
// traffic signals, knockable street furniture, plus particles, rain and skid marks.
import * as THREE from 'three';
import { U, ground } from './gfx.js';

const tex = (w, h, draw, srgb = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
const R = Math.random, rr = (a, b) => a + R() * (b - a);
const D = new THREE.Object3D();

function merge(list) { // [{g, m}] with the same attributes -> one geometry
  const P = [], N = [], T = [], I = []; let o = 0;
  for (const { g, m } of list) { const q = g.clone(); if (m) q.applyMatrix4(m); const n = q.attributes.position.count; P.push(...q.attributes.position.array); N.push(...q.attributes.normal.array); T.push(...(q.attributes.uv?.array || new Float32Array(n * 2))); const ix = q.index ? q.index.array : [...Array(n).keys()]; for (const v of ix) I.push(v + o); o += n; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); return g;
}
const M4 = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));
export { merge, M4 };

const LEAF_FX = (key, bend) => ({ key: 'leaf' + key, vpars: 'uniform float uTime;', vmain: `{ vec3 ip = vec3(instanceMatrix[3]); float w = sin(uTime * 1.3 + ip.x * .3 + ip.z * .2 + position.y * .6) + .5 * sin(uTime * 3.1 + position.x * 2. + ip.x); transformed.xz += w * ${bend}; transformed.y += .02 * sin(uTime * 4. + position.x * 5.); }`,
  normal: 'normal = normalize(vNormal);', color: 'diffuseColor.rgb *= .72 + .5 * nz(gWP.xz * .11 + gWP.y * .07).r;',
  emit: `{ float back = pow(max(dot(gDir, uSun), 0.), 3.); totalEmissiveRadiance += diffuseColor.rgb * (uSunCol * (.05 + .5 * back) + uHor * .10) * (1. - uNight * .7); }` });

export function buildTrees(scene, pts) {
  const leaf = tex(256, 256, (g, w, h) => { for (let i = 0; i < 130; i++) { const a = R() * 6.28, r = Math.sqrt(R()) * 104, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r; g.save(); g.translate(x, y); g.rotate(R() * 6.28); const v = rr(.55, 1.1); g.fillStyle = `rgb(${225 * v},${222 * v},${196 * v})`; g.beginPath(); g.ellipse(0, 0, rr(8, 15), rr(4.5, 7.5), 0, 0, 7); g.fill(); g.strokeStyle = 'rgba(255,255,220,.25)'; g.beginPath(); g.moveTo(-10, 0); g.lineTo(10, 0); g.stroke(); g.restore(); } });
  const bark = new THREE.MeshStandardMaterial({ color: 0x5b4a3c, roughness: .95 }); bark.userData.fx = { key: 'bark', color: 'diffuseColor.rgb *= .5 + .9 * nz(vec2(atan(gWP.x, gWP.z) * 3. + gWP.x * 2.2, gWP.y * .35)).b;' };
  const lm = new THREE.MeshStandardMaterial({ map: leaf, alphaTest: .45, side: THREE.DoubleSide, roughness: .75 }); lm.userData.fx = LEAF_FX('', '.012 * max(0., position.y - 2.)');
  const crown = (n, size, seed) => { // leaf cards scattered over a few overlapping blobs, lit as if the crown were one soft volume
    const blobs = []; for (let i = 0; i < 9; i++) { const a = i * 2.4 + seed, q = i / 8; blobs.push([Math.cos(a) * 1.75 * Math.sin(q * 2.6 + .3), 4.6 + q * 3.9, Math.sin(a) * 1.75 * Math.sin(q * 2.6 + .3), rr(1.25, 1.9)]); }
    const P = [], N = [], T = [], I = []; const v = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < n; i++) { const b = blobs[i % 9], u = R() * 2 - 1, a = R() * 6.28, s = Math.sqrt(1 - u * u), rad = b[3] * rr(.72, 1.05), c = [b[0] + Math.cos(a) * s * rad, b[1] + u * rad * .85, b[2] + Math.sin(a) * s * rad]; q.setFromEuler(e.set(R() * 6, R() * 6, R() * 6)); const nn = new THREE.Vector3(c[0], (c[1] - 5.9) * .95 + .5, c[2]).normalize(), sz = size * rr(.75, 1.25), o = P.length / 3; for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { v.set(x * sz, y * sz, 0).applyQuaternion(q); P.push(c[0] + v.x, c[1] + v.y, c[2] + v.z); N.push(nn.x, nn.y, nn.z); T.push((x + 1) / 2, (y + 1) / 2); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); return g; };
  const trunk = lo => { const l = [{ g: new THREE.CylinderGeometry(.16, .3, 4.6, lo ? 5 : 9), m: M4(0, 2.3, 0) }]; if (!lo) for (let i = 0; i < 5; i++) l.push({ g: new THREE.CylinderGeometry(.05, .13, 3, 5), m: M4(0, 0, 0, 0, i * 1.26, 0).multiply(M4(.75, 5.0 + i * .15, 0, 0, 0, -.62)) }); return merge(l); };
  const N = pts.length, sets = [0, 1].map(v => ({ near: [new THREE.InstancedMesh(trunk(0), bark, 260), new THREE.InstancedMesh(crown(200, .62, v), lm, 260)], far: [new THREE.InstancedMesh(trunk(1), bark, N), new THREE.InstancedMesh(crown(34, 1.35, v + 5), lm, N)] }));
  const c = new THREE.Color(), items = pts.map(([x, z], i) => { const s = rr(.72, 1.28); D.position.set(x, 0, z); D.rotation.set(0, R() * 6, 0); D.scale.set(s * rr(.85, 1.15), s, s * rr(.85, 1.15)); D.updateMatrix(); const k = R(); if (k < .34) c.setHSL(rr(.2, .27), rr(.35, .5), rr(.2, .3)); else if (k < .62) c.setHSL(rr(.105, .14), rr(.7, .9), rr(.34, .46)); else if (k < .86) c.setHSL(rr(.05, .085), rr(.7, .9), rr(.28, .4)); else c.setHSL(rr(.985, 1.02), rr(.65, .85), rr(.2, .3)); return { x, z, v: i & 1, m: D.matrix.clone(), c: c.clone() }; });
  for (const s of sets) for (const m of [...s.near, ...s.far]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; if (m.material === lm) m.setColorAt(0, c); scene.add(m); }
  for (const s of sets) s.far[1].receiveShadow = false;
  let lx = 1e9, lz = 1e9;
  return (x, z, range = 900) => { // re-sort trees into detailed and distant sets as the player moves
    if (Math.hypot(x - lx, z - lz) < 9) return; lx = x; lz = z;
    const n = [[0, 0], [0, 0]];
    for (const t of items) { const d = Math.hypot(t.x - x, t.z - z); if (d > range) continue; const s = sets[t.v], near = d < 62 && n[t.v][0] < 260, set = near ? s.near : s.far, i = n[t.v][near ? 0 : 1]++; set[0].setMatrixAt(i, t.m); set[1].setMatrixAt(i, t.m); set[1].setColorAt(i, t.c); }
    sets.forEach((s, v) => { for (const [k, q] of [[0, s.near], [1, s.far]]) for (const m of q) { m.count = n[v][k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } });
  };
}

export function buildGrass(scene, mask, rect, count) {
  const RAD = 34, g = new THREE.BufferGeometry(), P = [], N = [], I = [];
  for (let b = 0; b < 4; b++) { const a = b * 1.7, ox = Math.cos(a * 3) * .09, oz = Math.sin(a * 3) * .09, h = .13 + b * .035, cx = Math.cos(a), cz = Math.sin(a), o = P.length / 3; P.push(ox - cx * .013, 0, oz - cz * .013, ox + cx * .013, 0, oz + cz * .013, ox + cz * .05, h, oz - cx * .05); for (let k = 0; k < 3; k++) N.push(0, 1, 0); I.push(o, o + 1, o + 2); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);
  const uC = { value: new THREE.Vector2() }, m = new THREE.MeshStandardMaterial({ color: 0x6f9a3e, roughness: .8, side: THREE.DoubleSide });
  m.userData.fx = { key: 'blades', uniforms: { uGC: uC, uGM: { value: mask }, uGR: { value: rect } }, vpars: 'uniform vec2 uGC; uniform sampler2D uGM; uniform vec4 uGR; uniform float uTime; varying float vHt;',
    vmain: `{ vec2 o = instanceMatrix[3].xz, w = uGC + mod(o - uGC + ${RAD}., ${RAD * 2}.) - ${RAD}.; float mk = step(.6, texture2D(uGM, (w - uGR.xy) / uGR.zw).r) * smoothstep(${RAD}., ${RAD - 12}., distance(w, uGC)); float hs = fract(sin(dot(o, vec2(12.9, 78.2))) * 43758.5); vHt = position.y / .24; float an = hs * 6.28; transformed.xz = mat2(cos(an), -sin(an), sin(an), cos(an)) * transformed.xz * (1. + hs); transformed.y *= (.45 + 1.0 * hs) * mk; transformed.xz = transformed.xz * mk + w - o; transformed.x += sin(uTime * 1.7 + w.x * .4 + w.y * .3) * .05 * vHt * mk; }`,
    pars: 'varying float vHt;', normal: 'normal = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);', color: 'diffuseColor.rgb *= mix(vec3(.35, .42, .3), vec3(1.25, 1.12, .8), vHt) * (.6 + .7 * nz(gWP.xz * .05).r);' };
  const im = new THREE.InstancedMesh(g, m, 52000); for (let i = 0; i < 52000; i++) { D.position.set(rr(-RAD, RAD), .015, rr(-RAD, RAD)); D.rotation.set(0, 0, 0); D.scale.set(1, 1, 1); D.updateMatrix(); im.setMatrixAt(i, D.matrix); }
  im.frustumCulled = false; im.receiveShadow = true; im.count = count; im.visible = count > 0; scene.add(im);
  return { mesh: im, move(x, z) { uC.value.set(x, z); }, setCount(n) { im.count = n; im.visible = n > 0; } };
}

/* ---- street lamps, neon and the top-down light map ---- */
export function buildLamps(scene, lamps, lanterns, glows, B) {
  const iron = new THREE.MeshStandardMaterial({ color: 0x23262a, roughness: .5, metalness: .6 });
  const bulb = new THREE.MeshStandardMaterial({ color: 0xfff1d8, roughness: .4, emissive: 0xffc98a, emissiveIntensity: 1 }); bulb.userData.fx = { key: 'bulb', emit: 'totalEmissiveRadiance *= .04 + 13. * uNight;' };
  const coneM = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uNight: U.uNight, uHaze: U.uHaze }, vertexShader: 'varying float vY; varying vec3 vN, vV; void main(){ vY = uv.y; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.); vN = normalize(mat3(instanceMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: 'uniform float uNight, uHaze; varying float vY; varying vec3 vN, vV; void main(){ float e = pow(abs(dot(normalize(vN), normalize(vec3(vV.x, 0., vV.z)))), 2.); gl_FragColor = vec4(vec3(1., .72, .42) * e * vY * vY * uNight * uHaze * .05, 0.); }' });
  const put = (geo, mat, list, y = 0) => { if (!list.length) return; const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach(([x, z, a], i) => { D.position.set(x, y, z); D.rotation.set(0, a || 0, 0); D.scale.set(1, 1, 1); D.updateMatrix(); m.setMatrixAt(i, D.matrix); }); m.castShadow = mat === iron; m.frustumCulled = false; scene.add(m); return m; };
  // cobra-head lamps: the arm points along +x of the instance, over the road
  put(merge([{ g: new THREE.CylinderGeometry(.06, .1, 7.6, 7), m: M4(0, 3.8, 0) }, { g: new THREE.CylinderGeometry(.04, .05, 2, 6), m: M4(.95, 7.75, 0, 0, 0, -1.35) }, { g: new THREE.BoxGeometry(.75, .11, .27), m: M4(2.15, 7.95, 0) }, { g: new THREE.CylinderGeometry(.17, .2, .5, 8), m: M4(0, .25, 0) }]), iron, lamps);
  put(merge([{ g: new THREE.BoxGeometry(.58, .05, .2), m: M4(2.17, 7.88, 0) }]), bulb, lamps);
  const cg = new THREE.CylinderGeometry(.2, 3.4, 7.7, 20, 1, true); cg.translate(2.15, 4.0, 0); const cones = put(cg, coneM, lamps); if (cones) cones.renderOrder = 5;
  put(merge([{ g: new THREE.CylinderGeometry(.045, .075, 3.3, 7), m: M4(0, 1.65, 0) }, { g: new THREE.CylinderGeometry(.14, .17, .4, 8), m: M4(0, .2, 0) }, { g: new THREE.ConeGeometry(.24, .2, 6), m: M4(0, 3.88, 0) }, { g: new THREE.CylinderGeometry(.13, .08, .06, 6), m: M4(0, 3.32, 0) }]), iron, lanterns);
  put(new THREE.CylinderGeometry(.17, .11, .44, 6), bulb, lanterns, 3.57);
  const W = 2048, H = 2048, w = B.maxX - B.minX, h = B.maxZ - B.minZ, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter';
  const splat = (x, z, r, cr, cg2, cb, a) => { const px = (x - B.minX) / w * W, py = (z - B.minZ) / h * H, R1 = r / w * W, R2 = r / h * H; g.save(); g.translate(px, py); g.scale(1, R2 / R1); const q = g.createRadialGradient(0, 0, 0, 0, 0, R1); q.addColorStop(0, `rgba(${cr},${cg2},${cb},${a})`); q.addColorStop(.3, `rgba(${cr},${cg2},${cb},${a * .55})`); q.addColorStop(1, `rgba(${cr},${cg2},${cb},0)`); g.fillStyle = q; g.fillRect(-R1, -R1, R1 * 2, R1 * 2); g.restore(); };
  for (const [x, z, a] of lamps) splat(x + Math.cos(a) * 2.1, z - Math.sin(a) * 2.1, 15, 255, 176, 104, .62);
  for (const [x, z] of lanterns) splat(x, z, 10, 255, 190, 120, .52);
  for (const [x, z, r, col, a] of glows) splat(x, z, r, col[0], col[1], col[2], a);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; U.uLamp.value = t; U.uLampRect.value.set(B.minX, B.minZ, w, h);
}

/* ---- traffic signals ---- */
export function buildSignals(scene, nodes) { // nodes: [{x, z, poles: [[x, z, angle, axis]], phase}]
  const poles = nodes.flatMap(n => n.poles.map(p => ({ n, p }))); if (!poles.length) return () => {};
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2c2e, roughness: .5, metalness: .5 }), yel = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: .5 });
  const pm = new THREE.InstancedMesh(merge([{ g: new THREE.CylinderGeometry(.07, .1, 6, 7), m: M4(0, 3, 0) }, { g: new THREE.CylinderGeometry(.045, .06, 3.6, 6), m: M4(1.8, 5.85, 0, 0, 0, Math.PI / 2) }]), iron, poles.length), hm = new THREE.InstancedMesh(merge([{ g: new THREE.BoxGeometry(.36, 1.05, .28), m: M4(3.4, 5.6, 0) }, { g: new THREE.BoxGeometry(.3, .95, .26), m: M4(0, 3.1, -.15) }]), yel, poles.length);
  const lm = new THREE.MeshBasicMaterial({ color: 0xffffff }), bulbs = [0, 1, 2].map(k => new THREE.InstancedMesh(merge([{ g: new THREE.CircleGeometry(.115, 12), m: M4(3.4, 5.93 - k * .33, -.15, 0, Math.PI) }, { g: new THREE.CircleGeometry(.1, 12), m: M4(0, 3.4 - k * .3, -.29, 0, Math.PI) }]), lm, poles.length));
  poles.forEach(({ p }, i) => { D.position.set(p[0], 0, p[1]); D.rotation.set(0, p[2], 0); D.scale.set(1, 1, 1); D.updateMatrix(); for (const m of [pm, hm, ...bulbs]) m.setMatrixAt(i, D.matrix); });
  for (const m of [pm, hm, ...bulbs]) { m.frustumCulled = false; m.castShadow = m === pm; scene.add(m); }
  const ON = [new THREE.Color(9, .35, .2), new THREE.Color(8, 4, .3), new THREE.Color(.3, 7, 2.6)], OFF = [new THREE.Color(.06, .01, .01), new THREE.Color(.06, .04, .01), new THREE.Color(.01, .05, .03)]; let last = -1;
  return t => { const s = Math.floor(t * 2); if (s === last) return; last = s; poles.forEach(({ n, p }, i) => { const st = signalState(n, p[3], t); for (let k = 0; k < 3; k++) bulbs[k].setColorAt(i, (k === st ? ON : OFF)[k]); }); for (const b of bulbs) b.instanceColor.needsUpdate = true; };
}
export function signalState(n, axis, t) { const c = (t + n.phase) % 22, a = c < 11 ? 0 : 1, q = c % 11; return a !== axis ? 0 : q < 7.5 ? 2 : q < 9.5 ? 1 : 0; } // 0 red, 1 amber, 2 green

/* ---- knockable street furniture ---- */
export function buildProps(scene, list) { // [{x, z, k}] k: 0 bin, 1 hydrant, 2 post box, 3 cone
  const cols = [0x2d4a3a, 0xc8301e, 0x1f3f8a, 0xe8641c], geo = [
    merge([{ g: new THREE.CylinderGeometry(.27, .23, .85, 12), m: M4(0, .43, 0) }, { g: new THREE.SphereGeometry(.28, 12, 6, 0, 6.29, 0, 1.57), m: M4(0, .85, 0) }]),
    merge([{ g: new THREE.CylinderGeometry(.11, .13, .55, 10), m: M4(0, .28, 0) }, { g: new THREE.SphereGeometry(.13, 10, 6), m: M4(0, .57, 0) }, { g: new THREE.CylinderGeometry(.06, .06, .4, 8), m: M4(0, .4, 0, 0, 0, 1.57) }, { g: new THREE.CylinderGeometry(.18, .18, .05, 10), m: M4(0, .03, 0) }]),
    merge([{ g: new THREE.BoxGeometry(.52, .85, .5), m: M4(0, .62, 0) }, { g: new THREE.CylinderGeometry(.26, .26, .5, 14), m: M4(0, 1.04, 0, 1.57) }, { g: new THREE.BoxGeometry(.44, .2, .42), m: M4(0, .1, 0) }]),
    merge([{ g: new THREE.ConeGeometry(.16, .6, 14), m: M4(0, .33, 0) }, { g: new THREE.BoxGeometry(.36, .04, .36), m: M4(0, .02, 0) }])];
  const by = [0, 1, 2, 3].map(k => list.filter(p => p.k === k)), im = by.map((l, k) => { const m = new THREE.InstancedMesh(geo[k], new THREE.MeshStandardMaterial({ color: cols[k], roughness: .45, metalness: k < 3 ? .3 : 0 }), Math.max(1, l.length)); m.count = l.length; l.forEach((p, i) => { p.i = i; p.m = m; p.y = 0; p.a = R() * 6; place(p); }); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m; });
  function place(p) { D.position.set(p.x, p.y, p.z); D.rotation.set(p.rx || 0, p.a, p.rz || 0); D.scale.set(1, 1, 1); D.updateMatrix(); p.m.setMatrixAt(p.i, D.matrix); p.m.instanceMatrix.needsUpdate = true; }
  const fly = new Set();
  return { list, hit(p, vx, vz) { if (p.down) return false; p.down = true; p.vx = vx * 1.1; p.vz = vz * 1.1; p.vy = 2.5 + Math.hypot(vx, vz) * .22; p.wr = rr(-6, 6); fly.add(p); return true; },
    update(dt) { for (const p of fly) { p.vy -= 14 * dt; p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt; p.rx = (p.rx || 0) + p.wr * dt; p.rz = (p.rz || 0) + p.wr * .7 * dt; if (p.y < .15) { p.y = .15; p.vy = Math.abs(p.vy) * .35; p.vx *= .6; p.vz *= .6; p.wr *= .6; if (Math.hypot(p.vx, p.vz) < .3) { p.rx = 1.57; p.y = .2; fly.delete(p); } } place(p); } } };
}

/* ---- particles: pre-multiplied, so one pool does smoke, sparks, fire and confetti ---- */
export function makeParticles(scene, N = 700) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const A = new Float32Array(N * 4), C = new Float32Array(N * 4), a = new THREE.InstancedBufferAttribute(A, 4), c = new THREE.InstancedBufferAttribute(C, 4); a.setUsage(THREE.DynamicDrawUsage); c.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aP', a); g.setAttribute('aC', c);
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uNoise: U.uNoise }, vertexShader: 'attribute vec4 aP, aC; varying vec2 vU; varying vec4 vC; varying float vS; void main(){ vU = position.xy; vC = aC; vS = aP.w + float(gl_InstanceID); vec4 p = viewMatrix * vec4(aP.xyz, 1.); p.xy += position.xy * aP.w; gl_Position = projectionMatrix * p; }', fragmentShader: 'uniform sampler2D uNoise; varying vec2 vU; varying vec4 vC; varying float vS; void main(){ float d = length(vU), n = texture2D(uNoise, vU * .16 + vS * .137).r; float a = smoothstep(1., .15, d + (n - .5) * .7 * step(.05, vC.a)); gl_FragColor = vec4(vC.rgb * a, vC.a * a); }' });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 20; scene.add(mesh); const P = []; g.instanceCount = 0;
  return {
    add(o) { if (P.length >= N) P.shift(); P.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0, drag: 1, s0: .1, s1: .1, r: 1, gr: 1, b: 1, a: 0, life: 1, t: 0, ...o }); },
    smoke(x, y, z, s = .4, v = .5, a = .3, l = .5) { this.add({ x, y, z, vx: rr(-.6, .6), vy: rr(.3, 1) + v, vz: rr(-.6, .6), s0: s * .5, s1: s * 3.4, r: l * a, gr: l * a, b: l * a * 1.05, a, life: rr(.8, 1.8), drag: 1.5 }); },
    spark(x, y, z, n = 8, p = 5) { for (let i = 0; i < n; i++) this.add({ x, y, z, vx: rr(-p, p), vy: rr(0, p), vz: rr(-p, p), g: 12, s0: .035, s1: .01, r: 14, gr: 7, b: 2, life: rr(.2, .6) }); },
    boom(x, y, z) { for (let i = 0; i < 26; i++) this.add({ x, y: y + .5, z, vx: rr(-7, 7), vy: rr(0, 8), vz: rr(-7, 7), s0: .8, s1: rr(2, 3.6), r: rr(6, 12), gr: rr(1.6, 4.5), b: rr(.2, 1), a: .25, life: rr(.3, .7), drag: 2.5 }); for (let i = 0; i < 26; i++) this.add({ x: x + rr(-1, 1), y: y + rr(0, 2), z: z + rr(-1, 1), vx: rr(-3, 3), vy: rr(1.5, 5), vz: rr(-3, 3), s0: 1, s1: rr(3, 6), r: .035, gr: .032, b: .03, a: .6, life: rr(1.5, 3.6), drag: 1.3 }); this.spark(x, y + 1, z, 50, 15); },
    confetti(x, y, z, n = 40, p = 6) { for (let i = 0; i < n; i++) { const c = [[1, .05, .12], [1, .75, .15], [.1, .7, .8], [1, .3, .7], [1, 1, 1]][i % 5]; this.add({ x, y, z, vx: rr(-p, p), vy: rr(2, p * 1.6), vz: rr(-p, p), g: 5, s0: .055, s1: .05, r: c[0], gr: c[1], b: c[2], a: 1, life: rr(1, 2.6), drag: 1.8 }); } },
    splat(x, y, z, col) { for (let i = 0; i < 12; i++) this.add({ x, y, z, vx: rr(-3, 3), vy: rr(-.5, 3), vz: rr(-3, 3), g: 11, s0: .06, s1: .03, r: col[0], gr: col[1], b: col[2], a: 1, life: rr(.25, .55) }); },
    update(dt) { let n = 0; for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; p.t += dt; if (p.t > p.life) { P.splice(i, 1); continue; } const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k - p.g * dt; p.x += p.vx * dt; p.y = Math.max(.03, p.y + p.vy * dt); p.z += p.vz * dt; const q = p.t / p.life, f = Math.min(1, (1 - q) * 2.2) * Math.min(1, q * 12 + .3); A.set([p.x, p.y, p.z, p.s0 + (p.s1 - p.s0) * q], n * 4); C.set([p.r * f, p.gr * f, p.b * f, p.a * f], n * 4); n++; } g.instanceCount = n; a.needsUpdate = c.needsUpdate = true; },
  };
}

export function makeRain(scene) {
  const N = 2600, g = new THREE.InstancedBufferGeometry(), o = new Float32Array(N * 3); for (let i = 0; i < N * 3; i++) o[i] = R(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 3));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: U.uTime, uRain: U.uRain, uHor: U.uHor }, vertexShader: 'attribute vec3 aO; uniform float uTime; varying float vY; void main(){ vec3 b = vec3(26., 18., 26.), p = aO * b; p.y -= uTime * (15. + aO.x * 6.); p.x += uTime * 1.5; p = cameraPosition + mod(p - cameraPosition, b) - b * .5; vec3 r = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0])); p += r * position.x * .008 + vec3(-.04, .55, 0.) * position.y; vY = position.y; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }', fragmentShader: 'uniform float uRain; uniform vec3 uHor; varying float vY; void main(){ gl_FragColor = vec4((uHor * .8 + .12) * .3 * uRain * vY, 0.); }' });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.visible = false; scene.add(mesh); return mesh;
}

export function makeSkids(scene, N = 900) {
  const P = new Float32Array(N * 12), g = new THREE.BufferGeometry(), a = new THREE.BufferAttribute(P, 3), I = []; for (let i = 0; i < N; i++) I.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); g.setAttribute('position', a); g.setIndex(I);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: .5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })); mesh.frustumCulled = false; scene.add(mesh); let n = 0;
  return (x0, z0, x1, z1, w = .11) => { const L = Math.hypot(x1 - x0, z1 - z0); if (L < .02 || L > 3) return; const nx = -(z1 - z0) / L * w, nz = (x1 - x0) / L * w, y = .135; P.set([x0 + nx, y, z0 + nz, x0 - nx, y, z0 - nz, x1 - nx, y, z1 - nz, x1 + nx, y, z1 + nz], (n++ % N) * 12); a.needsUpdate = true; };
}
export { ground };
