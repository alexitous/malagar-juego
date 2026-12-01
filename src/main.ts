import { Hud } from './hud';
import { Sim } from './sim';
import { getCave } from './cave';
import { Minimap } from './minimap';
import { Inventory } from './inventory';
import { Item, Power, Rarity, Slot, makeItem, restoreIds } from './loot';
import { View } from './view';

const params = new URLSearchParams(location.search);
const capture = params.has('capture');
if (params.has('shot')) document.body.classList.add('shot');
const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

const canvas = document.getElementById('game') as HTMLCanvasElement;
// mapa: ?mapa=cueva|calle, o el último elegido
const MAPA = 'malagar.mapa';
const mapa = params.get('mapa') ?? (capture ? 'calle' : localStorage.getItem(MAPA)) ?? 'calle';
const cave = mapa === 'cueva' ? getCave() : null;
let sim = new Sim(Number(params.get('seed') ?? 1), cave);
const view = new View(canvas, sim);
const hud = new Hud(() => sim, touch);
const inv = new Inventory(() => sim);

// el equipo se guarda en el navegador (no en las capturas de prueba)
const SAVE = 'malagar.equipo.v1';
function save(): void {
  if (capture) return;
  try { localStorage.setItem(SAVE, JSON.stringify({ bag: sim.bag, gear: sim.gear })); } catch { /* sin almacenamiento */ }
}
if (!capture) try {
  const d = JSON.parse(localStorage.getItem(SAVE) ?? 'null');
  if (d) {
    const old = new Sim(0); old.bag = d.bag ?? []; old.gear = { ...old.gear, ...(d.gear ?? {}) };
    restoreIds([...old.bag, ...Object.values(old.gear)]);
    sim.inherit(old);
  }
} catch { /* guardado roto: se empieza sin equipo */ }
inv.onChange = save;

function reset(seed = sim.seed, auto = true, keepGear = true): void {
  const pillars = sim.pillars;
  const old = sim;
  sim = new Sim(seed, cave);
  sim.pillars = pillars; // el decorado ya está construido
  if (keepGear) sim.inherit(old); // el equipo se conserva al volver a empezar
  sim.autoSpawn = auto;
  (view as any).sim = sim;
  view.snapCamera();
}
hud.onRetry = () => reset(sim.seed + 1);
const minimap = cave ? new Minimap(cave, document.getElementById('minimap') as HTMLCanvasElement) : null;
if (minimap) minimap.onZone = (n) => hud.zone(n);
hud.setMap(mapa === 'cueva' ? 'Cueva' : 'Calle', () => {
  const next = mapa === 'cueva' ? 'calle' : 'cueva';
  try { localStorage.setItem(MAPA, next); } catch { /* */ }
  const u = new URL(location.href); u.searchParams.set('mapa', next); location.href = u.toString();
});

// ---------- entrada ----------
const keys = new Set<string>();
let mouse = { x: innerWidth / 2, y: innerHeight / 2 };
let movePointer = -1;
let stick: { id: number; ox: number; oy: number } | null = null;
const stickEl = document.getElementById('stick')!;
const knob = stickEl.firstElementChild as HTMLElement;

function castAt(i: number, cx: number, cy: number): void {
  const g = view.groundPoint(cx, cy);
  if (g) sim.cast(i, g.x, g.z);
}
/** Lanza sin apuntar: al enemigo vivo más cercano (mejor si está delante de la cámara) o, si no hay, unos metros por delante. */
function castAuto(i: number): void {
  const p = sim.player, fx = Math.sin(view.camYaw), fz = Math.cos(view.camYaw);
  let best: { x: number; z: number } | null = null, bs = 1e9;
  for (const e of sim.enemies) {
    if (e.dead) continue;
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    if (d > 24) continue;
    const score = d + (dx * fx + dz * fz < 0 ? 30 : 0);
    if (score < bs) { bs = score; best = e; }
  }
  if (best) sim.cast(i, best.x, best.z); else sim.cast(i, p.x + fx * 9, p.z + fz * 9);
}
hud.onPress = (i) => { if (view.mode === 'tp') castAuto(i); };
function setView(mode: 'tp' | 'top'): void { view.mode = mode; hud.help(touch, mode === 'tp'); raw.x = raw.z = 0; }
hud.onView = () => setView(view.mode === 'tp' ? 'top' : 'tp');

const raw = { x: 0, z: 0 };                       // entrada de movimiento tal cual (pantalla): x derecha, z abajo
let drag: { id: number; x: number; y: number; t: number; moved: boolean; mouse: boolean } | null = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { e.preventDefault(); view.tpDist = Math.max(3, Math.min(12, view.tpDist + Math.sign(e.deltaY) * 0.7)); }, { passive: false });
canvas.addEventListener('pointerdown', (e) => {
  const tp = view.mode === 'tp';
  if (e.pointerType === 'mouse') {
    mouse = { x: e.clientX, y: e.clientY };
    if (e.button === 0) { movePointer = e.pointerId; canvas.setPointerCapture(e.pointerId); sim.player.target = view.groundPoint(e.clientX, e.clientY); }
    else if (e.button === 2) {
      if (tp) { drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false, mouse: true }; canvas.setPointerCapture(e.pointerId); }
      else castAt(hud.selected, e.clientX, e.clientY);
    }
    return;
  }
  // táctil: abajo a la izquierda nace el joystick
  if (!stick && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.5) {
    stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    stickEl.style.display = 'block'; stickEl.style.left = e.clientX + 'px'; stickEl.style.top = e.clientY + 'px';
    knob.style.transform = '';
  } else if (tp) {
    // tercera persona: arrastrar gira la cámara; un toque corto lanza el hechizo elegido a ese punto
    if (!drag) { drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false, mouse: false }; canvas.setPointerCapture(e.pointerId); }
  } else castAt(hud.selected, e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  if (drag && drag.id === e.pointerId) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) > 8) drag.moved = true;
    if (drag.moved) { view.orbit(-dx * 0.0055, dy * 0.004); drag.x = e.clientX; drag.y = e.clientY; }
    if (drag.mouse) mouse = { x: e.clientX, y: e.clientY };
    return;
  }
  if (e.pointerType === 'mouse') {
    mouse = { x: e.clientX, y: e.clientY };
    if (movePointer === e.pointerId) sim.player.target = view.groundPoint(e.clientX, e.clientY);
  } else if (stick && stick.id === e.pointerId) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const m = Math.hypot(dx, dy), max = 48;
    if (m > max) { dx *= max / m; dy *= max / m; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    raw.x = dx / max; raw.z = dy / max;
  }
});
function release(e: PointerEvent): void {
  if (movePointer === e.pointerId) movePointer = -1;
  if (drag && drag.id === e.pointerId) {
    if (!drag.moved && e.type === 'pointerup' && performance.now() - drag.t < 400) castAt(hud.selected, e.clientX, e.clientY);
    drag = null;
  }
  if (stick && stick.id === e.pointerId) {
    stick = null; stickEl.style.display = 'none';
    raw.x = raw.z = 0;
  }
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'i' || (k === 'escape' && inv.open)) { inv.toggle(k === 'i' ? undefined : false); return; }
  if (inv.open) return;
  if (k >= '1' && k <= '6') { const i = Number(k) - 1; hud.select(i); castAt(i, mouse.x, mouse.y); }
  else if (k === ' ') { e.preventDefault(); castAt(hud.selected, mouse.x, mouse.y); }
  else if (k === 'r' && sim.player.dead) reset(sim.seed + 1);
  else if (k === 'v') setView(view.mode === 'tp' ? 'top' : 'tp');
  else keys.add(k);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
/** Pasa la entrada (teclado o joystick) a movimiento en el mundo; en tercera persona es relativa a la cámara. */
function applyInput(): void {
  let x = raw.x, z = raw.z;
  if (!stick) {
    x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    z = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  }
  if (view.mode === 'tp') {
    const sy = Math.sin(view.camYaw), cy = Math.cos(view.camYaw);
    sim.player.moveX = sy * -z - cy * x; sim.player.moveZ = cy * -z + sy * x;
  } else { sim.player.moveX = x; sim.player.moveZ = z; }
}

// ---------- bucle ----------
const STEP = 1 / 60;
let pixelRatio = Math.min(devicePixelRatio || 1, 2);
addEventListener('resize', () => view.resize(pixelRatio));

function tick(dt: number): void {
  sim.step(dt);
  const evs = sim.drainEvents();
  for (const ev of evs) {
    if (ev.type === 'pickup') { inv.pickup(ev.item, ev.equipped); save(); }
    else if (ev.type === 'bagFull') inv.message('La mochila está llena: abre el equipo y tira algo');
  }
  view.handleEvents(evs);
  view.sync(dt);
}
/** Nombres de los objetos del suelo cerca del jugador. */
function lootLabels(): void {
  const p = sim.player, list: { x: number; y: number; it: Item }[] = [];
  for (const d of sim.drops) {
    if (d.t < 0.5 || Math.hypot(d.x - p.x, d.z - p.z) > 16) continue;
    const s = view.screenPoint(d.x, 1.5, d.z);
    if (s.on) list.push({ x: s.x, y: s.y, it: d.item });
  }
  inv.labels(list);
}

let last = performance.now(), acc = 0, fps = 0, fpsAcc = 0, fpsN = 0, lowT = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  applyInput();
  acc += dt;
  let n = 0;
  // con la ventana de equipo abierta el juego se detiene
  while (acc >= STEP && n < 3) { if (!inv.open) tick(STEP); acc -= STEP; n++; }
  if (acc >= STEP) acc = 0; // descarta el resto en vez de entrar en espiral
  view.render();
  fpsAcc += dt; fpsN++;
  if (fpsAcc >= 0.5) {
    fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    // baja la resolución si el móvil no llega
    lowT = fps < 40 ? lowT + 0.5 : 0;
    if (lowT >= 2.5 && pixelRatio > 0.75) { pixelRatio = Math.max(0.75, pixelRatio - 0.25); view.resize(pixelRatio); lowT = 0; }
  }
  hud.update(dt, fps);
  inv.update(dt); lootLabels(); minimap?.update(dt, sim);
  requestAnimationFrame(frame);
}

// ---------- ganchos de prueba ----------
const lab = {
  ready: false,
  /** Avanza la simulación n pasos de dt segundos; con render=false no dibuja. */
  step(dt = STEP, n = 1, render = true): void {
    applyInput();
    for (let i = 0; i < n; i++) tick(dt);
    if (render) { view.render(); hud.update(dt * n, 0); inv.update(dt * n); lootLabels(); minimap?.update(dt * n, sim); }
  },
  cast: (i: number, x: number, z: number) => sim.cast(i, x, z),
  move: (x: number, z: number) => { sim.player.target = { x, z }; },
  spawn: (kind: 0 | 1, x: number, z: number, hp?: number) => sim.spawnEnemy(kind, x, z, hp).id,
  reset: (seed = 1, auto = false) => { view.zoom = 1; view.focus = null; view.debugCam = null; reset(seed, auto, false); },
  select: (i: number) => hud.select(i),
  /** Coloca al jugador (para capturas). */
  place: (x: number, z: number) => { sim.player.x = x; sim.player.z = z; sim.player.target = null; view.snapCamera(); },
  /** Cambia de vista ('tp' o 'top') y, en tercera persona, fija hacia dónde mira la cámara. */
  camera: (mode: 'tp' | 'top', yaw?: number, pitch?: number, dist?: number) => {
    setView(mode);
    if (yaw !== undefined) view.camYaw = yaw;
    if (pitch !== undefined) view.camPitch = pitch;
    if (dist !== undefined) view.tpDist = dist;
  },
  /** Cámara fija para capturas (sin argumentos vuelve a la normal). */
  lookAt: (...v: number[]) => { view.debugCam = v.length === 6 ? v : null; },
  /** Botín: deja un objeto en el suelo / lo mete en la mochila / se lo pone. */
  drop: (x: number, z: number, rarity: Rarity, slot?: Slot, power?: Power) => sim.dropItem(x, z, rarity, makeItem(sim.rnd, 1, rarity, slot, power)).item.id,
  give: (rarity: Rarity, slot?: Slot, power?: Power) => { const it = makeItem(sim.rnd, 1, rarity, slot, power); sim.bag.push(it); return it.id; },
  equip: (id: number) => sim.equip(id),
  inventory: (open?: boolean) => { inv.toggle(open); if (open) inv.render(); },
  /** Mata a un enemigo (para probar el botín). */
  kill: (id: number) => { const e = sim.enemies.find((q) => q.id === id); if (e) sim.damage(e, 1e9); },
  /** Mapa actual. */
  map: () => mapa,
  hydraCds: () => sim.hydras[0]?.cds ?? null,
  /** Acerca (<1) o aleja la cámara y la centra en un punto; solo para capturas. */
  zoom: (k: number, x?: number, z?: number) => { view.zoom = k; view.focus = x === undefined ? null : { x, z: z ?? 0 }; },
  screen: (x: number, z: number, y = 0) => view.screenPoint(x, y, z),
  ground: (cx: number, cy: number) => view.groundPoint(cx, cy),
  state: () => ({
    time: sim.time, kills: sim.kills, selected: hud.selected,
    player: { x: sim.player.x, z: sim.player.z, hp: sim.player.hp, mana: sim.player.mana, dead: sim.player.dead },
    enemies: sim.enemies.filter((e) => !e.dead).length,
    enemyHp: sim.enemies.map((e) => e.hp),
    projectiles: sim.projectiles.map((q) => q.kind),
    zones: sim.zones.map((z) => ({ kind: z.kind, x: (z.ax + z.bx) / 2, z: (z.az + z.bz) / 2 })),
    walls: sim.walls.map((w) => ({ x: w.x, z: w.z, dist: w.dist })),
    tornados: sim.tornados.map((t) => ({ x: t.x, z: t.z, lat: t.lat })),
    hydras: sim.hydras.map((h) => ({ x: h.x, z: h.z, t: h.t, shots: h.shots, venom: h.venom })),
    poisoned: sim.enemies.filter((e) => !e.dead && e.poison > 0).length,
    storms: sim.storms.length,
    drops: sim.drops.map((d) => ({ x: d.x, z: d.z, rarity: d.item.rarity, slot: d.item.slot, name: d.item.name })),
    bag: sim.bag.map((it) => it.name),
    gear: Object.fromEntries(Object.entries(sim.gear).map(([k, v]) => [k, v ? { name: v.name, rarity: v.rarity, power: v.power ?? null } : null])),
    stats: { ...sim.stats, maxHp: sim.player.maxHp, maxMana: sim.player.maxMana },
    tornadoCount: sim.tornados.length,
    ...view.info(),
  }),
};
(window as any).lab = lab;

view.load(import.meta.env.BASE_URL).then(() => {
  document.getElementById('loading')!.remove();
  view.snapCamera();
  if (capture) { sim.autoSpawn = false; document.getElementById('help')!.style.display = 'none'; lab.step(STEP, 1); }
  else requestAnimationFrame((t) => { last = t; frame(t); });
  lab.ready = true;
}).catch((err) => {
  document.getElementById('loading')!.textContent = 'No se pudo cargar el modelo: ' + err;
  console.error(err);
});
