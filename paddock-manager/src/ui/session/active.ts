import { writable } from 'svelte/store';
import type { Session } from '../../engine/session';
import type { SeriesId, SessionKind, SessionResultRow } from '../../types';

/** séance en cours d'affichage (live, ou simulée puis interrompue) */
export const activeSession = writable<{ session: Session; kind: SessionKind; roundIdx: number; resumedFromSim: boolean; series?: SeriesId } | null>(null);

/** derniers résultats affichés dans l'écran du week-end (clé : « série:séance », ou la séance pour la F1) */
export const lastResults = writable<Record<string, SessionResultRow[]>>({});
