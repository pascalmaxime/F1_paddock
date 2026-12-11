<script lang="ts">
  // Accueil du manager : prochain GP (et ce qu'il demande à la voiture), objectifs du conseil,
  // argent, développement en cours, derniers résultats de l'écurie, carrière (cote, contrat, offres).
  import { career, hubSection } from '../../stores';
  import { t } from '../../i18n';
  import { circuitsSync } from '../../world/data';
  import { sortedStandings, driverName } from '../../world/career';
  import { weekendSchedule } from '../../engine/weekend';
  import {
    gaugeKey, teamRank, circuitDownforce, partWeights, devBonus, PARTS, operationsPerRace, playerSeries, seriesTeamStandings,
    seriesDriverStandings, seriesStarted, fmtM, seriesRounds
  } from '../../world/manager';
  import { coteTier } from '../../world/market';
  import { rosterOf, seriesName, SERIES_COLOR, hostsSeries, feederLaps } from '../../world/feeder';
  import TrackMap from './TrackMap.svelte';

  const c = $derived($career!);
  const m = $derived(c.manager!);
  const s = $derived(playerSeries(c));
  const team = $derived(c.teams[m.teamId]);
  const ev = $derived(c.calendar[c.round]);
  const circ = $derived(ev ? circuitsSync()[ev.circuitId] : undefined);
  const started = $derived(seriesStarted(c));
  const rank = $derived(teamRank(c, m.teamId));
  const pts = $derived(seriesTeamStandings(c, s)[m.teamId] ?? 0);
  const df = $derived(circ ? circuitDownforce(circ.id) : 0.5);
  const weights = $derived(partWeights(df));
  const keyParts = $derived([...PARTS].sort((a, b) => weights[b] - weights[a]).slice(0, 3));
  const running = $derived(m.projects.filter((p) => p.status === 'running'));
  const racesHere = $derived(s === 'f1' ? true : hostsSeries(c, s, c.round));
  const nextOwn = $derived(s === 'f1' ? c.round : seriesRounds(c).find((i) => i >= c.round));
  /** dernière manche disputée par la série du joueur : ses résultats */
  const lastRows = $derived.by(() => {
    if (s === 'f1') {
      const last = [...c.calendar].reverse().find((e) => e.status === 'done');
      return { name: last?.name ?? '', rows: last?.result?.filter((r) => r.teamId === m.teamId) ?? [] };
    }
    const done = Object.keys(c.feeder?.[s].results ?? {}).map(Number).sort((a, b) => b - a)[0];
    if (done === undefined) return { name: '', rows: [] };
    const r = c.feeder![s].results[String(done)];
    return { name: c.calendar[done]?.name ?? '', rows: [...(r.sprint ?? []), ...(r.feature ?? [])].filter((x) => x.teamId === m.teamId), sprint: (r.sprint ?? []).filter((x) => x.teamId === m.teamId), feature: (r.feature ?? []).filter((x) => x.teamId === m.teamId) };
  });
  const teams = $derived(sortedStandings(seriesTeamStandings(c, s)).slice(0, 8));
  const drivers = $derived(m.unemployed ? [] : rosterOf(c, m.teamId));
  const unread = $derived(c.mails.filter((x) => !x.read).length);
  const capLeft = $derived(m.costCap ? m.costCap - m.spent : null);
  const openOffers = $derived((m.offers ?? []).filter((o) => o.status === 'open'));
  const sched = $derived(ev ? weekendSchedule(c, c.round, [s]) : []);
  const label = (p: string) => (['engineering', 'simulator', 'coaching'].includes(p) ? `prog.${p}` : `part.${p}`);
</script>

{#if m.unemployed}
  <section class="card col free">
    <span class="card-title">{$t('mhome.freeTitle')}</span>
    <h2>{$t('mhome.freeHead')}</h2>
    <p class="muted">{$t('mhome.freeHelp')}</p>
    <div class="row wrap big">
      <div class="col tight"><span class="dim small">{$t('mkt.cote')}</span><strong class="mono">{Math.round(m.cote ?? 0)}</strong><span class="dim small">{$t(`mkt.tier.${coteTier(m.cote ?? 0)}`)}</span></div>
      <div class="col tight"><span class="dim small">{$t('mkt.wallet')}</span><strong class="mono">{m.wallet ?? 0} k$</strong></div>
      <div class="col tight"><span class="dim small">{$t('mkt.offers')}</span><strong class="mono">{openOffers.length}</strong></div>
    </div>
    <button class="btn btn-primary" onclick={() => hubSection.set('market')}>{$t('mhome.toMarket')}</button>
  </section>
{/if}

<div class="grid3">
  <div class="col gap">
    {#if ev && circ}
      <section class="card col">
        <span class="card-title">{$t('home.nextGp')}</span>
        <h2>{ev.name}</h2>
        <span class="muted">{circ.name} · {circ.locality}, {circ.country}</span>
        <div class="map"><TrackMap circuitId={circ.id} height={170} /></div>
        {#if !m.unemployed}
          {#if racesHere}
            <div class="sessions">
              {#each sched as sl (sl.key)}<span class="sess" class:race={sl.kind === 'race'}>{$t(sl.series === 'f1' ? `session.${sl.kind}` : `session.f.${sl.kind}`)}</span>{/each}
            </div>
          {:else}
            <p class="small note">{$t('mhome.noRaceHere', { s: seriesName(s, c.year), gp: nextOwn !== undefined ? c.calendar[nextOwn]?.name ?? '' : '—' })}</p>
          {/if}
        {/if}
        {#if s === 'f1'}
          <div class="dfbar" aria-label={$t('mhome.downforce')}>
            <span class="dim small">{$t('mhome.lowDf')}</span>
            <div class="track"><span class="knob" style="left: {df * 100}%"></span></div>
            <span class="dim small">{$t('mhome.highDf')}</span>
          </div>
          <p class="small muted">{$t('mhome.keyParts', { a: `part.${keyParts[0]}`, b: `part.${keyParts[1]}`, c: `part.${keyParts[2]}` })}</p>
        {/if}
        <div class="facts">
          <div><span class="dim">{$t('home.rain')}</span><span style="color: var(--blue)">{Math.round(circ.rain * 100)} %</span></div>
          <div><span class="dim">{$t('home.overtaking')}</span><span>{$t(circ.spectacle < 0.3 ? 'home.ov.hard' : circ.spectacle < 0.55 ? 'home.ov.mid' : 'home.ov.easy')}</span></div>
          {#if !m.unemployed}<div><span class="dim">{$t(s === 'f1' ? 'mhome.devHere' : 'mhome.workshopHere')}</span><span class="mono">+{devBonus(c, circ.id).toFixed(2)}</span></div>{/if}
          <div><span class="dim">{$t('mhome.laps')}</span><span class="mono">{s === 'f1' ? ev.laps : `${feederLaps(circ, s, 'sprint')} / ${feederLaps(circ, s, 'race')}`}</span></div>
        </div>
      </section>
    {/if}
    <section class="card col">
      <div class="row"><span class="card-title grow">{$t('mhome.career')}</span><button class="btn btn-sm" onclick={() => hubSection.set('market')}>{$t('mhome.toMarket')}</button></div>
      <div class="row wrap big">
        <div class="col tight"><span class="dim small">{$t('mkt.cote')}</span><strong class="mono">{Math.round(m.cote ?? 0)}</strong></div>
        <div class="col tight"><span class="dim small">{$t('mkt.contract')}</span><strong class="mono">{m.contract && !m.unemployed ? $t('mkt.until', { y: m.contract.until }) : '—'}</strong></div>
        <div class="col tight"><span class="dim small">{$t('mkt.offers')}</span><strong class="mono" style="color: {openOffers.length ? 'var(--accent)' : 'var(--text)'}">{openOffers.length}</strong></div>
      </div>
      {#if m.pendingMove}<p class="small note">{$t('mhome.pendingMove', { team: c.teams[m.pendingMove.teamId]?.name ?? '' })}</p>{/if}
    </section>
  </div>

  {#if !m.unemployed}
  <div class="col gap">
    <section class="card col obj" style="--tc: {team?.color}">
      <div class="row"><span class="card-title grow">{$t('mhome.board')}</span><span class="stag" style="--sc: {SERIES_COLOR[s]}">{seriesName(s, c.year)}</span></div>
      <div class="row wrap big">
        <div class="col tight"><span class="dim small">{$t('mhome.position')}</span><strong class="mono" style="color: {!started ? 'var(--text)' : rank <= m.target ? 'var(--green)' : 'var(--red)'}">{started ? `P${rank}` : '—'}</strong></div>
        <div class="col tight"><span class="dim small">{$t('mhome.target')}</span><strong class="mono">P{m.target}</strong></div>
        <div class="col tight"><span class="dim small">{$t('mhome.points')}</span><strong class="mono">{pts}</strong></div>
        <div class="col tight"><span class="dim small">{$t(gaugeKey(c, 'fia'))}</span><strong class="mono">{Math.round(c.reputation.fia)}</strong></div>
      </div>
      <p class="small muted">{!started ? $t('mhome.notStarted') : rank <= m.target ? $t('mhome.onTrack') : $t('mhome.offTrack', { n: rank - m.target })}</p>
    </section>

    <section class="card col">
      <div class="row"><span class="card-title grow">{$t('mhome.money')}</span><button class="btn btn-sm" onclick={() => hubSection.set('finances')}>{$t('mhome.details')}</button></div>
      <div class="row wrap big">
        <div class="col tight"><span class="dim small">{$t('fin.funds')}</span><strong class="mono" style="color: {m.funds < 0 ? 'var(--red)' : 'var(--text)'}">{fmtM(m.funds)} M$</strong></div>
        <div class="col tight"><span class="dim small">{$t('fin.perRace')}</span><strong class="mono">{fmtM(operationsPerRace(c))} M$</strong></div>
        {#if capLeft !== null}<div class="col tight"><span class="dim small">{$t('fin.capLeft')}</span><strong class="mono" style="color: {capLeft < 0 ? 'var(--red)' : 'var(--text)'}">{capLeft.toFixed(1)} M$</strong></div>{/if}
      </div>
    </section>

    <section class="card col">
      <div class="row"><span class="card-title grow">{$t(s === 'f1' ? 'mhome.dev' : 'mhome.workshop')}</span><button class="btn btn-sm" onclick={() => hubSection.set('car')}>{$t(s === 'f1' ? 'mhome.toCar' : 'mhome.toWorkshop')}</button></div>
      {#each running as p}
        <div class="row small proj">
          <span class="grow">{$t(label(p.part))} <span class="dim">· {$t(`dev.int.${p.intensity}`)}</span></span>
          <span class="mono dim">{$t('mhome.arrives', { n: p.doneRound + 1 })}</span>
        </div>
      {:else}
        <p class="dim small">{$t('mhome.noDev')}</p>
      {/each}
    </section>

    <section class="card col">
      <span class="card-title">{$t('mhome.drivers')}</span>
      {#each drivers as id}
        {@const morale = Math.round(c.reputation.byDriver[id] ?? c.reputation.drivers)}
        <div class="row small">
          <span class="tbar" style="background: {team?.color}"></span>
          <strong class="grow">{driverName(c, id)}</strong>
          <span class="mono">{seriesDriverStandings(c, s)[id] ?? 0} pts</span>
          <span class="tag" style="color: {morale >= 60 ? 'var(--green)' : morale >= 40 ? 'var(--accent)' : 'var(--red)'}">{$t('mhome.morale', { n: morale })}</span>
        </div>
      {/each}
    </section>
  </div>
  {/if}

  <div class="col gap">
    {#if !m.unemployed && lastRows.rows.length}
      <section class="card col">
        <span class="card-title">{$t('mhome.lastRace', { gp: lastRows.name })}</span>
        {#if s !== 'f1' && 'feature' in lastRows}
          <span class="dim small">{$t('session.f.sprint')}</span>
          {#each lastRows.sprint ?? [] as r}<div class="row small"><span class="mono dim">{r.status === 'ok' ? `P${r.pos}` : r.status.toUpperCase()}</span><span class="grow">{driverName(c, r.driverId)}</span><span class="mono">{r.points} pts</span></div>{/each}
          <span class="dim small">{$t('session.f.race')}</span>
          {#each lastRows.feature ?? [] as r}<div class="row small"><span class="mono dim">{r.status === 'ok' ? `P${r.pos}` : r.status.toUpperCase()}</span><span class="grow">{driverName(c, r.driverId)}</span><span class="mono">{r.points} pts</span></div>{/each}
        {:else}
          {#each lastRows.rows as r}
            <div class="row small"><span class="mono dim">{r.status === 'ok' ? `P${r.pos}` : r.status.toUpperCase()}</span><span class="grow">{driverName(c, r.driverId)}</span><span class="mono">{r.points} pts</span></div>
          {/each}
        {/if}
      </section>
    {/if}
    <section class="card col">
      <span class="card-title">{$t(s === 'f1' ? 'home.teams' : 'mhome.teamsJunior')} · {seriesName(s, c.year)}</span>
      {#each teams as [id, p], i}
        <div class="row small" class:mine={id === m.teamId}><span class="mono dim">{i + 1}</span><span class="tbar" style="background: {c.teams[id]?.color}"></span><span class="grow">{c.teams[id]?.name}</span><span class="mono">{p}</span></div>
      {:else}
        <p class="dim small">{$t('mhome.noRaceYet')}</p>
      {/each}
    </section>
    {#if unread}
      <button class="card todo" onclick={() => hubSection.set('mails')}>✉ {$t('mhome.unread', { n: unread })}</button>
    {/if}
  </div>
</div>

<style>
  .grid3 { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 0.9fr); gap: 16px; align-items: start; }
  .gap { gap: 16px; }
  .tight { gap: 2px; }
  .small { font-size: 12.5px; }
  .map { background: #0e141b; border-radius: 10px; padding: 10px; }
  .sessions { display: flex; flex-wrap: wrap; gap: 6px; }
  .sess { font-size: 11.5px; padding: 3px 8px; border-radius: 5px; background: var(--panel2); color: var(--muted); }
  .sess.race { background: rgba(245, 165, 36, 0.15); color: var(--accent); font-weight: 700; }
  .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .facts > div { display: flex; flex-direction: column; gap: 2px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
  .dfbar { display: flex; align-items: center; gap: 8px; }
  .dfbar .track { flex: 1; height: 8px; border-radius: 4px; background: linear-gradient(90deg, #3E8EF7, #F5A524, #E5484D); position: relative; }
  .knob { position: absolute; top: -4px; width: 16px; height: 16px; border-radius: 50%; background: #fff; border: 3px solid #0e1116; transform: translateX(-8px); }
  .obj { border-left: 4px solid var(--tc); }
  .big { gap: 22px; }
  .big strong { font-size: 22px; }
  .tbar { width: 4px; height: 16px; border-radius: 2px; flex-shrink: 0; }
  .proj { background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  .mine { background: rgba(245, 165, 36, 0.1); border-radius: 6px; }
  .todo { text-align: left; font-size: 13px; }
  .note { margin: 0; background: rgba(62, 142, 247, 0.1); border: 1px solid rgba(62, 142, 247, 0.35); border-radius: 8px; padding: 8px 10px; }
  .free { margin-bottom: 16px; border-left: 4px solid var(--accent); }
  .free h2 { margin: 0; }
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 15%, transparent); }
  @media (max-width: 1200px) { .grid3 { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
  @media (max-width: 760px) { .grid3 { grid-template-columns: minmax(0, 1fr); } }
</style>
