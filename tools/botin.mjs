// Capturas del botín (sin comprobaciones): xvfb-run -a node tools/botin.mjs
import { chromium } from 'playwright-core';
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT = path.resolve('dist');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f === ROOT || f.endsWith(path.sep)) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(8772);
const b = await chromium.launch({ executablePath: '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errs = [];
async function page(w, h) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://localhost:8772/?capture', { waitUntil: 'commit', timeout: 90000 });
  await p.waitForFunction('window.lab && window.lab.ready', null, { timeout: 180000 });
  return p;
}
const p = await page(1280, 720);
const shot = (n, pg = p) => pg.screenshot({ path: `shots/botin_${n}.png`, timeout: 120000 });

// 1. objetos de las cuatro rarezas en el suelo, tercera persona
await p.evaluate(() => {
  lab.reset(2, false); lab.place(0, 0); lab.camera('tp', Math.PI / 2, 0.3, 8);
  lab.drop(4, -2.5, 0, 'feet'); lab.drop(5.5, -0.8, 1, 'head'); lab.drop(5.5, 1, 2, 'chest'); lab.drop(4, 2.6, 3, 'weapon', 'split');
  lab.step(1 / 60, 80);
});
await shot('1_suelo');
// 2. matan brutos y sueltan cosas (cenital)
await p.evaluate(() => {
  lab.reset(5, false); lab.place(0, 0); lab.camera('top');
  const ids = []; for (let i = 0; i < 10; i++) ids.push(lab.spawn(1, -7 + i * 1.6, 4 + (i % 2) * 2, 1));
  lab.step(1 / 60, 2); for (const id of ids) lab.kill(id); lab.step(1 / 60, 60);
});
await shot('2_caen');
console.log('suelo:', JSON.stringify(await p.evaluate(() => lab.state().drops.map((d) => d.name))));

// 3. ventana de equipo (móvil vertical)
const m = await page(400, 820);
await m.evaluate(() => {
  lab.reset(1, false); lab.place(0, 0);
  const g = [lab.give(2, 'weapon'), lab.give(1, 'head'), lab.give(2, 'chest'), lab.give(0, 'hands'), lab.give(1, 'feet')];
  for (const id of g) lab.equip(id);
  lab.give(3, 'weapon', 'chain'); lab.give(3, 'weapon', 'comet'); lab.give(2, 'head'); lab.give(0, 'feet'); lab.give(1, 'hands'); lab.give(2, 'chest');
  lab.step(1 / 60, 2);
  document.body.classList.remove('shot');
  lab.inventory(true);
});
await m.locator('#invBag .tile').first().click();
await shot('3_equipo_movil', m);
// 4. aviso al recoger un legendario
await p.evaluate(() => { lab.reset(3, false); lab.place(0, 0); lab.camera('tp', Math.PI / 2, 0.3, 8); lab.drop(0.5, 0.3, 3, 'weapon', 'nova'); lab.drop(3, 1, 2, 'head'); lab.step(1 / 60, 50); });
await shot('4_recoger');
// 5. poderes: Ascuas Gemelas, Báculo del Eco, Martillo del Cometa
const leg = async (power, spell, frames, name, cam) => {
  await p.evaluate(([power, spell, frames, cam]) => {
    lab.reset(4, false); lab.place(0, 0);
    if (cam === 'top') lab.camera('top'); else lab.camera('tp', Math.PI / 2, 0.35, 9);
    const id = lab.give(3, 'weapon', power); lab.equip(id);
    for (let i = 0; i < 5; i++) lab.spawn(0, 10 + (i % 3) * 2, -3 + i * 1.5, 1e6);
    lab.cast(spell, 10, 0); lab.step(1 / 60, frames);
  }, [power, spell, frames, cam]);
  await shot(name);
};
await leg('split', 0, 46, '5_ascuas', 'top');
await leg('twin', 2, 70, '6_eco', 'top');
await leg('comet', 4, 280, '7_cometa', 'tp');
await leg('nova', 1, 6, '8_fenix', 'tp');
console.log(errs.join('\n'));
await b.close(); srv.close();
