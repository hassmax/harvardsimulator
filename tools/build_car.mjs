// Turns Khronos' "Car Concept" (CC-BY 4.0) into the game's sports car: assets/car.glb.
//   npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer
//   node tools/build_car.mjs path/to/CarConcept.gltf assets/car.glb
// Every part is baked to car space and merged by role (paint, glass, tail lights...), textures and logos are
// dropped, and the result is simplified into two levels of detail. Wheels are centred on their hub.
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import { quantize, prune, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';

const [src, out] = process.argv.slice(2);
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const inp = await io.read(src);
const role = (node, mat) => {
  if (/Paint 1/.test(mat)) return 'paint';
  if (/Paint 2/.test(mat)) return 'paint2';
  if (/Glass/.test(mat)) return 'glass';
  if (/Brakelight/.test(mat)) return 'tail';
  if (/Signallight/.test(mat)) return 'signal';
  if (/Headlight/.test(mat)) return 'head';
  if (/Mirror|Hardware|Disc/.test(mat)) return 'chrome';
  if (/Interior 3/.test(mat)) return 'leather';
  if (/Rim/.test(mat)) return 'rim';
  if (/Tire/.test(mat)) return 'tire';
  return 'black';
};
const SKIP = /Emblem|Wipers$|BrakePad|Pedal|License|DoorR0|DoorL0|SteeringBase|SeatsFrame2/;
const body = {}, wheel = {};
const add = (set, r, prim, m, flip) => {
  const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), I = prim.getIndices();
  const B = set[r] || (set[r] = { p: [], n: [], i: [] }), base = B.p.length / 3, v = [0, 0, 0];
  for (let k = 0; k < P.getCount(); k++) {
    P.getElement(k, v); B.p.push(m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]);
    N.getElement(k, v); const n = [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]], L = Math.hypot(...n) || 1;
    B.n.push(n[0] / L, n[1] / L, n[2] / L);
  }
  for (let k = 0; k < I.getCount(); k++) B.i.push(base + I.getScalar(k));
};
for (const n of inp.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh || SKIP.test(n.getName())) continue;
  let hub = null; for (let q = n; q; q = q.getParentNode()) if (/^Wheel(Front|Rear)[LR]$/.test(q.getName())) hub = q.getName();
  if (hub && hub !== 'WheelRearL') continue; // one wheel is enough, the game places four
  let M = n.getWorldMatrix();
  if (hub) { M = [...M]; let q = n; while (q.getName() !== hub) q = q.getParentNode(); const h = q.getWorldTranslation(); M[12] -= h[0]; M[13] -= h[1]; M[14] -= h[2]; }
  for (const p of mesh.listPrimitives()) add(hub ? wheel : body, role(n.getName(), p.getMaterial()?.getName() || ''), p, M);
}
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene();
doc.createExtension(KHRMeshQuantization).setRequired(true);
const mats = {};
let report = {};
function emit(name, set, targets, err) {
  const mesh = doc.createMesh(name);
  for (const [r, B] of Object.entries(set)) {
    const ratio = targets[r] ?? targets.default; if (!ratio) continue;
    const pos = new Float32Array(B.p), nor = new Float32Array(B.n);
    let idx = new Uint32Array(B.i);
    [idx] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, nor, 3, [.6, .6, .6], null, Math.floor(idx.length / 3 * ratio) * 3, err, []);
    if (idx.length / B.i.length > ratio * 1.6) [idx] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, Math.floor(B.i.length / 3 * ratio) * 3, .05);
    const map = new Map(), p = [], q = [], o = new Uint32Array(idx.length);
    idx.forEach((v, k) => { let t = map.get(v); if (t === undefined) { t = map.size; map.set(v, t); p.push(...pos.subarray(v * 3, v * 3 + 3)); q.push(...nor.subarray(v * 3, v * 3 + 3)); } o[k] = t; });
    report[`${name}.${r}`] = o.length / 3;
    const mat = mats[r] || (mats[r] = doc.createMaterial(r));
    mesh.addPrimitive(doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(q)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(map.size < 65535 ? new Uint16Array(o) : o).setBuffer(buf)));
  }
  scene.addChild(doc.createNode(name).setMesh(mesh));
}
emit('body0', body, { paint: .8, paint2: .5, glass: .6, black: .35, leather: .5, chrome: .5, default: 1 }, .004);
emit('wheel0', wheel, { rim: .22, chrome: .5, default: 1 }, .02);
emit('body1', body, { paint: .13, paint2: .08, glass: .12, black: .06, leather: .1, chrome: .1, default: .6 }, .03);
emit('wheel1', wheel, { rim: .025, chrome: .15, default: .5 }, .1);
await doc.transform(dedup({ propertyTypes: ['Accessor'] }), prune(), quantize({ quantizePosition: 14, quantizeNormal: 10 }));
await io.write(out, doc);
console.log(report);
