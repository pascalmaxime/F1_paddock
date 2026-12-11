// Les 4 réputations (FIA, Fans, Écuries, Pilotes) et les règles de licenciement
import type { Background, Career, Difficulty, Gauge, Reputation } from '../types';
import { clamp } from '../lib/util';

const NEG: Record<Difficulty, number> = { exploration: 0.5, facile: 0.7, moyen: 1, difficile: 1.25, realite: 1.5 };
const ROUND_CAP: Record<Difficulty, number> = { exploration: 8, facile: 10, moyen: 12, difficile: 14, realite: 16 };
const POS: Record<Difficulty, number> = { exploration: 1.3, facile: 1.2, moyen: 1, difficile: 0.9, realite: 0.8 };

export function initialReputation(bg: Background, style: number): Reputation {
  const r = { fia: 55, fans: 55, teams: 55, drivers: 55 };
  if (bg === 'pilote') { r.drivers += 7; r.fans += 3; }
  if (bg === 'commissaire') { r.fia += 5; r.drivers += 2; }
  if (bg === 'juriste') { r.fia += 3; r.teams += 2; }
  if (bg === 'ingenieur') { r.teams += 5; }
  const strict = (style - 50) / 50; // -1 laxiste .. +1 strict
  r.fia += Math.round(strict * 3);
  r.fans -= Math.round(strict * 3);
  return { ...r, byTeam: {}, byDriver: {}, history: [], causes: [] };
}

export interface RepTarget { team?: string; driver?: string }

/** pondération des effets (séances de F2 / F3 : moins exposées que la F1) */
let repScale = 1;
/** séance confiée à l'adjoint : ses erreurs retombent sur toi, pas ses réussites */
let negativeOnly = false;
export function setRepScale(scale: number, negOnly = false) {
  repScale = scale;
  negativeOnly = negOnly;
}
export function withRepScale<T>(scale: number, fn: () => T, negOnly = false): T {
  const prev = repScale;
  const prevNeg = negativeOnly;
  repScale = scale;
  negativeOnly = negOnly;
  try {
    return fn();
  } finally {
    repScale = prev;
    negativeOnly = prevNeg;
  }
}

/**
 * Applique une variation de réputation, pondérée par la difficulté.
 * key/params : la cause (affichée dans le hub, traduite).
 */
export function applyRep(c: Career, gauge: Gauge, delta: number, key: string, params: Record<string, string | number> = {}, target: RepTarget = {}) {
  delta *= repScale;
  if (!delta || (negativeOnly && delta > 0)) return;
  let scaled = delta < 0 ? delta * NEG[c.difficulty] : delta * POS[c.difficulty];
  const r = c.reputation;
  // gains décroissants : plus une jauge est haute, plus il est dur de la faire monter encore
  if (scaled > 0) scaled *= clamp((100 - r[gauge]) / 40, 0.15, 1.25);
  if (scaled < 0) {
    // une seule course ne peut pas tout détruire : pertes plafonnées par jauge et par manche
    const lost = r.causes.filter((x) => x.year === c.year && x.round === c.round && x.gauge === gauge && x.delta < 0).reduce((a, x) => a + x.delta, 0);
    const room = Math.max(0, ROUND_CAP[c.difficulty] + lost);
    scaled = Math.max(scaled, -room);
    if (scaled === 0) return;
  }
  r[gauge] = clamp(Math.round((r[gauge] + scaled) * 10) / 10, 0, 100);
  if (target.team) r.byTeam[target.team] = clamp((r.byTeam[target.team] ?? 55) + scaled * 2, 0, 100);
  if (target.driver) r.byDriver[target.driver] = clamp((r.byDriver[target.driver] ?? 55) + scaled * 2, 0, 100);
  r.causes.unshift({ year: c.year, round: c.round, gauge, delta: Math.round(scaled * 10) / 10, key, params });
  if (r.causes.length > 60) r.causes.length = 60;
}

/**
 * Entre deux Grands Prix, les esprits se calment : chaque jauge revient un peu vers 55.
 * Une erreur se rattrape, et un excellent niveau doit s'entretenir.
 */
export function settleReputation(c: Career) {
  const r = c.reputation;
  for (const g of ['fia', 'fans', 'teams', 'drivers'] as const) {
    const d = Math.round((55 - r[g]) * 0.07 * 10) / 10;
    if (Math.abs(d) < 0.3) continue;
    r[g] = clamp(Math.round((r[g] + d) * 10) / 10, 0, 100);
    r.causes.unshift({ year: c.year, round: c.round, gauge: g, delta: d, key: d > 0 ? 'cause.settleUp' : 'cause.settleDown' });
  }
  if (r.causes.length > 60) r.causes.length = 60;
}

export function repAverage(r: Reputation): number {
  return (r.fia + r.fans + r.teams + r.drivers) / 4;
}

export function snapshot(c: Career) {
  const r = c.reputation;
  r.history.push({ year: c.year, round: c.round, fia: r.fia, fans: r.fans, teams: r.teams, drivers: r.drivers });
  if (r.history.length > 400) r.history.shift();
}

/** dernière variation d'une jauge depuis le snapshot précédent */
export function trend(c: Career, g: Gauge): number {
  const h = c.reputation.history;
  if (!h.length) return 0;
  return Math.round((c.reputation[g] - h[h.length - 1][g]) * 10) / 10;
}

export const FIRE_RULES: Record<Difficulty, { fia: number; avg: number; races: number } | null> = {
  exploration: null,
  facile: { fia: 15, avg: 20, races: 4 },
  moyen: { fia: 25, avg: 30, races: 3 },
  difficile: { fia: 30, avg: 35, races: 2 },
  realite: { fia: 35, avg: 40, races: 2 }
};

/** Après chaque GP : avertissement → convocation → licenciement */
export function checkFiring(c: Career): 'ok' | 'warning' | 'convocation' | 'fired' {
  const rule = FIRE_RULES[c.difficulty];
  if (!rule) return 'ok';
  const bad = c.reputation.fia < rule.fia || repAverage(c.reputation) < rule.avg;
  if (!bad) {
    c.lowRaces = 0;
    return 'ok';
  }
  c.lowRaces++;
  if (c.lowRaces >= rule.races) {
    c.fired = true;
    return 'fired';
  }
  if (c.lowRaces === rule.races - 1 && rule.races > 1) {
    c.warnings = Math.max(c.warnings, 2);
    return 'convocation';
  }
  c.warnings = Math.max(c.warnings, 1);
  return 'warning';
}
