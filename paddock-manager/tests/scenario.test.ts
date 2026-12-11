import { describe, it, expect } from 'vitest';
import { buildScenario, APEX_T } from '../src/engine/scenario';
import { analyse } from '../src/engine/analysis';
import { makeIncident } from '../src/engine/incidents';
import { Rng } from '../src/lib/rng';
import { rulesFor } from '../src/world/rules';

const rules = rulesFor(2026);
const mk = (seed: number, diff: 'exploration' | 'facile' | 'moyen' = 'exploration') =>
  makeIncident({ session: 'race', type: 'collision', t: 100, lap: 5, corner: 3, a: 'x', b: 'y', severity: 2 }, rules, diff, new Rng(seed));

describe('replay et analyse', () => {
  it('le replay montre le chevauchement mesuré au point de corde et un contact', () => {
    for (let seed = 1; seed < 40; seed++) {
      const inc = mk(seed);
      const sc = buildScenario(inc, 1000, 1);
      expect(sc.contactT).not.toBeNull();
      const f = sc.at(APEX_T);
      expect(Math.abs((f.overlap ?? 0) - Math.max(0, Math.min(100, inc.evidence.overlap)))).toBeLessThanOrEqual(1);
    }
  });
  it('en Exploration, l’avis des commissaires désigne presque toujours le vrai responsable', () => {
    let ok = 0;
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      const inc = mk(seed);
      if (analyse(inc, 'exploration').verdict === inc.truth.responsible) ok++;
    }
    expect(ok / N).toBeGreaterThan(0.85);
  });
  it('en Facile, l’avis reste fiable mais pas parfait ; en Difficile il n’y a ni lecture ni avis', () => {
    let ok = 0;
    for (let seed = 1; seed <= 300; seed++) { const inc = mk(seed, 'facile'); if (analyse(inc, 'facile').verdict === inc.truth.responsible) ok++; }
    expect(ok / 300).toBeGreaterThan(0.7);
    const hard = analyse(mk(3, 'moyen'), 'difficile');
    expect(hard.readings).toEqual([]);
    expect(hard.verdict).toBeUndefined();
  });
});
