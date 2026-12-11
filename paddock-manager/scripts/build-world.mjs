// Usage : node scripts/build-world.mjs <world-atlas/land-110m.json> <topojson-client/dist/topojson-client.js> src/data/world.json
// Génère un tracé SVG simplifié des terres (Natural Earth 110m via world-atlas, ISC / domaine public)
// en projection équirectangulaire 720 × 300 (latitudes -60 → 75).
import { readFileSync, writeFileSync } from 'node:fs';
const [, , topoPath, clientPath, out] = process.argv;
const { feature } = await import(clientPath);
const topo = JSON.parse(readFileSync(topoPath, 'utf8'));
const land = feature(topo, topo.objects.land);
const W = 720, LAT_MAX = 75, LAT_MIN = -60, H = Math.round((W / 360) * (LAT_MAX - LAT_MIN));
const P = ([lng, lat]) => [((lng + 180) / 360) * W, ((LAT_MAX - Math.max(LAT_MIN, Math.min(LAT_MAX, lat))) / (LAT_MAX - LAT_MIN)) * H];
let d = '';
const geoms = land.type === 'FeatureCollection' ? land.features.map((f) => f.geometry) : [land.geometry];
const polys = geoms.flatMap((g) => (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]));
for (const poly of polys) {
  const ring = poly[0];
  const pts = ring.map(P);
  // ignore les îlots minuscules et l'Antarctique
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  if (area < 4 || Math.min(...ring.map((c) => c[1])) < -59) continue;
  let last = null, seg = '';
  for (const [x, y] of pts) {
    const k = `${x.toFixed(1)},${y.toFixed(1)}`;
    if (k === last) continue;
    seg += (seg ? 'L' : 'M') + k;
    last = k;
  }
  d += seg + 'Z';
}
writeFileSync(out, JSON.stringify({ w: W, h: H, latMax: LAT_MAX, latMin: LAT_MIN, d, source: 'Natural Earth 110m (world-atlas, ISC)' }));
console.log('ok', d.length, 'chars', W, H);
