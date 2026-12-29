import type { PrintSettings } from './estimate';
import type { PartId } from './recipe';

/** How hard a life each plate has. Walls carry the load in a shell this thin, infill only keeps them apart. */
const LIFE: Record<PartId, { walls: number; infill: number; why: string }> = {
  helm: { walls: 4, infill: 0.12, why: 'Light on your neck, stiff enough to drop once.' }, visor: { walls: 3, infill: 1, why: 'Solid, so light passes evenly.' }, crest: { walls: 3, infill: 0.1, why: 'Light, it sits high.' },
  gorget: { walls: 4, infill: 0.15, why: 'Thin edge near your throat, sand it round.' }, chest: { walls: 4, infill: 0.15, why: 'The straps of the back and shoulders pull here.' }, back: { walls: 4, infill: 0.15, why: 'You lean and sit against it.' }, abdomen: { walls: 4, infill: 0.15, why: 'Bends and knocks against the chest.' }, belt: { walls: 5, infill: 0.25, why: 'Carries the hip and thigh plates.' },
  pauldron: { walls: 3, infill: 0.1, why: 'Large and hung high, so weight counts most.' }, upperarm: { walls: 3, infill: 0.12, why: 'Hardly loaded.' }, elbow: { walls: 5, infill: 0.25, why: 'Hits tables and door frames.' }, forearm: { walls: 4, infill: 0.15, why: 'You lean on it.' }, hand: { walls: 4, infill: 0.2, why: 'Small and often knocked.' },
  tasset: { walls: 4, infill: 0.15, why: 'Swings and knocks against the thigh.' }, thigh: { walls: 4, infill: 0.15, why: 'You sit on its edge.' }, knee: { walls: 6, infill: 0.3, why: 'You will kneel on it.' }, shin: { walls: 4, infill: 0.15, why: 'Knocks against stairs.' }, boot: { walls: 6, infill: 0.3, why: 'Gets stepped on. TPU or PETG lasts longest here.' },
};
/** Wall for a piece made from a character, in mm. Under 3 mm a shell prints as walls only, which is the lightest way to be stiff. */
export const wallFor = (id: PartId) => (({ belt: 3.4, knee: 3.6, boot: 3.6, elbow: 3.2, hand: 3 } as Partial<Record<PartId, number>>)[id] ?? 2.8);
/** Settings for one plate. Your own choice is the least it gets. */
export function settingFor(id: PartId, base: PrintSettings, each: boolean): PrintSettings { const l = LIFE[id]; return each ? { layer: base.layer, walls: Math.max(l.walls, base.walls - 1), infill: Math.max(l.infill, base.infill - 0.05) } : base; }
export const whyFor = (id: PartId) => LIFE[id].why;
