<script lang="ts">
  // F2 / F3 : voitures identiques pour tous. L'atelier travaille sur la mise au point (ingénierie),
  // le simulateur (réglages trouvés plus vite en essais) et la préparation des pilotes (ils progressent).
  import { career, touch } from '../../stores';
  import { t } from '../../i18n';
  import { PROGRAMS, projectQuote, canStartProject, startProject, devBonus, playerSeries, fmtM, seriesRounds } from '../../world/manager';
  import { teamRating } from '../../world/career';
  import { rosterOf, seriesName, teamsOf } from '../../world/feeder';
  import { sfx } from '../../lib/sound';
  import type { WorkshopProgram } from '../../types';

  const c = $derived($career!);
  const m = $derived(c.manager!);
  const s = $derived(playerSeries(c));
  let prog: WorkshopProgram = $state('engineering');
  let intensity: 1 | 2 | 3 = $state(2);
  const quote = $derived(projectQuote(c, prog, intensity));
  const err = $derived(canStartProject(c, prog, intensity));
  const running = $derived(m.projects.filter((p) => p.status === 'running'));
  const done = $derived(m.projects.filter((p) => p.status === 'done').slice(0, 8));
  const level = (p: WorkshopProgram) => (p === 'engineering' ? m.parts.chassis / 2 : p === 'simulator' ? m.workshop?.sim ?? 0 : m.workshop?.coach ?? 0);
  const ranking = $derived.by(() => {
    const r = Math.min(c.round, c.calendar.length - 1);
    return teamsOf(c, s).map((x) => ({ id: x.id, name: x.name, color: x.color, rating: teamRating(c, x.id, r) })).sort((a, b) => b.rating - a.rating);
  });
  const maxRating = $derived(Math.max(...ranking.map((x) => x.rating)));
  const minRating = $derived(Math.min(...ranking.map((x) => x.rating)));
  const left = $derived(seriesRounds(c).filter((i) => i >= c.round));
  const arrival = $derived(left.find((i) => i >= c.round + quote.rounds));
  function launch() {
    if (startProject(c, prog, intensity)) { sfx.decision(); touch(); }
  }
</script>

<div class="cgrid">
  <section class="card col">
    <span class="card-title">{$t('ws.title', { s: seriesName(s, c.year) })}</span>
    <p class="dim small">{$t('ws.help')}</p>
    <div class="progs">
      {#each PROGRAMS as p}
        {@const busy = running.find((x) => x.part === p)}
        <button class="pc" class:on={prog === p} onclick={() => (prog = p)}>
          <span class="row"><strong class="grow">{$t(`prog.${p}`)}</strong><span class="mono">{$t('ws.level', { n: level(p).toFixed(1) })}</span></span>
          <span class="bar"><div style="width: {Math.min(100, level(p) * 25)}%; background: var(--accent)"></div></span>
          <span class="dim small">{$t(`prog.${p}.effect`)}</span>
          {#if busy}<span class="tag small" style="color: var(--cyan)">{$t('dev.inProgress', { n: busy.doneRound + 1 })}</span>{/if}
        </button>
      {/each}
    </div>
    <div class="row small"><span class="dim grow">{$t('ws.bonus')}</span><strong class="mono">+{devBonus(c).toFixed(2)}</strong></div>
  </section>

  <section class="card col">
    <span class="card-title">{$t('dev.newProject')}</span>
    <h3>{$t(`prog.${prog}`)}</h3>
    <p class="muted small">{$t(`prog.${prog}.desc`)}</p>
    <div class="ints">
      {#each [1, 2, 3] as k}
        {@const q = projectQuote(c, prog, k as 1 | 2 | 3)}
        <button class="intb" class:on={intensity === k} onclick={() => (intensity = k as 1 | 2 | 3)}>
          <strong>{$t(`dev.int.${k}`)}</strong>
          <span class="small mono">{fmtM(q.cost)} M$ · {q.rounds} {$t('dev.rounds')}</span>
        </button>
      {/each}
    </div>
    <div class="quote">
      <div><span class="dim small">{$t('dev.cost')}</span><strong class="mono">{fmtM(quote.cost)} M$</strong></div>
      <div><span class="dim small">{$t('dev.duration')}</span><strong class="mono">{quote.rounds} {$t('dev.rounds')}</strong></div>
      <div><span class="dim small">{$t('dev.expected')}</span><strong class="mono">+{quote.expected}</strong></div>
      <div><span class="dim small">{$t('ws.ready')}</span><strong class="mono">{arrival !== undefined ? c.calendar[arrival]?.name ?? '—' : '—'}</strong></div>
    </div>
    <p class="dim small">{$t('ws.risk')}</p>
    {#if err}<p class="small warn">{$t(err === 'dev.err.busy' ? 'ws.err.busy' : err === 'dev.err.slots' ? 'ws.err.slots' : err)}</p>{/if}
    <button class="btn btn-primary" disabled={Boolean(err)} onclick={launch}>{$t('ws.launch', { v: fmtM(quote.cost) })}</button>
  </section>

  <section class="card col">
    <span class="card-title">{$t('ws.ranking')}</span>
    <p class="dim small">{$t('ws.rankingHelp')}</p>
    {#each ranking as r, i}
      <div class="row small rk" class:mine={r.id === m.teamId}>
        <span class="mono dim">{i + 1}</span>
        <span class="tbar" style="background: {r.color}"></span>
        <span class="grow ell">{r.name}</span>
        <span class="rbar"><span style="width: {((r.rating - minRating + 1) / (maxRating - minRating + 1)) * 100}%; background: {r.color}"></span></span>
      </div>
    {/each}
  </section>

  <section class="card col">
    <span class="card-title">{$t('dev.projects')}</span>
    {#each running as p}
      <div class="row small proj"><span class="grow">{$t(`prog.${p.part}`)} · {$t(`dev.int.${p.intensity}`)}</span><span class="mono dim">{$t('mhome.arrives', { n: p.doneRound + 1 })}</span></div>
    {:else}
      <p class="dim small">{$t('mhome.noDev')}</p>
    {/each}
    {#if done.length}
      <span class="card-title">{$t('dev.history')}</span>
      {#each done as p}
        <div class="row small proj">
          <span class="grow">{$t(`prog.${p.part}`)} · {p.year}</span>
          <span class="mono" style="color: {(p.result ?? 0) >= p.expected * 0.8 ? 'var(--green)' : 'var(--red)'}">+{p.result} / {p.expected}</span>
        </div>
      {/each}
    {/if}
  </section>

  <section class="card col">
    <span class="card-title">{$t('ws.drivers')}</span>
    {#each rosterOf(c, m.teamId) as id}
      {@const d = c.drivers[id]}
      {#if d}
        <div class="col tight drv">
          <span class="row small"><strong class="grow">{d.first} {d.last}</strong><span class="mono">{Math.round(d.skill)}</span><span class="dim small">/ {$t('ws.potential')} {Math.round(d.potential)}</span></span>
          <span class="bar two"><div style="width: {d.skill}%; background: var(--accent)"></div><div class="pot" style="left: {d.potential}%"></div></span>
        </div>
      {/if}
    {/each}
    <p class="dim small">{$t('ws.driversHelp')}</p>
  </section>
</div>

<style>
  .cgrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .small { font-size: 12.5px; }
  .tight { gap: 4px; }
  .progs { display: flex; flex-direction: column; gap: 8px; }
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
  .drv { background: var(--panel2); border-radius: 8px; padding: 8px 10px; }
  .bar.two { position: relative; overflow: visible; }
  .pot { position: absolute; top: -3px; width: 2px; height: 12px; background: var(--green); }
  @media (max-width: 1200px) { .cgrid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 760px) { .cgrid { grid-template-columns: minmax(0, 1fr); } }
</style>
