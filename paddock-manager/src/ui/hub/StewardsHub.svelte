<script lang="ts">
  // Relations avec les commissaires : plaidoiries et révisions de la saison, et le barème
  // qu'ils appliquent (le même que celui du directeur de course).
  import { career } from '../../stores';
  import { t } from '../../i18n';
  import { driverName } from '../../world/career';
  import { penaltyGuide } from '../../engine/guide';
  import type { IncidentType } from '../../types';

  const c = $derived($career!);
  const m = $derived(c.manager!);
  const rel = $derived(Math.round(c.reputation.teams));
  const TYPES: IncidentType[] = ['collision', 'forcing', 'track_limits', 'unsafe_release', 'pit_speeding', 'impeding', 'jump_start'];
  let type: IncidentType = $state('collision');
  const guide = $derived(penaltyGuide(type, c.rules));
  const pleas = $derived(m.stewards.filter((s) => s.kind === 'plea'));
  const appeals = $derived(m.stewards.filter((s) => s.kind === 'appeal'));
</script>

<div class="sgrid">
  <section class="card col">
    <span class="card-title">{$t('stw.relation')}</span>
    <div class="row"><strong class="mono big" style="color: {rel >= 60 ? 'var(--green)' : rel >= 40 ? 'var(--accent)' : 'var(--red)'}">{rel}</strong><span class="bar grow"><div style="width: {rel}%; background: {rel >= 60 ? 'var(--green)' : rel >= 40 ? 'var(--accent)' : 'var(--red)'}"></div></span></div>
    <p class="muted small">{$t('stw.relationHelp')}</p>
    <ul class="list small">
      <li>{$t('stw.tip1')}</li>
      <li>{$t('stw.tip2')}</li>
      <li>{$t('stw.tip3')}</li>
    </ul>
  </section>

  <section class="card col">
    <span class="card-title">{$t('stw.log')}</span>
    {#each pleas.slice(0, 12) as p}
      <div class="row small item">
        <span class="mono dim">{p.year} · M{p.round + 1}</span>
        <span class="grow">{$t(`inc.type.${p.type}`)} · {driverName(c, p.driverId)}</span>
        <span class="tag" style="color: {p.ok ? 'var(--green)' : 'var(--red)'}">{p.ok ? $t('stw.pleaOk') : $t('stw.pleaBad')}</span>
        <span class="mono">{$t(`pen.${p.penalty}`)}</span>
      </div>
    {:else}
      <p class="dim small">{$t('stw.noPlea')}</p>
    {/each}
    {#if appeals.length}
      <span class="card-title">{$t('stw.appeals')}</span>
      {#each appeals.slice(0, 10) as a}
        <div class="row small item">
          <span class="mono dim">{a.year} · M{a.round + 1}</span>
          <span class="grow">{$t(`inc.type.${a.type}`)} · {driverName(c, a.driverId)}</span>
          <span class="tag" style="color: {a.won ? 'var(--green)' : 'var(--red)'}">{a.won ? $t('stw.won') : $t('stw.lost')}</span>
          <span class="mono">{$t(`pen.${a.penalty}`)} → {$t(`pen.${a.final ?? a.penalty}`)}</span>
        </div>
      {/each}
    {/if}
  </section>

  <section class="card col">
    <span class="card-title">{$t('stw.guide')}</span>
    <div class="pills">
      {#each TYPES as ty}<button class="pill" class:on={type === ty} onclick={() => (type = ty)}>{$t(`inc.type.${ty}`)}</button>{/each}
    </div>
    <p class="rule small">{$t(`ana.rule.${type}`)}</p>
    <table class="guide">
      <tbody>
        {#each guide as g}<tr><td class="pn">{$t(`pen.${g.pen}`)}</td><td class="small">{$t(g.key)}</td></tr>{/each}
      </tbody>
    </table>
  </section>
</div>

<style>
  .sgrid { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr) minmax(0, 1.2fr); gap: 16px; align-items: start; }
  .small { font-size: 12.5px; }
  p { margin: 0; }
  .big { font-size: 26px; }
  .list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; color: var(--muted); }
  .item { background: var(--panel2); border-radius: 6px; padding: 6px 8px; gap: 8px; }
  .rule { color: #d3dae2; line-height: 1.5; }
  table.guide { width: 100%; border-collapse: collapse; }
  table.guide td { padding: 6px; border-bottom: 1px solid #222a33; vertical-align: top; }
  .pn { font-weight: 700; white-space: nowrap; width: 1%; font-size: 13px; }
  @media (max-width: 1200px) { .sgrid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
  @media (max-width: 760px) { .sgrid { grid-template-columns: minmax(0, 1fr); } }
</style>
