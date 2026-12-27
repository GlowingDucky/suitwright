import { useEffect, useMemo, useState } from 'react';
import { listDesigns, listPartners } from '../api';
import type { Design } from '../data/community';
import type { Partner } from '../engine/estimate';
import { picture } from '../three/thumbs';
import type { Body } from '../engine/measures';
import type { Recipe } from '../engine/recipe';
import { useApp } from '../store';

let designs: Promise<Design[]> | null = null, partners: Promise<Partner[]> | null = null;
function useOnce<T>(get: () => Promise<T[]>): { list: T[]; error: string } {
  const [s, set] = useState<{ list: T[]; error: string }>({ list: [], error: '' });
  useEffect(() => { let on = true; get().then((list) => on && set({ list, error: '' }), (e: Error) => on && set({ list: [], error: e.message })); return () => { on = false; }; }, []);
  return s;
}
export function useDesigns() {
  const { list, error } = useOnce(() => (designs ??= listDesigns().catch((e) => { designs = null; throw e; }))), mine = useApp((s) => s.mine);
  return { list: useMemo(() => [...mine, ...list.filter((d) => !mine.some((m) => m.id === d.id))], [list, mine]), error };
}
export function usePartners(): Partner[] {
  const { list } = useOnce(() => (partners ??= listPartners().catch((e) => { partners = null; throw e; }))), shops = useApp((s) => s.shops);
  return useMemo(() => [...shops, ...list], [list, shops]);
}
export function usePicture(id: string, body: Body, recipe: Recipe, on = true) {
  const [src, set] = useState('');
  useEffect(() => { let live = true; if (on) picture(id, body, recipe).then((u) => live && set(u), () => undefined); return () => { live = false; }; }, [id, on]);
  return src;
}
