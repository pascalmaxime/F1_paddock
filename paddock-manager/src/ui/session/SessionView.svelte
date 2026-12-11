<script lang="ts">
  // Écran de séance du directeur de course.
  // Gauche : tour de chronométrage. Centre : piste (3D / 2D), procédure de départ, messages de
  // la direction de course. Droite : incidents (dossiers) et radio. Un dossier s'ouvre en volet
  // avec tout ce qu'il faut pour juger.
  import { onMount, onDestroy } from 'svelte';
  import { career, screen, settings, touch, saveCareer } from '../../stores';
  import { t } from '../../i18n';
  import { activeSession, lastResults } from './active';
  import { finishSession } from '../../engine/weekend';
  import { applyDecisionEffects } from '../../engine/decisions';
  import { applyRep, setRepScale } from '../../world/reputation';
  import { SERIES_REP, SERIES_COLOR, seriesName } from '../../world/feeder';
  import { ladder } from '../../world/rules';
  import { driverName, teamOf, licenceTotal } from '../../world/career';
  import { fmtLap, fmtClock } from '../../lib/util';
  import { sfx } from '../../lib/sound';
  import TrackCanvas from './TrackCanvas.svelte';
  import Track3D from './Track3D.svelte';
  import Tower from './Tower.svelte';
  import StartPanel from './StartPanel.svelte';
  import IncidentDossier from './IncidentDossier.svelte';
  import { webglAvailable } from '../three/world';
  import Gauges from '../hub/Gauges.svelte';
  import type { Incident, Penalty } from '../../types';

  const act = $activeSession!;
  const s = act.session;
  const c = $career!;
  const series = act.series ?? s.cfg.series ?? 'f1';
  // F2 / F3 : décisions moins exposées qu'en F1
  setRepScale(SERIES_REP[series]);
  onDestroy(() => setRepScale(1));
  const sessionLabel = series === 'f1' ? `session.${act.kind}` : `session.f.${act.kind}`;
  const easy = c.difficulty === 'exploration' || c.difficulty === 'facile';
  const showReference = c.difficulty === 'exploration' || c.difficulty === 'facile' || c.difficulty === 'moyen';

  let frame = $state(0);
  let speed = $state(act.resumedFromSim ? 1 : $settings.defaultSpeed);
  let paused = $state(act.resumedFromSim);
  let selectedId: string | null = $state(null);
  let dossierId: string | null = $state(null);
  let tab: 'track' | 'tower' | 'incidents' | 'radio' = $state('track');
  let lastAttention = s.attention;
  let slowed: { what: string; from: number } | null = $state(null);
  let focusId: string | null = $state(null);
  let toast: { id: string; key: string } | null = $state(null);
  const gl = webglAvailable();
  let view3d = $state(gl && $settings.view3d !== false);
  let lastFlag = s.flag;
  let lastRadio = s.radio.length;
  let lastPhase = s.startPhase;
  let speedBeforeStart: number | null = null;
  let ended = $state(false);
  let topH = $state(110);
  const decidedAtStart = new Set(s.incidents.filter((i) => i.status !== 'pending').map((i) => i.id));

  // outil de test : ?debug dans l'adresse expose la séance dans la console
  if (typeof location !== 'undefined' && location.search.includes('debug')) (window as unknown as { __session: typeof s }).__session = s;

  if (act.resumedFromSim) {
    s.interrupt = false;
    const first = s.pendingIncidents()[0] ?? s.interventions()[0];
    if (first) openDossier(first.id);
  }

  onMount(() => {
    let last = performance.now();
    let acc = 0;
    let raf = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      if (!paused && !s.finished && !s.question) s.step(dt * speed);
      afterStep();
      acc += dt;
      if (acc > 0.08) { frame++; acc = 0; }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  });

  function afterStep() {
    // procédure de départ : tour de formation accéléré, feux en temps réel
    if (s.startPhase !== lastPhase) {
      if (s.startPhase === 'formation' && lastPhase === 'grid') { speedBeforeStart = speed; if (speed < 16) speed = 16; paused = false; }
      if (s.startPhase === 'lights') { speed = 1; paused = false; sfx.flag(); }
      if (s.startPhase === 'racing' && speedBeforeStart !== null) { speed = speedBeforeStart; speedBeforeStart = null; }
      lastPhase = s.startPhase;
    }
    // événement important : retour en x1 quel que soit le niveau, et pause en Exploration / Facile.
    if (s.attention !== lastAttention) {
      lastAttention = s.attention;
      const what = s.attentionWhat;
      if (what === 'clear' || what === 'segment') sfx.flag(); else sfx.incident();
      if (what === 'crash') {
        const crash = s.interventions().at(-1);
        if (crash) { openDossier(crash.id); toast = null; }
      } else if (what === 'incident') {
        const p = s.pendingIncidents().at(-1);
        if (p) {
          selectedId = p.id;
          if (easy && !dossierId) openDossier(p.id);
          else if (!dossierId) toast = { id: p.id, key: `inc.type.${p.type}` };
        }
      }
      if (what !== 'stall' && what !== 'segment') {
        if (speed > 1) { slowed = { what, from: slowed?.from ?? speed }; speed = 1; }
        else if (slowed) slowed = { ...slowed, what };
      }
      if (easy && what !== 'clear' && what !== 'stall' && what !== 'segment') paused = true;
    }
    if (s.flag !== lastFlag) {
      if (s.flag === 'sc' || s.flag === 'vsc') sfx.sc();
      else if (s.flag === 'red') sfx.red();
      else if (s.flag === 'chequered') sfx.chequered();
      else sfx.flag();
      lastFlag = s.flag;
    }
    if (s.radio.length !== lastRadio) { if (s.radio[0]?.from !== 'rc') sfx.radio(); lastRadio = s.radio.length; }
    if (s.repEvents.length) {
      for (const e of s.repEvents) applyRep(c, e.gauge, e.delta, e.key, e.params ?? {}, { team: e.team, driver: e.driver });
      s.repEvents = [];
      touch();
    }
    if (s.finished && !ended) { ended = true; paused = true; dossierId = null; slowed = null; toast = null; }
  }

  const stOf = (inc: Incident) => (inc.type === 'crash' && inc.status === 'pending' ? (inc.recovery ? 'recovering' : 'intervention') : inc.status);
  function resumeSpeed() {
    if (!slowed) return;
    speed = slowed.from;
    slowed = null;
    paused = false;
  }
  function setSpeed(sp: number) {
    speed = sp;
    paused = false;
    slowed = null;
  }
  function toggleView(v: boolean) {
    view3d = v;
    $settings.view3d = v;
  }
  function openDossier(id: string) {
    selectedId = id;
    dossierId = id;
    toast = null;
  }
  function closeDossier() {
    dossierId = null;
    if (easy && !s.pendingIncidents().length && !s.interventions().length) paused = false;
  }

  function startRace(mode: 'standing' | 'sc') {
    s.startFormation(mode);
    sfx.click();
  }
  function validate(resp: 'a' | 'b' | 'none', pen: Penalty) {
    const inc = s.incidents.find((i) => i.id === dossierId);
    if (!inc || inc.status !== 'pending') return;
    s.applyDecision(inc.id, resp, pen);
    applyDecisionEffects(c, inc, resp, pen);
    sfx.decision();
    touch();
    nextPending();
  }
  function defer() {
    if (!dossierId) return;
    s.defer(dossierId);
    sfx.click();
    nextPending();
  }
  function nextPending() {
    const p = s.pendingIncidents();
    if (p[0]) openDossier(p[0].id);
    else { dossierId = null; selectedId = null; if (easy && !s.interventions().length) paused = false; }
  }
  function deploy(level: number) {
    s.deploy(level);
    sfx.click();
    if (easy && !s.pendingIncidents().length && !dossierId) paused = false;
  }
  function marshals(id: string) {
    s.dispatchMarshals(id);
    sfx.click();
    if (easy) paused = false;
  }
  function restart() {
    s.endNeutral();
    sfx.flag();
    if (dossierId && s.incidents.find((i) => i.id === dossierId)?.status === 'cleared') dossierId = null;
  }

  async function finish() {
    const rows = finishSession(c, act.roundIdx, s);
    lastResults.update((r) => ({ ...r, [`${series}:${act.kind}`]: rows }));
    touch();
    await saveCareer();
    activeSession.set(null);
    screen.set('weekend');
  }
  function simulateRest() {
    // laisse l'automatisme terminer la séance (décisions selon ton style)
    dossierId = null;
    s.cfg.autoDecide = true;
    s.skipStart();
    for (const inc of s.pendingIncidents()) {
      const l = ladder(inc.type, c.rules);
      s.applyDecision(inc.id, 'a', l[Math.min(1, l.length - 1)], true);
    }
    if (s.neutral && !s.neutral.resolved) s.deploy(s.effectiveNeed(s.neutral.need));
    for (const inc of s.interventions()) s.dispatchMarshals(inc.id, true);
    s.runToEnd();
    if (s.interrupt) { s.interrupt = false; s.runToEnd(); }
    afterStep();
  }

  // Le moteur mute ses objets en place : à chaque image on en donne des copies à l'affichage.
  const order = $derived.by(() => { void frame; return s.order().map((car) => ({ ...car })); });
  const pending = $derived.by(() => { void frame; return s.pendingIncidents(); });
  const incList = $derived.by(() => { void frame; return s.incidents.slice().reverse().slice(0, 14).map((i) => ({ ...i })); });
  const hdr = $derived.by(() => {
    void frame;
    return { flag: s.flag, timeLeft: s.timeLeft(), lap: s.currentLap(), rain: s.rain, question: s.question ? { ...s.question } : null, interventions: s.interventions().length, phase: s.startPhase, t: s.t, seg: s.segment };
  });
  const radio = $derived.by(() => { void frame; return s.radio.slice(0, 30).map((m) => ({ ...m })); });
  const feed = $derived.by(() => { void frame; return s.feed.slice(0, 40); });
  // messages de la direction de course : les 3 derniers importants, 25 s de séance
  const rcMsgs = $derived.by(() => { void frame; return s.feed.filter((f) => f.tone && s.t - f.t < 25).slice(0, 3); });
  const investigating = $derived.by(() => { void frame; const set = new Set<string>(); for (const i of s.pendingIncidents()) { set.add(i.a); if (i.b) set.add(i.b); } return set; });
  const selInc = $derived.by(() => { void frame; return s.incidents.find((i) => i.id === selectedId) ?? null; });
  const highlight = $derived(selInc ? [selInc.a, selInc.b ?? ''].filter(Boolean) : []);
  const timed = s.isTimed();
  const focusCar = $derived.by(() => { void frame; const car = focusId ? s.carOf(focusId) : undefined; return car ? { ...car, pos: s.order().findIndex((x) => x.driverId === car.driverId) + 1 } : null; });

  const teamName = (id: string) => (id === 'rc' ? $t('radio.rc') : id === 'team-staff' ? $t('radio.staff') : c.teams[id]?.name ?? id);
  const flagColor: Record<string, string> = { green: 'var(--green)', yellow: 'var(--yellow)', vsc: 'var(--yellow)', sc: 'var(--yellow)', red: 'var(--red)', chequered: 'var(--text)' };
  const remaining = (inc: Incident) => (inc.deadline !== undefined ? Math.max(0, Math.ceil(inc.deadline - s.t)) : null);
  const needLabel = $derived.by(() => { void frame; return s.neutral && !s.neutral.resolved && s.neutral.recommended ? s.neutralKey(s.effectiveNeed(s.neutral.need)) : null; });
  const fmtFeed = (f: { key: string; params: Record<string, string | number> }) => $t(f.key, { ...f.params, p: f.params.p ? `pen.${f.params.p}` : '' });

  // rapport des commissaires (fin de séance)
  const report = $derived.by(() => {
    if (!ended) return null;
    const mine = s.incidents.filter((i) => !decidedAtStart.has(i.id) && i.type !== 'crash');
    return {
      decided: mine.filter((i) => i.decision).map((i) => ({ ...i })),
      expired: mine.filter((i) => i.status === 'expired').length,
      crashes: s.incidents.filter((i) => i.type === 'crash').length,
      neutralPct: Math.round((s.neutralTime / Math.max(1, s.t - s.racingSince)) * 100),
      overtakes: s.overtakes
    };
  });
</script>

<div class="sv" class:paused>
  <header class="top" bind:clientHeight={topH}>
    <div class="row wrap topline">
      <div class="tvbox">
        <span class="gp">{#if series !== 'f1'}<span class="stag" style="--sc: {SERIES_COLOR[series]}">{seriesName(series, c.year)}</span> {/if}{c.calendar[act.roundIdx]?.name}</span>
        <strong class="sname">{$t(sessionLabel)}{s.segmentInfo() ? ` · Q${hdr.seg + 1}` : ''}</strong>
      </div>
      <div class="lapbox mono">
        {#if timed}<span class="dim">{$t('race.timeLeft')}</span><strong>{fmtClock(hdr.timeLeft)}</strong>
        {:else if hdr.phase !== 'racing'}<span class="dim">{$t('race.lap')}</span><strong>— / {s.cfg.laps}</strong>
        {:else}<span class="dim">{$t('race.lap')}</span><strong>{hdr.lap} / {s.cfg.laps}</strong>{/if}
      </div>
      <span class="flag" style="--fc: {flagColor[hdr.flag]}"><span class="fl"></span>{$t(`flagstate.${hdr.flag}`)}</span>
      <span class="muted small">{hdr.rain > 0.5 ? '🌧 ' + $t('race.rain') : hdr.rain > 0.2 ? '🌦 ' + $t('race.damp') : '☀ ' + $t('race.dry')}</span>
      {#if slowed}
        <span class="slowed" role="status">{$t('race.slowed', { what: $t(`race.slow.${slowed.what}`) })}
          <button class="btn btn-sm" onclick={resumeSpeed}>{$t('race.resumeSpeed', { n: slowed.from })}</button>
        </span>
      {/if}
      <div class="grow"></div>
      <div class="ctrl" role="group" aria-label={$t('race.speed')}>
        <button class="sp" class:on={paused} onclick={() => (paused = !paused)} aria-label={paused ? $t('race.resume') : $t('race.pause')}>{paused ? '▶' : '❚❚'}</button>
        {#each [1, 4, 16, 64] as sp}
          <button class="sp mono" class:on={!paused && speed === sp} onclick={() => setSpeed(sp)}>x{sp}</button>
        {/each}
      </div>
    </div>
    <div class="row wrap neutral">
      <span class="dim small">{$t('race.neutral')}</span>
      <button class="nbtn y" disabled={hdr.phase !== 'racing' && !timed} onclick={() => deploy(1)}>{$t('flag.yellow')}</button>
      <button class="nbtn y" disabled={!c.rules.vsc || timed || hdr.phase !== 'racing'} onclick={() => deploy(2)}>VSC</button>
      <button class="nbtn y" disabled={timed || hdr.phase !== 'racing'} onclick={() => deploy(3)}>Safety Car</button>
      <button class="nbtn r" disabled={hdr.phase !== 'racing' && !timed} onclick={() => deploy(4)}>{$t('flag.red')}</button>
      <button class="nbtn g" disabled={hdr.flag === 'green' || hdr.flag === 'chequered'} onclick={restart}>{$t('race.endNeutral')}</button>
      {#if needLabel}
        <span class="reco" role="status">{$t('race.recommend', { level: needLabel })}
          <button class="btn btn-sm btn-primary" onclick={() => deploy(s.effectiveNeed(s.neutral!.need))}>{$t('race.accept')}</button>
          <button class="btn btn-sm" onclick={() => { s.neutral!.recommended = false; if (easy) paused = false; }}>{$t('race.refuse')}</button>
        </span>
      {/if}
      <div class="grow"></div>
      <div class="gauges-mini"><Gauges compact /></div>
    </div>
  </header>

  <nav class="tabs" aria-label={$t('race.views')}>
    {#each ['track', 'tower', 'incidents', 'radio'] as tb}
      <button class:on={tab === tb} onclick={() => (tab = tb as typeof tab)}>{$t(`race.tab.${tb}`)}{#if tb === 'incidents' && pending.length + hdr.interventions}<span class="badge">{pending.length + hdr.interventions}</span>{/if}</button>
    {/each}
  </nav>

  <div class="body">
    <section class="towercard card" class:show={tab === 'tower'} aria-label={$t('race.tab.tower')}>
      <Tower session={s} {order} {investigating} {highlight} {focusId} onFocus={(id) => (focusId = focusId === id ? null : id)} />
      <p class="legend dim">{$t('tower.legend')}</p>
    </section>

    <section class="center" class:show={tab === 'track'}>
      <div class="card trackcard">
        {#if view3d}
          <Track3D session={s} focus={focusId} {highlight} />
        {:else}
          <TrackCanvas session={s} {frame} {highlight} />
        {/if}
        <div class="viewsw" role="group" aria-label={$t('race.view')}>
          <button class="pill" class:on={!view3d} onclick={() => toggleView(false)}>2D</button>
          <button class="pill" class:on={view3d} disabled={!gl} title={gl ? '' : $t('race.no3d')} onclick={() => toggleView(true)}>3D</button>
        </div>
        {#if !timed}<StartPanel session={s} {frame} difficulty={c.difficulty} onStart={startRace} />{/if}
        {#if rcMsgs.length && hdr.phase === 'racing' || rcMsgs.length && timed}
          <div class="rcbox" aria-live="polite">
            <span class="rchead">{$t('race.rcBanner')}</span>
            {#each rcMsgs as m}<div class="rcline" class:bad={m.tone === 'bad'} class:good={m.tone === 'good'}><span class="mono">{timed ? fmtClock(m.t) : `T${m.lap}`}</span>{fmtFeed(m)}</div>{/each}
          </div>
        {/if}
        {#if toast}
          <div class="toast" role="status">
            <span>🔍 {$t('race.newIncident', { type: $t(toast.key) })}</span>
            <button class="btn btn-sm btn-primary" onclick={() => openDossier(toast!.id)}>{$t('race.openDossier')}</button>
            <button class="btn btn-sm" onclick={() => (toast = null)} aria-label={$t('dossier.close')}>✕</button>
          </div>
        {/if}
        {#if focusCar}
          <div class="focuscard">
            <div class="row"><span class="cbar" style="background: {focusCar.color}"></span><strong class="grow">{driverName(c, focusCar.driverId)}</strong><button class="x" onclick={() => (focusId = null)} aria-label={$t('dossier.close')}>✕</button></div>
            <span class="dim small">{teamOf(c, focusCar.driverId)?.name ?? ''}</span>
            <div class="fgrid small">
              <span class="dim">{$t('focus.pos')}</span><strong class="mono">P{focusCar.pos}</strong>
              <span class="dim">{$t('focus.grid')}</span><span class="mono">P{focusCar.gridPos + 1}</span>
              <span class="dim">{$t('focus.last')}</span><span class="mono">{focusCar.lastLap ? fmtLap(focusCar.lastLap) : '—'}</span>
              <span class="dim">{$t('focus.best')}</span><span class="mono">{focusCar.bestLap ? fmtLap(focusCar.bestLap) : '—'}</span>
              <span class="dim">{$t('focus.tyre')}</span><span class="mono">{focusCar.tyre} · {focusCar.tyreAge} {$t('common.lapShort')}</span>
              <span class="dim">{$t('focus.stops')}</span><span class="mono">{focusCar.stops}</span>
              {#if c.rules.licencePoints && c.drivers[focusCar.driverId]}<span class="dim">{$t('focus.licence')}</span><span class="mono">{licenceTotal(c, c.drivers[focusCar.driverId])} / 12</span>{/if}
              {#if focusCar.penaltyTime}<span class="dim">{$t('focus.penalty')}</span><span class="mono" style="color: var(--red)">+{focusCar.penaltyTime} s</span>{/if}
            </div>
          </div>
        {/if}
        {#if paused && !ended && hdr.phase !== 'grid'}<div class="pausetag">{$t('race.paused')}</div>{/if}
      </div>
      <div class="card feed" aria-label={$t('race.feed')}>
        {#each feed as f}
          <div class="fline" class:warn={f.tone === 'warn'} class:bad={f.tone === 'bad'} class:good={f.tone === 'good'}><span class="mono dim">{timed ? fmtClock(f.t) : `T${f.lap}`}</span><span>{fmtFeed(f)}</span></div>
        {/each}
      </div>
    </section>

    <aside class="side" class:show={tab === 'incidents' || tab === 'radio'}>
      <section class="card incs" class:hide-m={tab === 'radio'}>
        <div class="row"><span class="card-title grow">{$t('race.incidents')}</span><span class="dim small">{pending.length} {$t('race.pending')}{hdr.interventions ? ` · ${hdr.interventions} ${$t('inc.status.intervention').toLowerCase()}` : ''}</span></div>
        <div class="queue">
          {#each incList as inc (inc.id)}
            {@const rem = inc.status === 'pending' ? remaining(inc) : null}
            <button class="qitem" class:on={selectedId === inc.id} class:done={inc.status !== 'pending'} class:crash={inc.type === 'crash' && inc.status === 'pending'} onclick={() => openDossier(inc.id)}>
              <div class="row">
                <span class="mono dim small">{timed ? fmtClock(inc.t) : `T${inc.lap}`} · V{inc.corner}</span>
                <span class="grow"></span>
                {#if rem !== null}<span class="mono small" class:hot={rem < 30}>{rem} s</span>{/if}
                <span class="tag st-{stOf(inc)}">{$t(`inc.status.${stOf(inc)}`)}</span>
              </div>
              <div class="row">
                <strong class="grow ell">{$t(`inc.type.${inc.type}`)}</strong>
                <span class="mono">{s.codeOf(inc.a)}{inc.b ? ` / ${s.codeOf(inc.b)}` : ''}</span>
              </div>
              {#if inc.decision}<span class="small dim">→ {$t(`pen.${inc.decision.penalty}`)}{inc.decision.responsible !== 'none' ? ` (${s.codeOf(inc.decision.responsible === 'a' ? inc.a : inc.b)})` : ''}</span>{/if}
            </button>
          {:else}
            <span class="dim small">{$t('race.noIncident')}</span>
          {/each}
        </div>
      </section>

      <section class="card radio" class:hide-m={tab === 'incidents'}>
        <span class="card-title">{$t('race.radio')}</span>
        <div class="rlist">
          {#each radio as m (m.id)}
            <div class="rmsg" class:rc={m.from === 'rc'} class:comp={m.kind === 'complaint'}>
              <span class="small"><strong style="color: {m.from === 'rc' ? 'var(--accent)' : c.teams[m.from]?.color ?? 'var(--muted)'}">{teamName(m.from)}</strong> <span class="dim mono">{timed ? fmtClock(m.t) : `T${m.lap}`}</span></span>
              <span class="small">{$t(m.key, { ...m.params, p: m.params.p ? `pen.${m.params.p}` : '', level: m.params.level ?? '' })}</span>
              {#if m.kind === 'complaint' && !m.answered}
                <span class="row">
                  <button class="btn btn-sm" onclick={() => s.answerRadio(m.id, 'radio.answer.noted')}>{$t('radio.btn.noted')}</button>
                  <button class="btn btn-sm" onclick={() => s.answerRadio(m.id, 'radio.answer.investigating')}>{$t('radio.btn.investigating')}</button>
                  {#if m.incidentId}<button class="btn btn-sm" onclick={() => openDossier(m.incidentId!)}>{$t('race.openDossier')}</button>{/if}
                </span>
              {/if}
            </div>
          {:else}<span class="dim small">{$t('race.noRadio')}</span>{/each}
        </div>
      </section>
    </aside>
  </div>

  {#if dossierId}
    {#key dossierId}
    <IncidentDossier session={s} incidentId={dossierId} {frame} career={c} {gl} top={topH}
      onClose={closeDossier} onValidate={validate} onDefer={series === 'f1' ? defer : undefined}
      onMarshals={() => marshals(dossierId!)} onDeploy={deploy} onRestart={restart} />
    {/key}
  {/if}

  {#if hdr.question?.kind === 'extend'}
    <div class="modal" role="dialog" aria-modal="true">
      <div class="card col">
        <h2>{$t('race.extendTitle')}</h2>
        <p class="muted">{$t('race.extendBody')}</p>
        <div class="row"><button class="btn btn-primary" onclick={() => s.answerExtend(true)}>{$t('race.extend')}</button><button class="btn" onclick={() => s.answerExtend(false)}>{$t('race.noExtend')}</button></div>
      </div>
    </div>
  {:else if hdr.question?.kind === 'abort'}
    <div class="modal" role="dialog" aria-modal="true">
      <div class="card col">
        <span class="kicker">{$t('abort.kicker')}</span>
        <h2>{$t('abort.title', { a: s.codeOf(hdr.question.driverId) })}</h2>
        <p class="muted">{$t('abort.body')}</p>
        {#if easy || c.difficulty === 'moyen'}<p class="advice">💡 {$t('abort.advice')}</p>{/if}
        <div class="col">
          <button class="btn btn-primary" onclick={() => { s.answerAbort(true); sfx.flag(); }}>{$t('abort.yes')}</button>
          <button class="btn" onclick={() => { s.answerAbort(false); sfx.click(); }}>{$t('abort.no')}</button>
        </div>
      </div>
    </div>
  {/if}

  {#if ended && report}
    <div class="modal" role="dialog" aria-modal="true">
      <div class="card col endcard">
        <h2>{$t('race.ended', { s: sessionLabel })}</h2>
        {#if pending.length}<p class="warnline small">{$t('race.pendingAtEnd', { n: pending.length })}</p>{/if}
        <div class="endgrid">
          <div class="col">
            <span class="card-title">{$t('report.classification')}</span>
            <ol class="final">
              {#each order.slice(0, 10) as car, i (car.driverId)}
                {@const ch = timed ? 0 : car.gridPos - i}
                <li class="row small">
                  <span class="mono dim">{i + 1}</span><span class="cbar" style="background: {car.color}"></span>
                  <span class="grow">{driverName(c, car.driverId)}</span>
                  {#if ch}<span class="mono chg" class:up={ch > 0}>{ch > 0 ? `▲${ch}` : `▼${-ch}`}</span>{/if}
                  <span class="mono dim">{timed ? fmtLap(car.bestLap) : car.penaltyTime ? `+${car.penaltyTime} s` : ''}</span>
                </li>
              {/each}
            </ol>
          </div>
          <div class="col">
            <span class="card-title">{$t('report.title')}</span>
            {#if report.decided.length}
              <ul class="rep">
                {#each report.decided as inc}
                  {@const d = inc.decision!}
                  <li class="small">
                    <strong>{$t(`inc.type.${inc.type}`)}</strong> · {s.codeOf(inc.a)}{inc.b ? ` / ${s.codeOf(inc.b)}` : ''}
                    <span class="dim">→</span> {$t(`pen.${d.penalty}`)}{d.responsible !== 'none' ? ` (${s.codeOf(d.responsible === 'a' ? inc.a : inc.b)})` : ''}
                    {#if inc.status === 'auto'}<span class="dim">· {$t('inc.status.auto')}</span>{/if}
                    {#if showReference}
                      {@const okResp = d.responsible === inc.truth.responsible}
                      {@const okPen = d.penalty === inc.truth.ideal}
                      <span class="ref" class:good={okResp && okPen} class:mid={okResp && !okPen} class:bad={!okResp}>
                        {okResp && okPen ? $t('report.match') : $t('report.reference', { p: `pen.${inc.truth.ideal}`, who: inc.truth.responsible === 'none' ? $t('inc.racing') : s.codeOf(inc.truth.responsible === 'a' ? inc.a : inc.b) })}
                      </span>
                    {/if}
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="dim small">{$t('report.none')}</p>
            {/if}
            {#if report.expired}<p class="warnline small">{$t('report.expired', { n: report.expired })}</p>{/if}
            <div class="stats small">
              <span>{$t('report.crashes', { n: report.crashes })}</span>
              {#if !timed}<span>{$t('report.overtakes', { n: report.overtakes })}</span><span>{$t('report.neutral', { n: report.neutralPct })}</span>{/if}
            </div>
            {#if !showReference}<p class="dim small">{$t('report.hidden')}</p>{/if}
          </div>
        </div>
        <button class="btn btn-primary" onclick={finish}>{$t('race.continue')}</button>
      </div>
    </div>
  {:else if hdr.phase !== 'grid' && !dossierId}
    <button class="btn btn-sm simrest" onclick={simulateRest}>{$t('race.simulateRest')}</button>
  {/if}
</div>

<style>
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 16%, transparent); margin-right: 4px; }
  .sv { min-height: 100vh; display: flex; flex-direction: column; }
  .top { background: linear-gradient(180deg, #121821, var(--bg2)); border-bottom: 1px solid var(--line); padding: 10px 16px; display: flex; flex-direction: column; gap: 8px; position: sticky; top: 0; z-index: 20; }
  .topline { gap: 14px; }
  .tvbox { display: flex; flex-direction: column; line-height: 1.15; border-left: 4px solid var(--accent); padding-left: 10px; }
  .gp { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dim); }
  .sname { font-family: var(--display); font-size: 17px; }
  .lapbox { display: flex; flex-direction: column; line-height: 1.1; background: #0b0e13; border: 1px solid var(--line2); border-radius: 8px; padding: 4px 12px; }
  .lapbox .dim { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; }
  .lapbox strong { font-size: 18px; }
  .small { font-size: 12px; }
  .flag { display: inline-flex; align-items: center; gap: 6px; font-weight: 800; font-size: 13px; color: var(--fc); border: 1px solid var(--fc); padding: 5px 10px; border-radius: 6px; text-transform: uppercase; letter-spacing: 0.04em; }
  .fl { width: 12px; height: 12px; border-radius: 2px; background: var(--fc); }
  .ctrl { display: flex; gap: 3px; background: var(--panel2); padding: 3px; border-radius: 8px; }
  .sp { min-width: 44px; min-height: 36px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font-size: 13px; }
  .sp.on { background: var(--accent); color: #0e1116; font-weight: 700; }
  .neutral { gap: 6px; }
  .nbtn { min-height: 34px; padding: 0 12px; border-radius: 7px; background: transparent; font-size: 13px; font-weight: 600; }
  .nbtn:disabled { opacity: 0.35; }
  .nbtn.y { border: 1px solid var(--yellow); color: var(--yellow); }
  .nbtn.r { border: 1px solid var(--red); color: var(--red); }
  .nbtn.g { border: 1px solid var(--green); color: var(--green); }
  .reco { display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 8px; background: rgba(245, 165, 36, 0.12); font-size: 13px; }
  .gauges-mini { width: 520px; max-width: 100%; }
  .tabs { display: none; }
  .body { flex: 1; display: grid; grid-template-columns: 330px minmax(0, 1fr) 340px; gap: 12px; padding: 12px; min-height: 0; }
  .towercard { padding: 10px 0 6px; overflow: auto; max-height: calc(100vh - 140px); display: flex; flex-direction: column; }
  .legend { font-size: 10.5px; padding: 6px 10px 0; margin: 0; }
  .center { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
  .trackcard { position: relative; padding: 8px; flex: 1; min-height: 360px; display: flex; overflow: hidden; }
  .slowed { display: inline-flex; align-items: center; gap: 8px; background: rgba(245, 165, 36, 0.14); border: 1px solid var(--accent); color: var(--accent); font-weight: 700; font-size: 12px; padding: 3px 4px 3px 10px; border-radius: 8px; }
  .viewsw { position: absolute; top: 34px; left: 10px; display: flex; gap: 6px; z-index: 3; }
  .rcbox { position: absolute; left: 12px; bottom: 12px; z-index: 4; max-width: min(560px, 70%); display: flex; flex-direction: column; gap: 3px; pointer-events: none; }
  .rchead { align-self: flex-start; background: #fff; color: #0e1116; font-weight: 800; font-size: 10.5px; letter-spacing: 0.12em; padding: 3px 8px; border-radius: 3px 3px 0 0; }
  .rcline { background: rgba(10, 12, 16, 0.92); border-left: 3px solid var(--yellow); color: #fff; font-size: 13px; padding: 5px 10px; display: flex; gap: 10px; }
  .rcline .mono { color: var(--dim); font-size: 12px; }
  .rcline.bad { border-left-color: var(--red); }
  .rcline.good { border-left-color: var(--green); }
  .toast { position: absolute; top: 12px; bottom: auto; left: 50%; transform: translateX(-50%); z-index: 5; display: flex; align-items: center; gap: 8px; background: rgba(22, 27, 34, 0.97); border: 1px solid #F5D90A; border-radius: 10px; padding: 8px 10px 8px 14px; font-size: 13px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5); }
  .focuscard { position: absolute; right: 12px; bottom: 12px; z-index: 4; width: 230px; background: rgba(14, 17, 22, 0.94); border: 1px solid var(--line2); border-radius: 10px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; }
  .fgrid { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin-top: 4px; }
  .x { border: 0; background: transparent; color: var(--dim); font-size: 13px; }
  .cbar { display: inline-block; width: 4px; height: 16px; border-radius: 2px; flex-shrink: 0; }
  .pausetag { position: absolute; top: 12px; right: 12px; background: var(--accent); color: #0e1116; font-weight: 700; font-size: 12px; padding: 4px 10px; border-radius: 6px; z-index: 3; }
  .feed { max-height: 150px; overflow: auto; display: flex; flex-direction: column; gap: 4px; padding: 10px 14px; }
  .fline { display: flex; gap: 10px; font-size: 13px; }
  .fline .mono { width: 54px; flex-shrink: 0; font-size: 12px; }
  .fline.warn span:last-child { color: var(--yellow); }
  .fline.bad span:last-child { color: var(--red); }
  .fline.good span:last-child { color: var(--green); }
  .side { display: flex; flex-direction: column; gap: 12px; min-width: 0; max-height: calc(100vh - 140px); }
  .incs { display: flex; flex-direction: column; gap: 8px; overflow: auto; max-height: 55%; }
  .queue { display: flex; flex-direction: column; gap: 6px; overflow: auto; }
  .qitem { display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel2); text-align: left; font-size: 13px; }
  .qitem .row { gap: 6px; }
  .qitem.on { border-color: var(--accent); }
  .qitem.done { opacity: 0.6; }
  .qitem.crash { border-color: var(--red); }
  .hot { color: var(--red); font-weight: 700; }
  .ell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .st-pending { color: var(--accent); }
  .st-expired { color: var(--red); }
  .st-decided, .st-auto { color: var(--green); }
  .st-intervention { color: var(--red) !important; }
  .st-recovering { color: var(--accent) !important; }
  .st-cleared { color: var(--green) !important; }
  .radio { display: flex; flex-direction: column; gap: 8px; min-height: 160px; overflow: auto; flex: 1; }
  .rlist { display: flex; flex-direction: column; gap: 8px; overflow: auto; }
  .rmsg { display: flex; flex-direction: column; gap: 4px; padding: 8px 10px; border-radius: 8px; background: var(--panel2); }
  .rmsg.comp { border-left: 3px solid var(--red); }
  .rmsg.rc { border-left: 3px solid var(--accent); }
  .modal { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.6); display: flex; align-items: center; justify-content: center; z-index: 50; padding: 16px; }
  .modal .card { width: min(480px, 100%); }
  .kicker { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--red); font-weight: 800; }
  .advice { margin: 0; background: rgba(62, 142, 247, 0.12); border: 1px solid rgba(62, 142, 247, 0.4); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
  .modal .endcard { width: min(860px, 100%); max-height: 90vh; overflow: auto; }
  .endgrid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr); gap: 18px; }
  .final { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .chg { font-size: 11px; color: var(--red); }
  .chg.up { color: var(--green); }
  .rep { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .rep li { background: var(--panel2); border-radius: 6px; padding: 6px 8px; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .ref { margin-left: auto; font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: 4px; }
  .ref.good { color: #b8e6c9; background: rgba(48, 164, 108, 0.16); }
  .ref.mid { color: #f5d98a; background: rgba(245, 165, 36, 0.14); }
  .ref.bad { color: #ffb4a8; background: rgba(229, 72, 77, 0.16); }
  .stats { display: flex; flex-wrap: wrap; gap: 12px; color: var(--muted); }
  .warnline { color: var(--red); margin: 0; }
  .simrest { position: fixed; right: 16px; bottom: 16px; z-index: 30; background: var(--panel2); }
  @media (max-width: 1280px) { .body { grid-template-columns: 290px minmax(0, 1fr) 300px; } .gauges-mini { display: none; } }
  @media (max-width: 900px) {
    .tabs { display: flex; position: sticky; top: 0; background: var(--bg2); border-bottom: 1px solid var(--line); }
    .tabs button { flex: 1; min-height: 46px; border: 0; background: transparent; color: var(--muted); font-size: 13px; display: flex; align-items: center; justify-content: center; gap: 4px; }
    .tabs button.on { color: var(--accent); font-weight: 700; box-shadow: inset 0 -2px 0 var(--accent); }
    .body { grid-template-columns: minmax(0, 1fr); padding: 8px; }
    .towercard, .center, .side { display: none; max-height: none; }
    .towercard.show, .center.show, .side.show { display: flex; flex-direction: column; }
    .hide-m { display: none; }
    .incs { max-height: none; }
    .endgrid { grid-template-columns: minmax(0, 1fr); }
    .simrest { bottom: 12px; right: 12px; }
    .focuscard { display: none; }
  }
</style>
