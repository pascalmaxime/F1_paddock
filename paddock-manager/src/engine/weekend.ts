// Préparation et clôture des séances d'un week-end de course
import { deepClone } from '../lib/util';
import type { Career, Circuit, FeederId, Incident, SeriesId, SessionKind, SessionResultRow } from '../types';
import { Session, type CarInput, type SessionConfig } from './session';
import { hashStr } from '../lib/rng';
import { applyRep, withRepScale } from '../world/reputation';
import { teamRating, recordRace, driverName, applyLineupForRound, addLicencePoints as licencePts } from '../world/career';
import { generateComplaints } from '../world/complaints';
import { addMail } from '../world/mails';
import { applyDecisionEffects } from './decisions';
import { perfOffset, autoSetup, lockSetups, managerAfterRace, damageCost, moraleDelta, playerSeries } from '../world/manager';
import {
  pilotRaces, pilotPerfOffset, pilotTraits, pilotFragility, upgradeGap, lockPilotSetup, startPilotWeekend, recordMoments,
  pilotAfterRace, gainXp, matesOf, pilotSeries
} from '../world/pilot';
import { resolveDueVotes } from '../world/teamVotes';
import {
  FEEDERS, SERIES_PACE, SERIES_INCIDENTS, SERIES_REP, feederRules, feederSessionsFor, feederLaps, reverseTop10,
  hostsSeries, recordFeederRace, rosterOf, teamsOf
} from '../world/feeder';

/**
 * Programme du week-end. Week-ends sprint selon l'époque :
 * 2021-2022 : EL1, qualifs (grille du sprint), EL2, sprint (grille de la course), course ;
 * 2023 : EL1, qualifs (grille de la course), qualifs sprint, sprint, course ;
 * 2024 et après : EL1, qualifs sprint, sprint, qualifs, course.
 */
export function sessionsFor(c: Career, roundIdx: number): SessionKind[] {
  const ev = c.calendar[roundIdx];
  if (ev?.sprint) {
    if (c.year <= 2022) return ['fp1', 'quali', 'fp2', 'sprint', 'race'];
    if (c.year === 2023) return ['fp1', 'quali', 'sq', 'sprint', 'race'];
    return ['fp1', 'sq', 'sprint', 'quali', 'race'];
  }
  return ['fp1', 'fp2', 'fp3', 'quali', 'race'];
}

/** La grille du sprint vient des qualifs sprint (2023+) ou des qualifs (2021-2022) */
function sprintGridFrom(c: Career): string[] | undefined {
  return c.weekend?.sprintGrid ?? c.weekend?.grid;
}

const AGGR = { agressif: 1.5, rale: 1.15, regulier: 0.75, calme: 0.85 } as const;

/** Voitures engagées (remplaçant si un pilote est suspendu). managed : l'écurie du joueur est pilotée en direct (mode Manager) */
export function entrants(c: Career, roundIdx: number, managed = false): CarInput[] {
  applyLineupForRound(c, roundIdx);
  const cars: CarInput[] = [];
  for (const [teamId, ids] of Object.entries(c.lineup)) {
    const team = c.teams[teamId];
    if (!team || !team.active) continue;
    for (const id of ids.slice(0, 2)) {
      let d = c.drivers[id];
      if (!d) continue;
      if (d.bannedNext) {
        const reserveId = `reserve_${teamId}`;
        if (!c.drivers[reserveId]) {
          c.drivers[reserveId] = { ...d, id: reserveId, first: 'Pilote', last: `de réserve ${team.name}`, code: 'RES', skill: Math.min(d.skill, 72), popularity: 20, licence: [], bannedNext: false, generated: true, category: 'reserve' };
        }
        d = c.drivers[reserveId];
      }
      const mine = c.manager?.teamId === teamId;
      cars.push({
        driverId: d.id, teamId, code: d.code, color: team.color,
        rating: teamRating(c, teamId, roundIdx), skill: d.skill,
        aggression: AGGR[d.temperament] ?? 1, popularity: d.popularity,
        ...(mine ? { managed, perfOffset: perfOffset(c, d.id, roundIdx) } : {}),
        ...pilotCarFields(c, d.id, teamId, roundIdx, managed)
      });
    }
  }
  return cars;
}

/** mode Pilote : la voiture du joueur (pilotée en direct, qualités, réglages) et celle de son coéquipier */
function pilotCarFields(c: Career, driverId: string, teamId: string, roundIdx: number, live: boolean): Partial<CarInput> {
  const p = c.pilot;
  if (c.mode !== 'pilot' || !p || p.free || p.teamId !== teamId) return {};
  if (driverId === p.driverId) return { managed: live, perfOffset: pilotPerfOffset(c, roundIdx), traits: pilotTraits(c), fragile: pilotFragility(c) };
  return { perfOffset: upgradeGap(c, driverId, roundIdx), fragile: pilotFragility(c) };
}

/** mode Pilote : réglages de la séance (statut, consignes, casses) */
function pilotConfig(c: Career, series: SeriesId, background: boolean): Partial<SessionConfig> {
  const p = c.pilot;
  if (c.mode !== 'pilot' || !p) return {};
  if (background || !pilotRaces(c, series)) return { mechanical: 1 };
  const st = series === 'f1' ? c.standings.drivers : c.feeder?.[series].standings.drivers ?? {};
  const mateLeads = matesOf(c).some((id) => (st[id] ?? 0) > (st[p.driverId] ?? 0));
  return { pilotId: p.driverId, pilotRole: p.contract?.role ?? 'equal', teamPolicy: p.policy, mateLeads, mechanical: 1 };
}

/** mode Pilote : début du week-end (activité de la semaine, décisions de l'écurie à trancher) */
function pilotWeekendStart(c: Career, roundIdx: number, series: SeriesId, kind: SessionKind) {
  if (c.mode !== 'pilot' || !pilotRaces(c, series)) return;
  startPilotWeekend(c, roundIdx);
  resolveDueVotes(c, roundIdx);
  // parc fermé dès les qualifications
  if (kind === 'quali' || kind === 'sq' || kind === 'race' || kind === 'sprint') lockPilotSetup(c, roundIdx);
}

/** qualifs à élimination (2006+) : Q1 18 min, Q2 15 min, Q3 12 min ; qualifs sprint 12/10/8 */
export function knockoutFor(c: Career, kind: SessionKind, n: number): SessionConfig['knockout'] {
  if ((kind !== 'quali' && kind !== 'sq') || c.year < 2006 || n < 14) return undefined;
  const durations = kind === 'quali' ? [1080, 900, 720] : [720, 600, 480];
  return { durations, keep: [n - Math.floor((n - 10) / 2), 10] };
}

/** séance du joueur (mode Manager : son écurie est engagée dans cette série) */
export function playsSeries(c: Career, series: SeriesId): boolean {
  if (c.mode === 'pilot') return pilotRaces(c, series);
  return c.mode === 'manager' && Boolean(c.manager) && !c.manager!.unemployed && playerSeries(c) === series;
}

export function makeSession(c: Career, roundIdx: number, kind: SessionKind, circuit: Circuit, autoDecide: boolean, opts: { background?: boolean; delegated?: boolean } = {}): Session {
  const ev = c.calendar[roundIdx];
  const managerMode = (c.mode === 'manager' && c.manager) || (c.mode === 'pilot' && c.pilot);
  const manager = c.mode === 'manager' && c.manager && !opts.background && playsSeries(c, 'f1');
  // parc fermé : les réglages sont figés dès les premières qualifications
  if (manager && (kind === 'quali' || kind === 'sq' || kind === 'race' || kind === 'sprint')) lockSetups(c, roundIdx);
  const pilotLive = c.mode === 'pilot' && !opts.background && playsSeries(c, 'f1');
  if (pilotLive) pilotWeekendStart(c, roundIdx, 'f1', kind);
  const cars = entrants(c, roundIdx, (Boolean(manager) || pilotLive) && !autoDecide);
  const isRace = kind === 'race' || kind === 'sprint';
  let grid: string[] | undefined;
  if (isRace) {
    const fromQuali = kind === 'sprint' ? sprintGridFrom(c) : c.weekend?.grid;
    const base = fromQuali?.length ? fromQuali : cars.sort((a, b) => b.rating + b.skill * 0.5 - (a.rating + a.skill * 0.5)).map((x) => x.driverId);
    // les pénalités de grille s'appliquent à la course du dimanche
    grid = kind === 'race' ? applyGridPenalties(base.filter((id) => cars.some((x) => x.driverId === id)), c.pendingGrid) : base.filter((id) => cars.some((x) => x.driverId === id));
    for (const x of cars) if (!grid.includes(x.driverId)) grid.push(x.driverId);
  }
  const cfg: SessionConfig = {
    kind, circuit, rules: c.rules, difficulty: c.difficulty, cars,
    grid,
    laps: kind === 'sprint' ? Math.max(15, Math.round(ev.laps / 3)) : ev.laps,
    duration: kind === 'quali' ? 1080 : kind === 'sq' ? 720 : 1800,
    seed: (c.rng ^ hashStr(`${c.year}-${roundIdx}-${kind}`)) >>> 0,
    rainChance: circuit.rain,
    style: c.character.style,
    autoDecide,
    knockout: knockoutFor(c, kind, cars.length),
    series: 'f1',
    noInterrupt: opts.background || opts.delegated,
    // modes Manager et Pilote : direction de course et commissaires gérés par l'IA (séries du joueur ou non)
    ...(managerMode ? { aiDirector: true, ...(manager ? { managedTeam: c.manager!.teamId, stewardsRelation: c.reputation.teams } : {}) } : {}),
    ...(pilotLive ? { stewardsRelation: c.reputation.teams } : {}),
    ...pilotConfig(c, 'f1', Boolean(opts.background))
  };
  return new Session(cfg);
}

function applyGridPenalties(order: string[], pen: Record<string, number>): string[] {
  const res = [...order];
  for (const [id, places] of Object.entries(pen)) {
    const i = res.indexOf(id);
    if (i < 0) continue;
    res.splice(i, 1);
    res.splice(Math.min(res.length, i + places), 0, id);
  }
  return res;
}

/**
 * Fin de séance : applique les réputations de la séance, enregistre les résultats
 * (grille après les qualifs, points après sprint/course) et prépare l'après-course.
 */
export function finishSession(c: Career, roundIdx: number, s: Session): SessionResultRow[] {
  const series = s.cfg.series ?? 'f1';
  if (series !== 'f1') return finishFeederSession(c, roundIdx, series, s);
  if (c.mode === 'manager' && c.manager) return playsSeries(c, 'f1') ? finishManagerSession(c, roundIdx, s) : finishBackgroundSession(c, roundIdx, s);
  if (c.mode === 'pilot' && c.pilot) return playsSeries(c, 'f1') ? finishPilotSession(c, roundIdx, s) : finishBackgroundSession(c, roundIdx, s);
  const kind = s.cfg.kind;
  // réputations accumulées pendant la séance (neutralisations, retards…)
  for (const e of s.repEvents) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
  s.repEvents = [];
  // décisions automatiques (séance simulée) et incidents expirés
  for (const inc of s.incidents) {
    if ((inc.status === 'auto' || inc.status === 'expired') && inc.decision && !c.log.some((l) => l.incidentId === inc.id)) {
      applyDecisionEffects(c, inc, inc.decision.responsible, inc.decision.penalty, true);
    }
  }
  // réclamations radio restées sans réponse
  const unanswered = s.unansweredComplaints();
  if (unanswered && c.difficulty !== 'exploration' && c.difficulty !== 'facile') applyRep(c, 'teams', -0.3 * unanswered, 'cause.radioIgnored', { n: unanswered });
  // convocations : à trancher après la course
  for (const inc of s.incidents.filter((i) => i.status === 'deferred')) {
    if (!inc.evidence.driverStatementA) s.requestStatements(inc.id);
    c.deferred.push(deepClone(inc));
  }

  const isRace = kind === 'race' || kind === 'sprint';
  const pts = kind === 'sprint' ? c.rules.sprintPoints : c.rules.points;
  const rows = s.results(isRace ? pts : [], kind === 'race' && c.rules.fastestLapPoint);
  c.weekend ??= { round: roundIdx, done: [] };
  if (!c.weekend.done.includes(kind)) c.weekend.done.push(kind);

  if (kind === 'quali') {
    c.weekend.grid = rows.filter((r) => r.status !== 'dsq').map((r) => r.driverId).concat(rows.filter((r) => r.status === 'dsq').map((r) => r.driverId));
    c.weekend.qualiTimes = Object.fromEntries(rows.map((r) => [r.driverId, r.bestLap]));
  }
  if (kind === 'sq') {
    c.weekend.sprintGrid = rows.filter((r) => r.status !== 'dsq').map((r) => r.driverId).concat(rows.filter((r) => r.status === 'dsq').map((r) => r.driverId));
  }
  if (kind === 'sprint') {
    c.calendar[roundIdx].sprintResult = rows;
    // 2021-2022 : l'arrivée du sprint fixe la grille de la course
    if (c.year <= 2022) c.weekend.grid = rows.map((r) => r.driverId);
  }
  if (kind === 'race' || kind === 'sprint') {
    // les fans jugent le spectacle : dépassements, et pas trop de course neutralisée
    const raceTime = Math.max(1, s.t);
    const neutralShare = s.neutralTime / raceTime;
    const perLap = s.overtakes / Math.max(1, s.cfg.laps);
    const w = kind === 'sprint' ? 0.5 : 1;
    if (perLap >= 0.4) applyRep(c, 'fans', 1.2 * w, 'cause.greatRace', { n: s.overtakes });
    else if (perLap < 0.15) applyRep(c, 'fans', -0.6 * w, 'cause.dullRace', { n: s.overtakes });
    if (neutralShare > 0.3) applyRep(c, 'fans', -1.2 * w, 'cause.tooMuchNeutral');
  }
  if (kind === 'race') {
    const decided = s.incidents.filter((i) => i.decision && i.status !== 'deferred');
    recordRace(c, roundIdx, rows, c.calendar[roundIdx].sprintResult);
    generateComplaints(c, decided as Incident[], roundIdx);
    pressAfterRace(c, s, roundIdx);
  }
  return rows;
}

/** Mode Manager : fin de séance du point de vue de l'écurie */
function finishManagerSession(c: Career, roundIdx: number, s: Session): SessionResultRow[] {
  const m = c.manager!;
  const kind = s.cfg.kind;
  for (const e of s.repEvents) if (e.mgr) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
  s.repEvents = [];
  const mine = new Set(c.lineup[m.teamId] ?? []);
  const circuitId = c.calendar[roundIdx].circuitId;
  // essais : chaque tour de mise au point affine les réglages (séance simulée : l'équipe règle seule)
  if (kind.startsWith('fp')) {
    for (const id of mine) {
      const laps = s.runLog.filter((r) => r.driverId === id).reduce((a, r) => a + r.laps, 0);
      if (s.cfg.autoDecide) autoSetup(c, id, circuitId, roundIdx, Math.max(laps, 18));
      for (const r of s.runLog.filter((x) => x.driverId === id && ['S', 'M', 'H'].includes(x.tyre))) m.tyreLaps[r.tyre] = (m.tyreLaps[r.tyre] ?? 0) + r.laps;
    }
  }
  // décisions des commissaires qui touchent l'écurie
  for (const inc of s.incidents) {
    if (!inc.decision || inc.type === 'crash') continue;
    const target = inc.decision.responsible === 'a' ? inc.a : inc.decision.responsible === 'b' ? inc.b : undefined;
    if (target && mine.has(target) && inc.decision.penalty !== 'none') {
      applyRep(c, 'teams', -0.4, 'cause.m.penalised', { a: s.codeOf(target), p: `pen.${inc.decision.penalty}` });
      if (['p10', 'dt', 'sg', 'dsq', 'grid5'].includes(inc.decision.penalty)) moraleDelta(c, target, -0.8, 'cause.m.harshPenalty');
      if (c.rules.licencePoints) licencePts(c, target, inc.decision.penalty);
    }
    if (inc.plea && inc.plea.teamId === m.teamId) {
      m.stewards.unshift({ year: c.year, round: roundIdx, incidentId: inc.id, kind: 'plea', ok: inc.plea.valid, type: inc.type, driverId: mine.has(inc.a) ? inc.a : inc.b ?? inc.a, penalty: inc.decision.penalty });
      if (m.stewards.length > 60) m.stewards.length = 60;
    }
    if (inc.decision.penalty === 'grid3' || inc.decision.penalty === 'grid5') {
      const id = target;
      if (id) c.pendingGrid[id] = (c.pendingGrid[id] ?? 0) + (inc.decision.penalty === 'grid3' ? 3 : 5);
    }
  }
  const isRace = kind === 'race' || kind === 'sprint';
  const pts = kind === 'sprint' ? c.rules.sprintPoints : c.rules.points;
  const rows = s.results(isRace ? pts : [], kind === 'race' && c.rules.fastestLapPoint);
  c.weekend ??= { round: roundIdx, done: [] };
  if (!c.weekend.done.includes(kind)) c.weekend.done.push(kind);
  if (kind === 'quali') {
    c.weekend.grid = rows.filter((r) => r.status !== 'dsq').map((r) => r.driverId).concat(rows.filter((r) => r.status === 'dsq').map((r) => r.driverId));
    c.weekend.qualiTimes = Object.fromEntries(rows.map((r) => [r.driverId, r.bestLap]));
  }
  if (kind === 'sq') c.weekend.sprintGrid = rows.filter((r) => r.status !== 'dsq').map((r) => r.driverId).concat(rows.filter((r) => r.status === 'dsq').map((r) => r.driverId));
  if (kind === 'sprint') {
    c.calendar[roundIdx].sprintResult = rows;
    if (c.year <= 2022) c.weekend.grid = rows.map((r) => r.driverId);
  }
  if (kind === 'race' || kind === 'sprint') {
    // décisions révisables : sanctions contre nous, ou adversaire blanchi dans un incident avec nous
    const rev = s.incidents.filter((i) => i.decision && i.type !== 'crash' && (mine.has(i.a) || (i.b ? mine.has(i.b) : false))).map((i) => deepClone(i));
    if (!m.review || m.review.roundIdx !== roundIdx) m.review = { roundIdx, incidents: [] };
    m.review.incidents.push(...rev);
  }
  if (kind === 'race') {
    recordRace(c, roundIdx, rows, c.calendar[roundIdx].sprintResult);
    managerAfterRace(c, roundIdx, rows, damageCost(c, s.incidents));
  }
  return rows;
}

/** Mode Pilote : fin de séance du point de vue du pilote (F1) */
function finishPilotSession(c: Career, roundIdx: number, s: Session): SessionResultRow[] {
  const kind = s.cfg.kind;
  pilotSessionEffects(c, roundIdx, s);
  const isRace = kind === 'race' || kind === 'sprint';
  const pts = kind === 'sprint' ? c.rules.sprintPoints : c.rules.points;
  const rows = s.results(isRace ? pts : [], kind === 'race' && c.rules.fastestLapPoint);
  c.weekend ??= { round: roundIdx, done: [] };
  if (!c.weekend.done.includes(kind)) c.weekend.done.push(kind);
  const order = rows.filter((r) => r.status !== 'dsq').map((r) => r.driverId).concat(rows.filter((r) => r.status === 'dsq').map((r) => r.driverId));
  if (kind === 'quali') { c.weekend.grid = order; c.weekend.qualiTimes = Object.fromEntries(rows.map((r) => [r.driverId, r.bestLap])); }
  if (kind === 'sq') c.weekend.sprintGrid = order;
  if (kind === 'sprint') {
    c.calendar[roundIdx].sprintResult = rows;
    if (c.year <= 2022) c.weekend.grid = rows.map((r) => r.driverId);
  }
  pilotResultStats(c, kind, rows, s);
  if (kind === 'race') {
    recordRace(c, roundIdx, rows, c.calendar[roundIdx].sprintResult);
    pilotAfterRace(c, roundIdx, rows, pilotCrashed(c, s));
  }
  return rows;
}

const pilotCrashed = (c: Career, s: Session) => s.incidents.some((i) => i.type === 'crash' && i.a === c.pilot?.driverId);

/** réputations des choix en piste, réglages, décisions des commissaires (toutes séries) */
function pilotSessionEffects(c: Career, roundIdx: number, s: Session) {
  const p = c.pilot!;
  const kind = s.cfg.kind;
  for (const e of s.repEvents) if (e.mgr) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
  s.repEvents = [];
  const me = p.driverId;
  const circuitId = c.calendar[roundIdx].circuitId;
  if (kind.startsWith('fp')) {
    const laps = s.runLog.filter((r) => r.driverId === me).reduce((a, r) => a + r.laps, 0);
    if (s.cfg.autoDecide) autoSetup(c, me, circuitId, roundIdx, Math.max(laps, 16));
    for (const r of s.runLog.filter((x) => x.driverId === me && ['S', 'M', 'H'].includes(x.tyre))) p.tyreLaps[r.tyre] = (p.tyreLaps[r.tyre] ?? 0) + r.laps;
    gainXp(c, 2 + Math.min(3, Math.round(laps / 8)));
  }
  for (const inc of s.incidents) {
    if (!inc.decision || inc.type === 'crash') continue;
    const target = inc.decision.responsible === 'a' ? inc.a : inc.decision.responsible === 'b' ? inc.b : undefined;
    if (target && (inc.decision.penalty === 'grid3' || inc.decision.penalty === 'grid5')) c.pendingGrid[target] = (c.pendingGrid[target] ?? 0) + (inc.decision.penalty === 'grid3' ? 3 : 5);
    if (target !== me || inc.decision.penalty === 'none') continue;
    applyRep(c, 'teams', -0.6, 'cause.p.penalised', { p: `pen.${inc.decision.penalty}` });
    if (['p10', 'dt', 'sg', 'dsq', 'grid5'].includes(inc.decision.penalty)) applyRep(c, 'fia', -0.6, 'cause.p.costlyPenalty', { p: `pen.${inc.decision.penalty}` });
    if (c.rules.licencePoints && s.cfg.series !== 'f2' && s.cfg.series !== 'f3') licencePts(c, me, inc.decision.penalty);
  }
  recordMoments(c, roundIdx, s.momentLog, s.pilotRel);
  s.momentLog = [];
  s.pilotRel = { mate: 0, factory: 0 };
}

/** statistiques et expérience du joueur après des qualifs ou une course */
function pilotResultStats(c: Career, kind: SessionKind, rows: SessionResultRow[], s: Session) {
  const p = c.pilot!;
  const me = rows.find((r) => r.driverId === p.driverId);
  if (!me) return;
  const mates = matesOf(c);
  const mateRows = rows.filter((r) => mates.includes(r.driverId));
  if (kind === 'quali' || kind === 'sq') {
    const pole = me.pos === 1 && me.bestLap > 0;
    if (pole && kind === 'quali') p.season.poles++;
    gainXp(c, 2 + (mateRows.every((r) => r.pos > me.pos) ? 1 : 0) + (pole ? 2 : 0));
    return;
  }
  if (kind !== 'race' && kind !== 'sprint') return;
  const ok = me.status === 'ok';
  const grid = (s.carOf(p.driverId)?.gridPos ?? me.pos - 1) + 1;
  p.season.starts++;
  p.season.points += me.points;
  if (ok && me.pos === 1) p.season.wins++;
  if (ok && me.pos <= 3) p.season.podiums++;
  if (!ok) p.season.dnf++;
  if (ok && (!p.season.best || me.pos < p.season.best)) p.season.best = me.pos;
  if (ok) p.season.gained += grid - me.pos;
  if (kind === 'race' && ok && mateRows.length) {
    if (mateRows.every((r) => r.status !== 'ok' || r.pos > me.pos)) p.season.mateAhead++;
    else p.season.mateBehind++;
  }
  gainXp(c, (kind === 'race' ? 4 : 2) + Math.min(5, Math.round(me.points / 4)) + (ok && me.pos === 1 ? 3 : ok && me.pos <= 3 ? 2 : 0) + (ok ? Math.min(3, Math.max(0, Math.round((grid - me.pos) / 2))) : 0));
}

/** Une interview si une décision marquante a eu lieu */
function pressAfterRace(c: Career, s: Session, roundIdx: number) {
  const big = s.incidents.find((i) => i.decision && ['p10', 'dt', 'sg', 'dsq'].includes(i.decision.penalty));
  if (!big) return;
  const team = s.carOf(big.decision!.responsible === 'b' ? big.b : big.a)?.teamId;
  addMail(c, {
    from: 'Presse internationale', fromRole: 'role.media', kind: 'media', teamId: team,
    subjectKey: 'mail.interview.subject', bodyKey: 'mail.interview.body',
    params: { gp: c.calendar[roundIdx].name, a: driverName(c, big.decision!.responsible === 'b' ? big.b! : big.a) },
    choices: [
      { id: 'defend', labelKey: 'mail.choice.defend' },
      { id: 'admit', labelKey: 'mail.choice.admit' },
      { id: 'nocomment', labelKey: 'mail.choice.nocomment' }
    ],
    action: { type: 'interview' }
  });
}

/** Séance entièrement simulée sans interface (utilisé pour « Simuler » et dans les tests) */
export function simulateSession(c: Career, roundIdx: number, kind: SessionKind, circuit: Circuit, opts: { background?: boolean; delegated?: boolean } = {}): { session: Session; rows: SessionResultRow[] | null } {
  const s = makeSession(c, roundIdx, kind, circuit, true, opts);
  s.runToEnd();
  if (s.interrupt) return { session: s, rows: null };
  return { session: s, rows: finishSession(c, roundIdx, s) };
}

/** F1 en arrière-plan (mode Manager, le joueur dirige une écurie de F2 / F3 ou cherche un poste) */
function finishBackgroundSession(c: Career, roundIdx: number, s: Session): SessionResultRow[] {
  const kind = s.cfg.kind;
  s.repEvents = [];
  const isRace = kind === 'race' || kind === 'sprint';
  const pts = kind === 'sprint' ? c.rules.sprintPoints : c.rules.points;
  const rows = s.results(isRace ? pts : [], kind === 'race' && c.rules.fastestLapPoint);
  c.weekend ??= { round: roundIdx, done: [] };
  if (!c.weekend.done.includes(kind)) c.weekend.done.push(kind);
  const order = rows.filter((r) => r.status !== 'dsq').map((r) => r.driverId).concat(rows.filter((r) => r.status === 'dsq').map((r) => r.driverId));
  if (kind === 'quali') { c.weekend.grid = order; c.weekend.qualiTimes = Object.fromEntries(rows.map((r) => [r.driverId, r.bestLap])); }
  if (kind === 'sq') c.weekend.sprintGrid = order;
  if (kind === 'sprint') {
    c.calendar[roundIdx].sprintResult = rows;
    if (c.year <= 2022) c.weekend.grid = rows.map((r) => r.driverId);
  }
  if (kind === 'race') recordRace(c, roundIdx, rows, c.calendar[roundIdx].sprintResult);
  return rows;
}

// ------------------------------------------------------------------ week-end à plusieurs séries

export interface WeekendSlot { series: SeriesId; kind: SessionKind; day: 0 | 1 | 2; at: number; key: string }

type Slot = [0 | 1 | 2, number];
/** horaires (jour, moment de la journée) des séances de F1 selon le format du week-end */
function f1Time(year: number, sprint: boolean, k: SessionKind): Slot {
  const table: Record<string, Slot> = !sprint
    ? { fp1: [0, 0.3], fp2: [0, 0.7], fp3: [1, 0.3], quali: [1, 0.7], race: [2, 0.7] }
    : year <= 2022
      ? { fp1: [0, 0.3], quali: [0, 0.7], fp2: [1, 0.3], sprint: [1, 0.6], race: [2, 0.7] }
      : year === 2023
        ? { fp1: [0, 0.3], quali: [0, 0.7], sq: [1, 0.3], sprint: [1, 0.6], race: [2, 0.7] }
        : { fp1: [0, 0.3], sq: [0, 0.7], sprint: [1, 0.35], quali: [1, 0.7], race: [2, 0.7] };
  return table[k] ?? [2, 0.7];
}
/** la F3 ouvre chaque journée, la F2 suit, la F1 termine */
function feederTime(s: FeederId, k: SessionKind, sprint: boolean): Slot {
  const base = s === 'f3' ? 0.1 : 0.2;
  if (k === 'fp1') return [0, base];
  if (k === 'quali') return [0, base + 0.3];
  if (k === 'sprint') return [1, s === 'f2' && sprint ? 0.5 : base];
  return [2, base];
}

/** Programme du week-end : les séances de toutes les séries présentes, dans l'ordre (vendredi → dimanche) */
export function weekendSchedule(c: Career, roundIdx: number, only?: SeriesId[]): WeekendSlot[] {
  const ev = c.calendar[roundIdx];
  if (!ev) return [];
  const slots: WeekendSlot[] = [];
  const keep = (s: SeriesId) => !only || only.includes(s);
  if (keep('f1')) for (const k of sessionsFor(c, roundIdx)) { const [day, at] = f1Time(c.year, ev.sprint, k); slots.push({ series: 'f1', kind: k, day, at, key: `f1:${k}` }); }
  for (const s of FEEDERS) {
    if (!keep(s) || !hostsSeries(c, s, roundIdx)) continue;
    for (const k of feederSessionsFor()) { const [day, at] = feederTime(s, k, ev.sprint); slots.push({ series: s, kind: k, day, at, key: `${s}:${k}` }); }
  }
  return slots.sort((a, b) => a.day - b.day || a.at - b.at);
}

export function slotDone(c: Career, slot: { series: SeriesId; kind: SessionKind }): boolean {
  if (slot.series === 'f1') return Boolean(c.weekend?.done.includes(slot.kind));
  return Boolean(c.weekend?.feeder?.[slot.series]?.done.includes(slot.kind));
}

/** séances que le joueur vit lui-même (Directeur : toutes ; Manager : celles de son écurie) */
export function playerSchedule(c: Career, roundIdx: number): WeekendSlot[] {
  if (c.mode === 'pilot' && c.pilot) return pilotRaces(c, pilotSeries(c)) ? weekendSchedule(c, roundIdx, [pilotSeries(c)]) : [];
  if (c.mode !== 'manager' || !c.manager) return weekendSchedule(c, roundIdx);
  if (c.manager.unemployed) return [];
  return weekendSchedule(c, roundIdx, [playerSeries(c)]);
}

/** Crée la séance d'une série (F1 ou F2/F3) */
export function makeSeriesSession(c: Career, roundIdx: number, series: SeriesId, kind: SessionKind, circuit: Circuit, autoDecide: boolean, opts: { background?: boolean; delegated?: boolean } = {}): Session {
  if (series === 'f1') return makeSession(c, roundIdx, kind, circuit, autoDecide, opts);
  return makeFeederSession(c, roundIdx, series, kind, circuit, autoDecide, opts);
}

export function simulateSeriesSession(c: Career, roundIdx: number, series: SeriesId, kind: SessionKind, circuit: Circuit, opts: { background?: boolean; delegated?: boolean } = {}): { session: Session; rows: SessionResultRow[] | null } {
  const s = makeSeriesSession(c, roundIdx, series, kind, circuit, true, opts);
  s.runToEnd();
  if (s.interrupt) return { session: s, rows: null };
  return { session: s, rows: finishSession(c, roundIdx, s) };
}

/** Voitures d'une série de formation */
export function feederEntrants(c: Career, series: FeederId, roundIdx: number, managed = false): CarInput[] {
  const cars: CarInput[] = [];
  const lineup = c.feeder?.lineup ?? {};
  for (const team of teamsOf(c, series)) {
    for (const id of lineup[team.id] ?? []) {
      const d = c.drivers[id];
      if (!d) continue;
      const mine = c.manager?.teamId === team.id && !c.manager.unemployed;
      cars.push({
        driverId: d.id, teamId: team.id, code: d.code, color: team.color,
        rating: teamRating(c, team.id, roundIdx), skill: d.skill,
        aggression: (AGGR[d.temperament] ?? 1) * 1.05, popularity: d.popularity,
        ...(mine ? { managed, perfOffset: perfOffset(c, d.id, roundIdx) } : {}),
        ...pilotCarFields(c, d.id, team.id, roundIdx, managed)
      });
    }
  }
  return cars;
}

/** Séance de F2 / F3 : essais 45 min, qualifs 30 min, sprint (10 premiers inversés), course principale */
export function makeFeederSession(c: Career, roundIdx: number, series: FeederId, kind: SessionKind, circuit: Circuit, autoDecide: boolean, opts: { background?: boolean; delegated?: boolean } = {}): Session {
  const managerMode = (c.mode === 'manager' && c.manager) || (c.mode === 'pilot' && c.pilot);
  const mine = c.mode === 'manager' && c.manager && !opts.background && playsSeries(c, series);
  if (mine && (kind === 'quali' || kind === 'race' || kind === 'sprint')) lockSetups(c, roundIdx);
  const pilotLive = c.mode === 'pilot' && !opts.background && playsSeries(c, series);
  if (pilotLive) pilotWeekendStart(c, roundIdx, series, kind);
  const cars = feederEntrants(c, series, roundIdx, (Boolean(mine) || pilotLive) && !autoDecide);
  const st = c.weekend?.feeder?.[series];
  let grid: string[] | undefined;
  if (kind === 'race' || kind === 'sprint') {
    const quali = st?.grid?.length ? st.grid : [...cars].sort((a, b) => b.rating + b.skill * 0.5 - (a.rating + a.skill * 0.5)).map((x) => x.driverId);
    const base = kind === 'sprint' ? (st?.sprintGrid?.length ? st.sprintGrid : reverseTop10(quali)) : quali;
    const present = base.filter((id) => cars.some((x) => x.driverId === id));
    grid = kind === 'race' ? applyGridPenalties(present, c.pendingGrid) : present;
    for (const x of cars) if (!grid.includes(x.driverId)) grid.push(x.driverId);
  }
  const cfg: SessionConfig = {
    kind, circuit, rules: feederRules(c, series), difficulty: c.difficulty, cars, grid,
    laps: kind === 'race' || kind === 'sprint' ? feederLaps(circuit, series, kind) : 0,
    duration: kind === 'quali' ? 1800 : 2700,
    seed: (c.rng ^ hashStr(`${c.year}-${roundIdx}-${series}-${kind}`)) >>> 0,
    rainChance: circuit.rain,
    style: c.character.style,
    autoDecide,
    series,
    paceFactor: SERIES_PACE[series],
    incidentRate: SERIES_INCIDENTS[series],
    noInterrupt: opts.background || opts.delegated,
    ...(managerMode ? { aiDirector: true, ...(mine ? { managedTeam: c.manager!.teamId, stewardsRelation: c.reputation.teams } : {}) } : {}),
    ...(pilotLive ? { stewardsRelation: c.reputation.teams } : {}),
    ...pilotConfig(c, series, Boolean(opts.background))
  };
  return new Session(cfg);
}

/** Fin de séance F2 / F3 : grilles, points, effets selon le mode */
export function finishFeederSession(c: Career, roundIdx: number, series: FeederId, s: Session): SessionResultRow[] {
  const kind = s.cfg.kind;
  const rules = feederRules(c, series);
  c.weekend ??= { round: roundIdx, done: [] };
  const fw = (c.weekend.feeder ??= {});
  const st = (fw[series] ??= { done: [] });
  if (c.mode === 'manager' && c.manager) {
    if (playsSeries(c, series)) managerFeederEffects(c, roundIdx, s);
    else s.repEvents = [];
  } else if (c.mode === 'pilot' && c.pilot) {
    if (playsSeries(c, series)) pilotSessionEffects(c, roundIdx, s);
    else s.repEvents = [];
  } else {
    // mode Directeur : mêmes effets qu'en F1, en plus faible (séries moins exposées) ;
    // séance confiée à l'adjoint : seules ses erreurs comptent
    const delegated = Boolean(s.cfg.autoDecide && s.cfg.noInterrupt);
    withRepScale(SERIES_REP[series], () => directorFeederEffects(c, s), delegated);
  }
  const isRace = kind === 'race' || kind === 'sprint';
  const rows = s.results(isRace ? (kind === 'sprint' ? rules.sprintPoints : rules.points) : [], isRace);
  if (!st.done.includes(kind)) st.done.push(kind);
  const order = rows.filter((r) => r.status !== 'dsq').map((r) => r.driverId).concat(rows.filter((r) => r.status === 'dsq').map((r) => r.driverId));
  if (kind === 'quali') {
    st.grid = order;
    st.sprintGrid = reverseTop10(order);
    st.pole = rows.find((r) => r.status === 'ok' && r.bestLap > 0)?.driverId;
  }
  if (kind === 'sprint') recordFeederRace(c, series, roundIdx, 'sprint', rows);
  if (kind === 'race') recordFeederRace(c, series, roundIdx, 'race', rows, st.pole, st.grid);
  if (c.mode === 'pilot' && c.pilot && playsSeries(c, series)) {
    if (kind === 'quali' && st.pole === c.pilot.driverId) c.pilot.season.poles++;
    pilotResultStats(c, kind === 'quali' ? 'sq' : kind, rows, s);
    if (kind === 'race') pilotAfterRace(c, roundIdx, rows, pilotCrashed(c, s));
  } else if (kind === 'race' && playsSeries(c, series)) managerAfterRace(c, roundIdx, rows, damageCost(c, s.incidents));
  return rows;
}

/** Directeur : réputations de la séance, décisions automatiques, convocations tranchées sur place */
function directorFeederEffects(c: Career, s: Session) {
  const kind = s.cfg.kind;
  for (const e of s.repEvents) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
  s.repEvents = [];
  for (const inc of s.incidents) {
    // pas de convocation après coup en F2 / F3 : l'adjoint tranche au règlement
    if ((inc.status === 'deferred' || inc.status === 'pending') && inc.type !== 'crash') s.deputyDecide(inc.id);
    if ((inc.status === 'auto' || inc.status === 'expired') && inc.decision && !c.log.some((l) => l.incidentId === inc.id)) {
      applyDecisionEffects(c, inc, inc.decision.responsible, inc.decision.penalty, true);
    }
  }
  if (kind === 'race' || kind === 'sprint') {
    const raceTime = Math.max(1, s.t);
    const perLap = s.overtakes / Math.max(1, s.cfg.laps);
    const w = kind === 'sprint' ? 0.5 : 1;
    if (perLap >= 0.45) applyRep(c, 'fans', 0.8 * w, 'cause.greatRace', { n: s.overtakes });
    else if (perLap < 0.12) applyRep(c, 'fans', -0.4 * w, 'cause.dullRace', { n: s.overtakes });
    if (s.neutralTime / raceTime > 0.3) applyRep(c, 'fans', -0.8 * w, 'cause.tooMuchNeutral');
  }
}

/** Manager en F2 / F3 : réglages, commissaires, révision possible (mêmes règles qu'en F1) */
function managerFeederEffects(c: Career, roundIdx: number, s: Session) {
  const m = c.manager!;
  const kind = s.cfg.kind;
  for (const e of s.repEvents) if (e.mgr) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
  s.repEvents = [];
  const mine = new Set(rosterOf(c, m.teamId));
  const circuitId = c.calendar[roundIdx].circuitId;
  if (kind.startsWith('fp')) {
    for (const id of mine) {
      const laps = s.runLog.filter((r) => r.driverId === id).reduce((a, r) => a + r.laps, 0);
      if (s.cfg.autoDecide) autoSetup(c, id, circuitId, roundIdx, Math.max(laps, 16));
      for (const r of s.runLog.filter((x) => x.driverId === id && ['S', 'M', 'H'].includes(x.tyre))) m.tyreLaps[r.tyre] = (m.tyreLaps[r.tyre] ?? 0) + r.laps;
    }
  }
  for (const inc of s.incidents) {
    if (!inc.decision || inc.type === 'crash') continue;
    const target = inc.decision.responsible === 'a' ? inc.a : inc.decision.responsible === 'b' ? inc.b : undefined;
    if (target && mine.has(target) && inc.decision.penalty !== 'none') {
      applyRep(c, 'teams', -0.4, 'cause.m.penalised', { a: s.codeOf(target), p: `pen.${inc.decision.penalty}` });
      if (['p10', 'dt', 'sg', 'dsq', 'grid5'].includes(inc.decision.penalty)) moraleDelta(c, target, -0.8, 'cause.m.harshPenalty');
    }
    if (inc.plea && inc.plea.teamId === m.teamId) {
      m.stewards.unshift({ year: c.year, round: roundIdx, incidentId: inc.id, kind: 'plea', ok: inc.plea.valid, type: inc.type, driverId: mine.has(inc.a) ? inc.a : inc.b ?? inc.a, penalty: inc.decision.penalty });
      if (m.stewards.length > 60) m.stewards.length = 60;
    }
    if (target && (inc.decision.penalty === 'grid3' || inc.decision.penalty === 'grid5')) c.pendingGrid[target] = (c.pendingGrid[target] ?? 0) + (inc.decision.penalty === 'grid3' ? 3 : 5);
  }
  if (kind === 'race' || kind === 'sprint') {
    const rev = s.incidents.filter((i) => i.decision && i.type !== 'crash' && (mine.has(i.a) || (i.b ? mine.has(i.b) : false))).map((i) => deepClone(i));
    if (!m.review || m.review.roundIdx !== roundIdx) m.review = { roundIdx, incidents: [] };
    m.review.incidents.push(...rev);
  }
}

/**
 * Séances restantes du week-end : simulées (mode Manager : les autres séries en arrière-plan ;
 * Directeur : séances support non dirigées, confiées à l'adjoint).
 */
export function simulateRemaining(c: Career, roundIdx: number, circuit: Circuit, opts: { exceptPlayer?: boolean; series?: SeriesId[] } = {}) {
  const manager = (c.mode === 'manager' && c.manager) || (c.mode === 'pilot' && c.pilot);
  for (const slot of weekendSchedule(c, roundIdx, opts.series)) {
    if (slotDone(c, slot)) continue;
    if (opts.exceptPlayer && manager && playsSeries(c, slot.series)) continue;
    const background = Boolean(manager) && !playsSeries(c, slot.series);
    const r = simulateSeriesSession(c, roundIdx, slot.series, slot.kind, circuit, { background, delegated: !background });
    if (!r.rows) { r.session.interrupt = false; r.session.runToEnd(); finishSession(c, roundIdx, r.session); }
  }
}

