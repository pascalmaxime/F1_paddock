// Lisibilité des incidents : récit factuel, jauges des preuves avec les seuils du règlement,
// guide des sanctions, tableau des neutralisations et aperçu de l'effet d'une sanction.
// Rien ici ne donne la réponse : ce sont les faits et les règles, comme pour de vrais commissaires.
import type { Difficulty, Incident, IncidentType, Penalty, RuleSet } from '../types';
import { ladder, penaltySeconds } from '../world/rules';
import type { Session } from './session';

export interface Line { key: string; params: Record<string, string | number> }

// ------------------------------------------------------------------ récit

/** Ce qui s'est passé, en phrases simples, à partir des preuves (identiques à celles du replay) */
export function narrate(inc: Incident, codeOf: (id?: string) => string): Line[] {
  const ev = inc.evidence;
  const a = codeOf(inc.a), b = codeOf(inc.b), v = codeOf(inc.victim);
  const P = { a, b, corner: inc.corner };
  const out: Line[] = [];
  switch (inc.type) {
    case 'collision':
      out.push({ key: 'narr.collision', params: { ...P, speed: ev.speedA } });
      out.push({ key: 'narr.overlap', params: { ...P, v: ev.overlap } });
      out.push({ key: ev.brakingA >= 0 ? 'narr.brakeLater' : 'narr.brakeEarlier', params: { ...P, v: Math.abs(ev.brakingA) } });
      out.push({ key: 'narr.space', params: { ...P, v: ev.spaceLeft } });
      out.push({ key: inc.severity >= 3 ? 'narr.cons.retire' : inc.severity === 2 ? 'narr.cons.damage' : 'narr.cons.light', params: { ...P, v: v || b } });
      break;
    case 'forcing':
      out.push({ key: ev.detail === 'detail.offTrackGain' ? 'narr.forcing.gain' : 'narr.forcing.push', params: P });
      out.push({ key: 'narr.overlapForcing', params: { ...P, v: ev.overlap } });
      out.push({ key: 'narr.spaceForcing', params: { ...P, v: ev.spaceLeft } });
      break;
    case 'track_limits':
      out.push({ key: 'narr.limits', params: { ...P, n: ev.detail === 'detail.limits4' ? '4' : '3' } });
      break;
    case 'unsafe_release':
      out.push({ key: 'narr.release', params: { ...P, v: ev.spaceLeft } });
      break;
    case 'pit_speeding':
      out.push({ key: 'narr.pit', params: { ...P, v: ev.pitSpeed ?? 0 } });
      break;
    case 'impeding':
      out.push({ key: 'narr.impede', params: { ...P, v: ev.overlap } });
      out.push({ key: ev.detail === 'detail.impedingWarned' ? 'narr.impede.warned' : 'narr.impede.notWarned', params: P });
      break;
    case 'technical':
      out.push({ key: ev.detail === 'detail.techFail' ? 'narr.tech.fail' : 'narr.tech.borderline', params: P });
      break;
    case 'jump_start':
      out.push({ key: (ev.reaction ?? 0) < 0 ? 'narr.jump.before' : 'narr.jump.after', params: { ...P, r: ev.reaction ?? 0, m: ev.moved ?? 0 } });
      break;
    case 'crash':
      out.push({ key: `narr.${(ev.detail ?? 'detail.crash.debris').replace('detail.', '')}`, params: P });
      break;
    default:
      break;
  }
  return out;
}

// ------------------------------------------------------------------ jauges

export interface Mark { at: number; key: string }
export interface EvidenceGauge {
  key: string;          // libellé (i18n)
  value: number;
  unit: string;
  min: number;
  max: number;
  marks: Mark[];        // seuils du règlement
  decimals?: number;
}

/** Les preuves sous forme de jauges, avec les seuils qui comptent pour la décision */
export function evidenceGauges(inc: Incident): EvidenceGauge[] {
  const ev = inc.evidence;
  switch (inc.type) {
    case 'collision':
      return [
        { key: 'gauge.overlap', value: ev.overlap, unit: '%', min: 0, max: 100, marks: [{ at: 50, key: 'mark.mirrors' }] },
        { key: 'gauge.braking', value: ev.brakingA, unit: 'm', min: -5, max: 25, marks: [{ at: 4, key: 'mark.normalBrake' }, { at: 8, key: 'mark.lateBrake' }] },
        { key: 'gauge.space', value: ev.spaceLeft, unit: '', min: 0, max: 1.6, decimals: 1, marks: [{ at: 0.5, key: 'mark.tight' }, { at: 1, key: 'mark.carWidth' }] }
      ];
    case 'forcing':
      return [
        { key: 'gauge.overlapRival', value: ev.overlap, unit: '%', min: 0, max: 100, marks: [{ at: 50, key: 'mark.mirrors' }] },
        { key: 'gauge.space', value: ev.spaceLeft, unit: '', min: 0, max: 1.6, decimals: 1, marks: [{ at: 0.5, key: 'mark.tight' }, { at: 1, key: 'mark.carWidth' }] }
      ];
    case 'unsafe_release':
      return [{ key: 'gauge.releaseGap', value: ev.spaceLeft, unit: 's', min: 0, max: 2, decimals: 1, marks: [{ at: 0.2, key: 'mark.veryTight' }, { at: 0.6, key: 'mark.safeGap' }] }];
    case 'pit_speeding':
      return [{ key: 'gauge.pitSpeed', value: ev.pitSpeed ?? 80, unit: 'km/h', min: 78, max: 86, decimals: 1, marks: [{ at: 80, key: 'mark.pitLimit' }, { at: 82.5, key: 'mark.dtThreshold' }] }];
    case 'impeding':
      return [{ key: 'gauge.impedeGap', value: ev.overlap, unit: 's', min: 0, max: 5, decimals: 1, marks: [{ at: 0.9, key: 'mark.lapRuined' }, { at: 2, key: 'mark.impeded' }] }];
    case 'jump_start':
      return [
        { key: 'gauge.reaction', value: ev.reaction ?? 0, unit: 's', min: -0.15, max: 0.35, decimals: 3, marks: [{ at: 0, key: 'mark.lightsOut' }] },
        { key: 'gauge.moved', value: ev.moved ?? 0, unit: 'cm', min: 0, max: 100, marks: [{ at: 10, key: 'mark.movement' }, { at: 50, key: 'mark.bigGain' }] }
      ];
    case 'track_limits':
      return [{ key: 'gauge.strikes', value: ev.detail === 'detail.limits4' ? 4 : 3, unit: '', min: 0, max: 6, marks: [{ at: 3, key: 'mark.bw' }, { at: 4, key: 'mark.penaltyStrike' }] }];
    default:
      return [];
  }
}

// ------------------------------------------------------------------ guide des sanctions

/** Quand utiliser chaque sanction du barème, selon l'époque */
export function penaltyGuide(type: IncidentType, rules: RuleSet): { pen: Penalty; key: string }[] {
  const old = !rules.timePenalties;
  return ladder(type, rules).map((pen) => {
    const eraKey = old && (pen === 'dt' || pen === 'sg') ? `guide.${type}.${pen}.old` : `guide.${type}.${pen}`;
    return { pen, key: eraKey };
  });
}

/** Sanction du barème qui correspond à la conséquence visible (si le pilote est jugé responsable) */
export function matchingPenalty(inc: Incident, rules: RuleSet): Penalty | null {
  const ev = inc.evidence;
  const l = ladder(inc.type, rules);
  const pick = (modern: Penalty, oldP: Penalty): Penalty | null => {
    const p = rules.timePenalties ? modern : oldP;
    if (l.includes(p)) return p;
    if (p === 'p10' && l.includes('p5')) return 'p5';
    return null;
  };
  switch (inc.type) {
    case 'collision': return inc.severity >= 3 ? pick('p10', 'sg') : pick('p5', 'dt');
    case 'forcing': return ev.detail === 'detail.offTrackGain' ? 'position' : pick('p5', 'dt');
    case 'track_limits': return ev.detail === 'detail.limits4' ? (l.includes('p5') ? 'p5' : 'dt') : 'bw';
    case 'unsafe_release': return ev.spaceLeft <= 0.2 ? pick('p10', 'dt') : pick('p5', 'dt');
    case 'pit_speeding': return (ev.pitSpeed ?? 0) > 82.5 ? 'dt' : pick('p5', 'dt');
    case 'impeding': return ev.overlap < 0.9 ? 'grid5' : 'grid3';
    case 'technical': return ev.detail === 'detail.techFail' ? 'dsq' : 'warning';
    case 'jump_start': return (ev.moved ?? 0) >= 50 ? pick('p10', 'dt') : pick('p5', 'dt');
    default: return null;
  }
}

/** Le guide surligne la sanction qui va avec la conséquence, sauf en Réalité */
export const highlightGuide = (d: Difficulty) => d !== 'realite';

// ------------------------------------------------------------------ neutralisations

/** Tableau situation → neutralisation (essais/qualifs : jaune ou drapeau rouge) */
export function neutralTable(rules: RuleSet, timed: boolean): { detail: string; level: number }[] {
  if (timed) return [
    { detail: 'detail.crash.debris', level: 1 },
    { detail: 'detail.crash.offline', level: 4 },
    { detail: 'detail.crash.ontrack', level: 4 },
    { detail: 'detail.crash.barrier', level: 4 }
  ];
  return [
    { detail: 'detail.crash.debris', level: 1 },
    { detail: 'detail.crash.offline', level: rules.vsc ? 2 : 3 },
    { detail: 'detail.crash.ontrack', level: 3 },
    { detail: 'detail.crash.barrier', level: 4 }
  ];
}

// ------------------------------------------------------------------ aperçu

/** Effet probable d'une sanction sur le classement, à partir des écarts actuels */
export function previewPenalty(s: Session, inc: Incident, resp: 'a' | 'b' | 'none', pen: Penalty): Line {
  if (resp === 'none' || pen === 'none') return { key: 'prev.none', params: {} };
  const targetId = resp === 'a' ? inc.a : inc.b;
  const otherId = resp === 'a' ? inc.b : inc.a;
  const code = s.codeOf(targetId);
  if (pen === 'warning') return { key: 'prev.warning', params: { a: code } };
  if (pen === 'bw') return { key: 'prev.bw', params: { a: code } };
  if (pen === 'grid3' || pen === 'grid5') return { key: 'prev.grid', params: { a: code, n: pen === 'grid3' ? 3 : 5 } };
  if (pen === 'dsq') return { key: 'prev.dsq', params: { a: code } };
  if (s.isTimed()) return { key: 'prev.timed', params: { a: code } };
  const order = s.order().filter((c) => c.status !== 'dsq');
  const idx = order.findIndex((c) => c.driverId === targetId);
  if (idx < 0) return { key: 'prev.none', params: {} };
  const me = order[idx];
  if (me.status === 'out') return { key: 'prev.out', params: { a: code } };
  if (pen === 'position') {
    const other = order.findIndex((c) => c.driverId === otherId);
    if (other < 0 || other > idx) return { key: 'prev.positionDone', params: { a: code, b: s.codeOf(otherId) } };
    return { key: 'prev.position', params: { a: code, b: s.codeOf(otherId), from: idx + 1, to: other + 1 } };
  }
  const secs = penaltySeconds(pen);
  // temps d'avance de chaque voiture derrière (approximation par la distance)
  let lost = 0;
  for (let j = idx + 1; j < order.length; j++) {
    const o = order[j];
    if (o.status !== 'run' && o.status !== 'fin') continue;
    const gap = (me.dist - o.dist) * me.lapTime;
    if (gap < secs) lost++;
    else break;
  }
  return { key: pen === 'dt' || pen === 'sg' ? 'prev.stop' : 'prev.time', params: { a: code, s: secs, pos: idx + 1, newpos: idx + 1 + lost } };
}
