// Effets d'une décision du directeur sur la carrière : réputations, cohérence, permis, journal
import type { Career, DecisionLog, Incident, Penalty } from '../types';
import { applyRep } from '../world/reputation';
import { penaltyDistance, ladder } from '../world/rules';
import { addLicencePoints, teamOf, driverName } from '../world/career';

export interface DecisionOutcome {
  dist: number;
  responsibleOk: boolean;
  inconsistent: boolean;
  similar?: DecisionLog;
}

/** Dernière décision comparable (même type, même gravité) : « précédent » affiché au joueur */
export function lastSimilar(c: Career, inc: Incident): DecisionLog | undefined {
  return [...c.log].reverse().find((l) => l.type === inc.type && l.severity === inc.severity && l.incidentId !== inc.id);
}

function modePenalty(c: Career, inc: Incident): Penalty | null {
  const same = c.log.filter((l) => l.type === inc.type && l.severity === inc.severity).slice(-6);
  if (same.length < 2) return null;
  const counts = new Map<Penalty, number>();
  for (const l of same) counts.set(l.penalty, (counts.get(l.penalty) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * Applique les conséquences d'une décision (appelé quand le joueur valide).
 * Les sanctions sur la piste sont appliquées par la séance (Session.applyDecision).
 */
export function applyDecisionEffects(c: Career, inc: Incident, responsible: 'a' | 'b' | 'none', penalty: Penalty, auto = false): DecisionOutcome {
  const rules = c.rules;
  const responsibleOk = inc.truth.responsible === 'none' ? responsible === 'none' || penalty === 'none' || penalty === 'warning' : responsible === inc.truth.responsible;
  let dist = penaltyDistance(penalty, inc.truth.ideal, inc.type, rules);
  if (!responsibleOk) dist = Math.max(dist, 2);
  const targetId = responsible === 'a' ? inc.a : responsible === 'b' ? inc.b : undefined;
  const target = targetId ? c.drivers[targetId] : undefined;
  const team = targetId ? teamOf(c, targetId)?.id : undefined;
  const l = ladder(inc.type, rules);
  const harsher = l.indexOf(penalty) > l.indexOf(inc.truth.ideal);
  const params = { a: driverName(c, inc.a), b: inc.b ? driverName(c, inc.b) : '' };
  const w = auto ? 0.5 : 1; // décisions automatiques (séance simulée) : effets atténués

  if (dist === 0) {
    applyRep(c, 'fia', 1.2 * w, 'cause.goodDecision', params);
    applyRep(c, 'fans', 0.3 * w, 'cause.goodDecision', params);
    applyRep(c, 'drivers', 0.5 * w, 'cause.goodDecision', params, { driver: targetId });
    applyRep(c, 'teams', 0.7 * w, 'cause.goodDecision', params, { team });
  } else if (dist === 1) {
    if (harsher) applyRep(c, 'teams', -0.6 * w, 'cause.slightlyHarsh', params, { team });
    else applyRep(c, 'fia', -0.6 * w, 'cause.slightlyLenient', params);
  } else {
    applyRep(c, 'fia', -1.6 * w, 'cause.badDecision', params);
    applyRep(c, 'teams', -1.0 * w, 'cause.badDecision', params, { team });
    applyRep(c, 'drivers', -0.8 * w, 'cause.badDecision', params, { driver: targetId });
  }
  // sanction lourde contre un pilote très populaire
  if (target && target.popularity >= 75 && ['p10', 'dt', 'sg', 'dsq', 'grid5'].includes(penalty)) applyRep(c, 'fans', -1.5 * w, 'cause.popularPenalised', params);
  // laisser courir une bagarre propre plaît aux fans
  if (penalty === 'none' && inc.truth.responsible === 'none' && (inc.type === 'collision' || inc.type === 'forcing')) applyRep(c, 'fans', 1.2 * w, 'cause.letThemRace', params);

  // cohérence avec les décisions passées
  const mode = modePenalty(c, inc);
  let inconsistent = false;
  if (mode && responsible !== 'none') {
    const d = penaltyDistance(penalty, mode, inc.type, rules);
    if (d >= 2) {
      inconsistent = true;
      applyRep(c, 'fia', -0.8 * w, 'cause.inconsistent', params);
      applyRep(c, 'drivers', -0.5 * w, 'cause.inconsistent', params);
    } else if (d === 0) {
      applyRep(c, 'fia', 0.3 * w, 'cause.consistent', params);
    }
  }
  const similar = lastSimilar(c, inc);

  if (targetId && penalty !== 'none') addLicencePoints(c, targetId, penalty);
  if (targetId && (penalty === 'grid3' || penalty === 'grid5')) c.pendingGrid[targetId] = (c.pendingGrid[targetId] ?? 0) + (penalty === 'grid3' ? 3 : 5);

  c.stats.decisions++;
  c.log.push({
    year: c.year, round: c.round, session: inc.session, type: inc.type, severity: inc.severity,
    penalty, ideal: inc.truth.ideal, responsibleOk, incidentId: inc.id,
    teamId: team ?? teamOf(c, inc.a)?.id ?? '', driverId: targetId ?? inc.a,
    evidence: Object.entries(inc.viewed).filter(([, v]) => v).map(([k]) => k)
  });
  if (c.log.length > 600) c.log.splice(0, c.log.length - 600);
  return { dist, responsibleOk, inconsistent, similar };
}
