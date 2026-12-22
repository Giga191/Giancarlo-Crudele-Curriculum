/* =========================================================================
   COMPOSITORE EDIFICI KENNEY (CC0)
   I kit Kenney sono modulari: pannelli-parete 1×1 (spessore 0.1, appoggiati
   sul bordo +x della propria cella), tessere-tetto 1×1, segmenti di torre
   impilabili. Qui assembliamo i 7 "quartieri" del CV su una griglia di celle
   e scaliamo tutto di K per portarlo alle unità mondo del gioco.
   Kit usati: Fantasy Town Kit 2.0 (public/models/town), Castle Kit (…/castle).
   ========================================================================= */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Kit, nightGlow, rng } from "./kit.js";
import { addWind, shared } from "./nature.js";

export const K = 3.2; // scala: 1 cella Kenney → K unità mondo (1 piano ≈ 3.2)

const BASE = import.meta.env.BASE_URL + "models/";

/* ---------- caricamento (una volta sola per modello, poi si clona) ---------- */
const MODELS = [
  // fantasy town (altri pezzi già copiati in public/models restano disponibili per il futuro)
  "town/wall", "town/wall-door", "town/wall-doorway-square-wide",
  "town/wall-window-glass", "town/wall-window-round", "town/wall-window-shutters",
  "town/wall-wood", "town/wall-wood-window-shutters",
  "town/wall-wood-door", "town/wall-wood-window-glass",
  "town/chimney",
  "town/stall-red", "town/stall-green", "town/stall-bench",
  "town/fountain-round", "town/lantern", "town/cart", "town/banner-red", "town/banner-green",
  "town/tree", "town/tree-high-round",
  // castle
  "castle/tower-square-base", "castle/tower-square-mid", "castle/tower-square-mid-door",
  "castle/tower-square-mid-windows", "castle/tower-square-mid-open",
  "castle/tower-square-top-roof-high-windows", "castle/tower-square-top-roof-rounded",
  "castle/tower-square-top-roof-high",
  "castle/wall", "castle/wall-doorway", "castle/gate",
  "castle/flag", "castle/flag-pennant", "castle/flag-banner-long"
];

const lib = new Map();

/* I modelli di un kit usano tutti la stessa tavolozza: un materiale per kit
   invece di uno per file. Le finestre delle torri e il vetro dei lampioni hanno
   una mappa emissiva (solo quella casella della tavolozza) e di notte brillano. */
const mats = {};
function paletteCanvas(src, paint) {
  const c = document.createElement("canvas");
  c.width = src.image.width; c.height = src.image.height;
  paint(c.getContext("2d"), src.image);
  const t = new THREE.CanvasTexture(c); // non src.clone(): condividerebbe l'immagine originale
  t.colorSpace = src.colorSpace; t.flipY = src.flipY;
  t.minFilter = src.minFilter; t.magFilter = src.magFilter;
  return t;
}
const cellGlow = (map, x, y) => paletteCanvas(map, ctx => {
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(x, y, 32, 128);
});
function kitMaterial(path, original) {
  const kit = path.split("/")[0];
  if (!mats[kit]) {
    const m = mats[kit] = original;
    m.roughness = 0.92;
    const glow = m.clone();
    glow.emissive.set("#ffab4a");
    glow.emissiveMap = kit === "castle" ? cellGlow(m.map, 32, 384) : cellGlow(m.map, 160, 256);
    mats[kit + "Glow"] = nightGlow(glow, kit === "castle" ? 1.6 : 3.2);
  }
  return mats[kit + (/lantern|windows/.test(path) && !/wall/.test(path) ? "Glow" : "")];
}
/* pareti d'intonaco: stessa tavolozza con la casella grigia ridipinta */
function plaster(color) {
  const key = "plaster" + color;
  if (!mats[key]) {
    mats[key] = mats.town.clone();
    mats[key].map = paletteCanvas(mats.town.map, (ctx, img) => {
      ctx.drawImage(img, 0, 0);
      ctx.fillStyle = color; ctx.fillRect(64, 256, 64, 128);
      const g = ctx.createLinearGradient(0, 256, 0, 384);
      g.addColorStop(0, "#ffffff22"); g.addColorStop(1, "#5a341833"); // più scuro verso terra
      ctx.fillStyle = g; ctx.fillRect(64, 256, 64, 128);
    });
  }
  return mats[key];
}

export function preloadModels(onProgress) {
  const loader = new GLTFLoader();
  let done = 0;
  return Promise.all(MODELS.map(path => new Promise((res, rej) => {
    loader.load(BASE + path + ".glb", g => {
      g.scene.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = true; o.receiveShadow = true;
        if (o.material.name === "colormap") o.material = kitMaterial(path, o.material);
      });
      lib.set(path, g.scene);
      onProgress?.(++done, MODELS.length);
      res();
    }, undefined, rej);
  })));
}

/* piazza un clone del modello dentro g (coordinate in celle Kenney) */
function P(g, path, x, z, rotY = 0, y = 0, scale = 1) {
  const src = lib.get(path);
  if (!src) throw new Error("modello non precaricato: " + path);
  const m = src.clone(true);
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  if (scale !== 1) m.scale.setScalar(scale);
  g.add(m);
  return m;
}
const range = n => [...Array(n).keys()];

/* =========================================================================
   ANELLO DI PARETI — un piano di un edificio w×d celle.
   Convenzione: il fronte (porta) è a +z. Ogni cella di bordo riceve il suo
   pannello ruotato verso l'esterno; le celle d'angolo ne ricevono due.
   fam = "wall" (intonaco) | "wall-wood" (legno)
   opts.door  = nome pezzo porta sul fronte (centrato), es. "wall-door"
   opts.win   = nome pezzo finestra usato sulle celle alterne (null = muro pieno)
   ========================================================================= */
function ring(g, w, d, y, fam, opts = {}) {
  const mat = opts.color && plaster(opts.color);
  const px = cx => cx - (w - 1) / 2, pz = cz => cz - (d - 1) / 2;
  const doorCx = Math.floor((w - 1) / 2);
  const sides = [
    { cells: range(d).map(cz => [w - 1, cz]), rot: 0,            dir: "e" },
    { cells: range(d).map(cz => [0,     cz]), rot: Math.PI,      dir: "w" },
    { cells: range(w).map(cx => [cx, d - 1]), rot: -Math.PI / 2, dir: "s" },
    { cells: range(w).map(cx => [cx, 0    ]), rot: Math.PI / 2,  dir: "n" }
  ];
  for (const s of sides) s.cells.forEach(([cx, cz], i) => {
    let name = fam;
    const corner = (cx === 0 || cx === w - 1) && (cz === 0 || cz === d - 1);
    if (s.dir === "s" && opts.door && cx === doorCx) name = opts.door;
    else if (!corner && opts.win && i % 2 === (s.dir === "s" ? 1 : 0)) name = opts.win;
    const m = P(g, "town/" + name, px(cx), pz(cz), s.rot, y);
    if (mat) m.traverse(o => { if (o.isMesh) o.material = mat; });
  });
}

/* =========================================================================
   TETTO A PADIGLIONE DI TEGOLE — quattro falde coperte da file di tegole
   sovrapposte (una sola InstancedMesh, ogni tegola con la sua sfumatura),
   travi sui displuvi e gronda in legno. roofH = colmo sopra le pareti.
   ========================================================================= */
const tileGeo = new THREE.BoxGeometry(1, 1, 1);
const tileMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
function shingleRoof(g, w, d, y, color, roofH = 0.55 + 0.42 * Math.min(w, d)) {
  const W = w + 0.56, D = d + 0.56, run = D / 2, ridge = W - D; // richiede w ≥ d
  const len = Math.hypot(run, roofH), ang = Math.atan2(roofH, run), rows = Math.round(len / 0.25);
  const r = rng(w * 100 + d * 10 + y), tiles = [];
  for (let side = 0; side < 4; side++) {
    const long = side % 2 === 0, full = long ? W : D, tip = long ? ridge : 0, half = long ? D / 2 : W / 2;
    for (let row = 0; row < rows; row++) {
      const t = (row + 0.4) / rows, width = full + (tip - full) * t, cols = Math.max(1, Math.round(width / 0.3) + row % 2);
      for (let c = 0; c < cols; c++)
        tiles.push({ side, x: (c + 0.5) / cols * width - width / 2, out: half - run * t, y: roofH * t + 0.05 + r() * 0.014, w: width / cols * 0.95, shade: 0.8 + r() * 0.36 });
    }
  }
  const im = new THREE.InstancedMesh(tileGeo, tileMat, tiles.length);
  const M = new THREE.Matrix4(), T = new THREE.Matrix4(), side = new THREE.Matrix4(), Q = new THREE.Quaternion(), col = new THREE.Color();
  Q.setFromEuler(new THREE.Euler(ang - 0.09, 0, 0));
  const pos = new THREE.Vector3(), sc = new THREE.Vector3();
  tiles.forEach((t, i) => {
    T.compose(pos.set(t.x, t.y, t.out), Q, sc.set(t.w, 0.05, len / rows * 1.32));
    im.setMatrixAt(i, M.multiplyMatrices(side.makeRotationY(t.side * Math.PI / 2), T));
    im.setColorAt(i, col.set(color).multiplyScalar(t.shade));
  });
  im.position.y = y; im.castShadow = im.receiveShadow = true; im.frustumCulled = false;
  g.add(im);

  // sottotetto pieno, displuvi, colmo e gronda
  const dark = new THREE.Color(color).multiplyScalar(0.5).getStyle(), kit = new Kit();
  const hip = new THREE.BufferGeometry(), A = [-W / 2, 0, D / 2], B = [W / 2, 0, D / 2], C = [W / 2, 0, -D / 2], E = [-W / 2, 0, -D / 2];
  const L = [-ridge / 2, roofH, 0], R = [ridge / 2, roofH, 0];
  hip.setAttribute("position", new THREE.Float32BufferAttribute([A, B, R, A, R, L, B, C, R, C, E, L, C, L, R, E, A, L, A, E, C, A, C, B].flat(), 3));
  hip.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(72).fill(0), 3));
  kit.add(hip, dark, 0, y, 0);
  const beam = (a, b, s) => { // trave tra due punti
    const v = new THREE.Vector3().subVectors(b, a), e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.clone().normalize()));
    const c = a.clone().addScaledVector(v, 0.5);
    kit.box(s, s, v.length(), c.x, c.y, c.z, dark, [e.x, e.y, e.z]);
  };
  for (const sx of [-1, 1]) for (const sz of [-1, 1])
    beam(new THREE.Vector3(sx * W / 2, y + 0.05, sz * D / 2), new THREE.Vector3(sx * ridge / 2, y + roofH + 0.06, 0), 0.1);
  kit.box(ridge + 0.16, 0.12, 0.16, 0, y + roofH + 0.06, 0, dark);
  for (const sz of [-1, 1]) kit.box(W, 0.1, 0.06, 0, y - 0.01, sz * D / 2, "#6b4329");
  for (const sx of [-1, 1]) kit.box(0.06, 0.1, D, sx * W / 2, y - 0.01, 0, "#6b4329");
  g.add(kit.build());
}

/* zoccolo di pietra, interni scuri dietro le finestre e qualche mattone a vista.
   door = [centro, larghezza] lasciata libera sul fronte; open = la porta è un
   varco aperto: l'interno arretra e si vede il pavimento */
function shell(k, w, d, floors, door, open, seed) {
  const r = rng(seed), stones = ["#8f9099", "#a2a2a8", "#7d7f8a", "#aeaba8"];
  const depth = open ? d - 1 : d - 0.24, zc = open ? -0.38 : 0;
  k.box(w - 0.24, floors - 0.04, depth, 0, floors / 2, zc, "#000", undefined, "window");
  if (open) k.box(w - 0.2, 0.04, d - 0.1, 0, 0.02, 0, "#7a5233");
  const course = (len, place, skip) => {
    for (let p = -len / 2; p < len / 2 - 0.05;) {
      const s = Math.min(0.2 + r() * 0.2, len / 2 - p), c = p + s / 2;
      if (!skip || Math.abs(c - door[0]) > door[1] / 2 + 0.06) place(c, s, 0.13 + r() * 0.08, stones[Math.floor(r() * 4)]);
      p += s;
    }
  };
  for (const s of [1, -1]) {
    course(w + 0.1, (c, l, h, col) => k.box(l * 0.95, h, 0.12, c, h / 2, s * (d / 2 + 0.02), col), s > 0);
    course(d + 0.1, (c, l, h, col) => k.box(0.12, h, l * 0.95, s * (w / 2 + 0.02), h / 2, c, col));
  }
  for (let i = 0; i < 16; i++) { // mattoni
    const s = r() < 0.5 ? 1 : -1, y = 0.3 + r() * 0.6, c = (Math.floor(r() * d) + (r() < 0.5 ? 0.22 : 0.78)) - d / 2;
    k.box(0.03, 0.06, 0.14, s * (w / 2 + 0.005), y, c, ["#b98a66", "#a97a58", "#c79b76"][i % 3]);
  }
}
/* basamento di una torre 1×1 */
function towerBase(k, h = 0.3) {
  k.box(1.14, h * 0.5, 1.14, 0, h * 0.25, 0, "#8b6a52");
  k.box(1.04, h, 1.04, 0, h / 2, 0, "#a57f61");
}

/* =========================================================================
   I 7 EDIFICI — ognuno restituisce in CELLE Kenney (game.js scala di K):
   { group, w, d, h, doorX, solids: [[x, z, r]], smoke/fire/forge: [[x, y, z]],
     boxes: [[x, z, semi-x, semi-z, rotY, altezza]] } — boxes per gli arredi allungati;
   con l'altezza ci si può saltare sopra, senza sono invalicabili
   ========================================================================= */
/* panchina Kenney, misurata dal GLB (celle): semi-lati e altezza del sedile */
const BENCH = [0.13, 0.47], BENCH_TOP = 0.23;

const BUILDERS = {

  /* 🏠 Casa del villaggio — Chi sono: cottage fiorito con orto e legnaia */
  about() {
    const g = new THREE.Group(), k = new Kit(), roof = "#c4553d";
    ring(g, 3, 3, 0, "wall",      { door: "wall-door", win: "wall-window-shutters", color: "#f0dcb4" });
    ring(g, 3, 3, 1, "wall-wood", { win: "wall-wood-window-glass" });
    shell(k, 3, 3, 2, [0, 0.6], false, 11);
    shingleRoof(g, 3, 3, 2, roof);
    k.dormer(0, 2.44, 1.28, "#e9d3a8", roof);
    P(g, "town/chimney", -1.2, -0.7, 0, 2.6, 1);
    P(g, "town/lantern", 1.05, 1.75, 0, 0, 0.9);
    P(g, "town/stall-bench", -1.05, 1.8, Math.PI / 2);
    k.flowerbox(0, 1.22, 1.57, 0.5).flowerbox(-1, 0.3, 1.62, 0.6).flowerbox(1, 0.3, 1.62, 0.6);
    k.box(0.7, 0.05, 0.35, 0, 0.03, 1.7, "#a2a2a8");                 // gradino
    k.woodpile(1.8, -0.5).ivy(1.53, 0.9, 1.7, "z", 3);
    // orto recintato sul fianco
    k.box(0.9, 0.06, 1.9, -2.15, 0.03, 0, "#6b4226");
    const r = rng(4);
    for (let i = 0; i < 15; i++) {
      const x = -2.42 + (i % 3) * 0.27, z = -0.75 + Math.floor(i / 3) * 0.37;
      k.ball(0.075 + r() * 0.03, x, 0.12, z, i % 3 === 1 ? "#7cc24e" : "#4f9a45");
      if (i % 3 === 2) k.ball(0.045, x, 0.2, z, "#e8503a");
    }
    for (const z of [-0.95, -0.48, 0, 0.48, 0.95]) k.box(0.05, 0.36, 0.05, -2.62, 0.18, z, "#8d5c35");
    for (const x of [-2.15, -1.7]) for (const z of [-0.95, 0.95]) k.box(0.05, 0.36, 0.05, x, 0.18, z, "#8d5c35");
    for (const y of [0.14, 0.28]) {
      k.box(0.03, 0.045, 1.9, -2.62, y, 0, "#a87345");
      for (const z of [-0.95, 0.95]) k.box(0.92, 0.045, 0.03, -2.16, y, z, "#a87345");
    }
    g.add(k.build());
    return { group: g, w: 3, d: 3, h: 3.9, smoke: [[-0.88, 3.65, -0.7]],
      solids: [[1.05, 1.75, 0.18], [1.8, -0.5, 0.36]],
      boxes: [[-1.05, 1.8, ...BENCH, Math.PI / 2, BENCH_TOP], [-2.15, 0, 0.5, 0.98, 0]] };
  },

  /* 🏰 Castello della Gilda — Esperienza: saracinesca, torce, stendardi, corte */
  experience() {
    const g = new THREE.Group(), k = new Kit();
    const w = 4, d = 4;
    const px = cx => cx - (w - 1) / 2, pz = cz => cz - (d - 1) / 2;
    // cinta muraria: blocchi pieni del castle kit sul perimetro
    for (const cx of range(w)) for (const cz of range(d)) {
      const border = cx === 0 || cx === w - 1 || cz === 0 || cz === d - 1;
      if (!border) continue;
      const front = cz === d - 1 && (cx === 1 || cx === 2);
      if (front) {
        // Portale d'ingresso centrato: wall-doorway è METÀ blocco (x ∈ [-0.5, 0],
        // misurato dal GLB) tagliato lungo l'asse del passaggio. Le due metà,
        // ruotate di ±90° e accoppiate dorso a dorso, formano l'arco completo
        // rivolto verso la piazza; la scala z×2 (larghezza mondo dopo la
        // rotazione) copre le 2 celle centrali della cinta.
        if (cx === 1) for (const rot of [Math.PI / 2, -Math.PI / 2]) {
          const m = lib.get("castle/wall-doorway").clone(true);
          m.position.set(0, 0, pz(cz));
          m.rotation.y = rot;
          m.scale.set(1, 1, 2);
          g.add(m);
        }
        continue; // la cella cx=2 è già coperta dal portale allargato
      }
      P(g, "castle/wall", px(cx), pz(cz));
    }
    // torri angolari, un gagliardetto su ognuna
    for (const [cx, cz] of [[0, 0], [w - 1, 0], [0, d - 1], [w - 1, d - 1]]) {
      P(g, "castle/tower-square-base", px(cx), pz(cz));
      P(g, "castle/tower-square-mid-windows", px(cx), pz(cz), 0, 1.01);
      const top = P(g, "castle/tower-square-top-roof-high", px(cx), pz(cz), 0, 2.02);
      P(g, "castle/flag-pennant", px(cx), pz(cz), 0, new THREE.Box3().setFromObject(top).max.y - 0.1, 0.7);
    }
    // mastio centrale
    const kY = s => 1.55 * s;
    P(g, "castle/tower-square-base", 0, -0.3, 0, 0, 1.55);
    P(g, "castle/tower-square-mid-windows", 0, -0.3, 0, kY(1.01), 1.55);
    const keepTop = P(g, "castle/tower-square-top-roof-high-windows", 0, -0.3, 0, kY(2.02), 1.55);
    // bandiera sulla cima MISURATA del tetto
    const peakY = new THREE.Box3().setFromObject(keepTop).max.y;
    P(g, "castle/flag", 0, -0.3, 0, peakY - 0.12, 1.3);

    k.box(3.1, 0.05, 3.1, 0, 0.03, 0, "#b59f86");                       // corte lastricata
    const gate = lib.get("castle/gate").clone(true);                    // portone nell'arco
    gate.position.set(0, 0, 1.45); gate.rotation.y = Math.PI / 2; gate.scale.set(1, 1.02, 1.5);
    g.add(gate);
    for (const s of [-1, 1]) {
      // stendardi rossi con bordo e losanga d'oro sulle torri del fronte
      k.box(0.5, 0.04, 0.05, s * 1.5, 1.88, 2.0, "#5b3a22");
      k.box(0.4, 0.78, 0.03, s * 1.5, 1.47, 2.0, "#b5262c");
      k.box(0.4, 0.05, 0.035, s * 1.5, 1.79, 2.0, "#e3b14c").box(0.4, 0.05, 0.035, s * 1.5, 1.12, 2.0, "#e3b14c");
      k.box(0.15, 0.15, 0.04, s * 1.5, 1.45, 2.0, "#e3b14c", [0, 0, Math.PI / 4]);
      // bracieri ai lati dell'ingresso
      k.cyl(0.05, 0.08, 0.5, 6, s * 0.86, 0.25, 2.4, "#4a4d57").cyl(0.17, 0.09, 0.15, 8, s * 0.86, 0.55, 2.4, "#3a3c45");
      k.cyl(0.14, 0.12, 0.05, 8, s * 0.86, 0.62, 2.4, "#000", undefined, "ember");
    }
    // campo d'addestramento: manichino, rastrelliera con lance, botti
    k.cyl(0.03, 0.03, 0.7, 6, 1.75, 0.35, 2.55, "#8d5c35").box(0.5, 0.05, 0.05, 1.75, 0.5, 2.55, "#8d5c35");
    k.cyl(0.13, 0.1, 0.32, 8, 1.75, 0.45, 2.55, "#d9b569").ball(0.1, 1.75, 0.74, 2.55, "#e4c57e");
    k.box(0.7, 0.05, 0.06, -1.6, 0.42, 2.3, "#7d5030");
    for (const x of [-1.93, -1.27]) k.box(0.05, 0.46, 0.05, x, 0.23, 2.3, "#7d5030");
    for (const x of [-1.8, -1.6, -1.4]) k.cyl(0.018, 0.018, 0.95, 5, x, 0.48, 2.36, "#a87345", [0.14, 0, 0]).cyl(0, 0.05, 0.16, 4, x, 1.02, 2.44, "#cfd3dc", [0.14, 0, 0]);
    k.barrel(2.25, 1.5, 1.2).barrel(2.3, 1.12, 1).crate(2.28, 0.72, 0.28, 0.3);
    g.add(k.build());
    return { group: g, w, d, h: 5.6, fire: [[-0.86, 0.66, 2.4], [0.86, 0.66, 2.4]],
      solids: [[-0.86, 2.4, 0.22], [0.86, 2.4, 0.22], [1.75, 2.55, 0.22], [-1.75, 2.35, 0.2], [-1.45, 2.35, 0.2], [2.25, 1.5, 0.22], [2.3, 1.12, 0.2], [2.28, 0.72, 0.22]] };
  },

  /* 📜 Torre del Sapere — Istruzione: libri giganti, leggio, edera */
  education() {
    const g = new THREE.Group(), k = new Kit();
    towerBase(k);
    P(g, "castle/tower-square-mid-door", 0, 0, -Math.PI / 2);  // porta verso la piazza (nel modello guarda +x)
    P(g, "castle/tower-square-mid-windows", 0, 0, 0, 1.01);
    P(g, "castle/tower-square-mid-windows", 0, 0, 0, 2.02);
    P(g, "castle/tower-square-top-roof-high-windows", 0, 0, 0, 3.03);
    P(g, "castle/flag-pennant", 0, 0, 0, 3.03 + 1.08);
    for (const y of [1.01, 2.02]) k.box(1.03, 0.09, 1.03, 0, y, 0, "#9c6b4d"); // marcapiani
    k.box(0.5, 0.06, 0.3, 0, 0.03, 0.68, "#c9b79c");
    // pile di libri
    const cols = ["#b5262c", "#2f5fa8", "#3f8a5a", "#d9a441", "#7a4a9a"], r = rng(8);
    for (const [bx, bz, n] of [[0.85, 0.5, 5], [1.1, 0.02, 3], [-0.95, -0.2, 4]]) for (let i = 0; i < n; i++) {
      const a = r() * 0.9 - 0.45, y = 0.05 + i * 0.1;
      k.box(0.34, 0.095, 0.26, bx, y, bz, cols[(i + n) % 5], [0, a, 0]);
      k.box(0.32, 0.065, 0.27, bx + 0.015, y, bz + 0.008, "#f6ecd2", [0, a, 0]);
    }
    // leggio con libro aperto
    k.cyl(0.03, 0.09, 0.42, 6, -0.8, 0.21, 0.72, "#7d5030").box(0.4, 0.03, 0.28, -0.8, 0.45, 0.72, "#8d5c35", [0.45, 0, 0]);
    for (const s of [-1, 1]) k.box(0.17, 0.03, 0.22, -0.8 + s * 0.088, 0.49, 0.735, "#fff6df", [0.45, 0, s * 0.12]);
    k.ivy(-0.49, 0, 1.9, "z", 5).ivy(0.1, -0.5, 2.3, "x", 6);
    g.add(k.build());
    return { group: g, w: 1.2, d: 1.2, h: 4.9, solids: [[0.85, 0.5, 0.24], [1.1, 0.02, 0.24], [-0.95, -0.2, 0.24], [-0.8, 0.72, 0.2]] };
  },

  /* 🔨 Fucina del fabbro — Competenze: forno acceso, incudine, armi */
  skills() {
    const g = new THREE.Group(), k = new Kit();
    ring(g, 3, 3, 0, "wall", { door: "wall-doorway-square-wide", win: "wall-window-round", color: "#cbb8a2" });
    shell(k, 3, 3, 1, [0, 1], true, 23);
    shingleRoof(g, 3, 3, 1, "#5b6478");
    // grande camino in pietra sulla falda destra
    const r = rng(31);
    for (let i = 0; i < 9; i++) k.box(0.56 - i * 0.012, 0.23, 0.56 - i * 0.012, 0.95, 1.15 + i * 0.22, -0.35, ["#8f9099", "#a2a2a8", "#7d7f8a"][i % 3], [0, (r() - 0.5) * 0.1, 0]);
    k.box(0.62, 0.1, 0.62, 0.95, 3.1, -0.35, "#6a6c77").box(0.36, 0.04, 0.36, 0.95, 3.15, -0.35, "#000", undefined, "ember");
    // forno a cupola accanto all'ingresso, con la bocca accesa
    k.cyl(0.36, 0.4, 0.4, 9, 1.05, 0.2, 1.95, "#8f9099").cyl(0.14, 0.36, 0.3, 9, 1.05, 0.55, 1.95, "#7d7f8a").cyl(0.09, 0.12, 0.35, 8, 1.05, 0.84, 1.95, "#6a6c77");
    k.box(0.28, 0.24, 0.05, 1.05, 0.24, 2.33, "#4a4d57").box(0.2, 0.17, 0.05, 1.05, 0.23, 2.35, "#000", undefined, "ember");
    // incudine sul ceppo, con la lama incandescente
    k.cyl(0.15, 0.17, 0.22, 9, -0.95, 0.11, 2.2, "#7d5030").box(0.12, 0.1, 0.12, -0.95, 0.27, 2.2, "#3a3c45").box(0.36, 0.09, 0.15, -0.95, 0.36, 2.2, "#4a4d57");
    k.cyl(0, 0.07, 0.18, 5, -1.21, 0.36, 2.2, "#4a4d57", [0, 0, Math.PI / 2]).box(0.3, 0.02, 0.04, -0.9, 0.415, 2.2, "#000", [0, 0.4, 0], "ember");
    // rastrelliera: scudi e spade
    for (const [x, c] of [[-1.05, "#b5262c"], [-0.72, "#2f5fa8"]]) k.cyl(0.13, 0.13, 0.04, 10, x, 0.62, 1.54, "#cfd3dc", [Math.PI / 2, 0, 0]).cyl(0.1, 0.1, 0.05, 10, x, 0.62, 1.545, c, [Math.PI / 2, 0, 0]).ball(0.03, x, 0.62, 1.58, "#e3b14c");
    k.barrel(-1.55, 1.85, 1.1);
    for (const [a, b] of [[0.2, 0.1], [-0.2, 0.15], [0.05, -0.2]]) k.box(0.035, 0.5, 0.015, -1.55 + a * 0.3, 0.52, 1.85 + b * 0.3, "#cfd3dc", [b, 0, a]).box(0.13, 0.03, 0.03, -1.55 + a * 0.05, 0.6, 1.85 + b * 0.2, "#e3b14c", [b, 0, a]);
    k.sign(0.72, 0.72, 1.5).box(0.04, 0.16, 0.03, 0.695, 0.7, 1.72, "#6e4426").box(0.04, 0.07, 0.15, 0.695, 0.78, 1.72, "#4a4d57");
    k.woodpile(-1.85, 0.4);
    P(g, "town/cart", 2.15, -0.1, 0.25);                     // carro degli attrezzi
    P(g, "town/stall-bench", 1.85, 1.15, 0);                 // banco da lavoro
    g.add(k.build());
    return { group: g, w: 3, d: 3, h: 3.4, smoke: [[0.95, 3.2, -0.35], [1.05, 1.05, 1.95]], forge: [[-0.9, 0.42, 2.2]],
      solids: [[1.05, 1.95, 0.46], [-0.95, 2.2, 0.24], [-1.55, 1.85, 0.2], [-1.85, 0.4, 0.36]],
      boxes: [[2.15, -0.1, 0.32, 0.67, 0.25], [1.85, 1.15, ...BENCH, 0, BENCH_TOP]] };
  },

  /* 🚩 Mercato dei Mercanti — Lingue: bancarelle colme, festoni, anfore */
  languages() {
    const g = new THREE.Group(), k = new Kit();
    ring(g, 3, 2, 0, "wall", { door: "wall-doorway-square-wide", win: "wall-window-glass", color: "#edbd8e" });
    shell(k, 3, 2, 1, [0, 1], true, 41);
    shingleRoof(g, 3, 2, 1, "#2f9c8c");
    // bancarelle colorate ai lati dell'ingresso (le lingue = merci da tutto il mondo)
    P(g, "town/stall-red", -1.6, 1.75, Math.PI);
    P(g, "town/stall-green", 1.6, 1.75, Math.PI);
    k.goods(-1.75, 0.46, 1.7, "#e8503a").goods(-1.45, 0.46, 1.7, "#f2a93b").goods(-1.6, 0.46, 1.95, "#8bc34a");
    k.goods(1.45, 0.46, 1.7, "#8e5bbf").goods(1.75, 0.46, 1.7, "#ffd84d").goods(1.6, 0.46, 1.95, "#e8503a");
    P(g, "town/banner-red", 0.72, 0.64, -Math.PI / 2, 0);     // stendardi sulla facciata
    P(g, "town/banner-green", -0.72, 0.64, -Math.PI / 2, 0);
    // festone di bandierine tra due pali davanti all'ingresso
    const cols = ["#e8503a", "#ffd84d", "#3f8ad0", "#4fa04d", "#fff6df"];
    for (const s of [-1, 1]) k.cyl(0.035, 0.045, 1.5, 6, s * 0.95, 0.75, 2.45, "#8d5c35").ball(0.07, s * 0.95, 1.53, 2.45, "#e3b14c");
    for (let i = 0; i < 9; i++) {
      const u = (i + 0.5) / 9, x = -0.95 + u * 1.9, y = 1.42 - Math.sin(u * Math.PI) * 0.2;
      k.box(0.23, 0.015, 0.015, x, y, 2.45, "#fff6df", [0, 0, (u - 0.5) * 0.65]);
      k.cyl(0.09, 0.09, 0.015, 3, x, y - 0.06, 2.45, cols[i % 5], [Math.PI / 2, 0, 0]);
    }
    // sacchi, casse e anfore
    k.sack(-2.35, 1.6).sack(-2.3, 1.88, "#c9a86f").crate(2.35, 1.75, 0.28, 0.3).crate(2.33, 1.72, 0.2, 0.8, 0.28);
    for (const [x, z, s] of [[2.0, 0.6, 1], [2.05, 0.25, 0.8]]) k.cyl(0.13 * s, 0.07 * s, 0.24 * s, 9, x, 0.12 * s, z, "#c26a42").cyl(0.06 * s, 0.13 * s, 0.1 * s, 9, x, 0.29 * s, z, "#d07a4e").cyl(0.085 * s, 0.06 * s, 0.05 * s, 9, x, 0.365 * s, z, "#c26a42");
    k.barrel(-1.85, 0.5, 1.1).barrel(-1.85, 0.12, 1);
    g.add(k.build());
    return { group: g, w: 3, d: 2, h: 2.8,
      boxes: [[-1.6, 1.75, 0.5, 0.5, 0], [1.6, 1.75, 0.5, 0.5, 0]],
      solids: [[-0.95, 2.45, 0.1], [0.95, 2.45, 0.1], [-2.33, 1.74, 0.24], [2.35, 1.75, 0.22], [2.02, 0.45, 0.28], [-1.85, 0.5, 0.2], [-1.85, 0.12, 0.2]] };
  },

  /* 🍺 Taverna — Hobby: abbaini, insegna col boccale, botti e tavolate */
  hobbies() {
    const g = new THREE.Group(), k = new Kit(), roof = "#b3703a";
    ring(g, 4, 3, 0, "wall",      { door: "wall-wood-door", win: "wall-window-glass", color: "#f3cf8d" });
    ring(g, 4, 3, 1, "wall-wood", { win: "wall-wood-window-shutters" });
    shell(k, 4, 3, 2, [-0.5, 0.6], false, 53);
    shingleRoof(g, 4, 3, 2, roof);
    k.dormer(-0.75, 2.44, 1.28, "#e8c890", roof).dormer(0.75, 2.44, 1.28, "#e8c890", roof);
    P(g, "castle/flag-pennant", 0, 0, 0, 3.85);              // gagliardetto in cima al tetto
    P(g, "town/chimney", 1.25, -0.8, 0, 2.55, 1.05);         // camino della cucina
    P(g, "town/banner-green", 1.0, 1.14, -Math.PI / 2, 1);
    P(g, "town/lantern", -1.25, 1.75, 0, 0, 0.9);
    k.flowerbox(-0.5, 1.22, 1.57, 0.5).flowerbox(1.5, 1.22, 1.57, 0.5);
    k.box(0.7, 0.05, 0.35, -0.5, 0.03, 1.7, "#a2a2a8");
    // insegna con boccale di birra
    k.sign(0.12, 0.82, 1.5).cyl(0.06, 0.06, 0.13, 8, 0.09, 0.8, 1.71, "#f2a93b").cyl(0.068, 0.068, 0.04, 8, 0.09, 0.88, 1.71, "#fffaf0").box(0.03, 0.09, 0.03, 0.09, 0.8, 1.8, "#f2a93b");
    // tavolata con boccali
    k.box(0.95, 0.05, 0.42, 1.35, 0.34, 2.25, "#a06c42");
    for (const s of [-1, 1]) k.box(0.06, 0.32, 0.34, 1.35 + s * 0.36, 0.16, 2.25, "#7d5030").box(0.95, 0.05, 0.16, 1.35, 0.2, 2.25 + s * 0.4, "#8d5c35").box(0.06, 0.2, 0.12, 1.05, 0.1, 2.25 + s * 0.4, "#7d5030").box(0.06, 0.2, 0.12, 1.65, 0.1, 2.25 + s * 0.4, "#7d5030");
    for (const [x, z] of [[1.1, 2.2], [1.4, 2.33], [1.62, 2.18]]) k.cyl(0.04, 0.04, 0.1, 8, x, 0.415, z, "#f2a93b").cyl(0.046, 0.046, 0.03, 8, x, 0.47, z, "#fffaf0");
    // catasta di botti sul fianco e banco della birra
    k.barrel(2.3, 0.75, 1.3).barrel(2.32, 0.32, 1.3).barrel(2.3, -0.1, 1.3).barrel(2.31, 0.53, 1.2, 0.44).barrel(2.31, 0.1, 1.2, 0.44);
    P(g, "town/stall-red", -2.6, 0.6, Math.PI / 2);
    k.barrel(-2.6, 0.55, 0.7, 0.46).ivy(-2.03, -0.8, 1.7, "z", 9);
    g.add(k.build());
    return { group: g, w: 4, d: 3, h: 4.6, doorX: -0.5, smoke: [[1.58, 3.65, -0.8]],
      solids: [[-1.25, 1.75, 0.18], [2.3, 0.75, 0.24], [2.32, 0.32, 0.24], [2.3, -0.1, 0.24]],
      boxes: [[1.35, 2.25, 0.48, 0.48, 0], [-2.6, 0.6, 0.5, 0.5, 0]] };
  },

  /* 🕊️ Torre del Messaggero — Contatti: loggia dei piccioni e cassetta postale */
  contact() {
    const g = new THREE.Group(), k = new Kit();
    towerBase(k);
    P(g, "castle/tower-square-mid-door", 0, 0, -Math.PI / 2);  // porta verso la piazza
    P(g, "castle/tower-square-mid-windows", 0, 0, 0, 1.01);
    P(g, "castle/tower-square-mid-open", 0, 0, 0, 2.02);       // loggia aperta: partono i piccioni!
    P(g, "castle/tower-square-top-roof-rounded", 0, 0, 0, 3.03);
    P(g, "castle/flag-banner-long", 0, 0.48, -Math.PI / 2, 1.0, 0.95); // lungo stendardo sul fronte
    for (const y of [1.01, 2.02]) k.box(1.03, 0.09, 1.03, 0, y, 0, "#9c6b4d");
    k.box(0.5, 0.06, 0.3, 0, 0.03, 0.68, "#c9b79c").ball(0.09, 0, 4.02, 0, "#e3b14c");
    // cassetta della posta con lettera
    k.box(0.07, 0.42, 0.07, 0.8, 0.21, 0.7, "#7d5030").box(0.24, 0.17, 0.32, 0.8, 0.48, 0.7, "#c8372d").cyl(0.12, 0.12, 0.32, 10, 0.8, 0.565, 0.7, "#c8372d", [Math.PI / 2, 0, 0]);
    k.box(0.14, 0.1, 0.03, 0.8, 0.5, 0.865, "#fff6df").box(0.02, 0.2, 0.04, 0.935, 0.62, 0.62, "#e3b14c");
    // casse di lettere e pergamene arrotolate
    k.crate(-0.9, 0.55, 0.32, 0.25).crate(-0.95, 0.12, 0.26, 0.9);
    for (const [x, z, a] of [[-0.95, 0.52, 0.3], [-0.85, 0.6, 1.1], [-0.88, 0.5, 2]]) k.cyl(0.03, 0.03, 0.26, 7, x, 0.36, z, "#f6ecd2", [Math.PI / 2, 0, a, "YXZ"]).cyl(0.034, 0.034, 0.04, 7, x, 0.36, z, "#b5262c", [Math.PI / 2, 0, a, "YXZ"]);
    k.ivy(0.49, -0.1, 1.6, "z", 12);
    g.add(k.build());
    return { group: g, w: 1.2, d: 1.2, h: 4.4, solids: [[0.8, 0.7, 0.18], [-0.9, 0.55, 0.24], [-0.95, 0.12, 0.2]] };
  }
};

/* costruisce l'edificio di un quartiere: gruppo già scalato di K, con i punti
   utili al gioco (ostacoli, camini, fiamme) in coordinate locali × K */
export function buildDistrict(id) {
  const b = BUILDERS[id]();
  b.group.scale.setScalar(K);
  const k = list => (list || []).map(p => p.map(v => v * K));
  return { group: b.group, w: b.w * K, d: b.d * K, h: b.h * K, doorX: (b.doorX || 0) * K,
           solids: k(b.solids), boxes: (b.boxes || []).map(([x, z, hw, hd, rot, top]) => ({ x: x * K, z: z * K, hw: hw * K, hd: hd * K, rot, top: top && top * K })),
           smoke: k(b.smoke), fire: k(b.fire), forge: k(b.forge) };
}

/* albero Kenney (variante alternata), con una tinta propria */
const TREE_TINTS = ["#fff0b8", "#f2ffb0", "#ffe39a", "#ffffd0"];
const treeMats = new Map();
export function buildTree(i = 0) {
  const src = lib.get(i % 2 ? "town/tree-high-round" : "town/tree");
  const t = src.clone(true), tint = TREE_TINTS[i % TREE_TINTS.length];
  if (!treeMats.has(tint)) { const m = mats.town.clone(); m.color.set(tint); treeMats.set(tint, m); }
  t.traverse(o => { if (o.isMesh) o.material = treeMats.get(tint); });
  t.scale.setScalar(K * (0.9 + (i % 3) * 0.15));
  t.rotation.y = i * 1.7; // rotazioni "casuali" ma deterministiche
  return t;
}

/* =========================================================================
   FORESTA — anelli concentrici di alberi ISTANZIATI attorno al villaggio,
   abbastanza fitti da chiudere l'orizzonte ("la fine del mondo").
   ~900 alberi ma pochissimi draw call: per ogni mesh dei 2 modelli albero
   si crea UNA InstancedMesh con le matrici di tutte le sue istanze.
   PRNG seminato (LCG): layout deterministico, stesso bosco a ogni visita.
   Ritorna { group, inner } — inner = tronchi delle prime 2 file, le uniche
   raggiungibili camminando (per i collider in game.js).
   ========================================================================= */
export function buildForest(rStart = 50, rEnd = 88, seed = 7) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);

  // 1) posizioni: anelli sfalsati, un albero ogni ~4.2 unità lungo l'anello
  const placements = [[], []]; // per i 2 tipi di albero
  const inner = [];
  let ringIdx = 0;
  for (let R = rStart; R <= rEnd; R += 4.3, ringIdx++) {
    const n = Math.round((2 * Math.PI * R) / 4.2);
    const a0 = rnd() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i + (rnd() - 0.5) * 0.6) * (2 * Math.PI / n);
      const rr = R + (rnd() - 0.5) * 2.6;
      const p = { x: Math.cos(a) * rr, z: Math.sin(a) * rr,
                  rot: rnd() * Math.PI * 2, s: K * (0.85 + rnd() * 0.55) };
      placements[rnd() < 0.45 ? 1 : 0].push(p);
      if (ringIdx < 2) inner.push([p.x, p.z]);
    }
  }

  // tinte leggermente diverse, con qualche chioma dorata qua e là
  const tints = ["#fff2bd", "#f0ffb4", "#e6f5c0", "#ffeaa8", "#dfeeb0", "#ffc878"].map(c => new THREE.Color(c));
  const wind = addWind(mats.town.clone(), 0.006);

  // 2) una InstancedMesh per ogni mesh dei modelli albero
  const group = new THREE.Group();
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion();
  const V = new THREE.Vector3(), SC = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  ["town/tree", "town/tree-high-round"].forEach((path, ti) => {
    const src = lib.get(path);
    src.updateMatrixWorld(true);
    const list = placements[ti];
    src.traverse(o => {
      if (!o.isMesh) return;
      const im = new THREE.InstancedMesh(o.geometry, wind, list.length);
      im.castShadow = true; im.receiveShadow = true;
      im.frustumCulled = false; // il bounding della singola geometria non copre il bosco intero
      list.forEach((p, i) => {
        Q.setFromAxisAngle(UP, p.rot);
        M.compose(V.set(p.x, 0, p.z), Q, SC.setScalar(p.s)).multiply(o.matrixWorld);
        im.setMatrixAt(i, M);
        im.setColorAt(i, tints[(i * 7 + ti) % 23 === 0 ? 5 : (i * 13) % 5]);
      });
      im.instanceMatrix.needsUpdate = true;
      group.add(im);
    });
  });
  return { group, inner };
}

/* acqua con riflessi che scorrono */
function waterMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: "#2f9fc4", roughness: 0.25 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = "varying vec3 vW;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.0)).xyz;");
    sh.fragmentShader = "varying vec3 vW; uniform float uTime;\n" + sh.fragmentShader.replace("#include <color_fragment>", `
      vec2 p = vW.xz * 1.5; float t = uTime * 0.9;
      for (int i = 1; i < 4; i++) { float f = float(i); p += vec2(sin(p.y * 1.4 + t * 0.8 + f), cos(p.x * 1.3 - t * 0.7 + f * 1.7)) * 0.55; }
      float c = pow(0.5 + 0.5 * sin(p.x * 1.6 + p.y * 1.3), 5.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.93, 1.0), c * 0.75);`);
  };
  return m;
}

/* arredo della piazza centrale: fontana + lampioni + panchine
   Ritorna anche le posizioni MONDO di lampioni e panchine (collisioni; i
   lampioni servono pure alle luci notturne) */
export function buildPlaza() {
  const g = new THREE.Group();
  P(g, "town/fountain-round", 0, 0, 0, 0, 1.15).traverse(o => { if (o.isMesh && o.material.name === "Water") o.material = waterMaterial(); });
  // fontana: colonna centrale con catino, da cui scendono gli zampilli
  g.add(new Kit()
    .cyl(0.16, 0.24, 0.16, 8, 0, 0.24, 0, "#a9adbd")
    .cyl(0.1, 0.14, 0.5, 8, 0, 0.5, 0, "#c3c7d6")
    .cyl(0.42, 0.14, 0.16, 12, 0, 0.8, 0, "#b3b8c9")
    .cyl(0.45, 0.42, 0.05, 12, 0, 0.9, 0, "#d3d7e4")
    .cyl(0.38, 0.38, 0.02, 12, 0, 0.925, 0, "#8fd8f0")
    .cyl(0.05, 0.09, 0.26, 8, 0, 1.03, 0, "#c3c7d6")
    .ball(0.09, 0, 1.2, 0, "#e3b14c").build());
  const R = 4.2, lanterns = [];
  for (const a of [0.6, 2.2, 4.0, 5.6]) {
    P(g, "town/lantern", Math.cos(a) * R, Math.sin(a) * R, -a);
    lanterns.push([Math.cos(a) * R * K, Math.sin(a) * R * K]);
  }
  // panchine rivolte alla fontana, nei varchi tra le strade radiali
  const B = 7 / K, benches = [];
  for (const a of [2.35, 4.15, 5.95]) {
    P(g, "town/stall-bench", Math.cos(a) * B, Math.sin(a) * B, -a);
    benches.push({ x: Math.cos(a) * 7, z: Math.sin(a) * 7, hw: BENCH[0] * K, hd: BENCH[1] * K, rot: -a, top: BENCH_TOP * K });
  }
  g.scale.setScalar(K);
  return { group: g, lanterns, benches };
}
