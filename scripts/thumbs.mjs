// Renders the starter suits to src/assets/suits/*.jpg. Needs `npx vite --port 5199` running.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import sharp from '/opt/npm-tools/node_modules/sharp/dist/index.mjs';
const src = fs.readFileSync('src/data/community.ts', 'utf8'), ids = [...src.matchAll(/^  D\('([a-z-]+)'/gm)].map((m) => m[1]);
const pose = ['hero', 'stand', 'hero', 'stand', 'hero', 'stand', 'hero', 'stride', 'stand', 'hero', 'stand', 'hero'], deg = [24, -26, 30, 22, -24, 28, -30, 26, 20, -22, 34, -20];
fs.mkdirSync('src/assets/suits', { recursive: true }); fs.mkdirSync('shots', { recursive: true });
execFileSync('node', ['scripts/shot.mjs', JSON.stringify(ids.map((id, i) => ({ id, out: `shots/t-${id}.jpg`, w: 900, h: 1200, deg: deg[i], pose: pose[i], sp: 4, ruler: false })))], { stdio: 'inherit' });
for (const id of ids) await sharp(`shots/t-${id}.jpg`).extract({ left: 150, top: 60, width: 600, height: 1080 }).resize({ width: 400, height: 640, fit: 'cover', position: 'top' }).jpeg({ quality: 80, mozjpeg: true }).toFile(`src/assets/suits/${id}.jpg`);
