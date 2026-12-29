import { beforeEach, describe, expect, it } from 'vitest';
import { DRAW, engineFor, MESHY, plan, TRIPO, TRIPO1 } from '../server/plan';
import { falCheck, FalError, falSculpt, findLink, forTests, MOST, sayError, straighten } from '../src/sculpt/fal';

/** A stand-in that answers in the shapes fal documents for its connector. */
const calls: { tool: string; input: any }[] = []; let rounds = 0, fail: any = null, tools = ['upload_file', 'submit_job', 'check_job', 'get_job_result'], asText = true, inline = true;
const props: Record<string, string[]> = { upload_file: ['url', 'data', 'file_name', 'user_intent'], submit_job: ['endpoint_id', 'input', 'submission_key'], check_job: ['request_id', 'endpoint_id', 'status_url', 'wait_seconds'], get_job_result: ['request_id', 'endpoint_id', 'response_url'] };
const wrap = (o: object) => (asText ? { content: [{ type: 'text', text: JSON.stringify(o) }] } : { content: [], structuredContent: o, payload: o });
const host = { use: async (n: string) => (n !== 'mcp' ? null : {
  listTools: async () => ({ servers: [{ server: 'fal', authStatus: 'connected', tools: tools.map((name) => ({ name, description: '' })) }] }),
  describeTool: async (_: string, t: string) => ({ inputSchema: { properties: Object.fromEntries(props[t].map((p) => [p, { type: p === 'input' ? 'object' : 'string' }])) } }),
  callTool: async (server: string, tool: string, input: any) => {
    expect(server).toBe('fal'); for (const k of Object.keys(input)) expect(props[tool]).toContain(k); calls.push({ tool, input }); if (fail) throw fail;
    if (tool === 'upload_file') return wrap({ file_url: `https://v3b.fal.media/files/a/${input.file_name.replace(/ /g, '-')}` });
    if (tool === 'submit_job') { rounds = 0; return wrap({ request_id: 'req-12345678', status_url: 'https://queue.fal.run/x/status', response_url: 'https://queue.fal.run/x' }); }
    const last = calls.filter((c) => c.tool === 'submit_job').at(-1)!.input.endpoint_id, res = last === DRAW ? { images: [{ url: `https://v3b.fal.media/files/b/drawn${calls.length}.png` }] } : { model_urls: { glb: { url: 'https://v3b.fal.media/files/c/model.glb' }, fbx: null }, thumbnail: { url: 'https://v3b.fal.media/files/c/thumb.png' } };
    if (tool === 'get_job_result') return wrap(res);
    return wrap(rounds++ < 1 ? { status: 'IN_PROGRESS' } : { status: 'COMPLETED', ...(inline ? { result: res } : {}) });
  },
}) };
const jpg = (n = 900) => new Blob([new Uint8Array(n)], { type: 'image/jpeg' });
beforeEach(async () => { calls.length = 0; fail = null; asText = inline = true; tools = ['upload_file', 'submit_job', 'check_job', 'get_job_result']; (globalThis as any).claude = host; forTests(1); });

describe('which generator gets the job', () => {
  it('never lets a back view get lost', () => {
    expect(engineFor('tripo', ['front', 'back'])).toBe('meshy'); expect(plan('tripo', true, ['front', 'back'])).toMatchObject({ model: MESHY, views: ['front', 'back'] });
    expect(plan('tripo', true, ['back', 'front', 'left'])).toMatchObject({ model: TRIPO, views: ['front', 'left', 'back'] }); expect(plan('tripo', false, ['front']).model).toBe(TRIPO1);
    expect(engineFor('tripo', ['front', 'right'])).toBe('meshy'); expect(plan('meshy', true, ['front']).input(['u'])).toMatchObject({ image_urls: ['u'] });
  });
});
describe('sculpting through the viewer\'s own fal connector', () => {
  it('knows whether fal is there', async () => { expect(await findLink()).toBe('ready'); forTests(1); (globalThis as any).claude = { use: async () => null }; expect(await findLink()).toBe('add'); forTests(1); (globalThis as any).claude = undefined; expect(await findLink()).toBe('none'); });
  it('sends the pictures, waits and gives the model address', async () => {
    for (const t of [true, false]) for (const i of [true, false]) {
      asText = t; inline = i; calls.length = 0; forTests(1); await findLink(); const j = await falSculpt('tripo', true, { front: jpg(), back: jpg() });
      expect(j).toMatchObject({ model: MESHY, id: 'req-12345678' }); const sub = calls.find((c) => c.tool === 'submit_job')!; expect(sub.input.input.image_urls).toEqual(['https://v3b.fal.media/files/a/front.jpg', 'https://v3b.fal.media/files/a/back.jpg']); expect(sub.input.submission_key).toMatch(/^[\w-]{36}$/);
      expect(await falCheck(j)).toEqual({ state: 'working' }); expect(await falCheck(j)).toEqual({ state: 'done', file: 'https://v3b.fal.media/files/c/model.glb' });
    }
    expect(calls.filter((c) => c.tool === 'upload_file').every((c) => c.input.data.length < 64_000)).toBe(true); expect(Math.ceil(MOST / 3) * 4).toBeLessThan(64_000);
  });
  it('draws the figure upright, and shows the front to the one who draws the back', async () => {
    await findLink(); const r = await straighten([jpg()], () => undefined), d = calls.filter((c) => c.tool === 'submit_job').map((c) => c.input.input); expect(d).toHaveLength(2); expect(d[1].image_urls[0]).toBe(r.front); expect(r.back).not.toBe(r.front); expect(d[0].prompt).toContain('straight from the front');
  });
  it('says what to do when it fails', async () => {
    await findLink(); fail = { code: 'server_not_connected', message: 'x' }; await expect(falSculpt('tripo', true, { front: jpg() })).rejects.toMatchObject({ link: 'add' });
    fail = { code: 'tool_error', message: 'Exhausted balance. Top up' }; await expect(falSculpt('tripo', true, { front: jpg() })).rejects.toThrow(/no credit/);
    expect(sayError({ code: 'upstream_error' }, true).message).toContain('pay twice'); expect(sayError({ code: 'approval_required' }, true)).toBeInstanceOf(FalError);
  });
  it('trusts no address outside fal', async () => { const h = { use: async () => ({ ...(await host.use('mcp'))!, callTool: async () => wrap({ file_url: 'https://evil.example/a.jpg' }) }) }; (globalThis as any).claude = h; forTests(1); await findLink(); await expect(falSculpt('tripo', true, { front: jpg() })).rejects.toThrow(/no address/); });
});
