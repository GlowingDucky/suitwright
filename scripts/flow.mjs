import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const cx = await br.newContext({ viewport: { width: 1300, height: 900 }, acceptDownloads: true, reducedMotion: 'reduce' }), pg = await cx.newPage(), base = process.env.BASE ?? 'http://localhost:5199/';
pg.on('console', (m) => (/Pose|error/i.test(m.text()) || m.type() === 'error') && console.log(m.type(), m.text().slice(0, 200))); pg.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 400)));
await pg.goto(base + '#body'); await pg.waitForTimeout(1500);
// 3D scan
await pg.locator('.methods button').nth(1).click(); await pg.setInputFiles('dialog input[type=file]', 'shots/scan.stl'); await pg.waitForSelector('dialog', { state: 'detached', timeout: 60000 }); await pg.waitForTimeout(1200);
console.log('scan:', await pg.$$eval('.num', (l) => l.map((e) => e.querySelector('label').textContent + ' ' + e.querySelector('input').value + ' ' + e.querySelector('.src').textContent).join(', '))); await pg.screenshot({ path: 'shots/fl-scan.jpg', type: 'jpeg', quality: 80 });
// download
await pg.goto(base + '#print'); await pg.waitForTimeout(500); await pg.waitForFunction(() => !document.querySelector('.busy') && !document.querySelector('aside .btn.main').disabled, null, { timeout: 120000 });
const [d] = await Promise.all([pg.waitForEvent('download', { timeout: 120000 }), pg.locator('aside .btn.main').click()]); await d.saveAs('shots/kit.zip'); console.log('kit', d.suggestedFilename(), fs.statSync('shots/kit.zip').size);
await br.close();
