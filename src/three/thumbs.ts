import type { Body } from '../engine/measures';
import type { Recipe } from '../engine/recipe';
import { Stage } from './stage';

const ready = import.meta.glob('../assets/suits/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const cache = new Map<string, string>(Object.entries(ready).map(([k, v]) => [k.replace(/^.*\/(.+)\.jpg$/, '$1'), v]));
let stage: Stage | null = null, chain: Promise<unknown> = Promise.resolve(), idle = 0;

/** A still of a suit. The starter suits ship as pictures; anything else is drawn once and remembered. */
export function picture(id: string, body: Body, recipe: Recipe, w = 400, h = 640): Promise<string> {
  const hit = cache.get(id);
  if (hit) return Promise.resolve(hit);
  const job = chain.then(async () => {
    const again = cache.get(id);
    if (again) return again;
    await new Promise((r) => setTimeout(r, 30));
    stage ??= new Stage(document.createElement('canvas'), { dpr: 1, preserve: true, ruler: false });
    stage.resize(w * 1.35, h * 1.1); stage.setSuit(body, recipe, 8); stage.setPose('hero', 0); stage.frame(null, false, 24); stage.draw();
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d')!.drawImage(stage.canvas, (stage.canvas.width - w) / 2, (stage.canvas.height - h) / 2, w, h, 0, 0, w, h);
    const url = c.toDataURL('image/jpeg', 0.85);
    cache.set(id, url);
    clearTimeout(idle); idle = setTimeout(() => { stage?.dispose(); stage = null; }, 4000) as unknown as number;
    return url;
  });
  chain = job.catch(() => undefined);
  return job;
}

/** A 4:5 card for posting, with the suit's name on a strip of tape. */
export async function shareCard(body: Body, recipe: Recipe, by: string, height: string): Promise<string> {
  const w = 1080, h = 1350, st = new Stage(document.createElement('canvas'), { dpr: 1, preserve: true });
  st.resize(w, h); st.setSuit(body, recipe, 5); st.setPose('hero', 0); st.frame(null, false, 22); st.draw();
  await document.fonts?.load('700 64px "Shantell Sans Variable"').catch(() => undefined);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d')!;
  x.drawImage(st.canvas, 0, 0, w, h); st.dispose();
  x.save(); x.translate(64, h - 210); x.rotate(-0.025); x.font = '700 64px "Shantell Sans Variable", sans-serif';
  const tw = Math.min(w - 128, x.measureText(recipe.name).width + 72);
  x.fillStyle = '#f4d35e'; x.fillRect(0, 0, tw, 104); x.fillStyle = '#10302c'; x.textBaseline = 'middle'; x.fillText(recipe.name, 36, 56, tw - 72); x.restore();
  x.fillStyle = '#dff1ea'; x.font = '500 30px "Archivo Variable", sans-serif'; x.fillText(`${by ? `By ${by}. ` : ''}Fitted to ${height}. Made with Suitwright.`, 68, h - 62);
  return c.toDataURL('image/png');
}

/** Front, back and face side by side, so the AI can see what its lines became. */
export function turnaround(body: Body, recipe: Recipe): Promise<Blob | undefined> {
  const job = chain.then(async () => {
    const w = 480, h = 900, c = document.createElement('canvas'); c.width = w * 3; c.height = h; const x = c.getContext('2d')!;
    stage ??= new Stage(document.createElement('canvas'), { dpr: 1, preserve: true, ruler: false });
    stage.resize(w, h); stage.setSuit(body, recipe, 7); stage.setPose('hero', 0);
    for (const [i, key, deg] of [[0, null, 16], [1, null, 196], [2, 'helm', 24]] as const) { stage.frame(key, false, deg); stage.draw(); x.drawImage(stage.canvas, 0, 0, stage.canvas.width, stage.canvas.height, i * w, 0, w, h); }
    clearTimeout(idle); idle = setTimeout(() => { stage?.dispose(); stage = null; }, 4000) as unknown as number;
    return new Promise<Blob | undefined>((ok) => c.toBlob((b) => ok(b ?? undefined), 'image/jpeg', 0.86));
  });
  chain = job.catch(() => undefined);
  return job.catch(() => undefined);
}
