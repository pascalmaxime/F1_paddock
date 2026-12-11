<script lang="ts">
  import { gaugeKey } from '../../world/manager';
  import { career } from '../../stores';
  import { t, lang } from '../../i18n';
  import { nationalityLabel } from '../../world/meta';
  import { gaugeColor, initials } from '../../lib/util';
  import { driverName } from '../../world/career';
  import { FIRE_RULES, repAverage } from '../../world/reputation';
  import type { Gauge } from '../../types';

  const c = $derived($career!);
  const G: Gauge[] = ['fia', 'fans', 'teams', 'drivers'];
  const COLORS: Record<Gauge, string> = { fia: '#3E8EF7', fans: '#F5A524', teams: '#30A46C', drivers: '#A78BFA' };
  const hist = $derived(c.reputation.history.slice(-60));
  const line = (g: Gauge) => hist.map((h, i) => `${(i / Math.max(1, hist.length - 1)) * 600},${150 - (h[g] / 100) * 150}`).join(' ');
  const rule = $derived(FIRE_RULES[c.difficulty]);
</script>

<div class="grid">
  <section class="card col">
    <div class="row">
      <span class="avatar big" style="border-color: var(--accent)">{initials(`${c.character.first} ${c.character.last}`)}</span>
      <div class="col tight">
        <h2>{c.character.first} {c.character.last}</h2>
        <span class="muted">{$t(`bg.${c.character.background}`)} · {nationalityLabel(c.character.nationality, $lang)} · {c.character.age + (c.year - c.startYear)} {$t('career.years')}</span>
      </div>
    </div>
    <div class="facts">
      <div><span class="dim">{$t('career.since')}</span><strong>{c.startYear}</strong></div>
      <div><span class="dim">{$t('career.seasons')}</span><strong>{c.stats.seasons}</strong></div>
      <div><span class="dim">{$t('career.difficulty')}</span><strong>{$t(`diff.${c.difficulty}`)}</strong></div>
      <div><span class="dim">{$t('career.style')}</span><strong>{c.character.style > 65 ? $t('career.strict') : c.character.style < 35 ? $t('career.lax') : $t('career.balanced')}</strong></div>
      <div><span class="dim">{$t('career.average')}</span><strong style="color: {gaugeColor(repAverage(c.reputation))}">{Math.round(repAverage(c.reputation))}</strong></div>
      <div><span class="dim">{$t('career.warnings')}</span><strong style="color: {c.warnings ? 'var(--red)' : 'var(--green)'}">{c.warnings}</strong></div>
    </div>
    {#if rule}
      <p class="dim small">{$t('career.fireRule', { fia: rule.fia, avg: rule.avg, n: rule.races })}</p>
    {:else}
      <p class="dim small">{$t('career.noFire')}</p>
    {/if}
  </section>

  <section class="card col">
    <span class="card-title">{$t('career.repHistory')}</span>
    {#if hist.length > 1}
      <svg viewBox="0 0 600 150" class="chart" role="img" aria-label={$t('career.repHistory')}>
        {#each [25, 50, 75] as y}<line x1="0" x2="600" y1={150 - y * 1.5} y2={150 - y * 1.5} stroke="#262D36" />{/each}
        {#each G as g}<polyline points={line(g)} fill="none" stroke={COLORS[g]} stroke-width="2" />{/each}
      </svg>
      <div class="row wrap legend">{#each G as g}<span class="row"><span class="sw" style="background: {COLORS[g]}"></span>{$t(gaugeKey($career, g))}</span>{/each}</div>
    {:else}
      <p class="dim">{$t('career.noHistory')}</p>
    {/if}
  </section>

  <section class="card col">
    <span class="card-title">{$t('career.champions')}</span>
    {#each [...c.champions].reverse() as ch}
      <div class="row small"><span class="mono dim">{ch.year}</span><span>{driverName(c, ch.driver)}</span><span class="dim">{c.teams[ch.team]?.name ?? ch.team}</span></div>
    {:else}<span class="dim">{$t('career.noChampions')}</span>{/each}
  </section>
</div>

<style>
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; align-items: start; }
  .tight { gap: 4px; }
  .avatar.big { width: 56px; height: 56px; font-size: 18px; }
  .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .facts > div { background: var(--panel2); border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 3px; }
  .small { font-size: 12px; }
  .chart { width: 100%; height: 170px; background: var(--bg); border-radius: 8px; }
  .legend { font-size: 12px; gap: 14px; }
  .sw { width: 12px; height: 4px; border-radius: 2px; display: inline-block; }
</style>
