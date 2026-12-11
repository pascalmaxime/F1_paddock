// Mode Pilote : le joueur est un pilote. Il débute en F3, en F2 ou directement en F1, signe des contrats
// avec des objectifs, règle sa voiture, fait des choix en piste et pèse sur les décisions de son écurie.
// Même monde, même moteur : l'écurie, la direction de course et les commissaires sont gérés par l'IA.
import type {
  Career, Difficulty, Driver, PilotActivity, PilotAttr, PilotContract, PilotObjective, PilotProfile, PilotState,
  SeriesId, SessionResultRow, SetupState, Team, TeamRole, Temperament
} from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp } from '../lib/util';
import { applyRep } from './reputation';
import { addMail } from './mails';
import { rosterOf, seriesOfTeam, teamsOf, feederRanking, seriesName } from './feeder';
import {
  teamStrength, teamPrestige, seriesDriverStandings, seriesRounds, circuitDownforce, ensureSetup, setupConfidence,
  setupOptimum, SETUP_KEYS
} from './manager';

export const ATTRS: PilotAttr[] = ['pace', 'racecraft', 'consistency', 'wet', 'tyres', 'feedback'];
export const PROFILES: PilotProfile[] = ['talent', 'fighter', 'tactician', 'technician', 'rainmaster'];
export const ACTIVITIES: PilotActivity[] = ['sim', 'fitness', 'media', 'factory', 'rest'];
export const AGENT_NAME = 'Nina Duarte';
/** grandes réglementations (réelles) : le développement de l'an passé compte double pour la nouvelle voiture */
const REG_RESET = new Set([2009, 2014, 2017, 2022, 2026]);

export const isPilot = (c: Career | null | undefined): boolean => c?.mode === 'pilot' && Boolean(c.pilot);
export const pilotDriver = (c: Career): Driver | undefined => (c.pilot ? c.drivers[c.pilot.driverId] : undefined);
export function pilotSeries(c: Career): SeriesId {
  return c.pilot?.series ?? 'f1';
}
export function pilotTeam(c: Career): Team | undefined {
  const p = c.pilot;
  return p && !p.free && p.teamId ? c.teams[p.teamId] : undefined;
}
/** le joueur court-il dans cette série cette saison ? */
export function pilotRaces(c: Career, s: SeriesId): boolean {
  return isPilot(c) && !c.pilot!.free && !c.pilot!.retired && pilotSeries(c) === s;
}
const rngFor = (c: Career, salt: string) => new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-pilot-${salt}`)) >>> 0);
const r1 = (v: number) => Math.round(v * 10) / 10;

// ------------------------------------------------------------------ qualités

/** note globale (utilisée par le moteur) : la vitesse pure d'abord, puis la régularité et la bagarre */
export function pilotSkill(a: Record<PilotAttr, number>): number {
  return r1(a.pace * 0.5 + a.consistency * 0.2 + a.racecraft * 0.15 + a.tyres * 0.1 + a.feedback * 0.05);
}

const PROFILE_MOD: Record<PilotProfile, Record<PilotAttr, number>> = {
  talent: { pace: 5, racecraft: 0, consistency: -3, wet: 0, tyres: -2, feedback: -2 },
  fighter: { pace: 1, racecraft: 6, consistency: -2, wet: 1, tyres: -2, feedback: -2 },
  tactician: { pace: 0, racecraft: 0, consistency: 4, wet: -1, tyres: 5, feedback: 0 },
  technician: { pace: 0, racecraft: -2, consistency: 2, wet: -1, tyres: 1, feedback: 7 },
  rainmaster: { pace: 1, racecraft: 1, consistency: 0, wet: 9, tyres: -1, feedback: -2 }
};
const PROFILE_TEMPER: Record<PilotProfile, Temperament> = { talent: 'regulier', fighter: 'agressif', tactician: 'calme', technician: 'regulier', rainmaster: 'calme' };
const DIFF_ATTR: Record<Difficulty, number> = { exploration: 5, facile: 3, moyen: 0, difficile: -1, realite: -2 };
const SERIES_BASE: Record<SeriesId, number> = { f3: 62, f2: 69, f1: 76 };

export function startingAttrs(s: SeriesId, profile: PilotProfile, d: Difficulty): Record<PilotAttr, number> {
  const base = SERIES_BASE[s] + DIFF_ATTR[d];
  const out = {} as Record<PilotAttr, number>;
  for (const k of ATTRS) out[k] = base + PROFILE_MOD[profile][k];
  return out;
}
export function startingPotential(s: SeriesId, profile: PilotProfile, d: Difficulty): number {
  return clamp(91 + (s === 'f1' ? 2 : s === 'f2' ? 1 : 0) + (profile === 'talent' ? 3 : 0) + Math.round(DIFF_ATTR[d] * 0.8), 86, 99);
}
export function startingPilotCote(s: SeriesId, d: Difficulty): number {
  return (s === 'f1' ? 56 : s === 'f2' ? 40 : 26) + DIFF_ATTR[d];
}

/** coût (XP) du prochain point dans une qualité */
export function attrCost(v: number): number {
  return Math.round(16 + Math.max(0, v - 55) * 1.4);
}

/** reporte les qualités sur la fiche du pilote (note, catégorie, écurie) */
export function syncPilot(c: Career) {
  const p = c.pilot;
  const d = pilotDriver(c);
  if (!p || !d) return;
  d.skill = pilotSkill(p.attrs);
  d.potential = Math.max(d.skill, p.potential);
  if (p.retired) { d.category = 'retired'; d.teamId = undefined; return; }
  if (p.free) { d.category = 'reserve'; d.teamId = undefined; return; }
  d.category = p.series === 'f1' ? 'F1' : p.series === 'f2' ? 'F2' : 'F3';
  d.teamId = p.teamId;
}

export function spendXp(c: Career, attr: PilotAttr): boolean {
  const p = c.pilot;
  if (!p) return false;
  const v = p.attrs[attr];
  const cost = attrCost(v);
  if (p.xp < cost || v >= p.potential) return false;
  p.xp -= cost;
  p.attrs[attr] = v + 1;
  syncPilot(c);
  return true;
}

export function gainXp(c: Career, n: number) {
  const p = c.pilot;
  if (!p || n <= 0) return;
  const v = Math.round(n * (p.series === 'f1' ? 1 : 1.15));
  p.xp += v;
  p.xpTotal += v;
}

/** qualités transmises au moteur pour la voiture du joueur */
export function pilotTraits(c: Career): { racecraft: number; consistency: number; wet: number; tyres: number } | undefined {
  const a = c.pilot?.attrs;
  return a ? { racecraft: a.racecraft, consistency: a.consistency, wet: a.wet, tyres: a.tyres } : undefined;
}

// ------------------------------------------------------------------ écurie, coéquipiers

/** coéquipier(s) du joueur */
export function matesOf(c: Career): string[] {
  const p = c.pilot;
  if (!p || p.free || !p.teamId) return [];
  return rosterOf(c, p.teamId).filter((id) => id !== p.driverId);
}

/** rang attendu de l'écurie dans sa série (force de la voiture et des pilotes) */
export function teamExpectedRank(c: Career, teamId: string): number {
  const s = seriesOfTeam(c, teamId);
  const ids = teamsOf(c, s).map((t) => t.id);
  return [...ids].sort((a, b) => teamStrength(c, b) - teamStrength(c, a)).indexOf(teamId) + 1 || ids.length;
}

const EASE: Record<Difficulty, number> = { exploration: 3, facile: 2, moyen: 1, difficile: 0, realite: 0 };

/** place attendue au championnat pour un pilote de cette écurie (et de ce statut) */
export function expectedDriverPos(c: Career, teamId: string, role: TeamRole = 'equal'): number {
  const s = seriesOfTeam(c, teamId);
  const r = teamExpectedRank(c, teamId);
  const per = s === 'f3' ? 3 : 2;
  const n = teamsOf(c, s).length * per;
  const base = per * r - (role === 'n1' ? per - 0.8 : role === 'n2' ? 0 : (per - 1) / 2);
  return clamp(Math.round(base + EASE[c.difficulty]), 1, n);
}

/** points qu'un pilote de l'écurie marque en moyenne par manche (barème moderne) */
function parDriverPoints(s: SeriesId, rank: number): number {
  if (s === 'f1') return ([15, 11, 8, 5.5, 3.5, 2, 1.2, 0.7, 0.4, 0.2, 0.15, 0.1][rank - 1] ?? 0.1);
  if (s === 'f2') return [13, 11, 9, 7.5, 6, 5, 4, 3, 2.2, 1.5, 1][rank - 1] ?? 1;
  return [11, 9, 8, 7, 6, 5, 4, 3, 2, 1.5][rank - 1] ?? 1;
}

// ------------------------------------------------------------------ objectifs

/** objectifs fixés par l'écurie (selon sa force et le statut du pilote) */
export function makeObjectives(c: Career, teamId: string, role: TeamRole, salary: number): PilotObjective[] {
  const s = seriesOfTeam(c, teamId);
  const r = teamExpectedRank(c, teamId);
  const bonus = s === 'f1' ? Math.max(30, Math.round((salary * 0.12) / 10) * 10) : s === 'f2' ? 15 : 8;
  const out: PilotObjective[] = [{ kind: 'champPos', target: expectedDriverPos(c, teamId, role), bonus }];
  if (role !== 'n2') out.push({ kind: 'beatMate', target: 1, bonus: Math.round(bonus * 0.8) });
  const races = Math.max(1, s === 'f1' ? c.calendar.length : seriesRounds(c, s).length || Math.round(c.calendar.length / 2));
  const perRace = s === 'f1' ? 1 : 2; // F2 / F3 : sprint + course principale
  if (r <= 2) out.push({ kind: 'wins', target: s === 'f1' ? (r === 1 ? 3 : 1) : 2, bonus: Math.round(bonus * 1.2) });
  else if (r <= 4) out.push({ kind: 'podiums', target: s === 'f1' ? 3 : 3, bonus });
  else out.push({ kind: 'points', target: Math.max(2, Math.round(parDriverPoints(s, r) * races * 0.45 * (perRace === 2 ? 0.9 : 1))), bonus });
  return out;
}

/** points du joueur et de ses coéquipiers dans sa série */
export function pilotPoints(c: Career): { mine: number; mate: number; pos: number; n: number } {
  const p = c.pilot!;
  const st = seriesDriverStandings(c, p.series);
  const ranking = feederRanking(st);
  const mine = st[p.driverId] ?? 0;
  const mate = Math.max(0, ...matesOf(c).map((id) => st[id] ?? 0));
  const i = ranking.indexOf(p.driverId);
  return { mine, mate, pos: i >= 0 ? i + 1 : ranking.length + 1, n: Math.max(ranking.length, 1) };
}

export function objectiveStatus(c: Career, o: PilotObjective): { value: number; ok: boolean } {
  const p = c.pilot!;
  const pts = pilotPoints(c);
  switch (o.kind) {
    case 'champPos': return { value: pts.pos, ok: pts.pos <= o.target };
    case 'beatMate': return { value: pts.mine - pts.mate, ok: pts.mine > pts.mate || (pts.mine === pts.mate && pts.mine > 0 && p.season.mateAhead > p.season.mateBehind) };
    case 'points': return { value: pts.mine, ok: pts.mine >= o.target };
    case 'podiums': return { value: p.season.podiums, ok: p.season.podiums >= o.target };
    case 'wins': return { value: p.season.wins, ok: p.season.wins >= o.target };
    case 'poles': return { value: p.season.poles, ok: p.season.poles >= o.target };
  }
}

// ------------------------------------------------------------------ argent

/** salaire de référence d'un baquet (k$ par saison) */
export function seatSalary(c: Career, teamId: string): number {
  const s = seriesOfTeam(c, teamId);
  const pr = teamPrestige(c, teamId);
  if (s === 'f1') return Math.round((500 + Math.pow(Math.max(0, pr - 50), 2) * 9) / 50) * 50;
  if (s === 'f2') return Math.round((60 + pr * 1.2) / 5) * 5;
  return Math.round((20 + pr * 0.4) / 5) * 5;
}
export function seatBonus(c: Career, teamId: string, salary = seatSalary(c, teamId)): { win: number; podium: number; title: number } {
  const s = seriesOfTeam(c, teamId);
  if (s === 'f1') return { win: Math.round(salary * 0.03 / 10) * 10, podium: Math.round(salary * 0.01 / 10) * 10, title: Math.round(salary * 0.4 / 50) * 50 };
  return s === 'f2' ? { win: 5, podium: 2, title: 50 } : { win: 3, podium: 1, title: 25 };
}

// ------------------------------------------------------------------ création

function codeFor(c: Career, last: string): string {
  const base = last.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().padEnd(3, 'X');
  const used = new Set(Object.values(c.drivers).filter((d) => d.category !== 'retired').map((d) => d.code));
  for (const t of [base.slice(0, 3), base[0] + base.slice(2, 4), base[0] + base[1] + base[base.length - 1]]) if (t.length === 3 && !used.has(t)) return t;
  for (let i = 2; i < 10; i++) { const t = base.slice(0, 2) + i; if (!used.has(t)) return t; }
  return base.slice(0, 3);
}

/** le plus faible pilote d'une liste (pour céder son baquet au joueur) */
function weakest(c: Career, ids: string[]): string | undefined {
  return [...ids].filter((id) => c.drivers[id]).sort((a, b) => (c.drivers[a].skill ?? 0) - (c.drivers[b].skill ?? 0))[0];
}

export interface PilotOptions { series: SeriesId; teamId: string; profile: PilotProfile; number: number }

export function initPilot(c: Career, o: PilotOptions) {
  const ch = c.character;
  const team = c.teams[o.teamId];
  const attrs = startingAttrs(o.series, o.profile, c.difficulty);
  const id = `me_${hashStr(`${ch.first}-${ch.last}-${c.year}-${c.rng}`).toString(36)}`;
  const d: Driver = {
    id, code: codeFor(c, ch.last), first: ch.first, last: ch.last, nationality: ch.nationality,
    birthYear: c.year - ch.age, skill: pilotSkill(attrs), potential: startingPotential(o.series, o.profile, c.difficulty),
    temperament: PROFILE_TEMPER[o.profile], popularity: o.series === 'f1' ? 45 : o.series === 'f2' ? 28 : 18,
    category: o.series === 'f1' ? 'F1' : o.series === 'f2' ? 'F2' : 'F3', teamId: o.teamId,
    superLicence: o.series === 'f1' ? 40 : o.series === 'f2' ? 15 : 0, licence: [], generated: true, catSeasons: 0
  };
  c.drivers[id] = d;
  c.mode = 'pilot';
  const role: TeamRole = o.series === 'f1' && teamExpectedRank(c, o.teamId) <= 3 ? 'n2' : 'equal';
  const salary = Math.round(seatSalary(c, o.teamId) * 0.85 / 5) * 5;
  const contract: PilotContract = {
    teamId: o.teamId, from: c.year, until: c.year + (o.series === 'f1' ? 1 : 0), salary,
    bonus: seatBonus(c, o.teamId, salary), role, objectives: []
  };
  c.pilot = {
    driverId: id, teamId: o.teamId, series: o.series, profile: o.profile, number: o.number,
    attrs, potential: d.potential, xp: 0, xpTotal: 0, form: 55, cote: startingPilotCote(o.series, c.difficulty),
    wallet: o.series === 'f1' ? 500 : o.series === 'f2' ? 120 : 50,
    contract, offers: [], applications: [], agent: [],
    rel: { mate: 55, factory: 55 }, activity: 'sim',
    setup: {}, tyreLaps: {},
    dev: { now: 0, next: 0, focus: 'split', lastUpgrade: 0 },
    concept: 'balanced', reliability: 'normal', policy: 'equal',
    votes: [], gpda: [],
    posts: [{ teamId: o.teamId, name: team?.name ?? o.teamId, series: o.series, from: c.year, end: 'current' }],
    history: [], season: emptySeason(), moments: [], lowRaces: 0
  };
  contract.objectives = makeObjectives(c, o.teamId, role, salary);
  // le baquet : en F1, le joueur prend la place du pilote le moins coté ; en F2 / F3, celle du plus faible
  placePilot(c, o.teamId, o.series);
  syncPilot(c);
  // réputations : l'écurie te fait confiance, les fans te découvrent
  const r = c.reputation;
  r.fia = 60; r.fans = o.series === 'f1' ? 52 : o.series === 'f2' ? 44 : 40; r.teams = 60; r.drivers = 55;
  r.byDriver = {};
  welcomeMails(c);
}

export function emptySeason() {
  return { starts: 0, wins: 0, podiums: 0, poles: 0, dnf: 0, points: 0, best: 0, mateAhead: 0, mateBehind: 0, gained: 0 };
}

/** installe le joueur dans le baquet de son écurie (le pilote le plus faible lui laisse sa place) */
export function placePilot(c: Career, teamId: string, series: SeriesId) {
  const p = c.pilot!;
  const me = p.driverId;
  // retiré de son ancienne écurie
  for (const [t, ids] of Object.entries(c.lineup)) if (ids.includes(me)) c.lineup[t] = ids.filter((x) => x !== me);
  if (c.feeder) for (const [t, ids] of Object.entries(c.feeder.lineup)) if (ids.includes(me)) c.feeder.lineup[t] = ids.filter((x) => x !== me);
  p.teamId = teamId;
  p.series = series;
  p.free = false;
  if (series === 'f1') {
    const ids = c.lineup[teamId] ?? (c.lineup[teamId] = []);
    const out = ids.length >= 2 ? weakest(c, ids) : undefined;
    p.replaces = out;
    if (out) {
      ids[ids.indexOf(out)] = me;
      const d = c.drivers[out];
      // saisons fictives : le pilote évincé devient réserviste
      if (d && !c.real) { d.category = 'reserve'; d.teamId = undefined; }
    } else ids.push(me);
  } else if (c.feeder) {
    const seats = series === 'f2' ? 2 : 3;
    const ids = c.feeder.lineup[teamId] ?? (c.feeder.lineup[teamId] = []);
    if (ids.length >= seats) {
      const out = weakest(c, ids)!;
      ids[ids.indexOf(out)] = me;
      const d = c.drivers[out];
      if (d) { d.category = 'reserve'; d.teamId = undefined; }
    } else ids.push(me);
  }
  syncPilot(c);
}

/** saisons réelles : chaque manche recharge les line-ups des données ; le joueur garde son baquet */
export function applyPilotSeat(c: Career) {
  const p = c.pilot;
  if (!p || c.mode !== 'pilot') return;
  const me = p.driverId;
  for (const [t, ids] of Object.entries(c.lineup)) if (t !== p.teamId && ids.includes(me)) c.lineup[t] = ids.filter((x) => x !== me);
  if (p.free || p.retired || p.series !== 'f1' || !p.teamId) return;
  const ids = c.lineup[p.teamId] ?? (c.lineup[p.teamId] = []);
  if (!ids.includes(me)) {
    let i = p.replaces ? ids.indexOf(p.replaces) : -1;
    if (i < 0 && ids.length >= 2) {
      const out = weakest(c, ids)!;
      p.replaces = out;
      i = ids.indexOf(out);
    }
    if (i >= 0) ids[i] = me;
    else ids.push(me);
  }
  const d = c.drivers[me];
  if (d) { d.teamId = p.teamId; d.category = 'F1'; }
}

function welcomeMails(c: Career) {
  const p = c.pilot!;
  const team = c.teams[p.teamId];
  const ct = p.contract!;
  addMail(c, {
    from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: p.teamId, kind: 'team',
    subjectKey: 'mail.p.welcome.subject', bodyKey: p.series === 'f1' ? 'mail.p.welcome.body' : 'mail.p.welcomeJunior.body',
    params: { name: `${c.character.first} ${c.character.last}`, team: team?.name ?? '', series: seriesName(p.series, c.year), year: c.year, until: ct.until, role: `pil.role.${ct.role}` }
  });
  addMail(c, {
    from: AGENT_NAME, fromRole: 'role.agent', kind: 'internal', subjectKey: 'mail.p.agentHello.subject', bodyKey: 'mail.p.agentHello.body',
    params: { series: seriesName(p.series, c.year), cote: Math.round(p.cote) },
    action: { type: 'goto', data: { screen: 'pmarket' } }
  });
}

// ------------------------------------------------------------------ réglages et rythme

/** prépare les réglages du week-end (semaine au simulateur : une partie du chemin est déjà faite) */
export function pilotSetup(c: Career, roundIdx: number): SetupState {
  const p = c.pilot!;
  const st = ensureSetup(c, p.driverId, roundIdx);
  if (st.laps === 0 && !st.prep && p.activity === 'sim' && p.activityDone === stamp(c, roundIdx)) {
    st.prep = true;
    const opt = setupOptimum(c, p.driverId, c.calendar[roundIdx].circuitId);
    const rng = rngFor(c, `prep-${roundIdx}`);
    const w = 0.34;
    st.zones = opt.map((o) => ({ c: clamp(o + rng.gauss(0, w * 0.3), 0.02, 0.98), w }));
  }
  return st;
}

export function lockPilotSetup(c: Career, roundIdx: number) {
  pilotSetup(c, roundIdx).locked = true;
}

/** secondes ajoutées au tour du joueur : réglages et confiance */
export function pilotPerfOffset(c: Career, roundIdx: number): number {
  const p = c.pilot!;
  const ev = c.calendar[roundIdx];
  const st = p.setup[p.driverId];
  const conf = st && st.round === roundIdx ? setupConfidence(st.values, setupOptimum(c, p.driverId, ev.circuitId)) : 0.45;
  const scale = p.series === 'f1' ? 1 : 0.5;
  let v = ((0.72 - conf) * 0.8 + (55 - p.form) * 0.004) * scale;
  v += upgradeGap(c, p.driverId, roundIdx);
  return Math.round(v * 1000) / 1000;
}

/** évolution en un seul exemplaire : la voiture qui ne l'a pas perd un peu de temps */
export function upgradeGap(c: Career, driverId: string, roundIdx: number): number {
  const u = c.pilot?.upgradeFor;
  if (!u || roundIdx > u.until || u.driverId === driverId) return 0;
  const p = c.pilot!;
  if (!rosterOf(c, p.teamId).includes(driverId)) return 0;
  return Math.round(u.v * 0.063 * 1000) / 1000;
}

/** bonus de note de la voiture du joueur : développement, concept, fiabilité, héritage de l'an passé */
export function pilotDevBonus(c: Career, teamId: string, circuitId?: string): number {
  const p = c.pilot;
  if (!p) return 0;
  let v = 0;
  if (p.dev.carry && p.dev.carry.teamId === teamId && p.dev.carry.year === c.year) v += p.dev.carry.v;
  if (p.free || p.teamId !== teamId) return v;
  v += p.dev.now;
  if (circuitId && p.concept !== 'balanced') v += (circuitDownforce(circuitId) - 0.5) * 1.6 * (p.concept === 'downforce' ? 1 : -1);
  if (p.reliability === 'push') v += 0.5;
  if (p.reliability === 'reliable') v -= 0.3;
  return v;
}

/** fragilité mécanique des voitures de l'écurie du joueur */
export function pilotFragility(c: Career): number {
  const r = c.pilot?.reliability ?? 'normal';
  return r === 'push' ? 1.8 : r === 'reliable' ? 0.5 : 1;
}

// ------------------------------------------------------------------ semaine entre deux courses

export const stamp = (c: Career, roundIdx: number) => c.year * 100 + roundIdx;

/** début du week-end : l'activité de la semaine produit ses effets (une seule fois) */
export function startPilotWeekend(c: Career, roundIdx: number) {
  const p = c.pilot;
  if (!p || p.free || p.retired || p.activityDone === stamp(c, roundIdx)) return;
  p.activityDone = stamp(c, roundIdx);
  const team = pilotTeam(c);
  switch (p.activity) {
    case 'sim':
      p.rel.factory = clamp(p.rel.factory + 1, 0, 100);
      gainXp(c, 3);
      break;
    case 'fitness':
      gainXp(c, 5);
      p.form = clamp(p.form + 1, 0, 100);
      break;
    case 'media':
      applyRep(c, 'fans', 1.2, 'cause.p.media');
      applyRep(c, 'fia', 0.3, 'cause.p.media');
      p.wallet = Math.round(p.wallet + (p.series === 'f1' ? 60 : p.series === 'f2' ? 6 : 3));
      gainXp(c, 1);
      break;
    case 'factory':
      p.dev.now = r1(p.dev.now + 0.12 * (0.8 + p.attrs.feedback / 250) * (team ? 0.8 + team.tech / 250 : 1));
      p.rel.factory = clamp(p.rel.factory + 2.5, 0, 100);
      gainXp(c, 2);
      break;
    case 'rest':
      p.form = clamp(p.form + 3, 0, 100);
      break;
  }
  pilotSetup(c, roundIdx);
}

// ------------------------------------------------------------------ après une course

export interface PilotWeekendResult { pos: number; status: 'ok' | 'dnf' | 'dsq'; points: number; grid: number; crashed: boolean }

/** bilan d'une course pour le joueur : écurie, fans, confiance, cote, primes (course principale en F2 / F3) */
export function pilotAfterRace(c: Career, roundIdx: number, rows: SessionResultRow[], crashed: boolean) {
  const p = c.pilot!;
  if (p.free) return;
  const mine = rows.find((r) => r.driverId === p.driverId);
  if (!mine) return;
  // place attendue à l'arrivée : celle du championnat, ramenée au nombre de voitures classées (les abandons font remonter)
  const finishers = rows.filter((r) => r.status === 'ok').length;
  const exp = Math.max(1, expectedDriverPos(c, p.teamId, p.contract?.role) * finishers / Math.max(1, rows.length));
  const ok = mine.status === 'ok';
  const pos = ok ? mine.pos : rows.length;
  const d = Math.round((exp - pos) * 10) / 10;
  // l'écurie juge le résultat par rapport à la place attendue
  const dv = clamp(d / 4, -1.8, 1.8);
  if (ok) applyRep(c, 'fia', dv, dv >= 0 ? 'cause.p.goodRace' : 'cause.p.badRace', { pos, exp: Math.round(exp) });
  if (crashed) applyRep(c, 'fia', -1.5, 'cause.p.crashed');
  // le coéquipier
  const mates = matesOf(c);
  const mateRows = rows.filter((r) => mates.includes(r.driverId) && r.status === 'ok');
  if (ok && mateRows.length) {
    const beat = mateRows.every((r) => r.pos > mine.pos);
    if (beat) applyRep(c, 'fia', 0.5, 'cause.p.beatMate');
    else applyRep(c, 'fia', -0.3, 'cause.p.lostMate');
  }
  // fans
  if (ok && mine.pos === 1) applyRep(c, 'fans', 2, 'cause.p.win');
  else if (ok && mine.pos <= 3) applyRep(c, 'fans', 1, 'cause.p.podium');
  else if (ok && mine.points > 0) applyRep(c, 'fans', 0.3, 'cause.p.points');
  if (!ok) applyRep(c, 'fans', -0.4, 'cause.p.dnf');
  // confiance
  const f = !ok ? -2 : d >= 3 ? 3 : d >= 1 ? 1.2 : d <= -3 ? -2.5 : d <= -1 ? -1 : 0;
  p.form = clamp(Math.round((p.form + f) * 10) / 10, 20, 92);
  // cote
  const wins = ok && mine.pos === 1 ? 1 : 0;
  const pods = ok && mine.pos <= 3 ? 1 : 0;
  p.cote = r1(clamp(p.cote + clamp(d / 6, -1, 1) * 0.3 + wins * (p.series === 'f1' ? 0.8 : 0.5) + pods * 0.25, 5, 99));
  // primes
  const ct = p.contract;
  if (ct && ct.teamId === p.teamId) p.wallet = Math.round(p.wallet + wins * ct.bonus.win + (pods && !wins ? ct.bonus.podium : 0));
  // l'écurie a-t-elle encore confiance ?
  checkPilotDrop(c);
}

/** salaire versé à chaque manche du calendrier */
export function payPilot(c: Career) {
  const p = c.pilot;
  if (!p || p.free || !p.contract) return;
  p.wallet = Math.round(p.wallet + p.contract.salary / Math.max(1, c.calendar.length));
}

const DROP: Record<Difficulty, { fia: number; races: number } | null> = {
  exploration: null, facile: { fia: 15, races: 4 }, moyen: { fia: 22, races: 3 }, difficile: { fia: 27, races: 3 }, realite: { fia: 32, races: 2 }
};

/** confiance de l'écurie au plus bas trop longtemps : le joueur perd son baquet */
export function checkPilotDrop(c: Career) {
  const p = c.pilot!;
  const rule = DROP[c.difficulty];
  if (!rule || p.free) return;
  if (c.reputation.fia >= rule.fia) { p.lowRaces = 0; return; }
  p.lowRaces++;
  const team = c.teams[p.teamId];
  if (p.lowRaces === rule.races - 1) {
    addMail(c, { from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: p.teamId, kind: 'team', subjectKey: 'mail.p.warning.subject', bodyKey: 'mail.p.warning.body', params: {} });
  }
  if (p.lowRaces >= rule.races) dropPilot(c, 'dropped');
}

/** le joueur perd son volant (limogé, ou contrat terminé sans suite) */
export function dropPilot(c: Career, why: 'dropped' | 'expired') {
  const p = c.pilot!;
  const team = c.teams[p.teamId];
  for (const post of p.posts) if (post.end === 'current') { post.end = why; post.to = c.year; }
  const old = p.teamId;
  // l'écurie reprend un pilote de réserve
  if (why === 'dropped') {
    if (p.series === 'f1') {
      const ids = c.lineup[old] ?? [];
      const back = p.replaces && c.drivers[p.replaces] ? p.replaces : undefined;
      c.lineup[old] = ids.filter((x) => x !== p.driverId);
      if (back && !c.real) { c.drivers[back].category = 'F1'; c.drivers[back].teamId = old; c.lineup[old].push(back); }
    } else if (c.feeder) {
      c.feeder.lineup[old] = (c.feeder.lineup[old] ?? []).filter((x) => x !== p.driverId);
    }
    addMail(c, { from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: old, kind: 'team', subjectKey: 'mail.p.dropped.subject', bodyKey: 'mail.p.dropped.body', params: { team: team?.name ?? '' } });
    p.cote = r1(Math.max(5, p.cote - 6));
  } else {
    if (p.series === 'f1') c.lineup[old] = (c.lineup[old] ?? []).filter((x) => x !== p.driverId);
    else if (c.feeder) c.feeder.lineup[old] = (c.feeder.lineup[old] ?? []).filter((x) => x !== p.driverId);
  }
  p.free = true;
  p.contract = undefined;
  p.lowRaces = 0;
  p.replaces = undefined;
  p.upgradeFor = undefined;
  for (const v of p.votes) if (v.status === 'open') { v.status = 'done'; v.result = ''; }
  for (const o of p.offers) if (o.state === 'open' && o.source === 'renewal') o.state = 'withdrawn';
  syncPilot(c);
  addMail(c, { from: AGENT_NAME, fromRole: 'role.agent', kind: 'internal', subjectKey: 'mail.p.agentFree.subject', bodyKey: 'mail.p.agentFree.body', params: { team: team?.name ?? '' }, action: { type: 'goto', data: { screen: 'pmarket' } } });
}

/** les choix faits en piste (journal) et les relations qui en découlent */
export function recordMoments(c: Career, roundIdx: number, log: { kind: string; choice: string; outcome: string; params: Record<string, string | number> }[], rel: { mate: number; factory: number }) {
  const p = c.pilot!;
  for (const m of [...log].reverse()) p.moments.unshift({ year: c.year, round: roundIdx, kind: m.kind, choice: m.choice, outcome: m.outcome, params: m.params });
  if (p.moments.length > 60) p.moments.length = 60;
  p.rel.mate = clamp(Math.round(p.rel.mate + rel.mate), 0, 100);
  p.rel.factory = clamp(Math.round(p.rel.factory + rel.factory), 0, 100);
}

// ------------------------------------------------------------------ développement (usine)

/** l'usine avance chaque semaine ; une évolution arrive toutes les 4 à 5 manches */
export function pilotDevTick(c: Career) {
  const p = c.pilot!;
  const team = pilotTeam(c);
  if (!team) return;
  const share = { now: 1, split: 0.55, next: 0.15 }[p.dev.focus];
  const rel = 0.85 + p.rel.factory / 300;
  const inc = Math.max(0.01, 0.03 + (team.tech - 60) * 0.0015) * rel;
  p.dev.now = Math.round((p.dev.now + inc * share) * 100) / 100;
  p.dev.next = Math.round((p.dev.next + inc * (1 - share) * 1.6) * 100) / 100;
  if (c.round - p.dev.lastUpgrade < 4) return;
  const rng = rngFor(c, 'upgrade');
  if (!rng.chance(0.55)) return;
  p.dev.lastUpgrade = c.round;
  const u = r1(rng.range(0.4, 1) * share * rel * (0.9 + p.attrs.feedback / 500));
  if (u < 0.15) return;
  p.dev.now = r1(p.dev.now + u);
  return u;
}

// ------------------------------------------------------------------ fin de saison

/** bilan de la saison : objectifs, primes, cote, progression naturelle, contrat */
export function pilotSeasonEnd(c: Career): { pos: number; done: number; total: number; bonus: number } {
  const p = c.pilot!;
  if (p.free || p.retired) {
    p.season = emptySeason();
    return { pos: 0, done: 0, total: 0, bonus: 0 };
  }
  const pts = pilotPoints(c);
  const ct = p.contract;
  let done = 0;
  let bonus = 0;
  for (const o of ct?.objectives ?? []) {
    o.done = objectiveStatus(c, o).ok;
    if (o.done) { done++; bonus += o.bonus; }
  }
  const total = ct?.objectives.length ?? 0;
  p.wallet = Math.round(p.wallet + bonus);
  // titre
  const champ = pts.pos === 1 && pts.mine > 0;
  if (champ && ct) p.wallet = Math.round(p.wallet + ct.bonus.title);
  // cote : objectifs, place, titre ; l'écurie aussi fait ses comptes
  const exp = expectedDriverPos(c, p.teamId, ct?.role);
  const w = p.series === 'f1' ? 1 : p.series === 'f2' ? 0.9 : 0.8;
  p.cote = r1(clamp(p.cote + (done - (total - done)) * 1.5 * w + clamp((exp - pts.pos) * 0.6, -5, 5) * w + (champ ? (p.series === 'f1' ? 12 : p.series === 'f2' ? 10 : 8) : 0) + 1, 5, 99));
  applyRep(c, 'fia', clamp((done - (total - done)) * 2, -6, 6), done * 2 >= total ? 'cause.p.seasonGood' : 'cause.p.seasonBad', { done, total });
  p.history.push({ year: c.year, series: p.series, teamId: p.teamId, pos: pts.pos, points: pts.mine, wins: p.season.wins, podiums: p.season.podiums, poles: p.season.poles, objectives: done, total });
  const post = p.posts.find((x) => x.end === 'current' && x.teamId === p.teamId);
  if (post) post.best = Math.min(post.best ?? 99, pts.pos);
  // progression naturelle (jeunes) ou déclin (vétérans)
  const age = c.year + 1 - (pilotDriver(c)?.birthYear ?? c.year - 20);
  for (const k of ATTRS) {
    const v = p.attrs[k];
    let g = 0;
    if (age <= 21) g = Math.min(1.2, (p.potential - v) * 0.03);
    else if (age <= 27) g = Math.min(0.8, (p.potential - v) * 0.02);
    else if (age >= 33) g = k === 'pace' || k === 'consistency' ? -0.7 : -0.3;
    p.attrs[k] = Math.round(clamp(v + g, 30, p.potential) * 10) / 10;
  }
  // le développement « saison suivante » profitera à la voiture de l'an prochain (même sans le joueur)
  const next = c.year + 1;
  p.dev.carry = p.dev.next > 0 ? { teamId: p.teamId, year: next, v: r1(p.dev.next * (REG_RESET.has(next) ? 1.4 : 1)) } : undefined;
  const result = { pos: pts.pos, done, total, bonus };
  p.season = emptySeason();
  syncPilot(c);
  return result;
}

/** nouvelle saison : remise à zéro des choix de l'écurie, nouveaux objectifs */
export function pilotNewSeason(c: Career) {
  const p = c.pilot!;
  p.dev.now = 0;
  p.dev.next = 0;
  p.dev.focus = 'split';
  p.dev.lastUpgrade = 0;
  p.concept = 'balanced';
  p.reliability = 'normal';
  p.policy = 'equal';
  p.testing = undefined;
  p.upgradeFor = undefined;
  p.setup = {};
  p.tyreLaps = {};
  p.lowRaces = 0;
  p.votes = p.votes.filter((v) => v.status === 'done').slice(0, 20);
  p.gpda = p.gpda.filter((v) => v.status === 'done').slice(0, 20);
  p.form = Math.round((p.form + 55) / 2);
  if (p.contract && !p.free) {
    p.contract.objectives = makeObjectives(c, p.teamId, p.contract.role, p.contract.salary);
    const team = c.teams[p.teamId];
    addMail(c, {
      from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: p.teamId, kind: 'team',
      subjectKey: 'mail.p.newSeason.subject', bodyKey: 'mail.p.newSeason.body',
      params: { year: c.year, team: team?.name ?? '', series: seriesName(p.series, c.year) }
    });
  }
  syncPilot(c);
}

/** fin de carrière choisie par le joueur */
export function retirePilot(c: Career) {
  const p = c.pilot!;
  for (const post of p.posts) if (post.end === 'current') { post.end = 'left'; post.to = c.year; }
  if (!p.free) {
    if (p.series === 'f1') c.lineup[p.teamId] = (c.lineup[p.teamId] ?? []).filter((x) => x !== p.driverId);
    else if (c.feeder) c.feeder.lineup[p.teamId] = (c.feeder.lineup[p.teamId] ?? []).filter((x) => x !== p.driverId);
  }
  p.retired = true;
  p.free = true;
  syncPilot(c);
  c.fired = true;
}

/** le joueur reste-t-il bloqué sans volant (pour l'affichage) */
export function pilotIdle(c: Career): boolean {
  const p = c.pilot;
  return !p || p.free || Boolean(p.retired);
}

export { SETUP_KEYS };
