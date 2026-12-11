<script lang="ts">
  // Mur des stands (mode Manager) : on dirige ses deux pilotes, la direction de course et les
  // commissaires sont gérés par l'IA. Même moteur, même piste 3D et même tour de chrono que le mode Directeur.
  import { onMount } from 'svelte';
  import { career, screen, settings, touch, saveCareer } from '../../stores';
  import { t } from '../../i18n';
  import { activeSession, lastResults } from '../session/active';
  import { finishSession } from '../../engine/weekend';
  import { applyRep } from '../../world/reputation';
  import { driverName } from '../../world/career';
  import { setupFeedback, isManager } from '../../world/manager';
  import { rosterOf, seriesName, SERIES_COLOR } from '../../world/feeder';
  import { fmtLap, fmtClock } from '../../lib/util';
  import { sfx } from '../../lib/sound';
  import Track3D from '../session/Track3D.svelte';
  import TrackCanvas from '../session/TrackCanvas.svelte';
  import Tower from '../session/Tower.svelte';
  import StartPanel from '../session/StartPanel.svelte';
  import { webglAvailable } from '../three/world';
  import Gauges from '../hub/Gauges.svelte';
  import DriverPanel from './DriverPanel.svelte';
  import StrategyPanel from './StrategyPanel.svelte';
  import SetupPanel from './SetupPanel.svelte';
  import StewardsDossier from './StewardsDossier.svelte';

  const act = $activeSession!;
  const s = act.session;
  const c = $career!;
  const m = c.manager!;
  const team = c.teams[m.teamId];
  const series = act.series ?? s.cfg.series ?? 'f1';
  const sessionLabel = series === 'f1' ? `session.${act.kind}` : `session.f.${act.kind}`;
  const ids = rosterOf(c, m.teamId).filter((id) => s.carOf(id));
  const mine = new Set(ids);
  const easy = c.difficulty === 'exploration' || c.difficulty === 'facile';
  const timed = s.isTimed();
  const practice = act.kind.startsWith('fp');
  const gl = webglAvailable();

  let frame = $state(0);
  let speed = $state(practice ? 16 : $settings.defaultSpeed);
  let paused = $state(false);
  let view3d = $state(gl && $settings.view3d !== false);
  let focusId: string | null = $state(ids[0] ?? null);
  let dossierId: string | null = $state(null);
  let showSetup = $state(false);
  let toast: { key: string; params: Record<string, string | number>; id?: string } | null = $state(null);
  let slowed: number | null = $state(null);
  let ended = $state(false);
  let tab: 'track' | 'drivers' | 'tower' | 'radio' = $state('track');
  let lastAttention = s.attention;
  let lastFlag = s.flag;
  let lastPhase = s.startPhase;
  let lastRuns = 0;
  let wasRain = s.rain > 0.3;
  let speedBeforeStart: number | null = null;

  if (typeof location !== 'undefined' && location.search.includes('debug')) (window as unknown as { __session: typeof s }).__session = s;

  onMount(() => {
    let last = performance.now();
    let acc = 0;
    let raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (!paused && !s.finished && s.startPhase !== 'grid') s.step(dt * speed);
      afterStep();
      acc += dt;
      if (acc > 0.08) { frame++; acc = 0; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });

  function slowDown() {
    if (speed > 1) { slowed = slowed ?? speed; speed = 1; }
    if (easy) paused = true;
  }

  function afterStep() {
    // la direction de course IA gère la procédure de départ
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
      const what = s.attentionWhat;
      const latest = s.incidents[s.incidents.length - 1];
      if ((what === 'incident' || what === 'crash') && latest && (mine.has(latest.a) || (latest.b && mine.has(latest.b)))) {
        sfx.incident();
        toast = what === 'crash' ? { key: 'ms.toast.crash', params: { a: s.codeOf(latest.a) } } : { key: 'ms.toast.investigation', params: { type: `inc.type.${latest.type}`, a: s.codeOf(latest.a), b: s.codeOf(latest.b) }, id: latest.id };
        slowDown();
      } else if (what === 'segment') {
        sfx.flag();
        toast = { key: 'ms.toast.segment', params: { q: `Q${s.segment + 1}` } };
        slowDown();
      }
    }
    if (s.flag !== lastFlag) {
      if (s.flag === 'sc' || s.flag === 'vsc') { sfx.sc(); toast = { key: easy || c.difficulty === 'moyen' ? 'ms.toast.scAdvice' : 'ms.toast.sc', params: { f: `flagstate.${s.flag}` } }; if (!timed) slowDown(); }
      else if (s.flag === 'red') { sfx.red(); slowDown(); }
      else if (s.flag === 'chequered') sfx.chequered();
      lastFlag = s.flag;
    }
    const rainNow = s.rain > 0.3;
    if (rainNow !== wasRain) {
      wasRain = rainNow;
      toast = { key: rainNow ? 'ms.toast.rain' : 'ms.toast.dry', params: {} };
      if (!timed || practice === false) slowDown();
    }
    // essais : retour des pilotes après chaque sortie
    if (practice && s.runLog.length !== lastRuns) {
      for (const r of s.runLog.slice(lastRuns)) if (mine.has(r.driverId)) setupFeedback(c, r.driverId, c.calendar[act.roundIdx].circuitId, act.roundIdx, r.laps);
      lastRuns = s.runLog.length;
      touch();
    }
    // réputation : seuls les événements de l'écurie comptent (moral, commissaires)
    if (s.repEvents.length) {
      for (const e of s.repEvents) if (e.mgr) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
      s.repEvents = [];
      touch();
    }
    if (s.finished && !ended) { ended = true; paused = true; dossierId = null; toast = null; slowed = null; }
  }

  function setSpeed(sp: number) { speed = sp; paused = false; slowed = null; }
  function resume() { if (slowed) { speed = slowed; slowed = null; } paused = false; }
  function goStart() {
    s.startFormation(s.rain > 0.5 ? 'sc' : 'standing');
    sfx.click();
  }
  function simulateRest() {
    dossierId = null;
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
  const hdr = $derived.by(() => {
    void frame;
    // prévision : l'arrivée (ou la fin) de la pluie, à quelques minutes près
    const next = s.rain < 0.3 ? s.rainStart : s.rainEnd;
    const mins = Number.isFinite(next) && next > s.t && next - s.t < 2400 ? Math.max(1, Math.round((next - s.t) / 60)) : null;
    return { flag: s.flag, lap: s.currentLap(), timeLeft: s.timeLeft(), rain: s.rain, phase: s.startPhase, seg: s.segmentInfo(), forecast: mins !== null ? { mins, rain: s.rain < 0.3 } : null };
  });
  const radio = $derived.by(() => { void frame; return s.radio.filter((r) => r.from.startsWith('eng:') || (r.from === 'rc' && (!r.incidentId || involves(r.incidentId)))).slice(0, 30).map((r) => ({ ...r })); });
  const myIncidents = $derived.by(() => { void frame; return s.incidents.filter((i) => i.type !== 'crash' && (mine.has(i.a) || (i.b ? mine.has(i.b) : false))).slice().reverse().map((i) => ({ ...i, decision: i.decision ? { ...i.decision } : undefined, plea: i.plea ? { ...i.plea } : undefined })); });
  const rcMsgs = $derived.by(() => { void frame; return s.feed.filter((f) => f.tone && s.t - f.t < 25).slice(0, 3); });
  const investigating = $derived.by(() => { void frame; const set = new Set<string>(); for (const i of s.incidents) if (i.status === 'pending' && i.type !== 'crash') { set.add(i.a); if (i.b) set.add(i.b); } return set; });
  function involves(incId: string) { const i = s.incidents.find((x) => x.id === incId); return Boolean(i && (mine.has(i.a) || (i.b ? mine.has(i.b) : false))); }
  const flagColor: Record<string, string> = { green: 'var(--green)', yellow: 'var(--yellow)', vsc: 'var(--yellow)', sc: 'var(--yellow)', red: 'var(--red)', chequered: 'var(--text)' };
  const fmtFeed = (f: { key: string; params: Record<string, string | number> }) => $t(f.key, { ...f.params, p: f.params.p ? `pen.${f.params.p}` : '' });
  const radioFrom = (from: string) => (from === 'rc' ? $t('radio.rc') : from.startsWith('eng:') ? $t('ms.engineer', { a: s.codeOf(from.slice(4)) }) : from);
  const fmtRadio = (r: { key: string; params: Record<string, string | number> }) => $t(r.key, { ...r.params, p: r.params.p ? `pen.${r.params.p}` : '' });
  const decisionOf = (i: (typeof myIncidents)[number]) => i.decision ? (i.decision.responsible === 'a' ? i.a : i.decision.responsible === 'b' ? i.b : undefined) : undefined;
</script>

{#if isManager(c)}
<div class="ms">
  <header class="top" style="--tc: {team?.color}">
    <div class="row wrap topline">
      <div class="tvbox">
        <span class="gp">{#if series !== 'f1'}<span class="stag" style="--sc: {SERIES_COLOR[series]}">{seriesName(series, c.year)}</span> {/if}{c.calendar[act.roundIdx]?.name} · {team?.name}</span>
        <strong class="sname">{$t(sessionLabel)}{hdr.seg ? ` · Q${hdr.seg.index + 1}` : ''}</strong>
      </div>
      <div class="lapbox mono">
        {#if timed}<span class="dim">{hdr.seg?.inBreak ? $t('ms.break') : $t('race.timeLeft')}</span><strong>{fmtClock(hdr.seg?.inBreak ? hdr.seg.breakLeft : hdr.timeLeft)}</strong>
        {:else}<span class="dim">{$t('race.lap')}</span><strong>{hdr.phase === 'racing' ? hdr.lap : '—'} / {s.cfg.laps}</strong>{/if}
      </div>
      <span class="flag" style="--fc: {flagColor[hdr.flag]}"><span class="fl"></span>{$t(`flagstate.${hdr.flag}`)}</span>
      <span class="muted small">{hdr.rain > 0.5 ? '🌧 ' + $t('race.rain') : hdr.rain > 0.2 ? '🌦 ' + $t('race.damp') : '☀ ' + $t('race.dry')}</span>
      {#if hdr.forecast}<span class="forecast small">{hdr.forecast.rain ? $t('ms.rainIn', { n: hdr.forecast.mins }) : $t('ms.dryIn', { n: hdr.forecast.mins })}</span>{/if}
      {#if slowed}<span class="slowed">{$t('ms.slowed')}<button class="btn btn-sm" onclick={resume}>{$t('race.resumeSpeed', { n: slowed })}</button></span>{/if}
      <div class="grow"></div>
      <div class="ctrl" role="group" aria-label={$t('race.speed')}>
        <button class="sp" class:on={paused} onclick={() => (paused ? resume() : (paused = true))} aria-label={paused ? $t('race.resume') : $t('race.pause')}>{paused ? '▶' : '❚❚'}</button>
        {#each [1, 4, 16, 64] as sp}<button class="sp mono" class:on={!paused && speed === sp} onclick={() => setSpeed(sp)}>x{sp}</button>{/each}
      </div>
    </div>
    <div class="gm"><Gauges compact /></div>
  </header>

  <nav class="tabs" aria-label={$t('race.views')}>
    {#each ['track', 'drivers', 'tower', 'radio'] as tb}<button class:on={tab === tb} onclick={() => (tab = tb as typeof tab)}>{$t(`ms.tab.${tb}`)}</button>{/each}
  </nav>

  <div class="body">
    <section class="towercard card" class:show={tab === 'tower'}>
      <Tower session={s} {order} {investigating} highlight={ids} {focusId} onFocus={(id) => (focusId = id)} />
    </section>

    <section class="midcol">
      <div class="card trackcard" class:show={tab === 'track'}>
        {#if view3d}<Track3D session={s} focus={focusId} highlight={ids} />{:else}<TrackCanvas session={s} {frame} highlight={ids} />{/if}
        <div class="viewsw">
          <button class="pill" class:on={!view3d} onclick={() => (view3d = false)}>2D</button>
          <button class="pill" class:on={view3d} disabled={!gl} onclick={() => (view3d = true)}>3D</button>
        </div>
        {#if !timed}<StartPanel session={s} {frame} difficulty={c.difficulty} onStart={goStart} showGrid={false} />{/if}
        {#if !timed && hdr.phase === 'grid'}
          <StrategyPanel session={s} drivers={ids.map((id) => ({ id, name: driverName(c, id), color: team.color }))} tyreLaps={m.tyreLaps} year={c.year} onGo={goStart} />
        {/if}
        {#if rcMsgs.length && (hdr.phase === 'racing' || timed)}
          <div class="rcbox"><span class="rchead">{$t('race.rcBanner')}</span>{#each rcMsgs as f}<div class="rcline" class:bad={f.tone === 'bad'} class:good={f.tone === 'good'}><span class="mono">{timed ? fmtClock(f.t) : `T${f.lap}`}</span>{fmtFeed(f)}</div>{/each}</div>
        {/if}
        {#if toast}
          <div class="toast" role="status">
            <span>{$t(toast.key, toast.params)}</span>
            {#if toast.id}<button class="btn btn-sm btn-primary" onclick={() => { dossierId = toast!.id!; toast = null; }}>{$t('ms.openFile')}</button>{/if}
            <button class="btn btn-sm" onclick={() => (toast = null)} aria-label={$t('dossier.close')}>✕</button>
          </div>
        {/if}
        {#if paused && !ended && hdr.phase !== 'grid'}<div class="pausetag">{$t('race.paused')}</div>{/if}
      </div>
      <div class="panels" class:show={tab === 'drivers'}>
        {#each ids as id, i}
          <DriverPanel session={s} {frame} driverId={id} name={driverName(c, id)} color={team.color} mate={ids.length > 1 ? s.codeOf(ids.find((x) => x !== id)) : undefined} onSetup={practice ? () => (showSetup = true) : undefined} />
        {/each}
      </div>
    </section>

    <aside class="side" class:show={tab === 'radio'}>
      <section class="card col">
        <span class="card-title">{$t('ms.stewards')}</span>
        {#each myIncidents as inc (inc.id)}
          {@const target = decisionOf(inc)}
          <button class="qitem" class:bad={target && mine.has(target) && inc.decision?.penalty !== 'none'} onclick={() => (dossierId = inc.id)}>
            <span class="row"><strong class="grow">{$t(`inc.type.${inc.type}`)}</strong><span class="mono">{s.codeOf(inc.a)}{inc.b ? ` / ${s.codeOf(inc.b)}` : ''}</span></span>
            <span class="small dim">
              {#if inc.decision}{$t('ms.decision', { p: `pen.${inc.decision.penalty}`, a: target ? s.codeOf(target) : '—' })}
              {:else}{inc.plea ? $t('ms.pleaSent') : $t('ms.underInvestigation')}{/if}
            </span>
          </button>
        {:else}
          <p class="dim small">{$t('ms.noStewards')}</p>
        {/each}
      </section>
      <section class="card col radio">
        <span class="card-title">{$t('ms.radio')}</span>
        <div class="rlist">
          {#each radio as r (r.id)}
            <div class="rmsg" class:rc={r.from === 'rc'}>
              <span class="small"><strong>{radioFrom(r.from)}</strong> <span class="dim mono">{timed ? fmtClock(r.t) : `T${r.lap}`}</span></span>
              <span class="small">{fmtRadio(r)}</span>
              {#if r.incidentId && involves(r.incidentId)}<button class="btn btn-sm" onclick={() => (dossierId = r.incidentId!)}>{$t('ms.openFile')}</button>{/if}
            </div>
          {:else}<span class="dim small">{$t('race.noRadio')}</span>{/each}
        </div>
      </section>
    </aside>
  </div>

  {#if dossierId}
    {#key dossierId}<StewardsDossier session={s} incidentId={dossierId} {frame} career={c} {gl} onClose={() => (dossierId = null)} />{/key}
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
                {#if i < 10 || mine.has(car.driverId)}
                  <li class="row small" class:mine={mine.has(car.driverId)}>
                    <span class="mono dim">{i + 1}</span><span class="cbar" style="background: {car.color}"></span>
                    <span class="grow">{driverName(c, car.driverId)}</span>
                    <span class="mono dim">{timed ? (car.bestLap ? fmtLap(car.bestLap) : '—') : car.status === 'out' ? 'DNF' : car.penaltyTime ? `+${car.penaltyTime} s` : ''}</span>
                  </li>
                {/if}
              {/each}
            </ol>
          </div>
          <div class="col">
            <span class="card-title">{$t('ms.stewards')}</span>
            {#each myIncidents as inc}
              {@const target = decisionOf(inc)}
              <div class="row small rep"><span class="grow">{$t(`inc.type.${inc.type}`)} · {s.codeOf(inc.a)}{inc.b ? ` / ${s.codeOf(inc.b)}` : ''}</span><strong>{inc.decision ? $t(`pen.${inc.decision.penalty}`) : '—'}</strong>{#if target}<span class="dim">({s.codeOf(target)})</span>{/if}</div>
            {:else}<p class="dim small">{$t('ms.noStewards')}</p>{/each}
            {#if !timed && myIncidents.some((i) => i.decision)}<p class="dim small">{$t('ms.reviewHint')}</p>{/if}
          </div>
        </div>
        <button class="btn btn-primary" onclick={finish}>{$t('race.continue')}</button>
      </div>
    </div>
  {:else if hdr.phase !== 'grid' && !dossierId}
    <button class="btn btn-sm simrest" onclick={simulateRest}>{$t('race.simulateRest')}</button>
  {/if}
</div>
{/if}

<style>
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 16%, transparent); margin-right: 4px; }
  .ms { min-height: 100vh; display: flex; flex-direction: column; }
  .top { background: linear-gradient(180deg, #121821, var(--bg2)); border-bottom: 1px solid var(--line); padding: 10px 16px; display: flex; flex-direction: column; gap: 8px; position: sticky; top: 0; z-index: 20; }
  .topline { gap: 14px; }
  .tvbox { display: flex; flex-direction: column; line-height: 1.15; border-left: 4px solid var(--tc); padding-left: 10px; }
  .gp { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dim); }
  .sname { font-family: var(--display); font-size: 17px; }
  .lapbox { display: flex; flex-direction: column; line-height: 1.1; background: #0b0e13; border: 1px solid var(--line2); border-radius: 8px; padding: 4px 12px; }
  .lapbox .dim { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; }
  .lapbox strong { font-size: 18px; }
  .flag { display: inline-flex; align-items: center; gap: 6px; font-weight: 800; font-size: 13px; color: var(--fc); border: 1px solid var(--fc); padding: 5px 10px; border-radius: 6px; text-transform: uppercase; }
  .fl { width: 12px; height: 12px; border-radius: 2px; background: var(--fc); }
  .small { font-size: 12px; }
  p { margin: 0; }
  .forecast { color: var(--blue); font-weight: 700; background: rgba(62, 142, 247, 0.12); padding: 4px 8px; border-radius: 6px; }
  .slowed { display: inline-flex; align-items: center; gap: 8px; background: rgba(245, 165, 36, 0.14); border: 1px solid var(--accent); color: var(--accent); font-weight: 700; font-size: 12px; padding: 3px 4px 3px 10px; border-radius: 8px; }
  .ctrl { display: flex; gap: 3px; background: var(--panel2); padding: 3px; border-radius: 8px; }
  .sp { min-width: 44px; min-height: 36px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 13px; }
  .sp.on { background: var(--accent); color: #0e1116; font-weight: 700; }
  .gm { max-width: 640px; }
  .tabs { display: none; }
  .body { flex: 1; display: grid; grid-template-columns: 300px minmax(0, 1fr) 320px; gap: 12px; padding: 12px; }
  .towercard { padding: 10px 0 6px; overflow: auto; max-height: calc(100vh - 150px); }
  .midcol { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .trackcard { position: relative; padding: 8px; height: 44vh; min-height: 300px; display: flex; overflow: hidden; }
  .viewsw { position: absolute; top: 34px; left: 10px; display: flex; gap: 6px; z-index: 3; }
  .panels { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
  .rcbox { position: absolute; left: 12px; bottom: 12px; z-index: 4; max-width: min(560px, 70%); display: flex; flex-direction: column; gap: 3px; pointer-events: none; }
  .rchead { align-self: flex-start; background: #fff; color: #0e1116; font-weight: 800; font-size: 10.5px; letter-spacing: 0.12em; padding: 3px 8px; border-radius: 3px 3px 0 0; }
  .rcline { background: rgba(10, 12, 16, 0.92); border-left: 3px solid var(--yellow); color: #fff; font-size: 13px; padding: 5px 10px; display: flex; gap: 10px; }
  .rcline .mono { color: var(--dim); font-size: 12px; }
  .rcline.bad { border-left-color: var(--red); }
  .rcline.good { border-left-color: var(--green); }
  .toast { position: absolute; top: 12px; bottom: auto; left: 50%; transform: translateX(-50%); z-index: 7; display: flex; align-items: center; gap: 8px; background: rgba(22, 27, 34, 0.97); border: 1px solid var(--accent); border-radius: 10px; padding: 8px 10px 8px 14px; font-size: 13px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5); max-width: 90%; }
  .pausetag { position: absolute; top: 12px; right: 12px; background: var(--accent); color: #0e1116; font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 6px; z-index: 3; }
  .side { display: flex; flex-direction: column; gap: 12px; min-width: 0; max-height: calc(100vh - 150px); }
  .qitem { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel2); text-align: left; font-size: 13px; }
  .qitem.bad { border-color: var(--red); }
  .radio { flex: 1; overflow: auto; min-height: 160px; }
  .rlist { display: flex; flex-direction: column; gap: 8px; overflow: auto; }
  .rmsg { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 8px; background: var(--panel2); border-left: 3px solid var(--line2); }
  .rmsg.rc { border-left-color: var(--accent); }
  .modal { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; z-index: 50; padding: 16px; }
  .endcard { width: min(820px, 100%); max-height: 90vh; overflow: auto; }
  .endgrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 18px; }
  .final { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .final .mine { background: rgba(245, 165, 36, 0.12); border-radius: 6px; }
  .cbar { display: inline-block; width: 4px; height: 16px; border-radius: 2px; }
  .rep { background: var(--panel2); border-radius: 6px; padding: 6px 8px; gap: 6px; }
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
