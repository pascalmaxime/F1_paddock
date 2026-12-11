<script lang="ts">
  // Tour de chronométrage façon retransmission : position, évolution depuis la grille,
  // écart (au leader ou à la voiture devant), pneus, et badges (enquête, stand, pénalité).
  import type { Session, Car } from '../../engine/session';
  import { t } from '../../i18n';
  import { fmtLap } from '../../lib/util';

  let { session, order, investigating, highlight = [], focusId = null, onFocus }: {
    session: Session; order: Car[]; investigating: Set<string>; highlight?: string[]; focusId?: string | null; onFocus: (id: string) => void;
  } = $props();

  let mode: 'leader' | 'interval' = $state('interval');
  const timed = session.isTimed();
  const TYRE: Record<string, string> = { S: '#E5484D', M: '#F5D90A', H: '#EDEDED', I: '#30A46C', W: '#3E8EF7' };

  const ko = session.segEnds.length > 0;
  /** qualifs à élimination : le temps qui compte est celui de la partie atteinte */
  const lapOf = (car: Car) => (ko ? car.segBest[car.outSeg >= 0 ? car.outSeg : session.segment] ?? 0 : car.bestLap);
  function gap(i: number): string {
    const car = order[i];
    if (timed) {
      const best = lapOf(car);
      if (!best) return '—';
      if (i === 0) return fmtLap(best);
      const ref = mode === 'leader' ? lapOf(order[0]) : lapOf(order[i - 1]);
      return ref && (!ko || order[i - 1].outSeg === car.outSeg) ? `+${(best - ref).toFixed(3)}` : fmtLap(best);
    }
    if (car.status === 'out') return 'DNF';
    if (car.status === 'dsq') return 'DSQ';
    if (session.startPhase !== 'racing') return `P${car.gridPos + 1}`;
    if (i === 0) return $t('race.leader');
    const ref = mode === 'leader' ? order[0] : order[i - 1];
    if (car.status === 'fin' && ref.status === 'fin') {
      const down = ref.lap - car.lap;
      if (down >= 1) return `+${down} ${$t('common.lapShort')}`;
      return `+${Math.max(0, car.finishT - ref.finishT).toFixed(1)}`;
    }
    const lapsDown = Math.floor(order[0].dist) - Math.floor(car.dist) - (order[0].dist % 1 < car.dist % 1 ? 1 : 0);
    if (mode === 'leader' && lapsDown >= 1) return `+${lapsDown} ${$t('common.lapShort')}`;
    const secs = Math.max(0, (ref.dist - car.dist) * car.lapTime);
    if (secs > car.lapTime) return `+${Math.floor(secs / car.lapTime)} ${$t('common.lapShort')}`;
    return `+${secs.toFixed(1)}`;
  }
  function change(car: Car, i: number): number {
    if (timed || session.startPhase !== 'racing' || car.status === 'out' || car.status === 'dsq') return 0;
    return car.gridPos - i;
  }
</script>

<div class="tower">
  <div class="thead">
    <span class="dim small">{timed ? $t('tower.bestLap') : $t('tower.gap')}</span>
    <div class="sw" role="group" aria-label={$t('tower.gap')}>
      <button class:on={mode === 'interval'} onclick={() => (mode = 'interval')}>{$t('tower.interval')}</button>
      <button class:on={mode === 'leader'} onclick={() => (mode = 'leader')}>{$t('tower.toLeader')}</button>
    </div>
  </div>
  {#each order as car, i (car.driverId)}
    {@const ch = change(car, i)}
    {@const keep = ko && car.outSeg < 0 && session.segment < session.segEnds.length - 1 ? session.cfg.knockout!.keep[session.segment] : 0}
    {#if ko && keep && i === keep}<div class="cut">{$t('tower.cut')}</div>{/if}
    <div class="trow" class:hl={highlight.includes(car.driverId)} class:elim={ko && car.outSeg >= 0} class:focus={focusId === car.driverId} class:out={car.status === 'out' || car.status === 'dsq'}
      role="button" tabindex="0" onclick={() => onFocus(car.driverId)} onkeydown={(e) => e.key === 'Enter' && onFocus(car.driverId)}>
      <span class="pos mono">{i + 1}</span>
      <span class="chg mono" class:up={ch > 0} class:down={ch < 0}>{ch > 0 ? `▲${ch}` : ch < 0 ? `▼${-ch}` : ''}</span>
      <span class="bar" style="background: {car.color}"></span>
      <span class="code mono">{car.code}</span>
      <span class="gap mono">{gap(i)}</span>
      <span class="badges">
        {#if ko && car.outSeg >= 0}<span class="b out">Q{car.outSeg + 1}</span>{/if}
        {#if investigating.has(car.driverId)}<span class="b inv" title={$t('tower.investigation')}>{$t('tower.inv')}</span>{/if}
        {#if car.hold > 0 && car.inPitLane}<span class="b pit">{timed && car.phase === 'garage' ? $t('race.garage') : 'PIT'}</span>{/if}
        {#if car.penaltyTime}<span class="b pen">+{car.penaltyTime}s</span>{/if}
        {#if car.serve.length}<span class="b pen">{car.serve[0] === 'dt' ? 'DT' : 'S&G'}</span>{/if}
      </span>
      <span class="tyre" style="border-color: {TYRE[car.tyre]}; color: {TYRE[car.tyre]}" title="{car.tyreAge} {$t('common.laps')}">{car.tyre}</span>
      <span class="age mono dim">{timed ? car.lap : car.tyreAge}</span>
    </div>
  {/each}
</div>

<style>
  .tower { display: flex; flex-direction: column; }
  .thead { display: flex; align-items: center; justify-content: space-between; padding: 0 10px 6px; gap: 6px; }
  .sw { display: flex; background: var(--panel2); border-radius: 6px; padding: 2px; }
  .sw button { border: 0; background: transparent; color: var(--dim); font-size: 11px; padding: 3px 7px; border-radius: 4px; }
  .sw button.on { background: var(--line2); color: var(--text); font-weight: 700; }
  .small { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; }
  .trow { display: grid; grid-template-columns: 20px 24px 4px 40px minmax(0, 1fr) auto 20px 18px; align-items: center; gap: 6px; height: 29px; padding: 0 10px; font-size: 13px; cursor: pointer; border-bottom: 1px solid rgba(255, 255, 255, 0.03); }
  .trow:nth-child(odd) { background: rgba(255, 255, 255, 0.015); }
  .trow.hl { background: rgba(245, 165, 36, 0.14); }
  .trow.focus { box-shadow: inset 3px 0 0 var(--accent); background: var(--panel2); }
  .trow.out { opacity: 0.5; }
  .trow.elim { opacity: 0.55; }
  .cut { font-size: 9.5px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--red); border-top: 1px dashed var(--red); padding: 2px 10px 0; }
  .b.out { background: rgba(255, 255, 255, 0.08); color: var(--dim); }
  .pos { text-align: right; font-weight: 700; }
  .chg { font-size: 10px; color: var(--dim); text-align: center; }
  .chg.up { color: var(--green); }
  .chg.down { color: var(--red); }
  .bar { width: 4px; height: 18px; border-radius: 2px; }
  .code { font-weight: 800; letter-spacing: 0.02em; }
  .gap { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; }
  .badges { display: flex; gap: 3px; }
  .b { font-size: 9.5px; font-weight: 800; padding: 2px 4px; border-radius: 3px; letter-spacing: 0.03em; }
  .b.inv { background: #F5D90A; color: #111; }
  .b.pit { background: rgba(34, 211, 238, 0.15); color: var(--cyan); }
  .b.pen { background: rgba(229, 72, 77, 0.18); color: #ff8c8f; }
  .tyre { width: 18px; height: 18px; font-size: 9px; border-width: 2px; }
  .age { font-size: 10px; text-align: right; }
</style>
