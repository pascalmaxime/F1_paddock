// Simulation d'équilibrage du mode Manager : une saison simulée par écurie et par difficulté.
// Lancer : copier en tests/zz-mgr.test.ts (chemins ../src/), exécuter, supprimer.
import { it, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../../src/world/data';
import { newCareer, afterRace, seasonOver } from '../../src/world/career';
import { simulateSession, sessionsFor, finishSession } from '../../src/engine/weekend';
import { startProject, teamRank, PARTS } from '../../src/world/manager';
import type { DataSeason, Difficulty } from '../../src/types';

const dir = process.env.PM_DATA ?? 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
beforeAll(() => {
  const index = read('index.json');
  primeData(index, index.years.map((y: number) => read(`seasons/${y}.json`)) as DataSeason[], read('circuits.json'));
});

async function season(teamId: string, difficulty: Difficulty, dev: boolean, year = Number(process.env.PM_YEAR ?? 2026)) {
  const c = await newCareer({ year, difficulty, seed: 77, mode: 'manager', teamId, character: { first: 'A', last: 'B', nationality: 'French', age: 40, avatar: 0, background: 'ingenieur', style: 50 } });
  const circuits = await loadCircuits();
  let minBoard = 100;
  while (!seasonOver(c) && !c.fired) {
    if (dev && c.round % 2 === 0) startProject(c, PARTS[c.round % PARTS.length], 2);
    for (const k of sessionsFor(c, c.round)) {
      const { session, rows } = simulateSession(c, c.round, k, circuits[c.calendar[c.round].circuitId]);
      if (!rows) { session.interrupt = false; session.runToEnd(); finishSession(c, c.round, session); }
    }
    await afterRace(c);
    minBoard = Math.min(minBoard, c.reputation.fia);
  }
  const m = c.manager!;
  const r = c.reputation;
  console.log(`${teamId.padEnd(12)} ${difficulty.padEnd(8)} dev=${dev ? 'oui' : 'non'} | P${teamRank(c, teamId)} (objectif P${m.target}) | conseil ${Math.round(r.fia)} (min ${Math.round(minBoard)}) fans ${Math.round(r.fans)} fia ${Math.round(r.teams)} pilotes ${Math.round(r.drivers)} | caisse ${m.funds.toFixed(0)} M$ dépensé ${m.spent.toFixed(0)} | viré ${c.fired}`);
}

it('équilibrage manager', async () => {
  for (const d of ['moyen', 'realite'] as Difficulty[]) {
    for (const team of (process.env.PM_TEAMS ?? 'mercedes,mclaren,williams,cadillac').split(',')) {
      await season(team, d, true);
    }
  }
  await season((process.env.PM_TEAMS ?? 'williams').split(',').at(-1)!, 'moyen', false);
}, 600000);
