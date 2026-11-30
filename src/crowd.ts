import * as THREE from 'three';

/** Multitud de enemigos con animación horneada en texturas (VAT).
 *  Al cargar se reproduce cada animación del modelo con esqueleto en la CPU y se guardan las posiciones y normales
 *  de todos los vértices, fotograma a fotograma, en dos texturas. Después todos los enemigos son UNA malla instanciada
 *  (una llamada de dibujo) y cada instancia elige fotograma en el sombreador; así cuestan lo mismo 5 que 60. */
const FPS = 20;

export interface ClipInfo { start: number; frames: number; dur: number; loop: boolean }
/** Pose de una instancia: dos fotogramas de un clip (a, b, mezcla) y, opcionalmente, otra pose mezclada encima. */
export interface Pose { clip: string; t: number; clip2?: string; t2?: number; w2?: number }

export class Crowd {
  mesh: THREE.InstancedMesh;
  clips = new Map<string, ClipInfo>();
  private aA: THREE.InstancedBufferAttribute;
  private aB: THREE.InstancedBufferAttribute;

  constructor(root: THREE.Object3D, animations: THREE.AnimationClip[], max: number, loops: string[]) {
    let skinned: THREE.SkinnedMesh | null = null;
    root.traverse((o) => { if (!skinned && (o as THREE.SkinnedMesh).isSkinnedMesh) skinned = o as THREE.SkinnedMesh; });
    if (!skinned) throw new Error('croc.glb sin malla con esqueleto');
    const t0 = performance.now();
    const sk = skinned as THREE.SkinnedMesh;
    const geo = sk.geometry;
    const nV = geo.attributes.position.count;
    // fotogramas totales
    let total = 0;
    for (const c of animations) {
      const frames = Math.max(2, Math.round(c.duration * FPS) + 1);
      this.clips.set(c.name, { start: total, frames, dur: c.duration, loop: loops.includes(c.name) });
      total += frames;
    }
    const TW = 2048, TH = Math.ceil((total * nV) / TW);
    const posData = new Uint16Array(TW * TH * 4);
    const norData = new Uint8Array(TW * TH * 4);
    const mixer = new THREE.AnimationMixer(root);
    // datos crudos (los pesos de glTF pueden venir normalizados en enteros)
    const flat = (at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, w: number): Float32Array => {
      const o = new Float32Array(at.count * w);
      for (let i = 0; i < at.count; i++) for (let k = 0; k < w; k++) o[i * w + k] = at.getComponent(i, k);
      return o;
    };
    const P = flat(geo.attributes.position, 3), N = flat(geo.attributes.normal, 3);
    const SI = flat(geo.attributes.skinIndex, 4), SW = flat(geo.attributes.skinWeight, 4);
    const bones = sk.skeleton.bones, inv = sk.skeleton.boneInverses;
    const BM = new Float32Array(bones.length * 16);
    const m = new THREE.Matrix4(), m2 = new THREE.Matrix4();
    // conversión rápida a media precisión (sin desnormales: los valores son posiciones de ~0.001 a ~3 m)
    const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
    const half = (x: number): number => {
      f32[0] = x; const b = u32[0], s = (b >>> 16) & 0x8000, e = ((b >>> 23) & 0xff) - 112, mt = b & 0x7fffff;
      if (e <= 0) return s; if (e >= 31) return s | 0x7c00;
      return s | (e << 10) | ((mt + 0x1000) >>> 13);
    };
    for (const c of animations) {
      const info = this.clips.get(c.name)!;
      mixer.stopAllAction();
      const act = mixer.clipAction(c); act.play();
      for (let f = 0; f < info.frames; f++) {
        mixer.setTime(Math.min(c.duration, f / FPS));
        root.updateMatrixWorld(true);
        // matriz de piel de cada hueso, en el espacio de la malla
        for (let b = 0; b < bones.length; b++) {
          m.multiplyMatrices(bones[b].matrixWorld, inv[b]);
          m2.multiplyMatrices(sk.bindMatrixInverse, m).multiply(sk.bindMatrix);
          BM.set(m2.elements, b * 16);
        }
        let o = (info.start + f) * nV * 4;
        for (let i = 0; i < nV; i++, o += 4) {
          const px = P[i * 3], py = P[i * 3 + 1], pz = P[i * 3 + 2], nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
          let x = 0, y = 0, z = 0, a = 0, bb = 0, cc = 0;
          for (let k = 0; k < 4; k++) {
            const w = SW[i * 4 + k];
            if (w === 0) continue;
            const e = SI[i * 4 + k] * 16;
            x += w * (BM[e] * px + BM[e + 4] * py + BM[e + 8] * pz + BM[e + 12]);
            y += w * (BM[e + 1] * px + BM[e + 5] * py + BM[e + 9] * pz + BM[e + 13]);
            z += w * (BM[e + 2] * px + BM[e + 6] * py + BM[e + 10] * pz + BM[e + 14]);
            a += w * (BM[e] * nx + BM[e + 4] * ny + BM[e + 8] * nz);
            bb += w * (BM[e + 1] * nx + BM[e + 5] * ny + BM[e + 9] * nz);
            cc += w * (BM[e + 2] * nx + BM[e + 6] * ny + BM[e + 10] * nz);
          }
          const l = 127.5 / (Math.hypot(a, bb, cc) || 1);
          posData[o] = half(x); posData[o + 1] = half(y); posData[o + 2] = half(z); posData[o + 3] = 0x3c00;
          norData[o] = a * l + 127.5; norData[o + 1] = bb * l + 127.5; norData[o + 2] = cc * l + 127.5; norData[o + 3] = 255;
        }
      }
      act.stop();
    }
    const tPos = new THREE.DataTexture(posData, TW, TH, THREE.RGBAFormat, THREE.HalfFloatType);
    const tNor = new THREE.DataTexture(norData, TW, TH, THREE.RGBAFormat, THREE.UnsignedByteType);
    for (const t of [tPos, tNor]) { t.needsUpdate = true; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }

    const g = new THREE.BufferGeometry();
    g.setIndex(geo.index);
    g.setAttribute('position', geo.attributes.position);
    g.setAttribute('normal', geo.attributes.normal);
    g.setAttribute('uv', geo.attributes.uv);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 3);
    this.aA = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.aA.setUsage(THREE.DynamicDrawUsage);
    this.aB = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.aB.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aA', this.aA); g.setAttribute('aB', this.aB);

    const src = sk.material as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.78, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.tVatPos = { value: tPos }; sh.uniforms.tVatNor = { value: tNor };
      sh.uniforms.uVatW = { value: TW }; sh.uniforms.uVatN = { value: nV };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform highp sampler2D tVatPos; uniform sampler2D tVatNor; uniform int uVatW; uniform int uVatN;
          attribute vec4 aA; attribute vec4 aB;
          ivec2 vatAt(float f){ int i = int(f + 0.5) * uVatN + gl_VertexID; return ivec2(i % uVatW, i / uVatW); }
          vec3 vatP(vec4 a){ return mix(texelFetch(tVatPos, vatAt(a.x), 0).xyz, texelFetch(tVatPos, vatAt(a.y), 0).xyz, a.z); }
          vec3 vatN(vec4 a){ return mix(texelFetch(tVatNor, vatAt(a.x), 0).xyz, texelFetch(tVatNor, vatAt(a.y), 0).xyz, a.z) * 2.0 - 1.0; }`)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(mix(vatN(aA), vatN(aB), aB.w));')
        .replace('#include <begin_vertex>', 'vec3 transformed = mix(vatP(aA), vatP(aB), aB.w);');
    };
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.frustumCulled = false; this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    console.info(`enemigos: ${nV} vértices, ${total} fotogramas, VAT ${TW}x${TH}, ${Math.round(performance.now() - t0)} ms`);
  }

  private frame(clip: string, t: number, out: Float32Array, o: number): void {
    const c = this.clips.get(clip)!;
    let x = t / c.dur;
    x = c.loop ? x - Math.floor(x) : Math.min(1, Math.max(0, x));
    const f = x * (c.frames - 1), f0 = Math.floor(f), f1 = c.loop ? (f0 + 1) % (c.frames - 1) : Math.min(c.frames - 1, f0 + 1);
    out[o] = c.start + f0; out[o + 1] = c.start + f1; out[o + 2] = f - f0;
  }

  /** Fija la pose de la instancia i. */
  set(i: number, p: Pose): void {
    const A = this.aA.array as Float32Array, B = this.aB.array as Float32Array;
    this.frame(p.clip, p.t, A, i * 4); A[i * 4 + 3] = 0;
    if (p.clip2 && p.w2) { this.frame(p.clip2, p.t2 ?? 0, B, i * 4); B[i * 4 + 3] = p.w2; }
    else { B[i * 4] = A[i * 4]; B[i * 4 + 1] = A[i * 4 + 1]; B[i * 4 + 2] = A[i * 4 + 2]; B[i * 4 + 3] = 0; }
  }

  commit(count: number): void {
    this.mesh.count = count;
    this.aA.needsUpdate = true; this.aB.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
