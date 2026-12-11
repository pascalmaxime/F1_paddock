<script lang="ts">
  // Panneau d'un pilote au mur des stands (façon F1 Manager).
  // Course : position, écarts, pneus et usure, batterie, rythme, hybride, arrêt prévu, box, consignes.
  // Essais / qualifs : statut, meilleur tour, sortie en piste (gomme, nombre de tours lancés), retour au garage.
  import type { Session, Tyre, Pace, ErsMode } from '../../engine/session';
  import { TYRE } from '../../engine/session';
  import { t } from '../../i18n';
  import { fmtLap } from '../../lib/util';
  import { sfx } from '../../lib/sound';

  let { session: s, frame, driverId, name, color, mate, onSetup }: {
    session: Session; frame: number; driverId: string; name: string; color: string; mate?: string; onSetup?: () => void;
  } = $props();

  const timed = s.isTimed();
  const TYRE_COLOR: Record<string, string> = { S: '#E5484D', M: '#F5D90A', H: '#EDEDED', I: '#30A46C', W: '#3E8EF7' };
  const dryTyres: Tyre[] = s.dryTyres();
  const allTyres: Tyre[] = [...dryTyres, 'I', 'W'];
  /** F2 / F3 : pas d'hybride */
  const hybrid = s.hybrid;
  let runTyre: Tyre = $state(dryTyres[0]);
  let runLaps = $state(2);
  let boxTyre: Tyre = $state(dryTyres[dryTyres.length - 1]);

  const st = $derived.by(() => {
    void frame;
    const car = s.carOf(driverId);
    if (!car) return null;
    const order = s.order();
    const i = order.findIndex((x) => x.driverId === driverId);
    const ahead = i > 0 ? order[i - 1] : undefined;
    const behind = order[i + 1];
    const gapTo = (o?: typeof car) => (o && o.status === 'run' ? Math.abs((o.dist - car.dist) * car.lapTime) : null);
    const life = TYRE[car.tyre].life;
    const seg = s.segmentInfo();
    return {
      car: { ...car, plan: car.plan.map((p) => ({ ...p })), run: car.run ? { ...car.run } : null },
      pos: i + 1, gridPos: car.gridPos + 1,
      ahead: ahead ? { code: ahead.code, gap: gapTo(ahead) } : null,
      behind: behind ? { code: behind.code, gap: gapTo(behind) } : null,
      tyreLeft: Math.max(0, Math.round((1 - car.wear / (life * 1.15)) * 100)),
      lapsLeft: Math.max(0, Math.round(life - car.wear)),
      next: car.plan[car.stops] ? { ...car.plan[car.stops] } : null,
      rain: s.rain, seg, phase: s.startPhase, flag: s.flag,
      danger: seg && car.outSeg < 0 && seg.index < seg.count - 1 && i + 1 > (s.cfg.knockout?.keep[seg.index] ?? 99),
      segBest: seg ? car.segBest[seg.index] ?? 0 : 0
    };
  });

  const PACES: Pace[] = [0, 1, 2, 3];
  const ERSES: ErsMode[] = [0, 1, 2, 3];

  function setPace(p: Pace) { s.setPace(driverId, p); sfx.click(); }
  function setErs(e: ErsMode) { s.setErs(driverId, e); sfx.click(); }
  function box() { s.boxCar(driverId, boxTyre); sfx.radio(); }
  function cancelBox() { s.boxCar(driverId, null); }
  function moveStop(d: number) {
    const car = s.carOf(driverId);
    if (!car || !car.plan[car.stops]) return;
    const p = car.plan[car.stops];
    p.lap = Math.max(car.lap + 1, Math.min(s.cfg.laps - 2, p.lap + d));
  }
  function setStopTyre(ty: Tyre) {
    const car = s.carOf(driverId);
    if (car?.plan[car.stops]) car.plan[car.stops].tyre = ty;
  }
  function addStop() {
    const car = s.carOf(driverId);
    if (!car) return;
    const lap = Math.min(s.cfg.laps - 3, car.lap + 8);
    car.plan.push({ lap, tyre: 'M' });
    car.plan.sort((a, b) => a.lap - b.lap);
  }
  function dropStop() {
    const car = s.carOf(driverId);
    if (car?.plan[car.stops]) car.plan.splice(car.stops, 1);
  }
  function sendOut() { if (s.sendOut(driverId, runTyre, runLaps)) sfx.click(); }
  function callIn() { s.callIn(driverId); }
  function order(o: 'free' | 'hold' | 'yield') { s.setOrder(driverId, o); sfx.click(); }
  const status = (car: NonNullable<typeof st>['car']) => car.status === 'out' ? 'dp.st.out' : car.status === 'dsq' ? 'dp.st.dsq' : car.outSeg >= 0 ? 'dp.st.eliminated' : car.waiting ? 'dp.st.garage' : car.phase === 'out' ? 'dp.st.outLap' : car.phase === 'push' ? 'dp.st.push' : car.phase === 'in' ? 'dp.st.inLap' : 'dp.st.leaving';
</script>

{#if st}
  {@const car = st.car}
  <section class="dp" style="--tc: {color}" class:out={car.status !== 'run' && car.status !== 'fin'}>
    <header class="row">
      <span class="pos mono">P{st.pos}</span>
      {#if !timed && st.phase === 'racing'}{@const ch = st.gridPos - st.pos}<span class="chg mono" class:up={ch > 0} class:down={ch < 0}>{ch > 0 ? `▲${ch}` : ch < 0 ? `▼${-ch}` : '='}</span>{/if}
      <span class="code mono">{car.code}</span>
      <span class="name grow ell">{name}</span>
      <span class="tyre" style="border-color: {TYRE_COLOR[car.tyre]}; color: {TYRE_COLOR[car.tyre]}">{car.tyre}</span>
    </header>

    {#if !timed}
      <div class="gaps mono small">
        <span>{st.ahead ? `▲ ${st.ahead.code} ${st.ahead.gap !== null ? `+${st.ahead.gap.toFixed(1)}` : ''}` : $t('dp.leading')}</span>
        <span>{st.behind ? `▼ ${st.behind.code} ${st.behind.gap !== null ? `−${st.behind.gap.toFixed(1)}` : ''}` : ''}</span>
        <span class="dim">{car.lastLap ? fmtLap(car.lastLap) : '—'}</span>
      </div>
      <div class="meters">
        <div class="m">
          <span class="row small"><span class="dim grow">{$t('dp.tyres', { n: car.tyreAge })}</span><strong class="mono" style="color: {st.tyreLeft < 25 ? 'var(--red)' : st.tyreLeft < 50 ? 'var(--accent)' : 'var(--green)'}">{st.tyreLeft} %</strong></span>
          <span class="bar"><div style="width: {st.tyreLeft}%; background: {st.tyreLeft < 25 ? 'var(--red)' : st.tyreLeft < 50 ? 'var(--accent)' : 'var(--green)'}"></div></span>
        </div>
        {#if hybrid}
        <div class="m">
          <span class="row small"><span class="dim grow">{$t('dp.battery')}</span><strong class="mono">{Math.round(car.battery)} %</strong></span>
          <span class="bar"><div style="width: {car.battery}%; background: var(--cyan)"></div></span>
        </div>
        {:else}
        <div class="m">
          <span class="row small"><span class="dim grow">{$t('dp.stopsLeft')}</span><strong class="mono">{s.fixedStops === null ? '—' : Math.max(0, s.fixedStops - car.stops)}</strong></span>
          <span class="dim small">{s.fixedStops === 0 ? $t('dp.noStopRace') : $t('dp.oneStop')}</span>
        </div>
        {/if}
      </div>
      {#if car.status === 'run'}
        <div class="ctrl">
          <span class="lbl">{$t('dp.pace')}</span>
          <div class="seg4">{#each PACES as p}<button class:on={car.pace === p} onclick={() => setPace(p)}>{$t(`dp.pace.${p}`)}</button>{/each}</div>
        </div>
        {#if hybrid}
        <div class="ctrl">
          <span class="lbl">{$t('dp.ers')}</span>
          <div class="seg4">{#each ERSES as e}<button class:on={car.ers === e} onclick={() => setErs(e)}>{$t(`dp.ers.${e}`)}</button>{/each}</div>
        </div>
        {/if}
        <div class="stop">
          {#if car.box}
            <span class="boxing">📻 {$t('dp.boxing', { tyre: `tyre.${car.box}` })}</span>
            <button class="btn btn-sm" onclick={cancelBox}>{$t('dp.cancel')}</button>
          {:else if st.next}
            <span class="small grow">{$t('dp.nextStop', { lap: st.next.lap, tyre: `tyre.${st.next.tyre}` })}</span>
            <button class="ic" onclick={() => moveStop(-1)} aria-label={$t('dp.earlier')}>−</button>
            <button class="ic" onclick={() => moveStop(1)} aria-label={$t('dp.later')}>+</button>
            {#each dryTyres as ty}<button class="tsel" class:on={st.next.tyre === ty} style="--tyc: {TYRE_COLOR[ty]}" onclick={() => setStopTyre(ty)}>{ty}</button>{/each}
            <button class="ic" onclick={dropStop} aria-label={$t('dp.dropStop')}>✕</button>
          {:else}
            <span class="small grow dim">{$t('dp.noStop')}</span>
            {#if s.fixedStops !== 0}<button class="btn btn-sm" onclick={addStop}>{$t('dp.addStop')}</button>{/if}
          {/if}
        </div>
        <div class="boxrow">
          {#each allTyres as ty}<button class="tsel" class:on={boxTyre === ty} style="--tyc: {TYRE_COLOR[ty]}" onclick={() => (boxTyre = ty)}>{ty}</button>{/each}
          <button class="btn btn-sm btn-primary grow" disabled={Boolean(car.box) || car.inPitLane} onclick={box}>{$t('dp.box')}</button>
        </div>
        {#if mate}
          <div class="ctrl">
            <span class="lbl">{$t('dp.orders')}</span>
            <div class="seg3">
              <button class:on={car.order === 'free'} onclick={() => order('free')}>{$t('dp.order.free')}</button>
              <button class:on={car.order === 'hold'} onclick={() => order('hold')}>{$t('dp.order.hold')}</button>
              <button class:on={car.order === 'yield'} onclick={() => order('yield')} title={$t('dp.order.yieldHelp', { b: mate })}>{$t('dp.order.yield', { b: mate })}</button>
            </div>
          </div>
        {/if}
      {:else}
        <p class="small dim">{$t(status(car))}</p>
      {/if}
    {:else}
      <div class="gaps mono small">
        <span>{$t(status(car))}{car.run && car.phase === 'push' ? ` ${car.run.done + 1}/${car.run.laps}` : ''}</span>
        <span>{st.seg ? `Q${st.seg.index + 1} ${st.segBest ? fmtLap(st.segBest) : '—'}` : car.bestLap ? fmtLap(car.bestLap) : '—'}</span>
        <span class="dim">{car.lastLap ? fmtLap(car.lastLap) : ''}</span>
      </div>
      {#if st.danger}<p class="danger small">⚠ {$t('dp.dropZone')}</p>{/if}
      {#if car.status === 'run' && car.outSeg < 0}
        {#if car.waiting}
          <div class="ctrl">
            <span class="lbl">{$t('dp.runTyre')}</span>
            <div class="row">{#each (st.rain > 0.3 ? allTyres : dryTyres) as ty}<button class="tsel" class:on={runTyre === ty} style="--tyc: {TYRE_COLOR[ty]}" onclick={() => (runTyre = ty)}>{ty}</button>{/each}</div>
          </div>
          <div class="ctrl">
            <span class="lbl">{$t('dp.runLaps')}</span>
            <div class="seg4">{#each [1, 2, 3, 5] as n}<button class:on={runLaps === n} onclick={() => (runLaps = n)}>{n}</button>{/each}</div>
          </div>
          <div class="row">
            <button class="btn btn-primary grow" disabled={Boolean(st.seg?.inBreak)} onclick={sendOut}>{$t('dp.sendOut')}</button>
            {#if onSetup}<button class="btn" onclick={onSetup}>{$t('dp.setup')}</button>{/if}
          </div>
          {#if st.seg?.inBreak}<span class="small dim">{$t('dp.break', { s: Math.ceil(st.seg.breakLeft) })}</span>{/if}
        {:else}
          <button class="btn" onclick={callIn}>{$t('dp.callIn')}</button>
        {/if}
      {/if}
    {/if}
  </section>
{/if}

<style>
  .dp { display: flex; flex-direction: column; gap: 8px; background: var(--panel); border: 1px solid var(--line); border-top: 3px solid var(--tc); border-radius: 10px; padding: 10px 12px; min-width: 0; }
  .dp.out { opacity: 0.6; }
  header { gap: 8px; }
  .pos { font-size: 20px; font-weight: 800; }
  .chg { font-size: 11px; color: var(--dim); }
  .chg.up { color: var(--green); }
  .chg.down { color: var(--red); }
  .code { font-weight: 800; color: var(--tc); }
  .name { font-size: 13px; color: var(--muted); }
  .ell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tyre { width: 26px; height: 26px; border-radius: 50%; border: 3px solid; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; font-size: 11px; }
  .gaps { display: flex; justify-content: space-between; gap: 8px; }
  .small { font-size: 12px; }
  .meters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .m { display: flex; flex-direction: column; gap: 4px; }
  .ctrl { display: flex; flex-direction: column; gap: 4px; }
  .lbl { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.08em; color: var(--dim); font-weight: 700; }
  .seg4, .seg3 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 3px; background: var(--panel2); padding: 3px; border-radius: 7px; }
  .seg3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .seg4 button, .seg3 button { min-height: 30px; border: 0; border-radius: 5px; background: transparent; color: var(--muted); font-size: 11.5px; padding: 0 4px; }
  .seg4 button.on, .seg3 button.on { background: var(--tc); color: #0e1116; font-weight: 800; }
  .stop, .boxrow { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .boxing { font-size: 12px; font-weight: 700; color: var(--accent); flex: 1; }
  .ic { width: 28px; height: 28px; border-radius: 6px; border: 1px solid var(--line2); background: transparent; font-size: 13px; }
  .tsel { width: 30px; height: 30px; border-radius: 50%; border: 2px solid var(--tyc); background: transparent; color: var(--tyc); font-weight: 800; font-size: 11px; opacity: 0.55; }
  .tsel.on { opacity: 1; background: color-mix(in srgb, var(--tyc) 22%, transparent); box-shadow: 0 0 0 2px #0e1116, 0 0 0 3px var(--tyc); }
  .danger { color: var(--red); font-weight: 700; margin: 0; }
  p { margin: 0; }
</style>
