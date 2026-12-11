// Mode Manager : marché des directeurs d'écurie (F1, F2, F3).
// Ta cote monte avec les résultats ; des écuries t'approchent, tu peux postuler (même plus bas pour
// te relancer) ou payer un chasseur de têtes. Chaque offre se négocie : salaire, primes, durée.
// Trop gourmand, l'écurie se retire ; très convoitée, elle signe tout de suite et ajoute une prime.
import type { Career, ContractBonus, HeadhunterMission, JobApplication, JobOffer, JobOpening, SeriesId, Team } from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp, uid } from '../lib/util';
import { addMail } from './mails';
import { applyRep } from './reputation';
import {
  baseSalary, boardMail, coteNeeded, playerSeries, setupTeam, teamPrestige, teamRank, teamStrength, typicalBonus, seriesRounds
} from './manager';
import { principalName, rosterOf, seriesName, seriesOfTeam, teamsOf } from './feeder';

const rngFor = (c: Career, salt: string) => new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-market-${salt}`)) >>> 0);
const SERIES_ORDER: SeriesId[] = ['f3', 'f2', 'f1'];

export function ensureMarket(c: Career) {
  const m = c.manager;
  if (!m) return;
  m.series ??= seriesOfTeam(c, m.teamId);
  m.cote ??= m.series === 'f1' ? 50 : m.series === 'f2' ? 36 : 26;
  m.wallet ??= 150;
  m.offers ??= [];
  m.applications ??= [];
  m.headhunter ??= [];
  m.posts ??= [{ teamId: m.teamId, name: c.teams[m.teamId]?.name ?? m.teamId, series: m.series, from: c.year, end: 'current' }];
  m.workshop ??= { sim: 0, coach: 0 };
  m.contract ??= { teamId: m.teamId, from: c.year, until: c.year + 1, salary: baseSalary(c, m.teamId), bonus: typicalBonus(c, m.teamId) };
  c.jobs ??= [];
}

/** libellé de la cote (inconnu → star du paddock) */
export function coteTier(cote: number): string {
  return cote >= 80 ? 'star' : cote >= 65 ? 'top' : cote >= 50 ? 'known' : cote >= 35 ? 'rising' : 'unknown';
}

// ------------------------------------------------------------------ chiffres du poste

/** victoires attendues sur la saison et chance de titre, d'après la force de l'écurie dans sa série */
function teamOutlook(c: Career, teamId: string): { wins: number; title: number } {
  const s = seriesOfTeam(c, teamId);
  const ids = teamsOf(c, s).map((t) => t.id);
  const rank = [...ids].sort((a, b) => teamStrength(c, b) - teamStrength(c, a)).indexOf(teamId) + 1 || ids.length;
  const races = s === 'f1' ? c.calendar.length : seriesRounds(c, s).length * 2;
  const winShare = s === 'f1' ? [0.35, 0.25, 0.15, 0.1, 0.06, 0.04, 0.02, 0.015, 0.01, 0.005, 0.005] : [0.18, 0.15, 0.13, 0.11, 0.1, 0.09, 0.07, 0.06, 0.05, 0.035, 0.025];
  const titleP = s === 'f1' ? [0.45, 0.25, 0.12, 0.08, 0.05, 0.03, 0.01, 0.005, 0.003, 0.001, 0.001] : [0.25, 0.18, 0.14, 0.1, 0.09, 0.07, 0.05, 0.04, 0.03, 0.03, 0.02];
  return { wins: races * (winShare[rank - 1] ?? 0.005), title: titleP[rank - 1] ?? 0.001 };
}

/** coût annuel probable d'un contrat pour l'écurie (salaire + primes qu'elle s'attend à payer) */
export function expectedCost(c: Career, teamId: string, salary: number, bonus: ContractBonus): number {
  const o = teamOutlook(c, teamId);
  return Math.round(salary + bonus.win * o.wins + bonus.title * o.title + bonus.target * 0.5);
}

/** plafond (caché) : ce que l'écurie est prête à mettre sur toi (meilleure cote = plus d'argent) */
export function teamMaxCost(c: Career, teamId: string, boost = 0): number {
  const m = c.manager!;
  const gap = (m.cote ?? 40) + boost - coteNeeded(c, teamId);
  const base = baseSalary(c, teamId) + expectedCost(c, teamId, 0, typicalBonus(c, teamId));
  return Math.round(base * clamp(0.85 + gap / 45, 0.75, 1.45));
}

/** accessibilité d'un poste pour l'affichage */
export function jobReach(c: Career, teamId: string): 'easy' | 'ok' | 'hard' | 'out' {
  const gap = (c.manager?.cote ?? 40) - coteNeeded(c, teamId);
  return gap >= 8 ? 'easy' : gap >= 0 ? 'ok' : gap >= -6 ? 'hard' : 'out';
}

/** fourchette de salaire affichée (vague sans chasseur de têtes) */
export function salaryRange(c: Career, teamId: string): [number, number] {
  const b = baseSalary(c, teamId);
  return [Math.round(b * 0.75 / 10) * 10, Math.round(b * 1.25 / 10) * 10];
}

export function headhunterFee(s: SeriesId): number {
  return s === 'f1' ? 60 : s === 'f2' ? 25 : 15;
}

export function openJobs(c: Career): JobOpening[] {
  return (c.jobs ?? []).filter((j) => j.status === 'open' && c.teams[j.teamId]?.active && j.teamId !== c.manager?.teamId);
}

// ------------------------------------------------------------------ offres

function offerFrom(c: Career, team: Team, source: JobOffer['source'], start: JobOffer['start'], rng: Rng, opts: { boost?: number; salary?: number; bonus?: ContractBonus; years?: number } = {}): JobOffer {
  const m = c.manager!;
  const max = teamMaxCost(c, team.id, opts.boost ?? 0);
  const gap = (m.cote ?? 40) + (opts.boost ?? 0) - coteNeeded(c, team.id);
  const keen = clamp(0.45 + gap / 30 + rng.gauss(0, 0.08), 0.1, 1);
  const bonus = opts.bonus ?? typicalBonus(c, team.id);
  const bonusCost = expectedCost(c, team.id, 0, bonus);
  // première offre : 80 à 92 % du plafond, plus généreuse quand l'écurie te veut vraiment
  const salary = opts.salary ?? Math.max(Math.round(baseSalary(c, team.id) * 0.6 / 5) * 5, Math.round(((max - bonusCost) * (0.8 + keen * 0.12)) / 5) * 5);
  const years = opts.years ?? (keen > 0.7 ? 3 : keen > 0.45 ? 2 : 1);
  const signing = keen > 0.8 ? Math.round(salary * 0.15 / 5) * 5 : 0;
  const n = c.calendar.length;
  return {
    id: uid('job'), teamId: team.id, source, start, years, salary, bonus, signing, status: 'open',
    year: c.year, round: c.round, expires: start === 'now' ? Math.min(n, c.round + 2) : n,
    max, patience: (keen > 0.6 ? 2 : 1) + (source === 'headhunter' ? 1 : 0), keen, log: [{ who: 'team', key: 'job.log.first' }]
  };
}

function offerMail(c: Career, o: JobOffer, subjectKey: string, bodyKey: string, extra: Record<string, string | number> = {}) {
  const t = c.teams[o.teamId];
  addMail(c, {
    from: t?.series ? `${t.name}` : t?.name ?? o.teamId, fromRole: 'role.owner', teamId: o.teamId, kind: 'team',
    subjectKey, bodyKey,
    params: { team: t?.name ?? '', series: seriesName(seriesOfTeam(c, o.teamId), c.year), salary: o.salary, years: o.years, start: o.start === 'now' ? 'job.start.now' : 'job.start.next', ...extra },
    action: { type: 'goto', data: { screen: 'market' } }
  });
}

function hasOfferFrom(c: Career, teamId: string): boolean {
  return Boolean(c.manager?.offers?.some((o) => o.teamId === teamId && o.status === 'open'));
}
/** l'écurie a déjà dit non (ou s'est retirée) cette saison : elle ne revient pas te chercher */
function closedDoor(c: Career, teamId: string): boolean {
  const m = c.manager!;
  return Boolean(m.applications?.some((a) => a.teamId === teamId && a.status === 'rejected' && a.year === c.year) || m.offers?.some((o) => o.teamId === teamId && o.year === c.year && (o.status === 'withdrawn' || o.status === 'refused')));
}

/** contre-proposition du joueur : l'écurie accepte, revient avec une offre, ou se retire */
export function counterOffer(c: Career, offerId: string, ask: { salary: number; years: number; bonus: ContractBonus }): 'accepted' | 'counter' | 'final' | 'walkaway' | 'invalid' {
  const m = c.manager!;
  const o = m.offers?.find((x) => x.id === offerId);
  if (!o || o.status !== 'open') return 'invalid';
  // un contrat plus long qu'elle ne le souhaite coûte un peu de sa patience
  const cost = expectedCost(c, o.teamId, ask.salary, ask.bonus) + (ask.years > o.years && o.keen < 0.5 ? Math.round(baseSalary(c, o.teamId) * 0.15) : 0);
  o.log.push({ who: 'me', key: 'job.log.ask', params: { salary: ask.salary, years: ask.years, win: ask.bonus.win, title: ask.bonus.title } });
  if (cost <= o.max) {
    // demande raisonnable : accordé (et une prime si l'écurie te veut absolument)
    o.salary = ask.salary; o.years = ask.years; o.bonus = { ...ask.bonus };
    if (o.keen > 0.8 && !o.signing) o.signing = Math.round(ask.salary * 0.1 / 5) * 5;
    o.log.push({ who: 'team', key: o.signing ? 'job.log.acceptedBonus' : 'job.log.accepted', params: { signing: o.signing } });
    o.patience = 0;
    return 'accepted';
  }
  if (cost > o.max * 1.3 || (cost > o.max * 1.15 && o.keen < 0.35)) {
    o.status = 'withdrawn';
    o.log.push({ who: 'team', key: 'job.log.walkaway' });
    m.cote = Math.max(5, (m.cote ?? 40) - 0.5);
    return 'walkaway';
  }
  o.keen = Math.max(0.1, o.keen - 0.12);
  if (o.patience > 0) {
    o.patience--;
    // elle fait un pas vers toi : la moitié du chemin vers son plafond
    const bonusCost = expectedCost(c, o.teamId, 0, ask.bonus);
    const room = Math.max(0, o.max - bonusCost);
    o.salary = Math.round(Math.max(o.salary, Math.min(ask.salary, (o.salary + room) / 2)) / 5) * 5;
    o.bonus = { ...ask.bonus };
    o.years = ask.years;
    if (expectedCost(c, o.teamId, o.salary, o.bonus) > o.max) o.bonus = { win: Math.round(ask.bonus.win / 2), title: Math.round(ask.bonus.title / 2), target: Math.round(ask.bonus.target / 2) };
    o.log.push({ who: 'team', key: 'job.log.counter', params: { salary: o.salary } });
    return 'counter';
  }
  // plus de patience : dernière offre au plafond
  o.salary = Math.round(Math.max(o.salary, o.max - expectedCost(c, o.teamId, 0, o.bonus)) / 5) * 5;
  o.log.push({ who: 'team', key: 'job.log.final', params: { salary: o.salary } });
  return 'final';
}

/** signer : prise de poste immédiate ou à la saison prochaine */
export function signOffer(c: Career, offerId: string): boolean {
  const m = c.manager!;
  const o = m.offers?.find((x) => x.id === offerId);
  if (!o || o.status !== 'open') return false;
  o.status = 'accepted';
  for (const other of m.offers ?? []) if (other !== o && other.status === 'open') { other.status = 'refused'; }
  const team = c.teams[o.teamId];
  // chasseur de têtes : 8 % du premier salaire
  if (o.source === 'headhunter') m.wallet = Math.round((m.wallet ?? 0) - o.salary * 0.08);
  m.wallet = Math.round((m.wallet ?? 0) + o.signing);
  const job = (c.jobs ?? []).find((j) => j.teamId === o.teamId && j.status === 'open');
  if (job) { job.status = 'filled'; job.filledBy = 'me'; }
  if (o.source === 'renewal') {
    m.contract = { teamId: o.teamId, from: c.year + 1, until: c.year + o.years, salary: o.salary, bonus: { ...o.bonus } };
    boardMail(c, 'mail.job.renewed.subject', 'mail.job.renewed.body', { until: c.year + o.years, salary: o.salary });
    return true;
  }
  m.pendingMove = { offerId: o.id, teamId: o.teamId, start: o.start };
  if (!m.unemployed && o.teamId !== m.teamId) {
    // l'écurie actuelle apprend ton départ
    (c.jobs ??= []).push({ id: uid('opening'), teamId: m.teamId, year: c.year, round: c.round, start: o.start === 'now' ? 'now' : 'next', reason: 'mine', status: 'open' });
    if (o.start === 'next') applyRep(c, 'fia', -4, 'cause.m.leaving', { team: team?.name ?? '' });
  }
  addMail(c, {
    from: team?.name ?? o.teamId, fromRole: 'role.owner', teamId: o.teamId, kind: 'team',
    subjectKey: 'mail.job.signed.subject', bodyKey: o.start === 'now' ? 'mail.job.signedNow.body' : 'mail.job.signedNext.body',
    params: { team: team?.name ?? '', salary: o.salary, years: o.years, year: c.year + 1 }
  });
  // prise de poste immédiate (entre deux manches)
  if (o.start === 'now') takePendingMove(c);
  return true;
}

export function refuseOffer(c: Career, offerId: string) {
  const o = c.manager?.offers?.find((x) => x.id === offerId);
  if (!o || o.status !== 'open') return;
  o.status = 'refused';
  if (o.source === 'renewal') boardMail(c, 'mail.job.renewalRefused.subject', 'mail.job.renewalRefused.body', {});
}

// ------------------------------------------------------------------ candidatures et chasseur de têtes

/** postuler (poste ouvert ou candidature spontanée) : réponse dans une à deux manches */
export function applyToTeam(c: Career, teamId: string, ask: { salary: number; years: number; title: number }): JobApplication | string {
  const m = c.manager!;
  if (teamId === m.teamId && !m.unemployed) return 'job.err.own';
  if (m.applications?.some((a) => a.teamId === teamId && a.status === 'pending')) return 'job.err.already';
  if (hasOfferFrom(c, teamId)) return 'job.err.offer';
  if (m.pendingMove) return 'job.err.signed';
  const rng = rngFor(c, `apply-${teamId}`);
  const spontaneous = !openJobs(c).some((j) => j.teamId === teamId);
  const app: JobApplication = { id: uid('app'), teamId, year: c.year, round: c.round, ask, answerRound: c.round + (rng.chance(0.5) ? 1 : 2), status: 'pending', spontaneous };
  m.applications!.unshift(app);
  if (m.applications!.length > 30) m.applications!.length = 30;
  return app;
}

/** chasseur de têtes : sonde une écurie (ou trouve la meilleure place d'une série) contre une commission */
export function hireHeadhunter(c: Career, target: { teamId?: string; series?: SeriesId }): HeadhunterMission | string {
  const m = c.manager!;
  const s = target.teamId ? seriesOfTeam(c, target.teamId) : target.series ?? playerSeries(c);
  const fee = headhunterFee(s);
  if ((m.wallet ?? 0) < fee) return 'job.err.wallet';
  if (m.headhunter?.some((h) => h.status === 'running')) return 'job.err.hhBusy';
  if (m.pendingMove) return 'job.err.signed';
  m.wallet = Math.round((m.wallet ?? 0) - fee);
  const rng = rngFor(c, 'hh');
  const mission: HeadhunterMission = { id: uid('hh'), teamId: target.teamId, series: s, fee, year: c.year, round: c.round, answerRound: c.round + (rng.chance(0.6) ? 1 : 2), status: 'running' };
  m.headhunter!.unshift(mission);
  if (m.headhunter!.length > 20) m.headhunter!.length = 20;
  return mission;
}

const HH_BOOST = 5;
const AGENT = 'Hugo Lambrecht';

function answerApplication(c: Career, a: JobApplication) {
  const m = c.manager!;
  const team = c.teams[a.teamId];
  const rng = rngFor(c, `answer-${a.teamId}-${a.year}-${a.round}`);
  const job = openJobs(c).find((j) => j.teamId === a.teamId);
  const need = coteNeeded(c, a.teamId);
  const cote = m.cote ?? 40;
  let reason = '';
  if (!team?.active) reason = 'job.why.gone';
  else if (a.spontaneous && !job && !(cote >= need + 10 && rng.chance(0.55))) reason = 'job.why.noVacancy';
  else if (cote < need - 3 || (cote < need && !rng.chance(0.25)) || (cote >= need && !rng.chance(0.85))) reason = cote < need ? 'job.why.level' : 'job.why.otherCandidate';
  const max = teamMaxCost(c, a.teamId);
  const bonus = { ...typicalBonus(c, a.teamId), title: a.ask.title };
  const cost = expectedCost(c, a.teamId, a.ask.salary, bonus);
  if (!reason && cost > max * 1.25) reason = 'job.why.tooExpensive';
  if (reason) {
    a.status = 'rejected';
    a.reason = reason;
    // « un autre candidat » : le poste est pourvu
    if (reason === 'job.why.otherCandidate' && job) fillOpening(c, job, rng);
    addMail(c, { from: team?.name ?? a.teamId, fromRole: 'role.owner', teamId: a.teamId, kind: 'team', subjectKey: 'mail.job.rejected.subject', bodyKey: 'mail.job.rejected.body', params: { team: team?.name ?? '', reason } });
    return;
  }
  a.status = 'offer';
  const start = job?.start ?? 'next';
  const o = offerFrom(c, team, 'application', start, rng, { salary: cost <= max ? a.ask.salary : undefined, bonus, years: a.ask.years });
  // demande en dessous de son plafond : l'écurie signe tout de suite, parfois avec une prime
  if (cost <= max) {
    o.log = [{ who: 'me', key: 'job.log.ask', params: { salary: a.ask.salary, years: a.ask.years, win: bonus.win, title: bonus.title } }, { who: 'team', key: o.keen > 0.7 ? 'job.log.acceptedBonus' : 'job.log.accepted', params: { signing: o.signing } }];
    if (o.keen > 0.7 && !o.signing) o.signing = Math.round(a.ask.salary * 0.1 / 5) * 5;
    o.patience = 0;
  } else {
    o.log = [{ who: 'me', key: 'job.log.ask', params: { salary: a.ask.salary, years: a.ask.years, win: bonus.win, title: bonus.title } }, { who: 'team', key: 'job.log.counter', params: { salary: o.salary } }];
  }
  m.offers!.unshift(o);
  offerMail(c, o, 'mail.job.appOffer.subject', cost <= max ? 'mail.job.appAccepted.body' : 'mail.job.appCounter.body');
}

function runHeadhunter(c: Career, h: HeadhunterMission) {
  const m = c.manager!;
  const rng = rngFor(c, `hh-${h.teamId ?? h.series ?? ''}-${h.year}-${h.round}`);
  h.status = 'done';
  const cote = (m.cote ?? 40) + HH_BOOST;
  let team: Team | undefined;
  if (h.teamId) {
    team = c.teams[h.teamId];
    if (!team?.active || cote < coteNeeded(c, h.teamId) - 3 || (cote < coteNeeded(c, h.teamId) && !rng.chance(0.4))) {
      h.result = cote < coteNeeded(c, h.teamId) ? 'job.hh.notReady' : 'job.hh.closed';
      h.params = { team: team?.name ?? '' };
      team = undefined;
    }
  } else {
    // la meilleure place accessible de la série (même sans poste ouvert, le chasseur trouve une porte)
    const cands = teamsOf(c, h.series ?? playerSeries(c)).filter((t) => t.id !== m.teamId && coteNeeded(c, t.id) <= cote).sort((a, b) => teamPrestige(c, b.id) - teamPrestige(c, a.id));
    team = cands.find(() => rng.chance(0.75)) ?? cands[0];
    if (!team) { h.result = 'job.hh.nothing'; h.params = { series: seriesName(h.series ?? 'f1', c.year) }; }
  }
  if (team) {
    const job = openJobs(c).find((j) => j.teamId === team!.id);
    const o = offerFrom(c, team, 'headhunter', job?.start ?? 'next', rng, { boost: HH_BOOST });
    o.hint = Math.round((o.max * rng.range(0.93, 1.07)) / 10) * 10;
    m.offers!.unshift(o);
    h.result = 'job.hh.offer';
    h.params = { team: team.name, max: o.hint };
  }
  addMail(c, { from: AGENT, fromRole: 'role.headhunter', kind: 'internal', subjectKey: 'mail.job.hh.subject', bodyKey: h.result ?? 'job.hh.nothing', params: h.params ?? {}, action: { type: 'goto', data: { screen: 'market' } } });
}

// ------------------------------------------------------------------ le marché vit

/** directeur remplacé par l'IA */
function fillOpening(c: Career, j: JobOpening, rng: Rng) {
  const t = c.teams[j.teamId];
  j.status = 'filled';
  if (!t) return;
  t.principal = principalName(rng);
  j.filledBy = t.principal;
}

function pushOpening(c: Career, teamId: string, start: 'now' | 'next', reason: JobOpening['reason']) {
  if ((c.jobs ??= []).some((j) => j.teamId === teamId && j.status === 'open')) return;
  c.jobs.push({ id: uid('opening'), teamId, year: c.year, round: c.round, start, reason, status: 'open' });
  if (c.jobs.length > 60) c.jobs.splice(0, c.jobs.length - 60);
  const t = c.teams[teamId];
  const s = seriesOfTeam(c, teamId);
  // la presse n'en parle que pour la série du joueur et pour la F1
  if (s === 'f1' || s === playerSeries(c)) {
    addMail(c, { from: 'Presse internationale', fromRole: 'role.media', teamId, kind: 'media', subjectKey: 'mail.job.opening.subject', bodyKey: start === 'now' ? 'mail.job.openingNow.body' : 'mail.job.openingNext.body', params: { team: t?.name ?? '', principal: t?.principal ?? '', series: seriesName(s, c.year) } });
  }
}

/** après chaque manche : limogeages, annonces de départ, approches, réponses, renouvellement */
export function marketAfterRace(c: Career) {
  const m = c.manager;
  if (!m) return;
  ensureMarket(c);
  const rng = rngFor(c, 'tick');
  const n = c.calendar.length;
  // 1. offres échues
  for (const o of m.offers!) if (o.status === 'open' && (o.year < c.year || c.round > o.expires)) o.status = 'expired';
  // 2. limogeages en cours de saison (écuries très en dessous de leur rang attendu)
  const open = (c.jobs ?? []).filter((j) => j.status === 'open');
  if (c.round >= 3 && c.round < n - 2 && open.filter((j) => j.start === 'now').length < 2) {
    for (const s of SERIES_ORDER) {
      const ids = teamsOf(c, s).map((t) => t.id);
      for (const id of ids) {
        if (id === m.teamId && !m.unemployed) continue;
        const expected = [...ids].sort((a, b) => teamStrength(c, b) - teamStrength(c, a)).indexOf(id) + 1;
        const gap = teamRank(c, id) - expected;
        const p = gap >= 4 ? 0.02 : gap >= 2 ? 0.006 : 0.001;
        if (rng.chance(p)) { pushOpening(c, id, 'now', 'sacked'); break; }
      }
    }
  }
  // 3. annonces de départ pour la saison prochaine
  if (c.round === Math.floor(n * 0.55)) {
    for (const s of SERIES_ORDER) {
      const ids = teamsOf(c, s).map((t) => t.id).filter((id) => id !== m.teamId);
      rng.shuffle(ids);
      for (const id of ids.slice(0, rng.int(1, 2))) pushOpening(c, id, 'next', rng.chance(0.3) ? 'retired' : 'leaving');
    }
  }
  // 4. l'IA pourvoit les postes immédiats au bout de quelques manches
  for (const j of (c.jobs ?? []).filter((x) => x.status === 'open' && x.start === 'now')) {
    if (c.round - j.round >= 3 && !hasOfferFrom(c, j.teamId) && !m.applications!.some((a) => a.teamId === j.teamId && a.status === 'pending')) fillOpening(c, j, rng);
  }
  // 5. réponses aux candidatures, chasseur de têtes
  for (const a of m.applications!) if (a.status === 'pending' && c.round >= a.answerRound) answerApplication(c, a);
  for (const h of m.headhunter!) if (h.status === 'running' && c.round >= h.answerRound) runHeadhunter(c, h);
  // 6. approches : les écuries qui ont un poste à pourvoir viennent te chercher si ta cote le permet
  if (!m.pendingMove && c.round >= 2) {
    let made = 0;
    for (const j of openJobs(c)) {
      if (made >= 1 || hasOfferFrom(c, j.teamId) || closedDoor(c, j.teamId)) continue;
      const gap = (m.cote ?? 40) - coteNeeded(c, j.teamId);
      if (gap < -3) continue;
      // pas d'approche pour descendre de catégorie, sauf si tu es sans poste
      const down = SERIES_ORDER.indexOf(seriesOfTeam(c, j.teamId)) < SERIES_ORDER.indexOf(playerSeries(c));
      if (down && !m.unemployed) continue;
      const p = clamp((m.unemployed ? 0.3 : 0.12) + gap / 40, 0.03, 0.6);
      if (rng.chance(p)) {
        const o = offerFrom(c, c.teams[j.teamId], 'approach', j.start, rng);
        m.offers!.unshift(o);
        offerMail(c, o, 'mail.job.approach.subject', o.signing ? 'mail.job.approachKeen.body' : 'mail.job.approach.body', { signing: o.signing });
        made++;
      }
    }
    // une grosse écurie prête à se séparer de son directeur pour toi
    if (!made && !m.unemployed && c.round > n * 0.4 && rng.chance(0.04)) {
      const mine = SERIES_ORDER.indexOf(playerSeries(c));
      const up = Object.values(c.teams).filter((t) => {
        if (!t.active || t.id === m.teamId || hasOfferFrom(c, t.id) || closedDoor(c, t.id)) return false;
        const lvl = SERIES_ORDER.indexOf(seriesOfTeam(c, t.id));
        // une écurie plus en vue dans la même série, ou la catégorie au-dessus
        const better = lvl > mine || (lvl === mine && teamPrestige(c, t.id) > teamPrestige(c, m.teamId) + 5);
        return better && (m.cote ?? 40) >= coteNeeded(c, t.id) + 6;
      });
      const t = up.length ? rng.pick(up) : undefined;
      if (t) {
        const o = offerFrom(c, t, 'approach', 'next', rng);
        m.offers!.unshift(o);
        offerMail(c, o, 'mail.job.approach.subject', 'mail.job.poach.body', { signing: o.signing });
      }
    }
  }
  if (m.offers!.length > 40) m.offers!.splice(40);
  // 7. contrat qui se termine : le conseil donne sa réponse vers les deux tiers de la saison
  const ct = m.contract;
  if (!m.unemployed && ct && ct.until <= c.year && m.renewalAsked !== c.year && c.round >= Math.floor(n * 0.62)) {
    m.renewalAsked = c.year;
    if (c.reputation.fia >= 48) {
      const o = offerFrom(c, c.teams[m.teamId], 'renewal', 'next', rng, { years: c.reputation.fia > 65 ? 2 : 1 });
      o.salary = Math.round(Math.max(o.salary, ct.salary * (1 + (c.reputation.fia - 55) / 200)) / 5) * 5;
      o.max = Math.max(o.max, expectedCost(c, m.teamId, o.salary, o.bonus) + 20);
      o.expires = n;
      m.offers!.unshift(o);
      boardMail(c, 'mail.job.renewal.subject', 'mail.job.renewal.body', { salary: o.salary, years: o.years });
    } else {
      boardMail(c, 'mail.job.noRenewal.subject', 'mail.job.noRenewal.body', { year: c.year });
    }
  }
  // 8. sans poste : la cote s'érode ; une offre immédiate signée prend effet tout de suite
  if (m.unemployed) m.cote = Math.max(5, Math.round(((m.cote ?? 40) - 0.4) * 10) / 10);
  if (m.pendingMove?.start === 'now') takePendingMove(c);
}

/** prise de poste (immédiate ou en début de saison) */
export function takePendingMove(c: Career) {
  const m = c.manager!;
  const mv = m.pendingMove;
  if (!mv) return;
  const o = m.offers?.find((x) => x.id === mv.offerId);
  const team = c.teams[mv.teamId];
  m.pendingMove = undefined;
  if (!team?.active) return;
  const prev = m.posts?.find((p) => p.end === 'current');
  if (prev) { prev.end = m.unemployed ? prev.end : 'left'; prev.to = c.year; }
  for (const p of m.posts ?? []) if (p.end === 'current') p.end = 'left';
  const oldTeam = m.unemployed ? undefined : m.teamId;
  if (oldTeam && oldTeam !== mv.teamId) {
    const j = (c.jobs ?? []).find((x) => x.teamId === oldTeam && x.status === 'open');
    if (j) fillOpening(c, j, rngFor(c, 'leave'));
    else c.teams[oldTeam].principal = principalName(rngFor(c, 'leave2'));
  }
  // en cours de saison : le budget restant de la nouvelle écurie
  const s = seriesOfTeam(c, mv.teamId);
  const total = s === 'f1' ? c.calendar.length : Math.max(1, (c.feeder?.[s].rounds ?? []).length);
  const left = s === 'f1' ? c.calendar.length - c.round : (c.feeder?.[s].rounds ?? []).filter((i) => i >= c.round).length;
  const fraction = mv.start === 'now' ? clamp(left / total, 0.15, 1) : 1;
  setupTeam(c, mv.teamId, fraction);
  m.contract = {
    teamId: mv.teamId, from: c.year, until: c.year + (o?.years ?? 1) - 1,
    salary: o?.salary ?? baseSalary(c, mv.teamId), bonus: o ? { ...o.bonus } : typicalBonus(c, mv.teamId)
  };
  m.posts!.push({ teamId: mv.teamId, name: team.name, series: s, from: c.year, end: 'current' });
  // nouveau départ : conseil confiant, pilotes à convaincre ; la relation avec les commissaires te suit
  const r = c.reputation;
  r.fia = 62; r.fans = Math.round((r.fans + 55) / 2); r.drivers = 58;
  r.byDriver = {};
  for (const id of rosterOf(c, mv.teamId)) r.byDriver[id] = 58;
  c.lowRaces = 0;
  c.warnings = 0;
  boardMail(c, s === 'f1' ? 'mail.m.welcome.subject' : 'mail.m.welcomeJunior.subject', s === 'f1' ? 'mail.m.welcome.body' : 'mail.m.welcomeJunior.body', {
    name: `${c.character.first} ${c.character.last}`, team: team.name, year: c.year, target: m.target, budget: m.budget.toFixed(2)
  });
}

/** limogé : on cherche un nouveau poste (le jeu continue) */
export function managerFired(c: Career) {
  const m = c.manager!;
  ensureMarket(c);
  const team = c.teams[m.teamId];
  for (const p of m.posts ?? []) if (p.end === 'current') { p.end = 'fired'; p.to = c.year; }
  m.unemployed = true;
  m.contract = undefined;
  m.cote = Math.max(5, (m.cote ?? 40) - 8);
  m.projects = m.projects.filter((p) => p.status === 'done');
  for (const o of m.offers ?? []) if (o.status === 'open' && o.source === 'renewal') o.status = 'withdrawn';
  if (team) pushOpening(c, team.id, 'now', 'sacked');
  c.fired = false;
  c.lowRaces = 0;
  addMail(c, { from: AGENT, fromRole: 'role.headhunter', kind: 'internal', subjectKey: 'mail.job.firedAgent.subject', bodyKey: 'mail.job.firedAgent.body', params: { team: team?.name ?? '' }, action: { type: 'goto', data: { screen: 'market' } } });
}

/** fin de carrière choisie par le joueur */
export function retireManager(c: Career) {
  const m = c.manager!;
  for (const p of m.posts ?? []) if (p.end === 'current') { p.end = 'left'; p.to = c.year; }
  c.fired = true;
}

/** fin de saison (avant le passage à l'année suivante) : contrats échus */
export function marketSeasonEnd(c: Career) {
  const m = c.manager;
  if (!m) return;
  ensureMarket(c);
  for (const o of m.offers!) if (o.status === 'open' && o.start === 'now') o.status = 'expired';
  for (const a of m.applications!) if (a.status === 'pending') { a.status = 'rejected'; a.reason = 'job.why.seasonOver'; }
  const ct = m.contract;
  const renewed = ct && ct.until > c.year;
  if (!m.unemployed && !renewed && m.pendingMove?.teamId !== m.teamId) {
    // contrat terminé sans prolongation
    if (!m.pendingMove) {
      for (const p of m.posts ?? []) if (p.end === 'current') { p.end = 'expired'; p.to = c.year; }
      m.unemployed = true;
      m.contract = undefined;
      pushOpening(c, m.teamId, 'next', 'leaving');
    }
  }
}

/** nouvelle saison chargée : postes pourvus par l'IA, transfert signé appliqué */
export function marketNewSeason(c: Career) {
  const m = c.manager;
  if (!m) return;
  const rng = rngFor(c, 'newseason');
  for (const j of (c.jobs ?? []).filter((x) => x.status === 'open')) {
    if (m.pendingMove?.teamId === j.teamId) continue;
    // les postes « immédiats » non pourvus pendant la trêve restent ouverts au début de saison pour un sans-poste
    if (m.unemployed && j.start === 'now' && c.round === 0 && rng.chance(0.5)) continue;
    fillOpening(c, j, rng);
  }
  for (const o of m.offers ?? []) if (o.status === 'open' && o.source !== 'renewal' && o.start === 'next' && o.year < c.year) o.status = 'expired';
  if (m.pendingMove) takePendingMove(c);
  // sans poste en début de saison : les petites écuries ont toujours besoin de quelqu'un
  if (m.unemployed) {
    const cands = Object.values(c.teams).filter((t) => t.active && (m.cote ?? 40) >= coteNeeded(c, t.id) - 2).sort((a, b) => teamPrestige(c, b.id) - teamPrestige(c, a.id));
    for (const t of cands.slice(0, 2)) {
      if (hasOfferFrom(c, t.id)) continue;
      const o = offerFrom(c, t, 'approach', 'now', rng);
      o.expires = c.round + 3;
      m.offers!.unshift(o);
      offerMail(c, o, 'mail.job.approach.subject', 'mail.job.approachFree.body', {});
    }
  }
}

/** résumé du contrat en cours pour l'affichage */
export function contractSummary(c: Career): { team: string; until: number; salary: number; bonus: ContractBonus } | null {
  const ct = c.manager?.contract;
  if (!ct || c.manager?.unemployed) return null;
  return { team: c.teams[ct.teamId]?.name ?? ct.teamId, until: ct.until, salary: ct.salary, bonus: ct.bonus };
}

/** séries vers lesquelles on peut viser (montée, même niveau, descente) */
export function moveKind(c: Career, teamId: string): 'up' | 'same' | 'down' {
  const a = SERIES_ORDER.indexOf(playerSeries(c));
  const b = SERIES_ORDER.indexOf(seriesOfTeam(c, teamId));
  return b > a ? 'up' : b < a ? 'down' : 'same';
}
