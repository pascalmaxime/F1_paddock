// Comportement de la voiture façon F1 Manager : chaque réglage agit sur plusieurs comportements
// (survirage, stabilité au freinage, adhérence en courbe, motricité, vitesse de pointe).
// Pur affichage : la confiance et le chrono restent calculés sur les réglages eux-mêmes.
import type { SetupState } from '../types';

export const BALANCE_KEYS = ['oversteer', 'braking', 'cornering', 'traction', 'speed'] as const;
export type BalanceKey = (typeof BALANCE_KEYS)[number];

/** effet de chaque réglage [aileron avant, aileron arrière, anti-roulis, carrossage, pincement] sur chaque comportement */
export const BALANCE_MATRIX: number[][] = [
  [0.45, -0.45, 0.3, 0.0, 0.12], // survirage (bas : sous-vireuse, haut : survireuse)
  [0.1, 0.3, 0.0, -0.18, -0.4], // stabilité au freinage
  [0.3, 0.3, 0.15, 0.4, 0.0], // adhérence en courbe
  [0.0, 0.38, -0.38, -0.22, -0.1], // motricité
  [-0.42, -0.55, 0.0, -0.1, -0.15] // vitesse de pointe
];

/** pièce de la voiture touchée par chaque réglage (schéma) */
export const SETUP_PART = ['frontWing', 'rearWing', 'suspension', 'wheels', 'wheels'] as const;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** comportements (0 → 1) pour un jeu de réglages (0 → 1) */
export function balanceOf(values: number[]): number[] {
  return BALANCE_MATRIX.map((row) => clamp01(0.5 + row.reduce((s, k, i) => s + k * ((values[i] ?? 0.5) - 0.5), 0)));
}

/** zones idéales probables sur les comportements, déduites des zones des réglages */
export function balanceZones(st: SetupState): { c: number; w: number }[] {
  const centres = balanceOf(st.zones.map((z) => z.c));
  return BALANCE_MATRIX.map((row, j) => ({
    c: centres[j],
    w: Math.max(0.06, Math.min(1, row.reduce((s, k, i) => s + Math.abs(k) * st.zones[i].w, 0)))
  }));
}

/** effet d'un réglage sur un comportement : −2 → +2 (flèches) */
export function impact(param: number, behaviour: number): number {
  const k = BALANCE_MATRIX[behaviour][param];
  return Math.abs(k) < 0.05 ? 0 : Math.sign(k) * (Math.abs(k) >= 0.3 ? 2 : 1);
}
