<script lang="ts">
  import { gaugeKey } from '../../world/manager';
  import { career } from '../../stores';
  import { t } from '../../i18n';
  import { gaugeColor } from '../../lib/util';
  import { trend } from '../../world/reputation';
  import type { Gauge } from '../../types';

  let { compact = false }: { compact?: boolean } = $props();
  const G: Gauge[] = ['fia', 'fans', 'teams', 'drivers'];
  let open: Gauge | null = $state(null);

  function spark(g: Gauge): string {
    const h = ($career?.reputation.history ?? []).filter((x) => x.year === $career!.year).map((x) => x[g]);
    const pts = [...h, $career!.reputation[g]];
    if (pts.length < 2) return '';
    return pts.map((v, i) => `${(i / (pts.length - 1)) * 200},${40 - (v / 100) * 40}`).join(' ');
  }
</script>

{#if $career}
  <div class="gauges" class:compact role="group" aria-label={$t('rep.title')}>
    {#each G as g}
      {@const v = $career.reputation[g]}
      {@const d = trend($career, g)}
      <div class="gwrap">
        <button class="gauge" onclick={() => (open = open === g ? null : g)} aria-expanded={open === g}>
          <span class="glabel">{$t(gaugeKey($career, g))}</span>
          <span class="gval mono" style="color: {gaugeColor(v)}">{Math.round(v)}</span>
          {#if d !== 0}<span class="gdelta mono" style="color: {d > 0 ? 'var(--green)' : 'var(--red)'}">{d > 0 ? '▲ +' : '▼ '}{d}</span>{/if}
          <span class="bar gbar"><div style="width: {v}%; background: {gaugeColor(v)}"></div></span>
        </button>
        {#if open === g}
          <div class="pop card" role="dialog" aria-label={$t(gaugeKey($career, g))}>
            <div class="row"><strong>{$t(gaugeKey($career, g))}</strong><button class="btn btn-sm right" onclick={() => (open = null)}>×</button></div>
            {#if spark(g)}
              <svg viewBox="0 0 200 40" class="spark" role="img" aria-label={$t('rep.history')}><polyline points={spark(g)} fill="none" stroke={gaugeColor(v)} stroke-width="2" /></svg>
            {/if}
            <span class="card-title">{$t('rep.lastCauses')}</span>
            {#each $career.reputation.causes.filter((c) => c.gauge === g).slice(0, 3) as c}
              <div class="cause"><span class="mono" style="color: {c.delta > 0 ? 'var(--green)' : 'var(--red)'}">{c.delta > 0 ? '+' : ''}{c.delta}</span><span class="muted">{$t(c.key, c.params)}</span></div>
            {:else}
              <span class="dim">{$t('rep.noCause')}</span>
            {/each}
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .gauges { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
  .gwrap { position: relative; }
  .gauge { width: 100%; display: grid; grid-template-columns: 1fr auto auto; align-items: baseline; gap: 6px 8px; background: var(--panel2); border: 1px solid transparent; border-radius: 8px; padding: 9px 12px; text-align: left; }
  .gauge:hover { border-color: var(--line2); }
  .glabel { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.08em; }
  .gval { font-size: 20px; font-weight: 700; }
  .gdelta { font-size: 11px; font-weight: 700; }
  .gbar { grid-column: 1 / -1; }
  .compact .gval { font-size: 16px; }
  .compact .gauge { padding: 6px 10px; }
  .pop { position: absolute; top: calc(100% + 6px); left: 0; z-index: 30; width: 300px; display: flex; flex-direction: column; gap: 8px; box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5); }
  .spark { width: 100%; height: 50px; background: var(--bg); border-radius: 6px; }
  .cause { display: flex; gap: 8px; font-size: 13px; }
  .cause .mono { width: 34px; flex-shrink: 0; font-weight: 700; }
  @media (max-width: 700px) { .gauges { grid-template-columns: repeat(2, minmax(0, 1fr)); } .pop { width: 260px; } }
</style>
