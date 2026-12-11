// Chargement des données figées (public/data/, produites par « npm run data »)
import type { Circuit, DataCircuit, DataIndex, DataSeason } from '../types';
import { circuitMeta } from './meta';

const BASE = './data';
const seasonCache = new Map<number, DataSeason>();
let circuitsCache: Record<string, Circuit> | null = null;
let indexCache: DataIndex | null = null;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} : ${url}`);
  return (await res.json()) as T;
}

export async function loadIndex(): Promise<DataIndex | null> {
  if (indexCache) return indexCache;
  try {
    indexCache = await getJson<DataIndex>(`${BASE}/index.json`);
    return indexCache;
  } catch {
    return null;
  }
}

export async function loadSeason(year: number): Promise<DataSeason | null> {
  if (seasonCache.has(year)) return seasonCache.get(year)!;
  if (indexCache && !indexCache.years.includes(year)) return null; // saison fictive : pas de fichier
  try {
    const s = await getJson<DataSeason>(`${BASE}/seasons/${year}.json`);
    seasonCache.set(year, s);
    return s;
  } catch {
    return null;
  }
}

export async function loadCircuits(): Promise<Record<string, Circuit>> {
  if (circuitsCache) return circuitsCache;
  const list = await getJson<DataCircuit[]>(`${BASE}/circuits.json`);
  circuitsCache = {};
  for (const c of list) circuitsCache[c.id] = enrichCircuit(c);
  return circuitsCache;
}

export function enrichCircuit(c: DataCircuit): Circuit {
  return { ...c, ...circuitMeta(c.id, c.country, c.firstYear) };
}

/** accès synchrone une fois chargés (pour l'affichage) */
export function circuitsSync(): Record<string, Circuit> {
  return circuitsCache ?? {};
}

/** pour les tests : injecter des données sans fetch */
export function primeData(index: DataIndex, seasons: DataSeason[], circuits: DataCircuit[]) {
  indexCache = index;
  for (const s of seasons) seasonCache.set(s.year, s);
  circuitsCache = {};
  for (const c of circuits) circuitsCache[c.id] = enrichCircuit(c);
}
