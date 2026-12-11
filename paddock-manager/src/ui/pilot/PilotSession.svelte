<script lang="ts">
  // Cockpit du pilote : la séance vue de sa voiture. Le joueur gère son rythme, son hybride, ses sorties
  // (essais, qualifs) et ses arrêts, et surtout il tranche les moments clés : départ, attaques, défenses,
  // consignes d'équipe, arrêts sous safety car, pluie, erreurs, trafic en qualifs, radio après un accrochage.
  import { onMount } from 'svelte';
  import { career, screen, settings, touch, saveCareer } from '../../stores';
  import { t } from '../../i18n';
  import { activeSession, lastResults } from '../session/active';
  import { finishSession } from '../../engine/weekend';
  import { applyRep } from '../../world/reputation';
  import { driverName } from '../../world/career';
  import { setupFeedback } from '../../world/manager';
  import { isPilot, matesOf } from '../../world/pilot';
  import { seriesName, SERIES_COLOR } from '../../world/feeder';
  import { fmtLap, fmtClock } from '../../lib/util';
  import { sfx } from '../../lib/sound';
  import Track3D from '../session/Track3D.svelte';
  import TrackCanvas from '../session/TrackCanvas.svelte';
  import Tower from '../session/Tower.svelte';
  import StartPanel from '../session/StartPanel.svelte';
  import { webglAvailable } from '../three/world';
  import Gauges from '../hub/Gauges.svelte';
  import DriverPanel from '../manager/DriverPanel.svelte';
  import StrategyPanel from '../manager/StrategyPanel.svelte';
  import SetupPanel from '../manager/SetupPanel.svelte';
  import { RISK_COLOR, choiceKey } from './fmt';
  import type { MomentLog } from '../../engine/session';

  const act = $activeSession!;
  const s = act.session;
  const c = $career!;
  const p = c.pilot!;
  const me = p.driverId;
  const team = c.teams[p.teamId];
  const series = act.series ?? s.cfg.series ?? 'f1';
  const sessionLabel = series === 'f1' ? `session.${act.kind}` : `session.f.${act.kind}`;
  const mates = new Set(matesOf(c));
  const timed = s.isTimed();
  const practice = act.kind.startsWith('fp');
  const gl = webglAvailable();

  let frame = $state(0);
  let speed = $state(practice ? 16 : timed ? 4 : $settings.defaultSpeed);
  let paused = $state(false);
  let view3d = $state(gl && $settings.view3d !== false);
  let showSetup = $state(false);
  let toast: { key: string; params: Record<string, string | number>; good?: boolean } | null = $state(null);
  let ended = $state(false);
  let tab: 'track' | 'car' | 'tower' | 'radio' = $state('track');
  let lastAttention = s.attention;
  let lastFlag = s.flag;
  let lastPhase = s.startPhase;
  let lastRuns = 0;
  let lastLog = 0;
  let speedBeforeStart: number | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  if (typeof location !== 'undefined' && location.search.includes('debug')) (window as unknown as { __session: typeof s }).__session = s;

  onMount(() => {
    let last = performance.now();
    let acc = 0;
    let raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (!paused && !s.finished && s.startPhase !== 'grid' && !s.moment) s.step(dt * speed);
      afterStep();
      acc += dt;
      if (acc > 0.08) { frame++; acc = 0; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); clearTimeout(toastTimer); };
  });

  function flash(key: string, params: Record<string, string | number>, good?: boolean) {
    toast = { key, params, good };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = null), 5200);
  }

  function afterStep() {
    // la direction de course IA gère la procédure
    if (s.question?.kind === 'abort') s.answerAbort(true);
    if (s.question?.kind === 'extend') s.answerExtend(true);
    if (s.startPhase !== lastPhase) {
      if (s.startPhase === 'formation' && lastPhase === 'grid') { speedBeforeStart = speed; if (speed < 16) speed = 16; paused = false; }
      if (s.startPhase === 'lights') { speed = 1; paused = false; sfx.flag(); }
      if (s.startPhase === 'racing' && speedBeforeStart !== null) { speed = speedBeforeStart; speedBeforeStart = null; }
      lastPhase = s.startPhase;
    }
    if (s.attention !== lastAttention) {
      lastAttention = s.attention;
      if (s.attentionWhat === 'moment') sfx.radio();
      else if (s.attentionWhat === 'mechanical') { sfx.incident(); flash('ps.toast.mechanical', {}); }
      else if (s.attentionWhat === 'segment') { sfx.flag(); flash('ms.toast.segment', { q: `Q${s.segment + 1}` }); }
      else if (s.attentionWhat === 'crash') {
        const latest = s.incidents[s.incidents.length - 1];
        if (latest?.a === me) { sfx.incident(); flash('ps.toast.crash', {}); }
      }
    }
    if (s.flag !== lastFlag) {
      if (s.flag === 'sc' || s.flag === 'vsc') sfx.sc();
      else if (s.flag === 'red') sfx.red();
      else if (s.flag === 'chequered') sfx.chequered();
      lastFlag = s.flag;
    }
    // résultat du dernier choix
    if (s.momentLog.length !== lastLog) {
      const l: MomentLog | undefined = s.momentLog[0];
      if (l && s.momentLog.length > lastLog) flash(l.outcome, l.params, l.good);
      lastLog = s.momentLog.length;
    }
    // essais : le retour du pilote affine les réglages
    if (practice && s.runLog.length !== lastRuns) {
      for (const r of s.runLog.slice(lastRuns)) if (r.driverId === me) setupFeedback(c, me, c.calendar[act.roundIdx].circuitId, act.roundIdx, r.laps);
      lastRuns = s.runLog.length;
      touch();
    }
    if (s.repEvents.length) {
      for (const e of s.repEvents) if (e.mgr) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
      s.repEvents = [];
      touch();
    }
    if (s.finished && !ended) { ended = true; paused = true; }
  }

  function answer(id: string) {
    sfx.decision();
    s.answerMoment(id);
    afterStep();
  }
  function setSpeed(sp: number) { speed = sp; paused = false; }
  function goStart() { s.startFormation(s.rain > 0.5 ? 'sc' : 'standing'); sfx.click(); }
  function simulateRest() {
    if (s.moment) s.answerMoment(s.moment.def);
    for (const car of s.cars) if (car.managed) { car.managed = false; if (car.waiting) { car.waiting = false; car.hold = 5; } }
    s.cfg.autoDecide = true;
    s.skipStart();
    s.runToEnd();
    afterStep();
  }
  async function finish() {
    const rows = finishSession(c, act.roundIdx, s);
    lastResults.update((r) => ({ ...r, [`${series}:${act.kind}`]: rows }));
    touch();
    await saveCareer();
    activeSession.set(null);
    screen.set('weekend');
  }

  const order = $derived.by(() => { void frame; return s.order().map((car) => ({ ...car })); });
  const myPos = $derived(order.findIndex((x) => x.driverId === me) + 1);
  const hdr = $derived.by(() => {
    void frame;
    const next = s.rain < 0.3 ? s.rainStart : s.rainEnd;
    const mins = Number.isFinite(next) && next > s.t && next - s.t < 2400 ? Math.max(1, Math.round((next - s.t) / 60)) : null;
    return { flag: s.flag, lap: s.currentLap(), timeLeft: s.timeLeft(), rain: s.rain, phase: s.startPhase, seg: s.segmentInfo(), forecast: mins !== null ? { mins, rain: s.rain < 0.3 } : null };
  });
  const moment = $derived.by(() => { void frame; return s.moment ? { ...s.moment, choices: s.moment.choices.map((x) => ({ ...x })) } : null; });
  const radio = $derived.by(() => { void frame; return s.radio.filter((r) => r.from === `eng:${me}` || (r.from === 'rc' && (!r.incidentId || involves(r.incidentId)))).slice(0, 30).map((r) => ({ ...r })); });
  const myIncidents = $derived.by(() => { void frame; return s.incidents.filter((i) => i.type !== 'crash' && (i.a === me || i.b === me)).slice().reverse().map((i) => ({ ...i, decision: i.decision ? { ...i.decision } : undefined })); });
  const log = $derived.by(() => { void frame; return s.momentLog.slice(0, 8).map((l) => ({ ...l })); });
  const rcMsgs = $derived.by(() => { void frame; return s.feed.filter((f) => f.tone && s.t - f.t < 25).slice(0, 3); });
  const investigating = $derived.by(() => { void frame; const set = new Set<string>(); for (const i of s.incidents) if (i.status === 'pending' && i.type !== 'crash') { set.add(i.a); if (i.b) set.add(i.b); } return set; });
  function involves(incId: string) { const i = s.incidents.find((x) => x.id === incId); return Boolean(i && (i.a === me || i.b === me)); }
  const flagColor: Record<string, string> = { green: 'var(--green)', yellow: 'var(--yellow)', vsc: 'var(--yellow)', sc: 'var(--yellow)', red: 'var(--red)', chequered: 'var(--text)' };
  const fmtFeed = (f: { key: string; params: Record<string, string | number> }) => $t(f.key, { ...f.params, p: f.params.p ? `pen.${f.params.p}` : '' });
  const radioFrom = (from: string) => (from === 'rc' ? $t('radio.rc') : $t('ps.engineer'));
  const fmtRadio = (r: { key: string; params: Record<string, string | number> }) => $t(r.key, { ...r.params, p: r.params.p ? `pen.${r.params.p}` : '' });
  const highlight = [me, ...mates];
</script>

{#if isPilot(c)}
<div class="ps">
  <header class="top" style="--tc: {team?.color}">
    <div class="row wrap topline">
      <div class="tvbox">
        <span class="gp">{#if series !== 'f1'}<span class="stag" style="--sc: {SERIES_COLOR[series]}">{seriesName(series, c.year)}</span> {/if}{c.calendar[act.roundIdx]?.name} · #{p.number} {driverName(c, me)}</span>
        <strong class="sname">{$t(sessionLabel)}{hdr.seg ? ` · Q${hdr.seg.index + 1}` : ''}</strong>
      </div>
      <div class="lapbox mono">
        {#if timed}<span class="dim">{hdr.seg?.inBreak ? $t('ms.break') : $t('race.timeLeft')}</span><strong>{fmtClock(hdr.seg?.inBreak ? hdr.seg.breakLeft : hdr.timeLeft)}</strong>
        {:else}<span class="dim">{$t('race.lap')}</span><strong>{hdr.phase === 'racing' ? hdr.lap : '—'} / {s.cfg.laps}</strong>{/if}
      </div>
      <div class="posbox mono"><span class="dim">{$t('ps.pos')}</span><strong>P{myPos || '—'}</strong></div>
      <span class="flag" style="--fc: {flagColor[hdr.flag]}"><span class="fl"></span>{$t(`flagstate.${hdr.flag}`)}</span>
      <span class="muted small">{hdr.rain > 0.5 ? '🌧 ' + $t('race.rain') : hdr.rain > 0.2 ? '🌦 ' + $t('race.damp') : '☀ ' + $t('race.dry')}</span>
      {#if hdr.forecast}<span class="forecast small">{hdr.forecast.rain ? $t('ms.rainIn', { n: hdr.forecast.mins }) : $t('ms.dryIn', { n: hdr.forecast.mins })}</span>{/if}
      <div class="grow"></div>
      <div class="ctrl" role="group" aria-label={$t('race.speed')}>
        <button class="sp" class:on={paused} onclick={() => (paused = !paused)} aria-label={paused ? $t('race.resume') : $t('race.pause')}>{paused ? '▶' : '❚❚'}</button>
        {#each [1, 4, 16, 64] as sp}<button class="sp mono" class:on={!paused && speed === sp} onclick={() => setSpeed(sp)}>x{sp}</button>{/each}
      </div>
    </div>
    <div class="gm"><Gauges compact /></div>
  </header>

  <nav class="tabs" aria-label={$t('race.views')}>
    {#each ['track', 'car', 'tower', 'radio'] as tb}<button class:on={tab === tb} onclick={() => (tab = tb as typeof tab)}>{$t(`ps.tab.${tb}`)}</button>{/each}
  </nav>

  <div class="body">
    <section class="towercard card" class:show={tab === 'tower'}>
      <Tower session={s} {order} {investigating} {highlight} focusId={me} onFocus={() => {}} />
    </section>

    <section class="midcol">
      <div class="card trackcard" class:show={tab === 'track'}>
        {#if view3d}<Track3D session={s} focus={me} {highlight} />{:else}<TrackCanvas session={s} {frame} {highlight} />{/if}
        <div class="viewsw">
          <button class="pill" class:on={!view3d} onclick={() => (view3d = false)}>2D</button>
          <button class="pill" class:on={view3d} disabled={!gl} onclick={() => (view3d = true)}>3D</button>
        </div>
        {#if !timed}<StartPanel session={s} {frame} difficulty={c.difficulty} onStart={goStart} showGrid={false} />{/if}
        {#if !timed && hdr.phase === 'grid'}
          <StrategyPanel session={s} drivers={[{ id: me, name: driverName(c, me), color: team?.color ?? '#fff' }]} tyreLaps={p.tyreLaps} year={c.year} onGo={goStart} />
        {/if}
        {#if rcMsgs.length && (hdr.phase === 'racing' || timed)}
          <div class="rcbox"><span class="rchead">{$t('race.rcBanner')}</span>{#each rcMsgs as f}<div class="rcline" class:bad={f.tone === 'bad'} class:good={f.tone === 'good'}><span class="mono">{timed ? fmtClock(f.t) : `T${f.lap}`}</span>{fmtFeed(f)}</div>{/each}</div>
        {/if}
        {#if toast && !moment}
          <div class="toast" class:good={toast.good === true} class:bad={toast.good === false} role="status">
            <span>{$t(toast.key, toast.params)}</span>
            <button class="btn btn-sm" onclick={() => (toast = null)} aria-label={$t('dossier.close')}>✕</button>
          </div>
        {/if}
        {#if paused && !ended && hdr.phase !== 'grid' && !moment}<div class="pausetag">{$t('race.paused')}</div>{/if}
      </div>
      <div class="panels" class:show={tab === 'car'}>
        <DriverPanel session={s} {frame} driverId={me} name={driverName(c, me)} color={team?.color ?? '#fff'} onSetup={practice ? () => (showSetup = true) : undefined} />
        <section class="card col momlog">
          <span class="card-title">{$t('ps.choices')}</span>
          {#each log as l}
            <div class="small lrow" class:good={l.good === true} class:bad={l.good === false}>
              <span class="mono dim">{timed ? fmtClock(l.t) : `T${l.lap}`}</span>
              <span class="grow">{l.choice !== 'none' ? `${$t(choiceKey(l.kind, l.choice))} → ` : ''}{$t(l.outcome, l.params)}</span>
            </div>
          {:else}
            <p class="dim small">{$t(timed ? 'ps.noChoicesTimed' : 'ps.noChoices')}</p>
          {/each}
        </section>
      </div>
    </section>

    <aside class="side" class:show={tab === 'radio'}>
      <section class="card col">
        <span class="card-title">{$t('ms.stewards')}</span>
        {#each myIncidents as inc (inc.id)}
          {@const target = inc.decision ? (inc.decision.responsible === 'a' ? inc.a : inc.decision.responsible === 'b' ? inc.b : undefined) : undefined}
          <div class="qitem" class:bad={target === me && inc.decision?.penalty !== 'none'}>
            <span class="row"><strong class="grow">{$t(`inc.type.${inc.type}`)}</strong><span class="mono">{s.codeOf(inc.a)}{inc.b ? ` / ${s.codeOf(inc.b)}` : ''}</span></span>
            <span class="small dim">{inc.decision ? $t('ms.decision', { p: `pen.${inc.decision.penalty}`, a: target ? s.codeOf(target) : '—' }) : $t('ms.underInvestigation')}</span>
          </div>
        {:else}
          <p class="dim small">{$t('ps.noStewards')}</p>
        {/each}
      </section>
      <section class="card col radio">
        <span class="card-title">{$t('ms.radio')}</span>
        <div class="rlist">
          {#each radio as r (r.id)}
            <div class="rmsg" class:rc={r.from === 'rc'}>
              <span class="small"><strong>{radioFrom(r.from)}</strong> <span class="dim mono">{timed ? fmtClock(r.t) : `T${r.lap}`}</span></span>
              <span class="small">{fmtRadio(r)}</span>
            </div>
          {:else}<span class="dim small">{$t('race.noRadio')}</span>{/each}
        </div>
      </section>
    </aside>
  </div>

  {#if moment}
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="mo-title">
      <div class="card col mocard">
        <span class="kick">{$t('ps.moment')} · {timed ? fmtClock(moment.t) : `T${moment.lap}`}</span>
        <h2 id="mo-title">{$t(`mo.t.${moment.kind}`, moment.params)}</h2>
        <p class="muted">{$t(`mo.d.${moment.kind}`, moment.params)}</p>
        <div class="choices">
          {#each moment.choices as ch (ch.id)}
            <button class="choice" onclick={() => answer(ch.id)}>
              <span class="row"><strong class="grow">{$t(ch.key, moment.params)}</strong><span class="risk" title={$t('ps.risk')}>{#each [0, 1, 2] as i}<span class="rd" style="background: {i < ch.risk ? RISK_COLOR[ch.risk] : 'var(--line2)'}"></span>{/each}</span></span>
              <span class="small dim">{$t(`${ch.key}.d`, moment.params)}</span>
            </button>
          {/each}
        </div>
        <span class="dim small">{$t('ps.momentHelp')}</span>
      </div>
    </div>
  {/if}

  {#if showSetup}<SetupPanel roundIdx={act.roundIdx} onClose={() => (showSetup = false)} />{/if}

  {#if ended}
    <div class="modal" role="dialog" aria-modal="true">
      <div class="card col endcard">
        <h2>{$t('race.ended', { s: sessionLabel })}</h2>
        <div class="endgrid">
          <div class="col">
            <span class="card-title">{$t('report.classification')}</span>
            <ol class="final">
              {#each order as car, i (car.driverId)}
                {#if i < 10 || car.driverId === me || mates.has(car.driverId)}
                  <li class="row small" class:mine={car.driverId === me}>
                    <span class="mono dim">{i + 1}</span><span class="cbar" style="background: {car.color}"></span>
                    <span class="grow">{driverName(c, car.driverId)}</span>
                    <span class="mono dim">{timed ? (car.bestLap ? fmtLap(car.bestLap) : '—') : car.status === 'out' ? 'DNF' : car.penaltyTime ? `+${car.penaltyTime} s` : ''}</span>
                  </li>
                {/if}
              {/each}
            </ol>
          </div>
          <div class="col">
            <span class="card-title">{$t('ps.choices')}</span>
            {#each s.momentLog.slice(0, 10) as l}
              <div class="small lrow" class:good={l.good === true} class:bad={l.good === false}><span class="grow">{l.choice !== 'none' ? `${$t(choiceKey(l.kind, l.choice))} → ` : ''}{$t(l.outcome, l.params)}</span></div>
            {:else}<p class="dim small">{$t('ps.noChoicesEnd')}</p>{/each}
            <span class="card-title">{$t('ms.stewards')}</span>
            {#each myIncidents as inc}
              <div class="row small lrow"><span class="grow">{$t(`inc.type.${inc.type}`)} · {s.codeOf(inc.a)}{inc.b ? ` / ${s.codeOf(inc.b)}` : ''}</span><strong>{inc.decision ? $t(`pen.${inc.decision.penalty}`) : '—'}</strong></div>
            {:else}<p class="dim small">{$t('ps.noStewards')}</p>{/each}
          </div>
        </div>
        <button class="btn btn-primary" onclick={finish}>{$t('race.continue')}</button>
      </div>
    </div>
  {:else if hdr.phase !== 'grid' && !moment}
    <button class="btn btn-sm simrest" onclick={simulateRest}>{$t('race.simulateRest')}</button>
  {/if}
</div>
{/if}

<style>
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 16%, transparent); margin-right: 4px; }
  .ps { min-height: 100vh; display: flex; flex-direction: column; }
  .top { background: linear-gradient(180deg, #121821, var(--bg2)); border-bottom: 1px solid var(--line); padding: 10px 16px; display: flex; flex-direction: column; gap: 8px; position: sticky; top: 0; z-index: 20; }
  .topline { gap: 14px; }
  .tvbox { display: flex; flex-direction: column; line-height: 1.15; border-left: 4px solid var(--tc); padding-left: 10px; }
  .gp { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dim); }
  .sname { font-family: var(--display); font-size: 17px; }
  .lapbox, .posbox { display: flex; flex-direction: column; line-height: 1.1; background: #0b0e13; border: 1px solid var(--line2); border-radius: 8px; padding: 4px 12px; }
  .posbox { border-color: var(--tc); }
  .lapbox .dim, .posbox .dim { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; }
  .lapbox strong, .posbox strong { font-size: 18px; }
  .flag { display: inline-flex; align-items: center; gap: 6px; font-weight: 800; font-size: 13px; color: var(--fc); border: 1px solid var(--fc); padding: 5px 10px; border-radius: 6px; text-transform: uppercase; }
  .fl { width: 12px; height: 12px; border-radius: 2px; background: var(--fc); }
  .small { font-size: 12px; }
  p { margin: 0; }
  .forecast { color: var(--blue); font-weight: 700; background: rgba(62, 142, 247, 0.12); padding: 4px 8px; border-radius: 6px; }
  .ctrl { display: flex; gap: 3px; background: var(--panel2); padding: 3px; border-radius: 8px; }
  .sp { min-width: 44px; min-height: 36px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 13px; }
  .sp.on { background: var(--accent); color: #0e1116; font-weight: 700; }
  .gm { max-width: 640px; }
  .tabs { display: none; }
  .body { flex: 1; display: grid; grid-template-columns: 300px minmax(0, 1fr) 320px; gap: 12px; padding: 12px; }
  .towercard { padding: 10px 0 6px; overflow: auto; max-height: calc(100vh - 150px); }
  .midcol { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .trackcard { position: relative; padding: 8px; height: 46vh; min-height: 300px; display: flex; overflow: hidden; }
  .viewsw { position: absolute; top: 34px; left: 10px; display: flex; gap: 6px; z-index: 3; }
  .panels { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
  .momlog { gap: 6px; }
  .lrow { display: flex; gap: 8px; background: var(--panel2); border-radius: 6px; padding: 6px 8px; border-left: 3px solid var(--line2); }
  .lrow.good { border-left-color: var(--green); }
  .lrow.bad { border-left-color: var(--red); }
  .rcbox { position: absolute; left: 12px; bottom: 12px; z-index: 4; max-width: min(560px, 70%); display: flex; flex-direction: column; gap: 3px; pointer-events: none; }
  .rchead { align-self: flex-start; background: #fff; color: #0e1116; font-weight: 800; font-size: 10.5px; letter-spacing: 0.12em; padding: 3px 8px; border-radius: 3px 3px 0 0; }
  .rcline { background: rgba(10, 12, 16, 0.92); border-left: 3px solid var(--yellow); color: #fff; font-size: 13px; padding: 5px 10px; display: flex; gap: 10px; }
  .rcline .mono { color: var(--dim); font-size: 12px; }
  .rcline.bad { border-left-color: var(--red); }
  .rcline.good { border-left-color: var(--green); }
  .toast { position: absolute; top: 12px; bottom: auto; left: 50%; transform: translateX(-50%); z-index: 7; display: flex; align-items: center; gap: 8px; background: rgba(22, 27, 34, 0.97); border: 1px solid var(--accent); border-radius: 10px; padding: 8px 10px 8px 14px; font-size: 13.5px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5); max-width: 90%; }
  .toast.good { border-color: var(--green); }
  .toast.bad { border-color: var(--red); }
  .pausetag { position: absolute; top: 12px; right: 12px; background: var(--accent); color: #0e1116; font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 6px; z-index: 3; }
  .side { display: flex; flex-direction: column; gap: 12px; min-width: 0; max-height: calc(100vh - 150px); }
  .qitem { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel2); font-size: 13px; }
  .qitem.bad { border-color: var(--red); }
  .radio { flex: 1; overflow: auto; min-height: 160px; }
  .rlist { display: flex; flex-direction: column; gap: 8px; overflow: auto; }
  .rmsg { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 8px; background: var(--panel2); border-left: 3px solid var(--line2); }
  .rmsg.rc { border-left-color: var(--accent); }
  .modal { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; z-index: 50; padding: 16px; }
  .mocard { width: min(640px, 100%); gap: 12px; border: 2px solid var(--accent); }
  .mocard h2 { margin: 0; font-size: 22px; }
  .kick { font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--accent); font-weight: 800; }
  .choices { display: flex; flex-direction: column; gap: 8px; }
  .choice { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line2); background: var(--panel2); min-height: 56px; }
  .choice:hover, .choice:focus-visible { border-color: var(--accent); background: rgba(245, 165, 36, 0.08); }
  .risk { display: inline-flex; gap: 3px; }
  .rd { width: 8px; height: 8px; border-radius: 50%; }
  .endcard { width: min(820px, 100%); max-height: 90vh; overflow: auto; }
  .endgrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; }
  .final { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .final .mine { background: rgba(245, 165, 36, 0.14); border-radius: 6px; font-weight: 700; }
  .cbar { display: inline-block; width: 4px; height: 16px; border-radius: 2px; }
  .simrest { position: fixed; right: 16px; bottom: 16px; z-index: 30; background: var(--panel2); }
  @media (max-width: 1280px) { .body { grid-template-columns: 260px minmax(0, 1fr) 280px; } }
  @media (max-width: 1050px) { .panels { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 900px) {
    .tabs { display: flex; position: sticky; top: 0; background: var(--bg2); border-bottom: 1px solid var(--line); z-index: 10; }
    .tabs button { flex: 1; min-height: 46px; border: 0; background: transparent; color: var(--muted); font-size: 13px; }
    .tabs button.on { color: var(--accent); font-weight: 700; box-shadow: inset 0 -2px 0 var(--accent); }
    .gm { display: none; }
    .body { grid-template-columns: minmax(0, 1fr); padding: 8px; }
    .towercard, .side, .trackcard, .panels { display: none; max-height: none; }
    .towercard.show, .side.show, .panels.show { display: flex; flex-direction: column; }
    .trackcard.show { display: flex; }
    .endgrid { grid-template-columns: minmax(0, 1fr); }
  }
</style>
