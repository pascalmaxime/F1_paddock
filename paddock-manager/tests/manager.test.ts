import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../src/world/data';
import { newCareer, afterRace, endSeason, seasonOver } from '../src/world/career';
import { makeSession, finishSession, sessionsFor, simulateSession } from '../src/engine/weekend';
import { startProject, devBonus, setupFeedback, estimatedConfidence, setupConfidence, setupOptimum, ensureSetup, PARTS } from '../src/world/manager';
import { pleaArgs } from '../src/world/stewards';
import type { DataSeason } from '../src/types';

const dir = 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
const character = { first: 'Max', last: 'Test', nationality: 'French', age: 40, avatar: 0, background: 'ingenieur' as const, style: 50 };

beforeAll(() => {
  const index = read('index.json');
  const seasons: DataSeason[] = index.years.map((y: number) => read(`seasons/${y}.json`));
  primeData(index, seasons, read('circuits.json'));
});

/** avance la séance d'un temps donné (step s'arrête à chaque événement important) */
function adv(s: { t: number; finished: boolean; step: (dt: number) => void; question: unknown; answerAbort?: (b: boolean) => void }, secs: number) {
  const target = s.t + secs;
  let guard = 0;
  while (s.t < target - 1e-6 && !s.finished && guard++ < 10000) s.step(target - s.t);
}

describe('mode Manager', () => {
  it('crée une carrière de manager : écurie, budget, objectif, jauges', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 3, mode: 'manager', teamId: 'williams' });
    expect(c.mode).toBe('manager');
    expect(c.manager?.teamId).toBe('williams');
    expect(c.manager!.budget).toBeGreaterThan(150);
    expect(c.manager!.costCap).toBe(215);
    expect(c.manager!.target).toBeGreaterThan(1);
    expect(c.mails.some((m) => m.subjectKey === 'mail.m.welcome.subject')).toBe(true);
  });

  it('qualifs à élimination : 22 voitures, 6 sorties en Q1, 6 en Q2, 10 en Q3', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 11 });
    const circuits = await loadCircuits();
    const s = makeSession(c, 0, 'quali', circuits[c.calendar[0].circuitId], true);
    expect(s.segEnds.length).toBe(3);
    s.runToEnd();
    expect(s.finished).toBe(true);
    const order = s.order();
    expect(order.slice(0, 10).every((x) => x.outSeg === -1)).toBe(true);
    expect(order.slice(10, 16).every((x) => x.outSeg === 1)).toBe(true);
    expect(order.slice(16).every((x) => x.outSeg === 0)).toBe(true);
    // les 10 du Q3 ont un temps dans cette partie
    expect(order.slice(0, 10).filter((x) => x.segBest[2] > 0).length).toBeGreaterThanOrEqual(8);
  });

  it('mur des stands : rythme, box et choix des pneus, sorties en qualifs', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 5, mode: 'manager', teamId: 'mclaren' });
    const circuits = await loadCircuits();
    const circ = circuits[c.calendar[0].circuitId];
    // qualifs : la voiture attend au garage, puis sort quand on le demande
    const q = makeSession(c, 0, 'quali', circ, false);
    const [d1, d2] = c.lineup.mclaren;
    expect(q.carOf(d1)!.waiting).toBe(true);
    adv(q, 120);
    expect(q.carOf(d1)!.lap).toBe(0);
    expect(q.sendOut(d1, 'S', 2)).toBe(true);
    q.sendOut(d2, 'M', 1);
    adv(q, 520);
    expect(q.carOf(d1)!.bestLap).toBeGreaterThan(0);
    expect(q.carOf(d1)!.waiting).toBe(true); // rentré après sa sortie
    expect(q.runLog.some((r) => r.driverId === d1)).toBe(true);

    // course : attaque = usure plus rapide ; ordre de box avec les durs
    const r = makeSession(c, 0, 'race', circ, false);
    expect(r.cfg.aiDirector).toBe(true);
    r.startFormation('standing');
    for (let i = 0; i < 400 && r.startPhase !== 'racing'; i++) { if (r.question?.kind === 'abort') r.answerAbort(true); r.step(1); }
    r.setPace(d1, 3);
    r.setPace(d2, 0);
    r.setPlan(d1, 'M', []);
    r.setPlan(d2, 'M', []);
    adv(r, r.cfg.circuit.baseLap * 8);
    const a = r.carOf(d1)!, b = r.carOf(d2)!;
    if (a.status === 'run' && b.status === 'run') expect(a.wear).toBeGreaterThan(b.wear);
    r.boxCar(d2, 'H');
    adv(r, r.cfg.circuit.baseLap * 2.5);
    if (b.status === 'run') expect(b.tyre).toBe('H');
    r.runToEnd();
    expect(r.finished).toBe(true);
    // les commissaires IA ont tranché tous les incidents
    expect(r.incidents.filter((i) => i.type !== 'crash' && i.status === 'pending').length).toBe(0);
  });

  it('plaidoirie : arguments vérifiables par les preuves', async () => {
    const inc = { id: 'x', session: 'race', type: 'collision', t: 0, lap: 5, corner: 3, a: 'a1', b: 'b1', severity: 1,
      truth: { responsible: 'a', ideal: 'p5' }, evidence: { speedA: 200, speedB: 198, brakingA: 14, overlap: 30, spaceLeft: 1.1 },
      viewed: { replay: false, telemetry: false, statements: false }, status: 'pending' } as const;
    const ours = pleaArgs(inc as never, new Set(['a1']));
    expect(ours.find((x) => x.id === 'col.a.overlap')?.valid).toBe(false);
    expect(ours.find((x) => x.id === 'col.a.braking')?.valid).toBe(false);
    const theirs = pleaArgs(inc as never, new Set(['b1']));
    expect(theirs.find((x) => x.id === 'col.b.dive')?.valid).toBe(true);
    expect(theirs.find((x) => x.id === 'col.b.room')?.valid).toBe(true);
  });

  it('réglages : le retour des pilotes resserre la zone idéale', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 8, mode: 'manager', teamId: 'ferrari' });
    const id = c.lineup.ferrari[0];
    const circ = c.calendar[0].circuitId;
    const st = ensureSetup(c, id, 0);
    const before = st.zones[0].w;
    setupFeedback(c, id, circ, 0, 12);
    expect(st.zones[0].w).toBeLessThan(before);
    st.values = st.zones.map((z) => z.c);
    expect(estimatedConfidence(st)).toBeGreaterThan(0.5);
    expect(setupConfidence(st.values, setupOptimum(c, id, circ))).toBeGreaterThan(0.6);
  });

  it('saison complète simulée : argent, développement, fin de saison, nouvelle saison fictive', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 21, mode: 'manager', teamId: 'haas' });
    const circuits = await loadCircuits();
    const funds0 = c.manager!.funds;
    expect(startProject(c, 'floor', 2)).not.toBeNull();
    while (!seasonOver(c)) {
      for (const k of sessionsFor(c, c.round)) {
        const { session, rows } = simulateSession(c, c.round, k, circuits[c.calendar[c.round].circuitId]);
        if (!rows) { session.interrupt = false; session.runToEnd(); finishSession(c, c.round, session); }
      }
      await afterRace(c);
      if (c.round === 4) startProject(c, 'frontWing', 1);
    }
    expect(c.manager!.funds).toBeLessThan(funds0);
    expect(c.manager!.projects.some((p) => p.status === 'done')).toBe(true);
    expect(devBonus(c)).toBeGreaterThan(0);
    expect(PARTS.some((p) => c.manager!.parts[p] > 0)).toBe(true);
    await endSeason(c);
    expect(c.year).toBe(2027);
    expect(c.manager!.history.length).toBe(1);
    expect(c.manager!.funds).toBeGreaterThan(50);
    expect(c.calendar.length).toBeGreaterThan(5);
    expect(c.teams[c.manager!.teamId].active).toBe(true);
  });
});
