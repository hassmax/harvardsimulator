// Renderer: sky and time of day, cached two-cascade sun shadows, a global material patch (street-light map,
// aerial perspective, wetness), and an HDR post chain (AO, screen-space reflections, god rays, bloom, motion blur, grade).
import * as THREE from 'three';

export const U = { // uniforms shared by every material in the world
  uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
  uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
  uNight: { value: 0 }, uWet: { value: .12 }, uRain: { value: 0 }, uCloud: { value: .5 }, uHaze: { value: 1 },
  uLamp: { value: null }, uLampRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uNoise: { value: null },
  uFlash: { value: new THREE.Vector4(0, 0, 0, 0) },
};

/* ---------- tiling noise: r,a = fbm, g = grain, b = ridges ---------- */
function makeNoise(S = 256) {
  const R = [];
  let s = 77; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lat = n => { const a = new Float32Array(n * n); for (let i = 0; i < n * n; i++) a[i] = rnd(); return a; };
  const val = (L, n, x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const g = (i, j) => L[((j % n + n) % n) * n + ((i % n + n) % n)];
    return (g(xi, yi) * (1 - fx) + g(xi + 1, yi) * fx) * (1 - fy) + (g(xi, yi + 1) * (1 - fx) + g(xi + 1, yi + 1) * fx) * fy;
  };
  const fbm = (f0, oct, ridge) => {
    const o = new Float32Array(S * S); let amp = 1, tot = 0, f = f0;
    for (let k = 0; k < oct; k++) { const L = lat(f); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let v = val(L, f, x / S * f, y / S * f); if (ridge) v = 1 - Math.abs(v * 2 - 1); o[y * S + x] += v * amp; } tot += amp; amp *= .5; f *= 2; }
    let mn = 1e9, mx = -1e9; for (const v of o) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
    return o.map(v => (v - mn) / (mx - mn));
  };
  const a = fbm(4, 6), b = fbm(5, 5), c = fbm(6, 4, true), d = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = rnd() * 255; d[i * 4 + 2] = c[i] * 255; d[i * 4 + 3] = b[i] * 255; }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
U.uNoise.value = makeNoise();
{ const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); t.needsUpdate = true; U.uLamp.value = t; }

const SKY_GLSL = /* glsl */`
uniform vec3 uSun, uSunCol, uZen, uHor, uGlow; uniform float uTime, uNight, uCloud, uHaze, uWet, uRain; uniform sampler2D uNoise; uniform vec4 uFlash;
vec3 skyBase(vec3 d){
  float h = max(d.y, 0.0);
  vec3 c = mix(uZen, uHor, exp(-h * 3.6));
  float az = dot(normalize(d.xz + 1e-5), normalize(uSun.xz + 1e-5)) * .5 + .5;
  float low = 1.0 - smoothstep(.0, .55, uSun.y);
  c = mix(c, uGlow, clamp(pow(az, 2.2) * exp(-h * 5.0) * low * 1.05, 0., 1.));
  c += uGlow * pow(max(dot(d, uSun), 0.0), 6.0) * .16 * (1. - uNight * .8);
  return c;
}`;

/* ---------- global material patch ---------- */
const PARS = /* glsl */`
uniform sampler2D uLamp; uniform vec4 uLampRect;
${SKY_GLSL}
vec3 gWP; vec3 gDir; float gRefl = 0.0; float gRoom = 0.0;
vec4 nz(vec2 p){ return texture2D(uNoise, p); }
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 aerial(vec3 col, float dist){
  float k = .012, dy = gDir.y * dist, od = .00052 * uHaze * dist * exp(-k * max(cameraPosition.y, 0.)) * (abs(dy) > .01 ? (1. - exp(-k * dy)) / (k * dy) : 1.);
  float f = (1. - exp(-od)) * (1. - gRoom);
  vec3 fc = skyBase(normalize(vec3(gDir.x, max(gDir.y, .03), gDir.z)));
  return mix(col, fc, clamp(f, 0., .97));
}
`;
// three's own chunk, with the directional part replaced by a near cascade blended into a cached far cascade
const DIR = /* glsl */`
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  float gSh = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  if ( receiveShadow ) {
    vec2 sc = abs( vDirectionalShadowCoord[ 0 ].xy - .5 ); float e = smoothstep( .42, .49, max( sc.x, sc.y ) );
    float a = 1., b = 1.;
    if ( e < 1. ) a = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
    if ( e > 0. ) b = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
    gSh = mix( a, b, e );
  }
  #endif
  gSh *= mix( 1., .45 + .55 * smoothstep( .35, .6, nz( ( gWP.xz - uSun.xz / max( uSun.y, .15 ) * gWP.y ) * .0011 + uTime * .0012 ).r ), uCloud * .7 );
  directLight.color *= gSh * ( 1. - gRoom );
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
`;
const LFB = (() => { const s = THREE.ShaderChunk.lights_fragment_begin, a = s.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), b = s.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )'); return s.slice(0, a) + DIR + s.slice(b); })();

THREE.Material.prototype.onBeforeCompile = function (sh) {
  if (!sh.fragmentShader.includes('#define STANDARD')) return;
  const fx = this.userData.fx || {};
  Object.assign(sh.uniforms, U, fx.uniforms || {});
  if (fx.vpars) sh.vertexShader = sh.vertexShader.replace('void main() {', fx.vpars + '\nvoid main() {');
  if (fx.vmain) sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + fx.vmain);
  sh.fragmentShader = sh.fragmentShader
    .replace('void main() {', PARS + (fx.pars || '') + `\nvoid main() {
      gWP = cameraPosition - transpose( mat3( viewMatrix ) ) * vViewPosition; gDir = normalize( gWP - cameraPosition ); gRoom = step( 2000., gWP.x );`)
    .replace('#include <color_fragment>', '#include <color_fragment>\n' + (fx.color || ''))
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (fx.rough || ''))
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (fx.normal || ''))
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (fx.emit || ''))
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n' + (fx.phys || ''))
    .replace('#include <lights_fragment_begin>', LFB)
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
      { vec2 lu = ( gWP.xz - uLampRect.xy ) / uLampRect.zw; vec3 lt = texture2D( uLamp, lu ).rgb;
        vec3 wn = inverseTransformDirection( geometryNormal, viewMatrix );
        irradiance += lt * sqrt( lt ) * 30. * uNight * exp( -max( gWP.y - 3., 0. ) * .3 ) * ( .22 + .78 * abs( wn.y ) ) * ( 1. - gRoom );
        irradiance += gRoom * vec3( 1.45, 1.35, 1.22 ) * ( .75 + .25 * wn.y ); }`)
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      gl_FragColor.rgb = aerial( gl_FragColor.rgb, length( vViewPosition ) );
      ${fx.end || ''}
      #ifdef OPAQUE
      gl_FragColor.a = 1. - clamp( gRefl, 0., 1. );
      #endif`);
};
THREE.Material.prototype.customProgramCacheKey = function () { return this.userData.fx?.key || ''; };

/* ---------- ground surfaces ---------- */
const wetEnd = `gRefl = puddle * .95 + uWet * .3;`;
export const GROUND = {
  road: { key: 'road', color: `
    float n1 = nz(gWP.xz * .011).r, n2 = nz(gWP.xz * .083).a, gr = nz(gWP.xz * .71).g, gr2 = nz(gWP.xz * 2.3).g;
    float crack = smoothstep(.93, .985, nz(gWP.xz * .031 + n2 * .01).b) * smoothstep(.45, .7, n1);
    float patchy = step(.8, h21(floor(gWP.xz * vec2(.13, .17)))) * .07;
    diffuseColor.rgb *= (.72 + .45 * n1) * (.82 + .22 * gr + .14 * gr2) * (1. - patchy) * (1. - crack * .6);
    float puddle = smoothstep(.62 - .22 * uWet, .72 - .2 * uWet, n1 * .55 + n2 * .45) * smoothstep(.05, .4, uWet);
    diffuseColor.rgb *= mix(1., .5, max(uWet * .8, puddle));`,
    rough: `roughnessFactor = mix(mix(.95 - .12 * gr, .38, uWet), .04, puddle);`, end: wetEnd },
  walk: { key: 'walk', color: `
    float n1 = nz(gWP.xz * .017).r, n2 = nz(gWP.xz * .12).a, gr = nz(gWP.xz * .9).g;
    vec2 cell = fract(gWP.xz / 1.5); float seam = (1. - smoothstep(.0, .012, min(min(cell.x, 1. - cell.x), min(cell.y, 1. - cell.y))));
    float fade = 1. - smoothstep(14., 45., length(vViewPosition));
    diffuseColor.rgb *= (.62 + .5 * n1) * (.86 + .22 * gr) * (1. - seam * .45 * fade) * (.9 + .14 * h21(floor(gWP.xz / 1.5)));
    float puddle = smoothstep(.7 - .2 * uWet, .8 - .2 * uWet, n1 * .5 + n2 * .5) * smoothstep(.1, .5, uWet);
    diffuseColor.rgb *= mix(1., .58, max(uWet * .7, puddle));`,
    rough: `roughnessFactor = mix(mix(.9, .45, uWet), .06, puddle);`, end: wetEnd },
  brick: { key: 'brickwalk', color: `
    vec2 bp = gWP.xz * mat2(.974, -.227, .227, .974) * vec2(4.6, 9.2); bp.x += step(1., mod(bp.y, 2.)) * .5;
    vec2 bf = fract(bp); float mort = 1. - smoothstep(.02, .09, min(min(bf.x, 1. - bf.x), min(bf.y, 1. - bf.y) * .6)); float fade = 1. - smoothstep(10., 40., length(vViewPosition));
    float n1 = nz(gWP.xz * .017).r, n2 = nz(gWP.xz * .12).a;
    diffuseColor.rgb *= (.65 + .5 * n1) * mix(1., (.78 + .4 * h21(floor(bp))) * (1. - mort * .5), fade);
    float puddle = smoothstep(.72 - .2 * uWet, .82 - .2 * uWet, n1 * .5 + n2 * .5) * smoothstep(.1, .5, uWet);
    diffuseColor.rgb *= mix(1., .58, max(uWet * .7, puddle));`,
    rough: `roughnessFactor = mix(mix(.9, .42, uWet), .06, puddle);`, end: wetEnd },
  grass: { key: 'grass', color: `
    float n1 = nz(gWP.xz * .009).r, n2 = nz(gWP.xz * .06).a, gr = nz(gWP.xz * .55).g, g2 = nz(gWP.xz * 1.7).g;
    diffuseColor.rgb *= mix(vec3(.7, .85, .55), vec3(1.18, 1.05, .72), n1) * (.62 + .4 * n2) * (.72 + .3 * gr + .28 * g2);`, rough: `roughnessFactor = .92;` },
  water: { key: 'water', pars: `
    float wh(vec2 p){ return nz(p * .021 + uTime * vec2(.006, .004)).r * 1.6 + nz(p * .067 - uTime * vec2(.011, .007)).a * .7 + nz(p * .21 + uTime * vec2(.02, -.026)).r * .28; }`,
    normal: `{ float e = .35, far = 1. / (1. + length(vViewPosition) * .012); float a = wh(gWP.xz), b = wh(gWP.xz + vec2(e, 0.)), c = wh(gWP.xz + vec2(0., e));
      vec3 wn = normalize(vec3(-(b - a) / e * .55 * far, 1., -(c - a) / e * .55 * far)); normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); }`,
    rough: `roughnessFactor = .06;`, end: `gRefl = .92;` },
};
export function ground(kind, color, o = {}) { const m = new THREE.MeshStandardMaterial({ color, roughness: 1, ...o }); m.userData.fx = GROUND[kind]; return m; }

/* ---------- facades: normal + glass mask, and rooms you can see into behind every window ---------- */
export function facadeFx(aux, { full = false, shop = false } = {}) {
  return {
    key: 'facade' + (full ? 'F' : '') + (shop ? 'S' : ''), uniforms: { uAux: { value: aux } },
    pars: `uniform sampler2D uAux; float gGlass; vec3 gN, gT;
      vec3 roomCol(vec2 uv, vec3 v, float lit, float rid){
        vec3 p = vec3(fract(uv), 0.), iv = 1. / v; float tx = (step(0., v.x) - p.x) * iv.x, ty = (step(0., v.y) - p.y) * iv.y, tz = 1. / max(v.z, .001);
        float t = min(tx, min(ty, tz)); vec3 q = p + v * t; vec3 wall = mix(vec3(.75, .68, .56), vec3(.55, .62, .66), h21(vec2(rid, 3.1))); wall = mix(wall, vec3(.6, .3, .26), step(.82, h21(vec2(rid, 9.7))));
        vec3 c; if (t == tz) { c = wall * .85; vec2 pq = q.xy - vec2(.3 + .4 * h21(vec2(rid, 1.3)), .58); c = mix(c, vec3(.16, .13, .11) + .35 * vec3(h21(vec2(rid, 5.)), h21(vec2(rid, 6.)), h21(vec2(rid, 7.))), step(abs(pq.x), .13) * step(abs(pq.y), .1)); c *= 1. - .75 * step(q.y, .3) * step(abs(q.x - .5), .1 + .3 * h21(vec2(rid, 2.))); }
        else if (t == ty) c = v.y > 0. ? vec3(.9) + lit * 2.2 * smoothstep(.16, .1, length(q.xz - .5)) : vec3(.3, .22, .16);
        else c = wall * .65;
        return c * (.5 + .5 * (1. - q.z)); }`,
    color: `vec4 ax = texture2D(uAux, vMapUv); gGlass = smoothstep(.35, .65, ax.b);
      gN = normalize(cross(dFdx(gWP), dFdy(gWP))); if (dot(gN, gDir) > 0.) gN = -gN; gN.y = 0.; gN = normalize(gN + 1e-6); gT = vec3(-gN.z, 0., gN.x);
      { float n = nz(gWP.xy * vec2(.03, .02) + gWP.z * .03).r, st = nz(vec2(dot(gWP, gT) * .22, gWP.y * .012)).a;
        diffuseColor.rgb *= mix(.74 + .42 * n, 1., gGlass) * (1. - .28 * smoothstep(.55, .9, st)) * (.7 + .3 * smoothstep(0., 2.2, gWP.y)); }
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))), diffuseColor.rgb, .72) * 1.32;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.06, .075, .085), gGlass);`,
    rough: `roughnessFactor = mix(mix(roughnessFactor, .5, uWet * .5), .05, gGlass); metalnessFactor = mix(metalnessFactor, .0, gGlass);`,
    normal: `{ float fade = 1. - smoothstep(35., 120., length(vViewPosition)); vec2 nn = (ax.rg * 2. - 1.) * fade * (1. - gGlass);
      vec2 wob = (nz(vMapUv * .37).ra - .5) * .035 * gGlass; vec3 wn = normalize(gN + gT * (nn.x + wob.x) + vec3(0., nn.y + wob.y, 0.)); if (gGlass > .01 || fade > 0.) normal = normalize((viewMatrix * vec4(wn, 0.)).xyz); }`,
    emit: `if (gGlass > .01) {
      vec2 ruv = vMapUv ${full ? '* vec2(1., 3.)' : ''}; vec2 cell = floor(ruv); float rid = h21(cell + floor(gN.xz * 7.) * 3.7 + floor(gWP.xz * .02));
      ${shop ? 'float lit = 1.;' : 'float lit = step(rid, .16 + uNight * .36);'} vec3 v = vec3(dot(gDir, gT) / 4., gDir.y / 3.4, -dot(gDir, gN) / 4.5);
      vec3 tint = mix(vec3(1., .72, .42), vec3(.8, .92, 1.), step(.72, fract(rid * 17.3))); tint = mix(tint, vec3(1., .35, .75), step(.965, fract(rid * 31.7)));
      vec3 room = roomCol(ruv, v, lit, rid * 91.);
      float curtain = ${shop ? '0.' : 'step(.6, fract(rid * 7.7)) * step(abs(fract(ruv.x) - .5), .5) * step(.55, fract(ruv.y))'}; room = mix(room, vec3(.8, .76, .68), curtain * .8);
      totalEmissiveRadiance += gGlass * room * (lit * tint * mix(${shop ? '.5, 2.6' : '.22, 1.75'}, uNight) + .10 * uHor * (1. - uNight)) * (1. - gRoom); }`,
  };
}
// Runs a facade's canvas painter a second time with every colour but the glass forced to black, so the same drawing gives the mask.
export function maskedContext(ctx) {
  const D = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'fillStyle');
  Object.defineProperty(ctx, 'fillStyle', { configurable: true, get() { return D.get.call(this); }, set(v) { D.set.call(this, this.__glass ? '#ffffff' : (typeof v === 'string' && /rgba\([^)]*,\s*0?\.\d+\)/.test(v) ? 'rgba(0,0,0,0)' : '#000000')); } });
  return ctx;
}
export function buildAux(albedo, mask) { // albedo + mask canvases -> normal (rg) and glass (b)
  const w = albedo.width, h = albedo.height, A = albedo.getContext('2d').getImageData(0, 0, w, h).data, M = mask.getContext('2d').getImageData(0, 0, w, h).data;
  const H = new Float32Array(w * h), out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) { const g = M[i * 4] / 255; H[i] = (A[i * 4] + A[i * 4 + 1] + A[i * 4 + 2]) / 765 * (1 - g) - g * .6; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, l = H[y * w + (x + w - 1) % w], r = H[y * w + (x + 1) % w], u = H[((y + h - 1) % h) * w + x], d = H[((y + 1) % h) * w + x];
    const o = ((h - 1 - y) * w + x) * 4; // flipped, to match canvas textures' flipY
    out[o] = 128 + Math.max(-110, Math.min(110, (l - r) * 260)); out[o + 1] = 128 + Math.max(-110, Math.min(110, (d - u) * 260)); out[o + 2] = M[i * 4]; out[o + 3] = 255;
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

/* ---------- time of day: hour, zenith, horizon, glow, sun colour, sun power, sky power, haze, exposure ---------- */
const C = (h, k = 1) => new THREE.Color(h).multiplyScalar(k);
const KEYS = [
  [0, C(0x0a1030, .35), C(0x2a1d4a, .4), C(0x3a2050, .4), C(0x9db4ff), .32, 1, 1.0, 1.35],
  [4.8, C(0x0c1436, .4), C(0x3a2658, .5), C(0x6a3060, .6), C(0x9db4ff), .3, 1, 1.1, 1.3],
  [6.2, C(0x2b3f80, .9), C(0xe08a80, 1.0), C(0xffa060, 1.6), C(0xff9a5c), 2.0, 1, 1.8, 1.05],
  [8, C(0x3a78c8, 1.0), C(0xc4d8ea, 1.1), C(0xffd9a8, 1.3), C(0xffdcae), 4.2, 1, 1.2, .92],
  [12.5, C(0x2468c0, 1.0), C(0xaed4ee, 1.15), C(0xfff0d0, 1.2), C(0xfff2dc), 5.2, 1, .9, .85],
  [16.6, C(0x2b66b8, 1.05), C(0xd6d2c8, 1.15), C(0xffd8a0, 1.5), C(0xffe6bc), 5.2, 1, 1.1, .95],
  [18.3, C(0x3d64ac, 1.0), C(0xf0b48c, 1.1), C(0xffa858, 2.0), C(0xffc88c), 5.4, 1, 1.5, 1.08],
  [19.3, C(0x3a52a0, .85), C(0xe89a96, 1.0), C(0xff7a3c, 2.0), C(0xff9a62), 3.2, 1, 1.7, 1.12],
  [20.1, C(0x1e2768, .6), C(0xa85a92, .75), C(0xff5f6a, 1.0), C(0xff6a6a), .3, 1, 1.6, 1.3],
  [21.2, C(0x0d1138, .42), C(0x46246a, .5), C(0x7a2a6a, .6), C(0x9db4ff), .3, 1, 1.2, 1.4],
  [24, C(0x0a1030, .35), C(0x2a1d4a, .4), C(0x3a2050, .4), C(0x9db4ff), .32, 1, 1.0, 1.35],
];

export const QUALITY = {
  low: { scale: .7, msaa: 0, sm: 1024, ao: 0, ssr: 0, rays: 0, fxaa: 1, mblur: 0, grass: 0, peds: 18, traffic: 14, sky: 3 },
  medium: { scale: .85, msaa: 0, sm: 2048, ao: 1, ssr: 1, rays: 1, fxaa: 1, mblur: 1, grass: 9000, peds: 34, traffic: 24, sky: 4 },
  high: { scale: 1, msaa: 4, sm: 4096, ao: 1, ssr: 1, rays: 1, fxaa: 1, mblur: 1, grass: 26000, peds: 52, traffic: 36, sky: 5 },
  ultra: { scale: 1.5, msaa: 4, sm: 4096, ao: 1, ssr: 1, rays: 1, fxaa: 1, mblur: 1, grass: 52000, peds: 76, traffic: 50, sky: 6 },
};

const FS_V = `varying vec2 vUv; void main(){ vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }`;
export function createGfx(renderer, scene, camera, quality) {
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
  const G = { q: QUALITY[quality] || QUALITY.high, name: quality, hour: 18.5, exposure: 1, autoScale: 1, sunDir: new THREE.Vector3(), aberr: 0, desat: 0, tint: 0, prevVP: new THREE.Matrix4(), hasPrev: false, stats: '' };
  scene.fog = null;

  /* sky */
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: true, uniforms: { ...U, uOct: { value: 5 }, uEnv: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vD; uniform float uEnv, uOct; ${SKY_GLSL}
      float hash(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float dens(vec2 p){ return texture2D(uNoise, p).r * .62 + texture2D(uNoise, p * 3.1 + .3).a * .28 + texture2D(uNoise, p * 9.7).r * .13; }
      void main(){ vec3 d = normalize(vD); vec3 c = skyBase(d);
        float day = 1. - uNight, sd = max(dot(d, uSun), 0.);
        if (d.y > 0.) {
          vec3 st = floor(d * 260.); float s = step(.9975, hash(st)); c += s * uNight * vec3(.8, .9, 1.1) * .9 * smoothstep(.03, .3, d.y) * (.6 + .4 * sin(uTime * 2. + hash(st + 3.) * 40.));
          float up = 1. / (d.y + .09); vec2 p = d.xz * up * .055 + uTime * vec2(.00045, .0002);
          float cov = mix(.62, .36, uCloud); float a = smoothstep(cov, cov + .24, dens(p)); 
          float a2 = smoothstep(cov, cov + .3, dens(p + normalize(uSun.xz + 1e-4) * .012 * (1. - uSun.y * .7)));
          float cir = smoothstep(.45, .95, texture2D(uNoise, d.xz * up * vec2(.02, .09) + 3.).a) * .38;
          vec3 lit = uSunCol * (.16 + 1.1 * pow(sd, 5.)) * (1. - .72 * a2) + uGlow * .5 * (1. - a2 * .6), sh = mix(uHor, uZen, .45) * .8;
          vec3 cc = mix(sh, lit + sh * .35, clamp(1.1 - a2, 0., 1.)); cc = mix(cc, vec3(.3, .33, .38) * dot(uHor, vec3(.33)), uRain * .75);
          float fade = smoothstep(.0, .16, d.y); c = mix(c, mix(c, lit * .9, .7), cir * fade); c = mix(c, cc, a * fade * .93);
          c += uSunCol * (smoothstep(.99955, .9998, sd) * 28. * day * (1. - a) + pow(sd, 900.) * 5. * day + pow(sd, 60.) * .35 * day) * (1. - uEnv * .6);
          c += vec3(.9, .95, 1.1) * smoothstep(.99965, .9998, sd) * 3. * uNight * (1. - a);
        } else c = mix(c, uHor * .42, smoothstep(0., -.12, d.y) * mix(1., .8, uEnv));
        c += vec3(.7, .75, 1.) * uFlash.w;
        if (uEnv > .5) c = min(c * mix(1.7, 5.2, uNight), vec3(14.)); gl_FragColor = vec4(c, 1.); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), skyMat); sky.frustumCulled = false; sky.renderOrder = 1000; scene.add(sky); // drawn last, behind everything
  const envScene = new THREE.Scene(), envMat = skyMat.clone(); envMat.uniforms = { ...U, uOct: { value: 3 }, uEnv: { value: 1 } }; envMat.depthTest = false; envMat.vertexShader = `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), envMat));
  const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null, envHour = -99, envWet = -1;
  function bakeEnv() { const rt = pmrem.fromScene(envScene, 0, .1, 50); scene.environment = rt.texture; envRT?.dispose(); envRT = rt; envHour = G.hour; envWet = U.uRain.value; }

  /* sun: near cascade follows the player, far cascade covers the neighbourhood and is only redrawn when needed */
  const near = new THREE.DirectionalLight(0xffffff, 1), far = new THREE.DirectionalLight(0xffffff, 0);
  const NEAR = 70, FAR = 620;
  for (const [l, r, f] of [[near, NEAR, 900], [far, FAR, 2600]]) { l.castShadow = true; Object.assign(l.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: f }); scene.add(l, l.target); }
  near.shadow.bias = -.00025; near.shadow.normalBias = .05; far.shadow.bias = -.0006; far.shadow.normalBias = .5; far.shadow.autoUpdate = false;
  far.intensity = 1e-6; // present for its shadow map only: the patched shader never adds its light
  const farAt = new THREE.Vector3(1e9, 0, 0), farDir = new THREE.Vector3(), tmp = new THREE.Vector3(), sx = new THREE.Vector3(), sy = new THREE.Vector3();
  function placeSun(focus) {
    const d = G.sunDir; sx.crossVectors(new THREE.Vector3(0, 1, 0), d).normalize(); sy.crossVectors(d, sx);
    const tx = 2 * NEAR / near.shadow.mapSize.x, a = Math.round(focus.dot(sx) / tx) * tx, b = Math.round(focus.dot(sy) / tx) * tx;
    tmp.copy(sx).multiplyScalar(a).addScaledVector(sy, b).addScaledVector(d, focus.dot(d));
    near.target.position.copy(tmp); near.position.copy(tmp).addScaledVector(d, 450); near.target.updateMatrixWorld();
    if (farAt.distanceTo(focus) > 90 || farDir.dot(d) < .9997) { farAt.copy(focus); farDir.copy(d); far.target.position.copy(focus); far.position.copy(focus).addScaledVector(d, 1300); far.target.updateMatrixWorld(); far.shadow.needsUpdate = true; }
  }

  const lerp = (a, b, t) => a + (b - a) * t;
  G.setTime = h => {
    h = ((h % 24) + 24) % 24; G.hour = h;
    let i = 0; while (KEYS[i + 1][0] < h) i++;
    const A = KEYS[i], B = KEYS[i + 1], t = (h - A[0]) / (B[0] - A[0]), rain = U.uRain.value;
    U.uZen.value.lerpColors(A[1], B[1], t); U.uHor.value.lerpColors(A[2], B[2], t); U.uGlow.value.lerpColors(A[3], B[3], t); near.color.lerpColors(A[4], B[4], t);
    if (rain) { for (const [u, k] of [[U.uZen, .5], [U.uHor, .55], [U.uGlow, .35]]) { const c = u.value, g = (c.r + c.g + c.b) / 3 * k; c.lerp(new THREE.Color(g * .9, g, g * 1.12), rain * .85); } }
    const rise = 5.8, set = 19.75, dayT = (h - rise) / (set - rise), isDay = dayT > 0 && dayT < 1, nT = isDay ? dayT : ((h - set + 24) % 24) / (24 - set + rise);
    const az = Math.PI * nT, el = Math.sin(Math.PI * nT) * (isDay ? 1.02 : .8);
    G.sunDir.set(Math.cos(az) * Math.cos(el), Math.max(Math.sin(el), .06), Math.sin(az) * Math.cos(el) * .9 + .2).normalize();
    near.intensity = lerp(A[5], B[5], t) * Math.min(1, el * 9) * (1 - rain * .82);
    U.uSun.value.copy(G.sunDir); U.uSunCol.value.copy(near.color).multiplyScalar(Math.max(.25, near.intensity * .5));
    U.uNight.value = Math.max(THREE.MathUtils.smoothstep(h, 18.7, 20.2), 1 - THREE.MathUtils.smoothstep(h, 5, 6.6), rain * .45);
    U.uHaze.value = lerp(A[7], B[7], t) * (1 + rain * 2.2); G.exposure = lerp(A[8], B[8], t);
    let dh = Math.abs(h - envHour); if (dh > 12) dh = 24 - dh;
    if (dh > .1 || Math.abs(envWet - rain) > .12) bakeEnv();
  };

  /* post */
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(tri); quad.frustumCulled = false; const qs = new THREE.Scene(); qs.add(quad); const qc = new THREE.Camera();
  const pass = (frag, uniforms = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: FS_V, fragmentShader: 'varying vec2 vUv;\n' + frag, depthTest: false, depthWrite: false });
  const draw = (mat, target) => { quad.material = mat; renderer.setRenderTarget(target); renderer.render(qs, qc); };
  const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
  let R = {};
  const proj = { tD: { value: null }, uIP: { value: new THREE.Matrix4() }, uP: { value: new THREE.Matrix4() }, uIV: { value: new THREE.Matrix4() }, uV: { value: new THREE.Matrix4() } };
  const VP = `uniform sampler2D tD; uniform mat4 uIP, uP, uIV, uV; vec3 vpos(vec2 uv){ vec4 p = uIP * vec4(vec3(uv, texture2D(tD, uv).x) * 2. - 1., 1.); return p.xyz / p.w; } float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;
  const mAO = pass(VP + `uniform vec2 uPx; void main(){ float dz = texture2D(tD, vUv).x; if (dz > .99999) { gl_FragColor = vec4(1.); return; }
      vec3 p = vpos(vUv), l = p - vpos(vUv - vec2(uPx.x, 0.)), r = vpos(vUv + vec2(uPx.x, 0.)) - p, u = vpos(vUv + vec2(0., uPx.y)) - p, d = p - vpos(vUv - vec2(0., uPx.y));
      vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u)); float o = 0., rad = 1.3, a0 = ign(gl_FragCoord.xy) * 6.283; vec2 sc = vec2(uP[0][0], uP[1][1]) * .5 * rad / -p.z; sc = min(sc, vec2(.16));
      for (int i = 0; i < 12; i++) { float f = (float(i) + .5) / 12., a = a0 + float(i) * 2.399; vec3 s = vpos(vUv + vec2(cos(a), sin(a)) * sqrt(f) * sc) - p; float L = length(s); o += max(0., dot(n, s) / (L + .001) - .12) * smoothstep(rad * 1.5, rad * .4, L); }
      o = clamp(1. - o / 12. * 2.3, 0., 1.); gl_FragColor = vec4(mix(o, 1., smoothstep(120., 260., -p.z)), min(-p.z, 900.) / 900., 0., 1.); }`, { ...proj, uPx: { value: new THREE.Vector2() } });
  const mAOb = pass(`uniform sampler2D tA; uniform vec2 uD; void main(){ vec2 c = texture2D(tA, vUv).rg; float s = c.x, w = 1.; for (int i = -3; i <= 3; i++) { if (i == 0) continue; vec2 q = texture2D(tA, vUv + uD * float(i)).rg; float k = exp(-abs(q.y - c.y) * 900. / (.15 + c.y * 25.)); s += q.x * k; w += k; } gl_FragColor = vec4(s / w, c.y, 0., 1.); }`, { tA: { value: null }, uD: { value: new THREE.Vector2() } });
  const mSSR = pass(VP + `uniform sampler2D tC, uNoise; uniform float uTime, uRain; void main(){ gl_FragColor = vec4(0.); vec4 c0 = texture2D(tC, vUv); if (c0.a > .96 || texture2D(tD, vUv).x > .99999) return;
      vec3 p = vpos(vUv), v = normalize(p); vec3 w = (uIV * vec4(p, 1.)).xyz; vec2 rp = (texture2D(uNoise, w.xz * .35 + uTime * .013).ra - .5) * .05 + (texture2D(uNoise, w.xz * 2.1 + uTime * vec2(.3, -.24)).ra - .5) * .14 * uRain;
      vec3 n = normalize((uV * vec4(rp.x, 1., rp.y, 0.)).xyz), r = reflect(v, n); float cosT = max(dot(-v, n), 0.), fr = .1 + .9 * pow(1. - cosT, 3.5);
      float j = ign(gl_FragCoord.xy), t = .15 + .25 * j, pt = 0.; vec2 hit = vec2(-1.);
      for (int i = 0; i < 34; i++) { vec3 q = p + r * t; if (q.z > -.1) break; vec4 h = uP * vec4(q, 1.); vec2 uv = h.xy / h.w * .5 + .5; if (uv.x < 0. || uv.x > 1. || uv.y > 1. || uv.y < 0.) break; float sz = vpos(uv).z, d = sz - q.z;
        if (d > 0. && d < .5 + t * .22) { float a = pt, b = t; for (int k = 0; k < 5; k++) { float m = (a + b) * .5; q = p + r * m; h = uP * vec4(q, 1.); uv = h.xy / h.w * .5 + .5; if (vpos(uv).z > q.z) b = m; else a = m; } hit = uv; break; } pt = t; t *= 1.2 + .04 * j; t += .06; }
      if (hit.x < 0.) return; vec2 e = smoothstep(vec2(0.), vec2(.12), hit) * smoothstep(vec2(1.), vec2(.88), hit); float al = clamp(e.x * e.y * fr * 1.25, 0., 1.); gl_FragColor = vec4(min(texture2D(tC, hit).rgb, vec3(14.)) * al, al); }`, { ...proj, tC: { value: null }, uNoise: U.uNoise, uTime: U.uTime, uRain: U.uRain });
  const mBright = pass(`uniform sampler2D tC; uniform vec2 uPx; uniform float uE; void main(){ vec3 s = vec3(0.); float w = 0.; for (int i = 0; i < 4; i++) { vec3 c = min(texture2D(tC, vUv + (vec2(i & 1, i >> 1) * 2. - 1.) * uPx).rgb * uE, vec3(30.)); float k = 1. / (1. + max(c.r, max(c.g, c.b))); s += c * k; w += k; } s /= w; float l = max(s.r, max(s.g, s.b)); gl_FragColor = vec4(s * smoothstep(.75, 2.2, l), 1.); }`, { tC: { value: null }, uPx: { value: new THREE.Vector2() }, uE: { value: 1 } });
  const mDown = pass(`uniform sampler2D tC; uniform vec2 uPx; void main(){ vec3 c = texture2D(tC, vUv).rgb * 4.; for (int i = 0; i < 4; i++) c += texture2D(tC, vUv + (vec2(i & 1, i >> 1) * 2. - 1.) * uPx).rgb; gl_FragColor = vec4(c / 8., 1.); }`, { tC: { value: null }, uPx: { value: new THREE.Vector2() } });
  const mUp = pass(`uniform sampler2D tC, tL; uniform vec2 uPx; uniform float uK; void main(){ vec3 c = vec3(0.); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(tL, vUv + vec2(x, y) * uPx).rgb * float((2 - abs(x)) * (2 - abs(y))); gl_FragColor = vec4(texture2D(tC, vUv).rgb + c / 16. * uK, 1.); }`, { tC: { value: null }, tL: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: .9 } });
  const mRays = pass(`uniform sampler2D tC, tD; uniform vec2 uS; uniform float uE; float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); } void main(){ vec2 d = (uS - vUv) / 26. * .85, p = vUv + d * ign(gl_FragCoord.xy); vec3 s = vec3(0.); float w = 1.; for (int i = 0; i < 26; i++) { if (texture2D(tD, p).x > .99999) s += min(texture2D(tC, p).rgb * uE, vec3(3.)) * w * smoothstep(1.1, .0, distance(p, uS)); p += d; w *= .955; } gl_FragColor = vec4(s / 26., 1.); }`, { tC: { value: null }, tD: proj.tD, uS: { value: new THREE.Vector2() }, uE: { value: 1 } });
  const mFinal = pass(VP + `uniform sampler2D tC, tAO, tR, tB, tG; uniform mat4 uPVP; uniform vec2 uPx, uSunS; uniform float uExp, uMB, uNear, uRayK, uTime, uNight, uAb, uDesat, uTint, uAOk, uSK, uBK; uniform vec3 uSunC;
      vec3 aces(vec3 v){ v = mat3(.59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777) * v; v = (v * (v + .0245786) - .000090537) / (v * (.983729 * v + .4329510) + .238081); return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * v, 0., 1.); }
      vec3 scenecol(vec2 uv){ vec4 c = texture2D(tC, uv); float a = texture2D(tAO, uv).r; vec3 col = c.rgb * mix(1., mix(a, 1., clamp(dot(c.rgb, vec3(.25)) - .1, 0., .55)), uAOk);
        if (c.a < .97 && uSK > 0.) { vec4 s = texture2D(tR, uv) * 2.; s += texture2D(tR, uv + vec2(0., 3.) * uPx) + texture2D(tR, uv - vec2(0., 3.) * uPx) + texture2D(tR, uv + vec2(2., 0.) * uPx) + texture2D(tR, uv - vec2(2., 0.) * uPx); s /= 6.; col = col * (1. - s.a * (1. - c.a)) + s.rgb * (1. - c.a); } return col; }
      void main(){ vec2 uv = vUv; vec2 ce = uv - .5; vec3 col;
        vec2 vel = vec2(0.); if (uMB > 0.) { vec3 p = vpos(uv); vec4 w = uIV * vec4(p, 1.), q = uPVP * w; vec2 pv = q.xy / q.w * .5 + .5; vel = (uv - pv) * uMB * smoothstep(uNear, uNear + 7., -p.z); float L = length(vel); vel *= min(1., .035 / max(L, 1e-5)); }
        if (dot(vel, vel) > 1e-7) { col = vec3(0.); float j = ign(gl_FragCoord.xy); for (int i = 0; i < 7; i++) col += scenecol(uv - vel * ((float(i) + j) / 7. - .5)); col /= 7.; } else col = scenecol(uv);
        float ab = uAb * dot(ce, ce); if (ab > .0002) { col.r = mix(col.r, scenecol(uv + ce * ab).r, .9); col.b = mix(col.b, scenecol(uv - ce * ab).b, .9); }
        col *= uExp; vec3 bl = texture2D(tB, uv).rgb; col += bl * uBK; col += texture2D(tG, uv).rgb * uRayK * uSunC;
        if (uRayK > .01) { vec2 g = uSunS - .5; float vis = dot(texture2D(tG, clamp(uSunS, .01, .99)).rgb, vec3(.33)); for (int i = 1; i < 6; i++) { vec2 fp = .5 + g * (1. - float(i) * .43); float r = .015 + .02 * float(i % 3), d = length((uv - fp) * vec2(uPx.y / uPx.x, 1.)); col += uSunC * vec3(.9, .4 + .1 * float(i), 1.4 - .2 * float(i)) * smoothstep(r, r * .8, d) * .035 * vis * uRayK; } }
        col = aces(col * 1.12); float l = dot(col, vec3(.2126, .7152, .0722));
        col = mix(col, col * mix(vec3(.90, .97, 1.1), vec3(1.05, 1., .93), smoothstep(.05, .7, l)), .8); col = mix(vec3(l), col, 1.0 - uDesat); col = mix(col, col * vec3(1.25, .45, .45), uTint);
        col = pow(col, vec3(1. / 2.2)); col = mix(col, col * col * (3. - 2. * col), .22); col *= 1. - dot(ce, ce) * .5; col += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022;
        gl_FragColor = vec4(col, dot(col, vec3(.299, .587, .114))); }`,
    { ...proj, tC: { value: null }, tAO: { value: null }, tR: { value: null }, tB: { value: null }, tG: { value: null }, uPVP: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uSunS: { value: new THREE.Vector2() }, uExp: { value: 1 }, uMB: { value: 0 }, uNear: { value: 10 }, uRayK: { value: 0 }, uTime: U.uTime, uNight: U.uNight, uAb: { value: 0 }, uDesat: { value: 0 }, uTint: { value: 0 }, uAOk: { value: 1 }, uSK: { value: 1 }, uBK: { value: .5 }, uSunC: { value: new THREE.Color(1, 1, 1) } });
  const mFXAA = pass(`uniform sampler2D tC; uniform vec2 uPx; void main(){ vec4 m = texture2D(tC, vUv); float n = texture2D(tC, vUv + vec2(0., uPx.y)).a, s = texture2D(tC, vUv - vec2(0., uPx.y)).a, e = texture2D(tC, vUv + vec2(uPx.x, 0.)).a, w = texture2D(tC, vUv - vec2(uPx.x, 0.)).a;
      float hi = max(m.a, max(max(n, s), max(e, w))), lo = min(m.a, min(min(n, s), min(e, w))); vec3 c = m.rgb; if (hi - lo > max(.04, hi * .1)) { vec2 d = vec2(-(n - s), e - w); float ne = texture2D(tC, vUv + uPx).a, sw = texture2D(tC, vUv - uPx).a, nw = texture2D(tC, vUv + vec2(-uPx.x, uPx.y)).a, se = texture2D(tC, vUv + vec2(uPx.x, -uPx.y)).a;
        d = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se)); d = clamp(d / (min(abs(d.x), abs(d.y)) + .02), -6., 6.) * uPx; vec3 A = .5 * (texture2D(tC, vUv + d * -.1667).rgb + texture2D(tC, vUv + d * .1667).rgb); vec3 B = A * .5 + .25 * (texture2D(tC, vUv - d * .5).rgb + texture2D(tC, vUv + d * .5).rgb); float lb = dot(B, vec3(.299, .587, .114)); c = (lb < lo || lb > hi) ? A : B; }
      gl_FragColor = vec4(c, 1.); }`, { tC: { value: null }, uPx: { value: new THREE.Vector2() } });

  G.resize = () => {
    const q = G.q, pr = Math.min(devicePixelRatio, 2) * q.scale * G.autoScale, W = Math.max(2, Math.round(innerWidth * pr)), H = Math.max(2, Math.round(innerHeight * pr));
    renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.domElement.style.width = '100vw'; renderer.domElement.style.height = '100vh';
    for (const t of Object.values(R).flat()) t.dispose();
    const depth = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    R = { main: rt(W, H, { depthBuffer: true, depthTexture: depth, samples: q.msaa }), ao: rt(W / 2, H / 2, { minFilter: THREE.NearestFilter }), ao2: rt(W / 2, H / 2), ssr: rt(W / 2, H / 2), rays: rt(W / 4, H / 4), ldr: rt(W, H, { type: THREE.UnsignedByteType }), mips: [], ups: [] };
    let w = W / 2, h = H / 2; for (let i = 0; i < 6 && h > 8; i++) { R.mips.push(rt(w, h)); R.ups.push(rt(w, h)); w /= 2; h /= 2; }
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); G.W = W; G.H = H; G.hasPrev = false;
  };
  G.setQuality = n => {
    G.name = QUALITY[n] ? n : 'high'; G.q = QUALITY[G.name]; near.shadow.mapSize.set(G.q.sm, G.q.sm); far.shadow.mapSize.set(G.q.sm, G.q.sm);
    for (const l of [near, far]) { l.shadow.map?.dispose(); l.shadow.map = null; } farAt.x = 1e9; G.autoScale = 1; G.resize();
  };
  const v = new THREE.Vector3();
  G.render = ({ dt, focus, speedBlur = 0, blurNear = 12 }) => {
    const q = G.q; U.uTime.value += dt; placeSun(focus); renderer.info.reset();
    proj.uP.value.copy(camera.projectionMatrix); camera.updateMatrixWorld(); proj.uIP.value.copy(camera.projectionMatrixInverse); proj.uIV.value.copy(camera.matrixWorld); proj.uV.value.copy(camera.matrixWorldInverse);
    renderer.setRenderTarget(R.main); renderer.render(scene, camera); G.stats = `${renderer.info.render.calls} draws · ${(renderer.info.render.triangles / 1e6).toFixed(2)}M tris`;
    proj.tD.value = R.main.depthTexture; const C0 = R.main.texture, exp = G.exposure;
    const F = mFinal.uniforms;
    if (q.ao) { mAO.uniforms.uPx.value.set(2 / G.W, 2 / G.H); draw(mAO, R.ao); mAOb.uniforms.tA.value = R.ao.texture; mAOb.uniforms.uD.value.set(2 / G.W, 0); draw(mAOb, R.ao2); mAOb.uniforms.tA.value = R.ao2.texture; mAOb.uniforms.uD.value.set(0, 2 / G.H); draw(mAOb, R.ao); }
    if (q.ssr) { mSSR.uniforms.tC.value = C0; draw(mSSR, R.ssr); }
    v.copy(camera.position).addScaledVector(G.sunDir, 500).project(camera); const front = v.z < 1 && Math.abs(v.x) < 1.5 && Math.abs(v.y) < 1.5; let rk = 0;
    if (q.rays && front) { rk = (1 - U.uNight.value) * .55 * Math.max(0, 1.5 - Math.max(Math.abs(v.x), Math.abs(v.y))) * (1 - U.uRain.value); mRays.uniforms.tC.value = C0; mRays.uniforms.uE.value = exp; mRays.uniforms.uS.value.set(v.x * .5 + .5, v.y * .5 + .5); if (rk > .01) draw(mRays, R.rays); }
    mBright.uniforms.tC.value = C0; mBright.uniforms.uE.value = exp; mBright.uniforms.uPx.value.set(1 / G.W, 1 / G.H); draw(mBright, R.mips[0]);
    for (let i = 1; i < R.mips.length; i++) { mDown.uniforms.tC.value = R.mips[i - 1].texture; mDown.uniforms.uPx.value.set(1 / R.mips[i - 1].width, 1 / R.mips[i - 1].height); draw(mDown, R.mips[i]); }
    let low = R.mips.at(-1); for (let i = R.mips.length - 2; i >= 0; i--) { mUp.uniforms.tC.value = R.mips[i].texture; mUp.uniforms.tL.value = low.texture; mUp.uniforms.uPx.value.set(1 / low.width, 1 / low.height); draw(mUp, R.ups[i]); low = R.ups[i]; }
    F.tC.value = C0; F.tAO.value = R.ao.texture; F.uAOk.value = q.ao; F.tR.value = R.ssr.texture; F.uSK.value = q.ssr; F.tB.value = low.texture; F.uBK.value = .16 + .06 * U.uNight.value; F.tG.value = R.rays.texture; F.uRayK.value = rk; F.uSunC.value.copy(near.color); F.uSunS.value.set(v.x * .5 + .5, v.y * .5 + .5);
    F.uExp.value = exp; F.uPx.value.set(1 / G.W, 1 / G.H); F.uAb.value = .012 + G.aberr; F.uDesat.value = G.desat; F.uTint.value = G.tint; F.uNear.value = blurNear; F.uMB.value = q.mblur && G.hasPrev ? speedBlur * Math.min(2, .016 / Math.max(dt, .004)) : 0; F.uPVP.value.copy(G.prevVP);
    draw(mFinal, R.ldr); mFXAA.uniforms.tC.value = R.ldr.texture; mFXAA.uniforms.uPx.value.set(1 / G.W, 1 / G.H); draw(mFXAA, null);
    G.prevVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); G.hasPrev = true;
  };
  G.near = near;
  G.setQuality(quality);
  return G;
}
