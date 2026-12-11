// Tracé de circuit : les vrais tracés (src/data/tracks.json, issus du jeu de données libre
// « f1-circuits » de T. Bacinger, MIT) et, à défaut, une boucle générée à partir de l'identifiant.
import { Rng, hashStr } from '../lib/rng';
import REAL from '../data/tracks.json';

export interface Track {
  pts: [number, number][];   // points normalisés (0..1)
  cum: number[];             // distance cumulée normalisée (0..1)
  corners: number[];         // fractions (0..1) des virages, dans l'ordre
  real: boolean;             // vrai tracé ou tracé généré
  lengthM: number;           // longueur du tour en mètres
  spanM: number;             // taille du plus grand côté du tracé (m), pour la 3D
}

const REAL_TRACKS = REAL as unknown as Record<string, { name: string; length: number; span: number; pts: [number, number][] }>;
export const hasRealTrack = (id: string) => id in REAL_TRACKS;

const cache = new Map<string, Track>();

function catmull(p0: number[], p1: number[], p2: number[], p3: number[], t: number): [number, number] {
  const t2 = t * t, t3 = t2 * t;
  const f = (i: number) => 0.5 * (2 * p1[i] + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3);
  return [f(0), f(1)];
}

export function buildTrack(id: string): Track {
  if (cache.has(id)) return cache.get(id)!;
  const real = REAL_TRACKS[id];
  const t = real ? fromReal(real) : generated(id);
  cache.set(id, t);
  return t;
}

function cumulate(pts: [number, number][]): number[] {
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1], b = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  for (let i = 0; i < cum.length; i++) cum[i] /= total;
  return cum;
}

/** virages réels : changement de cap sur ~35 m de part et d'autre, maxima locaux fusionnés à moins de 70 m */
export function detectCorners(pts: [number, number][], cum: number[], lengthM: number, win = 30, thr = 0.25, gap = 55): number[] {
  const n = pts.length;
  const w = Math.max(2, Math.round((win / lengthM) * n));
  const head = (i: number, j: number) => Math.atan2(pts[(j + n) % n][1] - pts[(i + n) % n][1], pts[(j + n) % n][0] - pts[(i + n) % n][0]);
  const curv = pts.map((_, i) => {
    let d = Math.abs(head(i, i + w) - head(i - w, i));
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  });
  const peaks: { f: number; c: number }[] = [];
  for (let i = 0; i < n; i++) {
    const c = curv[i];
    if (c > thr && c >= curv[(i - 1 + n) % n] && c >= curv[(i + 1) % n]) peaks.push({ f: cum[i], c });
  }
  const minGap = gap / lengthM;
  const merged: { f: number; c: number }[] = [];
  for (const p of peaks) {
    const last = merged[merged.length - 1];
    if (last && p.f - last.f < minGap) { if (p.c > last.c) merged[merged.length - 1] = p; }
    else merged.push(p);
  }
  if (merged.length > 1 && 1 - merged[merged.length - 1].f + merged[0].f < minGap) merged.pop();
  return merged.map((p) => p.f);
}

function fromReal(r: { length: number; span: number; pts: [number, number][] }): Track {
  // centrage dans le carré 0.06..0.94 en gardant les proportions
  const xs = r.pts.map((p) => p[0]), ys = r.pts.map((p) => p[1]);
  const w = Math.max(...xs), h = Math.max(...ys);
  const ox = (1 - w) / 2, oy = (1 - h) / 2;
  const pts = r.pts.map<[number, number]>(([x, y]) => [0.06 + (x + ox) * 0.88, 0.06 + (y + oy) * 0.88]);
  const cum = cumulate(pts);
  const corners = detectCorners(pts, cum, r.length);
  return { pts, cum, corners, real: true, lengthM: r.length, spanM: r.span / 0.88 };
}

function generated(id: string): Track {
  const rng = new Rng(hashStr(id) || 7);
  const n = rng.int(9, 14);
  const ctrl: number[][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.18, 0.18);
    const r = rng.range(0.55, 1);
    const sx = 1.35;
    ctrl.push([Math.cos(a) * r * sx, Math.sin(a) * r]);
  }
  // une « épingle » pour donner du caractère
  const k = rng.int(0, n - 1);
  ctrl[k] = [ctrl[k][0] * 0.45, ctrl[k][1] * 0.45];
  const raw: [number, number][] = [];
  const per = 36;
  for (let i = 0; i < n; i++) {
    for (let s = 0; s < per; s++) {
      raw.push(catmull(ctrl[(i - 1 + n) % n], ctrl[i], ctrl[(i + 1) % n], ctrl[(i + 2) % n], s / per));
    }
  }
  // normalisation dans un carré 0..1 (avec marge)
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.max(maxX - minX, maxY - minY);
  const pts = raw.map<[number, number]>((p) => [0.06 + ((p[0] - minX) / scale) * 0.88, 0.06 + ((p[1] - minY) / scale) * 0.88]);
  const cum = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1], b = pts[i % pts.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  for (let i = 0; i < cum.length; i++) cum[i] /= total;
  // virages = maxima locaux de courbure
  const curv: number[] = pts.map((_, i) => {
    const a = pts[(i - 4 + pts.length) % pts.length], b = pts[i], c2 = pts[(i + 4) % pts.length];
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const a2 = Math.atan2(c2[1] - b[1], c2[0] - b[0]);
    let d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  });
  const corners: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const c = curv[i];
    if (c > 0.32 && c >= curv[(i - 1 + pts.length) % pts.length] && c >= curv[(i + 1) % pts.length]) {
      const f = cum[i];
      if (!corners.length || f - corners[corners.length - 1] > 0.035) corners.push(f);
    }
  }
  if (corners.length < 4) for (let i = 0; i < 8; i++) corners.push(i / 8 + 0.03);
  corners.sort((a, b) => a - b);
  return { pts, cum, corners, real: false, lengthM: 5000, spanM: 5000 / 3 };
}

/** position (x, y) normalisée pour une fraction de tour */
export function pointAt(t: Track, frac: number, offset = 0): [number, number] {
  let f = frac % 1;
  if (f < 0) f += 1;
  let lo = 0, hi = t.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (t.cum[mid] <= f) lo = mid; else hi = mid;
  }
  const seg = t.cum[hi] - t.cum[lo] || 1;
  const u = (f - t.cum[lo]) / seg;
  const a = t.pts[lo % t.pts.length], b = t.pts[hi % t.pts.length];
  let x = a[0] + (b[0] - a[0]) * u;
  let y = a[1] + (b[1] - a[1]) * u;
  if (offset) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    x += (-dy / len) * offset;
    y += (dx / len) * offset;
  }
  return [x, y];
}

/** numéro de virage (1-based) le plus proche d'une fraction de tour */
export function cornerAt(t: Track, frac: number): number {
  let f = frac % 1;
  if (f < 0) f += 1;
  let best = 0, bd = 2;
  t.corners.forEach((c, i) => {
    const d = Math.min(Math.abs(c - f), 1 - Math.abs(c - f));
    if (d < bd) { bd = d; best = i; }
  });
  return best + 1;
}
