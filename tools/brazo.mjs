// Capturas del gesto de lanzar hechizos (sin comprobaciones): xvfb-run -a node tools/brazo.mjs [prefijo]
// Para cada hechizo: vista de lado del personaje en varios momentos del lanzamiento. Guarda shots/brazo_<prefijo>_<hechizo>.png (tira).
import { chromium } from 'playwright-core';
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT = path.resolve('dist'), PRE = process.argv[2] || 'a';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f === ROOT || f.endsWith(path.sep)) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(8771);
const b = await chromium.launch({ executablePath: '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 480, height: 480 } });
const errs = [];
p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://localhost:8771/?capture', { waitUntil: 'commit', timeout: 90000 });
await p.waitForFunction('window.lab && window.lab.ready', null, { timeout: 180000 });
const steps = (process.argv[3] || '0,5,9,13,17,22,28,36').split(',').map(Number);
const spells = [[0, 'bola'], [1, 'muro'], [3, 'hidra'], [4, 'meteoritos']];
for (const [sp, name] of spells) {
  const files = [];
  let prev = 0;
  await p.evaluate(([sp]) => {
    lab.reset(1, false); lab.place(0, 0); lab.step(1 / 60, 30);
    // de lado: el personaje mira a +x, la cámara mira a +z desde la izquierda
    lab.camera('tp');
    lab.cast(sp, 10, 0);
    lab.lookAt(-0.6, 1.5, 3.6, -0.6, 1.35, 0);
  }, [sp]);
  for (const s of steps) {
    await p.evaluate((n) => { if (n > 0) lab.step(1 / 60, n); else lab.step(1 / 60, 1); }, s - prev);
    prev = s;
    const f = `shots/_b_${name}_${s}.png`; files.push(f);
    await p.screenshot({ path: f, clip: { x: 60, y: 0, width: 360, height: 460 } });
  }
  fs.writeFileSync(`shots/_b_${name}.json`, JSON.stringify(files));
}
console.log(errs.join('\n'));
await b.close(); srv.close();
