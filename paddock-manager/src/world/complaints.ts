// Plaintes, réclamations et appels après la course
import type { Appeal, Career, Complaint, Incident, Penalty } from '../types';
import { uid, deepClone } from '../lib/util';
import { Rng, hashStr } from '../lib/rng';
import { applyRep } from './reputation';
import { addMail, fiaMail } from './mails';
import { ladder, penaltyDistance, penaltySeconds, adaptPenalty } from './rules';
import { classify, recomputeStandings, teamOf, driverName } from './career';

const rngFor = (c: Career, salt: string) => new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-${salt}`)) >>> 0);

/** Génère les plaintes à partir des décisions de la course */
export function generateComplaints(c: Career, incidents: Incident[], roundIdx: number) {
  const rng = rngFor(c, 'complaints');
  const procedural = c.difficulty === 'difficile' || c.difficulty === 'realite' ? 1.4 : c.difficulty === 'exploration' || c.difficulty === 'facile' ? 0.5 : 1;
  const MAX_PER_RACE = c.difficulty === 'difficile' || c.difficulty === 'realite' ? 4 : 3;
  let count = 0;
  for (const inc of incidents) {
    if (!inc.decision || inc.type === 'crash' || inc.type === 'quota') continue;
    const accused = inc.decision.responsible === 'a' ? inc.a : inc.decision.responsible === 'b' ? inc.b : undefined;
    const victim = inc.decision.responsible === 'a' ? inc.b : inc.decision.responsible === 'b' ? inc.a : undefined;
    const dist = penaltyDistance(inc.decision.penalty, inc.truth.ideal, inc.type, c.rules);
    const l = ladder(inc.type, c.rules);
    const harsher = l.indexOf(inc.decision.penalty) > l.indexOf(inc.truth.ideal);
    const wrongDriver = inc.truth.responsible !== 'none' && inc.decision.responsible !== inc.truth.responsible;
    if (accused && inc.decision.penalty !== 'none') {
      // on conteste rarement un simple avertissement
      const mild = inc.decision.penalty === 'warning' ? 0.3 : 1;
      const p = (wrongDriver ? 0.7 : harsher ? 0.5 : dist === 0 ? 0.08 : 0.04) * procedural * mild;
      if (count < MAX_PER_RACE && rng.chance(p) && ++count) push(c, inc, teamOf(c, accused)?.id, 'contest', roundIdx);
    }
    if (inc.b && (inc.decision.penalty === 'none' || !harsher && dist > 0)) {
      const guilty = inc.truth.responsible === 'a' ? inc.a : inc.truth.responsible === 'b' ? inc.b : undefined;
      const harmed = guilty === inc.a ? inc.b : guilty === inc.b ? inc.a : victim;
      const pp = Math.min(0.5, 0.1 + 0.12 * Math.max(1, dist)) * procedural;
      if (count < MAX_PER_RACE && guilty && harmed && rng.chance(pp) && ++count) push(c, inc, teamOf(c, harmed)?.id, 'protest', roundIdx);
    }
  }
}

function push(c: Career, inc: Incident, teamId: string | undefined, kind: Complaint['kind'], roundIdx: number) {
  if (!teamId || c.complaints.some((x) => x.incident.id === inc.id && x.teamId === teamId)) return;
  const team = c.teams[teamId];
  const cpl: Complaint = { id: uid('cpl'), year: c.year, round: roundIdx, teamId, incident: deepClone(inc), kind, status: 'open' };
  c.complaints.unshift(cpl);
  c.stats.contested++;
  addMail(c, {
    from: team?.principal ?? teamId, fromRole: 'role.teamPrincipal', teamId, kind: 'team',
    subjectKey: kind === 'contest' ? 'mail.contest.subject' : 'mail.protest.subject',
    bodyKey: kind === 'contest' ? 'mail.contest.body' : 'mail.protest.body',
    params: { team: team?.name ?? teamId, a: driverName(c, inc.a), b: inc.b ? driverName(c, inc.b) : '', lap: inc.lap },
    action: { type: 'goto', data: { screen: 'complaints' } }
  });
}

/** Change la sanction d'un incident déjà classé et recalcule le résultat de la course */
export function revisePenalty(c: Career, cpl: Complaint, responsible: 'a' | 'b' | 'none', penalty: Penalty) {
  const inc = cpl.incident;
  const ev = cpl.year === c.year ? c.calendar[cpl.round] : undefined;
  const before = inc.decision;
  const target = (r: 'a' | 'b' | 'none') => (r === 'a' ? inc.a : r === 'b' ? inc.b : undefined);
  if (ev?.result && inc.session === 'race') {
    const oldDriver = before ? target(before.responsible) : undefined;
    const newDriver = target(responsible);
    for (const row of ev.result) {
      if (oldDriver && row.driverId === oldDriver) {
        row.penalty -= penaltySeconds(before!.penalty);
        if (before!.penalty === 'dsq') row.status = 'ok';
      }
      if (newDriver && row.driverId === newDriver) {
        row.penalty += penaltySeconds(penalty);
        if (penalty === 'dsq') row.status = 'dsq';
      }
    }
    ev.result = classify(ev.result, c.rules.points, c.rules.fastestLapPoint);
    ev.winnerId = ev.result[0]?.driverId;
    recomputeStandings(c);
  }
  inc.decision = { responsible, penalty, at: before?.at ?? 0 };
  const log = c.log.find((l) => l.incidentId === inc.id);
  if (log) {
    log.penalty = penalty;
    log.responsibleOk = responsible === inc.truth.responsible;
  }
}

/** Le joueur traite une plainte */
export function resolveComplaint(c: Career, cplId: string, action: 'maintain' | 'revise' | 'reject', revised?: { responsible: 'a' | 'b' | 'none'; penalty: Penalty }) {
  const cpl = c.complaints.find((x) => x.id === cplId);
  if (!cpl || cpl.status !== 'open') return;
  const inc = cpl.incident;
  const team = cpl.teamId;
  const rng = rngFor(c, `cpl-${cplId}`);
  const distBefore = inc.decision ? penaltyDistance(inc.decision.penalty, inc.truth.ideal, inc.type, c.rules) + (inc.decision.responsible !== inc.truth.responsible && inc.truth.responsible !== 'none' ? 2 : 0) : 3;

  if (action === 'revise' && revised) {
    const distAfter = penaltyDistance(revised.penalty, inc.truth.ideal, inc.type, c.rules) + (revised.responsible !== inc.truth.responsible && inc.truth.responsible !== 'none' ? 2 : 0);
    revisePenalty(c, cpl, revised.responsible, revised.penalty);
    cpl.status = 'revised';
    if (distAfter < distBefore) {
      applyRep(c, 'fia', 1, 'cause.revisedBetter');
      applyRep(c, 'teams', 2, 'cause.revisedBetter', {}, { team });
    } else {
      applyRep(c, 'fia', -2, 'cause.revisedWorse');
      applyRep(c, 'fans', -1, 'cause.revisedWorse');
    }
    return;
  }
  cpl.status = action === 'maintain' ? 'maintained' : 'rejected';
  // garder une mauvaise décision expose à un appel
  const appealChance = c.difficulty === 'exploration' || c.difficulty === 'facile' ? 0.25 : 0.6;
  if (distBefore >= 1 && rng.chance(appealChance * Math.min(1, distBefore / 2 + 0.3))) {
    const ap: Appeal = {
      id: uid('appeal'), year: c.year, round: c.round, complaintId: cpl.id, teamId: team,
      teamArguments: teamArguments(inc, rng), status: 'scheduled'
    };
    c.appeals.unshift(ap);
    cpl.status = 'appeal';
    cpl.appealId = ap.id;
    fiaMail(c, 'mail.appeal.subject', 'mail.appeal.body', { team: c.teams[team]?.name ?? team }, { action: { type: 'goto', data: { screen: 'complaints' } } });
  } else if (distBefore === 0) {
    applyRep(c, 'fia', 1, 'cause.complaintHandled');
  } else {
    applyRep(c, 'teams', -1, 'cause.complaintDismissed', {}, { team });
  }
}

function teamArguments(inc: Incident, rng: Rng): string[] {
  const pool = ['arg.team.overlap', 'arg.team.space', 'arg.team.braking', 'arg.team.precedent', 'arg.team.harsh', 'arg.team.racing'];
  return rng.shuffle([...pool]).slice(0, 3).filter(Boolean).map((k) => (inc.type === 'track_limits' && k === 'arg.team.overlap' ? 'arg.team.limits' : k));
}

/** Arguments que le joueur peut présenter (forts si basés sur des preuves consultées) */
export function playerArgumentOptions(inc: Incident): { key: string; strong: boolean }[] {
  const supports = inc.decision?.responsible === inc.truth.responsible;
  return [
    { key: 'arg.player.replay', strong: inc.viewed.replay && supports },
    { key: 'arg.player.telemetry', strong: inc.viewed.telemetry && supports },
    { key: 'arg.player.statements', strong: inc.viewed.statements && supports },
    { key: 'arg.player.consistency', strong: false },
    { key: 'arg.player.authority', strong: false }
  ];
}

export function hearAppeal(c: Career, appealId: string, chosen: string[]): 'won' | 'lost' {
  const ap = c.appeals.find((a) => a.id === appealId);
  const cpl = c.complaints.find((x) => x.id === ap?.complaintId);
  if (!ap || !cpl || ap.status !== 'scheduled') return 'lost';
  const inc = cpl.incident;
  const options = playerArgumentOptions(inc);
  const dist = inc.decision ? penaltyDistance(inc.decision.penalty, inc.truth.ideal, inc.type, c.rules) + (inc.decision.responsible !== inc.truth.responsible && inc.truth.responsible !== 'none' ? 2 : 0) : 3;
  let p = dist === 0 ? 0.8 : dist === 1 ? 0.5 : 0.2;
  for (const k of chosen) {
    const o = options.find((x) => x.key === k);
    p += o?.strong ? 0.13 : k === 'arg.player.consistency' ? 0.03 : -0.08;
  }
  if (c.character.background === 'juriste') p += 0.1;
  const won = rngFor(c, `appeal-${appealId}`).chance(Math.max(0.05, Math.min(0.95, p)));
  ap.playerArguments = chosen;
  ap.status = 'done';
  ap.verdict = won ? 'won' : 'lost';
  if (won) {
    c.stats.appealsWon++;
    applyRep(c, 'fia', 3, 'cause.appealWon');
    applyRep(c, 'teams', 0.5, 'cause.appealWon');
    fiaMail(c, 'mail.appealWon.subject', 'mail.appealWon.body', { team: c.teams[ap.teamId]?.name ?? ap.teamId });
  } else {
    c.stats.appealsLost++;
    const ideal = adaptPenalty(inc.truth.ideal, inc.type, c.rules);
    revisePenalty(c, cpl, inc.truth.responsible, inc.truth.responsible === 'none' ? 'none' : ideal);
    applyRep(c, 'fia', -4, 'cause.appealLost');
    applyRep(c, 'teams', -2, 'cause.appealLost', {}, { team: ap.teamId });
    fiaMail(c, 'mail.appealLost.subject', 'mail.appealLost.body', { team: c.teams[ap.teamId]?.name ?? ap.teamId });
  }
  return ap.verdict;
}

/** Convocation après la course : le joueur tranche avec la déclaration des pilotes */
export function decideDeferred(c: Career, incidentId: string, responsible: 'a' | 'b' | 'none', penalty: Penalty) {
  const idx = c.deferred.findIndex((x) => x.id === incidentId);
  if (idx < 0) return;
  const inc = c.deferred[idx];
  c.deferred.splice(idx, 1);
  // la convocation concerne toujours la dernière course disputée
  const last = [...c.calendar].reverse().find((e) => e.status === 'done');
  const cpl: Complaint = { id: uid('def'), year: c.year, round: last ? c.calendar.indexOf(last) : 0, teamId: '', incident: inc, kind: 'contest', status: 'revised' };
  inc.decision = { responsible: 'none', penalty: 'none', at: inc.t };
  revisePenalty(c, cpl, responsible, penalty);
  inc.status = 'decided';
  const dist = penaltyDistance(penalty, inc.truth.ideal, inc.type, c.rules) + (responsible !== inc.truth.responsible && inc.truth.responsible !== 'none' ? 2 : 0);
  applyRep(c, 'drivers', 1, 'cause.summonsHeard');
  applyRep(c, 'fia', dist === 0 ? 1.5 : dist === 1 ? 0 : -2, dist <= 1 ? 'cause.goodDecision' : 'cause.badDecision');
  c.log.push({
    year: c.year, round: cpl.round, session: inc.session, type: inc.type, severity: inc.severity, penalty, ideal: inc.truth.ideal,
    responsibleOk: responsible === inc.truth.responsible, incidentId: inc.id, teamId: teamOf(c, inc.a)?.id ?? '', driverId: inc.a,
    evidence: ['statements', ...(inc.viewed.replay ? ['replay'] : []), ...(inc.viewed.telemetry ? ['telemetry'] : [])]
  });
}
