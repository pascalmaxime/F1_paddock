// Équilibrage F2 / F3 et marché des postes (mode Manager) sur données réelles.
// Lancer : copier en tests/zz-feeder.test.ts (chemins ../src/), PM_DATA=/chemin/vers/data, exécuter, supprimer.
import { it, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../../src/world/data';
import { newCareer, afterRace, seasonOver, endSeason } from '../../src/world/career';
import { playerSchedule, simulateSeriesSession, finishSession } from '../../src/engine/weekend';
import { startProject, teamRank, playerSeries, PROGRAMS, coteNeeded, teamPrestige } from '../../src/world/manager';
import { signOffer, counterOffer, applyToTeam, jobReach, hireHeadhunter, salaryRange } from '../../src/world/market';
import { teamsOf } from '../../src/world/feeder';
import { buildFeederWorld } from '../../src/world/feeder';
import type { Career, DataSeason, Difficulty } from '../../src/types';

const dir = process.env.PM_DATA ?? 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
beforeAll(() => {
  const index = read('index.json');
  primeData(index, index.years.map((y: number) => read(`seasons/${y}.json`)) as DataSeason[], read('circuits.json'));
});
const character = { first: 'A', last: 'B', nationality: 'French', age: 40, avatar: 0, background: 'ingenieur' as const, style: 50 };

async function round(c: Career) {
  const circuits = await loadCircuits();
  const circ = circuits[c.calendar[c.round].circuitId];
  for (const slot of playerSchedule(c, c.round)) {
    const r = simulateSeriesSession(c, c.round, slot.series, slot.kind, circ);
    if (!r.rows) { r.session.interrupt = false; r.session.runToEnd(); finishSession(c, c.round, r.session); }
  }
  await afterRace(c);
}

/** politique « ambitieuse » : signe la meilleure offre qui fait monter (ou toute offre si sans poste) */
function takeBest(c: Career, log: string[]) {
  const m = c.manager!;
  const open = (m.offers ?? []).filter((o) => o.status === 'open' && o.source !== 'renewal');
  const order = ['f3', 'f2', 'f1'];
  const better = open.filter((o) => m.unemployed || order.indexOf(c.teams[o.teamId].series ?? 'f1') > order.indexOf(playerSeries(c)) || teamPrestige(c, o.teamId) > teamPrestige(c, m.teamId) + 8)
    .sort((a, b) => teamPrestige(c, b.teamId) - teamPrestige(c, a.teamId));
  const o = better[0];
  if (o) {
    counterOffer(c, o.id, { salary: Math.round(o.salary * 1.08), years: 2, bonus: o.bonus });
    if (o.status === 'open' && signOffer(c, o.id)) log.push(`${c.year} R${c.round + 1}: signe ${c.teams[o.teamId].name} (${o.start}) cote ${Math.round(m.cote!)}`);
  }
  const renewal = open.find((o) => o.source === 'renewal');
  if (renewal && !m.pendingMove && renewal.status === 'open') signOffer(c, renewal.id);
}

it('équilibrage F2/F3 + marché', async () => {
  const year = Number(process.env.PM_YEAR ?? 2026);
  const w = buildFeederWorld(year);
  const part = process.env.PM_PART ?? 'all';
  for (const d of (part === 'career' ? [] : ['moyen', 'realite']) as Difficulty[]) {
    for (const s of ['f3', 'f2'] as const) {
      const ts = w.teams.filter((t) => t.series === s).sort((a, b) => (b.prestige ?? 0) - (a.prestige ?? 0));
      for (const tm of [ts[0], ts[Math.floor(ts.length / 2)], ts[ts.length - 1]]) {
        const c = await newCareer({ year, difficulty: d, seed: Number(process.env.PM_SEED ?? 77), mode: 'manager', teamId: tm.id, character });
        let minBoard = 100;
        const cote0 = c.manager!.cote!;
        while (!seasonOver(c)) {
          if (c.round % 3 === 0) startProject(c, PROGRAMS[c.round % 3], 2);
          await round(c);
          minBoard = Math.min(minBoard, c.reputation.fia);
          if (c.manager!.unemployed) break;
        }
        const m = c.manager!;
        console.log(`${s} ${d.padEnd(8)} ${tm.name.padEnd(22)} P${teamRank(c, tm.id)} (obj P${m.target}) conseil ${Math.round(c.reputation.fia)} min ${Math.round(minBoard)} | caisse ${m.funds.toFixed(2)}/${m.budget} | cote ${cote0}→${Math.round(m.cote!)} | offres ${(m.offers ?? []).length} | viré ${Boolean(m.unemployed)}`);
      }
    }
  }
  // carrière ambitieuse sur 5 saisons depuis la F3
  for (const seed of part === 'season' ? [] : [3, 4, 5]) {
    const ts = w.teams.filter((t) => t.series === 'f3').sort((a, b) => (a.prestige ?? 0) - (b.prestige ?? 0));
    const c = await newCareer({ year, difficulty: 'moyen', seed, mode: 'manager', teamId: ts[2].id, character });
    const log: string[] = [];
    for (let season = 0; season < 5; season++) {
      while (!seasonOver(c)) {
        await round(c);
        takeBest(c, log);
        // joueur ambitieux : candidature vers la catégorie au-dessus, chasseur de têtes une fois par saison
        const m = c.manager!;
        if (!m.pendingMove && (c.round === Math.floor(c.calendar.length * 0.5) || m.unemployed)) {
          const order = ['f3', 'f2', 'f1'] as const;
          const up = order[Math.min(2, order.indexOf(playerSeries(c)) + 1)];
          const cands = teamsOf(c, up).filter((t) => jobReach(c, t.id) !== 'out').sort((a, b) => teamPrestige(c, b.id) - teamPrestige(c, a.id));
          if (cands[0]) { const [lo, hi] = salaryRange(c, cands[0].id); applyToTeam(c, cands[0].id, { salary: Math.round((lo + hi) / 2), years: 2, title: 0 }); }
          if (c.round === Math.floor(c.calendar.length * 0.5)) hireHeadhunter(c, { series: up });
        }
      }
      const m = c.manager!;
      log.push(`fin ${c.year}: ${m.unemployed ? 'sans poste' : c.teams[m.teamId].name} P${m.unemployed ? '-' : teamRank(c, m.teamId)}/obj ${m.target} cote ${Math.round(m.cote!)} (besoin F2 ~${coteNeeded(c, w.teams.find((t) => t.series === 'f2')!.id)}) portefeuille ${m.wallet}`);
      await endSeason(c);
      takeBest(c, log);
    }
    console.log(`--- seed ${seed}\n${log.join('\n')}`);
  }
}, 1200000);
