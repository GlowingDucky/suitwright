import { create } from 'zustand';
import { addRaw, autoPlace, getRaw, guessPiece, type Raw } from './engine/import';
import { rigFor } from './engine/body';
import { prep } from './engine/client';
import type { Body } from './engine/measures';
import { PARTS, plainPlate } from './engine/parts';
import type { FileRef, PartId, Recipe } from './engine/recipe';

/** Model files stay in this browser. They are never uploaded and never part of a share link. */
interface Files { tick: number; list: { id: string; name: string; tris: number; open: number }[]; ready: boolean; picture: string }
export const useFiles = create<Files>(() => ({ tick: 0, list: [], ready: false, picture: '' }));
const note = (r: Raw) => ({ id: r.id, name: r.name, tris: r.idx.length / 3, open: r.open });

let dbp: Promise<IDBDatabase | null> | null = null;
const db = () => (dbp ??= new Promise((ok) => { try { const q = indexedDB.open('suitwright', 1); q.onupgradeneeded = () => { q.result.createObjectStore('files', { keyPath: 'id' }); q.result.createObjectStore('misc'); }; q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); } catch { ok(null); } }));
const run = async <T>(store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> => { const d = await db(); if (!d) return null; return new Promise((ok) => { try { const q = f(d.transaction(store, mode).objectStore(store)); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); } catch { ok(null); } }); };

void (async () => {
  const all = ((await run('files', 'readonly', (s) => s.getAll())) ?? []) as Raw[], pic = (await run('misc', 'readonly', (s) => s.get('picture'))) as string | null;
  for (const r of all) if (r?.pos instanceof Float32Array && r.idx instanceof Uint32Array) addRaw(r);
  useFiles.setState((s) => ({ tick: s.tick + (all.length ? 1 : 0), list: [...s.list, ...all.filter((r) => !s.list.some((l) => l.id === r.id)).map(note)], ready: true, picture: s.picture || (pic ?? '') }));
})();

async function fingerprint(buf: ArrayBuffer): Promise<string> {
  if (crypto.subtle) return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  const u = new Uint8Array(buf); let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < u.length; i++) { a = Math.imul(a ^ u[i], 16777619); b = Math.imul(b + u[i], 0x9e3779b1) ^ (b >>> 13); } return [a, b, u.length, a ^ b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
export async function takeFile(f: File): Promise<Raw> {
  const id = await fingerprint(await f.arrayBuffer()), have = getRaw(id);
  if (have) return have;
  const { readMesh } = await import('./ui/meshfile'), m = await readMesh(f, true), raw = await prep(id, f.name.slice(0, 80), m.pos, m.rgb);
  keepRaw(raw); return raw;
}
export function keepRaw(raw: Raw) { addRaw(raw); void run('files', 'readwrite', (s) => s.put(raw)); useFiles.setState((s) => ({ tick: s.tick + 1, list: [...s.list.filter((l) => l.id !== raw.id), note(raw)] })); }
export function forgetFile(id: string) { void run('files', 'readwrite', (s) => s.delete(id)); useFiles.setState((s) => ({ list: s.list.filter((l) => l.id !== id) })); }
export function setPicture(url: string) { useFiles.setState({ picture: url }); void run('misc', 'readwrite', (s) => (url ? s.put(url, 'picture') : s.delete('picture')) as IDBRequest<unknown>); }

/** Seats a file on a piece: right way up, right unit, bent to the body. */
export function seat(raw: Raw, body: Body, r: Recipe, id: PartId, right: boolean, was?: FileRef): FileRef {
  const p = autoPlace(raw, plainPlate(rigFor(body), r, id), right);
  return { id: raw.id, name: raw.name, size: 1, madeFor: was?.madeFor ?? 1780, follow: 1, url: was?.url, ...p };
}
/** Puts a pile of files where their names say they go. Returns the ones that need a hand. */
export function sortOut(list: Raw[], body: Body, r: Recipe): { recipe: Recipe; lost: Raw[] } {
  const parts = { ...r.parts }, lost: Raw[] = [], done = new Set<string>();
  for (const raw of list) {
    const g = guessPiece(raw.name), id = g.part, right = g.side === 'R' && !!id && PARTS[id].lr, slot = `${id}${right ? 'R' : 'L'}`;
    if (!id || done.has(slot)) { lost.push(raw); continue; }
    done.add(slot); const c = parts[id] ?? { on: true }, f = seat(raw, body, r, id, right);
    // A right piece on its own also serves as the left one, mirrored.
    parts[id] = right && (c.file || list.some((q) => { const h = guessPiece(q.name); return h.part === id && h.side !== 'R'; })) ? { ...c, on: true, fileR: f } : { ...c, on: true, file: f };
  }
  return { recipe: { ...r, parts }, lost };
}
