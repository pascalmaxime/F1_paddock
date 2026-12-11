<script lang="ts">
  // Trêve hivernale : préparer le calendrier de la saison suivante (années fictives).
  // Choisir les circuits, gérer les offres, ORDONNER les manches, et trouver le juste milieu
  // entre l'argent, les écuries (transport), les fans (classiques, cohérence) et l'empreinte carbone.
  import { career, screen, touch, saveCareer, showToast } from '../stores';
  import { t, lang } from '../i18n';
  import { circuitsSync } from '../world/data';
  import { endSeason } from '../world/career';
  import { offerHandler, isSprintSlot } from '../world/fictional';
  import { scorePlan, autoOrder, applyPlan, contractFor, scoreSupport, applySupportPlan } from '../world/planner';
  import { optimizeSupport } from '../world/support';
  import SupportPlanner from './hub/SupportPlanner.svelte';
  import { sfx } from '../lib/sound';
  import world from '../data/world.json';
  import type { Offer } from '../types';

  const c = $career!;
  const circuits = circuitsSync();
  const year = c.year + 1;
  const availableIds = () => [...new Set(c.contracts.filter((k) => k.from <= year && k.until >= year).map((k) => k.circuitId))].filter((id) => circuits[id]);

  // ordre de départ : la présélection de la saison, rangée selon l'ordre conseillé
  let order: string[] = $state(autoOrder(c, circuits, [...new Set(c.nextCalendar)].filter((id) => circuits[id] && availableIds().includes(id)), year));
  let version = $state(0); // contrats et offres modifiés
  // courses support F2 / F3 de la saison suivante (circuits)
  const sprintAt = (i: number) => isSprintSlot(year, c.rules.custom, order.length, i);
  const plan0 = c.feeder?.plan?.year === year ? c.feeder.plan : null;
  const auto0 = plan0 ? null : optimizeSupport(circuits, order, sprintAt, year);
  let f2Sel: string[] = $state((plan0 ? plan0.f2 : auto0!.f2).filter((id) => order.includes(id)));
  let f3Sel: string[] = $state((plan0 ? plan0.f3 : auto0!.f3).filter((id) => order.includes(id)));
  const sup = $derived(scoreSupport(circuits, order, f2Sel, f3Sel, sprintAt));
  let busy = $state(false);
  let hover: string | null = $state(null);

  const available = $derived.by(() => { void version; return availableIds(); });
  const offers = $derived.by(() => { void version; return c.offers.filter((o) => o.status === 'open'); });
  const sc = $derived.by(() => { void version; return scorePlan(c, circuits, order, year, sup.revenue); });

  const REGION_COLOR: Record<string, string> = { europe: '#3E8EF7', asie: '#E5484D', 'moyen-orient': '#F5A524', ameriques: '#30A46C', oceanie: '#22D3EE', afrique: '#A78BFA' };
  const proj = (lat: number, lng: number) => [((lng + 180) / 360) * world.w, ((world.latMax - Math.max(world.latMin, Math.min(world.latMax, lat))) / (world.latMax - world.latMin)) * world.h];
  const pt = (id: string) => { const ci = circuits[id]; return ci ? proj(ci.lat, ci.lng) : [0, 0]; };
  const fmtDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString($lang === 'en' ? 'en-GB' : 'fr-FR', { day: 'numeric', month: 'short' });

  function toggle(id: string) {
    if (order.includes(id)) {
      order = order.filter((x) => x !== id);
      f2Sel = f2Sel.filter((x) => x !== id);
      f3Sel = f3Sel.filter((x) => x !== id);
    } else order = [...order, id];
    sfx.click();
  }
  function move(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    order = next;
  }
  function suggest() {
    order = autoOrder(c, circuits, order, year);
    sfx.click();
  }
  function decide(o: Offer, choice: 'accept' | 'refuse') {
    const mail = c.mails.find((m) => m.action?.data?.offerId === o.id);
    if (mail) { mail.chosen = choice; mail.read = true; offerHandler(c, mail, choice); }
    else o.status = choice === 'accept' ? 'accepted' : 'refused';
    if (choice === 'accept' && o.forYear === year && !order.includes(o.circuitId)) order = [...order, o.circuitId];
    version++;
    touch();
  }
  async function validate() {
    busy = true;
    try {
      applyPlan(c, circuits, order, year, sup.revenue);
      applySupportPlan(c, circuits, order, f2Sel, f3Sel, sprintAt, year);
      await endSeason(c);
      touch();
      await saveCareer();
      sfx.chequered();
      screen.set('hub');
    } catch (e) {
      showToast(String((e as Error).message), 'err');
    }
    busy = false;
  }
  const meterColor = (v: number) => (v >= 65 ? 'var(--green)' : v >= 45 ? 'var(--accent)' : 'var(--red)');
  const condOf = (id: string) => contractFor(c, id, year)?.slot ?? null;
  const condLabel = (s: { zone: 'start' | 'end'; within: number; bonus: number }) => $t(s.zone === 'start' ? 'plan.condStart' : 'plan.condEnd', { n: s.within, bonus: s.bonus });
  const condState = (id: string) => sc.conditions.find((x) => x.circuitId === id);
</script>

<main class="planner">
  <header class="phead">
    <div class="col tight grow">
      <span class="kicker">{$t('plan.kicker')}</span>
      <h1>{$t('plan.title', { year })}</h1>
      <p class="muted small">{$t('plan.help')}</p>
    </div>
    <button class="btn" onclick={() => screen.set('seasonEnd')}>{$t('common.back')}</button>
    <button class="btn btn-primary" disabled={busy || sc.n < 3} onclick={validate}>{busy ? $t('common.loading') : $t('plan.validate', { n: sc.n })}</button>
  </header>

  <div class="pgrid">
    <!-- 1. circuits sous contrat et offres -->
    <section class="card col pool">
      <span class="card-title">{$t('plan.pool')}</span>
      <p class="dim small">{$t('plan.poolHelp')}</p>
      <div class="plist">
        {#each available as id (id)}
          {@const ci = circuits[id]}
          {@const k = contractFor(c, id, year)}
          {@const slot = condOf(id)}
          <button class="pc" class:on={order.includes(id)} onclick={() => toggle(id)} aria-pressed={order.includes(id)} onmouseenter={() => (hover = id)} onmouseleave={() => (hover = null)}>
            <span class="row"><span class="rdot" style="background: {REGION_COLOR[ci.region]}"></span><strong class="grow ell">{ci.name}</strong>{#if ci.prestige === 3}<span class="tag classic">{$t('cal.classic')}</span>{/if}</span>
            <span class="dim small">{ci.country} · {k?.fee ?? 0} M$ · {$t('cal.until', { y: k?.until ?? '' })}</span>
            {#if slot}<span class="small cond">⏱ {condLabel(slot)}</span>{/if}
          </button>
        {/each}
      </div>
      {#if offers.length}
        <span class="card-title">{$t('cal.offers')}</span>
        {#each offers as o (o.id)}
          {@const ci = circuits[o.circuitId]}
          <div class="offer">
            <div class="col tight grow">
              <strong>{ci?.name ?? o.circuitId}</strong>
              <span class="dim small">{$t('cal.offerLine', { fee: o.fee, years: o.years, year: o.forYear })}{o.works ? ` · ${$t('offer.worksN', { n: o.works })}` : ''}</span>
              {#if o.slot}<span class="small cond">⏱ {condLabel(o.slot)}</span>{/if}
            </div>
            <button class="btn btn-sm btn-primary" onclick={() => decide(o, 'accept')}>{$t('mail.choice.accept')}</button>
            <button class="btn btn-sm" onclick={() => decide(o, 'refuse')}>{$t('mail.choice.refuse')}</button>
          </div>
        {/each}
      {/if}
    </section>

    <!-- 2. carte et ordre de la saison -->
    <section class="col mid">
      <div class="card mapcard">
        <svg viewBox="0 0 {world.w} {world.h}" role="img" aria-label={$t('plan.map')}>
          <rect width={world.w} height={world.h} fill="#0b1219" />
          <path d={world.d} fill="#1b2633" stroke="#26364a" stroke-width="0.6" />
          {#each sc.legs as km, i}
            {@const a = pt(order[i])}
            {@const b = pt(order[i + 1])}
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={km > 3000 ? '#F5A524' : '#9fb3c8'} stroke-width={km > 3000 ? 1.4 : 1} stroke-opacity="0.85" stroke-dasharray={km > 6000 ? '4 3' : ''} />
          {/each}
          {#each order as id, i (id)}
            {@const p = pt(id)}
            <g class:hl={hover === id}>
              <circle cx={p[0]} cy={p[1]} r={hover === id ? 6 : 4} fill={REGION_COLOR[circuits[id].region]} stroke="#0b1219" stroke-width="1.2" />
              <text x={p[0] + 5} y={p[1] - 4} class="mlabel">{i + 1}</text>
            </g>
          {/each}
        </svg>
        <div class="legend small dim">
          <span><span class="ln"></span>{$t('plan.legShort')}</span>
          <span><span class="ln long"></span>{$t('plan.legLong')}</span>
          {#each Object.entries(REGION_COLOR) as [r, col]}<span><span class="rdot" style="background: {col}"></span>{$t(`region.${r}`)}</span>{/each}
        </div>
      </div>

      <div class="card col">
        <div class="row wrap">
          <span class="card-title grow">{$t('plan.order')}</span>
          <span class="mono" style="color: {sc.n >= 20 && sc.n <= 24 ? 'var(--green)' : 'var(--red)'}">{$t('cal.count', { n: sc.n })}</span>
          <button class="btn btn-sm" onclick={suggest} disabled={order.length < 3}>{$t('plan.suggest')}</button>
        </div>
        <p class="dim small">{$t('plan.orderHelp')}</p>
        <ol class="olist">
          {#each order as id, i (id)}
            {@const ci = circuits[id]}
            {@const cs = condState(id)}
            {@const km = i > 0 ? sc.legs[i - 1] : 0}
            <li class:cold={sc.cold.includes(id)} onmouseenter={() => (hover = id)} onmouseleave={() => (hover = null)}>
              <span class="mono dim rn">{i + 1}</span>
              <span class="mono dim dt">{fmtDate(sc.dates[i])}</span>
              <span class="rdot" style="background: {REGION_COLOR[ci.region]}"></span>
              <span class="grow ell"><strong>{ci.country}</strong> <span class="dim small">{ci.name}</span></span>
              {#if cs}<span class="tag" class:ok={cs.ok} class:ko={!cs.ok} title={condLabel(cs)}>{cs.ok ? '✓' : '✗'} ⏱</span>{/if}
              {#if sc.cold.includes(id)}<span class="tag ko" title={$t('plan.coldTip')}>❄</span>{/if}
              {#if i > 0}<span class="mono small km" class:long={km > 3000}>{Math.round(km).toLocaleString($lang === 'en' ? 'en-GB' : 'fr-FR')} km</span>{/if}
              <span class="mv">
                <button class="ic" disabled={i === 0} onclick={() => move(i, -1)} aria-label={$t('plan.up')}>▲</button>
                <button class="ic" disabled={i === order.length - 1} onclick={() => move(i, 1)} aria-label={$t('plan.down')}>▼</button>
                <button class="ic x" onclick={() => toggle(id)} aria-label={$t('plan.remove')}>✕</button>
              </span>
            </li>
          {/each}
        </ol>
      </div>
      <div class="card">
        <SupportPlanner career={c} ids={order} {year} bind:f2={f2Sel} bind:f3={f3Sel} {sprintAt} />
      </div>
    </section>

    <!-- 3. bilan -->
    <section class="card col score">
      <span class="card-title">{$t('plan.balance')}</span>
      <div class="meter">
        <div class="row"><span class="grow">{$t('plan.money')}</span><strong class="mono">{Math.round((sc.revenue + sc.bonus + sup.revenue) * 10) / 10} M$</strong><span class="dim small">/ {sc.target}</span></div>
        <div class="bar"><div style="width: {Math.min(100, ((sc.revenue + sc.bonus + sup.revenue) / Math.max(1, sc.target)) * 100)}%; background: {sc.revenue + sc.bonus + sup.revenue >= sc.target ? 'var(--green)' : 'var(--red)'}"></div></div>
        {#if sc.bonus}<span class="dim small">{$t('plan.bonusLine', { v: sc.bonus })}</span>{/if}
        {#if sup.revenue}<span class="dim small">{$t('plan.supportLine', { v: sup.revenue })}</span>{/if}
      </div>
      {#each [['teams', sc.teams, 'plan.teamsHelp'], ['fans', sc.fans, 'plan.fansHelp'], ['fia', sc.fia, 'plan.fiaHelp']] as [k, v, help]}
        <div class="meter">
          <div class="row"><span class="grow">{$t(`rep.${k}`)}</span><strong class="mono" style="color: {meterColor(Number(v))}">{v}</strong></div>
          <div class="bar"><div style="width: {v}%; background: {meterColor(Number(v))}"></div></div>
          <span class="dim small">{$t(String(help))}</span>
        </div>
      {/each}
      <div class="kpis">
        <div><span class="dim small">{$t('plan.km')}</span><strong class="mono">{sc.km.toLocaleString($lang === 'en' ? 'en-GB' : 'fr-FR')}</strong><span class="dim small">{$t('plan.kmBest', { v: sc.optimalKm.toLocaleString($lang === 'en' ? 'en-GB' : 'fr-FR') })}</span></div>
        <div><span class="dim small">{$t('plan.co2')}</span><strong class="mono">{sc.co2.toLocaleString($lang === 'en' ? 'en-GB' : 'fr-FR')} t</strong></div>
        <div><span class="dim small">{$t('plan.hops')}</span><strong class="mono">{sc.longHops}</strong></div>
        <div><span class="dim small">{$t('plan.revisits')}</span><strong class="mono">{sc.revisits}</strong></div>
      </div>
      <span class="card-title">{$t('plan.advice')}</span>
      <ul class="adv">
        {#each sc.advice as a}<li class={a.tone}>{$t(a.key, a.params)}</li>{/each}
      </ul>
      <p class="dim small">{$t('plan.effects')}</p>
    </section>
  </div>
</main>

<style>
  .planner { min-height: 100vh; display: flex; flex-direction: column; }
  .phead { display: flex; align-items: center; gap: 12px; padding: 16px 20px; border-bottom: 1px solid var(--line); background: linear-gradient(180deg, #121821, var(--bg2)); position: sticky; top: 0; z-index: 5; }
  .kicker { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  h1 { font-size: 22px; margin: 0; }
  .tight { gap: 3px; }
  .small { font-size: 12px; }
  p { margin: 0; }
  .pgrid { display: grid; grid-template-columns: 300px minmax(0, 1fr) 330px; gap: 14px; padding: 14px 20px 30px; align-items: start; }
  .pool { gap: 8px; max-height: calc(100vh - 120px); overflow: auto; }
  .plist { display: flex; flex-direction: column; gap: 6px; }
  .pc { display: flex; flex-direction: column; gap: 3px; text-align: left; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel2); opacity: 0.55; }
  .pc.on { opacity: 1; border-color: var(--accent); }
  .ell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rdot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0; }
  .classic { color: var(--accent); }
  .cond { color: #9ad0ff; }
  .offer { display: flex; align-items: center; gap: 6px; padding: 8px 0; border-top: 1px solid var(--line); }
  .mid { gap: 14px; min-width: 0; }
  .mapcard { padding: 8px; }
  svg { width: 100%; height: auto; display: block; border-radius: 6px; }
  .mlabel { font-size: 8px; fill: #e6eaf0; font-family: var(--mono); font-weight: 700; paint-order: stroke; stroke: #0b1219; stroke-width: 2px; }
  .legend { display: flex; flex-wrap: wrap; gap: 12px; padding: 6px 4px 0; align-items: center; }
  .legend span { display: inline-flex; align-items: center; gap: 5px; }
  .ln { display: inline-block; width: 16px; height: 2px; background: #9fb3c8; }
  .ln.long { background: #F5A524; }
  .olist { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .olist li { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 6px; background: var(--panel2); font-size: 13px; }
  .olist li.cold { box-shadow: inset 3px 0 0 #9ad0ff; }
  .rn { width: 20px; text-align: right; }
  .dt { width: 54px; font-size: 11.5px; }
  .km { color: var(--dim); white-space: nowrap; }
  .km.long { color: var(--accent); }
  .tag.ok { color: var(--green); }
  .tag.ko { color: var(--red); }
  .mv { display: flex; gap: 2px; }
  .ic { width: 26px; height: 26px; border: 1px solid var(--line2); background: transparent; border-radius: 5px; font-size: 10px; color: var(--muted); }
  .ic:disabled { opacity: 0.3; }
  .ic.x:hover { color: var(--red); border-color: var(--red); }
  .score { gap: 10px; position: sticky; top: 90px; }
  .meter { display: flex; flex-direction: column; gap: 4px; }
  .kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .kpis > div { background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
  .adv { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 5px; }
  .adv li { font-size: 12.5px; padding: 6px 8px; border-radius: 6px; background: var(--panel2); border-left: 3px solid var(--line2); }
  .adv li.good { border-left-color: var(--green); }
  .adv li.warn { border-left-color: var(--accent); }
  .adv li.bad { border-left-color: var(--red); }
  @media (max-width: 1250px) { .pgrid { grid-template-columns: 280px minmax(0, 1fr); } .score { grid-column: 1 / -1; position: static; } }
  @media (max-width: 860px) { .pgrid { grid-template-columns: minmax(0, 1fr); padding: 10px; } .pool { max-height: none; } .phead { flex-wrap: wrap; } }
</style>
