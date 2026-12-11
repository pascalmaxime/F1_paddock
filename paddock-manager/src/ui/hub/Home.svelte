<script lang="ts">
  import { gaugeKey } from '../../world/manager';
  import { career, hubSection } from '../../stores';
  import { t } from '../../i18n';
  import { circuitsSync } from '../../world/data';
  import { sortedStandings, driverName, licenceTotal } from '../../world/career';
  import { initials } from '../../lib/util';
  import { weekendSchedule } from '../../engine/weekend';
  import { seriesName, SERIES_COLOR, feederRanking, teamOfFeeder } from '../../world/feeder';
  import type { FeederId } from '../../types';
  import TrackMap from './TrackMap.svelte';

  const c = $derived($career!);
  const ev = $derived(c.calendar[c.round]);
  const circ = $derived(ev ? circuitsSync()[ev.circuitId] : undefined);
  const drivers = $derived(sortedStandings(c.standings.drivers).slice(0, 6));
  const teams = $derived(sortedStandings(c.standings.teams).slice(0, 6));
  const todo = $derived([
    ...c.complaints.filter((x) => x.status === 'open').map((x) => ({ text: $t('home.todo.complaint', { team: c.teams[x.teamId]?.name ?? x.teamId }), tag: 'home.tag.complaint', color: 'var(--red)', go: 'complaints' as const })),
    ...c.appeals.filter((a) => a.status === 'scheduled').map((a) => ({ text: $t('home.todo.appeal', { team: c.teams[a.teamId]?.name ?? a.teamId }), tag: 'home.tag.appeal', color: 'var(--red)', go: 'complaints' as const })),
    ...c.deferred.map((d) => ({ text: $t('home.todo.summons', { a: driverName(c, d.a) }), tag: 'home.tag.decision', color: 'var(--accent)', go: 'complaints' as const })),
    ...c.mails.filter((m) => m.choices && !m.chosen).slice(0, 4).map((m) => ({ text: $t(m.subjectKey, m.params), tag: 'home.tag.mail', color: 'var(--blue)', go: 'mails' as const }))
  ]);
  const licence = $derived(
    c.rules.licencePoints
      ? Object.values(c.drivers).filter((d) => d.category === 'F1').map((d) => ({ d, pts: licenceTotal(c, d) })).filter((x) => x.pts > 0).sort((a, b) => b.pts - a.pts).slice(0, 5)
      : []
  );
  const tc = (id: string) => c.teams[id]?.color ?? '#888';
  const sched = $derived(ev ? weekendSchedule(c, c.round) : []);
  const FEEDERS: FeederId[] = ['f2', 'f3'];
  const supportCount = $derived(sched.filter((s) => s.series !== 'f1').length);
  const leaders = $derived(FEEDERS.map((s) => {
    const pts = c.feeder?.[s].standings.drivers ?? {};
    return { s, ids: feederRanking(pts).filter((id) => (pts[id] ?? 0) > 0).slice(0, 3) };
  }));
  const supportTodo = $derived(Boolean(c.feeder) && c.round === 0 && !c.weekend && c.feeder?.validated !== c.year);
  const riskSc = $derived(circ ? (circ.type === 'urbain' ? 'home.risk.high' : circ.spectacle > 0.6 ? 'home.risk.mid' : 'home.risk.low') : 'home.risk.low');
</script>

<div class="grid3">
  <div class="col gap">
    {#if ev && circ}
      <section class="card col">
        <span class="card-title">{$t('home.nextGp')}</span>
        <h2>{ev.name}</h2>
        <span class="muted">{circ.name} · {circ.locality}, {circ.country}</span>
        <div class="map"><TrackMap circuitId={circ.id} /></div>
        <div class="sessions">
          {#each sched as sl (sl.key)}<span class="sess" class:race={sl.kind === 'race'} style="--sc: {SERIES_COLOR[sl.series]}"><b>{seriesName(sl.series, c.year)}</b> {$t(sl.series === 'f1' ? `session.${sl.kind}` : `session.f.${sl.kind}`)}</span>{/each}
        </div>
        {#if supportCount}<span class="dim small">{$t('home.supportSessions', { n: supportCount })}</span>{/if}
        <div class="facts">
          <div><span class="dim">{$t('home.type')}</span><span>{$t(`circuit.${circ.type}`)} · {ev.laps} {$t('common.laps')}</span></div>
          <div><span class="dim">{$t('home.overtaking')}</span><span>{$t(circ.spectacle < 0.3 ? 'home.ov.hard' : circ.spectacle < 0.55 ? 'home.ov.mid' : 'home.ov.easy')}</span></div>
          <div><span class="dim">{$t('home.scRisk')}</span><span style="color: {riskSc === 'home.risk.high' ? 'var(--red)' : 'var(--text)'}">{$t(riskSc)}</span></div>
          <div><span class="dim">{$t('home.rain')}</span><span style="color: var(--blue)">{Math.round(circ.rain * 100)} %</span></div>
          {#if ev.sprint}<div><span class="dim">{$t('home.format')}</span><span>{$t('home.sprintWeekend')}</span></div>{/if}
        </div>
      </section>
    {/if}
    <section class="card col">
      <span class="card-title">{$t('home.todo')}</span>
      {#if supportTodo}
        <button class="todo" onclick={() => hubSection.set('calendar')}>
          <span class="dot" style="background: var(--blue)"></span>
          <span class="grow">{$t('home.todo.support', { year: c.year })}</span>
          <span class="dim small">{$t('home.tag.calendar')}</span>
        </button>
      {/if}
      {#each todo as item}
        <button class="todo" onclick={() => hubSection.set(item.go)}>
          <span class="dot" style="background: {item.color}"></span>
          <span class="grow">{item.text}</span>
          <span class="dim small">{$t(item.tag)}</span>
        </button>
      {:else}
        <span class="dim">{$t('home.nothing')}</span>
      {/each}
    </section>
    <section class="card col">
      <span class="card-title">{$t('home.causes')}</span>
      {#each c.reputation.causes.slice(0, 5) as cause}
        <div class="cause"><span class="mono" style="color: {cause.delta > 0 ? 'var(--green)' : 'var(--red)'}">{cause.delta > 0 ? '+' : ''}{cause.delta}</span><span class="muted">{$t(gaugeKey($career, cause.gauge))} · {$t(cause.key, cause.params)}</span></div>
      {:else}
        <span class="dim">{$t('rep.noCause')}</span>
      {/each}
    </section>
  </div>

  <div class="col gap">
    <section class="card">
      <div class="row card-title"><span class="grow">{$t('standings.drivers')}</span><span>{$t('common.pts')}</span></div>
      {#each drivers as [id, pts], i}
        <div class="line"><span class="mono dim pos">{i + 1}</span><span class="teamdot" style="background: {tc(c.drivers[id]?.teamId ?? '')}"></span><span class="grow">{driverName(c, id)}</span><span class="mono strong">{pts}</span></div>
      {:else}<span class="dim">{$t('standings.empty')}</span>{/each}
    </section>
    <section class="card">
      <div class="row card-title"><span class="grow">{$t('standings.teams')}</span><span>{$t('common.pts')}</span></div>
      {#each teams as [id, pts], i}
        <div class="line"><span class="mono dim pos">{i + 1}</span><span class="teamdot" style="background: {tc(id)}"></span><span class="grow">{c.teams[id]?.name ?? id}</span><span class="mono strong">{pts}</span></div>
      {:else}<span class="dim">{$t('standings.empty')}</span>{/each}
    </section>
    {#if c.feeder}
      <section class="card col">
        <span class="card-title">{$t('home.feederLeaders')}</span>
        {#each leaders as l}
          <div class="col tight">
            <span class="small" style="color: {SERIES_COLOR[l.s]}; font-weight: 700">{seriesName(l.s, c.year)}</span>
            {#each l.ids as id, i}
              <div class="line"><span class="mono dim pos">{i + 1}</span><span class="teamdot" style="background: {tc(teamOfFeeder(c, id) ?? '')}"></span><span class="grow">{driverName(c, id)}</span><span class="mono strong">{c.feeder?.[l.s].standings.drivers[id] ?? 0}</span></div>
            {:else}<span class="dim small">{$t('standings.empty')}</span>{/each}
          </div>
        {/each}
      </section>
    {/if}
  </div>

  <div class="col gap">
    <section class="card col">
      <div class="row"><span class="card-title grow">{$t('home.lastMails')}</span><button class="btn btn-sm" onclick={() => hubSection.set('mails')}>{$t('common.seeAll')}</button></div>
      {#each c.mails.slice(0, 4) as m}
        <div class="mail">
          <span class="avatar" style="border-color: {m.teamId ? tc(m.teamId) : 'var(--line2)'}">{initials(m.from)}</span>
          <div class="col tight grow">
            <span class="small" class:strong={!m.read}>{m.from}</span>
            <span class="muted small ell">{$t(m.subjectKey, m.params)}</span>
          </div>
        </div>
      {/each}
    </section>
    {#if c.rules.licencePoints}
      <section class="card col">
        <span class="card-title">{$t('home.licence')}</span>
        {#each licence as l}
          <div class="row small"><span class="lname">{driverName(c, l.d.id)}</span><span class="bar grow"><div style="width: {(l.pts / 12) * 100}%; background: {l.pts >= 10 ? 'var(--red)' : l.pts >= 7 ? 'var(--accent)' : 'var(--dim)'}"></div></span><span class="mono strong">{l.pts} / 12</span></div>
        {:else}<span class="dim">{$t('home.licenceNone')}</span>{/each}
      </section>
    {/if}
  </div>
</div>

<style>
  .grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .gap { gap: 16px; }
  .map { background: #0e141b; border-radius: 10px; padding: 10px; }
  .sessions { display: flex; flex-wrap: wrap; gap: 6px; }
  .sess { font-size: 11.5px; padding: 3px 8px; border-radius: 5px; background: var(--panel2); color: var(--muted); border-left: 3px solid var(--sc, var(--line2)); }
  .sess b { color: var(--sc); font-weight: 800; margin-right: 2px; }
  .sess.race { background: rgba(245, 165, 36, 0.15); color: var(--accent); font-weight: 700; }
  .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; font-size: 13px; }
  .facts > div { display: flex; flex-direction: column; gap: 2px; }
  .todo { display: flex; align-items: center; gap: 10px; text-align: left; background: transparent; border: 0; padding: 6px 0; font-size: 13px; }
  .todo:hover .grow { color: var(--accent); }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }
  .small { font-size: 12px; }
  .cause { display: flex; gap: 10px; font-size: 13px; line-height: 1.35; }
  .cause .mono { width: 34px; flex-shrink: 0; font-weight: 700; }
  .line { display: flex; align-items: center; gap: 10px; height: 30px; font-size: 13px; }
  .pos { width: 18px; }
  .strong { font-weight: 700; }
  .mail { display: flex; gap: 10px; align-items: flex-start; }
  .tight { gap: 2px; }
  .ell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lname { width: 100px; }
  @media (max-width: 1100px) { .grid3 { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 700px) { .grid3 { grid-template-columns: minmax(0, 1fr); } }
</style>
