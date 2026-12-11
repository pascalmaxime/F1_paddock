import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../src/world/data';
import { newCareer, afterRace, endSeason, seasonOver } from '../src/world/career';
import { playerSchedule, simulateSeriesSession, finishSession, makeSeriesSession } from '../src/engine/weekend';
import { buildFeederWorld, rosterOf } from '../src/world/feeder';
import { attrCost, objectiveStatus, pilotSkill, spendXp, startPilotWeekend, matesOf, pilotPerfOffset } from '../src/world/pilot';
import { applyForSeat, counterSeatOffer, hireAgent, seatNeed, signSeatOffer, pilotMarketAfterRace, licenceOk } from '../src/world/pilotMarket';
import { castVote, lobby, openVote, resolveVote, tally } from '../src/world/teamVotes';
import type { Career, DataSeason, PilotProfile, SeriesId } from '../src/types';

const dir = 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
const character = { first: 'Léa', last: 'Volant', nationality: 'French', age: 18, avatar: 0, background: 'pilote' as const, style: 50 };

beforeAll(() => {
  const index = read('index.json');
  const seasons: DataSeason[] = index.years.map((y: number) => read(`seasons/${y}.json`));
  primeData(index, seasons, read('circuits.json'));
});

async function pilotCareer(series: SeriesId, teamId: string, seed = 3, profile: PilotProfile = 'talent', difficulty: 'moyen' | 'facile' = 'moyen') {
  return newCareer({ year: 2026, difficulty, character, seed, mode: 'pilot', teamId, pilot: { series, profile, number: 27 } });
}

/** une manche du point de vue du pilote : ses séances (simulées), le reste en arrière-plan */
async function pilotRound(c: Career) {
  const circuits = await loadCircuits();
  const circ = circuits[c.calendar[c.round].circuitId];
  for (const slot of playerSchedule(c, c.round)) {
    const r = simulateSeriesSession(c, c.round, slot.series, slot.kind, circ);
    if (!r.rows) { r.session.interrupt = false; r.session.runToEnd(); finishSession(c, c.round, r.session); }
  }
  await afterRace(c);
}

const feederTeam = (s: 'f2' | 'f3', strongest = false) => {
  const w = buildFeederWorld(2026);
  const ts = w.teams.filter((t) => t.series === s).sort((a, b) => (a.prestige ?? 0) - (b.prestige ?? 0));
  return (strongest ? ts[ts.length - 1] : ts[Math.floor(ts.length / 2)]).id;
};

describe('mode Pilote', () => {
  it('création en F3 : le joueur prend un baquet, contrat et objectifs', async () => {
    const teamId = feederTeam('f3');
    const c = await pilotCareer('f3', teamId);
    const p = c.pilot!;
    expect(c.mode).toBe('pilot');
    expect(p.series).toBe('f3');
    expect(rosterOf(c, teamId)).toContain(p.driverId);
    expect(rosterOf(c, teamId).length).toBe(3);
    expect(c.drivers[p.driverId].category).toBe('F3');
    expect(c.drivers[p.driverId].skill).toBe(pilotSkill(p.attrs));
    expect(p.contract?.objectives.length).toBeGreaterThanOrEqual(2);
    expect(p.contract?.until).toBe(2026);
    expect(c.mails.some((m) => m.subjectKey === 'mail.p.welcome.subject')).toBe(true);
    // une manche sans F3 : rien à piloter
    const noRace = c.calendar.findIndex((_, i) => !c.feeder!.f3.rounds.includes(i));
    if (noRace >= 0) expect(playerSchedule(c, noRace).length).toBe(0);
    // le vote des consignes d'équipe est ouvert dès le début de saison
    expect(p.votes.some((v) => v.topic === 'policy' && v.status === 'open')).toBe(true);
  });

  it('création en F1 (saison réelle) : le joueur remplace un titulaire à chaque manche', async () => {
    const c = await pilotCareer('f1', 'williams');
    const p = c.pilot!;
    expect(c.lineup.williams).toContain(p.driverId);
    expect(c.lineup.williams.length).toBe(2);
    const slots = playerSchedule(c, 0);
    expect(slots.every((s) => s.series === 'f1')).toBe(true);
    const circuits = await loadCircuits();
    const s = makeSeriesSession(c, 0, 'f1', 'race', circuits[c.calendar[0].circuitId], false);
    const me = s.carOf(p.driverId)!;
    expect(me.managed).toBe(true);
    expect(me.traits?.racecraft).toBe(p.attrs.racecraft);
    expect(s.cfg.pilotId).toBe(p.driverId);
    expect(s.cars.filter((x) => x.teamId === 'williams').length).toBe(2);
  });

  it('séance en direct : départ, moments clés, réponses', async () => {
    const c = await pilotCareer('f1', 'williams', 11);
    const p = c.pilot!;
    const circuits = await loadCircuits();
    const circ = circuits[c.calendar[0].circuitId];
    const s = makeSeriesSession(c, 0, 'f1', 'race', circ, false);
    s.startFormation('standing');
    let guard = 0;
    const kinds = new Set<string>();
    while (!s.finished && guard++ < 40000) {
      s.step(2);
      if (s.moment) {
        kinds.add(s.moment.kind);
        const ch = s.moment.choices[guard % s.moment.choices.length].id;
        s.answerMoment(ch);
      }
    }
    expect(s.finished).toBe(true);
    expect(kinds.has('start')).toBe(true);
    expect(s.momentLog.length).toBeGreaterThan(0);
    const rows = finishSession(c, 0, s);
    expect(rows.some((r) => r.driverId === p.driverId)).toBe(true);
    expect(p.moments.length).toBeGreaterThan(0);
    expect(p.season.starts).toBe(1);
  });

  it('saison complète en F3 : résultats, XP, objectifs, fin de contrat', async () => {
    const teamId = feederTeam('f3', true);
    const c = await pilotCareer('f3', teamId, 21, 'talent', 'facile');
    const p = c.pilot!;
    while (!seasonOver(c)) await pilotRound(c);
    expect(p.season.starts).toBe(c.feeder!.f3.rounds.length * 2);
    expect(p.xp).toBeGreaterThan(50);
    // dépenser l'expérience
    const before = p.attrs.pace;
    const cost = attrCost(before);
    expect(spendXp(c, 'pace')).toBe(true);
    expect(p.attrs.pace).toBe(before + 1);
    expect(p.xp).toBeGreaterThanOrEqual(0);
    void cost;
    for (const o of p.contract!.objectives) expect(typeof objectiveStatus(c, o).ok).toBe('boolean');
    expect(p.wallet).toBeGreaterThan(50);
    await endSeason(c);
    expect(c.year).toBe(2027);
    expect(p.history.length).toBe(1);
    // contrat d'un an : signé ailleurs, renouvelé, ou sans volant
    expect(p.free || Boolean(p.contract && p.contract.until >= 2027)).toBe(true);
    if (!p.free) expect(rosterOf(c, p.teamId)).toContain(p.driverId);
    expect(c.drivers[p.driverId].category).not.toBe('retired');
  }, 90000);

  it('marché : candidature, négociation, signature et changement de série', async () => {
    const c = await pilotCareer('f3', feederTeam('f3'), 7);
    const p = c.pilot!;
    p.cote = 60;
    const f2 = feederTeam('f2', true);
    expect(seatNeed(c, f2)).toBeLessThan(60);
    const app = applyForSeat(c, f2, { salary: 100, years: 1, role: 'equal' });
    expect(typeof app).not.toBe('string');
    c.round = 3;
    pilotMarketAfterRace(c);
    const a = p.applications.find((x) => x.teamId === f2)!;
    expect(a.status, String(a.reason)).not.toBe('pending');
    const offer = p.offers.find((o) => o.teamId === f2);
    expect(Boolean(offer) || a.status === 'rejected').toBe(true);
    if (!offer) return;
    const r = counterSeatOffer(c, offer!.id, { salary: offer!.salary + 5, years: 1, role: 'equal', bonus: offer!.bonus });
    expect(['accepted', 'counter', 'final', 'walkaway']).toContain(r);
    if (offer!.state === 'open') {
      expect(signSeatOffer(c, offer!.id)).toBe(true);
      expect(p.pendingMove?.teamId).toBe(f2);
    }
    // l'agent
    p.wallet = 500;
    p.pendingMove = undefined;
    const mission = hireAgent(c, { series: 'f2' });
    expect(typeof mission).not.toBe('string');
    // la F1 sans super licence : refusée
    expect(licenceOk(c, 'williams')).toBe(false);
  });

  it('votes internes : décompte pondéré, lobbying, effet sur la saison', async () => {
    const c = await pilotCareer('f1', 'williams', 5);
    const p = c.pilot!;
    expect(matesOf(c).length).toBe(1);
    const v = openVote(c, 'concept', 2)!;
    expect(v).toBeTruthy();
    expect(v.stances.tp).toBeTruthy();
    expect(castVote(c, v.id, 'downforce')).toBe(true);
    const lo = lobby(c, v.id, v.stances.factory === 'downforce' ? 'mate' : 'factory');
    expect(['ok', 'no', 'invalid']).toContain(lo);
    const t = tally(c, v);
    expect(Object.values(t).reduce((a, b) => a + b, 0)).toBeGreaterThan(5);
    const res = resolveVote(c, v.id);
    expect(res).toBeTruthy();
    expect(p.concept).toBe(res);
    // le début de week-end tranche les votes échus
    const pol = p.votes.find((x) => x.topic === 'policy' && x.status === 'open');
    if (pol) { startPilotWeekend(c, 0); }
    expect(typeof pilotPerfOffset(c, 0)).toBe('number');
  });

  it('saison complète en F1 : la FIA, les votes, le marché vivent', async () => {
    const c = await pilotCareer('f1', 'williams', 9, 'fighter', 'facile');
    const p = c.pilot!;
    while (!seasonOver(c)) await pilotRound(c);
    expect(p.season.starts).toBeGreaterThanOrEqual(c.calendar.length);
    expect(p.votes.filter((v) => v.status === 'done').length).toBeGreaterThan(1);
    expect(c.calendar.every((e) => e.status === 'done')).toBe(true);
    await endSeason(c);
    expect(c.year).toBe(2027);
    expect(c.real).toBe(false);
    if (!p.free) expect(c.lineup[p.teamId]).toContain(p.driverId);
    // saison fictive : quelques manches, toujours cohérent
    for (let i = 0; i < 4 && !seasonOver(c); i++) await pilotRound(c);
    if (!p.free) expect(rosterOf(c, p.teamId)).toContain(p.driverId);
  }, 120000);
});
