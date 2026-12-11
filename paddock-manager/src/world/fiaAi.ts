// FIA gérée par l'IA (modes Manager et Pilote, saisons fictives) : projets de règlement votés par les
// écuries (et soumis à l'avis des pilotes, la GPDA, en mode Pilote), calendrier qui change d'une saison
// à l'autre (nouveaux circuits, retours, départs). Le joueur suit tout ça par les mails et l'écran FIA.
import type { Career, Circuit, GpdaVote, RegulationSettings } from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp, uid } from '../lib/util';
import { fiaMail } from './mails';
import { applyRep } from './reputation';
import { defaultRegulation, projectRegulation } from './rules';
import { canProposeRegulation, effectiveYearFor } from './regulation';
import { f1Teams } from './feeder';
import { openVote } from './teamVotes';

const rngFor = (c: Career, salt: string) => new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-fia-${salt}`)) >>> 0);
const isDirector = (c: Career) => !c.mode || c.mode === 'director';

export function ensureFiaAi(c: Career) {
  c.fiaAi ??= { news: [] };
  c.fiaAi.news ??= [];
  return c.fiaAi;
}

function news(c: Career, key: string, params: Record<string, string | number>) {
  const f = ensureFiaAi(c);
  f.news.unshift({ year: c.year, key, params });
  if (f.news.length > 40) f.news.length = 40;
}

// ------------------------------------------------------------------ règlement

/** projet de la FIA : grande refonte quand elle arrive, sinon quelques retouches */
export function aiSettings(c: Career, kind: 'new' | 'improve', rng: Rng): RegulationSettings {
  const cur: RegulationSettings = { ...(c.rules.custom ?? defaultRegulation(c.year)) };
  if (kind === 'new') {
    cur.engine = rng.pick(['V6', 'V6', 'V8', 'V10'] as const);
    cur.intake = cur.engine === 'V6' ? 'turbo' : rng.pick(['atmo', 'turbo'] as const);
    cur.fuel = rng.pick(['durable', 'bio'] as const);
    cur.electricShare = rng.pick([30, 40, 50, 60]);
    cur.ers = cur.electricShare >= 40 ? 'mguk' : rng.pick(['mguk', 'mguk_mguh'] as const);
    cur.aero = rng.pick(['effet_sol', 'mixte', 'ailerons'] as const);
    cur.activeAero = rng.pick(['drs', 'active'] as const);
    cur.downforce = rng.pick([40, 50, 60, 70]);
    cur.minWeight = rng.pick([760, 770, 780, 790]);
  }
  // retouches sportives (deux ou trois points)
  const tweaks: (() => void)[] = [
    () => { cur.sprints = rng.pick([0, 6, 8, 12].filter((x) => x !== cur.sprints)); },
    () => { cur.trackLimitsStrict = !cur.trackLimitsStrict; },
    () => { cur.blankets = !cur.blankets; },
    () => { cur.budgetCap = rng.pick([-5, 0, 5].filter((x) => x !== cur.budgetCap) as (-5 | 0 | 5)[]); },
    () => { cur.pointsTop = cur.pointsTop === 10 ? 12 : 10; },
    () => { cur.refuelling = !cur.refuelling && rng.chance(0.3); },
    () => { cur.activeAero = cur.activeAero === 'drs' ? 'active' : 'drs'; }
  ];
  rng.shuffle(tweaks);
  for (const f of tweaks.slice(0, kind === 'new' ? 2 : rng.int(2, 3))) f();
  return cur;
}

/** ce que le projet change, en clair, pour les mails et l'écran FIA */
export function proposalHighlights(c: Career, s: RegulationSettings): string[] {
  const cur = c.rules.custom ?? defaultRegulation(c.year);
  const out: string[] = [];
  if (s.engine !== cur.engine || s.intake !== cur.intake) out.push('fia.h.engine');
  if (s.aero !== cur.aero || s.downforce !== cur.downforce) out.push('fia.h.aero');
  if (s.activeAero !== cur.activeAero) out.push(s.activeAero === 'active' ? 'fia.h.activeAero' : 'fia.h.drs');
  if (s.sprints !== cur.sprints) out.push(s.sprints > cur.sprints ? 'fia.h.moreSprints' : 'fia.h.fewerSprints');
  if (s.trackLimitsStrict !== cur.trackLimitsStrict) out.push(s.trackLimitsStrict ? 'fia.h.limitsStrict' : 'fia.h.limitsLoose');
  if (s.blankets !== cur.blankets) out.push(s.blankets ? 'fia.h.blankets' : 'fia.h.noBlankets');
  if (s.refuelling !== cur.refuelling) out.push(s.refuelling ? 'fia.h.refuel' : 'fia.h.noRefuel');
  if (s.budgetCap !== cur.budgetCap) out.push(s.budgetCap > cur.budgetCap ? 'fia.h.capUp' : 'fia.h.capDown');
  if (s.pointsTop !== cur.pointsTop) out.push('fia.h.points');
  if (s.fuel !== cur.fuel) out.push('fia.h.fuel');
  return out.length ? out : ['fia.h.small'];
}

/** majorité nécessaire pour un projet de la FIA (Commission F1) */
export const AI_THRESHOLD = 0.6;

/** position d'une écurie sur le projet de la FIA : ce qu'il change pour elle (coût en plus, chances, goûts) */
export function aiTeamStances(c: Career, kind: 'new' | 'improve', s: RegulationSettings): Record<string, { stance: 'pour' | 'contre' | 'indecis'; reason: string }> {
  const cur = projectRegulation(c.rules.custom ?? defaultRegulation(c.year));
  const proj = projectRegulation(s);
  const ranked = Object.entries(c.standings.teams).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  const out: Record<string, { stance: 'pour' | 'contre' | 'indecis'; reason: string }> = {};
  for (const t of f1Teams(c)) {
    if (!t.active) continue;
    const rank = ranked.indexOf(t.id);
    const leading = rank >= 0 && rank < 3;
    const parts: { key: string; v: number }[] = [];
    if (kind === 'new') parts.push({ key: leading ? 'reg.why.leader' : 'reg.why.chance', v: leading ? -1.4 : 1 });
    else parts.push({ key: leading ? 'reg.why.leaderSmall' : 'reg.why.chanceSmall', v: leading ? -0.3 : 0.4 });
    const extra = proj.cost - cur.cost;
    if (extra) parts.push({ key: extra > 0 ? (t.finances < 50 ? 'reg.why.costPoor' : 'reg.why.cost') : 'reg.why.cheap', v: -extra * (t.finances < 50 ? 0.15 : 0.06) });
    if (s.budgetCap > 0) parts.push({ key: t.finances > 70 ? 'reg.why.budgetUpRich' : 'reg.why.budgetUpPoor', v: t.finances > 70 ? 0.8 : -0.5 });
    if (s.budgetCap < 0) parts.push({ key: t.finances < 50 ? 'reg.why.budgetDownPoor' : 'reg.why.budgetDownRich', v: t.finances < 50 ? 0.8 : -0.8 });
    parts.push({ key: 'reg.why.likesTech', v: ((hashStr(t.id + s.engine + s.aero + c.year) % 100) / 100 - 0.45) * 1.2 });
    const score = parts.reduce((a, b) => a + b.v, 0);
    const stance = score > 0.3 ? 'pour' : score < -0.3 ? 'contre' : 'indecis';
    const sorted = [...parts].sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
    const main = stance === 'pour' ? sorted.find((x) => x.v > 0) : stance === 'contre' ? sorted.find((x) => x.v < 0) : sorted[0];
    out[t.id] = { stance, reason: main?.key ?? 'reg.why.likesTech' };
  }
  return out;
}

/** avis des pilotes de F1 (GPDA) : chacun selon son tempérament, son âge et la force de son écurie */
function gpdaVotes(c: Career, s: RegulationSettings, kind: 'new' | 'improve'): Record<string, 'pour' | 'contre'> {
  const out: Record<string, 'pour' | 'contre'> = {};
  const cur = c.rules.custom ?? defaultRegulation(c.year);
  const ranked = Object.entries(c.standings.teams).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  for (const [teamId, ids] of Object.entries(c.lineup)) {
    for (const id of ids) {
      if (id === c.pilot?.driverId) continue;
      const d = c.drivers[id];
      if (!d) continue;
      const age = c.year - d.birthYear;
      const top = ranked.indexOf(teamId) >= 0 && ranked.indexOf(teamId) < 3;
      let score = ((hashStr(`${id}-${c.year}-gpda`) % 100) / 100 - 0.5) * 0.8;
      if (kind === 'new') score += top ? -0.4 : 0.3;
      if (s.trackLimitsStrict && !cur.trackLimitsStrict) score += d.temperament === 'agressif' ? -0.5 : 0.2;
      if (s.sprints > cur.sprints) score += age < 25 ? 0.2 : -0.3;
      if (s.refuelling && !cur.refuelling) score += 0.15;
      if (!s.blankets && cur.blankets) score -= 0.4;
      out[id] = score >= 0 ? 'pour' : 'contre';
    }
  }
  return out;
}

/** la FIA met un projet sur la table (vers un tiers de la saison, saisons fictives à venir) */
function maybePropose(c: Career) {
  const f = ensureFiaAi(c);
  if (f.proposal || !canProposeRegulation(c)) return;
  const rng = rngFor(c, 'propose');
  const big = c.year + 2 >= c.regulation.nextBigReset;
  const kind = big ? 'new' : rng.chance(0.55) ? 'improve' : null;
  if (!kind) return;
  const settings = aiSettings(c, kind, rng);
  const n = c.calendar.length;
  f.proposal = { kind, settings, effectiveYear: effectiveYearFor(c, kind), submittedYear: c.year, voteRound: Math.max(c.round + 2, Math.floor(n * 0.62)) };
  const highlights = proposalHighlights(c, settings);
  news(c, 'fia.news.proposal', { year: f.proposal.effectiveYear, kind: `reg.kind.${kind}` });
  fiaMail(c, 'mail.fia.proposal.subject', 'mail.fia.proposal.body', { year: f.proposal.effectiveYear, kind: `reg.kind.${kind}`, list: highlights.length });
  // mode Pilote : la GPDA consulte ses membres (pilotes de F1), l'écurie du joueur arrête sa position
  const p = c.pilot;
  if (c.mode === 'pilot' && p && !p.free && p.series === 'f1') {
    const g: GpdaVote = { id: uid('gpda'), year: c.year, round: c.round, deadline: f.proposal.voteRound - 1, topic: 'regulation', params: { year: f.proposal.effectiveYear, kind: `reg.kind.${kind}` }, votes: gpdaVotes(c, settings, kind), status: 'open' };
    p.gpda.unshift(g);
    openVote(c, 'regVote', f.proposal.voteRound - 1, { year: f.proposal.effectiveYear });
  }
}

/** poids de la voix du joueur à la GPDA (un pilote respecté entraîne les indécis) */
export function gpdaWeight(c: Career): number {
  return clamp(1 + (c.reputation.drivers - 55) / 20, 0.5, 3);
}

export function gpdaResult(c: Career, g: GpdaVote): { pour: number; contre: number; result: 'pour' | 'contre' } {
  let pour = Object.values(g.votes).filter((v) => v === 'pour').length;
  let contre = Object.values(g.votes).filter((v) => v === 'contre').length;
  if (g.mine === 'pour') pour += gpdaWeight(c);
  if (g.mine === 'contre') contre += gpdaWeight(c);
  return { pour, contre, result: pour > contre ? 'pour' : 'contre' };
}

export function castGpda(c: Career, id: string, v: 'pour' | 'contre' | 'abst'): boolean {
  const g = c.pilot?.gpda.find((x) => x.id === id);
  if (!g || g.status !== 'open') return false;
  g.mine = v;
  return true;
}

/** vote des écuries (avec l'avis des pilotes pour départager les indécises) */
function resolveProposal(c: Career) {
  const f = ensureFiaAi(c);
  const prop = f.proposal;
  if (!prop) return;
  const p = c.pilot;
  const g = p?.gpda.find((x) => x.status === 'open' && x.topic === 'regulation');
  let gpda: 'pour' | 'contre' | null = null;
  if (g) {
    const r = gpdaResult(c, g);
    g.status = 'done';
    g.result = r.result;
    gpda = r.result;
    if (g.mine && g.mine !== 'abst') applyRep(c, 'drivers', g.mine === r.result ? 0.6 : -0.3, g.mine === r.result ? 'cause.p.gpdaWith' : 'cause.p.gpdaAgainst');
  }
  const details = aiTeamStances(c, prop.kind as 'new' | 'improve', prop.settings);
  const votes: Record<string, 'pour' | 'contre' | 'indecis'> = {};
  let i = 0;
  for (const [id, d] of Object.entries(details)) {
    let v: 'pour' | 'contre' | 'indecis' = d.stance;
    if (p && !p.free && id === p.teamId && prop.teamVote) v = prop.teamVote;
    if (v === 'indecis') v = (hashStr(id + c.year) + i++) % 100 < (gpda === 'pour' ? 65 : gpda === 'contre' ? 35 : 50) ? 'pour' : 'contre';
    votes[id] = v;
  }
  const total = Object.keys(votes).length || 1;
  const yes = Object.values(votes).filter((v) => v === 'pour').length;
  const adopted = yes / total >= AI_THRESHOLD - 1e-9;
  const done = { kind: prop.kind, settings: prop.settings, effectiveYear: prop.effectiveYear, submittedYear: prop.submittedYear, votes, adopted };
  if (adopted) c.regulation.pending = done;
  else c.regulation.history.push(done);
  f.proposal = undefined;
  news(c, adopted ? 'fia.news.adopted' : 'fia.news.rejected', { year: prop.effectiveYear, yes, total });
  fiaMail(c, adopted ? 'mail.fia.adopted.subject' : 'mail.fia.rejected.subject', adopted ? 'mail.fia.adopted.body' : 'mail.fia.rejected.body', { year: prop.effectiveYear, yes, total, gpda: gpda ? `reg.st.${gpda}` : 'fia.noGpda' });
}

// ------------------------------------------------------------------ calendrier

/** la FIA étudie les offres des promoteurs : renouvellements, nouveaux venus, retours */
export function aiCalendarRound(c: Career, circuits: Record<string, Circuit>) {
  const rng = rngFor(c, 'calendar');
  const next = c.year + 1;
  // renouvellements des contrats qui se terminent
  for (const k of c.contracts.filter((x) => x.until === c.year)) {
    const circ = circuits[k.circuitId];
    const keep = (circ?.prestige ?? 2) >= 3 ? 0.92 : 0.7;
    if (rng.chance(keep)) {
      k.until = c.year + rng.int(3, 6);
      if (!c.nextCalendar.includes(k.circuitId)) c.nextCalendar.push(k.circuitId);
    } else if (!c.contracts.some((x) => x !== k && x.circuitId === k.circuitId && x.until >= next)) {
      c.nextCalendar = c.nextCalendar.filter((id) => id !== k.circuitId);
      news(c, 'fia.news.leaves', { circuit: circ?.name ?? k.circuitId, year: next });
    }
  }
  // un nouveau circuit (ou un retour)
  const taken = new Set(c.contracts.filter((k) => k.until >= next).map((k) => k.circuitId));
  const pool = Object.values(circuits).filter((x) => !x.excluded && !taken.has(x.id) && x.lat !== 0);
  if (pool.length && c.nextCalendar.length < 24 && rng.chance(0.55)) {
    rng.shuffle(pool);
    pool.sort((a, b) => (b.lastYear ?? 0) - (a.lastYear ?? 0) + rng.range(-10, 10));
    const circ = pool[0];
    const works = circ.firstYear ? (circ.safety < 72 ? 1 : 0) : 2;
    const from = next + works;
    c.contracts.push({ circuitId: circ.id, fee: Math.round(rng.range(20, 60)), from, until: from + rng.int(3, 7) });
    if (from === next && !c.nextCalendar.includes(circ.id)) c.nextCalendar.push(circ.id);
    news(c, circ.lastYear ? 'fia.news.returns' : 'fia.news.newCircuit', { circuit: circ.name, country: circ.country, year: from });
  }
}

/** calendrier de la nouvelle saison : ce qui change par rapport à la précédente */
export function announceCalendar(c: Career, prev: string[], circuits: Record<string, Circuit>) {
  if (isDirector(c)) return;
  const now = c.calendar.map((e) => e.circuitId);
  const added = now.filter((id) => !prev.includes(id)).map((id) => circuits[id]?.name ?? id);
  const gone = prev.filter((id) => !now.includes(id)).map((id) => circuits[id]?.name ?? id);
  fiaMail(c, 'mail.fia.calendar.subject', added.length || gone.length ? 'mail.fia.calendar.body' : 'mail.fia.calendarSame.body', {
    year: c.year, n: now.length, added: added.join(', ') || '—', gone: gone.join(', ') || '—'
  });
}

/** après chaque manche (hors mode Directeur) */
export function fiaAfterRace(c: Career, circuits: Record<string, Circuit>) {
  if (isDirector(c)) return;
  const f = ensureFiaAi(c);
  const n = c.calendar.length;
  const fictionalNext = c.year + 1 > c.lastRealSeason;
  if (fictionalNext) {
    if (!c.contracts.length) return;
    f.calendarDone ??= [];
    for (const x of [0.4, 0.7]) {
      const r = Math.floor(n * x);
      if (c.round === r && !f.calendarDone.includes(c.year * 100 + r)) {
        f.calendarDone.push(c.year * 100 + r);
        if (f.calendarDone.length > 20) f.calendarDone.splice(0, f.calendarDone.length - 20);
        aiCalendarRound(c, circuits);
      }
    }
    if (c.round === Math.max(2, Math.floor(n * 0.3))) maybePropose(c);
  }
  if (f.proposal && c.round >= f.proposal.voteRound) resolveProposal(c);
}

/** fin de saison : un projet encore en cours est voté avant la trêve */
export function fiaSeasonEnd(c: Career) {
  if (isDirector(c)) return;
  if (c.fiaAi?.proposal) resolveProposal(c);
}

export { f1Teams };
