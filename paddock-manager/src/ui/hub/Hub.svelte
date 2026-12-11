<script lang="ts">
  import { career, screen, hubSection, saveCareer, showToast, type HubSection } from '../../stores';
  import { t } from '../../i18n';
  import { circuitsSync } from '../../world/data';
  import { unreadCount } from '../../world/mails';
  import { seasonOver } from '../../world/career';
  import { initials } from '../../lib/util';
  import Gauges from './Gauges.svelte';
  import Home from './Home.svelte';
  import Mails from './Mails.svelte';
  import Calendar from './Calendar.svelte';
  import Standings from './Standings.svelte';
  import Regulation from './Regulation.svelte';
  import Complaints from './Complaints.svelte';
  import CareerView from './CareerView.svelte';
  import ManagerHome from './ManagerHome.svelte';
  import CarDev from './CarDev.svelte';
  import Finances from './Finances.svelte';
  import TeamDrivers from './TeamDrivers.svelte';
  import StewardsHub from './StewardsHub.svelte';
  import MarketView from './MarketView.svelte';
  import { isManager, playerSeries } from '../../world/manager';
  import { seriesName, SERIES_COLOR } from '../../world/feeder';
  import { isPilot } from '../../world/pilot';
  import PilotHome from '../pilot/PilotHome.svelte';
  import PilotTeam from '../pilot/PilotTeam.svelte';
  import PilotProfile from '../pilot/PilotProfile.svelte';
  import PilotMarket from '../pilot/PilotMarket.svelte';
  import PilotFia from '../pilot/PilotFia.svelte';

  const DIRECTOR_NAV: { id: HubSection; key: string }[] = [
    { id: 'home', key: 'hub.nav.home' }, { id: 'mails', key: 'hub.nav.mails' }, { id: 'calendar', key: 'hub.nav.calendar' },
    { id: 'standings', key: 'hub.nav.standings' }, { id: 'regulation', key: 'hub.nav.regulation' },
    { id: 'complaints', key: 'hub.nav.complaints' }, { id: 'career', key: 'hub.nav.career' }
  ];
  const MANAGER_NAV: { id: HubSection; key: string }[] = [
    { id: 'home', key: 'hub.nav.home' }, { id: 'mails', key: 'hub.nav.mails' }, { id: 'car', key: 'hub.nav.car' },
    { id: 'drivers', key: 'hub.nav.drivers' }, { id: 'finances', key: 'hub.nav.finances' }, { id: 'stewards', key: 'hub.nav.stewards' },
    { id: 'market', key: 'hub.nav.market' }, { id: 'calendar', key: 'hub.nav.calendar' }, { id: 'standings', key: 'hub.nav.standings' }, { id: 'career', key: 'hub.nav.profile' }
  ];

  const PILOT_NAV: { id: HubSection; key: string }[] = [
    { id: 'home', key: 'hub.nav.home' }, { id: 'mails', key: 'hub.nav.mails' }, { id: 'pteam', key: 'hub.nav.pteam' },
    { id: 'pprofile', key: 'hub.nav.pprofile' }, { id: 'pmarket', key: 'hub.nav.market' }, { id: 'calendar', key: 'hub.nav.calendar' },
    { id: 'standings', key: 'hub.nav.standings' }, { id: 'pfia', key: 'hub.nav.pfia' }
  ];

  const c = $derived($career!);
  const mgr = $derived(isManager(c));
  const pil = $derived(isPilot(c) ? c.pilot! : null);
  const NAV = $derived(pil ? PILOT_NAV : mgr ? MANAGER_NAV : DIRECTOR_NAV);
  $effect(() => { if (!NAV.some((n) => n.id === $hubSection)) hubSection.set('home'); });
  const ev = $derived(c.calendar[c.round]);
  const pendingCount = $derived(c.complaints.filter((x) => x.status === 'open').length + c.appeals.filter((a) => a.status === 'scheduled').length + c.deferred.length);
  const offersCount = $derived(mgr ? (c.manager!.offers ?? []).filter((o) => o.status === 'open').length : pil ? pil.offers.filter((o) => o.state === 'open').length : 0);
  const votesOpen = $derived(pil ? pil.votes.filter((v) => v.status === 'open' && !v.stances.me).length : 0);
  const gpdaOpen = $derived(pil ? pil.gpda.filter((g) => g.status === 'open' && !g.mine).length : 0);
  const xpReady = $derived(pil && pil.xp >= 16 ? 1 : 0);
  const badge = (id: HubSection) => (id === 'mails' ? unreadCount(c) : id === 'complaints' ? pendingCount : id === 'market' || id === 'pmarket' ? offersCount : id === 'pteam' ? votesOpen : id === 'pfia' ? gpdaOpen : id === 'pprofile' ? xpReady : 0);
  const mySeries = $derived(mgr ? playerSeries(c) : pil ? pil.series : 'f1');
  const idle = $derived((mgr && c.manager!.unemployed) || (pil && pil.free));

  function goWeekend() {
    if (seasonOver(c)) { screen.set('seasonEnd'); return; }
    if (pendingCount > 0 && (c.difficulty === 'difficile' || c.difficulty === 'realite')) {
      showToast($t('hub.mustHandle'), 'err');
      hubSection.set('complaints');
      return;
    }
    screen.set('weekend');
  }
  async function save() {
    showToast((await saveCareer()) ? $t('hub.saved') : $t('hub.saveError'), 'ok');
  }
  async function quit() {
    await saveCareer();
    career.set(null);
    screen.set('menu');
  }
  const daysTo = $derived(ev ? Math.max(0, Math.round((Date.parse(ev.date) - Date.parse(c.calendar[Math.max(0, c.round - 1)]?.date ?? ev.date)) / 86400000)) : 0);
</script>

<div class="hub">
  <nav class="side" aria-label={$t('hub.menu')}>
    <div class="brandside" style={mgr && !c.manager!.unemployed ? `border-left: 4px solid ${c.teams[c.manager!.teamId]?.color}; padding-left: 10px` : pil && !pil.free ? `border-left: 4px solid ${c.teams[pil.teamId]?.color}; padding-left: 10px` : ''}>
      <span class="kick">{pil ? (pil.free ? $t('hub.p.free') : c.teams[pil.teamId]?.name?.toUpperCase()) : mgr ? (c.manager!.unemployed ? $t('hub.m.free') : c.teams[c.manager!.teamId]?.name?.toUpperCase()) : $t('hub.rc')}</span>
      <span class="yr"><span style="color: {SERIES_COLOR[mySeries]}">{seriesName(mySeries, c.year)}</span> · {c.year}</span>
    </div>
    {#each NAV as n}
      <button class="navitem" class:on={$hubSection === n.id} aria-current={$hubSection === n.id ? 'page' : undefined} onclick={() => hubSection.set(n.id)}>
        <span class="grow">{$t(n.key)}</span>
        {#if badge(n.id)}<span class="badge">{badge(n.id)}</span>{/if}
      </button>
    {/each}
    <div class="grow"></div>
    <div class="me">
      <span class="avatar" style="border-color: var(--accent)">{pil ? pil.number : initials(`${c.character.first} ${c.character.last}`)}</span>
      <div class="col tight">
        <strong>{c.character.first} {c.character.last}</strong>
        <span class="dim small">{mgr ? $t('hub.m.role') : pil ? $t('hub.p.role') : ''}{$t(`diff.${c.difficulty}`)} · {$t('hub.season', { n: c.stats.seasons + 1 })}</span>
      </div>
    </div>
    <div class="row sidebtns">
      <button class="btn btn-sm grow" onclick={save}>{$t('hub.save')}</button>
      <button class="btn btn-sm" onclick={() => screen.set('options')} aria-label={$t('menu.options')}>⚙</button>
      <button class="btn btn-sm" onclick={quit}>{$t('hub.quit')}</button>
    </div>
  </nav>

  <div class="main">
    <header class="head">
      <div class="row wrap">
        <span class="tag" style="color: {c.real ? 'var(--green)' : 'var(--purple)'}">{c.real ? $t('hub.realSeason') : $t('hub.fictionalSeason')}</span>
        <span class="mono"><span class="dim">{$t('hub.round')}</span> <strong>{Math.min(c.round + 1, c.calendar.length)} / {c.calendar.length}</strong></span>
        {#if ev}
          <span class="muted">{$t('hub.next')} <strong class="txt">{ev.name}</strong> · {circuitsSync()[ev.circuitId]?.locality ?? ''}{daysTo ? ` · ${$t('hub.inDays', { n: daysTo })}` : ''}</span>
        {:else}
          <span class="muted">{$t('hub.seasonOver')}</span>
        {/if}
        <span class="row mact">
          <button class="btn btn-sm" onclick={save}>{$t('hub.save')}</button>
          <button class="btn btn-sm" onclick={() => screen.set('options')} aria-label={$t('menu.options')}>⚙</button>
          <button class="btn btn-sm" onclick={quit}>{$t('hub.quit')}</button>
        </span>
        <button class="btn btn-primary right go" onclick={goWeekend}>{ev ? (idle ? $t('hub.m.advance') : $t('hub.goWeekend')) : $t('hub.endSeason')}</button>
      </div>
      <Gauges />
    </header>
    <main class="content">
      {#if $hubSection === 'home' && pil}<PilotHome />
      {:else if $hubSection === 'pteam'}<PilotTeam />
      {:else if $hubSection === 'pprofile'}<PilotProfile />
      {:else if $hubSection === 'pmarket'}<PilotMarket />
      {:else if $hubSection === 'pfia'}<PilotFia />
      {:else if $hubSection === 'home' && mgr}<ManagerHome />
      {:else if $hubSection === 'home'}<Home />
      {:else if $hubSection === 'car'}<CarDev />
      {:else if $hubSection === 'finances'}<Finances />
      {:else if $hubSection === 'drivers'}<TeamDrivers />
      {:else if $hubSection === 'stewards'}<StewardsHub />
      {:else if $hubSection === 'mails'}<Mails />
      {:else if $hubSection === 'calendar'}<Calendar />
      {:else if $hubSection === 'standings'}<Standings />
      {:else if $hubSection === 'regulation'}<Regulation />
      {:else if $hubSection === 'complaints'}<Complaints />
      {:else if $hubSection === 'market'}<MarketView />
      {:else}<CareerView />{/if}
    </main>
  </div>

  <nav class="bottom" aria-label={$t('hub.menu')}>
    {#each NAV as n}
      <button class="bitem" class:on={$hubSection === n.id} onclick={() => hubSection.set(n.id)}>
        {$t(n.key)}{#if badge(n.id)}<span class="badge">{badge(n.id)}</span>{/if}
      </button>
    {/each}
  </nav>
</div>

<style>
  .hub { display: flex; min-height: 100vh; }
  .side { width: 232px; flex-shrink: 0; background: var(--bg2); border-right: 1px solid var(--line); display: flex; flex-direction: column; gap: 4px; padding: 18px 12px; position: sticky; top: 0; height: 100vh; }
  .brandside { padding: 0 10px 16px; display: flex; flex-direction: column; gap: 2px; }
  .kick { font-size: 11px; letter-spacing: 0.14em; color: var(--dim); }
  .yr { font-family: var(--display); font-size: 22px; font-weight: 700; }
  .navitem { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 12px; border-radius: 8px; border: 0; background: transparent; color: var(--muted); font-size: 14px; text-align: left; }
  .navitem:hover { background: var(--panel); }
  .navitem.on { background: var(--panel2); color: var(--text); font-weight: 700; box-shadow: inset 3px 0 0 var(--accent); }
  .me { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 10px; background: var(--panel2); }
  .tight { gap: 2px; }
  .small { font-size: 12px; }
  .sidebtns { gap: 6px; margin-top: 8px; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .head { background: var(--bg2); border-bottom: 1px solid var(--line); padding: 14px 24px; display: flex; flex-direction: column; gap: 12px; position: sticky; top: 0; z-index: 20; }
  .txt { color: var(--text); }
  .go { min-height: 44px; }
  .content { padding: 18px 24px 32px; }
  .bottom { display: none; }
  .mact { display: none; gap: 6px; }
  @media (max-width: 900px) {
    .side { display: none; }
    .mact { display: flex; }
    .head { padding: 10px 12px; }
    .content { padding: 12px 12px 90px; }
    .bottom { display: flex; position: fixed; bottom: 0; left: 0; right: 0; background: var(--bg2); border-top: 1px solid var(--line); overflow-x: auto; z-index: 40; padding-bottom: env(safe-area-inset-bottom); }
    .bitem { flex: 1 0 auto; min-height: 54px; padding: 0 12px; border: 0; background: transparent; color: var(--muted); font-size: 12px; display: flex; align-items: center; gap: 4px; }
    .bitem.on { color: var(--accent); font-weight: 700; }
  }
</style>
