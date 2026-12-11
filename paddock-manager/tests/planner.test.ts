import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../src/world/data';
import { newCareer, afterRace, endSeason, seasonOver } from '../src/world/career';
import { initContracts } from '../src/world/fictional';
import { autoOrder, scorePlan, applyPlan, haversine } from '../src/world/planner';
import type { Career, DataSeason } from '../src/types';

const dir = 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
const character = { first: 'Max', last: 'Test', nationality: 'French', age: 40, avatar: 0, background: 'juriste' as const, style: 50 };

beforeAll(() => {
  const index = read('index.json');
  const seasons: DataSeason[] = index.years.map((y: number) => read(`seasons/${y}.json`));
  primeData(index, seasons, read('circuits.json'));
});

async function endOf2026(): Promise<Career> {
  const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 5 });
  const circuits = await loadCircuits();
  initContracts(c, circuits);
  // saute la saison : on ne joue pas les courses, on avance juste les manches
  while (!seasonOver(c)) { c.calendar[c.round].status = 'done'; await afterRace(c); }
  return c;
}

describe('calendrier de la trêve', () => {
  it('distance : Paris → Londres ≈ 340 km', () => {
    expect(haversine({ lat: 48.8566, lng: 2.3522 }, { lat: 51.5074, lng: -0.1278 })).toBeGreaterThan(330);
    expect(haversine({ lat: 48.8566, lng: 2.3522 }, { lat: 51.5074, lng: -0.1278 })).toBeLessThan(350);
  });

  it('l’ordre conseillé respecte les conditions et raccourcit les trajets', async () => {
    const c = await endOf2026();
    const circuits = await loadCircuits();
    const year = c.year + 1;
    const ids = [...new Set(c.contracts.filter((k) => k.from <= year && k.until >= year).map((k) => k.circuitId))].filter((id) => circuits[id]);
    expect(ids.length).toBeGreaterThan(3);
    // ordre « absurde » : alphabétique
    const silly = [...ids].sort();
    const best = autoOrder(c, circuits, silly, year);
    expect(new Set(best)).toEqual(new Set(silly));
    const a = scorePlan(c, circuits, silly, year);
    const b = scorePlan(c, circuits, best, year);
    expect(b.km).toBeLessThanOrEqual(a.km);
    expect(b.conditions.every((x) => x.ok)).toBe(true);
    expect(b.teams).toBeGreaterThanOrEqual(a.teams);
  });

  it('une condition non respectée coûte le bonus et se voit dans les conseils', async () => {
    const c = await endOf2026();
    const circuits = await loadCircuits();
    const year = c.year + 1;
    const ids = [...new Set(c.contracts.filter((k) => k.from <= year && k.until >= year).map((k) => k.circuitId))].filter((id) => circuits[id]);
    const id = ids[0];
    const k = c.contracts.find((x) => x.circuitId === id)!;
    k.slot = { zone: 'start', within: 2, bonus: 9 };
    const good = [id, ...ids.filter((x) => x !== id)];
    const bad = [...ids.filter((x) => x !== id), id];
    expect(scorePlan(c, circuits, good, year).bonus).toBeGreaterThanOrEqual(9);
    const sb = scorePlan(c, circuits, bad, year);
    expect(sb.conditions.find((x) => x.circuitId === id)?.ok).toBe(false);
    expect(sb.advice.some((x) => x.key === 'plan.adv.condStart')).toBe(true);
  });

  it('le calendrier validé devient l’ordre officiel de la saison suivante', async () => {
    const c = await endOf2026();
    const circuits = await loadCircuits();
    const year = c.year + 1;
    const ids = [...new Set(c.contracts.filter((k) => k.from <= year && k.until >= year).map((k) => k.circuitId))].filter((id) => circuits[id]);
    const mine = autoOrder(c, circuits, ids, year).reverse();
    const fansBefore = c.reputation.fans;
    applyPlan(c, circuits, mine, year);
    expect(c.calendarPlanned).toBe(year);
    expect(c.reputation.fans).not.toBe(fansBefore);
    await endSeason(c);
    expect(c.year).toBe(year);
    expect(c.calendar.map((e) => e.circuitId)).toEqual(mine);
    expect(c.calendar.every((e) => e.date.startsWith(`${year}-`))).toBe(true);
  });
});
