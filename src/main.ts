import { Hud } from './hud';
import { Sim } from './sim';
import { View } from './view';

const params = new URLSearchParams(location.search);
const capture = params.has('capture');
if (params.has('shot')) document.body.classList.add('shot');
const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

const canvas = document.getElementById('game') as HTMLCanvasElement;
let sim = new Sim(Number(params.get('seed') ?? 1));
const view = new View(canvas, sim);
const hud = new Hud(() => sim, touch);

function reset(seed = sim.seed, auto = true): void {
  const pillars = sim.pillars;
  sim = new Sim(seed);
  sim.pillars = pillars; // el decorado ya está construido
  sim.autoSpawn = auto;
  (view as any).sim = sim;
  view.snapCamera();
}
hud.onRetry = () => reset(sim.seed + 1);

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

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') {
    mouse = { x: e.clientX, y: e.clientY };
    if (e.button === 0) { movePointer = e.pointerId; canvas.setPointerCapture(e.pointerId); sim.player.target = view.groundPoint(e.clientX, e.clientY); }
    else if (e.button === 2) castAt(hud.selected, e.clientX, e.clientY);
    return;
  }
  // táctil: abajo a la izquierda nace el joystick; cualquier otro toque lanza el hechizo elegido
  if (!stick && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.5) {
    stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    stickEl.style.display = 'block'; stickEl.style.left = e.clientX + 'px'; stickEl.style.top = e.clientY + 'px';
    knob.style.transform = '';
  } else castAt(hud.selected, e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    mouse = { x: e.clientX, y: e.clientY };
    if (movePointer === e.pointerId) sim.player.target = view.groundPoint(e.clientX, e.clientY);
  } else if (stick && stick.id === e.pointerId) {
    let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy;
    const m = Math.hypot(dx, dy), max = 48;
    if (m > max) { dx *= max / m; dy *= max / m; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    sim.player.moveX = dx / max; sim.player.moveZ = dy / max;
  }
});
function release(e: PointerEvent): void {
  if (movePointer === e.pointerId) movePointer = -1;
  if (stick && stick.id === e.pointerId) {
    stick = null; stickEl.style.display = 'none';
    sim.player.moveX = 0; sim.player.moveZ = 0;
  }
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '5') { const i = Number(k) - 1; hud.select(i); castAt(i, mouse.x, mouse.y); }
  else if (k === ' ') { e.preventDefault(); castAt(hud.selected, mouse.x, mouse.y); }
  else if (k === 'r' && sim.player.dead) reset(sim.seed + 1);
  else keys.add(k);
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
addEventListener('blur', () => keys.clear());
function keyboardMove(): void {
  if (stick) return;
  const x = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  const z = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
  sim.player.moveX = x; sim.player.moveZ = z;
}

// ---------- bucle ----------
const STEP = 1 / 60;
let pixelRatio = Math.min(devicePixelRatio || 1, 2);
addEventListener('resize', () => view.resize(pixelRatio));

function tick(dt: number): void {
  sim.step(dt);
  view.handleEvents(sim.drainEvents());
  view.sync(dt);
}

let last = performance.now(), acc = 0, fps = 0, fpsAcc = 0, fpsN = 0, lowT = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  keyboardMove();
  acc += dt;
  let n = 0;
  while (acc >= STEP && n < 3) { tick(STEP); acc -= STEP; n++; }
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
  requestAnimationFrame(frame);
}

// ---------- ganchos de prueba ----------
const lab = {
  ready: false,
  /** Avanza la simulación n pasos de dt segundos; con render=false no dibuja. */
  step(dt = STEP, n = 1, render = true): void {
    for (let i = 0; i < n; i++) tick(dt);
    if (render) { view.render(); hud.update(dt * n, 0); }
  },
  cast: (i: number, x: number, z: number) => sim.cast(i, x, z),
  move: (x: number, z: number) => { sim.player.target = { x, z }; },
  spawn: (kind: 0 | 1, x: number, z: number, hp?: number) => sim.spawnEnemy(kind, x, z, hp).id,
  reset: (seed = 1, auto = false) => { view.zoom = 1; view.focus = null; reset(seed, auto); },
  select: (i: number) => hud.select(i),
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
    hydras: sim.hydras.map((h) => ({ x: h.x, z: h.z, t: h.t, shots: h.shots })),
    storms: sim.storms.length,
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
