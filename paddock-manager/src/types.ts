// Types partagés de Paddock Manager

export type Difficulty = 'exploration' | 'facile' | 'moyen' | 'difficile' | 'realite';
export type GameMode = 'director' | 'manager' | 'pilot';
export type Lang = 'fr' | 'en';
export type Background = 'pilote' | 'commissaire' | 'juriste' | 'ingenieur';
export type Temperament = 'agressif' | 'regulier' | 'rale' | 'calme';
export type Tier = 'pillar' | 'established' | 'fragile';
export type Region = 'europe' | 'asie' | 'moyen-orient' | 'ameriques' | 'oceanie' | 'afrique';
/** championnats : F1 et ses deux échelons de formation (F3000/GP2/F2, F3 Euro/GP3/F3 selon l'époque) */
export type SeriesId = 'f1' | 'f2' | 'f3';
export type FeederId = 'f2' | 'f3';

// ---------- Données figées (script Jolpica) ----------

export interface DataCircuit {
  id: string;
  name: string;
  locality: string;
  country: string;
  lat: number;
  lng: number;
  firstYear?: number; // première année vue dans 2000-2026 (absent = circuit plus ancien)
  lastYear?: number;
}

export interface DataTeam { id: string; name: string; nationality: string }
export interface DataDriver {
  id: string; code: string; first: string; last: string;
  nationality: string; dob: string; number?: string;
}
export interface DataResult {
  driverId: string; teamId: string; grid: number; position: number | null;
  status: string; laps: number; points: number;
}
export interface DataRace {
  round: number; name: string; circuitId: string; date: string;
  sprint: boolean; laps: number | null; results?: DataResult[];
}
export interface DataSeason {
  year: number;
  races: DataRace[];
  teams: DataTeam[];
  drivers: DataDriver[];
  /** line-up par manche : round -> [{driverId, teamId}] (dernière connue pour les manches futures) */
  entries: Record<string, { driverId: string; teamId: string }[]>;
  /** note de performance voiture (0-100) par écurie, une valeur par manche */
  perf: Record<string, number[]>;
  /** note pilote (55-98) */
  skill: Record<string, number>;
  /** classement constructeurs final (ou actuel) : teamId -> rang */
  constructorRank: Record<string, number>;
}
export interface DataIndex { years: number[]; generatedAt: string; lastRealSeason: number }

// ---------- Monde du jeu ----------

export interface Circuit extends DataCircuit {
  region: Region;
  type: 'permanent' | 'urbain';
  prestige: 1 | 2 | 3;
  safety: number;     // 0-100, homologation
  spectacle: number;  // 0-1, facilité de dépassement
  rain: number;       // probabilité de pluie
  baseLap: number;    // temps au tour de référence (s)
  excluded?: boolean;
}

export interface Team {
  id: string;
  name: string;
  color: string;
  nationality: string;
  tier: Tier;
  principal: string;
  finances: number;   // 0-100
  tech: number;       // 0-100 qualité équipe technique
  rating: number;     // note voiture actuelle (années fictives)
  active: boolean;
  generated?: boolean;
  /** écurie de F2 / F3 (absent = F1) */
  series?: FeederId;
  /** renommée (0-100) : attire les meilleurs pilotes et les directeurs les plus cotés */
  prestige?: number;
}

export interface Driver {
  id: string;
  code: string;
  first: string;
  last: string;
  nationality: string;
  birthYear: number;
  skill: number;       // 0-100
  potential: number;   // 0-100 (caché)
  temperament: Temperament;
  popularity: number;  // 0-100
  category: 'F1' | 'F2' | 'F3' | 'reserve' | 'retired';
  teamId?: string;
  academy?: string;    // écurie de rattachement
  superLicence: number; // points de super licence accumulés
  licence: { pts: number; year: number; round: number }[]; // points sur le permis (2014+)
  bannedNext?: boolean;
  generated?: boolean;
  /** saisons passées dans la catégorie actuelle (F2 / F3) */
  catSeasons?: number;
  /** classement final de la saison F2 / F3 qui vient de se terminer */
  feederRank?: number;
}

export interface RaceEvent {
  round: number;
  name: string;
  circuitId: string;
  date: string;
  laps: number;
  sprint: boolean;
  status: 'upcoming' | 'done';
  result?: SessionResultRow[];
  sprintResult?: SessionResultRow[];
  winnerId?: string;
}

export interface RuleSet {
  timePenalties: boolean;   // +5 s / +10 s (2014/2015+)
  tenSeconds: boolean;
  vsc: boolean;
  licencePoints: boolean;
  sprint: boolean;
  refuelling: boolean;
  points: number[];
  sprintPoints: number[];
  fastestLapPoint: boolean;
  drs: boolean;
  // réglementation fictive personnalisée
  custom?: RegulationSettings;
}

export interface RegulationSettings {
  engine: 'V6' | 'V8' | 'V10' | 'V12';
  intake: 'atmo' | 'turbo' | 'biturbo';
  fuel: 'essence' | 'durable' | 'bio';
  electricShare: number; // 0-60 (%)
  ers: 'mguk' | 'mguk_mguh' | 'none';
  aero: 'effet_sol' | 'ailerons' | 'mixte';
  activeAero: 'none' | 'drs' | 'active';
  downforce: number;     // 0-100
  minWeight: number;     // kg
  rims: 13 | 18;
  blankets: boolean;
  refuelling: boolean;
  sprints: number;
  budgetCap: -5 | 0 | 5;
  pointsTop: 10 | 12;
  trackLimitsStrict: boolean;
}

export interface RegulationProposal {
  kind: 'new' | 'improve' | 'none';
  settings: RegulationSettings;
  effectiveYear: number;
  votes?: Record<string, 'pour' | 'contre' | 'indecis'>;
  adopted?: boolean;
  submittedYear: number;
}

export interface Reputation {
  fia: number; fans: number; teams: number; drivers: number;
  byTeam: Record<string, number>;
  byDriver: Record<string, number>;
  history: { year: number; round: number; fia: number; fans: number; teams: number; drivers: number }[];
  causes: { year: number; round: number; gauge: Gauge; delta: number; key: string; params?: Record<string, string | number> }[];
}
export type Gauge = 'fia' | 'fans' | 'teams' | 'drivers';

export interface Character {
  first: string; last: string; nationality: string; age: number;
  avatar: number; background: Background; style: number; // 0 laxiste - 100 strict
}

export interface MailChoice { id: string; labelKey: string }
export interface Mail {
  id: string;
  year: number; round: number;
  from: string;      // nom affiché
  fromRole: string;  // clé i18n du rôle
  teamId?: string;
  kind: 'fia' | 'team' | 'driver' | 'media' | 'promoter' | 'internal';
  subjectKey: string; bodyKey: string;
  params: Record<string, string | number>;
  choices?: MailChoice[];
  chosen?: string;
  action?: { type: string; data?: Record<string, unknown> };
  read: boolean;
  expiresRound?: number;
}

export type Penalty =
  | 'none' | 'warning' | 'position' | 'p5' | 'p10' | 'dt' | 'sg' | 'bw' | 'grid3' | 'grid5' | 'dsq';

export type IncidentType =
  | 'collision' | 'forcing' | 'track_limits' | 'unsafe_release' | 'pit_speeding'
  | 'crash' | 'impeding' | 'technical' | 'quota' | 'jump_start';

export interface Evidence {
  speedA: number; speedB: number;
  brakingA: number;       // m (positif = plus tard que la référence)
  overlap: number;        // %
  spaceLeft: number;      // largeurs de voiture
  pitSpeed?: number;
  reaction?: number;      // départ volé : temps de réaction (s, négatif = avant l'extinction des feux)
  moved?: number;         // départ volé : déplacement avant l'extinction (cm)
  detail?: string;
  driverStatementA?: string;
  driverStatementB?: string;
}

export interface Incident {
  id: string;
  session: SessionKind;
  type: IncidentType;
  t: number;            // temps de séance (s)
  lap: number;
  corner: number;
  a: string;            // pilote A
  b?: string;           // pilote B
  victim?: string;      // voiture qui a subi les conséquences (accrochage)
  severity: 1 | 2 | 3 | 4;
  truth: { responsible: 'a' | 'b' | 'none'; ideal: Penalty };
  evidence: Evidence;
  viewed: { replay: boolean; telemetry: boolean; statements: boolean };
  status: 'pending' | 'decided' | 'expired' | 'deferred' | 'auto' | 'cleared';
  decision?: { responsible: 'a' | 'b' | 'none'; penalty: Penalty; at: number };
  deadline?: number;    // temps de séance limite (difficulté >= moyen)
  neutralisation?: 0 | 1 | 2 | 3 | 4; // niveau nécessaire (crash)
  hintShown?: boolean;
  pos?: number;         // fraction de tour où l'incident a eu lieu (replay 3D)
  recovery?: { start: number; until: number }; // accident : commissaires en intervention
  /** mode Manager : les commissaires (IA) décident à cet instant de séance */
  decideAt?: number;
  /** mode Manager : plaidoirie d'une écurie auprès des commissaires */
  plea?: { teamId: string; arg: string; valid: boolean; side: 'defend' | 'accuse' };
}

export type SessionKind = 'fp1' | 'fp2' | 'fp3' | 'quali' | 'sq' | 'sprint' | 'race';

export interface SessionResultRow {
  driverId: string; teamId: string; pos: number; laps: number;
  time: number;         // temps total ou meilleur tour
  penalty: number;      // secondes ajoutées
  status: 'ok' | 'dnf' | 'dsq';
  points: number;
  bestLap: number;
  grid?: number;
}

export interface DecisionLog {
  year: number; round: number; session: SessionKind;
  type: IncidentType; severity: number;
  penalty: Penalty; ideal: Penalty; responsibleOk: boolean;
  incidentId: string; teamId: string; driverId: string;
  evidence: string[]; // preuves consultées
}

export interface Complaint {
  id: string; year: number; round: number;
  teamId: string;            // écurie plaignante
  incident: Incident;        // copie
  kind: 'contest' | 'protest'; // contester une sanction / réclamer contre un adversaire
  status: 'open' | 'maintained' | 'revised' | 'rejected' | 'appeal';
  appealId?: string;
}

export interface Appeal {
  id: string; year: number; round: number;
  complaintId: string; teamId: string;
  teamArguments: string[];  // clés i18n
  playerArguments?: string[];
  verdict?: 'won' | 'lost';
  status: 'scheduled' | 'done';
}

export interface Offer {
  id: string; circuitId: string; forYear: number;
  fee: number; years: number; works: number; // années de travaux nécessaires (0 = prêt)
  status: 'open' | 'accepted' | 'refused' | 'expired';
  /** condition de date du promoteur (bonus si respectée) */
  slot?: { zone: 'start' | 'end'; within: number; bonus: number };
}

export interface Contract { circuitId: string; fee: number; from: number; until: number; slot?: { zone: 'start' | 'end'; within: number; bonus: number } }

// ---------- Mode Manager ----------

export type CarPart = 'frontWing' | 'rearWing' | 'floor' | 'sidepods' | 'suspension' | 'chassis';
/** F2 / F3 (voitures identiques pour tous) : l'atelier travaille sur la mise au point, le simulateur et les pilotes */
export type WorkshopProgram = 'engineering' | 'simulator' | 'coaching';

export interface DevProject {
  id: string;
  part: CarPart | WorkshopProgram;
  intensity: 1 | 2 | 3;      // léger / normal / intensif
  cost: number;              // M$
  year: number;
  startRound: number;
  doneRound: number;         // manche à laquelle la pièce arrive
  expected: number;          // gain attendu (points de note)
  result?: number;           // gain réel
  status: 'running' | 'done';
}

export interface SetupState {
  round: number;
  values: number[];                    // 5 réglages, 0..1
  zones: { c: number; w: number }[];   // zone idéale estimée (centre, demi-largeur)
  laps: number;                        // tours de mise au point
  locked: boolean;                     // parc fermé après le début des qualifs
  /** mode Pilote : semaine passée au simulateur (le travail de réglage commence avec une avance) */
  prep?: boolean;
}

export interface ManagerState {
  teamId: string;
  funds: number;             // trésorerie (M$)
  budget: number;            // budget de la saison (M$)
  costCap: number | null;    // plafond budgétaire (M$), 2021+
  spent: number;             // dépenses de la saison
  parts: Record<CarPart, number>; // gains de développement par pièce (points de note)
  projects: DevProject[];
  target: number;            // place au championnat constructeurs demandée par le conseil
  setup: Record<string, SetupState>;            // par pilote
  tyreLaps: Record<string, number>;             // tours d'essai par gomme (week-end)
  stewards: { year: number; round: number; incidentId: string; kind: 'plea' | 'appeal'; ok: boolean; won?: boolean; type: IncidentType; driverId: string; penalty: Penalty; final?: Penalty }[];
  history: { year: number; pos: number; target: number; points: number; prize: number }[];
  ceo: string;
  /** décisions des commissaires du week-end qui concernent l'écurie (révision possible) */
  review?: { roundIdx: number; incidents: Incident[] };
  // ---- carrière du manager (toutes séries)
  /** série de l'écurie dirigée (défaut : F1) */
  series?: SeriesId;
  /** sans poste (limogé ou contrat terminé) : on cherche une écurie */
  unemployed?: boolean;
  /** cote du manager dans le paddock (0-100) */
  cote?: number;
  /** économies personnelles (k$) */
  wallet?: number;
  contract?: ManagerContract;
  offers?: JobOffer[];
  applications?: JobApplication[];
  headhunter?: HeadhunterMission[];
  /** parcours : postes occupés */
  posts?: { teamId: string; name: string; series: SeriesId; from: number; to?: number; end?: 'left' | 'fired' | 'expired' | 'current'; best?: number }[];
  /** offre signée pour la saison prochaine (ou pour la manche suivante si 'now') */
  pendingMove?: { offerId: string; teamId: string; start: 'now' | 'next' };
  /** atelier F2 / F3 : simulateur et préparation des pilotes (niveaux 0-3) */
  workshop?: { sim: number; coach: number };
  /** le conseil a déjà donné sa réponse sur le contrat qui se termine */
  renewalAsked?: number;
}

// ---------- F2 / F3 ----------

export interface FeederRound {
  grid?: string[];               // grille de la course principale (ordre des qualifs)
  pole?: string;                 // poleman (2 points)
  sprint?: SessionResultRow[];
  feature?: SessionResultRow[];
}

export interface FeederSeries {
  id: FeederId;
  /** index des manches F1 qui accueillent la série cette saison */
  rounds: number[];
  /** résultats par index de manche F1 */
  results: Record<string, FeederRound>;
  standings: { drivers: Record<string, number>; teams: Record<string, number> };
  champions: { year: number; driver: string; team: string }[];
}

export interface FeederState {
  f2: FeederSeries;
  f3: FeederSeries;
  /** écurie F2 / F3 -> pilotes (2 en F2, 3 en F3) */
  lineup: Record<string, string[]>;
  /** courses support retenues pour une saison à venir (circuits), choisies pendant la trêve */
  plan?: { year: number; f2: string[]; f3: string[] };
  /** programme de la saison en cours validé par le directeur (année) */
  validated?: number;
  /** mode Directeur : séances support confiées à l'adjoint */
  delegate: { f2: boolean; f3: boolean };
}

// ---------- Mode Manager : marché des postes ----------

export interface ContractBonus { win: number; title: number; target: number } // k$

export interface ManagerContract {
  teamId: string;
  from: number; until: number;   // saisons
  salary: number;                // k$ par saison
  bonus: ContractBonus;
}

export interface JobOpening {
  id: string;
  teamId: string;
  year: number; round: number;
  start: 'now' | 'next';         // prise de poste immédiate (directeur limogé) ou la saison prochaine
  reason: 'sacked' | 'leaving' | 'retired' | 'mine';
  status: 'open' | 'filled';
  filledBy?: string;
}

export interface JobOffer {
  id: string;
  teamId: string;
  source: 'approach' | 'application' | 'headhunter' | 'renewal';
  start: 'now' | 'next';
  years: number;
  salary: number;                // k$ par saison
  bonus: ContractBonus;
  signing: number;               // prime de signature (k$)
  status: 'open' | 'accepted' | 'refused' | 'withdrawn' | 'expired';
  year: number; round: number;
  expires: number;               // index de manche limite (la fin de saison au plus tard)
  /** caché : coût annuel maximal accepté par l'écurie (salaire + primes probables), patience, envie */
  max: number;
  patience: number;
  keen: number;
  /** estimation du plafond donnée par le chasseur de têtes */
  hint?: number;
  log: { who: 'me' | 'team'; key: string; params?: Record<string, string | number> }[];
}

export interface JobApplication {
  id: string;
  teamId: string;
  year: number; round: number;
  ask: { salary: number; years: number; title: number };
  answerRound: number;
  status: 'pending' | 'offer' | 'rejected';
  reason?: string;
  spontaneous?: boolean;
}

export interface HeadhunterMission {
  id: string;
  teamId?: string;               // écurie visée (sinon : la meilleure opportunité de la série)
  series?: SeriesId;
  fee: number;                   // k$, payé d'avance
  year: number; round: number;
  answerRound: number;
  status: 'running' | 'done';
  result?: string;               // clé i18n du compte rendu
  params?: Record<string, string | number>;
}

// ---------- Mode Pilote ----------

/** qualités du pilote (0-100) */
export type PilotAttr = 'pace' | 'racecraft' | 'consistency' | 'wet' | 'tyres' | 'feedback';
/** profil choisi à la création (points forts de départ) */
export type PilotProfile = 'talent' | 'fighter' | 'tactician' | 'technician' | 'rainmaster';
/** programme de la semaine entre deux Grands Prix */
export type PilotActivity = 'sim' | 'fitness' | 'media' | 'factory' | 'rest';
/** statut dans l'écurie (clause du contrat) */
export type TeamRole = 'n1' | 'equal' | 'n2';

export interface PilotObjective {
  kind: 'champPos' | 'beatMate' | 'points' | 'podiums' | 'wins' | 'poles';
  target: number;            // place maximale, points ou nombre visé
  bonus: number;             // prime (k$) si l'objectif est tenu
  done?: boolean;            // évalué en fin de saison
}

export interface PilotBonus { win: number; podium: number; title: number } // k$

export interface PilotContract {
  teamId: string;
  from: number; until: number;   // saisons
  salary: number;                // k$ par saison
  bonus: PilotBonus;
  role: TeamRole;
  objectives: PilotObjective[];
}

export interface SeatOffer {
  id: string;
  teamId: string;
  source: 'approach' | 'application' | 'agent' | 'renewal';
  start: 'now' | 'next';
  years: number;
  salary: number;
  bonus: PilotBonus;
  role: TeamRole;
  objectives: PilotObjective[];
  signing: number;               // prime de signature (k$)
  state: 'open' | 'accepted' | 'refused' | 'withdrawn' | 'expired';
  year: number; round: number;
  expires: number;               // index de manche limite
  /** caché : coût annuel maximal accepté, patience, envie de l'écurie */
  max: number;
  patience: number;
  keen: number;
  /** estimation du plafond donnée par l'agent */
  hint?: number;
  log: { who: 'me' | 'team'; key: string; params?: Record<string, string | number> }[];
}

export interface SeatApplication {
  id: string;
  teamId: string;
  year: number; round: number;
  ask: { salary: number; years: number; role: TeamRole };
  answerRound: number;
  status: 'pending' | 'offer' | 'rejected';
  reason?: string;
}

export interface AgentMission {
  id: string;
  teamId?: string;               // écurie visée (sinon : le meilleur volant accessible de la série)
  series?: SeriesId;
  fee: number;                   // k$
  year: number; round: number;
  answerRound: number;
  status: 'running' | 'done';
  result?: string;
  params?: Record<string, string | number>;
}

/** votes internes de l'écurie : le joueur, son coéquipier, le team principal et l'usine */
export type VoteTopic = 'policy' | 'concept' | 'reliability' | 'nextYear' | 'upgrade' | 'regVote' | 'budget';
export type Voter = 'me' | 'mate' | 'tp' | 'factory';

export interface TeamVote {
  id: string;
  topic: VoteTopic;
  year: number; round: number;
  deadline: number;              // tranché après la manche de cet index au plus tard
  options: string[];
  stances: Record<Voter, string>; // option soutenue ('' : le joueur n'a pas encore voté)
  reasons: Partial<Record<Voter, string>>;
  lobbied: Voter[];
  status: 'open' | 'done';
  result?: string;
  params?: Record<string, string | number>;
}

/** consultation des pilotes (GPDA) sur un projet de la FIA */
export interface GpdaVote {
  id: string;
  year: number; round: number;
  deadline: number;
  topic: 'regulation' | 'trackLimits' | 'sprints' | 'safety' | 'calendar';
  params: Record<string, string | number>;
  votes: Record<string, 'pour' | 'contre'>;   // pilotes IA
  mine?: 'pour' | 'contre' | 'abst';
  status: 'open' | 'done';
  result?: 'pour' | 'contre';
}

export interface PilotSeasonStats {
  starts: number; wins: number; podiums: number; poles: number; dnf: number; points: number;
  best: number;                  // meilleure arrivée (0 = aucune)
  mateAhead: number;             // courses où le joueur a devancé son coéquipier
  mateBehind: number;
  gained: number;                // places gagnées en course (cumul)
}

export interface PilotState {
  driverId: string;              // le pilote du joueur dans c.drivers
  teamId: string;                // écurie (vide si sans volant)
  series: SeriesId;
  free?: boolean;                // sans volant
  profile: PilotProfile;
  number: number;
  attrs: Record<PilotAttr, number>;
  potential: number;             // plafond des qualités
  xp: number;                    // expérience à répartir
  xpTotal: number;
  form: number;                  // confiance (0-100)
  cote: number;                  // valeur sur le marché des volants
  wallet: number;                // k$
  contract?: PilotContract;
  offers: SeatOffer[];
  applications: SeatApplication[];
  agent: AgentMission[];
  pendingMove?: { offerId: string; teamId: string; start: 'now' | 'next' };
  /** saisons réelles : pilote dont le joueur occupe le baquet */
  replaces?: string;
  /** relations : coéquipier et usine (le team principal = jauge « Écurie ») */
  rel: { mate: number; factory: number };
  activity: PilotActivity;
  activityDone?: number;         // manche où l'activité a été faite
  setup: Record<string, SetupState>;
  tyreLaps: Record<string, number>;
  /** développement de la voiture (points de note) : saison en cours, saison suivante (même écurie) */
  dev: { now: number; next: number; focus: 'now' | 'split' | 'next'; lastUpgrade: number; carry?: { teamId: string; year: number; v: number } };
  concept: 'downforce' | 'balanced' | 'speed';
  reliability: 'reliable' | 'normal' | 'push';
  policy: 'equal' | 'leader' | 'me' | 'mate';
  testing?: 'tests' | 'sim';
  /** évolution disponible en un seul exemplaire : qui l'a (pilote) jusqu'à quelle manche */
  upgradeFor?: { driverId: string; until: number; v: number };
  votes: TeamVote[];
  gpda: GpdaVote[];
  posts: { teamId: string; name: string; series: SeriesId; from: number; to?: number; end?: 'left' | 'dropped' | 'expired' | 'current'; best?: number }[];
  history: { year: number; series: SeriesId; teamId: string; pos: number; points: number; wins: number; podiums: number; poles: number; objectives: number; total: number }[];
  season: PilotSeasonStats;
  moments: { year: number; round: number; kind: string; choice: string; outcome: string; params?: Record<string, string | number> }[];
  lowRaces: number;
  retired?: boolean;
  /** l'écurie a donné sa réponse sur le contrat qui se termine (année) */
  renewalAsked?: number;
}

/** FIA pilotée par l'IA (modes Manager et Pilote) : projets de règlement, calendrier */
export interface FiaAiState {
  proposal?: RegulationProposal & { voteRound: number; teamVote?: 'pour' | 'contre' };
  news: { year: number; key: string; params: Record<string, string | number> }[];
  calendarDone?: number[];       // manches où la FIA a déjà étudié les offres
}

export interface Career {
  id: string;
  version: number;
  /** directeur de course (défaut), manager d'écurie ou pilote */
  mode?: GameMode;
  manager?: ManagerState;
  pilot?: PilotState;
  fiaAi?: FiaAiState;
  name: string;
  createdAt: string;
  updatedAt: string;
  difficulty: Difficulty;
  character: Character;
  startYear: number;
  year: number;
  round: number;           // index de la prochaine manche (0-based)
  real: boolean;           // saison réelle ?
  lastRealSeason: number;
  rng: number;
  reputation: Reputation;
  teams: Record<string, Team>;
  drivers: Record<string, Driver>;
  lineup: Record<string, string[]>;     // teamId -> [driverId, driverId]
  calendar: RaceEvent[];
  rules: RuleSet;
  standings: { drivers: Record<string, number>; teams: Record<string, number> };
  contracts: Contract[];
  nextCalendar: string[];  // circuits retenus pour N+1 (années fictives)
  offers: Offer[];
  revenueTarget: number;
  calendarPlanned?: number; // année dont l'ordre du calendrier a été validé pendant la trêve
  calendarBonus?: number;   // bonus de date obtenus pour la saison en cours
  regulation: { pending?: RegulationProposal; history: RegulationProposal[]; nextBigReset: number };
  mails: Mail[];
  complaints: Complaint[];
  appeals: Appeal[];
  deferred: Incident[];     // convocations à trancher après la course
  log: DecisionLog[];
  warnings: number;
  lowRaces: number;
  fired: boolean;
  champions: { year: number; driver: string; team: string }[];
  stats: { decisions: number; contested: number; appealsLost: number; appealsWon: number; seasons: number };
  pendingGrid: Record<string, number>; // pénalités de grille pour la course du week-end
  weekend?: {
    round: number; done: SessionKind[]; grid?: string[]; sprintGrid?: string[]; qualiTimes?: Record<string, number>;
    /** courses support du week-end (F2 / F3) */
    feeder?: Partial<Record<FeederId, { done: SessionKind[]; grid?: string[]; sprintGrid?: string[]; pole?: string }>>;
  };
  /** F2 et F3 : écuries, pilotes, manches, classements */
  feeder?: FeederState;
  /** mode Manager : postes de directeur d'écurie à pourvoir (toutes séries) */
  jobs?: JobOpening[];
  /** saisons réelles : performances par manche et line-ups par manche (copiés des données) */
  realData?: { perf: Record<string, number[]>; entries: Record<string, { driverId: string; teamId: string }[]> };
  juniorsInit?: boolean;
  withdrawal?: { teamId: string; announcedRound: number };
}
