// Prueba de humo: sirve dist/, abre Chromium sin GPU, lanza cada hechizo con window.lab,
// comprueba el estado y guarda capturas en shots/. Sale con código != 0 si algo falla.
import { chromium } from 'playwright-core';
import http from 'http';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(process.argv[2] && !process.argv[2].startsWith('http') ? process.argv[2] : 'dist');
const REMOTE = process.argv.find((a) => a.startsWith('http'));
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const mime = { '.webp': 'image/webp', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary' };
const srv = http.createServer((q, r) => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (f.endsWith(path.sep) || f === ROOT) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d);
  });
}).listen(8766);
const URL0 = REMOTE || 'http://localhost:8766/';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${extra}`); if (!ok) failed++; };

async function open(viewport, touch) {
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL0 + '?capture', { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
  const mode = await page.evaluate(() => lab.state().cam.mode);
  await page.evaluate(() => lab.camera('top'));   // las comprobaciones de hechizos usan la vista cenital fija
  page.mode0 = mode;
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, name + '.png'), timeout: 120000 });
const ev = (page, fn, arg) => page.evaluate(fn, arg);

const page = await open({ width: 1280, height: 720 }, false);

// 0. arranque
let s = await ev(page, () => { lab.reset(1, false); lab.step(1 / 60, 30); return lab.state(); });
check('arranca y dibuja', s.calls > 5 && s.triangles > 10000, `calls=${s.calls} tris=${s.triangles}`);
await shot(page, '0_inicio');
for (const [n, k, x, z] of [['c1_calle_cerca', 0.55, 2, -2.5], ['c2_calle_lejos', 1.5, 0, 0], ['c3_calle_torii', 1, 26, 0], ['c4_calle_oeste', 0.8, -12, -1]]) {
  await ev(page, ([k, x, z]) => { lab.zoom(k, x, z); lab.step(1 / 60, 1); }, [k, x, z]);
  await shot(page, n);
}
await ev(page, () => lab.zoom(1));

// 1. bola de fuego
s = await ev(page, () => {
  lab.reset(1, false); lab.spawn(1, 3, -5, 500); lab.spawn(0, 4.5, -4, 500);
  const ok = lab.cast(0, 3, -5); lab.step(1 / 60, 12);
  return { ok, mid: lab.state() };
});
check('bola de fuego: proyectil en vuelo', s.ok && s.mid.projectiles.includes('fireball'));
await shot(page, '1a_bola_vuelo');
s = await ev(page, () => { lab.step(1 / 60, 45); return lab.state(); });
const crater = s.zones.find((z) => z.kind === 'crater');
check('bola de fuego: cráter en el punto elegido', !!crater && Math.hypot(crater.x - 3, crater.z + 5) < 0.1, JSON.stringify(crater));
check('bola de fuego: daña a los enemigos', s.enemyHp.every((h) => h < 500), s.enemyHp.map((h) => h.toFixed(0)).join(','));
await shot(page, '1b_bola_crater');

// 2. muro de fuego
s = await ev(page, () => {
  lab.reset(1, false); lab.spawn(0, 7, -1, 500); lab.spawn(0, 9, 1, 500);
  const ok = lab.cast(1, 6, 0); lab.step(1 / 60, 20); const a = lab.state(); lab.step(1 / 60, 50);
  return { ok, a, b: lab.state() };
});
check('muro: avanza hacia donde se lanza', s.ok && s.b.walls[0] && s.b.walls[0].x > s.a.walls[0].x + 4, `${s.a.walls[0]?.x.toFixed(1)} -> ${s.b.walls[0]?.x.toFixed(1)}`);
check('muro: deja rastro de llamas', s.b.zones.filter((z) => z.kind === 'trail').length >= 6, `zonas=${s.b.zones.length}`);
await shot(page, '2_muro');
await ev(page, () => { const w = lab.state().walls[0]; lab.zoom(0.6, w.x - 3, w.z); lab.step(1 / 60, 1); });
await shot(page, '2b_muro_cerca');
await ev(page, () => lab.zoom(1));

// 3. tornado
s = await ev(page, () => {
  lab.reset(1, false); lab.spawn(0, 12, 1, 500);
  const ok = lab.cast(2, 8, 0); const lats = [];
  for (let i = 0; i < 8; i++) { lab.step(1 / 60, 30, false); const t = lab.state().tornados[0]; if (t) lats.push(t.lat); }
  return { ok, lats };
});
check('tornado: zigzag a ambos lados', s.ok && Math.max(...s.lats) > 2 && Math.min(...s.lats) < -2, s.lats.map((v) => v.toFixed(1)).join(' '));
await ev(page, () => { lab.reset(1, false); lab.spawn(0, 7, 3, 500); lab.cast(2, 6, 2); lab.step(1 / 60, 75); });
await shot(page, '3_tornado');
await ev(page, () => { const t = lab.state().tornados[0]; lab.zoom(0.55, t.x, t.z - 1); lab.step(1 / 60, 1); });
await shot(page, '3b_tornado_cerca');
await ev(page, () => lab.zoom(1));

// 4. hidra
s = await ev(page, () => {
  lab.reset(1, false); lab.spawn(1, 9, -3, 1e6); lab.spawn(0, -2, -4.5, 1e6);
  const ok = lab.cast(3, 4, -3); lab.step(1 / 60, 150);
  return { ok, st: lab.state() };
});
check('hidra: aparece donde se elige y dispara', s.ok && s.st.hydras.length === 1 && Math.hypot(s.st.hydras[0].x - 4, s.st.hydras[0].z + 3) < 0.1 && s.st.hydras[0].shots >= 3, `disparos=${s.st.hydras[0]?.shots}`);
await shot(page, '4_hidra');
await ev(page, () => { lab.zoom(0.5, 4.5, -1.5); lab.step(1 / 60, 1); });
await shot(page, '4b_hidra_cerca');
await ev(page, () => { lab.zoom(0.75, 4.5, -1.2); for (let i = 0; i < 90; i++) { lab.step(1 / 60, 1, false); const h = lab.hydraCds(); if (h && Math.min(...h) < 0.12 && Math.min(...h) > 0.02) break; } lab.step(1 / 60, 1); });
await shot(page, '4c_hidra_carga');
await ev(page, () => lab.zoom(1));
s = await ev(page, () => { lab.step(1 / 60, 60 * 27, false); const a = lab.state().hydras.length; lab.step(1 / 60, 60 * 1, false); return { a, b: lab.state().hydras.length }; });
check('hidra: dura 30 s', s.a === 1 && s.b === 0, `a los 29.5s=${s.a} a los 30.5s=${s.b}`);

// 4d. hidra de veneno
s = await ev(page, () => {
  lab.reset(1, false); lab.spawn(1, 9, -3, 1e6); lab.spawn(0, -2, -4.5, 1e6); lab.spawn(0, 8, 2, 1e6);
  const ok = lab.cast(5, 4, -3); lab.step(1 / 60, 240);
  return { ok, st: lab.state() };
});
check('hidra de veneno: aparece, escupe y deja charcos', s.ok && s.st.hydras.length === 1 && s.st.hydras[0].venom && s.st.hydras[0].shots >= 3 && s.st.zones.some((z) => z.kind === 'poison') && s.st.poisoned > 0,
  `disparos=${s.st.hydras[0]?.shots} charcos=${s.st.zones.filter((z) => z.kind === 'poison').length} envenenados=${s.st.poisoned}`);
await shot(page, '4d_veneno');
await ev(page, () => { lab.zoom(0.5, 4.5, -1.5); lab.step(1 / 60, 1); });
await shot(page, '4e_veneno_cerca');
await ev(page, () => lab.zoom(1));

// 4f. botín: un bruto muere y suelta algo; al pasar por encima se recoge; la ventana de equipo se abre
s = await ev(page, () => {
  lab.reset(1, false); lab.place(0, 0);
  const id = lab.drop(3, 0, 3, 'weapon', 'split');
  lab.step(1 / 60, 50);
  const before = lab.state().drops.length;
  lab.move(3, 0); lab.step(1 / 60, 60);
  const st = lab.state();
  lab.inventory(true); const shown = document.getElementById('inv').style.display; const tiles = document.querySelectorAll('#invGear .tile canvas').length; lab.inventory(false);
  return { before, after: st.drops.length, gear: st.gear.weapon, power: st.stats.power, shown, tiles, id };
});
check('botín: cae, se recoge y se equipa', s.before === 1 && s.after === 0 && s.gear?.power === 'split' && s.power > 0 && s.shown === 'flex' && s.tiles === 1,
  `suelo ${s.before}→${s.after}, arma=${s.gear?.name}, +${s.power}% daño, ventana=${s.shown}`);
s = await ev(page, () => {
  lab.reset(2, false); lab.place(0, 0);
  for (let i = 0; i < 12; i++) lab.drop(-6 + i, 4 + (i % 3), i % 4);
  lab.step(1 / 60, 40); return lab.state();
});
check('botín: presupuesto de dibujo con 12 objetos en el suelo', s.calls < 40, `calls=${s.calls}`);
await ev(page, () => lab.lookAt());

// 5. meteoritos
s = await ev(page, () => {
  lab.reset(1, false); for (let i = 0; i < 5; i++) lab.spawn(0, -6 + i, -4 + (i % 2) * 2, 500);
  const ok = lab.cast(4, -4, -2); lab.step(1 / 60, 110);
  return { ok, st: lab.state() };
});
check('meteoritos: caen en la zona', s.ok && s.st.projectiles.includes('meteor') && s.st.zones.some((z) => z.kind === 'meteor'), `zonas=${s.st.zones.length}`);
check('meteoritos: impactos dentro del radio', s.st.zones.every((z) => Math.hypot(z.x + 4, z.z + 2) <= 6.5));
await shot(page, '5_meteoritos');

// 6. partida con oleadas
s = await ev(page, () => {
  lab.reset(3, true);
  for (let i = 0; i < 60 * 14; i++) { lab.step(1 / 60, 1, false); if (i % 50 === 0) { lab.cast(0, 4, -6); lab.cast(4, -5, -6); lab.cast(3, 0, 6); lab.cast(2, 6, 3); lab.cast(1, -6, 0); } }
  lab.step(1 / 60, 1); return lab.state();
});
check('oleadas: aparecen enemigos y se pueden matar', s.enemies > 0 && s.kills > 0, `vivos=${s.enemies} bajas=${s.kills}`);
check('presupuesto de dibujo', s.calls < 40, `calls=${s.calls} tris=${s.triangles} partículas=${s.particles}`);
await shot(page, '6_partida');

// 7. clic del ratón -> punto del suelo -> movimiento
s = await ev(page, () => { lab.reset(1, false); lab.step(1 / 60, 2); return lab.screen(5, -4); });
await page.mouse.click(s.x, s.y);
s = await ev(page, () => { lab.step(1 / 60, 120, false); return lab.state().player; });
check('clic: el personaje camina al punto', Math.hypot(s.x - 5, s.z + 4) < 0.4, `${s.x.toFixed(2)},${s.z.toFixed(2)}`);
await page.keyboard.press('3');
s = await ev(page, () => lab.state());
check('tecla 3: lanza el tornado', s.tornados.length === 1 && s.selected === 2);

// 9. tercera persona
check('tercera persona: es la vista por defecto', page.mode0 === 'tp', page.mode0);
s = await ev(page, () => { lab.reset(1, false); lab.camera('tp', Math.PI / 2, 0.2, 6.5); lab.step(1 / 60, 30); const p = lab.state().player; return { c: lab.screen(p.x, p.z, 1.2), a: lab.screen(p.x + 10, p.z, 0), w: innerWidth, h: innerHeight }; });
check('tercera persona: la cámara queda detrás del personaje', Math.abs(s.c.x - s.w / 2) < 30 && s.c.y > s.h * 0.45 && s.a.y < s.c.y, `personaje=${s.c.x.toFixed(0)},${s.c.y.toFixed(0)}`);
await shot(page, 't1_tercera_persona');
await page.keyboard.down('w');
s = await ev(page, () => { lab.step(1 / 60, 60, false); return lab.state().player; });
await page.keyboard.up('w');
check('tercera persona: W avanza hacia donde mira la cámara', s.x > 4 && Math.abs(s.z) < 0.5, `${s.x.toFixed(1)},${s.z.toFixed(1)}`);
await page.mouse.move(640, 300); await page.mouse.down({ button: 'right' }); await page.mouse.move(840, 300, { steps: 5 }); await page.mouse.up({ button: 'right' });
s = await ev(page, () => { lab.step(1 / 60, 2); return lab.state(); });
check('tercera persona: arrastrar con el botón derecho gira la cámara', Math.abs(s.cam.yaw - Math.PI / 2) > 0.5 && s.projectiles.length === 0, `yaw=${s.cam.yaw.toFixed(2)}`);
await page.keyboard.down('w');
s = await ev(page, () => { const a = lab.state().player; lab.step(1 / 60, 40, false); const b = lab.state().player; return { dx: b.x - a.x, dz: b.z - a.z, yaw: lab.state().cam.yaw }; });
await page.keyboard.up('w');
check('tercera persona: el avance sigue a la cámara girada', s.dx * Math.sin(s.yaw) + s.dz * Math.cos(s.yaw) > 2, `d=${s.dx.toFixed(1)},${s.dz.toFixed(1)}`);
s = await ev(page, () => { lab.reset(1, false); lab.camera('tp', Math.PI / 2, 0.2, 6.5); lab.select(0); lab.spawn(0, 9, 1, 500); lab.spawn(1, 12, -2, 500); lab.step(1 / 60, 5); return lab.screen(9, 1, 0); });
await page.mouse.click(s.x, s.y, { button: 'right' });
s = await ev(page, () => { lab.step(1 / 60, 70); return lab.state(); });
const cr = s.zones.find((z) => z.kind === 'crater');
check('tercera persona: clic derecho sin arrastrar lanza al punto', !!cr && Math.hypot(cr.x - 9, cr.z - 1) < 0.6, JSON.stringify(cr));
await shot(page, 't2_tercera_bola');
for (const [n, sp, yaw, pitch, x, z] of [['t3_tercera_hidra', 3, Math.PI / 2, 0.12, 8, 0], ['t4_tercera_muro', 1, Math.PI / 2, 0.25, 8, 0], ['t5_tercera_meteoritos', 4, -Math.PI / 2, 0.2, -10, 0], ['t6_tercera_tornado', 2, Math.PI / 2 - 0.5, 0.22, 8, -3]]) {
  await ev(page, ([sp, yaw, pitch, x, z]) => { lab.reset(1, false); lab.camera('tp', yaw, pitch, 6.5); lab.spawn(0, x + 3, z + 1, 1e5); lab.spawn(1, x + 5, z - 2, 1e5); lab.cast(sp, x, z); lab.step(1 / 60, sp === 3 ? 150 : 80); }, [sp, yaw, pitch, x, z]);
  await shot(page, n);
}
s = await ev(page, () => { lab.reset(3, true); lab.camera('tp', Math.PI / 2, 0.2, 6.5); for (let i = 0; i < 60 * 12; i++) { lab.step(1 / 60, 1, false); if (i % 60 === 0) { lab.cast(0, 8, 1); lab.cast(4, 12, 0); lab.cast(1, 6, 0); } } lab.step(1 / 60, 1); return lab.state(); });
check('tercera persona: presupuesto de dibujo', s.calls < 40, `calls=${s.calls} tris=${s.triangles}`);
await shot(page, 't7_tercera_partida');
await page.close();

// 8. móvil vertical con toque
const m = await open({ width: 390, height: 844 }, true);
s = await ev(m, () => { lab.reset(1, false); lab.spawn(0, 2, -4, 500); lab.step(1 / 60, 2); return lab.screen(2, -4); });
await m.tap('.spell[data-spell="4"]');
await m.touchscreen.tap(s.x, s.y);
s = await ev(m, () => { lab.step(1 / 60, 100); return lab.state(); });
check('móvil: tocar botón y suelo lanza los meteoritos', s.selected === 4 && (s.storms === 1 || s.zones.length > 0), `sel=${s.selected}`);
await shot(m, '8_movil');
s = await ev(m, () => { lab.reset(1, false); lab.camera('tp', Math.PI / 2, 0.2, 6.5); lab.spawn(0, 10, 1.5, 500); lab.step(1 / 60, 5); return 0; });
await m.tap('.spell[data-spell="0"]');
s = await ev(m, () => { lab.step(1 / 60, 70); return lab.state(); });
const cm = s.zones.find((z) => z.kind === 'crater');
check('móvil en tercera persona: tocar el hechizo lo lanza al enemigo más cercano', !!cm && Math.hypot(cm.x - 10, cm.z - 1.5) < 1, JSON.stringify(cm));
await m.touchscreen.tap(300, 300);
s = await ev(m, () => { lab.step(1 / 60, 2); return lab.state(); });
check('móvil en tercera persona: un toque corto en pantalla lanza el hechizo elegido', s.projectiles.includes('fireball') || s.zones.length > 1, `proy=${s.projectiles.length}`);
await shot(m, 't8_movil_tercera');
await m.close();

check('sin errores de consola', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
srv.close();
console.log(failed ? `\n${failed} comprobaciones fallidas` : '\nTodo correcto');
process.exit(failed ? 1 : 0);
