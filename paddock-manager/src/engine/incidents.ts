// Fabrication des incidents : vérité cachée (qui est responsable, sanction juste) et preuves
import type { Difficulty, Evidence, Incident, IncidentType, Penalty, RuleSet, SessionKind } from '../types';
import type { Rng } from '../lib/rng';
import { adaptPenalty } from '../world/rules';
import { uid } from '../lib/util';

/** plus c'est difficile, plus les preuves sont ambiguës */
const NOISE: Record<Difficulty, number> = { exploration: 0.4, facile: 0.6, moyen: 1, difficile: 1.3, realite: 1.5 };

export interface IncidentInput {
  session: SessionKind; type: IncidentType; t: number; lap: number; corner: number;
  a: string; b?: string; severity: 1 | 2 | 3 | 4;
}

export function makeIncident(inp: IncidentInput, rules: RuleSet, difficulty: Difficulty, rng: Rng, opts: { pitSpeed?: number } = {}): Incident {
  const noise = NOISE[difficulty];
  let responsible: 'a' | 'b' | 'none' = 'a';
  let ideal: Penalty = 'none';
  const ev: Evidence = { speedA: 0, speedB: 0, brakingA: 0, overlap: 0, spaceLeft: 0 };
  let neutralisation: Incident['neutralisation'] = 0;

  switch (inp.type) {
    case 'collision': {
      const r = rng.next();
      responsible = r < 0.58 ? 'a' : r < 0.78 ? 'b' : 'none';
      // sanction juste déduite de la conséquence visible : contact → +5 s, abandon provoqué → +10 s
      ideal = responsible === 'none' ? 'none' : inp.severity >= 3 ? 'p10' : 'p5';
      // a = attaquant (intérieur), b = défenseur
      ev.speedA = Math.round(rng.range(140, 290));
      ev.speedB = Math.round(ev.speedA - rng.range(-8, 12));
      if (responsible === 'a') { ev.brakingA = Math.round(rng.gauss(12, 4 * noise)); ev.overlap = Math.round(rng.gauss(22, 12 * noise)); ev.spaceLeft = Math.round(rng.gauss(0.9, 0.25 * noise) * 10) / 10; }
      else if (responsible === 'b') { ev.brakingA = Math.round(rng.gauss(2, 4 * noise)); ev.overlap = Math.round(rng.gauss(62, 12 * noise)); ev.spaceLeft = Math.round(rng.gauss(0.3, 0.2 * noise) * 10) / 10; }
      else { ev.brakingA = Math.round(rng.gauss(5, 4 * noise)); ev.overlap = Math.round(rng.gauss(45, 12 * noise)); ev.spaceLeft = Math.round(rng.gauss(0.6, 0.2 * noise) * 10) / 10; }
      if (inp.severity >= 3) neutralisation = rng.chance(0.6) ? 3 : 2;
      break;
    }
    case 'forcing': {
      // a = défenseur qui pousse dehors, ou attaquant qui gagne en dehors de la piste
      const offTrackGain = rng.chance(0.45);
      responsible = rng.chance(0.82) ? 'a' : 'none';
      ideal = responsible === 'none' ? 'none' : offTrackGain ? 'position' : 'p5';
      ev.speedA = Math.round(rng.range(150, 300)); ev.speedB = ev.speedA + Math.round(rng.range(-6, 6));
      ev.overlap = Math.round(rng.gauss(responsible === 'a' ? 55 : 30, 12 * noise));
      ev.spaceLeft = Math.round(rng.gauss(responsible === 'a' ? 0.2 : 0.8, 0.2 * noise) * 10) / 10;
      ev.brakingA = Math.round(rng.gauss(3, 3 * noise));
      ev.detail = offTrackGain ? 'detail.offTrackGain' : 'detail.pushedOff';
      break;
    }
    case 'track_limits':
      responsible = 'a';
      ideal = inp.severity >= 2 ? 'p5' : 'bw';
      ev.detail = inp.severity >= 2 ? 'detail.limits4' : 'detail.limits3';
      break;
    case 'unsafe_release':
      responsible = rng.chance(0.8) ? 'a' : 'none';
      ev.spaceLeft = Math.max(0.1, Math.round(rng.gauss(responsible === 'a' ? 0.35 : 1.1, 0.2 * noise) * 10) / 10);
      // écart très court (la voiture qui arrive a dû s'écarter) → +10 s, sinon +5 s
      ideal = responsible === 'none' ? 'none' : ev.spaceLeft <= 0.2 ? 'p10' : 'p5';
      ev.detail = 'detail.unsafeRelease';
      break;
    case 'pit_speeding':
      responsible = 'a';
      ev.pitSpeed = opts.pitSpeed ?? Math.round(rng.range(80.4, 84) * 10) / 10;
      ideal = ev.pitSpeed > 82.5 ? 'dt' : 'p5';
      ev.detail = 'detail.pitSpeed';
      break;
    case 'impeding':
      responsible = rng.chance(0.65) ? 'a' : 'none';
      ev.overlap = Math.max(0.2, Math.round(rng.gauss(responsible === 'a' ? 1.2 : 3.5, 0.6 * noise) * 10) / 10); // écart en s
      // gêne nette → 3 places ; tour complètement gâché (écart < 0,9 s) → 5 places
      ideal = responsible === 'none' ? 'none' : ev.overlap < 0.9 ? 'grid5' : 'grid3';
      ev.detail = responsible === 'a' ? 'detail.impedingRacingLine' : 'detail.impedingWarned';
      break;
    case 'technical':
      responsible = rng.chance(0.7) ? 'a' : 'none';
      ideal = responsible === 'a' ? 'dsq' : 'warning';
      ev.detail = responsible === 'a' ? 'detail.techFail' : 'detail.techBorderline';
      break;
    case 'crash':
      responsible = 'none';
      ideal = 'none';
      neutralisation = inp.severity === 4 ? 4 : inp.severity === 3 ? 3 : rng.chance(0.5) ? 2 : 1;
      // description visible de la situation : c'est elle qui dit quelle neutralisation choisir
      ev.detail = ['detail.crash.debris', 'detail.crash.debris', 'detail.crash.offline', 'detail.crash.ontrack', 'detail.crash.barrier'][neutralisation];
      break;
    case 'jump_start': {
      // départ volé : mouvement détecté avant l'extinction des feux
      responsible = rng.chance(0.82) ? 'a' : 'none';
      if (responsible === 'a') {
        ev.reaction = -Math.round(rng.range(0.02, 0.12) * 1000) / 1000;
        ev.moved = Math.round(rng.range(8, 90));
        ev.detail = ev.moved >= 50 ? 'detail.jumpBig' : 'detail.jumpSmall';
      } else {
        ev.reaction = Math.round(rng.range(0.15, 0.32) * 1000) / 1000;
        ev.moved = Math.round(rng.range(2, 9));
        ev.detail = 'detail.jumpRock';
      }
      // a gagné des places en partant trop tôt (≥ 50 cm) → +10 s, sinon +5 s
      ideal = responsible === 'none' ? 'none' : ev.moved >= 50 ? 'p10' : 'p5';
      break;
    }
    default:
      break;
  }
  return {
    id: uid('inc'), ...inp,
    truth: { responsible, ideal: adaptPenalty(ideal, inp.type, rules) },
    evidence: ev,
    viewed: { replay: false, telemetry: false, statements: false },
    status: 'pending',
    neutralisation
  };
}

/** indice affiché en Exploration / Facile */
export function hintFor(inc: Incident, difficulty: Difficulty): string | null {
  if (difficulty !== 'exploration' && difficulty !== 'facile') return null;
  if (inc.type === 'crash') return null;
  if (difficulty === 'exploration') {
    if (inc.truth.responsible === 'none') return 'hint.racingIncident';
    return inc.truth.responsible === 'a' ? 'hint.faultA' : 'hint.faultB';
  }
  // facile : indice léger basé sur la télémétrie
  if (inc.type === 'collision' || inc.type === 'forcing') return inc.evidence.overlap < 35 ? 'hint.lightLowOverlap' : 'hint.lightHighOverlap';
  return null;
}

/** Déclarations des pilotes (convocation / demande de version) */
export function statements(inc: Incident, rng: Rng): { a: string; b?: string } {
  const pick = (arr: string[]) => rng.pick(arr);
  const guiltyA = inc.truth.responsible === 'a';
  const a = guiltyA
    ? pick(['stmt.a.guilty1', 'stmt.a.guilty2', 'stmt.deny1'])
    : pick(['stmt.a.innocent1', 'stmt.a.innocent2']);
  const b = inc.b ? (inc.truth.responsible === 'b' ? pick(['stmt.b.guilty1', 'stmt.deny1']) : pick(['stmt.b.innocent1', 'stmt.b.innocent2'])) : undefined;
  return { a, b };
}
