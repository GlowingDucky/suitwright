import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
const [, , outPrefix, size, ...steps] = process.argv; const [w, h] = size.split('x').map(Number);
const br = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const cx = await br.newContext({ viewport: { width: w, height: h }, hasTouch: w < 700, isMobile: w < 700, colorScheme: process.env.DARK ? 'dark' : 'light', reducedMotion: 'reduce' }), pg = await cx.newPage();
pg.on('console', (m) => ['error', 'warning'].includes(m.type()) && !/GPU stall|GL Driver|Automatic fallback|swiftshader/i.test(m.text()) && console.log(m.type().toUpperCase(), m.text().slice(0, 300)));
pg.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 500)));
const base = process.env.BASE ?? 'http://localhost:5199/'; let n = 0;
for (const s of steps) {
  const [cmd, ...r] = s.split('='), a = r.join('=');
  if (cmd === 'go') { await pg.goto(base + '#' + a); await pg.waitForTimeout(+(process.env.WAIT ?? 2500)); }
  else if (cmd === 'wait') await pg.waitForTimeout(+a);
  else if (cmd === 'idle') { await pg.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 120000 }); await pg.waitForTimeout(600); }
  else if (cmd === 'click') { await pg.locator(a).first().click(); await pg.waitForTimeout(700); }
  else if (cmd === 'fill') { const [q, v] = a.split('::'); await pg.locator(q).first().fill(v); await pg.waitForTimeout(500); }
  else if (cmd === 'sel') { const [q, v] = a.split('::'); await pg.locator(q).first().selectOption(v); await pg.waitForTimeout(500); }
  else if (cmd === 'scroll') { await pg.evaluate((y) => { (document.querySelector('.panel') && innerWidth > 860 ? document.querySelector('.panel') : document.scrollingElement).scrollTo(0, y); }, +a); await pg.waitForTimeout(400); }
  else if (cmd === 'eval') console.log(JSON.stringify(await pg.evaluate(a)));
  else if (cmd === 'over') console.log('overflow', await pg.evaluate(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll('body *')].filter((e) => { const b = e.getBoundingClientRect(); if (b.right <= w + 1 || !b.width) return false; for (let p = e.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p !== document.body) return false; return true; }).slice(0, 6).map((e) => e.tagName + '.' + e.className); }));
  else if (cmd === 'shot') { const f = `${outPrefix}${a || n++}.jpg`; await pg.screenshot({ path: f, type: 'jpeg', quality: 82, fullPage: a.startsWith('full') }); console.log(f); }
}
await br.close();
