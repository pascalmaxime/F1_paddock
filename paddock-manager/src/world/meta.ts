// Métadonnées de jeu ajoutées aux données Jolpica (couleurs, niveaux de stabilité,
// caractéristiques des circuits, personnalités). Tout est modifiable ici.
import type { Region, Tier } from '../types';
import { hashStr } from '../lib/rng';

export const LAST_REAL_SEASON = 2026;

export const TEAM_COLORS: Record<string, string> = {
  ferrari: '#E8002D', mercedes: '#27F4D2', red_bull: '#3671C6', mclaren: '#FF8000',
  williams: '#64C4FF', aston_martin: '#229971', alpine: '#0093CC', renault: '#FFD800',
  haas: '#B6BABD', sauber: '#52E252', alfa: '#A42134', audi: '#BB0A30', cadillac: '#C9A227',
  rb: '#6692FF', alphatauri: '#5E8FAA', toro_rosso: '#469BFF', racing_point: '#F596C8',
  force_india: '#FF5F0F', lotus_f1: '#B5A100', lotus_racing: '#00573F', team_lotus: '#00573F',
  caterham: '#00573F', marussia: '#6E0000', manor: '#ED1C24', virgin: '#C70000', hrt: '#A6904F',
  brawn: '#D8FF00', toyota: '#CC0000', honda: '#F5F5F5', bar: '#C8C8C8', jaguar: '#0E5E3A',
  jordan: '#F2D600', minardi: '#2D2D2D', arrows: '#FF8A00', prost: '#0033A0', benetton: '#00A0DE',
  super_aguri: '#E10600', spyker: '#FF6A00', mf1: '#D50000', bmw_sauber: '#6CD3FF', stewart: '#FFFFFF'
};

export function teamColor(id: string): string {
  if (TEAM_COLORS[id]) return TEAM_COLORS[id];
  const h = hashStr(id) % 360;
  return `hsl(${h} 70% 55%)`;
}

export const TEAM_TIER: Record<string, Tier> = {
  ferrari: 'pillar', mercedes: 'pillar', red_bull: 'pillar', mclaren: 'pillar',
  aston_martin: 'established', williams: 'established'
};
export const tierOf = (id: string): Tier => TEAM_TIER[id] ?? 'fragile';

/** Directeurs d'écurie connus (2026). À compléter pour 2000-2025 dans principals.ts */
export const PRINCIPALS_2026: Record<string, string> = {
  mclaren: 'Andrea Stella', mercedes: 'Toto Wolff', red_bull: 'Laurent Mekies', ferrari: 'Fred Vasseur',
  williams: 'James Vowles', rb: 'Alan Permane', aston_martin: 'Adrian Newey', haas: 'Ayao Komatsu',
  audi: 'Mattia Binotto', alpine: 'Flavio Briatore', cadillac: 'Marcin Budkowski'
};

export function fiaPresident(year: number): string {
  if (year <= 2009) return 'Max Mosley';
  if (year <= 2021) return 'Jean Todt';
  if (year <= 2029) return 'Mohammed Ben Sulayem';
  return 'Président de la FIA';
}

export const COUNTRY_REGION: Record<string, Region> = {
  Australia: 'oceanie', Bahrain: 'moyen-orient', China: 'asie', Azerbaijan: 'asie', Spain: 'europe',
  Monaco: 'europe', Canada: 'ameriques', Austria: 'europe', UK: 'europe', 'United Kingdom': 'europe',
  Hungary: 'europe', Belgium: 'europe', Netherlands: 'europe', Italy: 'europe', Singapore: 'asie',
  Japan: 'asie', USA: 'ameriques', 'United States': 'ameriques', Mexico: 'ameriques', Brazil: 'ameriques',
  UAE: 'moyen-orient', 'Saudi Arabia': 'moyen-orient', Qatar: 'moyen-orient', Malaysia: 'asie',
  Turkey: 'europe', Russia: 'europe', France: 'europe', Germany: 'europe', Portugal: 'europe',
  Korea: 'asie', India: 'asie', Argentina: 'ameriques', 'South Africa': 'afrique', Morocco: 'afrique',
  Sweden: 'europe', Switzerland: 'europe', Vietnam: 'asie'
};

const URBAN = new Set(['monaco', 'marina_bay', 'baku', 'jeddah', 'valencia', 'vegas', 'adelaide', 'phoenix', 'detroit', 'long_beach', 'madring', 'miami']);
const PRESTIGE3 = new Set(['monaco', 'monza', 'silverstone', 'spa', 'suzuka', 'interlagos']);
const PRESTIGE2 = new Set(['albert_park', 'villeneuve', 'hungaroring', 'zandvoort', 'red_bull_ring', 'catalunya', 'imola', 'americas', 'rodriguez', 'marina_bay', 'nurburgring', 'hockenheimring', 'magny_cours', 'ricard', 'sepang', 'istanbul', 'yas_marina', 'bahrain', 'shanghai', 'portimao', 'mugello', 'indianapolis']);
const RAIN: Record<string, number> = {
  spa: 0.35, interlagos: 0.3, silverstone: 0.25, suzuka: 0.22, sepang: 0.3, marina_bay: 0.15,
  hungaroring: 0.15, nurburgring: 0.3, hockenheimring: 0.2, villeneuve: 0.18, shanghai: 0.18,
  istanbul: 0.12, monaco: 0.12, zandvoort: 0.2, red_bull_ring: 0.18, imola: 0.2, magny_cours: 0.15,
  bahrain: 0.01, yas_marina: 0.01, jeddah: 0.01, losail: 0.01, vegas: 0.02, rodriguez: 0.08
};
const SPECTACLE: Record<string, number> = {
  monaco: 0.05, hungaroring: 0.25, marina_bay: 0.25, zandvoort: 0.25, imola: 0.3, catalunya: 0.35,
  bahrain: 0.75, shanghai: 0.65, istanbul: 0.7, interlagos: 0.7, spa: 0.75, monza: 0.7, baku: 0.75,
  jeddah: 0.6, americas: 0.6, sepang: 0.65, red_bull_ring: 0.65, vegas: 0.7, losail: 0.5, miami: 0.5
};
/** Tracés historiques qui ne pourraient plus être homologués */
export const EXCLUDED_CIRCUITS = new Set(['pescara', 'reims', 'avus', 'monsanto', 'boavista', 'ain-diab', 'essarts', 'bremgarten', 'sebring', 'riverside', 'zeltweg', 'aintree', 'port_imperial', 'lemans', 'george', 'tanforan', 'charade', 'dijon']);

export function circuitMeta(id: string, country: string, firstYear?: number) {
  const h = hashStr(id);
  const region: Region = COUNTRY_REGION[country] ?? 'europe';
  const prestige: 1 | 2 | 3 = PRESTIGE3.has(id) ? 3 : PRESTIGE2.has(id) ? 2 : 1;
  const modern = firstYear !== undefined;
  return {
    region,
    type: URBAN.has(id) ? ('urbain' as const) : ('permanent' as const),
    prestige,
    safety: modern ? 70 + (h % 30) : 30 + (h % 25),
    spectacle: SPECTACLE[id] ?? 0.35 + ((h >>> 3) % 30) / 100,
    rain: RAIN[id] ?? 0.08,
    baseLap: REAL_LAP[id] ?? 78 + ((h >>> 5) % 22),
    excluded: EXCLUDED_CIRCUITS.has(id)
  };
}

/** Temps de référence d'un tour en course (s), proches des vrais chronos */
const REAL_LAP: Record<string, number> = {
  albert_park: 82, bahrain: 96, jeddah: 92, shanghai: 97, suzuka: 94, miami: 92, imola: 80, monaco: 76, villeneuve: 76,
  catalunya: 80, red_bull_ring: 69, silverstone: 91, hungaroring: 81, spa: 108, zandvoort: 75, monza: 84, baku: 106,
  marina_bay: 98, americas: 99, rodriguez: 81, interlagos: 74, vegas: 96, losail: 87, yas_marina: 89, sepang: 99,
  istanbul: 90, hockenheimring: 78, nurburgring: 92, magny_cours: 79, ricard: 97, portimao: 83, mugello: 82,
  indianapolis: 74, valencia: 102, yeongam: 105, buddh: 90, sochi: 99, fuji: 82, a1_ring: 72, kyalami: 80
};

/** Pilotes très populaires (bonus de popularité, la réputation Fans réagit plus fort) */
export const POPULAR = new Set(['hamilton', 'max_verstappen', 'leclerc', 'norris', 'alonso', 'michael_schumacher', 'raikkonen', 'vettel', 'button', 'ricciardo', 'piastri', 'russell', 'sainz', 'perez', 'antonelli', 'kubica', 'webber', 'massa', 'rosberg', 'gasly', 'ocon', 'bearman']);

export const NATIONALITY_NAMES = {
  fr: ['Français', 'Britannique', 'Italien', 'Allemand', 'Espagnol', 'Néerlandais', 'Belge', 'Brésilien', 'Américain', 'Japonais', 'Australien', 'Canadien', 'Mexicain', 'Monégasque', 'Finlandais', 'Suisse', 'Autrichien', 'Danois', 'Chinois', 'Argentin'],
  en: ['French', 'British', 'Italian', 'German', 'Spanish', 'Dutch', 'Belgian', 'Brazilian', 'American', 'Japanese', 'Australian', 'Canadian', 'Mexican', 'Monegasque', 'Finnish', 'Swiss', 'Austrian', 'Danish', 'Chinese', 'Argentine']
};
/** nationalité (stockée en anglais) dans la langue de l'interface ; inconnue → telle quelle */
export function nationalityLabel(n: string | undefined, lang: 'fr' | 'en'): string {
  if (!n) return '';
  const i = NATIONALITY_NAMES.en.indexOf(n);
  return i >= 0 ? NATIONALITY_NAMES[lang][i] ?? n : n;
}


// Noms pour générer des pilotes et écuries fictifs
export const GEN_FIRST = ['Lucas', 'Noah', 'Léo', 'Hugo', 'Matteo', 'Oliver', 'Jack', 'Kai', 'Tom', 'Elias', 'Rafael', 'Diego', 'Yuki', 'Ren', 'Liam', 'Arvid', 'Victor', 'Enzo', 'Sami', 'Adrien', 'Marco', 'Felix', 'Theo', 'Nico', 'Jonas', 'Dino', 'Aiden', 'Mika', 'Pierre', 'Isack'];
export const GEN_LAST = ['Moreau', 'Rossi', 'Becker', 'Lindqvist', 'Hayes', 'Okafor', 'Tanaka', 'Varga', 'Costa', 'Novak', 'Fischer', 'Dumont', 'Sato', 'Ward', 'Ibarra', 'Kowalski', 'Hartmann', 'Laurent', 'Blanco', 'Nyström', 'Petrov', 'Marchetti', 'Delgado', 'Brennan', 'Vidal', 'Kimura', 'Larsen', 'Ferreira', 'Mercier', 'Holm'];
export const GEN_NAT = ['French', 'Italian', 'German', 'British', 'Spanish', 'Dutch', 'Brazilian', 'Japanese', 'American', 'Swedish', 'Polish', 'Danish', 'Mexican', 'Australian', 'Chinese'];
export const GEN_TEAMS = ['Apex Racing', 'Vortex GP', 'Meridian F1', 'Nordic Motorsport', 'Helix Racing', 'Solaris F1 Team', 'Atlas GP', 'Orion Racing', 'Pacifica Motorsport', 'Falcon F1'];
export const GEN_PRINCIPALS = ['Sofia Brandt', 'Marc Delorme', 'Hiro Takeda', 'Elena Ruiz', 'James Whitfield', 'Lars Eriksen', 'Paolo Ferri', 'Claire Dubois'];
