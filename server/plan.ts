/** What goes to which 3D generator, shared by the server and by the page inside Claude. */
export type View = 'front' | 'left' | 'back' | 'right';
export const SIDES: View[] = ['front', 'left', 'back', 'right'];
export const ENGINES = {
  tripo: { name: 'Tripo H3.5', price: 0.55, fine: 0.75 },
  meshy: { name: 'Meshy 7.5', price: 1.4, fine: 1.6 },
} as const;
export type Engine = keyof typeof ENGINES;
/** One picture drawn by the image model. */
export const DRAW_PRICE = 0.15;
export const DRAW = 'fal-ai/nano-banana-pro/edit', TRIPO = 'tripo3d/h3.5/multiview-to-3d', TRIPO1 = 'tripo3d/h3.5/image-to-3d', MESHY = 'meshy/v7.5/multi-image-to-3d';

/** Tripo reads its pictures by position: front, left, back, right. With a gap in that row it would lose a side, and Meshy takes any mix. */
export const engineFor = (want: Engine, has: View[]): Engine => (want === 'tripo' && SIDES.some((v, i) => has.includes(v) && !SIDES.slice(0, i).every((q) => has.includes(q))) ? 'meshy' : want);
export function plan(want: Engine, fine: boolean, has: View[]): { engine: Engine; model: string; views: View[]; input: (urls: string[]) => Record<string, unknown> } {
  const engine = engineFor(want, has), views = SIDES.filter((v) => has.includes(v));
  if (engine === 'meshy') return { engine, model: MESHY, views, input: (image_urls) => ({ image_urls, geometry_resolution: '4k', should_remesh: false, should_texture: true, texture_resolution: fine ? '8k' : '4k', target_formats: ['glb'], image_enhancement: false }) };
  const how = { texture: true, pbr: false, texture_quality: fine ? 'extreme' : 'standard', geometry_quality: 'detailed', face_limit: 2_000_000, upscale: true, orientation: 'default' };
  return views.length > 1 ? { engine, model: TRIPO, views, input: (image_urls) => ({ image_urls, ...how }) } : { engine, model: TRIPO1, views, input: ([image_url]) => ({ image_url, ...how }) };
}
/** Asks the image model for a figure that a generator can read: upright, arms free, nothing in the hands. */
export const figurePrompt = (side: 'front' | 'back', first: boolean) => `The reference pictures show one character${first ? '' : '. The first picture is the approved front view'}. Draw that same character once, the whole figure from head to toe, seen straight from the ${side}.
Standing upright and relaxed, feet a little apart, both arms straight and about 35 degrees away from the body, hands open and empty. Leave out weapons, effects, the ground, other people and loose cloth that hides the armour.
Keep the proportions, armour, ornaments, wear, colours and materials exactly as in the references. What they do not show, complete in the same style. No perspective, plain light grey background, soft even light, no shadow, no text, no frame.`;
