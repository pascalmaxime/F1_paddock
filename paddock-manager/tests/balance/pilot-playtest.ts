// Équilibrage du mode Pilote sur données réelles : progression F3 → F2 → F1 sur plusieurs saisons.
// Lancer : copier en tests/zz-pilot.test.ts (chemins ../src/), PM_DATA=/chemin/vers/data, exécuter, supprimer.
import { it, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../../src/world/data';
import { newCareer, afterRace, seasonOver, endSeason } from '../../src/world/career';
import { playerSchedule, simulateSeriesSession, finishSession } from '../../src/engine/weekend';
import { buildFeederWorld, seriesOfTeam } from '../../src/world/feeder';
import { spendXp, ATTRS, pilotPoints, expectedDriverPos, attrCost } from '../../src/world/pilot';
import { signSeatOffer, counterSeatOffer, seatNeed } from '../../src/world/pilotMarket';
import { teamPrestige } from '../../src/world/manager';
import type { Career, DataSeason, Difficulty, PilotProfile, SeriesId } from '../../src/types';

const dir = process.env.PM_DATA ?? 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
beforeAll(() => {
  const index = read('index.json');
  primeData(index, index.years.map((y: number) => read(`seasons/${y}.json`)) as DataSeason[], read('circuits.json'));
});

async function round(c: Career) {
  const circuits = await loadCircuits();
  const circ = circuits[c.calendar[c.round].circuitId];
  for (const slot of playerSchedule(c, c.round)) {
    const r = simulateSeriesSession(c, c.round, slot.series, slot.kind, circ);
    if (!r.rows) { r.session.interrupt = false; r.session.runToEnd(); finishSession(c, c.round, r.session); }
  }
  await afterRace(c);
}

/** dépense toute l'XP (vitesse et régularité d'abord) */
function spendAll(c: Career) {
  const p = c.pilot!;
  let guard = 0;
  while (guard++ < 200) {
    const k = [...ATTRS].sort((a, b) => p.attrs[a] - p.attrs[b] + (a === 'pace' ? -3 : 0) + (b === 'pace' ? 3 : 0))[0];
    if (p.xp < attrCost(p.attrs[k]) || !spendXp(c, k)) break;
  }
}

/** politique « ambitieuse » : signe l'offre qui fait monter (ou toute offre sans volant) */
function takeBest(c: Career, log: string[]) {
  const p = c.pilot!;
  const order: SeriesId[] = ['f3', 'f2', 'f1'];
  const open = p.offers.filter((o) => o.state === 'open' && o.source !== 'renewal');
  const late = c.round >= c.calendar.length * 0.8;
  const better = open.filter((o) => p.free || order.indexOf(seriesOfTeam(c, o.teamId)) > order.indexOf(p.series) || (late && teamPrestige(c, o.teamId) > teamPrestige(c, p.teamId) + 6))
    .sort((a, b) => order.indexOf(seriesOfTeam(c, b.teamId)) - order.indexOf(seriesOfTeam(c, a.teamId)) || teamPrestige(c, b.teamId) - teamPrestige(c, a.teamId));
  const o = better[0];
  if (o && !p.pendingMove) {
    counterSeatOffer(c, o.id, { salary: Math.round(o.salary * 1.05), years: o.years, role: o.role, bonus: o.bonus });
    if (o.state === 'open' && signSeatOffer(c, o.id)) log.push(`${c.year} R${c.round + 1}: signe ${c.teams[o.teamId].name} (${seriesOfTeam(c, o.teamId)}, ${o.start}) cote ${Math.round(p.cote)}`);
  }
  const renewal = p.offers.find((o) => o.state === 'open' && o.source === 'renewal');
  if (renewal && !p.pendingMove) signSeatOffer(c, renewal.id);
}

it('carrière de pilote', async () => {
  const year = Number(process.env.PM_YEAR ?? 2026);
  const series = (process.env.PM_SERIES ?? 'f3') as SeriesId;
  const diff = (process.env.PM_DIFF ?? 'moyen') as Difficulty;
  const profile = (process.env.PM_PROFILE ?? 'talent') as PilotProfile;
  const seasons = Number(process.env.PM_SEASONS ?? 4);
  const w = buildFeederWorld(year);
  const teams = series === 'f1' ? ['williams'] : w.teams.filter((t) => t.series === series).sort((a, b) => (a.prestige ?? 0) - (b.prestige ?? 0)).map((t) => t.id);
  const teamId = process.env.PM_TEAM ?? teams[Math.floor(teams.length / 2)];
  const c = await newCareer({ year, difficulty: diff, character: { first: 'Test', last: 'Pilote', nationality: 'French', age: series === 'f3' ? 17 : series === 'f2' ? 19 : 21, avatar: 0, background: 'pilote', style: 50 }, seed: Number(process.env.PM_SEED ?? 4), mode: 'pilot', teamId, pilot: { series, profile, number: 7 } });
  const p = c.pilot!;
  const log: string[] = [];
  for (let s = 0; s < seasons; s++) {
    while (!seasonOver(c)) {
      await round(c);
      spendAll(c);
      takeBest(c, log);
    }
    const pts = pilotPoints(c);
    const exp = p.free ? 0 : expectedDriverPos(c, p.teamId, p.contract?.role);
    const sl = c.drivers[p.driverId].superLicence;
    log.push(`${c.year} ${p.free ? 'SANS VOLANT' : `${p.series} ${c.teams[p.teamId]?.name}`} : P${pts.pos}/${pts.n} (attendu ${exp}) ${pts.mine} pts (coéq. ${pts.mate}) V${p.season.wins} Pod${p.season.podiums} Pole${p.season.poles} DNF${p.season.dnf} | skill ${c.drivers[p.driverId].skill} cote ${p.cote} need ${p.free ? '-' : seatNeed(c, p.teamId)} SL ${sl} écurie ${Math.round(c.reputation.fia)} fans ${Math.round(c.reputation.fans)} FIA ${Math.round(c.reputation.teams)} paddock ${Math.round(c.reputation.drivers)} wallet ${p.wallet} xp ${p.xpTotal}`);
    log.push(`   objectifs: ${(p.contract?.objectives ?? []).map((o) => `${o.kind}≤${o.target}`).join(', ')} | votes ${p.votes.filter((v) => v.year === c.year && v.status === 'done').map((v) => `${v.topic}:${v.result}`).join(' ')} | offres ${p.offers.filter((o) => o.year === c.year).map((o) => `${c.teams[o.teamId]?.name}/${o.source}/${o.state}`).join(', ')}`);
    await endSeason(c);
    log.push(`   → ${c.year}: ${p.free ? 'sans volant' : `${p.series} ${c.teams[p.teamId]?.name} (${p.contract?.role}, ${p.contract?.salary} k$ jusqu'en ${p.contract?.until})`} | news FIA ${(c.fiaAi?.news ?? []).filter((n) => n.year === c.year - 1).map((n) => n.key).join(',')}`);
  }
  console.log(log.join('\n'));
}, 600000);
