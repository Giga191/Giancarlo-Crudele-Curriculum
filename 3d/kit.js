/* =========================================================================
   KIT LOW-POLY — piccoli oggetti costruiti con primitive colorate.
   Ogni Kit accumula pezzi (box, cilindri, sfere…) e li fonde in UNA mesh:
   tanti dettagli, un solo draw call. I pezzi "glow" (vetri, braci) finiscono
   in una seconda mesh che si accende di notte.
   ========================================================================= */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const solidMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });

/* materiali che si accendono di notte: { mat, day, night } = intensità emissiva */
export const nightMats = [];
export function nightGlow(mat, night, day = 0) {
  mat.emissiveIntensity = day;
  nightMats.push({ mat, day, night });
  return mat;
}
/* interni e finestre: scuri di giorno, caldi di notte */
const windowMat = nightGlow(new THREE.MeshStandardMaterial({ color: "#3b2a20", emissive: "#ff9a3c", roughness: 1 }), 1.5);
/* braci e fiamme: accese sempre */
const emberMat = nightGlow(new THREE.MeshStandardMaterial({ color: "#ff7a1f", emissive: "#ff5a10", roughness: 1 }), 2.4, 1.1);

const V = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
const C = new THREE.Color();

/* generatore pseudo-casuale con seme: stesso villaggio a ogni visita */
export function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

export class Kit {
  constructor() { this.parts = { solid: [], window: [], ember: [] }; }

  add(geo, color, x = 0, y = 0, z = 0, rot = [0, 0, 0], layer = "solid") {
    let g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute("uv");
    g.applyMatrix4(new THREE.Matrix4().compose(V.set(x, y, z), Q.setFromEuler(E.set(rot[0], rot[1], rot[2], rot[3] || "XYZ")), S));
    g.computeVertexNormals(); // facce piatte
    if (layer === "solid") {
      C.set(color);
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) C.toArray(a, i * 3);
      g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    }
    this.parts[layer].push(g);
    return this;
  }
  box(w, h, d, x, y, z, color, rot, layer) { return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rot, layer); }
  cyl(rt, rb, h, n, x, y, z, color, rot, layer) { return this.add(new THREE.CylinderGeometry(rt, rb, h, n), color, x, y, z, rot, layer); }
  ball(r, x, y, z, color, layer) { return this.add(new THREE.IcosahedronGeometry(r, 1), color, x, y, z, [0, 0, 0], layer); }

  /* ---- oggetti di scena pronti (misure in celle, poggiati a terra) ---- */
  barrel(x, z, s = 1, y = 0) {
    const h = 0.34 * s, r = 0.13 * s;
    this.cyl(r, r * 0.82, h / 2, 10, x, y + h * 0.75, z, "#9a6238", [Math.PI, 0, 0]);
    this.cyl(r, r * 0.82, h / 2, 10, x, y + h * 0.25, z, "#9a6238");
    for (const k of [0.2, 0.8]) this.cyl(r * 0.97, r * 0.97, h * 0.09, 10, x, y + h * k, z, "#4a4d57");
    return this.cyl(r * 0.74, r * 0.74, 0.012, 10, x, y + h, z, "#6f4326");
  }
  crate(x, z, s = 0.26, ry = 0, y = 0) {
    this.box(s, s, s, x, y + s / 2, z, "#b9824c", [0, ry, 0]);
    this.box(s * 1.05, s * 0.16, s * 1.05, x, y + s * 0.08, z, "#7d5030", [0, ry, 0]);
    return this.box(s * 1.05, s * 0.16, s * 1.05, x, y + s * 0.92, z, "#7d5030", [0, ry, 0]);
  }
  sack(x, z, color = "#d9c08e") {
    this.cyl(0.07, 0.12, 0.2, 8, x, 0.1, z, color);
    return this.cyl(0.07, 0.03, 0.06, 8, x, 0.23, z, color);
  }
  /* cassetta di merce: cassa bassa piena di "frutti" */
  goods(x, y, z, color) {
    this.box(0.24, 0.08, 0.2, x, y + 0.04, z, "#8d5c35");
    for (const [i, k] of [[-1, -1], [0, -1], [1, -1], [-1, 1], [0, 1], [1, 1]])
      this.ball(0.044, x + i * 0.07, y + 0.1, z + k * 0.045, color);
    return this;
  }
  woodpile(x, z, ry = 0) {
    const c = Math.cos(ry), s = Math.sin(ry);
    [[-0.15, 0.06], [0, 0.06], [0.15, 0.06], [-0.075, 0.165], [0.075, 0.165], [0, 0.27]].forEach(([k, y], i) => {
      this.cyl(0.062, 0.062, 0.42, 7, x + k * c, y, z - k * s, i % 2 ? "#8a5a36" : "#a06c42", [Math.PI / 2, 0, -ry, "YXZ"]);
    });
    return this;
  }
  /* fioriera sotto una finestra del fronte */
  flowerbox(x, y, z, width = 0.4) {
    this.box(width, 0.08, 0.1, x, y, z, "#7d4a2a");
    const cols = ["#ff6b81", "#ffd166", "#fff3f0", "#c77dff"];
    for (let i = 0; i < 6; i++) {
      const fx = x - width / 2 + (i + 0.5) * width / 6;
      this.ball(0.045, fx, y + 0.06, z, "#4f9a45");
      this.ball(0.032, fx, y + 0.11, z + (i % 2 ? 0.02 : -0.02), cols[i % 4]);
    }
    return this;
  }
  /* insegna appesa a un braccio che sporge dal fronte */
  sign(x, y, z) {
    this.box(0.04, 0.04, 0.42, x, y + 0.24, z + 0.2, "#4b2e1c");
    this.box(0.035, 0.28, 0.32, x, y, z + 0.22, "#e2bd7c");
    this.box(0.045, 0.03, 0.36, x, y + 0.14, z + 0.22, "#6e4426");
    return this.box(0.045, 0.03, 0.36, x, y - 0.14, z + 0.22, "#6e4426");
  }
  /* edera che si arrampica su una faccia (asse = "x" o "z") */
  ivy(x, z, h, axis, seed) {
    const r = rng(seed);
    for (let i = 0; i < 26; i++) {
      const y = r() * r() * h, off = (r() - 0.5) * 0.5 * (1 - y / h * 0.6);
      this.ball(0.05 + r() * 0.05, x + (axis === "x" ? off : 0), y + 0.05, z + (axis === "z" ? off : 0),
        ["#3f8a43", "#4fa04d", "#347a3f"][i % 3]);
    }
    return this;
  }
  /* tetto a due falde in miniatura con finestra (abbaino) sul fronte */
  dormer(x, y, z, wall, roof) {
    this.box(0.62, 0.55, 0.9, x, y + 0.27, z - 0.45, wall);
    this.box(0.34, 0.34, 0.03, x, y + 0.29, z + 0.005, "#6e4426");
    this.box(0.26, 0.26, 0.03, x, y + 0.29, z + 0.015, "#000", undefined, "window");
    this.box(0.03, 0.26, 0.03, x, y + 0.29, z + 0.025, "#6e4426");
    this.box(0.26, 0.03, 0.03, x, y + 0.29, z + 0.025, "#6e4426");
    this.add(new THREE.CylinderGeometry(0.36, 0.36, 0.88, 3), wall, x, y + 0.63, z - 0.45, [-Math.PI / 2, 0, 0]);
    for (const s of [-1, 1]) this.box(0.62, 0.07, 1.04, x + s * 0.22, y + 0.74, z - 0.44, roof, [0, 0, -s * 0.95]);
    return this;
  }

  build() {
    const g = new THREE.Group();
    for (const [layer, mat] of [["solid", solidMat], ["window", windowMat], ["ember", emberMat]]) {
      if (!this.parts[layer].length) continue;
      const m = new THREE.Mesh(mergeGeometries(this.parts[layer]), mat);
      m.castShadow = m.receiveShadow = layer === "solid";
      g.add(m);
    }
    return g;
  }
}
