// Monde 3D partagé (vue en direct et replay des incidents) : piste, vibreurs, murs, voitures.
// Coordonnées en mètres : x/z au sol, y vers le haut. Le tracé normalisé (0..1) × spanM donne les mètres.
import * as THREE from 'three';
import { pointAt, type Track } from '../../engine/track';

export const HALF_W = 7;          // demi-largeur de piste (m)
export const CAR_LEN = 5.6;
export const CAR_W = 2.0;
export const PIT_OFFSET = 19;     // décalage latéral de la voie des stands

export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export interface Frame { x: number; z: number; tx: number; tz: number; nx: number; nz: number }

/** position au sol + tangente + normale (vers la gauche du sens de course) pour une fraction de tour */
export function frameAt(track: Track, frac: number, lateral = 0): Frame {
  const S = track.spanM;
  const d = 1 / Math.max(800, track.lengthM);
  const [x0, y0] = pointAt(track, frac - d);
  const [x1, y1] = pointAt(track, frac + d);
  let tx = x1 - x0, tz = y1 - y0;
  const len = Math.hypot(tx, tz) || 1;
  tx /= len; tz /= len;
  const nx = tz, nz = -tx;
  const [x, y] = pointAt(track, frac);
  return { x: x * S + nx * lateral, z: y * S + nz * lateral, tx, tz, nx, nz };
}

/** côté intérieur du virage à cette fraction : +1 = côté de la normale, -1 = l'autre */
export function insideSign(track: Track, frac: number): number {
  const span = 60 / track.lengthM;
  const a = frameAt(track, frac - span), b = frameAt(track, frac + span);
  const cross = a.tx * b.tz - a.tz * b.tx;
  return cross > 0 ? -1 : 1;
}

/** cap (rotation.y) pour une tangente */
export const yawOf = (tx: number, tz: number) => Math.atan2(-tz, tx);

function ribbon(track: Track, inner: number, outer: number, step: number, color: THREE.ColorRepresentation | ((i: number) => THREE.Color), y = 0, from = 0, to = 1): THREE.Mesh {
  const n = Math.max(2, Math.ceil(((to - from) * track.lengthM) / step));
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const fn = typeof color === 'function' ? color : null;
  const base = fn ? null : new THREE.Color(color as THREE.ColorRepresentation);
  for (let i = 0; i <= n; i++) {
    const f = from + ((to - from) * i) / n;
    const a = frameAt(track, f, inner), b = frameAt(track, f, outer);
    pos.push(a.x, y, a.z, b.x, y, b.z);
    const c = fn ? fn(i) : base!;
    col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
}

function wall(track: Track, lateral: number, height: number, color: THREE.ColorRepresentation, step = 12): THREE.Mesh {
  const n = Math.ceil(track.lengthM / step);
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = frameAt(track, i / n, lateral);
    pos.push(a.x, 0, a.z, a.x, height, a.z);
    if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.8, side: THREE.DoubleSide }));
}

function ribbonWall(track: Track, lateral: number, y0: number, y1: number, color: (i: number) => THREE.Color, step = 4): THREE.Mesh {
  const n = Math.ceil(track.lengthM / step);
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = frameAt(track, i / n, lateral);
    pos.push(a.x, y0, a.z, a.x, y1, a.z);
    const c = color(i);
    col.push(c.r, c.g, c.b, c.r, c.g, c.b);
    if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, flatShading: true }));
}

/** construit le décor complet d'un circuit */
export function buildWorld(track: Track): { scene: THREE.Scene; center: THREE.Vector3; size: number } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#5d7690');
  scene.fog = new THREE.Fog('#5d7690', track.spanM * 0.8, track.spanM * 2.4);
  scene.add(new THREE.HemisphereLight('#dfe8ff', '#20301f', 1.1));
  const sun = new THREE.DirectionalLight('#ffffff', 1.4);
  sun.position.set(track.spanM * 0.3, 800, track.spanM * 0.2);
  scene.add(sun);

  const S = track.spanM;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(S * 4, S * 4), new THREE.MeshStandardMaterial({ color: '#1f3a25', roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(S / 2, -0.05, S / 2);
  scene.add(ground);

  // dégagements (gravier / bitume) puis piste et lignes blanches
  scene.add(ribbon(track, -HALF_W - 9, HALF_W + 9, 6, '#3b4048', -0.03));
  scene.add(ribbon(track, -HALF_W, HALF_W, 4, '#2a2e35', 0));
  scene.add(ribbon(track, HALF_W - 0.35, HALF_W, 4, '#e8e8e8', 0.01));
  scene.add(ribbon(track, -HALF_W, -HALF_W + 0.35, 4, '#e8e8e8', 0.01));
  // vibreurs rouges et blancs aux virages
  const red = new THREE.Color('#c8262c'), white = new THREE.Color('#eeeeee');
  for (const cf of track.corners) {
    const half = 35 / track.lengthM;
    for (const side of [1, -1]) {
      const inner = side > 0 ? HALF_W : -HALF_W - 1.4;
      const outer = side > 0 ? HALF_W + 1.4 : -HALF_W;
      scene.add(ribbon(track, inner, outer, 2.5, (i) => (i % 2 ? red : white), 0.02, cf - half, cf + half));
    }
  }
  // murs
  scene.add(wall(track, HALF_W + 10, 1.1, '#5d6670'));
  scene.add(wall(track, -HALF_W - 10, 1.1, '#5d6670'));
  // panneaux publicitaires sur les murs (bandes de couleur)
  const ad = [new THREE.Color('#1d4ed8'), new THREE.Color('#e5e7eb'), new THREE.Color('#dc2626'), new THREE.Color('#111827')];
  scene.add(ribbonWall(track, HALF_W + 9.9, 0.25, 1.05, (i) => ad[Math.floor(i / 3) % ad.length]));
  scene.add(ribbonWall(track, -HALF_W - 9.9, 0.25, 1.05, (i) => ad[(Math.floor(i / 3) + 2) % ad.length]));

  // tribunes le long de la ligne droite des stands
  const standMat = new THREE.MeshStandardMaterial({ color: '#8a96a6', roughness: 0.8 });
  const seatMat = new THREE.MeshStandardMaterial({ color: '#2b5fb4', roughness: 0.6 });
  for (let k = -3; k <= 3; k++) {
    const f = frameAt(track, (k * 45) / track.lengthM, -HALF_W - 22);
    const g = new THREE.Group();
    for (let row = 0; row < 5; row++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(40, 1.2, 3), row % 2 ? seatMat : standMat);
      step.position.set(0, 0.6 + row * 1.2, -row * 2.6);
      g.add(step);
    }
    g.position.set(f.x, 0, f.z);
    g.rotation.y = yawOf(f.tx, f.tz) + Math.PI;
    scene.add(g);
  }

  // arbres autour du circuit (instanciés, tirage stable)
  const trunkGeo = new THREE.ConeGeometry(3.2, 9, 7);
  const trees = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: '#2d5a32', roughness: 1 }), 520);
  const m4 = new THREE.Matrix4();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  let placedTrees = 0;
  for (let k = 0; k < 2000 && placedTrees < 520; k++) {
    const f = rnd();
    const lat = (rnd() < 0.5 ? -1 : 1) * (35 + rnd() * 140);
    const p = frameAt(track, f, lat);
    // ne pas planter sur une autre portion de piste
    let ok = true;
    for (let q = 0; q < 1 && ok; q += 0.02) {
      const o = frameAt(track, q, 0);
      if (Math.hypot(o.x - p.x, o.z - p.z) < 30) ok = false;
    }
    if (!ok) continue;
    const sc = 0.7 + rnd() * 0.8;
    m4.makeScale(sc, sc, sc).setPosition(p.x, 4.5 * sc, p.z);
    trees.setMatrixAt(placedTrees++, m4);
  }
  trees.count = placedTrees;
  scene.add(trees);
  // ligne de départ et voie des stands
  const pitHalf = Math.min(0.05, 320 / track.lengthM);
  scene.add(ribbon(track, PIT_OFFSET - 4, PIT_OFFSET + 4, 4, '#30353c', 0, -pitHalf, pitHalf));
  scene.add(ribbon(track, HALF_W + 1, PIT_OFFSET - 4, 4, '#4a5260', -0.01, -pitHalf * 0.9, pitHalf * 0.9));
  const start = ribbon(track, -HALF_W, HALF_W, 0.7, (i) => (i % 2 ? white : new THREE.Color('#111111')), 0.03, -1.5 / track.lengthM, 1.5 / track.lengthM);
  scene.add(start);
  // stands (bâtiment) le long de la voie des stands
  const box = frameAt(track, 0, PIT_OFFSET + 12);
  const garage = new THREE.Mesh(new THREE.BoxGeometry(Math.min(300, track.lengthM * 0.05), 9, 14), new THREE.MeshStandardMaterial({ color: '#c9ced6', roughness: 0.6 }));
  garage.position.set(box.x, 4.5, box.z);
  garage.rotation.y = yawOf(box.tx, box.tz);
  scene.add(garage);

  return { scene, center: new THREE.Vector3(S / 2, 0, S / 2), size: S };
}

// ---------------------------------------------------------------- voitures

const geo = {
  body: new THREE.BoxGeometry(3.6, 0.42, 0.75),
  nose: new THREE.BoxGeometry(1.5, 0.28, 0.42),
  pod: new THREE.BoxGeometry(1.8, 0.45, 1.55),
  fwing: new THREE.BoxGeometry(0.5, 0.07, 1.95),
  rwing: new THREE.BoxGeometry(0.45, 0.06, 1.0),
  plate: new THREE.BoxGeometry(0.6, 0.6, 0.05),
  wheel: new THREE.CylinderGeometry(0.36, 0.36, 0.38, 14),
  helmet: new THREE.SphereGeometry(0.2, 12, 10),
  halo: new THREE.TorusGeometry(0.33, 0.04, 6, 14, Math.PI)
};
const black = new THREE.MeshStandardMaterial({ color: '#111216', roughness: 0.7 });
const carbon = new THREE.MeshStandardMaterial({ color: '#23262c', roughness: 0.5 });

export function makeCar(color: string): THREE.Group {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.25 });
  const add = (geom: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geom, mat);
    m.position.set(x, y, z);
    g.add(m);
    return m;
  };
  add(geo.body, paint, 0, 0.42, 0);
  add(geo.nose, paint, 2.45, 0.32, 0);
  add(geo.pod, paint, -0.3, 0.38, 0);
  add(geo.fwing, carbon, 2.95, 0.12, 0);
  add(geo.rwing, paint, -2.45, 0.95, 0);
  add(geo.plate, carbon, -2.45, 0.7, 0.5);
  add(geo.plate, carbon, -2.45, 0.7, -0.5);
  add(geo.helmet, new THREE.MeshStandardMaterial({ color: '#f2f2f2', roughness: 0.3 }), 0.35, 0.78, 0);
  const halo = add(geo.halo, black, 0.55, 0.72, 0);
  halo.rotation.y = Math.PI / 2;
  for (const [x, z] of [[1.9, 0.85], [1.9, -0.85], [-1.6, 0.85], [-1.6, -0.85]]) {
    const w = add(geo.wheel, black, x, 0.36, z);
    w.rotation.x = Math.PI / 2;
  }
  return g;
}

export function makeLabel(text: string, color = '#ffffff'): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 40;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(14,17,22,0.82)';
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 32, 8);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.font = "700 22px 'JetBrains Mono', monospace";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 21);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(4.2, 1.3, 1);
  s.position.y = 2.6;
  s.renderOrder = 10;
  return s;
}

export function disposeScene(scene: THREE.Scene) {
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !Object.values(geo).includes(m.geometry as never)) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat && mat !== black && mat !== carbon) {
      const map = (mat as THREE.SpriteMaterial).map;
      if (map) map.dispose();
      mat.dispose();
    }
  });
}
