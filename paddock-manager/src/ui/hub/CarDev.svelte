<script lang="ts">
  // Voiture et développement : niveau de chaque pièce, importance selon les circuits à venir,
  // projets en cours, lancement d'un nouveau projet (coût, durée, gain attendu, plafond budgétaire).
  import { career, touch } from '../../stores';
  import { t } from '../../i18n';
  import { circuitsSync } from '../../world/data';
  import { PARTS, partWeights, circuitDownforce, projectQuote, canStartProject, startProject, devBonus, playerSeries } from '../../world/manager';
  import Workshop from './Workshop.svelte';
  import { teamRating } from '../../world/career';
  import { sfx } from '../../lib/sound';
  import type { CarPart } from '../../types';

  const c = $derived($career!);
  const m = $derived(c.manager!);
  const team = $derived(c.teams[m.teamId]);
  let part: CarPart = $state('floor');
  let intensity: 1 | 2 | 3 = $state(2);
  const quote = $derived(projectQuote(c, part, intensity));
  const err = $derived(canStartProject(c, part, intensity));
  const running = $derived(m.projects.filter((p) => p.status === 'running'));
  const done = $derived(m.projects.filter((p) => p.status === 'done').slice(0, 8));
  // les 5 prochains circuits : quelle pièce compte le plus ?
  const upcoming = $derived(c.calendar.slice(c.round, c.round + 5).map((ev) => ({ ev, df: circuitDownforce(ev.circuitId) })));
  const avgW = $derived.by(() => {
    const w: Record<string, number> = {};
    for (const p of PARTS) w[p] = upcoming.reduce((s, u) => s + partWeights(u.df)[p], 0) / Math.max(1, upcoming.length);
    return w;
  });
  // classement des voitures (note sur le prochain circuit)
  const ranking = $derived.by(() => {
    const r = Math.min(c.round, c.calendar.length - 1);
    return Object.values(c.teams).filter((x) => x.active && !x.series).map((x) => ({ id: x.id, name: x.name, color: x.color, rating: teamRating(c, x.id, r) })).sort((a, b) => b.rating - a.rating);
  });
  const maxRating = $derived(Math.max(...ranking.map((x) => x.rating)));
  const minRating = $derived(Math.min(...ranking.map((x) => x.rating)));

  function launch() {
    if (startProject(c, part, intensity)) { sfx.decision(); touch(); }
  }
</script>

{#if m.unemployed}
  <section class="card"><p class="muted">{$t('mhome.freeHelp')}</p></section>
{:else if playerSeries(c) !== 'f1'}
  <Workshop />
{:else}
<div class="cgrid">
  <section class="card col">
    <span class="card-title">{$t('dev.parts')}</span>
    <p class="dim small">{$t('dev.partsHelp')}</p>
    <div class="parts">
      {#each PARTS as p}
        {@const lvl = m.parts[p]}
        {@const busy = running.find((x) => x.part === p)}
        <button class="pc" class:on={part === p} onclick={() => (part = p)}>
          <span class="row"><strong class="grow">{$t(`part.${p}`)}</strong><span class="mono">+{lvl.toFixed(1)}</span></span>
          <span class="bar"><div style="width: {Math.min(100, lvl * 5)}%; background: var(--accent)"></div></span>
          <span class="row small"><span class="dim grow">{$t('dev.weightNext')}</span><span class="mono" style="color: {avgW[p] > 0.95 ? 'var(--green)' : 'var(--muted)'}">×{avgW[p].toFixed(2)}</span></span>
          {#if busy}<span class="tag small" style="color: var(--cyan)">{$t('dev.inProgress', { n: busy.doneRound + 1 })}</span>{/if}
        </button>
      {/each}
    </div>
    <div class="row small">
      <span class="dim grow">{$t('dev.totalBonus')}</span>
      <strong class="mono">+{devBonus(c).toFixed(2)}</strong>
    </div>
  </section>

  <section class="card col">
    <span class="card-title">{$t('dev.newProject')}</span>
    <h3>{$t(`part.${part}`)}</h3>
    <p class="muted small">{$t(`part.${part}.desc`)}</p>
    <div class="ints">
      {#each [1, 2, 3] as k}
        {@const q = projectQuote(c, part, k as 1 | 2 | 3)}
        <button class="intb" class:on={intensity === k} onclick={() => (intensity = k as 1 | 2 | 3)}>
          <strong>{$t(`dev.int.${k}`)}</strong>
          <span class="small mono">{q.cost} M$ · {q.rounds} {$t('dev.rounds')}</span>
        </button>
      {/each}
    </div>
    <div class="quote">
      <div><span class="dim small">{$t('dev.cost')}</span><strong class="mono">{quote.cost} M$</strong></div>
      <div><span class="dim small">{$t('dev.duration')}</span><strong class="mono">{quote.rounds} {$t('dev.rounds')}</strong></div>
      <div><span class="dim small">{$t('dev.expected')}</span><strong class="mono">+{quote.expected}</strong></div>
      <div><span class="dim small">{$t('dev.arrival')}</span><strong class="mono">{c.calendar[c.round + quote.rounds]?.name ?? '—'}</strong></div>
    </div>
    <p class="dim small">{$t('dev.risk')}</p>
    {#if m.costCap}<p class="small" style="color: {m.spent + quote.cost > m.costCap ? 'var(--red)' : 'var(--muted)'}">{$t('dev.capInfo', { spent: m.spent.toFixed(1), cap: m.costCap })}</p>{/if}
    {#if err}<p class="small warn">{$t(err)}</p>{/if}
    <button class="btn btn-primary" disabled={Boolean(err)} onclick={launch}>{$t('dev.launch', { v: quote.cost })}</button>
  </section>

  <section class="card col">
    <span class="card-title">{$t('dev.ranking')}</span>
    <p class="dim small">{$t('dev.rankingHelp')}</p>
    {#each ranking as r, i}
      <div class="row small rk" class:mine={r.id === m.teamId}>
        <span class="mono dim">{i + 1}</span>
        <span class="tbar" style="background: {r.color}"></span>
        <span class="grow ell">{r.name}</span>
        <span class="rbar"><span style="width: {((r.rating - minRating + 2) / (maxRating - minRating + 2)) * 100}%; background: {r.color}"></span></span>
      </div>
    {/each}
  </section>

  <section class="card col">
    <span class="card-title">{$t('dev.projects')}</span>
    {#each running as p}
      <div class="row small proj"><span class="grow">{$t(`part.${p.part}`)} · {$t(`dev.int.${p.intensity}`)}</span><span class="mono dim">{$t('dev.arrivesAt', { gp: c.calendar[p.doneRound]?.name ?? '—' })}</span></div>
    {:else}
      <p class="dim small">{$t('mhome.noDev')}</p>
    {/each}
    {#if done.length}
      <span class="card-title">{$t('dev.history')}</span>
      {#each done as p}
        <div class="row small proj">
          <span class="grow">{$t(`part.${p.part}`)} · {p.year}</span>
          <span class="mono" style="color: {(p.result ?? 0) >= p.expected * 0.8 ? 'var(--green)' : 'var(--red)'}">+{p.result} / {p.expected}</span>
        </div>
      {/each}
    {/if}
  </section>

  <section class="card col upcoming">
    <span class="card-title">{$t('dev.upcoming')}</span>
    {#each upcoming as u}
      <div class="row small"><span class="grow ell">{u.ev.name}</span><span class="dfm"><span style="left: {u.df * 100}%"></span></span><span class="dim">{$t(u.df > 0.66 ? 'dev.df.high' : u.df < 0.33 ? 'dev.df.low' : 'dev.df.mid')}</span></div>
    {/each}
    <span class="dim small">{circuitsSync()[c.calendar[c.round]?.circuitId ?? '']?.name ?? ''}</span>
    <span class="dim small">{$t('dev.techLevel', { n: Math.round(team?.tech ?? 0) })}</span>
  </section>
</div>
{/if}

<style>
  .cgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .small { font-size: 12.5px; }
  .parts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .pc { display: flex; flex-direction: column; gap: 6px; text-align: left; padding: 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel2); }
  .pc.on { border-color: var(--accent); background: rgba(245, 165, 36, 0.08); }
  .ints { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .intb { display: flex; flex-direction: column; gap: 3px; padding: 8px; border-radius: 8px; border: 1px solid var(--line2); background: var(--panel2); }
  .intb.on { border: 2px solid var(--accent); }
  .quote { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .quote > div { background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
  h3 { margin: 0; font-size: 18px; }
  p { margin: 0; }
  .warn { color: var(--red); }
  .tbar { width: 4px; height: 14px; border-radius: 2px; flex-shrink: 0; }
  .rk { padding: 3px 6px; border-radius: 6px; }
  .rk.mine { background: rgba(245, 165, 36, 0.12); }
  .rbar { width: 90px; height: 6px; background: var(--panel2); border-radius: 3px; overflow: hidden; }
  .rbar span { display: block; height: 100%; }
  .ell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .proj { background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  .dfm { position: relative; width: 70px; height: 6px; border-radius: 3px; background: linear-gradient(90deg, #3E8EF7, #F5A524, #E5484D); }
  .dfm span { position: absolute; top: -3px; width: 10px; height: 12px; border-radius: 3px; background: #fff; transform: translateX(-5px); }
  @media (max-width: 1200px) { .cgrid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 760px) { .cgrid { grid-template-columns: minmax(0, 1fr); } }
</style>
