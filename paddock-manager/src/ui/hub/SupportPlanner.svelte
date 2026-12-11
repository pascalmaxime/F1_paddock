<script lang="ts">
  // Courses support : cocher les Grands Prix qui accueillent la F2 et la F3 (nombre de manches limité).
  // Utilisé pendant la trêve (saison suivante) et en début de saison (programme de l'année).
  import { t } from '../../i18n';
  import { showToast } from '../../stores';
  import { sfx } from '../../lib/sound';
  import { circuitsSync } from '../../world/data';
  import { feederLimits, seriesName, SERIES_COLOR } from '../../world/feeder';
  import { scoreSupport, optimizeSupport } from '../../world/support';
  import type { Career, FeederId } from '../../types';

  let { career: c, ids, year, f2 = $bindable(), f3 = $bindable(), sprintAt, readonly = false, compact = false }: {
    career: Career; ids: string[]; year: number; f2: string[]; f3: string[]; sprintAt: (i: number) => boolean; readonly?: boolean; compact?: boolean;
  } = $props();

  const circuits = circuitsSync();
  const REGION_COLOR: Record<string, string> = { europe: '#3E8EF7', asie: '#E5484D', 'moyen-orient': '#F5A524', ameriques: '#30A46C', oceanie: '#22D3EE', afrique: '#A78BFA' };
  const sc = $derived(scoreSupport(circuits, ids, f2, f3, sprintAt));
  const lim = $derived({ f2: feederLimits('f2', ids.length), f3: feederLimits('f3', ids.length) });

  function toggle(s: FeederId, id: string) {
    if (readonly) return;
    const cur = s === 'f2' ? f2 : f3;
    if (cur.includes(id)) {
      if (s === 'f2') f2 = f2.filter((x) => x !== id); else f3 = f3.filter((x) => x !== id);
    } else {
      if (cur.length >= lim[s].max) { showToast($t('sup.maxReached', { s: seriesName(s, year), n: lim[s].max }), 'err'); return; }
      if (s === 'f2') f2 = [...f2, id]; else f3 = [...f3, id];
    }
    sfx.click();
  }
  function suggest() {
    const best = optimizeSupport(circuits, ids, sprintAt, year);
    f2 = best.f2;
    f3 = best.f3;
    sfx.click();
  }
  const countColor = (n: number, l: { min: number; max: number }) => (n < l.min ? 'var(--red)' : n >= l.max ? 'var(--accent)' : 'var(--green)');
  void c;
</script>

<div class="sup col">
  <div class="row wrap head">
    <span class="card-title grow">{$t('sup.title')}</span>
    {#each ['f2', 'f3'] as const as s}
      <span class="cnt mono" style="--sc: {SERIES_COLOR[s]}; color: {countColor(sc[s].n, lim[s])}">{seriesName(s, year)} {sc[s].n} / {lim[s].max}</span>
    {/each}
    {#if !readonly}<button class="btn btn-sm" onclick={suggest} disabled={ids.length < 2}>{$t('sup.suggest')}</button>{/if}
  </div>
  <p class="dim small">{$t('sup.help', { min2: lim.f2.min, max2: lim.f2.max, min3: lim.f3.min, max3: lim.f3.max })}</p>
  <ol class="rounds" class:compact>
    {#each ids as id, i (id + i)}
      {@const ci = circuits[id]}
      <li>
        <span class="mono dim rn">{i + 1}</span>
        <span class="rdot" style="background: {REGION_COLOR[ci?.region ?? 'europe']}"></span>
        <span class="grow ell"><strong>{ci?.country ?? id}</strong>{#if !compact}<span class="dim small after">{ci?.name}</span>{/if}{#if sprintAt(i)}<span class="tag sprint after">Sprint</span>{/if}{#if ci?.type === 'urbain'}<span class="tag dim after">{$t('sup.street')}</span>{/if}</span>
        {#each ['f2', 'f3'] as const as s}
          {@const on = (s === 'f2' ? f2 : f3).includes(id)}
          <button class="tg" class:on style="--sc: {SERIES_COLOR[s]}" disabled={readonly} aria-pressed={on} onclick={() => toggle(s, id)}>{seriesName(s, year)}</button>
        {/each}
      </li>
    {/each}
  </ol>
  {#if !compact}
    <div class="meters">
      {#each [['teams', sc.teams], ['fans', sc.fans], ['fia', sc.fia]] as [k, v]}
        <div class="m"><span class="dim small">{$t(`rep.${k}`)}</span><strong class="mono" style="color: {Number(v) >= 60 ? 'var(--green)' : Number(v) >= 45 ? 'var(--accent)' : 'var(--red)'}">{v}</strong></div>
      {/each}
      <div class="m"><span class="dim small">{$t('sup.revenue')}</span><strong class="mono">+{sc.revenue} M$</strong></div>
    </div>
    <ul class="adv">{#each sc.advice as a}<li class={a.tone}>{$t(a.key, a.params)}</li>{/each}</ul>
  {/if}
</div>

<style>
  .sup { gap: 8px; }
  .head { gap: 8px; }
  .cnt { font-size: 12px; font-weight: 700; padding: 3px 8px; border-radius: 5px; background: color-mix(in srgb, var(--sc) 12%, transparent); }
  .small { font-size: 12px; }
  p { margin: 0; }
  .rounds { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .rounds li { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-radius: 6px; background: var(--panel2); font-size: 13px; }
  .rounds.compact li { padding: 3px 6px; }
  .rn { width: 20px; text-align: right; }
  .rdot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
  .ell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sprint { color: var(--cyan); }
  .after { margin-left: 6px; }
  .tg { min-width: 54px; height: 28px; border-radius: 6px; border: 1px solid var(--line2); background: transparent; color: var(--dim); font-size: 11px; font-weight: 800; letter-spacing: 0.04em; }
  .tg.on { color: #0e1116; background: var(--sc); border-color: var(--sc); }
  .tg:disabled { cursor: default; }
  .meters { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
  .m { background: var(--panel2); border-radius: 8px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; }
  .adv { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .adv li { font-size: 12.5px; padding: 5px 8px; border-radius: 6px; background: var(--panel2); border-left: 3px solid var(--line2); }
  .adv li.good { border-left-color: var(--green); }
  .adv li.warn { border-left-color: var(--accent); }
  .adv li.bad { border-left-color: var(--red); }
</style>
