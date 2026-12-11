import { derived, writable, get } from 'svelte/store';
import type { Lang } from '../types';
import fr from './fr';
import en from './en';

const dicts: Record<Lang, Record<string, string>> = { fr, en };

export const lang = writable<Lang>('fr');

export function tr(l: Lang, key: string, params: Record<string, string | number | undefined> = {}): string {
  let s = dicts[l][key] ?? dicts.fr[key] ?? key;
  for (const [k, v] of Object.entries(params)) {
    // les paramètres qui sont eux-mêmes des clés de traduction sont traduits
    // nombres décimaux au format de la langue (0,2 en français), sans séparateur de milliers
    const val = typeof v === 'string' && (dicts[l][v] ?? dicts.fr[v]) ? tr(l, v)
      : typeof v === 'number' && !Number.isInteger(v) ? v.toLocaleString(l === 'fr' ? 'fr-FR' : 'en-GB', { maximumFractionDigits: 3, useGrouping: false })
      : String(v ?? '');
    s = s.replaceAll(`{${k}}`, val);
  }
  return s;
}

export const t = derived(lang, (l) => (key: string, params?: Record<string, string | number | undefined>) => tr(l, key, params));

export function tNow(key: string, params?: Record<string, string | number | undefined>) {
  return tr(get(lang), key, params);
}

export const allKeys = () => ({ fr: Object.keys(fr), en: Object.keys(en) });
