import { it, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { primeData, loadCircuits } from '../../src/world/data';
import { newCareer, afterRace, endSeason, seasonOver, sortedStandings } from '../../src/world/career';
import { makeSession, finishSession, sessionsFor } from '../../src/engine/weekend';
import { ladder } from '../../src/world/rules';
import { applyDecisionEffects } from '../../src/engine/decisions';
import { Rng } from '../../src/lib/rng';
import type { Career, DataSeason, Penalty } from '../../src/types';

const dir = 'tests/fixtures/data';
const read = (p: string) => JSON.parse(readFileSync(`${dir}/${p}`, 'utf8'));
beforeAll(() => {
  const index = read('index.json');
  primeData(index, index.years.map((y: number) => read(`seasons/${y}.json`)), read('circuits.json'));
});
const character = { first: 'Max', last: 'Test', nationality: 'French', age: 40, avatar: 0, background: 'juriste' as const, style: 50 };
const PENS: Penalty[] = ['none', 'warning', 'p5', 'p10', 'dt'];

async function season(diff: Career['difficulty'], acc: number, label: string) {
  const rng = new Rng(99);
  const c = await newCareer({ year: 2026, difficulty: diff, character, seed: 5 });
  const circuits = await loadCircuits();
  const st = { incidents: {} as Record<string, number>, perSession: {} as Record<string, number[]>, neutral: 0, crashes: 0, overtakes: 0, leadChanges: 0, mailsChoice: 0, mails: 0, complaints: 0, fired: false, raceMin: [] as number[], repMin: 100, neutralShare: [] as number[] };
  while (!seasonOver(c) && !c.fired) {
    const ev = c.calendar[c.round];
    const mails0 = c.mails.length;
    for (const kind of sessionsFor(c, c.round)) {
      const s = makeSession(c, c.round, kind, circuits[ev.circuitId], false);
      s.startFormation();
      let lastLeader = '';
      let guard = 0;
      while (!s.finished && guard++ < 60000) {
        s.step(1);
        const L = s.order()[0]?.driverId;
        if (kind === 'race' && s.startPhase === 'racing' && L !== lastLeader) { if (lastLeader) st.leadChanges++; lastLeader = L; }
        for (const inc of s.pendingIncidents()) {
          const good = rng.chance(acc);
          const who = good ? inc.truth.responsible : rng.pick(['a', 'b', 'none'] as const);
          const lad = ladder(inc.type, c.rules);
          const ix = Math.max(0, lad.indexOf(inc.truth.ideal));
          const near = lad[Math.max(0, Math.min(lad.length - 1, ix + (rng.chance(0.5) ? 1 : -1)))];
          const pen = good ? inc.truth.ideal : rng.chance(0.6) ? near : rng.pick(PENS);
          s.applyDecision(inc.id, who, pen);
          applyDecisionEffects(c, inc, who, pen);
        }
        if (s.neutral && !s.neutral.resolved) { st.neutral++; s.deploy(s.effectiveNeed(s.neutral.need)); }
        for (const inc of s.interventions()) s.dispatchMarshals(inc.id);
        if (s.question?.kind === 'extend') s.answerExtend(true);
        if (s.question?.kind === 'abort') s.answerAbort(true);
      }
      (st.perSession[kind] ??= []).push(s.incidents.filter((i) => i.type !== 'crash').length);
      for (const i of s.incidents) st.incidents[i.type] = (st.incidents[i.type] ?? 0) + 1;
      st.crashes += s.incidents.filter((i) => i.type === 'crash').length;
      if (kind === 'race') st.overtakes += s.overtakes;
      if (kind === 'race') st.neutralShare.push(s.neutralTime / Math.max(1, s.t));
      if (kind === 'race') st.raceMin.push(Math.round(s.t / 60));
      finishSession(c, c.round, s);
    }
    await afterRace(c);
    const newMails = c.mails.slice(0, c.mails.length - mails0);
    st.mails += c.mails.length - mails0;
    st.mailsChoice += c.mails.filter((m) => m.choices?.length && !m.chosen).length;
    st.complaints += c.complaints.filter((x) => x.status === 'open').length;
    // traite les plaintes au hasard pour avancer
    for (const x of c.complaints) if (x.status === 'open') x.status = 'maintained';
    void newMails;
    const r = c.reputation;
    st.repMin = Math.min(st.repMin, r.fia, r.fans, r.teams, r.drivers);
  }
  const champ = sortedStandings ? (sortedStandings as any)(c, 'teams')?.slice?.(0, 3) : null;
  const avg = (a: number[]) => (a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(1);
  console.log(`\n=== ${label} (${diff}, ${Math.round(acc * 100)} % de bonnes décisions) ===`);
  console.log('manches jouées', c.round, '| licencié', c.fired ?? false, '| réputation fin', JSON.stringify({ fia: Math.round(c.reputation.fia), fans: Math.round(c.reputation.fans), ecuries: Math.round(c.reputation.teams), pilotes: Math.round(c.reputation.drivers) }), '| min', Math.round(st.repMin));
  console.log('incidents à juger par séance (moy.)', Object.fromEntries(Object.entries(st.perSession).map(([k, v]) => [k, avg(v)])));
  console.log('types', JSON.stringify(st.incidents), '| neutralisations', st.neutral, '| accidents', st.crashes);
  console.log('dépassements/course', (st.overtakes / c.round).toFixed(1), '| changements de leader/course', (st.leadChanges / c.round).toFixed(1), '| durée course (min de jeu)', avg(st.raceMin));
  console.log('part de course neutralisée', avg(st.neutralShare.map((x) => x * 100)), '%');
  console.log('mails/manche', (st.mails / c.round).toFixed(1), '| plaintes ouvertes cumulées', st.complaints);
  console.log('podium constructeurs', JSON.stringify(champ));
}

it('playtest', async () => {
  await season('moyen', 1, 'Joueur parfait');
  await season('moyen', 0.6, 'Joueur moyen');
  await season('realite', 0.6, 'Joueur moyen');
  await season('realite', 0.75, 'Joueur appliqué');
  await season('facile', 0.35, 'Débutant qui devine');
}, 600000);
