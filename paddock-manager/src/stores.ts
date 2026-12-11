// État global de l'interface
import { writable, get } from 'svelte/store';
import type { Career } from './types';
import { storage, loadSettings, saveSettings, type Settings } from './lib/storage';
import { lang } from './i18n';
import { setVolume } from './lib/sound';
import { deepReactive } from './lib/reactive.svelte';

export type Screen = 'loading' | 'nodata' | 'menu' | 'options' | 'load' | 'new' | 'hub' | 'weekend' | 'session' | 'seasonEnd' | 'planner' | 'fired';
export type HubSection = 'home' | 'mails' | 'calendar' | 'standings' | 'regulation' | 'complaints' | 'career' | 'car' | 'finances' | 'drivers' | 'stewards' | 'market'
  | 'pteam' | 'pprofile' | 'pmarket' | 'pfia';

const careerRaw = writable<Career | null>(null);
/** la carrière est un proxy profond : les composants voient les mutations sans rien faire */
export const career = {
  subscribe: careerRaw.subscribe,
  set: (c: Career | null) => careerRaw.set(c ? deepReactive(c) : null),
  update: careerRaw.update
};
export const screen = writable<Screen>('loading');
export const hubSection = writable<HubSection>('home');
/** mode choisi dans le menu principal pour une nouvelle carrière */
export const newMode = writable<'director' | 'manager' | 'pilot'>('director');
export const toast = writable<{ text: string; tone: 'ok' | 'err' } | null>(null);

const initial = loadSettings();
export const settings = writable<Settings>(initial);
lang.set(initial.lang);
setVolume(initial.volume);
settings.subscribe((s) => {
  saveSettings(s);
  lang.set(s.lang);
  setVolume(s.volume);
});

/** signale une modification de la carrière à l'interface */
export function touch() {
  career.update((c) => c);
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function showToast(text: string, tone: 'ok' | 'err' = 'ok') {
  toast.set({ text, tone });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.set(null), 2600);
}

export async function saveCareer(): Promise<boolean> {
  const c = get(career);
  if (!c) return false;
  try {
    await storage.save(c);
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}
