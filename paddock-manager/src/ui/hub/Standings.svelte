<script lang="ts">
  import { career } from '../../stores';
  import { t } from '../../i18n';
  import { sortedStandings, driverName, licenceTotal } from '../../world/career';
  import { seriesName, SERIES_COLOR, teamsOf, teamOfFeeder } from '../../world/feeder';
  import { isManager, playerSeries } from '../../world/manager';
  import type { FeederId, SeriesId } from '../../types';

  const c = $derived($career!);
  let series: SeriesId = $state(isManager($career) ? playerSeries($career!) : $career?.mode === 'pilot' ? $career.pilot?.series ?? 'f1' : 'f1');
  let tab: 'drivers' | 'teams' | 'champions' | 'stats' = $state('drivers');
  const tc = (id?: string) => (id ? c.teams[id]?.color ?? '#888' : '#888');
  const mgr = $derived(isManager(c) ? c.manager! : null);
  /** mode Pilote : la ligne du joueur et son écurie sont mises en avant */
  const me = $derived(c.mode === 'pilot' ? c.pilot ?? null : null);
  const mineTeam = (id: string) => (mgr ? id === mgr.teamId : me ? !me.free && id === me.teamId : false);
  const f1Drivers = $derived(Object.values(c.drivers).filter((d) => d.category === 'F1' && d.teamId && c.lineup[d.teamId]?.includes(d.id)));
  const driverRows = $derived(f1Drivers.map((d) => ({ d, pts: c.standings.drivers[d.id] ?? 0 })).sort((a, b) => b.pts - a.pts));
  const sanctions = (driverId: string) => c.log.filter((l) => l.driverId === driverId && l.year === c.year && l.penalty !== 'none').length;

  const fs = $derived(series === 'f1' ? null : c.feeder?.[series as FeederId] ?? null);
  /** victoires (sprint + course principale) et poles de la saison en F2 / F3 */
  const feederStats = $derived.by(() => {
    const wins: Record<string, number> = {}, poles: Record<string, number> = {};
    for (const r of Object.values(fs?.results ?? {})) {
      for (const rows of [r.sprint, r.feature]) { const w = rows?.find((x) => x.pos === 1 && x.status === 'ok'); if (w) wins[w.driverId] = (wins[w.driverId] ?? 0) + 1; }
      if (r.pole) poles[r.pole] = (poles[r.pole] ?? 0) + 1;
    }
    return { wins, poles };
  });
  const feederDrivers = $derived(fs ? sortedStandings(fs.standings.drivers).filter(([id]) => c.drivers[id]) : []);
  const feederTeams = $derived(fs ? sortedStandings(fs.standings.teams).filter(([id]) => c.teams[id]?.active) : []);
  const champs = $derived(series === 'f1' ? c.champions : fs?.champions ?? []);
  const SERIES: SeriesId[] = ['f1', 'f2', 'f3'];
  const roundsDone = $derived(fs ? Object.keys(fs.results).length : 0);
</script>

<section class="card col">
  <div class="row wrap">
    <div class="pills" role="tablist" aria-label={$t('standings.series')}>
      {#each SERIES as s}
        <button class="pill ser" role="tab" aria-selected={series === s} class:on={series === s} style="--sc: {SERIES_COLOR[s]}" onclick={() => { series = s; if (tab === 'stats' && s !== 'f1') tab = 'drivers'; }}>{seriesName(s, c.year)}</button>
      {/each}
    </div>
    <span class="grow"></span>
    <div class="pills" role="tablist">
      <button class="pill" role="tab" aria-selected={tab === 'drivers'} class:on={tab === 'drivers'} onclick={() => (tab = 'drivers')}>{$t('standings.drivers')}</button>
      <button class="pill" role="tab" aria-selected={tab === 'teams'} class:on={tab === 'teams'} onclick={() => (tab = 'teams')}>{$t('standings.teams')}</button>
      <button class="pill" role="tab" aria-selected={tab === 'champions'} class:on={tab === 'champions'} onclick={() => (tab = 'champions')}>{$t('standings.champions')}</button>
      {#if series === 'f1' && !mgr && !me}<button class="pill" role="tab" aria-selected={tab === 'stats'} class:on={tab === 'stats'} onclick={() => (tab = 'stats')}>{$t('standings.director')}</button>{/if}
    </div>
  </div>
  {#if fs}
    <p class="dim small">{$t('standings.feederInfo', { s: seriesName(series, c.year), done: roundsDone, total: fs.rounds.length })}</p>
  {/if}
  <div class="scroll">
    {#if tab === 'drivers' && series === 'f1'}
      <table class="tbl">
        <thead><tr><th>#</th><th>{$t('standings.driver')}</th><th>{$t('standings.team')}</th><th>{$t('common.pts')}</th>{#if c.rules.licencePoints}<th>{$t('standings.licence')}</th>{/if}<th>{$t('standings.sanctions')}</th></tr></thead>
        <tbody>
          {#each driverRows as r, i}
            <tr class:mine={mineTeam(r.d.teamId ?? '')} class:me={me?.driverId === r.d.id}>
              <td class="mono dim">{i + 1}</td>
              <td><span class="row"><span class="teamdot" style="background: {tc(r.d.teamId)}"></span>{r.d.first} {r.d.last}{#if r.d.bannedNext} <span class="tag" style="color: var(--red)">{$t('standings.banned')}</span>{/if}</span></td>
              <td class="muted">{c.teams[r.d.teamId ?? '']?.name}</td>
              <td class="mono"><strong>{r.pts}</strong></td>
              {#if c.rules.licencePoints}<td class="mono">{licenceTotal(c, r.d)}</td>{/if}
              <td class="mono">{sanctions(r.d.id)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else if tab === 'drivers' && fs}
      <table class="tbl">
        <thead><tr><th>#</th><th>{$t('standings.driver')}</th><th>{$t('standings.team')}</th><th>{$t('standings.age')}</th><th>{$t('standings.wins')}</th><th>{$t('standings.poles')}</th><th>{$t('common.pts')}</th><th>{$t('standings.superLicence')}</th></tr></thead>
        <tbody>
          {#each feederDrivers as [id, pts], i}
            {@const d = c.drivers[id]}
            {@const team = teamOfFeeder(c, id)}
            <tr class:mine={mineTeam(team ?? '')} class:me={me?.driverId === id}>
              <td class="mono dim">{i + 1}</td>
              <td><span class="row"><span class="teamdot" style="background: {tc(team)}"></span>{d.first} {d.last}{#if d.academy && c.teams[d.academy]} <span class="tag" title={$t('standings.academy')} style="color: {c.teams[d.academy].color}">{c.teams[d.academy].name}</span>{/if}</span></td>
              <td class="muted">{team ? c.teams[team]?.name : '—'}</td>
              <td class="mono">{c.year - d.birthYear}</td>
              <td class="mono">{feederStats.wins[id] ?? 0}</td>
              <td class="mono">{feederStats.poles[id] ?? 0}</td>
              <td class="mono"><strong>{pts}</strong></td>
              <td class="mono">{d.superLicence}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {:else if tab === 'teams' && series === 'f1'}
      <table class="tbl">
        <thead><tr><th>#</th><th>{$t('standings.team')}</th><th>{$t('standings.principal')}</th><th>{$t('standings.lineup')}</th><th>{$t('common.pts')}</th>{#if !mgr && !me}<th>{$t('standings.relation')}</th>{/if}</tr></thead>
        <tbody>
          {#each sortedStandings(c.standings.teams) as [id, pts], i}
            {@const tm = c.teams[id]}
            {#if tm && !tm.series}
              <tr class:mine={mineTeam(id)}>
                <td class="mono dim">{i + 1}</td>
                <td><span class="row"><span class="teamdot" style="background: {tm.color}"></span>{tm.name}</span></td>
                <td class="muted">{tm.principal}</td>
                <td class="muted">{(c.lineup[id] ?? []).map((d) => driverName(c, d)).join(', ')}</td>
                <td class="mono"><strong>{pts}</strong></td>
                {#if !mgr && !me}<td class="mono">{Math.round(c.reputation.byTeam[id] ?? 55)}</td>{/if}
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    {:else if tab === 'teams' && fs}
      <table class="tbl">
        <thead><tr><th>#</th><th>{$t('standings.team')}</th><th>{$t('standings.principal')}</th><th>{$t('standings.lineup')}</th><th>{$t('common.pts')}</th></tr></thead>
        <tbody>
          {#each feederTeams as [id, pts], i}
            {@const tm = c.teams[id]}
            <tr class:mine={mineTeam(id)}>
              <td class="mono dim">{i + 1}</td>
              <td><span class="row"><span class="teamdot" style="background: {tm.color}"></span>{tm.name}</span></td>
              <td class="muted">{tm.principal}</td>
              <td class="muted">{(c.feeder?.lineup[id] ?? []).map((d) => driverName(c, d)).join(', ')}</td>
              <td class="mono"><strong>{pts}</strong></td>
            </tr>
          {/each}
        </tbody>
      </table>
      <p class="dim small">{$t('standings.feederTeams', { n: teamsOf(c, series).length })}</p>
    {:else if tab === 'champions'}
      {#if champs.length}
        <table class="tbl">
          <thead><tr><th>{$t('standings.year')}</th><th>{$t('standings.driver')}</th><th>{$t('standings.team')}</th>{#if series !== 'f1'}<th>{$t('standings.now')}</th>{/if}</tr></thead>
          <tbody>
            {#each [...champs].reverse() as ch}
              {@const d = c.drivers[ch.driver]}
              <tr>
                <td class="mono">{ch.year}</td>
                <td>{d ? `${d.first} ${d.last}` : ch.driver}</td>
                <td class="muted">{c.teams[ch.team]?.name ?? '—'}</td>
                {#if series !== 'f1'}<td class="muted">{d ? (d.category === 'F1' ? `F1 · ${c.teams[d.teamId ?? '']?.name ?? ''}` : $t(`standings.cat.${d.category}`)) : '—'}</td>{/if}
              </tr>
            {/each}
          </tbody>
        </table>
      {:else}
        <p class="dim">{$t('standings.noChampion')}</p>
      {/if}
    {:else}
      <div class="stats">
        <div><span class="dim">{$t('stats.decisions')}</span><strong class="mono">{c.stats.decisions}</strong></div>
        <div><span class="dim">{$t('stats.contested')}</span><strong class="mono">{c.stats.contested}</strong></div>
        <div><span class="dim">{$t('stats.appealsWon')}</span><strong class="mono" style="color: var(--green)">{c.stats.appealsWon}</strong></div>
        <div><span class="dim">{$t('stats.appealsLost')}</span><strong class="mono" style="color: var(--red)">{c.stats.appealsLost}</strong></div>
        <div><span class="dim">{$t('stats.accuracy')}</span><strong class="mono">{c.log.length ? Math.round((c.log.filter((l) => l.responsibleOk && l.penalty === l.ideal).length / c.log.length) * 100) : 0} %</strong></div>
      </div>
    {/if}
  </div>
</section>

<style>
  .small { font-size: 12px; margin: 0; }
  .ser.on { background: var(--sc); border-color: var(--sc); }
  tr.mine td { background: rgba(245, 165, 36, 0.08); }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .stats > div { background: var(--panel2); border-radius: 8px; padding: 12px; display: flex; flex-direction: column; gap: 4px; }
  .stats strong { font-size: 22px; }
  tr.me td { background: rgba(245, 165, 36, 0.16); font-weight: 700; }
</style>
