import { type Body, type Frame, makeBody } from '../engine/measures';
import { type CrestId, DEFAULT_RECIPE, type Finish, type PartCfg, type PartId, type Recipe, type StyleId } from '../engine/recipe';
import type { Partner } from '../engine/estimate';

export interface Design {
  id: string; name: string; by: string; body: Body; sharesBody: boolean; story: string; tags: string[];
  recipe: Recipe; created: string; likes: number; remixes: number; builds: number;
  week: { likes: number; remixes: number; builds: number }; remixOf?: string; sample?: boolean; mine?: boolean;
}

const mk = (id: string, name: string, height: number, weight: number, frame: Frame, over = {}) => makeBody({ id, name, height, weight, frame, over });
/** Invented makers with different builds, so the refit has something to show before real people join. */
const M = {
  ilse: mk('ilse', 'Ilse', 1680, 63, 'curved'), tibo: mk('tibo', 'Tibo', 1880, 92, 'broad'), noor: mk('noor', 'Noor', 1590, 55, 'curved'),
  marek: mk('marek', 'Marek', 1790, 104, 'broad', { waist: 1080, hip: 1120 }), june: mk('june', 'June', 1740, 66, 'even'), ayo: mk('ayo', 'Ayo', 1930, 84, 'even'),
};
type Mk = keyof typeof M;
const NOW = Date.UTC(2026, 11, 28), day = 864e5;
const R = (name: string, style: StyleId, c: [string, string, string, string, string], finish: Finish, crest: CrestId, x: Partial<Recipe> = {}): Recipe => ({ ...DEFAULT_RECIPE, name, style, colors: { primary: c[0], secondary: c[1], trim: c[2], glow: c[3], suit: c[4] }, finish, crest, ...x });
const off = (...p: PartId[]): Partial<Record<PartId, PartCfg>> => Object.fromEntries(p.map((k) => [k, { on: false }]));
const WEAR: Record<string, number> = {'coral-courier': 0.18, 'saltglass-knight': 0.12, 'lantern-warden': 0.15, 'deep-rig-nine': 0.62, 'moth-regent': 0.1, 'orchard-guard': 0.35, 'night-ferry': 0.28, 'bramble': 0.5, 'tin-parade': 0.04, 'harbour-hauler': 0.55, 'glasshouse': 0.02, 'ember-march': 0.7};
const D = (id: string, by: Mk, age: number, stats: [number, number, number], week: [number, number, number], tags: string[], story: string, recipe: Recipe, remixOf?: string): Design => ({
  id, name: recipe.name, by: M[by].name, body: M[by], sharesBody: true, story, tags, recipe: { ...recipe, wear: WEAR[id] ?? recipe.wear }, created: new Date(NOW - age * day).toISOString(), likes: stats[0], remixes: stats[1], builds: stats[2], week: { likes: week[0], remixes: week[1], builds: week[2] }, remixOf, sample: true,
});

export const SAMPLES: Design[] = [
  D('coral-courier', 'ilse', 9, [212, 31, 6], [148, 19, 4], ['sci-fi', 'full suit'], 'A message runner from a flooded city. Light panels, no sharp corners, and I can still sit on the tram in it.', R('Coral Courier', 'vanguard', ['#ef8d72', '#3d2b46', '#f7ead2', '#ffe08a', '#2a2233'], 'satin', 'none', { point: 0.5, bulk: 0.35 })),
  D('saltglass-knight', 'june', 41, [604, 72, 23], [66, 8, 3], ['fantasy', 'full suit'], 'Fluted plate in sea-glass colours. The keel on the chest does most of the work, so keep the paint simple.', R('Saltglass Knight', 'paladin', ['#7fb7b2', '#2e5f6b', '#e9d9a6', '#fff3c4', '#1f2a30'], 'gloss', 'fin', { point: 0.7, bulk: 0.3 })),
  D('lantern-warden', 'noor', 23, [388, 44, 11], [97, 12, 3], ['fantasy', 'open face', 'full suit'], 'Open helmet, because I wanted people to see the make-up. The halo comes off with six magnets for the train.', R('Lantern Warden', 'lamellar', ['#a8322d', '#2a2024', '#e8b64c', '#ffd98a', '#1f1a20'], 'gloss', 'halo', { bulk: 0.4 })),
  D('deep-rig-nine', 'marek', 64, [471, 38, 19], [31, 4, 1], ['sci-fi', 'heavy', 'full suit'], 'Mining rig for big people. The vents are real holes, and you will be grateful for them by noon.', R('Deep Rig Nine', 'exo', ['#dba32b', '#39444a', '#ece6d6', '#ff9a5c', '#23282b'], 'matte', 'antennae', { bulk: 0.75, relief: 1.1 })),
  D('moth-regent', 'ayo', 5, [96, 9, 1], [96, 9, 1], ['creature', 'full suit'], 'Segmented shell and long horns. Print the horns solid at the tips, they get knocked in crowds.', R('Moth Regent', 'chitin', ['#4b3f8f', '#23777f', '#e58ab8', '#c6ff9e', '#1a1726'], 'gloss', 'horns', { point: 0.95, bulk: 0.45 })),
  D('orchard-guard', 'tibo', 88, [355, 57, 16], [18, 3, 1], ['fantasy', 'half suit'], 'Chest, shoulders and arms only. A weekend of printing, and it goes over normal trousers.', R('Orchard Guard', 'paladin', ['#5c7a3d', '#38452c', '#d8b36a', '#f4e6a8', '#3a2c22'], 'satin', 'none', { point: 0.45, parts: off('thigh', 'knee', 'shin', 'boot', 'tasset', 'helm') })),
  D('night-ferry', 'june', 17, [173, 15, 4], [58, 6, 2], ['sci-fi', 'full suit'], 'Dark blue with one warm light on every piece. The forearms are longer than usual because my sleeves kept showing.', R('Night Ferry', 'vanguard', ['#2c4a7c', '#141b2c', '#c9d4e4', '#ffb45e', '#10141f'], 'metal', 'antennae', { point: 0.8, parts: { forearm: { on: true, l: 1.08 } } })),
  D('bramble', 'noor', 3, [61, 5, 0], [61, 5, 0], ['creature', 'remix', 'full suit'], 'Moth Regent, but overgrown. Smaller horns and a matte finish.', R('Bramble', 'chitin', ['#6b7f4a', '#4a3528', '#c8553d', '#ffe58a', '#2a231d'], 'matte', 'fin', { point: 1, bulk: 0.2, relief: 1.25 }), 'moth-regent'),
  D('tin-parade', 'marek', 132, [298, 49, 21], [9, 1, 1], ['parade', 'full suit'], 'Marching-band armour. Every plate is one colour, so you can print it without painting.', R('Tin Parade', 'lamellar', ['#dfe4e6', '#c23b3b', '#2d4f9e', '#ffffff', '#23283a'], 'gloss', 'fin', { bulk: 0.55 })),
  D('harbour-hauler', 'ayo', 29, [127, 18, 7], [36, 5, 2], ['sci-fi', 'remix', 'full suit'], 'Deep Rig in dock colours, slimmed down for a tall, thin frame.', R('Harbour Hauler', 'exo', ['#2f8f9d', '#22343b', '#f26b3a', '#fff0b8', '#1c2529'], 'satin', 'none', { bulk: 0.35, relief: 0.9 }), 'deep-rig-nine'),
  D('glasshouse', 'ilse', 54, [241, 26, 8], [22, 2, 1], ['fantasy', 'light', 'full suit'], 'Thin walls and few pieces. Made for a summer con in 33 degrees.', R('Glasshouse', 'vanguard', ['#f3efe4', '#6aa58f', '#e3785a', '#d9ffe9', '#445a54'], 'gloss', 'halo', { bulk: 0.1, wall: 2.4, point: 0.6, parts: off('upperarm', 'elbow', 'thigh') })),
  D('ember-march', 'tibo', 12, [164, 20, 5], [83, 11, 3], ['fantasy', 'heavy', 'full suit'], 'Black iron with orange edges. Gloss black shows every layer line, so sand it twice.', R('Ember March', 'paladin', ['#2d2a2e', '#4a2a22', '#e2672b', '#ffb03a', '#171416'], 'metal', 'horns', { point: 0.85, bulk: 0.6 })),
];

export const SORTS = { trending: 'Trending', popular: 'Most popular', new: 'New', alike: 'Built like me', saved: 'Saved', mine: 'Mine' } as const;
export type SortId = keyof typeof SORTS;
/** This week's activity counts, a real build most of all, and age slowly pulls a suit down. */
export const trendScore = (d: Design, now = Date.now()) => (d.week.likes + d.week.remixes * 4 + d.week.builds * 10) / Math.pow(Math.max(0, (now - +new Date(d.created)) / day) + 5, 0.55);
export const popularScore = (d: Design) => d.likes + d.remixes * 4 + d.builds * 10;

/** Made-up workshops, so quotes can be tried out. Replaced by real ones once shops sign up. */
export const SAMPLE_PARTNERS: Partner[] = [
  { id: 's-kade', name: 'Kade 12 Print', place: 'Antwerp', country: 'BE', about: 'Two large-bed machines. Good for chest plates and helmets in one piece.', bed: [420, 420, 480], machines: 2, materials: ['pla', 'petg'], perGram: 0.045, perHour: 1.4, perPiece: 3, minimum: 35, shipping: 12, finish: { raw: 0, sanded: 1.9 }, queueDays: 4, sample: true },
  { id: 's-lijn', name: 'Fijnlijn', place: 'Ghent', country: 'BE', about: 'Sands and primes in house. Slower, and pieces arrive ready for paint.', bed: [350, 350, 350], machines: 4, materials: ['pla', 'petg', 'asa'], perGram: 0.06, perHour: 1.6, perPiece: 4, minimum: 40, shipping: 10, finish: { raw: 0, sanded: 1.5, primed: 2.6 }, queueDays: 7, sample: true },
  { id: 's-farm', name: 'Printfarm Venlo', place: 'Venlo', country: 'NL', about: 'Twenty-four small machines. Fast and cheap for many small pieces.', bed: [256, 256, 256], machines: 24, materials: ['pla', 'petg', 'tpu'], perGram: 0.035, perHour: 0.8, perPiece: 1.5, minimum: 25, shipping: 14, finish: { raw: 0 }, queueDays: 2, sample: true },
  { id: 's-groot', name: 'Grootformaat Aachen', place: 'Aachen', country: 'DE', about: 'Metre-size bed. A whole back plate comes out without a seam.', bed: [800, 800, 900], machines: 1, materials: ['pla', 'petg', 'asa'], perGram: 0.055, perHour: 3.2, perPiece: 8, minimum: 60, shipping: 24, finish: { raw: 0, sanded: 2.1, primed: 3.2 }, queueDays: 9, sample: true },
];
