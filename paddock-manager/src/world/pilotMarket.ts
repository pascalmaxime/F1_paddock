// Mode Pilote : marché des volants (F3, F2, F1).
// Ta cote monte avec tes résultats ; les écuries t'approchent, tu peux postuler (même plus bas pour te
// relancer) ou passer par ton agent. Chaque offre se négocie : salaire, primes, durée et statut dans l'équipe.
// La F1 exige une super licence (40 points, gagnés surtout en F2 et en F3).
import type { AgentMission, Career, PilotBonus, SeatApplication, SeatOffer, SeriesId, Team, TeamRole } from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp, uid } from '../lib/util';
import { addMail } from './mails';
import { applyRep } from './reputation';
import { teamPrestige, seriesRounds } from './manager';
import { seriesName, seriesOfTeam, teamsOf, rosterOf } from './feeder';
import {
  AGENT_NAME, dropPilot, expectedDriverPos, makeObjectives, pilotDriver, pilotSkill, placePilot, seatBonus, seatSalary,
  syncPilot, teamExpectedRank
} from './pilot';

const rngFor = (c: Career, salt: string) => new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-seat-${salt}`)) >>> 0);
export const SERIES_ORDER: SeriesId[] = ['f3', 'f2', 'f1'];
export const LICENCE_POINTS = 40;

// ------------------------------------------------------------------ chiffres d'un baquet

/** cote nécessaire pour qu'une écurie te prenne au sérieux */
export function seatNeed(c: Career, teamId: string): number {
  const p = teamPrestige(c, teamId);
  const s = seriesOfTeam(c, teamId);
  if (s === 'f1') return Math.round(p * 0.72 + 15);
  if (s === 'f2') return Math.round(p * 0.45 + 12);
  return Math.round(p * 0.35 + 6);
}

export function seatReach(c: Career, teamId: string, boost = 0): 'easy' | 'ok' | 'hard' | 'out' {
  const gap = (c.pilot?.cote ?? 30) + boost - seatNeed(c, teamId);
  if (!licenceOk(c, teamId)) return 'out';
  return gap >= 8 ? 'easy' : gap >= 0 ? 'ok' : gap >= -6 ? 'hard' : 'out';
}

/** la F1 demande une super licence (une dérogation reste possible à partir de 30 points) */
export function licenceOk(c: Career, teamId: string, derogation = false): boolean {
  if (seriesOfTeam(c, teamId) !== 'f1') return true;
  const sl = pilotDriver(c)?.superLicence ?? 0;
  // dérogation : seulement pour un pilote en bons termes avec la FIA (jauge FIA du mode Pilote)
  return sl >= LICENCE_POINTS || (derogation && sl >= 30 && (c.reputation.teams ?? 60) >= 45);
}

/** popularité : un pilote suivi attire des sponsors, les écuries paient un peu plus (jauge Fans) */
export function fanFactor(c: Career): number {
  return 1 + clamp(((c.reputation.fans ?? 50) - 50) / 200, -0.1, 0.2);
}

/** en F1, l'écurie doit être prête à remplacer l'un de ses pilotes par toi */
export function teamHasRoom(c: Career, teamId: string): boolean {
  if (seriesOfTeam(c, teamId) !== 'f1') return true;
  const p = c.pilot!;
  const ids = rosterOf(c, teamId).filter((id) => id !== p.driverId);
  if (ids.length < 2) return true;
  const value = (id: string) => {
    const d = c.drivers[id];
    if (!d) return 0;
    const age = c.year + 1 - d.birthYear;
    return d.skill - (age >= 34 ? 4 : 0) + (d.popularity - 50) / 25;
  };
  const weakest = Math.min(...ids.map(value));
  const mine = pilotSkill(p.attrs) + (p.cote - seatNeed(c, teamId)) * 0.3;
  return mine >= weakest - 4;
}

/** victoires, podiums et chance de titre attendus pour un pilote de l'écurie */
function outlook(c: Career, teamId: string): { wins: number; podiums: number; title: number } {
  const s = seriesOfTeam(c, teamId);
  const r = teamExpectedRank(c, teamId);
  const races = s === 'f1' ? c.calendar.length : Math.max(6, seriesRounds(c, s).length) * 2;
  const win = s === 'f1' ? [0.22, 0.13, 0.07, 0.035, 0.015, 0.008] : [0.12, 0.1, 0.09, 0.08, 0.07, 0.06, 0.05, 0.04, 0.03];
  const pod = s === 'f1' ? [0.6, 0.42, 0.25, 0.13, 0.06, 0.03, 0.015] : [0.3, 0.27, 0.24, 0.21, 0.18, 0.15, 0.12, 0.1, 0.08];
  const title = s === 'f1' ? [0.3, 0.14, 0.05, 0.02, 0.005] : [0.18, 0.13, 0.1, 0.08, 0.06, 0.05, 0.04];
  return { wins: races * (win[r - 1] ?? 0.004), podiums: races * (pod[r - 1] ?? 0.008), title: title[r - 1] ?? 0.002 };
}

/** coût annuel probable d'un contrat pour l'écurie */
export function seatCost(c: Career, teamId: string, salary: number, bonus: PilotBonus, role: TeamRole): number {
  const o = outlook(c, teamId);
  const base = seatSalary(c, teamId);
  const rolePremium = role === 'n1' ? base * 0.25 : role === 'n2' ? -base * 0.08 : 0;
  return Math.round(salary + bonus.win * o.wins + bonus.podium * o.podiums + bonus.title * o.title + rolePremium);
}

/** plafond (caché) : ce que l'écurie est prête à mettre sur toi */
export function seatMax(c: Career, teamId: string, boost = 0): number {
  const gap = (c.pilot?.cote ?? 30) + boost - seatNeed(c, teamId);
  const base = seatCost(c, teamId, seatSalary(c, teamId), seatBonus(c, teamId), 'equal');
  return Math.round(base * clamp(0.85 + gap / 40, 0.7, 1.7) * fanFactor(c));
}

/** fourchette de salaire affichée */
export function seatSalaryRange(c: Career, teamId: string): [number, number] {
  const b = seatSalary(c, teamId);
  return [Math.round(b * 0.7 / 5) * 5, Math.round(b * 1.3 / 5) * 5];
}

export function agentFee(s: SeriesId): number {
  return s === 'f1' ? 120 : s === 'f2' ? 20 : 8;
}

/** statut proposé selon l'écart de niveau avec l'autre pilote */
function roleFor(c: Career, teamId: string, keen: number): TeamRole {
  if (seriesOfTeam(c, teamId) !== 'f1') return 'equal';
  const r = teamExpectedRank(c, teamId);
  if (r <= 3 && keen < 0.75) return 'n2';
  return keen > 0.92 ? 'n1' : 'equal';
}

export function moveKindSeat(c: Career, teamId: string): 'up' | 'same' | 'down' {
  const a = SERIES_ORDER.indexOf(c.pilot?.series ?? 'f3');
  const b = SERIES_ORDER.indexOf(seriesOfTeam(c, teamId));
  return b > a ? 'up' : b < a ? 'down' : 'same';
}

// ------------------------------------------------------------------ offres

function offerFrom(c: Career, team: Team, source: SeatOffer['source'], start: SeatOffer['start'], rng: Rng, opts: { boost?: number; salary?: number; years?: number; role?: TeamRole } = {}): SeatOffer {
  const p = c.pilot!;
  const max = seatMax(c, team.id, opts.boost ?? 0);
  const gap = p.cote + (opts.boost ?? 0) - seatNeed(c, team.id);
  const keen = clamp(0.45 + gap / 30 + rng.gauss(0, 0.08), 0.1, 1);
  const role = opts.role ?? roleFor(c, team.id, keen);
  const bonus = seatBonus(c, team.id);
  const bonusCost = seatCost(c, team.id, 0, bonus, role);
  const salary = opts.salary ?? Math.max(Math.round(seatSalary(c, team.id) * 0.55 / 5) * 5, Math.round(((max - bonusCost) * (0.78 + keen * 0.12)) / 5) * 5);
  const s = seriesOfTeam(c, team.id);
  const years = opts.years ?? (s !== 'f1' ? 1 : keen > 0.7 ? 3 : keen > 0.45 ? 2 : 1);
  const signing = keen > 0.82 ? Math.round(salary * 0.12 / 5) * 5 : 0;
  const n = c.calendar.length;
  return {
    id: uid('seat'), teamId: team.id, source, start, years, salary, bonus, role,
    objectives: makeObjectives(c, team.id, role, salary), signing, state: 'open',
    year: c.year, round: c.round, expires: start === 'now' ? Math.min(n, c.round + 2) : n,
    max, patience: (keen > 0.6 ? 2 : 1) + (source === 'agent' ? 1 : 0), keen, log: [{ who: 'team', key: 'pmk.log.first' }]
  };
}

function offerMail(c: Career, o: SeatOffer, subjectKey: string, bodyKey: string, extra: Record<string, string | number> = {}) {
  const t = c.teams[o.teamId];
  addMail(c, {
    from: t?.principal ?? t?.name ?? o.teamId, fromRole: 'role.teamPrincipal', teamId: o.teamId, kind: 'team', subjectKey, bodyKey,
    params: { team: t?.name ?? '', series: seriesName(seriesOfTeam(c, o.teamId), c.year), salary: o.salary, years: o.years, role: `pil.role.${o.role}`, start: o.start === 'now' ? 'pmk.start.now' : 'pmk.start.next', ...extra },
    action: { type: 'goto', data: { screen: 'pmarket' } }
  });
}

const hasOfferFrom = (c: Career, teamId: string) => c.pilot!.offers.some((o) => o.teamId === teamId && o.state === 'open');
/** l'écurie a déjà dit non (ou s'est retirée) cette saison */
function closedDoor(c: Career, teamId: string): boolean {
  const p = c.pilot!;
  return p.applications.some((a) => a.teamId === teamId && a.status === 'rejected' && a.year === c.year) || p.offers.some((o) => o.teamId === teamId && o.year === c.year && (o.state === 'withdrawn' || o.state === 'refused'));
}

/** contre-proposition : l'écurie accepte, fait un pas, donne sa dernière offre ou se retire */
export function counterSeatOffer(c: Career, offerId: string, ask: { salary: number; years: number; role: TeamRole; bonus: PilotBonus }): 'accepted' | 'counter' | 'final' | 'walkaway' | 'invalid' {
  const p = c.pilot!;
  const o = p.offers.find((x) => x.id === offerId);
  if (!o || o.state !== 'open') return 'invalid';
  const s = seriesOfTeam(c, o.teamId);
  if (s !== 'f1' && ask.role !== 'equal') ask = { ...ask, role: 'equal' };
  // statut de n°1 dans une grosse écurie : il faut vraiment être une star
  const n1Block = ask.role === 'n1' && teamExpectedRank(c, o.teamId) <= 3 && p.cote < seatNeed(c, o.teamId) + 10;
  const cost = seatCost(c, o.teamId, ask.salary, ask.bonus, ask.role) + (ask.years > o.years && o.keen < 0.5 ? Math.round(seatSalary(c, o.teamId) * 0.15) : 0) + (n1Block ? seatSalary(c, o.teamId) : 0);
  o.log.push({ who: 'me', key: 'pmk.log.ask', params: { salary: ask.salary, years: ask.years, role: `pil.role.${ask.role}` } });
  if (cost <= o.max) {
    o.salary = ask.salary; o.years = ask.years; o.bonus = { ...ask.bonus }; o.role = ask.role;
    o.objectives = makeObjectives(c, o.teamId, o.role, o.salary);
    if (o.keen > 0.82 && !o.signing) o.signing = Math.round(ask.salary * 0.1 / 5) * 5;
    o.log.push({ who: 'team', key: o.signing ? 'pmk.log.acceptedBonus' : 'pmk.log.accepted', params: { signing: o.signing } });
    o.patience = 0;
    return 'accepted';
  }
  if (cost > o.max * 1.3 || (cost > o.max * 1.15 && o.keen < 0.35)) {
    o.state = 'withdrawn';
    o.log.push({ who: 'team', key: 'pmk.log.walkaway' });
    p.cote = Math.max(5, p.cote - 0.5);
    return 'walkaway';
  }
  o.keen = Math.max(0.1, o.keen - 0.12);
  if (o.patience > 0) {
    o.patience--;
    const role: TeamRole = n1Block ? 'equal' : ask.role;
    const bonusCost = seatCost(c, o.teamId, 0, ask.bonus, role);
    const room = Math.max(0, o.max - bonusCost);
    o.salary = Math.round(Math.max(o.salary, Math.min(ask.salary, (o.salary + room) / 2)) / 5) * 5;
    o.bonus = { ...ask.bonus };
    o.years = ask.years;
    o.role = role;
    if (seatCost(c, o.teamId, o.salary, o.bonus, o.role) > o.max) o.bonus = { win: Math.round(ask.bonus.win / 2), podium: Math.round(ask.bonus.podium / 2), title: Math.round(ask.bonus.title / 2) };
    o.objectives = makeObjectives(c, o.teamId, o.role, o.salary);
    o.log.push({ who: 'team', key: n1Block ? 'pmk.log.counterRole' : 'pmk.log.counter', params: { salary: o.salary } });
    return 'counter';
  }
  o.salary = Math.round(Math.max(o.salary, o.max - seatCost(c, o.teamId, 0, o.bonus, o.role)) / 5) * 5;
  o.log.push({ who: 'team', key: 'pmk.log.final', params: { salary: o.salary } });
  return 'final';
}

/** signer : baquet immédiat (sans volant) ou pour la saison prochaine */
export function signSeatOffer(c: Career, offerId: string): boolean {
  const p = c.pilot!;
  const o = p.offers.find((x) => x.id === offerId);
  if (!o || o.state !== 'open') return false;
  o.state = 'accepted';
  for (const other of p.offers) if (other !== o && other.state === 'open') other.state = 'refused';
  const team = c.teams[o.teamId];
  // l'agent touche 10 % du premier salaire
  p.wallet = Math.round(p.wallet - o.salary * 0.1 + o.signing);
  if (o.source === 'renewal') {
    p.contract = { teamId: o.teamId, from: c.year + 1, until: c.year + o.years, salary: o.salary, bonus: { ...o.bonus }, role: o.role, objectives: p.contract?.objectives ?? o.objectives };
    p.pendingMove = undefined;
    addMail(c, { from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: o.teamId, kind: 'team', subjectKey: 'mail.p.renewed.subject', bodyKey: 'mail.p.renewed.body', params: { until: c.year + o.years, salary: o.salary, role: `pil.role.${o.role}` } });
    return true;
  }
  p.pendingMove = { offerId: o.id, teamId: o.teamId, start: o.start };
  if (!p.free && o.teamId !== p.teamId && o.start === 'next') applyRep(c, 'fia', -3, 'cause.p.leaving', { team: team?.name ?? '' });
  addMail(c, {
    from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: o.teamId, kind: 'team',
    subjectKey: 'mail.p.signed.subject', bodyKey: o.start === 'now' ? 'mail.p.signedNow.body' : 'mail.p.signedNext.body',
    params: { team: team?.name ?? '', salary: o.salary, years: o.years, year: c.year + 1, series: seriesName(seriesOfTeam(c, o.teamId), c.year + 1) }
  });
  if (o.start === 'now') takeSeat(c);
  return true;
}

export function refuseSeatOffer(c: Career, offerId: string) {
  const o = c.pilot?.offers.find((x) => x.id === offerId);
  if (!o || o.state !== 'open') return;
  o.state = 'refused';
}

// ------------------------------------------------------------------ candidatures et agent

export function applyForSeat(c: Career, teamId: string, ask: { salary: number; years: number; role: TeamRole }): SeatApplication | string {
  const p = c.pilot!;
  if (teamId === p.teamId && !p.free) return 'pmk.err.own';
  if (p.applications.some((a) => a.teamId === teamId && a.status === 'pending')) return 'pmk.err.already';
  if (hasOfferFrom(c, teamId)) return 'pmk.err.offer';
  if (p.pendingMove) return 'pmk.err.signed';
  const rng = rngFor(c, `apply-${teamId}`);
  const app: SeatApplication = { id: uid('sapp'), teamId, year: c.year, round: c.round, ask, answerRound: c.round + (rng.chance(0.5) ? 1 : 2), status: 'pending' };
  p.applications.unshift(app);
  if (p.applications.length > 30) p.applications.length = 30;
  return app;
}

export function hireAgent(c: Career, target: { teamId?: string; series?: SeriesId }): AgentMission | string {
  const p = c.pilot!;
  const s = target.teamId ? seriesOfTeam(c, target.teamId) : target.series ?? p.series;
  const fee = agentFee(s);
  if (p.wallet < fee) return 'pmk.err.wallet';
  if (p.agent.some((h) => h.status === 'running')) return 'pmk.err.agentBusy';
  if (p.pendingMove) return 'pmk.err.signed';
  p.wallet = Math.round(p.wallet - fee);
  const rng = rngFor(c, 'agent');
  const m: AgentMission = { id: uid('agent'), teamId: target.teamId, series: s, fee, year: c.year, round: c.round, answerRound: c.round + (rng.chance(0.6) ? 1 : 2), status: 'running' };
  p.agent.unshift(m);
  if (p.agent.length > 20) p.agent.length = 20;
  return m;
}

const AGENT_BOOST = 5;

/** les écuries disposées à proposer un départ immédiat (joueur sans volant) */
function nowStart(c: Career): SeatOffer['start'] {
  return c.pilot!.free && c.round < c.calendar.length - 2 ? 'now' : 'next';
}

function answerApplication(c: Career, a: SeatApplication) {
  const p = c.pilot!;
  const team = c.teams[a.teamId];
  const rng = rngFor(c, `answer-${a.teamId}-${a.year}-${a.round}`);
  const need = seatNeed(c, a.teamId);
  let reason = '';
  if (!team?.active) reason = 'pmk.why.gone';
  else if (!licenceOk(c, a.teamId, true)) reason = 'pmk.why.licence';
  else if (!teamHasRoom(c, a.teamId)) reason = 'pmk.why.noSeat';
  else if (p.cote < need - 3 || (p.cote < need && !rng.chance(0.3)) || (p.cote >= need && !rng.chance(0.85))) reason = p.cote < need ? 'pmk.why.level' : 'pmk.why.otherDriver';
  const max = seatMax(c, a.teamId);
  const bonus = seatBonus(c, a.teamId);
  const cost = seatCost(c, a.teamId, a.ask.salary, bonus, a.ask.role);
  if (!reason && cost > max * 1.25) reason = 'pmk.why.tooExpensive';
  if (reason) {
    a.status = 'rejected';
    a.reason = reason;
    addMail(c, { from: team?.principal ?? a.teamId, fromRole: 'role.teamPrincipal', teamId: a.teamId, kind: 'team', subjectKey: 'mail.p.rejected.subject', bodyKey: 'mail.p.rejected.body', params: { team: team?.name ?? '', reason } });
    return;
  }
  a.status = 'offer';
  const o = offerFrom(c, team, 'application', nowStart(c), rng, { salary: cost <= max ? a.ask.salary : undefined, years: a.ask.years, role: seriesOfTeam(c, a.teamId) === 'f1' ? a.ask.role : 'equal' });
  if (!licenceOk(c, a.teamId)) o.log.push({ who: 'team', key: 'pmk.log.derogation' });
  if (cost <= max) {
    o.log = [{ who: 'me', key: 'pmk.log.ask', params: { salary: a.ask.salary, years: a.ask.years, role: `pil.role.${a.ask.role}` } }, { who: 'team', key: o.keen > 0.7 ? 'pmk.log.acceptedBonus' : 'pmk.log.accepted', params: { signing: o.signing } }];
    if (o.keen > 0.7 && !o.signing) o.signing = Math.round(a.ask.salary * 0.1 / 5) * 5;
    o.patience = 0;
  } else {
    o.log = [{ who: 'me', key: 'pmk.log.ask', params: { salary: a.ask.salary, years: a.ask.years, role: `pil.role.${a.ask.role}` } }, { who: 'team', key: 'pmk.log.counter', params: { salary: o.salary } }];
  }
  p.offers.unshift(o);
  offerMail(c, o, 'mail.p.appOffer.subject', cost <= max ? 'mail.p.appAccepted.body' : 'mail.p.appCounter.body');
}

function runAgent(c: Career, h: AgentMission) {
  const p = c.pilot!;
  const rng = rngFor(c, `agent-${h.teamId ?? h.series ?? ''}-${h.year}-${h.round}`);
  h.status = 'done';
  const cote = p.cote + AGENT_BOOST;
  let team: Team | undefined;
  if (h.teamId) {
    team = c.teams[h.teamId];
    const need = seatNeed(c, h.teamId);
    if (!team?.active || !licenceOk(c, h.teamId, true)) { h.result = 'pmk.agent.licence'; h.params = { team: team?.name ?? '' }; team = undefined; }
    else if (!teamHasRoom(c, h.teamId)) { h.result = 'pmk.agent.noSeat'; h.params = { team: team.name }; team = undefined; }
    else if (cote < need - 3 || (cote < need && !rng.chance(0.4))) { h.result = cote < need ? 'pmk.agent.notReady' : 'pmk.agent.closed'; h.params = { team: team.name }; team = undefined; }
  } else {
    const cands = teamsOf(c, h.series ?? p.series).filter((t) => t.id !== p.teamId && seatNeed(c, t.id) <= cote && licenceOk(c, t.id, true) && teamHasRoom(c, t.id)).sort((a, b) => teamPrestige(c, b.id) - teamPrestige(c, a.id));
    team = cands.find(() => rng.chance(0.7)) ?? cands[0];
    if (!team) { h.result = 'pmk.agent.nothing'; h.params = { series: seriesName(h.series ?? 'f1', c.year) }; }
  }
  if (team) {
    const o = offerFrom(c, team, 'agent', nowStart(c), rng, { boost: AGENT_BOOST });
    o.hint = Math.round((o.max * rng.range(0.93, 1.07)) / 10) * 10;
    p.offers.unshift(o);
    h.result = 'pmk.agent.offer';
    h.params = { team: team.name, max: o.hint };
  }
  addMail(c, { from: AGENT_NAME, fromRole: 'role.agent', kind: 'internal', subjectKey: 'mail.p.agent.subject', bodyKey: h.result ?? 'pmk.agent.nothing', params: h.params ?? {}, action: { type: 'goto', data: { screen: 'pmarket' } } });
}

// ------------------------------------------------------------------ le marché vit

/** après chaque manche : offres échues, réponses, agent, approches, renouvellement */
export function pilotMarketAfterRace(c: Career) {
  const p = c.pilot;
  if (!p || p.retired) return;
  const rng = rngFor(c, 'tick');
  const n = c.calendar.length;
  for (const o of p.offers) if (o.state === 'open' && (o.year < c.year || c.round > o.expires)) o.state = 'expired';
  for (const a of p.applications) if (a.status === 'pending' && c.round >= a.answerRound) answerApplication(c, a);
  for (const h of p.agent) if (h.status === 'running' && c.round >= h.answerRound) runAgent(c, h);
  // approches pour la saison prochaine (ou tout de suite, sans volant)
  const open = p.offers.filter((o) => o.state === 'open').length;
  if (!p.pendingMove && open < 3 && (c.round >= Math.floor(n * 0.4) || p.free)) {
    const mine = SERIES_ORDER.indexOf(p.series);
    const cands = Object.values(c.teams).filter((t) => {
      if (!t.active || t.id === p.teamId || hasOfferFrom(c, t.id) || closedDoor(c, t.id)) return false;
      const lvl = SERIES_ORDER.indexOf(seriesOfTeam(c, t.id));
      // pas d'approche pour redescendre (sauf sans volant), ni pour sauter une catégorie
      if ((lvl < mine && !p.free) || lvl > mine + 1) return false;
      if (!licenceOk(c, t.id, true) || !teamHasRoom(c, t.id)) return false;
      return p.cote >= seatNeed(c, t.id) - 3;
    });
    rng.shuffle(cands);
    for (const t of cands) {
      const up = SERIES_ORDER.indexOf(seriesOfTeam(c, t.id)) > mine;
      const gap = p.cote - seatNeed(c, t.id);
      const pr = clamp((p.free ? 0.22 : 0.06) + gap / 50, 0.02, 0.35) * (up ? 1.25 : 1) * (teamPrestige(c, t.id) > teamPrestige(c, p.teamId || t.id) || up || p.free ? 1 : 0.35);
      if (!rng.chance(pr)) continue;
      const o = offerFrom(c, t, 'approach', nowStart(c), rng);
      if (!licenceOk(c, t.id)) o.log.push({ who: 'team', key: 'pmk.log.derogation' });
      p.offers.unshift(o);
      offerMail(c, o, 'mail.p.approach.subject', up ? 'mail.p.approachUp.body' : o.signing ? 'mail.p.approachKeen.body' : 'mail.p.approach.body', { signing: o.signing });
      break;
    }
  }
  if (p.offers.length > 40) p.offers.splice(40);
  // contrat qui se termine : l'écurie donne sa réponse vers les deux tiers de la saison
  const ct = p.contract;
  if (!p.free && ct && ct.until <= c.year && p.renewalAsked !== c.year && c.round >= Math.floor(n * 0.62)) {
    p.renewalAsked = c.year;
    const team = c.teams[p.teamId];
    if (c.reputation.fia >= 45 && team?.active) {
      const o = offerFrom(c, team, 'renewal', 'next', rng, { years: c.reputation.fia > 65 ? 2 : 1, role: ct.role });
      o.salary = Math.round(Math.max(o.salary, ct.salary * (1 + (c.reputation.fia - 55) / 200)) / 5) * 5;
      o.max = Math.max(o.max, seatCost(c, p.teamId, o.salary, o.bonus, o.role) + 20);
      o.expires = n;
      p.offers.unshift(o);
      addMail(c, { from: team.principal, fromRole: 'role.teamPrincipal', teamId: p.teamId, kind: 'team', subjectKey: 'mail.p.renewal.subject', bodyKey: 'mail.p.renewal.body', params: { salary: o.salary, years: o.years }, action: { type: 'goto', data: { screen: 'pmarket' } } });
    } else {
      addMail(c, { from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: p.teamId, kind: 'team', subjectKey: 'mail.p.noRenewal.subject', bodyKey: 'mail.p.noRenewal.body', params: { year: c.year } });
    }
  }
  if (p.free) p.cote = Math.max(5, Math.round((p.cote - 0.3) * 10) / 10);
  if (p.pendingMove?.start === 'now') takeSeat(c);
}

/** prise du baquet signé (immédiate, ou en fin de saison) */
export function takeSeat(c: Career) {
  const p = c.pilot!;
  const mv = p.pendingMove;
  if (!mv) return;
  const o = p.offers.find((x) => x.id === mv.offerId);
  const team = c.teams[mv.teamId];
  p.pendingMove = undefined;
  if (!team?.active) return;
  for (const post of p.posts) if (post.end === 'current') { post.end = 'left'; post.to = c.year; }
  const s = seriesOfTeam(c, mv.teamId);
  const startYear = mv.start === 'now' ? c.year : c.year + 1;
  placePilot(c, mv.teamId, s);
  p.contract = {
    teamId: mv.teamId, from: startYear, until: startYear + (o?.years ?? 1) - 1,
    salary: o?.salary ?? seatSalary(c, mv.teamId), bonus: o ? { ...o.bonus } : seatBonus(c, mv.teamId),
    role: o?.role ?? 'equal', objectives: o?.objectives ?? makeObjectives(c, mv.teamId, 'equal', seatSalary(c, mv.teamId))
  };
  p.posts.push({ teamId: mv.teamId, name: team.name, series: s, from: startYear, end: 'current' });
  // dérogation de la FIA pour la super licence
  const d = pilotDriver(c);
  if (s === 'f1' && d && d.superLicence < LICENCE_POINTS) {
    addMail(c, { from: 'FIA', fromRole: 'role.fiaPresident', kind: 'fia', subjectKey: 'mail.p.derogation.subject', bodyKey: 'mail.p.derogation.body', params: { points: d.superLicence } });
    d.superLicence = LICENCE_POINTS;
  }
  // nouveau départ : la confiance se construit
  const r = c.reputation;
  r.fia = 60;
  p.rel.mate = 55;
  p.rel.factory = 55;
  p.lowRaces = 0;
  p.setup = {};
  p.tyreLaps = {};
  syncPilot(c);
  addMail(c, {
    from: team.principal, fromRole: 'role.teamPrincipal', teamId: mv.teamId, kind: 'team', subjectKey: 'mail.p.welcome.subject',
    bodyKey: s === 'f1' ? 'mail.p.welcome.body' : 'mail.p.welcomeJunior.body',
    params: { name: `${c.character.first} ${c.character.last}`, team: team.name, series: seriesName(s, startYear), year: startYear, until: p.contract.until, role: `pil.role.${p.contract.role}` }
  });
}

/** fin de saison : contrats échus, transfert signé appliqué (avant la reconstruction du plateau) */
export function pilotMarketSeasonEnd(c: Career) {
  const p = c.pilot;
  if (!p || p.retired) return;
  for (const o of p.offers) if (o.state === 'open' && o.start === 'now') o.state = 'expired';
  for (const a of p.applications) if (a.status === 'pending') { a.status = 'rejected'; a.reason = 'pmk.why.seasonOver'; }
  if (p.pendingMove) {
    takeSeat(c);
    return;
  }
  const ct = p.contract;
  if (!p.free && (!ct || ct.until <= c.year)) dropPilot(c, 'expired');
}

/** nouvelle saison chargée : sans volant, des écuries en manque de pilotes se manifestent */
export function pilotMarketNewSeason(c: Career) {
  const p = c.pilot;
  if (!p || p.retired) return;
  const rng = rngFor(c, 'newseason');
  for (const o of p.offers) if (o.state === 'open' && o.start === 'next' && o.year < c.year) o.state = 'expired';
  if (!p.free) return;
  const cands = Object.values(c.teams).filter((t) => t.active && t.series && p.cote >= seatNeed(c, t.id) - 4).sort((a, b) => teamPrestige(c, b.id) - teamPrestige(c, a.id));
  for (const t of cands.slice(0, 2)) {
    if (hasOfferFrom(c, t.id)) continue;
    const o = offerFrom(c, t, 'approach', 'now', rng);
    o.expires = c.round + 3;
    p.offers.unshift(o);
    offerMail(c, o, 'mail.p.approach.subject', 'mail.p.approachFree.body', {});
  }
}

/** résumé du contrat en cours */
export function pilotContractSummary(c: Career) {
  const p = c.pilot;
  if (!p || p.free || !p.contract) return null;
  return { team: c.teams[p.contract.teamId]?.name ?? p.contract.teamId, ...p.contract, exp: expectedDriverPos(c, p.teamId, p.contract.role) };
}

export { syncPilot };
