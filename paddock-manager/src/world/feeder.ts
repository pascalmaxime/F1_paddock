// F2 et F3 : les deux échelons de formation qui courent en lever de rideau de la F1.
// Pas de données réelles : les saisons sont fictives (écuries réelles selon l'époque, pilotes générés).
// Le directeur choisit les Grands Prix qui accueillent chaque série (nombre de manches limité)
// et dirige leurs séances ; le manager peut diriger une écurie de F2 ou de F3.
import type { Career, Circuit, Driver, FeederId, FeederSeries, FeederState, RuleSet, SeriesId, SessionResultRow, Team, Temperament } from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp } from '../lib/util';
import { GEN_NAT } from './meta';
import { feederLimits, defaultFeederCount, optimizeSupport } from './support';

export const FEEDERS: FeederId[] = ['f2', 'f3'];
/** plateau : 11 écuries × 2 pilotes en F2, 10 écuries × 3 pilotes en F3 */
export const FEEDER_SIZE: Record<FeederId, { teams: number; seats: number }> = { f2: { teams: 11, seats: 2 }, f3: { teams: 10, seats: 3 } };
/** une F2 tourne ≈ 8 % moins vite qu'une F1, une F3 ≈ 15 % */
export const SERIES_PACE: Record<SeriesId, number> = { f1: 1, f2: 1.095, f3: 1.165 };
/** voitures identiques = pelotons serrés et beaucoup de bagarres : on tempère le taux d'incidents de base */
export const SERIES_INCIDENTS: Record<SeriesId, number> = { f1: 1, f2: 0.45, f3: 0.42 };
/** poids des décisions du directeur dans les séries de formation (moins exposées que la F1) */
export const SERIES_REP: Record<SeriesId, number> = { f1: 1, f2: 0.4, f3: 0.3 };

/** nom de la série à l'époque (F3000 → GP2 → F2 ; F3 Euro Series → GP3 → F3) */
export function seriesName(s: SeriesId, year: number): string {
  if (s === 'f1') return 'F1';
  if (s === 'f2') return year < 2005 ? 'F3000' : year < 2017 ? 'GP2' : 'F2';
  return year < 2010 ? 'F3 Euro' : year < 2019 ? 'GP3' : 'F3';
}
export const SERIES_COLOR: Record<SeriesId, string> = { f1: '#FF5A4F', f2: '#4C9AFF', f3: '#B197FC' };

// ------------------------------------------------------------------ écuries

interface FeederTeamDef { key: string; name: string; nat: string; color: string; prestige: number; f2?: [number, number]; f3?: [number, number] }

/** écuries réelles et leurs années de présence (approximatives) dans chaque échelon */
const TEAMS: FeederTeamDef[] = [
  { key: 'prema', name: 'Prema Racing', nat: 'Italian', color: '#E4202B', prestige: 92, f2: [2016, 9999], f3: [2000, 9999] },
  { key: 'art', name: 'ART Grand Prix', nat: 'French', color: '#C9D1D9', prestige: 90, f2: [2005, 9999], f3: [2005, 9999] },
  { key: 'dams', name: 'DAMS', nat: 'French', color: '#2F6BFF', prestige: 80, f2: [2000, 9999], f3: [2023, 2025] },
  { key: 'campos', name: 'Campos Racing', nat: 'Spanish', color: '#FFB000', prestige: 72, f2: [2005, 9999], f3: [2010, 9999] },
  { key: 'arden', name: 'Arden', nat: 'British', color: '#E35205', prestige: 74, f2: [2000, 2018], f3: [2010, 2018] },
  { key: 'trident', name: 'Trident', nat: 'Italian', color: '#5B8DEF', prestige: 70, f2: [2006, 9999], f3: [2010, 9999] },
  { key: 'racing_eng', name: 'Racing Engineering', nat: 'Spanish', color: '#B4233F', prestige: 72, f2: [2005, 2017] },
  { key: 'isport', name: 'iSport International', nat: 'British', color: '#14B8A6', prestige: 68, f2: [2005, 2011] },
  { key: 'super_nova', name: 'Super Nova Racing', nat: 'British', color: '#8B5CF6', prestige: 76, f2: [2000, 2008] },
  { key: 'coloni', name: 'Coloni', nat: 'Italian', color: '#FACC15', prestige: 56, f2: [2000, 2009] },
  { key: 'durango', name: 'Durango', nat: 'Italian', color: '#22A55B', prestige: 52, f2: [2000, 2009] },
  { key: 'nordic', name: 'Nordic Racing', nat: 'British', color: '#38BDF8', prestige: 62, f2: [2000, 2003] },
  { key: 'petrobras', name: 'Petrobras Junior Team', nat: 'Brazilian', color: '#16A34A', prestige: 60, f2: [2000, 2004] },
  { key: 'astromega', name: 'Astromega', nat: 'Belgian', color: '#F59E0B', prestige: 50, f2: [2000, 2004] },
  { key: 'bcn', name: 'BCN Competición', nat: 'Spanish', color: '#DC2626', prestige: 50, f2: [2002, 2008] },
  { key: 'carlin', name: 'Carlin', nat: 'British', color: '#3B82F6', prestige: 80, f2: [2011, 2023], f3: [2000, 2021] },
  { key: 'rapax', name: 'Rapax', nat: 'Italian', color: '#F472B6', prestige: 60, f2: [2010, 2014] },
  { key: 'caterham_r', name: 'Caterham Racing', nat: 'Malaysian', color: '#15803D', prestige: 58, f2: [2011, 2014] },
  { key: 'lazarus', name: 'Lazarus', nat: 'Italian', color: '#A3A3A3', prestige: 48, f2: [2013, 2015] },
  { key: 'hilmer', name: 'Hilmer Motorsport', nat: 'German', color: '#E11D48', prestige: 50, f2: [2013, 2015] },
  { key: 'russian_time', name: 'Russian Time', nat: 'Russian', color: '#EF4444', prestige: 64, f2: [2013, 2018] },
  { key: 'mp', name: 'MP Motorsport', nat: 'Dutch', color: '#FF7A1A', prestige: 74, f2: [2015, 9999], f3: [2019, 9999] },
  { key: 'charouz', name: 'Charouz Racing System', nat: 'Czech', color: '#60A5FA', prestige: 52, f2: [2018, 2022], f3: [2019, 2022] },
  { key: 'virtuosi', name: 'Virtuosi Racing', nat: 'British', color: '#9F1239', prestige: 64, f2: [2019, 2023] },
  { key: 'hwa', name: 'HWA Racelab', nat: 'German', color: '#94A3B8', prestige: 58, f2: [2020, 2021], f3: [2019, 2020] },
  { key: 'hitech', name: 'Hitech', nat: 'British', color: '#E5E7EB', prestige: 78, f2: [2022, 9999], f3: [2003, 9999] },
  { key: 'var', name: 'Van Amersfoort Racing', nat: 'Dutch', color: '#FB923C', prestige: 64, f2: [2022, 9999], f3: [2000, 9999] },
  { key: 'phm', name: 'PHM Racing', nat: 'German', color: '#0EA5A4', prestige: 46, f2: [2023, 2024], f3: [2023, 2024] },
  { key: 'rodin', name: 'Rodin Motorsport', nat: 'New Zealander', color: '#C4A35A', prestige: 66, f2: [2024, 9999], f3: [2023, 9999] },
  { key: 'invicta', name: 'Invicta Racing', nat: 'British', color: '#EAB308', prestige: 72, f2: [2024, 9999] },
  { key: 'aix', name: 'AIX Racing', nat: 'German', color: '#06B6D4', prestige: 50, f2: [2025, 9999], f3: [2025, 9999] },
  { key: 'jenzer', name: 'Jenzer Motorsport', nat: 'Swiss', color: '#F43F5E', prestige: 54, f3: [2010, 9999] },
  { key: 'asm', name: 'ASM', nat: 'French', color: '#A5B4FC', prestige: 72, f3: [2000, 2004] },
  { key: 'mucke', name: 'Mücke Motorsport', nat: 'German', color: '#1D4ED8', prestige: 62, f3: [2000, 2012] },
  { key: 'signature', name: 'Signature', nat: 'French', color: '#7C3AED', prestige: 64, f3: [2000, 2012] },
  { key: 'manor', name: 'Manor Motorsport', nat: 'British', color: '#F87171', prestige: 66, f3: [2000, 2014] },
  { key: 'fortec', name: 'Fortec Motorsport', nat: 'British', color: '#2563EB', prestige: 55, f3: [2000, 2012] },
  { key: 'motopark', name: 'Motopark', nat: 'German', color: '#9CA3AF', prestige: 56, f3: [2008, 2018] },
  { key: 'status', name: 'Status Grand Prix', nat: 'Irish', color: '#2DD4BF', prestige: 52, f3: [2010, 2015] },
  { key: 'koiranen', name: 'Koiranen GP', nat: 'Finnish', color: '#0EA5E9', prestige: 52, f3: [2013, 2016] }
];

/** équipes fictives pour compléter un plateau trop court */
const FILLERS: FeederTeamDef[] = [
  { key: 'velox', name: 'Velox Racing', nat: 'Italian', color: '#FDE047', prestige: 44 },
  { key: 'kestrel', name: 'Kestrel GP', nat: 'British', color: '#4ADE80', prestige: 46 },
  { key: 'lumen', name: 'Lumen Motorsport', nat: 'French', color: '#C084FC', prestige: 42 },
  { key: 'tormenta', name: 'Tormenta Racing', nat: 'Spanish', color: '#FB7185', prestige: 40 },
  { key: 'northbridge', name: 'Northbridge Racing', nat: 'British', color: '#67E8F9', prestige: 45 },
  { key: 'sierra', name: 'Sierra Corse', nat: 'Italian', color: '#FCA5A5', prestige: 41 },
  { key: 'ravenstone', name: 'Ravenstone GP', nat: 'German', color: '#A8A29E', prestige: 43 },
  { key: 'aurora', name: 'Aurora Junior Team', nat: 'Swedish', color: '#86EFAC', prestige: 40 }
];

const PRINCIPAL_FIRST = ['Bruno', 'Giulia', 'Frédéric', 'Henrik', 'Marta', 'Oscar', 'Rafaela', 'Stefan', 'Teresa', 'Ugo', 'Vincent', 'Wendy', 'Yannick', 'Agnès', 'Carlo', 'Dorothea', 'Emile', 'Fiona', 'Gonzalo', 'Ingrid', 'Joris', 'Kaito', 'Lena', 'Manuel'];
const PRINCIPAL_LAST = ['Castellani', 'Verbeek', 'Lacombe', 'Oyelaran', 'Brandauer', 'Quintero', 'Sjöberg', 'Maddox', 'Renaudin', 'Pellegrini', 'Haverkamp', 'Doyle', 'Ferrand', 'Nakamura', 'Ostrowski', 'Valdés', 'Kerr', 'Moretti', 'Jansen', 'Ribeiro', 'Lindgren', 'Abbott', 'Duval', 'Szabo'];

export function principalName(rng: Rng): string {
  return `${rng.pick(PRINCIPAL_FIRST)} ${rng.pick(PRINCIPAL_LAST)}`;
}

const inYear = (r: [number, number] | undefined, y: number) => Boolean(r && y >= r[0] && y <= r[1]);

/** écuries engagées une année donnée dans une série (complétées par des équipes fictives) */
export function feederTeamDefs(s: FeederId, year: number): FeederTeamDef[] {
  const n = FEEDER_SIZE[s].teams;
  const list = TEAMS.filter((d) => inYear(d[s], year)).sort((a, b) => b.prestige - a.prestige).slice(0, n);
  for (const f of FILLERS) {
    if (list.length >= n) break;
    list.push(f);
  }
  return list;
}

export const feederTeamId = (s: FeederId, key: string) => `${s}_${key}`;

function makeTeam(s: FeederId, d: FeederTeamDef, rng: Rng): Team {
  const id = feederTeamId(s, d.key);
  return {
    id, name: d.name, color: d.color, nationality: d.nat,
    tier: d.prestige >= 75 ? 'established' : 'fragile',
    principal: principalName(rng),
    finances: clamp(Math.round(d.prestige * 0.8 + rng.gauss(0, 5)), 20, 95),
    tech: clamp(Math.round(d.prestige * 0.85 + rng.gauss(0, 5)), 25, 95),
    // voitures identiques : seule l'exploitation fait la différence (≈ 3 points d'écart)
    rating: Math.round((82 + (d.prestige - 60) * 0.06 + rng.gauss(0, 0.6)) * 10) / 10,
    active: true, generated: true, series: s, prestige: d.prestige
  };
}

// ------------------------------------------------------------------ pilotes

const JR_FIRST = ['Lucas', 'Noah', 'Léo', 'Hugo', 'Matteo', 'Oliver', 'Jack', 'Kai', 'Tom', 'Elias', 'Rafael', 'Diego', 'Yuki', 'Ren', 'Liam', 'Arvid', 'Victor', 'Enzo', 'Sami', 'Adrien', 'Marco', 'Felix', 'Theo', 'Nico', 'Jonas', 'Dino', 'Aiden', 'Mika', 'Pierre', 'Isack', 'Gabriel', 'Luca', 'Sebastián', 'Kimi', 'Oscar', 'Paul', 'Andrea', 'Nathan', 'Zane', 'Tiago', 'Emil', 'Bruno', 'Max', 'Alex', 'Jonah', 'Rio', 'Hiro', 'Santiago', 'Finn', 'Ilya'];
const JR_LAST = ['Moreau', 'Rossi', 'Becker', 'Lindqvist', 'Hayes', 'Okafor', 'Tanaka', 'Varga', 'Costa', 'Novak', 'Fischer', 'Dumont', 'Sato', 'Ward', 'Ibarra', 'Kowalski', 'Hartmann', 'Laurent', 'Blanco', 'Nyström', 'Petrov', 'Marchetti', 'Delgado', 'Brennan', 'Vidal', 'Kimura', 'Larsen', 'Ferreira', 'Mercier', 'Holm', 'Fontaine', 'Galli', 'Weber', 'Åkesson', 'Dalton', 'Ortega', 'Silva', 'Hoffmann', 'Barros', 'Collins', 'Ruiz', 'Lambert', 'Esposito', 'Keller', 'Morales', 'Visser', 'Santos', 'Leclair', 'Ivanov', 'Faure'];
const TEMPERS: Temperament[] = ['agressif', 'regulier', 'rale', 'calme'];

function uniqueName(rng: Rng, used: Set<string>): { first: string; last: string } {
  for (let k = 0; k < 40; k++) {
    const n = { first: rng.pick(JR_FIRST), last: rng.pick(JR_LAST) };
    if (!used.has(`${n.first} ${n.last}`)) { used.add(`${n.first} ${n.last}`); return n; }
  }
  return { first: rng.pick(JR_FIRST), last: `${rng.pick(JR_LAST)}-${rng.int(2, 9)}` };
}

function uniqueCode(last: string, used: Set<string>): string {
  const base = last.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase();
  const tries = [base.slice(0, 3), base[0] + base.slice(2, 4), base[0] + base[1] + (base[3] ?? 'X'), base[0] + base.slice(-2)];
  for (const t of tries) if (t.length === 3 && !used.has(t)) { used.add(t); return t; }
  for (let i = 2; i < 10; i++) { const t = base.slice(0, 2) + i; if (!used.has(t)) { used.add(t); return t; } }
  return base.slice(0, 3);
}

/** nouveau pilote de formation (âge, niveau de base) */
export function makeJunior(rng: Rng, idSalt: string, year: number, age: number, s: FeederId, skillBase: number, usedNames: Set<string>, usedCodes: Set<string>): Driver {
  const n = uniqueName(rng, usedNames);
  const skill = clamp(Math.round(rng.gauss(skillBase, 4.5) * 10) / 10, 45, 86);
  return {
    id: `jr_${hashStr(`${idSalt}-${n.first}-${n.last}-${rng.next()}`).toString(36)}`,
    code: uniqueCode(n.last, usedCodes), first: n.first, last: n.last,
    nationality: rng.pick(GEN_NAT), birthYear: year - age,
    skill, potential: clamp(Math.round(rng.gauss(skill + (s === 'f3' ? 14 : 9), 5)), Math.ceil(skill), 99),
    temperament: rng.pick(TEMPERS), popularity: clamp(Math.round(rng.gauss(s === 'f2' ? 30 : 20, 7)), 5, 60),
    category: s === 'f2' ? 'F2' : 'F3', superLicence: 0, licence: [], generated: true, catSeasons: 0
  };
}

// ------------------------------------------------------------------ création

/** monde F2/F3 d'une année (déterministe : même plateau pour toutes les carrières de cette année) */
export function buildFeederWorld(year: number): { teams: Team[]; drivers: Driver[]; lineup: Record<string, string[]> } {
  const rng = new Rng(hashStr(`feeder-world-${year}`));
  const usedNames = new Set<string>();
  const usedCodes = new Set<string>();
  const teams: Team[] = [];
  const drivers: Driver[] = [];
  const lineup: Record<string, string[]> = {};
  for (const s of FEEDERS) {
    const defs = feederTeamDefs(s, year);
    for (const d of defs) teams.push(makeTeam(s, d, rng));
    const seats = FEEDER_SIZE[s].seats * defs.length;
    const pool: Driver[] = [];
    for (let i = 0; i < seats; i++) {
      const dr = s === 'f2' ? makeJunior(rng, `${year}-f2-${i}`, year, rng.int(19, 23), 'f2', 71, usedNames, usedCodes) : makeJunior(rng, `${year}-f3-${i}`, year, rng.int(16, 20), 'f3', 63, usedNames, usedCodes);
      dr.catSeasons = rng.int(0, s === 'f2' ? 2 : 1);
      if (s === 'f2') dr.superLicence = rng.int(5, 25);
      pool.push(dr);
    }
    // les meilleurs pilotes vont dans les écuries les plus renommées (avec un peu de hasard)
    pool.sort((a, b) => b.skill + rng.gauss(0, 3) - (a.skill + rng.gauss(0, 3)));
    const sTeams = teams.filter((t) => t.series === s).sort((a, b) => (b.prestige ?? 50) + rng.gauss(0, 8) - ((a.prestige ?? 50) + rng.gauss(0, 8)));
    for (const t of sTeams) lineup[t.id] = [];
    let k = 0;
    for (let round = 0; round < FEEDER_SIZE[s].seats; round++) {
      for (const t of sTeams) {
        const d = pool[k++];
        if (!d) break;
        lineup[t.id].push(d.id);
        d.teamId = t.id;
      }
    }
    drivers.push(...pool);
  }
  return { teams, drivers, lineup };
}

function emptySeries(id: FeederId): FeederSeries {
  return { id, rounds: [], results: {}, standings: { drivers: {}, teams: {} }, champions: [] };
}

/** crée la F2 et la F3 dans la carrière (nouvelle carrière ou ancienne sauvegarde) */
export function initFeeders(c: Career, circuits: Record<string, Circuit>, fromRound = 0) {
  const w = buildFeederWorld(c.year);
  for (const t of w.teams) c.teams[t.id] = t;
  for (const d of w.drivers) c.drivers[d.id] = d;
  // anciens juniors (sauvegardes d'avant les F2/F3) : ils quittent la scène
  for (const d of Object.values(c.drivers)) if ((d.category === 'F2' || d.category === 'F3') && !d.id.startsWith('jr_')) d.category = 'retired';
  c.feeder = { f2: emptySeries('f2'), f3: emptySeries('f3'), lineup: w.lineup, delegate: { f2: false, f3: false } };
  assignFeederRounds(c, circuits, fromRound);
  for (const s of FEEDERS) recomputeFeederStandings(c, s);
}

// ------------------------------------------------------------------ accès

export const seriesOfTeam = (c: Career, teamId: string | undefined): SeriesId => (teamId ? c.teams[teamId]?.series ?? 'f1' : 'f1');
export const isF1Team = (t: Team) => !t.series;
export function f1Teams(c: Career): Team[] {
  return Object.values(c.teams).filter((t) => !t.series);
}
export function teamsOf(c: Career, s: SeriesId): Team[] {
  return Object.values(c.teams).filter((t) => (s === 'f1' ? !t.series : t.series === s) && t.active);
}
/** pilotes d'une écurie, quelle que soit sa série */
export function rosterOf(c: Career, teamId: string): string[] {
  return c.lineup[teamId] ?? c.feeder?.lineup[teamId] ?? [];
}
export function hostsSeries(c: Career, s: FeederId, roundIdx: number): boolean {
  return Boolean(c.feeder?.[s].rounds.includes(roundIdx));
}
/** séries présentes sur une manche (F1 toujours) */
export function seriesAt(c: Career, roundIdx: number): SeriesId[] {
  return ['f1', ...FEEDERS.filter((s) => hostsSeries(c, s, roundIdx))];
}

// ------------------------------------------------------------------ règlement sportif

const FEATURE_OLD = [10, 8, 6, 5, 4, 3, 2, 1];
const SPRINT_OLD = [6, 5, 4, 3, 2, 1];
const FEATURE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
const SPRINT_F2 = [10, 8, 6, 5, 4, 3, 2, 1];
const SPRINT_F3 = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
export const POLE_POINTS = 2;

/** règlement de la série : celui de la F1 de l'époque pour les sanctions, barème propre pour les points */
export function feederRules(c: Career, s: FeederId): RuleSet {
  const modern = c.year >= 2012;
  return {
    ...c.rules,
    custom: undefined,
    refuelling: false,
    sprint: true,
    drs: c.year >= 2015,
    points: modern ? FEATURE : FEATURE_OLD,
    sprintPoints: modern ? (s === 'f2' ? SPRINT_F2 : SPRINT_F3) : SPRINT_OLD,
    fastestLapPoint: true
  };
}

/** essais, qualifs, course sprint (samedi), course principale (dimanche) */
export function feederSessionsFor(): ('fp1' | 'quali' | 'sprint' | 'race')[] {
  return ['fp1', 'quali', 'sprint', 'race'];
}

/** distance : F2 ≈ 120 km (sprint) et 170 km (principale), F3 ≈ 95 et 125 km */
export function feederLaps(circuit: Circuit | undefined, s: FeederId, kind: 'sprint' | 'race'): number {
  if (circuit?.id === 'monaco') return s === 'f2' ? (kind === 'sprint' ? 30 : 42) : kind === 'sprint' ? 24 : 30;
  const km = (circuit?.baseLap ?? 85) * 0.0555;
  const target = s === 'f2' ? (kind === 'sprint' ? 120 : 170) : kind === 'sprint' ? 95 : 125;
  return Math.max(10, Math.round(target / km));
}

/** grille de la course sprint : les dix premiers des qualifs dans l'ordre inverse */
export function reverseTop10(order: string[]): string[] {
  const top = order.slice(0, 10).reverse();
  return [...top, ...order.slice(10)];
}

// ------------------------------------------------------------------ manches

export { feederLimits, defaultFeederCount };

/** Programme « naturel » d'une saison : le même barème que celui montré au directeur */
export function suggestFeederRounds(c: Pick<Career, 'year'>, circuits: Record<string, Circuit>, s: FeederId, ids: string[], sprint: (i: number) => boolean): number[] {
  const best = optimizeSupport(circuits, ids, sprint, c.year);
  const want = new Set(best[s]);
  return ids.map((id, i) => (want.has(id) ? i : -1)).filter((i) => i >= 0);
}

/** Manches de la saison : le programme décidé pendant la trêve, sinon le choix naturel */
export function assignFeederRounds(c: Career, circuits: Record<string, Circuit>, fromRound = 0) {
  const f = c.feeder;
  if (!f) return;
  const ids = c.calendar.map((e) => e.circuitId);
  const plan = f.plan?.year === c.year ? f.plan : undefined;
  const auto = plan ? null : optimizeSupport(circuits, ids, (i) => c.calendar[i]?.sprint ?? false, c.year);
  for (const s of FEEDERS) {
    const want = new Set(plan ? plan[s] : auto![s]);
    const rounds = ids.map((id, i) => (want.has(id) ? i : -1)).filter((i) => i >= 0);
    f[s].rounds = rounds.filter((i) => i >= fromRound);
  }
  if (plan) f.validated = c.year;
}

// ------------------------------------------------------------------ classements

export function recomputeFeederStandings(c: Career, s: FeederId) {
  const f = c.feeder;
  if (!f) return;
  const ser = f[s];
  const drivers: Record<string, number> = {};
  const teams: Record<string, number> = {};
  const add = (dId: string, tId: string, p: number) => {
    drivers[dId] = (drivers[dId] ?? 0) + p;
    teams[tId] = (teams[tId] ?? 0) + p;
  };
  for (const r of Object.values(ser.results)) {
    for (const rows of [r.sprint, r.feature]) for (const x of rows ?? []) add(x.driverId, x.teamId, x.points);
    if (r.pole) {
      const team = teamOfFeeder(c, r.pole) ?? r.feature?.find((x) => x.driverId === r.pole)?.teamId;
      if (team) add(r.pole, team, POLE_POINTS);
    }
  }
  for (const t of teamsOf(c, s)) { teams[t.id] ??= 0; for (const d of f.lineup[t.id] ?? []) drivers[d] ??= 0; }
  ser.standings = { drivers, teams };
}

export function teamOfFeeder(c: Career, driverId: string): string | undefined {
  for (const [t, ds] of Object.entries(c.feeder?.lineup ?? {})) if (ds.includes(driverId)) return t;
  return undefined;
}

export function feederRanking(rec: Record<string, number>): string[] {
  return Object.entries(rec).sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/** Enregistre une course F2/F3 (sprint ou principale) */
export function recordFeederRace(c: Career, s: FeederId, roundIdx: number, kind: 'sprint' | 'race', rows: SessionResultRow[], pole?: string, grid?: string[]) {
  const f = c.feeder;
  if (!f) return;
  const r = (f[s].results[String(roundIdx)] ??= {});
  if (kind === 'sprint') r.sprint = rows;
  else r.feature = rows;
  if (pole) r.pole = pole;
  if (grid) r.grid = grid;
  recomputeFeederStandings(c, s);
}

// ------------------------------------------------------------------ fin de saison

const SL_POINTS: Record<FeederId, number[]> = { f2: [40, 40, 40, 30, 20, 10, 8, 6, 4, 3], f3: [30, 25, 20, 15, 12, 9, 7, 5, 3, 1] };

/** Champions, points de super licence, progression des jeunes (avant l'évolution de la F1) */
export function feederSeasonEnd(c: Career) {
  const f = c.feeder;
  if (!f) return;
  const rng = new Rng((c.rng ^ hashStr(`${c.year}-feeder-end`)) >>> 0);
  for (const s of FEEDERS) {
    recomputeFeederStandings(c, s);
    const ranking = feederRanking(f[s].standings.drivers).filter((id) => c.drivers[id]);
    const teamRank = feederRanking(f[s].standings.teams);
    if (ranking.length && Object.keys(f[s].results).length) f[s].champions.push({ year: c.year, driver: ranking[0], team: teamRank[0] ?? '' });
    if (f[s].champions.length > 40) f[s].champions.splice(0, f[s].champions.length - 40);
    ranking.forEach((id, i) => {
      const d = c.drivers[id];
      d.superLicence += SL_POINTS[s][i] ?? 0;
      d.feederRank = i + 1;
    });
  }
  // progression des jeunes : ils approchent de leur potentiel, d'autant plus vite qu'ils sont jeunes
  const coach = c.manager?.workshop?.coach ?? 0;
  const mine = new Set(c.manager && !c.manager.unemployed ? rosterOf(c, c.manager.teamId) : []);
  const me = c.pilot?.driverId;
  for (const d of Object.values(c.drivers)) {
    if (d.category !== 'F2' && d.category !== 'F3') continue;
    // mode Pilote : le joueur progresse par ses propres qualités
    if (d.id === me) { d.catSeasons = (d.catSeasons ?? 0) + 1; continue; }
    const age = c.year + 1 - d.birthYear;
    const room = Math.max(0, d.potential - d.skill);
    const gain = (age <= 20 ? 0.3 : age <= 23 ? 0.22 : 0.1) * room + rng.gauss(0.3, 0.8) + (mine.has(d.id) ? coach * 0.5 : 0);
    d.skill = Math.round(clamp(d.skill + gain, 40, 95) * 10) / 10;
    d.catSeasons = (d.catSeasons ?? 0) + 1;
  }
}

/** valeur d'un pilote pour une écurie de formation (niveau, potentiel, résultats) */
function juniorValue(d: Driver, rng: Rng): number {
  const rankBonus = d.feederRank ? Math.max(0, 8 - d.feederRank) * 0.6 : 0;
  return d.skill + (d.potential - d.skill) * 0.35 + rankBonus + rng.gauss(0, 2.5);
}

/**
 * Nouvelle saison des séries de formation : écuries de l'époque, montées F3 → F2 (et F2 → F1
 * déjà faites par la F1), départs, nouveaux venus, puis les baquets sont attribués.
 */
export function rebuildFeeders(c: Career, year: number, circuits: Record<string, Circuit>) {
  const f = c.feeder;
  if (!f) return;
  const rng = new Rng((c.rng ^ hashStr(`${year}-feeder-rebuild`)) >>> 0);
  const usedNames = new Set(Object.values(c.drivers).map((d) => `${d.first} ${d.last}`));
  const usedCodes = new Set(Object.values(c.drivers).filter((d) => d.category === 'F2' || d.category === 'F3').map((d) => d.code));
  const fictional = year > c.lastRealSeason;
  // 1. écuries de l'époque (les années fictives gardent le plateau de la dernière saison réelle)
  for (const s of FEEDERS) {
    const defs = feederTeamDefs(s, fictional ? Math.min(year, c.lastRealSeason) : year);
    const want = new Set(defs.map((d) => feederTeamId(s, d.key)));
    for (const t of Object.values(c.teams)) if (t.series === s) t.active = want.has(t.id);
    for (const d of defs) {
      const id = feederTeamId(s, d.key);
      if (!c.teams[id]) c.teams[id] = makeTeam(s, d, rng);
      c.teams[id].active = true;
      // l'exploitation des voitures évolue un peu d'une année sur l'autre
      const t = c.teams[id];
      t.rating = Math.round(clamp(t.rating * 0.7 + (82 + ((t.prestige ?? 55) - 60) * 0.06) * 0.3 + rng.gauss(0, 0.5), 78, 88) * 10) / 10;
    }
  }
  // 2. qui quitte la F2 / la F3 ? (le joueur, lui, va où son contrat l'emmène)
  const me = c.pilot?.driverId;
  const promotedToF1 = new Set(Object.values(c.drivers).filter((d) => d.category === 'F1').map((d) => d.id));
  for (const d of Object.values(c.drivers)) {
    if (d.category !== 'F2' && d.category !== 'F3') continue;
    if (promotedToF1.has(d.id) || d.id === me) continue;
    const age = year - d.birthYear;
    const seasons = d.catSeasons ?? 0;
    if (d.category === 'F2') {
      // les meilleurs deviennent pilotes de réserve en F1 ; d'autres partent vers l'endurance ou l'IndyCar
      if ((d.feederRank ?? 99) <= 3 && seasons >= 1) { d.category = 'reserve'; d.teamId = undefined; }
      else if (age >= 26 || seasons >= 4 || (seasons >= 3 && (d.feederRank ?? 99) > 8 && rng.chance(0.6))) { d.category = 'retired'; d.teamId = undefined; }
    } else if (age >= 23 || seasons >= 3) {
      d.category = 'retired';
      d.teamId = undefined;
    }
  }
  // 3. montées F3 → F2 : le haut du classement et les plus prometteurs
  const f2Need = FEEDER_SIZE.f2.seats * teamsOf(c, 'f2').length;
  const f2Stay = Object.values(c.drivers).filter((d) => d.category === 'F2');
  const f3Pool = Object.values(c.drivers).filter((d) => d.category === 'F3' && d.id !== me).sort((a, b) => juniorValue(b, rng) - juniorValue(a, rng));
  const climb = Math.max(0, f2Need - f2Stay.length);
  for (const d of f3Pool.slice(0, climb)) { d.category = 'F2'; d.catSeasons = 0; d.superLicence += 5; }
  // 4. nouveaux venus
  const f2Now = Object.values(c.drivers).filter((d) => d.category === 'F2');
  for (let i = f2Now.length; i < f2Need; i++) {
    const d = makeJunior(rng, `${year}-f2r-${i}`, year, rng.int(19, 21), 'f2', 69, usedNames, usedCodes);
    c.drivers[d.id] = d;
  }
  const f3Need = FEEDER_SIZE.f3.seats * teamsOf(c, 'f3').length;
  const f3Now = Object.values(c.drivers).filter((d) => d.category === 'F3');
  for (let i = f3Now.length; i < f3Need; i++) {
    const d = makeJunior(rng, `${year}-f3r-${i}`, year, rng.int(16, 18), 'f3', 61, usedNames, usedCodes);
    c.drivers[d.id] = d;
  }
  // 5. baquets : la moitié reste dans son écurie, les autres vont au plus offrant (les écuries renommées choisissent d'abord)
  for (const s of FEEDERS) {
    const cat = s === 'f2' ? 'F2' : 'F3';
    const sTeams = teamsOf(c, s).sort((a, b) => (b.prestige ?? 50) + rng.gauss(0, 10) - ((a.prestige ?? 50) + rng.gauss(0, 10)));
    const seats = FEEDER_SIZE[s].seats;
    const lineup: Record<string, string[]> = {};
    for (const t of sTeams) lineup[t.id] = [];
    // mode Pilote : le joueur est dans l'écurie de son contrat (une écurie disparue : la plus proche en renommée)
    const p = c.pilot;
    if (p && me && !p.free && !p.retired && p.series === s) {
      if (!lineup[p.teamId]) {
        const was = c.teams[p.teamId]?.prestige ?? 60;
        const alt = [...sTeams].sort((a, b) => Math.abs((a.prestige ?? 50) - was) - Math.abs((b.prestige ?? 50) - was))[0];
        if (alt) { p.teamId = alt.id; if (p.contract) p.contract.teamId = alt.id; }
      }
      if (lineup[p.teamId]) { lineup[p.teamId].push(me); c.drivers[me].teamId = p.teamId; }
    }
    const free: Driver[] = [];
    for (const d of Object.values(c.drivers).filter((x) => x.category === cat && x.id !== me)) {
      const prev = f.lineup[d.teamId ?? ''] ? d.teamId! : undefined;
      if (prev && lineup[prev] && lineup[prev].length < seats && rng.chance(0.55)) lineup[prev].push(d.id);
      else free.push(d);
    }
    free.sort((a, b) => juniorValue(b, rng) - juniorValue(a, rng));
    let changed = true;
    while (free.length && changed) {
      changed = false;
      for (const t of sTeams) {
        if (lineup[t.id].length >= seats || !free.length) continue;
        lineup[t.id].push(free.shift()!.id);
        changed = true;
      }
    }
    // surplus éventuel : réserve
    for (const d of free) { d.category = 'retired'; d.teamId = undefined; }
    for (const [tId, ids] of Object.entries(lineup)) for (const id of ids) c.drivers[id].teamId = tId;
    for (const t of Object.values(c.teams)) if (t.series === s) delete f.lineup[t.id];
    Object.assign(f.lineup, lineup);
  }
  for (const d of Object.values(c.drivers)) if (d.category === 'F2' || d.category === 'F3') d.feederRank = undefined;
  // 6. nouvelle saison : résultats remis à zéro, manches de la saison
  for (const s of FEEDERS) {
    f[s].results = {};
    f[s].rounds = [];
  }
  void circuits;
}

/** à appeler une fois le calendrier de la nouvelle saison connu */
export function startFeederSeason(c: Career, circuits: Record<string, Circuit>) {
  const f = c.feeder;
  if (!f) return;
  f.validated = undefined;
  assignFeederRounds(c, circuits);
  for (const s of FEEDERS) recomputeFeederStandings(c, s);
}

/** écurie F2/F3 d'un pilote, pour l'affichage */
export function feederTeamOfDriver(c: Career, driverId: string): Team | undefined {
  const id = teamOfFeeder(c, driverId);
  return id ? c.teams[id] : undefined;
}

export function isFeederDriver(d: Driver | undefined): boolean {
  return Boolean(d && (d.category === 'F2' || d.category === 'F3'));
}

/** compatibilité : carrières créées avant l'arrivée des F2/F3 */
export function ensureFeeders(c: Career, circuits: Record<string, Circuit>) {
  if (c.feeder) return;
  // pas de course support sur une manche déjà entamée
  const from = c.weekend && (c.weekend.done?.length ?? 0) > 0 ? c.round + 1 : c.round;
  initFeeders(c, circuits, from);
}

export type { FeederState };
