// Sauvegardes : en local (navigateur) pendant le développement, et via l'API PHP
// du portail une fois déployé (window.PADDOCK.api, injecté par portail/index.php).
import type { Career } from '../types';

export interface SaveMeta {
  id: string;
  name: string;
  updatedAt: string;
  summary: { year: number; round: number; difficulty: string; character: string };
}

interface PaddockEnv {
  api?: string;
  csrf?: string;
  user?: { id: number; name: string };
  portal?: string;
}
declare global {
  interface Window { PADDOCK?: PaddockEnv }
}

const LS_INDEX = 'pm_saves_index';
const LS_PREFIX = 'pm_save_';

function env(): PaddockEnv | undefined {
  return typeof window !== 'undefined' ? window.PADDOCK : undefined;
}

function safeGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSet(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}

function metaOf(c: Career): SaveMeta {
  return {
    id: c.id,
    name: c.name,
    updatedAt: c.updatedAt,
    summary: { year: c.year, round: c.round, difficulty: c.difficulty, character: `${c.character.first} ${c.character.last}` }
  };
}

async function api<T>(action: string, body?: unknown): Promise<T> {
  const e = env()!;
  const res = await fetch(`${e.api}?action=${action}`, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': e.csrf ?? '' },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw new Error(`Sauvegarde serveur : HTTP ${res.status}`);
  return (await res.json()) as T;
}

export const storage = {
  remote(): boolean {
    return Boolean(env()?.api);
  },
  async list(): Promise<SaveMeta[]> {
    if (this.remote()) return (await api<{ saves: SaveMeta[] }>('list')).saves;
    const raw = safeGet(LS_INDEX);
    const list: SaveMeta[] = raw ? JSON.parse(raw) : [];
    return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async load(id: string): Promise<Career | null> {
    if (this.remote()) return (await api<{ career: Career | null }>(`load&id=${encodeURIComponent(id)}`)).career;
    const raw = safeGet(LS_PREFIX + id);
    return raw ? (JSON.parse(raw) as Career) : null;
  },
  async save(c: Career): Promise<void> {
    c.updatedAt = new Date().toISOString();
    if (this.remote()) {
      await api('save', { meta: metaOf(c), career: c });
      return;
    }
    if (!safeSet(LS_PREFIX + c.id, JSON.stringify(c))) throw new Error('Stockage local plein ou indisponible');
    const list = (await this.list()).filter((s) => s.id !== c.id);
    list.unshift(metaOf(c));
    safeSet(LS_INDEX, JSON.stringify(list));
  },
  async remove(id: string): Promise<void> {
    if (this.remote()) {
      await api('delete', { id });
      return;
    }
    try { localStorage.removeItem(LS_PREFIX + id); } catch { /* ignore */ }
    const list = (await this.list()).filter((s) => s.id !== id);
    safeSet(LS_INDEX, JSON.stringify(list));
  }
};

// Réglages (langue, volume…) : toujours en local, propres à l'appareil
export interface Settings {
  lang: 'fr' | 'en';
  volume: number;          // 0-1
  simulatePractice: boolean;
  defaultSpeed: number;
  view3d?: boolean;
}
const DEFAULT_SETTINGS: Settings = { lang: 'fr', volume: 0.5, simulatePractice: true, defaultSpeed: 4, view3d: true };

export function loadSettings(): Settings {
  const raw = safeGet('pm_settings');
  const nav = typeof navigator !== 'undefined' && navigator.language?.startsWith('en') ? 'en' : 'fr';
  return { ...DEFAULT_SETTINGS, lang: nav, ...(raw ? JSON.parse(raw) : {}) };
}
export function saveSettings(s: Settings) {
  safeSet('pm_settings', JSON.stringify(s));
}
