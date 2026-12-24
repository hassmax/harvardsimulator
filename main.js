import * as THREE from 'three';
import { U, ground, facadeFx, maskedContext, buildAux, QUALITY, createGfx } from './js/gfx.js';
import { makeHuman, pose } from './js/people.js';
import { loadCars, makeCar, SPECS } from './js/cars.js';
import * as World from './js/world.js';
import { createGame } from './js/game.js';
import * as Snd from './js/audio.js';

/* ============================================================
   Crimson Heat: an open-world game set at Harvard
   The world is generated from OpenStreetMap data (data/campus.json,
   built by tools/build_campus.py). Units are metres, +x = east,
   +z = south, origin = the John Harvard statue.
   Map data © OpenStreetMap contributors, ODbL.
   ============================================================ */

const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
};
let seed = 1636;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rr = (a, b) => a + rnd() * (b - a);
const pick = a => a[Math.floor(rnd() * a.length)];

/* ---------------- renderer / scene ---------------- */
const QS = new URLSearchParams(location.search), touchy = matchMedia('(pointer: coarse)').matches;
const settings = { name: '', sweater: 'Crimson', build: 'a', quality: touchy ? 'medium' : 'high', ...store.get('hs_settings', {}) };
if (!QUALITY[settings.quality]) settings.quality = 'high';
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
$('#app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, .15, 3000);
scene.add(camera);
const gfx = createGfx(renderer, scene, camera, QUALITY[QS.get('q')] ? QS.get('q') : settings.quality);
gfx.setTime(+(QS.get('hour') ?? 17.9));
const nightMats = []; // [material, day emissive, night emissive]
let game = null, updateTrees = null, grass = null;

/* ---------------- textures ---------------- */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}
function speckle(g, w, h, a, n = w * h / 5) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = Math.random() < .5 ? `rgba(0,0,0,${Math.random() * a})` : `rgba(255,255,255,${Math.random() * a * .6})`;
    g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }
}
// One texture tile = one 4 m bay by one storey (floor height comes from OSM levels where known).
// win: 'sash' = Georgian 6-over-6, 'one' = 1-over-1, 'arch' = round-headed (Romanesque), 'tall' = big modern panes
const FACADES = {
  brick:       { wall: '#8f3c2b', mortar: '#74301f', trim: '#f1ede3', glass: '#26303b', bricks: true, win: 'sash', lintel: '#e6dfcf' },
  darkbrick:   { wall: '#713026', mortar: '#5a241c', trim: '#ece6d8', glass: '#26303b', bricks: true, win: 'sash', lintel: '#d9d1bf' },
  shopbrick:   { wall: '#9a4732', mortar: '#7c3423', trim: '#f1ede3', glass: '#26303b', bricks: true, win: 'one', lintel: '#d8cfbd' },
  modernbrick: { wall: '#874033', mortar: '#6d3226', trim: '#3a3a3a', glass: '#2e3a46', bricks: true, band: true },
  granite:     { wall: '#d3cfc3', trim: '#efece3', glass: '#26303b', blocks: true, win: 'sash', lintel: '#bfbab0' },
  // Langdell-type Indiana limestone: cool grey-white ashlar (from photos)
  limestone:   { wall: '#d9d6cd', trim: '#ebe8e0', glass: '#26303b', blocks: true, win: 'one', lintel: '#c9c5ba' },
  // Wasserstein: pale cream limestone in large smooth panels, tall narrow deeply recessed windows in pairs
  limestone2:  { draw: drawWCC },
  hauser:      { draw: drawHauser },
  poundbrick:  { draw: drawPound },
  griswold:    { draw: (g, w, h) => drawRibbonBrick(g, w, h, '#5d4648', '#4a3739', true) },
  brownstone:  { wall: '#7e4f3d', trim: '#c9a98c', glass: '#26303b', blocks: true, win: 'arch', lintel: '#c7ad8a' },
  // Austin Hall: coursed red-brown Longmeadow sandstone, buff Ohio-sandstone trim (checker band and base are added as bands)
  austin:      { draw: drawAustin, full: true },
  austinwing:  { draw: drawAustinWing, full: true },
  hemenway:    { draw: drawHemenway, full: true },
  hastings:    { draw: drawHastings },
  stucco:      { wall: '#ece3cc', trim: '#ffffff', glass: '#2a3742', win: 'one', lintel: '#d9cfb6' },
  tan:         { wall: '#c9a77c', trim: '#f4efe6', glass: '#26303b', win: 'one', lintel: '#b08d62' },
  cream:       { wall: '#e8dcc0', trim: '#ffffff', glass: '#26303b', win: 'one', lintel: '#cfc2a3' },
  slate:       { wall: '#7d8790', trim: '#eef0f2', glass: '#26303b', win: 'one', lintel: '#6a737b' },
  modern:      { wall: '#b8b7b0', trim: '#8d8c86', glass: '#3a4b5a', band: true },
  concrete:    { wall: '#c4c1b8', trim: '#a6a39b', glass: '#33414f', band: true, formwork: true },
  glass:       { wall: '#5d7385', trim: '#c9d2d8', glass: '#4a6275', curtain: true },
  clap:        { wall: '#f4f2ec', trim: '#ffffff', glass: '#26303b', siding: true, win: 'sash', shutters: true },
  garage:      { wall: '#b3afa6', trim: '#9c978d', glass: '#3b3b3b', garage: true },
};
const facadeTex = {};
function glassFill(g, x, y, w, h, base) {
  if (Object.hasOwn(g, 'fillStyle')) { // the mask pass
    g.__glass = true; g.fillStyle = '#fff'; g.fillRect(x, y, w, h); g.__glass = false; return; }
  const gr = g.createLinearGradient(x, y, x + w * .4, y + h);
  gr.addColorStop(0, '#8fa6b8'); gr.addColorStop(.35, base); gr.addColorStop(1, '#151b22');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
}
function drawWindow(g, S, x, y, w, h) {
  // stone lintel and sill, white frame, glass with sky reflection, glazing bars
  if (S.lintel) {
    g.fillStyle = S.lintel; g.fillRect(x - 8, y - 14, w + 16, 12);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x - 8, y - 3, w + 16, 2);
    if (S.blocks) { g.fillStyle = S.lintel; g.fillRect(x + w / 2 - 7, y - 18, 14, 18); }
    g.fillStyle = S.lintel; g.fillRect(x - 6, y + h + 2, w + 12, 8);
    g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x - 6, y + h + 10, w + 12, 3);
  }
  if (S.win === 'arch') {
    g.fillStyle = S.trim; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); g.lineTo(x + w, y + h); g.closePath(); g.fill();
    g.save(); g.beginPath(); g.moveTo(x + 5, y + h - 5); g.lineTo(x + 5, y + w / 2); g.arc(x + w / 2, y + w / 2, w / 2 - 5, Math.PI, 0); g.lineTo(x + w - 5, y + h - 5); g.closePath(); g.clip();
    glassFill(g, x, y, w, h, S.glass); g.restore();
    g.fillStyle = S.trim; g.fillRect(x + w / 2 - 2, y + w / 2, 4, h - w / 2); g.fillRect(x, y + h * .62, w, 4);
    return;
  }
  g.fillStyle = S.trim; g.fillRect(x, y, w, h);
  glassFill(g, x + 6, y + 6, w - 12, h - 12, S.glass);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 6, y + 6, w - 12, 3); g.fillRect(x + 6, y + 6, 3, h - 12);
  g.fillStyle = S.trim;
  g.fillRect(x + 4, y + h / 2 - 3, w - 8, 6); // meeting rail
  if (S.win === 'sash') {
    for (const fx of [1 / 3, 2 / 3]) g.fillRect(x + w * fx - 1.5, y + 6, 3, h - 12);
    for (const fy of [.25, .75]) g.fillRect(x + 6, y + h * fy - 1.5, w - 12, 3);
  }
  if (S.shutters) { g.fillStyle = '#2f3a40'; g.fillRect(x - 26, y, 22, h); g.fillRect(x + w + 4, y, 22, h); g.fillStyle = 'rgba(255,255,255,.12)'; for (let k = y + 6; k < y + h; k += 8) { g.fillRect(x - 24, k, 18, 2); g.fillRect(x + w + 6, k, 18, 2); } }
}
function brickBond(g, w, h, wall, mortar, course = 8, len = 20) {
  g.fillStyle = wall; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += course) {
    for (let x = ((y / course) % 2) * (len / 2) - len; x < w; x += len) {
      const v = (Math.random() - .5) * 26; g.fillStyle = `rgba(${v > 0 ? '255,230,210' : '0,0,0'},${Math.abs(v) / 255})`; g.fillRect(x + 1.5, y + 1.5, len - 1.5, course - 1.5);
    }
    g.fillStyle = mortar; g.fillRect(0, y, w, 1.5);
    for (let x = ((y / course) % 2) * (len / 2); x < w; x += len) g.fillRect(x, y, 1.5, course);
  }
}
function drawWCC(g, w, h) {
  g.fillStyle = '#e3dccb'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,255,255'},${Math.random() * .05})`; g.fillRect(Math.floor(Math.random() * 4) * 64, Math.floor(Math.random() * 2) * 128, 64, 128); }
  g.fillStyle = 'rgba(0,0,0,.09)'; for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 1.5, h); for (const y of [0, 128]) g.fillRect(0, y, w, 1.5);
  // one deeply recessed opening per bay holding a pair of tall narrow lights, with plenty of plain stone around it
  const x0 = 92, ww = 72;
  g.fillStyle = '#c4bcaa'; g.fillRect(x0 - 8, 30, ww + 16, 200);
  glassFill(g, x0, 38, ww, 184, '#2b3a42');
  g.fillStyle = 'rgba(0,0,0,.5)'; g.fillRect(x0, 38, ww, 12); g.fillRect(x0, 38, 9, 184);
  g.fillStyle = '#7a7c78'; g.fillRect(x0 + ww / 2 - 3, 46, 6, 176); g.fillRect(x0, 160, ww, 4);
  g.fillStyle = '#d6cebc'; g.fillRect(x0 - 10, 222, ww + 20, 8);
}
function drawHauser(g, w, h) {
  brickBond(g, w, h, '#a54a3b', '#87392d');
  for (const x0 of [70, 140]) { // tall narrow casements with orange stone lintels and sills
    g.fillStyle = '#c9653c'; g.fillRect(x0 - 10, 30, 66, 22); g.fillRect(x0 - 8, 214, 62, 12);
    g.fillStyle = '#2e3439'; g.fillRect(x0, 52, 46, 162);
    glassFill(g, x0 + 4, 56, 38, 154, '#3a4650');
    g.fillStyle = '#2e3439'; g.fillRect(x0 + 21, 56, 4, 154);
  }
}
function drawRibbonBrick(g, w, h, wall, mortar, louvers) {
  // dark brown/purple brick with a horizontal concrete-framed ribbon window (Pound, Griswold)
  brickBond(g, w, h, wall, mortar);
  g.fillStyle = '#bdb7aa'; g.fillRect(0, 60, w, 14); g.fillRect(0, 168, w, 16);
  glassFill(g, 0, 74, w, louvers ? 64 : 94, '#3b4752');
  g.fillStyle = '#4b5156'; for (let x = 0; x < w; x += 64) g.fillRect(x, 74, 5, 94);
  if (louvers) { g.fillStyle = '#c9c9c3'; g.fillRect(0, 138, w, 30); g.fillStyle = 'rgba(0,0,0,.25)'; for (let y = 140; y < 168; y += 5) g.fillRect(0, y, w, 1.5); }
}
// Austin Hall's whole facade, bottom to top, as in the photo (13 m wall, canvas 256x512, v=0 at the top):
// buff rusticated base · ground floor with paired rectangular windows · red-and-buff checkerboard band ·
// round-arched windows with buff voussoirs · grouped rectangular windows · light frieze and cornice
function drawAustin(g, w, h) {
  const Y = m => h * (1 - m / 13); // metres above ground -> canvas y
  const ashlar = (y0, y1) => {
    g.fillStyle = '#8a4a3b'; g.fillRect(0, Y(y1), w, Y(y0) - Y(y1));
    let y = Y(y1), row = 0;
    while (y < Y(y0)) {
      const ch = row % 2 ? 9 : 16;
      for (let x = (row % 3) * 14 - 40; x < w; x += 36 + (row % 2) * 8) {
        const v = (Math.random() - .5) * 34; g.fillStyle = `rgba(${v > 0 ? '255,200,180' : '40,0,0'},${Math.abs(v) / 255})`; g.fillRect(x + 1.5, y + 1.5, 34 + (row % 2) * 8, ch - 1.5);
      }
      g.fillStyle = '#6a3528'; g.fillRect(0, y, w, 1.5); y += ch; row++;
    }
  };
  ashlar(1.4, 11.4);
  // rusticated buff base
  g.fillStyle = '#c4b89c'; g.fillRect(0, Y(1.4), w, Y(0) - Y(1.4));
  g.fillStyle = 'rgba(0,0,0,.22)'; for (let y = Y(1.4); y < h; y += 14) g.fillRect(0, y, w, 2);
  for (let y = Y(1.4), r = 0; y < h; y += 14, r++) for (let x = (r % 2) * 24; x < w; x += 48) g.fillRect(x, y, 2, 14);
  // checkerboard band at the arch springing
  for (let y = Y(5.4), r = 0; y < Y(4.2) - 1; y += 10, r++) for (let x = 0, c = 0; x < w; x += 10, c++) { g.fillStyle = (r + c) % 2 ? '#d3c39d' : '#7e4234'; g.fillRect(x, y, 10, 10); }
  // frieze + cornice
  g.fillStyle = '#d3c5a2'; g.fillRect(0, Y(12.4), w, Y(11.4) - Y(12.4));
  g.fillStyle = '#c2b28c'; g.fillRect(0, Y(13), w, Y(12.4) - Y(13)); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, Y(12.4), w, 3);
  const frame = '#d6c7a2', glass = '#26303b', sash = '#e8dfc8';
  const rectWin = (x, y0, y1, ww) => {
    g.fillStyle = frame; g.fillRect(x - 5, Y(y1) - 5, ww + 10, Y(y0) - Y(y1) + 10);
    glassFill(g, x, Y(y1), ww, Y(y0) - Y(y1), glass);
    g.fillStyle = sash; g.fillRect(x + ww / 2 - 1.5, Y(y1), 3, Y(y0) - Y(y1)); g.fillRect(x, (Y(y0) + Y(y1)) / 2, ww, 3);
  };
  // ground floor: a pair of windows
  rectWin(78, 2.0, 3.8, 40); rectWin(138, 2.0, 3.8, 40);
  // second floor: round-arched window with voussoirs
  const cx = 128, rw = 34;
  g.fillStyle = frame; g.beginPath(); g.arc(cx, Y(7.6), rw + 10, Math.PI, 0); g.lineTo(cx + rw + 10, Y(6.0)); g.lineTo(cx - rw - 10, Y(6.0)); g.fill();
  g.save(); g.beginPath(); g.arc(cx, Y(7.6), rw, Math.PI, 0); g.lineTo(cx + rw, Y(6.0)); g.lineTo(cx - rw, Y(6.0)); g.clip();
  glassFill(g, cx - rw, Y(8.6), rw * 2, Y(6.0) - Y(8.6), glass); g.restore();
  g.fillStyle = sash; g.fillRect(cx - 1.5, Y(8.6), 3, Y(6.0) - Y(8.6));
  // third floor: grouped rectangular windows divided by stone mullions
  rectWin(62, 9.0, 10.9, 38); rectWin(109, 9.0, 10.9, 38); rectWin(156, 9.0, 10.9, 38);
  // red stone pilaster strips between bays
  g.fillStyle = 'rgba(60,20,10,.25)'; g.fillRect(0, Y(11.4), 10, Y(5.4) - Y(11.4)); g.fillRect(w - 10, Y(11.4), 10, Y(5.4) - Y(11.4));
}
// Austin's lower side wings (8.5 m): rusticated base, two rows of windows in red ashlar, buff frieze and eaves
function drawAustinWing(g, w, h) {
  const Y = m => h * (1 - m / 8.5);
  g.fillStyle = '#8a4a3b'; g.fillRect(0, 0, w, h);
  for (let y = Y(7.4), r = 0; y < Y(1.3); y += r % 2 ? 12 : 22, r++) {
    for (let x = (r % 3) * 14 - 40; x < w; x += 38) { const v = (Math.random() - .5) * 34; g.fillStyle = `rgba(${v > 0 ? '255,200,180' : '40,0,0'},${Math.abs(v) / 255})`; g.fillRect(x + 1.5, y + 1.5, 36, (r % 2 ? 12 : 22) - 1.5); }
    g.fillStyle = '#6a3528'; g.fillRect(0, y, w, 1.5);
  }
  g.fillStyle = '#c4b89c'; g.fillRect(0, Y(1.3), w, h - Y(1.3)); g.fillStyle = 'rgba(0,0,0,.22)'; for (let y = Y(1.3); y < h; y += 16) g.fillRect(0, y, w, 2);
  g.fillStyle = '#d3c5a2'; g.fillRect(0, Y(8.5), w, Y(7.4) - Y(8.5));
  for (const [y0, y1] of [[2.0, 3.9], [4.7, 6.7]]) for (const x of [54, 140]) {
    g.fillStyle = '#d6c7a2'; g.fillRect(x - 5, Y(y1) - 5, 72, Y(y0) - Y(y1) + 10);
    glassFill(g, x, Y(y1), 62, Y(y0) - Y(y1), '#26303b');
    g.fillStyle = '#e8dfc8'; g.fillRect(x + 29, Y(y1), 3, Y(y0) - Y(y1)); g.fillRect(x, (Y(y0) + Y(y1)) / 2, 62, 3);
  }
}
// Pound Hall: dark brown brick; each bay a stack of windows set in concrete head and sill bands, louvers under the glass (photo)
function drawPound(g, w, h) {
  brickBond(g, w, h, '#57403a', '#46332e');
  const x0 = 70, ww = 116;
  g.fillStyle = '#c3bdb0'; g.fillRect(x0 - 14, 26, ww + 28, 22); g.fillRect(x0 - 14, 196, ww + 28, 24); // concrete head + sill
  glassFill(g, x0, 48, ww, 120, '#34404a');
  g.fillStyle = '#9aa0a3'; g.fillRect(x0, 168, ww, 28); g.fillStyle = 'rgba(0,0,0,.3)'; for (let y = 171; y < 196; y += 5) g.fillRect(x0, y, ww, 1.5);
  g.fillStyle = '#5b6266'; g.fillRect(x0 + ww / 2 - 2, 48, 4, 120); g.fillRect(x0, 48, 4, 148); g.fillRect(x0 + ww - 4, 48, 4, 148);
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x0 - 14, 48, ww + 28, 4);
}
// Hemenway Gym (photo): plain red brick box, small ground-floor windows, stone string course,
// tall many-paned windows on the upper floor, white cornice (12 m wall, canvas 256x512)
function drawHemenway(g, w, h) {
  const Y = m => h * (1 - m / 12);
  brickBond(g, w, h, '#8e3d2f', '#743124', 7, 18);
  g.fillStyle = '#b8ad9a'; g.fillRect(0, Y(.6), w, h - Y(.6));
  g.fillStyle = '#d8d0bd'; g.fillRect(0, Y(5.6), w, Y(5.3) - Y(5.6));
  g.fillStyle = '#ece6da'; g.fillRect(0, Y(12), w, Y(11.5) - Y(12)); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, Y(11.5), w, 3);
  const pane = (x, y0, y1, ww, cols, rows) => {
    g.fillStyle = '#f2efe8'; g.fillRect(x - 5, Y(y1) - 5, ww + 10, Y(y0) - Y(y1) + 10);
    glassFill(g, x, Y(y1), ww, Y(y0) - Y(y1), '#26303b');
    g.fillStyle = '#f2efe8';
    for (let c = 1; c < cols; c++) g.fillRect(x + ww * c / cols - 1.5, Y(y1), 3, Y(y0) - Y(y1));
    for (let r = 1; r < rows; r++) g.fillRect(x, Y(y1) + (Y(y0) - Y(y1)) * r / rows - 1.5, ww, 3);
  };
  pane(110, 1.4, 3.1, 38, 2, 3);       // small ground-floor window
  pane(82, 6.1, 10.5, 92, 3, 5);       // tall upper window
}
// Hastings Hall (photos): warm orange-red brick with brownstone belt courses, windows in pairs under stone lintels
function drawHastings(g, w, h) {
  brickBond(g, w, h, '#c07454', '#a9634a', 7, 18);
  g.fillStyle = '#8e5640'; g.fillRect(0, 238, w, 18); g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, 238, w, 2);
  for (const x of [58, 140]) {
    g.fillStyle = '#7d4a39'; g.fillRect(x - 8, 40, 74, 14); g.fillRect(x - 6, 204, 70, 9);
    g.fillStyle = '#2b2f2a'; g.fillRect(x, 54, 58, 150);
    glassFill(g, x + 5, 58, 48, 142, '#2a343c');
    g.fillStyle = '#2b2f2a'; g.fillRect(x + 5, 126, 48, 5);
  }
}
let bandTex = null;
function getBandTex() {
  return bandTex || (bandTex = {
    concrete: canvasTex(256, 64, (g, w, h) => { // board-formed concrete parapet (Pound)
      g.fillStyle = '#c3bdb0'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * .06})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 2); }
      g.fillStyle = 'rgba(0,0,0,.12)'; for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 1.5, h); g.fillRect(0, h - 4, w, 4);
    }),
    checker: canvasTex(256, 64, (g, w, h) => { // Austin's red-and-buff checkerboard frieze
      g.fillStyle = '#8a4a3b'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) for (let x = 0; x < w; x += 16) if (((x + y) / 16) % 2) { g.fillStyle = '#d3c39d'; g.fillRect(x, y, 16, 16); }
      g.fillStyle = 'rgba(0,0,0,.15)'; for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 1);
    }),
    rustic: canvasTex(256, 64, (g, w, h) => { // buff rusticated base
      g.fillStyle = '#c4b9a0'; g.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 16) for (let x = ((y / 16) % 2) * 24 - 48; x < w; x += 48) {
        const v = (Math.random() - .5) * 40; g.fillStyle = `rgba(${v > 0 ? '255,255,255' : '0,0,0'},${Math.abs(v) / 255})`; g.fillRect(x + 2, y + 2, 44, 12);
        g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x, y, 48, 2); g.fillRect(x, y, 2, 16);
      }
    }),
  });
}
// Bands of a different material on particular buildings (from photos): [texture, y0, y1], negative = metres below the top
const BANDS = { 'Pound Hall': [['concrete', -1.7, .7]] }; // Pound's thick concrete top band (photo)
function paintFacade(S, g, w, h) {
    g.fillStyle = S.wall; g.fillRect(0, 0, w, h);
    if (S.bricks) {
      g.fillStyle = S.mortar;
      for (let y = 0; y < h; y += 8) { g.fillRect(0, y, w, 1.5); const off = (y / 8) % 2 ? 0 : 10; for (let x = off; x < w; x += 20) g.fillRect(x, y, 1.5, 8); }
      for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '0,0,0' : '255,200,170'},${Math.random() * .12})`; g.fillRect(Math.floor(Math.random() * 13) * 20 + ((Math.floor(Math.random() * 32)) % 2) * 10, Math.floor(Math.random() * 32) * 8 + 1.5, 18.5, 6.5); }
    }
    if (S.blocks) {
      g.fillStyle = 'rgba(0,0,0,.1)';
      for (let y = 0; y < h; y += 32) { g.fillRect(0, y, w, 2); for (let x = ((y / 32) % 2) * 32; x < w; x += 64) g.fillRect(x, y, 2, 32); }
    }
    if (S.checker) { // Austin Hall's polychrome checkerboard
      for (let y = 0; y < 48; y += 16) for (let x = 0; x < w; x += 16) if (((x + y) / 16) % 2) { g.fillStyle = '#c9ad85'; g.fillRect(x, y, 16, 16); }
    }
    if (S.formwork) { g.fillStyle = 'rgba(0,0,0,.06)'; for (let x = 0; x < w; x += 6) g.fillRect(x, 0, 2, h); }
    if (S.siding) { for (let y = 0; y < h; y += 11) { g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(0, y + 9, w, 2); g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(0, y, w, 1); } g.fillStyle = S.trim; g.fillRect(0, 0, 6, h); }
    speckle(g, w, h, S.siding ? .03 : .08, w * h / 8);
    if (S.band) {
      glassFill(g, 0, 96, w, 96, S.glass);
      g.fillStyle = S.trim; for (let x = 0; x < w; x += 64) g.fillRect(x, 96, 8, 96);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(0, 96, w, 4);
    } else if (S.curtain) {
      glassFill(g, 0, 0, w, h, S.glass);
      g.fillStyle = S.trim; g.fillRect(0, 0, w, 10); for (let x = 0; x < w; x += 85) g.fillRect(x, 0, 6, h);
    } else if (S.garage) {
      g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(0, 120, w, 56);
    } else if (S.win === 'tall') {
      // large, deeply recessed windows: a stone surround, then a shadowed reveal before the glass
      g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(22, 24, 212, 210);
      g.fillStyle = S.trim; g.fillRect(30, 32, 196, 192);
      glassFill(g, 40, 42, 176, 176, S.glass);
      g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(40, 42, 176, 10); g.fillRect(40, 42, 10, 176);
      g.fillStyle = '#ddd2b6'; g.fillRect(36, 220, 184, 8);
      g.fillStyle = S.trim; g.fillRect(126, 52, 4, 166); g.fillRect(50, 150, 166, 4);
    } else {
      drawWindow(g, S, 84, 60, 88, 150);
    }
}
// Each facade is painted twice at 512 px: once in colour, once as a glass mask. The pair gives relief and see-in windows.
function paintTwice(w, h, draw) {
  const K = 2, mk = mask => { const c = document.createElement('canvas'); c.width = w * K; c.height = h * K; let g = c.getContext('2d', { willReadFrequently: true }); if (mask) { g = maskedContext(g); Object.defineProperty(g, 'strokeStyle', { set() {}, get() { return '#000'; } }); } g.scale(K, K); draw(g, w, h); return c; };
  const a = mk(false), t = new THREE.CanvasTexture(a); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.aux = buildAux(a, mk(true)); return t;
}
function facade(style) {
  if (facadeTex[style]) return facadeTex[style];
  const S = FACADES[style] || FACADES.brick;
  return (facadeTex[style] = paintTwice(256, S.full ? 512 : 256, S.draw || ((g, w, h) => paintFacade(S, g, w, h))));
}
const slateTex = canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < h; y += 16) {
    const off = (y / 16) % 2 ? 0 : 12;
    for (let x = -off; x < w; x += 24) {
      const v = 200 + Math.random() * 55; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x + 1, y + 1, 22, 15);
    }
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, y + 14, w, 2);
  }
});
const shopTex = paintTwice(512, 256, (g, w, h) => { // two shopfronts, 12 m by 4.2 m
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  for (const [x, flip] of [[0, 0], [256, 1]]) {
    g.fillStyle = '#d9d2c4'; g.fillRect(x, 0, 256, 60); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(x, 56, 256, 4);
    g.fillStyle = '#b9b2a6'; g.fillRect(x, 60, 10, 196); g.fillRect(x + 246, 60, 10, 196);
    g.fillStyle = '#8c857a'; g.fillRect(x + 10, 212, 236, 44); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + 16, 220, 224, 30);
    const d = flip ? x + 176 : x + 18; // door side
    g.fillStyle = '#3c3a38'; g.fillRect(d - 3, 66, 62, 190); glassFill(g, d + 3, 72, 50, 28, '#26303b'); glassFill(g, d + 5, 106, 46, 132, '#26303b');
    g.fillStyle = '#c9b48a'; g.fillRect(flip ? d + 8 : d + 44, 168, 4, 26);
    const a = flip ? x + 14 : x + 84, wd = 154; g.fillStyle = '#3c3a38'; g.fillRect(a, 66, wd, 146); glassFill(g, a + 4, 70, 71, 138, '#26303b'); glassFill(g, a + 79, 70, 71, 138, '#26303b');
  }
});
const grassTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = Math.random() < .5 ? `rgba(0,30,0,${Math.random() * .18})` : `rgba(255,255,200,${Math.random() * .2})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 3);
  }
});
const fenceTex = canvasTex(64, 64, (g, w, h) => {
  g.clearRect(0, 0, w, h); g.fillStyle = '#1b1b1b';
  g.fillRect(0, 4, w, 4); g.fillRect(0, 54, w, 4);
  for (let x = 2; x < w; x += 10) { g.fillRect(x, 0, 3, h); g.beginPath(); g.moveTo(x - 2, 4); g.lineTo(x + 1.5, -2); g.lineTo(x + 5, 4); g.fill(); }
});

const M = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, ...o });
const MAT = {
  white: M(0xf6f4ee, { roughness: .6 }), stone: M(0xd3cdbf), granite: M(0xbab6ab), trim: M(0xeeeae0),
  gold: M(0xd8ad44, { metalness: .85, roughness: .28 }), bronze: M(0x4a3b2a, { metalness: .6, roughness: .45 }),
  iron: M(0x1e1e1e, { roughness: .5, metalness: .4 }), darkwood: M(0x4d3322), brick: M(0x8c3b2b),
  blue: M(0x6fb1c8, { roughness: .5 }), dunsterRed: M(0xb43a2c, { roughness: .5 }), navy: M(0x2b4a6b, { roughness: .5 }),
  rock: M(0x8a8478, { roughness: 1 }), limestone: M(0xdedbd3, { roughness: .75 }),
};

/* ---------------- geometry batches ---------------- */
const WHITE = new THREE.Color(1, 1, 1);
class Batch {
  constructor() { this.pos = []; this.uv = []; this.col = []; this.idx = []; this.n = 0; }
  v(x, y, z, u = 0, w = 0, c = WHITE) { this.pos.push(x, y, z); this.uv.push(u, w); this.col.push(c.r, c.g, c.b); return this.n++; }
  tri(a, b, c) { this.idx.push(a, b, c); }
  mesh(mat, { shadow = true, receive = true, normalUp = false } = {}) {
    if (!this.n) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    if (normalUp) {
      // flat ground-level surfaces: make every triangle face up so lighting and shadows are consistent
      const p = this.pos, ix = this.idx;
      for (let t = 0; t < ix.length; t += 3) {
        const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
        const cy = (p[c + 0] - p[a + 0]) * (p[b + 2] - p[a + 2]) - (p[b + 0] - p[a + 0]) * (p[c + 2] - p[a + 2]);
        if (cy < 0) { const tmp = ix[t + 1]; ix[t + 1] = ix[t + 2]; ix[t + 2] = tmp; }
      }
      g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(ix, 1) : new THREE.Uint16BufferAttribute(ix, 1));
      const nr = new Float32Array(this.n * 3); for (let i = 0; i < this.n; i++) nr[i * 3 + 1] = 1; g.setAttribute('normal', new THREE.BufferAttribute(nr, 3));
    }
    else g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = shadow; m.receiveShadow = receive; m.matrixAutoUpdate = false;
    scene.add(m); return m;
  }
}
const ringArea = r => { let a = 0; for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
const toRing = flat => { const r = []; for (let i = 0; i < flat.length; i += 2) r.push([flat[i], flat[i + 1]]); return r; };
// Vertical walls along a ring; outward-facing for outer rings, courtyard-facing for holes.
function addWalls(B, ring, y0, y1, color, outer = true, uScale = .25, vScale = 1 / 3.2, offset = 0) {
  let r = ring;
  const a = ringArea(r);
  if ((outer && a < 0) || (!outer && a > 0)) r = [...r].reverse();
  let s = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const [ax0, az0] = r[i], [bx0, bz0] = r[(i + 1) % n];
    const dx = bx0 - ax0, dz = bz0 - az0, L = Math.hypot(dx, dz);
    if (L < .05) continue;
    const ox = dz / L * offset, oz = -dx / L * offset;
    const ax = ax0 + ox, az = az0 + oz, bx = bx0 + ox, bz = bz0 + oz;
    const u0 = s * uScale, u1 = (s + L) * uScale; s += L;
    const a0 = B.v(ax, y0, az, u0, y0 * vScale, color), b0 = B.v(bx, y0, bz, u1, y0 * vScale, color);
    const b1 = B.v(bx, y1, bz, u1, y1 * vScale, color), a1 = B.v(ax, y1, az, u0, y1 * vScale, color);
    B.tri(a0, b1, b0); B.tri(a0, a1, b1);
  }
}
function addCap(B, outer, holes, y, color, uvScale = 0) {
  const contour = outer.map(p => new THREE.Vector2(p[0], p[1]));
  const hs = holes.map(h => h.map(p => new THREE.Vector2(p[0], p[1])));
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(contour, hs); } catch { return; }
  const all = contour.concat(...hs), base = B.n;
  for (const p of all) B.v(p.x, y, p.y, p.x * uvScale, p.y * uvScale, color);
  for (const t of tris) B.tri(base + t[0], base + t[2], base + t[1]);
}

/* ---------------- spatial grids ---------------- */
const EMPTY = [];
class Grid {
  constructor(cell = 32) { this.c = cell; this.m = new Map(); }
  add(minX, minZ, maxX, maxZ, item) {
    const c = this.c;
    for (let i = Math.floor(minX / c); i <= Math.floor(maxX / c); i++)
      for (let j = Math.floor(minZ / c); j <= Math.floor(maxZ / c); j++) {
        const k = i * 100003 + j; let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(item);
      }
  }
  get(x, z) { return this.m.get(Math.floor(x / this.c) * 100003 + Math.floor(z / this.c)) || EMPTY; }
}
const bGrid = new Grid(24), tGrid = new Grid(16), wGrid = new Grid(60), rGrid = new Grid(24), barGrid = new Grid(24);
const obbs = []; // oriented box colliders for hand-built ornaments
function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function inPoly(x, z, P) {
  if (x < P.minX || x > P.maxX || z < P.minZ || z > P.maxZ) return false;
  if (!pointInRing(x, z, P.outer)) return false;
  for (const h of P.holes) if (pointInRing(x, z, h)) return false;
  return true;
}
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
  return Math.hypot(x - (ax + t * dx), z - (az + t * dz));
}
function ringDist(x, z, r) {
  let d = 1e9;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) d = Math.min(d, segDist(x, z, r[j][0], r[j][1], r[i][0], r[i][1]));
  return d;
}
function polyHit(x, z, P, rad) {
  if (x < P.minX - rad || x > P.maxX + rad || z < P.minZ - rad || z > P.maxZ + rad) return false;
  if (inPoly(x, z, P)) return true;
  if (ringDist(x, z, P.outer) < rad) return true;
  for (const h of P.holes) if (ringDist(x, z, h) < rad) return true;
  return false;
}
function mkPoly(outer, holes = []) {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const [x, z] of outer) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
  return { outer, holes, minX, maxX, minZ, maxZ };
}
const oGrid = new Grid(16);
function addOBB(cx, cz, angle, len, wid, top = 999, bottom = -100) {
  const o = { cx, cz, ux: Math.cos(angle), uz: Math.sin(angle), hl: len / 2, hw: wid / 2, top, bottom }, r = Math.hypot(len, wid) / 2 + 2; obbs.push(o); oGrid.add(cx - r, cz - r, cx + r, cz + r, o);
}

/* ---------------- world state filled by buildWorld() ---------------- */
let DATA, BOUNDS, LM = {};
const buildingsByName = {};
const waterPolys = [];
const walkLines = [];
let tanner = null;
const mist = { geo: null, pos: null, seed: null, n: 600 };
const shells = [];
let goldFoot, statuePos = { x: 0, z: 0 }, homeBuilding = null, homeBeacon;

const c3 = hex => new THREE.Color(hex);
function jitter(base, amt) { const c = base.clone(); const k = 1 + (rnd() - .5) * amt; c.r *= k; c.g *= k; c.b *= k; return c; }

function buildWorld(data) {
  DATA = data;
  const [bx0, bz0, bx1, bz1] = data.bounds;
  BOUNDS = { minX: bx0, minZ: bz0, maxX: bx1, maxZ: bz1 };
  LM = data.landmarks;

  // ground
  const base = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), ground('grass', 0x4f6a2c));
  base.rotation.x = -Math.PI / 2; base.receiveShadow = true; scene.add(base);

  // land-use areas
  const AREA = {
    grass: { y: .02, color: 0x56722f, k: 'grass' }, cemetery: { y: .02, color: 0x4c682c, k: 'grass' }, pitch: { y: .03, color: 0x3f7a2c, k: 'grass' },
    parking: { y: .035, color: 0x6a6b6d, k: 'road' }, plaza: { y: .04, color: 0xa8604a, k: 'brick' }, fountain: { y: .05, color: 0x8b8a85, k: 'walk' }, water: { y: .03, color: 0x0f2a2e, k: 'water' },
  };
  const layer = (kind, color, n) => ground(kind, color, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -n, polygonOffsetUnits: -n * 2 });
  const areaB = {};
  for (const a of data.areas) {
    const outer = toRing(a.p), holes = (a.h || []).map(toRing);
    const B = areaB[a.t] || (areaB[a.t] = new Batch());
    addCap(B, outer, holes, AREA[a.t].y, WHITE, .25);
    if (a.t === 'water') { const Pp = mkPoly(outer, holes); waterPolys.push(Pp); wGrid.add(Pp.minX, Pp.minZ, Pp.maxX, Pp.maxZ, Pp); }
    if (a.t === 'fountain') { const Pp = mkPoly(outer, holes); tanner = { x: (Pp.minX + Pp.maxX) / 2, z: (Pp.minZ + Pp.maxZ) / 2, r: Math.min(Pp.maxX - Pp.minX, Pp.maxZ - Pp.minZ) / 2 }; }
  }
  for (const [t, B] of Object.entries(areaB)) {
    const A = AREA[t];
    const mat = layer(A.k, A.color, 1);
    B.mesh(mat, { shadow: false, normalUp: true });
  }

  // roads, paths, bridges
  const ROADMAT = {
    side: { y: .05, color: 0x9b968c, k: 'walk', n: 2 }, footway: { y: .065, color: 0xaaa499, k: 'walk', n: 3 }, path: { y: .065, color: 0xa89878, k: 'walk', n: 3 },
    pedestrian: { y: .07, color: 0xa35c46, k: 'brick', n: 4 }, steps: { y: .075, color: 0xaaa59b, k: 'walk', n: 4 }, cycleway: { y: .078, color: 0x6d5450, k: 'road', n: 5 },
    car: { y: .085, color: 0x8c8d90, k: 'road', n: 6 }, line: { y: .095, color: 0xd9a92c, k: 'road', n: 8 }, white: { y: .096, color: 0xe8e6e0, k: 'road', n: 8 }, bridge: { y: .4, color: 0x77766f, k: 'road', n: 2 },
  };
  const STREET = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'residential', 'unclassified']), MAJOR = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'motorway']);
  const roadB = {};
  const RB = k => roadB[k] || (roadB[k] = new Batch());
  const parapet = new Batch();
  for (const r of data.roads) {
    const pts = toRing(r.p);
    const kind = r.b ? 'bridge' : ({ footway: 'footway', path: 'path', cycleway: 'cycleway', steps: 'steps', pedestrian: 'pedestrian' }[r.t] || 'car');
    const y = ROADMAT[kind].y;
    ribbon(RB(kind), pts, r.w, y);
    if (r.b) for (const s of [-1, 1]) addLineWall(parapet, offsetLine(pts, s * (r.w / 2 - .15)), .4, 1.4, c3(0x9a5440));
    if (STREET.has(r.t) && !r.b) { ribbon(RB('side'), pts, r.w + (MAJOR.has(r.t) ? 6 : 4), ROADMAT.side.y); for (const s of [-1, 1]) { const q = offsetLine(pts, s * (r.w / 2 + 1.3)); let L = 0; for (let i = 1; i < q.length; i++) L += Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]); if (L > 25) walkLines.push({ pts: q, len: L }); } }
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      rGrid.add(Math.min(ax, bx) - r.w, Math.min(az, bz) - r.w, Math.max(ax, bx) + r.w, Math.max(az, bz) + r.w, { ax, az, bx, bz, w: r.w, n: r.n, b: !!r.b, t: r.t, src: r });
    }
    if ((r.t === 'footway' || r.t === 'pedestrian') && !r.b) {
      let len = 0; for (let i = 0; i < pts.length - 1; i++) len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      if (len > 25) walkLines.push({ pts, len });
    }
  }
  markings(data, RB('line'), RB('white'), ROADMAT, MAJOR);
  parapet.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, side: THREE.DoubleSide }));

  // buildings
  const aprons = RB('side');
  const wallB = {}, storefront = new Batch(), roofFlat = new Batch(), roofPitch = new Batch(), trimB = new Batch();
  const ROOF_SLATE = c3(0x4f545c), ROOF_HOUSE = [0x4a4d52, 0x5b5148, 0x3f4548, 0x6a5f55, 0x4d5a52, 0x5c5f66].map(c3);
  const SHOPPY = new Set(['tan', 'cream', 'slate', 'shopbrick']);
  const bandB = {};
  const TRIM = { hemenway: 0xd8d0bd, hastings: 0x7d4a39, hauser: 0xc9653c, poundbrick: 0xbdb7aa, griswold: 0xbdb7aa, brick: 0xe4dccb, darkbrick: 0xd8cfbc, shopbrick: 0xd8cfbc, granite: 0xc8c3b7, limestone: 0xe2dfd7, limestone2: 0xd9d2c1, brownstone: 0xcdb48f, austin: 0xd8c9a4, stucco: 0xf2ece0, tan: 0xefe7d6, cream: 0xf6f1e6, slate: 0xe8eaec, modernbrick: 0x6a6a6a };
  const chimneys = [];
  for (const b of data.buildings) {
    const outer = toRing(b.p), holes = (b.h || []).map(toRing);
    const y0 = b.m || 0, y1 = b.y, style = FACADES[b.s] ? b.s : 'brick';
    const col = b.c ? jitter(c3(b.c), .06) : jitter(WHITE, .1);
    const B = wallB[style] || (wallB[style] = new Batch());
    // windows line up with the real number of storeys where OSM knows it
    const floors = b.l || Math.max(1, Math.round((y1 - y0) / (style === 'clap' ? 3 : 3.5)));
    const vS = FACADES[style].full ? 1 / Math.max(2.4, y1 - y0) : floors / Math.max(2.4, y1 - y0); // "full" textures span the whole wall
    addWalls(B, outer, y0, y1, col, true, .25, vS);
    for (const h of holes) addWalls(B, h, y0, y1, col, false, .25, vS);
    if (SHOPPY.has(style) && y1 > 6 && y0 === 0) ribbon(aprons, [...outer, outer[0]], 7, ROADMAT.side.y - .002);
    if (SHOPPY.has(style) && y1 > 6 && y0 === 0) addWalls(storefront, outer, 0, 4.2, c3(pick([0x2f5d50, 0x7a1222, 0x1d3b5c, 0x3a3a3a, 0x6b4a2b])).lerp(WHITE, .5), true, 1 / 12, 1 / 4.2, .06); // pale tint so the glass still reads
    if (y0 > 0) addCap(roofFlat, outer, holes, y0, c3(0x8a8a8a));
    // stone base course and a projecting cornice give the masonry buildings some depth
    const trim = TRIM[style];
    if (trim && y0 === 0 && y1 > 5) {
      const tc = jitter(c3(trim), .05);
      addWalls(trimB, outer, 0, .9, tc, true, .25, 1, .09);
      addWalls(trimB, outer, y1 - .55, y1 + .05, tc, true, .25, 1, .28);
      if (y1 > 12) addWalls(trimB, outer, 3.6, 3.85, tc, true, .25, 1, .06); // string course over the ground floor
    }
    for (const [tex, a, z] of BANDS[b.n] || []) {
      const ya = a < 0 ? y1 + a : a, yb = z < 0 ? y1 + z : z;
      addWalls(bandB[tex] || (bandB[tex] = new Batch()), outer, ya, yb, WHITE, true, .25, 1 / (yb - ya), .07);
    }
    const roofCol = b.s === 'clap' ? pick(ROOF_HOUSE) : (b.n === 'Weld Boathouse' ? c3(0xa24a30) : b.n?.startsWith('Memorial Hall') ? c3(0x6e4b4a) : jitter(ROOF_SLATE, .1));
    if (b.r === 's') skeletonRoof(outer, holes, y1, b.rh, roofCol);
    else if (b.r && b.o) {
      addPitchedRoof(roofPitch, B, b.o, y1, b.rh, b.r, roofCol, col);
      if (style === 'clap' && b.o[2] > 6) chimneys.push([b.o, y1, b.rh, rnd()]);
    } else { addCap(roofFlat, outer, holes, y1, jitter(c3(0x7c7b78), .15)); if (style !== 'clap' && y1 > 7) addWalls(B, outer, y1, y1 + .7, col, true, .25, vS); }
    const Pp = mkPoly(outer, holes); Pp.top = y1 + (b.rh || 0) + (style !== 'clap' && !b.r ? .7 : 0); Pp.bottom = y0; Pp.name = b.n;
    bGrid.add(Pp.minX, Pp.minZ, Pp.maxX, Pp.maxZ, Pp);
    if (b.n && (!buildingsByName[b.n] || (Pp.maxX - Pp.minX) > (buildingsByName[b.n].maxX - buildingsByName[b.n].minX))) buildingsByName[b.n] = Pp;
    if (b.home) homeBuilding = Pp;
  }
  for (const [k, B] of Object.entries(roadB)) B.mesh(layer(ROADMAT[k].k, ROADMAT[k].color, ROADMAT[k].n), { shadow: k === 'bridge', normalUp: true });
  const glazed = (map, o) => { const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: .88 }); m.userData.fx = facadeFx(map.aux, o); return m; };
  for (const [style, B] of Object.entries(wallB)) B.mesh(glazed(facade(style), { full: !!FACADES[style].full }));
  storefront.mesh(glazed(shopTex, { shop: true }), { shadow: false });
  roofFlat.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .95, side: THREE.DoubleSide }), { normalUp: true });
  roofPitch.mesh(new THREE.MeshStandardMaterial({ map: slateTex, vertexColors: true, roughness: .8, side: THREE.DoubleSide, flatShading: true }));
  trimB.mesh(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8 }));
  for (const [tex, B] of Object.entries(bandB)) B.mesh(new THREE.MeshStandardMaterial({ map: getBandTex()[tex], roughness: .9 }));
  // brick chimneys on the wooden houses
  if (chimneys.length) {
    const ch = new THREE.InstancedMesh(new THREE.BoxGeometry(.9, 1, .9), new THREE.MeshStandardMaterial({ map: facade('brick'), roughness: .9 }), chimneys.length);
    const o = new THREE.Object3D();
    chimneys.forEach(([ob, y, rh, r], i) => {
      const [cx, cz, L, , ang] = ob, s = (r - .5) * L * .6, h = rh + 1.6;
      o.position.set(cx + Math.cos(ang) * s, y + h / 2, cz + Math.sin(ang) * s); o.rotation.set(0, -ang, 0); o.scale.set(1, h, 1); o.updateMatrix(); ch.setMatrixAt(i, o.matrix);
    });
    ch.castShadow = true; scene.add(ch);
  }

  // fences, walls, hedges
  const fenceB = new Batch(), wallBar = new Batch(), hedgeB = new Batch();
  const BAR = { fence: { h: 1.8, B: fenceB }, wall: { h: 1.4, B: wallBar }, hedge: { h: 1.3, B: hedgeB } };
  for (const bar of data.barriers) {
    const pts = toRing(bar.p), cfg = BAR[bar.t];
    if (!cfg) continue;
    addLineWall(cfg.B, pts, 0, cfg.h, WHITE, bar.t === 'fence' ? 1 / 1.6 : .5, bar.t === 'fence' ? 1 / cfg.h : 1 / 1.4);
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      barGrid.add(Math.min(ax, bx) - 1, Math.min(az, bz) - 1, Math.max(ax, bx) + 1, Math.max(az, bz) + 1, { ax, az, bx, bz, h: cfg.h });
    }
  }
  fenceB.mesh(new THREE.MeshStandardMaterial({ map: fenceTex, transparent: true, alphaTest: .5, side: THREE.DoubleSide, roughness: .5 }), { receive: false });
  wallBar.mesh(new THREE.MeshStandardMaterial({ map: facade('brick'), side: THREE.DoubleSide, roughness: .9 }));
  hedgeB.mesh(new THREE.MeshStandardMaterial({ color: 0x3f6b33, map: grassTex, side: THREE.DoubleSide, roughness: 1 }));

  plantTrees(data);
  mergeStatic(skelRoofs);
  const from = scene.children.length;
  buildOrnaments(data);
  mergeStatic(scene.children.slice(from));
  buildShells();
  lightCity(data);
}

const skelRoofs = [];
// A roof that rises from every wall at the same pitch, for footprints that aren't rectangles:
// an extrusion whose top bevel shrinks the outline inward as it climbs.
function skeletonRoof(outer, holes, y, rh, col) {
  const shape = new THREE.Shape(outer.map(p => new THREE.Vector2(p[0], -p[1])));
  for (const hl of holes) shape.holes.push(new THREE.Path(hl.map(p => new THREE.Vector2(p[0], -p[1]))));
  const inset = Math.min(6.2, rh * .9);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: .01, bevelEnabled: true, bevelThickness: rh, bevelSize: inset, bevelOffset: -inset, bevelSegments: 1, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, y, 0);
  const n = geo.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.set([col.r, col.g, col.b], i * 3); geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  const m = new THREE.Mesh(geo, skeletonRoof.mat ||= new THREE.MeshStandardMaterial({ vertexColors: true, map: slateTex, roughness: .8, side: THREE.DoubleSide, flatShading: true }));
  m.castShadow = m.receiveShadow = true; scene.add(m); skelRoofs.push(m);
}
function offsetLine(pts, d) {
  return pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
    return [p[0] + dz / L * d, p[1] - dx / L * d];
  });
}
function ribbon(B, pts, w, y) {
  const n = pts.length; if (n < 2) return;
  const hw = w / 2, base = B.n;
  for (let i = 0; i < n; i++) {
    let nx = 0, nz = 0;
    for (const [a, b] of [[i - 1, i], [i, i + 1]]) {
      if (a < 0 || b >= n) continue;
      const dx = pts[b][0] - pts[a][0], dz = pts[b][1] - pts[a][1], L = Math.hypot(dx, dz) || 1;
      nx += dz / L; nz += -dx / L;
    }
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    let k = 1;
    if (i > 0 && i < n - 1) {
      const dx = pts[i + 1][0] - pts[i][0], dz = pts[i + 1][1] - pts[i][1], LL = Math.hypot(dx, dz) || 1;
      const c = Math.abs(nx * dz / LL - nz * dx / LL); k = Math.min(2.2, 1 / Math.max(c, .45));
    }
    B.v(pts[i][0] + nx * hw * k, y, pts[i][1] + nz * hw * k);
    B.v(pts[i][0] - nx * hw * k, y, pts[i][1] - nz * hw * k);
  }
  for (let i = 0; i < n - 1; i++) { const a = base + i * 2; B.tri(a, a + 2, a + 1); B.tri(a + 1, a + 2, a + 3); }
  // round end caps hide gaps at junctions
  for (const i of [0, n - 1]) {
    const c = B.v(pts[i][0], y, pts[i][1]), seg = 8, first = B.n;
    for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI * 2; B.v(pts[i][0] + Math.cos(a) * hw, y, pts[i][1] + Math.sin(a) * hw); }
    for (let k = 0; k < seg; k++) B.tri(c, first + k + 1, first + k);
  }
}
function addLineWall(B, pts, y0, y1, color = WHITE, uScale = .5, vScale = 1) {
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
    const a0 = B.v(ax, y0, az, s * uScale, y0 * vScale, color), b0 = B.v(bx, y0, bz, (s + L) * uScale, y0 * vScale, color);
    const b1 = B.v(bx, y1, bz, (s + L) * uScale, y1 * vScale, color), a1 = B.v(ax, y1, az, s * uScale, y1 * vScale, color);
    B.tri(a0, b0, b1); B.tri(a0, b1, a1); s += L;
  }
}
function addPitchedRoof(R, W, o, y, rh, kind, roofCol, wallCol) {
  const [cx, cz, L, Wd, ang] = o;
  const ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux;
  const P = (s, t, yy) => [cx + ux * s + vx * t, yy, cz + uz * s + vz * t];
  const ov = .35, hl = L / 2 + ov, hw = Wd / 2 + ov, yb = y - .15;
  // slate texture: one tile = 2 m along the eaves by 2 m up the slope
  const quad = (a, b, c, d, col) => {
    const w = Math.hypot(b[0] - a[0], b[2] - a[2]) / 2, sl = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]) / 2;
    const i = [R.v(a[0], a[1], a[2], 0, 0, col), R.v(b[0], b[1], b[2], w, 0, col), R.v(c[0], c[1], c[2], w, sl, col), R.v(d[0], d[1], d[2], 0, sl, col)];
    R.tri(i[0], i[1], i[2]); R.tri(i[0], i[2], i[3]);
  };
  const tri = (B, a, b, c, col, uv = false) => {
    const mk = p => B.v(p[0], p[1], p[2], uv ? (p[0] * vx + p[2] * vz) * .25 : 0, uv ? p[1] / 3.2 : 0, col);
    let i = [a, b, c].map(mk); B.tri(i[0], i[1], i[2]);
    i = [a, c, b].map(mk); B.tri(i[0], i[1], i[2]);
  };
  const c1 = P(-hl, -hw, yb), c2 = P(hl, -hw, yb), c3_ = P(hl, hw, yb), c4 = P(-hl, hw, yb);
  if (kind === 'g') {
    const r1 = P(-hl, 0, y + rh), r2 = P(hl, 0, y + rh);
    quad(c1, c2, r2, r1, roofCol); quad(c3_, c4, r1, r2, roofCol);
    tri(W, P(-L / 2, -Wd / 2, y), P(-L / 2, Wd / 2, y), P(-L / 2, 0, y + rh - .1), wallCol, true);
    tri(W, P(L / 2, -Wd / 2, y), P(L / 2, Wd / 2, y), P(L / 2, 0, y + rh - .1), wallCol, true);
  } else {
    const k = Math.max(0, hl - hw), r1 = P(-k, 0, y + rh), r2 = P(k, 0, y + rh);
    quad(c1, c2, r2, r1, roofCol); quad(c3_, c4, r1, r2, roofCol);
    tri(R, c4, c1, r1, roofCol); tri(R, c2, c3_, r2, roofCol);
  }
}

// Yellow centre lines, white edge lines and zebra crossings, broken wherever two streets meet.
function markings(data, Y, W, RM, MAJOR) {
  const done = [];
  const FOOT = new Set(['footway', 'path', 'cycleway', 'steps', 'pedestrian', 'service']), inOther = (x, z, r) => { for (const s of rGrid.get(x, z)) if (!FOOT.has(s.t) && s.src !== r && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.w / 2 + 1.4) return true; return false; };
  const strip = (B, ax, az, bx, bz, w, y) => { const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L * w / 2, nz = dx / L * w / 2, a = B.v(ax + nx, y, az + nz); B.v(ax - nx, y, az - nz); B.v(bx + nx, y, bz + nz); B.v(bx - nx, y, bz - nz); B.tri(a, a + 2, a + 1); B.tri(a + 1, a + 2, a + 3); };
  for (const r of data.roads) {
    const pts = toRing(r.p);
    if (MAJOR.has(r.t) && !r.b) for (const [B, off, y] of [[Y, -.13, RM.line.y], [Y, .13, RM.line.y], [W, r.w / 2 - .35, RM.white.y], [W, .35 - r.w / 2, RM.white.y]]) {
      const q = offsetLine(pts, off); for (let i = 1; i < q.length; i++) { const [ax, az] = q[i - 1], [bx, bz] = q[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 2.5)); for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1; if (!inOther((x0 + x1) / 2, (z0 + z1) / 2, r)) strip(B, x0, z0, x1, z1, .11, y); } }
    }
    if (r.t === 'footway' && !r.b) for (let i = 1; i < pts.length; i++) { // a footway running across a street is a crossing
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az); if (L < 1) continue; const ux = (bx - ax) / L, uz = (bz - az) / L; let st = null;
      const end = (a, b) => { const len = b - a; if (len < 4.5 || len > 26) return; const mx = ax + ux * (a + b) / 2, mz = az + uz * (a + b) / 2; if (done.some(q => Math.hypot(q[0] - mx, q[1] - mz) < 7)) return; done.push([mx, mz]); const n = Math.floor(len / 1.15); for (let k = 0; k < n; k++) { const s = a + (k + .5) * len / n, x = ax + ux * s, z = az + uz * s; strip(W, x - uz * 1.45, z + ux * 1.45, x + uz * 1.45, z - ux * 1.45, .52, RM.white.y + .001); } };
      for (let s = 0; s <= L; s += .5) { let on = false; for (const q of rGrid.get(ax + ux * s, az + uz * s)) if (!FOOT.has(q.t) && !q.b && q.w > 5 && Math.abs((q.bx - q.ax) * ux + (q.bz - q.az) * uz) < .5 * Math.hypot(q.bx - q.ax, q.bz - q.az) && segDist(ax + ux * s, az + uz * s, q.ax, q.az, q.bx, q.bz) < q.w / 2 - .3) { on = true; break; } if (on && st === null) st = s; if (!on && st !== null) { end(st, s); st = null; } } if (st !== null) end(st, L);
    }
  }
}
// Hand-built ornaments arrive as thousands of little meshes; fold them into one mesh per material.
function mergeStatic(roots) {
  const by = new Map(), skip = new Set([goldFoot, homeBeacon]);
  const walk = o => { if (skip.has(o)) return; for (const c of [...o.children]) walk(c); if (o.isMesh && !o.isInstancedMesh && !Array.isArray(o.material) && !o.children.length) { o.updateWorldMatrix(true, false); const k = o.material.uuid + o.castShadow + o.receiveShadow; (by.get(k) || by.set(k, []).get(k)).push(o); } };
  roots.forEach(walk);
  for (const list of by.values()) {
    if (list.length < 2) continue; let nv = 0, ni = 0; for (const m of list) { const c = m.geometry.attributes.position.count; nv += c; ni += m.geometry.index ? m.geometry.index.count : c; }
    const P_ = new Float32Array(nv * 3), N_ = new Float32Array(nv * 3), T_ = new Float32Array(nv * 2), C_ = list[0].material.vertexColors ? new Float32Array(nv * 3) : null, I_ = new Uint32Array(ni); let v = 0, i = 0;
    for (const m of list) { const g = m.geometry.clone().applyMatrix4(m.matrixWorld), c = g.attributes.position.count; if (!g.attributes.normal) g.computeVertexNormals(); P_.set(g.attributes.position.array, v * 3); N_.set(g.attributes.normal.array, v * 3); if (g.attributes.uv) T_.set(g.attributes.uv.array, v * 2); if (C_ && g.attributes.color) C_.set(g.attributes.color.array, v * 3); if (g.index) for (const q of g.index.array) I_[i++] = q + v; else for (let k = 0; k < c; k++) I_[i++] = v + k; v += c; m.removeFromParent(); m.geometry.dispose(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P_, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N_, 3)); g.setAttribute('uv', new THREE.BufferAttribute(T_, 2)); if (C_) g.setAttribute('color', new THREE.BufferAttribute(C_, 3)); g.setIndex(new THREE.BufferAttribute(I_, 1));
    const o = new THREE.Mesh(g, list[0].material); o.castShadow = list[0].castShadow; o.receiveShadow = list[0].receiveShadow; scene.add(o);
  }
}
// Street lamps, Yard lanterns, the light they throw, and the grass blades.
function lightCity(data) {
  const lamps = [], lanterns = [], glows = [], STREET = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'residential']);
  const each = (pts, step, f) => { let d = step * .4, side = 1; for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az); while (d < L) { f(ax + (bx - ax) * d / L, az + (bz - az) * d / L, (bx - ax) / L, (bz - az) / L, side); side = -side; d += step; } d -= L; } };
  const clear = (x, z, l, r) => !solidAt(x, z, .4) && !nearRoad(x, z, .25) && !inWater(x, z) && !l.some(q => Math.hypot(q[0] - x, q[1] - z) < r);
  for (const r of data.roads) { if (r.b) continue; const pts = toRing(r.p);
    if (STREET.has(r.t)) each(pts, r.t === 'residential' ? 40 : 30, (x, z, ux, uz, s) => { const o = r.w / 2 + .8, px = x - uz * o * s, pz = z + ux * o * s, dx = uz * s, dz = -ux * s; if (lamps.length < 800 && clear(px, pz, lamps, 18)) { lamps.push([px, pz, Math.atan2(-dz, dx)]); tGrid.add(px - .5, pz - .5, px + .5, pz + .5, { x: px, z: pz, r: .15 }); } });
    else if (r.t === 'footway' || r.t === 'pedestrian') each(pts, 24, (x, z, ux, uz, s) => { const o = r.w / 2 + .5, px = x - uz * o * s, pz = z + ux * o * s; if (lanterns.length < 520 && Math.hypot(px - 30, pz + 60) < 420 && clear(px, pz, lanterns, 17)) lanterns.push([px, pz]); });
  }
  for (const [x, z, nx, nz, w, , name] of data.signs || []) { let h = 7; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const c = [[255, 190, 120], [255, 90, 110], [120, 190, 255], [255, 160, 70]][h % 4]; glows.push([x + nx * 2.2, z + nz * 2.2, Math.max(7, w), c, .42]); }
  World.buildLamps(scene, lamps, lanterns, glows, BOUNDS);
  // where grass may grow, 1 m per pixel
  const w = BOUNDS.maxX - BOUNDS.minX, h = BOUNDS.maxZ - BOUNDS.minZ, c = document.createElement('canvas'); c.width = 2048; c.height = 2048; const g = c.getContext('2d'); g.scale(2048 / w, 2048 / h); g.translate(-BOUNDS.minX, -BOUNDS.minZ); g.fillStyle = '#fff'; g.fillRect(BOUNDS.minX, BOUNDS.minZ, w, h); g.fillStyle = g.strokeStyle = '#000'; g.lineCap = g.lineJoin = 'round';
  const poly = r => { g.beginPath(); for (const q of [r.p, ...(r.h || [])]) { g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.closePath(); } };
  for (const a of data.areas) { g.fillStyle = a.t === 'grass' || a.t === 'cemetery' || a.t === 'pitch' ? '#fff' : '#000'; poly(a); g.fill('evenodd'); }
  g.fillStyle = '#000'; for (const r of data.roads) { g.lineWidth = r.w + (STREET.has(r.t) ? 6.4 : .9); g.beginPath(); g.moveTo(r.p[0], r.p[1]); for (let i = 2; i < r.p.length; i += 2) g.lineTo(r.p[i], r.p[i + 1]); g.stroke(); }
  for (const b of data.buildings) { poly(b); g.fill(); g.lineWidth = b.s === 'clap' ? 1 : 3; g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter;
  grass = World.buildGrass(scene, t, new THREE.Vector4(BOUNDS.minX, BOUNDS.minZ, w, h), gfx.q.grass);
}

/* ---------------- trees ---------------- */
function plantTrees(data) {
  const pts = [];
  for (let i = 0; i < data.trees.length; i += 2) pts.push([data.trees[i], data.trees[i + 1]]);
  // fill lawns and parks with extra trees where OSM has none mapped
  let extra = 0;
  for (const a of data.areas) {
    if (a.t !== 'grass' && a.t !== 'cemetery') continue;
    const outer = toRing(a.p), Pp = mkPoly(outer, (a.h || []).map(toRing));
    const n = Math.min(60, Math.floor(Math.abs(ringArea(outer)) / 420));
    for (let k = 0, tries = 0; k < n && tries < n * 8 && extra < 2600; tries++) {
      const x = rr(Pp.minX, Pp.maxX), z = rr(Pp.minZ, Pp.maxZ);
      if (!inPoly(x, z, Pp) || solidAt(x, z, 3) || nearRoad(x, z, 2) || inWater(x, z)) continue;
      pts.push([x, z]); k++; extra++;
    }
  }
  const ok = pts.filter(([x, z]) => !solidAt(x, z, 1.2));
  for (const [x, z] of ok) tGrid.add(x - .5, z - .5, x + .5, z + .5, { x, z, r: .28 });
  updateTrees = World.buildTrees(scene, ok);
}

/* ---------------- hand-built details placed at their OSM positions ---------------- */
function box(w, h, d, mat, x, y, z, parent = scene, rotY = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.rotation.y = rotY; m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
function cyl(rt, rb, h, mat, x, y, z, seg = 14, parent = scene) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
// A classical portico or colonnade standing in front of a facade line [ax, az, bx, bz, nx, nz]
// (n = outward normal). Columns get a base, a slightly tapered shaft and an Ionic or Doric capital.
function portico(edge, o) {
  const [ax, az, bx, bz, nx, nz] = edge, L = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / L, uz = (bz - az) / L, rot = Math.atan2(-uz, ux), ang = Math.atan2(uz, ux);
  const mx = (ax + bx) / 2, mz = (az + bz) / 2;
  const at = (s, out) => [mx + ux * s + nx * out, mz + uz * s + nz * out];
  const span = o.span || L, n = o.count || Math.max(2, Math.round(span / o.spacing) + 1);
  const mat = o.mat, y0 = o.podium, top = y0 + o.colH;
  // podium and steps
  let [px, pz] = at(0, o.podiumDepth / 2);
  box(span + 2, y0, o.podiumDepth, mat, px, y0 / 2, pz, scene, rot); addOBB(px, pz, ang, span + 2, o.podiumDepth, y0);
  const rise = y0 / o.steps, sw = (span + 2) * o.stepsSpan;
  for (let k = 0; k < o.steps - 1; k++) {
    const h = y0 - rise * (k + 1); [px, pz] = at(0, o.podiumDepth + .45 * (k + 1) - .22);
    box(sw, h, .45, mat, px, h / 2, pz, scene, rot); addOBB(px, pz, ang, sw, .45, h);
  }
  // screen wall of tall windows behind the columns
  if (o.screen) {
    const tex = canvasTex(128, 256, (g, w, h) => {
      // green-grey metal window wall: three panes across, six tiers, warm reading-room light behind
      g.fillStyle = '#566660'; g.fillRect(0, 0, w, h);
      for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) {
        const x = 7 + c * 39, y = 6 + r * 41, gw = 35, gh = 36;
        const gr = g.createLinearGradient(x, y, x, y + gh); gr.addColorStop(0, '#c99a52'); gr.addColorStop(1, '#8c6a3c');
        g.fillStyle = r === 4 ? '#3c4743' : gr; g.fillRect(x, y, gw, gh);
        g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(x + 2, y + 2, 10, gh - 4);
      }
      g.fillStyle = '#46524d'; g.fillRect(0, 168, w, 6); // decorative transom band
    });
    tex.repeat.set(n - 1, 1);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(span, o.colH), new THREE.MeshStandardMaterial({ map: tex, roughness: .5 }));
    // just behind the columns, so it stays in front of the facade's small jogs in and out
    [px, pz] = at(0, Math.max(.12, o.setOut - o.r - .25)); scr.position.set(px, y0 + o.colH / 2, pz); scr.rotation.y = Math.atan2(nx, nz); scene.add(scr);
  }
  // columns
  for (let i = 0; i < n; i++) {
    const s = n === 1 ? 0 : (i / (n - 1) - .5) * span, [cx, cz] = at(s, o.setOut);
    box(o.r * 2.6, .5, o.r * 2.6, mat, cx, y0 + .25, cz, scene, rot);
    cyl(o.r * 1.15, o.r * 1.3, .35, mat, cx, y0 + .67, cz, 20);
    const shaft = cyl(o.r * .84, o.r, o.colH - 1.4, mat, cx, y0 + .85 + (o.colH - 1.4) / 2, cz, 20);
    shaft.receiveShadow = true;
    if (o.order === 'ionic') {
      box(o.r * 2.5, .28, o.r * 2.5, mat, cx, top - .2, cz, scene, rot);
      for (const sv of [-1, 1]) { // volutes
        const v = new THREE.Mesh(new THREE.CylinderGeometry(o.r * .42, o.r * .42, o.r * 2.1, 14), mat);
        // point the volute's axis out of the facade
        v.position.set(cx + ux * sv * o.r * .95, top - .55, cz + uz * sv * o.r * .95);
        v.lookAt(v.position.x + nx, v.position.y, v.position.z + nz); v.rotateX(Math.PI / 2); v.castShadow = true; scene.add(v);
      }
    } else {
      cyl(o.r * 1.2, o.r * .9, .4, mat, cx, top - .45, cz, 16);
      box(o.r * 2.5, .3, o.r * 2.5, mat, cx, top - .1, cz, scene, rot);
    }
    addOBB(cx, cz, ang, o.r * 2, o.r * 2);
  }
  // entablature (architrave, frieze, projecting cornice) spanning from the wall to the column line
  const depth = o.setOut + o.r + .4;
  [px, pz] = at(0, depth / 2);
  box(span + o.r * 3, o.entab * .55, depth, mat, px, top + o.entab * .275, pz, scene, rot);
  box(span + o.r * 3 + .6, o.entab * .45, depth + .6, mat, px, top + o.entab * .775, pz, scene, rot);
  if (o.frieze) { // inscriptions on the frieze: one over the centre, one over the side the viewer sees on the left
    const fy = top + o.entab * .3, fh = o.entab * .36, cw = span * (o.centerPediment?.frac ?? .34);
    const rx = nz, rz = -nx, leftSign = (ux * rx + uz * rz) > 0 ? -1 : 1; // +s is toward the viewer's left if u points left
    if (o.frieze.center) { const [x, z] = at(0, depth + .62); inscription(o.frieze.center, cw - 1, fh, x, fy, z, nx, nz); }
    if (o.frieze.left) { const sl = leftSign * (cw / 2 + (span / 2 - cw / 2) / 2), [x, z] = at(sl, depth + .62); inscription(o.frieze.left, (span / 2 - cw / 2) * .85, fh * .8, x, fy, z, nx, nz); }
  }
  if (o.centerPediment) { // temple front over the middle of the colonnade
    const cw = span * o.centerPediment.frac + o.r * 3, ph = o.centerPediment.h, sh = new THREE.Shape();
    sh.moveTo(-cw / 2, 0); sh.lineTo(cw / 2, 0); sh.lineTo(0, ph); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: depth + 1.2, bevelEnabled: false }); g.translate(0, 0, -(depth + 1.2) / 2);
    [px, pz] = at(0, (depth + 1.2) / 2);
    const m = new THREE.Mesh(g, mat); m.position.set(px, top + o.entab, pz); m.rotation.y = rot; m.castShadow = true; scene.add(m);
    box(cw + .6, .5, depth + 1.4, mat, px, top + o.entab + .1, pz, scene, rot); // raking cornice base
  }
  if (o.pediment) {
    const W = span + o.r * 3 + .6, sh = new THREE.Shape();
    sh.moveTo(-W / 2, 0); sh.lineTo(W / 2, 0); sh.lineTo(0, o.pediment); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: depth + .6, bevelEnabled: false }); g.translate(0, 0, -(depth + .6) / 2);
    const m = new THREE.Mesh(g, mat); m.position.set(px, top + o.entab, pz); m.rotation.y = rot; m.castShadow = true; scene.add(m);
    if (o.tympanumWindow) { // shuttered window in the pediment
      const [wx, wz] = at(0, depth + .62), wy = top + o.entab + o.pediment * .42;
      box(.9, 1.1, .06, M(0x26303b), wx, wy, wz, scene, rot);
      for (const sv of [-1, 1]) box(.45, 1.1, .06, M(0x2f3a40), wx + ux * sv * .72, wy, wz + uz * sv * .72, scene, rot);
    }
  }
}
// Austin Hall's entrance: a sandstone block pierced by three round arches.

// A stone porch pierced by three round arches, standing against a facade line.
function archPorch(edge, o) {
  const [ax, az, bx, bz, nx, nz] = edge, L = Math.hypot(bx - ax, bz - az);
  const ux = (bx - ax) / L, uz = (bz - az) / L;
  const W = o.W ?? 19, H = o.H ?? 10, D = o.D ?? 3.4, aw = o.aw ?? 4.4, spring = o.spring ?? 4.4, gap = o.gap ?? 5.6;
  const sh = new THREE.Shape(); sh.moveTo(-W / 2, 0); sh.lineTo(W / 2, 0); sh.lineTo(W / 2, H); sh.lineTo(-W / 2, H); sh.closePath();
  for (const c of [-gap, 0, gap]) {
    const hole = new THREE.Path(); hole.moveTo(c - aw / 2, 0); hole.lineTo(c + aw / 2, 0); hole.lineTo(c + aw / 2, spring);
    hole.absarc(c, spring, aw / 2, 0, Math.PI, false); hole.lineTo(c - aw / 2, 0); sh.holes.push(hole);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: D, bevelEnabled: false, curveSegments: 16 });
  const sand = M(o.color ?? 0xd4bf98, { side: THREE.DoubleSide }), mx = (ax + bx) / 2 + ux * (o.shift ?? 0), mz = (az + bz) / 2 + uz * (o.shift ?? 0);
  const m = new THREE.Mesh(g, sand); m.castShadow = m.receiveShadow = true;
  // local x → along the facade, local z → outward
  m.matrixAutoUpdate = false;
  m.matrix.set(ux, 0, nx, mx, 0, 1, 0, 0, uz, 0, nz, mz, 0, 0, 0, 1); scene.add(m);
  // voussoir band and a dark recessed doorway inside each arch
  for (const c of [-gap, 0, gap]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(aw / 2 + .35, .35, 6, 16, Math.PI), M(o.trim ?? 0x8a5a45));
    ring.position.set(mx + ux * c + nx * (D + .05), spring, mz + uz * c + nz * (D + .05)); ring.rotation.y = Math.atan2(-uz, ux); scene.add(ring);
    const door = box(aw * .8, spring + 1.4, .2, M(0x3a2a20), mx + ux * c + nx * .15, (spring + 1.4) / 2, mz + uz * c + nz * .15, scene, Math.atan2(-uz, ux));
    door.castShadow = false;
  }
  const outer = (W / 2 + gap + aw / 2) / 2, outerW = W / 2 - gap - aw / 2, inner = gap / 2, innerW = gap - aw;
  for (const [s, w] of [[-outer, outerW], [-inner, innerW], [inner, innerW], [outer, outerW]]) addOBB(mx + ux * s + nx * D / 2, mz + uz * s + nz * D / 2, Math.atan2(uz, ux), w, D); // piers
  const rot = Math.atan2(-uz, ux);
  // steps up to the porch
  const stepMat = M(o.steps ?? 0xd4bf98);
  for (let k = 0; k < 3; k++) box(W + 1 - k * .4, .18 * (3 - k), .55, stepMat, mx + nx * (D + .3 + (2 - k) * .5), .09 * (3 - k), mz + nz * (D + .3 + (2 - k) * .5), scene, rot);
  // clusters of short colonnettes carrying the arches (Austin)
  if (o.colonnettes) {
    const cm = M(0xe0d4b4);
    for (const c of [-gap * 1.5, -gap * .5, gap * .5, gap * 1.5]) for (const d of [-.45, 0, .45]) {
      const x = mx + ux * (c + d) + nx * (D + .25), z = mz + uz * (c + d) + nz * (D + .25);
      cyl(.17, .19, spring - .6, cm, x, (spring - .6) / 2 + .3, z, 10);
      box(.5, .45, .5, cm, x, spring - .1, z, scene, rot);
    }
  }
  // checkerboard spandrel strip above the arches (Austin)
  if (o.spandrel) {
    const tex = getBandTex()[o.spandrel].clone(); tex.needsUpdate = true; tex.repeat.set(W / 4, 1);
    const top = spring + aw / 2 + .8, hh = H - top - .4;
    if (hh > .4) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(W - .6, hh), new THREE.MeshStandardMaterial({ map: tex, roughness: .9 }));
      pl.position.set(mx + nx * (D + .02), top + hh / 2, mz + nz * (D + .02)); pl.rotation.y = Math.atan2(nx, nz); scene.add(pl); }
  }
  // big framed window grid above the arches (Wasserstein)
  if (o.grid) {
    // deep stone frame with heavy mullions: an upper tier of shorter lights over a tall lower tier
    const gt = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#d9d1bf'; g.fillRect(0, 0, w, h);
      const rows = [[8, 92], [112, 136]];
      for (const [y, hh] of rows) for (let c = 0; c < 4; c++) {
        glassFill(g, 12 + c * 60, y, 50, hh, '#2f4048');
        g.fillStyle = '#5d6361'; g.fillRect(12 + c * 60 + 23, y, 4, hh); g.fillRect(12 + c * 60, y + hh * .55, 50, 3);
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(12 + c * 60, y, 50, 6); g.fillRect(12 + c * 60, y, 6, hh);
      }
    });
    const out = (o.H > 10 ? D : 0) + .04;
    const gh = o.grid.y1 - o.grid.y0, pl = new THREE.Mesh(new THREE.PlaneGeometry(o.grid.w, gh), new THREE.MeshStandardMaterial({ map: gt, roughness: .5 }));
    pl.position.set(mx + nx * out, o.grid.y0 + gh / 2, mz + nz * out); pl.rotation.y = Math.atan2(nx, nz); scene.add(pl);
    box(o.grid.w + 1, .5, .9, M(o.color ?? 0xe3dccb), mx + nx * (out + .35), o.grid.y0 - .2, mz + nz * (out + .35), scene, rot);
  }
}
// Storefront signs: every named shop/restaurant/café in OSM, on the street-facing wall of its building.
function buildSigns(signs) {
  if (!signs.length) return;
  const cols = 8, rows = Math.ceil(Math.min(signs.length, 256) / cols), TW = 256, TH = 48;
  const canvas = document.createElement('canvas'); canvas.width = cols * TW; canvas.height = rows * TH;
  const g = canvas.getContext('2d');
  const PALETTE = {
    restaurant: ['#1f4d3a', '#5a1a1a', '#2b2b2b', '#6b3a12'], cafe: ['#4a2e1e', '#1f3d4d', '#2f4a2a'], fast_food: ['#a51c30', '#c46a12', '#1d3b5c'],
    bank: ['#1d3b5c', '#2a4f3a'], bar: ['#2b2b2b', '#4a1a2a'], pub: ['#2f3a20', '#3a2414'], ice_cream: ['#c7487a', '#2f8a8a'],
    hotel: ['#5a1a2a', '#1d2b4a'], shop: ['#1d3b5c', '#a51c30', '#2b2b2b', '#2f5d50', '#6b4a2b', '#5a3a6b', '#b08d2a'],
  };
  const hash = t => { let h = 7; for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  const B = new Batch();
  signs.slice(0, 256).forEach(([x, z, nx, nz, w, y, name, kind], i) => {
    const cx = (i % cols) * TW, cy = Math.floor(i / cols) * TH, pal = PALETTE[kind] || PALETTE.shop, h = hash(name);
    g.fillStyle = pal[h % pal.length]; g.fillRect(cx, cy, TW, TH);
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2; g.strokeRect(cx + 3, cy + 3, TW - 6, TH - 6);
    const light = h % 3 === 0 ? '#f3d58a' : '#ffffff';
    let size = 30; g.font = `bold ${size}px Georgia`;
    while (g.measureText(name).width > TW - 18 && size > 11) { size--; g.font = `${h % 2 ? 'bold' : '600'} ${size}px ${h % 2 ? 'Georgia' : 'system-ui, sans-serif'}`; }
    g.fillStyle = light; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, cx + TW / 2, cy + TH / 2 + 1);
    // a quad facing out of the wall, w metres wide and 0.9 m tall, with its own atlas tile
    // left-to-right as seen by someone on the street looking at the wall
    const ux = nz, uz = -nx, hw = w / 2, hh = .45;
    const u0 = cx / canvas.width, u1 = (cx + TW) / canvas.width, v1 = 1 - cy / canvas.height, v0 = 1 - (cy + TH) / canvas.height;
    const a = B.v(x - ux * hw, y - hh, z - uz * hw, u0, v0), b = B.v(x + ux * hw, y - hh, z + uz * hw, u1, v0);
    const c = B.v(x + ux * hw, y + hh, z + uz * hw, u1, v1), d = B.v(x - ux * hw, y + hh, z - uz * hw, u0, v1);
    B.tri(a, b, c); B.tri(a, c, d); // faces the street
  });
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const sm = new THREE.MeshStandardMaterial({ map: tex, roughness: .5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .1 }); nightMats.push([sm, .06, 3.2]);
  B.mesh(sm, { shadow: false });
}
// A strip of incised capitals, e.g. Langdell's "NON SVB HOMINE SED SVB DEO ET LEGE".
function inscription(text, w, h, x, y, z, nx, nz, { bg = '#dcd8cf', ink = '#4a463c' } = {}) {
  const H = 64, W = Math.max(256, Math.min(4096, Math.round(H * w / h)));
  const tex = canvasTex(W, H, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    let size = Math.round(H * .66);
    const setFont = () => { g.font = `500 ${size}px Georgia, 'Times New Roman', serif`; try { g.letterSpacing = `${Math.round(size * .28)}px`; } catch { /* older browsers */ } };
    setFont(); while (g.measureText(text).width > W * .96 && size > 8) { size--; setFont(); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,.5)'; g.fillText(text, W / 2 + 1, H / 2 + 3); // light catching the bottom edge of the cut
    g.fillStyle = ink; g.fillText(text, W / 2, H / 2 + 1);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: .8 }));
  m.position.set(x, y, z); m.rotation.y = Math.atan2(nx, nz); scene.add(m); return m;
}
function cupola(x, y, z, s = 1) {
  box(2.8 * s, 2.4 * s, 2.8 * s, MAT.white, x, y + 1.2 * s, z);
  cyl(1.05 * s, 1.25 * s, 2.6 * s, MAT.white, x, y + 3.7 * s, z, 8);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1.2 * s, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), MAT.white);
  dome.position.set(x, y + 5 * s, z); dome.castShadow = true; scene.add(dome);
  cyl(.06 * s, .06 * s, 2.2 * s, MAT.gold, x, y + 7 * s, z, 6);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(.22 * s, 8, 6), MAT.gold); ball.position.set(x, y + 6.4 * s, z); scene.add(ball);
}
function buildOrnaments(data) {
  const F = data.features || {};
  // John Harvard statue, facing Johnston Gate
  const sp = LM['John Harvard Statue'] || [0, 0]; statuePos = { x: sp[0], z: sp[1] };
  const gate = F.johnston || [-106, -24];
  const statue = new THREE.Group(); statue.position.set(sp[0], 0, sp[1]);
  statue.rotation.y = Math.atan2(gate[0] - sp[0], gate[1] - sp[1]); scene.add(statue);
  box(2.6, 2.4, 3.4, MAT.granite, 0, 1.2, 0, statue); box(3, .3, 3.8, MAT.granite, 0, 2.55, 0, statue);
  box(1.6, .5, 1.4, MAT.bronze, 0, 3.1, -.1, statue); box(1.6, 1.8, .25, MAT.bronze, 0, 3.9, -.8, statue);
  box(1.1, 1.3, .9, MAT.bronze, 0, 3.9, -.2, statue);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.36, 12, 10), MAT.bronze); head.position.set(0, 4.85, -.15); statue.add(head);
  box(.9, .3, .9, MAT.bronze, 0, 5.15, -.15, statue); box(.9, .4, .9, MAT.bronze, 0, 3.4, .45, statue);
  box(.3, .9, .35, MAT.bronze, .25, 2.95, .85, statue); box(.3, .9, .35, MAT.bronze, -.25, 2.95, .85, statue);
  box(.32, .2, .6, MAT.bronze, .25, 2.6, 1.05, statue);
  goldFoot = box(.34, .22, .66, MAT.gold, -.25, 2.62, 1.12, statue);
  box(.5, .1, .7, M(0xe8e2d0), .35, 3.65, .55, statue);
  addOBB(sp[0], sp[1], -statue.rotation.y, 2.8, 3.6);

  // The Yard's street grid is rotated ~13° from true north; take its axes from Widener's north wall.
  let ex = .974, ez = .227;
  if (F.widener) { const [ax, az, bx, bz] = F.widener; const L = Math.hypot(bx - ax, bz - az); ex = (bx - ax) / L; ez = (bz - az) / L; }
  const nsx = -ez, nsz = ex;

  // Johnston Gate: brick piers and an iron arch
  {
    const g = new THREE.Group(); g.position.set(gate[0], 0, gate[1]); g.rotation.y = Math.atan2(-nsz, nsx); scene.add(g);
    for (const s of [-1, 1]) {
      box(2.4, 6.5, 2.4, MAT.brick, s * 5.2, 3.25, 0, g); box(2.8, .5, 2.8, MAT.stone, s * 5.2, 6.75, 0, g);
      addOBB(gate[0] + nsx * s * 5.2, gate[1] + nsz * s * 5.2, 0, 2.4, 2.4);
    }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(4, .18, 6, 20, Math.PI), MAT.iron); arch.position.set(0, 5.2, 0); g.add(arch);
    box(8, .16, .16, MAT.iron, 0, 5.2, 0, g);
  }

  // Widener: steps and colonnade on the north face
  if (F.widener) {
    const [ax, az, bx, bz, nx, nz] = F.widener, L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const rot = Math.atan2(-ez, ex), ang = Math.atan2(ez, ex), wid = L * .78;
    const at = o => [mx + nx * o, mz + nz * o];
    let [px, pz] = at(2.5);
    box(wid, 2.4, 5, MAT.stone, px, 1.2, pz, scene, rot); addOBB(px, pz, ang, wid, 5, 2.4);
    for (let k = 0; k < 7; k++) {
      const top = 2.4 - .3 * (k + 1); [px, pz] = at(5.5 + k);
      box(wid, top, 1, MAT.stone, px, top / 2, pz, scene, rot); addOBB(px, pz, ang, wid, 1, top);
    }
    const [cx, cz] = at(1.8);
    for (let i = 0; i < 12; i++) {
      const t = (i / 11 - .5) * wid * .92, x = cx + ex * t, z = cz + ez * t;
      cyl(.75, .85, 14, MAT.stone, x, 2.4 + 7, z); box(1.9, .5, 1.9, MAT.stone, x, 2.65, z, scene, rot);
      addOBB(x, z, 0, 1.5, 1.5);
    }
    box(wid, 2.6, 4.2, MAT.stone, cx, 2.4 + 15.3, cz, scene, rot);
  }

  // Memorial Church: portico and steeple on the south facade
  if (F.steeple) {
    const [sx, sz, vx, vz] = F.steeple, ux = vz, uz = -vx, rot = Math.atan2(-uz, ux), wall = 14;
    const face = [sx + vx * 5, sz + vz * 5];
    for (let i = 0; i < 6; i++) {
      const t = (i - 2.5) * 2.9, x = face[0] + vx * 2.4 + ux * t, z = face[1] + vz * 2.4 + uz * t;
      cyl(.5, .55, 10, MAT.white, x, 6.2, z); addOBB(x, z, 0, 1, 1);
    }
    const px = face[0] + vx * 2.4, pz = face[1] + vz * 2.4;
    box(18, 1.2, 4.2, MAT.stone, px, .6, pz, scene, rot); addOBB(px, pz, Math.atan2(uz, ux), 18, 4.2, 1.2);
    box(18.5, 1.4, 4.6, MAT.white, px, 11.9, pz, scene, rot);
    const g = new THREE.Group(); g.position.set(sx, 0, sz); scene.add(g);
    box(8, 8, 8, MAT.white, 0, wall + 4, 0, g, rot); box(8.6, .6, 8.6, MAT.trim, 0, wall + 8.2, 0, g, rot);
    box(6.4, 6, 6.4, MAT.white, 0, wall + 11.2, 0, g, rot); box(7, .5, 7, MAT.trim, 0, wall + 14.4, 0, g, rot);
    cyl(2.4, 2.6, 5, MAT.white, 0, wall + 17, 0, 8, g);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.2, 18, 8), MAT.white); spire.position.set(0, wall + 28.5, 0); spire.castShadow = true; g.add(spire);
    cyl(.06, .06, 3, MAT.gold, 0, wall + 38.5, 0, 6, g);
  }

  // ---------------- Harvard Law School ----------------
  // Langdell Hall: giant Ionic colonnade of buff limestone on the east front, over Holmes Field,
  // with a light screen wall of tall reading-room windows between the columns.
  if (F.langdell) portico(F.langdell, {
    count: 0, spacing: 5.6, colH: 13, r: .8, podium: 2.2, podiumDepth: 5, steps: 9, stepsSpan: .3,
    entab: 2.6, setOut: 2.6, order: 'ionic', mat: MAT.limestone, screen: true,
    centerPediment: { frac: .3, h: 4.6 },
    frieze: { center: 'NON SVB HOMINE SED SVB DEO ET LEGE', left: 'LANGDELL HALL HARVARD LAW SCHOOL' },
  });
  // Austin Hall: three Ohio-sandstone arches frame the entrance on the long south side.
  if (F.austin) {
    const [ax, az, bx, bz, nx, nz] = F.austin, L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2;
    const rx = nz, rz = -nx; // the viewer's right when facing the building
    archPorch(F.austin, { W: 17, H: 5.9, D: 1.0, aw: 4.2, spring: 3.2, gap: 5.4, color: 0xd8caa6, trim: 0xe6dcc0,
      colonnettes: true, steps: 0x8a4a3b });
    // round turret with a conical slate roof, to the right of the arches
    const tx = mx + rx * 12.5 + nx * 1.4, tz = mz + rz * 12.5 + nz * 1.4, tr = 3.3, th = 13.4;
    const ttex = facade('austin').clone(); ttex.needsUpdate = true; ttex.repeat.set(4, 1);
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(tr, tr, th, 24, 1, true), new THREE.MeshStandardMaterial({ map: ttex, roughness: .9, side: THREE.DoubleSide }));
    tw.position.set(tx, th / 2, tz); tw.castShadow = tw.receiveShadow = true; scene.add(tw);
    cyl(tr + .35, tr + .35, .6, M(0xd3c5a2), tx, th - .1, tz, 24);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(tr + .5, 6.8, 24), M(0x4f545c)); cone.position.set(tx, th + 3.4, tz); cone.castShadow = true; scene.add(cone);
    cyl(.08, .15, 1.4, M(0x5e9e8a), tx, th + 7.3, tz, 8); // copper finial
    addOBB(tx, tz, 0, tr * 1.8, tr * 1.8);
    // tall stone chimneys at the ends of the main block
    for (const sgn of [-1, 1]) {
      const cxp = mx + rx * sgn * (L / 2 - 2.5) - nx * 6, czp = mz + rz * sgn * (L / 2 - 2.5) - nz * 6;
      box(2.2, 10.5, 1.6, M(0x7e4234), cxp, 13 + 5.25, czp, scene, Math.atan2(-rz, rx));
      box(2.6, .5, 2.0, M(0xc2b28c), cxp, 13 + 10.6, czp, scene, Math.atan2(-rz, rx));
    }
    // carved frieze: Exodus 18:20
    inscription('AND THOU SHALT TEACH THEM ORDINANCES AND LAWS AND SHALT SHEW THEM THE WAY WHEREIN THEY MUST WALK AND THE WORK THAT THEY MUST DO',
      L * .9, .7, mx + nx * .09, 11.9, mz + nz * .09, nx, nz, { bg: '#d3c5a2', ink: '#5a4630' });
  }
  // Gannett House: Greek Revival portico with a pediment.
  if (F.gannett) {
    const [ax, az, bx, bz] = F.gannett, L = Math.hypot(bx - ax, bz - az);
    portico(F.gannett, {
      count: 4, span: L - 1.4, colH: 6.6, r: .34, podium: .5, podiumDepth: 3.2, steps: 2, stepsSpan: .3,
      entab: .9, setOut: 2.5, order: 'doric', mat: MAT.white, pediment: 3.5, tympanumWindow: true,
    });
  }
  // Hastings Hall: big brick gables with copper-trimmed rakes and tall chimneys (photos)
  const hgab = F.hastings_gables || [];
  hgab.forEach(([mx, mz, nx, nz, len], i) => {
    const wall = 15, gw = Math.min(11, len * .42), gh = 8.2, r = Math.atan2(nx, nz);
    const grp = new THREE.Group(); grp.position.set(mx + nx * .06, wall, mz + nz * .06); grp.rotation.y = r; scene.add(grp);
    const tri = new THREE.Shape(); tri.moveTo(-gw / 2, 0); tri.lineTo(gw / 2, 0); tri.lineTo(0, gh); tri.closePath();
    const tg = new THREE.ShapeGeometry(tri);
    const uv = tg.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, (uv.getX(k) + gw / 2) / 4, uv.getY(k) / 3.75); // UVs are in metres: 4 m x 3.75 m tiles
    const face = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ map: facade('hastings'), roughness: .9, side: THREE.DoubleSide }));
    face.castShadow = true; grp.add(face);
    // the gable's own roof running back into the main roof
    const prism = new THREE.Shape(); prism.moveTo(-gw / 2 - .5, -.2); prism.lineTo(gw / 2 + .5, -.2); prism.lineTo(0, gh + .4); prism.closePath();
    const pg = new THREE.ExtrudeGeometry(prism, { depth: 9, bevelEnabled: false }); pg.translate(0, 0, -9.1);
    const pm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: 0x555a60, map: slateTex, roughness: .8, side: THREE.DoubleSide, flatShading: true }));
    pm.castShadow = true; grp.add(pm);
    const rake = Math.hypot(gw / 2 + .5, gh + .6), ang = Math.atan2(gh + .6, gw / 2 + .5);
    for (const sgn of [-1, 1]) { // copper coping along the rakes
      const c = box(rake, .25, .7, M(0x5e9e8a), sgn * (gw / 4 + .25), (gh + .2) / 2, .1, grp); c.rotation.z = -sgn * ang;
    }
    if (i % 2 === 0) { // tall chimney rising behind the gable
      box(1.5, gh + 4.5, 1.5, M(0x9a5440), gw / 2 - .4, (gh + 4.5) / 2, -5, grp);
      box(1.9, .4, 1.9, M(0x7d4a39), gw / 2 - .4, gh + 4.6, -5, grp);
    }
  });

  // Harvard Hall's round cupola, and Hemenway's square louvered one with a pyramid cap and weathervane (photo)
  (F.cupolas || []).forEach(([x, z, y], i) => {
    if (i === 0) return cupola(x, y, z, 1.1);
    box(3, 1.4, 3, MAT.white, x, y + .7, z);
    box(2.6, 2.8, 2.6, MAT.white, x, y + 2.8, z);
    for (const [dx, dz] of [[1.31, 0], [-1.31, 0], [0, 1.31], [0, -1.31]]) box(dx ? .04 : 1.5, 1.9, dx ? 1.5 : .04, M(0x2a2f33), x + dx, y + 2.8, z + dz);
    box(3.1, .35, 3.1, MAT.white, x, y + 4.35, z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.6, 4), MAT.white); cap.rotation.y = Math.PI / 4; cap.position.set(x, y + 5.3, z); cap.castShadow = true; scene.add(cap);
    cyl(.05, .05, 1.6, MAT.iron, x, y + 6.7, z, 6);
    box(.9, .08, .05, MAT.iron, x, y + 7.2, z);
  });

  // River House towers
  for (const [name, x, z] of F.towers || []) {
    const s = 9, h = name === 'Lowell House' ? 30 : 27;
    box(s, h, s, M(0x8c3b2b), x, h / 2, z); box(s + .8, .8, s + .8, MAT.trim, x, h + .4, z); box(s * .7, 5, s * .7, MAT.white, x, h + 3.3, z);
    addOBB(x, z, 0, s, s);
    if (name === 'Eliot House') {
      cyl(s * .32, s * .34, 4, MAT.white, x, h + 7.8, z, 8);
      const sp2 = new THREE.Mesh(new THREE.ConeGeometry(s * .34, 10, 8), MAT.navy); sp2.position.set(x, h + 14.8, z); sp2.castShadow = true; scene.add(sp2);
    } else {
      const domeMat = name === 'Lowell House' ? MAT.blue : MAT.dunsterRed;
      cyl(s * .38, s * .4, 3, MAT.white, x, h + 7.3, z, 12);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(s * .42, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
      dome.position.set(x, h + 8.8, z); dome.castShadow = true; scene.add(dome);
      cyl(.8, .9, 2.5, MAT.white, x, h + 8.8 + s * .42 + 1, z, 8);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(1, 2.2, 8), domeMat); cap.position.set(x, h + 8.8 + s * .42 + 3.3, z); scene.add(cap);
    }
  }

  // Tanner Fountain: 159 boulders and mist
  if (tanner) {
    const rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(.6, 0), MAT.rock, 159);
    const o = new THREE.Object3D();
    for (let i = 0; i < 159; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * tanner.r * .9;
      o.position.set(tanner.x + Math.cos(a) * r, .2, tanner.z + Math.sin(a) * r);
      o.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); const s = rr(.7, 1.4); o.scale.set(s, s * .7, s); o.updateMatrix(); rock.setMatrixAt(i, o.matrix);
    }
    rock.castShadow = rock.receiveShadow = true; scene.add(rock);
    mist.pos = new Float32Array(mist.n * 3); mist.seed = new Float32Array(mist.n).map(() => Math.random());
    mist.geo = new THREE.BufferGeometry(); mist.geo.setAttribute('position', new THREE.BufferAttribute(mist.pos, 3));
    scene.add(new THREE.Points(mist.geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, transparent: true, opacity: .35, depthWrite: false })));
  }

  // Wasserstein Hall: variegated limestone with arched entrance porches on Mass Ave (Robert A.M. Stern, 2011)
  // Wasserstein / WCC: a full-height projecting pavilion at each end of the Mass Ave front (north on Everett St,
  // south on the plaza shared with Pound Hall), with three tall arches cut into its base and a window grid above (photos)
  for (const key of ['wcc_arches', 'wcc_arches_south']) {
    const e = F[key]; if (!e) continue;
    const [ax, az, bx, bz] = e, L = Math.hypot(bx - ax, bz - az), k = Math.min(1, (L - .6) / 17);
    const shift = -Math.max(0, L / 2 - 17 * k / 2 - 1.5) * Math.sign(bx - ax || 1); // toward the Mass Ave (west) end
    archPorch(e, { W: 17 * k, H: 20.5, D: 1.8, aw: 4.4 * k, spring: 3.4, gap: 5.5 * k, color: 0xe3dccb, trim: 0xd9d1bf,
      steps: 0xcfc8b8, shift, grid: { y0: 8.0, y1: 17.6, w: 12.5 * k, tiers: 2 } });
  }
  // the granite "HARVARD LAW SCHOOL" stone in that plaza
  if (F.hls_stone) {
    const [x, z, nx, nz] = F.hls_stone, r = Math.atan2(nx, nz);
    // the plaza between Wasserstein's south end and Pound Hall is laid with light pavers (photos)
    const pv = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#cbbfae'; g.fillRect(0, 0, w, h);
      for (let y = 0, row = 0; y < h; y += 16, row++) for (let x = (row % 2) * 16 - 32; x < w; x += 32) {
        const v = Math.random() * 30 - 15; g.fillStyle = `rgb(${203 + v},${191 + v},${174 + v})`; g.fillRect(x + 1, y + 1, 30, 14);
      }
    });
    pv.repeat.set(9, 3);
    const paving = new THREE.Mesh(new THREE.PlaneGeometry(36, 12.5), new THREE.MeshStandardMaterial({ map: pv, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    paving.rotation.set(-Math.PI / 2, 0, -r + Math.PI); paving.position.set(x + nz * -6, .05, z - nx * -6); paving.receiveShadow = true; scene.add(paving);
    box(4.4, .95, .75, MAT.granite, x, .475, z, scene, r); addOBB(x, z, Math.atan2(-nx, nz), 4.4, .75, .95);
    for (const sgn of [1, -1]) inscription('HARVARD LAW SCHOOL', 3.9, .5, x + nx * sgn * .38, .5, z + nz * sgn * .38, nx * sgn, nz * sgn, { bg: '#a9aaa6', ink: '#3d3f3f' });
  }
  // Caspersen Student Center's courtyard front: glazed ground floor, lettered band, blue glazed-brick panel, ribbon windows (photo)
  if (F.caspersen) {
    const [ax, az, bx, bz, nx, nz] = F.caspersen, L = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2 + nx * .15, mz = (az + bz) / 2 + nz * .15;
    const ux = (bx - ax) / L, uz = (bz - az) / L, r = Math.atan2(nx, nz);
    const plane = (w, h, x, y, z, draw) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: canvasTex(512, Math.max(32, Math.round(512 * h / w)), draw), roughness: .6 }));
      m.position.set(x, y, z); m.rotation.y = r; scene.add(m);
    };
    plane(L, 3.6, mx, 2.1, mz, (g, w, h) => { glassFill(g, 0, 0, w, h, '#33414a'); g.fillStyle = '#5c6266'; for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 4, h); g.fillStyle = 'rgba(255,220,160,.25)'; g.fillRect(0, h * .5, w, h * .5); });
    inscription('CASPERSEN STUDENT CENTER', L * .7, .8, mx + ux * L * .12, 4.3, mz + uz * L * .12, nx, nz, { bg: '#cfc8b8', ink: '#4a463e' });
    plane(L * .6, 3, mx + ux * L * .18, 6.3, mz + uz * L * .18, (g, w, h) => { brickBond(g, w, h, '#3d63a8', '#2e4c85', 10, 26); });
    plane(L, 1.6, mx, 8.7, mz, (g, w, h) => { g.fillStyle = '#d9d2c1'; g.fillRect(0, 0, w, h); glassFill(g, 0, h * .15, w, h * .7, '#34424b'); g.fillStyle = '#6a6f70'; for (let x = 0; x < w; x += 48) g.fillRect(x, h * .15, 4, h * .7); });
    box(L * .45, .35, 2.4, MAT.white, mx + ux * -L * .22 + nx * 1.2, 3.95, mz + uz * -L * .22 + nz * 1.2, scene, r); // entrance canopy
  }
  buildSigns(data.signs || []);

  // 9 Bowdoin Street marker
  const hb = LM['9 Bowdoin Street'];
  if (hb) {
    homeBeacon = new THREE.Group(); homeBeacon.position.set(hb[0], 0, hb[1]); scene.add(homeBeacon);
    const top = homeBuilding ? homeBuilding.top : 10;
    const pinMat = new THREE.MeshStandardMaterial({ color: 0xa51c30, emissive: 0x5a0d18 });
    const pin = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.6, 16), pinMat); pin.rotation.x = Math.PI; pin.position.y = top + 4; homeBeacon.add(pin);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), pinMat); ball.position.y = top + 5.4; homeBeacon.add(ball);
  }
}
function buildShells() {
  if (!waterPolys.length) return;
  const Pp = waterPolys.reduce((a, b) => ((b.maxX - b.minX) * (b.maxZ - b.minZ) > (a.maxX - a.minX) * (a.maxZ - a.minZ) ? b : a));
  for (let i = 0; i < 5; i++) {
    let x, z, tries = 0;
    do { x = rr(Pp.minX, Pp.maxX); z = rr(Pp.minZ, Pp.maxZ); } while (!inPoly(x, z, Pp) && tries++ < 400);
    const g = new THREE.Group();
    box(.6, .3, 17, MAT.white, 0, 0, 0, g);
    const rowers = [];
    for (let r = 0; r < 8; r++) rowers.push({ rw: box(.45, .8, .35, M(r % 2 ? 0xa51c30 : 0xf2f2f2), 0, .5, -6 + r * 1.6, g), oar: box(5.5, .06, .1, M(0xe9e3d3), 0, .5, -6 + r * 1.6, g) });
    g.position.set(x, .2, z); scene.add(g);
    shells.push({ g, rowers, heading: rnd() * Math.PI * 2, speed: rr(4, 6), P: Pp });
  }
}

/* ---------------- landmarks: blurbs keyed by OSM name ---------------- */
const BLURBS = [
  ['Johnston Gate', 'Johnston Gate', 'The Yard\'s main gate, built in 1889. Tradition says undergrads walk out through it only once, at Commencement.'],
  ['John Harvard Statue', 'John Harvard Statue', 'Known as the "statue of three lies": it isn\'t John Harvard, he wasn\'t the founder, and the date is wrong. Press E to rub the foot for luck.'],
  ['Massachusetts Hall', 'Massachusetts Hall', 'Built in 1720, it\'s Harvard\'s oldest surviving building. The President\'s office is on the lower floors and first-years live upstairs.'],
  ['Harvard Hall', 'Harvard Hall', 'Rebuilt after the 1764 fire that destroyed almost all of John Harvard\'s bequeathed library.'],
  ['Holden Chapel', 'Holden Chapel', 'A small Georgian chapel from 1744, one of the oldest buildings in the Yard.'],
  ['University Hall', 'University Hall', 'Charles Bulfinch designed it in 1813, in Chelmsford granite. It divides the Old Yard from Tercentenary Theatre.'],
  ['Widener Library', 'Widener Library', 'Harvard\'s flagship library, holding millions of volumes. Climb the steps; Commencement is held right here.'],
  ['Memorial Church', 'Memorial Church', 'Dedicated in 1932 to Harvard\'s World War I dead. Its steeple stands across Tercentenary Theatre from Widener.'],
  ['Sever Hall', 'Sever Hall', 'H. H. Richardson, 1880. Whisper into one side of the arched entrance and someone at the other side hears you.'],
  ['Lamont Library', 'Lamont Library', 'The undergraduate library, a favourite for late-night studying.'],
  ['Houghton Library', 'Houghton Library', 'Harvard\'s rare books and manuscripts library.'],
  ['Science Center', 'Harvard Science Center', 'Josep Lluís Sert, 1973. People like to say it looks like a Polaroid camera.'],
  ['Tanner Fountain', 'Tanner Fountain', '159 boulders laid in a circle, with a mist that rises from the stones. Stand in the middle.'],
  ['Memorial Hall', 'Memorial Hall', 'A Civil War memorial that houses Annenberg, the first-year dining hall, and Sanders Theatre.'],
  ['Carpenter Center', 'Carpenter Center', 'Le Corbusier\'s only building in North America (1963).'],
  ['Harvard Art Museums', 'Harvard Art Museums', 'The Fogg, Busch-Reisinger and Sackler under one Renzo Piano glass roof.'],
  ['Gund Hall', 'Gund Hall', 'The Graduate School of Design, known for its stepped studio "trays" under a sloping glass roof.'],
  ['Adolphus Busch Hall', 'Adolphus Busch Hall', 'Home to the famous Flentrop organ.'],
  ['Smith Campus Center', 'Smith Campus Center', 'Formerly Holyoke Center; rebuilt as the university\'s campus centre in 2018.'],
  ['Harvard Square Kiosk', 'Cambridge KiOSK', 'The old Out of Town News kiosk in the middle of Harvard Square, above the Red Line.'],
  ['Harvard Coop', 'Harvard Coop', 'The Harvard Cooperative Society bookstore, founded in 1882.'],
  ['Christ Church', 'Christ Church', 'Built in 1761, Cambridge\'s oldest church building. Continental Army soldiers were quartered here in 1775.'],
  ['The Lampoon Castle', 'Harvard Lampoon Building', 'The 1909 home of the Harvard Lampoon humour magazine.'],
  ['Lowell House', 'Lowell House', 'Known for its blue-domed bell tower.'],
  ['Eliot House', 'Eliot House', 'A river House known for its spired tower.'],
  ['Dunster House', 'Dunster House', 'Its red-domed tower was modelled on Tom Tower at Christ Church, Oxford.'],
  ['Weld Boathouse', 'Weld Boathouse', 'Home of Radcliffe rowing. Every October the Head of the Charles passes by here.'],
  ['Newell Boat House', 'Newell Boat House', 'Home of Harvard men\'s heavyweight and lightweight crew, across the river in Allston.'],
  ['Langdell Hall', 'Langdell Hall', 'Harvard Law School\'s library, one of the largest academic law libraries in the world.'],
  ['Austin Hall', 'Austin Hall', 'H. H. Richardson\'s 1883 Romanesque law building, home of the Ames Courtroom.'],
  ['Wasserstein Hall', 'Wasserstein Hall', 'The Law School\'s main hub (2011), with classrooms and the Caspersen Student Center next door.'],
  ['Hauser Hall', 'Hauser Hall', 'Law School faculty offices and seminar rooms.'],
  ['Pound Hall', 'Pound Hall', 'Named for Dean Roscoe Pound; classrooms and the Law School\'s legal clinics.'],
  ['Gannett House', 'Gannett House', 'An 1838 Greek Revival house, home of the Harvard Law Review.'],
  ['Griswold Hall', 'Griswold Hall', 'Law School faculty offices.'],
  ['Cambridge Public Library', 'Cambridge Public Library', 'The 1889 Romanesque main library, joined to a modern glass addition.'],
  ['9 Bowdoin Street', '9 Bowdoin Street', 'Avon Hill, about a 15-minute walk north of the Yard. (Placed at the OpenStreetMap address point for 9 Bowdoin St.)'],
];
let LANDMARKS = [];

/* ---------------- people ---------------- */
const SKIN = [0xf1c9a5, 0xd8a47f, 0xb07a52, 0x8a5634, 0x5e3a22, 0xf5d7bd];
const HAIR = [0x2b1d14, 0x4a2e1a, 0x7a5532, 0xc9a05a, 0x111111, 0x8a3b1e];
const SWEATERS = { Crimson: 0xa51c30, Navy: 0x24355e, Heather: 0x9a9a9a, Black: 0x1f1f1f, Cream: 0xeee6d3, Forest: 0x2f5d45 };
// Students, players and professors all use the skinned figures from js/people.js
const makePerson = (top, o = {}) => makeHuman({ female: false, style: 'short', top, top2: top === 0xeee6d3 ? 0xa51c30 : 0xf4efe4, pattern: o.logo ? 4 : 0, sleeve: .6, legs: 0, bottom: 0x25334d, ...o });
// one deliberately generic figure for every AI stand-in
const makeProf = (coat, skin, hair) => makeHuman({ female: true, scale: 1.03, style: 'short', top: coat, top2: 0xf4efe4, pattern: 0, sleeve: .6, legs: 0, bottom: 0x22242a, shoe: 0x141414, skin, hair });
function alongLine(line, d) {
  const pts = line.pts;
  for (let i = 0; i < pts.length - 1; i++) {
    const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    if (d <= L || i === pts.length - 2) {
      const t = L ? Math.min(1, d / L) : 0, ux = (pts[i + 1][0] - pts[i][0]) / (L || 1), uz = (pts[i + 1][1] - pts[i][1]) / (L || 1);
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t, ux, uz];
    }
    d -= L;
  }
  return [pts[0][0], pts[0][1], 1, 0];
}

/* ---------------- player ---------------- */
const BUILDS = { a: { name: 'Quinn', look: { female: false, style: 'swept', skin: 0xd19a74, hair: 0x2e1c10, bottom: 0x25334d, shoe: 0xe8e8e8 } }, b: { name: 'Marlowe', look: { female: true, style: 'bun', skin: 0xa86f4a, hair: 0x17100c, bottom: 0x1c1c20, shoe: 0xe8e8e8 } } };
if (!BUILDS[settings.build]) settings.build = 'a';
const player = makePerson(SWEATERS[settings.sweater] ?? SWEATERS.Crimson, { logo: true, ...BUILDS[settings.build].look });
scene.add(player.g);
function setSweater(name) { player.setTop(SWEATERS[name] ?? SWEATERS.Crimson); }
const bike = new THREE.Group();
{
  const frameMat = M(0xa51c30, { metalness: .4, roughness: .4 });
  for (const z of [-.55, .55]) { const wh = new THREE.Mesh(new THREE.TorusGeometry(.34, .05, 6, 18), MAT.iron); wh.rotation.y = Math.PI / 2; wh.position.set(0, .36, z); bike.add(wh); }
  const bar = (len, x, y, z, rx) => { const m = box(.05, .05, len, frameMat, x, y, z, bike); m.rotation.x = rx; return m; };
  bar(1.0, 0, .62, 0, 0); bar(.7, 0, .5, -.25, .8); bar(.7, 0, .5, .3, -.7);
  box(.24, .06, .3, M(0x111111), 0, .78, -.25, bike); box(.6, .04, .04, MAT.iron, 0, .95, .5, bike); bar(.5, 0, .72, .48, .3);
}
bike.visible = false; scene.add(bike);

const nameTag = document.createElement('div'); nameTag.className = 'tag'; document.body.appendChild(nameTag);
const P = { x: 0, y: 0, z: 0, vy: 0, facing: Math.PI / 2, speed: 0, biking: false, swimming: false, phase: 0, grounded: true };
const cam = { yaw: -Math.PI / 2, pitch: .16, dist: 4.6, free: 0, mode: 0 };
let SPAWN = { x: -95, z: -22, facing: Math.PI / 2 };

/* ---------------- physics ---------------- */
const RAD = .4, H = 1.75, STEP = .45;
function solidAt(x, z, pad = 0) {
  for (const B of bGrid.get(x, z)) if (polyHit(x, z, B, pad)) return true;
  return false;
}
function nearRoad(x, z, pad) {
  for (const s of rGrid.get(x, z)) if (s.t !== 'footway' && s.t !== 'path' && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.w / 2 + pad) return true;
  return false;
}
function onBridge(x, z) {
  for (const s of rGrid.get(x, z)) if (s.b && segDist(x, z, s.ax, s.az, s.bx, s.bz) < s.w / 2 - .2) return true;
  return false;
}
function inWater(x, z) {
  for (const W of wGrid.get(x, z)) if (inPoly(x, z, W)) return true;
  return false;
}
function obbOverlap(o, x, z, pad) {
  const dx = x - o.cx, dz = z - o.cz, s = dx * o.ux + dz * o.uz, t = -dx * o.uz + dz * o.ux;
  return Math.abs(s) < o.hl + pad && Math.abs(t) < o.hw + pad;
}
function groundAt(x, z, y) {
  let g = 0;
  if (inWater(x, z)) g = onBridge(x, z) ? .4 : -1.25;
  else if (onBridge(x, z) && y >= -.2) g = .4;
  for (const o of oGrid.get(x, z)) if (o.top < 900 && o.top <= y + STEP && obbOverlap(o, x, z, RAD)) g = Math.max(g, o.top);
  return g;
}
function blocked(x, z, y) {
  if (BOUNDS && (x < BOUNDS.minX || x > BOUNDS.maxX || z < BOUNDS.minZ || z > BOUNDS.maxZ) && !roomAt(x, z)) return true;
  for (const B of bGrid.get(x, z)) if (y < B.top - STEP && y + H > B.bottom && polyHit(x, z, B, RAD)) return true;
  for (const t of tGrid.get(x, z)) if (Math.hypot(x - t.x, z - t.z) < RAD + (t.r || .3)) return true;
  for (const s of barGrid.get(x, z)) if (y < s.h - .25 && segDist(x, z, s.ax, s.az, s.bx, s.bz) < RAD + .1) return true;
  for (const o of oGrid.get(x, z)) if (y < o.top - STEP && y + H > o.bottom && obbOverlap(o, x, z, RAD)) return true;
  return false;
}
function camBlocked(p) {
  for (const B of bGrid.get(p.x, p.z)) if (p.y < B.top + .5 && polyHit(p.x, p.z, B, p.y > 3.2 ? 1.2 : .35)) return true; // padding covers roof eaves
  return false;
}

/* ---------------- input ---------------- */
const keys = new Set();
let paused = true, gameStarted = false, worldReady = false;
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if ($('#chat').classList.contains('open')) { if (e.key === 'Escape') closeChat(); else $('#chatInput').focus(); return; }
  if (profOpen) { if (e.key === 'Escape') closeProf(); else $('#profInput').focus(); return; }
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'NumpadEnter'].includes(e.code)) e.preventDefault(); // (Enter must not also submit the chat box it opens)
  if (!keys.has(e.code)) onPress(e.code);
  keys.add(e.code);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); firing = aimHeld = false; });
function onPress(code) {
  if (code === 'Escape') {
    if (!$('#bigmap').classList.contains('hidden')) return toggleMap(false);
    if (!$('#classes').classList.contains('hidden')) return toggleClasses(false);
    if (gameStarted && $('#start').classList.contains('hidden') && $('#finish').classList.contains('hidden')) togglePause();
    return;
  }
  if (code === 'KeyM' && gameStarted && $('#start').classList.contains('hidden') && $('#pause').classList.contains('hidden') && $('#finish').classList.contains('hidden') && $('#classes').classList.contains('hidden')) return toggleMap();
  if (!paused && gameStarted && game?.key(code)) return;
  if (code === 'KeyC' && gameStarted && $('#start').classList.contains('hidden') && $('#pause').classList.contains('hidden') && $('#finish').classList.contains('hidden') && $('#bigmap').classList.contains('hidden')) return toggleClasses();
  if (paused) return;
  if (code === 'Enter' || code === 'NumpadEnter') return openChat();
  if (code === 'KeyB') toggleBike();
  if (code === 'KeyE') interact();
  if (code === 'KeyR' && run.active) startRun(run.id);
}
let dragging = null, firing = false, aimHeld = false, touchAim = false;
const canvas = renderer.domElement, locked = () => document.pointerLockElement === canvas;
const look = (dx, dy, k) => { const f = 1 - .55 * (game?.S.aim || 0); cam.yaw -= dx * k * f; cam.pitch = Math.max(-.6, Math.min(1.3, cam.pitch + dy * k * .8 * f)); cam.free = 1.6; };
const lock = () => { if (!touchy && gameStarted && !paused && !profOpen) { try { canvas.requestPointerLock()?.catch?.(() => {}); } catch { /* not supported: dragging still works */ } } };
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') { if (e.clientX < innerWidth * .45) return; }
  else if (locked()) { if (e.button === 0) firing = true; if (e.button === 2) aimHeld = true; return; }
  else { lock(); if (e.button === 2) aimHeld = true; }
  dragging = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
});
addEventListener('mousemove', e => { if (locked() && !paused) look(Math.max(-150, Math.min(150, e.movementX)), Math.max(-150, Math.min(150, e.movementY)), .0024); });
canvas.addEventListener('pointermove', e => {
  if (locked() || !dragging || dragging.id !== e.pointerId) return;
  look(e.clientX - dragging.x, e.clientY - dragging.y, .005); dragging.x = e.clientX; dragging.y = e.clientY;
});
const endDrag = e => { if (e.button === 2) aimHeld = false; else firing = false; if (dragging && dragging.id === e.pointerId) dragging = null; };
canvas.addEventListener('pointerup', endDrag); canvas.addEventListener('pointercancel', endDrag);
document.addEventListener('pointerlockchange', () => { firing = aimHeld = false; dragging = null; if (!locked() && gameStarted && !paused && !profOpen && document.hasFocus() && !unlocking) togglePause(true); unlocking = false; });
let unlocking = false; const unlock = () => { if (locked()) { unlocking = true; document.exitPointerLock(); } };
canvas.addEventListener('wheel', e => { cam.dist = Math.max(2.2, Math.min(40, cam.dist * (1 + Math.sign(e.deltaY) * .1))); }, { passive: true });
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
    const k = b.dataset.k, up = () => { keys.delete(k); if (k === 'fire') firing = false; };
    b.addEventListener('pointerdown', e => { e.preventDefault(); if (k === 'fire') { firing = true; return; } if (k === 'aim') { touchAim = !touchAim; b.classList.toggle('on', touchAim); return; } if (k === 'swap') { const w = [0, 1, 2, 3].filter(i => !i || game?.S.ammo[i] > 0); return onPress('Digit' + (w[(w.indexOf(game?.S.weapon) + 1) % w.length] + 1)); } onPress(k); keys.add(k); });
    b.addEventListener('pointerup', up); b.addEventListener('pointerleave', up);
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
let DISTRICTS = [];
function setupDistricts() {
  const at = (k, fx = 0, fz = 0) => LM[k] ? [LM[k][0] + fx, LM[k][1] + fz] : null;
  DISTRICTS = [
    ['Harvard Yard · Old Yard', at('John Harvard Statue', -30, 10), 120],
    ['Harvard Yard · Tercentenary Theatre', at('Widener Library', 30, -60), 120],
    ['Harvard Square', at('Cambridge KiOSK'), 140],
    ['Harvard Law School', at('Langdell Hall', -30, -40), 200],
    ['North Yard', at('Harvard Science Center', 40, 20), 150],
    ['The River Houses', at('Lowell House', 80, 60), 300],
    ['Avon Hill', at('9 Bowdoin Street', 0, 60), 260],
  ].filter(d => d[1]);
}
function placeName(x, z) {
  const room = roomAt(x, z);
  if (room) return `${room.cls.title} · ${room.name}`;
  if (P.swimming) return 'Swimming in the Charles (ew)';
  if (inWater(x, z)) return 'The Charles River';
  let best = null, bd = 1e9;
  for (const [n, c, r] of DISTRICTS) { const d = Math.hypot(x - c[0], z - c[1]); if (d < r && d / r < bd) { bd = d / r; best = n; } }
  return best || 'Cambridge';
}
function streetName(x, z) {
  let best = null, bd = 14;
  for (const s of rGrid.get(x, z)) {
    if (!s.n) continue;
    const d = segDist(x, z, s.ax, s.az, s.bx, s.bz) - s.w / 2;
    if (d < bd) { bd = d; best = s.n; }
  }
  return best;
}
function toggleBike() {
  if (game?.S.veh || game?.S.down) return;
  if (P.swimming) return toast('You can\'t bike in the Charles.');
  P.biking = !P.biking; bike.visible = P.biking;
  toast(P.biking ? 'Bike on (B to hop off)' : 'Back on foot', 1400);
}
let footRubs = store.get('hs_rubs', 0);
function nearLM(key, extra) { const l = LM[key]; return l && Math.hypot(P.x - l[0], P.z - l[1]) < l[2] + extra; }
function interact() {
  const room = roomAt(P.x, P.z);
  if (room) for (const [x, z] of room.doors) if (Math.hypot(P.x - x, P.z - z) < 2.8) return leaveClass();
  const pid = nearestProf();
  if (pid) return openProf(pid);
  if (Math.hypot(P.x - statuePos.x, P.z - statuePos.z) < 6.5) {
    footRubs++; store.set('hs_rubs', footRubs);
    goldFoot.scale.set(1.2, 1.2, 1.2); setTimeout(() => goldFoot.scale.set(1, 1, 1), 250);
    beep(1320, .2);
    const lines = ['Good luck on your p-set.', 'Your thesis advisor answers your email.', 'You get into CS 50 office hours.', 'Your Annenberg lunch has a seat open.', 'You pass the swim test.', 'You get your first-choice 1L section.'];
    toast(`You rubbed John Harvard's foot. ${lines[footRubs % lines.length]} (${footRubs} rub${footRubs > 1 ? 's' : ''})`, 3200);
    return;
  }
  if (tanner && Math.hypot(P.x - tanner.x, P.z - tanner.z) < tanner.r) return toast('You sit on a boulder in the mist. Very reflective.', 2200);
  if (nearLM('Langdell Hall', 14)) return toast('You cold-call yourself on the facts of Pennoyer v. Neff. You pass.', 2800);
  if (nearLM('9 Bowdoin Street', 10)) return toast('You made it to 9 Bowdoin Street.', 2200);
}

/* ---------------- maps ---------------- */
const baseMap = document.createElement('canvas');
function drawBase() {
  const W = Math.ceil(BOUNDS.maxX - BOUNDS.minX), Hh = Math.ceil(BOUNDS.maxZ - BOUNDS.minZ);
  baseMap.width = W; baseMap.height = Hh;
  const g = baseMap.getContext('2d'), X = x => x - BOUNDS.minX, Z = z => z - BOUNDS.minZ;
  g.fillStyle = '#9db37e'; g.fillRect(0, 0, W, Hh);
  const COL = { grass: '#86b061', cemetery: '#7aa35a', pitch: '#5c9a48', parking: '#a9a8a3', plaza: '#d3c8b6', fountain: '#9a9993', water: '#4f86a8' };
  const poly = (flat, holes) => {
    g.beginPath();
    for (const r of [flat, ...(holes || [])]) { g.moveTo(X(r[0]), Z(r[1])); for (let i = 2; i < r.length; i += 2) g.lineTo(X(r[i]), Z(r[i + 1])); g.closePath(); }
  };
  for (const a of DATA.areas) { g.fillStyle = COL[a.t]; poly(a.p, a.h); g.fill('evenodd'); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const r of DATA.roads) {
    g.strokeStyle = r.b ? '#b9a99b' : ({ footway: '#efe8da', path: '#e5d6b6', cycleway: '#d79b88', steps: '#cfc7b8', pedestrian: '#e8dcc6' }[r.t] || '#ffffff');
    g.lineWidth = Math.max(1.5, r.w); g.beginPath(); g.moveTo(X(r.p[0]), Z(r.p[1])); for (let i = 2; i < r.p.length; i += 2) g.lineTo(X(r.p[i]), Z(r.p[i + 1])); g.stroke();
  }
  for (const b of DATA.buildings) {
    g.fillStyle = b.home ? '#a51c30' : b.s === 'clap' ? '#c9b9a6' : ({ brick: '#b5715e', darkbrick: '#9c5a4a', shopbrick: '#b5715e', granite: '#cfcabd', limestone: '#d9cfb6', glass: '#8aa2b4', modern: '#b0afa8', concrete: '#bdb9b0' }[b.s] || '#c4a58c');
    poly(b.p, b.h); g.fill('evenodd'); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.stroke();
  }
}
const mm = $('#minimap'), mmc = mm.getContext('2d');
let mapZoom = 1;
function drawMinimap() { // turns with the camera; gold line = suggested driving route
  const S = 360, C = S / 2, v = game.S.veh; mapZoom += ((v ? 1.55 : 1) - mapZoom) * .06;
  const px = 1.75 / mapZoom, a = cam.yaw; // canvas pixels per metre
  mmc.setTransform(1, 0, 0, 1, 0, 0); mmc.clearRect(0, 0, S, S); mmc.save(); mmc.beginPath(); mmc.arc(C, C, C - 6, 0, 7); mmc.clip();
  mmc.fillStyle = '#e9e0cc'; mmc.fillRect(0, 0, S, S);
  if (roomAt(P.x, P.z)) { mmc.fillStyle = '#7c1322'; mmc.fillRect(0, 0, S, S); mmc.fillStyle = '#f6ead2'; mmc.textAlign = 'center'; mmc.font = 'italic 34px Georgia'; mmc.fillText('in class', C, C + 10); mmc.restore(); return; }
  mmc.translate(C, C); mmc.rotate(a); mmc.scale(px, px); mmc.translate(-P.x, -P.z);
  const R = 190 * mapZoom, sx = P.x - BOUNDS.minX - R, sz = P.z - BOUNDS.minZ - R; mmc.drawImage(baseMap, sx, sz, R * 2, R * 2, P.x - R, P.z - R, R * 2, R * 2);
  const way = game.gps(); if (way?.length) { mmc.strokeStyle = '#a51c30'; mmc.lineWidth = 7 * mapZoom; mmc.lineJoin = mmc.lineCap = 'round'; mmc.beginPath(); mmc.moveTo(P.x, P.z); for (const [x, z] of way) mmc.lineTo(x, z); mmc.stroke(); mmc.strokeStyle = '#ffcf5a'; mmc.lineWidth = 4 * mapZoom; mmc.stroke(); }
  mmc.restore();
  const blip = (x, z, col, txt, small) => { let dx = (x - P.x) * px, dz = (z - P.z) * px; const c = Math.cos(a), s = Math.sin(a), ex = dx * c - dz * s, ez = dx * s + dz * c, L = Math.hypot(ex, ez), m = C - 20; if (L > m && small) return; const f = L > m ? m / L : 1; mmc.fillStyle = col; mmc.strokeStyle = 'rgba(20,8,10,.9)'; mmc.lineWidth = 3; mmc.beginPath(); mmc.arc(C + ex * f, C + ez * f, small ? 6 : txt ? 14 : 9, 0, 7); mmc.fill(); mmc.stroke(); if (txt) { mmc.fillStyle = '#fff'; mmc.font = 'bold 19px Georgia'; mmc.textAlign = 'center'; mmc.fillText(txt, C + ex * f, C + ez * f + 7); } };
  for (const r of remotes.values()) if (r.tgt) blip(r.cur.x, r.cur.z, '#ffffff', '', 0);
  for (const b of game.blips()) blip(...b);
  if (run.active && run.idx < run.cps.length) blip(run.cps[run.idx].x, run.cps[run.idx].z, '#ffcf5a', '');
  mmc.save(); mmc.translate(C, C); mmc.rotate(Math.PI - P.facing + a); mmc.fillStyle = '#fff'; mmc.strokeStyle = '#3a0a12'; mmc.lineWidth = 4; mmc.beginPath(); mmc.moveTo(0, -15); mmc.lineTo(11, 12); mmc.lineTo(0, 6); mmc.lineTo(-11, 12); mmc.closePath(); mmc.stroke(); mmc.fill(); mmc.restore();
  const n = a - Math.PI / 2; mmc.fillStyle = '#7c1322'; mmc.beginPath(); mmc.arc(C + Math.cos(n) * (C - 20), C + Math.sin(n) * (C - 20), 14, 0, 7); mmc.fill(); mmc.fillStyle = '#fff'; mmc.font = 'bold 17px Georgia'; mmc.textAlign = 'center'; mmc.fillText('N', C + Math.cos(n) * (C - 20), C + Math.sin(n) * (C - 20) + 6);
}
function drawBigMap() {
  const c = $('#bigCanvas'); c.width = baseMap.width; c.height = baseMap.height;
  const g = c.getContext('2d'); g.drawImage(baseMap, 0, 0);
  g.font = 'bold 24px Georgia'; g.textAlign = 'center';
  for (const l of LANDMARKS) {
    const x = l.x - BOUNDS.minX, z = l.z - BOUNDS.minZ;
    g.fillStyle = '#a51c30'; g.beginPath(); g.arc(x, z, 10, 0, 7); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke();
    g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,.92)'; g.strokeText(l.name, x, z - 16); g.fillStyle = '#2a1015'; g.fillText(l.name, x, z - 16);
  }
  if (game) for (const [x, z, col, txt] of game.blips()) { g.fillStyle = col; g.strokeStyle = '#2a0a10'; g.lineWidth = 3; g.beginPath(); g.arc(x - BOUNDS.minX, z - BOUNDS.minZ, txt ? 15 : 8, 0, 7); g.fill(); g.stroke(); }
  g.fillStyle = '#ffcf5a'; g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.arc(P.x - BOUNDS.minX, P.z - BOUNDS.minZ, 9, 0, 7); g.fill(); g.stroke();
}
$('#bigCanvas').addEventListener('click', e => {
  const c = e.currentTarget, r = c.getBoundingClientRect();
  const x = (e.clientX - r.left) * c.width / r.width + BOUNDS.minX, z = (e.clientY - r.top) * c.height / r.height + BOUNDS.minZ;
  let best = null, bd = 70;
  for (const l of LANDMARKS) { const d = Math.hypot(l.x - x, l.z - z); if (d < bd) { bd = d; best = l; } }
  if (!best) return;
  if (busyNow()) return;
  game?.exitCar(true);
  if (run.active) { endRun(); toast('Fast travel ends the speedrun.'); }
  const a = approachPoint(best, P.x, P.z);
  teleport(a.x, a.z); toggleMap(false); toast(`Travelled to ${best.name}`);
});
function busyNow() { const S = game?.S; if (!S) return false; const m = S.stars ? 'Not while the campus police are after you.' : S.mission ? 'Not in the middle of a job.' : S.dead ? 'Not right now.' : ''; if (m) toast(m); return !!m; }
function teleport(x, z) {
  for (let r = 0; r < 60; r += 1.5) for (let a = 0; a < 6.28; a += .4) {
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    if (!solidAt(px, pz, .8) && !(inWater(px, pz) && !onBridge(px, pz)) && !blocked(px, pz, 0)) { P.x = px; P.z = pz; P.y = groundAt(px, pz, 50); P.vy = 0; return; }
  }
}
function toggleMap(force) {
  const el = $('#bigmap'); const show = force ?? el.classList.contains('hidden'); if (show) unlock();
  el.classList.toggle('hidden', !show); if (show) drawBigMap();
  paused = show || !$('#pause').classList.contains('hidden'); if (!paused) lock(); else quiet();
}

/* ---------------- speedruns ---------------- */
const RUNS = {
  yard: { name: 'Yard Dash', start: 'Johnston Gate', cps: ['John Harvard Statue', 'Widener Library', 'Memorial Church', 'Sever Hall', 'Tanner Fountain', 'Memorial Hall'] },
  law: { name: 'Law School Run', start: 'John Harvard Statue', cps: ['Johnston Gate', 'Science Center', 'Austin Hall', 'Langdell Hall', 'Gannett House', 'Wasserstein Hall', '9 Bowdoin Street'] },
  river: { name: 'River to Avon Hill', start: 'Weld Boathouse', cps: ['Eliot House', 'Lowell House', 'Harvard Square Kiosk', 'John Harvard Statue', 'Memorial Hall', 'Langdell Hall', '9 Bowdoin Street'] },
};
const run = { active: false, started: false, t0: 0, idx: 0, time: 0, id: null, cps: [] };
const beacon = new THREE.Group();
{
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 80, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xffcf5a, transparent: true, opacity: .28, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.y = 40; beacon.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3, .25, 8, 32), new THREE.MeshBasicMaterial({ color: 0xa51c30 })); ring.rotation.x = Math.PI / 2; ring.position.y = .3; beacon.add(ring);
  beacon.visible = false; scene.add(beacon);
}
// A reachable point next to a landmark: just outside the building, on the side facing (fromX, fromZ).
function approachPoint(l, fromX, fromZ) {
  const B = buildingsByName[l.key];
  if (!B) return { x: l.x, z: l.z };
  let best = null, bd = 1e9;
  const r = B.outer;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[j], [bx, bz] = r[i], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((fromX - ax) * dx + (fromZ - az) * dz) / L2));
    const x = ax + t * dx, z = az + t * dz, d = Math.hypot(fromX - x, fromZ - z);
    if (d < bd) { bd = d; best = [x, z]; }
  }
  const dx = fromX - best[0], dz = fromZ - best[1], L = Math.hypot(dx, dz) || 1;
  for (let k = 2; k < 40; k++) {
    const x = best[0] + dx / L * k, z = best[1] + dz / L * k;
    if (!solidAt(x, z, 1.2) && !inWater(x, z)) return { x, z };
  }
  return { x: best[0] + dx / L * 3, z: best[1] + dz / L * 3 };
}
// Open ground beside a landmark, on the side nearest a street or path.
function doorOf(l) {
  const B = buildingsByName[l.key]; let q = null, bd = 1e9;
  if (B) { for (const r of DATA.roads) for (let i = 0; i < r.p.length; i += 2) { const x = r.p[i], z = r.p[i + 1]; if (Math.abs(x - l.x) > 110 || Math.abs(z - l.z) > 110 || solidAt(x, z, 1)) continue; const d = ringDist(x, z, B.outer); if (d < bd) { bd = d; q = [x, z]; } } }
  const a = q ? approachPoint(l, q[0], q[1]) : { x: l.x, z: l.z };
  for (let r = 0; r < 30; r += 1) for (let k = 0; k < 6.28; k += .4) { const x = a.x + Math.cos(k) * r, z = a.z + Math.sin(k) * r; if (!solidAt(x, z, 1.2) && !blocked(x, z, 0) && !inWater(x, z)) return { x, z }; }
  return a;
}
const lmByName = n => LANDMARKS.find(l => l.name === n);
function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; }
function startRun(id) {
  const R = RUNS[id], s = lmByName(R.start);
  if (!s || busyNow()) return;
  game?.exitCar(true);
  const first = lmByName(R.cps[0]) || s;
  const start = approachPoint(s, first.x, first.z);
  run.id = id; run.active = true; run.started = false; run.idx = 0; run.time = 0;
  let px = start.x, pz = start.z;
  run.cps = R.cps.map(lmByName).filter(Boolean).map(l => { const a = approachPoint(l, px, pz); px = a.x; pz = a.z; return { name: l.name, x: a.x, z: a.z }; });
  teleport(start.x, start.z);
  P.biking = false; bike.visible = false; P.speed = 0;
  const n = run.cps[0]; P.facing = Math.atan2(n.x - P.x, n.z - P.z); cam.yaw = P.facing + Math.PI;
  $('#dash').classList.remove('hidden');
  updateRunHud();
  toast(`${R.name}: ${run.cps.length} checkpoints. The clock starts when you move. Biking allowed. R restarts.`, 3800);
}
function endRun() { run.active = false; beacon.visible = false; $('#dash').classList.add('hidden'); }
function updateRunHud() {
  $('#dashTime').textContent = fmt(run.time);
  $('#dashNext').textContent = run.idx < run.cps.length ? `${run.idx + 1}/${run.cps.length} · ${run.cps[run.idx].name}` : 'Done!';
}
function finishRun() {
  endRun();
  const bests = store.get('hs_bests', {}), best = bests[run.id];
  const isBest = best == null || run.time < best;
  if (isBest) { bests[run.id] = run.time; store.set('hs_bests', bests); }
  $('#finishTitle').textContent = `${RUNS[run.id].name} complete`;
  $('#finishTime').textContent = fmt(run.time);
  $('#finishBest').textContent = isBest ? 'New personal best!' : `Personal best: ${fmt(best)}`;
  $('#finish').classList.remove('hidden'); paused = true; unlock(); quiet(); beep(660, .15); setTimeout(() => beep(990, .3), 150);
  refreshBest();
}

/* ---------------- labels ---------------- */
let lmTags = [];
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
let lastCard = null, lastZone = '', lastStreet = '', lastFacing = 0, hudTick = 0;
const camTarget = new THREE.Vector3(), camPos = new THREE.Vector3();
const input = { t: 0, s: 0, hb: 0, aim: false, fire: false };
const wrapA = a => ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
let camD = 5, camSide = 0;
function update(dt) {
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  ix += stick.x; iz += stick.y;
  Object.assign(input, { t: Math.max(-1, Math.min(1, -iz)), s: Math.max(-1, Math.min(1, -ix)), hb: keys.has('Space') ? 1 : 0, aim: aimHeld || touchAim, fire: firing });
  const S = game.S, veh = S.veh, busy = S.down > 0 || S.dead;
  if (busy) ix = iz = 0;
  const il = Math.hypot(ix, iz); if (il > 1) { ix /= il; iz /= il; }
  if (!veh) {
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    const mx = rx * ix + fx * -iz, mz = rz * ix + fz * -iz, mag = Math.hypot(mx, mz), aiming = S.aim > .3;
    const sprint = !aiming && (keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(stick.x, stick.y) > .95);
    const maxSpeed = P.swimming ? 1.8 : P.biking ? (sprint ? 19 : 13) : aiming ? 2.4 : (sprint ? 8.5 : 4.5);
    const target = mag > .05 ? maxSpeed * Math.min(1, mag) : 0;
    P.speed += Math.sign(target - P.speed) * Math.min(Math.abs(target - P.speed), (P.biking ? 9 : 22) * dt);
    if (mag > .05 && !aiming) { const turn = (P.biking ? 4 : 12) * dt; P.facing += Math.max(-turn, Math.min(turn, wrapA(Math.atan2(mx, mz) - P.facing))); }
    const dirX = Math.sin(P.facing), dirZ = Math.cos(P.facing), own = P.biking || mag <= .05;
    const vx = (own ? dirX : mx / mag) * P.speed, vz = (own ? dirZ : mz / mag) * P.speed;
    if (run.active && !run.started && P.speed > .3) { run.started = true; run.t0 = performance.now(); }
    const nx = P.x + vx * dt; if (!blocked(nx, P.z, P.y)) P.x = nx; else if (P.biking) P.speed *= .5;
    const nz = P.z + vz * dt; if (!blocked(P.x, nz, P.y)) P.z = nz; else if (P.biking) P.speed *= .5;
    const g = groundAt(P.x, P.z, P.y);
    if (keys.has('Space') && P.grounded && !P.swimming && !busy) { P.vy = P.biking ? 4.2 : 6.2; P.grounded = false; }
    P.vy -= 20 * dt; P.y += P.vy * dt;
    if (P.y <= g) { P.y = g; P.vy = 0; P.grounded = true; } else if (P.y - g > .05) P.grounded = false;
    const wasSwimming = P.swimming; P.swimming = g <= -1.2 && P.y < -.9;
    if (P.swimming && !wasSwimming) { Snd.sfx('splash'); if (P.biking) { P.biking = false; bike.visible = false; } toast('You fell into the Charles. Harvard\'s swim test was good prep.', 2800); }
  } else { P.biking = false; bike.visible = false; P.grounded = true; P.swimming = false; }
  game.update(dt, input);
  if (!S.veh) {
    player.g.position.set(P.x, P.y + .06 + (P.swimming ? .35 : 0), P.z); player.g.rotation.y = P.facing; player.lod(3); game.posePlayer(dt);
    if (P.biking) { bike.position.set(P.x, P.y + .05, P.z); bike.rotation.y = P.facing; bike.rotation.z = Math.max(-.25, Math.min(.25, -(lastFacing - P.facing) * 8)); }
  }
  lastFacing = P.facing; moveCamera(dt);
  const tt = performance.now() * .001;
  for (const s of shells) {
    const hx = Math.sin(s.heading), hz = Math.cos(s.heading), nx2 = s.g.position.x + hx * s.speed * dt, nz2 = s.g.position.z + hz * s.speed * dt;
    if (inPoly(nx2 + hx * 12, nz2 + hz * 12, s.P)) { s.g.position.x = nx2; s.g.position.z = nz2; }
    else s.heading += .9 * dt + (rnd() < .02 ? Math.PI * .5 : 0);
    s.g.rotation.y = s.heading;
    const ph = tt * 4 * s.speed / 5;
    for (const r of s.rowers) { r.oar.rotation.y = Math.sin(ph) * .5; r.rw.rotation.x = Math.sin(ph) * .3; }
  }
  if (mist.geo) {
    for (let i = 0; i < mist.n; i++) {
      const s = mist.seed[i], life = (tt * .25 + s * 7) % 1, a = s * 50, r = 2 + (s * 13.7 % 1) * (tanner.r - 3);
      mist.pos[i * 3] = tanner.x + Math.cos(a) * r + Math.sin(tt + s * 9) * .6; mist.pos[i * 3 + 1] = life * 4; mist.pos[i * 3 + 2] = tanner.z + Math.sin(a) * r;
    }
    mist.geo.attributes.position.needsUpdate = true;
  }
  if (homeBeacon) homeBeacon.rotation.y = tt;
  for (const b of [homeBeacon]) if (b) b.visible = Math.hypot(b.position.x - P.x, b.position.z - P.z) < 260;

  if (run.active) {
    if (run.started) run.time = (performance.now() - run.t0) / 1000;
    const c = run.cps[run.idx];
    beacon.visible = true; beacon.position.set(c.x, groundAt(c.x, c.z, 50), c.z);
    beacon.children[1].scale.setScalar(1 + Math.sin(tt * 4) * .08);
    const ang = Math.atan2(c.x - P.x, c.z - P.z) - (cam.yaw + Math.PI);
    $('#dashArrow').style.transform = `rotate(${-ang * 180 / Math.PI + 180}deg)`;
    if (Math.hypot(c.x - P.x, c.z - P.z) < 6) {
      run.idx++; beep(880 + run.idx * 60, .15);
      if (run.idx >= run.cps.length) return finishRun();
      toast(`Checkpoint ${run.idx}/${run.cps.length}! Next: ${run.cps[run.idx].name}`, 1600);
    }
    updateRunHud();
  }

  if ((hudTick = (hudTick + 1) % 6) === 0) {
    let near = null, nd = 1e9;
    for (const l of LANDMARKS) { const d = Math.hypot(l.x - P.x, l.z - P.z); if (d < l.r && d < nd) { nd = d; near = l; } }
    if (profOpen) near = null; // the conversation panel replaces the info card
    if (near !== lastCard) {
      lastCard = near; $('#card').classList.toggle('hidden', !near);
      if (near) { $('#cardTitle').textContent = near.name; $('#cardText').textContent = near.info; }
    }
    const zn = placeName(P.x, P.z); if (zn !== lastZone) { lastZone = zn; $('#zone').textContent = zn; }
    const st = streetName(P.x, P.z) || ''; if (st !== lastStreet) { lastStreet = st; $('#street').textContent = st; }
    $('#leaveBtn').classList.toggle('hidden', !roomAt(P.x, P.z));
  }
  const mph = (game.S.veh ? Math.abs(game.S.veh.speed) : P.speed) * 2.237; $('#speed').classList.toggle('on', !!game.S.veh || P.biking); $('#speed').innerHTML = `<b>${mph.toFixed(0)}</b> mph`;
}
// Orbit camera: over the shoulder on foot, closer when aiming, swinging in behind the car when driving.
const camOff = new THREE.Vector3(), camLook = new THREE.Vector3(), camAt = new THREE.Vector3(0, -99, 0);
function moveCamera(dt) {
  const S = game.S, v = S.veh, sp = v ? Math.hypot(v.vx, v.vz) : P.speed; cam.free = Math.max(0, cam.free - dt);
  if ((v || P.biking) && cam.free <= 0 && sp > 2 && !dragging) { const rev = v && v.speed < -2, h = rev ? v.h + Math.PI : v ? Math.atan2(v.vx, v.vz) : P.facing; cam.yaw += wrapA(h + Math.PI - cam.yaw) * Math.min(1, dt * Math.min(4.5, 1.2 + sp * .12)); cam.pitch += ((v ? .13 : .2) - cam.pitch) * Math.min(1, dt * 1.6); }
  const hood = v && cam.mode === 2, aim = v ? 0 : S.aim, wantD = hood ? .1 : v ? cam.dist * (cam.mode === 1 ? 1.6 : 1) * (1 + Math.min(.3, sp * .006)) : cam.dist * (1 - aim) + 2 * aim;
  camSide += ((v ? 0 : .42 + .16 * aim) - camSide) * Math.min(1, dt * 8);
  const cp = Math.cos(cam.pitch), sn = Math.sin(cam.pitch), hy = v ? (hood ? v.S.H + .25 : v.S.H * .75 + .5) : P.swimming ? .9 : S.down ? .9 : 1.58;
  if (Math.hypot(camAt.x - P.x, camAt.z - P.z) > 12) camAt.set(P.x, P.y + hy, P.z);
  const k = 1 - Math.exp(-dt * (v ? 26 : 22)); camAt.x += (P.x - camAt.x) * k; camAt.z += (P.z - camAt.z) * k; camAt.y += (P.y + hy - camAt.y) * (1 - Math.exp(-dt * 11));
  camTarget.set(camAt.x + Math.cos(cam.yaw) * camSide, camAt.y, camAt.z - Math.sin(cam.yaw) * camSide);
  if (camBlocked(camTarget)) camTarget.set(camAt.x, camAt.y, camAt.z);
  camOff.set(Math.sin(cam.yaw) * cp, sn, Math.cos(cam.yaw) * cp);
  // march out from the player and stop before the first wall, so the camera never ends up inside a building
  let d = wantD; for (let t = .5; t <= wantD + .3; t += .35) { camPos.copy(camTarget).addScaledVector(camOff, t); if (camPos.y < groundAt(camPos.x, camPos.z, 50) * 0 + .32 || camBlocked(camPos)) { d = Math.max(.6, t - .45); break; } }
  camD = d < camD ? d : camD + (d - camD) * Math.min(1, dt * 5); camPos.copy(camTarget).addScaledVector(camOff, camD); camPos.y = Math.max(camPos.y, .32);
  const room = roomAt(P.x, P.z); if (room) { camPos.x = Math.min(room.x1 - .5, Math.max(room.x0 + .5, camPos.x)); camPos.z = Math.min(room.z1 - .5, Math.max(room.z0 + .5, camPos.z)); camPos.y = Math.min(camPos.y, RH - .4); }
  if (S.shake > .01) { const q = S.shake * .16; camPos.x += (Math.random() - .5) * q; camPos.y += (Math.random() - .5) * q; camPos.z += (Math.random() - .5) * q; }
  if (!v) player.g.visible = camD > .95;
  camera.position.copy(camPos); camera.lookAt(camLook.copy(camPos).sub(camOff));
  const fov = 60 + (v ? Math.min(16, sp * .32) : P.speed > 7 ? 4 : 0) - 14 * aim; if (Math.abs(fov - camera.fov) > .05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
}
function updateTags() {
  nameTag.style.display = 'none';
  LANDMARKS.forEach((l, i) => { if (l.prof) lmTags[i].style.display = 'none'; else placeTag(lmTags[i], l.x, Math.min(l.ly, 14), l.z, 80); });
  for (const r of remotes.values()) {
    placeTag(r.tag, r.cur.x, r.cur.y + 2.35, r.cur.z, 120);
    if (r.bubble) placeTag(r.bubble, r.cur.x, r.cur.y + 2.9, r.cur.z, 80);
  }
  if (myBubble) placeTag(myBubble, P.x, P.y + 2.9, P.z, 80);
}
// Title-screen flythrough: slow passes over the Yard, the Square and the river.
const SHOTS = [[-190, 9, 150, -120, 6, 60], [-60, 16, 40, 40, 14, 70], [-420, 7, 640, -330, 9, 470], [120, 24, -30, 0, 10, -40]];
function titleCam(t) {
  const n = SHOTS.length, i = Math.floor(t / 11) % n, k = (t % 11) / 11, s = SHOTS[i]; let [x, y, z] = s; const dx = s[3] - x, dz = s[5] - z, L = Math.hypot(dx, dz);
  x += -dz / L * (k - .5) * 26; z += dx / L * (k - .5) * 26; for (let q = 0; q < 12 && solidAt(x, z, 2.5); q++) y += 3;
  camera.position.set(x, y, z); camera.lookAt(s[3], s[4], s[5]); $('#start').style.setProperty('--cut', Math.min(1, Math.min(k, 1 - k) * 14));
}
const focusV = new THREE.Vector3(); let slowT = 0, slowN = 0, hour = gfx.hour;
function loop() {
  requestAnimationFrame(loop);
  const raw = clock.getDelta(), dt = Math.min(raw, .05);
  if (game && gameStarted && !paused) { update(dt); hour += dt / 60; }
  else if (!gameStarted && worldReady) titleCam(performance.now() * .001);
  if (QS.get('hour') == null || gameStarted) gfx.setTime(hour);
  netTick(dt); if (gameStarted) profTick(dt, performance.now());
  if (gameStarted) { updateTags(); profTags(); }
  if (!worldReady) return;
  const c = camera.position, active = gameStarted && !paused; for (const [m, a, b] of nightMats) m.emissiveIntensity = a + (b - a) * U.uNight.value;
  focusV.set(gameStarted ? P.x : c.x, 0, gameStarted ? P.z : c.z); updateTrees?.(focusV.x, focusV.z); grass?.move(focusV.x, focusV.z);
  const v = game?.S.veh, sp = v ? Math.hypot(v.vx, v.vz) : 0;
  gfx.render({ dt: active || !gameStarted ? dt : 0, focus: focusV, speedBlur: active ? Math.min(1, .25 + sp * .025) : 0, blurNear: v ? camD + 3 : 7 });
  if (active) drawMinimap();
  // keep it playable: trade resolution for frame rate when the machine can't keep up
  if (active && document.hasFocus() && !QS.has('noscale')) { slowT += raw; slowN++; if (slowT > 3) { const fps = slowN / slowT; slowT = slowN = 0; if (fps < 38 && gfx.autoScale > .55) { gfx.autoScale *= .85; gfx.resize(); } else if (fps < 24 && gfx.name !== 'low') { const o = Object.keys(QUALITY); applyQuality(o[o.indexOf(gfx.name) - 1], false); toast('Graphics lowered to keep the game smooth. You can change this in the pause menu.', 4200); } } }
}
function applyQuality(q, save = true) { gfx.setQuality(q); grass?.setCount(gfx.q.grass); if (save) { settings.quality = q; store.set('hs_settings', settings); } document.querySelectorAll('.quality').forEach(e => { e.value = q; }); }

/* ---------------- menus ---------------- */
function refreshBest() {
  const bests = store.get('hs_bests', {});
  const parts = Object.entries(RUNS).filter(([id]) => bests[id] != null).map(([id, R]) => `${R.name} ${fmt(bests[id])}`);
  if (footRubs) parts.push(`Foot rubs: ${footRubs}`);
  $('#bestLine').textContent = parts.length ? 'Personal bests: ' + parts.join(' · ') : '';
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
  const bl = $('#builds'); bl.innerHTML = '';
  for (const [id, B] of Object.entries(BUILDS)) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (id === settings.build ? ' on' : ''); b.textContent = B.name; b.onclick = () => { if (settings.build !== id) { settings.build = id; store.set('hs_settings', settings); location.reload(); } }; bl.appendChild(b); }
  document.querySelectorAll('.quality').forEach(q => { if (!q.options.length) for (const n of Object.keys(QUALITY)) q.add(new Option(n[0].toUpperCase() + n.slice(1), n)); q.value = gfx.name; q.onchange = () => applyQuality(q.value); });
  const runs = $('#runs'); runs.innerHTML = '';
  for (const [id, R] of Object.entries(RUNS)) {
    const b = document.createElement('button'); b.className = 'btn'; b.textContent = R.name; b.disabled = !worldReady;
    b.onclick = () => begin(id); runs.appendChild(b);
  }
  refreshBest();
}
function begin(mode) {
  if (!worldReady) return;
  settings.name = $('#nameInput').value.trim().slice(0, 18); store.set('hs_settings', settings);
  nameTag.textContent = settings.name || 'Freshman';
  setSweater(settings.sweater);
  $('#start').classList.add('hidden'); $('#hud').classList.remove('hidden');
  const first = !gameStarted; gameStarted = true; paused = false;
  if (mode === 'free') {
    endRun();
    if (first) { teleport(SPAWN.x, SPAWN.z); P.facing = SPAWN.facing; cam.yaw = P.facing + Math.PI; game.help(`Welcome to the Yard, <b id="hn"></b>. Step into the <b>pink light</b> by the gate to start a job, or take any car with <k>F</k>.`, 9); $('#hn').textContent = settings.name || 'Freshman'; }
  } else startRun(mode);
  Snd.initAudio(); lock();
  if (first) game.repop();
  announce();
  if (first) chatLine(null, NET.ok ? 'Everyone who opens this link is on the same campus. Press Enter to chat.' : 'Multiplayer is offline right now; you can still explore.');
}
function togglePause(force) {
  const el = $('#pause'); const show = force ?? el.classList.contains('hidden');
  el.classList.toggle('hidden', !show); paused = show; keys.clear(); if (show) { unlock(); quiet(); } else lock();
}
const quiet = () => { Snd.engine(false, 0, 0); Snd.skidding(0); Snd.siren(0, 0); Snd.radio(false); };
$('#playFree').onclick = () => begin('free');
$('#resume').onclick = () => togglePause(false);
$('#toFree').onclick = () => { togglePause(false); endRun(); };
$('#playClass').onclick = () => { begin('free'); toggleClasses(true); };
$('#classBtn').onclick = () => { if (gameStarted && $('#pause').classList.contains('hidden')) toggleClasses(); };
$('#leaveBtn').onclick = () => leaveClass();
$('#closeClasses').onclick = () => toggleClasses(false);
$('#classSearch').addEventListener('input', () => renderClassList());
$('#classSearch').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); toggleClasses(false); } e.stopPropagation(); });
$('#toClasses').onclick = () => { togglePause(false); toggleClasses(true); };
$('#toMenu').onclick = () => { togglePause(false); paused = true; buildMenu(); $('#start').classList.remove('hidden'); };
$('#again').onclick = () => { $('#finish').classList.add('hidden'); paused = false; lock(); startRun(run.id); };
$('#finishFree').onclick = () => { $('#finish').classList.add('hidden'); paused = false; lock(); };
$('#closeMap').onclick = () => toggleMap(false);
addEventListener('resize', () => gfx.resize());


/* ---------------- multiplayer + chat ----------------
   Everyone who opens the page shares one campus. Positions and chat are relayed through free
   public MQTT brokers over secure WebSockets (port 443-style wss, no peer-to-peer connections, so
   home/school/phone networks don't get in the way). The game connects to several brokers at once
   and publishes to all of them, so two players always share at least one; duplicates are dropped.
   There's no server of our own: chat isn't stored or moderated. */
const MQTT_URL = 'https://unpkg.com/mqtt@5.15.2/dist/mqtt.esm.js';
const BROKERS = new URLSearchParams(location.search).get('mqtt')?.split(',') || [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
  'wss://public:public@public.cloud.shiftr.io',
];
const TOPIC = 'harvard-simulator/hassmax/v1';
const MY_ID = (crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 20);
const NET = { clients: [], ok: false, gaveUp: false, lastSent: 0, lastBeat: 0, sent: '', seq: 0, seen: new Set(), helloed: new Set(), lastQ: new Map(), lastChat: 0 };
const remotes = new Map();
let myBubble = null, myBubbleTimer = 0;
const cleanName = n => String(n || 'Freshman').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 18) || 'Freshman';
function profile() { return { n: cleanName(settings.name), c: SWEATERS[settings.sweater] ? settings.sweater : 'Crimson', p: gameStarted ? 1 : 0 }; }
function updateOnline() {
  const n = remotes.size + 1, el = $('#online');
  const up = NET.clients.filter(c => c.connected).length;
  el.textContent = NET.ok ? `● ${n} on campus` : NET.gaveUp ? '● offline' : '● connecting…';
  el.title = `${up} of ${BROKERS.length} relay servers connected`;
  el.classList.toggle('live', NET.ok);
  $('#onlineLine').textContent = NET.ok ? (remotes.size ? `${remotes.size} other ${remotes.size === 1 ? 'person is' : 'people are'} on campus right now.` : 'You\'re the only one on campus right now. Share the link!') : '';
}
function getRemote(id) {
  let r = remotes.get(id);
  if (!r) {
    const person = makePerson(SWEATERS.Crimson, { logo: true });
    scene.add(person.g);
    const b = bike.clone(); b.visible = false; scene.add(b);
    const tag = document.createElement('div'); tag.className = 'tag peer'; tag.style.display = 'none'; document.body.appendChild(tag);
    r = { id, p: person, bike: b, tag, car: null, ride: null, bubble: null, bubbleT: 0, name: 'Freshman', sweater: 'Crimson', cur: { x: 0, y: -100, z: 0, f: 0 }, tgt: null, speed: 0, biking: false, swim: false, phase: 0, seen: performance.now(), known: false };
    remotes.set(id, r); updateOnline();
  }
  return r;
}
function applyProfile(r, d) {
  const n = cleanName(d.n), c = SWEATERS[d.c] ? d.c : 'Crimson';
  if (!r.known && d.p) { r.known = true; chatLine(null, `${n} arrived on campus.`); }
  r.name = n; r.tag.textContent = n;
  if (c !== r.sweater) {
    r.sweater = c; r.p.setTop(SWEATERS[c]);
  }
}
function removeRemote(id, why = '') {
  const r = remotes.get(id); if (!r) return;
  console.info('[net] player left:', r.name, why);
  r.p.dispose(); r.car?.dispose(); scene.remove(r.bike); r.tag.remove(); r.bubble?.remove();
  remotes.delete(id); updateOnline();
  if (r.known) chatLine(null, `${r.name} left.`);
}
function netSend(kind, data, only) {
  const msg = JSON.stringify({ i: MY_ID, q: ++NET.seq, d: data });
  for (const c of only ? [only] : NET.clients) if (c.connected) c.publish(`${TOPIC}/${kind}`, msg, { qos: 0 });
}
function onNetMessage(topic, buf) {
  let m; try { m = JSON.parse(buf.toString()); } catch { return; }
  if (!m || typeof m.i !== 'string' || m.i === MY_ID || m.i.length > 40 || !Number.isFinite(m.q)) return;
  const kind = topic.slice(TOPIC.length + 1), id = m.i, d = m.d;
  // the same message arrives once per broker: keep only the first copy
  const key = id + ':' + m.q;
  if (NET.seen.has(key)) return;
  NET.seen.add(key); if (NET.seen.size > 4000) NET.seen = new Set([...NET.seen].slice(-1500));
  if (kind === 'l') return removeRemote(id, m.q === 1e12 ? 'connection dropped' : 'closed the page');
  if (kind === 'h') {
    if (!d || typeof d !== 'object') return;
    const r = getRemote(id); r.seen = performance.now(); applyProfile(r, d);
    if (!NET.helloed.has(id)) { NET.helloed.add(id); netSend('h', profile()); NET.sent = ''; } // introduce ourselves back
    return;
  }
  if (kind === 's') {
    if (!Array.isArray(d) || d.length < 7 || !d.slice(0, 5).every(Number.isFinite)) return;
    if (m.q < (NET.lastQ.get(id) || 0)) return; // older than what we have (arrived late via a slower broker)
    NET.lastQ.set(id, m.q);
    const r = getRemote(id);
    const [x, y, z, f, sp, flags, sw, nm] = d;
    ensureRoomAt(x, z);
    if (!r.known || (typeof nm === 'string' && cleanName(nm) !== r.name)) applyProfile(r, { n: typeof nm === 'string' ? nm : r.name, c: SWEATERS[sw] ? sw : r.sweater, p: 1 });
    r.tgt = { x, y, z, f }; r.speed = sp; r.biking = !!(flags & 1); r.swim = !!(flags & 2); r.ride = flags & 4 && Object.hasOwn(SPECS, d[8]) && Number.isInteger(d[9]) && d[9] >= 0 && d[9] <= 0xffffff ? [d[8], d[9]] : null; r.seen = performance.now();
    if (r.cur.y < -50) Object.assign(r.cur, r.tgt);
    if (typeof sw === 'string' && SWEATERS[sw] && sw !== r.sweater) applyProfile(r, { n: r.name, c: sw });
    return;
  }
  if (kind === 'p') {
    if (d && typeof d.p === 'string' && !PROFS[d.p] && pairByKey.has(d.p)) ensureRoom(pairByKey.get(d.p));
    if (!d || !PROFS[d.p] || typeof d.a !== 'string') return;
    const to = cleanName(d.to), a = d.a.slice(0, 1200);
    profSay(d.p, a); profChatLine(d.p, to, a);
    return;
  }
  if (kind === 'c') {
    if (!d || typeof d.t !== 'string') return;
    const r = getRemote(id); r.seen = performance.now(); if (d.n) applyProfile(r, { n: d.n, c: r.sweater, p: 1 });
    const text = d.t.slice(0, 200); chatLine(r.name, text); showBubble(r, text);
  }
}
async function startNet() {
  let mqtt;
  try { mqtt = (await import(MQTT_URL)).default; }
  catch (err) { console.warn('Multiplayer library failed to load:', err); NET.gaveUp = true; updateOnline(); return; }
  for (const url of BROKERS) {
    try {
      const c = mqtt.connect(url, {
        clientId: 'hs_' + MY_ID.slice(0, 10) + '_' + Math.random().toString(36).slice(2, 7),
        clean: true, keepalive: 30, connectTimeout: 10000, reconnectPeriod: 4000,
        will: { topic: `${TOPIC}/l`, payload: JSON.stringify({ i: MY_ID, q: 1e12, d: 0 }), qos: 0, retain: false },
      });
      c.on('connect', () => {
        c.subscribe(`${TOPIC}/#`, { qos: 0 });
        NET.ok = true; updateOnline();
        netSend('h', profile(), c); NET.sent = '';
      });
      c.on('message', onNetMessage);
      c.on('close', () => { console.info('[net] relay closed', url.replace(/\/\/.*@/, '//')); NET.ok = NET.clients.some(x => x.connected); updateOnline(); });
      c.on('error', err => console.warn('Relay', url.replace(/\/\/.*@/, '//'), err?.message || err));
      NET.clients.push(c);
    } catch (err) { console.warn('Relay', url, err); }
  }
  setTimeout(() => { if (!NET.ok) { NET.gaveUp = true; updateOnline(); } }, 15000);
  // say goodbye as early as possible when the tab closes; the broker's last-will message and the
  // 30 s timeout cover crashes and closed laptops
  let saidBye = false;
  const bye = () => { if (!saidBye) { saidBye = true; netSend('l', 0); } };
  addEventListener('beforeunload', bye); addEventListener('pagehide', bye);
  updateOnline();
}
function announce() { if (NET.ok) netSend('h', profile()); }
// Sending runs on a timer rather than the render loop: browsers pause rendering in background tabs,
// and we don't want players to vanish for everyone else just because they switched tabs.
setInterval(netSendTick, 150);
function netSendTick() {
  const now = performance.now();
  // state ~6x a second while moving, and a heartbeat every 2 s
  if (NET.ok && !gameStarted && now - NET.lastBeat > 3000) { netSend('h', profile()); NET.lastBeat = now; }
  if (NET.ok && gameStarted && now - NET.lastSent > 140) {
    const msg = [+P.x.toFixed(2), +P.y.toFixed(2), +P.z.toFixed(2), +P.facing.toFixed(3), +P.speed.toFixed(2), (P.biking ? 1 : 0) | (P.swimming ? 2 : 0) | (game?.S.veh ? 4 : 0), settings.sweater, cleanName(settings.name)];
    if (game?.S.veh) msg.push(game.S.veh.type, game.S.veh.c.u.uPaint.value.getHex());
    const key = msg.join(',');
    if (key !== NET.sent || now - NET.lastBeat > 2000) {
      netSend('s', msg); NET.sent = key; NET.lastBeat = now;
    }
    NET.lastSent = now;
  }
  for (const r of remotes.values()) if (now - r.seen > 30000) removeRemote(r.id, 'timed out'); // heartbeats come every 2-3 s
}
function netTick(dt) {
  const now = performance.now();
  for (const r of remotes.values()) {
    r.p.g.visible = !!r.tgt; r.tag.hidden = !r.tgt;
    if (!r.tgt) continue;
    const k = 1 - Math.pow(.0005, dt), c = r.cur, t = r.tgt;
    if (Math.hypot(t.x - c.x, t.z - c.z) > 40) Object.assign(c, t); // teleported
    c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; c.z += (t.z - c.z) * k;
    c.f += ((((t.f - c.f) + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;
    const rd = Math.hypot(c.x - P.x, c.z - P.z); r.p.g.visible = !r.ride && rd < 400;
    if (r.ride && (!r.car || r.car.type !== r.ride[0] || r.carC !== r.ride[1])) { r.car?.dispose(); r.car = makeCar(r.ride[0], r.ride[1]); r.carC = r.ride[1]; scene.add(r.car.g); }
    if (!r.ride && r.car) { r.car.dispose(); r.car = null; }
    if (r.car) { r.car.g.position.set(c.x, c.y + .08, c.z); r.car.g.rotation.y = c.f; r.car.lod(rd); r.car.animate(dt, r.speed, 0); r.car.lights(U.uNight.value > .25 ? 1 : .1); }
    r.p.g.position.set(c.x, c.y + .06, c.z); r.p.g.rotation.y = c.f; r.p.lod(rd);
    if (r.p.g.visible) pose(r.p, dt, { speed: r.speed, mode: r.swim ? 'swim' : r.biking ? 'bike' : 'walk' });
    r.bike.visible = r.biking; if (r.biking) { r.bike.position.set(c.x, c.y, c.z); r.bike.rotation.y = c.f; }
    if (r.bubble && now > r.bubbleT) { r.bubble.remove(); r.bubble = null; }
  }
  if (myBubble && now > myBubbleTimer) { myBubble.remove(); myBubble = null; }
}
function makeBubble(text) { const b = document.createElement('div'); b.className = 'bubble'; b.textContent = text; b.style.display = 'none'; document.body.appendChild(b); return b; }
function showBubble(r, text) { r.bubble?.remove(); r.bubble = makeBubble(text); r.bubbleT = performance.now() + 7000; }
function chatLine(name, text) {
  const log = $('#chatLog'), el = document.createElement('div');
  el.className = 'msg' + (name ? '' : ' sys');
  if (name) { const b = document.createElement('b'); b.textContent = name; el.appendChild(b); }
  el.appendChild(document.createTextNode(text));
  log.appendChild(el);
  while (log.children.length > 60) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
  setTimeout(() => el.classList.add('old'), 12000);
}
function openChat() {
  if (!gameStarted) return;
  keys.clear(); firing = false;
  $('#chat').classList.add('open'); $('#chatForm').classList.remove('hidden');
  const i = $('#chatInput'); i.value = ''; i.focus();
}
function closeChat() {
  $('#chat').classList.remove('open'); $('#chatForm').classList.add('hidden'); $('#chatInput').blur();
}
$('#chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#chatInput').value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200);
  const mention = text.match(/^@(feldman|eichensehr|weinrib)\b[\s,:]*(.*)$/i);
  if (mention && !mention[2].trim()) { chatLine(null, `Add a question after @${mention[1].toLowerCase()}.`); closeChat(); return; }
  if (text) {
    chatLine(cleanName(settings.name), text);
    if (mention) profExchange(mention[1].toLowerCase(), mention[2].trim());
    myBubble?.remove(); myBubble = makeBubble(text); myBubbleTimer = performance.now() + 7000;
    if (NET.ok) netSend('c', { n: cleanName(settings.name), t: text });
    else chatLine(null, 'Offline: multiplayer could not connect, so nobody else can see this.');
  }
  closeChat();
});
$('#chatInput').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeChat(); } });


/* ---------------- professors (AI stand-ins) ----------------
   Profs. Feldman, Eichensehr and Weinrib stand at the Law School. Walk up and press E to talk,
   or type "@feldman …" in the public chat. Answers come from the professor service in
   professor-api/ (a Cloudflare Worker that holds the Claude API key; answers draw on each course description and the professor's published work).
   They are clearly labelled as AI stand-ins, not the real professors. */
const PROF_API_DEFAULT = 'https://harvard-simulator-professors.harvsim.workers.dev'; // set to the Worker URL after deploying professor-api/, e.g. https://harvard-simulator-professors.<you>.workers.dev
const PROF_API = (new URLSearchParams(location.search).get('profapi') || PROF_API_DEFAULT).replace(/\/+$/, '');
const PROFS = {
  feldman: { name: 'Prof. Noah Feldman', short: 'Prof. Feldman', coat: 0x2b3440, hair: 0x3a3a3a, where: 'langdell', out: 14 },
  eichensehr: { name: 'Prof. Kristen Eichensehr', short: 'Prof. Eichensehr', coat: 0x3d2a45, hair: 0x6b4a2b, where: 'wasserstein', out: 8 },
  weinrib: { name: 'Prof. Laura Weinrib', short: 'Prof. Weinrib', coat: 0x1f3a33, hair: 0x2b1d14, where: 'austin', out: 9 },
};
for (const P_ of Object.values(PROFS)) Object.assign(P_, { hist: [], busy: false, p: null, tag: null, bubble: null, bubbleT: 0, x: 0, z: 0, f: 0 });
let profOpen = null;
function buildProfessors(F) {
  for (const [id, pr] of Object.entries(PROFS)) {
    const e = F[pr.where];
    if (!e) continue;
    const [ax, az, bx, bz, nx, nz] = e;
    let x = (ax + bx) / 2 + nx * pr.out, z = (az + bz) / 2 + nz * pr.out;
    // find a clear spot near there
    outer: for (let r = 0; r < 25; r += 1) for (let a = 0; a < 6.28; a += .5) {
      const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (!solidAt(px, pz, 1) && !blocked(px, pz, 0) && !inWater(px, pz)) { x = px; z = pz; break outer; }
    }
    pr.x = x; pr.z = z; pr.f = Math.atan2(-nx, -nz) + Math.PI;
    pr.p = makeProf(pr.coat, 0xe0b48e, pr.hair);
    pr.p.g.position.set(x, 0, z); pr.p.g.rotation.y = pr.f; scene.add(pr.p.g);
    addOBB(x, z, 0, .8, .8);
    pr.tag = document.createElement('div'); pr.tag.className = 'tag prof'; pr.tag.innerHTML = `${pr.short}<i>AI</i>`; pr.tag.style.display = 'none'; document.body.appendChild(pr.tag);
    LANDMARKS.push({ name: pr.short + ' (AI)', key: '', info: `An AI stand-in for ${pr.name}, not the real professor. Press E to ask about their Fall 2026 courses.`, x, z, r: 7, ly: 3.2, prof: id });
  }
}
function nearestProf(maxD = 5) {
  let best = null, bd = maxD;
  for (const [id, pr] of Object.entries(PROFS)) { if (!pr.p) continue; const d = Math.hypot(P.x - pr.x, P.z - pr.z); if (d < bd) { bd = d; best = id; } }
  return best;
}
function profTick(dt, now) {
  for (const pr of Object.values(PROFS)) {
    if (!pr.p) continue;
    // turn to face the closest player within 9 m
    let tx = null, tz = null, bd = 9;
    const consider = (x, z) => { const d = Math.hypot(x - pr.x, z - pr.z); if (d < bd) { bd = d; tx = x; tz = z; } };
    if (gameStarted) consider(P.x, P.z);
    for (const r of remotes.values()) if (r.tgt) consider(r.cur.x, r.cur.z);
    const want = tx === null ? pr.f : Math.atan2(tx - pr.x, tz - pr.z);
    const cur = pr.p.g.rotation.y, diff = ((want - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    pr.p.g.rotation.y = cur + diff * Math.min(1, dt * 4);
    const pd = Math.hypot(P.x - pr.x, P.z - pr.z); pr.p.g.visible = pd < 160; pr.p.lod(pd); if (pd < 160) pose(pr.p, dt, { mode: tx === null ? 'walk' : 'talk', think: pr.busy });
    if (pr.bubble && now > pr.bubbleT) { pr.bubble.remove(); pr.bubble = null; }
  }
}
function profSay(id, text) {
  const pr = PROFS[id]; pr.bubble?.remove(); pr.bubble = makeBubble(text); pr.bubbleT = performance.now() + Math.min(16000, 4000 + text.length * 60);
}
function profTags() {
  for (const pr of Object.values(PROFS)) {
    if (!pr.p) continue;
    placeTag(pr.tag, pr.x, 2.4, pr.z, 70);
    if (pr.bubble) placeTag(pr.bubble, pr.x, 3.0, pr.z, 70);
  }
}
async function askProfessor(id, text) {
  const pr = PROFS[id];
  if (!PROF_API) return { ok: false, reply: `(${pr.short} isn't connected yet: the site owner still needs to deploy the professor service.)` };
  pr.hist.push({ role: 'user', content: text });
  pr.busy = true;
  try {
    const res = await fetch(PROF_API + '/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ professor: pr.api || id, course: pr.course?.id, player: cleanName(settings.name), messages: pr.hist.slice(-24) }),
    });
    const j = await res.json().catch(() => ({}));
    const reply = (j.reply || j.error || `(${pr.short} couldn't answer just now.)`).toString().slice(0, 1200);
    const sources = Array.isArray(j.sources) ? j.sources.filter(x => x && /^https?:\/\//.test(x.url)).slice(0, 4) : [];
    if (res.ok && j.reply) { pr.hist.push({ role: 'assistant', content: reply }); return { ok: true, reply, sources, sourcesLabel: j.sourcesLabel === 'Searched' ? 'Searched' : 'Sources' }; }
    pr.hist.pop();
    return { ok: false, reply };
  } catch (err) {
    console.warn('Professor service unreachable', err);
    pr.hist.pop();
    return { ok: false, reply: `(${pr.short} can't be reached right now. Try again in a moment.)` };
  } finally { pr.busy = false; }
}
function profLogLine(cls, text) {
  const log = $('#profLog'), el = document.createElement('div'); el.className = cls; el.textContent = text;
  log.appendChild(el); log.scrollTop = log.scrollHeight; return el;
}
function openProf(id) {
  const pr = PROFS[id]; profOpen = id; keys.clear(); unlock();
  $('#profName').textContent = pr.name;
  const log = $('#profLog'); log.innerHTML = '';
  $('#profCourse').textContent = pr.course ? `${pr.course.title} · ${pr.course.term || 'Fall 2026'}` : '';
  $('#profInput').placeholder = `Ask ${pr.short} a question…`;
  profLogLine('note', `This is an AI character, not ${pr.name}. It answers from the course description and from ${pr.name}'s published work, found by web search and cited under each answer. It can still be wrong, and it isn't the real course.`);
  if (!pr.hist.length) profLogLine('a', pr.course
    ? `Welcome to ${pr.course.title}${settings.name ? ', ' + cleanName(settings.name) : ''}. What would you like to discuss?`
    : `Hello${settings.name ? ', ' + cleanName(settings.name) : ''}! Ask me about my Fall 2026 courses or the law they cover.`);
  for (const m of pr.hist) profLogLine(m.role === 'user' ? 'q' : 'a', m.content);
  $('#prof').classList.remove('hidden');
  setTimeout(() => $('#profInput').focus(), 0); // after this keypress, so the "E" doesn't land in the box
}
function closeProf() { profOpen = null; $('#prof').classList.add('hidden'); $('#profInput').blur(); lock(); }
async function profExchange(id, text, { inPanel = false } = {}) {
  const pr = PROFS[id], me = cleanName(settings.name);
  const wait = inPanel ? profLogLine('a wait', `${pr.short} is looking into it…`) : null;
  profSay(id, '…');
  const { ok, reply, sources = [], sourcesLabel = 'Sources' } = await askProfessor(id, text);
  if (wait) {
    wait.className = 'a'; wait.textContent = reply;
    if (sources.length) { // where the professor's perspective comes from
      const src = document.createElement('div'); src.className = 'srcs'; src.append(`${sourcesLabel}: `);
      sources.forEach((x, i) => { const a = document.createElement('a'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = (x.title || new URL(x.url).hostname).slice(0, 60); src.append(a); if (i < sources.length - 1) src.append(' · '); });
      wait.append(src);
    }
    $('#profLog').scrollTop = 1e9;
  }
  profSay(id, reply);
  profChatLine(id, me, reply);
  // let everyone else on campus see the professor's answer too
  if (ok && NET.ok) netSend('p', { p: id, to: me, q: text.slice(0, 300), a: reply.slice(0, 1200) });
}
function profChatLine(id, to, text) {
  const log = $('#chatLog'), el = document.createElement('div');
  el.className = 'msg profmsg';
  const tag = document.createElement('span'); tag.className = 'aitag'; tag.textContent = 'AI';
  const b = document.createElement('b'); b.textContent = `${PROFS[id].short} → ${to}`;
  el.append(tag, b, document.createTextNode(text));
  log.appendChild(el); while (log.children.length > 60) log.firstChild.remove(); log.scrollTop = log.scrollHeight;
  setTimeout(() => el.classList.add('old'), 20000);
}
$('#profForm').addEventListener('submit', e => {
  e.preventDefault();
  const id = profOpen, text = $('#profInput').value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 500);
  if (!id || !text || PROFS[id].busy) return;
  $('#profInput').value = '';
  profLogLine('q', text);
  profExchange(id, text, { inPanel: true });
});
$('#profClose').addEventListener('click', closeProf);
$('#profInput').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeProf(); } });


/* ---------------- Fall 2026 classes and classrooms ----------------
   Each class gets its own classroom, modelled on photos of a Wasserstein Hall classroom (curved tiered
   rows, wood trim, chalkboards, projection screen, window wall) and an Austin Hall classroom (wood-panelled
   front with three green chalkboards, curved desks, globe pendant lights). Rooms are built far outside the
   campus map; selecting a class teleports you in. The professor at the lectern is an AI stand-in.
   Courses and times: Harvard Law School 2026-27 course catalog. */
// Every Fall 2026 offering and its faculty, from the HLS 2026-27 course catalog (data/courses.json, built by
// tools/build_courses.py). Each (course, professor) pair gets its own classroom, built the first time anyone enters.
let CLASS_PAIRS = [];                 // [{ key, course, faculty, slug, style, idx }]
const pairByKey = new Map();
const slugify = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const LEGACY = { 'noah-feldman': 'feldman', 'kristen-eichensehr': 'eichensehr', 'laura-weinrib': 'weinrib' };
function setupClasses(courses) {
  const pairs = [];
  for (const c of courses) for (const f of c.faculty) {
    const slug = slugify(f);
    // Feldman's classes are in Austin (and anything the catalog places in Austin); everything else uses the Wasserstein room
    const style = (c.building === 'Austin Hall' || slug === 'noah-feldman') ? 'austin' : 'wasserstein';
    pairs.push({ key: `c:${c.id}:${slug}`, course: c, faculty: f, slug, style });
  }
  pairs.sort((a, b) => a.key < b.key ? -1 : 1);
  pairs.forEach((p, i) => { p.idx = i; pairByKey.set(p.key, p); });
  CLASS_PAIRS = pairs;
}
const lastName = n => n.split(' ').slice(-1)[0];
const roomLabel = pr => pr.course.room ? `${pr.course.building || 'Classroom'} ${pr.course.room.replace(/^([A-Z]+)/, '$1 ')}` : (pr.style === 'austin' ? 'Austin Hall classroom' : 'Wasserstein Hall classroom');
// deterministic room slot far outside the campus: 10 columns x N rows
const ROOM_SLOT = idx => ({ cx: 2600 + (idx % 10) * 38, cz: -2600 + Math.floor(idx / 10) * 34 });
function hashColor(str, list) { let h = 0; for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return list[h % list.length]; }
const RW = 26, RD = 20, RH = 6;
const classrooms = [];
function roomAt(x, z) { for (const r of classrooms) if (x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1) return r; return null; }
function woodFill(g, x, y, w, h, base) {
  g.fillStyle = base; g.fillRect(x, y, w, h);
  for (let i = 0; i < w * h / 50; i++) { g.fillStyle = `rgba(${Math.random() < .5 ? '60,30,10' : '255,220,170'},${Math.random() * .1})`; g.fillRect(x + Math.random() * w, y + Math.random() * h, 2 + Math.random() * 16, 1); }
}
function fitText(g, text, cx, y, maxW, size, font, color) {
  g.fillStyle = color; g.textAlign = 'center';
  const words = text.split(' '); const lines = []; let cur = '';
  g.font = `${size}px ${font}`;
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  lines.push(cur);
  lines.forEach((l, i) => g.fillText(l, cx, y + i * size * 1.2));
}
// Front wall, 40 px per metre (26 m x 6 m)
function frontWallTex(style, cls) {
  return canvasTex(1040, 240, (g, w, h) => {
    const X = m => (m + RW / 2) * 40, Y = m => h - m * 40;
    const door = x => { // wood door with a narrow window
      woodFill(g, X(x - .6), Y(2.3), 48, 92, '#9b6b3e'); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.strokeRect(X(x - .6), Y(2.3), 48, 92);
      glassFill(g, X(x - .35), Y(2.05), 12, 32, '#3a4650'); g.fillStyle = '#c9b48a'; g.fillRect(X(x + .35), Y(1.1), 5, 3);
    };
    if (style === 'wasserstein') {
      g.fillStyle = '#ddd5c4'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,.05)'; for (let x = 0; x < w; x += 48) g.fillRect(x, 0, 2, h);
      woodFill(g, 0, 0, w, 7, '#9a6534');
      woodFill(g, 0, Y(1.0), w, Y(0) - Y(1.0), '#a8743f'); g.fillStyle = 'rgba(0,0,0,.18)'; for (let x = 0; x < w; x += 60) g.fillRect(x, Y(1.0), 2, 40);
      woodFill(g, X(-7.2), Y(3.15), 14.4 * 40, 8, '#9a6534');
      for (const c of [-4.75, 0, 4.75]) { woodFill(g, X(c - 2.35), Y(3.05), 4.7 * 40, 2.0 * 40, '#9a6534'); g.fillStyle = '#1f2326'; g.fillRect(X(c - 2.25), Y(2.97), 4.5 * 40, 1.86 * 40); }
      g.fillStyle = 'rgba(235,235,225,.7)'; g.font = '13px "Bradley Hand", "Comic Sans MS", cursive'; g.textAlign = 'left';
      ['Fall 2026', cls.title.length > 34 ? cls.title.slice(0, 34) + '…' : cls.title, 'Office hours: ask at the lectern'].forEach((t, i) => g.fillText(t, X(-6.8), Y(2.6) + i * 18));
      // projection screen with the HLS banner and the course title
      g.fillStyle = '#f7f6f2'; g.fillRect(X(-4.4), Y(5.75), 8.8 * 40, 2.35 * 40);
      g.fillStyle = '#a51c30'; g.fillRect(X(-4.2), Y(5.6), 8.4 * 40, 20);
      g.fillStyle = '#fff'; g.font = 'bold 13px Georgia'; g.textAlign = 'left'; g.fillText('HARVARD LAW SCHOOL', X(-4.0), Y(5.6) + 14);
      fitText(g, cls.title, X(0), Y(4.7), 8 * 40, 20, 'Georgia', '#2a1015');
      fitText(g, cls.when, X(0), Y(3.85), 8 * 40, 12, 'system-ui, sans-serif', '#6b6560');
      door(-11.4); door(11.4);
    } else {
      g.fillStyle = '#efe6d2'; g.fillRect(0, 0, w, h);
      woodFill(g, 0, 0, w, 6, '#9b6b3e');
      woodFill(g, X(-7.8), Y(4.5), 15.6 * 40, Y(0.15) - Y(4.5), '#a0703f');
      g.strokeStyle = 'rgba(60,30,10,.35)'; g.lineWidth = 2; for (let x = X(-7.8); x < X(7.8); x += 52) g.strokeRect(x + 4, Y(1.15), 44, 34);
      g.fillStyle = '#fbf8f0'; g.fillRect(X(-7), Y(4.7), 14 * 40, 8); // strip light over the boards
      for (const c of [-4.15, 0, 4.15]) { woodFill(g, X(c - 2.0), Y(3.75), 4.0 * 40, 2.6 * 40, '#8a5a30'); g.fillStyle = '#3d4a42'; g.fillRect(X(c - 1.88), Y(3.63), 3.76 * 40, 2.36 * 40); }
      fitText(g, cls.title, X(0), Y(3.1), 3.5 * 40, 13, '"Bradley Hand", "Comic Sans MS", cursive', 'rgba(235,235,225,.8)');
      g.fillStyle = 'rgba(235,235,225,.7)'; g.font = '12px "Bradley Hand", "Comic Sans MS", cursive'; g.textAlign = 'center'; g.fillText('Fall 2026', X(-4.15), Y(3.0));
      // framed notice boards beside the paneling
      for (const x of [-9.6, 9.6]) { woodFill(g, X(x - .7), Y(3.4), 56, 80, '#9b6b3e'); g.fillStyle = '#f6f2e8'; g.fillRect(X(x - .6), Y(3.3), 48, 72); }
      door(-11.4); door(11.4);
    }
  });
}
function classroomTextures() {
  if (classroomTextures.t) return classroomTextures.t;
  const side = (style) => canvasTex(160, 240, (g, w, h) => { // 4 m x 6 m tile
    const Y = m => h - m * 40;
    if (style === 'wasserstein') {
      g.fillStyle = '#ddd5c4'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,.05)'; g.fillRect(0, 0, 2, h); g.fillRect(80, 0, 2, h);
      woodFill(g, 0, 0, w, 7, '#9a6534');
      woodFill(g, 0, Y(1.6), w, Y(0) - Y(1.6), '#a8743f');
      g.fillStyle = '#e6dfd0'; for (const x of [6, 46, 86, 126]) { g.fillRect(x, Y(1.45), 28, 24); g.fillRect(x, Y(0.75), 28, 22); }
    } else {
      g.fillStyle = '#efe6d2'; g.fillRect(0, 0, w, h); woodFill(g, 0, 0, w, 6, '#9b6b3e');
      woodFill(g, 0, Y(1.05), w, Y(0) - Y(1.05), '#9b6b3e'); g.strokeStyle = 'rgba(60,30,10,.35)'; g.lineWidth = 2; for (let x = 0; x < w; x += 40) g.strokeRect(x + 5, Y(.9), 30, 26);
    }
  });
  const carpet = (base, fleck) => canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { g.fillStyle = fleck[i % fleck.length]; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
  });
  const ceiling = (style) => canvasTex(520, 400, (g, w, h) => { // 20 px per metre
    g.fillStyle = style === 'wasserstein' ? '#f1efea' : '#f2ede2'; g.fillRect(0, 0, w, h);
    if (style === 'wasserstein') {
      g.fillStyle = 'rgba(0,0,0,.06)'; for (let x = 0; x < w; x += 24) g.fillRect(x, 0, 1, h); for (let y = 0; y < h; y += 24) g.fillRect(0, y, w, 1);
      g.fillStyle = '#ffffff'; for (let x = 30; x < w; x += 60) g.fillRect(x, 10, 6, h - 20);
    }
  });
  return (classroomTextures.t = {
    side: { wasserstein: side('wasserstein'), austin: side('austin') },
    carpet: { wasserstein: carpet('#b8b09f', ['#a39b8a', '#c9c2b2', '#8f8878']), austin: carpet('#77766a', ['#5f5e54', '#8d8c80', '#6b5a4a']) },
    ceiling: { wasserstein: ceiling('wasserstein'), austin: ceiling('austin') },
    windows: canvasTex(256, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#cfe3f2'); gr.addColorStop(1, '#8fb2cc'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(80,120,80,.35)'; g.fillRect(0, h * .72, w, h * .28);
      g.fillStyle = '#5b6266'; g.fillRect(0, 0, 10, h); g.fillRect(0, 0, w, 8); g.fillRect(0, h * .62, w, 6);
    }),
    exit: canvasTex(128, 48, (g, w, h) => { g.fillStyle = '#2a0505'; g.fillRect(0, 0, w, h); g.fillStyle = '#ff3b30'; g.font = 'bold 34px system-ui'; g.textAlign = 'center'; g.fillText('EXIT', w / 2, 37); }),
  });
}
// a flat ring sector (in world x/z), extruded upward
function ringSector(r0, r1, t0, t1, cx, cz, n = 24) {
  const s = new THREE.Shape();
  for (let k = 0; k <= n; k++) { const t = t0 + (t1 - t0) * k / n, x = cx + r1 * Math.sin(t), z = cz + r1 * Math.cos(t); if (k) s.lineTo(x, -z); else s.moveTo(x, -z); }
  for (let k = n; k >= 0; k--) { const t = t0 + (t1 - t0) * k / n; s.lineTo(cx + r0 * Math.sin(t), -(cz + r0 * Math.cos(t))); }
  return s;
}
function slab(shape, y0, h, mat, shadow = true) {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2); geo.translate(0, y0, 0);
  const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m;
}
function ensureRoom(pair) {
  const have = classrooms.find(r => r.pair === pair); if (have) return have;
  const T = classroomTextures();
  {
    const cls = { id: pair.key, title: pair.course.title, when: [pair.course.term, pair.course.when].filter(Boolean).join(' · ') };
    const style = pair.style, { cx, cz } = ROOM_SLOT(pair.idx);
    const x0 = cx - RW / 2, x1 = cx + RW / 2, z0 = cz - RD / 2, z1 = cz + RD / 2;
    const R = { cls, pair, style, name: roomLabel(pair), x0, x1, z0, z1, doors: [], spawn: null };
    classrooms.push(R);
    const austin = style === 'austin';
    const wood = M(austin ? 0x9b6b3e : 0xa8743f, { roughness: .6 });
    const deskTop = austin ? M(0xb07a45, { roughness: .45 }) : M(0xefebe3, { roughness: .5 });
    const plain = (w, h, x, y, z, ry, mat) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; scene.add(m); return m; };
    // floor and ceiling
    const ft = T.carpet[style].clone(); ft.needsUpdate = true; ft.repeat.set(RW / 3, RD / 3);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), new THREE.MeshStandardMaterial({ map: ft, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, .03, cz); floor.receiveShadow = true; scene.add(floor);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), new THREE.MeshStandardMaterial({ map: T.ceiling[style], emissive: 0xffffff, emissiveMap: T.ceiling[style], emissiveIntensity: austin ? .35 : .5, roughness: 1 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(cx, RH, cz); scene.add(ceil);
    // walls
    const fw = frontWallTex(style, cls);
    plain(RW, RH, cx, RH / 2, z0, 0, new THREE.MeshStandardMaterial({ map: fw, emissive: 0xffffff, emissiveMap: fw, emissiveIntensity: .32, roughness: .85 }));
    const sideMat = len => { const t = T.side[style].clone(); t.needsUpdate = true; t.repeat.set(len / 4, 1); return new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .32, roughness: .9 }); };
    plain(RD, RH, x0, RH / 2, cz, Math.PI / 2, sideMat(RD));
    plain(RD, RH, x1, RH / 2, cz, -Math.PI / 2, sideMat(RD));
    plain(RW, RH, cx, RH / 2, z1, Math.PI, sideMat(RW));
    for (const [x, z, a, len] of [[cx, z0 - .2, 0, RW + 1], [cx, z1 + .2, 0, RW + 1], [x0 - .2, cz, Math.PI / 2, RD + 1], [x1 + .2, cz, Math.PI / 2, RD + 1]]) addOBB(x, z, a, len, .6);
    if (!austin) { // window wall along the left side (photo)
      const wt = T.windows.clone(); wt.needsUpdate = true; wt.repeat.set(9, 1);
      plain(14, 4.4, x0 + .03, 3.0, cz + 2.5, Math.PI / 2, new THREE.MeshStandardMaterial({ map: wt, emissive: 0xffffff, emissiveMap: wt, emissiveIntensity: .45, roughness: .3 }));
    } else { // globe pendant lights
      const globe = M(0xfffaf0, { emissive: 0xfff4dc, emissiveIntensity: .9 });
      for (const dx of [-7, 0, 7]) for (const dz of [-3, 4.5]) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(.38, 14, 10), globe); s.position.set(cx + dx, RH - 1.25, cz + dz); scene.add(s);
        cyl(.02, .02, 1.05, MAT.iron, cx + dx, RH - .52, cz + dz, 6);
      }
    }
    // exit signs over the two front doors
    for (const sx of [-1, 1]) {
      const dxw = cx + sx * 11.4;
      plain(.7, .26, dxw, 2.65, z0 + .06, 0, new THREE.MeshStandardMaterial({ map: T.exit, emissive: 0xffffff, emissiveMap: T.exit, emissiveIntensity: 1 }));
      R.doors.push([dxw, z0 + .9]);
      addHiddenLandmark({ name: 'Exit', key: '', info: 'Press E to leave class and go back outside.', x: dxw, z: z0 + .9, r: 2.8, ly: 3, prof: 'door' });
    }
    // tiered floor, curved rows of desks and chairs
    const C = { x: cx, z: z0 + 1.6 }, step = austin ? .3 : .4, Rs = [5.2, 7.6, 10, 12.4, 14.8], TR = 1.25;
    const tierTex = T.carpet[style].clone(); tierTex.needsUpdate = true; tierTex.repeat.set(1 / 3, 1 / 3);
    const tierMat = new THREE.MeshStandardMaterial({ map: tierTex, roughness: 1 });
    const chairs = [];
    for (let k = 0; k < Rs.length; k++) {
      const ra = Rs[k], rb = Rs[k + 1] ?? 19.5, h = (k + 1) * step;
      slab(ringSector(ra, rb, -TR, TR, C.x, C.z, 40), 0, h, tierMat);
      slab(ringSector(ra - .02, ra + .04, -TR, TR, C.x, C.z, 40), h - .02, .03, wood, false); // nosing
      const n = 18;
      for (let j = 0; j < n; j++) {
        const t = -TR + 2 * TR * (j + .5) / n, rm = (ra + rb) / 2;
        addOBB(C.x + rm * Math.sin(t), C.z + rm * Math.cos(t), -t, rm * 2 * TR / n * 1.12, rb - ra, h);
      }
      const rd = ra + .55, tm = Math.min(1.12, Math.asin(Math.min(1, (RW / 2 - 1.4) / (rd + 1))));
      for (const [a, b] of [[-tm, -.66], [-.52, -.13], [.13, .52], [.66, tm]]) {
        if (b - a < .06) continue;
        slab(ringSector(rd - .32, rd + .32, a, b, C.x, C.z), h + .7, .06, deskTop);
        slab(ringSector(rd - .35, rd + .35, a, b, C.x, C.z), h + .66, .05, wood, false);
        slab(ringSector(rd - .36, rd - .3, a, b, C.x, C.z), h, .68, wood);
        const nd = Math.max(1, Math.ceil((b - a) * rd / 1.2));
        for (let j = 0; j < nd; j++) { const t = a + (b - a) * (j + .5) / nd; addOBB(C.x + rd * Math.sin(t), C.z + rd * Math.cos(t), -t, (b - a) * rd / nd + .05, .7); }
        const rc = rd + .9, nc = Math.floor((b - a) * rc / .95);
        for (let j = 0; j < nc; j++) { const t = a + (b - a) * (j + .5) / nc; chairs.push([C.x + rc * Math.sin(t), h, C.z + rc * Math.cos(t), t + Math.PI]); }
      }
    }
    const chairMat = M(austin ? 0x4a3f33 : 0x3a3d40, { roughness: .8 }), metal = M(0x2a2a2a, { metalness: .5, roughness: .4 });
    const parts = [[new THREE.BoxGeometry(.5, .08, .48), chairMat, .47, 0], [new THREE.BoxGeometry(.48, .55, .05), chairMat, .82, -.24],
      [new THREE.CylinderGeometry(.03, .03, .42, 6), metal, .24, 0], [new THREE.CylinderGeometry(.3, .3, .04, 10), metal, .03, 0]];
    const d = new THREE.Object3D();
    for (const [geo, mat, y, back] of parts) {
      const im = new THREE.InstancedMesh(geo, mat, chairs.length);
      chairs.forEach(([x, h, z, ry], j) => { d.position.set(x, h + y, z); d.rotation.set(0, ry, 0); if (back) d.translateZ(back); d.updateMatrix(); im.setMatrixAt(j, d.matrix); });
      im.castShadow = true; scene.add(im);
    }
    // lectern and front table
    box(1.0, 1.15, .65, wood, cx, .575, z0 + 3.1); box(1.1, .06, .75, wood, cx, 1.18, z0 + 3.1);
    addOBB(cx, z0 + 3.1, 0, 1.0, .65);
    box(3.4, .78, 1.0, wood, cx + 3.6, .39, z0 + 3.4); box(3.5, .05, 1.1, deskTop, cx + 3.6, .8, z0 + 3.4);
    addOBB(cx + 3.6, z0 + 3.4, 0, 3.4, 1.0);
    // the professor, at the lectern
    const legacy = PROFS[LEGACY[pair.slug]], key = pair.key;
    const coat = legacy?.coat ?? hashColor(pair.faculty + 'c', [0x2b3440, 0x3d2a45, 0x1f3a33, 0x4a3b2a, 0x2a2a2a, 0x5a1a2a, 0x24355e, 0x6b6b6b]);
    const hair = legacy?.hair ?? hashColor(pair.faculty + 'h', HAIR.concat([0x9a9a9a, 0xd8d8d8]));
    const pr = PROFS[key] = { name: `Prof. ${pair.faculty}`, short: `Prof. ${lastName(pair.faculty)}`, coat, hair, api: pair.slug, course: { ...pair.course, id: pair.course.id, title: pair.course.title },
      hist: [], busy: false, p: null, tag: null, bubble: null, bubbleT: 0, x: cx, z: z0 + 2.3, f: 0 };
    pr.p = makeProf(pr.coat, legacy ? 0xe0b48e : hashColor(pair.faculty + 's', SKIN), pr.hair);
    pr.p.g.position.set(pr.x, 0, pr.z); scene.add(pr.p.g); addOBB(pr.x, pr.z, 0, .8, .8);
    pr.tag = document.createElement('div'); pr.tag.className = 'tag prof'; pr.tag.innerHTML = `${pr.short}<i>AI</i>`; pr.tag.style.display = 'none'; document.body.appendChild(pr.tag);
    addHiddenLandmark({ name: `${pr.short} (AI)`, key: '', info: `An AI stand-in for ${pr.name}, teaching ${cls.title}. Not the real professor. Press E to ask a question.`, x: pr.x, z: pr.z, r: 7.5, ly: 3, prof: key });
    R.prof = key;
    R.spawn = [cx, C.z + 11.2];
    return R;
  }
}
// landmarks added after boot need a (hidden) tag element too, since tags are indexed alongside LANDMARKS
function addHiddenLandmark(l) {
  LANDMARKS.push(l);
  if (lmTags.length === LANDMARKS.length - 1) { const d = document.createElement('div'); d.className = 'tag lm'; d.style.display = 'none'; document.body.appendChild(d); lmTags.push(d); }
}
// a classroom that another player is standing in: build it so we see them in it
function ensureRoomAt(x, z) {
  if (x < 2500) return;
  const idx = Math.round((x - 2600) / 38) + Math.round((z + 2600) / 34) * 10;
  const pair = CLASS_PAIRS[idx]; if (pair) ensureRoom(pair);
}
function renderClassList() {
  const el = $('#classList'), q = ($('#classSearch').value || '').trim().toLowerCase();
  el.innerHTML = '';
  // group by professor, alphabetical by last name
  const byProf = new Map();
  for (const p of CLASS_PAIRS) {
    const hay = `${p.faculty} ${p.course.title} ${p.course.room}`.toLowerCase();
    if (q && !q.split(/\s+/).every(w => hay.includes(w))) continue;
    if (!byProf.has(p.faculty)) byProf.set(p.faculty, []);
    byProf.get(p.faculty).push(p);
  }
  const names = [...byProf.keys()].sort((a, b) => lastName(a).localeCompare(lastName(b)) || a.localeCompare(b));
  $('#classCount').textContent = q ? `${names.length} professor${names.length === 1 ? '' : 's'} match` : `${names.length} professors · ${new Set(CLASS_PAIRS.map(p => p.course.id)).size} courses`;
  const frag = document.createDocumentFragment();
  for (const n of names) {
    const block = document.createElement('div'); block.className = 'profblock';
    const h = document.createElement('h3'); h.textContent = `Prof. ${n} `;
    const ai = document.createElement('span'); ai.className = 'ai'; ai.textContent = 'AI stand-in'; h.append(ai); block.append(h);
    for (const p of byProf.get(n)) {
      const c = p.course, row = document.createElement('div'); row.className = 'classrow';
      const info = document.createElement('div'), t = document.createElement('b'), m = document.createElement('span');
      t.textContent = c.title;
      const others = c.faculty.length > 1 ? `with ${c.faculty.filter(f => f !== n).map(lastName).join(', ')}` : '';
      m.textContent = [c.term !== 'Fall 2026' ? c.term : '', c.when, c.room ? c.room.replace(/^([A-Z]+)/, '$1 ') : '', c.mode, others].filter(Boolean).join(' · ');
      info.append(t, m);
      const btn = document.createElement('button'); btn.className = 'btn small primary'; btn.type = 'button'; btn.textContent = 'Go to class'; btn.onclick = () => goToClass(p);
      row.append(info, btn); block.append(row);
    }
    frag.append(block);
  }
  if (!names.length) { const e = document.createElement('p'); e.className = 'sub'; e.textContent = 'No matching professors or courses.'; frag.append(e); }
  el.append(frag);
}
function toggleClasses(force) {
  const el = $('#classes'), show = force ?? el.classList.contains('hidden');
  if (show) { renderClassList(); unlock(); }
  el.classList.toggle('hidden', !show); keys.clear();
  if (show) setTimeout(() => $('#classSearch').focus(), 0);
  paused = show || !$('#pause').classList.contains('hidden') || !$('#bigmap').classList.contains('hidden'); if (!paused) lock(); else quiet();
}
function goToClass(pair) {
  if (busyNow()) return;
  game?.exitCar(true);
  const R = ensureRoom(pair), cls = R.cls; if (!R) return;
  toggleClasses(false); if (profOpen) closeProf();
  if (run.active) endRun();
  P.biking = false; bike.visible = false; P.speed = 0; P.vy = 0;
  P.x = R.spawn[0]; P.z = R.spawn[1]; P.y = groundAt(P.x, P.z, 50); P.facing = Math.PI;
  cam.yaw = 0; cam.pitch = .22; cam.dist = 4.6;
  camera.position.set(P.x, P.y + 4, P.z + 5);
  toast(`${cls.title} · ${R.name}. Walk down to ${PROFS[R.prof].short} and press E to ask a question.`, 4200);
}
function leaveClass() {
  const R = roomAt(P.x, P.z); if (!R) return;
  if (profOpen) closeProf();
  const l = lmByName(R.style === 'austin' ? 'Austin Hall' : (R.pair.course.building && lmByName(R.pair.course.building) ? R.pair.course.building : 'Wasserstein Hall'));
  if (l) { const a = l.name === 'Austin Hall' ? approachPoint(l, l.x, l.z + 40) : l.name === 'Wasserstein Hall' ? approachPoint(l, l.x - 40, l.z) : approachPoint(l, l.x, l.z + 40); teleport(a.x, a.z); }
  else teleport(SPAWN.x, SPAWN.z);
  toast(`You left ${R.cls.title}.`, 1800);
}

/* ---------------- boot ---------------- */
buildMenu();
setSweater(settings.sweater);
loop();
startNet();
(async () => {
  try {
    const VER = new URL(import.meta.url).search; // ?v=<commit> on the deployed site, so data and code always match
    const [, data, courseData] = await Promise.all([loadCars('assets/car.glb' + VER), fetch('data/campus.json' + VER).then(r => r.json()), fetch('data/courses.json' + VER).then(r => r.json()).catch(() => ({ courses: [] }))]);
    setupClasses(courseData.courses || []);
    await new Promise(r => setTimeout(r, 30));
    buildWorld(data);
    LANDMARKS = BLURBS.filter(([, key]) => LM[key]).map(([name, key, info]) => {
      const [x, z, r] = LM[key], B = buildingsByName[key];
      return { name, key, info, x, z, r: Math.max(12, Math.min(60, r + 14)), ly: (B ? B.top : 4) + 4 };
    });
    lmTags = LANDMARKS.map(l => { const d = document.createElement('div'); d.className = 'tag lm'; d.textContent = l.name; d.style.display = 'none'; document.body.appendChild(d); return d; });
    setupDistricts();
    drawBase();
    buildProfessors(data.features || {});
    lmTags.push(...LANDMARKS.slice(lmTags.length).map(l => { const d = document.createElement('div'); d.className = 'tag lm'; d.textContent = l.name; d.style.display = 'none'; document.body.appendChild(d); return d; }));
    const gate = data.features?.johnston, st = LM['John Harvard Statue'];
    if (gate && st) {
      const dx = st[0] - gate[0], dz = st[1] - gate[1], L = Math.hypot(dx, dz);
      SPAWN = { x: gate[0] + dx / L * 8, z: gate[1] + dz / L * 8, facing: Math.atan2(dx, dz) };
    }
    for (let i = walkLines.length - 1; i >= 0; i--) { const l = walkLines[i]; let ok = true; for (let d = 0; d < l.len && ok; d += 4) { const [x, z] = alongLine(l, d); if (solidAt(x, z, .3) || (inWater(x, z) && !onBridge(x, z))) ok = false; } if (!ok) walkLines.splice(i, 1); }
    P.x = SPAWN.x; P.z = SPAWN.z;
    game = createGame({ scene, camera, P, cam, keys, player, gfx, store, data, offsetLine, solidAt, nearRoad, inWater, bGrid, tGrid, barGrid, oGrid, inPoly, bounds: BOUNDS, groundAt, blocked, teleport, walkLines, alongLine, endRun,
      offBike() { P.biking = false; bike.visible = false; }, inRoom: () => !!roomAt(P.x, P.z), running: () => run.active, lm: lmByName, approach: doorOf, nearTalk: () => !!nearestProf(), skipTime() { hour += 2; toast('Two hours later…', 1400); } });
    worldReady = true;
    $('#playFree').disabled = false; $('#playFree').textContent = 'Play';
    $('#playClass').disabled = false;
    buildMenu();
  } catch (err) {
    console.error(err);
    $('#playFree').textContent = 'Could not load the map';
  }
})();
window.__hs = { remotes, P, cam, run, teleport, startRun, renderer, blocked, begin, update, gfx, get game() { return game; }, get hour() { return hour; }, set hour(h) { hour = h; }, get LANDMARKS() { return LANDMARKS; } };
