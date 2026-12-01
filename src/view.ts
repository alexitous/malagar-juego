import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Blasts, DECAL, Decals, Flames, Glows, Particles, emberMaterial, skyDome, tornadoMaterial } from './fx';
import { HydraView } from './hydra';
import { Crowd, Pose } from './crowd';
import { LootView } from './lootview';
import { CaveView } from './caveview';
import { RARITY_COLOR } from './loot';
import { DEATH_TIME, METEOR_COUNT, SPELLS, STREET, Sim, SimEvent } from './sim';
import calle from './calle.json';

const R = Math.random;
/** Gesto del brazo derecho al lanzar: fotogramas clave con la dirección del brazo y del antebrazo en el espacio del
 *  personaje (+z delante, +y arriba, -x su derecha), el giro del tronco (radianes, <0 lleva el hombro derecho atrás)
 *  y la inclinación (>0 hacia delante). El hechizo sale en el instante 0: el amago es muy corto y el golpe llega enseguida. */
interface GKey { t: number; up: [number, number, number]; lo: [number, number, number]; twist: number; lean: number }
interface Gesture { dur: number; keys: GKey[]; glow: [number, number, number] }
const GESTURES: Record<string, Gesture> = {
  // empuje: mano junto a la oreja y estirar el brazo hacia el objetivo
  thrust: { dur: 0.62, glow: [1, 0.55, 0.15], keys: [
    { t: 0, up: [-0.55, -0.35, -0.45], lo: [-0.05, 0.85, 0.35], twist: -0.35, lean: -0.04 },
    { t: 0.14, up: [-0.12, 0.08, 1], lo: [-0.04, 0.1, 1], twist: 0.28, lean: 0.12 },
    { t: 0.3, up: [-0.14, 0.04, 1], lo: [-0.04, 0.06, 1], twist: 0.22, lean: 0.1 },
  ] },
  // barrido: de cruzado delante del pecho a abierto hacia su derecha
  sweep: { dur: 0.7, glow: [1, 0.55, 0.15], keys: [
    { t: 0, up: [0.55, -0.1, 0.8], lo: [0.9, 0.15, 0.3], twist: 0.3, lean: 0.02 },
    { t: 0.2, up: [-0.75, 0.05, 0.65], lo: [-0.85, 0.12, 0.5], twist: -0.3, lean: 0.08 },
    { t: 0.36, up: [-0.8, 0.05, 0.55], lo: [-0.85, 0.1, 0.45], twist: -0.32, lean: 0.06 },
  ] },
  // invocar: brazo en alto y golpe hacia el suelo donde aparece la hidra
  summon: { dur: 0.8, glow: [1, 0.55, 0.15], keys: [
    { t: 0, up: [-0.35, 0.92, 0.15], lo: [-0.1, 1, 0.1], twist: -0.15, lean: -0.1 },
    { t: 0.1, up: [-0.3, 0.95, 0.2], lo: [-0.1, 1, 0.25], twist: -0.15, lean: -0.12 },
    { t: 0.26, up: [-0.15, -0.3, 1], lo: [-0.05, -0.65, 1], twist: 0.25, lean: 0.22 },
    { t: 0.45, up: [-0.15, -0.32, 1], lo: [-0.05, -0.68, 1], twist: 0.22, lean: 0.2 },
  ] },
  // llamar a los meteoritos: brazo alzado hacia el cielo, por delante
  sky: { dur: 0.95, glow: [1, 0.55, 0.15], keys: [
    { t: 0, up: [-0.4, -0.5, 0.75], lo: [-0.2, 0.3, 0.95], twist: -0.2, lean: 0.05 },
    { t: 0.18, up: [-0.3, 0.82, 0.48], lo: [-0.15, 0.92, 0.38], twist: 0.1, lean: -0.15 },
    { t: 0.55, up: [-0.3, 0.84, 0.45], lo: [-0.15, 0.94, 0.33], twist: 0.1, lean: -0.15 },
  ] },
};
const SPELL_GESTURE: Record<string, string> = { fireball: 'thrust', wall: 'sweep', tornado: 'sweep', hydra: 'summon', venom: 'summon', meteors: 'sky' };
const smooth = (x: number) => x * x * (3 - 2 * x);
/** Enemigos animados: segundo del clip 'attack' en que el garfio golpea; metros por ciclo de 'walk' y de 'jog'. */
const ATTACK_HIT = 0.33, WALK_STRIDE = 1.3, JOG_STRIDE = 3.2;
const rr = (a: number, b: number) => a + R() * (b - a);

interface BoneRest { bone: THREE.Bone; rest: THREE.Quaternion; world: THREE.Quaternion; worldInv: THREE.Quaternion }
interface Flash { x: number; y: number; z: number; t: number; dur: number; power: number; venom?: boolean }
/** Intensidad del mapa de luz: el archivo guarda radiancia/3 y three espera irradiancia (x pi). */
const LUZ = 3 * Math.PI * 0.7;
interface Shock { x: number; z: number; r: number; t: number; dur: number }
interface Boom { x: number; z: number; r: number; t: number; dur: number; seed: number }
const h01 = (n: number) => { const v = Math.sin(n * 91.345) * 43758.5453; return v - Math.floor(v); };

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
  smoke = new Particles(700, true);
  glows = new Glows(128);
  flames = new Flames(400);
  blasts = new Blasts(24);
  hydra = new HydraView();
  zoom = 1;
  /** Cámara fija [x, y, z, mira x, y, z] para capturas de prueba (null = normal). */
  debugCam: number[] | null = null;
  /** 'tp' = tercera persona con cámara orbital detrás del personaje; 'top' = vista cenital fija. */
  mode: 'tp' | 'top' = 'tp';
  /** Hacia dónde mira la cámara en tercera persona: (sin, cos) de camYaw sobre el suelo; camPitch > 0 mira hacia abajo. */
  camYaw = Math.PI / 2;
  camPitch = 0.2;
  tpDist = 5.6;
  private sky!: THREE.Mesh;
  focus: { x: number; z: number } | null = null;
  decals = new Decals(320);
  time = 0;
  shake = 0;
  private camTarget = new THREE.Vector3();
  private camDist = 18;
  private model = new THREE.Group();
  private bones = new Map<string, BoneRest>();
  /** Gesto de lanzamiento en curso. */
  private gest: { g: Gesture; t: number; venom: boolean } | null = null;
  private hand = new THREE.Vector3();
  private gw = 0;
  private loot = new LootView();
  /** Decorado de la cueva (null en la calle). */
  cave: CaveView | null = null;
  private hemi!: THREE.HemisphereLight; private moon!: THREE.DirectionalLight;
  /** Materiales de la espada (se tiñen según la rareza del arma equipada). */
  private swordMats: THREE.MeshStandardMaterial[] = [];
  private swordTip = new THREE.Object3D();
  private weaponId = -1;
  private swordBase: THREE.Color[] = [];
  private rootY = 0;
  private enemyMesh: THREE.InstancedMesh[] = [];
  /** Enemigos con el modelo animado (null hasta que carga croc.glb: mientras tanto, las figuras simples). */
  crowd: Crowd | null = null;
  private hitT = new Map<number, { flash: number; t: number }>();
  private hpBars!: THREE.InstancedMesh;
  private orbs!: THREE.InstancedMesh;
  private rocks!: THREE.InstancedMesh;
  private tornadoPool: THREE.Group[] = [];
  private torch = new THREE.PointLight(0xffb070, 55, 26, 1.5);
  private fireLights: THREE.PointLight[] = [];
  private flashes: Flash[] = [];
  private shocks: Shock[] = [];
  private booms: Boom[] = [];
  private acc = new Map<string, number>();
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion();
  private q3 = new THREE.Quaternion(); private q4 = new THREE.Quaternion(); private q5 = new THREE.Quaternion();
  private gU = new THREE.Vector3(); private gL = new THREE.Vector3();
  private v = new THREE.Vector3(); private v2 = new THREE.Vector3(); private e = new THREE.Euler();
  private col = new THREE.Color();
  private ray = new THREE.Raycaster();
  private X = new THREE.Vector3(1, 0, 0); private Y = new THREE.Vector3(0, 1, 0); private Z = new THREE.Vector3(0, 0, 1);

  constructor(canvas: HTMLCanvasElement, private sim: Sim) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.scene.background = new THREE.Color(0x04060b);
    this.scene.fog = new THREE.Fog(0x04060b, 30, 72);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    // La luz de la calle (luna, cielo y farolillos) va horneada en el mapa de luz; estas solo dan volumen a los personajes
    this.hemi = new THREE.HemisphereLight(0x5a6a96, 0x140e0c, 0.1);
    this.scene.add(this.hemi);
    const moon = this.moon = new THREE.DirectionalLight(0x8aa2ff, 0.18);
    moon.position.set(-4.5, 10, 5.5);
    this.sky = skyDome(new THREE.Vector3(0.75, 0.42, -0.5));
    this.scene.add(this.sky);
    this.scene.add(moon, this.torch);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xff6a1a, 0, 20, 1.7);
      this.fireLights.push(l); this.scene.add(l);
    }
    this.buildWorld();
    this.scene.add(this.model, this.decals.mesh, this.hydra.group, this.smoke.points, this.flames.mesh, this.blasts.mesh, this.particles.points, this.glows.mesh);
    this.resize();
  }

  private buildWorld(): void {
    for (const k of [0, 1]) {
      const m = new THREE.InstancedMesh(enemyGeometry(k), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), 48);
      m.frustumCulled = false; m.count = 0;
      m.setColorAt(0, this.col.setScalar(1));
      this.enemyMesh.push(m); this.scene.add(m);
    }
    this.hpBars = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 0.11).translate(0.5, 0, 0), new THREE.MeshBasicMaterial({ color: 0xd02a1a, depthTest: false, fog: false }), 48);
    this.hpBars.frustumCulled = false; this.hpBars.count = 0; this.hpBars.renderOrder = 6;
    this.orbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color: 0xfff0c0, fog: false }), 64);
    this.orbs.frustumCulled = false; this.orbs.count = 0; this.orbs.setColorAt(0, this.col.setRGB(1, 1, 1));
    const rg = new THREE.IcosahedronGeometry(1, 1);
    rg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rg.attributes.position.count * 3).fill(0).map((_, i) => [0.17, 0.1, 0.08][i % 3]), 3));
    this.rocks = new THREE.InstancedMesh(rg, emberMaterial(true), 32);
    this.rocks.frustumCulled = false; this.rocks.count = 0; this.rocks.setColorAt(0, this.col.setScalar(1));
    this.scene.add(this.hpBars, this.orbs, this.rocks, this.loot.group);

    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      for (const [top, bot, hgt, seed, spin] of [[2.2, 0.35, 7, i * 5.1, 0.9], [1.35, 0.2, 6.2, i * 2.3 + 9, 1.5], [0.6, 0.1, 5.4, i * 1.7 + 4, 2.3]]) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(top, bot, hgt, 24, 10, true).translate(0, hgt / 2, 0), tornadoMaterial());
        m.renderOrder = 4; m.frustumCulled = false;
        const u = (m.material as THREE.ShaderMaterial).uniforms; u.uSeed.value = seed; u.uSpin.value = spin;
        g.add(m);
      }
      g.visible = false;
      this.tornadoPool.push(g); this.scene.add(g);
    }
  }

  /** Calle japonesa: geometría de calle.glb, texturas repetidas por material y un mapa de luz horneado (uv1). */
  private async loadStreet(base: string, loader: GLTFLoader): Promise<void> {
    const tl = new THREE.TextureLoader();
    const aniso = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    const tex = (name: string, srgb: boolean) => {
      const t = tl.load(`${base}calle/${name}.webp`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.anisotropy = aniso;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    };
    const luz = tex('luz', true); luz.channel = 1;
    // color y normales por material; el color por vértice trae el tinte de cada casa y la suciedad de los zócalos
    const pbr = (name: string, color: number, rough: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({
      map: tex(name + '_diff', true), normalMap: tex(name + '_nor', false), roughness: rough, vertexColors: true,
      color, metalness: 0, lightMap: luz, lightMapIntensity: LUZ, ...extra,
    });
    const flat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, lightMap: luz, lightMapIntensity: LUZ, ...extra });
    const faroles = tex('faroles', true);
    const mats: Record<string, THREE.Material> = {
      madera: pbr('madera', 0xb8a898, 0.85), madera2: pbr('madera2', 0xc8c4c0, 0.7), madera3: pbr('madera3', 0xb0a090, 0.85),
      yeso: pbr('yeso', 0xd8d2c4, 0.95), yeso2: pbr('yeso2', 0xc8b8a0, 0.95),
      piedra: pbr('piedra', 0xa8a8a8, 0.9), losa: pbr('losa', 0xb4b0aa, 0.78), tierra: pbr('tierra', 0x9a948c, 1, { normalScale: new THREE.Vector2(0.35, 0.35) }),
      teja: pbr('teja', 0x5c6068, 0.72), bambu: pbr('bambu', 0xb8a888, 0.7),
      papel: new THREE.MeshStandardMaterial({ color: 0x1a1208, emissive: 0xffffff, emissiveMap: tex('shoji', true), emissiveIntensity: 1.5, roughness: 1 }),
      rotulos: new THREE.MeshStandardMaterial({ map: tex('rotulos', true), roughness: 0.85, metalness: 0, lightMap: luz, lightMapIntensity: LUZ * 1.3 }),
      faroles: new THREE.MeshStandardMaterial({ color: 0x140c06, emissive: 0xffffff, emissiveMap: faroles, emissiveIntensity: 2.3, roughness: 1 }),
      agua: new THREE.MeshStandardMaterial({ color: 0x05080d, roughness: 0.12, metalness: 0.7, envMapIntensity: 3 }),
      rojo: flat(0xa8301c, { normalMap: tex('madera_nor', false), roughness: 0.6 }),
      oscuro: flat(0x0c0a08),
    };
    const g = await loader.loadAsync(base + 'calle/calle.glb');
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.material = mats[(m.material as THREE.Material).name] ?? mats.oscuro;
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.updateMatrix();
    });
    this.scene.add(g.scene);
    // halos de farolas y farolillos (un solo draw call, fijo)
    const halos = new Glows(200);
    halos.begin(0);
    for (const l of calle.lamps) halos.add(l.x, l.y + 0.1, l.z - 0.25, l.y > 3 ? 1.5 : 2.3, 1, l.rojo ? 0.22 : 0.55, l.rojo ? 0.1 : 0.2, l.y > 3 ? 0.26 : 0.34);
    halos.end();
    this.scene.add(halos.mesh);
  }

  /** Cueva: relieve generado, sin cielo; luz casi toda horneada y la de los hechizos y la antorcha del personaje. */
  private loadCave(base: string): void {
    this.cave = new CaveView(this.sim.cave!, base, this.renderer);
    this.scene.add(this.cave.group);
    this.sky.visible = false;
    this.scene.background = new THREE.Color(0x010102);
    (this.scene.fog as THREE.Fog).color.set(0x010102);
    this.scene.environmentIntensity = 0.12;
    this.hemi.color.set(0x7a8cb0); this.hemi.groundColor.set(0x2a1a10); this.hemi.intensity = 0.32; this.moon.intensity = 0.05;
    this.torch.intensity = 24; this.torch.distance = 15;
  }

  async load(base: string): Promise<void> {
    const loader = new GLTFLoader();
    const world = this.sim.cave ? Promise.resolve(this.loadCave(base)) : this.loadStreet(base, loader);
    const [body, sword, croc] = await Promise.all([loader.loadAsync(base + 'malagar.glb'), loader.loadAsync(base + 'sword.glb'), loader.loadAsync(base + 'croc.glb'), world, this.hydra.load(base, loader)]);
    this.crowd = new Crowd(croc.scene, croc.animations, 96, ['idle', 'walk', 'jog']);
    this.scene.add(this.crowd.mesh);
    for (const m of this.enemyMesh) { this.scene.remove(m); m.geometry.dispose(); }
    this.enemyMesh = [];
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
      s.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const mt = m.material as THREE.MeshStandardMaterial; mt.emissiveIntensity = 4; this.swordMats.push(mt); } });
      this.swordBase = this.swordMats.map((m) => m.emissive.clone());
      // punto a media hoja para las chispas del arma legendaria
      const bb = new THREE.Box3().setFromObject(s); this.swordTip.position.copy(bb.getCenter(new THREE.Vector3())).addScaledVector(dir, 0.35);
      this.model.add(this.swordTip);
      this.model.add(s);
      this.model.updateMatrixWorld(true);
      hand.attach(s); hand.attach(this.swordTip);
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

  /** Orienta un hueso para que apunte (de él a su hijo) en la dirección dir (espacio del personaje), mezclando con peso w. */
  private aim(name: string, child: string, dir: THREE.Vector3, w: number): void {
    const b = this.bones.get(name), c = this.bones.get(child);
    if (!b || !c || w <= 0) return;
    const parent = b.bone.parent!;
    parent.updateWorldMatrix(true, false);
    const pq = parent.getWorldQuaternion(this.q2);
    const restW = this.q.copy(pq).multiply(b.rest);
    const cur = this.v.copy(c.bone.position).normalize().applyQuaternion(restW);
    const want = this.v2.copy(dir).normalize().applyQuaternion(this.model.getWorldQuaternion(this.q3));
    const r = this.q4.setFromUnitVectors(cur, want);
    // local = pq^-1 * r * pq * rest
    const target = this.q5.copy(pq).invert().multiply(r).multiply(pq).multiply(b.rest);
    b.bone.quaternion.slerp(target, w);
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
    // gesto de lanzamiento: fotograma interpolado y peso (entra de golpe, sale suave)
    let gw = 0, twist = 0, lean = 0;
    const G = this.gest;
    if (G) {
      G.t += dt;
      const k = G.g.keys, tt = G.t;
      let i = 0;
      while (i < k.length - 1 && tt > k[i + 1].t) i++;
      const a = k[i], b = k[Math.min(i + 1, k.length - 1)];
      const u = b === a ? 0 : smooth(Math.min(1, Math.max(0, (tt - a.t) / (b.t - a.t))));
      this.gU.set(...a.up).lerp(this.v.set(...b.up), u);
      this.gL.set(...a.lo).lerp(this.v.set(...b.lo), u);
      twist = a.twist + (b.twist - a.twist) * u; lean = a.lean + (b.lean - a.lean) * u;
      const last = k[k.length - 1].t;
      gw = Math.min(1, tt / 0.05) * (tt < last ? 1 : 1 - smooth(Math.min(1, (tt - last) / (G.g.dur - last))));
      if (tt >= G.g.dur) this.gest = null;
    }
    this.rot('Spine', X, 0.1 * w + breathe + lean * gw * 0.6, Y, s * 0.06 * w + twist * gw * 0.55);
    this.rot('Chest', X, breathe + lean * gw * 0.4, Y, twist * gw * 0.45);
    this.rot('Head', Y, s * 0.04 * w + Math.sin(t * 0.7) * 0.05 * (1 - w));
    this.rot('LeftUpperArm', X, s * 0.3 * w - cast * 0.2);
    this.rot('RightUpperArm', X, -s * 0.25 * w);
    this.rot('RightLowerArm', X, 0);
    if (gw > 0) {
      this.aim('RightUpperArm', 'RightLowerArm', this.gU, gw);
      this.aim('RightLowerArm', 'RightHand', this.gL, gw);
    }
    this.gw = gw;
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
      if (ev.type === 'explosion' && ev.kind === 'venombolt') {
        // salpicadura de veneno: gotas que saltan, vapor y un destello verde
        for (let i = 0; i < 30; i++) {
          const a = R() * Math.PI * 2, sp = rr(1, 5);
          P.emit(ev.x, 0.3, ev.z, Math.cos(a) * sp, rr(2, 6), Math.sin(a) * sp, rr(0.4, 0.8), rr(0.12, 0.26), 3);
        }
        for (let i = 0; i < 12; i++) {
          const a = R() * Math.PI * 2, d = rr(0, ev.r * 0.6);
          P.emit(ev.x + Math.cos(a) * d, 0.3, ev.z + Math.sin(a) * d, Math.cos(a) * rr(0.3, 1.2), rr(0.6, 2), Math.sin(a) * rr(0.3, 1.2), rr(0.9, 1.6), rr(1.4, 2.4), 2);
        }
        this.flashes.push({ x: ev.x, y: 1.2, z: ev.z, t: 0, dur: 0.35, power: 60, venom: true });
        this.shocks.push({ x: ev.x, z: ev.z, r: ev.r * 0.8, t: 0, dur: 0.3 });
      } else if (ev.type === 'explosion' && ev.kind === 'nova') {
        // onda de fuego a ras de suelo alrededor de Malagar
        for (let i = 0; i < 60; i++) {
          const a = (i / 60) * Math.PI * 2 + rr(-0.05, 0.05), sp = rr(7, 10);
          P.emit(ev.x + Math.cos(a) * 0.6, rr(0.2, 0.7), ev.z + Math.sin(a) * 0.6, Math.cos(a) * sp, rr(0.2, 1.5), Math.sin(a) * sp, rr(0.3, 0.45), rr(0.9, 1.6), 0);
        }
        this.shocks.push({ x: ev.x, z: ev.z, r: ev.r, t: 0, dur: 0.35 });
        this.flashes.push({ x: ev.x, y: 1, z: ev.z, t: 0, dur: 0.3, power: 90 });
      } else if (ev.type === 'explosion') {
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
        this.booms.push({ x: ev.x, z: ev.z, r: ev.r * (ev.kind === 'meteor' ? 1.0 : 0.9), t: 0, dur: big ? 0.6 : 0.35, seed: R() });
        for (let i = 0; i < (big ? 10 : 3); i++) {
          const a = R() * Math.PI * 2, sp = rr(0.5, ev.r);
          this.smoke.emit(ev.x + Math.cos(a) * rr(0, ev.r * 0.5), rr(0.4, 1.2), ev.z + Math.sin(a) * rr(0, ev.r * 0.5), Math.cos(a) * sp, rr(1.5, 4.5), Math.sin(a) * sp, rr(1.2, 2.4), rr(3, 5.5), 0);
        }
        const d = Math.hypot(ev.x - this.sim.player.x, ev.z - this.sim.player.z);
        this.shake = Math.max(this.shake, (big ? 0.35 : 0.08) * Math.max(0, 1 - d / 30));
      } else if (ev.type === 'death') {
        for (let i = 0; i < 16; i++) {
          const a = R() * Math.PI * 2;
          P.emit(ev.x, rr(0.4, 1.4), ev.z, Math.cos(a) * rr(0.5, 2.5), rr(1, 4), Math.sin(a) * rr(0.5, 2.5), rr(0.4, 0.9), rr(0.3, 0.6), 1);
        }
      } else if (ev.type === 'cast') {
        const id = SPELLS[ev.spell]?.id ?? 'fireball';
        this.gest = { g: GESTURES[SPELL_GESTURE[id] ?? 'thrust'], t: 0, venom: id === 'venom' };
        const p = this.sim.player;
        const hx = p.x + Math.sin(p.yaw) * 0.7, hz = p.z + Math.cos(p.yaw) * 0.7;
        const vk = SPELLS[ev.spell]?.id === 'venom' ? 2 : 0;
        for (let i = 0; i < 14; i++) P.emit(hx, 1.7, hz, rr(-1.5, 1.5), rr(0, 2.5), rr(-1.5, 1.5), rr(0.2, 0.45) * (vk ? 1.8 : 1), rr(0.5, 1.1), vk);
      } else if (ev.type === 'drop') {
        // el objeto sale despedido con un chispazo del color de su rareza
        for (let i = 0; i < 10 + ev.rarity * 10; i++) {
          const a = R() * Math.PI * 2;
          P.emit(ev.x, 0.8, ev.z, Math.cos(a) * rr(0.5, 2.5), rr(2, 6), Math.sin(a) * rr(0.5, 2.5), rr(0.4, 0.9), rr(0.15, 0.3), 1);
        }
        if (ev.rarity >= 2) this.flashes.push({ x: ev.x, y: 1.5, z: ev.z, t: 0, dur: 0.5, power: ev.rarity === 3 ? 120 : 50 });
        this.shocks.push({ x: ev.x, z: ev.z, r: 1.2 + ev.rarity * 0.5, t: 0, dur: 0.3 });
      } else if (ev.type === 'pickup') {
        const p = this.sim.player;
        for (let i = 0; i < 14; i++) P.emit(p.x + rr(-0.4, 0.4), rr(0.3, 1.8), p.z + rr(-0.4, 0.4), rr(-0.5, 0.5), rr(1, 3), rr(-0.5, 0.5), rr(0.3, 0.6), rr(0.12, 0.25), 1);
      } else if (ev.type === 'playerHit') {
        this.shake = Math.max(this.shake, 0.18);
      }
    }
  }

  /** Sincroniza los objetos visuales con la simulación. */
  sync(dt: number): void {
    this.time += dt;
    const sim = this.sim, P = this.particles, D = this.decals, t = this.time;
    const S = this.smoke, G = this.glows, F = this.flames, B = this.blasts;
    this.animatePlayer(dt);
    D.begin(t); G.begin(t); F.begin(t); B.begin(t);
    (this.rocks.material as THREE.ShaderMaterial).uniforms.uTime.value = t;
    D.add(DECAL.SHADOW, sim.player.x, sim.player.z, 2.2, 2.2, 0, 1, 0, 0.02);

    // --- enemigos ---
    const counts = [0, 0];
    let bars = 0, n = 0;
    const C = this.crowd, seen = new Set<number>();
    for (const e of sim.enemies) {
      const k = e.kind;
      if (!C && counts[k] >= 48) continue;
      const die = e.dead ? Math.min(1, e.deathT / 0.6) : 0;
      const f = e.flash > 0 ? 1 : 0;
      if (C) {
        if (n >= 96) continue;
        // golpe recibido: se mezcla la animación de impacto encima de la que toque
        let h = this.hitT.get(e.id);
        if (!h) { h = { flash: 0, t: 9 }; this.hitT.set(e.id, h); }
        if (e.flash > h.flash + 1e-4) h.t = 0; else h.t += dt;
        h.flash = e.flash; seen.add(e.id);
        const sc = k ? 1.4 : 1;
        let pose: Pose;
        if (e.dead) {
          pose = { clip: 'death', t: e.deathT };
        } else if (e.atk) {
          // atkT baja hasta 0 en el momento del golpe y vuelve a 1: la animación se cuadra para que el garfio llegue entonces
          const t = e.atkT <= ATTACK_HIT ? ATTACK_HIT - e.atkT : ATTACK_HIT + (1 - e.atkT);
          pose = { clip: 'attack', t };
        } else if (e.moving) {
          pose = k ? { clip: 'walk', t: (e.walk / (WALK_STRIDE * sc)) * C.clips.get('walk')!.dur } : { clip: 'jog', t: (e.walk / (JOG_STRIDE * sc)) * C.clips.get('jog')!.dur };
        } else pose = { clip: 'idle', t: this.time + e.id * 0.37 };
        const hd = C.clips.get('hit')!.dur;
        if (!e.dead && h.t < hd) { pose.clip2 = 'hit'; pose.t2 = h.t; pose.w2 = Math.sin(Math.PI * Math.min(1, h.t / hd)) * 0.85; }
        C.set(n, pose);
        // al final de la muerte el cuerpo se hunde en el suelo
        const sink = e.dead ? Math.max(0, e.deathT - (DEATH_TIME - 0.6)) / 0.6 : 0;
        this.q.setFromAxisAngle(this.Y, e.yaw);
        this.m4.compose(this.v.set(e.x, -sink * 0.6, e.z), this.q, this.v2.set(sc, sc, sc));
        C.mesh.setMatrixAt(n, this.m4);
        const tint = k ? [1.25, 0.82, 0.8] : [1, 1, 1];
        // envenenado: tono verdoso que late
        const pz = e.poison > 0 && !e.dead ? Math.min(1, e.poison) * (0.75 + 0.25 * Math.sin(this.time * 6 + e.id)) : 0;
        C.mesh.setColorAt(n, this.col.setRGB(tint[0] * (1 - 0.45 * pz) + f * 2.5, tint[1] * (1 + 0.35 * pz) + f * 1.2, tint[2] * (1 - 0.4 * pz) + f * 0.4));
        if (pz > 0 && R() < 0.12) P.emit(e.x + rr(-0.3, 0.3), rr(0.8, 1.8) * sc, e.z + rr(-0.3, 0.3), rr(-0.2, 0.2), rr(0.3, 0.8), rr(-0.2, 0.2), rr(0.8, 1.4), rr(0.7, 1.2), 2);
        n++;
      } else {
        const i = counts[k];
        const hop = e.dead ? 0 : Math.abs(Math.sin(e.walk * 2.6)) * 0.12;
        const lunge = !e.dead && e.atkT < 0.25 ? Math.sin((e.atkT / 0.25) * Math.PI) * 0.35 : 0;
        this.e.set(0.08 + lunge + die * 1.4, e.yaw, Math.sin(e.walk * 2.6) * 0.07, 'YXZ');
        this.q.setFromEuler(this.e);
        const sc = 1 - die * 0.35;
        this.m4.compose(this.v.set(e.x, hop - die * 0.3, e.z), this.q, this.v2.set(sc, sc, sc));
        this.enemyMesh[k].setMatrixAt(i, this.m4);
        this.enemyMesh[k].setColorAt(i, this.col.setRGB(1 + f * 2.5 - die * 0.7, 1 + f * 1.2 - die * 0.8, 1 + f * 0.4 - die * 0.8));
      }
      counts[k]++;
      if (!e.dead) {
        D.add(DECAL.SHADOW, e.x, e.z, e.radius * 3.4, e.radius * 3.4, 0, 1, 0, 0.02);
        if (e.hp < e.maxHp && bars < 48) {
          const w = (k ? 1.5 : 1.0) * Math.max(0.02, e.hp / e.maxHp);
          this.v.set(-(k ? 0.75 : 0.5), 0, 0).applyQuaternion(this.camera.quaternion);
          this.m4.compose(this.v.add(this.v2.set(e.x, k ? 3.2 : 2.3, e.z)), this.camera.quaternion, this.v2.set(w, 1, 1));
          this.hpBars.setMatrixAt(bars++, this.m4);
        }
      }
    }
    if (C) {
      C.commit(n);
      for (const id of this.hitT.keys()) if (!seen.has(id)) this.hitT.delete(id);
    }
    for (const m of this.enemyMesh) {
      const k = this.enemyMesh.indexOf(m);
      m.count = counts[k]; m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.hpBars.count = bars; this.hpBars.instanceMatrix.needsUpdate = true;

    // --- zonas ardiendo (cráteres, rastro del muro, impactos) ---
    for (const z of sim.zones) {
      if (z.kind === 'poison') {
        // charco de veneno: crece al caer, burbujea y suelta vapor
        const fade = Math.min(1, (z.life - z.t) / 1.2), grow = 1 - Math.pow(1 - Math.min(1, z.t / 0.3), 3);
        D.add(DECAL.VENOM, z.ax, z.az, z.r * 2.5 * grow, z.r * 2.3 * grow, z.seed * 6.28, fade, z.seed, 0.034 + (z.id % 7) * 0.002);
        D.add(DECAL.VGLOW, z.ax, z.az, z.r * 4, z.r * 4, 0, fade * 0.45, 0, 0.045);
        const n = this.take('z' + z.id, 9 * fade, dt);
        for (let i = 0; i < n; i++) {
          const a = R() * Math.PI * 2, d = Math.sqrt(R()) * z.r * 0.8;
          const x = z.ax + Math.cos(a) * d, zz = z.az + Math.sin(a) * d;
          if (R() < 0.35) P.emit(x, 0.1, zz, rr(-0.3, 0.3), rr(0.8, 2), rr(-0.3, 0.3), rr(0.3, 0.6), rr(0.08, 0.16), 3);
          else P.emit(x, 0.15, zz, rr(-0.2, 0.2), rr(0.3, 0.9), rr(-0.2, 0.2), rr(1.2, 2.2), rr(1.2, 2.2), 2);
        }
        if (R() < 0.15 * fade) F.add(z.ax + rr(-0.5, 0.5) * z.r, z.az + rr(-0.5, 0.5) * z.r, 0.7, rr(0.4, 0.8), 0.25 * fade, z.id + R(), 0, true);
        continue;
      }
      const fade = 1 - z.t / z.life, lit = Math.min(1, fade * 2.5), grow = Math.min(1, z.t / 0.25);
      const len = Math.hypot(z.bx - z.ax, z.bz - z.az), line = len > 0.01;
      const cx = (z.ax + z.bx) / 2, cz = (z.az + z.bz) / 2;
      const yaw = line ? Math.atan2(-(z.bz - z.az), z.bx - z.ax) : z.seed * 6.28;
      D.add(DECAL.SCORCH, cx, cz, len + z.r * 2.3, z.r * (line ? 3.2 : 2.3), yaw, fade, z.seed, 0.03 + (z.id % 7) * 0.002, line ? 0 : 1);
      D.add(DECAL.GLOW, cx, cz, len + z.r * 4.5, z.r * 4.5, yaw, lit * (line ? 0.5 : 0.8), 0, 0.045);
      // lenguas de fuego fijas en la zona
      const nfl = line ? 2 : z.kind === 'crater' ? 5 : 2;
      for (let i = 0; i < nfl; i++) {
        const k = z.id * 7.13 + i * 3.71;
        let x: number, zz: number;
        if (line) { const u = (i + 0.2 + h01(k) * 0.6) / nfl; x = z.ax + (z.bx - z.ax) * u; zz = z.az + (z.bz - z.az) * u + (h01(k + 1) - 0.5) * z.r; }
        else { const a = h01(k) * 6.28, d = (0.25 + 0.6 * Math.sqrt(h01(k + 1))) * z.r; x = z.ax + Math.cos(a) * d; zz = z.az + Math.sin(a) * d; }
        const hgt = (line ? 2.3 : z.kind === 'crater' ? 2.1 : 1.4) * (0.7 + 0.7 * h01(k + 2)) * (0.35 + 0.65 * lit) * grow;
        F.add(x, zz, hgt * 1.5, hgt, lit * 0.6, k);
      }
      const n = this.take('z' + z.id, (line ? 34 : 40) * lit, dt);
      for (let i = 0; i < n; i++) {
        const u = R(), a = R() * Math.PI * 2, d = Math.sqrt(R()) * z.r * 0.85;
        const x = z.ax + (z.bx - z.ax) * u + Math.cos(a) * d, zz = z.az + (z.bz - z.az) * u + Math.sin(a) * d;
        if (R() < 0.3) P.emit(x, 0.2, zz, rr(-0.6, 0.6), rr(3, 6.5), rr(-0.6, 0.6), rr(0.6, 1.3), rr(0.2, 0.4), 1);
        else P.emit(x, 0.15, zz, rr(-0.4, 0.4), rr(1.6, 3.8), rr(-0.4, 0.4), rr(0.45, 1.0), rr(1.3, 2.4), 0);
      }
      if (R() < (line ? 0.04 : 0.12) * lit) S.emit(cx + rr(-1, 1) * (len / 2 + z.r * 0.5), rr(0.8, 1.6), cz + rr(-1, 1) * z.r * 0.5, rr(-0.3, 0.3), rr(1.2, 2.2), rr(-0.3, 0.3), rr(1.6, 2.8), rr(2.5, 4.5), 0);
    }
    this.acc.forEach((_, k) => { if (k[0] === 'z' && !sim.zones.some((z) => 'z' + z.id === k)) this.acc.delete(k); });

    // --- muros de fuego ---
    for (const w of sim.walls) {
      const fade = Math.max(0, Math.min(1, w.dist / 1.2, (w.maxDist - w.dist) / 1.5));
      const px = -w.dz, pz = w.dx;
      for (let k = 0; k < 15; k++) {
        const l = ((k / 14) * 2 - 1) * w.halfW;
        const back = (k % 2) * 0.55;
        const hgt = (k % 2 ? 2.9 : 4.3) + Math.sin(k * 2.4 + w.id + t * 2.2) * 0.6;
        F.add(w.x + px * l - w.dx * back, w.z + pz * l - w.dz * back, k % 2 ? 2.4 : 3, hgt * (0.5 + 0.5 * fade), fade * 0.8, w.id * 3.1 + k * 1.7);
      }
      const wyaw = Math.atan2(-pz, px);
      D.add(DECAL.GLOW, w.x, w.z, w.halfW * 2 + 7, 8, wyaw, fade, 0, 0.05);
      D.add(DECAL.LAVA, w.x - w.dx * 0.2, w.z - w.dz * 0.2, w.halfW * 2 + 1.2, 1.7, wyaw, fade, w.id * 0.37, 0.055);
      for (const l of [-0.6, 0, 0.6]) G.add(w.x + px * l * w.halfW, 1.6, w.z + pz * l * w.halfW, 6.5, 1, 0.42, 0.08, 0.3 * fade);
      const n = this.take('w' + w.id, 150 * fade, dt);
      for (let k = 0; k < n; k++) {
        const l = rr(-w.halfW, w.halfW), x = w.x + px * l + rr(-0.4, 0.4), z = w.z + pz * l + rr(-0.4, 0.4);
        if (R() < 0.3) P.emit(x, rr(0.5, 3), z, w.dx * 2 + rr(-1.5, 1.5), rr(4, 9), w.dz * 2 + rr(-1.5, 1.5), rr(0.6, 1.3), rr(0.2, 0.4), 1);
        else P.emit(x, rr(0.1, 1.6), z, w.dx * 3 + rr(-0.5, 0.5), rr(2.5, 6.5), w.dz * 3 + rr(-0.5, 0.5), rr(0.3, 0.7), rr(1.4, 2.6), 0);
      }
      if (R() < 0.35 * fade) { const l = rr(-w.halfW, w.halfW); S.emit(w.x + px * l - w.dx, rr(2, 3.5), w.z + pz * l - w.dz, -w.dx, rr(1.5, 3), -w.dz, rr(1.5, 2.6), rr(3, 5), 0); }
    }

    // --- tornados ---
    let rocks = 0;
    this.tornadoPool.forEach((m, i) => {
      const tw = sim.tornados[i];
      m.visible = !!tw;
      if (!tw) return;
      const fade = Math.max(0, Math.min(1, tw.t / 0.5, (tw.life - tw.t) / 0.7));
      m.position.set(tw.x, 0, tw.z);
      m.scale.set(0.3 + 0.7 * fade, 0.4 + 0.6 * fade, 0.3 + 0.7 * fade);
      m.children.forEach((c, k) => {
        const u = ((c as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
        u.uTime.value = t; u.uAlpha.value = [0.7, 0.95, 1.2][k] * fade;
      });
      D.add(DECAL.SCORCH, tw.x, tw.z, 3.6, 3.6, t, 0.5, 0.3, 0.03, 0);
      D.add(DECAL.GLOW, tw.x, tw.z, 11, 11, 0, fade, 0, 0.05);
      D.add(DECAL.LAVA, tw.x, tw.z, 2.6, 2.6, -t * 3, fade * 0.9, 0.5, 0.055);
      G.add(tw.x, 0.8, tw.z, 5, 1, 0.5, 0.1, 0.5 * fade);
      G.add(tw.x, 3.6, tw.z, 8.5, 1, 0.4, 0.08, 0.22 * fade);
      const n = this.take('t' + tw.id, 130 * fade, dt);
      for (let k = 0; k < n; k++) {
        const h = Math.pow(R(), 0.8) * 6.6, rad = 0.32 + h * 0.28, a = R() * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a), sp = 7 + h;
        P.emit(tw.x + ca * rad, h, tw.z + sa * rad, -sa * sp, rr(1.5, 4), ca * sp, rr(0.18, 0.4), rr(1.1, 2.3), 0);
      }
      const ne = this.take('te' + tw.id, 55 * fade, dt);
      for (let k = 0; k < ne; k++) {
        const a = R() * Math.PI * 2, rad = rr(0.6, 2.4), ca = Math.cos(a), sa = Math.sin(a);
        // ascuas que giran y salen despedidas; polvo arrastrado por el suelo hacia el vórtice
        P.emit(tw.x + ca * rad, rr(0.3, 6), tw.z + sa * rad, -sa * rr(5, 9) + ca * 2, rr(2, 6), ca * rr(5, 9) + sa * 2, rr(0.5, 1.1), rr(0.22, 0.42), 1);
        if (k % 3 === 0) S.emit(tw.x + ca * 3.2, 0.3, tw.z + sa * 3.2, -ca * 3 - sa * 4, rr(0.3, 1.2), -sa * 3 + ca * 4, rr(0.8, 1.4), rr(2, 3.5), 0);
      }
      if (R() < 0.3 * fade) S.emit(tw.x + rr(-1, 1), rr(5, 7), tw.z + rr(-1, 1), rr(-1, 1), rr(1.5, 3), rr(-1, 1), rr(1.5, 2.5), rr(3.5, 6), 0);
      // escombros incandescentes en órbita
      for (let k = 0; k < 6 && rocks < 32; k++) {
        const hgt = (k * 1.07 + t * (0.9 + k * 0.13)) % 6, a = t * (4.5 - k * 0.35) + k * 2.1, rad = 0.7 + hgt * 0.36;
        this.e.set(t * 4 + k, t * 3, k);
        const sc = (0.1 + 0.05 * (k % 3)) * fade;
        this.m4.compose(this.v.set(tw.x + Math.cos(a) * rad, hgt + 0.2, tw.z + Math.sin(a) * rad), this.q.setFromEuler(this.e), this.v2.setScalar(sc));
        this.rocks.setMatrixAt(rocks++, this.m4);
      }
    });

    // --- hidras ---
    for (const h of this.hydra.update(sim.hydras, t, { P, G, F })) {
      const V = h.venom;
      // erupción al aparecer (de lava o de veneno)
      for (let k = 0; k < 70; k++) {
        const a = R() * Math.PI * 2, d = rr(0, 1.6);
        if (k % 3 === 0) P.emit(h.x + Math.cos(a) * d, 0.2, h.z + Math.sin(a) * d, Math.cos(a) * rr(1, 6), rr(5, 13), Math.sin(a) * rr(1, 6), rr(0.7, 1.5), V ? rr(0.15, 0.3) : rr(0.25, 0.5), V ? 3 : 1);
        else P.emit(h.x + Math.cos(a) * d, 0.2, h.z + Math.sin(a) * d, Math.cos(a) * rr(0.5, 3), rr(3, 9) * (V ? 0.5 : 1), Math.sin(a) * rr(0.5, 3), rr(0.4, 0.9) * (V ? 2 : 1), rr(1.5, 3), V ? 2 : 0);
      }
      for (let k = 0; k < 8; k++) { const a = R() * 6.28; S.emit(h.x + Math.cos(a), 0.6, h.z + Math.sin(a), Math.cos(a) * 3, rr(1.5, 4), Math.sin(a) * 3, rr(1.4, 2.4), rr(3, 5), 0); }
      this.shocks.push({ x: h.x, z: h.z, r: 3.4, t: 0, dur: 0.45 });
      if (!V) this.booms.push({ x: h.x, z: h.z, r: 2.4, t: 0, dur: 0.55, seed: R() });
      this.flashes.push({ x: h.x, y: 1.5, z: h.z, t: 0, dur: 0.5, power: V ? 160 : 220, venom: V });
      this.shake = Math.max(this.shake, 0.22);
    }
    for (const h of sim.hydras) {
      const V = h.venom;
      const rise = Math.min(1, h.t / 0.6) * Math.min(1, Math.max(0, (h.life - h.t) / 0.6));
      D.add(DECAL.SCORCH, h.x, h.z, 6.6, 6.6, h.id, rise * (V ? 0.6 : 1), (h.id % 10) / 10, 0.03, 0);
      if (V) {
        D.add(DECAL.VGLOW, h.x, h.z, 12, 12, 0, rise * 0.7, 0, 0.045);
        D.add(DECAL.VENOM, h.x, h.z, 5.2 * rise, 5.2 * rise, h.id * 1.3, 1, (h.id % 7) / 7, 0.055);
        G.add(h.x, 0.6, h.z, 6, 0.3, 1, 0.1, 0.14 * rise);
      } else {
        D.add(DECAL.GLOW, h.x, h.z, 12, 12, 0, rise * 0.8, 0, 0.045);
        D.add(DECAL.LAVA, h.x, h.z, 4.6 * rise, 4.6 * rise, h.id * 1.3, 1, (h.id % 7) / 7, 0.055);
        G.add(h.x, 0.6, h.z, 6, 1, 0.4, 0.08, 0.16 * rise);
      }
      const nb = this.take('h' + h.id, (V ? 20 : 34) * rise, dt);
      for (let k = 0; k < nb; k++) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 1.9;
        if (V) {
          if (k % 3 === 0) P.emit(h.x + Math.cos(a) * d, 0.1, h.z + Math.sin(a) * d, rr(-0.4, 0.4), rr(1, 2.5), rr(-0.4, 0.4), rr(0.3, 0.6), rr(0.1, 0.2), 3);
          else P.emit(h.x + Math.cos(a) * d, 0.1, h.z + Math.sin(a) * d, rr(-0.2, 0.2), rr(0.4, 1.2), rr(-0.2, 0.2), rr(1.2, 2.2), rr(1.4, 2.4), 2);
        } else if (k % 4 === 0) P.emit(h.x + Math.cos(a) * d, 0.1, h.z + Math.sin(a) * d, rr(-0.8, 0.8), rr(3, 7), rr(-0.8, 0.8), rr(0.6, 1.2), rr(0.2, 0.4), 1);
        else P.emit(h.x + Math.cos(a) * d, 0.1, h.z + Math.sin(a) * d, 0, rr(1.5, 3.2), 0, rr(0.3, 0.7), rr(1, 1.9), 0);
      }
      for (let k = 0; k < 6; k++) { const a = h.id + k * 1.05, d = 1.5 + h01(h.id + k) * 0.5; F.add(h.x + Math.cos(a) * d, h.z + Math.sin(a) * d, 1.1, (1.1 + h01(k + h.id * 2) * 0.9) * rise * (V ? 0.7 : 1), rise * (V ? 0.7 : 1), h.id + k * 2.3, 0, V); }
    }

    // --- proyectiles ---
    let orbs = 0;
    for (const q of sim.projectiles) {
      if (q.kind === 'meteor') {
        const u = q.t / q.dur;
        if (rocks < 32) {
          this.e.set(t * 5 + q.id, t * 3, q.id);
          this.m4.compose(this.v.set(q.x, q.y, q.z), this.q.setFromEuler(this.e), this.v2.setScalar(q.big ? 2.6 : 0.85));
          this.rocks.setMatrixAt(rocks++, this.m4);
        }
        // estela: viene de arriba a la derecha y por detrás
        const dx = (q.sx - q.tx) / q.dur, dy = q.sy / q.dur, dz = (q.sz - q.tz) / q.dur;
        for (let k = 0; k < 7; k++) {
          const b = R() * 0.07;
          P.emit(q.x + dx * b + rr(-0.35, 0.35), q.y + dy * b + rr(-0.35, 0.35), q.z + dz * b + rr(-0.35, 0.35), dx * 0.12 + rr(-1, 1), dy * 0.12 + rr(-1, 1), dz * 0.12 + rr(-1, 1), rr(0.25, 0.6), rr(1.6, 3.4) * (1 - b * 6), 0);
        }
        if (R() < 0.7) P.emit(q.x, q.y, q.z, rr(-3, 3), rr(-2, 3), rr(-3, 3), rr(0.4, 0.9), rr(0.2, 0.4), 1);
        if (R() < 0.5) S.emit(q.x + dx * 0.05, q.y + dy * 0.05, q.z + dz * 0.05, rr(-0.5, 0.5), rr(-0.5, 0.5), rr(-0.5, 0.5), rr(0.9, 1.6), rr(2, 3.5), 0);
        G.add(q.x, q.y, q.z, q.big ? 14 : 5.5, 1, 0.5, 0.12, 0.75);
        if (q.big) for (let k = 0; k < 10; k++) P.emit(q.x + rr(-1.2, 1.2), q.y + rr(-1.2, 1.2), q.z + rr(-1.2, 1.2), dx * 0.1 + rr(-2, 2), dy * 0.1 + rr(-2, 2), dz * 0.1 + rr(-2, 2), rr(0.4, 0.9), rr(3, 6), 0);
        G.add(q.x, q.y, q.z, 2, 1, 0.9, 0.6, 0.9);
        D.add(DECAL.RING, q.tx, q.tz, q.r * 2, q.r * 2, 0, 0.3 + 0.7 * u, 0, 0.05);
        D.add(DECAL.GLOW, q.tx, q.tz, q.r * 3.4, q.r * 3.4, 0, u * u, 0, 0.05);
      } else if (q.kind === 'venombolt') {
        // escupitajo de veneno: gota verde con estela de vapor y goteo
        if (orbs < 64) {
          const pulse = 1 + 0.15 * Math.sin(t * 30 + q.id);
          this.m4.compose(this.v.set(q.x, q.y, q.z), this.q.identity(), this.v2.set(0.2 * pulse, 0.2 / pulse, 0.2 * pulse));
          this.orbs.setColorAt(orbs, this.col.setRGB(0.45, 1, 0.2));
          this.orbs.setMatrixAt(orbs++, this.m4);
        }
        G.add(q.x, q.y, q.z, 2.6, 0.3, 1, 0.1, 0.75);
        G.add(q.x, q.y, q.z, 1, 0.75, 1, 0.5, 0.9);
        D.add(DECAL.VGLOW, q.x, q.z, 4, 4, 0, 0.5 / (1 + q.y * 0.4), 0, 0.05);
        const vx = (q.tx - q.sx) / q.dur, vz = (q.tz - q.sz) / q.dur;
        for (let k = 0; k < 3; k++) P.emit(q.x - vx * R() * 0.04, q.y, q.z - vz * R() * 0.04, vx * 0.15 + rr(-0.5, 0.5), rr(-0.2, 0.6), vz * 0.15 + rr(-0.5, 0.5), rr(0.4, 0.8), rr(0.5, 0.9), 2);
        if (R() < 0.5) P.emit(q.x, q.y, q.z, vx * 0.2, -1, vz * 0.2, 0.6, rr(0.08, 0.15), 3);
      } else if (orbs < 64) {
        const fb = q.kind === 'fireball';
        this.orbs.setColorAt(orbs, this.col.setRGB(1, 1, 1));
        const s = fb ? (q.gen ? 0.22 : 0.36) : 0.22, pulse = 1 + 0.12 * Math.sin(t * 40 + q.id);
        this.m4.compose(this.v.set(q.x, q.y, q.z), this.q.identity(), this.v2.setScalar(s * pulse));
        this.orbs.setMatrixAt(orbs++, this.m4);
        G.add(q.x, q.y, q.z, (fb ? 4.2 : 2.6) * pulse, 1, 0.48, 0.1, 0.8);
        G.add(q.x, q.y, q.z, fb ? 1.7 : 1.1, 1, 0.9, 0.55, 1);
        D.add(DECAL.GLOW, q.x, q.z, fb ? 7 : 4, fb ? 7 : 4, 0, 0.6 / (1 + q.y * 0.4), 0, 0.05);
        const vx = (q.tx - q.sx) / q.dur, vz = (q.tz - q.sz) / q.dur;
        const n = fb ? 7 : 3;
        for (let k = 0; k < n; k++) {
          const b = R() * 0.045;
          P.emit(q.x - vx * b + rr(-0.12, 0.12), q.y + rr(-0.12, 0.12), q.z - vz * b + rr(-0.12, 0.12), vx * 0.25 + rr(-0.8, 0.8), rr(-0.3, 1.2), vz * 0.25 + rr(-0.8, 0.8), rr(0.18, 0.42), s * rr(3, 5), 0);
        }
        if (fb && R() < 0.6) P.emit(q.x, q.y, q.z, rr(-2, 2), rr(0, 3), rr(-2, 2), rr(0.4, 0.8), rr(0.18, 0.35), 1);
        if (fb && R() < 0.3) S.emit(q.x - vx * 0.05, q.y, q.z - vz * 0.05, rr(-0.3, 0.3), rr(0.2, 0.8), rr(-0.3, 0.3), rr(0.6, 1), rr(1.4, 2.2), 0);
      }
    }
    this.orbs.count = orbs; this.orbs.instanceMatrix.needsUpdate = true;
    if (this.orbs.instanceColor) this.orbs.instanceColor.needsUpdate = true;
    this.rocks.count = rocks; this.rocks.instanceMatrix.needsUpdate = true;
    for (const s of sim.storms) {
      if (s.spawned < METEOR_COUNT) {
        D.add(DECAL.RING, s.x, s.z, s.r * 2, s.r * 2, 0, 0.55 + 0.25 * Math.sin(t * 9), 0, 0.045);
        D.add(DECAL.GLOW, s.x, s.z, s.r * 2.6, s.r * 2.6, 0, 0.35, 0, 0.04);
      }
    }
    // conjuro en la mano
    // --- botín y arma equipada ---
    this.loot.update(sim.drops, t, (x, y, z, sz, r, g, b, a) => G.add(x, y, z, sz, r, g, b, a));
    const wp = sim.gear.weapon;
    if ((wp?.id ?? 0) !== this.weaponId) {
      this.weaponId = wp?.id ?? 0;
      // la hoja brilla con el color de la rareza (sin arma: el brillo naranja original)
      const c = wp && wp.rarity > 0 ? new THREE.Color(RARITY_COLOR[wp.rarity]) : null;
      this.swordMats.forEach((m, i) => m.emissive.copy(c && this.swordBase[i].getHex() !== 0 ? c : this.swordBase[i]));
    }
    if (wp && wp.rarity >= 2) {
      this.swordTip.getWorldPosition(this.v);
      const c = new THREE.Color(RARITY_COLOR[wp.rarity]);
      G.add(this.v.x, this.v.y, this.v.z, wp.rarity === 3 ? 2.2 : 1.4, c.r, c.g, c.b, 0.35);
      if (wp.rarity === 3 && R() < 0.5) P.emit(this.v.x + rr(-0.3, 0.3), this.v.y + rr(-0.2, 0.2), this.v.z + rr(-0.3, 0.3), rr(-0.3, 0.3), rr(0.4, 1.2), rr(-0.3, 0.3), rr(0.3, 0.6), rr(0.1, 0.2), wp.power === 'toxic' ? 3 : 1);
    }
    const hb = this.bones.get('RightHand');
    if (this.gest && hb && this.gw > 0.02) {
      const c = this.gw, ven = this.gest.venom;
      hb.bone.getWorldPosition(this.hand);
      // el conjuro brilla en la palma y suelta chispas mientras dura el gesto
      if (ven) G.add(this.hand.x, this.hand.y, this.hand.z, 2.4 * c, 0.35, 1, 0.12, 0.85 * c);
      else G.add(this.hand.x, this.hand.y, this.hand.z, 2.4 * c, 1, 0.55, 0.15, 0.85 * c);
      G.add(this.hand.x, this.hand.y, this.hand.z, 0.8 * c, 1, 0.95, 0.7, c);
      if (R() < 0.8 * c) P.emit(this.hand.x + rr(-0.08, 0.08), this.hand.y + rr(-0.08, 0.08), this.hand.z + rr(-0.08, 0.08), rr(-0.6, 0.6), rr(0.2, 1.4), rr(-0.6, 0.6), rr(0.15, 0.35), ven ? rr(0.3, 0.6) : rr(0.25, 0.5), ven ? 2 : 0);
    }

    // --- explosiones ---
    for (const b of this.booms) {
      b.t += dt;
      const u = b.t / b.dur;
      if (u >= 1) continue;
      const e = 1 - Math.pow(1 - u, 3);
      B.add(b.x, b.r * 0.25 * e, b.z, b.r * (0.2 + 0.55 * e), u, b.seed, 0.42);
      B.add(b.x, b.r * (0.4 + 0.8 * e), b.z, b.r * (0.12 + 0.34 * e), Math.min(1, u * 1.25), b.seed + 3, 0.45);
      G.add(b.x, b.r * 0.5, b.z, b.r * 4.5 * (0.5 + 0.5 * e), 1, 0.55, 0.16, (1 - u) * (1 - u) * 0.42);
    }
    this.booms = this.booms.filter((b) => b.t < b.dur);

    // --- ondas de choque y destellos ---
    for (const s of this.shocks) {
      s.t += dt;
      const u = s.t / s.dur;
      if (u < 1) D.add(DECAL.SHOCK, s.x, s.z, s.r * 2.4 * u, s.r * 2.4 * u, 0, 1 - u, 0, 0.06);
    }
    this.shocks = this.shocks.filter((s) => s.t < s.dur);
    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter((f) => f.t < f.dur);
    const src: { x: number; y: number; z: number; p: number; v?: boolean }[] = this.flashes.map((f) => ({ x: f.x, y: f.y, z: f.z, p: f.power * (1 - f.t / f.dur), v: f.venom }));
    const fl = 0.85 + 0.15 * Math.sin(t * 17) * Math.sin(t * 7.3);
    for (const h of sim.hydras) src.push({ x: h.x, y: 2.2, z: h.z, p: (h.venom ? 50 : 70) * fl, v: h.venom });
    for (const tw of sim.tornados) src.push({ x: tw.x, y: 2.5, z: tw.z, p: 110 * fl });
    for (const w of sim.walls) src.push({ x: w.x, y: 1.8, z: w.z, p: 120 * fl });
    for (const z of sim.zones) if (z.kind === 'crater') src.push({ x: z.ax, y: 1.2, z: z.az, p: 40 * fl * (1 - z.t / z.life) });
    src.sort((a, b) => b.p - a.p);
    this.fireLights.forEach((l, i) => {
      const s = src[i];
      l.intensity = s ? s.p : 0;
      if (s) { l.position.set(s.x, s.y, s.z); l.color.setHex(s.v ? 0x6aff2a : 0xff6a1a); }
    });
    // la luz del personaje se pone del lado de la cámara para que se le vea la espalda en tercera persona
    if (this.mode === 'tp') this.torch.position.set(sim.player.x - Math.sin(this.camYaw) * 1.6, 2.9, sim.player.z - Math.cos(this.camYaw) * 1.6);
    else this.torch.position.set(sim.player.x, 3.2, sim.player.z + 0.8);
    this.torch.intensity = 55 * (0.92 + 0.08 * Math.sin(t * 11));

    if (this.cave) this.cave.update(dt, this.time, this.camera.position, this.v.set(this.sim.player.x, 0, this.sim.player.z), this.debugCam ? 0 : this.mode === 'tp' ? 1.6 : 3.6, F, P, this.mode === 'tp');
    D.end(); G.end(); F.end(); B.end();
    P.update(dt); S.update(dt);

    // --- cámara ---
    if (this.focus) this.camTarget.set(this.focus.x, 0, this.focus.z);
    else {
      this.camTarget.x = THREE.MathUtils.damp(this.camTarget.x, sim.player.x, 8, dt);
      this.camTarget.z = THREE.MathUtils.damp(this.camTarget.z, sim.player.z, 8, dt);
    }
    this.shake = Math.max(0, this.shake - dt * 1.4);
    const sx = (R() - 0.5) * this.shake, sy = (R() - 0.5) * this.shake;
    const tp = this.mode === 'tp';
    const fog = this.scene.fog as THREE.Fog;
    fog.near = tp ? 16 : 30; fog.far = tp ? 62 : 72;
    const fov = tp ? (this.camera.aspect < 1 ? 66 : 55) : 34;
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.resize(this.renderer.getPixelRatio()); }
    if (tp) {
      const cp = Math.cos(this.camPitch), dx = Math.sin(this.camYaw) * cp, dy = -Math.sin(this.camPitch), dz = Math.cos(this.camYaw) * cp;
      const ty = 1.85;
      // la cámara se acerca lo necesario para no salirse del pasillo de la calle ni hundirse en el suelo
      let k = this.tpDist;
      if (this.cave) {
        // la cámara no se mete en la roca: se acerca hasta el primer punto donde el relieve corta la línea
        for (let s = 0.4; s < k; s += 0.25) {
          const x = this.camTarget.x - dx * s, y = ty - dy * s, z = this.camTarget.z - dz * s;
          if (this.cave.heightAt(x, z) > y - 0.35 || this.cave.ceilAt(x, z) < y + 0.4) { k = Math.max(0.6, s - 0.3); break; }
        }
      } else {
      const zMin = -(STREET.z + 0.75), zMax = STREET.z + 0.35, xMax = STREET.x + 14.5;
      const lim = (o: number, d: number, lo: number, hi: number) => { if (d > 1e-5) k = Math.min(k, Math.max(0.6, (o - lo) / d)); else if (d < -1e-5) k = Math.min(k, Math.max(0.6, (o - hi) / d)); };
      lim(this.camTarget.z, dz, zMin, zMax); lim(this.camTarget.x, dx, -xMax, xMax);
      }
      // sin hundirse en el suelo
      if (dy > 1e-5) k = Math.min(k, Math.max(0.6, (ty - 0.35) / dy));
      this.camera.position.set(this.camTarget.x - dx * k + sx, ty - dy * k + sy, this.camTarget.z - dz * k);
      this.camera.lookAt(this.camTarget.x + dx * 4 + sx, ty + dy * 4 + sy, this.camTarget.z + dz * 4);
    } else {
      const cd = this.camDist * this.zoom;
      this.camera.position.set(this.camTarget.x + sx, cd * 0.8 + sy, this.camTarget.z + cd * 0.6);
      this.camera.lookAt(this.camTarget.x + sx, 1 + sy, this.camTarget.z);
    }
    if (this.debugCam) { // cámara fija para capturas de prueba
      const d = this.debugCam;
      this.camera.position.set(d[0], d[1], d[2]); this.camera.lookAt(d[3], d[4], d[5]);
    }
    this.particles.setGain(tp ? 0.5 : 1);
    this.sky.position.copy(this.camera.position);
    this.flames.cam.copy(this.camera.position);
  }

  /** Gira la cámara de tercera persona (radianes). */
  orbit(dyaw: number, dpitch: number): void {
    this.camYaw += dyaw;
    this.camPitch = Math.max(-0.12, Math.min(1.05, this.camPitch + dpitch));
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
    const ps = (h * pixelRatio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) * 0.5;
    this.particles.setScale(ps); this.smoke.setScale(ps);
  }

  /** Punto del suelo (y=0) bajo una posición de pantalla. */
  groundPoint(clientX: number, clientY: number): { x: number; z: number } | null {
    this.v.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1, 0.5);
    this.ray.setFromCamera(new THREE.Vector2(this.v.x, this.v.y), this.camera);
    const o = this.ray.ray.origin, d = this.ray.ray.direction;
    // mirando al horizonte el rayo no toca el suelo (o lo toca lejísimos): se toma un punto a 45 m en esa dirección
    const far = 45, h = Math.hypot(d.x, d.z);
    let k = d.y < -1e-4 ? -o.y / d.y : Infinity;
    if (k * h > far) { if (h < 1e-4) return null; k = far / h; }
    return { x: o.x + d.x * k, z: o.z + d.z * k };
  }

  /** Posición en pantalla de un punto del mundo (para pruebas). */
  screenPoint(x: number, y: number, z: number): { x: number; y: number; on: boolean } {
    this.v.set(x, y, z).project(this.camera);
    return { x: (this.v.x + 1) / 2 * window.innerWidth, y: (1 - this.v.y) / 2 * window.innerHeight, on: this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1 };
  }

  info(): { calls: number; triangles: number; particles: number } {
    const r = this.renderer.info.render;
    return { calls: r.calls, triangles: r.triangles, particles: this.particles.alive + this.smoke.alive, cam: { mode: this.mode, yaw: this.camYaw, pitch: this.camPitch } } as any;
  }
}
