import * as THREE from 'three';
/** Reads a phone or desktop scan. Loaders are fetched only when someone uses one. */
export async function readMesh(f: File, colours = false): Promise<{ pos: Float32Array; idx: Uint32Array | null; rgb?: Uint8Array }> {
  const ext = f.name.split('.').pop()?.toLowerCase(), buf = await f.arrayBuffer();
  let root: THREE.Object3D | THREE.BufferGeometry;
  if (ext === 'stl') root = new (await import('three/examples/jsm/loaders/STLLoader.js')).STLLoader().parse(buf);
  else if (ext === 'ply') root = new (await import('three/examples/jsm/loaders/PLYLoader.js')).PLYLoader().parse(buf);
  else if (ext === 'obj') root = new (await import('three/examples/jsm/loaders/OBJLoader.js')).OBJLoader().parse(new TextDecoder().decode(buf));
  else if (ext === 'glb' || ext === 'gltf') {
    const l = new (await import('three/examples/jsm/loaders/GLTFLoader.js')).GLTFLoader(); l.setMeshoptDecoder((await import('three/examples/jsm/libs/meshopt_decoder.module.js')).MeshoptDecoder); // generators pack their files this way
    l.register((q) => { (q as unknown as { textureLoader: THREE.Loader }).textureLoader = new THREE.TextureLoader(q.options.manager); return { name: 'pictures' }; }); // through an image tag: some hosts forbid the other way
    root = (await l.parseAsync(buf, '').catch((e) => { throw new Error(/draco|ktx|decoder/i.test(String(e)) ? 'This GLB is packed in a way that cannot be opened here. Download it again as STL or OBJ.' : 'This GLB cannot be read. Download it again, or use STL or OBJ.'); })).scene;
  } else if (ext === '3mf') root = new (await import('three/examples/jsm/loaders/3MFLoader.js')).ThreeMFLoader().parse(buf);
  else throw new Error(`Cannot read .${ext} files. Use STL, OBJ, 3MF, PLY or GLB.`);
  const out: { p: Float32Array; c: Uint8Array | null }[] = [];
  const add = (g: THREE.BufferGeometry, m?: THREE.Matrix4, mat?: THREE.MeshStandardMaterial) => {
    const src = g.getAttribute('position'), ix = g.index, n = ix ? ix.count : src.count, p = new Float32Array(n * 3), v = new THREE.Vector3(), look = colours && ext === 'glb' ? colourOf(g, mat) : null, c = look && new Uint8Array(n * 3);
    for (let i = 0; i < n; i++) { const k = ix ? ix.getX(i) : i; v.fromBufferAttribute(src, k); if (m) v.applyMatrix4(m); p[i * 3] = v.x; p[i * 3 + 1] = v.y; p[i * 3 + 2] = v.z; if (c) look!(k, c, i * 3); }
    out.push({ p, c });
  };
  if (root instanceof THREE.BufferGeometry) { if (ext === 'ply' && !root.index) throw new Error('This PLY holds only points. Export it as a mesh.'); add(root); } else { root.updateMatrixWorld(true); root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) add(m.geometry, m.matrixWorld, (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial); }); }
  const n = out.reduce((a, q) => a + q.p.length, 0), pos = new Float32Array(n), rgb = out.some((q) => q.c) ? new Uint8Array(n).fill(128) : undefined;
  let o = 0; for (const q of out) { pos.set(q.p, o); if (q.c) rgb!.set(q.c, o); o += q.p.length; }
  if (n < 900) throw new Error('There is no usable surface in this file.');
  return thin(pos, rgb);
}

/** Reads the painted colour at a point: from the picture on the model, from colours stored per point, or the plain material. */
function colourOf(g: THREE.BufferGeometry, m?: THREE.MeshStandardMaterial): ((v: number, out: Uint8Array, at: number) => void) | null {
  const uv = g.getAttribute('uv'), img = m?.map?.image as (CanvasImageSource & { width: number; height: number }) | undefined, col = g.getAttribute('color');
  if (uv && img?.width) {
    const k = Math.min(1, 2048 / Math.max(img.width, img.height)), w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k)), c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true }); if (!x) return null; x.drawImage(img, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data, wrap = (t: number, s: number) => { const q = Math.floor((t - Math.floor(t)) * s); return Math.min(s - 1, Math.max(0, q)); };
    return (v, o, at) => { const i = (wrap(uv.getY(v), h) * w + wrap(uv.getX(v), w)) * 4; o[at] = d[i]; o[at + 1] = d[i + 1]; o[at + 2] = d[i + 2]; };
  }
  const q = new THREE.Color();
  if (col) return (v, o, at) => { q.setRGB(col.getX(v), col.getY(v), col.getZ(v)).convertLinearToSRGB(); o[at] = q.r * 255; o[at + 1] = q.g * 255; o[at + 2] = q.b * 255; };
  return null;
}

const MOST = 2_000_000;
/** Files of many millions of triangles hold more than a nozzle can print. Points closer than a printed line apart are joined. */
function thin(pos: Float32Array, rgb?: Uint8Array): { pos: Float32Array; idx: null; rgb?: Uint8Array } {
  if (pos.length / 9 <= MOST) return { pos, idx: null, rgb };
  const lo = [1e12, 1e12, 1e12], hi = [-1e12, -1e12, -1e12]; for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < lo[k]) lo[k] = pos[i]; if (pos[i] > hi[k]) hi[k] = pos[i]; }
  const size = Math.max(...hi.map((v, k) => v - lo[k]));
  for (let h = size / 1300; ; h *= 1.25) {
    const D = Math.ceil(size / h) + 2, seen = new Map<number, number>(), to = (v: number) => { const k = Math.floor((pos[v] - lo[0]) / h) + D * (Math.floor((pos[v + 1] - lo[1]) / h) + D * Math.floor((pos[v + 2] - lo[2]) / h)); let q = seen.get(k); if (q === undefined) seen.set(k, (q = v)); return q; };
    const keep: number[] = []; for (let i = 0; i < pos.length; i += 9) { const a = to(i), b = to(i + 3), c = to(i + 6); if (a !== b && b !== c && a !== c) keep.push(a, b, c); }
    if (keep.length / 3 > MOST) continue;
    const p = new Float32Array(keep.length * 3), r = rgb && new Uint8Array(p.length); keep.forEach((v, i) => { for (let k = 0; k < 3; k++) { p[i * 3 + k] = pos[v + k]; if (r) r[i * 3 + k] = rgb![v + k]; } });
    return { pos: p, idx: null, rgb: r };
  }
}
