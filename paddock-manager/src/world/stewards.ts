// Mode Manager : défendre ses pilotes devant les commissaires (plaidoirie en course, révision après la course).
// Un argument n'a de poids que s'il est confirmé par les preuves : les mêmes jauges que le directeur de course.
import type { Career, Incident, Penalty, SessionResultRow } from '../types';
import { ladder, penaltySeconds } from './rules';
import { applyRep } from './reputation';
import { classify, recomputeStandings } from './career';
import { addMail } from './mails';
import { clamp } from '../lib/util';
import { rosterOf, seriesOfTeam, feederRules, recomputeFeederStandings } from './feeder';

export interface PleaArg {
  id: string;
  key: string;          // texte de l'argument
  side: 'defend' | 'accuse';
  valid: boolean;       // confirmé par les preuves ?
  gauge?: string;       // jauge de preuve sur laquelle il repose
}

/** arguments possibles pour l'écurie dont le pilote est impliqué */
export function pleaArgs(inc: Incident, mine: Set<string>): PleaArg[] {
  const ev = inc.evidence;
  const ourA = mine.has(inc.a);
  const ourB = inc.b ? mine.has(inc.b) : false;
  if (!ourA && !ourB) return [];
  const args: PleaArg[] = [];
  const add = (id: string, side: PleaArg['side'], valid: boolean, gauge?: string) => args.push({ id, key: `plea.${id}`, side, valid, gauge });
  switch (inc.type) {
    case 'collision':
      if (ourA) {
        add('col.a.overlap', 'defend', ev.overlap >= 50, 'gauge.overlap');
        add('col.a.braking', 'defend', ev.brakingA <= 8, 'gauge.braking');
        add('col.a.noRoom', 'accuse', ev.spaceLeft < 0.8, 'gauge.space');
      } else {
        add('col.b.notAlongside', 'accuse', ev.overlap < 50, 'gauge.overlap');
        add('col.b.dive', 'accuse', ev.brakingA > 10, 'gauge.braking');
        add('col.b.room', 'defend', ev.spaceLeft >= 1, 'gauge.space');
        if (inc.victim && mine.has(inc.victim)) add('col.damage', 'accuse', inc.severity >= 2);
      }
      if (inc.lap <= 1) add('lap1', 'defend', true);
      break;
    case 'forcing':
      if (ourA) {
        add('for.notAlongside', 'defend', ev.overlap < 50, 'gauge.overlapRival');
        add('for.room', 'defend', ev.spaceLeft >= 1, 'gauge.space');
      } else {
        add('for.pushed', 'accuse', ev.overlap >= 50 && ev.spaceLeft < 1, 'gauge.overlapRival');
      }
      break;
    case 'track_limits':
      add('tl.noGain', 'defend', false, 'gauge.strikes');
      break;
    case 'pit_speeding':
      add('pit.margin', 'defend', (ev.pitSpeed ?? 81) <= 80.5, 'gauge.pitSpeed');
      break;
    case 'unsafe_release':
      if (ourA) add('ur.gap', 'defend', ev.spaceLeft >= 1, 'gauge.releaseGap');
      else add('ur.braked', 'accuse', ev.spaceLeft < 0.5, 'gauge.releaseGap');
      break;
    case 'impeding':
      if (ourA) add('imp.far', 'defend', ev.overlap >= 2.5, 'gauge.impedeGap');
      else add('imp.ruined', 'accuse', ev.overlap < 1.2, 'gauge.impedeGap');
      break;
    case 'jump_start':
      add('js.reaction', 'defend', (ev.reaction ?? 0) > 0, 'gauge.reaction');
      add('js.rock', 'defend', (ev.moved ?? 0) < 10, 'gauge.moved');
      break;
    case 'technical':
      add('tech.tolerance', 'defend', ev.detail === 'detail.techBorderline');
      break;
    default:
      break;
  }
  return args;
}

/** une décision des commissaires peut-elle être contestée par l'écurie ? */
export function canAppeal(c: Career, inc: Incident): boolean {
  const m = c.manager;
  if (!m || !inc.decision || inc.type === 'crash') return false;
  if (m.stewards.some((s) => s.incidentId === inc.id && s.kind === 'appeal')) return false;
  const mine = new Set(rosterOf(c, m.teamId));
  const target = inc.decision.responsible === 'a' ? inc.a : inc.decision.responsible === 'b' ? inc.b : undefined;
  const ours = Boolean(target && mine.has(target) && inc.decision.penalty !== 'none' && inc.decision.penalty !== 'warning');
  const rivalCleared = inc.decision.penalty === 'none' && (mine.has(inc.a) || (inc.b ? mine.has(inc.b) : false));
  return ours || rivalCleared;
}

export const APPEAL_FEE = 0.3; // M$ (droit de révision en F1)
/** droit de révision selon la série (M$) */
export function appealFee(c: Career): number {
  const s = c.manager ? seriesOfTeam(c, c.manager.teamId) : 'f1';
  return s === 'f1' ? APPEAL_FEE : s === 'f2' ? 0.02 : 0.01;
}

/**
 * Demande de révision : gagnée seulement si les commissaires se sont trompés en défaveur de l'écurie
 * (sanction plus lourde que le barème, mauvais responsable, ou adversaire fautif blanchi).
 */
export function appealDecision(c: Career, roundIdx: number, inc: Incident): { won: boolean; from: Penalty; to: Penalty } {
  const m = c.manager!;
  const mine = new Set(rosterOf(c, m.teamId));
  const dec = inc.decision!;
  const truthTarget = inc.truth.responsible === 'a' ? inc.a : inc.truth.responsible === 'b' ? inc.b : undefined;
  const decTarget = dec.responsible === 'a' ? inc.a : dec.responsible === 'b' ? inc.b : undefined;
  const l = ladder(inc.type, c.rules);
  let won = false;
  let to: Penalty = dec.penalty;
  if (decTarget && mine.has(decTarget)) {
    // notre pilote sanctionné : trop lourd ou pas responsable
    if (truthTarget !== decTarget) { won = true; to = 'none'; }
    else if (l.indexOf(dec.penalty) > l.indexOf(inc.truth.ideal)) { won = true; to = inc.truth.ideal; }
  } else if (dec.penalty === 'none' && truthTarget && !mine.has(truthTarget) && inc.truth.ideal !== 'none') {
    // l'adversaire fautif blanchi
    won = true;
    to = inc.truth.ideal;
  }
  const fee = appealFee(c);
  m.funds = Math.round((m.funds - fee) * 100) / 100;
  m.spent = Math.round((m.spent + fee) * 100) / 100;
  const ourDriver = mine.has(inc.a) ? inc.a : inc.b ?? inc.a;
  m.stewards.unshift({ year: c.year, round: roundIdx, incidentId: inc.id, kind: 'appeal', ok: true, won, type: inc.type, driverId: ourDriver, penalty: dec.penalty, final: won ? to : dec.penalty });
  if (m.stewards.length > 60) m.stewards.length = 60;
  if (won) {
    applyRep(c, 'teams', 1.5, 'cause.m.appealWon');
    applyRep(c, 'fia', 0.8, 'cause.m.appealWon');
    const target = decTarget && mine.has(decTarget) ? decTarget : truthTarget!;
    revisePenalty(c, roundIdx, inc, target, decTarget && mine.has(decTarget) ? dec.penalty : 'none', to);
  } else {
    applyRep(c, 'teams', -2, 'cause.m.appealLost');
  }
  addMail(c, {
    from: 'Commissaires de la FIA', fromRole: 'role.stewards', kind: 'fia',
    subjectKey: won ? 'mail.m.appealWon.subject' : 'mail.m.appealLost.subject',
    bodyKey: won ? 'mail.m.appealWon.body' : 'mail.m.appealLost.body',
    params: { type: `inc.type.${inc.type}`, from: `pen.${dec.penalty}`, to: `pen.${to}`, gp: c.calendar[roundIdx]?.name ?? '' }
  });
  return { won, from: dec.penalty, to };
}

/** temps perdu (ou rendu) par une sanction, pour corriger le classement après coup */
function timeOf(p: Penalty): number {
  if (p === 'position') return 2;
  return penaltySeconds(p);
}

/** révise le classement d'une course déjà enregistrée (F1 ou F2 / F3) */
export function revisePenalty(c: Career, roundIdx: number, inc: Incident, driverId: string, from: Penalty, to: Penalty) {
  const series = c.manager ? seriesOfTeam(c, c.manager.teamId) : 'f1';
  if (series !== 'f1') {
    const res = c.feeder?.[series].results[String(roundIdx)];
    const rows = inc.session === 'sprint' ? res?.sprint : inc.session === 'race' ? res?.feature : undefined;
    const row = rows?.find((r) => r.driverId === driverId);
    if (!res || !rows || !row) return;
    if (from === 'dsq' && to !== 'dsq') row.status = 'ok';
    row.penalty = clamp(Math.round((row.penalty - timeOf(from) + timeOf(to)) * 10) / 10, 0, 999);
    const rules = feederRules(c, series);
    const re = classify(rows, inc.session === 'sprint' ? rules.sprintPoints : rules.points, true);
    if (inc.session === 'sprint') res.sprint = re; else res.feature = re;
    recomputeFeederStandings(c, series);
    return;
  }
  const ev = c.calendar[roundIdx];
  const rows: SessionResultRow[] | undefined = inc.session === 'sprint' ? ev.sprintResult : inc.session === 'race' ? ev.result : undefined;
  if (!rows) return;
  const row = rows.find((r) => r.driverId === driverId);
  if (!row) return;
  if (from === 'dsq' && to !== 'dsq') row.status = 'ok';
  row.penalty = clamp(Math.round((row.penalty - timeOf(from) + timeOf(to)) * 10) / 10, 0, 999);
  const pts = inc.session === 'sprint' ? c.rules.sprintPoints : c.rules.points;
  const re = classify(rows, pts, inc.session === 'race' && c.rules.fastestLapPoint);
  if (inc.session === 'sprint') ev.sprintResult = re; else { ev.result = re; ev.winnerId = re.find((r) => r.pos === 1)?.driverId; }
  recomputeStandings(c);
}
