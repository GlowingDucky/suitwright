import { type Mask, maskFromPixels, tidy } from '../engine/scan';

const SIDE = 640;
/** Shrinks a photo to a workable size and keeps the phone's rotation. */
export async function toCanvas(src: Blob | HTMLVideoElement): Promise<HTMLCanvasElement> {
  const img = src instanceof Blob ? await createImageBitmap(src, { imageOrientation: 'from-image' }) : src, w = 'videoWidth' in img ? img.videoWidth : img.width, h = 'videoHeight' in img ? img.videoHeight : img.height;
  const k = Math.min(1, SIDE / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d', { willReadFrequently: true })!.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

let pose: Promise<any> | null = null;
function loadPose(): Promise<any> {
  return (pose ??= new Promise((ok, no) => {
    if (__SINGLE__) return no(new Error('not bundled'));
    const s = document.createElement('script'), base = new URL('./pose/', location.href.split('#')[0]).href;
    s.src = `${base}pose.js`; s.onerror = () => no(new Error('pose model missing'));
    s.onload = () => { try { const p = new (window as any).Pose({ locateFile: (f: string) => base + f }); p.setOptions({ modelComplexity: 0, enableSegmentation: true, smoothSegmentation: false, smoothLandmarks: false, minDetectionConfidence: 0.4 }); ok(p); } catch (e) { no(e); } };
    document.head.append(s);
  }));
}

/** Cuts the person out of the photo on this device. Falls back to comparing with the background. */
export async function personMask(c: HTMLCanvasElement): Promise<{ mask: Mask; how: 'model' | 'background' }> {
  try {
    const p = await loadPose(), r: any = await Promise.race([new Promise((ok, no) => { p.onResults(ok); p.reset(); p.send({ image: c }).catch(no); }), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 25000))]);
    if (r.segmentationMask && r.poseLandmarks) {
      const q = document.createElement('canvas'); q.width = c.width; q.height = c.height;
      const x = q.getContext('2d', { willReadFrequently: true })!; x.drawImage(r.segmentationMask, 0, 0, q.width, q.height);
      const d = x.getImageData(0, 0, q.width, q.height).data, a = new Uint8Array(q.width * q.height);
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] > 127 && d[i * 4] > 100 ? 1 : 0;
      if (a.reduce((s, v) => s + v, 0) > a.length * 0.02) return { mask: tidy({ w: q.width, h: q.height, a }), how: 'model' };
    }
  } catch (e) { console.info('Pose model not used:', (e as Error).message); pose = null; }
  return { mask: maskFromPixels(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height), how: 'background' };
}

/** The photo with everything but the person dimmed, plus the measured lines. */
export function overlay(c: HTMLCanvasElement, m: Mask, lines: { y: number; x: number; w: number }[]): string {
  const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
  const x = o.getContext('2d')!; x.drawImage(c, 0, 0);
  const d = x.getImageData(0, 0, o.width, o.height);
  for (let i = 0; i < m.a.length; i++) if (!m.a[i]) { d.data[i * 4] = d.data[i * 4] * 0.25 + 13; d.data[i * 4 + 1] = d.data[i * 4 + 1] * 0.25 + 64; d.data[i * 4 + 2] = d.data[i * 4 + 2] * 0.25 + 58; }
  x.putImageData(d, 0, 0); x.fillStyle = '#f4d35e';
  for (const l of lines) x.fillRect(l.x - l.w / 2, l.y - 1.5, l.w, 3);
  return o.toDataURL('image/jpeg', 0.85);
}
