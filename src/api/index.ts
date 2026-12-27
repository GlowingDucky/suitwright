import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { type Body, makeBody } from '../engine/measures';
import { cleanRecipe, type PartId } from '../engine/recipe';
import type { Partner, Quote } from '../engine/estimate';
import { type Design, SAMPLE_PARTNERS, SAMPLES } from '../data/community';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined, key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
export const db: SupabaseClient | null = url && key ? createClient(url, key) : null;
export const online = !!db;
const need = () => { if (!db) throw new Error('No community server is connected.'); return db; };
const bad = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

/** Suits come from strangers: the recipe is cleaned and the body is rebuilt from known fields only. */
function toDesign(r: any): Design | null {
  const recipe = cleanRecipe(r.recipe);
  if (!recipe) return null;
  const h = Math.min(2200, Math.max(1200, +r.maker_height || 1750)), b = r.maker_body, est = makeBody({ id: r.author, name: r.handle ?? 'Someone', height: h, weight: 23 * (h / 1000) ** 2, frame: 'even' });
  const m = { ...est.m };
  if (b?.m) for (const k in m) { const v = b.m[k]; if (typeof v === 'number' && v > 50 && v < 2300) m[k as keyof typeof m] = v; }
  const d = b?.depth, ok = (v: unknown): v is number => typeof v === 'number' && v > 0.4 && v < 1.4;
  const body: Body = { ...est, m, depth: d && ok(d.chest) && ok(d.waist) && ok(d.hip) ? { chest: d.chest, waist: d.waist, hip: d.hip } : est.depth };
  return { id: r.id, name: recipe.name, by: r.handle ?? 'Someone', body, sharesBody: !!b, story: String(r.story ?? '').slice(0, 600), tags: (r.tags ?? []).slice(0, 6), recipe, created: r.created_at, likes: r.likes, remixes: r.remixes, builds: r.builds, week: { likes: r.week_likes, remixes: r.week_remixes, builds: r.week_builds }, remixOf: r.remix_of ?? undefined };
}

export async function listDesigns(): Promise<Design[]> {
  if (!db) return SAMPLES;
  const { data, error } = await db.from('design_feed').select('*').limit(200);
  bad(error);
  return (data ?? []).map(toDesign).filter((d): d is Design => !!d);
}
export async function publish(d: Design): Promise<string> {
  const c = need(), { data: u } = await c.auth.getUser();
  if (!u.user) throw new Error('Sign in first, under Settings.');
  const { data, error } = await c.from('designs').insert({ author: u.user.id, name: d.name, story: d.story, tags: d.tags, recipe: d.recipe, style: d.recipe.style, remix_of: d.remixOf ?? null, maker_height: d.body.m.height, maker_body: d.sharesBody ? { m: d.body.m, depth: d.body.depth } : null }).select('id').single();
  bad(error);
  return data!.id;
}
export async function setLike(id: string, on: boolean) {
  if (!db) return;
  const { data: u } = await db.auth.getUser();
  if (!u.user) return;
  const { error } = on ? await db.from('likes').upsert({ user_id: u.user.id, design: id }, { ignoreDuplicates: true }) : await db.from('likes').delete().eq('design', id).eq('user_id', u.user.id);
  bad(error);
}
export async function listPartners(): Promise<Partner[]> {
  if (!db) return SAMPLE_PARTNERS;
  const { data, error } = await db.from('partners').select('*').eq('approved', true);
  bad(error);
  return (data ?? []).map((p): Partner => ({ id: p.id, name: p.name, place: p.place, country: p.country, about: p.about, bed: p.bed, machines: p.machines, materials: p.materials, perGram: +p.per_gram, perHour: +p.per_hour, perPiece: +p.per_piece, minimum: +p.minimum, shipping: +p.shipping, finish: p.finish, queueDays: p.queue_days }));
}
export async function requestPrint(o: { partner: string; title: string; parts: PartId[]; codes: string[]; quote: Quote; note: string }) {
  const c = need(), { data: u } = await c.auth.getUser();
  if (!u.user) throw new Error('Sign in first, under Settings.');
  const { error } = await c.from('orders').insert({ customer: u.user.id, partner: o.partner, title: o.title, parts: o.parts, codes: o.codes, quote: o.quote, note: o.note });
  bad(error);
}
export async function signIn(email: string) { const { error } = await need().auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } }); bad(error); }
