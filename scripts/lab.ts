import { Stage } from '../src/three/stage';
import { makeBody } from '../src/engine/measures';
import { DEFAULT_RECIPE } from '../src/engine/recipe';
import { SAMPLES } from '../src/data/community';
const c = document.getElementById('c') as HTMLCanvasElement;
const st = new Stage(c, { dpr: 1, preserve: true });
(window as any).ids = SAMPLES.map((s) => s.id);
(window as any).shot = (o: any) => {
  const { w = 900, h = 1100, body = {}, r = {}, pose = 'stand', deg = 20, explode = 0, focus = null, id, sp = 6, ruler = true } = o;
  c.style.width = w + 'px'; c.style.height = h + 'px'; st.resize(w, h); st.setRuler(ruler);
  const d = SAMPLES.find((s) => s.id === id);
  const b = d?.body ?? makeBody({ id: 'x', name: 'x', height: 1780, weight: 75, frame: 'even', ...body });
  st.setSuit(b, d?.recipe ?? { ...DEFAULT_RECIPE, ...r, colors: { ...DEFAULT_RECIPE.colors, ...r.colors } }, sp); st.setPose(pose, 0); st.setExplode(explode); st.frame(focus, false, deg); st.draw();
};
(window as any).ready = true;
