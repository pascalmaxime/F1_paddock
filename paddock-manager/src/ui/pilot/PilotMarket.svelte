<script lang="ts">
  // Carrière du pilote : cote, super licence, contrat (objectifs), offres et négociation, volants (candidatures), agent.
  import { career, touch, saveCareer, showToast } from '../../stores';
  import { t } from '../../i18n';
  import { sfx } from '../../lib/sound';
  import { driverName } from '../../world/career';
  import { teamPrestige } from '../../world/manager';
  import { seriesName, SERIES_COLOR, seriesOfTeam, teamsOf, rosterOf } from '../../world/feeder';
  import { coteTier } from '../../world/market';
  import { seatBonus } from '../../world/pilot';
  import {
    seatNeed, seatReach, licenceOk, teamHasRoom, seatSalaryRange, agentFee, applyForSeat, hireAgent, counterSeatOffer,
    signSeatOffer, refuseSeatOffer, seatCost, moveKindSeat, LICENCE_POINTS
  } from '../../world/pilotMarket';
  import { k, objView } from './fmt';
  import type { SeatOffer, SeriesId, TeamRole } from '../../types';

  const c = $derived($career!);
  const p = $derived(c.pilot!);
  const SERIES: SeriesId[] = ['f1', 'f2', 'f3'];
  let filter: 'all' | SeriesId = $state('all');
  const sname = (x: SeriesId) => seriesName(x, c.year);
  const sl = $derived(c.drivers[p.driverId]?.superLicence ?? 0);
  const offers = $derived(p.offers.filter((o) => o.state === 'open'));
  const pastOffers = $derived(p.offers.filter((o) => o.state !== 'open' && o.year === c.year).slice(0, 8));
  const apps = $derived(p.applications.slice(0, 8));
  const running = $derived(p.agent.find((h) => h.status === 'running'));
  const seats = $derived(
    SERIES.flatMap((x) => teamsOf(c, x)).filter((tm) => (filter === 'all' || seriesOfTeam(c, tm.id) === filter) && !(tm.id === p.teamId && !p.free))
      .sort((a, b) => SERIES.indexOf(seriesOfTeam(c, a.id)) - SERIES.indexOf(seriesOfTeam(c, b.id)) || teamPrestige(c, b.id) - teamPrestige(c, a.id))
  );
  const REACH_COLOR: Record<string, string> = { easy: 'var(--green)', ok: 'var(--accent)', hard: '#ff9b6a', out: 'var(--red)' };
  const stars = (teamId: string) => '★'.repeat(Math.max(1, Math.round(teamPrestige(c, teamId) / 20)));
  const objs = $derived(p.contract && !p.free ? p.contract.objectives.map((o) => objView(c, o)) : []);

  // ---- négociation
  let nego: { id: string; salary: number; years: number; role: TeamRole; win: number; podium: number } | null = $state(null);
  function openNego(o: SeatOffer) {
    nego = { id: o.id, salary: Math.round(o.salary * 1.1 / 5) * 5, years: o.years, role: o.role, win: o.bonus.win, podium: o.bonus.podium };
  }
  function sendCounter(o: SeatOffer) {
    if (!nego) return;
    const r = counterSeatOffer(c, o.id, { salary: nego.salary, years: nego.years, role: nego.role, bonus: { win: nego.win, podium: nego.podium, title: o.bonus.title } });
    showToast($t(`mkt.res.${r}`, { team: c.teams[o.teamId]?.name ?? '' }), r === 'walkaway' ? 'err' : 'ok');
    sfx.decision();
    if (r !== 'counter' && r !== 'final') nego = null;
    else nego = { ...nego, salary: o.salary, role: o.role };
    touch();
    void saveCareer();
  }
  function sign(o: SeatOffer) {
    if (!confirm($t('pmk.confirmSign', { team: c.teams[o.teamId]?.name ?? '', start: $t(o.start === 'now' ? 'pmk.start.now' : 'pmk.start.next') }))) return;
    if (signSeatOffer(c, o.id)) {
      sfx.chequered();
      showToast($t('pmk.signed', { team: c.teams[o.teamId]?.name ?? '' }));
      nego = null;
      touch();
      void saveCareer();
    }
  }
  function refuse(o: SeatOffer) {
    refuseSeatOffer(c, o.id);
    sfx.click();
    touch();
    void saveCareer();
  }

  // ---- candidature
  let applyFor: { teamId: string; salary: number; years: number; role: TeamRole } | null = $state(null);
  function openApply(teamId: string) {
    const [lo, hi] = seatSalaryRange(c, teamId);
    applyFor = { teamId, salary: Math.round((lo + hi) / 2 / 5) * 5, years: seriesOfTeam(c, teamId) === 'f1' ? 2 : 1, role: 'equal' };
  }
  function sendApply() {
    if (!applyFor) return;
    const r = applyForSeat(c, applyFor.teamId, { salary: applyFor.salary, years: applyFor.years, role: applyFor.role });
    if (typeof r === 'string') { showToast($t(r), 'err'); return; }
    showToast($t('pmk.applied', { team: c.teams[applyFor.teamId]?.name ?? '', n: r.answerRound + 1 }));
    sfx.decision();
    applyFor = null;
    touch();
    void saveCareer();
  }

  // ---- agent
  let target: string = $state('best:f2');
  const targetSeries = $derived(target.startsWith('best:') ? (target.slice(5) as SeriesId) : seriesOfTeam(c, target));
  function hire() {
    const r = hireAgent(c, target.startsWith('best:') ? { series: target.slice(5) as SeriesId } : { teamId: target });
    if (typeof r === 'string') { showToast($t(r), 'err'); return; }
    showToast($t('pmk.agentHired', { n: r.answerRound + 1 }));
    sfx.decision();
    touch();
    void saveCareer();
  }
  function logParams(pr: Record<string, string | number> | undefined): Record<string, string | number> {
    const out: Record<string, string | number> = { ...(pr ?? {}) };
    for (const key of ['salary', 'signing']) if (typeof out[key] === 'number') out[key] = k(Number(out[key]));
    return out;
  }
</script>

<div class="mkt">
  <div class="top">
    <section class="card col">
      <span class="card-title">{$t('pmk.me')}</span>
      <div class="row wrap big">
        <div class="col tight"><span class="dim small">{$t('pil.cote')}</span><strong class="mono">{Math.round(p.cote)}</strong><span class="small" style="color: var(--accent)">{$t(`mkt.tier.${coteTier(p.cote)}`)}</span></div>
        <div class="col tight"><span class="dim small">{$t('pil.wallet')}</span><strong class="mono">{k(p.wallet)}</strong></div>
        <div class="col tight"><span class="dim small">{$t('pil.superLicence')}</span><strong class="mono" style="color: {sl >= LICENCE_POINTS ? 'var(--green)' : 'var(--text)'}">{sl} / {LICENCE_POINTS}</strong></div>
      </div>
      <div class="cotebar"><div style="width: {p.cote}%"></div>
        {#each SERIES as x}<span class="mark" style="left: {x === 'f1' ? 54 : x === 'f2' ? 33 : 20}%; --sc: {SERIES_COLOR[x]}">{sname(x)}</span>{/each}
      </div>
      <p class="dim small">{$t('pmk.coteHelp')}</p>
      {#if p.free}
        <p class="note bad">{$t('pmk.free')}</p>
      {:else if p.contract}
        <div class="contract">
          <span class="card-title">{$t('pil.contract')}</span>
          <span><strong>{c.teams[p.contract.teamId]?.name}</strong> · {$t('pil.until', { y: p.contract.until })} · {$t(`pil.role.${p.contract.role}`)}</span>
          <span class="small muted">{$t('pmk.salaryLine', { v: k(p.contract.salary) })} · {$t('pmk.bonusLine', { win: k(p.contract.bonus.win), podium: k(p.contract.bonus.podium), title: k(p.contract.bonus.title) })}</span>
          {#each objs as o, i}
            <span class="small" style="color: {o.ok ? 'var(--green)' : 'var(--muted)'}">{o.ok ? '✓' : '•'} {$t(o.key, o.params)} <span class="dim">({k(p.contract.objectives[i].bonus)})</span></span>
          {/each}
          {#if p.contract.until <= c.year}<span class="small" style="color: var(--accent)">{$t('pmk.expiring')}</span>{/if}
        </div>
      {/if}
      {#if p.pendingMove}<p class="note">{$t('pmk.pending', { team: c.teams[p.pendingMove.teamId]?.name ?? '' })}</p>{/if}
    </section>

    <section class="card col">
      <span class="card-title">{$t('pmk.agent')}</span>
      <p class="muted small">{$t('pmk.agentHelp')}</p>
      {#if running}
        <p class="note">{$t('pmk.agentRunning', { target: running.teamId ? c.teams[running.teamId]?.name ?? '' : $t('pmk.agentBest', { s: sname(running.series ?? 'f1') }), n: running.answerRound + 1 })}</p>
      {:else}
        <label class="col tight small">{$t('pmk.agentTarget')}
          <select bind:value={target}>
            {#each SERIES as x}<option value={`best:${x}`}>{$t('pmk.agentBest', { s: sname(x) })}</option>{/each}
            {#each SERIES as x}
              <optgroup label={sname(x)}>
                {#each teamsOf(c, x).filter((tm) => tm.id !== p.teamId) as tm}<option value={tm.id}>{tm.name}</option>{/each}
              </optgroup>
            {/each}
          </select>
        </label>
        <button class="btn btn-primary" disabled={Boolean(p.pendingMove) || p.wallet < agentFee(targetSeries)} onclick={hire}>{$t('pmk.agentHire', { v: k(agentFee(targetSeries)) })}</button>
      {/if}
      {#each p.agent.filter((h) => h.status === 'done').slice(0, 3) as h}
        <div class="report small"><span class="dim mono">{h.year} · {$t('mails.round', { n: h.round + 1 })}</span> {$t(h.result ?? 'pmk.agent.nothing', h.params ?? {})}</div>
      {/each}
    </section>
  </div>

  <section class="card col">
    <span class="card-title">{$t('pil.offers')} ({offers.length})</span>
    {#each offers as o (o.id)}
      {@const tm = c.teams[o.teamId]}
      {@const os = seriesOfTeam(c, o.teamId)}
      <div class="offer" style="--tc: {tm?.color}">
        <div class="row wrap">
          <span class="stag" style="--sc: {SERIES_COLOR[os]}">{sname(os)}</span>
          <strong class="grow">{tm?.name}</strong>
          <span class="tag">{$t(`pmk.src.${o.source}`)}</span>
          <span class="tag" style="color: {o.start === 'now' ? 'var(--accent)' : 'var(--muted)'}">{$t(o.start === 'now' ? 'pmk.start.now' : 'pmk.start.next')}</span>
          {#if o.source !== 'renewal'}<span class="tag">{$t(`mkt.move.${moveKindSeat(c, o.teamId)}`)}</span>{/if}
        </div>
        <span class="small dim">{$t('pmk.mates', { list: rosterOf(c, o.teamId).filter((id) => id !== p.driverId).map((id) => driverName(c, id)).join(', ') || '—' })}</span>
        <div class="terms">
          <div><span class="dim small">{$t('pmk.salary')}</span><strong class="mono">{k(o.salary)}</strong></div>
          <div><span class="dim small">{$t('mkt.years')}</span><strong class="mono">{o.years}</strong></div>
          <div><span class="dim small">{$t('pteam.role')}</span><strong>{$t(`pil.role.${o.role}`)}</strong></div>
          <div><span class="dim small">{$t('pmk.winBonus')}</span><strong class="mono">{k(o.bonus.win)}</strong></div>
          <div><span class="dim small">{$t('pmk.podiumBonus')}</span><strong class="mono">{k(o.bonus.podium)}</strong></div>
          <div><span class="dim small">{$t('mkt.signing')}</span><strong class="mono" style="color: {o.signing ? 'var(--green)' : 'inherit'}">{o.signing ? k(o.signing) : '—'}</strong></div>
          {#if o.hint}<div><span class="dim small">{$t('pmk.hint')}</span><strong class="mono" style="color: var(--cyan)">≈ {k(o.hint)}</strong></div>{/if}
        </div>
        <div class="objs small">
          <span class="dim">{$t('pmk.objectives')}</span>
          {#each o.objectives as ob}<span class="chip">{$t(`obj.${ob.kind}`, { n: ob.target })}</span>{/each}
        </div>
        {#if o.log.length > 1}
          <ul class="log small">{#each o.log as l}<li class={l.who}>{$t(l.key, logParams(l.params))}</li>{/each}</ul>
        {/if}
        <span class="dim small">{$t('mkt.expires', { n: Math.min(o.expires, c.calendar.length) + 1 })}{o.patience <= 0 ? ` · ${$t('mkt.noPatience')}` : ''}</span>
        {#if nego?.id === o.id}
          <div class="form">
            <label class="col tight small">{$t('pmk.askSalary', { v: k(nego.salary) })}<input type="range" min={Math.round(o.salary * 0.8)} max={Math.round(o.salary * 1.8)} step="5" bind:value={nego.salary} /></label>
            <label class="col tight small">{$t('pmk.askWin', { v: k(nego.win) })}<input type="range" min="0" max={Math.max(10, Math.round(seatBonus(c, o.teamId).win * 4))} step="1" bind:value={nego.win} /></label>
            <label class="col tight small">{$t('pmk.askPodium', { v: k(nego.podium) })}<input type="range" min="0" max={Math.max(5, Math.round(seatBonus(c, o.teamId).podium * 4))} step="1" bind:value={nego.podium} /></label>
            <div class="row wrap">
              <label class="col tight small">{$t('mkt.years')}<select bind:value={nego.years}>{#each [1, 2, 3] as y}<option value={y}>{y}</option>{/each}</select></label>
              {#if os === 'f1'}<label class="col tight small">{$t('pteam.role')}<select bind:value={nego.role}>{#each ['n1', 'equal', 'n2'] as r}<option value={r}>{$t(`pil.role.${r}`)}</option>{/each}</select></label>{/if}
            </div>
            <span class="small dim">{$t('pmk.costLine', { v: k(seatCost(c, o.teamId, nego.salary, { win: nego.win, podium: nego.podium, title: o.bonus.title }, nego.role)) })}</span>
            <div class="row wrap">
              {#if o.patience > 0}<button class="btn btn-primary btn-sm" onclick={() => sendCounter(o)}>{$t('mkt.sendCounter')}</button>{/if}
              <button class="btn btn-sm" disabled={Boolean(p.pendingMove)} onclick={() => sign(o)}>{$t('mkt.signAt', { v: k(o.salary) })}</button>
              <button class="btn btn-sm" onclick={() => (nego = null)}>{$t('common.cancel')}</button>
            </div>
          </div>
        {:else}
          <div class="row wrap">
            <button class="btn btn-primary btn-sm" disabled={Boolean(p.pendingMove)} onclick={() => sign(o)}>{$t('mkt.sign')}</button>
            {#if o.patience > 0}<button class="btn btn-sm" onclick={() => openNego(o)}>{$t('mkt.negotiate')}</button>{/if}
            <button class="btn btn-sm btn-danger" onclick={() => refuse(o)}>{$t('mkt.refuse')}</button>
          </div>
        {/if}
      </div>
    {:else}
      <p class="dim small">{$t('pmk.noOffer')}</p>
    {/each}
    {#if pastOffers.length}
      <details class="small"><summary class="dim">{$t('mkt.pastOffers', { n: pastOffers.length })}</summary>
        {#each pastOffers as o}<div class="row small past"><span class="grow">{c.teams[o.teamId]?.name}</span><span class="tag">{$t(`mkt.st.${o.state}`)}</span></div>{/each}
      </details>
    {/if}
  </section>

  <section class="card col">
    <div class="row wrap"><span class="card-title grow">{$t('pmk.seats')}</span>
      <div class="pills">
        <button class="pill" class:on={filter === 'all'} onclick={() => (filter = 'all')}>{$t('mkt.all')}</button>
        {#each SERIES as x}<button class="pill" class:on={filter === x} onclick={() => (filter = x)}>{sname(x)}</button>{/each}
      </div>
    </div>
    <p class="dim small">{$t('pmk.seatsHelp')}</p>
    {#if applyFor}
      {@const tm = c.teams[applyFor.teamId]}
      {@const range = seatSalaryRange(c, applyFor.teamId)}
      <div class="form apply" style="--tc: {tm?.color}">
        <strong>{$t('pmk.applyTo', { team: tm?.name ?? '' })}</strong>
        <span class="small dim">{$t('mkt.range', { lo: k(range[0]), hi: k(range[1]) })}</span>
        <label class="col tight small">{$t('pmk.askSalary', { v: k(applyFor.salary) })}<input type="range" min={Math.round(range[0] * 0.6)} max={Math.round(range[1] * 1.5)} step="5" bind:value={applyFor.salary} /></label>
        <div class="row wrap">
          <label class="col tight small">{$t('mkt.years')}<select bind:value={applyFor.years}>{#each [1, 2, 3] as y}<option value={y}>{y}</option>{/each}</select></label>
          {#if seriesOfTeam(c, applyFor.teamId) === 'f1'}<label class="col tight small">{$t('pteam.role')}<select bind:value={applyFor.role}>{#each ['n1', 'equal', 'n2'] as r}<option value={r}>{$t(`pil.role.${r}`)}</option>{/each}</select></label>{/if}
        </div>
        <div class="row"><button class="btn btn-primary btn-sm" onclick={sendApply}>{$t('pmk.sendApply')}</button><button class="btn btn-sm" onclick={() => (applyFor = null)}>{$t('common.cancel')}</button></div>
      </div>
    {/if}
    <div class="scroll">
      <table class="tbl">
        <thead><tr><th>{$t('mkt.series')}</th><th>{$t('standings.team')}</th><th>{$t('mkt.prestige')}</th><th>{$t('pmk.drivers')}</th><th>{$t('mkt.reach')}</th><th>{$t('pmk.seat')}</th><th>{$t('pmk.salary')}</th><th></th></tr></thead>
        <tbody>
          {#each seats as tm (tm.id)}
            {@const reach = seatReach(c, tm.id)}
            {@const ts = seriesOfTeam(c, tm.id)}
            {@const room = teamHasRoom(c, tm.id)}
            {@const lic = licenceOk(c, tm.id)}
            {@const pending = p.applications.some((a) => a.teamId === tm.id && a.status === 'pending')}
            {@const range = seatSalaryRange(c, tm.id)}
            <tr>
              <td><span class="stag" style="--sc: {SERIES_COLOR[ts]}">{sname(ts)}</span></td>
              <td><span class="row"><span class="teamdot" style="background: {tm.color}"></span>{tm.name}</span></td>
              <td class="mono" title={String(teamPrestige(c, tm.id))}>{stars(tm.id)}</td>
              <td class="small muted">{rosterOf(c, tm.id).map((id) => driverName(c, id)).join(', ')}</td>
              <td class="small"><span style="color: {REACH_COLOR[reach]}">{$t(`mkt.reach.${reach}`)}</span> <span class="dim mono">({seatNeed(c, tm.id)})</span></td>
              <td class="small">{#if !lic}<span style="color: var(--red)">{$t('pmk.noLicence')}</span>{:else if !room}<span class="dim">{$t('pmk.full')}</span>{:else}<span style="color: var(--green)">{$t('pmk.room')}</span>{/if}</td>
              <td class="mono small">{k(range[0])}–{k(range[1])}</td>
              <td class="acts">
                {#if pending}<span class="tag">{$t('mkt.pendingApp')}</span>
                {:else}<button class="btn btn-sm" disabled={Boolean(p.pendingMove)} onclick={() => openApply(tm.id)}>{$t('pmk.apply')}</button>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <section class="card col">
    <span class="card-title">{$t('mkt.apps')}</span>
    {#each apps as a}
      <div class="row small app"><span class="grow">{c.teams[a.teamId]?.name}</span>
        <span class="tag" style="color: {a.status === 'offer' ? 'var(--green)' : a.status === 'rejected' ? 'var(--red)' : 'var(--accent)'}">{$t(`mkt.app.${a.status}`)}</span>
        {#if a.status === 'pending'}<span class="dim">{$t('mkt.answerAt', { n: a.answerRound + 1 })}</span>{/if}
        {#if a.reason}<span class="dim">{$t(a.reason)}</span>{/if}
      </div>
    {:else}<p class="dim small">{$t('mkt.noApp')}</p>{/each}
  </section>
</div>

<style>
  .mkt { display: flex; flex-direction: column; gap: 16px; }
  .top { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .tight { gap: 3px; }
  .small { font-size: 12.5px; }
  p { margin: 0; }
  .big { gap: 26px; }
  .big strong { font-size: 24px; }
  .cotebar { position: relative; height: 10px; border-radius: 5px; background: var(--panel2); margin: 14px 0 6px; }
  .cotebar > div { height: 100%; border-radius: 5px; background: linear-gradient(90deg, #A78BFA, #3E8EF7, #E10600); }
  .mark { position: absolute; top: -16px; transform: translateX(-50%); font-size: 9.5px; font-weight: 800; color: var(--sc); }
  .note { background: rgba(62, 142, 247, 0.1); border: 1px solid rgba(62, 142, 247, 0.35); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
  .note.bad { background: rgba(229, 72, 77, 0.1); border-color: rgba(229, 72, 77, 0.4); }
  .contract { display: flex; flex-direction: column; gap: 3px; background: var(--panel2); border-radius: 8px; padding: 10px 12px; }
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.04em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 15%, transparent); flex-shrink: 0; }
  select { min-height: 36px; border-radius: 8px; background: var(--panel2); color: var(--text); border: 1px solid var(--line2); padding: 0 8px; }
  .report { background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  .offer { border: 1px solid var(--line); border-left: 4px solid var(--tc); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .terms { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 6px; }
  .terms > div { background: var(--panel2); border-radius: 8px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; }
  .objs { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .chip { font-size: 11.5px; padding: 2px 8px; border-radius: 10px; background: var(--panel2); border: 1px solid var(--line2); }
  .log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .log li { padding: 4px 8px; border-radius: 6px; background: var(--panel2); }
  .log li.me { border-left: 3px solid var(--accent); }
  .log li.team { border-left: 3px solid var(--tc); }
  .form { display: flex; flex-direction: column; gap: 8px; background: var(--panel2); border-radius: 10px; padding: 10px 12px; }
  .apply { border-left: 4px solid var(--tc); }
  .acts { text-align: right; white-space: nowrap; }
  .app { background: var(--panel2); border-radius: 6px; padding: 6px 8px; gap: 8px; }
  .past { padding: 4px 0; }
  @media (max-width: 1000px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
