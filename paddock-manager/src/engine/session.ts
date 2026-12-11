// Moteur de séance : essais libres, qualifications, sprint, course.
// Pur calcul (pas d'affichage) : l'interface appelle step(dt) et lit l'état.
import type { Circuit, Difficulty, Incident, IncidentType, Penalty, RuleSet, SeriesId, SessionKind, SessionResultRow } from '../types';
import { Rng } from '../lib/rng';
import { clamp } from '../lib/util';
import { buildTrack, cornerAt, type Track } from './track';
import { makeIncident, statements } from './incidents';
import { penaltySeconds, ladder } from '../world/rules';
import { classify } from '../world/career';

export type Flag = 'green' | 'yellow' | 'vsc' | 'sc' | 'red' | 'chequered';
export type Tyre = 'S' | 'M' | 'H' | 'I' | 'W';

export interface CarInput {
  driverId: string; teamId: string; code: string; color: string;
  rating: number; skill: number; aggression: number; popularity: number;
  /** voiture de l'écurie du joueur (mode Manager) : stratégie et sorties pilotées */
  managed?: boolean;
  /** secondes ajoutées au tour (réglages, moral) ; négatif = plus rapide */
  perfOffset?: number;
  /** mode Pilote : qualités du pilote du joueur (0-100) */
  traits?: { racecraft: number; consistency: number; wet: number; tyres: number };
  /** fragilité mécanique (1 = normale) */
  fragile?: number;
}

/** mode Pilote : moments clés où le joueur doit choisir (départ, attaque, défense, stands…) */
export type MomentKind =
  | 'start' | 'attack' | 'defend' | 'teamOrder' | 'askMate' | 'pitCall' | 'scPit' | 'rain' | 'dry'
  | 'tyres' | 'mistake' | 'qualiTraffic' | 'qualiFinal' | 'claim';
export interface MomentChoice { id: string; key: string; risk: 0 | 1 | 2 | 3 }
export interface Moment {
  id: string; kind: MomentKind; t: number; lap: number;
  params: Record<string, string | number>;
  choices: MomentChoice[];
  /** choix retenu en simulation (ou si le joueur laisse filer) */
  def: string;
  other?: string;
  incidentId?: string;
}
export interface MomentLog { kind: MomentKind; choice: string; outcome: string; params: Record<string, string | number>; t: number; lap: number; good?: boolean }

/** Rythme demandé au pilote : économie, équilibré, attaque, attaque maximale */
export type Pace = 0 | 1 | 2 | 3;
/** Mode de l'hybride : recharge, équilibré, déploiement, dépassement */
export type ErsMode = 0 | 1 | 2 | 3;
export const PACE: Record<Pace, { dt: number; wear: number; aggr: number; risk: number }> = {
  0: { dt: 0.55, wear: 0.7, aggr: 0.8, risk: 0.75 },
  1: { dt: 0, wear: 1, aggr: 1, risk: 1 },
  2: { dt: -0.3, wear: 1.3, aggr: 1.1, risk: 1.15 },
  3: { dt: -0.55, wear: 1.75, aggr: 1.25, risk: 1.4 }
};
export const ERS: Record<ErsMode, { dt: number; batt: number; pass: number }> = {
  0: { dt: 0.25, batt: 18, pass: 0 },
  1: { dt: 0, batt: 3, pass: 0 },
  2: { dt: -0.2, batt: -12, pass: 0.002 },
  3: { dt: -0.4, batt: -28, pass: 0.007 }
};

export interface Car extends CarInput {
  dist: number;          // tours parcourus (réel)
  lap: number;           // tours complétés
  lapStartT: number;
  lapTime: number;       // temps prévu du tour en cours
  lastLap: number;
  bestLap: number;
  tyre: Tyre;
  tyreAge: number;
  stops: number;
  plannedStops: number;
  hold: number;          // secondes immobilisé (stand / pénalité)
  holdReason: '' | 'pit' | 'dt' | 'sg';
  inPitLane: boolean;
  penaltyTime: number;
  serve: ('dt' | 'sg')[];
  strikes: number;
  status: 'run' | 'out' | 'fin' | 'dsq';
  finishT: number;
  lastAttempt: number;
  phase: 'out' | 'push' | 'in' | 'garage';   // essais / qualifs
  phaseT: number;
  lapValid: boolean;
  recovered?: boolean;   // voiture accidentée évacuée par les commissaires
  gridPos: number;       // place sur la grille (0 = pole)
  slot: number;          // position de la case sur la grille (fraction de tour, négative)
  formDone?: boolean;    // revenue sur sa case après le tour de formation
  // ---- mode Manager
  pace: Pace;
  ers: ErsMode;
  battery: number;       // 0-100 %
  wear: number;          // usure effective du pneu (tours équivalents)
  plan: { lap: number; tyre: Tyre }[];  // arrêts prévus (stratégie)
  box: Tyre | null;      // ordre de rentrer au stand au prochain passage
  order: 'free' | 'hold' | 'yield';     // consigne d'équipe
  run: { laps: number; done: number; tyre: Tyre } | null; // sortie en essais / qualifs
  waiting: boolean;      // au garage, en attente d'un ordre (voiture pilotée)
  segBest: number[];     // qualifs à élimination : meilleur tour de chaque partie
  outSeg: number;        // partie où la voiture a été éliminée (-1 = encore en lice)
  runLaps: number;       // tours de la sortie en cours (essais : retour pilote)
  // ---- mode Pilote
  stuck: number;         // tentatives bloquées derrière la voiture qui précède
  stuckOnPilot: number;  // tentatives bloquées derrière la voiture du joueur
  noAttackUntil: number; // le joueur a choisi de patienter jusqu'à ce tour
  manageUntil: number;   // gestion des pneus demandée jusqu'à ce tour
  askedStop: number;     // arrêt prévu déjà annoncé par l'ingénieur (index)
  mateHold: number;      // consigne refusée : le coéquipier reste derrière jusqu'à ce tour
}

export type StartPhase = 'grid' | 'formation' | 'lights' | 'racing';

/** plan de course simple : arrêts répartis, pneus selon la longueur des relais */
export function defaultPlan(laps: number, stops: number, rain = 0): { start: Tyre; plan: { lap: number; tyre: Tyre }[] } {
  if (rain > 0.5) return { start: 'I', plan: [] };
  if (stops <= 0) return { start: laps > 22 ? 'M' : 'S', plan: [] };
  const plan: { lap: number; tyre: Tyre }[] = [];
  const firstStint = Math.round(laps / (stops + 1));
  const start: Tyre = firstStint > 24 ? 'M' : 'S';
  let prev: Tyre = start;
  for (let i = 1; i <= stops; i++) {
    const lap = Math.round((laps * i) / (stops + 1));
    const stint = Math.round(laps / (stops + 1));
    let tyre: Tyre = stint > 26 ? 'H' : 'M';
    // deux gommes différentes au moins (règlement depuis 2007)
    if (tyre === prev && i === stops && !plan.some((p) => p.tyre !== start)) tyre = prev === 'M' ? 'H' : prev === 'H' ? 'M' : 'M';
    plan.push({ lap, tyre });
    prev = tyre;
  }
  return { start, plan };
}

const GRID_FRONT_M = 9;   // pole : 9 m derrière la ligne
const GRID_GAP_M = 8;     // 8 m entre deux cases

export interface RadioMsg {
  id: string; t: number; lap: number;
  from: string;            // teamId ou 'rc' (direction de course) ou 'team-staff' ou 'eng:<pilote>' (ingénieur, mode Manager)
  key: string; params: Record<string, string | number>;
  kind: 'complaint' | 'official' | 'reply' | 'info' | 'recommend';
  incidentId?: string; answered?: boolean;
}

export interface FeedItem { t: number; lap: number; key: string; params: Record<string, string | number>; tone?: 'warn' | 'bad' | 'good' }

export interface SessionConfig {
  kind: SessionKind;
  circuit: Circuit;
  rules: RuleSet;
  difficulty: Difficulty;
  cars: CarInput[];
  grid?: string[];          // ordre de départ (course / sprint)
  laps: number;             // course / sprint
  duration: number;         // essais / qualifs (s)
  seed: number;
  rainChance: number;
  style: number;            // style du directeur (décisions automatiques)
  autoDecide: boolean;      // séance simulée
  incidentRate?: number;    // multiplicateur global (réglages)
  /** mode Manager : la direction de course et les commissaires sont gérés par l'IA */
  aiDirector?: boolean;
  /** mode Manager : écurie du joueur */
  managedTeam?: string;
  /** qualifs à élimination (Q1/Q2/Q3) : durée de chaque partie (s) et voitures qualifiées pour la partie suivante */
  knockout?: { durations: number[]; keep: number[] };
  /** mode Manager : relation avec les commissaires (0-100) */
  stewardsRelation?: number;
  /** série : F1 (défaut), F2 ou F3 (rythme, pneus, arrêts, pas d'hybride) */
  series?: SeriesId;
  /** multiplicateur du temps au tour (F2 ≈ 1,08, F3 ≈ 1,15) */
  paceFactor?: number;
  /** séance confiée à l'adjoint : jamais d'interruption, tout est décidé automatiquement */
  noInterrupt?: boolean;
  /** mode Pilote : voiture du joueur (moments clés, qualités) */
  pilotId?: string;
  /** mode Pilote : statut dans l'écurie et consignes de la saison (qui doit céder sa place) */
  pilotRole?: 'n1' | 'equal' | 'n2';
  teamPolicy?: 'equal' | 'leader' | 'me' | 'mate';
  /** mode Pilote : le coéquipier devance le joueur au championnat */
  mateLeads?: boolean;
  /** casses mécaniques (multiplicateur, 0 ou absent = aucune) */
  mechanical?: number;
}

const DIFF_RATE: Record<Difficulty, number> = { exploration: 0.45, facile: 0.6, moyen: 1, difficile: 1.15, realite: 1.3 };
const DEADLINE: Record<Difficulty, number> = { exploration: Infinity, facile: Infinity, moyen: 150, difficile: 100, realite: 70 };
const NEUTRAL_DEADLINE: Record<Difficulty, number> = { exploration: Infinity, facile: Infinity, moyen: 40, difficile: 30, realite: 22 };
export const TYRE: Record<Tyre, { off: number; deg: number; life: number }> = {
  S: { off: -0.55, deg: 0.075, life: 22 }, M: { off: 0, deg: 0.05, life: 32 }, H: { off: 0.45, deg: 0.032, life: 45 },
  I: { off: 0, deg: 0.04, life: 35 }, W: { off: 0, deg: 0.03, life: 40 }
};
const STEP = 0.5;
const MIN_GAP = 0.0028;
const KO_BREAK = 90;        // pause entre deux parties des qualifs (s)
const WAIT = 1e9;           // voiture au garage en attente d'un ordre
/** erreurs des commissaires IA (mode Manager) : plus c'est difficile, plus leurs décisions sont imprévisibles */
const STEWARD_ERR: Record<Difficulty, number> = { exploration: 0.08, facile: 0.12, moyen: 0.18, difficile: 0.22, realite: 0.26 };

export class Session {
  cfg: SessionConfig;
  track: Track;
  rng: Rng;
  t = 0;
  cars: Car[] = [];
  flag: Flag = 'green';
  flagSince = 0;
  scLapsLeft = 0;
  scLeaderLap = 0;
  neutralEnd = 0;
  incidents: Incident[] = [];
  radio: RadioMsg[] = [];
  feed: FeedItem[] = [];
  finished = false;
  leaderFinished = false;
  rain = 0;
  rainStart = Infinity;
  rainEnd = Infinity;
  duration: number;
  /** demande de neutralisation en attente (crash) */
  neutral: { incidentId: string; need: number; since: number; recommended: boolean; resolved: boolean } | null = null;
  /** question posée au joueur : prolonger la séance (drapeau rouge) ou avorter le départ (voiture calée) */
  question: { kind: 'extend'; t: number } | { kind: 'abort'; t: number; driverId: string } | null = null;
  /** procédure de départ (course / sprint) */
  startPhase: StartPhase = 'racing';
  startMode: 'standing' | 'sc' = 'standing';
  /** instant de l'extinction des feux */
  racingSince = 0;
  lights = 0;              // feux rouges allumés (0 à 5)
  private lightsT = 0;
  private lightsHold = 0;
  private stallId: string | null = null;
  formationLaps = 0;
  /** voiture de sécurité : position (fraction de tour) quand elle est en piste */
  scDist: number | null = null;
  overtakes = 0;
  neutralTime = 0;         // secondes sous VSC / safety car / drapeau rouge
  interrupt = false;       // séance simulée : incident grave → le joueur reprend la main
  lastIncidentT = -999;
  newIncidents = 0;        // compteur lu par l'interface (pause auto)
  /** événements qui demandent l'attention du joueur (incident, accident, piste dégagée, drapeau rouge) */
  attention = 0;
  attentionWhat = '';
  repEvents: { gauge: 'fia' | 'fans' | 'teams' | 'drivers'; delta: number; key: string; params?: Record<string, string | number>; team?: string; driver?: string; mgr?: boolean }[] = [];
  private msgId = 0;
  /** qualifs à élimination */
  segment = 0;
  segEnds: number[] = [];
  segClosing = false;       // drapeau à damier de la partie : les tours lancés se terminent
  /** sorties terminées (essais : retour du pilote sur les réglages) */
  runLog: { driverId: string; laps: number; tyre: Tyre; best: number; t: number }[] = [];
  /** direction de course IA : neutralisation programmée */
  private aiDeploy: { at: number; level: number } | null = null;
  private lastPitT: Record<string, number> = {};
  private warned = new Set<string>();
  /** F1 : hybride (ERS) ; F2 / F3 : non */
  readonly hybrid: boolean;
  /** arrêts imposés : F3 aucun, F2 un seul en course principale (deux gommes), F1 libre (null) */
  readonly fixedStops: number | null;
  // ---- mode Pilote
  /** choix en attente (la séance est suspendue tant que le joueur n'a pas répondu) */
  moment: Moment | null = null;
  momentLog: MomentLog[] = [];
  /** variations de relation dues aux choix (coéquipier, usine), appliquées en fin de séance */
  pilotRel = { mate: 0, factory: 0 };
  private momentSeq = 0;
  private lastMomentT = -999;
  private momentAt: Partial<Record<MomentKind, number>> = {};
  private launch: 'safe' | 'normal' | 'attack' | null = null;

  constructor(cfg: SessionConfig) {
    this.cfg = cfg;
    const series = cfg.series ?? 'f1';
    this.hybrid = series === 'f1';
    this.fixedStops = series === 'f3' ? 0 : series === 'f2' ? (cfg.kind === 'race' ? 1 : 0) : null;
    this.track = buildTrack(cfg.circuit.id);
    this.rng = new Rng(cfg.seed);
    this.duration = cfg.duration;
    if (cfg.knockout && this.isTimedKind(cfg.kind)) {
      let t = 0;
      this.segEnds = cfg.knockout.durations.map((d, i) => (t += d + (i ? KO_BREAK : 0)));
      this.duration = this.segEnds[this.segEnds.length - 1];
    }
    if (this.rng.chance(cfg.rainChance)) {
      const total = this.isTimed() ? cfg.duration : cfg.laps * cfg.circuit.baseLap;
      this.rainStart = this.rng.chance(0.4) ? 0 : this.rng.range(0.15, 0.7) * total;
      this.rainEnd = this.rainStart + this.rng.range(0.2, 0.6) * total;
      if (this.rainStart === 0) this.rain = 0.6;
    }
    const order = cfg.grid?.length ? cfg.grid : cfg.cars.map((c) => c.driverId);
    const byId = new Map(cfg.cars.map((c) => [c.driverId, c]));
    const ordered = [...order.map((id) => byId.get(id)).filter(Boolean) as CarInput[], ...cfg.cars.filter((c) => !order.includes(c.driverId))];
    const isRace = !this.isTimed();
    const L = this.track.lengthM;
    this.cars = ordered.map((c, i) => {
      const slot = -(GRID_FRONT_M + i * GRID_GAP_M) / L;
      const startTyre: Tyre = this.rain > 0.5 ? 'I' : series === 'f3' ? 'M' : series === 'f2' ? this.rng.pick(['S', 'M'] as Tyre[]) : isRace ? (i < 10 && cfg.kind === 'race' ? this.rng.pick(['S', 'M'] as Tyre[]) : this.rng.pick(['M', 'H', 'S'] as Tyre[])) : 'S';
      return {
        ...c,
        dist: isRace ? slot : -this.rng.range(0, 0.9),
        gridPos: i, slot,
        lap: 0, lapStartT: 0, lapTime: cfg.circuit.baseLap, lastLap: 0, bestLap: 0,
        tyre: startTyre, tyreAge: 0, stops: 0,
        plannedStops: this.fixedStops ?? (cfg.kind === 'sprint' ? 0 : cfg.rules.refuelling ? this.rng.int(2, 3) : this.rng.int(1, 2)),
        hold: isRace ? 0 : cfg.kind === 'quali' ? this.rng.range(2, 90) : this.rng.chance(0.65) ? this.rng.range(2, 60) : this.rng.range(60, 420), holdReason: '', inPitLane: !isRace,
        penaltyTime: 0, serve: [], strikes: 0, status: 'run', finishT: 0, lastAttempt: 0,
        phase: isRace ? 'push' : 'garage', phaseT: 0, lapValid: true,
        pace: 1, ers: 1, battery: 80, wear: 0, plan: [], box: null, order: 'free', run: null,
        waiting: false, segBest: [], outSeg: -1, runLaps: 0,
        stuck: 0, stuckOnPilot: 0, noAttackUntil: 0, manageUntil: 0, askedStop: -1, mateHold: 0
      };
    });
    // voitures pilotées : au garage jusqu'à l'ordre de sortie (essais, qualifs) ; en course, un plan par défaut
    if (!isRace) for (const car of this.cars) if (car.managed) { car.hold = WAIT; car.waiting = true; }
    if (isRace) for (const car of this.cars) if (car.managed) {
      const d = defaultPlan(cfg.laps, this.fixedStops ?? (cfg.kind === 'sprint' ? 0 : cfg.rules.refuelling ? 2 : 1), this.rain);
      car.tyre = series === 'f3' && d.start !== 'I' && d.start !== 'W' ? 'M' : d.start;
      car.plan = d.plan;
    }
    // qualifs à élimination : tout le monde roule dans la partie
    if (this.segEnds.length && !isRace) for (const car of this.cars) if (!car.managed) car.hold = this.aiFirstRun();
    for (const car of this.cars) car.lapTime = this.lapTimeFor(car);
    if (isRace) {
      // en direct : grille → tour de formation → feux ; simulée : départ immédiat
      if (cfg.autoDecide) this.beginRacing();
      else { this.startPhase = 'grid'; this.post('feed.grid', {}); }
    } else {
      this.post('feed.start', {});
    }
  }

  // ------------------------------------------------------------ procédure de départ

  /** Lance le tour de formation (départ arrêté ou derrière la voiture de sécurité) */
  startFormation(mode: 'standing' | 'sc' = 'standing') {
    if (this.startPhase !== 'grid') return;
    this.startMode = mode;
    // départ sous la pluie : le choix compte
    if (this.rain > 0.5 && mode === 'sc') this.repEvents.push({ gauge: 'fia', delta: 1, key: 'cause.scStartWet' }, { gauge: 'drivers', delta: 1, key: 'cause.scStartWet' });
    if (this.rain > 0.5 && mode === 'standing') this.repEvents.push({ gauge: 'drivers', delta: -1.5, key: 'cause.wetStandingStart' });
    if (this.rain <= 0.3 && mode === 'sc') this.repEvents.push({ gauge: 'fans', delta: -1, key: 'cause.scStartDry' });
    // une voiture qui calera sur la grille au retour du tour de formation ?
    if (mode === 'standing' && this.rng.chance(0.05)) {
      const pool = this.cars.filter((c) => c.gridPos > 0 && c.status === 'run');
      if (pool.length) this.stallId = this.rng.pick(pool).driverId;
    }
    this.beginFormation();
  }

  private beginFormation() {
    this.startPhase = 'formation';
    this.formationLaps++;
    for (const c of this.cars) c.formDone = c.status !== 'run';
    this.post(this.formationLaps > 1 ? 'feed.extraFormation' : 'feed.formation', {}, 'warn');
  }

  /** Réponse du joueur quand une voiture est calée sur la grille */
  answerAbort(abort: boolean) {
    if (!this.question || this.question.kind !== 'abort') return;
    const car = this.carOf(this.question.driverId);
    this.question = null;
    this.stallId = null;
    if (!car) return this.startLights();
    if (abort) {
      // procédure interrompue : nouveau tour de formation, course raccourcie d'un tour,
      // la voiture calée partira de la voie des stands
      this.cfg.laps = Math.max(1, this.cfg.laps - 1);
      this.repEvents.push({ gauge: 'fia', delta: 1.5, key: 'cause.abortGood' }, { gauge: 'drivers', delta: 1, key: 'cause.abortGood' });
      this.post('feed.startAborted', { a: car.code }, 'warn');
      car.dist = this.cars.reduce((m, c) => Math.min(m, c.slot), 0) - 30 / this.track.lengthM;
      car.slot = car.dist;
      car.hold = 0;
      this.pitLaneStart = car.driverId;
      this.beginFormation();
    } else {
      this.repEvents.push({ gauge: 'fia', delta: -2.5, key: 'cause.startUnsafe' }, { gauge: 'drivers', delta: -3, key: 'cause.startUnsafe' });
      this.stalledAtStart = car.driverId;
      this.startLights();
    }
  }
  private pitLaneStart: string | null = null;
  private stalledAtStart: string | null = null;

  private startLights() {
    this.startPhase = 'lights';
    this.lights = 0;
    this.lightsT = 0;
    this.lightsHold = this.rng.range(0.4, 2.8);
    for (const c of this.cars) if (c.status === 'run') c.dist = c.slot;
    // mode Pilote : le joueur choisit son départ avant que les feux ne s'allument
    if (this.startMode === 'standing') this.raiseStart();
  }

  private tickStart(h: number) {
    if (this.startPhase === 'formation') {
      const ordered = this.distOrder();
      for (let i = 0; i < ordered.length; i++) {
        const car = ordered[i];
        if (car.status !== 'run' || car.formDone) continue;
        let adv = h / (car.lapTime * 1.75);
        const ahead = ordered.slice(0, i).reverse().find((o) => o.status === 'run' && !o.formDone);
        if (ahead) adv = Math.min(adv, Math.max(0, ahead.dist - 0.004 - car.dist));
        car.dist += adv;
        // une voiture qui s'arrête pendant le tour de formation (rare)
        if (this.formationLaps === 1 && this.rng.chance(0.000004)) { this.retire(car, 'feed.formationStop'); car.recovered = true; continue; }
        if (car.dist >= car.slot + 1) { car.dist = car.slot; car.formDone = true; }
      }
      if (this.cars.every((c) => c.formDone || c.status !== 'run')) {
        const stalled = this.stallId ? this.carOf(this.stallId) : undefined;
        if (stalled && stalled.status === 'run') {
          this.post('feed.stall', { a: stalled.code }, 'bad');
          this.question = { kind: 'abort', t: this.t, driverId: stalled.driverId };
          this.flagAttention('stall');
          if (this.cfg.autoDecide) this.answerAbort(true);
        } else {
          this.startLights();
        }
      }
      return;
    }
    if (this.startPhase === 'lights') {
      this.lightsT += h;
      this.lights = Math.min(5, Math.floor(this.lightsT));
      if (this.lightsT >= 5 + this.lightsHold) this.beginRacing();
    }
  }

  /** Extinction des feux (ou départ derrière la voiture de sécurité) */
  private beginRacing() {
    this.startPhase = 'racing';
    this.racingSince = this.t;
    this.lights = 0;
    for (const c of this.cars) { c.lapStartT = this.t; if (c.status === 'run') c.dist = c.slot; }
    if (this.pitLaneStart) {
      const car = this.carOf(this.pitLaneStart);
      if (car) { car.hold = 8; car.holdReason = 'pit'; car.inPitLane = true; }
    }
    if (this.startMode === 'sc') {
      this.flag = 'sc';
      this.flagSince = this.t;
      this.scLapsLeft = this.rng.int(2, 4);
      this.post('feed.scStart', {}, 'warn');
      return;
    }
    this.post('feed.lightsOut', {}, 'good');
    this.applyLaunch();
    // voiture calée au départ : immobile quelques secondes, risque d'accrochage
    if (this.stalledAtStart) {
      const car = this.carOf(this.stalledAtStart);
      if (car) {
        car.hold = 5;
        car.holdReason = 'pit';
        const behind = this.cars.find((o) => o.gridPos === car.gridPos + 1 || o.gridPos === car.gridPos + 2);
        if (behind && this.rng.chance(0.35)) {
          this.retire(car, 'feed.retiredCollision');
          this.addIncident('crash', car, undefined, 3);
        }
      }
    }
    // départ volé ?
    if (this.rng.chance(0.045 * this.rate())) {
      const pool = this.cars.filter((c) => c.gridPos >= 2 && c.gridPos <= 18 && c.status === 'run');
      if (pool.length) {
        const car = this.rng.pick(pool);
        const inc = this.addIncident('jump_start', car, undefined, 1);
        // le départ volé fait gagner un peu de terrain
        if (inc.truth.responsible === 'a') car.dist += (inc.evidence.moved ?? 20) / 100 / this.track.lengthM + 0.0008;
      }
    }
  }

  /** place sur la grille d'une voiture (0 = pole) */
  gridIndex(id: string): number {
    return this.carOf(id)?.gridPos ?? 0;
  }

  private isTimedKind(k: SessionKind): boolean {
    return k !== 'race' && k !== 'sprint';
  }

  isTimed(): boolean {
    return this.cfg.kind === 'fp1' || this.cfg.kind === 'fp2' || this.cfg.kind === 'fp3' || this.cfg.kind === 'quali' || this.cfg.kind === 'sq';
  }

  get leader(): Car | undefined {
    return this.order()[0];
  }

  /** classement en cours */
  order(): Car[] {
    if (this.isTimed()) {
      if (this.segEnds.length) {
        // qualifs à élimination : d'abord ceux qui ont atteint la partie la plus avancée, puis leur temps dans cette partie
        const reached = (c: Car) => (c.outSeg >= 0 ? c.outSeg : this.segment);
        return [...this.cars].sort((a, b) => reached(b) - reached(a) || (a.segBest[reached(a)] || 1e9) - (b.segBest[reached(b)] || 1e9) || (a.bestLap || 1e9) - (b.bestLap || 1e9));
      }
      return [...this.cars].sort((a, b) => (a.bestLap || 1e9) - (b.bestLap || 1e9));
    }
    // avant l'extinction des feux : ordre de la grille
    if (this.startPhase !== 'racing') return [...this.cars].sort((a, b) => (a.status === 'out' ? 1 : 0) - (b.status === 'out' ? 1 : 0) || a.gridPos - b.gridPos);
    return this.distOrder();
  }

  /** ordre physique sur la piste (distance parcourue) */
  private distOrder(): Car[] {
    return [...this.cars].sort((a, b) => {
      const sa = a.status === 'out' || a.status === 'dsq' ? 1 : 0;
      const sb = b.status === 'out' || b.status === 'dsq' ? 1 : 0;
      if (sa !== sb) return sa - sb;
      if (a.status === 'fin' && b.status === 'fin') return a.lap !== b.lap ? b.lap - a.lap : a.finishT - b.finishT;
      if (a.status === 'fin') return b.dist > a.lap ? 1 : -1;
      if (b.status === 'fin') return a.dist > b.lap ? -1 : 1;
      return b.dist - a.dist;
    });
  }

  currentLap(): number {
    if (this.startPhase !== 'racing') return 0;
    return Math.max(0, Math.min(this.cfg.laps, (this.leader?.lap ?? 0) + 1));
  }

  timeLeft(): number {
    if (this.segEnds.length) return Math.max(0, this.segEnds[this.segment] - this.t);
    return Math.max(0, this.duration - this.t);
  }

  /** qualifs à élimination : partie en cours (0 = Q1) et pause entre deux parties */
  segmentInfo(): { index: number; count: number; inBreak: boolean; breakLeft: number } | null {
    if (!this.segEnds.length) return null;
    const start = this.segment === 0 ? 0 : this.segEnds[this.segment - 1] + KO_BREAK;
    return { index: this.segment, count: this.segEnds.length, inBreak: this.t < start, breakLeft: Math.max(0, start - this.t) };
  }

  /** voitures encore en lice dans la partie en cours */
  private inSegment(car: Car): boolean {
    return car.outSeg < 0;
  }

  /** IA : première sortie de la partie (tout le monde veut rouler en fin de partie, piste plus rapide) */
  private aiFirstRun(): number {
    const start = this.segment === 0 ? 0 : this.segEnds[this.segment - 1] + KO_BREAK;
    const dur = this.segEnds[this.segment] - start;
    return start - this.t + (this.rng.chance(0.5) ? this.rng.range(5, dur * 0.35) : this.rng.range(dur * 0.45, dur * 0.7));
  }

  private lapTimeFor(car: Car): number {
    const c = this.cfg.circuit;
    let lt = c.baseLap * (this.cfg.paceFactor ?? 1) * (1 + 0.0007 * (100 - car.rating) + 0.0005 * (90 - car.skill));
    const tyre = TYRE[car.tyre];
    const w = car.wear;
    lt += tyre.off + tyre.deg * w + (w > tyre.life ? (w - tyre.life) * 0.25 : 0);
    lt += car.perfOffset ?? 0;
    if (!this.isTimed()) {
      lt += PACE[car.pace].dt;
      // l'hybride ne donne rien quand la batterie est vide (pas d'hybride en F2 / F3)
      if (this.hybrid && (car.ers < 2 || car.battery > 5)) lt += ERS[car.ers].dt;
    } else {
      // la piste se gomme : elle va plus vite au fil de la séance
      lt -= 0.45 * Math.min(1, this.t / Math.max(1, this.duration));
    }
    if (!this.isTimed()) lt += 0.03 * Math.max(0, this.cfg.laps - car.lap) * (this.cfg.rules.refuelling ? 0.4 : 1);
    const wetTyre = car.tyre === 'I' || car.tyre === 'W';
    if (this.rain > 0.3 && !wetTyre) lt *= 1 + 0.16 * this.rain;
    if (this.rain <= 0.2 && wetTyre) lt *= 1.05;
    if (this.rain > 0.3 && wetTyre) lt *= 1 + 0.07 * this.rain;
    // mode Pilote : à l'aise sous la pluie, ou pas
    if (car.traits && this.rain > 0.3) lt *= 1 - ((car.traits.wet - 70) / 100) * 0.035 * this.rain;
    if (car.phase === 'out' || car.phase === 'in') lt *= 1.12;
    // régularité : un pilote constant varie moins d'un tour à l'autre
    lt += this.rng.gauss(0, 0.22 * (car.traits ? clamp(1.3 - (car.traits.consistency - 50) / 90, 0.65, 1.4) : 1));
    return lt;
  }

  private post(key: string, params: Record<string, string | number>, tone?: FeedItem['tone']) {
    this.feed.unshift({ t: this.t, lap: this.currentLap(), key, params, tone });
    if (this.feed.length > 120) this.feed.length = 120;
  }

  radioMsg(m: Omit<RadioMsg, 'id' | 't' | 'lap'>): RadioMsg {
    const msg: RadioMsg = { id: `r${++this.msgId}`, t: this.t, lap: this.currentLap(), ...m };
    this.radio.unshift(msg);
    if (this.radio.length > 80) this.radio.length = 80;
    return msg;
  }

  /** incidents à juger (les accidents passent par « intervention ») */
  pendingIncidents(): Incident[] {
    return this.incidents.filter((i) => i.status === 'pending' && i.type !== 'crash');
  }

  /** accidents dont la piste n'est pas encore dégagée */
  interventions(): Incident[] {
    return this.incidents.filter((i) => i.status === 'pending' && i.type === 'crash');
  }

  private flagAttention(what: string) {
    this.attention++;
    this.attentionWhat = what;
  }

  // ------------------------------------------------------------ simulation

  step(dt: number) {
    // mode Pilote : la séance attend la réponse du joueur
    if (this.finished || this.moment) return;
    let left = dt;
    const att = this.attention;
    while (left > 1e-6 && !this.finished) {
      const h = Math.min(STEP, left);
      this.tick(h);
      left -= h;
      if (this.interrupt || this.moment) break;
      if (this.attention !== att) break; // on s'arrête pile sur l'événement
    }
  }

  private tick(h: number) {
    if (this.startPhase === 'grid') return; // en attente du tour de formation
    this.t += h;
    if (this.startPhase !== 'racing') { this.updateWeather(); this.tickStart(h); return; }
    if (this.flag === 'sc' || this.flag === 'vsc' || this.flag === 'red') this.neutralTime += h;
    if (this.cfg.aiDirector) this.aiRaceControl();
    if (this.segEnds.length) this.updateSegments();
    this.updateRecoveries();
    this.updateWeather();
    this.updateFlags();
    this.checkDeadlines();
    if (this.flag === 'red') return;
    const speedFactor = this.flag === 'sc' ? 0.55 : this.flag === 'vsc' ? 0.62 : 1;
    const ordered = this.order();
    const timed = this.isTimed();

    for (let idx = 0; idx < ordered.length; idx++) {
      const car = ordered[idx];
      if (car.status === 'out' || car.status === 'dsq' || car.status === 'fin') continue;
      if (car.hold > 0) {
        car.hold -= h;
        if (car.hold <= 0) this.leavePit(car);
        continue;
      }
      if (timed && car.phase === 'garage') continue;
      let advance = (h / car.lapTime) * speedFactor;
      if (!timed) {
        const ahead = this.carAhead(car, ordered, idx);
        if (ahead) {
          const gap = ahead.dist - car.dist;
          const maxAdvance = gap - (this.flag === 'sc' ? 0.006 : MIN_GAP);
          if (this.flag === 'sc' && gap > 0.008) advance *= 1.6; // le peloton se regroupe
          if (advance > maxAdvance) {
            const mates = ahead.teamId === car.teamId;
            if (mates && ahead.order === 'yield' && this.flag === 'green') {
              // consigne d'équipe : le coéquipier s'écarte
              car.dist = ahead.dist + 0.0006;
              ahead.order = 'free';
              this.post('feed.teamOrder', { a: ahead.code, b: car.code }, 'warn');
              if (ahead.managed) this.repEvents.push({ gauge: 'drivers', delta: -2, key: 'cause.teamOrderYield', params: { a: ahead.code }, driver: ahead.driverId, mgr: true });
              advance = 0;
            } else if (mates && (car.order === 'hold' || ahead.order === 'hold')) {
              advance = Math.max(0, maxAdvance); // positions figées entre coéquipiers
            } else if (this.flag === 'green' && this.t - car.lastAttempt > 8 && car.lap >= 0) {
              car.lastAttempt = this.t;
              // mode Pilote : les duels de la voiture du joueur passent par ses choix
              if (this.pilotDuel(car, ahead)) advance = Math.max(0, Math.min(advance, ahead.dist - car.dist - MIN_GAP));
              else if (!this.tryOvertake(car, ahead)) advance = Math.max(0, maxAdvance);
            } else {
              advance = Math.max(0, maxAdvance);
            }
          }
        }
      }
      const before = car.dist;
      car.dist += advance;
      if (Math.floor(car.dist) > Math.floor(before) && car.dist >= 1 - 1e-9) {
        // instant exact du passage sur la ligne (sinon les temps tombent sur des multiples du pas)
        const over = advance > 0 ? ((car.dist - Math.floor(car.dist)) / advance) * h : 0;
        this.crossLine(car, this.t - Math.min(h, over));
      }
      if (car.status === 'run' && this.flag === 'green') this.randomEvents(car, h);
    }

    // voiture de sécurité devant le leader
    if (this.flag === 'sc' && !timed) {
      const lead = this.order().find((c) => c.status === 'run' && c.hold <= 0);
      if (lead) this.scDist = this.scDist === null ? lead.dist + 0.012 : Math.max(lead.dist + 0.0045, Math.min(this.scDist + (h / (this.cfg.circuit.baseLap * 1.8)), lead.dist + 0.02));
    } else {
      this.scDist = null;
    }
    if (timed && !this.segEnds.length && this.t >= this.duration && !this.finished) {
      // fin de séance : les tours en cours ne comptent plus
      this.finished = true;
      this.flag = 'chequered';
      this.post('feed.sessionEnd', {});
    }
    if (!timed && this.leaderFinished && this.cars.every((c) => c.status !== 'run')) this.finished = true;
  }

  private carAhead(car: Car, ordered: Car[], idx: number): Car | undefined {
    for (let j = idx - 1; j >= 0; j--) {
      const o = ordered[j];
      if (o.status !== 'run' || o.hold > 0) continue;
      const gap = o.dist - car.dist;
      if (gap > 0.5) return undefined; // car qui prend un tour : drapeau bleu
      return o;
    }
    return undefined;
  }

  private tryOvertake(car: Car, ahead: Car): boolean {
    const delta = ahead.lapTime - car.lapTime;
    const spectacle = this.cfg.circuit.spectacle;
    const drs = this.cfg.rules.drs && car.lap >= 2 ? 0.004 : 0;
    const boost = this.hybrid && car.battery > 5 ? ERS[car.ers].pass : 0;
    // à rythme égal, dépasser est difficile : l'écart de performance compte beaucoup
    const craft = car.traits ? clamp(1 + (car.traits.racecraft - 70) / 100, 0.7, 1.35) : ahead.traits ? clamp(1 - (ahead.traits.racecraft - 70) / 120, 0.75, 1.3) : 1;
    const p = clamp((0.001 + Math.max(0, delta - 0.05) * 0.06 + spectacle * 0.006 + drs + boost) * craft, 0.0008, 0.3);
    const success = this.rng.chance(p);
    // bataille → risque d'accrochage
    const aggr = (car.aggression * PACE[car.pace].aggr + ahead.aggression * PACE[ahead.pace].aggr) / 2;
    const rate = this.rate() * aggr * (1 + 2 * this.rain) * (car.lap <= 1 ? 2.5 : 1);
    if (this.rng.chance(0.0019 * rate)) this.collision(car, ahead);
    else if (!success && this.rng.chance(0.0013 * rate)) this.forcing(car, ahead);
    if (success) {
      this.overtakes++;
      if (car.lap >= 1 && this.rng.chance(0.25)) this.post('feed.overtake', { a: car.code, b: ahead.code });
      car.dist = ahead.dist + 0.0006;
    }
    return success;
  }

  private rate(): number {
    return DIFF_RATE[this.cfg.difficulty] * (this.cfg.incidentRate ?? 1);
  }

  /** En Exploration / Facile : jamais deux incidents à la fois */
  private canSpawn(): boolean {
    const easy = this.cfg.difficulty === 'exploration' || this.cfg.difficulty === 'facile';
    if (!easy) return true;
    return this.pendingIncidents().length === 0 && this.interventions().length === 0 && !this.neutral && this.t - this.lastIncidentT > 90;
  }

  private randomEvents(car: Car, h: number) {
    const perSecond = h / car.lapTime; // fraction de tour
    const rate = this.rate();
    // sortie de piste / crash isolé
    const slicksInRain = this.rain > 0.45 && car.tyre !== 'I' && car.tyre !== 'W' ? 2.5 : 1;
    const deadTyres = car.wear > TYRE[car.tyre].life * 1.15 ? 1.8 : 1;
    const steady = car.traits ? clamp(1 - (car.traits.consistency - 70) / 120, 0.6, 1.5) : 1;
    if (this.rng.chance(0.0004 * perSecond * rate * (1 + 4 * this.rain) * car.aggression * PACE[car.pace].risk * slicksInRain * deadTyres * steady) && this.canSpawn()) { this.crash(car); return; }
    // casse mécanique (mode Pilote : fiabilité choisie par l'écurie)
    if (this.cfg.mechanical && this.rng.chance(0.00045 * perSecond * this.cfg.mechanical * (car.fragile ?? 1))) {
      this.retire(car, 'feed.retiredMechanical');
      car.recovered = true;
      if (car.driverId === this.cfg.pilotId) {
        this.logMoment('tyres', 'none', 'mo.out.mechanical', {}, false);
        this.radioMsg({ from: `eng:${car.driverId}`, key: 'eng.mechanical', params: { a: car.code }, kind: 'info' });
        this.flagAttention('mechanical');
      }
      return;
    }
    // mode Pilote : une erreur de pilotage (blocage de roue) à rattraper
    if (car.driverId === this.cfg.pilotId && !this.isTimed() && car.lap >= 2 && this.rng.chance(0.012 * perSecond * PACE[car.pace].risk * (1 + 2 * this.rain) * steady * (deadTyres > 1 ? 1.6 : 1)) && this.canMoment('mistake', 6)) {
      const corner = cornerAt(this.track, car.dist);
      this.raise({
        kind: 'mistake', def: 'wide', params: { corner },
        choices: [{ id: 'cut', key: 'mo.c.mistake.cut', risk: 2 }, { id: 'commit', key: 'mo.c.mistake.commit', risk: 1 }, { id: 'wide', key: 'mo.c.mistake.wide', risk: 0 }]
      });
    }
  }

  private crossLine(car: Car, now = this.t) {
    if (this.startPhase !== 'racing') return;
    const lapTime = now - car.lapStartT;
    const lapStart = car.lapStartT;
    car.lap += 1;
    car.lapStartT = now;
    car.tyreAge += 1;
    car.wear += (this.isTimed() ? (car.phase === 'push' ? 1 : 0.4) : PACE[car.pace].wear) * (car.traits ? clamp(1 - (car.traits.tyres - 70) / 250, 0.85, 1.12) : 1);
    const timed = this.isTimed();
    if (!timed && this.hybrid) car.battery = clamp(car.battery + ERS[car.ers].batt, 0, 100);
    if (car.lap >= 1) {
      car.lastLap = lapTime;
      const counts = timed ? car.phase === 'push' && car.lapValid : car.lap > 1;
      if (counts && lapTime > 20 && (!car.bestLap || lapTime < car.bestLap)) car.bestLap = lapTime;
      // qualifs à élimination : le tour compte dans la partie où il a été lancé
      if (counts && lapTime > 20 && this.segEnds.length && this.inSegment(car) && lapStart <= this.segEnds[this.segment]) {
        const k = this.segment;
        if (!car.segBest[k] || lapTime < car.segBest[k]) car.segBest[k] = lapTime;
      }
    }
    // limites de piste
    if (this.flag === 'green' && this.rng.chance(0.012 * this.rate() * (this.cfg.rules.custom?.trackLimitsStrict === false ? 0.5 : 1))) this.trackLimit(car, timed);
    else car.lapValid = true;

    if (timed) {
      this.timedPhase(car);
    } else {
      if (this.leaderFinished || car.lap >= this.cfg.laps) {
        car.status = 'fin';
        car.finishT = now;
        if (!this.leaderFinished) {
          this.leaderFinished = true;
          this.flag = 'chequered';
          this.post('feed.chequered', { a: car.code });
        }
        if (this.cars.every((c) => c.status !== 'run')) this.finished = true;
        return;
      }
      // pénalité à purger (drive-through / stop & go)
      if (car.serve.length) {
        const s = car.serve.shift()!;
        car.hold = s === 'dt' ? penaltySeconds('dt') : penaltySeconds('sg') + 2;
        car.holdReason = s;
        car.inPitLane = true;
        this.post('feed.serve', { a: car.code, p: s === 'dt' ? 'DT' : 'S&G' });
      } else if (car.managed) {
        // voiture pilotée : ordre de box, sinon le plan de stratégie
        const planned = car.plan[car.stops];
        if (car.box) { const ty = car.box; car.box = null; this.pit(car, ty); }
        else if (planned && car.lap >= planned.lap && this.cfg.laps - car.lap > 1) this.pit(car, planned.tyre);
        this.engineerLap(car);
        if (car.driverId === this.cfg.pilotId) this.pilotLap(car);
      } else if (this.wantsPit(car)) {
        this.pit(car);
      }
    }
    car.lapTime = this.lapTimeFor(car);
    if (this.flag === 'sc' && car === this.leader) this.scLapTick();
  }

  private timedPhase(car: Car) {
    const closing = this.segEnds.length > 0 && (this.segClosing || car.outSeg >= 0);
    if (car.phase === 'out' || car.phase === 'push') car.runLaps++;
    if (car.phase === 'out') {
      car.phase = closing ? 'in' : 'push';
      if (car.phase === 'push' && car.driverId === this.cfg.pilotId && car.managed) this.pilotPushLap(car);
    } else if (car.phase === 'push') {
      if (car.run) {
        car.run.done++;
        car.phase = car.run.done >= car.run.laps || closing ? 'in' : 'push';
      } else {
        car.phase = !closing && this.rng.chance(0.4) ? 'push' : 'in';
      }
    } else if (car.phase === 'in') {
      car.phase = 'garage';
      car.holdReason = 'pit';
      car.inPitLane = true;
      this.runLog.push({ driverId: car.driverId, laps: car.runLaps, tyre: car.tyre, best: car.bestLap, t: this.t });
      car.runLaps = 0;
      if (car.managed) {
        car.hold = WAIT;
        car.waiting = true;
        car.run = null;
        this.radioMsg({ from: `eng:${car.driverId}`, key: 'eng.runDone', params: { a: car.code }, kind: 'info' });
      } else if (this.segEnds.length) {
        // IA : une deuxième sortie, en fin de partie si possible
        const end = this.segEnds[this.segment];
        const latest = end - car.lapTime * 2.3 - this.t;
        car.hold = latest > 60 ? this.rng.range(Math.min(60, latest), latest) : WAIT;
        car.tyreAge = 0;
        car.wear = 0;
      } else {
        car.hold = this.rng.range(60, this.cfg.kind === 'quali' ? 240 : 420);
        car.tyreAge = 0;
        car.wear = 0;
      }
    }
  }

  /** qualifs à élimination : fin de partie, éliminations, nouvelle partie */
  private updateSegments() {
    const k = this.segment;
    const end = this.segEnds[k];
    if (!this.segClosing && this.t >= end) {
      this.segClosing = true;
      this.post('feed.segmentFlag', { q: `Q${k + 1}` }, 'warn');
    }
    // tous rentrés (ou délai de grâce écoulé) : on classe
    const grace = end + this.cfg.circuit.baseLap * 1.25;
    const stillOut = this.cars.some((c) => c.status === 'run' && c.hold <= 0 && c.phase !== 'garage');
    if (!this.segClosing || (stillOut && this.t < grace)) return;
    if (k >= this.segEnds.length - 1) {
      // fin de la dernière partie : séance terminée
      this.finished = true;
      this.flag = 'chequered';
      this.post('feed.sessionEnd', {});
      return;
    }
    const keep = this.cfg.knockout!.keep[k];
    const active = this.cars.filter((c) => c.outSeg < 0).sort((a, b) => (a.segBest[k] || 1e9) - (b.segBest[k] || 1e9));
    active.slice(keep).forEach((c) => {
      c.outSeg = k;
      c.hold = WAIT;
      c.phase = 'garage';
      c.waiting = false;
    });
    const out = active.slice(keep).map((c) => c.code).join(', ');
    this.post('feed.eliminated', { q: `Q${k + 1}`, list: out }, 'warn');
    this.segment++;
    this.segClosing = false;
    for (const c of this.cars) {
      if (c.outSeg >= 0 || c.status !== 'run') continue;
      c.phase = 'garage';
      c.run = null;
      c.runLaps = 0;
      if (c.managed) { c.hold = WAIT; c.waiting = true; }
      else c.hold = this.aiFirstRun();
    }
    this.post('feed.segmentStart', { q: `Q${this.segment + 1}`, s: KO_BREAK }, 'good');
    this.flagAttention('segment');
  }

  private wantsPit(car: Car): boolean {
    const life = TYRE[car.tyre].life;
    const lapsLeft = this.cfg.laps - car.lap;
    if (lapsLeft <= 2) return false;
    const wet = car.tyre === 'I' || car.tyre === 'W';
    if (this.rain > 0.35 && !wet) return this.rng.chance(0.55);
    if (this.rain < 0.15 && wet) return this.rng.chance(0.5);
    // F3 : pas d'arrêt (sauf météo) ; F2 : un seul arrêt, obligatoire en course principale
    if (this.fixedStops !== null && car.stops >= this.fixedStops) return false;
    if ((this.flag === 'sc' || this.flag === 'vsc') && car.tyreAge > life * 0.45 && car.stops < car.plannedStops + 1) return true;
    if (car.stops < car.plannedStops) {
      const target = ((car.stops + 1) / (car.plannedStops + 1)) * this.cfg.laps;
      return car.lap >= target + this.rng.range(-3, 3) || car.tyreAge > life;
    }
    return car.tyreAge > life * 1.25 && lapsLeft > 6;
  }

  private pit(car: Car, tyre?: Tyre) {
    car.stops++;
    const slow = this.rng.chance(0.05) ? this.rng.range(3, 8) : 0;
    // deux voitures de la même écurie dans le même tour : la seconde attend
    const stacked = this.t - (this.lastPitT[car.teamId] ?? -99) < 6 ? 4 : 0;
    this.lastPitT[car.teamId] = this.t;
    car.hold = 21 + this.rng.range(-1, 1.5) + slow + stacked;
    car.holdReason = 'pit';
    car.inPitLane = true;
    const lapsLeft = this.cfg.laps - car.lap;
    if (tyre) car.tyre = tyre;
    else if (this.rain > 0.7) car.tyre = 'W';
    else if (this.rain > 0.3) car.tyre = 'I';
    else if (this.cfg.series === 'f3') car.tyre = 'M';
    // F2 : les deux gommes du week-end sont obligatoires en course principale
    else if (this.cfg.series === 'f2') car.tyre = car.tyre === 'S' ? 'M' : 'S';
    else car.tyre = lapsLeft > 30 ? 'H' : lapsLeft > 18 ? 'M' : 'S';
    car.tyreAge = 0;
    car.wear = 0;
    if (stacked) this.post('feed.doubleStack', { a: car.code }, 'warn');
    if (slow) this.post('feed.slowStop', { a: car.code, s: Math.round(slow) });
    // excès de vitesse dans la voie des stands
    if (this.rng.chance(0.018 * this.rate()) && this.canSpawn()) {
      this.addIncident('pit_speeding', car, undefined, 1, { pitSpeed: Math.round(this.rng.range(80.3, 84.5) * 10) / 10 });
    }
  }

  private leavePit(car: Car) {
    car.hold = 0;
    car.inPitLane = false;
    if (car.phase === 'garage') {
      car.phase = 'out';
      car.lapValid = true;
    }
    if (car.holdReason === 'pit' && !this.isTimed()) {
      // sortie des stands dangereuse ?
      const near = this.cars.find((o) => o !== car && o.status === 'run' && o.hold <= 0 && Math.abs(((o.dist - car.dist) % 1 + 1) % 1) < 0.004);
      if (near && this.rng.chance(0.08 * this.rate()) && this.canSpawn()) this.addIncident('unsafe_release', car, near, 1);
    } else if (car.holdReason === 'pit' && this.isTimed() && this.rng.chance(0.006 * this.rate()) && this.canSpawn()) {
      const near = this.rng.pick(this.cars.filter((o) => o !== car));
      this.addIncident('unsafe_release', car, near, 1);
    }
    car.holdReason = '';
  }

  // ------------------------------------------------------------ incidents

  private addIncident(type: IncidentType, a: Car, b: Car | undefined, severity: 1 | 2 | 3 | 4, opts: { pitSpeed?: number; noNeutral?: boolean } = {}): Incident {
    const inc = makeIncident(
      { session: this.cfg.kind, type, t: this.t, lap: this.currentLap(), corner: cornerAt(this.track, a.dist), a: a.driverId, b: b?.driverId, severity },
      this.cfg.rules, this.cfg.difficulty, this.rng, opts
    );
    if (this.cfg.aiDirector) {
      // mode Manager : les commissaires enquêtent puis décident (le joueur peut plaider entre-temps)
      if (type !== 'crash') inc.decideAt = this.t + (type === 'track_limits' || type === 'pit_speeding' ? this.rng.range(25, 70) : this.rng.range(60, 170));
    } else if (DEADLINE[this.cfg.difficulty] !== Infinity && type !== 'crash') inc.deadline = this.t + DEADLINE[this.cfg.difficulty];
    inc.pos = type === 'pit_speeding' || type === 'unsafe_release' ? 0 : ((a.dist % 1) + 1) % 1;
    this.incidents.push(inc);
    this.flagAttention(type === 'crash' ? 'crash' : 'incident');
    this.lastIncidentT = this.t;
    const key = `feed.inc.${type}`;
    this.post(key, { a: a.code, b: b?.code ?? '', corner: inc.corner }, type === 'crash' ? 'bad' : 'warn');
    if (type !== 'crash') this.newIncidents++;

    // réclamation radio de l'écurie lésée
    const victim = inc.truth.responsible === 'a' ? b : inc.truth.responsible === 'b' ? a : b;
    const complainP = this.cfg.difficulty === 'difficile' || this.cfg.difficulty === 'realite' ? 0.6 : 0.4;
    if (this.cfg.aiDirector && type !== 'crash') {
      // mode Manager : la direction de course annonce l'enquête
      this.radioMsg({ from: 'rc', key: 'radio.rc.investigation', params: { a: a.code, b: b?.code ?? '', type: `inc.type.${type}` }, kind: 'official', incidentId: inc.id });
    } else if (victim && type !== 'crash' && this.rng.chance(complainP)) {
      this.radioMsg({ from: victim.teamId, key: this.rng.pick(['radio.complain1', 'radio.complain2', 'radio.complain3']), params: { a: (victim === a ? b : a)?.code ?? '', b: victim.code }, kind: 'complaint', incidentId: inc.id });
    }
    // mode Pilote : un incident avec le joueur → que dit-il à la radio ?
    const pid = this.cfg.pilotId;
    if (pid && this.pilotLive && this.cfg.aiDirector && (inc.a === pid || inc.b === pid) && ['collision', 'forcing', 'impeding', 'unsafe_release'].includes(type) && !this.moment
      && this.t - (this.momentAt.claim ?? -1e9) > 120) {
      const otherId = inc.a === pid ? inc.b : inc.a;
      if (otherId) {
        // mis en cause (a) : se défendre, s'excuser ou se taire ; lésé (b) : réclamer, calmer le jeu ou se taire
        const accused = inc.a === pid;
        this.raise({
          kind: 'claim', incidentId: inc.id, other: otherId, def: 'silent', params: { b: this.codeOf(otherId), type: `inc.type.${type}` },
          choices: accused
            ? [{ id: 'complain', key: 'mo.c.claim.complain', risk: 1 }, { id: 'apologise', key: 'mo.c.claim.apologise', risk: 0 }, { id: 'silent', key: 'mo.c.claim.silent', risk: 0 }]
            : [{ id: 'demand', key: 'mo.c.claim.demand', risk: 1 }, { id: 'calm', key: 'mo.c.claim.calm', risk: 0 }, { id: 'silent', key: 'mo.c.claim.silent', risk: 0 }]
        });
      }
    }
    // neutralisation nécessaire
    if (opts.noNeutral) inc.neutralisation = 0;
    if (inc.neutralisation && inc.neutralisation >= 1) this.requestNeutral(inc);

    if (this.cfg.autoDecide) {
      const severe = (inc.neutralisation ?? 0) >= 3 || inc.severity >= 3;
      if (severe && !this.interruptUsed && !this.cfg.aiDirector && !this.cfg.noInterrupt) {
        this.interrupt = true;
        this.interruptUsed = true;
      } else if (type !== 'crash') {
        this.autoDecide(inc);
      } else {
        this.dispatchMarshals(inc.id, true);
      }
    }
    return inc;
  }
  private interruptUsed = false;

  private collision(a: Car, b: Car) {
    if (!this.canSpawn()) return;
    const r = this.rng.next();
    const severity: 1 | 2 | 3 = r < 0.58 ? 1 : r < 0.86 ? 2 : 3;
    let stranded: Car | null = null;
    let victimId: string | undefined;
    if (severity >= 2) {
      // dégâts : arrêt au stand (aileron) ou abandon
      const victim = this.rng.chance(0.5) ? a : b;
      victimId = victim.driverId;
      if (severity === 3) { this.retire(victim, 'feed.retiredCollision'); stranded = victim; }
      else { victim.hold = 26; victim.holdReason = 'pit'; victim.inPitLane = true; victim.stops++; }
    } else {
      a.dist -= 0.002; // perte de temps
    }
    const inc = this.addIncident('collision', a, b, severity, { noNeutral: Boolean(stranded) });
    inc.victim = severity >= 2 ? victimId : undefined;
    // la voiture immobilisée devient une intervention (neutralisation + commissaires)
    if (stranded) this.addIncident('crash', stranded, undefined, 3);
  }

  private forcing(a: Car, b: Car) {
    if (!this.canSpawn()) return;
    // a = celui qui tente le dépassement ; le fautif peut être le défenseur (b) qui pousse dehors
    const defenderFault = this.rng.chance(0.55);
    this.addIncident('forcing', defenderFault ? b : a, defenderFault ? a : b, 1);
  }

  private trackLimit(car: Car, timed: boolean) {
    car.strikes++;
    car.lapValid = false;
    if (timed) {
      this.post('feed.lapDeleted', { a: car.code, n: car.strikes });
      return;
    }
    if (car.strikes === 3) {
      if (this.canSpawn()) this.addIncident('track_limits', car, undefined, 1);
    } else if (car.strikes >= 4 && car.strikes % 2 === 0) {
      if (this.canSpawn()) this.addIncident('track_limits', car, undefined, 2);
    } else {
      this.post('feed.limitsStrike', { a: car.code, n: car.strikes });
    }
  }

  /** envoie les commissaires et la dépanneuse sur un accident */
  dispatchMarshals(incId: string, auto = false) {
    const inc = this.incidents.find((i) => i.id === incId);
    if (!inc || inc.type !== 'crash' || inc.status !== 'pending' || inc.recovery) return;
    const unsafe = (this.flag === 'green' || this.flag === 'chequered') && (inc.neutralisation ?? 0) >= 2;
    if (unsafe && !auto) this.repEvents.push({ gauge: 'fia', delta: -2, key: 'cause.marshalsUnsafe' }, { gauge: 'drivers', delta: -2, key: 'cause.marshalsUnsafe' });
    inc.recovery = { start: this.t, until: this.t + this.rng.range(28, 55) * (inc.severity >= 4 ? 1.6 : 1) };
    this.post('feed.marshals', { a: this.codeOf(inc.a) }, 'warn');
  }

  private clearIncident(inc: Incident, silent = false) {
    inc.status = 'cleared';
    const car = this.carOf(inc.a);
    if (car && car.status === 'out') car.recovered = true;
    if (silent) return;
    this.post('feed.trackClear', { a: this.codeOf(inc.a) }, 'good');
    this.radioMsg({ from: 'team-staff', key: 'radio.trackClear', params: {}, kind: 'info', incidentId: inc.id });
    this.flagAttention('clear');
  }

  private updateRecoveries() {
    for (const inc of this.incidents) {
      if (inc.type === 'crash' && inc.status === 'pending' && !inc.recovery && this.cfg.autoDecide && !this.interrupt) this.dispatchMarshals(inc.id, true);
      if (inc.type === 'crash' && inc.status === 'pending' && inc.recovery && this.t >= inc.recovery.until) this.clearIncident(inc);
    }
  }

  private crash(car: Car) {
    const r = this.rng.next();
    const severity: 2 | 3 | 4 = r < 0.5 ? 2 : r < 0.93 ? 3 : 4;
    if (!this.isTimed() || severity >= 3) this.retire(car, 'feed.retiredCrash');
    else { car.hold = 30; car.holdReason = 'pit'; car.phase = 'garage'; car.inPitLane = true; }
    this.addIncident('crash', car, undefined, severity);
  }

  private retire(car: Car, key: string) {
    car.status = 'out';
    car.hold = 0;
    this.post(key, { a: car.code }, 'bad');
  }

  /** Qualifs : gêne d'un pilote lent sur un tour rapide */
  maybeImpeding() {
    if ((this.cfg.kind !== 'quali' && this.cfg.kind !== 'sq') || !this.canSpawn()) return;
    const running = this.cars.filter((c) => c.status === 'run' && c.hold <= 0);
    const slow = running.filter((c) => c.phase === 'out' || c.phase === 'in');
    const fast = running.filter((c) => c.phase === 'push');
    if (slow.length && fast.length && this.rng.chance(0.0013 * this.rate())) this.addIncident('impeding', this.rng.pick(slow), this.rng.pick(fast), 1);
  }

  // ------------------------------------------------------------ neutralisations

  private requestNeutral(inc: Incident) {
    const need = inc.neutralisation ?? 0;
    const d = this.cfg.difficulty;
    if (this.cfg.aiDirector && !this.cfg.autoDecide) {
      // direction de course IA : réaction en quelques secondes
      this.neutral = { incidentId: inc.id, need, since: this.t, recommended: false, resolved: true };
      const level = this.effectiveNeed(need);
      const current = { green: 0, yellow: 1, vsc: 2, sc: 3, red: 4, chequered: 0 }[this.flag];
      if (level > current) this.aiDeploy = { at: this.t + this.rng.range(2, 7), level };
      return;
    }
    const recommended = d === 'exploration' || d === 'facile' || (d === 'moyen' && need >= 3);
    this.neutral = { incidentId: inc.id, need, since: this.t, recommended, resolved: false };
    if (recommended) {
      const lvl = this.neutralKey(this.effectiveNeed(need));
      this.radioMsg({ from: 'team-staff', key: 'radio.recommend', params: { level: lvl }, kind: 'recommend', incidentId: inc.id });
    }
    if (this.cfg.autoDecide && !this.interrupt) this.deploy(this.effectiveNeed(need));
  }

  effectiveNeed(need: number): number {
    if (need === 2 && !this.cfg.rules.vsc) return 3; // pas de VSC avant 2015 → safety car
    return need;
  }

  neutralKey(level: number): string {
    return ['flag.none', 'flag.yellow', 'flag.vsc', 'flag.sc', 'flag.red'][level] ?? 'flag.none';
  }

  /** Le joueur (ou l'automatisme) déclenche une neutralisation. 1=jaune, 2=VSC, 3=SC, 4=rouge */
  deploy(level: number) {
    if (this.flag === 'chequered' || this.finished) return;
    if (level === 2 && !this.cfg.rules.vsc) return;
    const timed = this.isTimed();
    if (timed && (level === 2 || level === 3)) level = 4; // en essais/qualifs : drapeau rouge
    if (this.neutral && !this.neutral.resolved) this.evaluateNeutral(level);
    if (level === 1) {
      this.flag = 'yellow';
      this.flagSince = this.t;
      this.neutralEnd = this.t + 25;
      this.post('feed.yellow', {}, 'warn');
    } else if (level === 2) {
      this.flag = 'vsc';
      this.flagSince = this.t;
      this.neutralEnd = this.t + this.rng.range(45, 90);
      this.post('feed.vsc', {}, 'warn');
    } else if (level === 3) {
      this.flag = 'sc';
      this.flagSince = this.t;
      this.scLapsLeft = this.rng.int(3, 5);
      this.post('feed.sc', {}, 'warn');
    } else if (level === 4) {
      this.flag = 'red';
      this.flagSince = this.t;
      this.neutralEnd = this.t + this.rng.range(90, 180);
      this.post('feed.red', {}, 'bad');
    }
    // mode Pilote : profiter de la neutralisation pour s'arrêter ?
    if ((level === 2 || level === 3) && !timed) this.pilotNeutral();
  }

  /** neutralisation en course : l'ingénieur propose un arrêt « bon marché » */
  private pilotNeutral() {
    const car = this.pilotCar();
    if (!car || !car.managed || car.status !== 'run' || car.box || car.inPitLane || this.moment || !this.pilotLive) return;
    const lapsLeft = this.cfg.laps - car.lap;
    if (lapsLeft < 6 || this.fixedStops === 0 || (this.fixedStops !== null && car.stops >= this.fixedStops)) return;
    const old = car.tyreAge > TYRE[car.tyre].life * 0.35;
    this.raise({
      kind: 'scPit', def: old ? 'box' : 'stay', params: { f: `flagstate.${this.flag}`, n: car.tyreAge },
      choices: [{ id: 'box', key: 'mo.c.sc.box', risk: 0 }, { id: 'stay', key: 'mo.c.sc.stay', risk: 1 }]
    });
  }

  /** la pluie arrive (ou s'en va) : quelle gomme pour la voiture du joueur ? */
  private pilotWeather(wet: boolean) {
    const car = this.pilotCar();
    if (!car || !car.managed || car.status !== 'run' || this.isTimed() || !this.pilotLive || this.moment || this.startPhase !== 'racing') return;
    const onWets = car.tyre === 'I' || car.tyre === 'W';
    if (this.cfg.laps - car.lap < 2) return;
    if (wet && !onWets) {
      this.raise({ kind: 'rain', def: 'inter', params: {}, choices: [{ id: 'inter', key: 'mo.c.rain.inter', risk: 0 }, { id: 'wait', key: 'mo.c.rain.wait', risk: 2 }, { id: 'wet', key: 'mo.c.rain.wet', risk: 1 }] });
    } else if (!wet && onWets) {
      this.raise({ kind: 'dry', def: 'slicks', params: {}, choices: [{ id: 'slicks', key: 'mo.c.dry.slicks', risk: 1 }, { id: 'wait', key: 'mo.c.dry.wait', risk: 0 }] });
    }
  }

  /** fin manuelle d'une neutralisation (bouton « Reprise ») */
  endNeutral() {
    if (this.flag === 'green' || this.flag === 'chequered') return;
    if (this.interventions().length) {
      // relance alors qu'une voiture est encore sur la piste
      this.repEvents.push({ gauge: 'fia', delta: -2, key: 'cause.restartTooEarly' }, { gauge: 'drivers', delta: -2.5, key: 'cause.restartTooEarly' });
      for (const inc of this.interventions()) this.clearIncident(inc, true);
    }
    if (this.flag === 'yellow' || this.flag === 'vsc') this.flag = 'green';
    else if (this.flag === 'sc') this.scLapsLeft = Math.min(this.scLapsLeft, 1);
    else if (this.flag === 'red') this.neutralEnd = this.t;
  }

  private evaluateNeutral(level: number) {
    const n = this.neutral!;
    n.resolved = true;
    const need = this.effectiveNeed(n.need);
    const diff = level - need;
    if (need <= 1 && level <= 1) return; // drapeau jaune local suffisait
    if (diff === 0 || diff === 1) {
      this.repEvents.push({ gauge: 'fia', delta: 1.5, key: 'cause.neutralGood' }, { gauge: 'drivers', delta: 1, key: 'cause.neutralGood' });
    } else if (diff < 0) {
      this.repEvents.push({ gauge: 'fia', delta: level === 0 ? -2.5 : -1.2, key: 'cause.neutralUnder' }, { gauge: 'drivers', delta: level === 0 ? -2.5 : -1, key: 'cause.neutralUnder' });
    } else {
      this.repEvents.push({ gauge: 'fans', delta: -1, key: 'cause.neutralOver' }, { gauge: 'teams', delta: -0.6, key: 'cause.neutralOver' });
    }
  }

  private updateFlags() {
    // tant que la piste n'est pas dégagée, la neutralisation reste en place
    const blocking = this.interventions().length > 0;
    if (blocking && (this.flag === 'yellow' || this.flag === 'vsc' || this.flag === 'red') && this.neutralEnd < this.t + 1) this.neutralEnd = this.t + 1;
    if (blocking && this.flag === 'sc' && this.scLapsLeft < 2) this.scLapsLeft = 2;
    if ((this.flag === 'yellow' || this.flag === 'vsc') && this.t >= this.neutralEnd) {
      this.flag = 'green';
      this.post('feed.green', {}, 'good');
    }
    if (this.flag === 'red' && this.t >= this.neutralEnd) this.restartAfterRed();
    // neutralisation oubliée
    if (this.neutral && !this.neutral.resolved) {
      const dl = NEUTRAL_DEADLINE[this.cfg.difficulty];
      if (this.t - this.neutral.since > dl) {
        this.evaluateNeutral(0);
        this.post('feed.neutralMissed', {}, 'bad');
      }
    }
  }

  private scLapTick() {
    this.scLapsLeft--;
    if (this.scLapsLeft === 1) this.post('feed.scIn', {}, 'warn');
    if (this.scLapsLeft <= 0) {
      this.flag = 'green';
      this.post('feed.green', {}, 'good');
    }
  }

  private restartAfterRed() {
    const ordered = this.order().filter((c) => c.status === 'run');
    const leaderDist = ordered[0]?.dist ?? 0;
    ordered.forEach((c, i) => {
      c.dist = leaderDist - i * 0.0035;
      c.hold = 0;
      c.tyre = this.rain > 0.5 ? 'I' : c.tyre;
      c.tyreAge = Math.min(c.tyreAge, 3);
    });
    this.flag = 'green';
    this.post('feed.restart', {}, 'good');
    if (this.isTimed() && !this.question) this.question = { kind: 'extend', t: this.t };
  }

  answerExtend(extend: boolean) {
    if (!this.question || this.question.kind !== 'extend') return;
    this.question = null;
    if (extend) {
      this.duration += 300;
      for (let i = this.segment; i < this.segEnds.length; i++) this.segEnds[i] += 300;
      this.repEvents.push({ gauge: 'teams', delta: 0.5, key: 'cause.sessionExtended' });
      this.post('feed.extended', {}, 'good');
    } else {
      this.repEvents.push({ gauge: 'teams', delta: -0.3, key: 'cause.sessionNotExtended' });
    }
  }

  private updateWeather() {
    const target = this.t >= this.rainStart && this.t < this.rainEnd ? 0.75 : 0;
    const before = this.rain;
    this.rain += (target - this.rain) * 0.004;
    if (before < 0.3 && this.rain >= 0.3) { this.post('feed.rain', {}, 'warn'); this.pilotWeather(true); }
    if (before >= 0.3 && this.rain < 0.3) { this.post('feed.dry', {}, 'good'); this.pilotWeather(false); }
    if (this.cfg.kind === 'quali' || this.cfg.kind === 'sq') this.maybeImpeding();
  }

  private checkDeadlines() {
    for (const inc of this.incidents) {
      if (inc.status === 'pending' && inc.deadline !== undefined && this.t > inc.deadline) {
        inc.status = 'expired';
        inc.decision = { responsible: 'none', penalty: 'none', at: this.t };
        this.repEvents.push({ gauge: 'fia', delta: -1, key: 'cause.lateDecision' }, { gauge: 'teams', delta: -0.5, key: 'cause.lateDecision' });
        this.post('feed.expired', { a: this.codeOf(inc.a) }, 'bad');
      }
    }
  }

  codeOf(id?: string): string {
    return this.cars.find((c) => c.driverId === id)?.code ?? '';
  }
  carOf(id?: string): Car | undefined {
    return this.cars.find((c) => c.driverId === id);
  }

  // ------------------------------------------------------------ décisions

  /** Applique une décision sur la piste (le calcul des réputations se fait dans decisions.ts) */
  applyDecision(incId: string, responsible: 'a' | 'b' | 'none', penalty: Penalty, auto = false) {
    const inc = this.incidents.find((i) => i.id === incId);
    if (!inc || (inc.status !== 'pending' && !auto)) return;
    inc.status = auto ? 'auto' : 'decided';
    inc.decision = { responsible, penalty, at: this.t };
    const target = this.carOf(responsible === 'a' ? inc.a : responsible === 'b' ? inc.b : undefined);
    if (target && penalty !== 'none') {
      if (penalty === 'p5' || penalty === 'p10') target.penaltyTime += penaltySeconds(penalty);
      if ((penalty === 'dt' || penalty === 'sg') && !this.isTimed()) target.serve.push(penalty);
      if (penalty === 'dsq') { target.status = 'dsq'; }
      if (penalty === 'position') {
        const victim = this.carOf(responsible === 'a' ? inc.b : inc.a);
        if (victim && target.dist > victim.dist) target.dist = victim.dist - 0.0015;
      }
      if (penalty === 'bw') this.post('feed.bw', { a: target.code }, 'warn');
    }
    this.post('feed.decision', { a: target?.code ?? this.codeOf(inc.a), p: penalty }, penalty === 'none' ? undefined : 'warn');
    if (target) this.radioMsg({ from: 'rc', key: 'radio.decision', params: { a: target.code, p: penalty }, kind: 'official', incidentId: inc.id });
  }

  defer(incId: string) {
    const inc = this.incidents.find((i) => i.id === incId);
    if (!inc || inc.status !== 'pending') return;
    inc.status = 'deferred';
    this.post('feed.deferred', { a: this.codeOf(inc.a) });
  }

  /** décision automatique (séance simulée) selon le style du directeur */
  /** décision de l'adjoint (séance support terminée avec un dossier encore ouvert) */
  deputyDecide(incId: string) {
    const inc = this.incidents.find((i) => i.id === incId);
    if (inc && (inc.status === 'pending' || inc.status === 'deferred') && inc.type !== 'crash') this.autoDecide(inc);
  }

  private autoDecide(inc: Incident) {
    const l = ladder(inc.type, this.cfg.rules);
    let idx = Math.max(0, l.indexOf(inc.truth.ideal));
    const style = this.cfg.style;
    if (style > 65 && this.rng.chance(0.4)) idx++;
    if (style < 35 && this.rng.chance(0.4)) idx--;
    if (this.rng.chance(0.15)) idx += this.rng.chance(0.5) ? 1 : -1;
    idx = clamp(idx, 0, l.length - 1);
    let resp = inc.truth.responsible;
    if (this.rng.chance(0.12)) resp = resp === 'a' && inc.b ? 'b' : 'a';
    const penalty = resp === 'none' ? 'none' : l[idx];
    this.applyDecision(inc.id, resp === 'none' ? 'none' : resp, resp === 'none' ? 'none' : penalty, true);
  }

  /** Demander leur version aux pilotes (preuve supplémentaire) */
  requestStatements(incId: string) {
    const inc = this.incidents.find((i) => i.id === incId);
    if (!inc || inc.viewed.statements) return;
    const s = statements(inc, this.rng);
    inc.evidence.driverStatementA = s.a;
    inc.evidence.driverStatementB = s.b;
    inc.viewed.statements = true;
    const ca = this.carOf(inc.a);
    if (ca) this.radioMsg({ from: ca.teamId, key: s.a, params: { a: ca.code }, kind: 'reply', incidentId: inc.id });
    const cb = this.carOf(inc.b);
    if (cb && s.b) this.radioMsg({ from: cb.teamId, key: s.b, params: { a: cb.code }, kind: 'reply', incidentId: inc.id });
  }

  answerRadio(msgId: string, key: 'radio.answer.noted' | 'radio.answer.investigating') {
    const m = this.radio.find((r) => r.id === msgId);
    if (!m || m.answered) return;
    m.answered = true;
    this.radioMsg({ from: 'rc', key, params: {}, kind: 'official', incidentId: m.incidentId });
  }

  /** messages officiels libres envoyés à une écurie */
  sendOfficial(teamId: string, key: string, params: Record<string, string | number> = {}) {
    this.radioMsg({ from: 'rc', key, params: { ...params, team: teamId }, kind: 'official' });
  }

  // ------------------------------------------------------------ direction de course IA (mode Manager)

  private aiRaceControl() {
    if (this.aiDeploy && this.t >= this.aiDeploy.at) {
      this.deploy(this.aiDeploy.level);
      this.aiDeploy = null;
    }
    for (const inc of this.incidents) {
      if (inc.type === 'crash' && inc.status === 'pending' && !inc.recovery && !this.aiDeploy) this.dispatchMarshals(inc.id, true);
      if (inc.status === 'pending' && inc.type !== 'crash' && inc.decideAt !== undefined && this.t >= inc.decideAt) this.stewardsDecide(inc);
    }
  }

  /** décision des commissaires IA, influencée par la plaidoirie et la relation avec l'écurie */
  stewardsDecide(inc: Incident) {
    const l = ladder(inc.type, this.cfg.rules);
    let idx = Math.max(0, l.indexOf(inc.truth.ideal));
    let resp = inc.truth.responsible;
    const err = STEWARD_ERR[this.cfg.difficulty];
    if (this.rng.chance(err)) idx += this.rng.chance(0.5) ? 1 : -1;
    if (inc.b && this.rng.chance(err * 0.4)) resp = resp === 'none' ? (this.rng.chance(0.5) ? 'a' : 'b') : this.rng.chance(0.5) ? 'none' : resp === 'a' ? 'b' : 'a';
    const plea = inc.plea;
    if (plea) {
      const accusedTeam = (r: 'a' | 'b' | 'none') => (r === 'a' ? this.carOf(inc.a)?.teamId : r === 'b' ? this.carOf(inc.b)?.teamId : undefined);
      const rel = this.cfg.stewardsRelation ?? 55;
      const credibility = clamp(0.45 + (rel - 55) / 150, 0.25, 0.7);
      if (plea.valid) {
        if (plea.side === 'defend' && accusedTeam(resp) === plea.teamId && this.rng.chance(credibility + 0.1)) {
          idx -= 1;
          if (idx <= 0) resp = 'none';
        } else if (plea.side === 'accuse' && this.rng.chance(credibility)) {
          if (resp === 'none' && inc.b) {
            // l'argument désigne le pilote adverse
            const mineIsA = this.carOf(inc.a)?.teamId === plea.teamId;
            resp = mineIsA ? 'b' : 'a';
            idx = Math.max(1, l.indexOf(inc.truth.ideal === 'none' ? (l[1] ?? 'warning') : inc.truth.ideal));
          } else if (accusedTeam(resp) !== plea.teamId) idx += 1;
        }
      } else if (plea.side === 'defend' && accusedTeam(resp) === plea.teamId && this.rng.chance(0.3)) {
        idx += 1; // argument contredit par les images : les commissaires se braquent
      }
    }
    idx = clamp(idx, 0, l.length - 1);
    if (resp !== 'none' && l[idx] === 'none') idx = Math.min(1, l.length - 1);
    const penalty = resp === 'none' ? 'none' : l[idx];
    this.applyDecision(inc.id, resp === 'none' ? 'none' : resp, penalty, true);
  }

  /** mode Manager : plaider auprès des commissaires avant leur décision */
  plead(incId: string, teamId: string, arg: string, valid: boolean, side: 'defend' | 'accuse') {
    const inc = this.incidents.find((i) => i.id === incId);
    if (!inc || inc.status !== 'pending' || inc.plea) return false;
    inc.plea = { teamId, arg, valid, side };
    this.radioMsg({ from: 'rc', key: 'radio.rc.pleaReceived', params: {}, kind: 'official', incidentId: inc.id });
    this.repEvents.push({ gauge: 'teams', delta: valid ? 0.6 : -1.5, key: valid ? 'cause.pleaFair' : 'cause.pleaFalse', mgr: true });
    // une plaidoirie relance un peu l'enquête
    if (inc.decideAt !== undefined) inc.decideAt = Math.max(inc.decideAt, this.t + 12);
    return true;
  }

  // ------------------------------------------------------------ ordres du mur des stands (mode Manager)

  setPace(id: string, pace: Pace) { const c = this.carOf(id); if (c) c.pace = pace; }
  setErs(id: string, ers: ErsMode) { const c = this.carOf(id); if (c) c.ers = ers; }
  /** rentrer au prochain passage (null = annuler) */
  /** F3 : une seule gomme sèche ; F2 : tendre et medium */
  allowedTyre(tyre: Tyre): Tyre {
    if (tyre === 'I' || tyre === 'W') return tyre;
    if (this.cfg.series === 'f3') return 'M';
    if (this.cfg.series === 'f2' && tyre === 'H') return 'M';
    return tyre;
  }
  /** gommes sèches disponibles dans la série */
  dryTyres(): Tyre[] {
    return this.cfg.series === 'f3' ? ['M'] : this.cfg.series === 'f2' ? ['S', 'M'] : ['S', 'M', 'H'];
  }

  boxCar(id: string, tyre: Tyre | null) {
    const c = this.carOf(id);
    if (!c || c.status !== 'run') return;
    c.box = tyre ? this.allowedTyre(tyre) : null;
    tyre = c.box;
    if (tyre) this.radioMsg({ from: `eng:${id}`, key: 'eng.boxConfirm', params: { a: c.code, tyre: `tyre.${tyre}` }, kind: 'info' });
  }
  setPlan(id: string, startTyre: Tyre, plan: { lap: number; tyre: Tyre }[]) {
    const c = this.carOf(id);
    if (!c) return;
    if (this.startPhase !== 'racing' || this.t === 0) { c.tyre = this.allowedTyre(startTyre); c.tyreAge = 0; c.wear = 0; }
    c.plan = plan.filter((p) => p.lap > 0 && p.lap < this.cfg.laps).map((p) => ({ ...p, tyre: this.allowedTyre(p.tyre) })).sort((a, b) => a.lap - b.lap);
    c.lapTime = this.lapTimeFor(c);
  }
  setOrder(id: string, order: Car['order']) { const c = this.carOf(id); if (c) c.order = order; }
  /** essais / qualifs : envoyer la voiture en piste pour une sortie de n tours lancés */
  sendOut(id: string, tyre: Tyre, laps: number) {
    const c = this.carOf(id);
    if (!c || c.status !== 'run' || !c.waiting || c.outSeg >= 0) return false;
    tyre = this.allowedTyre(tyre);
    c.tyre = tyre;
    c.tyreAge = 0;
    c.wear = 0;
    c.run = { laps: Math.max(1, laps), done: 0, tyre };
    c.waiting = false;
    c.hold = 3;
    return true;
  }
  /** rappeler la voiture au garage (fin de sortie au prochain passage) */
  callIn(id: string) {
    const c = this.carOf(id);
    if (c?.run) c.run.laps = Math.min(c.run.laps, c.run.done + 1);
  }

  /** messages de l'ingénieur (mode Manager) */
  private engineerLap(car: Car) {
    const life = TYRE[car.tyre].life;
    const say = (key: string, params: Record<string, string | number> = {}, once = key) => {
      const k = `${car.driverId}:${once}`;
      if (this.warned.has(k)) return;
      this.warned.add(k);
      this.radioMsg({ from: `eng:${car.driverId}`, key, params: { a: car.code, ...params }, kind: 'info' });
    };
    const wet = car.tyre === 'I' || car.tyre === 'W';
    if (car.wear > life * 0.85) say('eng.tyresGone', { n: Math.round(car.wear) }, `tyres${car.stops}`);
    if (car.battery < 10 && car.ers >= 2) say('eng.batteryLow', {}, `batt${car.lap >> 3}`);
    if (this.rain > 0.35 && !wet) say('eng.rainSlicks', {}, `rain${car.stops}`);
    if (this.rain < 0.12 && wet && car.tyreAge > 2) say('eng.dryWets', {}, `dry${car.stops}`);
    const next = car.plan[car.stops];
    if (next && next.lap - car.lap === 1) say('eng.boxNextLap', { tyre: `tyre.${next.tyre}` }, `plan${car.stops}`);
  }

  // ------------------------------------------------------------ mode Pilote : moments clés

  /** le joueur pilote en direct (en simulation, la voiture roule comme celles de l'IA) */
  get pilotLive(): boolean {
    return Boolean(this.cfg.pilotId) && !this.cfg.autoDecide;
  }
  pilotCar(): Car | undefined {
    return this.cfg.pilotId ? this.carOf(this.cfg.pilotId) : undefined;
  }
  private trait(car: Car, k: 'racecraft' | 'consistency' | 'wet' | 'tyres'): number {
    return car.traits?.[k] ?? 70;
  }
  /** un nouveau moment est-il possible ? (un à la fois, pas trop rapprochés) */
  private canMoment(kind: MomentKind, laps: number): boolean {
    if (!this.pilotLive || this.moment || this.finished) return false;
    const car = this.pilotCar();
    if (!car || car.status !== 'run') return false;
    const lap = this.cfg.circuit.baseLap * (this.cfg.paceFactor ?? 1);
    // attaque et défense partagent leur délai : un duel à la fois, pas une décision à chaque virage
    const last = kind === 'attack' || kind === 'defend' ? Math.max(this.momentAt.attack ?? -1e9, this.momentAt.defend ?? -1e9) : this.momentAt[kind] ?? -1e9;
    return this.t - this.lastMomentT > 35 && this.t - last > laps * lap;
  }
  private raise(m: Omit<Moment, 'id' | 't' | 'lap'>): boolean {
    if (!this.pilotLive || this.moment) return false;
    this.moment = { id: `mo${++this.momentSeq}`, t: this.t, lap: this.currentLap(), ...m };
    this.lastMomentT = this.t;
    this.momentAt[m.kind] = this.t;
    this.flagAttention('moment');
    return true;
  }
  private logMoment(kind: MomentKind, choice: string, outcome: string, params: Record<string, string | number> = {}, good?: boolean) {
    this.momentLog.unshift({ kind, choice, outcome, params, t: this.t, lap: this.currentLap(), good });
    if (this.momentLog.length > 60) this.momentLog.length = 60;
  }
  private pilotRep(gauge: 'fia' | 'fans' | 'teams' | 'drivers', delta: number, key: string, params: Record<string, string | number> = {}) {
    this.repEvents.push({ gauge, delta, key, params, mgr: true });
  }
  private passCar(car: Car, ahead: Car) {
    car.dist = ahead.dist + 0.0006;
    this.overtakes++;
    this.post('feed.overtake', { a: car.code, b: ahead.code });
  }
  private loseTime(car: Car, sec: number) {
    car.dist -= sec / Math.max(30, car.lapTime);
  }
  /** contact pendant un duel : renvoie vrai si un incident a bien été créé */
  private contact(a: Car, b: Car, kind: 'collision' | 'forcing'): boolean {
    const n = this.incidents.length;
    if (kind === 'collision') this.collision(a, b);
    else if (this.canSpawn()) this.addIncident('forcing', a, b, 1);
    return this.incidents.length > n;
  }

  /** duels de la voiture du joueur : true = un moment a été posé (ou le joueur patiente), pas de tentative automatique */
  private pilotDuel(car: Car, ahead: Car): boolean {
    const pid = this.cfg.pilotId;
    if (!pid || !this.pilotLive || this.isTimed() || car.lap < 1) return false;
    const mates = car.teamId === ahead.teamId;
    if (car.driverId === pid) {
      if (car.noAttackUntil > car.lap) return true;
      car.stuck++;
      if (car.stuck < 2) return false;
      if (mates && this.canMoment('askMate', 3)) { car.stuck = 0; return this.raiseAskMate(ahead); }
      if (!mates && this.canMoment('attack', 3)) { car.stuck = 0; return this.raiseAttack(car, ahead); }
      return false;
    }
    if (ahead.driverId === pid) {
      car.stuckOnPilot++;
      if (car.stuckOnPilot < 2) return false;
      if (mates) {
        if (car.mateHold > car.lap) return true;
        if (car.lapTime < ahead.lapTime - 0.15 && this.wantsSwap(car.lapTime - ahead.lapTime) && this.canMoment('teamOrder', 4)) { car.stuckOnPilot = 0; return this.raiseTeamOrder(car); }
        return false;
      }
      if (car.lapTime < ahead.lapTime - 0.05 && this.canMoment('defend', 3)) { car.stuckOnPilot = 0; return this.raiseDefend(car); }
    }
    return false;
  }

  /** consignes : l'écurie demande-t-elle au joueur de céder sa place à son coéquipier ? */
  private wantsSwap(delta: number): boolean {
    const role = this.cfg.pilotRole ?? 'equal';
    const pol = this.cfg.teamPolicy ?? 'equal';
    if (role === 'n1' || pol === 'me') return false;
    if (role === 'n2' || pol === 'mate') return true;
    if (pol === 'leader') return Boolean(this.cfg.mateLeads);
    return Boolean(this.cfg.mateLeads) || delta < -0.45;
  }

  private raiseStart() {
    const car = this.pilotCar();
    if (!car || car.status !== 'run') return;
    this.raise({
      kind: 'start', params: { pos: car.gridPos + 1 }, def: 'normal',
      choices: [{ id: 'safe', key: 'mo.c.start.safe', risk: 0 }, { id: 'normal', key: 'mo.c.start.normal', risk: 1 }, { id: 'attack', key: 'mo.c.start.attack', risk: 2 }]
    });
  }
  private raiseAttack(car: Car, ahead: Car): boolean {
    const drs = this.cfg.rules.drs && car.lap >= 2;
    return this.raise({
      kind: 'attack', other: ahead.driverId, def: 'slip',
      params: { b: ahead.code, pd: Math.round((ahead.lapTime - car.lapTime) * 10) / 10, drs: drs ? 1 : 0 },
      choices: [
        { id: 'dive', key: 'mo.c.attack.dive', risk: 2 },
        { id: 'slip', key: drs ? 'mo.c.attack.drs' : 'mo.c.attack.slip', risk: 1 },
        { id: 'pressure', key: 'mo.c.attack.pressure', risk: 0 },
        { id: 'hold', key: 'mo.c.attack.hold', risk: 0 }
      ]
    });
  }
  private raiseDefend(attacker: Car): boolean {
    const car = this.pilotCar()!;
    const choices: MomentChoice[] = [{ id: 'cover', key: 'mo.c.defend.cover', risk: 1 }, { id: 'hard', key: 'mo.c.defend.hard', risk: 2 }];
    if (this.hybrid && car.battery > 20) choices.push({ id: 'ers', key: 'mo.c.defend.ers', risk: 1 });
    choices.push({ id: 'let', key: 'mo.c.defend.let', risk: 0 });
    return this.raise({ kind: 'defend', other: attacker.driverId, def: 'cover', params: { b: attacker.code, pd: Math.round((car.lapTime - attacker.lapTime) * 10) / 10 }, choices });
  }
  private laterUsed = false;
  private raiseTeamOrder(mate: Car): boolean {
    const choices: MomentChoice[] = [{ id: 'obey', key: 'mo.c.team.obey', risk: 0 }];
    if (!this.laterUsed) choices.push({ id: 'later', key: 'mo.c.team.later', risk: 0 });
    choices.push({ id: 'refuse', key: 'mo.c.team.refuse', risk: 2 });
    return this.raise({ kind: 'teamOrder', other: mate.driverId, def: 'obey', params: { b: mate.code }, choices });
  }
  private raiseAskMate(mate: Car): boolean {
    return this.raise({
      kind: 'askMate', other: mate.driverId, def: 'wait', params: { b: mate.code },
      choices: [{ id: 'ask', key: 'mo.c.mate.ask', risk: 0 }, { id: 'attack', key: 'mo.c.mate.attack', risk: 3 }, { id: 'wait', key: 'mo.c.mate.wait', risk: 0 }]
    });
  }

  /** tour bouclé par la voiture du joueur (course) : annonce de l'arrêt, pneus en fin de vie */
  private pilotLap(car: Car) {
    if (car.manageUntil && car.lap >= car.manageUntil) { car.manageUntil = 0; car.pace = 1; }
    if (!this.pilotLive || car.box) return;
    const lapsLeft = this.cfg.laps - car.lap;
    const next = car.plan[car.stops];
    if (next && next.lap - car.lap === 1 && car.askedStop !== car.stops && lapsLeft > 2 && !this.moment) {
      car.askedStop = car.stops;
      const others = this.dryTyres().filter((ty) => ty !== next.tyre);
      this.raise({
        kind: 'pitCall', def: 'box', params: { tyre: `tyre.${next.tyre}`, lap: next.lap },
        choices: [{ id: 'box', key: 'mo.c.pit.box', risk: 0 }, { id: 'extend', key: 'mo.c.pit.extend', risk: 1 }, ...others.map((ty) => ({ id: `tyre:${ty}`, key: `mo.c.pit.${ty}`, risk: 0 as const }))]
      });
      return;
    }
    const life = TYRE[car.tyre].life;
    if (car.wear > life * 0.92 && (!next || next.lap - car.lap > 2) && lapsLeft > 4 && this.fixedStops !== 0 && this.canMoment('tyres', 5)) {
      this.raise({
        kind: 'tyres', def: 'box', params: { n: Math.round(car.wear) },
        choices: [{ id: 'box', key: 'mo.c.tyres.box', risk: 0 }, { id: 'manage', key: 'mo.c.tyres.manage', risk: 0 }, { id: 'push', key: 'mo.c.tyres.push', risk: 2 }]
      });
    }
  }

  /** qualifs : début d'un tour lancé de la voiture du joueur */
  private pilotPushLap(car: Car) {
    if (!this.pilotLive || (this.cfg.kind !== 'quali' && this.cfg.kind !== 'sq') || this.moment) return;
    const left = this.timeLeft();
    const seg = this.segmentInfo();
    const lastSeg = !seg || seg.index === seg.count - 1;
    const last = left < car.lapTime * 1.6 || (lastSeg && left < 200);
    if (last && this.t - (this.momentAt.qualiFinal ?? -1e9) > car.lapTime * 1.5) {
      this.raise({
        kind: 'qualiFinal', def: 'safe', params: { q: seg ? `Q${seg.index + 1}` : '' },
        choices: [{ id: 'max', key: 'mo.c.quali.max', risk: 2 }, { id: 'safe', key: 'mo.c.quali.safe', risk: 0 }]
      });
      return;
    }
    const slow = this.cars.filter((o) => o !== car && o.status === 'run' && o.hold <= 0 && (o.phase === 'out' || o.phase === 'in'));
    if (slow.length && this.rng.chance(0.3) && this.canMoment('qualiTraffic', 1.2)) {
      const o = this.rng.pick(slow);
      this.raise({
        kind: 'qualiTraffic', other: o.driverId, def: 'gap', params: { b: o.code },
        choices: [{ id: 'abort', key: 'mo.c.traffic.abort', risk: 0 }, { id: 'push', key: 'mo.c.traffic.push', risk: 1 }, { id: 'gap', key: 'mo.c.traffic.gap', risk: 0 }]
      });
    }
  }

  /** répondre au moment en cours */
  answerMoment(choiceId: string) {
    const m = this.moment;
    if (!m) return;
    if (!m.choices.some((ch) => ch.id === choiceId)) choiceId = m.def;
    this.moment = null;
    this.resolveMoment(m, choiceId);
  }

  private resolveMoment(m: Moment, choice: string) {
    const car = this.pilotCar();
    if (!car) return;
    const other = this.carOf(m.other);
    const rc = (this.trait(car, 'racecraft') - 70) / 100;
    const spect = this.cfg.circuit.spectacle;
    const drs = this.cfg.rules.drs && car.lap >= 2;
    const p = m.params;
    switch (m.kind) {
      case 'start': {
        this.launch = choice as 'safe' | 'normal' | 'attack';
        this.logMoment('start', choice, 'mo.out.startReady', {});
        return;
      }
      case 'attack': {
        if (!other || other.status !== 'run') return this.logMoment('attack', choice, 'mo.out.gone', p);
        const pd = other.lapTime - car.lapTime;
        const ers = this.hybrid && car.battery > 10 ? 0.06 : 0;
        if (choice === 'hold') {
          car.noAttackUntil = car.lap + 3;
          car.wear = Math.max(0, car.wear - 0.6);
          return this.logMoment('attack', choice, 'mo.out.hold', p);
        }
        let prob = 0;
        let risk = 0;
        if (choice === 'dive') { prob = 0.3 + pd * 0.35 + rc * 0.5 + spect * 0.2 + ers; risk = 0.1 * (1 + 2 * this.rain) * clamp(1 - rc * 1.5, 0.4, 1.6); }
        else if (choice === 'slip') { prob = 0.1 + pd * 0.45 + (drs ? 0.14 : 0.04) + spect * 0.14 + rc * 0.25 + ers; risk = 0.02 * (1 + this.rain); }
        else { prob = 0.06 + pd * 0.2 + (other.wear > TYRE[other.tyre].life * 0.8 ? 0.12 : 0) + (other.aggression > 1.2 ? 0.05 : 0); }
        prob = clamp(prob, 0.04, 0.85);
        if (this.hybrid && choice !== 'pressure') car.battery = Math.max(0, car.battery - 8);
        if (risk && this.rng.chance(risk) && this.contact(car, other, choice === 'dive' ? 'collision' : 'forcing')) {
          this.pilotRep('drivers', -0.6, 'cause.p.contact', { b: other.code });
          return this.logMoment('attack', choice, 'mo.out.contact', p, false);
        }
        if (this.rng.chance(prob)) {
          this.passCar(car, other);
          if (choice === 'dive') this.pilotRep('fans', 0.4, 'cause.p.bravePass', { b: other.code });
          return this.logMoment('attack', choice, 'mo.out.passed', p, true);
        }
        if (choice === 'dive') { this.loseTime(car, 0.6); car.wear += 0.5; }
        else if (choice === 'slip') this.loseTime(car, 0.15);
        return this.logMoment('attack', choice, choice === 'pressure' ? 'mo.out.pressure' : 'mo.out.failed', p, false);
      }
      case 'defend': {
        if (!other || other.status !== 'run') return this.logMoment('defend', choice, 'mo.out.gone', p);
        const pd = car.lapTime - other.lapTime; // > 0 : l'attaquant est plus rapide
        if (choice === 'let') {
          this.passCar(other, car);
          car.wear = Math.max(0, car.wear - 0.8);
          this.pilotRep('drivers', 0.2, 'cause.p.fairPlay', { b: other.code });
          return this.logMoment('defend', choice, 'mo.out.let', p);
        }
        let keep = 0;
        if (choice === 'cover') keep = 0.62 - pd * 0.35 + rc * 0.3 - (drs ? 0.1 : 0) - spect * 0.15;
        else if (choice === 'hard') keep = 0.82 - pd * 0.3 + rc * 0.2 - (drs ? 0.06 : 0);
        else { keep = 0.7 - pd * 0.3 + rc * 0.2; car.battery = Math.max(0, car.battery - 20); }
        keep = clamp(keep, 0.12, 0.93);
        if (choice === 'hard' && this.rng.chance(0.13 * (1 + this.rain)) && this.contact(car, other, this.rng.chance(0.3) ? 'collision' : 'forcing')) {
          this.pilotRep('drivers', -0.8, 'cause.p.hardDefence', { b: other.code });
          return this.logMoment('defend', choice, 'mo.out.contactDef', p, false);
        }
        if (choice === 'cover' && this.rng.chance(0.02) && this.contact(other, car, 'collision')) return this.logMoment('defend', choice, 'mo.out.contactDef', p, false);
        if (this.rng.chance(keep)) {
          other.lastAttempt = this.t + 6;
          this.loseTime(other, 0.2);
          this.pilotRep('fans', 0.2, 'cause.p.defended', { b: other.code });
          return this.logMoment('defend', choice, 'mo.out.held', p, true);
        }
        this.passCar(other, car);
        return this.logMoment('defend', choice, 'mo.out.lost', p, false);
      }
      case 'teamOrder': {
        if (!other || other.status !== 'run') return this.logMoment('teamOrder', choice, 'mo.out.gone', p);
        if (choice === 'obey') {
          this.passCar(other, car);
          this.pilotRep('fia', 1.2, 'cause.p.obeyed', { b: other.code });
          this.pilotRep('fans', -0.3, 'cause.p.obeyed', { b: other.code });
          this.pilotRel.mate += 4;
          return this.logMoment('teamOrder', choice, 'mo.out.obey', p);
        }
        if (choice === 'later') {
          this.laterUsed = true;
          this.momentAt.teamOrder = this.t - 2 * this.cfg.circuit.baseLap;
          this.pilotRep('fia', -0.3, 'cause.p.later', { b: other.code });
          return this.logMoment('teamOrder', choice, 'mo.out.later', p);
        }
        other.mateHold = other.lap + 5;
        this.pilotRep('fia', -2.5, 'cause.p.refused', { b: other.code });
        this.pilotRep('fans', 0.5, 'cause.p.refused', { b: other.code });
        this.pilotRel.mate -= 6;
        return this.logMoment('teamOrder', choice, 'mo.out.refuse', p);
      }
      case 'askMate': {
        if (!other || other.status !== 'run') return this.logMoment('askMate', choice, 'mo.out.gone', p);
        if (choice === 'wait') { car.noAttackUntil = car.lap + 3; return this.logMoment('askMate', choice, 'mo.out.hold', p); }
        if (choice === 'ask') {
          const role = this.cfg.pilotRole ?? 'equal';
          const pol = this.cfg.teamPolicy ?? 'equal';
          const ok = role === 'n1' || pol === 'me' ? 0.88 : role === 'n2' || pol === 'mate' ? 0.08 : pol === 'leader' && !this.cfg.mateLeads ? 0.7 : 0.4;
          if (this.rng.chance(ok)) {
            this.passCar(car, other);
            this.pilotRel.mate -= 2;
            return this.logMoment('askMate', choice, 'mo.out.mateYields', p, true);
          }
          this.pilotRel.mate -= 1;
          car.noAttackUntil = car.lap + 2;
          return this.logMoment('askMate', choice, 'mo.out.mateRefuses', p, false);
        }
        // attaquer son coéquipier : l'écurie déteste les accrochages entre ses deux voitures
        if (this.rng.chance(0.14) && this.contact(car, other, 'collision')) {
          this.pilotRep('fia', -4, 'cause.p.hitMate', { b: other.code });
          this.pilotRel.mate -= 8;
          return this.logMoment('askMate', choice, 'mo.out.contact', p, false);
        }
        if (this.rng.chance(clamp(0.32 + (other.lapTime - car.lapTime) * 0.4 + rc * 0.4, 0.05, 0.8))) {
          this.passCar(car, other);
          this.pilotRel.mate -= 3;
          this.pilotRep('fia', -0.5, 'cause.p.raceMate', { b: other.code });
          return this.logMoment('askMate', choice, 'mo.out.passed', p, true);
        }
        this.loseTime(car, 0.4);
        return this.logMoment('askMate', choice, 'mo.out.failed', p, false);
      }
      case 'pitCall': {
        const next = car.plan[car.stops];
        if (!next) return this.logMoment('pitCall', choice, 'mo.out.box', p);
        if (choice === 'extend') {
          next.lap = Math.min(this.cfg.laps - 2, next.lap + 3);
          car.askedStop = -1;
          return this.logMoment('pitCall', choice, 'mo.out.extend', p);
        }
        if (choice.startsWith('tyre:')) next.tyre = this.allowedTyre(choice.slice(5) as Tyre);
        return this.logMoment('pitCall', choice, 'mo.out.box', { tyre: `tyre.${next.tyre}` });
      }
      case 'scPit': {
        if (choice === 'box') {
          const next = car.plan[car.stops];
          const lapsLeft = this.cfg.laps - car.lap;
          car.box = this.allowedTyre(next?.tyre ?? (lapsLeft > 28 ? 'H' : lapsLeft > 14 ? 'M' : 'S'));
          return this.logMoment('scPit', choice, 'mo.out.scBox', { tyre: `tyre.${car.box}` });
        }
        return this.logMoment('scPit', choice, 'mo.out.stay', p);
      }
      case 'rain': {
        if (choice === 'wait') return this.logMoment('rain', choice, 'mo.out.waitRain', p);
        car.box = choice === 'wet' ? 'W' : 'I';
        return this.logMoment('rain', choice, 'mo.out.box', { tyre: `tyre.${car.box}` });
      }
      case 'dry': {
        if (choice === 'wait') return this.logMoment('dry', choice, 'mo.out.stay', p);
        const lapsLeft = this.cfg.laps - car.lap;
        car.box = this.allowedTyre(lapsLeft > 25 ? 'M' : 'S');
        return this.logMoment('dry', choice, 'mo.out.box', { tyre: `tyre.${car.box}` });
      }
      case 'tyres': {
        if (choice === 'box') {
          const next = car.plan[car.stops];
          const lapsLeft = this.cfg.laps - car.lap;
          car.box = this.allowedTyre(next?.tyre ?? (lapsLeft > 28 ? 'H' : lapsLeft > 14 ? 'M' : 'S'));
          return this.logMoment('tyres', choice, 'mo.out.box', { tyre: `tyre.${car.box}` });
        }
        if (choice === 'manage') { car.pace = 0; car.manageUntil = car.lap + 4; return this.logMoment('tyres', choice, 'mo.out.manage', p); }
        car.pace = Math.max(car.pace, 2) as Pace;
        return this.logMoment('tyres', choice, 'mo.out.push', p);
      }
      case 'mistake': {
        if (choice === 'wide') { this.loseTime(car, 2.4); return this.logMoment('mistake', choice, 'mo.out.wide', p); }
        if (choice === 'commit') { this.loseTime(car, 1); car.wear += 1.5; return this.logMoment('mistake', choice, 'mo.out.commit', p); }
        this.loseTime(car, 0.3);
        if (this.rng.chance(0.4) && this.canSpawn()) {
          car.strikes++;
          this.addIncident('track_limits', car, undefined, 2);
          return this.logMoment('mistake', choice, 'mo.out.cutInvestigated', p, false);
        }
        return this.logMoment('mistake', choice, 'mo.out.cutClean', p, true);
      }
      case 'qualiTraffic': {
        if (choice === 'abort') {
          car.lapValid = false;
          car.lapTime += 3;
          if (car.run) car.run.laps++;
          return this.logMoment('qualiTraffic', choice, 'mo.out.abort', p);
        }
        if (choice === 'gap') { car.lapTime += this.rng.range(0.15, 0.3); return this.logMoment('qualiTraffic', choice, 'mo.out.gap', p); }
        car.lapTime += this.rng.range(0.15, 0.6);
        if (other && this.rng.chance(0.3) && this.canSpawn()) this.addIncident('impeding', other, car, 1);
        return this.logMoment('qualiTraffic', choice, 'mo.out.pushTraffic', p);
      }
      case 'qualiFinal': {
        const cons = this.trait(car, 'consistency');
        if (choice === 'max') {
          if (this.rng.chance(clamp(0.22 - (cons - 70) / 200, 0.08, 0.35))) {
            if (this.rng.chance(0.5)) car.lapValid = false; else car.lapTime += 1.2;
            return this.logMoment('qualiFinal', choice, car.lapValid ? 'mo.out.maxSlow' : 'mo.out.maxDeleted', p, false);
          }
          car.lapTime -= this.rng.range(0.08, 0.3);
          return this.logMoment('qualiFinal', choice, 'mo.out.maxGood', p, true);
        }
        if (this.rng.chance(0.04)) { car.lapTime += 0.6; return this.logMoment('qualiFinal', choice, 'mo.out.maxSlow', p, false); }
        car.lapTime -= this.rng.range(0, 0.08);
        return this.logMoment('qualiFinal', choice, 'mo.out.safe', p);
      }
      case 'claim': {
        const inc = this.incidents.find((i) => i.id === m.incidentId);
        if (!inc || inc.status !== 'pending') return this.logMoment('claim', choice, 'mo.out.tooLate', p);
        const side = inc.a === car.driverId ? 'a' : 'b';
        const guilty = inc.truth.responsible === side;
        if (choice === 'complain') {
          this.plead(inc.id, car.teamId, 'arg.pilotClaim', !guilty && inc.truth.responsible !== 'none', 'accuse');
          this.pilotRep('drivers', guilty ? -0.8 : -0.2, 'cause.p.complained', p);
          return this.logMoment('claim', choice, 'mo.out.complain', p);
        }
        if (choice === 'apologise') {
          if (guilty) this.plead(inc.id, car.teamId, 'arg.pilotSorry', true, 'defend');
          this.pilotRep('drivers', 0.7, 'cause.p.apologised', p);
          return this.logMoment('claim', choice, 'mo.out.apologise', p);
        }
        if (choice === 'demand') {
          const otherGuilty = inc.truth.responsible !== 'none' && !guilty;
          this.plead(inc.id, car.teamId, 'arg.pilotDemand', otherGuilty, 'accuse');
          this.pilotRep('drivers', otherGuilty ? -0.1 : -0.6, 'cause.p.complained', p);
          return this.logMoment('claim', choice, 'mo.out.demand', p);
        }
        if (choice === 'calm') {
          this.pilotRep('drivers', 0.6, 'cause.p.calm', p);
          return this.logMoment('claim', choice, 'mo.out.calm', p);
        }
        return this.logMoment('claim', choice, 'mo.out.silent', p);
      }
    }
  }

  /** extinction des feux : effet du départ choisi par le joueur */
  private applyLaunch() {
    const car = this.pilotCar();
    const choice = this.launch;
    this.launch = null;
    if (!car || !choice || car.status !== 'run') return;
    const rc = (this.trait(car, 'racecraft') - 70) / 100;
    const mean = { safe: 0.1, normal: 0.5, attack: 1.3 }[choice] + rc * 2.5 + (car.gridPos >= 10 ? 0.4 : 0) + (this.rain > 0.5 ? (this.trait(car, 'wet') - 70) / 30 : 0);
    const sd = { safe: 0.7, normal: 1.1, attack: 1.7 }[choice];
    const n = this.cars.filter((c) => c.status === 'run').length;
    let gain = Math.round(this.rng.gauss(mean, sd));
    gain = clamp(gain, -4, Math.min(5, car.gridPos));
    gain = Math.max(gain, -(n - 1 - car.gridPos));
    const grid = [...this.cars].filter((c) => c.status === 'run').sort((a, b) => a.gridPos - b.gridPos);
    const risk = { safe: 0.01, normal: 0.035, attack: 0.09 }[choice] * (1 + 1.5 * this.rain) * clamp(1 - rc * 1.5, 0.5, 1.5);
    if (this.rng.chance(risk)) {
      const near = grid.find((o) => o !== car && Math.abs(o.gridPos - car.gridPos) <= 2);
      if (near && this.contact(car, near, 'collision')) {
        this.logMoment('start', choice, 'mo.out.startContact', { b: near.code }, false);
        return;
      }
    }
    if (gain !== 0) {
      const target = grid[clamp(car.gridPos - gain, 0, grid.length - 1)];
      const gap = GRID_GAP_M / this.track.lengthM;
      if (target && target !== car) car.dist = target.dist + (gain > 0 ? 0.4 : -0.4) * gap;
    }
    this.logMoment('start', choice, gain > 0 ? 'mo.out.gained' : gain < 0 ? 'mo.out.lostStart' : 'mo.out.sameStart', { n: Math.abs(gain) }, gain > 0);
  }

  // ------------------------------------------------------------ résultats

  results(points: number[], fastestLapPoint: boolean): SessionResultRow[] {
    const timed = this.isTimed();
    if (timed) {
      return this.order().map((c, i) => ({
        driverId: c.driverId, teamId: c.teamId, pos: i + 1, laps: c.lap, time: c.bestLap, penalty: 0,
        status: c.status === 'dsq' ? 'dsq' : 'ok', points: 0, bestLap: c.bestLap
      }));
    }
    const leaderT = Math.min(...this.cars.filter((c) => c.status === 'fin').map((c) => c.finishT), Infinity);
    const rows: SessionResultRow[] = this.cars.map((c) => ({
      driverId: c.driverId, teamId: c.teamId, pos: 0,
      laps: c.status === 'fin' ? c.lap : Math.max(0, Math.floor(c.dist)),
      time: c.status === 'fin' ? c.finishT : this.t + (1 - (c.dist % 1)) * c.lapTime,
      penalty: c.penaltyTime,
      status: c.status === 'dsq' ? 'dsq' : c.status === 'out' ? 'dnf' : 'ok',
      points: 0, bestLap: c.bestLap
    }));
    void leaderT;
    return classify(rows, points, fastestLapPoint);
  }

  /** séance simulée jusqu'au bout (ou jusqu'à une interruption) */
  runToEnd(maxSeconds = 20000) {
    if (this.moment) this.answerMoment(this.moment.def);
    if (this.startPhase !== 'racing') this.skipStart();
    let guard = 0;
    while (!this.finished && !this.interrupt && guard < maxSeconds / STEP) {
      this.tick(STEP);
      guard++;
    }
  }

  /** passe directement au départ (séance simulée) */
  skipStart() {
    if (this.question?.kind === 'abort') this.answerAbort(true);
    if (this.startPhase !== 'racing') { for (const c of this.cars) if (c.status === 'run') c.dist = c.slot; this.beginRacing(); }
  }

  unansweredComplaints(): number {
    return this.radio.filter((r) => r.kind === 'complaint' && !r.answered).length;
  }
}
