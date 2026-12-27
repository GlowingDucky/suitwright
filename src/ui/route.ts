import { useSyncExternalStore } from 'react';
/** Plain #names only, so links also work where the page is embedded. */
const get = () => location.hash.slice(1) || 'discover';
export const useRoute = () => useSyncExternalStore((f) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, get);
export const go = (r: string) => { if (get() !== r) location.hash = r; scrollTo({ top: 0 }); };
