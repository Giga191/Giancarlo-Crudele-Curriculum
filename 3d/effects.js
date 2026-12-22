/* =========================================================================
   EFFETTI — particelle (polvere, fumo, foglie, gocce, scintille, lucciole)
   e cerchi nell'acqua. Un solo THREE.Points per tipo di fusione: centinaia
   di particelle, due draw call. I Points non entrano nel calcolo dell'AO.
   ========================================================================= */

import * as THREE from "three";

const C = new THREE.Color();

class Particles {
  constructor(cap, additive) {
    this.cap = cap; this.n = 0; this.items = [];
    const geo = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 4); this.size = new Float32Array(cap);
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 4));
    geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1));
    geo.setDrawRange(0, 0);
    this.uniforms = { uPx: { value: 20 }, uLight: { value: 1 } };
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `attribute vec4 aColor; attribute float aSize; uniform float uPx; varying vec4 vC;
        void main(){ vC = aColor; gl_PointSize = aSize * uPx; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uLight; varying vec4 vC;
        void main(){ float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = ${additive ? "pow(max(1.0 - d, 0.0), 1.6)" : "1.0 - smoothstep(0.72, 1.0, d)"};
          if (a <= 0.003) discard;
          gl_FragColor = vec4(vC.rgb * uLight, vC.a * a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }));
    this.points.frustumCulled = false;
  }
  /* p: x y z, vx vy vz, g(ravità), drag, life, size, grow, color, a(lpha), sway */
  spawn(p) {
    if (this.items.length >= this.cap) return;
    C.set(p.color);
    this.items.push({ vx: 0, vy: 0, vz: 0, g: 0, drag: 0, grow: 0, a: 1, sway: 0, ...p, r: C.r, gr: C.g, b: C.b, t: 0, ph: Math.random() * 6.28 });
  }
  update(dt) {
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const p = it[i];
      p.t += dt;
      if (p.t >= p.life || p.y < 0) { it[i] = it[it.length - 1]; it.pop(); continue; }
      const k = Math.max(0, 1 - p.drag * dt);
      p.vy -= p.g * dt; p.vx *= k; p.vy *= k; p.vz *= k;
      p.x += (p.vx + Math.sin(p.t * 3 + p.ph) * p.sway) * dt;
      p.y += p.vy * dt;
      p.z += (p.vz + Math.cos(p.t * 2.6 + p.ph) * p.sway) * dt;
    }
    it.forEach((p, i) => {
      const u = p.t / p.life;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 4] = p.r; this.col[i * 4 + 1] = p.gr; this.col[i * 4 + 2] = p.b;
      this.col[i * 4 + 3] = p.a * Math.min(1, u * 8) * (1 - u * u);
      this.size[i] = p.size * (1 + p.grow * u);
    });
    this.geo.setDrawRange(0, it.length);
    for (const n of ["position", "aColor", "aSize"]) this.geo.attributes[n].needsUpdate = true;
  }
}

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];

export function createEffects(scene) {
  const soft = new Particles(700, false), glow = new Particles(400, true);
  scene.add(soft.points, glow.points);

  /* cerchi che si allargano sull'acqua */
  const ringGeo = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2);
  const rings = [];
  const ripple = (x, z, y, max = 2, life = 0.9) => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: "#eaf9ff", transparent: true, depthWrite: false }));
    m.position.set(x, y, z);
    scene.add(m);
    rings.push({ m, t: 0, max, life });
  };

  const radial = (n, fn) => { for (let i = 0; i < n; i++) { const a = (i + Math.random()) / n * Math.PI * 2; fn(Math.cos(a), Math.sin(a)); } };

  return {
    soft, glow, ripple,
    /* nuvoletta di polvere: k = forza (0.3 passo … 1 atterraggio) */
    dust(x, y, z, k = 1, color = "#e6d3a8") {
      radial(Math.round(5 + 15 * k), (c, s) => soft.spawn({
        x: x + c * 0.3, y: y + 0.12, z: z + s * 0.3, vx: c * rnd(1.5, 4) * k, vy: rnd(0.3, 1.3) * k, vz: s * rnd(1.5, 4) * k,
        drag: 4, life: rnd(0.45, 0.85), size: rnd(0.5, 0.95) * (0.6 + k * 0.5), grow: 1.2, color, a: 0.8 }));
    },
    footstep(x, y, z, color) {
      for (let i = 0; i < 3; i++) soft.spawn({ x: x + rnd(-0.2, 0.2), y: y + 0.1, z: z + rnd(-0.2, 0.2), vx: rnd(-0.5, 0.5), vy: rnd(0.4, 0.9), vz: rnd(-0.5, 0.5),
        drag: 3, life: rnd(0.3, 0.5), size: rnd(0.2, 0.38), grow: 1, color, a: 0.5 });
    },
    leaves(x, y, z, n = 16) {
      for (let i = 0; i < n; i++) soft.spawn({ x: x + rnd(-1.3, 1.3), y: y + rnd(-1.2, 1.2), z: z + rnd(-1.3, 1.3), vx: rnd(-2.2, 2.2), vy: rnd(0, 2.4), vz: rnd(-2.2, 2.2),
        g: 2.2, drag: 1.1, life: rnd(1.4, 2.6), size: rnd(0.24, 0.42), color: pick(["#8fd06a", "#b9e07a", "#f0c54a", "#5cb85c"]), sway: 1.3 });
    },
    sparks(x, y, z, n = 10, color = "#ffc24a") {
      for (let i = 0; i < n; i++) glow.spawn({ x, y, z, vx: rnd(-2.4, 2.4), vy: rnd(1.5, 4.5), vz: rnd(-2.4, 2.4), g: 9, life: rnd(0.3, 0.8), size: rnd(0.35, 0.6), color });
    },
    drops(x, y, z, n, k = 1) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = rnd(0.8, 3.4) * k;
        soft.spawn({ x: x + rnd(-0.3, 0.3), y, z: z + rnd(-0.3, 0.3), vx: Math.cos(a) * r, vy: rnd(3, 8.5) * k, vz: Math.sin(a) * r, g: 15, life: 1.2, size: rnd(0.18, 0.45), color: pick(["#d8f3ff", "#a8dcf5", "#ffffff"]), a: 0.95 }); }
    },
    jet(x, y, z, vx, vy, vz) {
      soft.spawn({ x, y, z, vx, vy, vz, g: 9, life: 0.75, size: rnd(0.12, 0.2), color: pick(["#dff6ff", "#b5e4f8"]), a: 0.85 });
    },
    smoke(x, y, z) {
      soft.spawn({ x: x + rnd(-0.1, 0.1), y, z: z + rnd(-0.1, 0.1), vx: rnd(0.25, 0.6), vy: rnd(0.9, 1.4), vz: rnd(-0.15, 0.15), drag: 0.15, life: rnd(2.2, 3.4), size: 0.5, grow: 2.4, color: pick(["#f1eeea", "#dcd8d6"]), a: 0.42 });
    },
    flame(x, y, z) {
      glow.spawn({ x: x + rnd(-0.08, 0.08), y, z: z + rnd(-0.08, 0.08), vy: rnd(0.9, 1.7), life: rnd(0.25, 0.5), size: rnd(0.4, 0.65), grow: -0.7, color: pick(["#ff8a24", "#ff6414", "#ffc04a"]), a: 0.75 });
    },
    firefly(x, y, z) {
      glow.spawn({ x, y, z, vy: rnd(-0.05, 0.15), life: rnd(2.5, 5), size: rnd(0.28, 0.42), color: "#d6ff6a", sway: 0.8, a: 0.95 });
    },
    update(dt, px, night) {
      soft.uniforms.uPx.value = glow.uniforms.uPx.value = px;
      soft.uniforms.uLight.value = 1 - 0.68 * night;
      soft.update(dt); glow.update(dt);
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i]; r.t += dt;
        const u = r.t / r.life;
        if (u >= 1) { scene.remove(r.m); r.m.material.dispose(); rings.splice(i, 1); continue; }
        r.m.scale.setScalar(0.2 + r.max * (1 - (1 - u) ** 2));
        r.m.material.opacity = 0.75 * (1 - u);
      }
    }
  };
}
