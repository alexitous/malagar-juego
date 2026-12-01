import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Flames, Glows, Particles, emberMaterial } from './fx';
import { HYDRA_INTERVAL, Hydra, VENOM_INTERVAL, hydraHead } from './sim';

const RINGS = 24, SIDES = 12, RV = SIDES + 1, MAX_NECKS = 12;
const R = Math.random;
const rr = (a: number, b: number) => a + R() * (b - a);

/** Colorea una pieza; con tip se hace un degradado de la base (y mínima) a la punta (y máxima). */
function part(g: THREE.BufferGeometry, c: [number, number, number], tip?: [number, number, number]): THREE.BufferGeometry {
  const pos = g.attributes.position, n = pos.count, a = new Float32Array(n * 3);
  g.computeBoundingBox();
  const y0 = g.boundingBox!.min.y, y1 = g.boundingBox!.max.y;
  for (let i = 0; i < n; i++) {
    const u = tip ? Math.pow((pos.getY(i) - y0) / Math.max(1e-6, y1 - y0), 1.5) : 0;
    for (let k = 0; k < 3; k++) a[i * 3 + k] = tip ? c[k] + (tip[k] - c[k]) * u : c[k];
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}

const DARK: [number, number, number] = [0.075, 0.018, 0.012];
const HOT: [number, number, number] = [1.1, 0.3, 0.03];

/** Piel de la hidra con mapas horneados (color, normales, AO/lava/incandescente).
 *  instanced: cabeza y mandíbula (calor en instanceColor); si no, el tubo de los cuellos (calor en aHeat, textura repetida a lo largo). */
function skinMaterial(color: THREE.Texture, normal: THREE.Texture, mask: THREE.Texture, instanced: boolean): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: instanced ? THREE.FrontSide : THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, tColor: { value: color }, tNormal: { value: normal }, tMask: { value: mask } },
    vertexShader: instanced ? /* glsl */ `varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vHeat; varying float vVenom;
      void main(){ vUv=uv; vHeat=instanceColor.r-1.; vVenom=1.-instanceColor.b;
        vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vW=w.xyz;
        vN=normalize(mat3(modelMatrix)*mat3(instanceMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`
      : /* glsl */ `attribute float aHeat; attribute float aVenom; varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vHeat; varying float vVenom;
      void main(){ vUv=vec2(uv.x*3.2, uv.y); vHeat=aHeat-.28; vVenom=aVenom;
        vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
        vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */ `uniform float uTime; uniform sampler2D tColor, tNormal, tMask;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vHeat; varying float vVenom;
      void main(){
        vec3 base=texture2D(tColor,vUv).rgb;
        bool ven=vVenom>.5;
        // hidra de veneno: escamas verde musgo oscuro y todo lo incandescente pasa a verde ácido
        if(ven) base=vec3(dot(base,vec3(.3,.5,.2)))*vec3(.42,.78,.46)+vec3(.006,.01,.012);
        vec3 HOTC=ven?vec3(.16,.55,.06):vec3(1.,.36,.08), RIMC=ven?vec3(.18,.6,.1):vec3(1.,.34,.06); vec3 mk=texture2D(tMask,vUv).rgb; vec3 tn=texture2D(tNormal,vUv).xyz*2.-1.;
        // normal del mapa sin tangentes: base a partir de las derivadas en pantalla
        vec3 Ng=normalize(vN); if(!gl_FrontFacing) Ng=-Ng; vec3 q0=dFdx(vW), q1=dFdy(vW); vec2 s0=dFdx(vUv), s1=dFdy(vUv);
        vec3 q1p=cross(q1,Ng), q0p=cross(Ng,q0); vec3 T=q1p*s0.x+q0p*s1.x, B=q1p*s0.y+q0p*s1.y;
        float det=max(dot(T,T),dot(B,B)); float sc=det==0.?0.:inversesqrt(det);
        vec3 N=normalize(T*(tn.x*sc)+B*(tn.y*sc)+Ng*tn.z);
        vec3 V=normalize(cameraPosition-vW);
        float heat=clamp(vHeat,0.,1.5);
        vec3 L1=normalize(vec3(-.35,.8,.5));                       // luna
        vec3 lit=vec3(.15,.16,.22)*(.5+.5*N.y)                     // cielo
          + vec3(.4,.45,.62)*max(dot(N,L1),0.)
          + HOTC*max(-N.y*.8+.25,0.)*(.9+heat)                       // resplandor de la lava (o del veneno) de abajo
          + HOTC*max(dot(N,V),0.)*.18*heat;
        vec3 col=base*lit*(.3+.7*mk.r)*(vHeat<-.1?1.05:1.5);
        vec3 H=normalize(L1+V); col+=vec3(.5,.55,.7)*pow(max(dot(N,H),0.),28.)*.22*mk.r;        // brillo de roca húmeda
        col+=RIMC*pow(1.-max(dot(N,V),0.),3.)*(.22+.35*heat)*mk.r;                 // contraluz
        float fl=.75+.25*sin(uTime*5.+vUv.x*40.+vUv.y*31.);
        vec3 lava=ven?mix(vec3(.12,.7,.03),vec3(.65,1.,.25),clamp(mk.g*.6+heat*.5,0.,1.)):mix(vec3(1.,.2,.02),vec3(1.,.72,.2),clamp(mk.g*.6+heat*.5,0.,1.));
        col+=lava*mk.g*fl*(1.3+2.4*heat)*(ven?.42:1.);  // el verde se ve mucho más claro que el rojo: menos intensidad                                                    // surcos entre escamas
        float eye=step(.75,mk.b), mouth=step(.25,mk.b)*(1.-eye);
        col+=eye*(ven?vec3(2.2,2.6,.3):vec3(2.6,1.7,.35))*(1.+heat);
        col+=mouth*(ven?vec3(.3,1.,.08):vec3(1.,.3,.04))*(.35+2.4*heat)*fl;
        gl_FragColor=vec4(col,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Hidras: cuellos como tubos que siguen una curva, cabezas con mandíbula y púas dorsales. */
export class HydraView {
  readonly group = new THREE.Group();
  private geo = new THREE.BufferGeometry();
  private pos: Float32Array; private nor: Float32Array; private heat: Float32Array; private venom: Float32Array;
  private neckMat: THREE.ShaderMaterial | null = null;
  private necks!: THREE.Mesh;
  private headMat: THREE.ShaderMaterial | null = null;
  private heads: THREE.InstancedMesh; private jaws: THREE.InstancedMesh; private spikes: THREE.InstancedMesh;
  private known = new Set<number>();
  private m = new THREE.Matrix4(); private m2 = new THREE.Matrix4(); private q = new THREE.Quaternion();
  private v = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color();
  private bx = new THREE.Vector3(); private by = new THREE.Vector3(); private bz = new THREE.Vector3();

  constructor() {
    const nv = MAX_NECKS * RINGS * RV;
    this.pos = new Float32Array(nv * 3); this.nor = new Float32Array(nv * 3); this.heat = new Float32Array(nv); this.venom = new Float32Array(nv);
    const uv = new Float32Array(nv * 2);
    const idx: number[] = [];
    for (let n = 0; n < MAX_NECKS; n++) {
      const base = n * RINGS * RV;
      for (let i = 0; i < RINGS; i++) for (let j = 0; j < RV; j++) {
        uv[(base + i * RV + j) * 2] = i / (RINGS - 1);
        uv[(base + i * RV + j) * 2 + 1] = j / SIDES;
        if (i < RINGS - 1 && j < SIDES) {
          const a = base + i * RV + j, b = a + RV;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aHeat', new THREE.BufferAttribute(this.heat, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aVenom', new THREE.BufferAttribute(this.venom, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.geo.setIndex(idx);
    const necks = this.necks = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: 0x140806 }));
    necks.frustumCulled = false;
    const mat = emberMaterial();
    const mk = (g: THREE.BufferGeometry, cap: number) => {
      const im = new THREE.InstancedMesh(g, mat, cap);
      im.frustumCulled = false; im.count = 0; im.setColorAt(0, this.c.setScalar(1));
      return im;
    };
    // cabeza y mandíbula llegan con load(); hasta entonces, geometría vacía
    this.heads = mk(new THREE.BufferGeometry(), MAX_NECKS);
    this.jaws = mk(new THREE.BufferGeometry(), MAX_NECKS);
    this.spikes = mk(part(new THREE.ConeGeometry(0.07, 0.34, 5).translate(0, 0.17, 0), [0.035, 0.027, 0.024], [0.11, 0.06, 0.04]), MAX_NECKS * RINGS);
    this.group.add(necks, this.heads, this.jaws, this.spikes);
  }

  /** Carga la cabeza esculpida (public/hidra): dos mallas, Cabeza y Mandibula (origen en la bisagra), y sus tres texturas. */
  async load(base: string, loader: GLTFLoader): Promise<void> {
    const tl = new THREE.TextureLoader();
    const tex = async (n: string, srgb: boolean) => {
      const t = await tl.loadAsync(`${base}hidra/${n}.webp`);
      t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4;
      return t;
    };
    const [g, c, n, m, nc, nn, nm] = await Promise.all([loader.loadAsync(base + 'hidra/hidra.glb'), tex('color', true), tex('normal', false), tex('mascara', false),
      tex('cuello_color', true), tex('cuello_normal', false), tex('cuello_mascara', false)]);
    this.headMat = skinMaterial(c, n, m, true);
    this.neckMat = skinMaterial(nc, nn, nm, false);
    this.necks.material = this.neckMat;
    g.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const im = mesh.name.startsWith('Cabeza') ? this.heads : this.jaws;
      im.geometry = mesh.geometry; im.material = this.headMat!;
    });
  }

  /** Devuelve las hidras recién aparecidas para que la vista haga la erupción. */
  update(hydras: Hydra[], t: number, fx: { P: Particles; G: Glows; F: Flames }): Hydra[] {
    // paleta por hidra: fuego (naranja) o veneno (verde)
    const fresh: Hydra[] = [];
    const ids = new Set(hydras.map((h) => h.id));
    for (const id of this.known) if (!ids.has(id)) this.known.delete(id);
    if (this.neckMat) this.neckMat.uniforms.uTime.value = t;
    if (this.headMat) this.headMat.uniforms.uTime.value = t;
    let neck = 0, spike = 0;
    for (const h of hydras) {
      if (!this.known.has(h.id)) { this.known.add(h.id); fresh.push(h); }
      const r0 = Math.min(1, h.t / 0.9);
      const rise = (1 - Math.pow(1 - r0, 3)) * Math.min(1, Math.max(0, (h.life - h.t) / 0.6));
      const active = h.t >= 0.8 && h.t <= h.life - 0.6;
      for (let k = 0; k < 3 && neck < MAX_NECKS; k++, neck++) {
        const cd = h.cds[k];
        const charge = active && h.hasTarget ? Math.max(0, Math.min(1, 1 - cd / 0.5)) : 0;
        const V = h.venom, since = (V ? VENOM_INTERVAL : HYDRA_INTERVAL) - cd;
        const lunge = h.shots > 0 && since >= 0 && since < 0.28 ? 1 - since / 0.28 : 0;
        const a0 = h.aims[k], side = k - 1;
        const a = a0 + side * 0.22; // las laterales miran algo hacia fuera
        const adx = Math.sin(a), adz = Math.cos(a);
        // base del cuello: detrás del centro y abierta hacia los lados
        const bdx = -Math.sin(a0) * 0.5 + Math.cos(a0) * side * 1.3, bdz = -Math.cos(a0) * 0.5 - Math.sin(a0) * side * 1.3;
        const hh = hydraHead(h, k);
        const ph = t * 1.6 + k * 2.1 + h.id;
        const push = lunge * 0.7 - charge * 0.45;
        const swx = Math.sin(ph) * 0.16, swy = Math.sin(ph * 1.3) * 0.12 + charge * 0.2 - lunge * 0.15;
        const hSc = 0.35 + 0.65 * rise;
        // puntos de control de la curva (Bézier cúbica)
        const p0x = h.x + bdx * 0.45, p0z = h.z + bdz * 0.45, p0y = -0.5;
        const p3x = p0x + (hh.x + adx * push + adz * swx - p0x) * hSc, p3y = (hh.y + swy) * rise, p3z = p0z + (hh.z + adz * push - adx * swx - p0z) * hSc;
        const pitch = 0.3 + charge * 0.12 - lunge * 0.1;
        const fx_ = adx * Math.cos(pitch), fy = -Math.sin(pitch), fz = adz * Math.cos(pitch);
        const p1x = p0x + (bdx * 0.9 - adx * 1.1 + Math.sin(ph * 0.8) * 0.25) * hSc, p1y = (k === 1 ? 3.6 : 2.5) * rise, p1z = p0z + (bdz * 0.9 - adz * 1.1 + Math.cos(ph * 0.7) * 0.25) * hSc;
        const p2x = p3x - fx_ * 1.5 * hSc, p2y = p3y - fy * 1.5 * rise + 0.5 * rise, p2z = p3z - fz * 1.5 * hSc;
        // marco inicial: lateral perpendicular a la puntería
        let sx = adz, sy = 0, sz = -adx;
        let tx = 0, ty = 1, tz = 0, cx = 0, cy = 0, cz = 0;
        const base = neck * RINGS * RV;
        for (let i = 0; i < RINGS; i++) {
          const u = i / (RINGS - 1), w = 1 - u;
          const b0 = w * w * w, b1 = 3 * w * w * u, b2 = 3 * w * u * u, b3 = u * u * u;
          cx = b0 * p0x + b1 * p1x + b2 * p2x + b3 * p3x;
          cy = b0 * p0y + b1 * p1y + b2 * p2y + b3 * p3y;
          cz = b0 * p0z + b1 * p1z + b2 * p2z + b3 * p3z;
          const d0 = 3 * w * w, d1 = 6 * w * u, d2 = 3 * u * u;
          tx = d0 * (p1x - p0x) + d1 * (p2x - p1x) + d2 * (p3x - p2x);
          ty = d0 * (p1y - p0y) + d1 * (p2y - p1y) + d2 * (p3y - p2y);
          tz = d0 * (p1z - p0z) + d1 * (p2z - p1z) + d2 * (p3z - p2z);
          const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
          // transporte paralelo del lateral para que el tubo no se retuerza
          const dot = sx * tx + sy * ty + sz * tz;
          sx -= tx * dot; sy -= ty * dot; sz -= tz * dot;
          const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
          const nx = ty * sz - tz * sy, ny = tz * sx - tx * sz, nz = tx * sy - ty * sx; // dorsal
          const bulge = charge > 0.02 ? Math.exp(-Math.pow((u - charge) / 0.13, 2)) * (0.4 + charge * 0.6) : 0;
          const rad = (0.47 - 0.2 * Math.pow(u, 0.8) + bulge * 0.14 + Math.sin(u * 9 - t * 3 + k) * 0.012) * (0.4 + 0.6 * rise);
          for (let j = 0; j < RV; j++) {
            const ang = (j / SIDES) * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
            const ox = sx * ca + nx * sa, oy = sy * ca + ny * sa, oz = sz * ca + nz * sa;
            const o = (base + i * RV + j) * 3;
            this.pos[o] = cx + ox * rad; this.pos[o + 1] = cy + oy * rad; this.pos[o + 2] = cz + oz * rad;
            this.nor[o] = ox; this.nor[o + 1] = oy; this.nor[o + 2] = oz;
            this.heat[base + i * RV + j] = bulge; this.venom[base + i * RV + j] = V ? 1 : 0;
          }
          // púas dorsales
          if (i > 1 && i < RINGS - 1 && rise > 0.3) {
            this.bx.set(sx, sy, sz); this.by.set(nx - tx * 0.6, ny - ty * 0.6, nz - tz * 0.6).normalize();
            this.bz.crossVectors(this.bx, this.by);
            const sc = (0.75 + 0.5 * Math.sin(u * Math.PI)) * rise * (1 + bulge * 0.5);
            this.m.makeBasis(this.bx, this.by, this.bz).scale(this.s.set(sc, sc * 1.25, sc)).setPosition(cx + nx * rad * 0.8, cy + ny * rad * 0.8, cz + nz * rad * 0.8);
            this.spikes.setMatrixAt(spike, this.m);
            if (V) this.spikes.setColorAt(spike, this.c.setRGB(0.55 * (1 + bulge), 1.1 * (1 + bulge * 1.5), 0.5 * (1 + bulge)));
            else this.spikes.setColorAt(spike, this.c.setScalar(1 + bulge * 1.5));
            spike++;
            if (i % 5 === 3) fx.F.add(cx + nx * rad, cz + nz * rad, 0.6 * rise, (0.7 + bulge) * rise, V ? 0.22 : 0.3, h.id + k * 3 + i, cy + ny * rad, V);
            if (R() < 0.03) fx.P.emit(cx, cy, cz, rr(-0.4, 0.4), V ? rr(0.2, 0.8) : rr(0.5, 1.6), rr(-0.4, 0.4), rr(0.3, 0.6) * (V ? 2 : 1), rr(0.6, 1.1), V ? 2 : 0);
            if (V && R() < 0.02) fx.P.emit(cx + nx * rad, cy + ny * rad - 0.1, cz + nz * rad, 0, -0.5, 0, 0.8, 0.12, 3); // goteo
          }
        }
        // cabeza y mandíbula sobre el último marco
        const hs = 1.3 * (0.3 + 0.7 * rise);
        this.bz.set(fx_, fy, fz).normalize();
        this.bx.set(sx, sy, sz); this.bx.addScaledVector(this.bz, -this.bx.dot(this.bz)).normalize();
        this.by.crossVectors(this.bz, this.bx);
        this.m.makeBasis(this.bx, this.by, this.bz).scale(this.s.setScalar(hs)).setPosition(cx, cy, cz);
        this.heads.setMatrixAt(neck, this.m);
        const hv = 1 + charge * 0.9 + lunge * 0.6;
        this.heads.setColorAt(neck, this.c.setRGB(hv, hv, V ? 0 : 1));
        const open = 0.1 + 0.07 * Math.sin(ph * 1.7) + 0.8 * Math.max(charge * charge, lunge);
        this.m2.makeRotationX(open).setPosition(0, -0.1, 0.2);
        this.m.multiply(this.m2);
        this.jaws.setMatrixAt(neck, this.m);
        const jv = 1 + charge * 1.2 + lunge * 0.8;
        this.jaws.setColorAt(neck, this.c.setRGB(jv, jv, V ? 0 : 1));
        // fuego (o veneno) en la boca
        const mx = cx + this.bz.x * 1.0 * hs, my = cy + this.bz.y * 1.0 * hs - 0.12, mz = cz + this.bz.z * 1.0 * hs;
        const pk = V ? 2 : 0, sk = V ? 3 : 0; // tipos de partícula: llama/vapor y chispa/gota
        if (V) fx.G.add(mx, my, mz, 0.9 + charge * 2.2 + lunge * 2.6, 0.35, 1, 0.12, (0.12 + charge * 0.5 + lunge * 0.5) * rise);
        else fx.G.add(mx, my, mz, 0.9 + charge * 2.2 + lunge * 2.6, 1, 0.5, 0.12, (0.12 + charge * 0.5 + lunge * 0.5) * rise);
        if (charge > 0.15) for (let n = 0; n < 2; n++) {
          const a2 = R() * 6.28, d = rr(0.3, 0.7);
          fx.P.emit(mx + Math.cos(a2) * d, my + rr(-0.3, 0.3), mz + Math.sin(a2) * d, -Math.cos(a2) * d * 4, rr(-0.5, 0.5), -Math.sin(a2) * d * 4, V ? 0.3 : 0.16, rr(0.4, 0.9), pk);
        }
        if (V && charge > 0.3 && R() < 0.4) fx.P.emit(mx, my - 0.15, mz, rr(-0.3, 0.3), -1, rr(-0.3, 0.3), 0.7, rr(0.1, 0.18), 3); // babea veneno
        if (lunge > 0.55) for (let n = 0; n < 5; n++) {
          fx.P.emit(mx, my, mz, this.bz.x * rr(4, 11) + rr(-1.5, 1.5), this.bz.y * rr(2, 6) + rr(-1, 1.5), this.bz.z * rr(4, 11) + rr(-1.5, 1.5), rr(0.15, 0.4), V ? rr(0.15, 0.3) : rr(0.8, 1.7), V ? sk : 0);
        }
        if (R() < 0.25) fx.P.emit(mx, my, mz, this.bz.x * rr(0.5, 2), rr(0.4, 1.4), this.bz.z * rr(0.5, 2), rr(0.2, 0.45) * (V ? 2 : 1), rr(0.5, 0.9), pk);
      }
    }
    this.geo.setDrawRange(0, neck * (RINGS - 1) * SIDES * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    this.geo.attributes.aHeat.needsUpdate = true;
    this.geo.attributes.aVenom.needsUpdate = true;
    for (const [im, n] of [[this.heads, neck], [this.jaws, neck], [this.spikes, spike]] as [THREE.InstancedMesh, number][]) {
      im.count = n; im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    return fresh;
  }
}
