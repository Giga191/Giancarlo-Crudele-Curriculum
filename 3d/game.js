/* =========================================================================
   CITTÀ MEDIEVALE 3D  —  motore
   Three.js da npm (bundle Vite). Cavaliere KayKit che esplora la città dei
   7 quartieri del CV (edifici Kenney assemblati in buildings.js); le porte
   aprono lo "stendardo" con la sezione del curriculum. Camera isometrica,
   giorno/notte, audio Web Audio, contatore visite, pagina "Salta al CV".
   ========================================================================= */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import "../js/content.js"; // definisce window.CONTENT (fonte unica dei testi CV)
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { preloadModels, buildDistrict, buildTree, buildPlaza, buildForest } from "./buildings.js";
import { buildGround, buildPaving, buildVegetation, shared } from "./nature.js";
import { createEffects } from "./effects.js";
import { Kit, nightMats } from "./kit.js";

const CONTENT = window.CONTENT;
let LANG = localStorage.getItem("lang") || "it";
const L = v => (v == null ? "" : typeof v === "string" ? v : (v[LANG] ?? v.it ?? ""));
const $ = s => document.querySelector(s);

/* -------------------------------------------------------------------------
   AUDIO — effetti Web Audio senza file (portato dal sito iso). Off di default.
   ------------------------------------------------------------------------- */
const Sound = {
  on: localStorage.getItem("sound") === "on",
  ctx: null,
  ensure() { if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)(); },
  blip(freq = 520, dur = 0.12, type = "sine", gain = 0.06) {
    if (!this.on) return;
    try {
      this.ensure();
      if (this.ctx.state === "suspended") this.ctx.resume();
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.value = freq;
      o.connect(g); g.connect(this.ctx.destination);
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o.stop(t + dur);
    } catch { /* audio non disponibile: silenzio */ }
  },
  open()  { this.blip(660, 0.14, "triangle", 0.07); setTimeout(() => this.blip(880, 0.12, "triangle", 0.05), 80); },
  click() { this.blip(440, 0.09, "sine", 0.05); },
  /* fusa del gatto: tre brevi vibrati bassi */
  purr()  { this.blip(170, 0.1, "sawtooth", 0.04); setTimeout(() => this.blip(140, 0.1, "sawtooth", 0.04), 100); setTimeout(() => this.blip(170, 0.14, "sawtooth", 0.04), 200); },
  /* splash in 3 strati: tonfo d'impatto (sinusoide che affonda) + corpo dello
     splash (rumore col filtro che si apre "sciaff" e si richiude) + goccioline
     che ricadono ("plin" sparsi nel mezzo secondo successivo) */
  splash() {
    if (!this.on) return;
    try {
      this.ensure();
      if (this.ctx.state === "suspended") this.ctx.resume();
      const t0 = this.ctx.currentTime, out = this.ctx.destination;

      // 1) tonfo: il "gluck" grave del corpo che buca l'acqua
      const o = this.ctx.createOscillator(), og = this.ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(260, t0);
      o.frequency.exponentialRampToValueAtTime(70, t0 + 0.18);
      og.gain.setValueAtTime(0.25, t0);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      o.connect(og); og.connect(out);
      o.start(t0); o.stop(t0 + 0.25);

      // 2) corpo: rumore in dissolvenza, bandpass che sale e ridiscende
      const dur = 0.7, n = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 1.6);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const f = this.ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 0.8;
      f.frequency.setValueAtTime(500, t0);
      f.frequency.exponentialRampToValueAtTime(2600, t0 + 0.08);
      f.frequency.exponentialRampToValueAtTime(700, t0 + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(out);
      src.start(t0);

      // 3) goccioline: 5 "plin" acuti a tempi e altezze casuali
      for (let i = 0; i < 5; i++) {
        const dt = 0.15 + Math.random() * 0.4, fr = 900 + Math.random() * 900;
        const po = this.ctx.createOscillator(), pg = this.ctx.createGain();
        po.type = "sine";
        po.frequency.setValueAtTime(fr, t0 + dt);
        po.frequency.exponentialRampToValueAtTime(fr * 0.6, t0 + dt + 0.06);
        pg.gain.setValueAtTime(0, t0 + dt);
        pg.gain.linearRampToValueAtTime(0.045, t0 + dt + 0.01);
        pg.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.09);
        po.connect(pg); pg.connect(out);
        po.start(t0 + dt); po.stop(t0 + dt + 0.12);
      }
    } catch { /* audio non disponibile */ }
  },
  /* passo: tonfo di rumore filtrato passa-basso; in acqua diventa uno sciacquettio */
  step(inWater = false) {
    if (!this.on) return;
    try {
      this.ensure();
      if (this.ctx.state === "suspended") this.ctx.resume();
      const dur = inWater ? 0.1 : 0.055;
      const n = Math.floor(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = inWater ? "bandpass" : "lowpass";
      f.frequency.value = inWater ? 1300 : 300 + Math.random() * 140; // ogni passo un po' diverso
      const g = this.ctx.createGain(); g.gain.value = inWater ? 0.12 : 0.08;
      src.connect(f); f.connect(g); g.connect(this.ctx.destination);
      src.start();
    } catch { /* audio non disponibile */ }
  },
  /* urti: tonfo sordo (muri, legno), rintocco (lampioni), fruscio (alberi) */
  thud(k = 1) { this.blip(95, 0.16, "triangle", 0.16 * k); this.blip(58, 0.2, "sine", 0.18 * k); },
  clang()  { this.thud(0.5); for (const [f, g] of [[1180, 0.035], [1790, 0.022], [2630, 0.012]]) this.blip(f, 0.7, "sine", g); },
  rustle() { this.thud(0.5); for (let i = 0; i < 4; i++) setTimeout(() => this.step(true), i * 70); },
  toggle() { this.on = !this.on; localStorage.setItem("sound", this.on ? "on" : "off"); return this.on; }
};

/* =========================================================================
   1) SCENA, LUCI, RENDERER
   ========================================================================= */
const app = $("#app");
const scene = new THREE.Scene();
scene.background = new THREE.Color("#a9d6f5");
scene.fog = new THREE.Fog("#a9d6f5", 95, 200); // tarata sulla distanza della camera iso

/* camera ISOMETRICA: proiezione ortografica (niente prospettiva) + angolo fisso dall'alto */
let VIEW_HALF = 19; // metà altezza dell'inquadratura in unità mondo (= livello di zoom)
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 400);
function updateFrustum() {
  const a = innerWidth / innerHeight;
  camera.left = -VIEW_HALF * a; camera.right = VIEW_HALF * a;
  camera.top = VIEW_HALF; camera.bottom = -VIEW_HALF;
  camera.updateProjectionMatrix();
}
updateFrustum();

/* dispositivi touch: meno vegetazione e niente post-elaborazione */
const LITE = matchMedia("(pointer: coarse)").matches;
const CALM = matchMedia("(prefers-reduced-motion: reduce)").matches; // niente scossoni di camera

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

const hemi = new THREE.HemisphereLight("#dcecff", "#8a8f55", 1.7);
scene.add(hemi);
const sun = new THREE.DirectionalLight("#ffe9c2", 3);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(LITE ? 2048 : 4096);
sun.shadow.normalBias = 0.09; // senza, ogni superficie si copre di righe (auto-ombreggiatura)
sun.shadow.bias = -0.0004;
sun.shadow.radius = 2.2;
scene.add(sun, sun.target);

/* le ombre inquadrano solo la zona visibile e seguono il giocatore: molto più
   nitide. Il passo è agganciato ai texel, così i bordi non tremano */
const SUN_DIR = new THREE.Vector3(30, 46, 14).normalize();
let shadowExt = 0;
const sunRight = new THREE.Vector3(), sunUp = new THREE.Vector3();
sunRight.crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
sunUp.crossVectors(SUN_DIR, sunRight);
function updateSun(p) {
  const ext = Math.ceil((VIEW_HALF * Math.max(innerWidth / innerHeight, 1.75) + 12) / 6) * 6;
  if (ext !== shadowExt) {
    shadowExt = ext;
    const c = sun.shadow.camera;
    c.left = c.bottom = -ext; c.right = c.top = ext; c.near = 1; c.far = 260;
    c.updateProjectionMatrix();
  }
  const texel = 2 * ext / sun.shadow.mapSize.x;
  const u = p.dot(sunRight), v = p.dot(sunUp);
  sun.target.position.copy(p)
    .addScaledVector(sunRight, Math.round(u / texel) * texel - u)
    .addScaledVector(sunUp, Math.round(v / texel) * texel - v);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 120);
}

/* post-elaborazione (solo desktop): occlusione ambientale per dare peso ai
   volumi e bagliore notturno. Se la scheda grafica non regge, si spegne da sola */
let composer = null, bloom = null;
if (!LITE && !/[?&]q=low/.test(location.search)) {
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const ao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  // three r160 scrive questo define con un refuso: senza, l'AO assume la prospettiva
  ao.gtaoMaterial.defines.PERSPECTIVE_CAMERA = 0;
  // e calcola la direzione di vista come se la camera fosse un punto: con
  // l'ortografica è costante, altrimenti i bordi dello schermo si anneriscono
  ao.gtaoMaterial.fragmentShader = ao.gtaoMaterial.fragmentShader
    .replace("normalize(-viewPos.xyz)", "vec3(0.0, 0.0, 1.0)");
  ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 2, scale: 1.25, samples: 12 });
  ao.updatePdMaterial({ radius: 6, samples: 12 });
  composer.addPass(ao);
  bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.6, 0.85);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
}
const fx = createEffects(scene);

/* fotogrammi troppo lenti per un paio di secondi → si scala la qualità */
let slowT = 0, lastFrame = 0, warmup = 3;
function watchPerformance(now) {
  const dt = (now - lastFrame) / 1000; lastFrame = now;
  if (dt > 0.25 || document.hidden || /[?&]q=high/.test(location.search)) return; // scheda in secondo piano o pausa
  if (warmup > 0) { warmup -= dt; return; }
  slowT = Math.max(0, slowT + (dt > 1 / 38 ? dt : -dt * 2));
  if (slowT < 2) return;
  slowT = 0; warmup = 2;
  if (composer) { composer.dispose(); composer = null; }
  else if (renderer.getPixelRatio() > 1) renderer.setPixelRatio(1);
}

/* =========================================================================
   2) CITTÀ  —  i 7 quartieri del CV
   Disposti a VENTAGLIO REGOLARE attorno alla piazza (settori di ~51°),
   in ordine di lettura del CV: girando in senso orario si incontra
   chi sono → esperienza → istruzione → competenze → lingue → hobby → contatti.
   k=0 è la direzione "in fondo" alla vista iniziale (lì troneggia il castello);
   il raggio è adattato alla stazza dell'edificio.
   ========================================================================= */
const SECTOR = (Math.PI * 2) / 7;
const polar = (k, R) => {
  const a = -Math.PI * 0.25 - k * SECTOR; // -45°: il lato opposto alla camera iniziale
  return [R * Math.sin(a), R * Math.cos(a)];
};
const DISTRICTS = [
  { id:"about",      pos: polar(-1, 30) },
  { id:"experience", pos: polar( 0, 35) },
  { id:"education",  pos: polar( 1, 30) },
  { id:"skills",     pos: polar( 2, 31) },
  { id:"languages",  pos: polar( 3, 31) },
  { id:"hobbies",    pos: polar( 4, 33) },
  { id:"contact",    pos: polar( 5, 29) }
];

/* alberi generati dagli stessi settori: uno in ogni varco tra due quartieri
   (anello interno) + una fila di sfondo dietro gli edifici (anello esterno) */
const TREES = [];
for (let k = 0; k < 7; k++) {
  TREES.push(polar(k - 0.5, 30 + (k % 2) * 4));
  TREES.push(polar(k + (k % 3 - 1) * 0.14, 45 + (k % 3) * 3));
}

const doors = [];   // { sectionId, pos:Vector3, label:HTMLElement, labelWorld:Vector3 }
const BODY_R = 0.35; // ingombro del cavaliere attorno agli ostacoli
/* fontana, misurata dal GLB: vasca fino a `inner`, bordo in pietra fino a `outer` */
const POOL = { inner: 2.58, outer: 3.68, top: 1.03 };
const colliders = []; // { x, z, hw, hd, rot } oppure { x, z, r }
const labelsRoot = $("#labels");

/* sezioni già visitate (persistite) + etichetta con spunta */
const visited = new Set(JSON.parse(localStorage.getItem("visited3d") || "[]"));
function labelHtml(id) {
  const sec = CONTENT.sections[id];
  return `<span class="ico">${sec.icon}</span>${L(sec.title)}` +
         (visited.has(id) ? `<span class="done">✓</span>` : "");
}
function updateVisitHud() {
  const el = $("#visit-counter");
  el.textContent = `${visited.size}/${DISTRICTS.length}`;
  el.title = L(CONTENT.ui.visited);
}

/* punti animati della città, in coordinate mondo */
const smokers = [], fires = [], forges = [], shakers = [];
let fountain = false;

/* arredo rettangolare: collisione = forma vera + ingombro del cavaliere */
function addBox({ x, z, hw, hd, rot, top }) {
  colliders.push({ x, z, hw: hw + BODY_R, hd: hd + BODY_R, rot, top, kind: "prop" });
}

/* costruisce la città con i modelli Kenney (chiamata dopo il preload dei GLB) */
function buildCity() {
  const paths = [], solids = [];
  DISTRICTS.forEach(b => {
    const { group, w, d, h, doorX, solids: props, boxes, smoke, fire, forge } = buildDistrict(b.id);
    group.position.set(b.pos[0], 0, b.pos[1]);
    // ruota la facciata (locale +z) verso la piazza (origine)
    const rot = Math.atan2(-b.pos[0], -b.pos[1]);
    group.rotation.y = rot;
    scene.add(group);
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const world = (x, y, z) => new THREE.Vector3(b.pos[0] + x * cos + z * sin, y, b.pos[1] - x * sin + z * cos);

    // collisione OBB: rettangolo esatto dell'edificio, orientato come lui
    colliders.push({ x: b.pos[0], z: b.pos[1], hw: w / 2 + 0.4, hd: d / 2 + 0.4, rot, kind: "wall" });
    // arredi davanti e attorno all'edificio: cerchi (+0.3 = ingombro del cavaliere)
    props.forEach(([x, z, r]) => {
      const p = world(x, 0, z);
      colliders.push({ x: p.x, z: p.z, r: r + 0.3, kind: "prop" });
      solids.push([p.x, p.z, r]);
    });
    boxes.forEach(b => { const p = world(b.x, 0, b.z); addBox({ ...b, x: p.x, z: p.z, rot: rot + b.rot }); });
    smoke.forEach(p => smokers.push(world(...p)));
    fire.forEach(p => fires.push(world(...p)));
    forge.forEach(p => forges.push(world(...p)));

    // posizione mondo della porta (davanti alla facciata)
    const doorWorld = world(doorX, 1, d / 2 + 1.6);

    // sentiero dalla piazza alla porta
    const end = world(doorX, 0, d / 2 + 0.5), k = 15.6 / Math.hypot(end.x, end.z);
    paths.push({ ax: end.x * k, az: end.z * k, bx: end.x, bz: end.z });

    // etichetta fluttuante
    const lab = document.createElement("div");
    lab.className = "blabel";
    lab.innerHTML = labelHtml(b.id);
    labelsRoot.appendChild(lab);

    doors.push({
      sectionId: b.id, pos: doorWorld, label: lab,
      labelWorld: new THREE.Vector3(b.pos[0], h + 1.6, b.pos[1])
    });
  });

  // alberi Kenney (collisione a cerchio sul tronco)
  TREES.forEach((p, i) => {
    const t = buildTree(i);
    t.position.set(p[0], 0, p[1]);
    scene.add(t);
    colliders.push({ x: p[0], z: p[1], r: 1.1, kind: "tree", obj: t });
    solids.push([p[0], p[1], 0.7]);
  });

  // foresta fitta attorno al villaggio (chiude l'orizzonte); collider solo
  // sulle prime 2 file: oltre non ci si arriva (confine mondo r=54)
  const forest = buildForest();
  scene.add(forest.group);
  forest.inner.forEach(([x, z]) => colliders.push({ x, z, r: 1.1, kind: "tree" }));

  // terreno, selciato, erba, fiori, cespugli e sassi
  scene.add(buildGround(paths), buildPaving(paths));
  const onPath = (x, z, m) => paths.some(p => {
    const bx = p.bx - p.ax, bz = p.bz - p.az, t = Math.max(0, Math.min(1, ((x - p.ax) * bx + (z - p.az) * bz) / (bx * bx + bz * bz)));
    return Math.hypot(x - p.ax - bx * t, z - p.az - bz * t) < 1.5 + m;
  });
  const isFree = (x, z, m) => Math.hypot(x, z) > 16.4 + m && !onPath(x, z, m) &&
    !solids.some(([sx, sz, r]) => Math.hypot(x - sx, z - sz) < r + m * 0.6) &&
    !colliders.some(c => c.hw && Math.abs((x - c.x) * Math.cos(c.rot) - (z - c.z) * Math.sin(c.rot)) < c.hw + m &&
                                 Math.abs((x - c.x) * Math.sin(c.rot) + (z - c.z) * Math.cos(c.rot)) < c.hd + m);
  scene.add(buildVegetation(isFree, LITE));
  surfaceAt = (x, z) => Math.hypot(x, z) < 16 ? "stone" : onPath(x, z, 0) ? "stone" : "grass";
  buildToys();

  // fontana + lampioni + panchine in piazza
  const plazaProps = buildPlaza();
  scene.add(plazaProps.group);
  colliders.push({ x: 0, z: 0, fountain: true, top: POOL.top, kind: "wall" }); // bordo: solido da fuori E da dentro, si scavalca saltando
  fountain = true;
  colliders.push({ x: 0, z: 0, r: 1.1, kind: "wall" });                 // zampillo centrale: solido anche dentro l'acqua
  plazaProps.benches.forEach(addBox);
  plazaProps.lanterns.forEach(([x, z]) => {
    // le mesh dei lampioni sono figlie del gruppo piazza: si cerca la più vicina
    const obj = plazaProps.group.children.find(o => Math.hypot(o.position.x * plazaProps.group.scale.x - x, o.position.z * plazaProps.group.scale.x - z) < 0.1);
    const col = { x, z, r: 0.6, kind: "lamp", obj };
    colliders.push(col);
    // luce calda del lampione (spenta di giorno, accesa in notturna)
    const lamp = new THREE.PointLight("#ffb45e", 0, 22, 1.6);
    lamp.position.set(x, 4.6, z);
    scene.add(lamp);
    lampLights.push(lamp);
    col.light = lamp;
  });
}

/* =========================================================================
   2a) IMPATTI  —  urti, oggetti che rotolano, effetti d'ambiente
   ========================================================================= */
let surfaceAt = () => "grass";
const DUST = { stone: "#fff4dc", grass: "#dfe8b4" };

/* zucche e palla da calciare: cerchi con velocità, attrito e rimbalzo */
const toys = [];
function buildToys() {
  const pumpkin = () => {
    const k = new Kit();
    for (let i = 0; i < 6; i++) k.ball(0.3, Math.cos(i * 1.047) * 0.2, 0, Math.sin(i * 1.047) * 0.2, i % 2 ? "#f08a2c" : "#e2761f");
    return k.cyl(0.04, 0.07, 0.24, 5, 0, 0.36, 0, "#5f7d33", [0.2, 0, 0.15]).build();
  };
  const ball = () => {
    const k = new Kit().ball(0.42, 0, 0, 0, "#f4ead6");
    for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) k.ball(0.17, x * 0.29, y * 0.29, z * 0.29, "#c8372d");
    return k.build();
  };
  [[9.6, 3], [-9, 6.5], [3.5, -10.5], [-12, -3], [11, -8], [-4, 12]].forEach(([x, z], i) => {
    const m = i ? pumpkin() : ball(), r = i ? 0.44 : 0.42;
    m.position.set(x, r, z);
    scene.add(m);
    toys.push({ m, r, vx: 0, vz: 0, y: 0, vy: 0, home: [x, z] });
  });
}
const rollAxis = new THREE.Vector3(), rollQ = new THREE.Quaternion();
function updateToys(dt) {
  for (const t of toys) {
    const p = t.m.position;
    // calcio del cavaliere
    const dx = p.x - player.position.x, dz = p.z - player.position.z, dist = Math.hypot(dx, dz) || 0.01, min = t.r + 0.5;
    if (dist < min && player.position.y < 0.9) {
      const nx = dx / dist, nz = dz / dist;
      p.x = player.position.x + nx * min; p.z = player.position.z + nz * min;
      const push = Math.max(0, (vel.x - t.vx) * nx + (vel.z - t.vz) * nz);
      if (push > 1) {
        t.vx += nx * push * 1.45; t.vz += nz * push * 1.45; t.vy = Math.min(4.5, push * 0.42);
        fx.dust(p.x, 0, p.z, 0.4, DUST[surfaceAt(p.x, p.z)]); Sound.thud(0.5);
      }
    }
    for (const o of toys) if (o !== t) { // urti fra di loro
      const ox = o.m.position.x - p.x, oz = o.m.position.z - p.z, d = Math.hypot(ox, oz) || 0.01;
      if (d < t.r + o.r) {
        const nx = ox / d, nz = oz / d, rel = (t.vx - o.vx) * nx + (t.vz - o.vz) * nz;
        p.x -= nx * (t.r + o.r - d); p.z -= nz * (t.r + o.r - d);
        if (rel > 0) { t.vx -= nx * rel; t.vz -= nz * rel; o.vx += nx * rel; o.vz += nz * rel; }
      }
    }
    const px = p.x, pz = p.z;
    p.x += t.vx * dt; p.z += t.vz * dt;
    const wx = p.x, wz = p.z;
    const hit = resolveCollision(p);
    if (hit) { // rimbalzo lungo la normale
      const nx = p.x - wx, nz = p.z - wz, n = Math.hypot(nx, nz) || 1, into = (t.vx * nx + t.vz * nz) / n;
      if (into < 0) {
        t.vx -= 1.6 * into * nx / n; t.vz -= 1.6 * into * nz / n;
        if (into < -2.5) { shakeObject(hit, -nx / n, -nz / n, 0.5); fx.dust(p.x, 0.3, p.z, 0.3); Sound.thud(0.4); }
      }
    }
    t.vy -= 18 * dt; t.y += t.vy * dt;
    if (t.y < 0) { t.y = 0; t.vy = t.vy < -1.5 ? -t.vy * 0.45 : 0; }
    p.y = t.r + t.y;
    const f = Math.exp(-dt * (t.y > 0 ? 0.2 : 1.1));
    t.vx *= f; t.vz *= f;
    const mx = p.x - px, mz = p.z - pz, len = Math.hypot(mx, mz);
    if (len > 1e-4) t.m.quaternion.premultiply(rollQ.setFromAxisAngle(rollAxis.set(mz / len, 0, -mx / len), len / t.r));
  }
}

/* alberi e lampioni colpiti oscillano e si smorzano come molle */
function shakeObject(c, dx, dz, k) {
  if (c.light) c.flicker = 0.7;
  if (!c.obj) return;
  let s = shakers.find(q => q.c === c);
  if (!s) shakers.push(s = { c, ry: c.obj.rotation.y });
  Object.assign(s, { t: 0, dx, dz, k: k * (c.kind === "tree" ? 0.13 : 0.09) });
}
const leanAxis = new THREE.Vector3(), leanQ = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
function updateShakers(dt) {
  for (let i = shakers.length - 1; i >= 0; i--) {
    const s = shakers[i]; s.t += dt;
    const a = s.t > 1.8 ? 0 : s.k * Math.exp(-s.t * 2.8) * Math.sin(s.t * 15);
    s.c.obj.quaternion.setFromAxisAngle(leanAxis.set(s.dz, 0, -s.dx), a).multiply(leanQ.setFromAxisAngle(UP, s.ry));
    if (s.t > 1.8) shakers.splice(i, 1);
  }
}

let trauma = 0, squash = 0, squashV = 0, bumpCool = 0, lastHit = null, hitGap = 0, hitArmed = false;
const recoil = new THREE.Vector2();
/* il cavaliere sbatte di corsa contro qualcosa: dx,dz = direzione della corsa */
function bump(c, dx, dz) {
  const x = player.position.x + dx * 0.6, z = player.position.z + dz * 0.6;
  bumpCool = 0.5;
  recoil.set(-dx, -dz).multiplyScalar(4.5);
  squashV -= 2.6;
  trauma = Math.max(trauma, 0.32);
  shakeObject(c, dx, dz, 1);
  if (c.kind === "tree") { fx.leaves(c.x, 5, c.z, 20); Sound.rustle(); }
  else if (c.kind === "lamp") { fx.sparks(c.x, 4.6, c.z, 12); Sound.clang(); }
  else { fx.dust(x, 0.9, z, 0.5); fx.sparks(x, 1.1, z, c.kind === "wall" ? 5 : 0, "#ffe7b0"); Sound.thud(); }
}

/* emissioni continue: camini, bracieri, fucina, zampilli, lucciole */
let emitT = 0, tick = 0;
function updateAmbient(dt) {
  emitT += dt;
  while (emitT > 0.05) {
    emitT -= 0.05; tick++;
    if (tick % 5 === 0) for (const p of smokers) fx.smoke(p.x, p.y, p.z);
    for (const p of fires) fx.flame(p.x, p.y, p.z);
    if (tick % 34 < 2) for (const p of forges) fx.sparks(p.x, p.y, p.z, 5);
    if (fountain) for (let i = 0; i < 6; i++) {
      const a = i / 6 * Math.PI * 2 + 0.3, c = Math.cos(a), s = Math.sin(a);
      fx.jet(c * 1.4, 3, s * 1.4, c * 1.5, 1.1, s * 1.5);
    }
    if (fountain && tick % 5 === 0) { const a = Math.floor(Math.random() * 6) / 6 * Math.PI * 2 + 0.3; fx.ripple(Math.cos(a) * 2.45, Math.sin(a) * 2.45, WATER_Y, 0.55, 0.8); }
    if (nightT > 0.6 && tick % 2 === 0) {
      const a = Math.random() * 6.28, r = 6 + Math.random() * 24;
      const x = player.position.x + Math.cos(a) * r, z = player.position.z + Math.sin(a) * r;
      if (surfaceAt(x, z) === "grass") fx.firefly(x, 0.6 + Math.random() * 2, z);
    }
  }
  updateDoves(dt);
}

/* colombe che volteggiano attorno alla Torre del Messaggero */
const doves = [];
function buildDoves() {
  const home = DISTRICTS.find(d => d.id === "contact").pos;
  const wing = s => { const k = new Kit().box(0.5, 0.05, 0.28, s * 0.27, 0, 0, "#ffffff"); return k.build(); };
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group(), l = wing(-1), r = wing(1);
    g.add(new Kit().box(0.18, 0.18, 0.5, 0, 0, 0, "#ffffff").ball(0.12, 0, 0.1, 0.3, "#ffffff").box(0.05, 0.04, 0.1, 0, 0.09, 0.43, "#f2a93b").box(0.2, 0.03, 0.22, 0, 0.02, -0.33, "#e8ecf2").build(), l, r);
    scene.add(g);
    doves.push({ g, l, r, home, R: 3.4 + i * 0.7, h: 9.5 + (i * 1.7) % 4, w: (0.55 + i * 0.05) * (i % 2 ? 1 : -1), ph: i * 1.3 });
  }
}
function updateDoves() {
  const t = clock.elapsedTime;
  for (const d of doves) {
    const a = t * d.w + d.ph, flap = Math.sin(t * 11 + d.ph) * (Math.sin(t * 0.7 + d.ph) > -0.3 ? 0.75 : 0.1);
    d.g.position.set(d.home[0] + Math.cos(a) * d.R, d.h + Math.sin(t * 0.9 + d.ph) * 0.8, d.home[1] + Math.sin(a) * d.R);
    d.g.rotation.set(0, -a + (d.w > 0 ? 0 : Math.PI), 0);
    d.l.rotation.z = -flap; d.r.rotation.z = flap;
  }
}

/* =========================================================================
   2b) GIORNO / NOTTE  —  interpolazione cielo, nebbia, luci + lampioni
   ========================================================================= */
const lampLights = [];
let night = false, nightT = 0; // 0 = giorno, 1 = notte
const SKY_DAY = new THREE.Color("#a9d6f5"), SKY_NIGHT = new THREE.Color("#0d1830");
const SUN_DAY = new THREE.Color("#ffe9c2"), SUN_NIGHT = new THREE.Color("#8fabff");
const HEMI_DAY = new THREE.Color("#dcecff"), HEMI_NIGHT = new THREE.Color("#7f96e0");
const tmpColor = new THREE.Color();

function applyDayNight(dt) {
  const target = night ? 1 : 0;
  nightT += Math.sign(target - nightT) * Math.min(Math.abs(target - nightT), dt * 0.8);
  tmpColor.copy(SKY_DAY).lerp(SKY_NIGHT, nightT);
  scene.background.copy(tmpColor);
  scene.fog.color.copy(tmpColor);
  hemi.intensity = 1.7 - 1.05 * nightT;
  hemi.color.copy(HEMI_DAY).lerp(HEMI_NIGHT, nightT);
  sun.intensity = 3 - 2.1 * nightT;
  sun.color.copy(SUN_DAY).lerp(SUN_NIGHT, nightT);
  for (const l of lampLights) l.intensity = 75 * nightT;
  for (const c of colliders) if (c.flicker > 0) { c.flicker -= dt; if (Math.random() < 0.5) c.light.intensity *= 0.15; } // lampione urtato
  for (const m of nightMats) m.mat.emissiveIntensity = m.day + (m.night - m.day) * nightT;
  if (bloom) { bloom.strength = 0.12 + 0.5 * nightT; bloom.threshold = 1 - 0.25 * nightT; }
}

/* =========================================================================
   3) AVATAR  —  Cavaliere KayKit (CC0), riggato e animato (Idle / Running_A)
   ========================================================================= */
const player = new THREE.Group();
player.position.set(0, 0, 6);
scene.add(player);
const body = new THREE.Group(); // si schiaccia e si allunga negli impatti
player.add(body);

let mixer = null, actIdle = null, actMove = null, actJump = null;
function loadAvatar() {
  return new Promise((res, rej) => new GLTFLoader().load(
    import.meta.env.BASE_URL + "models/character/knight.glb",
    g => {
      const m = g.scene;
      // frustumCulled=false: le mesh skinnate escono dal bounding box originale animando
      m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
      const box = new THREE.Box3().setFromObject(m);
      m.scale.setScalar(2.5 / (box.max.y - box.min.y)); // alto ~2.5 unità mondo
      body.add(m);
      mixer = new THREE.AnimationMixer(m);
      const clip = n => g.animations.find(c => c.name === n);
      actIdle = mixer.clipAction(clip("Idle"));
      actMove = mixer.clipAction(clip("Running_A") || clip("Walking_A"));
      const jumpClip = g.animations.find(c => /jump_full_short/i.test(c.name)) ||
                       g.animations.find(c => /jump/i.test(c.name));
      if (jumpClip) {
        actJump = mixer.clipAction(jumpClip);
        actJump.setLoop(THREE.LoopOnce, 1);
        actJump.clampWhenFinished = true;
        if (import.meta.env.DEV) console.log("clip salto:", jumpClip.name);
      }
      actIdle.play();
      res();
    }, undefined, rej));
}

/* ---- salto: piccola fisica verticale (gravità + velocità iniziale) ---- */
const JUMP_V = 9.5, GRAVITY = 26;   // apice ≈ 1.7 unità, in aria ≈ 0.73 s
let vy = 0, grounded = true;
/* true solo dentro la vasca e sotto il pelo dell'acqua (calcolato in update) */
let inWater = false;
let jumping = false; // in volo per un salto (e non perché si è scesi da un bordo)
function tryJump() {
  if (!grounded || bannerOpen || entering) return;
  grounded = false; jumping = true; vy = JUMP_V;
  squashV = 2.2;
  if (inWater) fx.drops(player.position.x, WATER_Y, player.position.z, 10, 0.6);
  else fx.dust(player.position.x, player.position.y, player.position.z, 0.45, DUST[surfaceAt(player.position.x, player.position.z)]);
  Sound.blip(500, 0.16, "triangle", 0.05);
  if (mixer && actJump) {
    (wasMoving ? actMove : actIdle).fadeOut(0.08);
    actJump.reset().fadeIn(0.08).play();
  }
}

/* =========================================================================
   3b) EASTER EGG — gatto nero + tuffo nella fontana
   ========================================================================= */

/* Gatto nero low-poly costruito con primitive (in tono col villaggio Kenney).
   Il TORSO ha il perno sull'anca posteriore: inclinandolo, il gatto si SIEDE.
   Le zampe hanno il perno all'anca (geometria traslata) e trottano in diagonale;
   la TESTA è un gruppo mobile (si guarda intorno, si gode le coccole). */
let cat = null, nearCat = false;
const CAT_SPEED = 2.4;
function buildCat() {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: "#161616", roughness: 0.9 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: "#37e06e", emissive: "#37e06e", emissiveIntensity: 0.8 });
  const mesh = (geo, mat = fur) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; };

  const torso = new THREE.Group(); torso.position.set(0, 0.30, -0.33); g.add(torso);
  const body = mesh(new THREE.BoxGeometry(0.5, 0.42, 0.95)); body.position.set(0, 0.15, 0.33); torso.add(body);

  const head = new THREE.Group(); head.position.set(0, 0.44, 0.85); torso.add(head);
  head.add(mesh(new THREE.BoxGeometry(0.4, 0.38, 0.38)));
  const eyes = [];
  for (const s of [-1, 1]) {
    const ear = mesh(new THREE.ConeGeometry(0.09, 0.18, 4)); ear.position.set(s * 0.13, 0.25, -0.02); head.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 6), eyeMat);
    eye.position.set(s * 0.1, 0.02, 0.20); head.add(eye); eyes.push(eye); // occhi verdi (luminosi in notturna)
  }

  const legGeo = new THREE.BoxGeometry(0.1, 0.3, 0.1); legGeo.translate(0, -0.15, 0); // perno all'anca
  const legs = [];
  for (const s of [-1, 1]) for (const fz of [-1, 1]) {
    const leg = mesh(legGeo);
    leg.position.set(s * 0.16, 0, fz * 0.33 + 0.33);
    legs.push({ m: leg, front: fz > 0, phase: s * fz > 0 ? 0 : Math.PI }); // trotto: diagonali in fase
    torso.add(leg);
  }

  const tailG = new THREE.Group(); tailG.position.set(0, 0.32, -0.15);
  const tail = mesh(new THREE.BoxGeometry(0.07, 0.07, 0.5));
  tail.position.z = -0.25; tailG.add(tail); torso.add(tailG);

  g.position.set(10, 0, 14);
  return { group: g, torso, head, eyes, legs, tail: tailG,
           target: null, idle: 0, pet: 0, stall: 0, sitT: 0, blinkT: 2 };
}

function newCatTarget() {
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 34;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (Math.hypot(x, z) > 6) return new THREE.Vector3(x, 0, z); // mai in fontana: i gatti odiano l'acqua
  }
  return new THREE.Vector3(12, 0, 12);
}

const wrapAngle = d => { while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };

function updateCat(dt) {
  const g = cat.group, t = clock.elapsedTime;
  let moving = false;

  if (cat.pet > 0) { // coccole: si siede girato verso il giocatore
    cat.pet -= dt;
    const ry = Math.atan2(player.position.x - g.position.x, player.position.z - g.position.z);
    g.rotation.y += wrapAngle(ry - g.rotation.y) * Math.min(1, dt * 8);
  } else if (cat.idle > 0) { // pausa: si siede e si guarda intorno
    cat.idle -= dt;
  } else { // a spasso verso la meta
    if (!cat.target) { cat.target = newCatTarget(); cat.stall = 0; }
    const d = new THREE.Vector3().subVectors(cat.target, g.position); d.y = 0;
    const dist = d.length();
    if (dist < 0.7) { cat.target = null; cat.idle = 1.5 + Math.random() * 3; }
    else {
      d.normalize();
      const step = Math.min(CAT_SPEED * dt, dist);
      const next = g.position.clone().addScaledVector(d, step);
      next.y = 0;
      resolveCollision(next);            // il gatto rispetta gli ostacoli (fontana compresa)
      const moved = next.distanceTo(g.position);
      g.position.copy(next);
      cat.stall = moved < step * 0.4 ? cat.stall + dt : 0; // incastrato contro un muro?
      if (cat.stall > 1.2) { cat.target = null; cat.stall = 0; }
      g.rotation.y += wrapAngle(Math.atan2(d.x, d.z) - g.rotation.y) * Math.min(1, dt * 6);
      moving = true;
    }
  }

  /* ---- posa e animazione ---- */
  cat.sitT += ((moving ? 0 : 1) - cat.sitT) * Math.min(1, dt * 5); // 0 = in piedi, 1 = seduto
  const sit = cat.sitT;
  cat.torso.rotation.x = -0.55 * sit; // busto su: posa seduta
  for (const l of cat.legs) {
    const trot = moving ? Math.sin(t * 11 + l.phase) * 0.55 : 0;   // trotto: diagonali insieme
    l.m.rotation.x = trot * (1 - sit) + (l.front ? 0.55 : 1.15) * sit; // davanti dritte, dietro ripiegate
  }
  g.position.y = moving ? Math.abs(Math.sin(t * 9)) * 0.05 * (1 - sit) : 0; // passetti

  // testa: compensa la seduta; durante le coccole ciondola, da fermo si guarda intorno
  let hx = 0.3 * sit, hy = 0, hz = 0;
  if (cat.pet > 0) { hx += 0.12; hz = Math.sin(t * 7) * 0.16; }
  else if (!moving) hy = Math.sin(t * 0.6) * 0.45 + Math.sin(t * 1.7) * 0.12;
  cat.head.rotation.x += (hx - cat.head.rotation.x) * Math.min(1, dt * 5);
  cat.head.rotation.y += (hy - cat.head.rotation.y) * Math.min(1, dt * 5);
  cat.head.rotation.z += (hz - cat.head.rotation.z) * Math.min(1, dt * 6);

  // coda: felice alle coccole, pigra da seduto, ondeggia nel trotto; a terra da seduto
  cat.tail.rotation.y = cat.pet > 0 ? Math.sin(t * 14) * 0.7
                      : !moving     ? Math.sin(t * 2.1) * 0.5
                      :               Math.sin(t * 6) * 0.3;
  cat.tail.rotation.x = -0.5 * sit;

  // sbatte le palpebre ogni 2.5–6 s
  cat.blinkT -= dt;
  if (cat.blinkT <= 0) cat.blinkT = 2.5 + Math.random() * 3.5;
  const eyeY = cat.blinkT < 0.12 ? 0.15 : 1;
  for (const e of cat.eyes) e.scale.y = eyeY;
}

function petCat() {
  if (!cat || bannerOpen || entering || cat.pet > 0) return;
  if (cat.group.position.distanceTo(player.position) > 3.4) return;
  cat.pet = 2.4;
  cat.target = null;
  Sound.purr();
  // cuoricini che salgono sopra il gatto (overlay DOM)
  const v = cat.group.position.clone(); v.y += 1.3; v.project(camera);
  const hx = (v.x * 0.5 + 0.5) * innerWidth, hy = (-v.y * 0.5 + 0.5) * innerHeight;
  for (let i = 0; i < 3; i++) setTimeout(() => {
    const h = document.createElement("div");
    h.className = "heart"; h.textContent = "❤️";
    h.style.left = (hx + (Math.random() - 0.5) * 44) + "px";
    h.style.top = hy + "px";
    document.body.appendChild(h);
    setTimeout(() => h.remove(), 1200);
  }, i * 220);
}

/* Tuffo nella fontana: colonna d'acqua, gocce e cerchi che si allargano */
const WATER_Y = 0.53; // superficie dell'acqua, misurata dal GLB
function doSplash(x, z, k = 1) {
  Sound.splash();
  fx.drops(x, WATER_Y, z, Math.round(60 * k), 0.5 + 0.5 * k);
  for (let i = 0; i < 3; i++) setTimeout(() => fx.ripple(x, z, WATER_Y + 0.02, 1.1 + i * 0.35, 1), i * 140);
  trauma = Math.max(trauma, 0.5 * k);
}

/* =========================================================================
   4) INPUT  (tastiera, mouse-drag, joystick)
   ========================================================================= */
const keys = {};
addEventListener("keydown", e => {
  keys[e.code] = true;
  if (e.code === "KeyE") { if (nearCat) petCat(); else tryEnter(); }
  if (e.code === "Space") { e.preventDefault(); tryJump(); } // preventDefault: niente "click" sui pulsanti HUD a fuoco
  if (e.code === "Escape") closeBanner();
});
addEventListener("keyup", e => { keys[e.code] = false; });

let cameraYaw = Math.PI * 0.75;              // vista diagonale classica da iso
const ISO_PITCH = Math.atan(1 / Math.SQRT2); // ≈ 35.26°, l'angolo isometrico "vero"
const CAM_DIST = 60; // lontana per non tagliare la scena: con l'ortografica la scala non cambia

// rotazione visuale con trascinamento
let dragging = false, lastX = 0;
renderer.domElement.addEventListener("pointerdown", e => { dragging = true; lastX = e.clientX; });
addEventListener("pointermove", e => {
  if (!dragging || touchCount >= 2) return; // con due dita si fa lo zoom, non la rotazione
  cameraYaw -= (e.clientX - lastX) * 0.005; lastX = e.clientX;
});
addEventListener("pointerup", () => dragging = false);

// zoom con la rotella (cambia l'ampiezza dell'inquadratura ortografica)
addEventListener("wheel", e => {
  if (bannerOpen) return; // la rotella sullo stendardo scorre il testo, non zooma la città
  VIEW_HALF = Math.max(10, Math.min(32, VIEW_HALF + Math.sign(e.deltaY) * 1.5));
  updateFrustum();
}, { passive: true });

// zoom a pizzico su mobile (due dita)
let pinchD = 0, touchCount = 0;
const touchDist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
addEventListener("touchstart", e => {
  touchCount = e.touches.length;
  if (touchCount === 2) pinchD = touchDist(e.touches);
}, { passive: true });
addEventListener("touchmove", e => {
  if (bannerOpen) return;
  if (e.touches.length === 2 && pinchD) {
    const d = touchDist(e.touches);
    VIEW_HALF = Math.max(10, Math.min(32, VIEW_HALF * pinchD / d));
    pinchD = d;
    updateFrustum();
  }
}, { passive: true });
addEventListener("touchend", e => {
  touchCount = e.touches.length;
  if (touchCount < 2) pinchD = 0;
}, { passive: true });

// joystick mobile
const joyInput = new THREE.Vector2(0, 0);
const isTouch = matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;
if (isTouch) document.body.classList.add("touch");
(function setupJoystick() {
  const base = $("#joystick"), knob = $("#joystick-knob");
  let active = false, cx = 0, cy = 0, R = 46;
  const start = e => { active = true; const r = base.getBoundingClientRect(); cx = r.left + r.width/2; cy = r.top + r.height/2; move(e); };
  const move = e => {
    if (!active) return;
    const t = e.touches ? e.touches[0] : e;
    let dx = t.clientX - cx, dy = t.clientY - cy;
    const len = Math.hypot(dx, dy) || 1;
    if (len > R) { dx = dx / len * R; dy = dy / len * R; }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    joyInput.set(dx / R, dy / R);
  };
  const end = () => { active = false; joyInput.set(0, 0); knob.style.transform = "translate(-50%,-50%)"; };
  base.addEventListener("touchstart", start, { passive: true });
  base.addEventListener("touchmove", move, { passive: true });
  base.addEventListener("touchend", end);
  base.addEventListener("pointerdown", start);
  addEventListener("pointermove", e => active && move(e));
  addEventListener("pointerup", end);
})();
$("#enter-btn-mobile").addEventListener("click", () => { if (nearCat) petCat(); else tryEnter(); });
$("#jump-btn-mobile").addEventListener("pointerdown", e => { e.stopPropagation(); tryJump(); }); // pointerdown: reattivo e non avvia il drag-camera

/* =========================================================================
   5) AGGIORNAMENTO  (movimento, collisioni, camera, etichette, porte)
   ========================================================================= */
const clock = new THREE.Clock();
const SPEED = 8;
if (import.meta.env.DEV) window.__dbg = { player, camera, scene, colliders, resolveCollision, tryJump, doSplash, petCat, toys, fx, renderer, get trauma() { return trauma; }, get composer() { return !!composer; }, Sound, setYaw: v => { cameraYaw = v; }, get grounded() { return grounded; }, floorAt, get inWater() { return inWater; }, get cat() { return cat; }, get particles() { return fx.soft.items.length + fx.glow.items.length; } }; // ispezione in sviluppo
let facing = 0;
let nearDoor = null;
const ENTER = { it: "Entra", en: "Enter" };
const prompt = $("#prompt"), promptText = $("#prompt-text"), enterBtnM = $("#enter-btn-mobile");
const tmp = new THREE.Vector3();

/* Collisioni precise: cerchi (alberi, fontana, lampioni) e OBB
   (rettangoli ORIENTATI: gli edifici sono ruotati verso la piazza).
   feetY = quota dei piedi: gli ostacoli con un'altezza (`top`: bordo della
   fontana, panchine) non respingono chi ci è sopra. */
function resolveCollision(pos, feetY = 0) {
  let hit = null; // ostacolo toccato (l'ultimo), per gli effetti d'impatto
  for (const c of colliders) {
    if (c.top && feetY >= c.top - STEP) continue;
    if (c.fountain) { // anello: respinge verso il lato più vicino, fuori o dentro la vasca
      const d = Math.hypot(pos.x, pos.z) || 0.01, out = POOL.outer + BODY_R, inn = POOL.inner - BODY_R;
      if (d < out && d > inn) {
        const f = (d > (out + inn) / 2 ? out : inn) / d;
        pos.x *= f; pos.z *= f;
        hit = c;
      }
      continue;
    }
    if (c.r) { // cerchio: spingi fuori radialmente
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const dist = Math.hypot(dx, dz);
      if (dist < c.r) {
        const f = c.r / (dist || 1);
        pos.x = c.x + dx * f; pos.z = c.z + dz * f;
        hit = c;
      }
    } else { // OBB: porta il punto nel sistema locale dell'edificio, push-out, ritorna in mondo
      const cos = Math.cos(c.rot || 0), sin = Math.sin(c.rot || 0);
      const dx = pos.x - c.x, dz = pos.z - c.z;
      let lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      if (Math.abs(lx) < c.hw && Math.abs(lz) < c.hd) {
        const px = c.hw - Math.abs(lx), pz = c.hd - Math.abs(lz);
        if (px < pz) lx = Math.sign(lx || 1) * c.hw;
        else         lz = Math.sign(lz || 1) * c.hd;
        pos.x = c.x + lx * cos + lz * sin;
        pos.z = c.z - lx * sin + lz * cos;
        hit = c;
      }
    }
  }
  // confine del mondo: cerchio dentro la foresta (si cammina tra le prime file)
  const rr = Math.hypot(pos.x, pos.z);
  if (rr > 54) { pos.x *= 54 / rr; pos.z *= 54 / rr; }
  return hit;
}

/* quota del piano d'appoggio sotto un punto, per chi ha i piedi a feetY */
const STEP = 0.05, LEDGE = 0.1; // tolleranza in altezza e sporgenza dal bordo
function floorAt(x, z, feetY) {
  let y = 0;
  for (const c of colliders) {
    if (!c.top || c.top <= y || feetY < c.top - STEP) continue;
    if (c.fountain) {
      const d = Math.hypot(x, z);
      if (d > POOL.inner - LEDGE && d < POOL.outer + LEDGE) y = c.top;
    } else {
      const cos = Math.cos(c.rot), sin = Math.sin(c.rot), dx = x - c.x, dz = z - c.z, m = BODY_R - LEDGE;
      if (Math.abs(dx * cos - dz * sin) < c.hw - m && Math.abs(dx * sin + dz * cos) < c.hd - m) y = c.top;
    }
  }
  return y;
}

/* collisioni del cavaliere: in volo la spinta è graduale, così chi scende da un
   bordo scivola accanto invece di fare uno scatto. Supera sempre la velocità di
   corsa, quindi non si passa attraverso */
function resolvePlayer(pos, dt) {
  const wx = pos.x, wz = pos.z, hit = resolveCollision(pos, player.position.y);
  if (hit && !grounded) {
    const dx = pos.x - wx, dz = pos.z - wz, d = Math.hypot(dx, dz), max = SPEED * 1.3 * dt;
    if (d > max) { pos.x = wx + dx / d * max; pos.z = wz + dz / d * max; }
  }
  return hit;
}

const vel = { x: 0, z: 0 }; // velocità reale del cavaliere (x, z)
let wasMoving = false, stepT = 0;
function update(dt) {
  // direzione di movimento relativa alla camera
  const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd); fwd.y = 0; fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

  let ix = 0, iz = 0;
  if (!bannerOpen && !entering) { // fermo mentre leggi lo stendardo o stai entrando
    if (keys.KeyW || keys.ArrowUp) iz += 1;
    if (keys.KeyS || keys.ArrowDown) iz -= 1;
    if (keys.KeyD || keys.ArrowRight) ix += 1;
    if (keys.KeyA || keys.ArrowLeft) ix -= 1;
    if (joyInput.lengthSq() > 0.02) { ix += joyInput.x; iz += -joyInput.y; }
  }

  const move = new THREE.Vector3()
    .addScaledVector(fwd, iz).addScaledVector(right, ix);
  const moving = move.lengthSq() > 0.001;

  const ox = player.position.x, oz = player.position.z;
  bumpCool -= dt; hitGap += dt;
  if (moving) {
    move.normalize().multiplyScalar(SPEED * (inWater ? 0.55 : 1) * dt); // l'acqua rallenta
    const next = player.position.clone().add(move);
    const wantX = next.x, wantZ = next.z, step = move.length() || 1;
    const hit = resolvePlayer(next, dt);
    if (hit) {
      // urto frontale = la spinta dell'ostacolo si oppone alla corsa; di striscio si scivola
      const back = -((next.x - wantX) * move.x + (next.z - wantZ) * move.z) / (step * step);
      // un solo colpo per contatto; resta "carico" finché la spinta non è piena,
      // perché ad alti fps il primo fotogramma sfiora appena l'ostacolo
      if (hit !== lastHit || hitGap > 0.35) hitArmed = true;
      if (hitArmed && grounded && back > 0.55 && bumpCool <= 0) { hitArmed = false; bump(hit, move.x / step, move.z / step); }
      lastHit = hit; hitGap = 0;
    }
    player.position.copy(next);
    facing = Math.atan2(move.x, move.z);
  } else if (!grounded) resolvePlayer(player.position, dt);

  if (recoil.lengthSq() > 0.01) { // rinculo dopo un urto
    player.position.x += recoil.x * dt; player.position.z += recoil.y * dt;
    resolvePlayer(player.position, dt);
    recoil.multiplyScalar(Math.exp(-dt * 14));
  }
  vel.x = (player.position.x - ox) / (dt || 1); vel.z = (player.position.z - oz) / (dt || 1);

  // passi: suono a cadenza regolare camminando a terra (in acqua: sciacquettio + gocce)
  if (moving && grounded) {
    stepT -= dt;
    if (stepT <= 0) {
      stepT = inWater ? 0.34 : 0.28;
      Sound.step(inWater);
      const { x, y, z } = player.position;
      if (inWater) { fx.drops(x, WATER_Y, z, 5, 0.5); fx.ripple(x, z, WATER_Y, 0.9, 0.7); }
      else fx.footstep(x, y, z, DUST[surfaceAt(x, z)]);
    }
  } else stepT = 0.09; // il primo passo parte appena ci si avvia
  // rotazione fluida verso la direzione
  let d = facing - player.rotation.y;
  while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
  player.rotation.y += d * Math.min(1, dt * 12);

  // salto: gravità, quota e atterraggio (a terra, sul fondo della vasca o su un bordo)
  const pp = player.position, floor = floorAt(pp.x, pp.z, pp.y);
  if (grounded && floor < pp.y - 0.02) { grounded = false; jumping = false; vy = 0; } // sceso da un bordo
  if (!grounded) {
    vy -= GRAVITY * dt;
    player.position.y += vy * dt;
    if (vy <= 0 && player.position.y <= floor) {
      const force = Math.min(1, -vy / 10);
      player.position.y = floor; vy = 0; grounded = true;
      if (!inWater) { // in acqua il tuffo c'è già stato, toccando la superficie
        Sound.step(); Sound.thud(0.45);
        fx.dust(player.position.x, floor, player.position.z, 0.9 * force, DUST[surfaceAt(player.position.x, player.position.z)]);
        trauma = Math.max(trauma, 0.22 * force);
      }
      squashV = -4.2 * force;
      if (actJump && jumping) {
        actJump.fadeOut(0.12);
        (moving ? actMove : actIdle).reset().fadeIn(0.12).play();
      }
      jumping = false;
    }
  }
  // in acqua = dentro la vasca E sotto la superficie: lo splash parte quando i piedi la toccano
  const wet = pp.y < WATER_Y && Math.hypot(pp.x, pp.z) < POOL.inner;
  if (wet && !inWater) doSplash(pp.x, pp.z, Math.min(1, 0.35 - vy / 14));
  inWater = wet;

  // molla di schiacciamento del cavaliere
  squashV += (-squash * 260 - squashV * 17) * dt;
  squash = Math.max(-0.3, Math.min(0.3, squash + squashV * dt));
  body.scale.set(1 - squash * 0.6, 1 + squash, 1 - squash * 0.6);

  if (cat) updateCat(dt);
  updateToys(dt);
  updateShakers(dt);
  updateAmbient(dt);
  shared.uTime.value = clock.elapsedTime;
  shared.uPlayer.value.copy(player.position);

  // animazioni del cavaliere: dissolvenza idle ↔ corsa (in aria comanda il salto)
  if (mixer) {
    if (!jumping && moving !== wasMoving && actIdle && actMove) {
      const from = moving ? actIdle : actMove, to = moving ? actMove : actIdle;
      from.fadeOut(0.18); to.reset().fadeIn(0.18).play();
    }
    mixer.update(dt);
  }
  wasMoving = moving;

  // camera che segue (ancorata a terra: durante il salto non sobbalza)
  const cp = ISO_PITCH;
  camera.position.set(
    player.position.x + Math.sin(cameraYaw) * Math.cos(cp) * CAM_DIST,
    Math.sin(cp) * CAM_DIST,
    player.position.z + Math.cos(cameraYaw) * Math.cos(cp) * CAM_DIST
  );
  camera.lookAt(player.position.x, 1.4, player.position.z);
  updateSun(tmp.set(player.position.x, 0, player.position.z));
  // scossone d'impatto: piccolo spostamento nel piano dell'inquadratura
  trauma = Math.max(0, trauma - dt * 1.7);
  if (trauma > 0 && !CALM) {
    const k = trauma * trauma * VIEW_HALF * 0.045, t = clock.elapsedTime;
    camera.translateX(Math.sin(t * 61) * k); camera.translateY(Math.sin(t * 73 + 1) * k);
  }
  camera.updateMatrixWorld();

  // porta più vicina
  nearDoor = null; let best = 5.2;
  for (const d of doors) {
    const dist = player.position.distanceTo(d.pos);
    if (dist < best) { best = dist; nearDoor = d; }
  }
  // gatto nelle vicinanze? (ha la precedenza sulla porta)
  nearCat = !!cat && !bannerOpen && cat.group.position.distanceTo(player.position) < 3.2;

  if (nearCat) {
    promptText.textContent = L(CONTENT.ui.petCat);
    prompt.classList.add("show");
    if (isTouch) { enterBtnM.textContent = "🐾"; enterBtnM.classList.add("show"); }
  } else if (nearDoor && !bannerOpen) {
    promptText.textContent = L(ENTER) + " · " + L(CONTENT.sections[nearDoor.sectionId].title);
    prompt.classList.add("show");
    if (isTouch) { enterBtnM.textContent = L(ENTER); enterBtnM.classList.add("show"); }
  } else {
    prompt.classList.remove("show");
    enterBtnM.classList.remove("show");
  }

  // proiezione etichette edifici
  for (const d of doors) {
    tmp.copy(d.labelWorld).project(camera);
    if (tmp.z > 1) { d.label.style.opacity = "0"; continue; }
    d.label.style.opacity = "0.95";
    d.label.style.left = (tmp.x * 0.5 + 0.5) * innerWidth + "px";
    d.label.style.top = (-tmp.y * 0.5 + 0.5) * innerHeight + "px";
  }
}

function loop(now = performance.now()) {
  watchPerformance(now);
  const dt = Math.min(clock.getDelta(), 0.05);
  update(dt);
  fx.update(dt, renderer.domElement.height / (2 * VIEW_HALF), nightT);
  applyDayNight(dt);
  if (composer) composer.render(dt); else renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

/* =========================================================================
   6) STENDARDO  (overlay del CV)
   ========================================================================= */
let bannerOpen = false, entering = false;
const overlay = $("#banner-overlay"), scroll = $("#banner-scroll");
const fadeEl = $("#fade");

/* transizione d'ingresso: l'avatar si gira verso la porta, dissolvenza, stendardo */
function tryEnter() {
  if (!nearDoor || bannerOpen || entering) return;
  entering = true;
  facing = Math.atan2(nearDoor.pos.x - player.position.x, nearDoor.pos.z - player.position.z);
  const id = nearDoor.sectionId;
  Sound.open();
  fadeEl.classList.add("on");
  setTimeout(() => {
    openBanner(id);
    fadeEl.classList.remove("on");
    entering = false;
  }, 380);
}

function openBanner(id) {
  scroll.innerHTML = renderSection(id);
  overlay.classList.add("open");
  bannerOpen = true;
  prompt.classList.remove("show");
  // segna la sezione come visitata
  if (!visited.has(id)) {
    visited.add(id);
    localStorage.setItem("visited3d", JSON.stringify([...visited]));
    const door = doors.find(d => d.sectionId === id);
    if (door) door.label.innerHTML = labelHtml(id);
    updateVisitHud();
  }
}
function closeBanner() {
  if (!bannerOpen) return;
  overlay.classList.remove("open"); bannerOpen = false;
  Sound.click();
}
$("#banner-close").addEventListener("click", closeBanner);
overlay.addEventListener("click", e => { if (e.target === overlay) closeBanner(); });

function renderSection(id) {
  const s = CONTENT.sections[id];
  let h = `<div class="banner-head">
      <div class="ico">${s.icon}</div>
      <h2>${L(s.title)}</h2>
      <div class="sub">${L(s.subtitle)}</div>
    </div><div class="banner-sep"></div>`;

  if (id === "about") {
    h += `<div class="banner-photo"><img src="../${CONTENT.profile.photo}" alt="${CONTENT.profile.name}"
           onerror="this.parentElement.style.display='none'"></div>`;
    h += s.body[LANG].map(p => `<p>${p}</p>`).join("");
  } else if (id === "experience" || id === "education") {
    s.items.forEach(it => {
      h += `<div class="banner-item">
        <div class="when">${L(it.period)}</div>
        <h3>${L(it.role)}</h3>
        <div class="where">${L(it.org)} · ${L(it.place)}</div>
        <ul>${it.desc[LANG].map(x => `<li>${x}</li>`).join("")}</ul>
      </div>`;
    });
  } else if (id === "skills") {
    s.groups.forEach(g => {
      h += `<h3>${L(g.name)}</h3>`;
      g.skills.forEach(sk => h += bar(sk.name, sk.level + "", sk.level));
    });
    h += `<div class="tags">${s.tags[LANG].map(t => `<span>${t}</span>`).join("")}</div>`;
  } else if (id === "languages") {
    s.items.forEach(it => h += bar(L(it.name), L(it.level), it.value));
  } else if (id === "hobbies") {
    h += `<div class="hobby-grid">${s.items.map(x =>
      `<div class="hobby"><span>${x.icon}</span><b>${L(x.label)}</b></div>`).join("")}</div>`;
  } else if (id === "contact") {
    const p = CONTENT.profile;
    h += `<p>${L(s.text)}</p><div class="banner-contact">
        <a href="mailto:${p.email}">✉️ ${p.email}</a>
        <a href="tel:${p.phone.replace(/\s/g,'')}">📞 ${p.phone}</a>
        <a href="${p.linkedin}" target="_blank" rel="noopener">💼 LinkedIn</a>
      </div><a class="btn-cv" href="../${p.cvFile}" download>⬇️ ${L(CONTENT.ui.downloadCv)}</a>`;
  }
  return h;
}
function bar(name, label, value) {
  return `<div class="bar"><div class="bar-top"><span>${name}</span><span>${label}</span></div>
    <div class="bar-track"><i style="--w:${value}%"></i></div></div>`;
}

/* =========================================================================
   7) LINGUA, RESIZE, AVVIO
   ========================================================================= */
function setLang(l) {
  LANG = l; localStorage.setItem("lang", l);
  $("#lang-it").classList.toggle("active", l === "it");
  $("#lang-en").classList.toggle("active", l === "en");
  doors.forEach(d => { d.label.innerHTML = labelHtml(d.sectionId); });
  renderWelcome();
  updateVisitHud();
  if (bannerOpen) {
    const cur = overlay.dataset.cur; if (cur) scroll.innerHTML = renderSection(cur);
  }
}
$("#lang-it").addEventListener("click", () => { Sound.click(); setLang("it"); });
$("#lang-en").addEventListener("click", () => { Sound.click(); setLang("en"); });

/* pergamena di benvenuto */
function renderWelcome() {
  $("#welcome-title").textContent = L(CONTENT.ui.welcomeTitle);
  $("#welcome-text").textContent = L(CONTENT.ui.welcomeText);
  $("#welcome-keys").innerHTML = L(CONTENT.ui.welcomeKeys);
  $("#welcome-btn").textContent = L(CONTENT.ui.welcomeBtn);
}
$("#welcome-btn").addEventListener("click", () => {
  $("#welcome").classList.add("hidden");
  Sound.open();
});

/* pulsanti HUD: audio e giorno/notte */
const soundBtn = $("#sound-toggle"), nightBtn = $("#night-toggle");
soundBtn.textContent = Sound.on ? "🔊" : "🔇";
soundBtn.addEventListener("click", () => {
  const on = Sound.toggle();
  soundBtn.textContent = on ? "🔊" : "🔇";
  if (on) Sound.open();
});
nightBtn.addEventListener("click", () => {
  night = !night;
  nightBtn.textContent = night ? "☀️" : "🌙";
  Sound.click();
});
const _open = openBanner;
openBanner = id => { overlay.dataset.cur = id; _open(id); };
setLang(LANG);

addEventListener("resize", () => {
  updateFrustum();
  renderer.setSize(innerWidth, innerHeight);
  composer?.setSize(innerWidth, innerHeight);
});

// nascondi suggerimento dopo un po'
setTimeout(() => $("#controls-hint")?.style.setProperty("opacity", "0"), 7000);

// via! prima si caricano i modelli Kenney, poi si costruisce la città
const loaderText = $("#loader p");
Promise.all([
  preloadModels((done, total) => {
    if (loaderText) loaderText.textContent = `Costruisco la città… ${done}/${total}`;
  }),
  loadAvatar()
]).then(() => {
  buildCity();
  cat = buildCat();          // 🐈‍⬛ easter egg: il gatto entra in scena
  scene.add(cat.group);
  buildDoves();
  setLang(LANG); // riallinea le etichette appena create alla lingua attiva
  $("#loader").classList.add("hidden");
  loop();
}).catch(err => {
  console.error("Caricamento modelli fallito:", err);
  if (loaderText) loaderText.textContent = "Errore nel caricamento dei modelli 😢";
});
