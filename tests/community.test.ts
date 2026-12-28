import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_RECIPE } from '../src/engine/recipe';

const [A, B, S] = ['a', 'b', 'c'].map((c) => `${c.repeat(8)}-0000-4000-8000-000000000000`);
let db: PGlite;
const as = async <T = any>(who: string | null, q: string, v: unknown[] = []): Promise<T[]> => {
  await db.exec(`reset role; select set_config('app.uid', '${who ?? ''}', false); set role ${who ? 'authenticated' : 'anon'};`);
  try { return (await db.query<T>(q, v)).rows; } finally { await db.exec('reset role'); }
};
const share = (who: string, name: string, remix: string | null = null) => as(who, `insert into designs (author, name, style, recipe, maker_height, remix_of) values ($1, $2, 'vanguard', $3, 1700, $4) returning id`, [who, name, JSON.stringify(DEFAULT_RECIPE), remix]).then((r) => r[0].id as string);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;`);
  for (const f of ['0001_community', '0002_ai']) await db.exec(readFileSync(`supabase/migrations/${f}.sql`, 'utf8'));
  for (const u of [A, B, S]) await db.query('insert into auth.users values ($1)', [u]);
}, 60000);

describe('community rules', () => {
  it('counts likes and remixes from others, and lets anyone read the feed', async () => {
    const id = await share(A, 'First'), own = await share(A, 'Own remix', id); await share(B, 'Remix', id);
    await as(B, 'insert into likes (design) values ($1)', [id]);
    const f = await as(null, 'select id, likes, remixes, week_likes from design_feed'), row = f.find((r) => r.id === id);
    expect(row).toMatchObject({ likes: 1, remixes: 1, week_likes: 1 }); expect(f.some((r) => r.id === own)).toBe(true);
  });
  it('refuses to act as someone else', async () => {
    await expect(as(B, `insert into designs (author, name, style, recipe, maker_height) values ($1, 'Fake', 'exo', $2, 1700)`, [A, JSON.stringify(DEFAULT_RECIPE)])).rejects.toThrow(/row-level security/);
    await expect(as(null, 'select * from orders')).rejects.toThrow(/permission denied/);
    await expect(as(B, `update designs set name = 'Hacked'`)).rejects.toThrow(/permission denied/);
    const mine = await share(A, 'Mine'); await as(B, 'delete from designs where id = $1', [mine]);
    expect(await as(A, 'select id from designs where id = $1', [mine])).toHaveLength(1);
  });
  it('keeps new shops hidden until approved, and nobody can approve their own', async () => {
    const [{ id }] = await as(S, `insert into partners (name, place, country, bed, machines, materials, per_gram, per_hour, per_piece, minimum, shipping, approved) values ('Shop', 'Ghent', 'BE', '{256,256,256}', 2, '{pla}', 0.05, 1, 2, 25, 10, true) returning id`);
    await as(S, 'update partners set approved = true where id = $1', [id]);
    expect(await as(A, 'select id from partners')).toHaveLength(0);
    const order = `insert into orders (partner, title, parts, codes, quote) values ($1, 'Chest', '{chest}', '{CH-1}', '{}') returning id`;
    await expect(as(A, order, [id])).rejects.toThrow(/row-level security/);
    await db.query('update partners set approved = true where id = $1', [id]);
    const [{ id: o }] = await as(A, order, [id]);
    expect(await as(B, 'select id from orders')).toHaveLength(0); expect(await as(S, 'select id from orders')).toHaveLength(1);
    await expect(as(A, `update orders set status = 'accepted' where id = $1`, [o])).rejects.toThrow(/cannot go from requested to accepted/);
    await expect(as(A, 'update orders set agreed_total = 1 where id = $1', [o])).rejects.toThrow(/Only the shop/);
    await as(S, `update orders set status = 'quoted', agreed_total = 80 where id = $1`, [o]);
    await expect(as(S, `update orders set status = 'accepted' where id = $1`, [o])).rejects.toThrow(/cannot go/);
    await as(A, `update orders set status = 'accepted' where id = $1`, [o]);
    await expect(as(S, `update orders set agreed_total = 900 where id = $1`, [o])).rejects.toThrow(/Only the shop/);
    expect((await as(A, 'select status, agreed_total from orders'))[0]).toMatchObject({ status: 'accepted' });
  });
  it('gives everyone a limited number of AI designs a day', async () => {
    const turn = async (who: string | null) => (await as<{ ok: boolean }>(who, 'select take_ai_turn() as ok'))[0].ok;
    for (let i = 0; i < 15; i++) expect(await turn(A), `turn ${i}`).toBe(true);
    expect(await turn(A)).toBe(false); expect(await turn(A)).toBe(false); expect(await turn(B)).toBe(true);
    await expect(turn(null)).rejects.toThrow(/permission denied/); await expect(as(A, 'select * from ai_turns')).rejects.toThrow(/permission denied/); await expect(as(A, 'update ai_turns set n = 0')).rejects.toThrow(/permission denied/);
    await db.query(`update ai_turns set day = day - 1 where user_id = $1`, [A]); expect(await turn(A)).toBe(true);
  });
});
