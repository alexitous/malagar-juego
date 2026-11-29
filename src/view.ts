import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DECAL, Decals, Particles, flameMaterial, groundTexture, tornadoMaterial } from './fx';
import { ARENA_R, METEOR_COUNT, Sim, SimEvent } from './sim';

const R = Math.random;
const rr = (a: number, b: number) => a + R() * (b - a);

interface BoneRest { bone: THREE.Bone; rest: THREE.Quaternion; world: THREE.Quaternion; worldInv: THREE.Quaternion }
interface Flash { x: number; y: number; z: number; t: number; dur: number; power: number }
interface Shock { x: number; z: number; r: number; t: number; dur: number }

function tinted(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}

function enemyGeometry(kind: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 0) {
    // Necrófago: encorvado, brazos largos hacia delante
    parts.push(tinted(new THREE.CapsuleGeometry(0.32, 0.65, 3, 8).rotateX(0.25).translate(0, 0.95, 0.05), 0x5d6b52));
    parts.push(tinted(new THREE.SphereGeometry(0.26, 10, 8).translate(0, 1.6, 0.22), 0x7d8a6a));
    for (const s of [-1, 1]) {
      parts.push(tinted(new THREE.CapsuleGeometry(0.09, 0.6, 2, 6).rotateX(1.25).translate(0.34 * s, 1.2, 0.42), 0x4b5744));
      parts.push(tinted(new THREE.CapsuleGeometry(0.11, 0.5, 2, 6).translate(0.17 * s, 0.33, 0), 0x3d4638));
      parts.push(tinted(new THREE.SphereGeometry(0.05, 6, 4).translate(0.1 * s, 1.64, 0.45), 0xffd040));
    }
  } else {
    // Bruto: grande, con cuernos
    parts.push(tinted(new THREE.CapsuleGeometry(0.58, 0.8, 3, 10).translate(0, 1.3, 0), 0x6e2f28));
    parts.push(tinted(new THREE.SphereGeometry(0.36, 10, 8).translate(0, 2.25, 0.15), 0x8a3a30));
    for (const s of [-1, 1]) {
      parts.push(tinted(new THREE.ConeGeometry(0.11, 0.55, 6).rotateZ(-0.7 * s).translate(0.38 * s, 2.55, 0.1), 0xd8cdb5));
      parts.push(tinted(new THREE.CapsuleGeometry(0.2, 0.8, 2, 8).rotateX(0.5).translate(0.78 * s, 1.35, 0.2), 0x5a251f));
      parts.push(tinted(new THREE.CapsuleGeometry(0.2, 0.55, 2, 8).translate(0.3 * s, 0.45, 0), 0x40201c));
      parts.push(tinted(new THREE.SphereGeometry(0.06, 6, 4).translate(0.14 * s, 2.3, 0.47), 0xff5020));
    }
  }
  return mergeGeometries(parts)!;
}

export class View {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(34, 1, 0.5, 200);
  particles = new Particles(5000);
  decals = new Decals(320);
  time = 0;
  shake = 0;
  private camTarget = new THREE.Vector3();
  private camDist = 18;
  private model = new THREE.Group();
  private bones = new Map<string, BoneRest>();
  private rootY = 0;
  private enemyMesh: THREE.InstancedMesh[] = [];
  private hpBars!: THREE.InstancedMesh;
  private orbs!: THREE.InstancedMesh;
  private rocks!: THREE.InstancedMesh;
  private hydraSeg!: THREE.InstancedMesh;
  private flames!: THREE.InstancedMesh;
  private flameAlpha!: THREE.InstancedBufferAttribute;
  private tornadoPool: THREE.Group[] = [];
  private torch = new THREE.PointLight(0xffb070, 55, 26, 1.5);
  private fireLights: THREE.PointLight[] = [];
  private flashes: Flash[] = [];
  private shocks: Shock[] = [];
  private acc = new Map<string, number>();
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion();
  private v = new THREE.Vector3(); private v2 = new THREE.Vector3(); private e = new THREE.Euler();
  private col = new THREE.Color();
  private ray = new THREE.Raycaster();
  private X = new THREE.Vector3(1, 0, 0); private Y = new THREE.Vector3(0, 1, 0); private Z = new THREE.Vector3(0, 0, 1);

  constructor(canvas: HTMLCanvasElement, private sim: Sim) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.scene.background = new THREE.Color(0x07070a);
    this.scene.fog = new THREE.Fog(0x07070a, 26, 60);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    this.scene.add(new THREE.HemisphereLight(0x5a6a96, 0x140e0c, 0.42));
    const moon = new THREE.DirectionalLight(0x8aa2ff, 0.55);
    moon.position.set(-6, 12, 4);
    this.scene.add(moon, this.torch);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff6a1a, 0, 20, 1.7);
      this.fireLights.push(l); this.scene.add(l);
    }
    this.buildWorld();
    this.scene.add(this.model, this.decals.mesh, this.particles.points);
    this.resize();
  }

  private buildWorld(): void {
    const tex = groundTexture();
    tex.repeat.set(26, 26);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(ARENA_R + 30, 48).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 }),
    );
    // CircleGeometry trae UV 0..1; con repeat da losas de ~5.7 m partidas en 4x4
    this.scene.add(ground);

    const ps = this.sim.pillars;
    const pg = new THREE.CylinderGeometry(1, 1.12, 1, 10).translate(0, 0.5, 0);
    const pillars = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ color: 0x55504c, roughness: 0.9 }), ps.length);
    ps.forEach((p, i) => {
      this.m4.compose(this.v.set(p.x, 0, p.z), this.q.identity(), this.v2.set(p.r, p.h, p.r));
      pillars.setMatrixAt(i, this.m4);
      pillars.setColorAt(i, this.col.setScalar(0.75 + ((i * 37) % 10) / 40));
    });
    this.scene.add(pillars);

    for (const k of [0, 1]) {
      const m = new THREE.InstancedMesh(enemyGeometry(k), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), 48);
      m.frustumCulled = false; m.count = 0;
      m.setColorAt(0, this.col.setScalar(1));
      this.enemyMesh.push(m); this.scene.add(m);
    }
    this.hpBars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.11).translate(0.5, 0, 0), new THREE.MeshBasicMaterial({ color: 0xd02a1a, depthTest: false, fog: false }), 48);
    this.hpBars.frustumCulled = false; this.hpBars.count = 0; this.hpBars.renderOrder = 6;
    this.orbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffc860, fog: false }), 64);
    this.orbs.frustumCulled = false; this.orbs.count = 0;
    this.rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x2a1a14, emissive: 0xff4a10, emissiveIntensity: 0.7, roughness: 1, flatShading: true }), 32);
    this.rocks.frustumCulled = false; this.rocks.count = 0;
    this.hydraSeg = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.ShaderMaterial({
      vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vC;
        void main(){ vC=instanceColor; vN=normalize(normalMatrix*mat3(instanceMatrix)*normal);
          gl_Position=projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position,1.); }`,
      fragmentShader: /* glsl */ `varying vec3 vN; varying vec3 vC;
        void main(){ float shade=.5+.5*clamp(vN.y*.8+.4,0.,1.); float rim=pow(1.-abs(vN.z),2.5);
          gl_FragColor=vec4(vC*shade+vec3(1.,.35,.05)*rim*.25,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), 240);
    this.hydraSeg.frustumCulled = false; this.hydraSeg.count = 0; this.hydraSeg.setColorAt(0, this.col.setScalar(1));
    this.scene.add(this.hpBars, this.orbs, this.rocks, this.hydraSeg);

    const fg = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.flameAlpha = new THREE.InstancedBufferAttribute(new Float32Array(64), 1);
    fg.setAttribute('aAlpha', this.flameAlpha);
    this.flames = new THREE.InstancedMesh(fg, flameMaterial(), 64);
    this.flames.frustumCulled = false; this.flames.count = 0; this.flames.renderOrder = 4;
    this.scene.add(this.flames);
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      for (const [top, bot, hgt, seed] of [[1.9, 0.3, 6.5, i * 5.1], [1.15, 0.15, 5.6, i * 2.3 + 9]]) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(top, bot, hgt, 20, 6, true).translate(0, hgt / 2, 0), tornadoMaterial());
        m.renderOrder = 4; (m.material as THREE.ShaderMaterial).uniforms.uSeed.value = seed;
        g.add(m);
      }
      g.visible = false;
      this.tornadoPool.push(g); this.scene.add(g);
    }
  }

  async load(base: string): Promise<void> {
    const loader = new GLTFLoader();
    const [body, sword] = await Promise.all([loader.loadAsync(base + 'malagar.glb'), loader.loadAsync(base + 'sword.glb')]);
    this.model.add(body.scene);
    body.scene.updateMatrixWorld(true);
    body.scene.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh) mesh.frustumCulled = false;
      const b = o as THREE.Bone;
      if (b.isBone) {
        const world = b.getWorldQuaternion(new THREE.Quaternion());
        this.bones.set(b.name, { bone: b, rest: b.quaternion.clone(), world, worldInv: world.clone().invert() });
      }
    });
    this.rootY = this.bones.get('Hips')?.bone.position.y ?? 0;
    // Espada en la mano izquierda: empuñadura en la mano, hoja hacia delante y algo caída
    const hand = this.bones.get('LeftHand')?.bone;
    if (hand) {
      const hp = hand.getWorldPosition(new THREE.Vector3());
      const dir = new THREE.Vector3(0.12, -0.28, 0.95).normalize();
      const s = sword.scene;
      s.quaternion.setFromUnitVectors(this.Y, dir).multiply(new THREE.Quaternion().setFromAxisAngle(this.Y, Math.PI / 2));
      s.position.copy(hp).addScaledVector(dir, -0.2);
      s.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 4; });
      this.model.add(s);
      this.model.updateMatrixWorld(true);
      hand.attach(s);
    }
  }

  /** Gira un hueso alrededor de un eje expresado en el espacio del modelo, respecto a su pose de reposo. */
  private rot(name: string, axis: THREE.Vector3, angle: number, axis2?: THREE.Vector3, angle2 = 0): void {
    const b = this.bones.get(name);
    if (!b) return;
    this.q.setFromAxisAngle(axis, angle);
    if (axis2) this.q.premultiply(this.q2.setFromAxisAngle(axis2, angle2));
    // local = rest * (W^-1 * D * W)
    this.q2.copy(b.worldInv).multiply(this.q).multiply(b.world);
    b.bone.quaternion.copy(b.rest).multiply(this.q2);
  }

  private animatePlayer(dt: number): void {
    const p = this.sim.player, t = this.time;
    this.model.position.set(p.x, 0, p.z);
    this.model.rotation.y = p.yaw;
    const w = p.moving ? 1 : 0;
    const ph = p.walk * 1.9;
    const s = Math.sin(ph), c = Math.cos(ph);
    const breathe = Math.sin(t * 1.6) * 0.02;
    const cast = p.castT > 0 ? Math.sin(Math.PI * (1 - p.castT / p.castDur)) : 0;
    const dead = p.dead ? 1 : 0;
    const X = this.X, Y = this.Y, Z = this.Z;
    this.rot('LeftUpperLeg', X, -s * 0.55 * w);
    this.rot('RightUpperLeg', X, s * 0.55 * w);
    this.rot('LeftLowerLeg', X, Math.max(0, c) * 0.75 * w);
    this.rot('RightLowerLeg', X, Math.max(0, -c) * 0.75 * w);
    this.rot('Spine', X, 0.1 * w + breathe + cast * 0.12, Y, s * 0.06 * w - cast * 0.35);
    this.rot('Chest', X, breathe, Y, -cast * 0.25);
    this.rot('Head', Y, s * 0.04 * w + Math.sin(t * 0.7) * 0.05 * (1 - w));
    this.rot('LeftUpperArm', X, s * 0.3 * w - cast * 0.2);
    this.rot('RightUpperArm', X, -s * 0.25 * w - cast * 1.15, Z, -cast * 0.3);
    this.rot('RightLowerArm', X, -cast * 0.5);
    const sway = Math.sin(t * 2.2) * 0.04;
    for (const side of ['Left', 'Right']) {
      this.rot(`Cape${side}1`, X, 0.12 * w + sway * 0.5);
      this.rot(`Cape${side}2`, X, 0.22 * w + sway + Math.sin(ph * 2 + 1) * 0.06 * w);
      this.rot(`Cape${side}3`, X, 0.25 * w + sway * 1.5 + Math.sin(ph * 2) * 0.1 * w);
    }
    const hips = this.bones.get('Hips');
    if (hips) hips.bone.position.y = this.rootY + Math.abs(c) * 0.05 * w - 0.03 * w;
    // caída al morir
    const fall = THREE.MathUtils.damp(this.model.rotation.x, dead * -1.45, 6, dt);
    this.model.rotation.x = fall;
    this.model.position.y = -fall * 0.25;
  }

  private take(key: string, rate: number, dt: number): number {
    const a = (this.acc.get(key) ?? 0) + rate * dt;
    const n = Math.floor(a);
    this.acc.set(key, a - n);
    return n;
  }

  handleEvents(events: SimEvent[]): void {
    const P = this.particles;
    for (const ev of events) {
      if (ev.type === 'explosion') {
        const big = ev.kind !== 'hydrabolt';
        const n = ev.kind === 'meteor' ? 70 : big ? 90 : 26;
        for (let i = 0; i < n; i++) {
          const a = R() * Math.PI * 2, sp = rr(1, ev.r * 2.6), up = rr(1, big ? 9 : 4);
          P.emit(ev.x, 0.3, ev.z, Math.cos(a) * sp, up, Math.sin(a) * sp, rr(0.35, 0.9), rr(1.2, big ? 3.4 : 1.8), 0);
        }
        for (let i = 0; i < n / 2; i++) {
          const a = R() * Math.PI * 2, sp = rr(2, ev.r * 3.5);
          P.emit(ev.x, 0.4, ev.z, Math.cos(a) * sp, rr(4, 12), Math.sin(a) * sp, rr(0.6, 1.4), rr(0.25, 0.5), 1);
        }
        this.flashes.push({ x: ev.x, y: 1.5, z: ev.z, t: 0, dur: 0.45, power: big ? 260 : 80 });
        this.shocks.push({ x: ev.x, z: ev.z, r: ev.r * 0.95, t: 0, dur: 0.35 });
        const d = Math.hypot(ev.x - this.sim.player.x, ev.z - this.sim.player.z);
        this.shake = Math.max(this.shake, (big ? 0.35 : 0.08) * Math.max(0, 1 - d / 30));
      } else if (ev.type === 'death') {
        for (let i = 0; i < 16; i++) {
          const a = R() * Math.PI * 2;
          P.emit(ev.x, rr(0.4, 1.4), ev.z, Math.cos(a) * rr(0.5, 2.5), rr(1, 4), Math.sin(a) * rr(0.5, 2.5), rr(0.4, 0.9), rr(0.3, 0.6), 1);
        }
      } else if (ev.type === 'cast') {
        const p = this.sim.player;
        const hx = p.x + Math.sin(p.yaw) * 0.7, hz = p.z + Math.cos(p.yaw) * 0.7;
        for (let i = 0; i < 14; i++) P.emit(hx, 1.7, hz, rr(-1.5, 1.5), rr(0, 2.5), rr(-1.5, 1.5), rr(0.2, 0.45), rr(0.5, 1.1), 0);
      } else if (ev.type === 'playerHit') {
        this.shake = Math.max(this.shake, 0.18);
      }
    }
  }

  /** Sincroniza los objetos visuales con la simulación. */
  sync(dt: number): void {
    this.time += dt;
    const sim = this.sim, P = this.particles, D = this.decals, t = this.time;
    this.animatePlayer(dt);
    D.begin(t);
    D.add(DECAL.SHADOW, sim.player.x, sim.player.z, 2.2, 2.2, 0, 1, 0, 0.02);

    // --- enemigos ---
    const counts = [0, 0];
    let bars = 0;
    for (const e of sim.enemies) {
      const k = e.kind, i = counts[k];
      if (i >= 48) continue;
      const die = e.dead ? Math.min(1, e.deathT / 0.6) : 0;
      const hop = e.dead ? 0 : Math.abs(Math.sin(e.walk * 2.6)) * 0.12;
      const lunge = !e.dead && e.atkT < 0.25 ? Math.sin((e.atkT / 0.25) * Math.PI) * 0.35 : 0;
      this.e.set(0.08 + lunge + die * 1.4, e.yaw, Math.sin(e.walk * 2.6) * 0.07, 'YXZ');
      this.q.setFromEuler(this.e);
      const sc = 1 - die * 0.35;
      this.m4.compose(this.v.set(e.x, hop - die * 0.3, e.z), this.q, this.v2.set(sc, sc, sc));
      this.enemyMesh[k].setMatrixAt(i, this.m4);
      const f = e.flash > 0 ? 1 : 0;
      this.enemyMesh[k].setColorAt(i, this.col.setRGB(1 + f * 2.5 - die * 0.7, 1 + f * 1.2 - die * 0.8, 1 + f * 0.4 - die * 0.8));
      counts[k]++;
      if (!e.dead) {
        D.add(DECAL.SHADOW, e.x, e.z, e.radius * 3.4, e.radius * 3.4, 0, 1, 0, 0.02);
        if (e.hp < e.maxHp && bars < 48) {
          const w = (k ? 1.5 : 1.0) * Math.max(0.02, e.hp / e.maxHp);
          this.v.set(-(k ? 0.75 : 0.5), 0, 0).applyQuaternion(this.camera.quaternion);
          this.m4.compose(this.v.add(this.v2.set(e.x, k ? 3.1 : 2.2, e.z)), this.camera.quaternion, this.v2.set(w, 1, 1));
          this.hpBars.setMatrixAt(bars++, this.m4);
        }
      }
    }
    for (const k of [0, 1]) {
      const m = this.enemyMesh[k];
      m.count = counts[k]; m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.hpBars.count = bars; this.hpBars.instanceMatrix.needsUpdate = true;

    // --- zonas ardiendo (cráteres, rastro del muro, impactos) ---
    for (const z of sim.zones) {
      const fade = 1 - z.t / z.life;
      const len = Math.hypot(z.bx - z.ax, z.bz - z.az);
      const cx = (z.ax + z.bx) / 2, cz = (z.az + z.bz) / 2;
      const yaw = len > 0.01 ? Math.atan2(-(z.bz - z.az), z.bx - z.ax) : z.seed * 6.28;
      D.add(DECAL.SCORCH, cx, cz, len + z.r * 2.3, z.r * (len > 0.01 ? 3.2 : 2.3), yaw, fade, z.seed, 0.03 + (z.id % 7) * 0.002, len > 0.01 ? 0 : 1);
      const area = (len + z.r * 2) * z.r * 2;
      const n = this.take('z' + z.id, (len > 0.01 ? 90 : Math.min(60, area * 3)) * Math.min(1, fade * 2.5), dt);
      for (let i = 0; i < n; i++) {
        const u = R(), a = R() * Math.PI * 2, d = Math.sqrt(R()) * z.r * 0.85;
        const x = z.ax + (z.bx - z.ax) * u + Math.cos(a) * d, zz = z.az + (z.bz - z.az) * u + Math.sin(a) * d;
        P.emit(x, 0.1, zz, rr(-0.3, 0.3), rr(1.4, 3.4), rr(-0.3, 0.3), rr(0.4, 0.9), len > 0.01 ? rr(1.7, 3) : rr(1.3, 2.4), 0);
      }
    }
    this.acc.forEach((_, k) => { if (k[0] === 'z' && !sim.zones.some((z) => 'z' + z.id === k)) this.acc.delete(k); });

    // --- muros de fuego ---
    let nf = 0;
    (this.flames.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    for (const w of sim.walls) {
      const fade = Math.max(0, Math.min(1, w.dist / 1.2, (w.maxDist - w.dist) / 1.5));
      const px = -w.dz, pz = w.dx;
      for (let k = 0; k < 9 && nf < 64; k++) {
        const l = ((k / 8) * 2 - 1) * w.halfW;
        const hgt = 3.6 + Math.sin(k * 2.4 + w.id) * 0.7;
        this.m4.compose(this.v.set(w.x + px * l, 0, w.z + pz * l), this.q.identity(), this.v2.set(2.3, hgt, 1));
        this.flames.setMatrixAt(nf, this.m4);
        this.flameAlpha.setX(nf, fade);
        nf++;
      }
      const n = this.take('w' + w.id, 300, dt);
      for (let k = 0; k < n; k++) {
        const l = rr(-w.halfW, w.halfW);
        P.emit(w.x + px * l + rr(-0.4, 0.4), rr(0.1, 1.6), w.z + pz * l + rr(-0.4, 0.4), w.dx * 3 + rr(-0.5, 0.5), rr(2.5, 6.5), w.dz * 3 + rr(-0.5, 0.5), rr(0.3, 0.7), rr(1.6, 3), 0);
      }
    }
    this.flames.count = nf; this.flames.instanceMatrix.needsUpdate = true; this.flameAlpha.needsUpdate = true;

    // --- tornados ---
    this.tornadoPool.forEach((m, i) => {
      const tw = sim.tornados[i];
      m.visible = !!tw;
      if (!tw) return;
      const fade = Math.min(1, tw.t / 0.5, (tw.life - tw.t) / 0.7);
      m.position.set(tw.x, 0, tw.z);
      m.rotation.z = Math.sin(t * 3 + i) * 0.07;
      m.scale.set(fade, 0.4 + 0.6 * fade, fade);
      m.children.forEach((c, k) => {
        c.rotation.y = -t * (k ? 11 : 7);
        const u = ((c as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
        u.uTime.value = t; u.uAlpha.value = (k ? 0.9 : 0.7) * fade;
      });
      const n = this.take('t' + tw.id, 240 * fade, dt);
      for (let k = 0; k < n; k++) {
        const h = Math.pow(R(), 0.8) * 6.3, rad = 0.3 + h * 0.26, a = R() * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a), sp = 7 + h;
        P.emit(tw.x + ca * rad, h, tw.z + sa * rad, -sa * sp, rr(1.5, 4), ca * sp, rr(0.18, 0.4), rr(1.2, 2.6), 0);
      }
      const ne = this.take('te' + tw.id, 30, dt);
      for (let k = 0; k < ne; k++) {
        const a = R() * Math.PI * 2;
        P.emit(tw.x, rr(0.5, 5), tw.z, Math.cos(a) * rr(3, 7), rr(2, 6), Math.sin(a) * rr(3, 7), rr(0.5, 1.1), rr(0.25, 0.45), 1);
      }
      D.add(DECAL.SCORCH, tw.x, tw.z, 3.4, 3.4, t, 0.5, 0.3);
    });

    // --- hidras ---
    let segs = 0;
    for (const h of sim.hydras) {
      const rise = Math.min(1, h.t / 0.8) * Math.min(1, Math.max(0, (h.life - h.t) / 0.6));
      D.add(DECAL.SCORCH, h.x, h.z, 4.2, 4.2, h.id, 1, (h.id % 10) / 10);
      for (let k = 0; k < 3; k++) {
        const aim = h.yaw + (k - 1) * 1.1;
        const ox = Math.sin(aim), oz = Math.cos(aim);
        const recoil = Math.max(0, 1 - (1.4 - h.cds[k]) / 0.25);
        const N = 10;
        for (let j = 0; j <= N; j++) {
          const u = j / N;
          const out = (Math.sin(u * Math.PI * 0.8) * 0.9 + u * 1.2 - recoil * 0.4 * u) * rise;
          const sw = Math.sin(t * 2.3 + k * 2.1 + u * 3.2) * 0.22 * u;
          const y = (0.15 + 3.3 * Math.sin(u * Math.PI * 0.62) + Math.sin(t * 1.7 + k) * 0.12 * u) * rise;
          const x = h.x + ox * out - oz * sw, z = h.z + oz * out + ox * sw;
          if (segs >= 240) break;
          if (j === N) {
            // cabeza: alargada y orientada hacia donde apunta
            this.q.setFromAxisAngle(this.Y, h.aims[k]);
            this.m4.compose(this.v.set(x, y, z), this.q, this.v2.set(0.44 * rise, 0.36 * rise, 0.8 * rise));
            this.hydraSeg.setColorAt(segs, this.col.setRGB(0.95, 0.34, 0.04));
            { const ax = Math.sin(h.aims[k]), az = Math.cos(h.aims[k]); if (R() < 0.6) P.emit(x + ax * 0.7, y, z + az * 0.7, ax * rr(1, 3), rr(0, 1.5), az * rr(1, 3), rr(0.15, 0.35), rr(0.6, 1.2), 0); }
          } else {
            const r = (0.34 - u * 0.16) * rise;
            this.m4.compose(this.v.set(x, y, z), this.q.identity(), this.v2.set(r, r, r));
            const band = j % 2 ? 1 : 0.6;
            this.hydraSeg.setColorAt(segs, this.col.setRGB((0.5 + u * 0.45) * band, (0.06 + u * 0.24) * band, 0.01));
            if (R() < 0.12) P.emit(x, y, z, rr(-0.4, 0.4), rr(0.8, 2), rr(-0.4, 0.4), rr(0.25, 0.5), rr(0.7, 1.3), 0);
          }
          this.hydraSeg.setMatrixAt(segs++, this.m4);
        }
      }
      const nb = this.take('h' + h.id, 26, dt);
      for (let k = 0; k < nb; k++) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 1.6;
        P.emit(h.x + Math.cos(a) * d, 0.1, h.z + Math.sin(a) * d, 0, rr(1.5, 3), 0, rr(0.3, 0.7), rr(1, 1.8), 0);
      }
    }
    this.hydraSeg.count = segs; this.hydraSeg.instanceMatrix.needsUpdate = true;
    if (this.hydraSeg.instanceColor) this.hydraSeg.instanceColor.needsUpdate = true;

    // --- proyectiles ---
    let orbs = 0, rocks = 0;
    for (const q of sim.projectiles) {
      if (q.kind === 'meteor') {
        if (rocks < 32) {
          this.e.set(t * 5 + q.id, t * 3, q.id);
          this.m4.compose(this.v.set(q.x, q.y, q.z), this.q.setFromEuler(this.e), this.v2.setScalar(0.75));
          this.rocks.setMatrixAt(rocks++, this.m4);
        }
        for (let k = 0; k < 5; k++) P.emit(q.x + rr(-0.3, 0.3), q.y + rr(-0.3, 0.3), q.z + rr(-0.3, 0.3), rr(-1, 1), rr(-1, 2), rr(-1, 1), rr(0.3, 0.7), rr(1.6, 3), 0);
        D.add(DECAL.RING, q.tx, q.tz, q.r * 2, q.r * 2, 0, 0.35 + 0.65 * (q.t / q.dur), 0, 0.05);
      } else if (orbs < 64) {
        const s = q.kind === 'fireball' ? 0.42 : 0.24;
        this.m4.compose(this.v.set(q.x, q.y, q.z), this.q.identity(), this.v2.setScalar(s));
        this.orbs.setMatrixAt(orbs++, this.m4);
        const n = q.kind === 'fireball' ? 5 : 2;
        for (let k = 0; k < n; k++) P.emit(q.x + rr(-0.15, 0.15), q.y + rr(-0.15, 0.15), q.z + rr(-0.15, 0.15), rr(-0.8, 0.8), rr(-0.3, 1.2), rr(-0.8, 0.8), rr(0.2, 0.5), s * rr(2.6, 4.2), 0);
      }
    }
    this.orbs.count = orbs; this.orbs.instanceMatrix.needsUpdate = true;
    this.rocks.count = rocks; this.rocks.instanceMatrix.needsUpdate = true;
    for (const s of sim.storms) {
      if (s.spawned < METEOR_COUNT) D.add(DECAL.RING, s.x, s.z, s.r * 2, s.r * 2, 0, 0.55 + 0.25 * Math.sin(t * 9), 0, 0.045);
    }

    // --- ondas de choque y destellos ---
    for (const s of this.shocks) {
      s.t += dt;
      const u = s.t / s.dur;
      if (u < 1) D.add(DECAL.SHOCK, s.x, s.z, s.r * 2.4 * u, s.r * 2.4 * u, 0, 1 - u, 0, 0.06);
    }
    this.shocks = this.shocks.filter((s) => s.t < s.dur);
    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter((f) => f.t < f.dur);
    const src: { x: number; y: number; z: number; p: number }[] = this.flashes.map((f) => ({ x: f.x, y: f.y, z: f.z, p: f.power * (1 - f.t / f.dur) }));
    const fl = 0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 7.3);
    for (const h of sim.hydras) src.push({ x: h.x, y: 2.2, z: h.z, p: 70 * fl });
    for (const tw of sim.tornados) src.push({ x: tw.x, y: 2.5, z: tw.z, p: 110 * fl });
    for (const w of sim.walls) src.push({ x: w.x, y: 1.8, z: w.z, p: 120 * fl });
    for (const z of sim.zones) if (z.kind === 'crater') src.push({ x: z.ax, y: 1.2, z: z.az, p: 40 * fl * (1 - z.t / z.life) });
    src.sort((a, b) => b.p - a.p);
    this.fireLights.forEach((l, i) => {
      const s = src[i];
      l.intensity = s ? s.p : 0;
      if (s) l.position.set(s.x, s.y, s.z);
    });
    this.torch.position.set(sim.player.x, 3.2, sim.player.z + 0.8);
    this.torch.intensity = 55 * (0.92 + 0.08 * Math.sin(t * 11));

    D.end();
    P.update(dt);

    // --- cámara ---
    this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, sim.player.x, 8, dt);
    this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, sim.player.z, 8, dt);
    this.shake = Math.max(0, this.shake - dt * 1.4);
    const sx = (R() - 0.5) * this.shake, sy = (R() - 0.5) * this.shake;
    this.camera.position.set(this.camTarget.x + sx, this.camDist * 0.8 + sy, this.camTarget.z + this.camDist * 0.6);
    this.camera.lookAt(this.camTarget.x + sx, 1 + sy, this.camTarget.z);
  }

  snapCamera(): void { this.camTarget.set(this.sim.player.x, 0, this.sim.player.z); }

  render(): void { this.renderer.render(this.scene, this.camera); }

  resize(pixelRatio = Math.min(window.devicePixelRatio || 1, 2)): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camDist = w < h ? 28 : 21;
    this.camera.updateProjectionMatrix();
    this.particles.setScale((h * pixelRatio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) * 0.5);
  }

  /** Punto del suelo (y=0) bajo una posición de pantalla. */
  groundPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    this.v.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1, 0.5);
    this.ray.setFromCamera(new THREE.Vector2(this.v.x, this.v.y), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    if (d.y > -1e-4) return null;
    const k = -o.y / d.y;
    return { x: o.x + d.x * k, z: o.z + d.z * k };
  }

  /** Posición en pantalla de un punto del mundo (para pruebas). */
  screenPoint(x: number, y: number, z: number): { x: number; y: number } {
    this.v.set(x, y, z).project(this.camera);
    return { x: (this.v.x + 1) / 2 * window.innerWidth, y: (1 - this.v.y) / 2 * window.innerHeight };
  }

  info(): { calls: number; triangles: number; particles: number } {
    const r = this.renderer.info.render;
    return { calls: r.calls, triangles: r.triangles, particles: this.particles.alive };
  }
}
