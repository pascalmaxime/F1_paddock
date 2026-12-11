// Nouvelle réglementation : intentions de vote des écuries et soumission
import type { Career, RegulationProposal, RegulationSettings } from '../types';
import { projectRegulation } from './rules';
import { applyRep } from './reputation';
import { fiaMail } from './mails';
import { hashStr } from '../lib/rng';

export function canProposeRegulation(c: Career): boolean {
  // décisions ouvertes dès que la saison visée est fictive
  return c.year + 1 > c.lastRealSeason && !c.regulation.pending;
}

export function effectiveYearFor(c: Career, kind: RegulationProposal['kind']): number {
  return kind === 'new' ? c.year + 2 : c.year + 1;
}

/** Raisons pesées par chaque écurie : place au championnat, coûts, plafond budgétaire,
 *  confiance envers le directeur de course, préférences techniques. */
export interface StanceDetail { stance: 'pour' | 'contre' | 'indecis'; score: number; reason: string; parts: { key: string; v: number }[] }
export function stanceDetails(c: Career, kind: RegulationProposal['kind'], s: RegulationSettings): Record<string, StanceDetail> {
  const proj = projectRegulation(s);
  const ranked = Object.entries(c.standings.teams).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const res: Record<string, StanceDetail> = {};
  for (const t of Object.values(c.teams)) {
    // seules les écuries de F1 votent le règlement de la F1
    if (!t.active || t.series) continue;
    const rank = ranked.indexOf(t.id);
    const leading = rank >= 0 && rank < 3;
    const parts: { key: string; v: number }[] = [];
    if (kind === 'new') parts.push({ key: leading ? 'reg.why.leader' : 'reg.why.chance', v: leading ? -2 : 1.5 }); // les leaders veulent garder leur avantage
    if (kind === 'improve') parts.push({ key: leading ? 'reg.why.leaderSmall' : 'reg.why.chanceSmall', v: leading ? -0.5 : 0.5 });
    const costV = -(proj.cost - 30) * (t.finances < 50 ? 0.12 : 0.05);
    parts.push({ key: costV < 0 ? (t.finances < 50 ? 'reg.why.costPoor' : 'reg.why.cost') : 'reg.why.cheap', v: costV });
    const budV = s.budgetCap === 5 ? (t.finances > 70 ? 1 : -0.5) : s.budgetCap === -5 ? (t.finances < 50 ? 1 : -1) : 0;
    if (budV) parts.push({ key: budV > 0 ? (s.budgetCap === 5 ? 'reg.why.budgetUpRich' : 'reg.why.budgetDownPoor') : (s.budgetCap === 5 ? 'reg.why.budgetUpPoor' : 'reg.why.budgetDownRich'), v: budV });
    const trust = c.reputation.byTeam[t.id] ?? 55;
    const trustV = trust > 60 ? 0.7 : trust < 40 ? -0.7 : 0;
    if (trustV) parts.push({ key: trustV > 0 ? 'reg.why.trust' : 'reg.why.distrust', v: trustV });
    const tasteV = ((hashStr(t.id + s.engine + s.aero) % 100) / 100 - 0.5) * 1.2;
    parts.push({ key: tasteV >= 0 ? 'reg.why.likesTech' : 'reg.why.dislikesTech', v: tasteV });
    const score = parts.reduce((a, b) => a + b.v, 0);
    const stance = score > 0.6 ? 'pour' : score < -0.6 ? 'contre' : 'indecis';
    // raison principale : la plus forte dans le sens de la position (ou la plus forte tout court si indécis)
    const sorted = [...parts].sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const main = stance === 'pour' ? sorted.find((p) => p.v > 0) : stance === 'contre' ? sorted.find((p) => p.v < 0) : sorted[0];
    res[t.id] = { stance, score, reason: main?.key ?? 'reg.why.likesTech', parts };
  }
  return res;
}

/** Position de chaque écurie selon ses intérêts (coût, place actuelle, motoriste…) */
export function teamStances(c: Career, kind: RegulationProposal['kind'], s: RegulationSettings) {
  const d = stanceDetails(c, kind, s);
  const res: Record<string, 'pour' | 'contre' | 'indecis'> = {};
  for (const [id, v] of Object.entries(d)) res[id] = v.stance;
  return res;
}

export const VOTE_THRESHOLD = 8 / 11;

export function submitRegulation(c: Career, kind: RegulationProposal['kind'], s: RegulationSettings, negotiated: boolean): RegulationProposal {
  const stances = teamStances(c, kind, s);
  // les indécis basculent au moment du vote (la négociation aide)
  let i = 0;
  for (const id of Object.keys(stances)) {
    if (stances[id] === 'indecis') stances[id] = (hashStr(id + c.year) + i++) % 100 < (negotiated ? 70 : 45) ? 'pour' : 'contre';
  }
  const total = Object.keys(stances).length || 1;
  const yes = Object.values(stances).filter((v) => v === 'pour').length;
  const adopted = kind === 'none' || yes / total >= VOTE_THRESHOLD - 1e-9;
  const p: RegulationProposal = { kind, settings: s, effectiveYear: effectiveYearFor(c, kind), votes: stances, adopted, submittedYear: c.year };
  if (kind === 'none') {
    c.regulation.history.push(p);
    applyRep(c, 'teams', 1, 'cause.regStability');
    fiaMail(c, 'mail.regNone.subject', 'mail.regNone.body', {});
    return p;
  }
  const proj = projectRegulation(s);
  if (adopted) {
    c.regulation.pending = p;
    applyRep(c, 'fia', proj.impact.fia, 'cause.regAdopted');
    applyRep(c, 'fans', proj.impact.fans, 'cause.regAdopted');
    applyRep(c, 'teams', proj.impact.teams, 'cause.regAdopted');
    applyRep(c, 'drivers', proj.impact.drivers, 'cause.regAdopted');
    fiaMail(c, 'mail.regAdopted.subject', 'mail.regAdopted.body', { yes, total, year: p.effectiveYear });
  } else {
    c.regulation.history.push(p);
    applyRep(c, 'fia', -2, 'cause.regRejected');
    fiaMail(c, 'mail.regRejected.subject', 'mail.regRejected.body', { yes, total });
  }
  return p;
}
