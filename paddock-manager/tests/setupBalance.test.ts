import { describe, it, expect } from 'vitest';
import { BALANCE_KEYS, balanceOf, balanceZones, impact } from '../src/world/setupBalance';
import type { SetupState } from '../src/types';

describe('réglages : comportement de la voiture (façon F1 Manager)', () => {
  it('chaque réglage touche plusieurs comportements, dans le bon sens', () => {
    const base = [0.5, 0.5, 0.5, 0.5, 0.5];
    const b0 = balanceOf(base);
    // plus d'aileron arrière : moins de vitesse de pointe, plus de motricité, voiture moins survireuse
    const b1 = balanceOf([0.5, 0.9, 0.5, 0.5, 0.5]);
    expect(b1[4]).toBeLessThan(b0[4]);
    expect(b1[3]).toBeGreaterThan(b0[3]);
    expect(b1[0]).toBeLessThan(b0[0]);
    expect(impact(1, 4)).toBeLessThan(0);
    for (let i = 0; i < 5; i++) expect(BALANCE_KEYS.filter((_, j) => impact(i, j) !== 0).length).toBeGreaterThanOrEqual(2);
  });
  it('réglages dans leurs zones → comportements dans leurs zones', () => {
    for (let n = 0; n < 200; n++) {
      const zones = Array.from({ length: 5 }, () => ({ c: 0.2 + Math.random() * 0.6, w: 0.05 + Math.random() * 0.3 }));
      const st = { zones, values: zones.map((z) => z.c + (Math.random() - 0.5) * z.w), laps: 3, round: 0, locked: false } as unknown as SetupState;
      const b = balanceOf(st.values);
      const bz = balanceZones(st);
      b.forEach((v, j) => expect(Math.abs(v - bz[j].c)).toBeLessThanOrEqual(bz[j].w / 2 + 1e-9));
    }
  });
});
