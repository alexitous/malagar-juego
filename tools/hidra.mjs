// Capturas rápidas de la hidra (sin comprobaciones): node tools/hidra.mjs
import { chromium } from 'playwright-core';
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT = path.resolve('dist');
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f === ROOT || f.endsWith(path.sep)) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' })[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(8768);
const b = await chromium.launch({ executablePath: '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.goto('http://localhost:8768/?capture&shot', { waitUntil: 'commit', timeout: 90000 });
await p.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
await p.evaluate(() => { lab.reset(1, false); lab.spawn(1, 9, -2.5, 1e6); lab.spawn(0, -2, -3.5, 1e6); lab.cast(3, 4, -1); lab.step(1 / 60, 150); });
const snap = async (n, k, x, z) => { await p.evaluate(([k, x, z]) => { lab.zoom(k, x, z); lab.step(1 / 60, 1); }, [k, x, z]); await p.screenshot({ path: `shots/hidra_${n}.png`, timeout: 120000 }); };
await snap('a', 0.26, 5.6, -3.6); await snap('b', 0.42, 5.2, -2.8);
await p.evaluate(() => { for (let i = 0; i < 90; i++) { lab.step(1 / 60, 1, false); const h = lab.hydraCds(); if (h && Math.min(...h) < 0.12 && Math.min(...h) > 0.02) break; } });
await snap('c', 0.26, 5.6, -3.6); await snap('d', 1, 2, 0);
await b.close(); srv.close();
