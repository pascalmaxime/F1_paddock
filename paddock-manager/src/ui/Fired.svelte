<script lang="ts">
  import { gaugeKey, isManager } from '../world/manager';
  import { seriesName } from '../world/feeder';
  import { career, screen } from '../stores';
  import { t } from '../i18n';
  import { fiaPresident } from '../world/meta';

  const c = $derived($career!);
  const mgr = $derived(isManager(c) ? c.manager! : null);
  const pil = $derived(c.mode === 'pilot' ? c.pilot ?? null : null);
  const wins = $derived(pil ? pil.history.reduce((a, h) => a + h.wins, 0) : 0);
  const titles = $derived(pil ? pil.history.filter((h) => h.pos === 1 && h.points > 0).length : 0);
</script>

<main class="screen-center">
  <div class="card col box">
    {#if pil}
      <span class="tag" style="color: var(--accent); align-self: flex-start">{$t('fired.p.tag')}</span>
      <h1>{$t('fired.p.title')}</h1>
      <p class="muted">{$t('fired.p.body', { year: c.year, seasons: c.stats.seasons, wins, titles })}</p>
      <ol class="path">
        {#each pil.posts as p}<li><strong>{seriesName(p.series, p.from)}</strong> · {p.name} <span class="dim mono">{p.from}{p.to && p.to !== p.from ? `–${p.to}` : ''}</span></li>{/each}
      </ol>
      <div class="stats">
        <div><span class="dim">{$t('fired.m.seasons')}</span><strong class="mono">{c.stats.seasons}</strong></div>
        <div><span class="dim">{$t('fired.p.wins')}</span><strong class="mono">{wins}</strong></div>
        <div><span class="dim">{$t('fired.p.titles')}</span><strong class="mono">{titles}</strong></div>
      </div>
    {:else if mgr}
      <span class="tag" style="color: var(--accent); align-self: flex-start">{$t('fired.m.tag')}</span>
      <h1>{$t('fired.m.title')}</h1>
      <p class="muted">{$t('fired.m.body', { year: c.year, seasons: c.stats.seasons, cote: Math.round(mgr.cote ?? 0) })}</p>
      <ol class="path">
        {#each mgr.posts ?? [] as p}<li><strong>{seriesName(p.series, p.from)}</strong> · {p.name} <span class="dim mono">{p.from}{p.to && p.to !== p.from ? `–${p.to}` : ''}</span></li>{/each}
      </ol>
      <div class="stats">
        <div><span class="dim">{$t('fired.m.seasons')}</span><strong class="mono">{c.stats.seasons}</strong></div>
        <div><span class="dim">{$t('mkt.cote')}</span><strong class="mono">{Math.round(mgr.cote ?? 0)}</strong></div>
        <div><span class="dim">{$t('mkt.wallet')}</span><strong class="mono">{mgr.wallet ?? 0} k$</strong></div>
      </div>
    {:else}
    <span class="tag" style="color: var(--red); align-self: flex-start">{$t('fired.tag')}</span>
    <h1>{$t('fired.title')}</h1>
    <p class="muted">{$t('fired.body', { president: fiaPresident(c.year), year: c.year, seasons: c.stats.seasons })}</p>
    <div class="stats">
      <div><span class="dim">{$t('stats.decisions')}</span><strong class="mono">{c.stats.decisions}</strong></div>
      <div><span class="dim">{$t('stats.appealsLost')}</span><strong class="mono">{c.stats.appealsLost}</strong></div>
      <div><span class="dim">{$t(gaugeKey($career, 'fia'))}</span><strong class="mono">{Math.round(c.reputation.fia)}</strong></div>
    </div>
    {/if}
    <div class="row wrap">
      <button class="btn btn-primary" onclick={() => { career.set(null); screen.set('load'); }}>{$t('fired.load')}</button>
      <button class="btn" onclick={() => { career.set(null); screen.set('menu'); }}>{$t('fired.menu')}</button>
    </div>
  </div>
</main>

<style>
  .box { width: min(560px, 100%); gap: 14px; }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .path { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
  .stats > div { background: var(--panel2); border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 3px; }
</style>
