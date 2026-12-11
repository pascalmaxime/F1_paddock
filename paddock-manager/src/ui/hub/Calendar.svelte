<script lang="ts">
  import { career, touch, saveCareer } from '../../stores';
  import { t } from '../../i18n';
  import { circuitsSync } from '../../world/data';
  import { driverName } from '../../world/career';
  import { availableForNext, contractRevenue, offerHandler } from '../../world/fictional';
  import type { Offer } from '../../types';
  import { applySupportPlan } from '../../world/planner';
  import { hostsSeries, seriesName, SERIES_COLOR } from '../../world/feeder';
  import { isManager } from '../../world/manager';
  import { showToast, hubSection } from '../../stores';
  import { sfx } from '../../lib/sound';
  import SupportPlanner from './SupportPlanner.svelte';

  const c = $derived($career!);
  const circuits = $derived(circuitsSync());
  const planning = $derived(c.year + 1 > c.lastRealSeason);
  // seul le directeur de course compose le calendrier ; en Manager et en Pilote, c'est la FIA (IA) qui décide
  const director = $derived(!c.mode || c.mode === 'director');
  const fiaCalNews = $derived((c.fiaAi?.news ?? []).filter((x) => /^fia\.news\.(leaves|returns|newCircuit)$/.test(x.key)).slice(0, 6));
  const available = $derived(availableForNext(c));
  const revenue = $derived(contractRevenue(c, c.year + 1));
  const openOffers = $derived(c.offers.filter((o) => o.status === 'open'));
  const regionCount = $derived(
    c.nextCalendar.reduce<Record<string, number>>((acc, id) => {
      const r = circuits[id]?.region ?? 'europe';
      acc[r] = (acc[r] ?? 0) + 1;
      return acc;
    }, {})
  );
  const n = $derived(c.nextCalendar.length);
  const tooManyRegion = $derived(Object.entries(regionCount).find(([, v]) => v > 10));

  // présélection : les effets (fans, écuries, FIA) sont calculés à la validation, pendant la trêve
  function toggle(id: string) {
    c.nextCalendar = c.nextCalendar.includes(id) ? c.nextCalendar.filter((x) => x !== id) : [...c.nextCalendar, id];
    touch();
  }
  function decide(o: Offer, choice: 'accept' | 'refuse') {
    const mail = c.mails.find((m) => m.action?.data?.offerId === o.id);
    if (mail) {
      mail.chosen = choice;
      mail.read = true;
      offerHandler(c, mail, choice);
    } else {
      o.status = choice === 'accept' ? 'accepted' : 'refused';
    }
    touch();
    void saveCareer();
  }
  // programme F2 / F3 de la saison : modifiable par le directeur tant que la première manche n'a pas commencé
  const supEditable = $derived(!isManager(c) && c.mode !== 'pilot' && Boolean(c.feeder) && c.round === 0 && !c.weekend && c.feeder?.validated !== c.year);
  const calIds = $derived(c.calendar.map((e) => e.circuitId));
  let f2: string[] = $state([]);
  let f3: string[] = $state([]);
  let supInit = false;
  $effect(() => {
    if (supInit || !$career?.feeder) return;
    supInit = true;
    f2 = $career.feeder.f2.rounds.map((i) => $career.calendar[i].circuitId);
    f3 = $career.feeder.f3.rounds.map((i) => $career.calendar[i].circuitId);
  });
  function validateSupport() {
    applySupportPlan(c, circuits, calIds, f2, f3, (i) => c.calendar[i]?.sprint ?? false, c.year);
    sfx.decision();
    showToast($t('sup.validated'), 'ok');
    touch();
    void saveCareer();
  }
  const contractOf = (id: string) => c.contracts.find((k) => k.circuitId === id && k.from <= c.year + 1 && k.until >= c.year + 1);
</script>

<div class="cal">
  <section class="card">
    <div class="row"><span class="card-title grow">{$t('cal.season', { year: c.year })}</span><span class="tag" style="color: {c.real ? 'var(--green)' : 'var(--purple)'}">{c.real ? $t('cal.readOnly') : $t('cal.fictional')}</span></div>
    <div class="scroll">
      <table class="tbl">
        <thead><tr><th>#</th><th>{$t('cal.gp')}</th><th>{$t('cal.circuit')}</th><th>{$t('cal.date')}</th><th>{$t('cal.support')}</th><th>{$t('cal.status')}</th><th>{$t('cal.winner')}</th></tr></thead>
        <tbody>
          {#each c.calendar as ev, i}
            <tr class:me={i === c.round}>
              <td class="mono dim">{ev.round}</td>
              <td>{ev.name}{#if ev.sprint} <span class="tag" style="color: var(--cyan)">Sprint</span>{/if}</td>
              <td class="muted">{circuits[ev.circuitId]?.name ?? ev.circuitId}</td>
              <td class="mono dim">{ev.date}</td>
              <td class="sup">{#each ['f2', 'f3'] as const as s}{#if hostsSeries(c, s, i)}<span class="stag" style="--sc: {SERIES_COLOR[s]}">{seriesName(s, c.year)}</span>{/if}{/each}</td>
              <td>{ev.status === 'done' ? $t('cal.done') : i === c.round ? $t('cal.next') : $t('cal.upcoming')}</td>
              <td>{ev.winnerId ? driverName(c, ev.winnerId) : '—'}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  {#if supEditable}
    <section class="card col">
      <h2>{$t('sup.seasonTitle', { year: c.year })}</h2>
      <p class="muted small">{$t('sup.seasonHelp')}</p>
      <SupportPlanner career={c} ids={calIds} year={c.year} bind:f2 bind:f3 sprintAt={(i) => c.calendar[i]?.sprint ?? false} />
      <button class="btn btn-primary" onclick={validateSupport}>{$t('sup.validate')}</button>
    </section>
  {/if}

  {#if planning && !director}
    <section class="card col">
      <div class="row wrap">
        <h2 class="grow">{$t('cal.fiaTitle', { year: c.year + 1 })}</h2>
        <span class="mono dim">{$t('cal.count', { n })}</span>
      </div>
      <p class="muted">{$t('cal.fiaHelp')}</p>
      <span class="card-title">{$t('cal.fiaPlanned')}</span>
      <div class="grid">
        {#each c.nextCalendar as id}
          {@const circ = circuits[id]}
          {@const k = contractOf(id)}
          <div class="circ ro">
            <span class="row"><strong class="grow">{circ?.name ?? id}</strong>{#if circ?.prestige === 3}<span class="tag" style="color: var(--accent)">{$t('cal.classic')}</span>{/if}</span>
            <span class="dim small">{circ?.country} · {$t(`region.${circ?.region ?? 'europe'}`)}</span>
            {#if k}<span class="small dim">{$t('cal.until', { y: k.until })}</span>{/if}
          </div>
        {/each}
      </div>
      {#if fiaCalNews.length}
        <span class="card-title">{$t('cal.fiaNews')}</span>
        {#each fiaCalNews as x}<p class="small" style="margin: 0">{$t(x.key, x.params)}</p>{/each}
      {/if}
      {#if c.mode === 'pilot'}<button class="btn btn-sm" style="align-self: flex-start" onclick={() => hubSection.set('pfia')}>{$t('cal.toFia')}</button>{/if}
    </section>
  {:else if planning}
    <section class="card col">
      <div class="row wrap">
        <h2 class="grow">{$t('cal.nextTitle', { year: c.year + 1 })}</h2>
        <span class="mono" style="color: {n >= 20 && n <= 24 ? 'var(--green)' : 'var(--red)'}">{$t('cal.count', { n })}</span>
      </div>
      <p class="muted">{$t('cal.nextHelp')}</p>
      <p class="note small">{$t('cal.winterNote')}</p>
      <div class="rev">
        <div class="row"><span class="grow">{$t('cal.revenue')}</span><strong class="mono">{revenue} M$</strong><span class="dim">/ {$t('cal.target')} {c.revenueTarget} M$</span></div>
        <div class="bar"><div style="width: {Math.min(100, (revenue / Math.max(1, c.revenueTarget)) * 100)}%; background: {revenue >= c.revenueTarget ? 'var(--green)' : 'var(--blue)'}"></div></div>
      </div>
      {#if n < 20 || n > 24}<p class="warn">{$t('cal.warnCount')}</p>{/if}
      {#if tooManyRegion}<p class="warn">{$t('cal.warnRegion', { region: `region.${tooManyRegion[0]}` })}</p>{/if}
      <div class="grid">
        {#each available as id}
          {@const circ = circuits[id]}
          {@const k = contractOf(id)}
          <button class="circ" class:on={c.nextCalendar.includes(id)} onclick={() => toggle(id)} aria-pressed={c.nextCalendar.includes(id)}>
            <span class="row"><strong class="grow">{circ?.name ?? id}</strong>{#if circ?.prestige === 3}<span class="tag" style="color: var(--accent)">{$t('cal.classic')}</span>{/if}</span>
            <span class="dim small">{circ?.country} · {$t(`region.${circ?.region ?? 'europe'}`)}</span>
            <span class="small">{k?.fee ?? 0} M$ · {$t('cal.until', { y: k?.until ?? '' })}</span>
          </button>
        {/each}
      </div>
      {#if openOffers.length}
        <span class="card-title">{$t('cal.offers')}</span>
        {#each openOffers as o}
          {@const circ = circuits[o.circuitId]}
          <div class="offer">
            <div class="col tight grow">
              <strong>{circ?.name ?? o.circuitId}</strong>
              <span class="dim small">{$t('cal.offerLine', { fee: o.fee, years: o.years, year: o.forYear })}{o.works ? ` · ${$t('offer.worksN', { n: o.works })}` : ''}</span>
            </div>
            <button class="btn btn-sm btn-primary" onclick={() => decide(o, 'accept')}>{$t('mail.choice.accept')}</button>
            <button class="btn btn-sm" onclick={() => decide(o, 'refuse')}>{$t('mail.choice.refuse')}</button>
          </div>
        {/each}
      {/if}
    </section>
  {/if}
</div>

<style>
  .cal { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .rev { display: flex; flex-direction: column; gap: 6px; }
  .warn { color: var(--red); margin: 0; font-size: 13px; }
  .note { margin: 0; background: rgba(62, 142, 247, 0.1); border: 1px solid rgba(62, 142, 247, 0.35); border-radius: 8px; padding: 8px 10px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; }
  .circ.ro { cursor: default; opacity: 1; }
  .circ { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 10px 12px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel2); opacity: 0.6; }
  .circ.on { opacity: 1; border-color: var(--accent); }
  .small { font-size: 12px; }
  .offer { display: flex; align-items: center; gap: 8px; padding: 8px 0; border-top: 1px solid var(--line); }
  .tight { gap: 2px; }
  .sup { white-space: nowrap; }
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.04em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 15%, transparent); margin-right: 4px; }
  @media (max-width: 1000px) { .cal { grid-template-columns: minmax(0, 1fr); } }
</style>
