import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';

const PATHS = {
  discover: 'M3 5h7v6H3zM14 5h7v10h-7zM3 15h7v4H3zM14 19h7',
  body: 'M12 3a2.2 2.2 0 1 1 0 4.4A2.2 2.2 0 0 1 12 3M6 11c2-1.6 4-2 6-2s4 .4 6 2M9 10l.4 5L8 21M15 10l-.4 5L16 21M9.4 15h5.2',
  studio: 'M4 20l4.5-1.2L19 8.3a2 2 0 0 0-2.8-2.8L5.6 16zM14.5 7.2l2.8 2.8',
  print: 'M4 4h16M12 4v6l-1.5 2h3L12 10M6 20h12M8 20v-3h8v3M4 4v16M20 4v16',
  shops: 'M4 10v10h16V10M3 10l2-6h14l2 6M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0M10 20v-5h4v5',
  heart: 'M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.4 4.3 4.3 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z',
  save: 'M6 4h12v16l-6-4.500L6 20z', share: 'M12 15V4M8 7.500 12 4l4 3.500M5 12v8h14v-8', undo: 'M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10H8', redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h6',
  spark: 'M12 3l2.1 6.900L21 12l-6.900 2.100L12 21l-2.100-6.900L3 12l6.900-2.100zM19 3v4M17 5h4',
  bolt: 'M13 3 5 13.500h6L10 21l9-11h-6.500z', forge: 'M4 9h12a4 4 0 0 1-4 4v3h3v4H6v-4h3v-3C6 13 4 12 4 9zM18 4l3 3M16.500 5.500l3 3', upload: 'M12 16V5M8 8.500 12 5l4 3.500M5 15v5h14v-5', turn: 'M5 12a7 7 0 1 1 2 5M5 12l-2-2.500M5 12l2.800-2', pic: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.500 8.500h.1', up: 'M12 19V6M7 10.500 12 5.500l5 5',
  close: 'M6 6l12 12M18 6 6 18', gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M18.400 5.600l-2.100 2.100M7.700 16.300l-2.100 2.100',
  camera: 'M4 8h3l1.500-2.500h7L17 8h3v11H4zM12 10a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600', cube: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9', tape: 'M3 8h18v8H3zM7 8v4M11 8v5M15 8v4M19 8v5',
  check: 'M5 12.500l4.500 4.500L19 7.500', warn: 'M12 4l9 16H3zM12 10v4.500M12 17.200v.3', down: 'M12 4v11M8 11.500l4 3.500 4-3.500M5 20h14', plus: 'M12 5v14M5 12h14', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13', eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.500a2.500 2.500 0 1 1 0 5 2.500 2.500 0 0 1 0-5', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', remix: 'M4 8h11l-3-3M20 16H9l3 3',
} as const;
export type IconId = keyof typeof PATHS;
export const Icon = ({ n, s = 22, fill }: { n: IconId; s?: number; fill?: boolean }) => <svg width={s} height={s} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>;

export const Tape = ({ children, className = '', style }: { children: ReactNode; className?: string; style?: CSSProperties }) => <span className={`tape ${className}`} style={style}>{children}</span>;

/** A slider that looks like the folding rule it stands for. */
export function Rule({ label, value, min, max, step = 1, show, onChange, note, major = 10, big }: { label: string; value: number; min: number; max: number; step?: number; show: string; onChange: (v: number) => void; note?: ReactNode; major?: number; big?: boolean }) {
  const id = useId(), pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={`rule ${big ? 'big' : ''}`}>
      <div className="rule-top"><label htmlFor={id}>{label}</label><output htmlFor={id}>{show}</output></div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(+e.target.value)} style={{ '--p': `${pct}%`, '--n': (max - min) / (step * major) } as CSSProperties} />
      {note && <p className="note">{note}</p>}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label, wrap }: { value: T; options: Record<T, string> | [T, string][]; onChange: (v: T) => void; label: string; wrap?: boolean }) {
  const list = (Array.isArray(options) ? options : Object.entries(options)) as [T, string][];
  return <div className={`seg ${wrap ? 'wrap' : ''}`} role="group" aria-label={label}>{list.map(([k, t]) => <button key={k} type="button" aria-pressed={k === value} onClick={() => onChange(k)}>{t}</button>)}</div>;
}
export const Check = ({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode }) => <label className="check"><input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /><span>{children}</span></label>;

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog-in"><header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={onClose}><Icon n="close" /></button></header>{children}</div>
    </dialog>
  );
}
export const Busy = ({ children }: { children: ReactNode }) => <p className="busy" role="status"><i />{children}</p>;
export async function copy(t: string) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }
/** Hands a file to the visitor. Returns false when they or the page's host said no. */
export async function saveFile(name: string, data: Uint8Array | string, type: string): Promise<boolean> {
  const blob = typeof data === 'string' && data.startsWith('data:') ? await (async () => { const b = atob(data.slice(data.indexOf(',') + 1)); return new Blob([Uint8Array.from(b, (c) => c.charCodeAt(0))], { type }); })() : new Blob([data as BlobPart], { type });
  const host = (window as any).claude;
  if (host?.use) { // running as a published preview, where the host does the saving
    try { const d = await host.use('downloads'); if (!d) return false; await d.save({ filename: name, data: blob }); return true; } catch { return false; }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  return true;
}
