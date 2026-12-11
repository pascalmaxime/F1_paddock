import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../src/world/data';
import { newCareer, afterRace, endSeason, seasonOver } from '../src/world/career';
import { weekendSchedule, slotDone, simulateSeriesSession, finishSession, makeSeriesSession } from '../src/engine/weekend';
import { FEEDER_SIZE, feederLimits, feederTeamDefs, seriesName, teamsOf, rosterOf, buildFeederWorld, recomputeFeederStandings } from '../src/world/feeder';
import { scoreSupport, applySupportPlan } from '../src/world/planner';
import { isSprintSlot } from '../src/world/fictional';
import type { Career, DataSeason } from '../src/types';

const dir = 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
const character = { first: 'Max', last: 'Test', nationality: 'French', age: 40, avatar: 0, background: 'juriste' as const, style: 50 };

beforeAll(() => {
  const index = read('index.json');
  const seasons: DataSeason[] = index.years.map((y: number) => read(`seasons/${y}.json`));
  primeData(index, seasons, read('circuits.json'));
});

/** joue (simule) tout le week-end : F1 + séances support, comme le ferait l'adjoint */
async function playRound(c: Career) {
  const circuits = await loadCircuits();
  const circ = circuits[c.calendar[c.round].circuitId];
  for (const slot of weekendSchedule(c, c.round)) {
    const r = simulateSeriesSession(c, c.round, slot.series, slot.kind, circ, { delegated: slot.series !== 'f1' });
    if (!r.rows) { r.session.interrupt = false; r.session.runToEnd(); finishSession(c, c.round, r.session); }
  }
  await afterRace(c);
}

describe('F2 / F3', () => {
  it('noms et plateaux selon l’époque', () => {
    expect(seriesName('f2', 2003)).toBe('F3000');
    expect(seriesName('f2', 2010)).toBe('GP2');
    expect(seriesName('f2', 2026)).toBe('F2');
    expect(seriesName('f3', 2015)).toBe('GP3');
    for (const y of [2000, 2005, 2013, 2021, 2026, 2031]) {
      expect(feederTeamDefs('f2', y).length).toBe(11);
      expect(feederTeamDefs('f3', y).length).toBe(10);
    }
    // monde déterministe : même plateau pour une année donnée
    const a = buildFeederWorld(2026), b = buildFeederWorld(2026);
    expect(a.drivers.map((d) => `${d.first} ${d.last}`)).toEqual(b.drivers.map((d) => `${d.first} ${d.last}`));
  });

  it('nouvelle carrière : 22 pilotes de F2, 30 de F3, manches dans les limites', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 4 });
    expect(teamsOf(c, 'f2').length).toBe(11);
    expect(teamsOf(c, 'f3').length).toBe(10);
    for (const t of teamsOf(c, 'f2')) expect(rosterOf(c, t.id).length).toBe(FEEDER_SIZE.f2.seats);
    for (const t of teamsOf(c, 'f3')) expect(rosterOf(c, t.id).length).toBe(FEEDER_SIZE.f3.seats);
    const n = c.calendar.length;
    for (const s of ['f2', 'f3'] as const) {
      const lim = feederLimits(s, n);
      expect(c.feeder![s].rounds.length).toBeGreaterThanOrEqual(lim.min);
      expect(c.feeder![s].rounds.length).toBeLessThanOrEqual(lim.max);
    }
    // la F1 ne compte que ses 11 écuries au championnat
    expect(Object.keys(c.standings.teams).every((id) => !c.teams[id].series)).toBe(true);
  });

  it('programme du week-end : F3 puis F2 puis F1 chaque jour ; points, pole et grille inversée', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 9 });
    const r = c.feeder!.f2.rounds.find((i) => c.feeder!.f3.rounds.includes(i))!;
    expect(r).toBeDefined();
    c.round = r;
    const sched = weekendSchedule(c, r);
    const fri = sched.filter((s) => s.day === 0).map((s) => s.key);
    expect(fri.indexOf('f3:fp1')).toBeLessThan(fri.indexOf('f2:fp1'));
    expect(fri.indexOf('f2:fp1')).toBeLessThan(fri.indexOf('f1:fp1'));
    expect(sched[sched.length - 1].key).toBe('f1:race');
    const circuits = await loadCircuits();
    const circ = circuits[c.calendar[r].circuitId];
    for (const slot of sched) {
      if (slot.key === 'f2:sprint') {
        // grille du sprint : les 10 premiers des qualifs dans l'ordre inverse
        const q = c.weekend!.feeder!.f2!.grid!;
        const s = makeSeriesSession(c, r, 'f2', 'sprint', circ, true);
        expect(s.cfg.grid!.slice(0, 10)).toEqual(q.slice(0, 10).reverse());
        expect(s.cfg.paceFactor).toBeGreaterThan(1.05);
        expect(s.hybrid).toBe(false);
      }
      const res = simulateSeriesSession(c, r, slot.series, slot.kind, circ, { delegated: slot.series !== 'f1' });
      // séances support confiées à l'adjoint : jamais d'interruption (la F1 peut rendre la main au joueur)
      if (slot.series !== 'f1') expect(res.rows).not.toBeNull();
      else if (!res.rows) { res.session.interrupt = false; res.session.runToEnd(); finishSession(c, r, res.session); }
    }
    expect(sched.every((s) => slotDone(c, s))).toBe(true);
    const res = c.feeder!.f2.results[String(r)];
    expect(res.feature!.length).toBe(22);
    expect(res.sprint!.length).toBe(22);
    const total = Object.values(c.feeder!.f2.standings.drivers).reduce((a, b) => a + b, 0);
    const pts = [...res.feature!, ...res.sprint!].reduce((a, x) => a + x.points, 0);
    expect(total).toBe(pts + (res.pole ? 2 : 0));
    // F3 : pas d'arrêt au stand (sauf météo)
    const f3 = c.feeder!.f3.results[String(r)].feature!;
    expect(f3.length).toBe(30);
  });

  it('séances confiées à l’adjoint : ses erreurs comptent, pas ses réussites', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 12 });
    const circuits = await loadCircuits();
    const r = c.feeder!.f2.rounds[0];
    c.round = r;
    const before = { ...c.reputation };
    for (const slot of weekendSchedule(c, r, ['f2', 'f3'])) simulateSeriesSession(c, r, slot.series, slot.kind, circuits[c.calendar[r].circuitId], { delegated: true });
    expect(c.reputation.fia).toBeLessThanOrEqual(before.fia);
    expect(c.reputation.fans).toBeLessThanOrEqual(before.fans);
  });

  it('programme des courses support : limites, conseils, application à la saison suivante', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 2 });
    const circuits = await loadCircuits();
    const ids = c.calendar.map((e) => e.circuitId);
    const sprint = (i: number) => isSprintSlot(2027, undefined, ids.length, i);
    const few = scoreSupport(circuits, ids, ids.slice(0, 1), [], sprint);
    expect(few.advice.some((a) => a.key === 'plan.sup.few')).toBe(true);
    const good = scoreSupport(circuits, ids, [...ids.slice(0, 6), ids[ids.length - 1]], ids.slice(0, 4), sprint);
    expect(good.fia).toBeGreaterThan(few.fia);
    const f2 = [...ids.slice(0, 5), ids[ids.length - 1]];
    const f3 = ids.slice(1, 5);
    applySupportPlan(c, circuits, ids, f2, f3, sprint, 2027);
    expect(c.feeder!.plan?.year).toBe(2027);
    // fin de saison : la saison 2027 (fictive) reprend le programme choisi
    while (!seasonOver(c)) await playRound(c);
    c.nextCalendar = ids;
    c.calendarPlanned = 2027;
    await endSeason(c);
    expect(c.year).toBe(2027);
    const got = c.feeder!.f2.rounds.map((i) => c.calendar[i].circuitId).sort();
    expect(got).toEqual([...new Set(f2)].filter((id) => c.calendar.some((e) => e.circuitId === id)).sort());
  }, 60000);

  it('fin de saison : champions, montées F3 → F2, relève en F3, plateaux complets', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'exploration', character, seed: 33 });
    while (!seasonOver(c)) await playRound(c);
    recomputeFeederStandings(c, 'f3');
    const f3Champ = Object.entries(c.feeder!.f3.standings.drivers).sort((a, b) => b[1] - a[1])[0][0];
    await endSeason(c);
    expect(c.feeder!.f2.champions.length).toBe(1);
    expect(c.feeder!.f3.champions.length).toBe(1);
    // le champion de F3 monte en F2 (ou plus haut)
    expect(['F2', 'F1', 'reserve']).toContain(c.drivers[f3Champ].category);
    for (const t of teamsOf(c, 'f2')) expect(rosterOf(c, t.id).length).toBe(2);
    for (const t of teamsOf(c, 'f3')) expect(rosterOf(c, t.id).length).toBe(3);
    // personne n'est dans deux baquets
    const all = Object.values(c.feeder!.lineup).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(Object.values(c.feeder!.f2.results).length).toBe(0);
    expect(c.feeder!.f2.rounds.length).toBeGreaterThan(0);
  }, 60000);
});
