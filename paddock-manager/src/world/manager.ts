// Mode Manager : l'écurie du joueur (budget, développement, réglages, conseil d'administration).
// Même monde et même moteur que le mode Directeur : seules les décisions changent de camp.
// L'écurie peut être en F1, en F2 ou en F3 (voitures identiques : l'atelier remplace le bureau d'études).
import type { Career, CarPart, DevProject, Gauge, SeriesId, SessionResultRow, SetupState, Team, WorkshopProgram } from '../types';
import { buildTrack } from '../engine/track';
import { hashStr, Rng } from '../lib/rng';
import { clamp, uid } from '../lib/util';
import { applyRep } from './reputation';
import { addMail } from './mails';
import { rosterOf, seriesOfTeam, teamsOf, feederRanking, principalName } from './feeder';

export const PARTS: CarPart[] = ['frontWing', 'rearWing', 'floor', 'sidepods', 'suspension', 'chassis'];
export const PROGRAMS: WorkshopProgram[] = ['engineering', 'simulator', 'coaching'];
export const SETUP_KEYS = ['frontWing', 'rearWing', 'antiRoll', 'camber', 'toe'] as const;
/** grandes réglementations : le développement de l'an passé ne sert presque plus */
const REG_RESET = new Set([2009, 2014, 2017, 2022, 2026]);
const MAX_PROJECTS = 3;

export const isManager = (c: Career | null | undefined): boolean => c?.mode === 'manager' && Boolean(c.manager);
export const myTeam = (c: Career): Team | undefined => (c.manager ? c.teams[c.manager.teamId] : undefined);
/** série de l'écurie dirigée */
export function playerSeries(c: Career): SeriesId {
  const m = c.manager;
  if (!m) return 'f1';
  return m.series ?? seriesOfTeam(c, m.teamId);
}
export const isFeederManager = (c: Career) => playerSeries(c) !== 'f1';

/** libellé d'une jauge selon le mode (Conseil / Fans / FIA / Pilotes en Manager) */
export function gaugeKey(c: Career | null | undefined, g: Gauge): string {
  if (c?.mode === 'pilot') return `rep.p.${g}`;
  return isManager(c) ? `rep.m.${g}` : `rep.${g}`;
}

/** affichage d'un montant en M$ (deux décimales pour les petits budgets de F2 / F3) */
export function fmtM(v: number): string {
  return Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(1);
}

// ---------------------------------------------------------------- argent

export function costCapFor(year: number): number | null {
  if (year < 2021) return null;
  if (year === 2021) return 145;
  if (year === 2022) return 140;
  if (year >= 2026) return 215;
  return 135;
}

/** budget de la saison (M$) : sous plafond, les riches dépensent jusqu'au plafond ; F2 ≈ 8 M$, F3 ≈ 4 M$ */
export function budgetFor(team: Team, year: number): number {
  if (team.series === 'f2') return Math.round((6 + (team.prestige ?? 55) * 0.04 + (team.finances - 50) * 0.01) * 100) / 100;
  if (team.series === 'f3') return Math.round((2.6 + (team.prestige ?? 55) * 0.022 + (team.finances - 50) * 0.006) * 100) / 100;
  const cap = costCapFor(year);
  if (cap) return Math.round(cap * clamp(0.8 + team.finances / 250, 0.8, 1));
  // sans plafond : énormes écarts entre les grosses écuries et les petites (≈ 60 à 330 M$)
  return Math.round(30 + Math.pow(clamp((team.finances - 25) / 70, 0.05, 1), 1.6) * 400);
}

/** manches disputées par la série du joueur cette saison */
export function seriesRounds(c: Career, s: SeriesId = playerSeries(c)): number[] {
  if (s === 'f1') return c.calendar.map((_, i) => i);
  return c.feeder?.[s].rounds ?? [];
}

/** coûts de fonctionnement d'un week-end (salaires, transport, fabrication des voitures) */
export function operationsPerRace(c: Career): number {
  const m = c.manager!;
  const n = Math.max(1, seriesRounds(c).length);
  const v = (m.budget * 0.6) / n;
  return Math.round(v * 100) / 100;
}

function spend(c: Career, amount: number) {
  const m = c.manager!;
  m.funds = Math.round((m.funds - amount) * 100) / 100;
  m.spent = Math.round((m.spent + amount) * 100) / 100;
}

// ---------------------------------------------------------------- objectifs du conseil

/** force d'une écurie : voiture (moyenne de la saison) + niveau des pilotes, comme l'ordre de grille par défaut */
export function teamStrength(c: Career, id: string): number {
  const s = c.realData?.perf[id];
  const car = s?.length ? s.reduce((a, b) => a + b, 0) / s.length : c.teams[id]?.rating ?? 70;
  const ds = rosterOf(c, id).map((d) => c.drivers[d]?.skill ?? 75);
  const skill = ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 75;
  return car + skill * 0.5;
}

/** place visée au championnat des équipes : le rang de la force, adouci aux niveaux faciles */
export function boardTarget(c: Career, teamId: string): number {
  const s = seriesOfTeam(c, teamId);
  const ids = teamsOf(c, s).map((t) => t.id);
  const rank = [...ids].sort((a, b) => teamStrength(c, b) - teamStrength(c, a)).indexOf(teamId) + 1;
  const ease = c.difficulty === 'exploration' ? 2 : c.difficulty === 'facile' ? 1 : 0;
  return clamp(rank + ease, 1, ids.length);
}

/** points qu'une écurie classée à ce rang marque en moyenne par manche */
function parPoints(c: Career, rank: number): number {
  const s = playerSeries(c);
  if (s === 'f2') return [30, 24, 19, 15, 12, 9, 7, 5, 3.5, 2.5, 1.5][rank - 1] ?? 1;
  if (s === 'f3') return [32, 26, 21, 17, 14, 11, 8, 6, 4, 2.5][rank - 1] ?? 1.5;
  const table = [30, 22, 16, 11, 7, 4, 2.5, 1.5, 0.8, 0.4, 0.3, 0.2];
  const scale = (c.rules.points[0] ?? 25) / 25;
  return (table[rank - 1] ?? 0.2) * scale;
}

/** classement des équipes de la série d'une écurie */
export function seriesTeamStandings(c: Career, s: SeriesId): Record<string, number> {
  return s === 'f1' ? c.standings.teams : c.feeder?.[s].standings.teams ?? {};
}
export function seriesDriverStandings(c: Career, s: SeriesId): Record<string, number> {
  return s === 'f1' ? c.standings.drivers : c.feeder?.[s].standings.drivers ?? {};
}

export function teamRank(c: Career, teamId: string): number {
  const sorted = feederRanking(seriesTeamStandings(c, seriesOfTeam(c, teamId)));
  const i = sorted.indexOf(teamId);
  return i >= 0 ? i + 1 : sorted.length + 1;
}

/** une course de la série du joueur a-t-elle déjà eu lieu cette saison ? */
export function seriesStarted(c: Career): boolean {
  const s = playerSeries(c);
  if (s === 'f1') return c.calendar.some((e) => e.status === 'done');
  return Object.keys(c.feeder?.[s].results ?? {}).length > 0;
}

// ---------------------------------------------------------------- carrière du manager

/** cote de départ selon la série et le parcours */
export function startingCote(s: SeriesId, bg: Career['character']['background']): number {
  const base = s === 'f1' ? 48 : s === 'f2' ? 34 : 24;
  return base + (bg === 'pilote' ? 4 : bg === 'ingenieur' ? 2 : bg === 'juriste' ? 1 : 0);
}

/** renommée d'un poste (F1 : stature de l'écurie et classement ; F2 / F3 : renommée de l'équipe) */
export function teamPrestige(c: Career, teamId: string): number {
  const t = c.teams[teamId];
  if (!t) return 50;
  if (t.series) return t.prestige ?? 50;
  const base = t.tier === 'pillar' ? 84 : t.tier === 'established' ? 68 : 54;
  const ids = teamsOf(c, 'f1').map((x) => x.id);
  const rank = [...ids].sort((a, b) => teamStrength(c, b) - teamStrength(c, a)).indexOf(teamId) + 1 || ids.length;
  return clamp(Math.round(base + (ids.length / 2 - rank) * 1.4), 40, 99);
}

/** cote nécessaire pour être pris au sérieux par l'écurie */
export function coteNeeded(c: Career, teamId: string): number {
  const p = teamPrestige(c, teamId);
  const s = seriesOfTeam(c, teamId);
  if (s === 'f1') return Math.round(p * 0.7 + 14);
  if (s === 'f2') return Math.round(p * 0.45 + 8);
  return Math.round(p * 0.35 + 4);
}

/** salaire de référence du poste (k$ par saison) */
export function baseSalary(c: Career, teamId: string): number {
  const p = teamPrestige(c, teamId);
  const s = seriesOfTeam(c, teamId);
  if (s === 'f1') return Math.round((700 + p * 25) / 10) * 10;
  if (s === 'f2') return Math.round((120 + p * 2.8) / 5) * 5;
  return Math.round((70 + p * 1.6) / 5) * 5;
}

/** primes habituelles (k$) */
export function typicalBonus(c: Career, teamId: string): { win: number; title: number; target: number } {
  const s = seriesOfTeam(c, teamId);
  const sal = baseSalary(c, teamId);
  if (s === 'f1') return { win: Math.round(sal * 0.04 / 5) * 5, title: Math.round(sal * 0.3 / 10) * 10, target: Math.round(sal * 0.12 / 10) * 10 };
  return { win: Math.round(sal * 0.05), title: Math.round(sal * 0.3 / 5) * 5, target: Math.round(sal * 0.1 / 5) * 5 };
}

function coteDelta(c: Career, delta: number) {
  const m = c.manager!;
  m.cote = Math.round(clamp((m.cote ?? 40) + delta, 5, 99) * 10) / 10;
}

// ---------------------------------------------------------------- création

export function initialManagerReputation(c: Career) {
  const r = c.reputation;
  r.fia = 60; r.fans = 55; r.teams = 55; r.drivers = 60;
  const bg = c.character.background;
  if (bg === 'pilote') { r.drivers += 8; r.fans += 3; }
  if (bg === 'commissaire') r.teams += 8;
  if (bg === 'juriste') r.teams += 4;
  if (bg === 'ingenieur') r.drivers += 2;
  r.byDriver = {};
}

/** équipe de direction prise en main (à la création ou après une signature) */
export function setupTeam(c: Career, teamId: string, fraction = 1) {
  const team = c.teams[teamId];
  const m = c.manager!;
  const budget = Math.round(budgetFor(team, c.year) * fraction * 100) / 100;
  m.teamId = teamId;
  m.series = seriesOfTeam(c, teamId);
  m.unemployed = false;
  m.funds = budget;
  m.budget = budget;
  m.costCap = m.series === 'f1' ? costCapFor(c.year) : null;
  m.spent = 0;
  m.parts = { frontWing: 0, rearWing: 0, floor: 0, sidepods: 0, suspension: 0, chassis: 0 };
  m.projects = [];
  m.target = boardTarget(c, teamId);
  m.setup = {};
  m.tyreLaps = {};
  m.review = undefined;
  m.workshop = { sim: 0, coach: 0 };
  m.ceo = CEOS[teamId] ?? (team.series ? principalName(new Rng(hashStr(`owner-${teamId}`))) : `Conseil d'administration ${team.name}`);
  m.renewalAsked = undefined;
  team.principal = `${c.character.first} ${c.character.last}`;
}

export function initManager(c: Career, teamId: string) {
  const team = c.teams[teamId];
  const s = seriesOfTeam(c, teamId);
  c.mode = 'manager';
  c.manager = {
    teamId, funds: 0, budget: 0, costCap: null, spent: 0,
    parts: { frontWing: 0, rearWing: 0, floor: 0, sidepods: 0, suspension: 0, chassis: 0 },
    projects: [], target: 1, setup: {}, tyreLaps: {}, stewards: [], history: [], ceo: '',
    series: s, cote: startingCote(s, c.character.background),
    wallet: c.character.background === 'pilote' ? 260 : 150,
    offers: [], applications: [], headhunter: [], posts: []
  };
  setupTeam(c, teamId);
  const m = c.manager;
  const salary = Math.round(baseSalary(c, teamId) * 0.9 / 5) * 5;
  m.contract = { teamId, from: c.year, until: c.year + 1, salary, bonus: typicalBonus(c, teamId) };
  m.posts!.push({ teamId, name: team.name, series: s, from: c.year, end: 'current' });
  initialManagerReputation(c);
  for (const id of rosterOf(c, teamId)) c.reputation.byDriver[id] = c.reputation.drivers;
  boardMail(c, s === 'f1' ? 'mail.m.welcome.subject' : 'mail.m.welcomeJunior.subject', s === 'f1' ? 'mail.m.welcome.body' : 'mail.m.welcomeJunior.body', {
    name: `${c.character.first} ${c.character.last}`, team: team.name, year: c.year, target: m.target, budget: fmtM(m.budget)
  });
  boardMail(c, 'mail.m.objectives.subject', s === 'f1' ? 'mail.m.objectives.body' : 'mail.m.objectivesJunior.body', { target: m.target, cap: m.costCap ?? 0, budget: fmtM(m.budget), salary, until: m.contract.until });
}

export function boardMail(c: Career, subjectKey: string, bodyKey: string, params: Record<string, string | number> = {}) {
  const m = c.manager!;
  addMail(c, { from: m.ceo, fromRole: 'role.board', teamId: m.teamId, kind: 'team', subjectKey, bodyKey, params });
}
function engineerMail(c: Career, subjectKey: string, bodyKey: string, params: Record<string, string | number> = {}) {
  const m = c.manager!;
  const role = playerSeries(c) === 'f1' ? 'role.techDirector' : 'role.chiefEngineer';
  addMail(c, { from: `${playerSeries(c) === 'f1' ? "Bureau d'études" : 'Atelier'} ${c.teams[m.teamId]?.name ?? ''}`, fromRole: role, teamId: m.teamId, kind: 'internal', subjectKey, bodyKey, params });
}

const CEOS: Record<string, string> = {
  ferrari: 'John Elkann', mercedes: 'Ola Källenius', red_bull: 'Oliver Mintzlaff', mclaren: 'Zak Brown',
  aston_martin: 'Lawrence Stroll', alpine: 'Luca de Meo', williams: 'James Vowles', haas: 'Gene Haas',
  audi: 'Gernot Döllner', sauber: 'Finn Rausing', rb: 'Peter Bayer', cadillac: 'Dan Towriss'
};

// ---------------------------------------------------------------- développement

/** besoin d'appui du circuit (0 = Monza, 1 = Monaco) */
export function circuitDownforce(circuitId: string): number {
  const fixed: Record<string, number> = { monaco: 1, hungaroring: 0.85, marina_bay: 0.9, monza: 0, spa: 0.25, baku: 0.35, jeddah: 0.3, vegas: 0.15, villeneuve: 0.2, red_bull_ring: 0.3 };
  if (circuitId in fixed) return fixed[circuitId];
  const t = buildTrack(circuitId);
  return clamp((t.corners.length / (t.lengthM / 1000) - 1.7) / 3.2, 0, 1);
}

/** importance de chaque pièce sur un circuit */
export function partWeights(downforce: number): Record<CarPart, number> {
  return {
    frontWing: 0.7 + 0.5 * downforce,
    rearWing: 0.95 - 0.35 * downforce,
    floor: 1,
    sidepods: 0.9 - 0.2 * downforce,
    suspension: 0.6 + 0.6 * downforce,
    chassis: 0.85
  };
}

/** bonus de note dû au développement, sur un circuit donné (F2 / F3 : mise au point, partout pareil) */
export function devBonus(c: Career, circuitId?: string): number {
  const m = c.manager;
  if (!m || m.unemployed) return 0;
  if (playerSeries(c) !== 'f1') return m.parts.chassis * 0.3;
  const w = partWeights(circuitId ? circuitDownforce(circuitId) : 0.5);
  return PARTS.reduce((s, p) => s + m.parts[p] * w[p], 0) / 6;
}

const COST = { 1: 2.5, 2: 5, 3: 9 } as const;
const ROUNDS = { 1: 2, 2: 3, 3: 4 } as const;
const GAIN = { 1: 2.5, 2: 4.5, 3: 7.5 } as const;
/** atelier F2 / F3 : coûts (M$) et gains plus modestes */
const W_COST: Record<'f2' | 'f3', Record<1 | 2 | 3, number>> = { f2: { 1: 0.12, 2: 0.25, 3: 0.45 }, f3: { 1: 0.06, 2: 0.13, 3: 0.24 } };
const W_GAIN = { 1: 0.8, 2: 1.4, 3: 2.2 } as const;

export function projectQuote(c: Career, part: CarPart | WorkshopProgram, intensity: 1 | 2 | 3) {
  const team = myTeam(c)!;
  const m = c.manager!;
  const tech = 0.8 + team.tech / 250;
  const bgBonus = c.character.background === 'ingenieur' ? 1.08 : 1;
  const s = playerSeries(c);
  if (s !== 'f1') {
    const lvl = part === 'engineering' ? m.parts.chassis / 2 : part === 'simulator' ? m.workshop?.sim ?? 0 : m.workshop?.coach ?? 0;
    const diminishing = 1 / (1 + Math.max(0, lvl) / 3);
    const expected = Math.round(W_GAIN[intensity] * tech * diminishing * bgBonus * 10) / 10;
    return { cost: W_COST[s][intensity], rounds: ROUNDS[intensity], expected, rating: part === 'engineering' ? Math.round(expected * 0.3 * 100) / 100 : 0 };
  }
  const p = part as CarPart;
  const diminishing = 1 / (1 + Math.max(0, m.parts[p]) / 12);
  const expected = Math.round(GAIN[intensity] * tech * diminishing * bgBonus * 10) / 10;
  return { cost: COST[intensity], rounds: ROUNDS[intensity], expected, rating: Math.round((expected * partWeights(0.5)[p]) / 6 * 100) / 100 };
}

/** manches restantes pour la série du joueur (après la manche en cours) */
function roundsLeft(c: Career): number {
  return seriesRounds(c).filter((i) => i >= c.round).length;
}

export function canStartProject(c: Career, part: CarPart | WorkshopProgram, intensity: 1 | 2 | 3): string | null {
  const m = c.manager!;
  if (m.unemployed) return 'dev.err.noTeam';
  const q = projectQuote(c, part, intensity);
  if (m.projects.filter((p) => p.status === 'running').length >= MAX_PROJECTS) return 'dev.err.slots';
  if (m.projects.some((p) => p.status === 'running' && p.part === part)) return 'dev.err.busy';
  if (m.funds < q.cost) return 'dev.err.funds';
  if (c.round + q.rounds >= c.calendar.length + 1 || (playerSeries(c) !== 'f1' && part === 'engineering' && roundsLeft(c) < 2)) return 'dev.err.late';
  return null;
}

export function startProject(c: Career, part: CarPart | WorkshopProgram, intensity: 1 | 2 | 3): DevProject | null {
  if (canStartProject(c, part, intensity)) return null;
  const m = c.manager!;
  const q = projectQuote(c, part, intensity);
  spend(c, q.cost);
  const p: DevProject = { id: uid('dev'), part, intensity, cost: q.cost, year: c.year, startRound: c.round, doneRound: c.round + q.rounds, expected: q.expected, status: 'running' };
  m.projects.unshift(p);
  if (m.projects.length > 40) m.projects.length = 40;
  return p;
}

/** après chaque course : les pièces (ou les programmes de l'atelier) arrivent */
export function advanceProjects(c: Career) {
  const m = c.manager!;
  if (m.unemployed) return;
  const rng = new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-dev`)) >>> 0);
  for (const p of m.projects) {
    if (p.status !== 'running' || p.doneRound > c.round) continue;
    // la soufflerie (ou le simulateur) ne dit pas toujours vrai : le gain réel varie, parfois beaucoup
    const flop = rng.chance(0.1);
    const result = Math.round(p.expected * (flop ? rng.range(0, 0.35) : rng.gauss(1, 0.25)) * 10) / 10;
    p.result = Math.max(0, result);
    p.status = 'done';
    const label = PROGRAMS.includes(p.part as WorkshopProgram) ? `prog.${p.part}` : `part.${p.part}`;
    if (p.part === 'engineering') m.parts.chassis = Math.round((m.parts.chassis + p.result) * 10) / 10;
    else if (p.part === 'simulator') { m.workshop ??= { sim: 0, coach: 0 }; m.workshop.sim = Math.round((m.workshop.sim + p.result / 1.4) * 10) / 10; }
    else if (p.part === 'coaching') {
      m.workshop ??= { sim: 0, coach: 0 };
      m.workshop.coach = Math.round((m.workshop.coach + p.result / 1.4) * 10) / 10;
      // les pilotes progressent tout de suite un peu (et davantage en fin de saison)
      for (const id of rosterOf(c, m.teamId)) { const d = c.drivers[id]; if (d) d.skill = Math.round(clamp(d.skill + p.result * 0.35, 40, Math.max(d.skill, d.potential)) * 10) / 10; }
    } else m.parts[p.part as CarPart] = Math.round((m.parts[p.part as CarPart] + p.result) * 10) / 10;
    engineerMail(c, flop ? 'mail.m.devFlop.subject' : 'mail.m.devDone.subject', flop ? 'mail.m.devFlop.body' : 'mail.m.devDone.body', { part: label, gain: p.result, expected: p.expected });
    applyRep(c, 'drivers', flop ? -0.5 : 0.8, flop ? 'cause.m.devFlop' : 'cause.m.upgrade', { part: label });
  }
}

// ---------------------------------------------------------------- réglages

/** réglage idéal (caché) : dépend du circuit, de la voiture et du pilote */
export function setupOptimum(c: Career, driverId: string, circuitId: string): number[] {
  const df = circuitDownforce(circuitId);
  return SETUP_KEYS.map((k, i) => {
    const h = (hashStr(`${c.year}-${circuitId}-${c.manager?.teamId ?? c.pilot?.teamId}-${driverId}-${k}`) % 1000) / 1000;
    // les ailerons suivent le besoin d'appui du circuit
    const base = i < 2 ? 0.25 + df * 0.5 : 0.5;
    return clamp(base + (h - 0.5) * 0.5, 0.08, 0.92);
  });
}

/** réglages du joueur : ceux de son écurie (Manager) ou de sa voiture (Pilote) */
function setupStore(c: Career): Record<string, SetupState> {
  return c.manager ? c.manager.setup : c.pilot!.setup;
}

export function ensureSetup(c: Career, driverId: string, roundIdx: number): SetupState {
  const store = setupStore(c);
  const st = store[driverId];
  if (st && st.round === roundIdx) return st;
  const fresh: SetupState = { round: roundIdx, values: SETUP_KEYS.map(() => 0.5), zones: SETUP_KEYS.map(() => ({ c: 0.5, w: 0.5 })), laps: 0, locked: false };
  store[driverId] = fresh;
  return fresh;
}

/** confiance réelle (0-1) : distance au réglage idéal */
export function setupConfidence(values: number[], opt: number[]): number {
  const d = values.reduce((s, v, i) => s + Math.abs(v - opt[i]), 0) / values.length;
  return clamp(1 - d * 2.2, 0, 1);
}

/** confiance estimée par l'équipe, d'après le retour du pilote (zones probables) */
export function estimatedConfidence(st: SetupState): number {
  const d = st.values.reduce((s, v, i) => s + Math.max(0, Math.abs(v - st.zones[i].c) - st.zones[i].w * 0.5), 0) / st.values.length;
  const unknown = st.zones.reduce((s, z) => s + z.w, 0) / st.zones.length;
  return clamp(1 - d * 2.2 - unknown * 0.35, 0, 1);
}

/** retour du pilote après une sortie : la zone idéale se resserre (plus vite avec un bon simulateur) */
export function setupFeedback(c: Career, driverId: string, circuitId: string, roundIdx: number, laps: number) {
  const st = ensureSetup(c, driverId, roundIdx);
  if (st.locked || laps <= 0) return st;
  const opt = setupOptimum(c, driverId, circuitId);
  st.laps += laps;
  const skill = c.drivers[driverId]?.skill ?? 75;
  const rng = new Rng((c.rng ^ hashStr(`${driverId}-${roundIdx}-${st.laps}`)) >>> 0);
  const sim = 1 + (c.manager?.workshop?.sim ?? 0) * 0.12;
  // mode Pilote : la qualité du retour technique dépend du pilote lui-même
  const pilot = c.pilot && c.pilot.driverId === driverId ? c.pilot : undefined;
  const quality = pilot
    ? (0.62 + pilot.attrs.feedback / 210) * (pilot.testing === 'sim' ? 1.12 : 1)
    : (c.character.background === 'ingenieur' ? 1.15 : 1) * (0.7 + skill / 250) * sim;
  const w = clamp(0.5 / Math.sqrt(1 + (st.laps * quality) / 3), 0.05, 0.5);
  st.zones = opt.map((o) => ({ c: clamp(o + rng.gauss(0, w * 0.3), 0.02, 0.98), w }));
  return st;
}

/** séance simulée : l'équipe règle la voiture elle-même (moins bien qu'un joueur appliqué) */
export function autoSetup(c: Career, driverId: string, circuitId: string, roundIdx: number, laps: number) {
  const st = setupFeedback(c, driverId, circuitId, roundIdx, laps);
  if (st.locked) return;
  st.values = st.zones.map((z, i) => clamp(st.values[i] + (z.c - st.values[i]) * 0.55, 0, 1));
}

/** secondes ajoutées au tour de chaque pilote de l'écurie (réglages + moral) */
export function perfOffset(c: Career, driverId: string, roundIdx: number): number {
  const m = c.manager;
  if (!m) return 0;
  const ev = c.calendar[roundIdx];
  const st = m.setup[driverId];
  const conf = st && st.round === roundIdx ? setupConfidence(st.values, setupOptimum(c, driverId, ev.circuitId)) : 0.45;
  const morale = c.reputation.byDriver[driverId] ?? c.reputation.drivers;
  // F2 / F3 : voitures identiques, pelotons serrés : les mêmes écarts de réglage pèsent moins lourd
  const scale = playerSeries(c) === 'f1' ? 1 : 0.4;
  return Math.round(((0.72 - conf) * 0.8 + (55 - morale) * 0.004) * scale * 1000) / 1000;
}

export function lockSetups(c: Career, roundIdx: number) {
  const m = c.manager!;
  for (const id of rosterOf(c, m.teamId)) ensureSetup(c, id, roundIdx).locked = true;
}

// ---------------------------------------------------------------- après la course

/** primes des sponsors et dégâts, à l'échelle de la série (M$) */
function seriesMoneyScale(c: Career): number {
  const s = playerSeries(c);
  return s === 'f1' ? 1 : s === 'f2' ? 0.06 : 0.03;
}

/** bilan d'une manche pour l'écurie : argent, conseil, fans, moral des pilotes, cote du manager */
export function managerAfterRace(c: Career, roundIdx: number, rows: SessionResultRow[], damage: number) {
  const m = c.manager!;
  const s = playerSeries(c);
  const k = seriesMoneyScale(c);
  // F2 / F3 : la manche compte la course sprint et la course principale (+ la pole)
  let mine = rows.filter((r) => r.teamId === m.teamId);
  let pts = mine.reduce((a, r) => a + r.points, 0);
  if (s !== 'f1') {
    const res = c.feeder?.[s].results[String(roundIdx)];
    const sprint = (res?.sprint ?? []).filter((r) => r.teamId === m.teamId);
    pts += sprint.reduce((a, r) => a + r.points, 0) + (res?.pole && rosterOf(c, m.teamId).includes(res.pole) ? 2 : 0);
    mine = [...mine, ...sprint.filter((r) => r.pos === 1 && r.status === 'ok')];
  }
  // argent : fonctionnement, casse, primes des sponsors
  spend(c, operationsPerRace(c) + damage * k);
  let bonus = 0;
  for (const r of mine) {
    if (r.status !== 'ok') continue;
    if (r.pos === 1) bonus += 1.5;
    else if (r.pos <= 3) bonus += 0.8;
    else if (r.points > 0) bonus += 0.2;
  }
  m.funds = Math.round((m.funds + bonus * k) * 100) / 100;

  // conseil d'administration : points marqués par rapport à l'objectif, puis place au championnat
  const par = parPoints(c, m.target);
  const d1 = clamp(((pts - par) / Math.max(3, par * 0.8)) * 1.6, -2.2, 2);
  applyRep(c, 'fia', d1, d1 >= 0 ? 'cause.m.goodRace' : 'cause.m.badRace', { pts });
  const done = seriesRounds(c).filter((i) => i <= roundIdx).length;
  if (done >= 3) {
    const rank = teamRank(c, m.teamId);
    const diff = m.target - rank;
    if (diff !== 0) applyRep(c, 'fia', clamp(diff * 0.7, -1.6, 1.2), diff > 0 ? 'cause.m.aheadTarget' : 'cause.m.behindTarget', { pos: rank, target: m.target });
  }
  if (m.funds < 0) applyRep(c, 'fia', -1.5, 'cause.m.inDebt', { v: fmtM(-m.funds) });
  if (m.costCap && m.spent > m.costCap) applyRep(c, 'teams', -1, 'cause.m.overCap', { v: Math.round(m.spent - m.costCap) });

  // fans
  const best = mine.filter((r) => r.status === 'ok').sort((a, b) => a.pos - b.pos)[0];
  const wins = mine.filter((r) => r.status === 'ok' && r.pos === 1).length;
  if (best?.pos === 1) applyRep(c, 'fans', 2, 'cause.m.win');
  else if (best && best.pos <= 3) applyRep(c, 'fans', 1, 'cause.m.podium');
  if (mine.some((r) => r.status === 'dnf')) applyRep(c, 'fans', -0.4, 'cause.m.dnf');

  // moral : le meilleur de l'équipe est content, le dernier un peu moins
  const feature = rows.filter((r) => r.teamId === m.teamId).sort((x, y) => x.pos - y.pos);
  if (feature.length >= 2) {
    const [a] = feature;
    const b = feature[feature.length - 1];
    moraleDelta(c, a.driverId, a.points > 0 ? 1 : 0.5, 'cause.m.beatMate');
    moraleDelta(c, b.driverId, -0.4, 'cause.m.lostMate');
  }

  // carrière : la cote suit les résultats, le salaire tombe, les primes de victoire aussi
  coteDelta(c, d1 * 0.25 + wins * (s === 'f1' ? 0.6 : s === 'f2' ? 0.4 : 0.3));
  const ct = m.contract;
  if (ct && ct.teamId === m.teamId && wins && ct.bonus.win) {
    m.wallet = Math.round((m.wallet ?? 0) + ct.bonus.win * wins);
  }
}

/** salaire versé à chaque manche du calendrier (sans poste : rien) */
export function paySalary(c: Career) {
  const m = c.manager;
  if (!m || m.unemployed || !m.contract) return;
  m.wallet = Math.round((m.wallet ?? 0) + m.contract.salary / Math.max(1, c.calendar.length));
}

export function moraleDelta(c: Career, driverId: string, delta: number, key: string, params: Record<string, string | number> = {}) {
  applyRep(c, 'drivers', delta * 0.5, key, { a: driverName(c, driverId), ...params }, { driver: driverId });
}

const driverName = (c: Career, id: string) => {
  const d = c.drivers[id];
  return d ? `${d.first.charAt(0)}. ${d.last}` : id;
};

/** dégâts de la course (M$ à l'échelle F1) : abandons sur accident et accrochages */
export function damageCost(c: Career, incidents: { type: string; a: string; b?: string; severity: number; victim?: string }[]): number {
  const m = c.manager!;
  const mine = new Set(rosterOf(c, m.teamId));
  let cost = 0;
  for (const i of incidents) {
    if (i.type === 'crash' && mine.has(i.a)) cost += i.severity >= 3 ? 2.6 : 1.1;
    if (i.type === 'collision' && i.severity >= 2 && i.victim && mine.has(i.victim)) cost += i.severity >= 3 ? 1.8 : 0.7;
  }
  return Math.round(cost * 10) / 10;
}

// ---------------------------------------------------------------- saisons réelles : noms d'écuries

/** lignée des écuries (rachats, changements de nom) */
const SUCCESSOR: Record<string, string[]> = {
  bar: ['honda'], honda: ['brawn'], brawn: ['mercedes'], benetton: ['renault'], renault: ['lotus_f1', 'alpine'], lotus_f1: ['renault'],
  jordan: ['mf1', 'spyker_mf1'], mf1: ['spyker_mf1', 'spyker'], spyker_mf1: ['spyker'], spyker: ['force_india'], force_india: ['racing_point'],
  racing_point: ['aston_martin'], sauber: ['bmw_sauber', 'alfa', 'audi'], bmw_sauber: ['sauber'], alfa: ['sauber'], jaguar: ['red_bull'],
  minardi: ['toro_rosso'], toro_rosso: ['alphatauri'], alphatauri: ['rb'], lotus_racing: ['caterham'], virgin: ['marussia'], marussia: ['manor']
};

/** écurie de F1 qui reprend la structure (sinon une nouvelle venue, sinon la plus modeste) */
export function successorTeam(c: Career, prevId: string): string {
  const ids = teamsOf(c, 'f1').map((t) => t.id);
  const direct = (SUCCESSOR[prevId] ?? []).find((id) => ids.includes(id));
  if (direct) return direct;
  const avg = (id: string) => { const s = c.realData?.perf[id]; return s?.length ? s.reduce((a, b) => a + b, 0) / s.length : c.teams[id].rating; };
  // pas de repreneur : le conseil te confie l'écurie la plus modeste du plateau
  return [...ids].sort((a, b) => avg(a) - avg(b))[0];
}

// ---------------------------------------------------------------- fin de saison

/** primes de classement (M$) */
export function prizeMoney(pos: number, s: SeriesId = 'f1'): number {
  if (s === 'f2') return [1.2, 1.0, 0.85, 0.7, 0.6, 0.5, 0.42, 0.36, 0.3, 0.25, 0.2][pos - 1] ?? 0.2;
  if (s === 'f3') return [0.6, 0.5, 0.42, 0.36, 0.3, 0.25, 0.2, 0.17, 0.14, 0.12][pos - 1] ?? 0.1;
  return [130, 115, 100, 90, 80, 70, 62, 55, 48, 42, 38, 34][pos - 1] ?? 30;
}

/** bilan du conseil, nouvelle saison : budget, objectif, développement conservé */
export function managerSeasonEnd(c: Career): { pos: number; target: number; prize: number; delta: number } {
  const m = c.manager!;
  const s = playerSeries(c);
  if (m.unemployed) return { pos: 0, target: 0, prize: 0, delta: 0 };
  const pos = teamRank(c, m.teamId);
  const prize = prizeMoney(pos, s);
  const points = seriesTeamStandings(c, s)[m.teamId] ?? 0;
  const delta = m.target - pos;
  m.history.push({ year: c.year, pos, target: m.target, points, prize });
  applyRep(c, 'fia', clamp(delta * 3, -9, 6), delta >= 0 ? 'cause.m.seasonGood' : 'cause.m.seasonBad', { pos, target: m.target });
  if (m.costCap && m.spent > m.costCap * 1.05) {
    applyRep(c, 'teams', -5, 'cause.m.capBreach', { v: Math.round(m.spent - m.costCap) });
    applyRep(c, 'fia', -3, 'cause.m.capBreach', { v: Math.round(m.spent - m.costCap) });
  }
  const team = myTeam(c);
  if (team) team.finances = clamp(team.finances + delta * 3 + (s === 'f1' ? (prize - 70) / 12 : 0), 15, 98);
  // cote : objectif tenu ou manqué, titres
  const w = s === 'f1' ? 1 : s === 'f2' ? 0.8 : 0.7;
  // une saison de plus dans le paddock : l'expérience compte aussi
  coteDelta(c, clamp(delta * 2.2, -7, 7) * w + 1.5);
  const champTeam = feederRanking(seriesTeamStandings(c, s))[0];
  const champDriver = feederRanking(seriesDriverStandings(c, s))[0];
  const mine = rosterOf(c, m.teamId);
  const ct = m.contract;
  if (champTeam === m.teamId) {
    coteDelta(c, s === 'f1' ? 8 : 5);
    if (ct?.bonus.title) m.wallet = Math.round((m.wallet ?? 0) + ct.bonus.title);
  }
  if (champDriver && mine.includes(champDriver)) coteDelta(c, s === 'f1' ? 4 : 3);
  if (ct && delta >= 0 && ct.bonus.target) m.wallet = Math.round((m.wallet ?? 0) + ct.bonus.target);
  const post = m.posts?.find((p) => p.end === 'current' && p.teamId === m.teamId);
  if (post) post.best = Math.min(post.best ?? 99, pos);
  return { pos, target: m.target, prize, delta };
}

/** à appeler une fois la nouvelle saison chargée */
export function managerNewSeason(c: Career) {
  const m = c.manager!;
  const team = myTeam(c);
  if (m.unemployed || !team || !team.active) return;
  const s = playerSeries(c);
  const carry = s !== 'f1' ? 0.6 : REG_RESET.has(c.year) ? 0.1 : 0.5;
  for (const p of PARTS) m.parts[p] = Math.round(m.parts[p] * carry * 10) / 10;
  m.projects = m.projects.filter((p) => p.status === 'done').slice(0, 12);
  const leftover = Math.max(0, m.funds) * 0.25;
  m.budget = budgetFor(team, c.year);
  m.costCap = s === 'f1' ? costCapFor(c.year) : null;
  m.funds = Math.round((m.budget + leftover) * 100) / 100;
  m.spent = 0;
  m.target = boardTarget(c, m.teamId);
  m.setup = {};
  m.tyreLaps = {};
  m.renewalAsked = undefined;
  team.principal = `${c.character.first} ${c.character.last}`;
  const body = s !== 'f1' ? 'mail.m.newSeasonJunior.body' : REG_RESET.has(c.year) ? 'mail.m.newSeasonReset.body' : 'mail.m.newSeason.body';
  boardMail(c, 'mail.m.newSeason.subject', body, { year: c.year, target: m.target, budget: fmtM(m.budget) });
}
