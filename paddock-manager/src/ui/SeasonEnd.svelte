<script lang="ts">
  import { gaugeKey, isManager, teamRank, prizeMoney, playerSeries, seriesTeamStandings, fmtM } from '../world/manager';
  import { career, screen, touch, saveCareer, showToast, hubSection } from '../stores';
  import { seriesName, SERIES_COLOR, feederRanking } from '../world/feeder';
  import type { FeederId } from '../types';
  import { t } from '../i18n';
  import { endSeason, sortedStandings, driverName } from '../world/career';
  import { sfx } from '../lib/sound';
  import { isPilot, pilotPoints, expectedDriverPos } from '../world/pilot';
  import { objView } from './pilot/fmt';

  const c = $derived($career!);
  const dChamp = $derived(sortedStandings(c.standings.drivers)[0]);
  const tChamp = $derived(sortedStandings(c.standings.teams)[0]);
  const nextReal = $derived(c.year + 1 <= c.lastRealSeason);
  const decisions = $derived(c.log.filter((l) => l.year === c.year));
  const accuracy = $derived(decisions.length ? Math.round((decisions.filter((l) => l.responsibleOk && l.penalty === l.ideal).length / decisions.length) * 100) : 0);
  let busy = $state(false);
  const mgr = $derived(isManager(c) ? c.manager! : null);
  const myPos = $derived(mgr ? teamRank(c, mgr.teamId) : 0);
  const ms = $derived(mgr ? playerSeries(c) : 'f1');
  const FEEDERS: FeederId[] = ['f2', 'f3'];
  const feederChamps = $derived(FEEDERS.map((s) => ({ s, d: feederRanking(c.feeder?.[s].standings.drivers ?? {})[0], tm: feederRanking(c.feeder?.[s].standings.teams ?? {})[0] })).filter((x) => x.d));
  const contractEnds = $derived(Boolean(mgr && !mgr.unemployed && mgr.contract && mgr.contract.until <= c.year && !mgr.pendingMove));
  function toMarket() { hubSection.set(pil ? 'pmarket' : 'market'); screen.set('hub'); }
  // mode Pilote : bilan du pilote
  const pil = $derived(isPilot(c) ? c.pilot! : null);
  const ppts = $derived(pil && !pil.free ? pilotPoints(c) : null);
  const pexp = $derived(pil && !pil.free ? expectedDriverPos(c, pil.teamId, pil.contract?.role) : 0);
  const pobjs = $derived(pil && !pil.free && pil.contract ? pil.contract.objectives.map((o) => objView(c, o)) : []);
  const pEnds = $derived(Boolean(pil && !pil.free && pil.contract && pil.contract.until <= c.year && !pil.pendingMove));

  async function next() {
    busy = true;
    try {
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
</script>

<main class="screen-center">
  <div class="card col box">
    <span class="dim">{$t('season.over', { year: c.year })}</span>
    <h1>{$t('season.title')}</h1>
    <div class="champs">
      {#if dChamp}
        <div class="champ"><span class="dim">{$t('season.driverChamp')}</span><strong>{driverName(c, dChamp[0])}</strong><span class="mono">{dChamp[1]} pts</span></div>
      {/if}
      {#if tChamp}
        <div class="champ"><span class="dim">{$t('season.teamChamp')}</span><strong style="color: {c.teams[tChamp[0]]?.color}">{c.teams[tChamp[0]]?.name}</strong><span class="mono">{tChamp[1]} pts</span></div>
      {/if}
    </div>
    {#if feederChamps.length}
      <div class="fchamps">
        {#each feederChamps as f}
          {@const d = c.drivers[f.d]}
          <div class="fch" style="--sc: {SERIES_COLOR[f.s]}"><span class="small" style="color: {SERIES_COLOR[f.s]}; font-weight: 800">{$t('season.feederChamp', { s: seriesName(f.s, c.year) })}</span><strong>{d ? `${d.first} ${d.last}` : ''}</strong><span class="dim small">{c.teams[f.tm ?? '']?.name ?? ''}</span></div>
        {/each}
      </div>
    {/if}
    {#if pil && pil.free}
      <div class="review" style="--tc: var(--accent)">
        <span class="card-title">{$t('season.p.free')}</span>
        <p class="muted small">{$t('season.p.freeHelp')}</p>
        <button class="btn btn-sm" onclick={toMarket}>{$t('phome.toMarket')}</button>
      </div>
    {:else if pil && ppts}
      <div class="review" style="--tc: {c.teams[pil.teamId]?.color}">
        <span class="card-title">{$t('season.p.review', { team: c.teams[pil.teamId]?.name ?? '' })}</span>
        <div class="stats">
          <div><span class="dim">{$t('season.p.pos')}</span><strong class="mono" style="color: {ppts.pos <= pexp ? 'var(--green)' : 'var(--red)'}">P{ppts.pos}</strong></div>
          <div><span class="dim">{$t('season.p.expected')}</span><strong class="mono">P{pexp}</strong></div>
          <div><span class="dim">{$t('common.pts')}</span><strong class="mono">{ppts.mine}</strong></div>
          <div><span class="dim">{$t('season.p.wins')}</span><strong class="mono">{pil.season.wins} / {pil.season.podiums}</strong></div>
        </div>
        {#each pobjs as o}<span class="small" style="color: {o.ok ? 'var(--green)' : 'var(--red)'}">{o.ok ? '✓' : '✗'} {$t(o.key, o.params)}</span>{/each}
        {#if pil.pendingMove}<p class="small" style="color: var(--green)">{$t('season.p.moving', { team: c.teams[pil.pendingMove.teamId]?.name ?? '' })}</p>{/if}
        {#if pEnds}
          <p class="small" style="color: var(--red)">{$t('season.p.contractEnds')}</p>
          <button class="btn btn-sm" onclick={toMarket}>{$t('phome.toMarket')}</button>
        {/if}
      </div>
    {:else if mgr && mgr.unemployed}
      <div class="review" style="--tc: var(--accent)">
        <span class="card-title">{$t('season.m.free')}</span>
        <p class="muted small">{$t('season.m.freeHelp')}</p>
        <button class="btn btn-sm" onclick={toMarket}>{$t('mhome.toMarket')}</button>
      </div>
    {:else if mgr}
      <div class="review" style="--tc: {c.teams[mgr.teamId]?.color}">
        <span class="card-title">{$t('season.m.review', { team: c.teams[mgr.teamId]?.name ?? '' })}</span>
        <div class="stats">
          <div><span class="dim">{$t('season.m.pos')}</span><strong class="mono" style="color: {myPos <= mgr.target ? 'var(--green)' : 'var(--red)'}">P{myPos}</strong></div>
          <div><span class="dim">{$t('season.m.target')}</span><strong class="mono">P{mgr.target}</strong></div>
          <div><span class="dim">{$t('season.m.points')}</span><strong class="mono">{seriesTeamStandings(c, ms)[mgr.teamId] ?? 0}</strong></div>
          <div><span class="dim">{$t('season.m.prize')}</span><strong class="mono">{fmtM(prizeMoney(myPos, ms))} M$</strong></div>
        </div>
        <p class="muted small">{myPos <= mgr.target ? $t('season.m.boardHappy') : $t('season.m.boardUnhappy', { n: myPos - mgr.target })}</p>
        {#if mgr.pendingMove}<p class="small" style="color: var(--green)">{$t('season.m.moving', { team: c.teams[mgr.pendingMove.teamId]?.name ?? '' })}</p>{/if}
        {#if contractEnds}
          <p class="small" style="color: var(--red)">{$t('season.m.contractEnds')}</p>
          <button class="btn btn-sm" onclick={toMarket}>{$t('mhome.toMarket')}</button>
        {/if}
      </div>
    {/if}
    <div class="stats">
      {#if !mgr && !pil}
      <div><span class="dim">{$t('stats.decisions')}</span><strong class="mono">{decisions.length}</strong></div>
      <div><span class="dim">{$t('stats.accuracy')}</span><strong class="mono">{accuracy} %</strong></div>
      {/if}
      <div><span class="dim">{$t(gaugeKey($career, 'fia'))}</span><strong class="mono">{Math.round(c.reputation.fia)}</strong></div>
      <div><span class="dim">{$t(gaugeKey($career, 'fans'))}</span><strong class="mono">{Math.round(c.reputation.fans)}</strong></div>
    </div>
    <p class="muted">{nextReal ? $t('season.nextReal', { year: c.year + 1 }) : $t('season.nextFictional', { year: c.year + 1 })}</p>
    {#if nextReal || mgr || pil}
      <button class="btn btn-primary" disabled={busy} onclick={next}>{busy ? $t('common.loading') : $t('season.next', { year: c.year + 1 })}</button>
    {:else}
      <p class="small">{$t('season.plannerHelp')}</p>
      <button class="btn btn-primary" disabled={busy} onclick={() => screen.set('planner')}>{$t('season.plan', { year: c.year + 1 })}</button>
      <button class="btn btn-sm" disabled={busy} onclick={next}>{busy ? $t('common.loading') : $t('season.autoPlan')}</button>
    {/if}
  </div>
</main>

<style>
  .box { width: min(620px, 100%); gap: 16px; }
  .small { font-size: 13px; margin: 0; color: var(--muted); }
  .review { display: flex; flex-direction: column; gap: 10px; border-left: 4px solid var(--tc); padding-left: 12px; }
  .champs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .champ { background: linear-gradient(180deg, rgba(245, 165, 36, 0.12), var(--panel2)); border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 4px; }
  .champ strong { font-family: var(--display); font-size: 20px; }
  .stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .fchamps { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .fch { border-left: 3px solid var(--sc); background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
  .stats > div { background: var(--panel2); border-radius: 8px; padding: 10px; display: flex; flex-direction: column; gap: 3px; }
  @media (max-width: 560px) { .champs, .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
