// Règlement sportif par époque + barèmes de sanctions
import type { IncidentType, Penalty, RegulationSettings, RuleSet } from '../types';

const PTS_2010 = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];

export function rulesFor(year: number, custom?: RegulationSettings): RuleSet {
  const r: RuleSet = {
    timePenalties: year >= 2014,
    tenSeconds: year >= 2015,
    vsc: year >= 2015,
    licencePoints: year >= 2014,
    sprint: year >= 2021,
    refuelling: year <= 2009,
    points: year >= 2010 ? PTS_2010 : year >= 2003 ? [10, 8, 6, 5, 4, 3, 2, 1] : [10, 6, 4, 3, 2, 1],
    sprintPoints: year === 2021 ? [3, 2, 1] : year >= 2022 ? [8, 7, 6, 5, 4, 3, 2, 1] : [],
    fastestLapPoint: year >= 2019 && year <= 2024,
    drs: year >= 2011
  };
  if (custom) {
    r.custom = custom;
    r.refuelling = custom.refuelling;
    r.sprint = custom.sprints > 0;
    r.points = custom.pointsTop === 12 ? [25, 18, 15, 12, 10, 8, 6, 5, 4, 3, 2, 1] : PTS_2010;
    r.drs = custom.activeAero !== 'none';
  }
  return r;
}

/** Barème (du plus léger au plus lourd) selon le type d'infraction */
export function ladder(type: IncidentType, rules: RuleSet): Penalty[] {
  const time: Penalty[] = rules.timePenalties ? (rules.tenSeconds ? ['p5', 'p10'] : ['p5']) : [];
  switch (type) {
    case 'collision':
      return ['none', 'warning', ...time, 'dt', 'sg', 'dsq'];
    case 'forcing':
      return ['none', 'warning', 'position', ...time, 'dt', 'sg'];
    case 'track_limits':
      return ['none', 'warning', 'bw', ...(rules.timePenalties ? (['p5'] as Penalty[]) : (['dt'] as Penalty[]))];
    case 'unsafe_release':
      return ['none', 'warning', ...time, 'dt'];
    case 'pit_speeding':
      return ['warning', ...(rules.timePenalties ? (['p5'] as Penalty[]) : []), 'dt'];
    case 'impeding':
      return ['none', 'warning', 'grid3', 'grid5'];
    case 'technical':
      return ['none', 'warning', 'dsq'];
    case 'quota':
      return ['none', 'grid5'];
    case 'jump_start':
      return ['none', 'warning', ...time, 'dt'];
    case 'crash':
    default:
      return ['none', 'warning'];
  }
}

/** Sanction « juste » adaptée à l'époque (avant 2014 : pas de pénalités en temps) */
export function adaptPenalty(p: Penalty, type: IncidentType, rules: RuleSet): Penalty {
  const l = ladder(type, rules);
  if (l.includes(p)) return p;
  // avant 2014 (pas de pénalités en temps) : +5 s → drive-through, +10 s → stop & go
  if (p === 'p10' && !l.includes('p10') && l.includes('p5')) return 'p5';
  if (p === 'p10') return l.includes('sg') ? 'sg' : l.includes('dt') ? 'dt' : l[l.length - 1];
  if (p === 'p5') return l.includes('dt') ? 'dt' : l[l.length - 1];
  if (p === 'position') return l.includes('p5') ? 'p5' : 'warning';
  return l[Math.min(1, l.length - 1)];
}

export function penaltyDistance(a: Penalty, b: Penalty, type: IncidentType, rules: RuleSet): number {
  const l = ladder(type, rules);
  const ia = l.indexOf(a);
  const ib = l.indexOf(b);
  if (ia < 0 || ib < 0) return a === b ? 0 : 2;
  return Math.abs(ia - ib);
}

/** Temps perdu en course par une sanction (s) */
export function penaltySeconds(p: Penalty): number {
  switch (p) {
    case 'p5': return 5;
    case 'p10': return 10;
    case 'dt': return 20;
    case 'sg': return 30;
    default: return 0;
  }
}

/** Points de permis (2014+) */
export function licencePointsFor(p: Penalty): number {
  switch (p) {
    case 'p5': return 2;
    case 'p10': return 3;
    case 'dt': case 'sg': return 3;
    case 'grid3': case 'grid5': return 2;
    case 'dsq': return 4;
    default: return 0;
  }
}

/** Projection d'une réglementation (écran Règlement) */
export function projectRegulation(s: RegulationSettings) {
  const cylinders = { V6: 6, V8: 8, V10: 10, V12: 12 }[s.engine];
  const thermal = { V6: 560, V8: 650, V10: 740, V12: 800 }[s.engine] * (s.intake === 'atmo' ? 1 : s.intake === 'turbo' ? 1.18 : 1.3);
  const electric = s.ers === 'none' ? 0 : (thermal * s.electricShare) / (100 - s.electricShare || 1);
  const power = Math.round((thermal + electric) / 10) * 10;
  const rpm = s.intake === 'atmo' ? 12000 + cylinders * 600 : 10500 + cylinders * 250;
  const sound = s.intake === 'atmo' ? (cylinders >= 10 ? 5 : 4) : s.intake === 'turbo' ? (cylinders >= 8 ? 3 : 2) : 2;
  const weightPenalty = (s.minWeight - 740) * 0.03;
  const lapDelta = -((power - 1000) / 100) * 0.35 - (s.downforce - 50) * 0.02 + weightPenalty + (s.rims === 18 ? 0.1 : 0) - (s.aero === 'effet_sol' ? 0.3 : 0);
  const topSpeed = Math.round(330 + (power - 1000) * 0.04 - (s.downforce - 50) * 0.25 + (s.activeAero === 'active' ? 8 : s.activeAero === 'drs' ? 4 : 0));
  const overtaking = Math.round((s.aero === 'effet_sol' ? 15 : s.aero === 'mixte' ? 5 : -10) + (s.activeAero === 'active' ? 12 : s.activeAero === 'drs' ? 8 : -5) - (s.downforce - 50) * 0.2 + (s.refuelling ? 3 : 0));
  const reliability = Math.max(20, Math.min(95, 80 - (cylinders - 6) * 4 - (s.intake === 'biturbo' ? 8 : 0) - (s.ers === 'mguk_mguh' ? 10 : 0) - s.electricShare * 0.15));
  const cost = Math.round(15 + (cylinders - 6) * 4 + (s.ers === 'mguk_mguh' ? 12 : s.ers === 'mguk' ? 5 : 0) + (s.aero === 'effet_sol' ? 8 : 4) + (s.activeAero === 'active' ? 10 : 0) + s.budgetCap * 2 + (s.fuel === 'essence' ? 0 : 6));
  const fans = Math.round((sound - 3) * 3 + overtaking * 0.15 + (s.refuelling ? 1 : 0) + (s.sprints > 6 ? -1 : 1));
  const teams = Math.round(-cost * 0.12 + (s.budgetCap === 5 ? 2 : s.budgetCap === -5 ? -2 : 0));
  const fia = Math.round((s.fuel !== 'essence' ? 3 : -3) + (s.electricShare >= 30 ? 2 : -1) + (reliability > 60 ? 1 : -1));
  const drivers = Math.round((s.blankets ? 1 : -1) + (power > 1000 ? 2 : 0) + (s.minWeight < 760 ? 1 : -1) + (overtaking > 10 ? 1 : 0));
  return { power, rpm, sound, lapDelta: Math.round(lapDelta * 10) / 10, topSpeed, overtaking, reliability: Math.round(reliability), cost, impact: { fia, fans, teams, drivers } };
}

export function defaultRegulation(year: number): RegulationSettings {
  const modern = year >= 2026;
  return {
    engine: 'V6', intake: 'turbo', fuel: modern ? 'durable' : 'essence', electricShare: modern ? 50 : 20,
    ers: modern ? 'mguk' : 'mguk_mguh', aero: 'effet_sol', activeAero: modern ? 'active' : 'drs',
    downforce: 50, minWeight: modern ? 768 : 798, rims: 18, blankets: true, refuelling: false,
    sprints: 6, budgetCap: 0, pointsTop: 10, trackLimitsStrict: true
  };
}
