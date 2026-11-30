// Capturas rápidas del escenario (sin comprobaciones): node tools/calle.mjs
import { chromium } from 'playwright-core';
import http from 'http'; import fs from 'fs'; import path from 'path';
const ROOT = path.resolve('dist');
const srv = http.createServer((q, r) => { let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f === ROOT || f.endsWith(path.sep)) f = path.join(ROOT, 'index.html');
  fs.readFile(f, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp' })[path.extname(f)] || 'application/octet-stream' }); r.end(d); } }); }).listen(8767);
const b = await chromium.launch({ executablePath: '/root/.hermes/tools/chromium-1248/chrome-linux64/chrome', args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, vp] of [['pc', { width: 1280, height: 720 }], ['movil', { width: 390, height: 844 }]]) {
  const p = await b.newPage({ viewport: vp });
  await p.goto('http://localhost:8767/?capture&shot', { waitUntil: 'commit', timeout: 90000 });
  await p.waitForFunction('window.lab && window.lab.ready', null, { timeout: 120000 });
  const views = name === 'pc' ? [['a', 1, 0, 0], ['b', 0.55, 2, -2.2], ['c', 1.5, -8, 0], ['d', 1, 27, 0]] : [['a', 1, 0, 0]];
  for (const [n, k, x, z] of views) {
    await p.evaluate(([k, x, z]) => { lab.reset(1, false); lab.zoom(k, x, z); lab.step(1 / 60, 3); }, [k, x, z]);
    await p.screenshot({ path: `shots/calle_${name}_${n}.png`, timeout: 120000 });
  }
  await p.close();
}
await b.close(); srv.close();
