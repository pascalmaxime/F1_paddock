// Planification du calendrier pendant la trêve hivernale (années fictives).
// Le joueur choisit et ORDONNE les Grands Prix ; le jeu évalue l'équilibre entre l'argent
// (contrats, bonus de date), les écuries (coûts de transport), les fans (classiques, cohérence,
// météo) et l'image (empreinte carbone).
import type { Career, Circuit, Contract } from '../types';
import { applyRep } from './reputation';
import { clamp } from '../lib/util';

export interface SlotCondition { zone: 'start' | 'end'; within: number; bonus: number }
export interface Advice { key: string; params: Record<string, string | number>; tone: 'good' | 'warn' | 'bad' }
export interface CondState { circuitId: string; zone: 'start' | 'end'; within: number; bonus: number; ok: boolean; round: number }
export interface PlanScore {
  n: number;
  km: number;
  optimalKm: number;
  co2: number;            // tonnes (fret aérien et charters, ordre de grandeur)
  longHops: number;       // trajets intercontinentaux (> 3 000 km)
  revisits: number;       // allers-retours entre régions
  legs: number[];         // km de chaque trajet (i → i+1)
  revenue: number;        // contrats seuls
  bonus: number;          // bonus de date obtenus
  target: number;
  conditions: CondState[];
  classicsIn: string[];
  classicsOut: string[];
  cold: string[];         // circuits européens placés en plein hiver
  teams: number;          // satisfaction 0-100
  fans: number;
  fia: number;
  advice: Advice[];
  dates: string[];
}

const R = 6371;
export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Jours de l'année des manches : mars → début décembre, trêve en août */
export function slotDays(n: number): number[] {
  const days: number[] = [];
  const start = 60, end = 340;
  for (let i = 0; i < n; i++) days.push(Math.round(start + ((end - start) * i) / Math.max(1, n - 1)));
  return days.map((d) => (d >= 213 && d < 236 ? d + 21 : d));
}
export function planDates(year: number, n: number): string[] {
  return slotDays(n).map((d) => new Date(Date.UTC(year, 0, 1) + d * 86400000).toISOString().slice(0, 10));
}

export function contractFor(c: Career, id: string, year: number): Contract | undefined {
  return c.contracts.find((k) => k.circuitId === id && k.from <= year && k.until >= year);
}

const CO2_PER_KM = 0.3;   // t CO₂ par km parcouru par le cirque (avions cargo + charters)

function pathKm(ids: string[], circuits: Record<string, Circuit>): number {
  let km = 0;
  for (let i = 0; i + 1 < ids.length; i++) {
    const a = circuits[ids[i]], b = circuits[ids[i + 1]];
    if (a && b) km += haversine(a, b);
  }
  return km;
}

function condOk(cond: SlotCondition, round: number, n: number): boolean {
  return cond.zone === 'start' ? round <= cond.within : round > n - cond.within;
}

/** Circuit européen (ou nord) en plein hiver : avant avril ou après octobre */
function isCold(circ: Circuit | undefined, iso: string): boolean {
  if (!circ || circ.lat < 40) return false;
  const m = Number(iso.slice(5, 7));
  return m <= 3 || m >= 11;
}

/** Ordre conseillé : contraintes de date d'abord, puis trajet le plus court (plus proche voisin + 2-opt),
 *  dans le sens qui évite l'hiver européen. */
export function autoOrder(c: Career, circuits: Record<string, Circuit>, ids: string[], year: number): string[] {
  const valid = [...new Set(ids)].filter((id) => circuits[id]);
  if (valid.length < 3) return valid;
  const cond = (id: string) => contractFor(c, id, year)?.slot;
  const first = valid.filter((id) => cond(id)?.zone === 'start').sort((a, b) => cond(a)!.within - cond(b)!.within);
  const last = valid.filter((id) => cond(id)?.zone === 'end').sort((a, b) => cond(b)!.within - cond(a)!.within);
  const middle = valid.filter((id) => !first.includes(id) && !last.includes(id));
  const idx = new Map(valid.map((id, i) => [id, i]));
  const D = valid.map((a) => valid.map((b) => haversine(circuits[a], circuits[b])));
  const d = (a: string | undefined, b: string | undefined) => (a && b ? D[idx.get(a)!][idx.get(b)!] : 0);
  const pre = first[first.length - 1];
  const post = last[0];

  const nn = (s: string | undefined) => {
    const pool = middle.filter((x) => x !== s);
    const route: string[] = s && !pre ? [s] : [];
    let cur = s ?? pre;
    while (pool.length) {
      let bi = 0;
      for (let k = 1; k < pool.length; k++) if (d(cur, pool[k]) < d(cur, pool[bi])) bi = k;
      cur = pool.splice(bi, 1)[0];
      route.push(cur);
    }
    return route;
  };
  const cost = (route: string[]) => { let k = d(pre, route[0]) + d(route[route.length - 1], post); for (let i = 0; i + 1 < route.length; i++) k += d(route[i], route[i + 1]); return k; };
  const twoOpt = (route: string[]) => {
    let improved = true, guard = 0;
    while (improved && guard++ < 40) {
      improved = false;
      for (let i = 0; i < route.length - 1; i++) {
        for (let j = i + 1; j < route.length; j++) {
          const p = i === 0 ? pre : route[i - 1];
          const nx = j === route.length - 1 ? post : route[j + 1];
          const delta = d(p, route[j]) + d(route[i], nx) - d(p, route[i]) - d(route[j], nx);
          if (delta < -1) { route.splice(i, j - i + 1, ...route.slice(i, j + 1).reverse()); improved = true; }
        }
      }
    }
    return route;
  };
  const cands = pre ? [undefined] : middle;
  const ranked = cands.map((s) => nn(s)).sort((a, b) => cost(a) - cost(b)).slice(0, 4).map(twoOpt);
  const best = ranked.sort((a, b) => cost(a) - cost(b))[0] ?? middle;
  const a = [...first, ...best, ...last];
  if (first.length || last.length) return a;
  const dates = planDates(year, valid.length);
  const coldOf = (order: string[]) => order.filter((id, i) => isCold(circuits[id], dates[i])).length;
  const b = [...best].reverse();
  return coldOf(b) < coldOf(a) ? b : a;
}

export function scorePlan(c: Career, circuits: Record<string, Circuit>, ids: string[], year: number, extraRevenue = 0): PlanScore {
  const list = ids.filter((id) => circuits[id]);
  const n = list.length;
  const dates = planDates(year, n);
  const legs: number[] = [];
  for (let i = 0; i + 1 < n; i++) legs.push(haversine(circuits[list[i]], circuits[list[i + 1]]));
  const km = legs.reduce((s, x) => s + x, 0);
  const optimalKm = n >= 3 ? pathKm(autoOrder({ ...c, contracts: [] } as Career, circuits, list, year), circuits) : km;
  const longHops = legs.filter((x) => x > 3000).length;
  // allers-retours : revenir dans une région déjà quittée
  let revisits = 0;
  const left = new Set<string>();
  for (let i = 1; i < n; i++) {
    const prev = circuits[list[i - 1]].region, cur = circuits[list[i]].region;
    if (prev !== cur) { left.add(prev); if (left.has(cur)) revisits++; }
  }
  const revenue = list.reduce((s, id) => s + (contractFor(c, id, year)?.fee ?? 0), 0);
  const conditions: CondState[] = [];
  list.forEach((id, i) => {
    const slot = contractFor(c, id, year)?.slot;
    if (slot) conditions.push({ circuitId: id, ...slot, ok: condOk(slot, i + 1, n), round: i + 1 });
  });
  const bonus = conditions.filter((x) => x.ok).reduce((s, x) => s + x.bonus, 0);
  // classiques : celles qui ont un contrat valide l'an prochain
  const avail = new Set(c.contracts.filter((k) => k.from <= year && k.until >= year).map((k) => k.circuitId));
  const classics = [...avail].filter((id) => circuits[id]?.prestige === 3);
  const classicsIn = classics.filter((id) => list.includes(id));
  const classicsOut = classics.filter((id) => !list.includes(id));
  const cold = list.filter((id, i) => isCold(circuits[id], dates[i]));
  const target = c.revenueTarget || 1;
  const extraKm = Math.max(0, km - optimalKm);
  const co2 = Math.round(km * CO2_PER_KM);
  const avgSpectacle = n ? list.reduce((s, id) => s + (circuits[id].spectacle ?? 0.5), 0) / n : 0.5;

  // écuries : coûts de transport et charge de travail
  let teams = 72 - (extraKm / 1000) * 1.6 - revisits * 3 - Math.max(0, n - 22) * 4 + Math.max(0, 22 - n) * 1.5 - longHops * 0.6;
  // fans : classiques, nombre de courses, spectacle, météo, image écologique
  let fans = 58 + classicsIn.length * 2.5 - classicsOut.length * 6 + (avgSpectacle - 0.5) * 20 - cold.length * 3 - revisits * 1.5;
  if (n < 18) fans -= 10; else if (n > 24) fans -= 6; else if (n >= 20) fans += 4;
  if (km > optimalKm * 1.35) fans -= 5;
  // FIA : contrats, conditions des promoteurs, nombre de courses réglementaire
  const total = revenue + bonus + extraRevenue;
  let fia = 60 + clamp(((total - target) / target) * 60, -20, 10) + conditions.filter((x) => x.ok).length * 2 - conditions.filter((x) => !x.ok).length * 5;
  if (n < 20 || n > 24) fia -= 10;
  teams = clamp(Math.round(teams), 0, 100);
  fans = clamp(Math.round(fans), 0, 100);
  fia = clamp(Math.round(fia), 0, 100);

  const advice: Advice[] = [];
  if (n < 20 || n > 24) advice.push({ key: 'plan.adv.count', params: { n }, tone: 'bad' });
  if (total < target) advice.push({ key: 'plan.adv.revenue', params: { gap: Math.round(target - total) }, tone: 'bad' });
  else advice.push({ key: 'plan.adv.revenueOk', params: { v: Math.round(total) }, tone: 'good' });
  for (const k of conditions.filter((x) => !x.ok)) advice.push({ key: k.zone === 'start' ? 'plan.adv.condStart' : 'plan.adv.condEnd', params: { circuit: circuits[k.circuitId]?.name ?? k.circuitId, n: k.within, bonus: k.bonus }, tone: 'bad' });
  if (extraKm > 8000) advice.push({ key: 'plan.adv.km', params: { km: Math.round(extraKm / 1000) }, tone: extraKm > 20000 ? 'bad' : 'warn' });
  if (revisits >= 3) advice.push({ key: 'plan.adv.revisits', params: { n: revisits }, tone: 'warn' });
  for (const id of classicsOut) advice.push({ key: 'plan.adv.classicOut', params: { circuit: circuits[id]?.name ?? id }, tone: 'bad' });
  if (cold.length) advice.push({ key: 'plan.adv.cold', params: { list: cold.map((id) => circuits[id]?.country ?? id).join(', ') }, tone: 'warn' });
  if (!advice.some((a) => a.tone !== 'good')) advice.push({ key: 'plan.adv.balanced', params: {}, tone: 'good' });

  return { n, km: Math.round(km), optimalKm: Math.round(optimalKm), co2, longHops, revisits, legs, revenue, bonus, target, conditions, classicsIn, classicsOut, cold, teams, fans, fia, advice, dates };
}

/** Validation du calendrier : il devient l'ordre officiel de la saison suivante, avec ses effets */
export function applyPlan(c: Career, circuits: Record<string, Circuit>, ids: string[], year: number, extraRevenue = 0): PlanScore {
  const sc = scorePlan(c, circuits, ids, year, extraRevenue);
  c.nextCalendar = ids.filter((id) => circuits[id]);
  c.calendarPlanned = year;
  const d = (v: number) => clamp((v - 55) / 7, -4, 4);
  applyRep(c, 'fans', d(sc.fans), sc.fans >= 55 ? 'cause.calendarFansUp' : 'cause.calendarFansDown', { year });
  applyRep(c, 'teams', d(sc.teams), sc.teams >= 55 ? 'cause.calendarTeamsUp' : 'cause.calendarTeamsDown', { year });
  applyRep(c, 'fia', d(sc.fia), sc.fia >= 55 ? 'cause.calendarFiaUp' : 'cause.calendarFiaDown', { year });
  for (const k of sc.conditions.filter((x) => !x.ok)) applyRep(c, 'fia', -0.8, 'cause.conditionBroken', { circuit: circuits[k.circuitId]?.name ?? k.circuitId });
  c.calendarBonus = sc.bonus;
  return sc;
}

// ------------------------------------------------------------------ courses support (F2 / F3)

export { scoreSupport, optimizeSupport, type SupportScore } from './support';
import { scoreSupport, type SupportScore } from './support';

/** programme validé : effets (plus modestes que ceux du calendrier F1) */
export function applySupportPlan(c: Career, circuits: Record<string, Circuit>, ids: string[], f2: string[], f3: string[], sprintAt: (i: number) => boolean, year: number): SupportScore {
  const sc = scoreSupport(circuits, ids, f2, f3, sprintAt);
  const d = (v: number) => clamp((v - 55) / 10, -2.5, 2.5);
  applyRep(c, 'fans', d(sc.fans), sc.fans >= 55 ? 'cause.supportFansUp' : 'cause.supportFansDown', { year });
  applyRep(c, 'teams', d(sc.teams), sc.teams >= 55 ? 'cause.supportTeamsUp' : 'cause.supportTeamsDown', { year });
  applyRep(c, 'fia', d(sc.fia), sc.fia >= 55 ? 'cause.supportFiaUp' : 'cause.supportFiaDown', { year });
  if (c.feeder) {
    if (year === c.year) {
      // saison en cours (avant la première manche) : les manches sont fixées tout de suite
      c.feeder.f2.rounds = ids.map((id, i) => (f2.includes(id) ? i : -1)).filter((i) => i >= 0);
      c.feeder.f3.rounds = ids.map((id, i) => (f3.includes(id) ? i : -1)).filter((i) => i >= 0);
      c.feeder.validated = year;
    } else {
      c.feeder.plan = { year, f2: [...f2], f3: [...f3] };
    }
  }
  return sc;
}
