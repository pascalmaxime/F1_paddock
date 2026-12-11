// Mode Pilote : les décisions internes de l'écurie se votent. Le joueur, son coéquipier, le team principal
// et l'usine ont chacun leurs intérêts ; le team principal pèse double, l'usine une fois et demie.
// Certaines décisions jouent sur la saison en cours (concept aéro, fiabilité, consignes, évolutions),
// d'autres sur la suivante (basculer l'usine sur la voiture de l'an prochain).
import type { Career, TeamVote, Voter, VoteTopic } from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp, uid } from '../lib/util';
import { addMail } from './mails';
import { applyRep } from './reputation';
import { circuitDownforce, teamRank } from './manager';
import { seriesDriverStandings } from './manager';
import { matesOf, pilotDevTick, pilotTeam, teamExpectedRank } from './pilot';
import { aiTeamStances } from './fiaAi';

export const VOTERS: Voter[] = ['me', 'mate', 'tp', 'factory'];
const REG_RESET = new Set([2009, 2014, 2017, 2022, 2026]);

export const TOPIC_OPTIONS: Record<VoteTopic, string[]> = {
  policy: ['equal', 'leader', 'me', 'mate'],
  concept: ['downforce', 'balanced', 'speed'],
  reliability: ['reliable', 'normal', 'push'],
  nextYear: ['now', 'split', 'next'],
  upgrade: ['me', 'mate', 'leader', 'wait'],
  regVote: ['pour', 'contre'],
  budget: ['tests', 'sim']
};

const rngFor = (c: Career, salt: string) => new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-vote-${salt}`)) >>> 0);
const pickHash = <T>(seed: string, arr: T[]): T => arr[hashStr(seed) % arr.length];

/** poids de chaque voix (le statut du contrat compte) */
export function voteWeight(c: Career, v: Voter): number {
  const role = c.pilot?.contract?.role ?? 'equal';
  if (v === 'tp') return 2;
  if (v === 'factory') return 1.5;
  if (v === 'me') return role === 'n1' ? 1.5 : role === 'n2' ? 0.75 : 1;
  return role === 'n1' ? 0.75 : role === 'n2' ? 1.5 : 1;
}

/** le coéquipier le mieux placé au championnat */
function bestMate(c: Career): string | undefined {
  const st = seriesDriverStandings(c, c.pilot!.series);
  return [...matesOf(c)].sort((a, b) => (st[b] ?? 0) - (st[a] ?? 0))[0];
}

/** position de chacun (option soutenue et raison affichée) */
function stance(c: Career, topic: VoteTopic, who: Exclude<Voter, 'me'>): { opt: string; why: string } {
  const p = c.pilot!;
  const team = pilotTeam(c);
  const tid = p.teamId;
  const seed = `${c.year}-${tid}-${topic}-${who}`;
  const mate = c.drivers[bestMate(c) ?? ''];
  const me = c.drivers[p.driverId];
  const role = p.contract?.role ?? 'equal';
  const rank = teamRank(c, tid);
  const exp = teamExpectedRank(c, tid);
  switch (topic) {
    case 'policy':
      if (who === 'mate') return mate && me && mate.skill > me.skill + 2 ? { opt: 'mate', why: 'vote.why.mateFaster' } : { opt: 'equal', why: 'vote.why.fair' };
      if (who === 'tp') {
        if (role === 'n1') return { opt: 'me', why: 'vote.why.contractN1' };
        if (role === 'n2') return { opt: 'mate', why: 'vote.why.contractN2' };
        return exp <= 3 ? { opt: 'leader', why: 'vote.why.title' } : { opt: 'equal', why: 'vote.why.fair' };
      }
      return { opt: 'leader', why: 'vote.why.focus' };
    case 'concept': {
      if (who === 'factory') return { opt: pickHash(seed, ['downforce', 'balanced', 'speed']), why: 'vote.why.philosophy' };
      if (who === 'tp') {
        const left = c.calendar.slice(c.round).map((e) => circuitDownforce(e.circuitId));
        const avg = left.length ? left.reduce((a, b) => a + b, 0) / left.length : 0.5;
        return { opt: avg > 0.55 ? 'downforce' : avg < 0.42 ? 'speed' : 'balanced', why: 'vote.why.calendar' };
      }
      return { opt: mate?.temperament === 'agressif' ? 'speed' : pickHash(seed, ['downforce', 'balanced']), why: 'vote.why.style' };
    }
    case 'reliability':
      if (who === 'tp') return rank > exp + 1 ? { opt: 'push', why: 'vote.why.behind' } : { opt: 'normal', why: 'vote.why.steady' };
      if (who === 'factory') return p.season.dnf >= 2 ? { opt: 'reliable', why: 'vote.why.dnfs' } : { opt: 'normal', why: 'vote.why.steady' };
      return { opt: mate?.temperament === 'agressif' ? 'push' : 'normal', why: 'vote.why.style' };
    case 'nextYear': {
      if (who === 'tp') return rank >= exp + 2 ? { opt: 'next', why: 'vote.why.lostSeason' } : rank <= 2 ? { opt: 'now', why: 'vote.why.title' } : { opt: 'split', why: 'vote.why.balance' };
      const bigChange = REG_RESET.has(c.year + 1) || (c.regulation.pending?.adopted && c.regulation.pending.effectiveYear === c.year + 1 && c.regulation.pending.kind === 'new');
      if (who === 'factory') return bigChange ? { opt: 'next', why: 'vote.why.newRules' } : { opt: 'split', why: 'vote.why.balance' };
      const old = mate ? c.year - mate.birthYear >= 33 : false;
      return old || hashStr(seed) % 100 < 35 ? { opt: 'now', why: 'vote.why.mateNow' } : { opt: 'split', why: 'vote.why.balance' };
    }
    case 'upgrade':
      if (who === 'mate') return { opt: 'mate', why: 'vote.why.wantsIt' };
      if (who === 'tp') return { opt: p.policy === 'me' ? 'me' : p.policy === 'mate' ? 'mate' : 'leader', why: 'vote.why.policy' };
      return { opt: 'leader', why: 'vote.why.focus' };
    case 'regVote': {
      const prop = c.fiaAi?.proposal;
      if (!prop) return { opt: 'contre', why: 'vote.why.steady' };
      if (who === 'tp') {
        const d = aiTeamStances(c, prop.kind as 'new' | 'improve', prop.settings)[tid];
        const opt = d?.stance === 'pour' ? 'pour' : d?.stance === 'contre' ? 'contre' : pickHash(seed, ['pour', 'contre']);
        return { opt, why: d?.reason ?? 'reg.why.likesTech' };
      }
      if (who === 'factory') return prop.kind === 'new' && (team?.tech ?? 60) >= 70 ? { opt: 'pour', why: 'vote.why.resetChance' } : { opt: prop.kind === 'new' ? 'contre' : 'pour', why: prop.kind === 'new' ? 'vote.why.costly' : 'vote.why.small' };
      return { opt: pickHash(seed, ['pour', 'contre']), why: 'vote.why.style' };
    }
    case 'budget':
      if (who === 'tp') return rank > exp ? { opt: 'tests', why: 'vote.why.behind' } : { opt: 'sim', why: 'vote.why.steady' };
      if (who === 'factory') return { opt: 'sim', why: 'vote.why.data' };
      return { opt: pickHash(seed, ['tests', 'sim']), why: 'vote.why.style' };
  }
}

/** ouvre un vote (avec un mail du team principal) */
export function openVote(c: Career, topic: VoteTopic, deadline: number, params: Record<string, string | number> = {}): TeamVote | null {
  const p = c.pilot;
  if (!p || p.free || p.votes.some((v) => v.status === 'open' && v.topic === topic)) return null;
  const v: TeamVote = {
    id: uid('vote'), topic, year: c.year, round: c.round, deadline, options: [...TOPIC_OPTIONS[topic]],
    stances: { me: '', mate: '', tp: '', factory: '' }, reasons: {}, lobbied: [], status: 'open', params
  };
  // pas de coéquipier sur le sujet « qui reçoit l'évolution » s'il n'y en a pas
  for (const who of ['mate', 'tp', 'factory'] as const) {
    const s = stance(c, topic, who);
    v.stances[who] = s.opt;
    v.reasons[who] = s.why;
  }
  p.votes.unshift(v);
  if (p.votes.length > 40) p.votes.length = 40;
  const team = pilotTeam(c);
  addMail(c, {
    from: team?.principal ?? '', fromRole: 'role.teamPrincipal', teamId: p.teamId, kind: 'team',
    subjectKey: 'mail.p.vote.subject', bodyKey: `vote.mail.${topic}`, params: { topic: `vote.t.${topic}`, ...params },
    action: { type: 'goto', data: { screen: 'pteam' } }
  });
  return v;
}

/** le joueur vote */
export function castVote(c: Career, voteId: string, opt: string): boolean {
  const v = c.pilot?.votes.find((x) => x.id === voteId);
  if (!v || v.status !== 'open' || !v.options.includes(opt)) return false;
  v.stances.me = opt;
  return true;
}

/** chance de convaincre un membre de l'équipe */
export function lobbyChance(c: Career, v: TeamVote, who: Voter): number {
  const p = c.pilot!;
  const rel = who === 'tp' ? c.reputation.fia : who === 'mate' ? p.rel.mate : p.rel.factory;
  const base = who === 'mate' ? 0.28 : who === 'factory' ? 0.34 : 0.3;
  const n1 = who === 'tp' && p.contract?.role === 'n1' ? 0.15 : 0;
  // le coéquipier ne lâche pas ce qui le concerne directement
  const selfish = who === 'mate' && (v.topic === 'upgrade' || v.topic === 'policy') && v.stances.mate === 'mate' ? -0.2 : 0;
  return clamp(base + (rel - 55) / 100 + (p.cote - 50) / 200 + n1 + selfish, 0.05, 0.85);
}

/** tenter de rallier quelqu'un à son option (une fois par personne et par vote) */
export function lobby(c: Career, voteId: string, who: Voter): 'ok' | 'no' | 'invalid' {
  const p = c.pilot!;
  const v = p.votes.find((x) => x.id === voteId);
  if (!v || v.status !== 'open' || who === 'me' || !v.stances.me || v.lobbied.includes(who) || v.stances[who] === v.stances.me) return 'invalid';
  v.lobbied.push(who);
  const rng = rngFor(c, `lobby-${v.topic}-${v.year}-${v.round}-${who}`);
  if (rng.chance(lobbyChance(c, v, who))) {
    v.stances[who] = v.stances.me;
    v.reasons[who] = 'vote.why.convinced';
    return 'ok';
  }
  if (who === 'tp') applyRep(c, 'fia', -0.5, 'cause.p.lobbyFail');
  else if (who === 'mate') p.rel.mate = clamp(p.rel.mate - 2, 0, 100);
  else p.rel.factory = clamp(p.rel.factory - 2, 0, 100);
  return 'no';
}

/** décompte : la plus forte somme de poids l'emporte (égalité : le team principal tranche) */
export function tally(c: Career, v: TeamVote): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of v.options) out[o] = 0;
  for (const who of VOTERS) if (v.stances[who]) out[v.stances[who]] = (out[v.stances[who]] ?? 0) + voteWeight(c, who);
  return out;
}

export function resolveVote(c: Career, voteId: string): string | null {
  const p = c.pilot!;
  const v = p.votes.find((x) => x.id === voteId);
  if (!v || v.status !== 'open') return null;
  const t = tally(c, v);
  const best = Math.max(...Object.values(t));
  const top = Object.keys(t).filter((k) => t[k] === best);
  const result = top.includes(v.stances.tp) ? v.stances.tp : top[0];
  v.result = result;
  v.status = 'done';
  applyVote(c, v, result);
  // ce que chacun en retient
  const mine = v.stances.me;
  if (mine) {
    if (v.stances.mate) p.rel.mate = clamp(p.rel.mate + (v.stances.mate === mine ? 1.5 : -1), 0, 100);
    if (v.stances.factory) p.rel.factory = clamp(p.rel.factory + (v.stances.factory === mine ? 1.5 : -1), 0, 100);
    if (v.stances.tp === mine) applyRep(c, 'fia', 0.4, 'cause.p.voteAligned');
    else applyRep(c, 'fia', result === mine ? -1.2 : -0.6, result === mine ? 'cause.p.voteForced' : 'cause.p.voteAgainst');
  }
  return result;
}

/** effet de la décision sur l'écurie */
function applyVote(c: Career, v: TeamVote, result: string) {
  const p = c.pilot!;
  switch (v.topic) {
    case 'policy': p.policy = result as typeof p.policy; break;
    case 'concept': p.concept = result as typeof p.concept; break;
    case 'reliability': p.reliability = result as typeof p.reliability; break;
    case 'nextYear': p.dev.focus = result as typeof p.dev.focus; break;
    case 'budget': p.testing = result as typeof p.testing; break;
    case 'regVote': if (c.fiaAi?.proposal) c.fiaAi.proposal.teamVote = result as 'pour' | 'contre'; break;
    case 'upgrade': {
      const u = Number(v.params?.v ?? 0.5);
      const st = seriesDriverStandings(c, p.series);
      const mate = bestMate(c);
      let who = result === 'me' ? p.driverId : result === 'mate' ? mate ?? 'none' : result === 'wait' ? 'none' : (st[p.driverId] ?? 0) >= (st[mate ?? ''] ?? 0) ? p.driverId : mate ?? p.driverId;
      if (!who) who = 'none';
      p.upgradeFor = { driverId: who, until: c.round + 1, v: u };
      break;
    }
  }
}

/** début de week-end : les votes dont c'est l'échéance sont tranchés avant de rouler */
export function resolveDueVotes(c: Career, roundIdx: number) {
  const p = c.pilot;
  if (!p) return;
  for (const v of p.votes) if (v.status === 'open' && v.deadline <= roundIdx && v.year === c.year) resolveVote(c, v.id);
}

/** après chaque course : nouvelles évolutions, nouveaux sujets à trancher */
export function votesAfterRace(c: Career) {
  const p = c.pilot;
  if (!p || p.free || p.retired) return;
  for (const v of p.votes) if (v.status === 'open' && (v.year < c.year || v.deadline < c.round)) resolveVote(c, v.id);
  const n = c.calendar.length;
  const f1 = p.series === 'f1';
  const at = (x: number) => c.round === Math.max(1, Math.floor(n * x));
  if (f1 && at(0.15)) openVote(c, 'concept', c.round + 1);
  if (f1 && at(0.27)) openVote(c, 'reliability', c.round + 1);
  if (f1 && at(0.5)) openVote(c, 'nextYear', c.round + 2);
  if (!f1 && at(0.3)) openVote(c, 'budget', c.round + 1);
  // l'usine avance ; parfois une évolution n'existe qu'en un exemplaire
  if (f1) {
    const u = pilotDevTick(c);
    const team = pilotTeam(c);
    if (u && c.round < n) {
      const single = rngFor(c, 'single').chance(0.35) && matesOf(c).length > 0;
      if (single) openVote(c, 'upgrade', c.round, { v: u });
      else addMail(c, { from: `Usine ${team?.name ?? ''}`, fromRole: 'role.techDirector', teamId: p.teamId, kind: 'internal', subjectKey: 'mail.p.upgrade.subject', bodyKey: 'mail.p.upgrade.body', params: { v: u } });
    }
  }
}

/** début de saison : les consignes d'équipe se décident avant la première course */
export function votesNewSeason(c: Career) {
  const p = c.pilot;
  if (!p || p.free || p.retired || !matesOf(c).length) return;
  openVote(c, 'policy', 0);
}
