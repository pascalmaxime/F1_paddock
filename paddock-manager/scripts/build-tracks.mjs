// Convertit les vrais tracés (GeoJSON « f1-circuits » de Tomislav Bacinger, licence MIT,
// voir scripts/sources/f1-circuits-LICENSE.md) en src/data/tracks.json, indexé par identifiant Jolpica.
// À relancer seulement si on ajoute un circuit : node scripts/build-tracks.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const SRC = 'scripts/sources/f1-circuits.geojson';
const OUT = 'src/data/tracks.json';
const N = 320; // points par tracé après rééchantillonnage

// identifiant du jeu de données → identifiant Jolpica
const MAP = {
  'au-1953': 'albert_park', 'bh-2002': 'bahrain', 'cn-2004': 'shanghai', 'es-1991': 'catalunya', 'mc-1929': 'monaco',
  'ca-1978': 'villeneuve', 'fr-1969': 'ricard', 'at-1969': 'red_bull_ring', 'gb-1948': 'silverstone', 'de-1932': 'hockenheimring',
  'hu-1986': 'hungaroring', 'be-1925': 'spa', 'it-1922': 'monza', 'sg-2008': 'marina_bay', 'ru-2014': 'sochi',
  'jp-1962': 'suzuka', 'us-2012': 'americas', 'mx-1962': 'rodriguez', 'br-1940': 'interlagos', 'ae-2009': 'yas_marina',
  'it-1953': 'imola', 'de-1927': 'nurburgring', 'pt-2008': 'portimao', 'it-1914': 'mugello', 'my-1999': 'sepang',
  'tr-2005': 'istanbul', 'nl-1948': 'zandvoort', 'fr-1960': 'magny_cours', 'pt-1972': 'estoril', 'br-1977': 'jacarepagua',
  'sa-2021': 'jeddah', 'us-2022': 'miami', 'qa-2004': 'losail', 'es-2026': 'madring', 'az-2016': 'baku',
  'us-2023': 'vegas', 'us-1909': 'indianapolis', 'ar-1952': 'galvez', 'za-1961': 'kyalami', 'us-1956': 'watkins_glen'
};
// tracés stockés dans le sens inverse du sens de course
const REVERSE = new Set(['sg-2008', 'fr-1969']);

const geo = JSON.parse(readFileSync(SRC, 'utf8'));
const out = {};
for (const f of geo.features) {
  const id = MAP[f.properties.id];
  if (!id) continue;
  let coords = f.geometry.coordinates.map((c) => [c[0], c[1]]);
  if (REVERSE.has(f.properties.id)) coords = coords.reverse();
  const lat0 = coords[0][1] * Math.PI / 180;
  const R = 6371000;
  // projection locale en mètres (x vers l'est, y vers le sud pour l'écran)
  const m = coords.map(([lon, lat]) => [lon * Math.PI / 180 * R * Math.cos(lat0), -lat * Math.PI / 180 * R]);
  if (Math.hypot(m[0][0] - m.at(-1)[0], m[0][1] - m.at(-1)[1]) < 1) m.pop();
  // rééchantillonnage à pas constant
  const cum = [0];
  for (let i = 1; i <= m.length; i++) cum.push(cum[i - 1] + Math.hypot(m[i % m.length][0] - m[i - 1][0], m[i % m.length][1] - m[i - 1][1]));
  const L = cum.at(-1);
  const pts = [];
  let j = 0;
  for (let k = 0; k < N; k++) {
    const d = (k / N) * L;
    while (cum[j + 1] < d) j++;
    const a = m[j], b = m[(j + 1) % m.length];
    const u = (d - cum[j]) / (cum[j + 1] - cum[j] || 1);
    pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
  }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const span = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY);
  out[id] = {
    name: f.properties.Name,
    length: Math.round(f.properties.length || L),
    span: Math.round(span),
    pts: pts.map(([x, y]) => [+((x - minX) / span).toFixed(4), +((y - minY) / span).toFixed(4)])
  };
}
writeFileSync(OUT, JSON.stringify(out));
console.log(`${Object.keys(out).length} tracés → ${OUT}`);
