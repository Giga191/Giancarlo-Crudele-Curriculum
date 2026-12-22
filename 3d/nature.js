/* =========================================================================
   NATURA E TERRENO — prato sfumato (shader), selciato in pietra, erba che si
   piega al passaggio del cavaliere, fiori, cespugli e sassi. Tutto istanziato.
   ========================================================================= */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rng } from "./kit.js";

/* orologio e posizione del giocatore, condivisi da tutti gli shader animati */
export const shared = { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector3(0, 0, 0) } };

const NOISE = `
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
`;

/* il vento: fa ondeggiare le istanze in base all'altezza del vertice */
export function addWind(mat, amount, bend = false) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = "uniform float uTime; uniform vec3 uPlayer;\n" + sh.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = instanceMatrix[3].xyz;
        float w = position.y * position.y * ${amount.toFixed(4)};
        transformed.x += (sin(uTime * 1.6 + ip.x * 0.35 + ip.z * 0.2) + 0.4 * sin(uTime * 3.7 + ip.z)) * w;
        transformed.z += cos(uTime * 1.3 + ip.z * 0.35) * w * 0.6;
      #endif`);
    if (bend) sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", `
      vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
      vec2 away = mvPosition.xz - uPlayer.xz; float ad = length(away);
      float push = smoothstep(1.5, 0.2, ad) * step(uPlayer.y, 0.6) * smoothstep(0.0, 0.5, mvPosition.y);
      mvPosition.xz += away / max(ad, 0.01) * push * 0.7; mvPosition.y -= push * 0.25;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`);
    // fili a doppia faccia: la normale resta rivolta in su, senza lati neri
    if (bend) sh.fragmentShader = sh.fragmentShader.replace("#include <normal_fragment_begin>",
      "vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;");
  };
  mat.customProgramCacheKey = () => "wind" + amount + bend;
  return mat;
}

/* prato: due toni a chiazze + terra battuta attorno a piazza e sentieri.
   paths = [{ ax, az, bx, bz }] segmenti dei sentieri */
export function buildGround(paths) {
  const mat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 1 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.uSeg = { value: paths.map(p => new THREE.Vector4(p.ax, p.az, p.bx, p.bz)) };
    sh.vertexShader = "varying vec2 vW;\n" + sh.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.0)).xz;");
    sh.fragmentShader = `varying vec2 vW; uniform vec4 uSeg[${paths.length}];\n` + NOISE + sh.fragmentShader.replace("#include <color_fragment>", `
      float n = vnoise(vW * 0.09) * 0.6 + vnoise(vW * 0.27 + 7.0) * 0.3 + vnoise(vW * 1.1) * 0.1;
      vec3 g1 = vec3(0.100, 0.270, 0.050), g2 = vec3(0.155, 0.350, 0.062), g3 = vec3(0.240, 0.420, 0.080);
      vec3 col = mix(g1, g2, smoothstep(0.30, 0.46, n));
      col = mix(col, g3, smoothstep(0.56, 0.70, n) * 0.75);
      col *= 0.94 + 0.12 * vnoise(vW * 4.0);
      float d = length(vW) - 16.2;
      for (int i = 0; i < ${paths.length}; i++) {
        vec2 a = uSeg[i].xy, ba = uSeg[i].zw - a, pa = vW - a;
        d = min(d, length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - 1.35);
      }
      d += (vnoise(vW * 0.9) - 0.5) * 1.5 + (vnoise(vW * 2.8) - 0.5) * 0.5;
      vec3 dirt = mix(vec3(0.36, 0.235, 0.115), vec3(0.46, 0.32, 0.165), vnoise(vW * 1.7));
      col = mix(col, vec3(0.30, 0.36, 0.09), smoothstep(1.3, 0.5, d));
      col = mix(col, dirt, smoothstep(0.55, 0.25, d));
      diffuseColor.rgb = col;`);
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), mat);
  m.rotation.x = -Math.PI / 2;
  m.receiveShadow = true;
  return m;
}

/* istanzia `geo` nelle posizioni date: { x, y, z, ry, sx, sy, sz, color } */
function instanced(geo, mat, list, shadow = false) {
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
  const E = new THREE.Euler(), C = new THREE.Color();
  list.forEach((p, i) => {
    M.compose(P.set(p.x, p.y || 0, p.z), Q.setFromEuler(E.set(p.rx || 0, p.ry || 0, 0)), S.set(p.sx, p.sy, p.sz));
    im.setMatrixAt(i, M);
    im.setColorAt(i, C.set(p.color));
  });
  im.castShadow = shadow; im.receiveShadow = true;
  im.frustumCulled = false; // il bounding della singola geometria non copre tutte le istanze
  return im;
}

/* pietra: cubetto con il bordo superiore smussato */
function stoneGeo() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setX(i, p.getX(i) * 0.9); p.setZ(i, p.getZ(i) * 0.9); }
  const n = g.toNonIndexed(); n.computeVertexNormals();
  return n;
}

/* selciato: anelli di pietre in piazza e lastre lungo i sentieri */
export function buildPaving(paths) {
  const r = rng(21), list = [];
  const warm = ["#d8c49c", "#cdb78c", "#e2d0aa", "#c4ad84", "#d2bd97"], grey = ["#b4b2b4", "#a5a4aa", "#c3c0be", "#989aa3"];
  const H = 0.16, top = y => y - H / 2; // affiorano di pochi centimetri
  for (let R = 4.6, k = 0; R < 16; R += 1.14, k++) {
    const kerb = R > 14.6, n = Math.round(2 * Math.PI * R / (kerb ? 1.9 : 1.45)), a0 = r() * 6;
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * Math.PI * 2;
      if (r() < 0.025 && !kerb) continue; // qualche pietra mancante
      list.push({ x: Math.cos(a) * R, z: Math.sin(a) * R, y: top(kerb ? 0.1 : 0.045 + r() * 0.03), ry: -a + Math.PI / 2 + (r() - 0.5) * 0.05,
        sx: 2 * Math.PI * R / n - 0.09, sy: H, sz: 1.04, color: (kerb || k === 5 ? grey : warm)[Math.floor(r() * 4)] });
    }
  }
  for (const p of paths) {
    const dx = p.bx - p.ax, dz = p.bz - p.az, len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len, ry = Math.atan2(ux, uz);
    for (let s = 0.5, row = 0; s < len; s += 0.86, row++) {
      const cols = row % 2 ? 3 : 2, W = 2.5;
      for (let c = 0; c < cols; c++) {
        const w = W / cols, off = (c + 0.5) * w - W / 2 + (r() - 0.5) * 0.08;
        list.push({ x: p.ax + ux * s + uz * off, z: p.az + uz * s - ux * off, y: top(0.05 + r() * 0.035), ry: ry + (r() - 0.5) * 0.09,
          sx: w - 0.1 - r() * 0.08, sy: H, sz: 0.76, color: grey[Math.floor(r() * 4)] });
      }
    }
  }
  return instanced(stoneGeo(), new THREE.MeshStandardMaterial({ roughness: 0.95 }), list);
}

/* ciuffo d'erba: 5 fili triangolari, normali verso l'alto per una luce morbida */
function tuftGeo() {
  const pos = [], col = [], nor = [], r = rng(5);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.26, h = 0.55 + r() * 0.45, lean = 0.12 + r() * 0.2, c = Math.cos(a), s = Math.sin(a), w = 0.075;
    pos.push(c * 0.08 - s * w, 0, s * 0.08 + c * w, c * 0.08 + s * w, 0, s * 0.08 - c * w, c * (0.08 + lean), h, s * (0.08 + lean));
    for (const v of [0.62, 0.62, 1.15]) col.push(v, v, v * 0.9);
    for (let k = 0; k < 3; k++) nor.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
const blob = (r, x, y, z) => { const g = new THREE.IcosahedronGeometry(r, 1); g.translate(x, y, z); return g; };

/* isFree(x, z, margine) dice se il punto è prato libero */
export function buildVegetation(isFree, lite) {
  const g = new THREE.Group(), r = rng(99);
  const scatter = (n, rMin, rMax, margin, make) => {
    const out = [];
    for (let i = 0, guard = 0; i < n && guard < n * 8; guard++) {
      const a = r() * Math.PI * 2, R = Math.sqrt(rMin * rMin + r() * (rMax * rMax - rMin * rMin));
      const x = Math.cos(a) * R, z = Math.sin(a) * R;
      if (!isFree(x, z, margin)) continue;
      out.push({ x, z, ry: r() * 6.28, ...make() }); i++;
    }
    return out;
  };
  const of = a => a[Math.floor(r() * a.length)];

  const tufts = scatter(lite ? 1800 : 5500, 16, 60, 0.5, () => {
    const s = 0.6 + r() * 0.7;
    return { sx: s, sy: s * (0.7 + r() * 0.6), sz: s, color: of(["#6fae3c", "#83bd45", "#97c850", "#5f9f3a"]) };
  });
  g.add(instanced(tuftGeo(), addWind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 }), 0.16, true), tufts));

  // fiori a macchie: ogni macchia ha il suo colore
  const flowers = [];
  for (const c of scatter(lite ? 22 : 44, 17, 50, 1.4, () => ({ color: of(["#ffffff", "#ffd23f", "#ff6f91", "#b388ff", "#ff9f45"]) })))
    for (let i = 0; i < 9; i++) {
      const a = r() * 6.28, d = r() * 1.5, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, s = 0.8 + r() * 0.5;
      if (isFree(x, z, 0.3)) flowers.push({ x, z, ry: r() * 6, sx: s, sy: s, sz: s, color: c.color });
    }
  const petals = [0, 1, 2, 3, 4].map(i => blob(0.075, Math.cos(i * 1.257) * 0.1, 0.42, Math.sin(i * 1.257) * 0.1));
  g.add(instanced(mergeGeometries(petals), addWind(new THREE.MeshStandardMaterial({ roughness: 0.8 }), 0.16, true), flowers));

  // cespugli e sassi
  const bushes = scatter(70, 22, 52, 1.6, () => {
    const s = 0.7 + r() * 0.7;
    return { sx: s, sy: s * 0.9, sz: s, color: of(["#4f9a45", "#3f8a43", "#68ab48", "#5a9f3c"]) };
  });
  g.add(instanced(mergeGeometries([blob(0.75, 0, 0.5, 0), blob(0.55, 0.65, 0.35, 0.2), blob(0.5, -0.55, 0.3, 0.3), blob(0.42, 0.1, 0.3, -0.6)]),
    addWind(new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), 0.03), bushes, true));
  const rocks = scatter(60, 18, 54, 1, () => {
    const s = 0.25 + r() * r() * 0.8;
    return { y: s * 0.2, rx: r() * 0.6, sx: s * (1 + r() * 0.6), sy: s * 0.75, sz: s, color: of(["#9a9ca3", "#b0adab", "#878a93"]) };
  });
  g.add(instanced(new THREE.DodecahedronGeometry(1), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), rocks, true));
  return g;
}
