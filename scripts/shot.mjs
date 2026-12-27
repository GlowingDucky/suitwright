import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const jobs = JSON.parse(process.argv[2]);
const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const pg = await br.newPage({ viewport: { width: 1000, height: 1200 } });
pg.on('console', (m) => m.type() === 'error' && console.log('ERR', m.text().slice(0, 300)));
pg.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 400)));
await pg.goto('http://localhost:5199/lab.html'); await pg.waitForFunction('window.ready', { timeout: 60000 });
for (const j of jobs) { const t = Date.now(); const d = await pg.evaluate(async (o) => { await (o.photo ? window.photo(o.photo) : o.pieces ? window.pieces(o.pieces) : window.shot(o)); return document.getElementById('c').toDataURL('image/jpeg', 0.88); }, j); fs.writeFileSync(j.out, Buffer.from(d.split(',')[1], 'base64')); console.log(j.out, Date.now() - t); }
await br.close();
