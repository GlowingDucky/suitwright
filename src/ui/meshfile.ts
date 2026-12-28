import * as THREE from 'three';
/** Reads a phone or desktop scan. Loaders are fetched only when someone uses one. */
export async function readMesh(f: File): Promise<{ pos: Float32Array; idx: Uint32Array | null }> {
  const ext = f.name.split('.').pop()?.toLowerCase(), buf = await f.arrayBuffer();
  let root: THREE.Object3D | THREE.BufferGeometry;
  if (ext === 'stl') root = new (await import('three/examples/jsm/loaders/STLLoader.js')).STLLoader().parse(buf);
  else if (ext === 'ply') root = new (await import('three/examples/jsm/loaders/PLYLoader.js')).PLYLoader().parse(buf);
  else if (ext === 'obj') root = new (await import('three/examples/jsm/loaders/OBJLoader.js')).OBJLoader().parse(new TextDecoder().decode(buf));
  else if (ext === 'glb' || ext === 'gltf') root = (await new (await import('three/examples/jsm/loaders/GLTFLoader.js')).GLTFLoader().parseAsync(buf, '')).scene;
  else if (ext === '3mf') root = new (await import('three/examples/jsm/loaders/3MFLoader.js')).ThreeMFLoader().parse(buf);
  else throw new Error(`Cannot read .${ext} files. Use STL, OBJ, 3MF, PLY or GLB.`);
  const out: number[][] = [];
  const add = (g: THREE.BufferGeometry, m?: THREE.Matrix4) => { const q = g.index ? g.toNonIndexed() : g, a = q.getAttribute('position').clone(); if (m) a.applyMatrix4(m); out.push(a.array as unknown as number[]); };
  if (root instanceof THREE.BufferGeometry) { if (ext === 'ply' && !root.index) throw new Error('This PLY holds only points. Export it as a mesh.'); add(root); } else { root.updateMatrixWorld(true); root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) add(m.geometry, m.matrixWorld); }); }
  const n = out.reduce((a, p) => a + p.length, 0), pos = new Float32Array(n);
  let o = 0; for (const p of out) { pos.set(p, o); o += p.length; }
  if (n < 900) throw new Error('There is no usable surface in this file.');
  return { pos, idx: null };
}
