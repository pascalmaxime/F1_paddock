// Petits formats partagés par les écrans du mode Pilote
import type { Career, PilotObjective } from '../../types';
import { objectiveStatus } from '../../world/pilot';

/** montant en k$ (ou M$ au-delà de 1 000 k$) */
export const k = (v: number): string => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2).replace(/\.?0+$/, '')} M$` : `${Math.round(v)} k$`);

/** objectif : texte, progression et état (tenu, en route, compromis) */
export function objView(c: Career, o: PilotObjective): { key: string; nowKey: string; params: Record<string, string | number>; ok: boolean; value: number } {
  const st = objectiveStatus(c, o);
  // avant la première course, tout le monde est à égalité : pas de « P1 aujourd'hui »
  const fresh = (c.pilot?.season.starts ?? 0) === 0;
  return { key: `obj.${o.kind}`, nowKey: fresh && o.kind === 'champPos' ? 'obj.notYet' : `obj.${o.kind}.now`, params: { n: o.target, v: st.value }, ok: st.ok && !fresh, value: st.value };
}

export const RISK_COLOR = ['var(--green)', 'var(--accent)', '#ff9b6a', 'var(--red)'];

/** préfixe des libellés de choix par type de moment */
const MOMENT_PREFIX: Record<string, string> = {
  start: 'start', attack: 'attack', defend: 'defend', teamOrder: 'team', askMate: 'mate', pitCall: 'pit', scPit: 'sc',
  rain: 'rain', dry: 'dry', tyres: 'tyres', mistake: 'mistake', qualiTraffic: 'traffic', qualiFinal: 'quali', claim: 'claim'
};
/** libellé court d'un choix (journal des moments) */
export function choiceKey(kind: string, choice: string): string {
  if (choice.startsWith('tyre:')) return `mo.c.pit.${choice.slice(5)}`;
  return `mo.c.${MOMENT_PREFIX[kind] ?? kind}.${choice}`;
}
