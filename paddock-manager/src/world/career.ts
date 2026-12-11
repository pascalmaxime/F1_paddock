// Carrière : création, saisons réelles, résultats, classements, fin de saison
import type {
  Career, Character, Circuit, DataSeason, Difficulty, Driver, GameMode, RaceEvent, SessionResultRow, Team, Temperament
} from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp, uid } from '../lib/util';
import { rulesFor, licencePointsFor } from './rules';
import { initialReputation, snapshot, applyRep, checkFiring, settleReputation } from './reputation';
import { addMail, fiaMail } from './mails';
import { teamColor, tierOf, PRINCIPALS_2026, POPULAR, LAST_REAL_SEASON } from './meta';
import { loadSeason, loadCircuits, loadIndex, circuitsSync } from './data';
import { evolveFictionalSeason, buildFictionalCalendar, initContracts, generateOffers, maybeAnnounceWithdrawal } from './fictional';
import { devBonus, initManager, advanceProjects, boardMail, managerSeasonEnd, managerNewSeason, successorTeam, paySalary } from './manager';
import { marketAfterRace, marketSeasonEnd, marketNewSeason, managerFired, ensureMarket } from './market';
import { simulateRemaining } from '../engine/weekend';
import { initFeeders, feederSeasonEnd, rebuildFeeders, startFeederSeason, f1Teams, ensureFeeders } from './feeder';
import { applyPilotSeat, initPilot, pilotDevBonus, payPilot, pilotSeasonEnd, pilotNewSeason, dropPilot } from './pilot';
import { pilotMarketAfterRace, pilotMarketSeasonEnd, pilotMarketNewSeason } from './pilotMarket';
import { votesAfterRace, votesNewSeason } from './teamVotes';
import { fiaAfterRace, fiaSeasonEnd, announceCalendar } from './fiaAi';
import type { PilotProfile, SeriesId } from '../types';

export const SAVE_VERSION = 1;
const TEMPERAMENTS: Temperament[] = ['agressif', 'regulier', 'rale', 'calme'];

export function lapsFor(c: Circuit | undefined): number {
  if (!c) return 58;
  if (c.id === 'monaco') return 78;
  const lengthKm = c.baseLap * 0.0555;
  return Math.max(44, Math.min(78, Math.ceil(305 / lengthKm)));
}

function driverFromData(d: DataSeason['drivers'][number], skill: number | undefined, year: number, prev?: Driver): Driver {
  const h = hashStr(d.id);
  const birthYear = d.dob ? Number(d.dob.slice(0, 4)) : year - 27;
  const s = skill ?? prev?.skill ?? 74;
  return {
    id: d.id, code: d.code || d.last.slice(0, 3).toUpperCase(), first: d.first, last: d.last,
    nationality: d.nationality, birthYear,
    skill: s,
    potential: Math.max(s, prev?.potential ?? s + (year - birthYear < 24 ? 6 : 1)),
    temperament: prev?.temperament ?? TEMPERAMENTS[h % 4],
    popularity: clamp(Math.round((POPULAR.has(d.id) ? 80 : 45) + (s - 75) * 1.2), 10, 100),
    category: 'F1', superLicence: 40, licence: prev?.licence ?? []
  };
}

function principalFor(teamId: string, name: string, year: number): string {
  if (year >= 2026 && PRINCIPALS_2026[teamId]) return PRINCIPALS_2026[teamId];
  return `Direction ${name}`;
}

/** Charge une saison réelle dans la carrière (écuries, pilotes, calendrier, règlement). */
export function applyRealSeason(c: Career, data: DataSeason, circuits: Record<string, Circuit>) {
  const prevTeams = c.teams;
  const prevDrivers = c.drivers;
  c.teams = {};
  for (const t of data.teams) {
    const prev = prevTeams[t.id];
    const perf = data.perf[t.id] ?? [70];
    const avg = perf.reduce((s, v) => s + v, 0) / perf.length;
    c.teams[t.id] = {
      id: t.id, name: t.name, color: teamColor(t.id), nationality: t.nationality, tier: tierOf(t.id),
      principal: principalFor(t.id, t.name, data.year),
      finances: prev?.finances ?? clamp(Math.round(avg * 0.8), 25, 95),
      tech: prev?.tech ?? clamp(Math.round(avg * 0.9), 30, 98),
      rating: perf[perf.length - 1] ?? avg, active: true
    };
  }
  // F2 / F3 : écuries et jeunes pilotes (fictifs) d'une saison à l'autre
  for (const t of Object.values(prevTeams)) if (t.series) c.teams[t.id] = t;
  const keepJuniors = Object.values(prevDrivers).filter((d) => d.category === 'F2' || d.category === 'F3' || (d.category === 'reserve' && d.generated && !d.id.startsWith('reserve_')) || d.id === c.pilot?.driverId);
  c.drivers = {};
  for (const d of data.drivers) c.drivers[d.id] = driverFromData(d, data.skill[d.id], data.year, prevDrivers[d.id]);
  for (const j of keepJuniors) if (!c.drivers[j.id]) c.drivers[j.id] = j;

  c.realData = { perf: data.perf, entries: data.entries };
  c.calendar = data.races.map<RaceEvent>((r) => ({
    round: r.round, name: r.name, circuitId: r.circuitId, date: r.date,
    laps: r.laps ?? lapsFor(circuits[r.circuitId]), sprint: r.sprint && data.year >= 2021, status: 'upcoming'
  }));
  c.rules = rulesFor(data.year);
  c.real = true;
  c.round = 0;
  c.standings = { drivers: {}, teams: {} };
  applyLineupForRound(c, 0);
}

/** Line-up de la manche (années réelles : changements de pilotes en cours de saison) */
export function applyLineupForRound(c: Career, roundIdx: number) {
  if (c.real && c.realData) {
    const ev = c.calendar[roundIdx];
    const entries = c.realData.entries[String(ev?.round ?? 1)] ?? Object.values(c.realData.entries)[0] ?? [];
    const lineup: Record<string, string[]> = {};
    for (const e of entries) {
      (lineup[e.teamId] ??= []).push(e.driverId);
      if (c.drivers[e.driverId]) {
        c.drivers[e.driverId].teamId = e.teamId;
        c.drivers[e.driverId].category = 'F1';
      }
    }
    c.lineup = lineup;
  }
  // mode Pilote : le joueur garde son baquet
  applyPilotSeat(c);
}

/** Note voiture d'une écurie pour une manche */
export function teamRating(c: Career, teamId: string, roundIdx: number): number {
  // mode Manager : le développement du joueur s'ajoute à la voiture (selon le circuit)
  const dev = c.manager?.teamId === teamId ? devBonus(c, c.calendar[roundIdx]?.circuitId) : c.pilot ? pilotDevBonus(c, teamId, c.calendar[roundIdx]?.circuitId) : 0;
  if (c.real && c.realData?.perf[teamId]) {
    const s = c.realData.perf[teamId];
    return (s[Math.min(roundIdx, s.length - 1)] ?? 70) + dev;
  }
  return (c.teams[teamId]?.rating ?? 70) + dev;
}

export interface NewCareerOptions {
  year: number;
  difficulty: Difficulty;
  character: Character;
  seed?: number;
  mode?: GameMode;
  teamId?: string;          // mode Manager : écurie dirigée ; mode Pilote : écurie du premier contrat
  pilot?: { series: SeriesId; profile: PilotProfile; number: number };
}

export async function newCareer(o: NewCareerOptions): Promise<Career> {
  const [data, circuits, index] = await Promise.all([loadSeason(o.year), loadCircuits(), loadIndex()]);
  if (!data) throw new Error(`Données de la saison ${o.year} introuvables. Lance « npm run data ».`);
  const now = new Date().toISOString();
  const c: Career = {
    id: uid('career'), version: SAVE_VERSION,
    name: `${o.character.first} ${o.character.last} — ${o.year}`,
    createdAt: now, updatedAt: now,
    difficulty: o.difficulty, character: o.character, startYear: o.year, year: o.year, round: 0, real: true,
    lastRealSeason: index?.lastRealSeason ?? LAST_REAL_SEASON,
    rng: o.seed ?? Math.floor(Math.random() * 2 ** 31),
    reputation: initialReputation(o.character.background, o.character.style),
    teams: {}, drivers: {}, lineup: {}, calendar: [], rules: rulesFor(o.year),
    standings: { drivers: {}, teams: {} },
    contracts: [], nextCalendar: [], offers: [], revenueTarget: 0,
    regulation: { history: [], nextBigReset: Math.max(2030, o.year + 4) },
    mails: [], complaints: [], appeals: [], deferred: [], log: [],
    warnings: 0, lowRaces: 0, fired: false, champions: [],
    stats: { decisions: 0, contested: 0, appealsLost: 0, appealsWon: 0, seasons: 0 },
    pendingGrid: {}
  };
  applyRealSeason(c, data, circuits);
  // F2 et F3 (saisons fictives) en lever de rideau
  initFeeders(c, circuits);
  if (o.mode === 'pilot' && o.teamId && o.pilot && c.teams[o.teamId]) {
    initPilot(c, { series: o.pilot.series, teamId: o.teamId, profile: o.pilot.profile, number: o.pilot.number });
    c.name = `${o.character.first} ${o.character.last} — ${c.teams[o.teamId].name} ${o.year}`;
    snapshot(c);
    if (c.year + 1 > c.lastRealSeason) initContracts(c, circuits);
    votesNewSeason(c);
    return c;
  }
  if (o.mode === 'manager' && o.teamId && c.teams[o.teamId]) {
    initManager(c, o.teamId);
    c.name = `${o.character.first} ${o.character.last} — ${c.teams[o.teamId].name} ${o.year}`;
    snapshot(c);
    if (c.year + 1 > c.lastRealSeason) initContracts(c, circuits);
    return c;
  }
  snapshot(c);
  welcomeMails(c);
  if (c.year + 1 > c.lastRealSeason) {
    initContracts(c, circuits);
    generateOffers(c, circuits, 3);
  }
  return c;
}

function welcomeMails(c: Career) {
  fiaMail(c, 'mail.welcome.subject', 'mail.welcome.body', {
    name: `${c.character.first} ${c.character.last}`, year: c.year, races: c.calendar.length
  });
  fiaMail(c, 'mail.objectives.subject', 'mail.objectives.body', { year: c.year });
}

/** sauvegardes d'avant les F2 / F3 et le marché des postes : on complète la carrière au chargement */
export function migrateCareer(c: Career): Career {
  ensureFeeders(c, circuitsSync());
  if (c.manager) ensureMarket(c);
  return c;
}

export function seasonRng(c: Career, salt: string): Rng {
  return new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-${salt}`)) >>> 0);
}

// ---------- Résultats et classements ----------

export function recomputeStandings(c: Career) {
  const drivers: Record<string, number> = {};
  const teams: Record<string, number> = {};
  for (const ev of c.calendar) {
    for (const rows of [ev.result, ev.sprintResult]) {
      if (!rows) continue;
      for (const r of rows) {
        drivers[r.driverId] = (drivers[r.driverId] ?? 0) + r.points;
        teams[r.teamId] = (teams[r.teamId] ?? 0) + r.points;
      }
    }
  }
  for (const id of Object.keys(c.lineup)) teams[id] ??= 0;
  c.standings = { drivers, teams };
}

/** Classe une course (tours puis temps + pénalités) et attribue les points */
export function classify(rows: SessionResultRow[], points: number[], fastestLapPoint: boolean): SessionResultRow[] {
  const sorted = [...rows].sort((a, b) => {
    const da = a.status === 'dsq' ? 2 : a.status === 'dnf' ? 1 : 0;
    const db = b.status === 'dsq' ? 2 : b.status === 'dnf' ? 1 : 0;
    if (da !== db) return da - db;
    if (b.laps !== a.laps) return b.laps - a.laps;
    return a.time + a.penalty - (b.time + b.penalty);
  });
  sorted.forEach((r, i) => {
    r.pos = i + 1;
    r.points = r.status === 'ok' ? points[i] ?? 0 : 0;
  });
  if (fastestLapPoint) {
    const fl = sorted.filter((r) => r.status === 'ok' && r.bestLap > 0).sort((a, b) => a.bestLap - b.bestLap)[0];
    if (fl && fl.pos <= 10) fl.points += 1;
  }
  return sorted;
}

export function sortedStandings(rec: Record<string, number>): [string, number][] {
  return Object.entries(rec).sort((a, b) => b[1] - a[1]);
}

/** Enregistre le résultat d'une course et fait avancer la saison */
export function recordRace(c: Career, roundIdx: number, result: SessionResultRow[], sprint?: SessionResultRow[]) {
  const ev = c.calendar[roundIdx];
  ev.result = result;
  if (sprint) ev.sprintResult = sprint;
  ev.status = 'done';
  ev.winnerId = result.find((r) => r.pos === 1)?.driverId;
  recomputeStandings(c);
  // les suspensions purgées
  for (const d of Object.values(c.drivers)) if (d.bannedNext && !result.some((r) => r.driverId === d.id)) d.bannedNext = false;
}

export function addLicencePoints(c: Career, driverId: string, penalty: Parameters<typeof licencePointsFor>[0]) {
  if (!c.rules.licencePoints) return;
  const pts = licencePointsFor(penalty);
  const d = c.drivers[driverId];
  if (!pts || !d) return;
  d.licence.push({ pts, year: c.year, round: c.round });
  if (licenceTotal(c, d) >= 12 && !d.bannedNext) {
    d.bannedNext = true;
    d.licence = []; // remis à zéro après la suspension
    fiaMail(c, 'mail.ban.subject', 'mail.ban.body', { driver: `${d.first} ${d.last}` });
  }
}

export function licenceTotal(c: Career, d: Driver): number {
  // points valables 12 mois ≈ la saison en cours + la fin de la précédente
  return d.licence.filter((l) => l.year === c.year || (l.year === c.year - 1 && l.round > c.round)).reduce((s, l) => s + l.pts, 0);
}

/** Après la course : avance d'une manche, contrôle du licenciement, événements de saison */
export async function afterRace(c: Career) {
  // séances restantes du week-end (autres séries, séances support non dirigées) : simulées
  if (c.round < c.calendar.length) {
    const circuits = await loadCircuits();
    const circ = circuits[c.calendar[c.round].circuitId];
    // Directeur : seules les séances support oubliées (la F1 se joue à l'écran) ; Manager : les autres séries
    if (circ) simulateRemaining(c, c.round, circ, (c.mode === 'manager' && c.manager) || (c.mode === 'pilot' && c.pilot) ? { exceptPlayer: true } : { series: ['f2', 'f3'] });
  }
  snapshot(c);
  c.round++;
  settleReputation(c);
  c.weekend = undefined;
  c.pendingGrid = {};
  const mgr = c.mode === 'manager' && c.manager;
  const pilot = c.mode === 'pilot' && c.pilot;
  // sans poste, il n'y a pas de conseil pour te juger ; le pilote, lui, est jugé par son écurie après chaque course
  const status = (mgr && c.manager!.unemployed) || pilot ? 'ok' : checkFiring(c);
  const warnMail = (k: string) => (mgr ? boardMail(c, `mail.m.${k}.subject`, `mail.m.${k}.body`, {}) : fiaMail(c, `mail.${k}.subject`, `mail.${k}.body`, {}));
  if (status === 'warning') warnMail('warning');
  if (status === 'convocation') warnMail('convocation');
  if (status === 'fired') warnMail('fired');
  if (c.round < c.calendar.length) applyLineupForRound(c, c.round);
  if (mgr) {
    paySalary(c);
    advanceProjects(c);
    c.manager!.review = undefined;
    // mode Manager : un limogeage n'arrête pas la carrière, on cherche une autre écurie
    if (status === 'fired') managerFired(c);
    marketAfterRace(c);
  }
  if (pilot) {
    payPilot(c);
    votesAfterRace(c);
    pilotMarketAfterRace(c);
  }
  // modes Manager et Pilote : la FIA (IA) fait évoluer le règlement et le calendrier
  if (mgr || pilot) fiaAfterRace(c, await loadCircuits());

  const planningFictional = c.year + 1 > c.lastRealSeason;
  if (planningFictional && (mgr || pilot)) {
    const circuits = await loadCircuits();
    if (!c.contracts.length) initContracts(c, circuits);
    if (!c.real) maybeAnnounceWithdrawal(c);
  } else if (planningFictional) {
    const circuits = await loadCircuits();
    if (!c.contracts.length) initContracts(c, circuits);
    const n = c.calendar.length;
    if ([2, Math.floor(n * 0.4), Math.floor(n * 0.7)].includes(c.round)) generateOffers(c, circuits, 2);
    if (!c.real) maybeAnnounceWithdrawal(c);
  }
  // fictif : petites évolutions des voitures en cours de saison
  if (!c.real) {
    const rng = seasonRng(c, 'dev');
    for (const t of f1Teams(c)) {
      if (!t.active) continue;
      // l'écurie du joueur progresse surtout par ses propres projets
      const own = c.manager?.teamId === t.id ? 0.4 : 1;
      const gain = rng.gauss(0.08 + (t.tech - 60) * 0.004, 0.35) * own;
      t.rating = clamp(t.rating + gain, 40, 100);
      if (gain > 0.6 && rng.chance(0.5)) {
        addMail(c, { from: t.principal, fromRole: 'role.teamPrincipal', teamId: t.id, kind: 'team', subjectKey: 'mail.upgrade.subject', bodyKey: 'mail.upgrade.body', params: { team: t.name } });
      }
    }
  }
}

export function seasonOver(c: Career): boolean {
  return c.round >= c.calendar.length;
}

/** Fin de saison : champions, puis saison suivante (réelle si les données existent, sinon fictive) */
export async function endSeason(c: Career): Promise<void> {
  const [dId] = sortedStandings(c.standings.drivers)[0] ?? [];
  const [tId] = sortedStandings(c.standings.teams)[0] ?? [];
  if (dId) c.champions.push({ year: c.year, driver: dId, team: tId ?? '' });
  c.stats.seasons++;
  if (c.manager) { managerSeasonEnd(c); marketSeasonEnd(c); }
  fiaSeasonEnd(c);
  // mode Pilote : bilan, puis transfert signé (le joueur change de baquet avant que les plateaux ne se refassent)
  if (c.pilot) { pilotSeasonEnd(c); pilotMarketSeasonEnd(c); }
  const prevCircuits = c.calendar.map((e) => e.circuitId);
  // F2 / F3 : champions et points de super licence avant que la F1 ne recrute
  feederSeasonEnd(c);
  const next = c.year + 1;
  const circuits = await loadCircuits();
  const data = next <= c.lastRealSeason ? await loadSeason(next) : null;
  // les dossiers non traités sont classés à la fin de la saison
  c.complaints = [];
  c.appeals = c.appeals.filter((a) => a.status === 'done').slice(0, 20);
  c.deferred = [];
  if (data) {
    c.year = next;
    applyRealSeason(c, data, circuits);
    rebuildFeeders(c, next, circuits);
    startFeederSeason(c, circuits);
    // l'écurie du joueur change de nom ou disparaît
    if (c.manager && !c.manager.unemployed && !c.teams[c.manager.teamId]) {
      const prevId = c.manager.teamId;
      const m = c.manager;
      m.teamId = successorTeam(c, prevId);
      if (m.contract?.teamId === prevId) m.contract.teamId = m.teamId;
      if (m.pendingMove?.teamId === prevId) m.pendingMove.teamId = m.teamId;
      const post = m.posts?.find((p) => p.end === 'current' && p.teamId === prevId);
      if (post) { post.end = 'left'; post.to = c.year - 1; m.posts!.push({ teamId: m.teamId, name: c.teams[m.teamId]?.name ?? '', series: 'f1', from: c.year, end: 'current' }); }
      c.teams[m.teamId].principal = `${c.character.first} ${c.character.last}`;
      boardMail(c, 'mail.m.teamRenamed.subject', 'mail.m.teamRenamed.body', { team: c.teams[m.teamId]?.name ?? '' });
    }
    // transfert signé avec une écurie qui change de nom
    const mv = c.manager?.pendingMove;
    if (mv && !c.teams[mv.teamId]) mv.teamId = successorTeam(c, mv.teamId);
    // mode Pilote : écurie de F1 rachetée ou renommée (Honda → Brawn…)
    const p = c.pilot;
    if (p && !p.free && p.series === 'f1' && !c.teams[p.teamId]) {
      const prevId = p.teamId;
      p.teamId = successorTeam(c, prevId);
      if (p.contract) p.contract.teamId = p.teamId;
      const post = p.posts.find((x) => x.end === 'current' && x.teamId === prevId);
      if (post) { post.end = 'left'; post.to = c.year - 1; p.posts.push({ teamId: p.teamId, name: c.teams[p.teamId]?.name ?? '', series: 'f1', from: c.year, end: 'current' }); }
      applyLineupForRound(c, 0);
    }
  } else {
    if (!c.contracts.length) initContracts(c, circuits);
    evolveFictionalSeason(c, circuits);
    // le calendrier se construit avec les choix faits pendant la saison qui se termine (pour l'année « next »)
    const calendar = buildFictionalCalendar(c, circuits);
    c.year = next;
    c.real = false;
    c.realData = undefined;
    c.calendar = calendar;
    // présélection du calendrier suivant : les circuits encore sous contrat
    c.nextCalendar = [...new Set(c.contracts.filter((k) => k.from <= next + 1 && k.until >= next + 1).map((k) => k.circuitId))];
    c.round = 0;
    c.standings = { drivers: {}, teams: {} };
    recomputeStandings(c);
    rebuildFeeders(c, next, circuits);
    startFeederSeason(c, circuits);
  }
  announceCalendar(c, prevCircuits, circuits);
  snapshot(c);
  if (c.pilot) {
    const p = c.pilot;
    // écurie disparue pendant la trêve : le joueur se retrouve sans volant
    if (!p.free && !p.retired && !c.teams[p.teamId]?.active) dropPilot(c, 'expired');
    pilotNewSeason(c);
    pilotMarketNewSeason(c);
    votesNewSeason(c);
    return;
  }
  if (c.manager) {
    managerNewSeason(c);
    marketNewSeason(c);
    return;
  }
  fiaMail(c, 'mail.newSeason.subject', 'mail.newSeason.body', { year: c.year, races: c.calendar.length });
  if (c.year + 1 > c.lastRealSeason) generateOffers(c, circuits, 3);
}

export function driverName(c: Career, id: string): string {
  const d = c.drivers[id];
  return d ? `${d.first.charAt(0)}. ${d.last}` : id;
}
export function driverCode(c: Career, id: string): string {
  return c.drivers[id]?.code ?? id.slice(0, 3).toUpperCase();
}
export function teamOf(c: Career, driverId: string): Team | undefined {
  for (const [t, ds] of Object.entries(c.lineup)) if (ds.includes(driverId)) return c.teams[t];
  const d = c.drivers[driverId];
  return d?.teamId ? c.teams[d.teamId] : undefined;
}

/** Variation de réputation exportée pour d'autres modules */
export { applyRep };
