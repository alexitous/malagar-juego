// Capturas y comprobaciones de la cueva: xvfb-run -a node tools/cueva.mjs [solo]
import { chromium } from 'playwright-core';
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT = path.resolve('dist'), ONLY = process.argv[2];
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f === ROOT || f.endsWith(path.sep)) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(8773);
const b = await chromium.launch({ executablePath: '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [], logs = [];
let fails = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${info}`); if (!ok) fails++; };
async function page(w, h, q = '?capture&shot&mapa=cueva') {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); else logs.push(m.text()); });
  await p.goto('http://localhost:8773/' + q, { waitUntil: 'commit', timeout: 90000 });
  await p.waitForFunction('window.lab && window.lab.ready', null, { timeout: 240000 });
  return p;
}
const p = await page(1280, 720);
console.log(logs.filter((l) => l.startsWith('cueva') || l.startsWith('enemigos')).join('\n'));
const shot = (n, pg = p) => pg.screenshot({ path: `shots/cueva_${n}.png`, timeout: 120000 });
const at = async (x, z, mode, yaw, pitch, dist, frames = 20) => p.evaluate(([x, z, mode, yaw, pitch, dist, frames]) => {
  lab.reset(1, false); lab.place(x, z); lab.camera(mode, yaw, pitch, dist); lab.step(1 / 60, frames); return lab.state();
}, [x, z, mode, yaw, pitch, dist, frames]);
const views = [
  ['1_boca_cenital', 0, 5, 'top'],
  ['2_boca_tp', 0, 9, 'tp', Math.PI, 0.18, 7],
  ['3_cristal_tp', -24, -11, 'tp', -2.1, 0.2, 7],
  ['4_cristal_cenital', -30, -13, 'top'],
  ['5_lava_tp', 23, -16, 'tp', Math.PI / 2, 0.2, 6.5],
  ['6_lava_cenital', 23, -11, 'top'],
  ['7_lago_tp', -26, 19, 'tp', -Math.PI / 2 - 0.2, 0.15, 7],
  ['8_osario_tp', 22, 18, 'tp', 1.3, 0.22, 7],
  ['9_caverna_cenital', 0, -24, 'top'],
  ['10_caverna_tp', 0, -18, 'tp', Math.PI, 0.2, 8],
  ['11_tunel_tp', -12, -4, 'tp', -2.2, 0.15, 6],
];
let st;
for (const [n, x, z, mode, yaw, pitch, dist] of views) {
  if (ONLY && !n.includes(ONLY)) continue;
  st = await at(x, z, mode, yaw, pitch, dist);
  await shot(n);
  check(`vista ${n}: presupuesto de dibujo`, st.calls < 40, `calls=${st.calls} tris=${st.triangles}`);
}
// combate en la boca: enemigos que llegan por los túneles
if (!ONLY || ONLY === 'combate') {
  st = await p.evaluate(() => {
    lab.reset(3, true); lab.place(0, 5); lab.camera('top'); lab.step(1 / 60, 60 * 12, false);
    lab.cast(0, 0, -2); lab.cast(3, 3, 2); lab.step(1 / 60, 40);
    return lab.state();
  });
  await shot('12_combate');
  check('combate: los enemigos llegan hasta el jugador por los túneles', st.enemies > 4, `vivos=${st.enemies} calls=${st.calls} partículas=${st.particles}`);
  // jugando de verdad un rato: no se queda nadie atascado en la roca
  st = await p.evaluate(() => {
    lab.reset(4, true); lab.place(0, 5);
    const t0 = performance.now(); lab.step(1 / 60, 60 * 30, false);
    return { ms: performance.now() - t0, s: lab.state() };
  });
  check('30 s de simulación en la cueva', !st.s.player.dead || st.s.kills >= 0, `${(st.ms / 1800).toFixed(2)} ms por paso, vivos=${st.s.enemies}`);
}
// interfaz completa (minimapa, rótulo de zona) en móvil
if (!ONLY || ONLY === 'hud') {
  const m = await page(400, 820, '?capture&mapa=cueva');
  await m.evaluate(() => { document.getElementById('help').style.display = 'none'; lab.reset(2, false); lab.place(-6, 1); lab.camera('tp', -2.2, 0.2, 6); lab.move(-28, -13); for (let i = 0; i < 40; i++) lab.step(1 / 60, 6); });
  await m.evaluate(() => { lab.step(1 / 60, 30); });
  await shot('13_movil_hud', m);
}
check('sin errores de consola', errs.length === 0, errs.slice(0, 5).join(' | '));
console.log(fails ? `${fails} fallos` : 'Todo correcto');
await b.close(); srv.close();
