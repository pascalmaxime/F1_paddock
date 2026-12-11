import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../src/world/data';
import { newCareer, afterRace, endSeason, seasonOver, sortedStandings } from '../src/world/career';
import { makeSession, finishSession, sessionsFor, simulateSession } from '../src/engine/weekend';
import { applyDecisionEffects } from '../src/engine/decisions';
import { resolveComplaint, hearAppeal, playerArgumentOptions } from '../src/world/complaints';
import { submitRegulation, teamStances } from '../src/world/regulation';
import { defaultRegulation, projectRegulation, ladder } from '../src/world/rules';
import { chooseMail } from '../src/world/mails';
import { offerHandler, derogationHandler, newTeamHandler } from '../src/world/fictional';
import type { Career, DataSeason } from '../src/types';

const dir = 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));

beforeAll(() => {
  const index = read('index.json');
  const seasons: DataSeason[] = index.years.map((y: number) => read(`seasons/${y}.json`));
  primeData(index, seasons, read('circuits.json'));
});

const character = { first: 'Max', last: 'Test', nationality: 'French', age: 40, avatar: 0, background: 'juriste' as const, style: 50 };

async function playWeekend(c: Career, interactive: boolean) {
  const circuits = await loadCircuits();
  const ev = c.calendar[c.round];
  const circuit = circuits[ev.circuitId];
  for (const kind of sessionsFor(c, c.round)) {
    if (!interactive) {
      const { session, rows } = simulateSession(c, c.round, kind, circuit);
      if (!rows) {
        // interruption (incident grave) : le « joueur » tranche puis on continue
        session.interrupt = false;
        for (const inc of session.pendingIncidents()) {
          session.applyDecision(inc.id, inc.truth.responsible, inc.truth.ideal);
          applyDecisionEffects(c, inc, inc.truth.responsible, inc.truth.ideal);
        }
        if (session.neutral && !session.neutral.resolved) session.deploy(session.effectiveNeed(session.neutral.need));
        session.runToEnd();
        finishSession(c, c.round, session);
      }
      continue;
    }
    const s = makeSession(c, c.round, kind, circuit, false);
    s.startFormation();
    let guard = 0;
    while (!s.finished && guard++ < 40000) {
      s.step(1);
      for (const inc of s.pendingIncidents()) {
        s.applyDecision(inc.id, inc.truth.responsible, inc.truth.ideal);
        applyDecisionEffects(c, inc, inc.truth.responsible, inc.truth.ideal);
      }
      if (s.neutral && !s.neutral.resolved) s.deploy(s.effectiveNeed(s.neutral.need));
      for (const inc of s.interventions()) s.dispatchMarshals(inc.id);
      if (s.question?.kind === 'extend') s.answerExtend(true);
      if (s.question?.kind === 'abort') s.answerAbort(true);
    }
    expect(s.finished).toBe(true);
    finishSession(c, c.round, s);
  }
  await afterRace(c);
}

describe('carrière et moteur', () => {
  it('crée une carrière réelle avec calendrier, écuries et pilotes', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 42 });
    expect(c.calendar.length).toBe(12);
    expect(Object.keys(c.teams)).toContain('cadillac');
    expect(Object.values(c.lineup).flat().length).toBe(22);
    expect(c.mails.length).toBeGreaterThan(0);
    expect(c.rules.vsc).toBe(true);
  });

  it('joue une course décision par décision : course terminée, points cohérents', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 7 });
    await playWeekend(c, true);
    const ev = c.calendar[0];
    expect(ev.status).toBe('done');
    expect(ev.result?.length).toBe(22);
    const total = Object.values(c.standings.drivers).reduce((s, v) => s + v, 0);
    expect(total).toBeGreaterThanOrEqual(101);
    expect(c.round).toBe(1);
    expect(c.log.length).toBeGreaterThan(0);
  });

  it('nombre d’incidents raisonnable selon la difficulté', async () => {
    const counts: Record<string, number> = {};
    for (const d of ['exploration', 'moyen', 'realite'] as const) {
      const c = await newCareer({ year: 2026, difficulty: d, character, seed: 99 });
      const circuits = await loadCircuits();
      let n = 0;
      for (let r = 0; r < 4; r++) {
        const s = makeSession(c, r, 'race', circuits[c.calendar[r].circuitId], true);
        s.runToEnd();
        if (s.interrupt) { s.interrupt = false; s.runToEnd(); }
        n += s.incidents.length;
      }
      counts[d] = n / 4;
    }
    console.log('incidents moyens par course', counts);
    expect(counts.exploration).toBeLessThan(counts.realite + 0.01);
    expect(counts.moyen).toBeGreaterThan(1);
    expect(counts.moyen).toBeLessThan(25);
  });

  it('enchaîne une saison réelle puis une saison fictive (2026 → 2027)', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'facile', character, seed: 3 });
    // on place la carrière à la fin de la saison 2026
    while (!seasonOver(c)) await playWeekend(c, false);
    expect(sortedStandings(c.standings.drivers)[0][1]).toBeGreaterThan(0);
    // offres de circuits pour 2027
    const offerMail = c.mails.find((m) => m.action?.type === 'offer');
    expect(offerMail).toBeTruthy();
    chooseMail(c, offerMail!.id, 'accept', { offer: offerHandler, derogation: derogationHandler, newteam: newTeamHandler });
    await endSeason(c);
    expect(c.year).toBe(2027);
    expect(c.real).toBe(false);
    expect(c.calendar.length).toBeGreaterThanOrEqual(12);
    expect(c.calendar.every((e) => e.date.startsWith('2027-'))).toBe(true);
    const seats = Object.values(c.lineup).flat();
    expect(seats.length).toBeGreaterThanOrEqual(18);
    expect(new Set(seats).size).toBe(seats.length);
    await playWeekend(c, false);
    expect(c.calendar[0].status).toBe('done');
  });

  it('plaintes, appels et réglementation', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'realite', character, seed: 11 });
    const circuits = await loadCircuits();
    const s = makeSession(c, 0, 'race', circuits[c.calendar[0].circuitId], false);
    // le joueur se trompe volontairement sur tous les incidents
    let guard = 0;
    while (!s.finished && guard++ < 40000) {
      s.step(1);
      for (const inc of s.pendingIncidents()) {
        const l = ladder(inc.type, c.rules);
        const wrong = l[l.length - 1];
        const resp = inc.b ? (inc.truth.responsible === 'a' ? 'b' : 'a') : 'a';
        s.applyDecision(inc.id, resp, wrong);
        applyDecisionEffects(c, inc, resp, wrong);
      }
      if (s.neutral && !s.neutral.resolved) s.deploy(3);
    }
    const fiaBefore = c.reputation.fia;
    finishSession(c, 0, s);
    await afterRace(c);
    expect(c.reputation.fia).toBeLessThanOrEqual(fiaBefore + 5);
    for (const cpl of c.complaints.filter((x) => x.status === 'open')) resolveComplaint(c, cpl.id, 'maintain');
    for (const ap of c.appeals.filter((a) => a.status === 'scheduled')) {
      const cpl = c.complaints.find((x) => x.id === ap.complaintId)!;
      const opts = playerArgumentOptions(cpl.incident).map((o) => o.key).slice(0, 2);
      expect(['won', 'lost']).toContain(hearAppeal(c, ap.id, opts));
    }
    const reg = defaultRegulation(2027);
    reg.engine = 'V10';
    reg.intake = 'atmo';
    const proj = projectRegulation(reg);
    expect(proj.power).toBeGreaterThan(600);
    const stances = teamStances(c, 'new', reg);
    expect(Object.keys(stances).length).toBe(11);
    const p = submitRegulation(c, 'new', reg, true);
    expect(p.effectiveYear).toBe(2028);
  });
});

describe('sauvegarde', () => {
  it('une carrière de 4 saisons reste légère (localStorage / base)', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'exploration', character, seed: 11 });
    for (let season = 0; season < 4; season++) {
      while (!seasonOver(c)) await playWeekend(c, false);
      await endSeason(c);
    }
    const size = JSON.stringify(c).length;
    console.log(`taille de la sauvegarde après 4 saisons : ${(size / 1024).toFixed(0)} Ko`);
    expect(size).toBeLessThan(1_500_000);
  }, 120000);
});

describe('accidents', () => {
  it('neutralisation + commissaires : la piste est dégagée et la course reprend', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 3 });
    const circuits = await loadCircuits();
    const s = makeSession(c, 0, 'race', circuits[c.calendar[0].circuitId], false);
    s.skipStart();
    s.step(120);
    const victim = s.cars[5];
    (s as unknown as { crash(car: unknown): void }).crash(victim);
    const inc = s.interventions()[0];
    expect(inc).toBeTruthy();
    expect(s.pendingIncidents().includes(inc)).toBe(false);
    s.deploy(3);
    s.step(30);
    expect(s.flag).toBe('sc');
    s.step(400);
    expect(s.flag).toBe('sc'); // tant que la voiture est en piste, le safety car reste
    s.dispatchMarshals(inc.id);
    expect(inc.recovery).toBeTruthy();
    s.step(120);
    expect(inc.status).toBe('cleared');
    s.step(600);
    expect(s.flag).toBe('green');
    expect(s.repEvents.some((e) => e.key === 'cause.marshalsUnsafe' || e.key === 'cause.restartTooEarly')).toBe(false);
  });
  it('relancer avant la fin de l’intervention coûte de la réputation', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 4 });
    const circuits = await loadCircuits();
    const s = makeSession(c, 0, 'race', circuits[c.calendar[0].circuitId], false);
    s.skipStart();
    s.step(100);
    (s as unknown as { crash(car: unknown): void }).crash(s.cars[3]);
    s.deploy(2);
    s.step(10);
    s.endNeutral();
    expect(s.repEvents.some((e) => e.key === 'cause.restartTooEarly')).toBe(true);
  });
});

describe('procédure de départ', () => {
  it('grille → tour de formation → feux → course, sans compter de tour', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 21 });
    const circuits = await loadCircuits();
    const s = makeSession(c, 0, 'race', circuits[c.calendar[0].circuitId], false);
    expect(s.startPhase).toBe('grid');
    s.step(5);
    expect(s.t).toBe(0); // rien ne bouge tant que le tour de formation n'est pas lancé
    s.startFormation();
    expect(s.startPhase).toBe('formation');
    let guard = 0;
    while (s.startPhase === 'formation' && guard++ < 4000) {
      s.step(0.5);
      if (s.question?.kind === 'abort') s.answerAbort(true);
    }
    expect(s.startPhase).toBe('lights');
    expect(s.cars.every((x) => x.lap === 0)).toBe(true);
    let maxLights = 0;
    guard = 0;
    while (s.startPhase === 'lights' && guard++ < 100) { s.step(0.25); maxLights = Math.max(maxLights, s.lights); }
    expect(maxLights).toBe(5);
    expect(s.startPhase).toBe('racing');
    expect(s.order()[0].gridPos).toBe(0);
  });
  it('voiture calée : avorter relance un tour de formation et raccourcit la course', async () => {
    const c = await newCareer({ year: 2026, difficulty: 'moyen', character, seed: 22 });
    const circuits = await loadCircuits();
    const s = makeSession(c, 0, 'race', circuits[c.calendar[0].circuitId], false);
    const laps = s.cfg.laps;
    // on force une voiture calée
    (s as unknown as { stallId: string }).stallId = s.cars[6].driverId;
    s.startFormation();
    let guard = 0;
    while (!s.question && guard++ < 4000) s.step(0.5);
    expect(s.question?.kind).toBe('abort');
    s.answerAbort(true);
    expect(s.cfg.laps).toBe(laps - 1);
    expect(s.formationLaps).toBe(2);
    expect(s.repEvents.some((e) => e.key === 'cause.abortGood')).toBe(true);
  });
  it('départ volé : la sanction juste dépend du déplacement visible', async () => {
    const { makeIncident } = await import('../src/engine/incidents');
    const { Rng } = await import('../src/lib/rng');
    const { rulesFor } = await import('../src/world/rules');
    for (let seed = 1; seed < 60; seed++) {
      const inc = makeIncident({ session: 'race', type: 'jump_start', t: 0, lap: 1, corner: 1, a: 'x', severity: 1 }, rulesFor(2026), 'moyen', new Rng(seed));
      if (inc.truth.responsible === 'a') expect(inc.truth.ideal).toBe((inc.evidence.moved ?? 0) >= 50 ? 'p10' : 'p5');
      else expect(inc.evidence.reaction! > 0).toBe(true);
    }
  });
});
