export interface Printer { id: string; name: string; maker: string; bed: [number, number, number]; /** mm3 of plastic per second, averaged over a real print including travel */ flow: number; watts: number; kind: 'fdm' | 'resin' }
const P = (id: string, maker: string, name: string, x: number, y: number, z: number, flow: number, watts: number, kind: 'fdm' | 'resin' = 'fdm'): Printer => ({ id, maker, name, bed: [x, y, z], flow, watts, kind });
/** Build volumes are the makers' single-nozzle figures in mm. Flow is a cautious average at 0.2 mm layers with a 0.4 mm nozzle. */
export const PRINTERS: Printer[] = [
  P('a1mini', 'Bambu Lab', 'A1 mini', 180, 180, 180, 8, 80), P('a1', 'Bambu Lab', 'A1', 256, 256, 256, 9.5, 110), P('p1s', 'Bambu Lab', 'P1S / P2S / X1C', 256, 256, 256, 10.5, 125),
  P('a2l', 'Bambu Lab', 'A2L', 330, 320, 325, 10, 160), P('h2d', 'Bambu Lab', 'H2D', 350, 320, 325, 12, 200),
  P('mk4s', 'Prusa', 'MK4S', 250, 210, 220, 8, 90), P('coreone', 'Prusa', 'CORE One', 250, 220, 270, 9.5, 110), P('coreonel', 'Prusa', 'CORE One L', 300, 300, 330, 10, 150), P('xl', 'Prusa', 'XL', 360, 360, 360, 8.5, 160),
  P('ender3v3', 'Creality', 'Ender-3 V3', 220, 220, 250, 8, 110), P('e3v3plus', 'Creality', 'Ender-3 V3 Plus', 300, 300, 330, 8, 150), P('k1c', 'Creality', 'K1C', 220, 220, 250, 10, 120), P('hi', 'Creality', 'Hi', 260, 260, 300, 9, 120), P('k2plus', 'Creality', 'K2 Plus', 350, 350, 350, 11, 220),
  P('centauri', 'Elegoo', 'Centauri Carbon', 256, 256, 256, 10, 120), P('n4max', 'Elegoo', 'Neptune 4 Max', 420, 420, 480, 8, 280),
  P('kobramax', 'Anycubic', 'Kobra 3 Max', 420, 420, 500, 8, 280), P('plus4', 'QIDI', 'Plus4', 305, 305, 280, 10, 200), P('sv08', 'Sovol', 'SV08', 350, 350, 345, 10, 200),
];
export const CUSTOM: Printer = P('custom', 'Other', 'My own size', 235, 235, 250, 7, 120);
export interface MyPrinter { id: string; count: number; bed?: [number, number, number] }
export const printerOf = (m: MyPrinter): Printer => { const p = PRINTERS.find((q) => q.id === m.id) ?? CUSTOM; return m.bed && m.id === 'custom' ? { ...p, bed: m.bed } : p; };

export interface Material { id: string; name: string; density: number; perKg: number; note: string }
export const MATERIALS: Material[] = [
  { id: 'pla', name: 'PLA', density: 1.24, perKg: 18, note: 'Easy to print and sand. Softens above 55 °C, so never leave it in a parked car.' },
  { id: 'petg', name: 'PETG', density: 1.27, perKg: 19, note: 'Tougher and handles a hot day. Harder to sand.' },
  { id: 'asa', name: 'ASA', density: 1.07, perKg: 26, note: 'Best outdoors and in heat. Needs an enclosure and ventilation.' },
  { id: 'tpu', name: 'TPU', density: 1.21, perKg: 28, note: 'Bends instead of breaking. Good for boots, elbows and knees.' },
  { id: 'lwpla', name: 'Foaming PLA', density: 0.75, perKg: 38, note: 'Roughly 40% lighter, weaker. For helmets and big shoulders.' },
];
