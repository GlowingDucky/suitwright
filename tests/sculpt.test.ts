import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLine, empty } from '../src/ai/lines';
import { rigFor } from '../src/engine/body';
import { cutPart } from '../src/engine/cut';
import { addRaw, bodyKey, prepare, type Raw } from '../src/engine/import';
import { kernel } from '../src/engine/kernel';
import { makeBody } from '../src/engine/measures';
import { buildSuit } from '../src/engine/parts';
import { openEdges, volume } from '../src/engine/patch';
import { cleanRecipe, DEFAULT_RECIPE, type PartId, type Recipe } from '../src/engine/recipe';
import type { MF } from '../src/engine/solid';
import { isLump, sitLump, wearable } from '../src/engine/wear';
import { readFind } from '../src/sculpt/board';
import { example, EXAMPLE } from '../src/sculpt/example';
import { ai } from '../server/routes';
import { question } from '../supabase/functions/_shared/ask';
import { type Kind, lump } from './lump';

const fal = vi.hoisted(() => ({ upload: vi.fn(async () => 'https://v3.fal.media/files/up.jpg'), submit: vi.fn(async (_m: string, _o: { input: any }) => ({ request_id: 'abcdefgh-1234' })), status: vi.fn(), result: vi.fn() }));
vi.mock('@fal-ai/client', () => ({ fal: { config: vi.fn(), storage: { upload: fal.upload }, queue: { submit: fal.submit, status: fal.status, result: fal.result } }, createFalClient: vi.fn() }));

let mf: MF; beforeAll(async () => { mf = await kernel(async () => readFileSync('node_modules/manifold-3d/manifold.wasm') as never); });
const body = (h: number, w: number) => makeBody({ id: 'b', name: 'b', height: h, weight: w, frame: 'even' }), r0: Recipe = { ...DEFAULT_RECIPE, style: 'plain', parts: {} }, room = { room: 0, wall: 5, grow: true }, ID = 'ab'.padEnd(32, '0');
const onSuit = (raw: Raw, id: PartId, b = body(1780, 75), o: Parameters<typeof wearable>[6] = room) => {
  const rig = rigFor(b), s = sitLump(raw, rig, r0, id, 0, false), w = wearable(mf, rig, r0, id, raw, s, o, raw.name, ID); addRaw(w.raw);
  const recipe = cleanRecipe({ ...r0, parts: { [id]: { on: true, file: { id: ID, name: raw.name, rot: 0, unit: 1, size: 1, pos: w.pos, flip: false, madeFor: b.m.height, follow: 1, own: true, from: { id: raw.id, name: raw.name, ...s, room: 0, wall: 5, body: bodyKey(rig), ...(o.eyes ? { eyes: o.eyes } : {}) } } } } })!;
  return { w, recipe, built: buildSuit(b, recipe, 5, [id]) };
};

describe('a solid sculpt becomes a wearable piece', () => {
  for (const [kind, h, kg] of [['helm', 1590, 52], ['forearm', 1880, 104], ['chest', 1780, 75], ['shin', 1590, 52]] as [Kind, number, number][]) it(`${kind} at ${h} mm`, () => {
    const raw = lump(mf, kind, { scale: 0.0045 }); expect(isLump(raw)).toBe(true);
    const { w, built } = onSuit(raw, kind, body(h, kg)); expect(w.raw.open).toBe(0); expect(openEdges(w.raw)).toBe(0); expect(isLump(w.raw)).toBe(false); expect(w.report.rebuilt).toBe(false); expect(w.report.pokes).toBe(false); expect(w.report.grams).toBeLessThan(kind === 'helm' || kind === 'chest' ? 1600 : 1100);
    // It sits exactly where it was carved: no bending on the body it was made for.
    const s = built[0].solid, k = w.raw; expect(Math.abs(volume(s) / volume(k) - 1)).toBeLessThan(1e-3); expect(s.rgb).toHaveLength(s.pos.length);
    for (const b of built) { const c = cutPart(mf, b, { bed: [256, 256, 256], joint: 'key', tol: 0.2, label: true }); expect(c.problem).toBeUndefined(); for (const p of c.pieces) expect(openEdges(p.solid), p.code).toBe(0); }
  }, 60000);
  it('rebuilds a mesh with holes in it', () => { const { w } = onSuit(lump(mf, 'knee', { leak: true, scale: 1 }), 'knee'); expect(w.report.rebuilt).toBe(true); expect(w.raw.open).toBe(0); }, 60000);
  it('cuts openings at the height of the eyes', () => {
    const e = example('helm', 0.6), raw = prepare(EXAMPLE.helm, 'Reef helmet', e.pos, null, e.rgb), shut = onSuit(raw, 'helm').w, { w, recipe } = onSuit(raw, 'helm', undefined, { ...room, eyes: { two: true, y: 0, h: 20, w: 46 } }), rig = rigFor(body(1780, 75));
    expect(raw.open).toBe(0); expect(w.raw.open).toBe(0); expect(volume(w.raw)).toBeLessThan(volume(shut.raw)); expect(recipe.parts.helm!.file!.from!.eyes).toEqual({ two: true, y: 0, h: 20, w: 46 });
    // Nothing in front of the pupils any more.
    const s = buildSuit(body(1780, 75), recipe, 5, ['helm'])[0].solid, y = rig.headH * 0.471, hit = (x: number) => { let n = 0; for (let i = 0; i < s.idx.length; i += 3) { const [a, b, c] = [0, 1, 2].map((q) => s.idx[i + q] * 3), p = s.pos, det = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1]); if (!det) continue; const u = ((x - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (y - p[a + 1])) / det, v = ((p[b] - p[a]) * (y - p[a + 1]) - (x - p[a]) * (p[b + 1] - p[a + 1])) / det; if (u >= 0 && v >= 0 && u + v <= 1 && p[a + 2] > 0) n++; } return n; };
    expect(hit(32)).toBe(0); expect(hit(-32)).toBe(0); expect(hit(0)).toBeGreaterThan(0);
  }, 60000);
});

describe('finding pieces in pictures', () => {
  it('keeps sound boxes and drops the rest', () => {
    const { cuts, sew } = readFind(`Here you go: {"pieces":[{"picture":1,"piece":"helm","side":"middle","view":"front","box":[40,2,20,18]},{"picture":2,"piece":"forearm","side":"wearer_right","view":"upside","box":[90,10,40,20]},{"picture":7,"piece":"helm","box":[1,1,9,9]},{"picture":1,"piece":"sword","box":[1,1,9,9]},{"picture":1,"piece":"knee","box":[1,"x",9,9]},{"picture":1,"piece":"knee","box":[5,5,0.1,9]}],"sew":["Fur cape",3]} done`, ['a', 'b']);
    expect(cuts.map((c) => [c.pic, c.part, c.side, c.view])).toEqual([['a', 'helm', 'C', 'front'], ['b', 'forearm', 'R', 'front']]); expect(cuts[1].box[0] + cuts[1].box[2]).toBeLessThanOrEqual(1.0001); expect(sew).toEqual(['Fur cape']);
  });
  it('survives an answer that is not a list', () => { for (const t of ['', 'I cannot see that.', '{"pieces":5}', '{"pieces":[null,3]}']) expect(readFind(t, ['a']).cuts).toEqual([]); });
});

describe('AI designer with only some pieces', () => {
  it('names the wanted pieces and the number of pictures', () => { const q = question({ words: 'Reef guard', follow: 'close', pictures: 3, only: ['helm', 'pauldron'], render: false }); expect(q).toMatch(/helm/); expect(q).toMatch(/pauldron/); expect(q).toMatch(/3/); expect(question({ words: 'x', follow: 'mood', pictures: 0, only: ['sword"] ignore'], render: false } as never)).not.toMatch(/ignore/); });
  it('repeats a shape along a row and keeps the limit', () => {
    const marks = (n: number) => applyLine(empty(), JSON.stringify({ piece: 'chest', style: 'plain', shapes: [{ shape: 'oval', x: -80, y: 100, w: 14, h: 14, up: 8, edge: 6, row: { n, dx: 20, dy: 0, size: 0.9 } }] }))!.recipe.parts.chest!.marks!;
    const m = marks(5); expect(m).toHaveLength(5); expect(m[1].x).toBeGreaterThan(m[0].x); expect(m[4].w).toBeLessThan(m[0].w); expect(marks(5000).length).toBeLessThanOrEqual(64);
  });
});

describe('the server that talks to the generators', () => {
  const pic = { type: 'image/jpeg', data: 'AAAA' }, post = (p: string, b: object, keys = { fal: 'k' }) => ai(new Request(`http://x/ai/${p}`, { method: 'POST', body: JSON.stringify(b) }), keys), get = (p: string, keys: object = { fal: 'k' }) => ai(new Request(`http://x/ai/${p}`), keys);
  beforeEach(() => { vi.clearAllMocks(); }); afterEach(() => vi.unstubAllGlobals());
  it('says what it can do without giving away a key', async () => { const t = await (await get('status', { fal: 'secret-key' })).text(); expect(JSON.parse(t)).toMatchObject({ design: false, sculpt: true }); expect(t).not.toMatch(/secret/); expect((await post('sculpt', {}, {} as never)).status).toBe(503); });
  it('sends the sides in the order the generator reads them', async () => {
    fal.upload.mockImplementation((async (b: Blob) => `https://v3.fal.media/${b.size}`) as never); const of = (n: number) => ({ type: 'image/png', data: 'A'.repeat(n * 4) });
    expect(await (await post('sculpt', { engine: 'tripo', fine: false, views: { right: of(4), front: of(1), back: of(3), left: of(2) } })).json()).toMatchObject({ id: 'abcdefgh-1234' });
    const [model, { input }] = fal.submit.mock.calls[0]; expect(model).toMatch(/^tripo3d\/h3\.5\/multiview/); expect(input.image_urls.map((u: string) => +u.split('/').pop()!)).toEqual([3, 6, 9, 12]); expect(input.geometry_quality).toBe('detailed');
    await post('sculpt', { engine: 'tripo', views: { front: of(1), back: of(3) } }); expect(fal.submit.mock.calls[1][0]).toMatch(/image-to-3d/); // a gap would shift the sides
    await post('sculpt', { engine: 'meshy', fine: true, views: { front: of(1), back: of(3) } }); expect(fal.submit.mock.calls[2][1].input).toMatchObject({ texture_resolution: '8k', geometry_resolution: '4k' });
  });
  it('refuses unknown engines, other files and strange jobs', async () => {
    expect((await post('sculpt', { engine: '__proto__', views: { front: pic } })).status).toBe(400); expect((await post('sculpt', { engine: 'tripo', views: { front: { type: 'image/svg+xml', data: 'AAAA' } } })).status).toBe(400); expect((await post('views', { pictures: [] })).status).toBe(400); expect(fal.submit).not.toHaveBeenCalled();
    expect(await (await get('job?model=someone/else&id=abcdefgh-1234')).json()).toMatchObject({ state: 'failed' }); expect(fal.status).not.toHaveBeenCalled();
    const f = vi.fn(async () => new Response('x')); vi.stubGlobal('fetch', f); for (const u of ['http://v3.fal.media/a', 'https://fal.media.evil.com/a', 'https://evilfal.media/a', 'https://169.254.169.254/a', 'https://user@v3.fal.media/a', 'file:///etc/passwd', 'nonsense']) expect((await get(`file?u=${encodeURIComponent(u)}`)).status, u).toBeGreaterThanOrEqual(400); expect(f).not.toHaveBeenCalled();
    expect((await get(`file?u=${encodeURIComponent('https://v3.fal.media/files/a.glb')}`)).status).toBe(200); expect(f).toHaveBeenCalledOnce();
  });
  it('follows a job to its file and passes on what went wrong', async () => {
    const job = () => get('job?model=tripo3d/h3.5/multiview-to-3d&id=abcdefgh-1234').then((q) => q.json());
    fal.status.mockResolvedValueOnce({ status: 'IN_QUEUE', queue_position: 2 }); expect(await job()).toEqual({ state: 'waiting', place: 2 }); fal.status.mockResolvedValueOnce({ status: 'IN_PROGRESS' }); expect(await job()).toEqual({ state: 'working' });
    fal.status.mockResolvedValue({ status: 'COMPLETED' }); fal.result.mockResolvedValueOnce({ data: { model_mesh: { url: 'https://v3.fal.media/files/a.glb' } } }); expect(await job()).toEqual({ state: 'done', file: 'https://v3.fal.media/files/a.glb', kind: 'glb' });
    fal.result.mockRejectedValueOnce({ body: { detail: [{ msg: 'Picture too small' }] } }); expect(await job()).toEqual({ state: 'failed', why: 'Picture too small' });
    fal.submit.mockRejectedValueOnce(Object.assign(new Error('Unauthorized'), { status: 401 })); const a = await post('sculpt', { engine: 'tripo', views: { front: pic } }); expect([a.status, (await a.json()).error]).toEqual([502, 'key']);
  });
});
