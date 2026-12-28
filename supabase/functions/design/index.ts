// Supabase function: npx supabase functions deploy design
// Secrets: ANTHROPIC_API_KEY, and if you like SUITWRIGHT_MODEL and SUITWRIGHT_ORIGIN (the address of your site).
import { design } from '../_shared/design.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(f: (r: Request) => Promise<Response>): void };
const cors = { 'access-control-allow-origin': Deno.env.get('SUITWRIGHT_ORIGIN') ?? '*', 'access-control-allow-headers': 'authorization, apikey, content-type', 'access-control-allow-methods': 'POST' };
const say = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { ...cors, 'content-type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return say(405, 'method');
  const key = Deno.env.get('ANTHROPIC_API_KEY'), url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '', who = req.headers.get('authorization') ?? '';
  if (!key || !url) return say(503, 'off');
  if (+(req.headers.get('content-length') ?? 0) > 16_000_000) return say(413, 'size');
  const body = await req.json().catch(() => null); if (!body) return say(400, 'empty');
  // Counts one turn for the signed-in person. The database knows who that is and how many are left today.
  const turn = await fetch(`${url}/rest/v1/rpc/take_ai_turn`, { method: 'POST', headers: { authorization: who, apikey: anon, 'content-type': 'application/json' }, body: '{}' });
  if (turn.status === 401 || turn.status === 403) return say(401, 'signin');
  if (!turn.ok) return say(503, 'off');
  if ((await turn.json()) !== true) return say(429, 'today');
  const r = await design(body, { key, model: Deno.env.get('SUITWRIGHT_MODEL') }, req.signal);
  for (const [k, v] of Object.entries(cors)) r.headers.set(k, v);
  return r;
});
