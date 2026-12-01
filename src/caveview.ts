// Vista de la cueva: relieve generado a partir de la rejilla de cave.ts, decoración, lava, lago y luz horneada por vértice.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, Cave, GH, GW, LAVA, Light, Prop, WATER, X0, Z0, fbm, noise } from './cave';
import { Flames, Glows, Particles } from './fx';

const VW = GW + 1, VH = GH + 1;
const CW = 72, CH = 54; // celdas por trozo de relieve (3×3 trozos)
const rr = (a: number, b: number) => a + Math.random() * (b - a);

/** Acumula triángulos sueltos (posición, normal, color, brillo propio) para fusionarlos en una sola malla. */
class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; glow: number[] = []; floor: number[] = [];
  private m3 = new THREE.Matrix3(); private v = new THREE.Vector3();
  add(g: THREE.BufferGeometry, m: THREE.Matrix4, color: [number, number, number] | ((y: number) => [number, number, number]), glow = 0, floor = 0): void {
    const geo = g.index ? g.toNonIndexed() : g;
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const P = geo.attributes.position, N = geo.attributes.normal;
    this.m3.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      this.v.fromBufferAttribute(P, i);
      const ly = this.v.y;
      this.v.applyMatrix4(m); this.pos.push(this.v.x, this.v.y, this.v.z);
      this.v.fromBufferAttribute(N, i).applyMatrix3(this.m3).normalize(); this.nor.push(this.v.x, this.v.y, this.v.z);
      const c = typeof color === 'function' ? color(ly) : color;
      this.col.push(c[0], c[1], c[2]); this.glow.push(glow); this.floor.push(floor);
    }
  }
  get count(): number { return this.pos.length / 3; }
}

/** Deforma una geometría con ruido (para que las rocas no parezcan de torno). */
function rough(g: THREE.BufferGeometry, amp: number, freq: number, seed: number): THREE.BufferGeometry {
  const P = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const n = (noise(v.x * freq + seed, v.y * freq * 0.7 + v.z * freq) - 0.5) * 2;
    const r = Math.hypot(v.x, v.z) || 1;
    P.setXYZ(i, v.x + (v.x / r) * n * amp, v.y + n * amp * 0.3, v.z + (v.z / r) * n * amp);
  }
  g.computeVertexNormals();
  return g;
}

export class CaveView {
  readonly group = new THREE.Group();
  /** Alturas en los vértices de la rejilla. */
  private hgt = new Float32Array(VW * VH);
  /** Altura del techo en los vértices. */
  private ceil = new Float32Array(VW * VH);
  /** Techo y estalactitas: solo en tercera persona (desde arriba taparían todo). */
  readonly ceiling = new THREE.Group();
  private hangProps: { g: THREE.BufferGeometry; m: THREE.Matrix4; x: number; z: number }[] = [];
  private mats: THREE.Material[] = [];
  private cutU = { uCutA: { value: new THREE.Vector3() }, uCutB: { value: new THREE.Vector3() }, uCut: { value: 0 } };
  private lavaMat!: THREE.ShaderMaterial; private waterMat!: THREE.ShaderMaterial; private shaftMat!: THREE.ShaderMaterial;
  private fires: { x: number; y: number; z: number; w: number; h: number; green: boolean; seed: number }[] = [];
  private lavaCells: number[] = [];
  readonly halos = new Glows(260);
  private lights: Light[];

  constructor(private cave: Cave, base: string, renderer: THREE.WebGLRenderer) {
    this.lights = cave.lights;
    const t0 = performance.now();
    for (let j = 0; j < VH; j++) for (let i = 0; i < VW; i++) this.hgt[j * VW + i] = cave.height(X0 + i * CELL, Z0 + j * CELL);
    const tl = new THREE.TextureLoader(), aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const tex = (n: string, srgb: boolean) => {
      const t = tl.load(`${base}cueva/${n}.webp`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t;
    };
    const T = { wall: tex('pared_diff', true), wallN: tex('pared_nor', false), floor: tex('suelo_diff', true), floorN: tex('suelo_nor', false) };

    // ---- relieve + rocas sueltas, en trozos (para poder recortar lo que no se ve) ----
    const rockMat = this.bakedMaterial(true, T);
    const chunks: Builder[] = [];
    const nCX = Math.ceil(GW / CW), nCZ = Math.ceil(GH / CH);
    for (let c = 0; c < nCX * nCZ; c++) chunks.push(new Builder());
    const chunkOf = (x: number, z: number) => Math.min(nCX - 1, Math.max(0, Math.floor((x - X0) / CELL / CW))) + Math.min(nCZ - 1, Math.max(0, Math.floor((z - Z0) / CELL / CH))) * nCX;
    const terr: { geo: THREE.BufferGeometry; c: number; ceil: boolean }[] = [];
    // techo: bóveda sobre lo transitable que baja a juntarse con las paredes (solo se ve en tercera persona)
    const moon = this.lights.find((l) => l.kind === 'moon');
    for (let j = 0; j < VH; j++) for (let i = 0; i < VW; i++) {
      const x = X0 + i * CELL, z = Z0 + j * CELL, d = cave.dist(x, z);
      const C = 4.8 + fbm(x * 0.12 + 3, z * 0.12) * 2.2 + Math.min(2.6, Math.max(0, d) * 0.45) + (noise(x * 0.9, z * 0.9) - 0.5) * 0.5;
      this.ceil[j * VW + i] = d >= 0 ? C : Math.max(this.hgt[j * VW + i] + 0.05, C + d * 2.6);
    }
    const field = (H: Float32Array, i0: number, j0: number, i1: number, j1: number, ceil: boolean) => {
      const w = i1 - i0 + 1, h = j1 - j0 + 1;
      const pos = new Float32Array(w * h * 3), nor = new Float32Array(w * h * 3), fl = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const gi = i0 + i, gj = j0 + j, k = (j * w + i) * 3, y = H[gj * VW + gi];
        pos[k] = X0 + gi * CELL; pos[k + 1] = y; pos[k + 2] = Z0 + gj * CELL;
        const hx = H[gj * VW + Math.min(VW - 1, gi + 1)] - H[gj * VW + Math.max(0, gi - 1)];
        const hz = H[Math.min(VH - 1, gj + 1) * VW + gi] - H[Math.max(0, gj - 1) * VW + gi];
        const n = new THREE.Vector3(-hx, 2 * CELL, -hz).normalize();
        if (ceil) n.negate();
        nor[k] = n.x; nor[k + 1] = n.y; nor[k + 2] = n.z;
        fl[j * w + i] = !ceil && y < 0.25 && y > -0.2 ? 1 : 0;
      }
      const idx: number[] = [];
      for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
        const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
        if (ceil) {
          // el techo sobre roca maciza no hace falta; y se abre una grieta donde entra la luna
          const ya = pos[a * 3 + 1] - this.hgt[(j0 + j) * VW + i0 + i];
          if (ya < 0.1 && pos[d * 3 + 1] - this.hgt[(j0 + j + 1) * VW + i0 + i + 1] < 0.1) continue;
          if (moon && Math.hypot(pos[a * 3] - moon.x, pos[a * 3 + 2] - moon.z) < 1.6) continue;
        }
        // diagonal alterna según la forma para que las crestas no salgan en dientes de sierra
        const ya = pos[a * 3 + 1], yd = pos[d * 3 + 1], yb = pos[b * 3 + 1], yc = pos[c * 3 + 1];
        const t = Math.abs(ya - yd) < Math.abs(yb - yc) ? [a, c, d, a, d, b] : [a, c, b, b, c, d];
        if (ceil) idx.push(t[0], t[2], t[1], t[3], t[5], t[4]); else idx.push(...t);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('aFloor', new THREE.BufferAttribute(fl, 1)); g.setIndex(idx);
      return g;
    };
    for (let cz = 0; cz < nCZ; cz++) for (let cx = 0; cx < nCX; cx++) {
      const i0 = cx * CW, j0 = cz * CH, i1 = Math.min(GW, i0 + CW), j1 = Math.min(GH, j0 + CH);
      terr.push({ geo: field(this.hgt, i0, j0, i1, j1, false), c: cz * nCX + cx, ceil: false });
      terr.push({ geo: field(this.ceil, i0, j0, i1, j1, true), c: cz * nCX + cx, ceil: true });
    }
    // decoración de roca y de "cosas" (huesos, setas, cristales, antorchas, braseros)
    const misc = new Builder();
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), S = new THREE.Vector3(), V = new THREE.Vector3();
    const place = (x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number | THREE.Vector3) =>
      m4.compose(V.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), typeof s === 'number' ? S.setScalar(s) : s);
    let seed = 1;
    for (const p of cave.props) this.addProp(p, chunks[chunkOf(p.x, p.z)], misc, place, seed++);

    // ---- mallas ----
    // estalactitas colgando del techo
    const hang: Builder[] = chunks.map(() => new Builder());
    {
      let sd = 777;
      const rnd = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
      for (let n = 0; n < 2200 && hang.reduce((a, b) => a + (b.count ? 1 : 0), 0) >= 0; n++) {
        const x = X0 + rnd() * GW * CELL, z = Z0 + rnd() * GH * CELL, d = cave.dist(x, z);
        if (d < 0.4 || d > 5 || rnd() < 0.82) continue;
        if (moon && Math.hypot(x - moon.x, z - moon.z) < 2.5) continue;
        const s = 0.5 + rnd() * 1.1;
        const pts = [[0.02, -1.7], [0.1, -1.25], [0.2, -0.8], [0.3, -0.35], [0.42, 0], [0.45, 0.4]].map(([r, y]) => new THREE.Vector2(r, y));
        const g = rough(new THREE.LatheGeometry(pts, 7), 0.06, 3, n);
        hang[chunkOf(x, z)].add(g, place(x, this.ceilAt(x, z), z, (rnd() - 0.5) * 0.2, rnd() * 6, (rnd() - 0.5) * 0.2, new THREE.Vector3(s, s * (0.8 + rnd()), s)), [1, 1, 1]);
      }
    }
    for (const h of this.hangProps) hang[chunkOf(h.x, h.z)].add(h.g, h.m, [1, 1, 1]);
    terr.forEach(({ geo, c, ceil }) => {
      const b = ceil ? hang[c] : chunks[c];
      // relieve: luz horneada por vértice
      const P = geo.attributes.position, N = geo.attributes.normal, F = geo.attributes.aFloor;
      const L = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) this.bake(P.getX(i), P.getY(i), P.getZ(i), N.getX(i), N.getY(i), N.getZ(i), F.getX(i) > 0, L, i * 3);
      geo.setAttribute('aLight', new THREE.BufferAttribute(L, 3));
      // las rocas sueltas van en la misma malla que su trozo de relieve (una sola llamada de dibujo)
      let g: THREE.BufferGeometry = geo;
      if (b.count) {
        const pg = this.mesh(b, rockMat).geometry;
        pg.deleteAttribute('color'); pg.deleteAttribute('aGlow');
        g = mergeGeometries([geo.toNonIndexed(), pg])!;
      }
      if (!g.attributes.position.count) return;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, rockMat);
      mesh.matrixAutoUpdate = false;
      (ceil ? this.ceiling : this.group).add(mesh);
    });
    if (misc.count) this.group.add(this.mesh(misc, this.bakedMaterial(false, T)));
    this.buildLiquids();
    this.buildShaft();
    // halos fijos de las luces
    this.halos.begin(0);
    for (const l of this.lights) {
      if (l.kind === 'lava') this.halos.add(l.x, 0.5, l.z, 3.2, 1, 0.35, 0.06, 0.12);
      else if (l.kind === 'moon') continue;
      else this.halos.add(l.x, l.y, l.z, l.kind === 'crystal' ? 2.6 : l.kind === 'mushroom' ? 1.8 : l.kind === 'torch' ? 2.2 : 3, l.r, l.g, l.b, l.kind === 'crystal' ? 0.3 : 0.35);
    }
    this.halos.end();
    this.group.add(this.halos.mesh, this.ceiling);
    console.log(`cueva: ${((performance.now() - t0) | 0)} ms, ${this.lights.length} luces, ${cave.props.length} adornos`);
  }

  /** Altura del techo interpolada. */
  ceilAt(x: number, z: number): number { return this.sample(this.ceil, x, z); }
  private sample(h: Float32Array, x: number, z: number): number {
    const fx = (x - X0) / CELL, fz = (z - Z0) / CELL;
    const i = Math.max(0, Math.min(VW - 2, Math.floor(fx))), j = Math.max(0, Math.min(VH - 2, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j)), k = j * VW + i;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + VW] * (1 - u) + h[k + VW + 1] * u) * v;
  }

  /** Altura del relieve interpolada (para la cámara). */
  heightAt(x: number, z: number): number {
    const fx = (x - X0) / CELL, fz = (z - Z0) / CELL;
    const i = Math.max(0, Math.min(VW - 2, Math.floor(fx))), j = Math.max(0, Math.min(VH - 2, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j)), k = j * VW + i, h = this.hgt;
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + VW] * (1 - u) + h[k + VW + 1] * u) * v;
  }

  /** Luz que recibe un punto de las luces fijas, con sombra contra el relieve (marcha en 2D sobre las alturas). */
  private bake(x: number, y: number, z: number, nx: number, ny: number, nz: number, floor: boolean, out: Float32Array | number[], o: number): void {
    const sd = this.cave.dist(x, z);
    const ao = floor ? 0.4 + 0.6 * Math.min(1, Math.max(0, sd / 2.5)) : 0.6 + 0.4 * Math.max(0, ny);
    let r = 0.016 * ao, g = 0.02 * ao, b = 0.03 * ao;
    for (const L of this.lights) {
      const dx = L.x - x, dy = L.y - y, dz = L.z - z;
      if (Math.abs(dx) > L.range || Math.abs(dz) > L.range) continue;
      const d = Math.hypot(dx, dy, dz);
      if (d > L.range || d < 1e-3) continue;
      const lam = Math.max(0, (nx * dx + ny * dy + nz * dz) / d) * 0.85 + 0.15;
      const edge = Math.min(1, (L.range - d) / (L.range * 0.45));
      let f = (L.power / (1 + d * d * 0.32)) * lam * edge * edge;
      if (f < 0.004) continue;
      // sombra: si el relieve corta la línea luz → punto, no llega
      const d2 = Math.hypot(dx, dz), n = Math.floor(d2 / 0.35);
      for (let s = 1; s < n; s++) {
        const t = s / n;
        if (t * d2 < 0.35 || (1 - t) * d2 < 0.5) continue;
        const hy = this.heightAt(L.x - dx * t, L.z - dz * t), ly = L.y - dy * t;
        if (hy > ly + 0.1) { f *= Math.max(0, 1 - (hy - ly) * 2); if (f < 0.004) break; }
      }
      r += L.r * f; g += L.g * f; b += L.b * f;
    }
    // compresión suave: junto a una luz no se quema a blanco
    out[o] = r / (1 + r * 0.45); out[o + 1] = g / (1 + g * 0.45); out[o + 2] = b / (1 + b * 0.45);
  }

  private mesh(b: Builder, mat: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry(), n = b.count;
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
    g.setAttribute('aGlow', new THREE.Float32BufferAttribute(b.glow, 1));
    g.setAttribute('aFloor', new THREE.Float32BufferAttribute(b.floor, 1));
    const L = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.bake(b.pos[i * 3], b.pos[i * 3 + 1], b.pos[i * 3 + 2], b.nor[i * 3], b.nor[i * 3 + 1], b.nor[i * 3 + 2], false, L, i * 3);
    g.setAttribute('aLight', new THREE.BufferAttribute(L, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.matrixAutoUpdate = false;
    return m;
  }

  /** Material estándar (recibe las luces de los hechizos) + luz horneada + recorte cerca del personaje.
   *  triplanar: textura de roca/suelo proyectada en 3 ejes (relieve); si no, color por vértice (adornos). */
  private bakedMaterial(triplanar: boolean, T: Record<string, THREE.Texture>): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ roughness: triplanar ? 0.88 : 0.6, metalness: 0, vertexColors: !triplanar, envMapIntensity: 0.25 });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.cutU, { tWall: { value: T.wall }, tWallN: { value: T.wallN }, tFloor: { value: T.floor }, tFloorN: { value: T.floorN } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aLight; attribute float aFloor; ${triplanar ? '' : 'attribute float aGlow; varying float vGlow;'}
          varying vec3 vLight; varying vec3 vWP; varying vec3 vWN; varying float vFloor;`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal);
          vLight = aLight; vFloor = aFloor; ${triplanar ? '' : 'vGlow = aGlow;'}`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D tWall, tWallN, tFloor, tFloorN; uniform vec3 uCutA, uCutB; uniform float uCut;
          varying vec3 vLight; varying vec3 vWP; varying vec3 vWN; varying float vFloor; ${triplanar ? '' : 'varying float vGlow;'}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          // recorte: lo que tapa al personaje se deshace en un tramado
          if (uCut > 0. && vWP.y > 0.5) {
            vec3 ab = uCutB - uCutA; float t = clamp(dot(vWP - uCutA, ab) / dot(ab, ab), 0., 1.);
            float dd = length(vWP - (uCutA + ab * t));
            float k = smoothstep(uCut, uCut * 0.55, dd) * smoothstep(0.03, 0.12, t) * smoothstep(0.5, 1.6, vWP.y);
            float dth = fract(dot(floor(gl_FragCoord.xy), vec2(0.5, 0.25)) + fract(gl_FragCoord.y * 0.5) * 0.5);
            if (k > dth + 0.02) discard;
          }`)
        .replace('#include <map_fragment>', triplanar ? `
          vec3 bw = pow(abs(vWN), vec3(8.)); bw /= dot(bw, vec3(1.));
          vec3 TP = vWP * 0.22;
          vec3 wallC = texture2D(tWall, TP.zy).rgb * bw.x + texture2D(tWall, TP.xz).rgb * bw.y + texture2D(tWall, TP.xy).rgb * bw.z;
          vec3 floorC = texture2D(tFloor, vWP.xz * 0.3).rgb;
          float fl = clamp(smoothstep(0.55, 0.85, vWN.y) * (1. - smoothstep(0.25, 1.1, vWP.y)), 0., 1.);
          wallC = mix(vec3(dot(wallC, vec3(.3,.59,.11))), wallC, 0.3) * vec3(0.46, 0.44, 0.44);
          vec3 C = mix(wallC, mix(vec3(dot(floorC, vec3(.3,.59,.11))), floorC, 0.6) * vec3(0.62, 0.6, 0.58), fl);
          C *= vWN.y < -0.2 ? 0.8 : mix(1., 0.3, smoothstep(2.2, 6.5, vWP.y));   // la parte alta de la roca se pierde en lo oscuro
          diffuseColor.rgb *= C;` : '#include <map_fragment>')
        .replace('#include <normal_fragment_maps>', triplanar ? `#include <normal_fragment_maps>
          {
            vec3 nW = normalize(vWN);
            vec3 tx = texture2D(tWallN, TP.zy).xyz * 2. - 1., ty = texture2D(tWallN, TP.xz).xyz * 2. - 1., tz = texture2D(tWallN, TP.xy).xyz * 2. - 1.;
            vec3 tf = texture2D(tFloorN, vWP.xz * 0.3).xyz * 2. - 1.;
            ty = mix(ty, tf, fl);
            tx.xy *= 1.1; ty.xy *= 1.1; tz.xy *= 1.1;
            tx = vec3(tx.xy + nW.zy, abs(tx.z) * nW.x); ty = vec3(ty.xy + nW.xz, abs(ty.z) * nW.y); tz = vec3(tz.xy + nW.xy, abs(tz.z) * nW.z);
            vec3 wn = normalize(tx.zyx * bw.x + ty.xzy * bw.y + tz.xyz * bw.z);
            normal = normalize((viewMatrix * vec4(wn, 0.)).xyz);
          }` : '#include <normal_fragment_maps>')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vLight ${triplanar ? '' : '+ vColor.rgb * vGlow'};`);
    };
    mat.customProgramCacheKey = () => 'cueva-' + triplanar;
    this.mats.push(mat);
    return mat;
  }

  private addProp(p: Prop, rock: Builder, misc: Builder, place: (x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number | THREE.Vector3) => THREE.Matrix4, seed: number): void {
    const R = (k: number) => noise(seed * 3.7 + k * 13.1, k * 7.3);
    const y0 = this.heightAt(p.x, p.z);
    switch (p.kind) {
      case 'stalagmite': {
        const pts = [[0.5, -0.2], [0.46, 0], [0.33, 0.25], [0.3, 0.45], [0.22, 0.7], [0.2, 0.9], [0.13, 1.15], [0.11, 1.35], [0.05, 1.6], [0.0, 1.75]].map(([r, y]) => new THREE.Vector2(r * (0.85 + noise(y * 3 + seed, seed) * 0.3), y));
        const g = rough(new THREE.LatheGeometry(pts, 9), 0.09, 2.5, seed);
        rock.add(g, place(p.x, y0, p.z, (R(1) - 0.5) * 0.15, p.rot, (R(2) - 0.5) * 0.15, new THREE.Vector3(p.s, p.s * (1.1 + R(3) * 0.6), p.s)), [1, 1, 1]);
        break;
      }
      case 'boulder': {
        const g = rough(new THREE.IcosahedronGeometry(0.7, 1), 0.18, 1.6, seed);
        rock.add(g, place(p.x, y0 - 0.15 * p.s, p.z, R(1), p.rot, R(2), new THREE.Vector3(p.s * 1.2, p.s * 0.75, p.s)), [1, 1, 1]);
        break;
      }
      case 'column': {
        // columna partida: la mitad de abajo (se ve desde arriba) y la de arriba colgando del techo (solo en tercera persona)
        const lo = [[1.7, -0.3], [1.35, 0.4], [1, 1.5], [0.82, 2.8], [0.7, 3.6], [0.45, 3.9], [0, 4]].map(([r, y]) => new THREE.Vector2(r, y));
        rock.add(rough(new THREE.LatheGeometry(lo, 12), 0.22, 1.2, seed), place(p.x, y0, p.z, 0, p.rot, 0, p.s / 1.2), [1, 1, 1]);
        const cy = this.ceilAt(p.x, p.z);
        const hi = [[0, cy - 4.6], [0.55, cy - 4.4], [0.85, cy - 3.6], [1.1, cy - 2.2], [1.6, cy - 0.8], [2.2, cy + 0.3]].map(([r, y]) => new THREE.Vector2(r, y));
        this.hangProps.push({ g: rough(new THREE.LatheGeometry(hi, 12), 0.2, 1.2, seed + 50), m: place(p.x, 0, p.z, 0, p.rot, 0, new THREE.Vector3(p.s / 1.2, 1, p.s / 1.2)).clone(), x: p.x, z: p.z });
        break;
      }
      case 'crystal': {
        // racimo de prismas hexagonales con punta, inclinados hacia fuera
        const pur = R(9) < 0.35;
        const base: [number, number, number] = pur ? [0.35, 0.08, 0.9] : [0.05, 0.35, 0.95];
        for (let k = 0; k < 5; k++) {
          const h = (0.6 + R(k) * 0.9) * p.s, r = (0.08 + R(k + 5) * 0.07) * p.s * (k === 0 ? 1.5 : 1);
          const prism = new THREE.CylinderGeometry(r, r * 1.1, h, 6).translate(0, h / 2, 0);
          const tip = new THREE.ConeGeometry(r, r * 2.2, 6).translate(0, h + r * 1.1, 0);
          const a = k === 0 ? 0 : (k / 4) * Math.PI * 2 + R(k + 2), tilt = k === 0 ? 0.08 : 0.35 + R(k + 3) * 0.35;
          const mm = place(p.x + Math.cos(a) * 0.12 * p.s, y0 - 0.05, p.z + Math.sin(a) * 0.12 * p.s, Math.sin(a) * tilt, p.rot + k, -Math.cos(a) * tilt, 1);
          const col = (y: number): [number, number, number] => { const t = Math.min(1, y / (h + r * 2)); return [base[0] * (0.5 + t), base[1] * (0.5 + t), base[2] * (0.6 + t * 0.6)]; };
          misc.add(prism, mm, col, 0.3); misc.add(tip, mm, col, 0.45);
        }
        break;
      }
      case 'mushroom': {
        for (let k = 0; k < 3; k++) {
          const s = p.s * (k === 0 ? 1 : 0.45 + R(k) * 0.4), a = p.rot + k * 2.1, d = k === 0 ? 0 : 0.22 * p.s;
          const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
          const stem = new THREE.CylinderGeometry(0.045, 0.07, 0.45, 6).translate(0, 0.22, 0);
          const cap = new THREE.SphereGeometry(0.26, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1).translate(0, 0.42, 0);
          const mm = place(x, y0, z, (R(k + 4) - 0.5) * 0.4, a, (R(k + 6) - 0.5) * 0.4, s);
          misc.add(stem, mm, [0.3, 0.34, 0.3], 0.08);
          misc.add(cap, mm, [0.03, 0.6, 0.5], 0.75);
        }
        break;
      }
      case 'bones': {
        for (let k = 0; k < 3; k++) {
          const L = (0.35 + R(k) * 0.3) * p.s;
          const bone = new THREE.CylinderGeometry(0.035, 0.035, L, 5).rotateZ(Math.PI / 2);
          const k1 = new THREE.SphereGeometry(0.06, 6, 4).translate(L / 2, 0, 0), k2 = new THREE.SphereGeometry(0.06, 6, 4).translate(-L / 2, 0, 0);
          const mm = place(p.x + (R(k + 3) - 0.5) * 0.5, y0 + 0.05, p.z + (R(k + 7) - 0.5) * 0.5, 0, p.rot + k * 1.3, 0, 1);
          for (const g of [bone, k1, k2]) misc.add(g, mm, [0.36, 0.33, 0.27]);
        }
        // costillas: arcos de toro
        const rib = new THREE.TorusGeometry(0.22 * p.s, 0.02, 4, 10, Math.PI);
        for (let k = 0; k < 4; k++) misc.add(rib, place(p.x + 0.4, y0 + 0.02, p.z + k * 0.09 * p.s - 0.15, 0, p.rot + 1.57, 0, 1), [0.34, 0.31, 0.26]);
        break;
      }
      case 'skull': {
        const s = 0.75 * p.s;
        const head = new THREE.SphereGeometry(0.17, 10, 8).scale(0.9, 0.85, 1.1).translate(0, 0.15, 0);
        const jaw = new THREE.BoxGeometry(0.18, 0.08, 0.14).translate(0, 0.04, 0.09);
        const eye = new THREE.SphereGeometry(0.045, 6, 4);
        const mm = place(p.x, y0, p.z, (R(1) - 0.5) * 0.5, p.rot, (R(2) - 0.5) * 0.4, s);
        misc.add(head, mm, [0.4, 0.37, 0.3]); misc.add(jaw, mm, [0.36, 0.33, 0.27]);
        misc.add(eye.clone().translate(0.06, 0.17, 0.14), mm, [0.02, 0.02, 0.02]); misc.add(eye.clone().translate(-0.06, 0.17, 0.14), mm, [0.02, 0.02, 0.02]);
        break;
      }
      case 'torch': {
        // palo inclinado saliendo de la pared y abrazadera de hierro
        const stick = new THREE.CylinderGeometry(0.035, 0.05, 0.7, 6).translate(0, 0.35, 0);
        const head = new THREE.CylinderGeometry(0.07, 0.05, 0.16, 6).translate(0, 0.7, 0);
        const yb = (p.y ?? 2.1) - 0.6, dx = Math.cos(p.rot), dz = Math.sin(p.rot);
        const mm = place(p.x - dx * 0.15, yb, p.z - dz * 0.15, dz * 0.45, 0, -dx * 0.45, 1);
        misc.add(stick, mm, [0.25, 0.15, 0.08]); misc.add(head, mm, [0.12, 0.08, 0.05], 0.6);
        const tip = new THREE.Vector3(0, 0.8, 0).applyMatrix4(mm);
        this.fires.push({ x: tip.x, y: tip.y - 0.05, z: tip.z, w: 0.38, h: 0.62, green: false, seed });
        break;
      }
      case 'brazier': {
        const green = this.lights.some((l) => l.kind === 'ghost' && Math.hypot(l.x - p.x, l.z - p.z) < 0.5);
        const bowl = new THREE.LatheGeometry([[0.05, 0], [0.32, 0.06], [0.5, 0.3], [0.46, 0.33], [0.28, 0.12]].map(([r, y]) => new THREE.Vector2(r, y)), 10);
        const coal = new THREE.CircleGeometry(0.42, 10).rotateX(-Math.PI / 2).translate(0, 0.25, 0);
        const mm = place(p.x, y0 + 0.75 * p.s, p.z, 0, p.rot, 0, p.s);
        misc.add(bowl, mm, [0.16, 0.14, 0.13]);
        misc.add(coal, mm, green ? [0.1, 0.7, 0.2] : [0.8, 0.22, 0.04], 0.5);
        for (let k = 0; k < 3; k++) {
          const a = (k / 3) * Math.PI * 2;
          const leg = new THREE.CylinderGeometry(0.03, 0.03, 0.85, 4).translate(0, -0.42, 0);
          misc.add(leg, place(p.x + Math.cos(a) * 0.22 * p.s, y0 + 0.8 * p.s, p.z + Math.sin(a) * 0.22 * p.s, Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3, p.s), [0.12, 0.11, 0.1]);
        }
        this.fires.push({ x: p.x, y: y0 + 0.95 * p.s, z: p.z, w: 0.95 * p.s, h: 1.15 * p.s, green, seed });
        break;
      }
    }
  }

  /** Lava y agua: una malla por líquido con las celdas (y un borde de una celda) de ese tipo. */
  private buildLiquids(): void {
    const cave = this.cave;
    const quads = (type: number, y: number) => {
      const pos: number[] = [];
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
        let hit = false;
        const R = type === LAVA ? 2 : 1;
        for (let dj = -R; dj <= R && !hit; dj++) for (let di = -R; di <= R && !hit; di++) {
          const a = i + di, b = j + dj;
          if (a >= 0 && b >= 0 && a < GW && b < GH && cave.type[b * GW + a] === type) hit = true;
        }
        if (!hit) continue;
        if (type === LAVA && cave.type[j * GW + i] === LAVA) this.lavaCells.push(j * GW + i);
        const x0 = X0 + i * CELL, z0 = Z0 + j * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
        pos.push(x0, y, z0, x0, y, z1, x1, y, z0, x1, y, z0, x0, y, z1, x1, y, z1);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeBoundingSphere();
      return g;
    };
    const fbmGL = /* glsl */ `
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
      float fb(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return s/.9375; }`;
    const vs = /* glsl */ `varying vec3 vWP; void main(){ vec4 w = modelMatrix * vec4(position, 1.); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
    this.lavaMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `attribute float aD; varying float vD; varying vec3 vWP; void main(){ vD = aD; vec4 w = modelMatrix * vec4(position, 1.); vWP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `uniform float uTime; varying vec3 vWP; varying float vD; ${fbmGL}
        void main(){
          vec2 p = vWP.xz;
          // borde irregular: la distancia al borde (por vértice) más ruido
          float edge = vD + (fb(p * 1.6) - .5) * .55 + (vn(p * 5.) - .5) * .15;
          if (edge > 0.) discard;
          // corre hacia el sur (z+), con remolinos
          vec2 w = vec2(fb(p * .35 + vec2(0., -uTime * .12)), fb(p * .35 + vec2(5.2, -uTime * .1)));
          float n = fb(p * .55 + w * 1.6 + vec2(0., -uTime * .25));
          float crust = smoothstep(.5, .72, fb(p * 1.3 + w * .8 + vec2(uTime * .03, -uTime * .18)));
          float hot = smoothstep(.25, .8, n) * (1. - crust * .85);
          vec3 col = mix(vec3(.05, .012, .006), vec3(1., .28, .03) * 2.4, hot);
          col += vec3(1., .75, .32) * pow(hot, 5.) * 4.;
          col *= .85 + .15 * sin(uTime * 2. + p.x * .7 + p.y * .4);
          // orilla: costra negra y una grieta incandescente justo en el borde
          float sh = smoothstep(-.9, -.05, edge);
          col = mix(col, vec3(.03, .012, .008), sh * .85);
          col += vec3(1., .4, .08) * smoothstep(.12, 0., abs(edge + .12)) * 1.6;
          gl_FragColor = vec4(col, 1.);
        }`,
    });
    const lg = quads(LAVA, 0.025);
    { // distancia con signo en cada vértice (negativa dentro de la lava)
      const P = lg.attributes.position, D = new Float32Array(P.count);
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), z = P.getZ(i), t = cave.typeAt(x, z);
        D[i] = t === LAVA ? cave.dist(x, z) : Math.max(0.05, cave.dist(x, z) + 0.25);
      }
      lg.setAttribute('aD', new THREE.BufferAttribute(D, 1));
    }
    const lava = new THREE.Mesh(lg, this.lavaMat);
    this.waterMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } }, vertexShader: vs,
      fragmentShader: /* glsl */ `uniform float uTime; varying vec3 vWP; ${fbmGL}
        void main(){
          vec2 p = vWP.xz;
          float e = .08;
          float h0 = fb(p * 1.4 + uTime * vec2(.05, .07)) + .5 * fb(p * 3.1 - uTime * vec2(.09, .04));
          float hx = fb((p + vec2(e, 0.)) * 1.4 + uTime * vec2(.05, .07)) + .5 * fb((p + vec2(e, 0.)) * 3.1 - uTime * vec2(.09, .04));
          float hz = fb((p + vec2(0., e)) * 1.4 + uTime * vec2(.05, .07)) + .5 * fb((p + vec2(0., e)) * 3.1 - uTime * vec2(.09, .04));
          vec3 N = normalize(vec3((h0 - hx) * 1.2, 1., (h0 - hz) * 1.2));
          vec3 V = normalize(cameraPosition - vWP);
          float fres = pow(1. - max(dot(N, V), 0.), 4.);
          // reflejo falso de las setas y cristales: verde azulado
          vec3 R = reflect(-V, N);
          float glint = pow(max(0., fb(R.xz * 3. + p * .4) - .45), 3.) * 6.;
          vec3 col = vec3(.004, .012, .018) + vec3(.06, .4, .38) * (fres * .55 + glint * .5);
          gl_FragColor = vec4(col, 1.);
        }`,
    });
    const water = new THREE.Mesh(quads(WATER, -0.16), this.waterMat);
    lava.matrixAutoUpdate = water.matrixAutoUpdate = false;
    this.group.add(lava, water);
  }

  /** Rayo de luna que entra por una grieta del techo en la boca de la cueva. */
  private buildShaft(): void {
    const m = this.lights.find((l) => l.kind === 'moon');
    if (!m) return;
    const g = new THREE.CylinderGeometry(0.7, 2.3, m.y, 20, 1, true).translate(0, m.y / 2, 0);
    this.shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `varying float vY; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ vY = position.y / ${m.y.toFixed(1)}; vec4 w = modelMatrix * vec4(position, 1.); vP = w.xyz;
          vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `uniform float uTime; varying float vY; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){
          float side = pow(abs(dot(vN, vV)), 1.4);
          float dust = .75 + .25 * sin(vP.y * 3. + uTime * .7 + vP.x * 2.) * sin(vP.z * 2.5 - uTime * .5);
          float a = side * smoothstep(0., .25, vY) * (1. - vY * .6) * dust;
          gl_FragColor = vec4(vec3(.45, .6, 1.) * a * .16, 1.);
        }`,
    });
    const shaft = new THREE.Mesh(g, this.shaftMat);
    shaft.position.set(m.x, 0, m.z); shaft.renderOrder = 5;
    this.group.add(shaft);
  }

  /** Cada fotograma: animación de líquidos, llamas de antorchas y braseros cercanos, ascuas de la lava y el recorte. */
  update(dt: number, t: number, cam: THREE.Vector3, target: THREE.Vector3, cut: number, F: Flames, P: Particles, tp: boolean): void {
    this.ceiling.visible = tp;
    this.lavaMat.uniforms.uTime.value = t; this.waterMat.uniforms.uTime.value = t;
    if (this.shaftMat) this.shaftMat.uniforms.uTime.value = t;
    this.cutU.uCutA.value.set(target.x, 1.1, target.z); this.cutU.uCutB.value.copy(cam); this.cutU.uCut.value = cut;
    for (const f of this.fires) {
      if (Math.abs(f.x - target.x) > 34 || Math.abs(f.z - target.z) > 30) continue;
      F.add(f.x, f.z, f.w, f.h * (0.9 + 0.15 * Math.sin(t * 9 + f.seed)), 0.85, f.seed, f.y, f.green);
      if (Math.random() < dt * 3) P.emit(f.x, f.y + f.h * 0.6, f.z, rr(-0.3, 0.3), rr(0.8, 2), rr(-0.3, 0.3), rr(0.4, 0.9), rr(0.08, 0.16), f.green ? 3 : 1);
    }
    // ascuas que saltan de la lava cercana
    const nE = Math.floor(dt * 40 + Math.random());
    for (let i = 0; i < nE && this.lavaCells.length; i++) {
      const k = this.lavaCells[Math.floor(Math.random() * this.lavaCells.length)];
      const x = this.cave.cellX(k), z = this.cave.cellZ(k);
      if (Math.abs(x - target.x) > 26 || Math.abs(z - target.z) > 22) continue;
      if (Math.random() < 0.75) P.emit(x + rr(-0.25, 0.25), -0.05, z + rr(-0.25, 0.25), rr(-0.3, 0.3), rr(0.8, 3.5), rr(-0.3, 0.3), rr(0.6, 1.4), rr(0.08, 0.18), 1);
      else P.emit(x, 0.05, z, rr(-0.2, 0.2), rr(0.4, 1), rr(-0.2, 0.2), rr(0.6, 1.1), rr(0.5, 1.1), 0);
    }
  }
}

