// Aide au jugement : la règle de référence, la lecture des preuves et (aux niveaux faciles)
// l'avis des commissaires. Plus la difficulté monte, moins le jeu interprète à ta place.
import type { Difficulty, Incident, Penalty } from '../types';

export type Lean = 'a' | 'b' | 'none' | null;
export interface Reading { key: string; params: Record<string, string | number>; lean: Lean }
export type AidLevel = 'full' | 'conclusion' | 'readings' | 'rules' | 'raw';
export interface Analysis {
  level: AidLevel;
  rule: string;          // règle de référence (toujours affichée)
  scale: string;         // barème habituel
  consequence?: string;  // gravité de l'incident
  readings: Reading[];   // lecture des preuves (masquée en « rules » / « raw »)
  verdict?: Lean;        // avis des commissaires (exploration / facile)
  suggested?: Penalty;   // sanction conseillée (exploration)
}

const LEVEL: Record<Difficulty, AidLevel> = { exploration: 'full', facile: 'conclusion', moyen: 'readings', difficile: 'rules', realite: 'raw' };

function vote(readings: Reading[], weights: number[]): Lean {
  const s = { a: 0, b: 0, none: 0 };
  readings.forEach((r, i) => { if (r.lean) s[r.lean] += weights[i] ?? 1; });
  const best = (Object.entries(s) as [Exclude<Lean, null>, number][]).sort((x, y) => y[1] - x[1]);
  if (best[0][1] === 0) return 'none';
  if (best[0][1] === best[1][1]) return 'none';
  return best[0][0];
}

export function analyse(inc: Incident, difficulty: Difficulty): Analysis {
  const ev = inc.evidence;
  const level = LEVEL[difficulty];
  const readings: Reading[] = [];
  let weights: number[] = [];
  let rule = `ana.rule.${inc.type}`;
  const scale = `ana.scale.${inc.type}`;
  const consequence = inc.b || inc.type === 'crash' ? `ana.sev.${inc.severity}` : undefined;

  switch (inc.type) {
    case 'collision': {
      const o = ev.overlap;
      readings.push(o < 35 ? { key: 'ana.overlap.low', params: { v: o }, lean: 'a' } : o <= 50 ? { key: 'ana.overlap.mid', params: { v: o }, lean: 'none' } : { key: 'ana.overlap.high', params: { v: o }, lean: 'b' });
      const br = ev.brakingA;
      readings.push(br > 8 ? { key: 'ana.brake.late', params: { v: br }, lean: 'a' } : br < 4 ? { key: 'ana.brake.ok', params: { v: br }, lean: null } : { key: 'ana.brake.mid', params: { v: br }, lean: null });
      const sp = ev.spaceLeft;
      readings.push(sp < 0.5 ? { key: 'ana.space.closed', params: { v: sp }, lean: 'b' } : sp >= 0.8 ? { key: 'ana.space.ok', params: { v: sp }, lean: 'a' } : { key: 'ana.space.mid', params: { v: sp }, lean: 'none' });
      weights = [2, 1, 1];
      break;
    }
    case 'forcing': {
      const gain = ev.detail === 'detail.offTrackGain';
      rule = gain ? 'ana.rule.forcingGain' : 'ana.rule.forcing';
      readings.push(ev.overlap >= 50 ? { key: 'ana.forcing.alongside', params: { v: ev.overlap }, lean: 'a' } : { key: 'ana.forcing.notAlongside', params: { v: ev.overlap }, lean: 'none' });
      readings.push(ev.spaceLeft < 0.5 ? { key: 'ana.forcing.noRoom', params: { v: ev.spaceLeft }, lean: 'a' } : { key: 'ana.forcing.room', params: { v: ev.spaceLeft }, lean: 'none' });
      if (gain) readings.push({ key: 'ana.forcing.gain', params: {}, lean: 'a' });
      weights = [1, 1, 1];
      break;
    }
    case 'track_limits':
      readings.push({ key: ev.detail === 'detail.limits4' ? 'ana.limits.fourth' : 'ana.limits.third', params: {}, lean: 'a' });
      break;
    case 'unsafe_release':
      readings.push(ev.spaceLeft < 0.6 ? { key: 'ana.release.tight', params: { v: ev.spaceLeft }, lean: 'a' } : { key: 'ana.release.ok', params: { v: ev.spaceLeft }, lean: 'none' });
      break;
    case 'pit_speeding':
      readings.push({ key: (ev.pitSpeed ?? 0) > 82.5 ? 'ana.pit.high' : 'ana.pit.low', params: { v: ev.pitSpeed ?? 0 }, lean: 'a' });
      break;
    case 'impeding':
      readings.push(ev.overlap < 2 ? { key: 'ana.impede.close', params: { v: ev.overlap }, lean: 'a' } : { key: 'ana.impede.far', params: { v: ev.overlap }, lean: 'none' });
      readings.push({ key: ev.detail === 'detail.impedingWarned' ? 'ana.impede.warned' : 'ana.impede.notWarned', params: {}, lean: ev.detail === 'detail.impedingWarned' ? 'none' : 'a' });
      break;
    case 'technical':
      readings.push({ key: ev.detail === 'detail.techFail' ? 'ana.tech.fail' : 'ana.tech.borderline', params: {}, lean: ev.detail === 'detail.techFail' ? 'a' : 'none' });
      break;
    case 'jump_start':
      readings.push((ev.reaction ?? 0) < 0 ? { key: 'ana.jump.before', params: { v: ev.reaction ?? 0 }, lean: 'a' } : { key: 'ana.jump.after', params: { v: ev.reaction ?? 0 }, lean: 'none' });
      readings.push((ev.moved ?? 0) >= 50 ? { key: 'ana.jump.big', params: { v: ev.moved ?? 0 }, lean: 'a' } : (ev.moved ?? 0) >= 10 ? { key: 'ana.jump.small', params: { v: ev.moved ?? 0 }, lean: 'a' } : { key: 'ana.jump.rock', params: { v: ev.moved ?? 0 }, lean: 'none' });
      weights = [2, 1];
      break;
    default:
      break;
  }

  const out: Analysis = { level, rule, scale, consequence, readings: level === 'rules' || level === 'raw' ? [] : readings };
  if (level === 'full' || level === 'conclusion') out.verdict = inc.type === 'crash' ? null : vote(readings, weights);
  if (level === 'full' && inc.type !== 'crash') out.suggested = inc.truth.ideal;
  return out;
}
