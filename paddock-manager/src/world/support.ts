// Courses support (F2 / F3) : limites du nombre de manches, bilan d'un programme et
// recherche d'un bon programme (le même barème sert au conseil « Proposer » et au choix par défaut).
import type { Circuit, FeederId } from '../types';
import { clamp } from '../lib/util';

export interface SupportAdvice { key: string; params: Record<string, string | number>; tone: 'good' | 'warn' | 'bad' }
export interface SupportScore {
  f2: { n: number; min: number; max: number };
  f3: { n: number; min: number; max: number };
  revenue: number;        // M$ : les promoteurs paient pour l'action en piste
  teams: number;
  fans: number;
  fia: number;
  advice: SupportAdvice[];
}

/** Nombre de manches autorisé par série (et minimum conseillé pour un championnat crédible) */
export function feederLimits(s: FeederId, n: number): { min: number; max: number } {
  if (s === 'f2') return { min: Math.min(n, clamp(Math.round(n * 0.35), 4, 8)), max: Math.min(n, 14) };
  return { min: Math.min(n, clamp(Math.round(n * 0.25), 3, 6)), max: Math.min(n, 10) };
}

/** Nombre de manches visé (proche de la réalité : 14 F2 et 10 F3 sur 24 GP) */
export function defaultFeederCount(s: FeederId, n: number): number {
  const lim = feederLimits(s, n);
  return clamp(Math.round(n * (s === 'f2' ? 0.58 : 0.42)), lim.min, lim.max);
}

/** plus longue série de Grands Prix sans course entre deux manches de la série */
function longestGap(idx: number[]): number {
  let gap = 0;
  for (let i = 1; i < idx.length; i++) gap = Math.max(gap, idx[i] - idx[i - 1] - 1);
  return gap;
}

const isStreet = (c: Circuit | undefined) => c?.type === 'urbain' && c.id !== 'monaco';

/**
 * Programme des courses support : nombre de manches (limité), finale commune avec la F1,
 * déplacements lointains coûteux pour les petites équipes de F3, tracés urbains trop exigus,
 * trop de week-ends sprint déjà chargés, longues pauses qui cassent le rythme du championnat.
 */
export function scoreSupport(circuits: Record<string, Circuit>, ids: string[], f2: string[], f3: string[], sprintAt: (i: number) => boolean): SupportScore {
  const n = ids.length;
  const pick = (sel: string[]) => ids.map((id, i) => (sel.includes(id) ? i : -1)).filter((i) => i >= 0);
  const i2 = pick(f2), i3 = pick(f3);
  const lim2 = feederLimits('f2', n), lim3 = feederLimits('f3', n);
  let teams = 62, fans = 56, fia = 62;
  const advice: SupportAdvice[] = [];
  // nombre de manches : le public aime l'action en piste, mais pas un championnat au rabais
  if (i2.length < lim2.min) { fia -= 12; advice.push({ key: 'plan.sup.few', params: { s: 'F2', n: i2.length, min: lim2.min }, tone: 'bad' }); }
  if (i3.length < lim3.min) { fia -= 8; advice.push({ key: 'plan.sup.few', params: { s: 'F3', n: i3.length, min: lim3.min }, tone: 'bad' }); }
  fans += (i2.length + i3.length) * 0.5;
  // la F2 vit sa finale avec la F1 (et ouvre souvent la saison avec elle)
  if (n && i2.includes(n - 1)) fans += 5;
  else if (i2.length) { fans -= 6; advice.push({ key: 'plan.sup.finale', params: {}, tone: 'warn' }); }
  if (i2.includes(0)) fans += 2;
  // F3 : petites structures, petits budgets ; une ou deux courses lointaines en début de saison passent
  const far = i3.filter((i) => !['europe', 'moyen-orient'].includes(circuits[ids[i]]?.region ?? 'europe'));
  if (far.length > 2) { teams -= (far.length - 2) * 5; advice.push({ key: 'plan.sup.f3Far', params: { n: far.length }, tone: far.length > 3 ? 'bad' : 'warn' }); }
  const farF2 = i2.filter((i) => ['ameriques', 'asie'].includes(circuits[ids[i]]?.region ?? 'europe') && ids[i] !== 'baku');
  if (farF2.length > 2) { teams -= (farF2.length - 2) * 2; advice.push({ key: 'plan.sup.f2Far', params: { n: farF2.length }, tone: 'warn' }); }
  const street = i3.filter((i) => isStreet(circuits[ids[i]]));
  if (street.length) { teams -= street.length * 6; fia -= street.length * 3; advice.push({ key: 'plan.sup.street', params: { list: street.map((i) => circuits[ids[i]]?.country ?? ids[i]).join(', ') }, tone: 'bad' }); }
  // week-ends sprint : déjà serrés, on en accepte quelques-uns
  const busy3 = Math.max(0, i3.filter((i) => sprintAt(i)).length - 2), busy2 = Math.max(0, i2.filter((i) => sprintAt(i)).length - 3);
  if (busy3 || busy2) { teams -= busy3 * 4 + busy2 * 2; advice.push({ key: 'plan.sup.busy', params: { n: busy2 + busy3 }, tone: busy3 > 1 ? 'bad' : 'warn' }); }
  // rythme du championnat (la F3 s'arrête tôt, comme en vrai : seules les pauses entre deux manches comptent)
  const g2 = longestGap(i2), g3 = longestGap(i3);
  if (i2.length > 1 && g2 > 5) { fans -= 4; advice.push({ key: 'plan.sup.gap', params: { s: 'F2', n: g2 }, tone: 'warn' }); }
  if (i3.length > 1 && g3 > 4) { teams -= 3; advice.push({ key: 'plan.sup.gap', params: { s: 'F3', n: g3 }, tone: 'warn' }); }
  const revenue = Math.round((i2.length * 0.8 + i3.length * 0.5) * 10) / 10;
  if (!advice.some((a) => a.tone !== 'good')) advice.push({ key: 'plan.sup.ok', params: {}, tone: 'good' });
  return {
    f2: { n: i2.length, ...lim2 }, f3: { n: i3.length, ...lim3 }, revenue,
    teams: clamp(Math.round(teams), 0, 100), fans: clamp(Math.round(fans), 0, 100), fia: clamp(Math.round(fia), 0, 100), advice
  };
}

/** valeur globale d'un programme : les trois jauges, sans jamais passer sous le minimum */
function value(sc: SupportScore): number {
  return sc.teams + sc.fans + sc.fia + Math.min(sc.teams, sc.fans, sc.fia) * 0.5;
}

/**
 * Bon programme : départ sur les circuits qui conviennent à chaque série, puis améliorations
 * pas à pas (ajouter, retirer, échanger une manche) tant que le bilan progresse.
 */
export function optimizeSupport(circuits: Record<string, Circuit>, ids: string[], sprintAt: (i: number) => boolean, seed = 0): { f2: string[]; f3: string[] } {
  const n = ids.length;
  if (!n) return { f2: [], f3: [] };
  const uniq = [...new Set(ids)];
  const lim = { f2: feederLimits('f2', n), f3: feederLimits('f3', n) };
  const prefer = (s: FeederId, id: string, i: number) => {
    const c = circuits[id];
    let v = s === 'f2'
      ? ({ europe: 2, 'moyen-orient': 1.8, oceanie: 1.2, asie: 0.3, ameriques: 0, afrique: 0.6 } as Record<string, number>)[c?.region ?? 'europe'] ?? 0.5
      : ({ europe: 2, 'moyen-orient': 1, oceanie: 0.6, asie: -1, ameriques: -1, afrique: -0.5 } as Record<string, number>)[c?.region ?? 'europe'] ?? -1;
    if (s === 'f2' && (i === 0 || i === n - 1)) v += 3;
    if (s === 'f3' && i === 0) v += 1.5;
    if (s === 'f3' && i > n * 0.75) v -= 1.5;     // la F3 termine plus tôt (Monza)
    if (isStreet(c) && (s === 'f3' || !['baku', 'jeddah'].includes(id))) v -= s === 'f3' ? 4 : 1;
    if (sprintAt(i)) v -= s === 'f3' ? 0.6 : 0.2;
    // un peu de variété d'une saison à l'autre
    v += (((seed * 2654435761 + i * 40503 + (s === 'f2' ? 7 : 13)) >>> 0) % 100) / 400;
    return v;
  };
  const start = (s: FeederId) => ids.map((id, i) => ({ id, i, v: prefer(s, id, i) })).sort((a, b) => b.v - a.v).slice(0, defaultFeederCount(s, n)).map((x) => x.id);
  let cur = { f2: [...new Set(start('f2'))], f3: [...new Set(start('f3'))] };
  let best = value(scoreSupport(circuits, ids, cur.f2, cur.f3, sprintAt));
  const tryMove = (next: { f2: string[]; f3: string[] }) => {
    const v = value(scoreSupport(circuits, ids, next.f2, next.f3, sprintAt));
    if (v > best + 0.01) { best = v; cur = next; return true; }
    return false;
  };
  for (let pass = 0; pass < 6; pass++) {
    let improved = false;
    for (const s of ['f2', 'f3'] as const) {
      for (const id of uniq) {
        const sel = cur[s];
        const on = sel.includes(id);
        // ajouter / retirer
        if (on && sel.length > lim[s].min) improved = tryMove({ ...cur, [s]: sel.filter((x) => x !== id) }) || improved;
        else if (!on && sel.length < lim[s].max) improved = tryMove({ ...cur, [s]: [...sel, id] }) || improved;
        // échanger
        if (!cur[s].includes(id)) {
          for (const out of [...cur[s]]) if (tryMove({ ...cur, [s]: [...cur[s].filter((x) => x !== out), id] })) { improved = true; break; }
        }
      }
    }
    if (!improved) break;
  }
  return cur;
}
