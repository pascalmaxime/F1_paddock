import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../src/world/data';
import { newCareer, afterRace, endSeason, seasonOver } from '../src/world/career';
import { playerSchedule, simulateSeriesSession, finishSession, weekendSchedule } from '../src/engine/weekend';
import { buildFeederWorld, rosterOf, seriesOfTeam, teamsOf } from '../src/world/feeder';
import { playerSeries, startProject, coteNeeded, budgetFor } from '../src/world/manager';
import { applyToTeam, counterOffer, signOffer, hireHeadhunter, managerFired, marketAfterRace, expectedCost } from '../src/world/market';
import type { Career, DataSeason } from '../src/types';

const dir = 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
const character = { first: 'Max', last: 'Test', nationality: 'French', age: 40, avatar: 0, background: 'pilote' as const, style: 50 };

beforeAll(() => {
  const index = read('index.json');
  const seasons: DataSeason[] = index.years.map((y: number) => read(`seasons/${y}.json`));
  primeData(index, seasons, read('circuits.json'));
});

/** une manche du point de vue du manager : ses séances (simulées), le reste en arrière-plan */
async function managerRound(c: Career) {
  const circuits = await loadCircuits();
  const circ = circuits[c.calendar[c.round].circuitId];
  for (const slot of playerSchedule(c, c.round)) {
    const r = simulateSeriesSession(c, c.round, slot.series, slot.kind, circ);
    if (!r.rows) { r.session.interrupt = false; r.session.runToEnd(); finishSession(c, c.round, r.session); }
  }
  await afterRace(c);
}

const weakest = (year: number, s: 'f2' | 'f3') => {
  const w = buildFeederWorld(year);
  return w.teams.filter((t) => t.series === s).sort((a, b) => (a.prestige ?? 0) - (b.prestige ?? 0))[0].id;
};

describe('manager en F2 / F3 et marché des postes', () => {
  it('carrière en F3 : budget de F3, contrat, cote de départ, atelier', async () => {
    const teamId = weakest(2026, 'f3');
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 5, mode: 'manager', teamId });
    const m = c.manager!;
    expect(playerSeries(c)).toBe('f3');
    expect(m.costCap).toBeNull();
    expect(m.budget).toBeGreaterThan(2.5);
    expect(m.budget).toBeLessThan(6);
    expect(m.contract?.teamId).toBe(teamId);
    expect(m.cote).toBeLessThan(35);
    expect(rosterOf(c, teamId).length).toBe(3);
    expect(c.mails.some((x) => x.subjectKey === 'mail.m.welcomeJunior.subject')).toBe(true);
    expect(startProject(c, 'coaching', 1)).not.toBeNull();
    expect(startProject(c, 'simulator', 2)).not.toBeNull();
    // les week-ends sans F3 : rien à jouer pour le joueur
    const noRace = c.calendar.findIndex((_, i) => !c.feeder!.f3.rounds.includes(i));
    if (noRace >= 0) expect(playerSchedule(c, noRace).length).toBe(0);
  });

  it('saison complète en F2 : argent, salaire, cote, résultats, nouvelle saison', async () => {
    const teamId = weakest(2026, 'f2');
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 15, mode: 'manager', teamId });
    const m = c.manager!;
    const funds0 = m.funds, wallet0 = m.wallet!, cote0 = m.cote!;
    startProject(c, 'engineering', 2);
    while (!seasonOver(c)) await managerRound(c);
    expect(m.funds).toBeLessThan(funds0);
    expect(m.wallet!).toBeGreaterThan(wallet0);
    expect(m.cote).not.toBe(cote0);
    expect(Object.keys(c.feeder!.f2.results).length).toBe(c.feeder!.f2.rounds.length);
    expect(c.calendar.every((e) => e.status === 'done')).toBe(true);   // la F1 a couru en arrière-plan
    await endSeason(c);
    expect(c.year).toBe(2027);
    // contrat de 2 saisons à la création : toujours en poste en 2027
    expect(m.unemployed).toBeFalsy();
    expect(m.history.length).toBe(1);
    expect(m.funds).toBeGreaterThan(0);
  }, 60000);

  it('candidature, contre-proposition, retrait si trop gourmand', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 7, mode: 'manager', teamId: weakest(2026, 'f3') });
    const m = c.manager!;
    m.cote = 70;
    const target = teamsOf(c, 'f2').sort((a, b) => (b.prestige ?? 0) - (a.prestige ?? 0))[0].id;
    const app = applyToTeam(c, target, { salary: 200, years: 2, title: 50 });
    expect(typeof app).toBe('object');
    if (typeof app === 'string') return;
    app.answerRound = c.round;
    app.spontaneous = false;
    (c.jobs ??= []).push({ id: 'j1', teamId: target, year: c.year, round: 0, start: 'next', reason: 'leaving', status: 'open' });
    marketAfterRace(c);
    const o = m.offers!.find((x) => x.teamId === target && x.status === 'open');
    expect(o).toBeDefined();
    // demande raisonnable : acceptée (ou contre-proposition) ; demande délirante : l'écurie se retire
    const res1 = counterOffer(c, o!.id, { salary: Math.round(o!.salary * 1.05), years: 2, bonus: o!.bonus });
    expect(['accepted', 'counter', 'final']).toContain(res1);
    const res2 = counterOffer(c, o!.id, { salary: o!.max * 3, years: 3, bonus: { win: 500, title: 2000, target: 500 } });
    expect(res2 === 'walkaway' || res2 === 'invalid').toBe(true);
    expect(expectedCost(c, target, 300, { win: 10, title: 100, target: 20 })).toBeGreaterThan(300);
  });

  it('poste immédiat : on signe, on change d’écurie et de catégorie tout de suite', async () => {
    const start = weakest(2026, 'f3');
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 8, mode: 'manager', teamId: start });
    const m = c.manager!;
    m.cote = 60;
    const target = teamsOf(c, 'f2').find((t) => coteNeeded(c, t.id) < 50)!.id;
    (c.jobs ??= []).push({ id: 'j2', teamId: target, year: c.year, round: 0, start: 'now', reason: 'sacked', status: 'open' });
    const app = applyToTeam(c, target, { salary: 150, years: 2, title: 40 });
    if (typeof app === 'string') throw new Error(app);
    app.answerRound = c.round;
    marketAfterRace(c);
    const o = m.offers!.find((x) => x.teamId === target && x.status === 'open');
    expect(o?.start).toBe('now');
    expect(signOffer(c, o!.id)).toBe(true);
    expect(m.teamId).toBe(target);
    expect(seriesOfTeam(c, m.teamId)).toBe('f2');
    expect(m.series).toBe('f2');
    expect(m.budget).toBeLessThanOrEqual(budgetFor(c.teams[target], c.year));
    expect(m.posts!.length).toBe(2);
    expect(c.teams[target].principal).toBe('Max Test');
    expect(c.teams[start].principal).not.toBe('Max Test');
    await managerRound(c);
    expect(c.round).toBe(1);
  });

  it('limogé : sans poste, la saison continue, les offres arrivent, on rebondit', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 10, mode: 'manager', teamId: 'williams' });
    const m = c.manager!;
    managerFired(c);
    expect(m.unemployed).toBe(true);
    expect(c.fired).toBe(false);
    expect(playerSchedule(c, c.round).length).toBe(0);
    expect(weekendSchedule(c, c.round).length).toBeGreaterThan(0);
    m.cote = 45;
    let guard = 0;
    while (!m.offers!.some((o) => o.status === 'open') && guard++ < 8) await managerRound(c);
    const o = m.offers!.find((x) => x.status === 'open');
    expect(o).toBeDefined();
    o!.start = 'now';
    expect(signOffer(c, o!.id)).toBe(true);
    expect(m.unemployed).toBe(false);
    expect(m.teamId).toBe(o!.teamId);
    expect(m.posts!.some((p) => p.end === 'fired')).toBe(true);
  }, 60000);

  it('chasseur de têtes : payé d’avance, compte rendu quelques manches plus tard', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 13, mode: 'manager', teamId: weakest(2026, 'f2') });
    const m = c.manager!;
    m.cote = 58;
    const w0 = m.wallet!;
    const h = hireHeadhunter(c, { series: 'f2' });
    expect(typeof h).toBe('object');
    if (typeof h === 'string') return;
    expect(m.wallet).toBe(w0 - h.fee);
    expect(hireHeadhunter(c, { series: 'f1' })).toBe('job.err.hhBusy');
    h.answerRound = c.round;
    marketAfterRace(c);
    expect(h.status).toBe('done');
    expect(h.result).toBeTruthy();
    expect(c.mails.some((x) => x.subjectKey === 'mail.job.hh.subject')).toBe(true);
  });

  it('contrat non prolongé : sans poste la saison suivante, puis les petites écuries appellent', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'exploration', character, seed: 17, mode: 'manager', teamId: weakest(2026, 'f3') });
    const m = c.manager!;
    m.contract!.until = c.year;
    while (!seasonOver(c)) {
      await managerRound(c);
      c.reputation.fia = 30;                    // le conseil n'est pas convaincu : pas de prolongation
      for (const o of m.offers ?? []) if (o.status === 'open') o.status = 'refused';
    }
    expect(c.mails.some((x) => x.subjectKey === 'mail.job.noRenewal.subject')).toBe(true);
    await endSeason(c);
    expect(m.unemployed).toBe(true);
    expect(m.offers!.some((o) => o.status === 'open')).toBe(true);
    await managerRound(c);
    expect(c.round).toBe(1);
  }, 60000);
});
