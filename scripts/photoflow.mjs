import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), pg = await (await br.newContext({ viewport: { width: 1300, height: 900 }, reducedMotion: 'reduce' })).newPage();
pg.on('console', (m) => /Pose|rror/.test(m.text()) && console.log(m.type(), m.text().slice(0, 240))); pg.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 300)));
await pg.goto((process.env.BASE ?? 'http://localhost:5199/') + '#body'); await pg.waitForTimeout(1500);
await pg.locator('.methods button').nth(0).click(); await pg.setInputFiles('dialog input[type=file]', process.argv[2]); await pg.waitForTimeout(800); await pg.setInputFiles('dialog input[type=file]', process.argv[3]);
await pg.waitForFunction(() => document.querySelector('dialog .pics') || document.querySelector('dialog .alert'), null, { timeout: 90000 }); await pg.waitForTimeout(500);
console.log(await pg.locator('dialog').innerText()); await pg.screenshot({ path: 'shots/fl-photo.jpg', type: 'jpeg', quality: 80 }); await br.close();
