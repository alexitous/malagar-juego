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
  // [nombre, x, z, yaw, pitch, distancia]: recorridos en tercera persona
  const views = name === 'pc'
    ? [['a', 0, 0, Math.PI / 2, 0.14, 5.6], ['b', -14, -1.5, 0.9, 0.05, 4.5], ['c', 12, 1, Math.PI - 0.55, 0.08, 5], ['d', 20, -2, -0.5, 0.0, 4.5], ['e', -6, 0, -Math.PI / 2 - 0.4, 0.1, 6], ['f', 5, -2.6, Math.PI + 0.3, -0.05, 3.6]]
    : [['a', 0, 0, Math.PI / 2, 0.14, 5.6]];
  for (const [n, x, z, yaw, pitch, dist] of views) {
    await p.evaluate(([x, z, yaw, pitch, dist]) => { lab.reset(1, false); lab.camera('tp', yaw, pitch, dist); lab.place(x, z); lab.step(1 / 60, 3); }, [x, z, yaw, pitch, dist]);
    await p.screenshot({ path: `shots/calle_${name}_${n}.png`, timeout: 120000 });
  }
  await p.close();
}
await b.close(); srv.close();
