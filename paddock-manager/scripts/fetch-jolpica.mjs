#!/usr/bin/env node
// Récupère les saisons réelles depuis l'API Jolpica-F1 (successeur d'Ergast)
// et les fige en JSON dans public/data/ : le jeu ne dépend plus de l'API ensuite.
//
//   npm run data                 → saisons 2000 à 2026
//   FIRST=2024 LAST=2026 npm run data   → seulement certaines saisons
//
// Calcule aussi la note de performance de chaque écurie (par manche) et la note
// de chaque pilote, à partir des vrais résultats (voir la fiche projet §6.6).

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.JOLPICA_BASE || 'https://api.jolpi.ca/ergast/f1').replace(/\/$/, '');
const FIRST = Number(process.env.FIRST || 2000);
const LAST = Number(process.env.LAST || 2026);
const OUT = process.env.OUT_DIR || path.join(ROOT, 'public', 'data');
const DELAY = Number(process.env.DELAY_MS ?? 350); // Jolpica : ~4 requêtes/s max
const LAST_REAL_SEASON = 2026;

const UA = process.env.JOLPICA_UA ||
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 PaddockManager/0.1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;

// Node (fetch) peut être refusé par le pare-feu de Jolpica (empreinte réseau de Node) alors que
// curl passe : au premier refus, on bascule sur curl, présent sur tous les Mac.
let useCurl = process.env.JOLPICA_CURL === '1';

function curlJson(url) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sS', '--max-time', '30', '-H', 'Accept: application/json', '-w', '\n%{http_code}', url],
      { maxBuffer: 64 * 1024 * 1024 }, (err, stdout) => {
        if (err) return reject(new Error(`curl : ${err.message.split('\n')[0]}`));
        const cut = stdout.lastIndexOf('\n');
        const status = Number(stdout.slice(cut + 1));
        const body = stdout.slice(0, cut);
        resolve({ status, body });
      });
  });
}

async function request(url) {
  if (useCurl) return curlJson(url);
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA } });
  return { status: res.status, body: await res.text(), retryAfter: Number(res.headers.get('retry-after')) || 0 };
}

// Cache disque des réponses : si Jolpica coupe en cours de route (limite horaire), une relance
// repart d'où elle s'était arrêtée sans refaire les requêtes déjà réussies.
// La saison en cours (LAST_REAL_SEASON) n'est jamais mise en cache, elle peut encore évoluer.
const CACHE_DIR = path.join(ROOT, '.cache', 'jolpica');
const cacheFile = (url) => path.join(CACHE_DIR, url.replace(/^https?:\/\//, '').replace(/[^a-zA-Z0-9.]+/g, '_') + '.json');
const cacheable = (url) => !url.includes(`/${LAST_REAL_SEASON}/`) && !url.includes(`/${LAST_REAL_SEASON}.json`) && !url.endsWith('circuits.json?limit=100&offset=0');
let cacheHits = 0;

// Jolpica : 4 requêtes/s en rafale, quelques centaines par heure. Sur un 429, on attend de plus en plus
// longtemps (jusqu'à 5 min par pause) et on reprend tout seul, pendant 75 min au maximum.
const WAITS = [Number(process.env.FIRST_WAIT ?? 5), 15, 30, 60, 120, 300];
const MAX_WAIT_TOTAL = 75 * 60;
let limitLevel = 0; // monte à chaque 429, redescend doucement quand ça repasse

async function getJson(url) {
  const cf = cacheFile(url);
  if (cacheable(url) && existsSync(cf)) {
    cacheHits++;
    return JSON.parse(await readFile(cf, 'utf8'));
  }
  let waited = 0;
  for (let attempt = 1; ; attempt++) {
    if (calls++ > 0 && DELAY) await sleep(DELAY);
    try {
      let { status, body, retryAfter } = await request(url);
      if (status === 403 && !useCurl) {
        console.warn('  accès refusé à Node par Jolpica → bascule sur curl');
        useCurl = true;
        ({ status, body, retryAfter } = await request(url));
      }
      if (status === 429 || status >= 500) {
        const wait = Math.max(retryAfter || 0, WAITS[Math.min(limitLevel, WAITS.length - 1)]);
        limitLevel++;
        if (waited + wait > MAX_WAIT_TOTAL) throw Object.assign(new Error(`Jolpica refuse toujours (HTTP ${status}) après ${Math.round(waited / 60)} min d'attente`), { fatal: true });
        const label = wait >= 60 ? `${Math.round(wait / 60)} min` : `${wait} s`;
        console.warn(status === 429
          ? `  limite de Jolpica atteinte — pause de ${label}, le script reprend tout seul (déjà ${calls} requêtes)`
          : `  Jolpica indisponible (HTTP ${status}) — nouvel essai dans ${label}`);
        await sleep(wait * 1000);
        waited += wait;
        continue;
      }
      if (status < 200 || status >= 300) {
        const err = new Error(`HTTP ${status} pour ${url} — réponse : ${body.replace(/\s+/g, ' ').slice(0, 160)}`);
        if (status === 403 || status === 404) err.fatal = true;
        throw err;
      }
      const json = JSON.parse(body);
      if (limitLevel > 0 && calls % 5 === 0) limitLevel--;
      if (cacheable(url)) {
        await mkdir(CACHE_DIR, { recursive: true });
        await writeFile(cf, body);
      }
      return json;
    } catch (err) {
      if (attempt >= 6 || err.fatal) throw err;
      console.warn(`  erreur réseau (${err.message}) — nouvel essai`);
      await sleep(1500 * attempt);
    }
  }
}

/** Parcourt toutes les pages (limit=100 max chez Jolpica) */
async function paged(endpoint, pick) {
  const items = [];
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const sep = endpoint.includes('?') ? '&' : '?';
    const json = await getJson(`${BASE}/${endpoint}${sep}limit=100&offset=${offset}`);
    const mr = json.MRData;
    total = Number(mr.total);
    const limit = Number(mr.limit) || 100;
    items.push(...pick(mr));
    offset += limit;
    if (!total) break;
  }
  return items;
}

const num = (v, d = 0) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? d : Number(v));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const FINISHED = (status) => status === 'Finished' || /^\+\d+ Laps?$/.test(status) || status === 'Lapped';

async function fetchSeason(year) {
  console.log(`Saison ${year}…`);
  const schedule = await paged(`${year}.json`, (mr) => mr.RaceTable.Races);
  const resultRaces = await paged(`${year}/results.json`, (mr) => mr.RaceTable.Races);
  let standings = [];
  try {
    const st = await getJson(`${BASE}/${year}/constructorStandings.json?limit=100`);
    standings = st.MRData.StandingsTable.StandingsLists?.[0]?.ConstructorStandings ?? [];
  } catch (e) {
    console.warn(`  classement constructeurs indisponible pour ${year}`);
  }

  // Fusion des pages de résultats (une course peut être coupée entre deux pages)
  const byRound = new Map();
  for (const r of resultRaces) {
    const k = Number(r.round);
    if (!byRound.has(k)) byRound.set(k, []);
    byRound.get(k).push(...(r.Results ?? []));
  }

  const teams = new Map();
  const drivers = new Map();
  const circuits = new Map();
  const races = [];
  const entries = {};
  let lastEntries = [];

  for (const s of schedule.sort((a, b) => Number(a.round) - Number(b.round))) {
    const round = Number(s.round);
    const c = s.Circuit;
    circuits.set(c.circuitId, {
      id: c.circuitId, name: c.circuitName,
      locality: c.Location?.locality ?? '', country: c.Location?.country ?? '',
      lat: num(c.Location?.lat), lng: num(c.Location?.long)
    });
    const rawResults = byRound.get(round) ?? [];
    const results = rawResults.map((x) => {
      const d = x.Driver;
      const t = x.Constructor;
      drivers.set(d.driverId, {
        id: d.driverId, code: d.code ?? d.familyName.slice(0, 3).toUpperCase(),
        first: d.givenName, last: d.familyName, nationality: d.nationality ?? '',
        dob: d.dateOfBirth ?? '', number: d.permanentNumber ?? x.number ?? ''
      });
      teams.set(t.constructorId, { id: t.constructorId, name: t.name, nationality: t.nationality ?? '' });
      return {
        driverId: d.driverId, teamId: t.constructorId,
        grid: num(x.grid), position: x.positionText && /^\d+$/.test(x.positionText) ? num(x.position) : null,
        status: x.status ?? '', laps: num(x.laps), points: num(x.points)
      };
    });
    const winner = results.find((r) => r.position === 1);
    if (results.length) lastEntries = results.map((r) => ({ driverId: r.driverId, teamId: r.teamId }));
    entries[round] = lastEntries;
    races.push({
      round, name: s.raceName, circuitId: c.circuitId, date: s.date,
      sprint: Boolean(s.Sprint), laps: winner ? winner.laps : null,
      results: results.length ? results : undefined
    });
  }
  for (const st of standings) {
    const t = st.Constructor;
    if (!teams.has(t.constructorId)) teams.set(t.constructorId, { id: t.constructorId, name: t.name, nationality: t.nationality ?? '' });
  }

  const constructorRank = {};
  standings.forEach((st) => (constructorRank[st.Constructor.constructorId] = num(st.position, 99)));
  const { perf, skill } = computePerformance(races, [...teams.keys()], constructorRank);

  return {
    season: {
      year, races, teams: [...teams.values()], drivers: [...drivers.values()],
      entries, perf, skill, constructorRank
    },
    circuits
  };
}

/**
 * Note de performance par écurie et par manche (0-100) + note par pilote.
 * Indicateur de rythme d'une voiture = moyenne grille/arrivée (ou grille seule en cas d'abandon,
 * pour ne pas pénaliser une casse), lissé sur quelques manches et mêlé au classement final.
 */
export function computePerformance(races, teamIds, constructorRank) {
  const nTeams = Math.max(teamIds.length, 2);
  const rounds = races.map((r) => r.round);
  const raw = {}; // team -> round -> pace position
  const driverDiffs = {}; // driver -> [diff vs coéquipier]
  const driverPoints = {};

  for (const race of races) {
    if (!race.results) continue;
    const field = race.results.length || 20;
    const paceOf = (r) => {
      const grid = r.grid > 0 ? r.grid : field;
      return r.position !== null && FINISHED(r.status) ? 0.5 * grid + 0.5 * r.position : grid;
    };
    const byTeam = {};
    for (const r of race.results) {
      (byTeam[r.teamId] ??= []).push({ id: r.driverId, pace: paceOf(r) });
      driverPoints[r.driverId] = (driverPoints[r.driverId] ?? 0) + r.points;
    }
    for (const [team, cars] of Object.entries(byTeam)) {
      (raw[team] ??= {})[race.round] = cars.reduce((s, c) => s + c.pace, 0) / cars.length;
      if (cars.length >= 2) {
        for (const c of cars) {
          const mates = cars.filter((m) => m.id !== c.id);
          const mateAvg = mates.reduce((s, m) => s + m.pace, 0) / mates.length;
          (driverDiffs[c.id] ??= []).push(mateAvg - c.pace);
        }
      }
    }
  }

  const base = (team) => {
    const rank = constructorRank[team] ?? nTeams;
    return 100 - ((rank - 1) * 45) / (nTeams - 1);
  };
  const toRating = (pos) => clamp(100 - (pos - 1) * 2.6, 40, 100);

  const perf = {};
  for (const team of teamIds) {
    const series = [];
    let last = base(team);
    rounds.forEach((round, i) => {
      const window = [];
      for (let j = Math.max(0, i - 2); j <= Math.min(rounds.length - 1, i + 1); j++) {
        const v = raw[team]?.[rounds[j]];
        if (v !== undefined) window.push(toRating(v));
      }
      if (window.length) {
        const smooth = window.reduce((s, v) => s + v, 0) / window.length;
        last = Math.round((0.7 * smooth + 0.3 * base(team)) * 10) / 10;
      }
      series.push(last);
    });
    perf[team] = series;
  }

  const maxPts = Math.max(1, ...Object.values(driverPoints));
  const skill = {};
  for (const id of Object.keys(driverPoints)) {
    const diffs = driverDiffs[id] ?? [0];
    const avg = diffs.reduce((s, v) => s + v, 0) / diffs.length;
    skill[id] = Math.round(clamp(78 + avg * 2.0 + 8 * (driverPoints[id] / maxPts), 55, 97));
  }
  return { perf, skill };
}

async function main() {
  console.log(`Paddock Manager — récupération ${FIRST}-${LAST} depuis ${BASE}`);
  await mkdir(path.join(OUT, 'seasons'), { recursive: true });
  const allCircuits = new Map();
  const usage = {}; // circuitId -> {first, last}
  const years = [];

  for (let y = FIRST; y <= LAST; y++) {
    const { season, circuits } = await fetchSeason(y);
    if (!season.races.length) {
      console.warn(`  aucune course trouvée pour ${y}, saison ignorée`);
      continue;
    }
    for (const [id, c] of circuits) {
      allCircuits.set(id, c);
      usage[id] = { first: Math.min(usage[id]?.first ?? y, y), last: Math.max(usage[id]?.last ?? y, y) };
    }
    await writeFile(path.join(OUT, 'seasons', `${y}.json`), JSON.stringify(season));
    years.push(y);
    console.log(`  ✓ ${season.races.length} courses, ${season.teams.length} écuries, ${season.drivers.length} pilotes`);
  }

  // Tous les circuits de l'histoire (pour le calendrier des années fictives)
  console.log('Circuits…');
  const histo = await paged('circuits.json', (mr) => mr.CircuitTable.Circuits);
  for (const c of histo) {
    if (!allCircuits.has(c.circuitId)) {
      allCircuits.set(c.circuitId, {
        id: c.circuitId, name: c.circuitName, locality: c.Location?.locality ?? '',
        country: c.Location?.country ?? '', lat: num(c.Location?.lat), lng: num(c.Location?.long)
      });
    }
  }
  // Fusion avec un éventuel fichier existant (mise à jour partielle FIRST/LAST)
  const circuitsFile = path.join(OUT, 'circuits.json');
  if (existsSync(circuitsFile) && FIRST > 2000) {
    const prev = JSON.parse(await readFile(circuitsFile, 'utf8'));
    for (const c of prev) {
      if (!allCircuits.has(c.id)) allCircuits.set(c.id, c);
      if (c.firstYear) usage[c.id] = { first: Math.min(usage[c.id]?.first ?? c.firstYear, c.firstYear), last: Math.max(usage[c.id]?.last ?? c.lastYear, c.lastYear) };
    }
  }
  const circuits = [...allCircuits.values()].map((c) => ({
    ...c,
    ...(usage[c.id] ? { firstYear: usage[c.id].first, lastYear: usage[c.id].last } : {})
  }));
  await writeFile(circuitsFile, JSON.stringify(circuits));

  const indexFile = path.join(OUT, 'index.json');
  let allYears = years;
  if (existsSync(indexFile) && FIRST > 2000) {
    const prev = JSON.parse(await readFile(indexFile, 'utf8'));
    allYears = [...new Set([...(prev.years ?? []), ...years])].sort();
  }
  await writeFile(indexFile, JSON.stringify({ years: allYears, generatedAt: new Date().toISOString(), lastRealSeason: LAST_REAL_SEASON }));
  console.log(`Terminé : ${allYears.length} saisons, ${circuits.length} circuits → ${path.relative(ROOT, OUT)}/ (${calls} requêtes, ${cacheHits} réponses reprises du cache)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('\nÉchec de la récupération :', err.message);
    console.error('Relance « npm run data » plus tard : ce qui a déjà été téléchargé est gardé en cache (.cache/jolpica).');
    process.exit(1);
  });
}
