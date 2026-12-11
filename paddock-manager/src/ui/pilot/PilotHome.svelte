<script lang="ts">
  // Accueil du pilote : prochain GP, programme de la semaine, objectifs du contrat, saison, écurie, carrière.
  import { career, hubSection, touch, saveCareer } from '../../stores';
  import { t } from '../../i18n';
  import { circuitsSync } from '../../world/data';
  import { driverName } from '../../world/career';
  import { weekendSchedule } from '../../engine/weekend';
  import { circuitDownforce, gaugeKey, seriesRounds } from '../../world/manager';
  import { seriesName, SERIES_COLOR, hostsSeries, feederLaps } from '../../world/feeder';
  import { ACTIVITIES, matesOf, pilotPoints, expectedDriverPos, pilotDevBonus, stamp } from '../../world/pilot';
  import { seatNeed } from '../../world/pilotMarket';
  import { k, objView } from './fmt';
  import TrackMap from '../hub/TrackMap.svelte';
  import type { PilotActivity } from '../../types';

  const c = $derived($career!);
  const p = $derived(c.pilot!);
  const s = $derived(p.series);
  const team = $derived(p.free ? undefined : c.teams[p.teamId]);
  const ev = $derived(c.calendar[c.round]);
  const circ = $derived(ev ? circuitsSync()[ev.circuitId] : undefined);
  const racesHere = $derived(s === 'f1' ? true : hostsSeries(c, s, c.round));
  const nextOwn = $derived(s === 'f1' ? c.round : seriesRounds(c, s).find((i) => i >= c.round));
  const sched = $derived(ev ? weekendSchedule(c, c.round, [s]) : []);
  const pts = $derived(pilotPoints(c));
  const exp = $derived(p.free ? 0 : expectedDriverPos(c, p.teamId, p.contract?.role));
  const df = $derived(circ ? circuitDownforce(circ.id) : 0.5);
  const objs = $derived(p.contract && !p.free ? p.contract.objectives.map((o) => objView(c, o)) : []);
  const openVotes = $derived(p.votes.filter((v) => v.status === 'open'));
  const openOffers = $derived(p.offers.filter((o) => o.state === 'open'));
  const mates = $derived(matesOf(c));
  const done = $derived(ev ? p.activityDone === stamp(c, c.round) : true);
  const unread = $derived(c.mails.filter((x) => !x.read).length);
  /** dernière course disputée par le joueur */
  const last = $derived.by(() => {
    if (s === 'f1') {
      const e = [...c.calendar].reverse().find((x) => x.status === 'done' && x.result?.some((r) => r.driverId === p.driverId));
      return e ? { name: e.name, rows: [e.sprintResult, e.result].map((rs) => rs?.find((r) => r.driverId === p.driverId)).filter(Boolean) } : null;
    }
    const idx = Object.keys(c.feeder?.[s].results ?? {}).map(Number).sort((a, b) => b - a)[0];
    if (idx === undefined) return null;
    const r = c.feeder![s].results[String(idx)];
    return { name: c.calendar[idx]?.name ?? '', rows: [r.sprint, r.feature].map((rs) => rs?.find((x) => x.driverId === p.driverId)).filter(Boolean) };
  });
  const ACT_ICON: Record<PilotActivity, string> = { sim: '🎮', fitness: '🏋', media: '🎤', factory: '🏭', rest: '🌙' };
  function pick(a: PilotActivity) {
    if (done) return;
    p.activity = a;
    touch();
    void saveCareer();
  }
  const conceptFit = $derived(p.concept === 'balanced' ? 0 : (df - 0.5) * (p.concept === 'downforce' ? 1 : -1));
</script>

{#if p.free}
  <section class="card col free">
    <span class="card-title">{$t('phome.freeTitle')}</span>
    <h2>{$t('phome.freeHead')}</h2>
    <p class="muted">{$t('phome.freeHelp')}</p>
    <div class="row wrap big">
      <div class="col tight"><span class="dim small">{$t('pil.cote')}</span><strong class="mono">{Math.round(p.cote)}</strong></div>
      <div class="col tight"><span class="dim small">{$t('pil.wallet')}</span><strong class="mono">{k(p.wallet)}</strong></div>
      <div class="col tight"><span class="dim small">{$t('pil.offers')}</span><strong class="mono">{openOffers.length}</strong></div>
    </div>
    <button class="btn btn-primary" onclick={() => hubSection.set('pmarket')}>{$t('phome.toMarket')}</button>
  </section>
{/if}

<div class="grid3">
  <div class="col gap">
    {#if ev && circ}
      <section class="card col">
        <span class="card-title">{$t('home.nextGp')}</span>
        <h2>{ev.name}</h2>
        <span class="muted">{circ.name} · {circ.locality}, {circ.country}</span>
        <div class="map"><TrackMap circuitId={circ.id} height={160} /></div>
        {#if !p.free}
          {#if racesHere}
            <div class="sessions">
              {#each sched as sl (sl.key)}<span class="sess" class:race={sl.kind === 'race'}>{$t(sl.series === 'f1' ? `session.${sl.kind}` : `session.f.${sl.kind}`)}</span>{/each}
            </div>
          {:else}
            <p class="small note">{$t('phome.noRaceHere', { s: seriesName(s, c.year), gp: nextOwn !== undefined ? c.calendar[nextOwn]?.name ?? '' : '—' })}</p>
          {/if}
        {/if}
        <div class="dfbar" aria-label={$t('mhome.downforce')}>
          <span class="dim small">{$t('mhome.lowDf')}</span>
          <div class="track"><span class="knob" style="left: {df * 100}%"></span></div>
          <span class="dim small">{$t('mhome.highDf')}</span>
        </div>
        <div class="facts">
          <div><span class="dim">{$t('home.rain')}</span><span style="color: var(--blue)">{Math.round(circ.rain * 100)} %</span></div>
          <div><span class="dim">{$t('home.overtaking')}</span><span>{$t(circ.spectacle < 0.3 ? 'home.ov.hard' : circ.spectacle < 0.55 ? 'home.ov.mid' : 'home.ov.easy')}</span></div>
          <div><span class="dim">{$t('mhome.laps')}</span><span class="mono">{s === 'f1' ? ev.laps : `${feederLaps(circ, s, 'sprint')} / ${feederLaps(circ, s, 'race')}`}</span></div>
          {#if !p.free && s === 'f1'}<div><span class="dim">{$t('phome.carHere')}</span><span class="mono" style="color: {pilotDevBonus(c, p.teamId, circ.id) >= 0 ? 'var(--green)' : 'var(--red)'}">{pilotDevBonus(c, p.teamId, circ.id) >= 0 ? '+' : ''}{pilotDevBonus(c, p.teamId, circ.id).toFixed(2)}</span></div>{/if}
        </div>
        {#if conceptFit !== 0 && s === 'f1'}<p class="small" style="color: {conceptFit > 0 ? 'var(--green)' : 'var(--red)'}">{$t(conceptFit > 0 ? 'phome.conceptGood' : 'phome.conceptBad', { c: `vote.o.concept.${p.concept}` })}</p>{/if}
      </section>
    {/if}

    {#if !p.free && ev}
      <section class="card col">
        <div class="row"><span class="card-title grow">{$t('phome.week')}</span>{#if done}<span class="tag" style="color: var(--green)">{$t('phome.weekDone')}</span>{/if}</div>
        <p class="dim small">{$t('phome.weekHelp')}</p>
        <div class="acts">
          {#each ACTIVITIES as a}
            <button class="act" class:on={p.activity === a} disabled={done && p.activity !== a} aria-pressed={p.activity === a} onclick={() => pick(a)}>
              <span class="ico" aria-hidden="true">{ACT_ICON[a]}</span>
              <strong>{$t(`act.${a}`)}</strong>
              <span class="small muted">{$t(`act.${a}.desc`)}</span>
            </button>
          {/each}
        </div>
      </section>
    {/if}
  </div>

  {#if !p.free}
    <div class="col gap">
      <section class="card col obj" style="--tc: {team?.color}">
        <div class="row"><span class="card-title grow">{$t('phome.objectives')}</span><span class="stag" style="--sc: {SERIES_COLOR[s]}">{seriesName(s, c.year)}</span></div>
        {#each objs as o}
          <div class="objrow" class:ok={o.ok}>
            <span class="dot" aria-hidden="true">{o.ok ? '✓' : '•'}</span>
            <span class="grow">{$t(o.key, o.params)}</span>
            <span class="mono small dim">{$t(o.nowKey, o.params)}</span>
          </div>
        {/each}
        <p class="dim small">{$t('phome.objHelp')}</p>
      </section>

      <section class="card col">
        <span class="card-title">{$t('phome.season')}</span>
        <div class="row wrap big">
          <div class="col tight"><span class="dim small">{$t('phome.champ')}</span><strong class="mono" style="color: {pts.mine === 0 ? 'var(--text)' : pts.pos <= exp ? 'var(--green)' : 'var(--red)'}">{pts.mine || p.season.starts ? `P${pts.pos}` : '—'}</strong><span class="dim small">{$t('phome.expected', { n: exp })}</span></div>
          <div class="col tight"><span class="dim small">{$t('common.pts')}</span><strong class="mono">{pts.mine}</strong></div>
          <div class="col tight"><span class="dim small">{$t('phome.mate')}</span><strong class="mono">{pts.mate}</strong><span class="dim small">{mates.map((id) => driverName(c, id)).join(', ')}</span></div>
        </div>
        <div class="stats">
          <span><strong class="mono">{p.season.wins}</strong> {$t('phome.wins')}</span>
          <span><strong class="mono">{p.season.podiums}</strong> {$t('phome.podiums')}</span>
          <span><strong class="mono">{p.season.poles}</strong> {$t('phome.poles')}</span>
          <span><strong class="mono">{p.season.dnf}</strong> {$t('phome.dnf')}</span>
        </div>
        <div class="row small"><span class="dim grow">{$t('pil.form')}</span><strong class="mono">{Math.round(p.form)}</strong></div>
        <span class="bar"><div style="width: {p.form}%; background: {p.form >= 60 ? 'var(--green)' : p.form >= 40 ? 'var(--accent)' : 'var(--red)'}"></div></span>
      </section>

      <section class="card col">
        <div class="row"><span class="card-title grow">{$t('phome.team')}</span><button class="btn btn-sm" onclick={() => hubSection.set('pteam')}>{$t('phome.toTeam')}</button></div>
        <div class="rels">
          <div><span class="dim small">{$t(gaugeKey(c, 'fia'))}</span><strong class="mono">{Math.round(c.reputation.fia)}</strong></div>
          <div><span class="dim small">{$t('pil.rel.mate')}</span><strong class="mono">{Math.round(p.rel.mate)}</strong></div>
          <div><span class="dim small">{$t('pil.rel.factory')}</span><strong class="mono">{Math.round(p.rel.factory)}</strong></div>
        </div>
        {#if openVotes.length}
          <button class="todo" onclick={() => hubSection.set('pteam')}>🗳 {$t('phome.votes', { n: openVotes.length })}</button>
        {/if}
      </section>
    </div>
  {/if}

  <div class="col gap">
    <section class="card col">
      <div class="row"><span class="card-title grow">{$t('phome.career')}</span><button class="btn btn-sm" onclick={() => hubSection.set('pmarket')}>{$t('phome.toMarket')}</button></div>
      <div class="row wrap big">
        <div class="col tight"><span class="dim small">{$t('pil.cote')}</span><strong class="mono">{Math.round(p.cote)}</strong>{#if !p.free}<span class="dim small">{$t('phome.need', { n: seatNeed(c, p.teamId) })}</span>{/if}</div>
        <div class="col tight"><span class="dim small">{$t('pil.contract')}</span><strong class="mono">{p.contract && !p.free ? $t('pil.until', { y: p.contract.until }) : '—'}</strong>{#if p.contract && !p.free}<span class="dim small">{$t(`pil.role.${p.contract.role}`)}</span>{/if}</div>
        <div class="col tight"><span class="dim small">{$t('pil.offers')}</span><strong class="mono" style="color: {openOffers.length ? 'var(--accent)' : 'var(--text)'}">{openOffers.length}</strong></div>
      </div>
      <div class="row small"><span class="dim grow">{$t('pil.superLicence')}</span><strong class="mono">{c.drivers[p.driverId]?.superLicence ?? 0} / 40</strong></div>
      {#if p.pendingMove}<p class="small note">{$t('phome.pendingMove', { team: c.teams[p.pendingMove.teamId]?.name ?? '' })}</p>{/if}
      {#if p.xp >= 16}<button class="todo" onclick={() => hubSection.set('pprofile')}>⬆ {$t('phome.xp', { n: p.xp })}</button>{/if}
    </section>
    {#if last && last.rows.length}
      <section class="card col">
        <span class="card-title">{$t('phome.lastRace', { gp: last.name })}</span>
        {#each last.rows as r}
          <div class="row small"><span class="mono dim">{r!.status === 'ok' ? `P${r!.pos}` : r!.status.toUpperCase()}</span><span class="grow">{driverName(c, r!.driverId)}</span><span class="mono">{r!.points} pts</span></div>
        {/each}
      </section>
    {/if}
    {#if p.moments.length}
      <section class="card col">
        <span class="card-title">{$t('phome.lastChoices')}</span>
        {#each p.moments.slice(0, 4) as m}
          <div class="small moment"><span class="dim">{$t(`mo.k.${m.kind}`)}</span> · {$t(m.outcome, m.params ?? {})}</div>
        {/each}
      </section>
    {/if}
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
  p { margin: 0; }
  h2 { margin: 0; }
  .map { background: #0e141b; border-radius: 10px; padding: 10px; }
  .sessions { display: flex; flex-wrap: wrap; gap: 6px; }
  .sess { font-size: 11.5px; padding: 3px 8px; border-radius: 5px; background: var(--panel2); color: var(--muted); }
  .sess.race { background: rgba(245, 165, 36, 0.15); color: var(--accent); font-weight: 700; }
  .facts { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .facts > div { display: flex; flex-direction: column; gap: 2px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
  .dfbar { display: flex; align-items: center; gap: 8px; }
  .dfbar .track { flex: 1; height: 8px; border-radius: 4px; background: linear-gradient(90deg, #3E8EF7, #F5A524, #E5484D); position: relative; }
  .knob { position: absolute; top: -4px; width: 16px; height: 16px; border-radius: 50%; background: #fff; border: 3px solid #0e1116; transform: translateX(-8px); }
  .acts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
  .act { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel2); }
  .act.on { border: 2px solid var(--accent); background: rgba(245, 165, 36, 0.08); }
  .act:disabled { opacity: 0.45; }
  .ico { font-size: 18px; }
  .obj { border-left: 4px solid var(--tc); }
  .objrow { display: flex; align-items: center; gap: 8px; background: var(--panel2); border-radius: 8px; padding: 7px 10px; font-size: 13px; border-left: 3px solid var(--line2); }
  .objrow.ok { border-left-color: var(--green); }
  .objrow .dot { width: 16px; color: var(--muted); font-weight: 800; }
  .objrow.ok .dot { color: var(--green); }
  .big { gap: 22px; }
  .big strong { font-size: 22px; }
  .stats { display: flex; flex-wrap: wrap; gap: 12px; font-size: 13px; color: var(--muted); }
  .stats strong { color: var(--text); }
  .rels { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .rels > div { background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
  .rels strong { font-size: 18px; }
  .todo { text-align: left; font-size: 13px; background: rgba(245, 165, 36, 0.1); border: 1px solid rgba(245, 165, 36, 0.4); border-radius: 8px; padding: 8px 10px; color: var(--text); }
  .note { background: rgba(62, 142, 247, 0.1); border: 1px solid rgba(62, 142, 247, 0.35); border-radius: 8px; padding: 8px 10px; }
  .free { margin-bottom: 16px; border-left: 4px solid var(--accent); }
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 15%, transparent); }
  .moment { background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  @media (max-width: 1200px) { .grid3 { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
  @media (max-width: 760px) { .grid3 { grid-template-columns: minmax(0, 1fr); } }
</style>
