<script lang="ts">
  // Week-end de course : les séances de toutes les séries présentes, dans l'ordre du programme
  // (F3, F2 puis F1 chaque jour). Le directeur dirige ou confie les séances support à son adjoint ;
  // le manager vit les séances de sa série, les autres tournent en arrière-plan.
  import { onMount } from 'svelte';
  import { career, screen, settings, touch, saveCareer } from '../stores';
  import { t } from '../i18n';
  import { circuitsSync } from '../world/data';
  import { playerSchedule, slotDone, makeSeriesSession, simulateSeriesSession, finishSession, type WeekendSlot } from '../engine/weekend';
  import { afterRace, driverName, seasonOver } from '../world/career';
  import { activeSession, lastResults } from './session/active';
  import { fmtLap } from '../lib/util';
  import { sfx } from '../lib/sound';
  import { isManager, ensureSetup, estimatedConfidence, playerSeries, fmtM } from '../world/manager';
  import { canAppeal, appealDecision, appealFee } from '../world/stewards';
  import { seriesName, SERIES_COLOR, hostsSeries, rosterOf, feederRules, feederLaps } from '../world/feeder';
  import type { FeederId, SeriesId, SessionResultRow } from '../types';
  import SetupPanel from './manager/SetupPanel.svelte';
  import { isPilot, pilotSetup, startPilotWeekend } from '../world/pilot';
  import { resolveDueVotes } from '../world/teamVotes';

  const c = $derived($career!);
  const roundIdx = $derived(c.weekend?.round ?? c.round);
  const ev = $derived(c.calendar[roundIdx]);
  const circ = $derived(circuitsSync()[ev?.circuitId ?? '']);
  const mgr = $derived(isManager(c) ? c.manager! : null);
  const pil = $derived(isPilot(c) ? c.pilot! : null);
  /** joueur d'une écurie ou pilote : il ne vit que les séances de sa série */
  const player = $derived(Boolean(mgr || pil));
  const mySeries: SeriesId = $derived(mgr ? playerSeries(c) : pil ? pil.series : 'f1');
  const sched = $derived.by(() => { void $career; return playerSchedule(c, roundIdx); });
  const next = $derived(sched.find((s) => !slotDone(c, s)));
  const started = $derived(sched.some((s) => slotDone(c, s)));
  /** directeur : la course de F1 ; manager : la course principale de sa série */
  const finalDone = $derived(player ? sched.length > 0 && !next : Boolean(c.weekend?.done.includes('race')));
  const idle = $derived(player && sched.length === 0);
  let busy = $state(false);
  const myIds = $derived(mgr && !mgr.unemployed ? rosterOf(c, mgr.teamId) : pil && !pil.free ? [pil.driverId] : []);
  const setupStore = $derived(mgr ? mgr.setup : pil ? pil.setup : {});
  const myColor = $derived(mgr ? c.teams[mgr.teamId]?.color : pil ? c.teams[pil.teamId]?.color : undefined);
  let showSetup = $state(false);
  // les réglages du week-end existent avant l'affichage (pas de création pendant le rendu)
  if (isManager(c) && !c.manager!.unemployed && sched.length) for (const id of rosterOf(c, c.manager!.teamId)) ensureSetup(c, id, c.weekend?.round ?? c.round);
  // mode Pilote : la semaine qui précède produit ses effets, les décisions de l'écurie échues sont tranchées
  if (isPilot(c) && !c.pilot!.free && sched.length) {
    const r = c.weekend?.round ?? c.round;
    startPilotWeekend(c, r);
    resolveDueVotes(c, r);
    pilotSetup(c, r);
  }
  const setupLocked = $derived(sched.some((s) => slotDone(c, s) && s.kind !== 'fp1' && s.kind !== 'fp2' && s.kind !== 'fp3'));
  const review = $derived(mgr?.review && mgr.review.roundIdx === roundIdx ? mgr.review.incidents : []);
  let appealMsg: Record<string, string> = $state({});
  const DAYS = ['wk.day.fri', 'wk.day.sat', 'wk.day.sun'];
  const days = $derived([0, 1, 2].map((d) => sched.filter((s) => s.day === d)).filter((l) => l.length));

  function appeal(id: string) {
    const inc = review.find((i) => i.id === id);
    if (!inc) return;
    const r = appealDecision(c, roundIdx, inc);
    appealMsg[id] = r.won ? $t('wk.appealWon', { p: `pen.${r.to}` }) : $t('wk.appealLost');
    sfx.decision();
    touch();
  }

  const isFeeder = (s: SeriesId): s is FeederId => s !== 'f1';
  const delegated = (s: SeriesId) => !player && isFeeder(s) && Boolean(c.feeder?.delegate[s]);
  const label = (sl: WeekendSlot) => $t(sl.series === 'f1' ? `session.${sl.kind}` : `session.f.${sl.kind}`);
  const sname = (s: SeriesId) => seriesName(s, c.year);

  function play(sl: WeekendSlot) {
    sfx.click();
    c.weekend ??= { round: roundIdx, done: [] };
    const s = makeSeriesSession(c, roundIdx, sl.series, sl.kind, circ, false);
    activeSession.set({ session: s, kind: sl.kind, roundIdx, resumedFromSim: false, series: sl.series });
    screen.set('session');
  }

  async function simulate(sl: WeekendSlot, chain = true) {
    busy = true;
    c.weekend ??= { round: roundIdx, done: [] };
    await new Promise((r) => setTimeout(r, 30));
    // F2 / F3 en mode Directeur : l'adjoint dirige (jamais d'interruption)
    const res = simulateSeriesSession(c, roundIdx, sl.series, sl.kind, circ, { delegated: !player && isFeeder(sl.series) });
    if (typeof location !== 'undefined' && location.search.includes('debug')) (window as unknown as { __lastSim: unknown }).__lastSim = res.session;
    if (!res.rows) {
      // incident grave : le joueur reprend la main en direct
      activeSession.set({ session: res.session, kind: sl.kind, roundIdx, resumedFromSim: true, series: sl.series });
      busy = false;
      sfx.incident();
      screen.set('session');
      return;
    }
    lastResults.update((r) => ({ ...r, [sl.key]: res.rows! }));
    touch();
    busy = false;
    if (chain) await runDelegated();
  }

  /** séances support confiées à l'adjoint : elles s'enchaînent toutes seules */
  let chaining = false;
  async function runDelegated() {
    if (chaining) return;
    chaining = true;
    try {
      let guard = 0;
      while (guard++ < 12) {
        const n = playerSchedule(c, roundIdx).find((s) => !slotDone(c, s));
        if (!n || !delegated(n.series)) break;
        await simulate(n, false);
      }
    } finally {
      chaining = false;
    }
  }
  onMount(() => { void runDelegated(); });

  function toggleDelegate(s: FeederId) {
    if (!c.feeder) return;
    c.feeder.delegate[s] = !c.feeder.delegate[s];
    touch();
    void runDelegated();
  }

  async function backToHub() {
    busy = true;
    await afterRace(c);
    lastResults.set({});
    touch();
    await saveCareer();
    busy = false;
    if (c.fired) screen.set('fired');
    else screen.set(seasonOver(c) ? 'seasonEnd' : 'hub');
  }

  /** résultats affichés : séance de la session en cours ou enregistrés */
  function rowsOf(sl: WeekendSlot): SessionResultRow[] {
    const live = $lastResults[sl.key] ?? (sl.series === 'f1' ? $lastResults[sl.kind] : undefined);
    if (live) return live;
    if (sl.series === 'f1') return (sl.kind === 'race' ? ev?.result : sl.kind === 'sprint' ? ev?.sprintResult : undefined) ?? [];
    const r = c.feeder?.[sl.series].results[String(roundIdx)];
    return (sl.kind === 'race' ? r?.feature : sl.kind === 'sprint' ? r?.sprint : undefined) ?? [];
  }
  const top = (sl: WeekendSlot) => rowsOf(sl).slice(0, 3);
  const isPractice = (sl: WeekendSlot) => sl.kind.startsWith('fp');
  const isRace = (sl: WeekendSlot) => sl.kind === 'race' || sl.kind === 'sprint';
  const finalRows = $derived.by(() => {
    void $career;
    if (player && mySeries !== 'f1') return c.feeder?.[mySeries].results[String(roundIdx)]?.feature ?? [];
    return ev?.result ?? [];
  });
  const otherSeries = $derived((['f2', 'f3'] as FeederId[]).filter((s) => hostsSeries(c, s, roundIdx)));
  const ptsInfo = $derived(mySeries !== 'f1' ? feederRules(c, mySeries) : null);
</script>

{#if ev}
  <main class="wk">
    <header class="row wrap">
      <button class="btn btn-sm" onclick={() => screen.set('hub')} disabled={busy || (started && !finalDone)}>{$t('common.back')}</button>
      <div class="col tight grow">
        <span class="dim">{$t('wk.round', { n: ev.round, total: c.calendar.length, year: c.year })}</span>
        <h1>{ev.name}</h1>
        <span class="muted">{circ?.name} · {$t(`circuit.${circ?.type ?? 'permanent'}`)} · {mySeries === 'f1' ? `${ev.laps} ${$t('common.laps')}` : $t('wk.feederLaps', { s: sname(mySeries), a: feederLaps(circ, mySeries, 'sprint'), b: feederLaps(circ, mySeries, 'race') })}{ev.sprint && mySeries === 'f1' ? ` · ${$t('home.sprintWeekend')}` : ''}</span>
        <span class="row wrap series">
          <span class="stag" style="--sc: {SERIES_COLOR.f1}">F1</span>
          {#each otherSeries as s}<span class="stag" style="--sc: {SERIES_COLOR[s]}">{sname(s)}</span>{/each}
        </span>
      </div>
      {#if !player && otherSeries.length}
        <div class="col tight deleg">
          <span class="card-title">{$t('wk.deputy')}</span>
          {#each otherSeries as s}
            <label class="row small"><input type="checkbox" checked={c.feeder?.delegate[s]} onchange={() => toggleDelegate(s)} />{$t('wk.delegate', { s: sname(s) })}</label>
          {/each}
        </div>
      {/if}
    </header>

    {#if myIds.length && !idle && !finalDone}
      <section class="card col">
        <div class="row wrap"><span class="card-title grow">{$t('wk.setup')}</span>
          <button class="btn btn-sm" onclick={() => (showSetup = true)}>{setupLocked ? $t('wk.setupView') : $t('wk.setupEdit')}</button></div>
        <div class="row wrap setups">
          {#each myIds as id}
            {@const st = setupStore[id]}
            {@const conf = st ? Math.round(estimatedConfidence(st) * 100) : 0}
            <span class="row small"><span class="teamdot" style="background: {myColor}"></span>{driverName(c, id)} <strong class="mono" style="color: {conf >= 75 ? 'var(--green)' : conf >= 50 ? 'var(--accent)' : 'var(--red)'}">{conf} %</strong></span>
          {/each}
        </div>
        <p class="dim small">{setupLocked ? $t('wk.parcFerme') : pil ? $t('wk.p.setupHelp') : $t('wk.setupHelp')}</p>
        {#if pil && pil.setup[pil.driverId]?.prep}<p class="small" style="color: var(--green)">{$t('wk.p.simPrep')}</p>{/if}
        {#if ptsInfo}<p class="dim small">{$t('wk.feederFormat', { s: sname(mySeries) })}</p>{/if}
      </section>
    {/if}

    {#if idle}
      <section class="card col idle">
        <span class="card-title">{mgr?.unemployed ? $t('wk.noTeam') : pil?.free ? $t('wk.p.noSeat') : $t('wk.noRace', { s: sname(mySeries) })}</span>
        <p class="muted">{mgr?.unemployed ? $t('wk.noTeamHelp') : pil?.free ? $t('wk.p.noSeatHelp') : $t('wk.noRaceHelp')}</p>
        <button class="btn btn-primary" disabled={busy} onclick={backToHub}>{busy ? $t('wk.simulating') : $t('wk.skipRound')}</button>
      </section>
    {/if}

    {#each days as list, di (di)}
      <section class="col day">
        <span class="card-title">{$t(DAYS[list[0].day])}</span>
        <ol class="sessions">
          {#each list as sl (sl.key)}
            {@const isDone = slotDone(c, sl)}
            {@const isNext = sl.key === next?.key}
            <li class="card sess" class:next={isNext} class:done={isDone} style="--sc: {SERIES_COLOR[sl.series]}">
              <div class="row wrap">
                <span class="stag" style="--sc: {SERIES_COLOR[sl.series]}">{sname(sl.series)}</span>
                <div class="col tight grow">
                  <strong class="sname">{label(sl)}</strong>
                  <span class="dim small">{isDone ? $t('wk.done') : isNext ? (delegated(sl.series) ? $t('wk.deputyRuns') : $t('wk.ready')) : $t('wk.later')}</span>
                </div>
                {#if isNext && !delegated(sl.series)}
                  {#if !player && isFeeder(sl.series)}
                    <button class="btn btn-primary" disabled={busy} onclick={() => play(sl)}>{$t('wk.direct')}</button>
                    <button class="btn" disabled={busy} onclick={() => simulate(sl)}>{busy ? $t('wk.simulating') : $t('wk.toDeputy')}</button>
                  {:else}
                    <button class={isPractice(sl) && $settings.simulatePractice ? 'btn' : 'btn btn-primary'} disabled={busy} onclick={() => play(sl)}>{$t('wk.play')}</button>
                    <button class={isPractice(sl) && $settings.simulatePractice ? 'btn btn-primary' : 'btn'} disabled={busy} onclick={() => simulate(sl)}>{busy ? $t('wk.simulating') : $t('wk.simulate')}</button>
                  {/if}
                {/if}
              </div>
              {#if isDone && top(sl).length}
                <div class="podium">
                  {#each top(sl) as r, i}
                    <span class="row small"><span class="mono dim">P{i + 1}</span><span class="teamdot" style="background: {c.teams[r.teamId]?.color}"></span>{driverName(c, r.driverId)}<span class="mono dim">{isRace(sl) ? `${r.points} pts` : fmtLap(r.bestLap)}</span></span>
                  {/each}
                </div>
              {/if}
            </li>
          {/each}
        </ol>
      </section>
    {/each}

    {#if finalDone && !idle}
      <section class="card col">
        <span class="card-title">{mySeries === 'f1' ? $t('wk.raceResult') : $t('wk.featureResult', { s: sname(mySeries) })}</span>
        <div class="scroll">
          <table class="tbl">
            <thead><tr><th>Pos</th><th>{$t('standings.driver')}</th><th>{$t('standings.team')}</th><th>{$t('wk.laps')}</th><th>{$t('wk.penalty')}</th><th>{$t('common.pts')}</th></tr></thead>
            <tbody>
              {#each finalRows as r}
                <tr class:mine={(mgr && r.teamId === mgr.teamId) || (pil && r.driverId === pil.driverId)}>
                  <td class="mono">{r.status === 'ok' ? r.pos : r.status.toUpperCase()}</td>
                  <td><span class="row"><span class="teamdot" style="background: {c.teams[r.teamId]?.color}"></span>{driverName(c, r.driverId)}</span></td>
                  <td class="muted">{c.teams[r.teamId]?.name}</td>
                  <td class="mono">{r.laps}</td>
                  <td class="mono" style="color: {r.penalty ? 'var(--red)' : 'inherit'}">{r.penalty ? `+${r.penalty} s` : ''}</td>
                  <td class="mono"><strong>{r.points}</strong></td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if mgr && review.length}
          <span class="card-title">{$t('wk.stewards')}</span>
          {#each review as inc (inc.id)}
            {@const target = inc.decision?.responsible === 'a' ? inc.a : inc.decision?.responsible === 'b' ? inc.b : undefined}
            <div class="row wrap revrow">
              <span class="grow small"><strong>{$t(`inc.type.${inc.type}`)}</strong> · {driverName(c, inc.a)}{inc.b ? ` / ${driverName(c, inc.b)}` : ''} → <strong>{$t(`pen.${inc.decision?.penalty ?? 'none'}`)}</strong>{target ? ` (${driverName(c, target)})` : ''}</span>
              {#if appealMsg[inc.id]}<span class="small" style="color: var(--accent)">{appealMsg[inc.id]}</span>
              {:else if canAppeal(c, inc)}<button class="btn btn-sm" onclick={() => appeal(inc.id)}>{$t('wk.appeal', { v: fmtM(appealFee(c)) })}</button>{/if}
            </div>
          {/each}
          <p class="dim small">{$t('wk.appealHelp')}</p>
        {/if}
        <button class="btn btn-primary" disabled={busy} onclick={backToHub}>{busy ? $t('wk.simulating') : $t('wk.backHub')}</button>
        {#if player}<p class="dim small">{$t('wk.othersSimulated')}</p>{/if}
      </section>
    {/if}
    {#if showSetup}<SetupPanel {roundIdx} onClose={() => (showSetup = false)} />{/if}
  </main>
{/if}

<style>
  .wk { max-width: 980px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
  .tight { gap: 3px; }
  .small { font-size: 12px; }
  .series { gap: 6px; margin-top: 4px; }
  .stag { font-size: 11px; font-weight: 800; letter-spacing: 0.05em; padding: 3px 8px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 14%, transparent); border: 1px solid color-mix(in srgb, var(--sc) 40%, transparent); flex-shrink: 0; min-width: 44px; text-align: center; }
  .deleg { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 10px 12px; }
  .deleg label { flex-direction: row; gap: 8px; cursor: pointer; }
  .day { gap: 8px; }
  .sessions { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .sess { border-left: 3px solid var(--sc); }
  .sess.next { border: 2px solid var(--accent); border-left: 4px solid var(--sc); }
  .sess.done { opacity: 0.85; }
  .sname { font-family: var(--display); font-size: 16px; }
  .podium { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 10px; }
  .podium .row { gap: 6px; }
  .setups { gap: 18px; }
  .revrow { background: var(--panel2); border-radius: 8px; padding: 8px 10px; gap: 8px; }
  tr.mine td { background: rgba(245, 165, 36, 0.08); }
  .idle { border-left: 4px solid var(--accent); }
</style>
