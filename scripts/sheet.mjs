import sharp from '/opt/npm-tools/node_modules/sharp/dist/index.mjs';
const [out, w, ...f] = process.argv.slice(2); const W = +w;
const im = await Promise.all(f.map(async (x) => sharp(x).resize({ width: W }).toBuffer({ resolveWithObject: true })));
const H = Math.max(...im.map((i) => i.info.height));
await sharp({ create: { width: W * im.length, height: H, channels: 3, background: '#fff' } }).composite(im.map((i, k) => ({ input: i.data, left: k * W, top: 0 }))).jpeg({ quality: 85 }).toFile(out);
