<script lang="ts">
  // Finances de l'écurie : trésorerie, plafond budgétaire, coûts par course, primes, historique.
  import { career } from '../../stores';
  import { t } from '../../i18n';
  import { operationsPerRace, prizeMoney, teamRank, playerSeries, seriesRounds, fmtM } from '../../world/manager';

  const c = $derived($career!);
  const m = $derived(c.manager!);
  const s = $derived(playerSeries(c));
  const left = $derived(seriesRounds(c).filter((i) => i >= c.round).length);
  const forecast = $derived(Math.round((m.funds - operationsPerRace(c) * left) * 100) / 100);
  const devSpent = $derived(m.projects.filter((p) => p.year === c.year).reduce((a, p) => a + p.cost, 0));
  const rank = $derived(teamRank(c, m.teamId));
</script>

{#if m.unemployed}
  <section class="card"><p class="muted">{$t('mhome.freeHelp')}</p></section>
{:else}
<div class="fgrid">
  <section class="card col">
    <span class="card-title">{$t('fin.title')}</span>
    <div class="kpis">
      <div><span class="dim small">{$t('fin.budget')}</span><strong class="mono">{fmtM(m.budget)} M$</strong></div>
      <div><span class="dim small">{$t('fin.funds')}</span><strong class="mono" style="color: {m.funds < 0 ? 'var(--red)' : 'var(--text)'}">{fmtM(m.funds)} M$</strong></div>
      <div><span class="dim small">{$t('fin.spent')}</span><strong class="mono">{fmtM(m.spent)} M$</strong></div>
      <div><span class="dim small">{$t('fin.perRace')}</span><strong class="mono">{fmtM(operationsPerRace(c))} M$</strong></div>
    </div>
    {#if m.costCap}
      <span class="card-title">{$t('fin.cap')}</span>
      <div class="capbar">
        <div style="width: {Math.min(100, (m.spent / m.costCap) * 100)}%; background: {m.spent > m.costCap ? 'var(--red)' : 'var(--accent)'}"></div>
      </div>
      <span class="small muted">{$t('fin.capLine', { spent: m.spent.toFixed(1), cap: m.costCap })}</span>
      <p class="dim small">{$t('fin.capHelp')}</p>
    {:else}
      <p class="dim small">{$t(s === 'f1' ? 'fin.noCap' : 'fin.junior')}</p>
    {/if}
  </section>

  <section class="card col">
    <span class="card-title">{$t('fin.forecast')}</span>
    <div class="kpis">
      <div><span class="dim small">{$t('fin.racesLeft')}</span><strong class="mono">{left}</strong></div>
      <div><span class="dim small">{$t('fin.opsLeft')}</span><strong class="mono">{fmtM(operationsPerRace(c) * left)} M$</strong></div>
      <div><span class="dim small">{$t('fin.endFunds')}</span><strong class="mono" style="color: {forecast < 0 ? 'var(--red)' : 'var(--green)'}">{fmtM(forecast)} M$</strong></div>
      <div><span class="dim small">{$t('fin.devSpent')}</span><strong class="mono">{fmtM(devSpent)} M$</strong></div>
    </div>
    <p class="dim small">{forecast < 0 ? $t('fin.warnDebt') : $t('fin.devRoom', { v: fmtM(forecast) })}</p>
    <span class="card-title">{$t('fin.income')}</span>
    <ul class="list small">
      <li>{$t('fin.inc.sponsors')}</li>
      <li>{$t('fin.inc.bonus')}</li>
      <li>{$t('fin.inc.prize', { pos: rank, v: fmtM(prizeMoney(rank, s)) })}</li>
    </ul>
    <span class="card-title">{$t('fin.costs')}</span>
    <ul class="list small">
      <li>{$t('fin.cost.ops')}</li>
      <li>{$t('fin.cost.dev')}</li>
      <li>{$t('fin.cost.crash')}</li>
    </ul>
  </section>

  <section class="card col">
    <span class="card-title">{$t('fin.history')}</span>
    {#each [...m.history].reverse() as h}
      <div class="row small hist"><span class="mono">{h.year}</span><span class="grow">P{h.pos} <span class="dim">/ {$t('mhome.target')} P{h.target}</span></span><span class="mono">{h.points} pts</span><span class="mono dim">{fmtM(h.prize)} M$</span></div>
    {:else}
      <p class="dim small">{$t('fin.noHistory')}</p>
    {/each}
  </section>
</div>
{/if}

<style>
  .fgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .small { font-size: 12.5px; }
  p { margin: 0; }
  .kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .kpis > div { background: var(--panel2); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 3px; }
  .kpis strong { font-size: 18px; }
  .capbar { height: 12px; background: var(--panel2); border-radius: 6px; overflow: hidden; }
  .capbar div { height: 100%; }
  .list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; color: var(--muted); }
  .hist { background: var(--panel2); border-radius: 6px; padding: 6px 8px; gap: 10px; }
  @media (max-width: 1100px) { .fgrid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
  @media (max-width: 760px) { .fgrid { grid-template-columns: minmax(0, 1fr); } }
</style>
