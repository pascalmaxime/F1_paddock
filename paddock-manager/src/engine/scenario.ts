// Scénario du replay d'un incident, déduit des preuves (chevauchement, freinage, espace laissé…).
// Ce qu'on voit dans le replay correspond donc exactement à la télémétrie, bruit compris.
// Distances en mètres le long de la piste (s) et latéralement (lat, + = côté de la normale).
import type { Incident } from '../types';

export const DURATION = 6;   // secondes de replay
export const APEX_T = 3.6;   // instant du point de corde
const CAR_LEN = 5.6;
const CAR_W = 2.0;
const HALF_W = 7;

export interface CarState { s: number; lat: number; yaw: number; speed: number; visible: boolean }
export interface ScenarioFrame { a: CarState; b?: CarState; contact: boolean; overlap: number | null }
export interface Scenario {
  kind: 'corner' | 'pit' | 'none';
  apexS: number;          // position (m) du point de corde le long du tour
  inside: number;         // côté intérieur (+1 / -1)
  contactT: number | null;
  at(t: number): ScenarioFrame;
  apexOverlap: number | null; // % mesuré au point de corde
  defender: 'a' | 'b';        // voiture dont les rétroviseurs servent de repère
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (x: number) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/** distance parcourue avec un freinage avant le virage puis une réaccélération */
function travel(v0: number, t: number): number {
  const vMin = v0 * 0.55;
  const tb0 = APEX_T - 1.6, tb1 = APEX_T - 0.3, ta1 = APEX_T + 1.6;
  const v = (x: number) => (x < tb0 ? v0 : x < tb1 ? lerp(v0, vMin, (x - tb0) / (tb1 - tb0)) : x < APEX_T + 0.2 ? vMin : x < ta1 ? lerp(vMin, v0 * 0.85, (x - APEX_T - 0.2) / (ta1 - APEX_T - 0.2)) : v0 * 0.85);
  // intégration simple (pas de 0,02 s)
  let s = 0;
  for (let x = 0; x < t; x += 0.02) s += v(Math.min(x + 0.01, t)) * Math.min(0.02, t - x);
  return s;
}
function speedAt(v0: number, t: number): number {
  return (travel(v0, t + 0.02) - travel(v0, t)) / 0.02;
}

export function buildScenario(inc: Incident, apexS: number, inside: number): Scenario {
  const ev = inc.evidence;
  const σ = inside;
  if (inc.type === 'pit_speeding' || inc.type === 'technical' || inc.type === 'crash' || inc.type === 'quota') {
    return { kind: 'none', apexS, inside, contactT: null, apexOverlap: null, defender: 'b', at: () => ({ a: { s: apexS, lat: 0, yaw: 0, speed: 0, visible: false }, contact: false, overlap: null }) };
  }

  if (inc.type === 'track_limits') {
    const v0 = 70;
    const s0 = travel(v0, APEX_T);
    const at = (t: number): ScenarioFrame => {
      const s = apexS + travel(v0, t) - s0;
      // sortie de virage : les quatre roues au-delà de la ligne blanche extérieure
      const out = t < APEX_T ? lerp(-σ * 3, σ * (HALF_W - 1.3), smooth(t / APEX_T)) : lerp(σ * (HALF_W - 1.3), -σ * (HALF_W + 2.4), smooth((t - APEX_T) / 1.1)) + (t > APEX_T + 1.6 ? lerp(0, σ * 5, smooth((t - APEX_T - 1.6) / 1.4)) : 0);
      return { a: { s, lat: out, yaw: 0, speed: speedAt(v0, t) * 3.6, visible: true }, contact: false, overlap: null };
    };
    return { kind: 'corner', apexS, inside, contactT: null, apexOverlap: null, defender: 'b', at };
  }

  if (inc.type === 'impeding') {
    const gap = clamp(ev.overlap, 0.4, 5); // secondes d'écart
    const vSlow = 45, vFast = 78;
    const at = (t: number): ScenarioFrame => {
      const sA = apexS - 60 + vSlow * t;                         // pilote lent (A) sur la trajectoire
      const lift = gap < 2 ? smooth((t - (APEX_T - 1)) / 1.2) * (1 - gap / 2) : 0;
      const vB = vFast * (1 - 0.45 * lift);
      let sB = apexS - 60 - vFast * gap * 0.35;
      for (let x = 0; x < t; x += 0.05) sB += (vFast * (1 - 0.45 * (gap < 2 ? smooth((x - (APEX_T - 1)) / 1.2) * (1 - gap / 2) : 0))) * Math.min(0.05, t - x);
      const latA = ev.detail === 'detail.impedingWarned' ? lerp(0, -σ * (HALF_W - 1.5), smooth((t - 1) / 2)) : -σ * 1;
      const latB = lerp(-σ * 1, σ * 2.5, lift);
      return { a: { s: sA, lat: latA, yaw: 0, speed: vSlow * 3.6, visible: true }, b: { s: sB, lat: latB, yaw: 0, speed: vB * 3.6, visible: true }, contact: false, overlap: null };
    };
    return { kind: 'corner', apexS, inside, contactT: null, apexOverlap: null, defender: 'b', at };
  }

  if (inc.type === 'unsafe_release') {
    // voie des stands : B passe dans la voie rapide, A est relâché devant lui
    const gapS = clamp(ev.spaceLeft, 0.1, 2.5);
    const v = 80 / 3.6;
    const at = (t: number): ScenarioFrame => {
      const sB = apexS - v * APEX_T + v * t;
      const release = APEX_T - gapS;
      const sA = apexS + 2 + (t > release ? (t - release) * v * 0.7 : 0);
      const latA = t > release ? lerp(-2.5, 0, smooth((t - release) / 1.2)) : -2.5;
      const brake = gapS < 0.6 && t > release ? smooth((t - release) / 0.6) : 0;
      return { a: { s: sA, lat: latA, yaw: 0, speed: t > release ? 50 : 0, visible: true }, b: { s: sB - brake * 4 * (t - release), lat: lerp(0, 1.4, brake), yaw: 0, speed: 80 * (1 - 0.5 * brake), visible: true }, contact: false, overlap: null };
    };
    return { kind: 'pit', apexS, inside, contactT: null, apexOverlap: null, defender: 'b', at };
  }

  // ---------------------------------------------------------------- accrochage / sortie de piste forcée
  const v0 = clamp(ev.speedA || 220, 120, 320) / 3.6;
  const overlap = clamp(ev.overlap, 0, 100) / 100;
  const space = clamp(ev.spaceLeft, 0, 1.6);
  const brake = clamp(ev.brakingA, -4, 25);
  const sApexB = travel(v0, APEX_T);
  const dApex = -(1 - overlap) * CAR_LEN;          // A derrière B au point de corde (m)
  const d0 = dApex - 7;
  const forcing = inc.type === 'forcing';
  const offGain = ev.detail === 'detail.offTrackGain';
  // sortie de piste forcée : A est le défenseur à l'intérieur, B l'attaquant à l'extérieur
  const attIsA = !(forcing && !offGain);
  const latAApex = σ * (HALF_W - 1.15);             // A plonge à l'intérieur
  const latBApex = clamp(latAApex - σ * CAR_W * (0.8 + space), -HALF_W + 1, HALF_W - 1);
  // défenseur qui ferme la porte : il serre au point de corde
  const squeeze = space < 0.5 ? (0.5 - space) * 1.6 : 0;

  const raw = (t: number) => {
    const sB = apexS + travel(v0, t) - sApexB;
    const d = t < APEX_T ? lerp(d0, dApex, smooth(t / APEX_T)) : dApex + (t - APEX_T) * (offGain ? 4 : 1.2);
    let latA: number, latB: number;
    if (forcing && offGain) {
      // l'attaquant passe par l'extérieur, au-delà de la ligne blanche
      latB = lerp(-σ * 2, σ * (HALF_W - 1.5), smooth(t / APEX_T));
      latA = lerp(-σ * 3, -σ * (HALF_W + 1.8), smooth((t - 1.2) / (APEX_T - 1)));
    } else if (forcing) {
      // le défenseur (A) à l'intérieur s'écarte et pousse l'autre au-delà de la ligne blanche
      latA = lerp(-σ * 1, latAApex, smooth(t / APEX_T)) - (t > APEX_T ? σ * smooth((t - APEX_T) / 1.2) * (HALF_W * 0.9) : 0);
      latB = clamp(latA - σ * CAR_W * (1 + space), -HALF_W - 4, HALF_W + 4) - (t > APEX_T ? σ * smooth((t - APEX_T) / 1.2) * 2.5 : 0);
    } else {
      latB = (t < APEX_T ? lerp(-σ * 4, latBApex, smooth(t / APEX_T)) : lerp(latBApex, -σ * 4, smooth((t - APEX_T) / 2))) + σ * squeeze * Math.exp(-(((t - APEX_T) / 0.4) ** 2));
      latA = t < APEX_T ? lerp(-σ * 3.2, latAApex, smooth(Math.min(1, t / (APEX_T - 0.7)))) : latAApex - σ * smooth((t - APEX_T) / 1) * Math.max(0, brake) * 0.32;
    }
    return attIsA ? { sB, sA: sB + d, latA, latB, d } : { sA: sB, sB: sB + d, latA, latB, d };
  };

  // instant du contact (bodies qui se chevauchent)
  let contactT: number | null = null;
  if (inc.type === 'collision') {
    for (let t = 1.5; t < DURATION; t += 0.02) {
      const r = raw(t);
      if (Math.abs(r.latA - r.latB) < CAR_W * 0.98 && Math.abs(r.d) < CAR_LEN * 0.95) { contactT = t; break; }
    }
    if (contactT === null) contactT = APEX_T + 0.25; // contact léger même si les données sont limites
  }

  const at = (t: number): ScenarioFrame => {
    const tt = contactT !== null && t > contactT ? contactT + (t - contactT) * 0.35 : t;
    const r = raw(tt);
    let yawA = 0, yawB = 0, extraA = 0, extraB = 0;
    if (contactT !== null && t > contactT) {
      const k = smooth((t - contactT) / 0.9);
      const hitB = inc.truth.responsible !== 'b';
      // la voiture touchée part en tête-à-queue partiel, l'autre se décale
      if (hitB) { yawB = σ * 0.75 * k; extraB = -σ * 2.2 * k; yawA = -σ * 0.12 * k; }
      else { yawA = -σ * 0.75 * k; extraA = σ * 1.8 * k; yawB = σ * 0.12 * k; }
    }
    const ov = r.d >= 0 ? 100 : Math.round(clamp(1 + r.d / CAR_LEN, 0, 1) * 100);
    const slow = contactT !== null && t > contactT ? 0.35 : 1;
    return {
      a: { s: r.sA, lat: r.latA + extraA, yaw: yawA, speed: speedAt(v0, tt) * 3.6 * slow * (1 + Math.max(0, brake) * 0.004), visible: true },
      b: { s: r.sB, lat: r.latB + extraB, yaw: yawB, speed: speedAt(v0, tt) * 3.6 * slow, visible: true },
      contact: contactT !== null && t >= contactT && t < contactT + 0.5,
      overlap: ov
    };
  };
  return { kind: 'corner', apexS, inside, contactT, apexOverlap: Math.round(overlap * 100), defender: attIsA ? 'b' : 'a', at };
}
