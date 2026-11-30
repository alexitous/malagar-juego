// Capturas de cerca de los enemigos animados (sin comprobaciones): xvfb-run -a node tools/enemigo.mjs
// Guarda en shots/enemigo_*.png: caminando hacia el jugador, atacando, recibiendo golpes y muriendo.
import { chromium } from 'playwright-core';
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT = path.resolve('dist');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f === ROOT || f.endsWith(path.sep)) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': mime[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(8769);
const b = await chromium.launch({ executablePath: '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
p.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('enemigos')) errs.push(m.text()); });
p.on('pageerror', (e) => errs.push(String(e)));
await p.goto('http://localhost:8769/?capture', { waitUntil: 'commit', timeout: 90000 });
await p.waitForFunction('window.lab && window.lab.ready', null, { timeout: 180000 });
const shot = (n) => p.screenshot({ path: `shots/enemigo_${n}.png`, timeout: 120000 });
// cámara en tercera persona mirando a +x; enemigos llegando desde delante
await p.evaluate(() => { lab.reset(1, false); lab.place(0, 0); lab.camera('tp', Math.PI / 2, 0.12, 6.5); lab.spawn(0, 9, -1.5, 1e6); lab.spawn(1, 11, 1.8, 1e6); lab.spawn(0, 13, 0.3, 1e6); lab.step(1 / 60, 20); });
await shot('1_caminan');
await p.evaluate(() => lab.step(1 / 60, 9)); await shot('2_caminan_b');
await p.evaluate(() => lab.step(1 / 60, 150)); await shot('3_atacan');
await p.evaluate(() => lab.step(1 / 60, 12)); await shot('4_atacan_b');
await p.evaluate(() => lab.step(1 / 60, 12)); await shot('5_atacan_c');
// vista de lado, cerca
await p.evaluate(() => { lab.camera('tp', 0.25, 0.08, 4.2); lab.step(1 / 60, 10); }); await shot('6_lado');
await p.evaluate(() => lab.step(1 / 60, 15)); await shot('7_lado_b');
// golpe y muerte
await p.evaluate(() => { lab.reset(2, false); lab.place(0, 0); lab.camera('tp', Math.PI / 2, 0.12, 6.5); lab.spawn(0, 5, -1, 60); lab.spawn(1, 6, 1.5, 1e6); lab.step(1 / 60, 5); lab.cast(0, 5.5, 0); lab.step(1 / 60, 30); });
await shot('8_impacto');
await p.evaluate(() => lab.step(1 / 60, 30)); await shot('9_muerte');
await p.evaluate(() => lab.step(1 / 60, 50)); await shot('10_muerte_b');
console.log(errs.join('\n'));
await b.close(); srv.close();
