<script lang="ts">
  // Carrière du manager : cote, contrat, offres (négociation), postes à pourvoir (candidatures),
  // chasseur de têtes. On peut monter de catégorie, rester au même niveau ou redescendre pour se relancer.
  import { career, touch, saveCareer, showToast, screen } from '../../stores';
  import { t } from '../../i18n';
  import { sfx } from '../../lib/sound';
  import {
    coteTier, jobReach, salaryRange, headhunterFee, openJobs, applyToTeam, hireHeadhunter, counterOffer, signOffer, refuseOffer,
    expectedCost, moveKind, retireManager
  } from '../../world/market';
  import { coteNeeded, teamPrestige, playerSeries, typicalBonus } from '../../world/manager';
  import { seriesName, SERIES_COLOR, seriesOfTeam, teamsOf } from '../../world/feeder';
  import type { JobOffer, SeriesId } from '../../types';

  const c = $derived($career!);
  const m = $derived(c.manager!);
  const s = $derived(playerSeries(c));
  const SERIES: SeriesId[] = ['f1', 'f2', 'f3'];
  let filter: 'all' | SeriesId = $state('all');
  const k = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2).replace(/\.?0+$/, '')} M$` : `${Math.round(v)} k$`);
  const sname = (x: SeriesId) => seriesName(x, c.year);
  const offers = $derived((m.offers ?? []).filter((o) => o.status === 'open'));
  const pastOffers = $derived((m.offers ?? []).filter((o) => o.status !== 'open' && o.year === c.year).slice(0, 6));
  const apps = $derived((m.applications ?? []).slice(0, 8));
  const hh = $derived(m.headhunter ?? []);
  const hhRunning = $derived(hh.find((h) => h.status === 'running'));
  const openSet = $derived(new Set(openJobs(c).map((j) => j.teamId)));
  const jobOf = (teamId: string) => openJobs(c).find((j) => j.teamId === teamId);
  /** tous les postes, les postes ouverts d'abord, puis par renommée */
  const posts = $derived(
    SERIES.flatMap((x) => teamsOf(c, x)).filter((tm) => (filter === 'all' || seriesOfTeam(c, tm.id) === filter) && !(tm.id === m.teamId && !m.unemployed))
      .sort((a, b) => Number(openSet.has(b.id)) - Number(openSet.has(a.id)) || SERIES.indexOf(seriesOfTeam(c, a.id)) - SERIES.indexOf(seriesOfTeam(c, b.id)) || teamPrestige(c, b.id) - teamPrestige(c, a.id))
  );
  const REACH_COLOR: Record<string, string> = { easy: 'var(--green)', ok: 'var(--accent)', hard: '#ff9b6a', out: 'var(--red)' };
  const stars = (teamId: string) => '★'.repeat(Math.max(1, Math.round(teamPrestige(c, teamId) / 20)));

  // ---- négociation
  let nego: { id: string; salary: number; years: number; win: number; title: number } | null = $state(null);
  function openNego(o: JobOffer) {
    nego = { id: o.id, salary: Math.round(o.salary * 1.1 / 5) * 5, years: o.years, win: o.bonus.win, title: o.bonus.title };
  }
  function sendCounter(o: JobOffer) {
    if (!nego) return;
    const r = counterOffer(c, o.id, { salary: nego.salary, years: nego.years, bonus: { win: nego.win, title: nego.title, target: o.bonus.target } });
    showToast($t(`mkt.res.${r}`, { team: c.teams[o.teamId]?.name ?? '' }), r === 'walkaway' ? 'err' : 'ok');
    sfx.decision();
    if (r !== 'counter' && r !== 'final') nego = null;
    else nego = { ...nego, salary: o.salary };
    touch();
    void saveCareer();
  }
  function sign(o: JobOffer) {
    if (!confirm($t('mkt.confirmSign', { team: c.teams[o.teamId]?.name ?? '', start: $t(o.start === 'now' ? 'job.start.now' : 'job.start.next') }))) return;
    if (signOffer(c, o.id)) {
      sfx.chequered();
      showToast($t('mkt.signed', { team: c.teams[o.teamId]?.name ?? '' }));
      touch();
      void saveCareer();
    }
  }
  function refuse(o: JobOffer) {
    refuseOffer(c, o.id);
    sfx.click();
    touch();
    void saveCareer();
  }

  // ---- candidature
  let applyFor: { teamId: string; salary: number; years: number; title: number } | null = $state(null);
  function openApply(teamId: string) {
    const [lo, hi] = salaryRange(c, teamId);
    applyFor = { teamId, salary: Math.round((lo + hi) / 2 / 5) * 5, years: 2, title: typicalBonus(c, teamId).title };
  }
  function sendApply() {
    if (!applyFor) return;
    const r = applyToTeam(c, applyFor.teamId, { salary: applyFor.salary, years: applyFor.years, title: applyFor.title });
    if (typeof r === 'string') { showToast($t(r), 'err'); return; }
    showToast($t('mkt.applied', { team: c.teams[applyFor.teamId]?.name ?? '', n: r.answerRound + 1 }));
    sfx.decision();
    applyFor = null;
    touch();
    void saveCareer();
  }

  // ---- chasseur de têtes
  let hhTarget: string = $state('best:f2');
  const hhSeries = $derived(hhTarget.startsWith('best:') ? (hhTarget.slice(5) as SeriesId) : seriesOfTeam(c, hhTarget));
  function hire(target?: string) {
    const tg = target ?? hhTarget;
    const r = hireHeadhunter(c, tg.startsWith('best:') ? { series: tg.slice(5) as SeriesId } : { teamId: tg });
    if (typeof r === 'string') { showToast($t(r), 'err'); return; }
    showToast($t('mkt.hhHired', { n: r.answerRound + 1 }));
    sfx.decision();
    touch();
    void saveCareer();
  }
  function retire() {
    if (!confirm($t('mkt.confirmRetire'))) return;
    retireManager(c);
    touch();
    void saveCareer();
    screen.set('fired');
  }
  const MOVE_LABEL: Record<string, string> = { up: 'mkt.move.up', same: 'mkt.move.same', down: 'mkt.move.down' };
  /** montants du journal de négociation affichés en k$ / M$ */
  function logParams(p: Record<string, string | number> | undefined): Record<string, string | number> {
    const out: Record<string, string | number> = { ...(p ?? {}) };
    for (const key of ['salary', 'win', 'title', 'signing']) if (typeof out[key] === 'number') out[key] = k(Number(out[key]));
    return out;
  }
</script>

<div class="mkt">
  <div class="top">
    <section class="card col me">
      <span class="card-title">{$t('mkt.me')}</span>
      <div class="row wrap big">
        <div class="col tight">
          <span class="dim small">{$t('mkt.cote')}</span>
          <strong class="mono">{Math.round(m.cote ?? 0)}</strong>
          <span class="small" style="color: var(--accent)">{$t(`mkt.tier.${coteTier(m.cote ?? 0)}`)}</span>
        </div>
        <div class="col tight"><span class="dim small">{$t('mkt.wallet')}</span><strong class="mono">{k(m.wallet ?? 0)}</strong></div>
        <div class="col tight"><span class="dim small">{$t('mkt.series')}</span><strong style="color: {SERIES_COLOR[s]}">{m.unemployed ? '—' : sname(s)}</strong></div>
      </div>
      <div class="cotebar"><div style="width: {m.cote ?? 0}%"></div>
        {#each SERIES as x}<span class="mark" style="left: {x === 'f1' ? 50 : x === 'f2' ? 30 : 20}%; --sc: {SERIES_COLOR[x]}" title={sname(x)}>{sname(x)}</span>{/each}
      </div>
      <p class="dim small">{$t('mkt.coteHelp')}</p>
      {#if m.unemployed}
        <p class="note bad">{$t('mkt.unemployed')}</p>
      {:else if m.contract}
        <div class="contract">
          <span class="card-title">{$t('mkt.contract')}</span>
          <span><strong>{c.teams[m.contract.teamId]?.name}</strong> · {$t('mkt.until', { y: m.contract.until })}</span>
          <span class="small muted">{$t('mkt.salaryLine', { v: k(m.contract.salary) })} · {$t('mkt.bonusLine', { win: k(m.contract.bonus.win), title: k(m.contract.bonus.title), target: k(m.contract.bonus.target) })}</span>
          {#if m.contract.until <= c.year}<span class="small" style="color: var(--accent)">{$t('mkt.expiring')}</span>{/if}
        </div>
      {/if}
      {#if m.pendingMove}<p class="note">{$t('mkt.pending', { team: c.teams[m.pendingMove.teamId]?.name ?? '', when: $t(m.pendingMove.start === 'now' ? 'job.start.now' : 'job.start.next') })}</p>{/if}
      {#if m.posts?.length}
        <span class="card-title">{$t('mkt.path')}</span>
        <ol class="path">
          {#each m.posts as p}
            <li><span class="stag" style="--sc: {SERIES_COLOR[p.series]}">{sname(p.series)}</span><span class="grow">{p.name}</span><span class="mono dim">{p.from}{p.to && p.to !== p.from ? `–${p.to}` : ''}</span>{#if p.end && p.end !== 'current'}<span class="tag" style="color: {p.end === 'fired' ? 'var(--red)' : 'var(--muted)'}">{$t(`mkt.end.${p.end}`)}</span>{/if}</li>
          {/each}
        </ol>
      {/if}
    </section>

    <section class="card col hh">
      <span class="card-title">{$t('mkt.hh')}</span>
      <p class="muted small">{$t('mkt.hhHelp')}</p>
      {#if hhRunning}
        <p class="note">{$t('mkt.hhRunning', { target: hhRunning.teamId ? c.teams[hhRunning.teamId]?.name ?? '' : $t('mkt.hhBest', { s: sname(hhRunning.series ?? 'f1') }), n: hhRunning.answerRound + 1 })}</p>
      {:else}
        <label class="col tight small">{$t('mkt.hhTarget')}
          <select bind:value={hhTarget}>
            {#each SERIES as x}<option value={`best:${x}`}>{$t('mkt.hhBest', { s: sname(x) })}</option>{/each}
            {#each SERIES as x}
              <optgroup label={sname(x)}>
                {#each teamsOf(c, x).filter((tm) => tm.id !== m.teamId) as tm}<option value={tm.id}>{tm.name}</option>{/each}
              </optgroup>
            {/each}
          </select>
        </label>
        <span class="small dim">{$t('mkt.hhFee', { v: k(headhunterFee(hhSeries)) })}</span>
        <button class="btn btn-primary" disabled={Boolean(m.pendingMove) || (m.wallet ?? 0) < headhunterFee(hhSeries)} onclick={() => hire()}>{$t('mkt.hhHire', { v: k(headhunterFee(hhSeries)) })}</button>
      {/if}
      {#each hh.filter((h) => h.status === 'done').slice(0, 3) as h}
        <div class="report small"><span class="dim mono">{h.year} · {$t('mails.round', { n: h.round + 1 })}</span> {$t(h.result ?? 'job.hh.nothing', h.params ?? {})}</div>
      {/each}
    </section>
  </div>

  <section class="card col">
    <span class="card-title">{$t('mkt.offers')} ({offers.length})</span>
    {#each offers as o (o.id)}
      {@const tm = c.teams[o.teamId]}
      {@const os = seriesOfTeam(c, o.teamId)}
      <div class="offer" style="--tc: {tm?.color}">
        <div class="row wrap">
          <span class="stag" style="--sc: {SERIES_COLOR[os]}">{sname(os)}</span>
          <strong class="grow">{tm?.name}</strong>
          <span class="tag">{$t(`mkt.src.${o.source}`)}</span>
          <span class="tag" style="color: {o.start === 'now' ? 'var(--accent)' : 'var(--muted)'}">{$t(o.start === 'now' ? 'job.start.now' : 'job.start.next')}</span>
          {#if o.source !== 'renewal'}<span class="tag">{$t(MOVE_LABEL[moveKind(c, o.teamId)])}</span>{/if}
        </div>
        <div class="terms">
          <div><span class="dim small">{$t('mkt.salary')}</span><strong class="mono">{k(o.salary)}</strong></div>
          <div><span class="dim small">{$t('mkt.years')}</span><strong class="mono">{o.years}</strong></div>
          <div><span class="dim small">{$t('mkt.winBonus')}</span><strong class="mono">{k(o.bonus.win)}</strong></div>
          <div><span class="dim small">{$t('mkt.titleBonus')}</span><strong class="mono">{k(o.bonus.title)}</strong></div>
          <div><span class="dim small">{$t('mkt.signing')}</span><strong class="mono" style="color: {o.signing ? 'var(--green)' : 'inherit'}">{o.signing ? k(o.signing) : '—'}</strong></div>
          {#if o.hint}<div><span class="dim small">{$t('mkt.hint')}</span><strong class="mono" style="color: var(--cyan)">≈ {k(o.hint)}</strong></div>{/if}
        </div>
        {#if o.log.length > 1}
          <ul class="log small">{#each o.log as l}<li class={l.who}>{$t(l.key, logParams(l.params))}</li>{/each}</ul>
        {/if}
        <span class="dim small">{$t('mkt.expires', { n: Math.min(o.expires, c.calendar.length) + 1 })}{o.patience <= 0 ? ` · ${$t('mkt.noPatience')}` : ''}</span>
        {#if nego?.id === o.id}
          <div class="form">
            <label class="col tight small">{$t('mkt.askSalary', { v: k(nego.salary) })}<input type="range" min={Math.round(o.salary * 0.8)} max={Math.round(o.salary * 1.8)} step="5" bind:value={nego.salary} /></label>
            <label class="col tight small">{$t('mkt.askWin', { v: k(nego.win) })}<input type="range" min="0" max={Math.max(10, Math.round(o.bonus.win * 4))} step="5" bind:value={nego.win} /></label>
            <label class="col tight small">{$t('mkt.askTitle', { v: k(nego.title) })}<input type="range" min="0" max={Math.max(20, Math.round(o.bonus.title * 3))} step="5" bind:value={nego.title} /></label>
            <label class="col tight small">{$t('mkt.years')}<select bind:value={nego.years}>{#each [1, 2, 3] as y}<option value={y}>{y}</option>{/each}</select></label>
            <span class="small dim">{$t('mkt.costLine', { v: k(expectedCost(c, o.teamId, nego.salary, { win: nego.win, title: nego.title, target: o.bonus.target })) })}</span>
            <div class="row wrap">
              {#if o.patience > 0}<button class="btn btn-primary btn-sm" onclick={() => sendCounter(o)}>{$t('mkt.sendCounter')}</button>{/if}
              <button class="btn btn-sm" disabled={Boolean(m.pendingMove)} onclick={() => { nego = null; sign(o); }}>{$t('mkt.signAt', { v: k(o.salary) })}</button>
              <button class="btn btn-sm" onclick={() => (nego = null)}>{$t('common.cancel')}</button>
            </div>
          </div>
        {:else}
          <div class="row wrap">
            <button class="btn btn-primary btn-sm" disabled={Boolean(m.pendingMove)} onclick={() => sign(o)}>{$t('mkt.sign')}</button>
            {#if o.patience > 0}<button class="btn btn-sm" onclick={() => openNego(o)}>{$t('mkt.negotiate')}</button>{/if}
            <button class="btn btn-sm btn-danger" onclick={() => refuse(o)}>{$t('mkt.refuse')}</button>
          </div>
        {/if}
      </div>
    {:else}
      <p class="dim small">{$t('mkt.noOffer')}</p>
    {/each}
    {#if pastOffers.length}
      <details class="small"><summary class="dim">{$t('mkt.pastOffers', { n: pastOffers.length })}</summary>
        {#each pastOffers as o}<div class="row small past"><span class="grow">{c.teams[o.teamId]?.name}</span><span class="tag">{$t(`mkt.st.${o.status}`)}</span></div>{/each}
      </details>
    {/if}
  </section>

  <section class="card col">
    <div class="row wrap"><span class="card-title grow">{$t('mkt.posts')}</span>
      <div class="pills">
        <button class="pill" class:on={filter === 'all'} onclick={() => (filter = 'all')}>{$t('mkt.all')}</button>
        {#each SERIES as x}<button class="pill" class:on={filter === x} onclick={() => (filter = x)}>{sname(x)}</button>{/each}
      </div>
    </div>
    <p class="dim small">{$t('mkt.postsHelp')}</p>
    {#if applyFor}
      {@const tm = c.teams[applyFor.teamId]}
      <div class="form apply" style="--tc: {tm?.color}">
        <strong>{$t('mkt.applyTo', { team: tm?.name ?? '' })}</strong>
        <span class="small dim">{$t('mkt.range', { lo: k(salaryRange(c, applyFor.teamId)[0]), hi: k(salaryRange(c, applyFor.teamId)[1]) })}</span>
        <label class="col tight small">{$t('mkt.askSalary', { v: k(applyFor.salary) })}<input type="range" min={Math.round(salaryRange(c, applyFor.teamId)[0] * 0.6)} max={Math.round(salaryRange(c, applyFor.teamId)[1] * 1.5)} step="5" bind:value={applyFor.salary} /></label>
        <label class="col tight small">{$t('mkt.askTitle', { v: k(applyFor.title) })}<input type="range" min="0" max={Math.round(typicalBonus(c, applyFor.teamId).title * 3)} step="5" bind:value={applyFor.title} /></label>
        <label class="col tight small">{$t('mkt.years')}<select bind:value={applyFor.years}>{#each [1, 2, 3] as y}<option value={y}>{y}</option>{/each}</select></label>
        <div class="row"><button class="btn btn-primary btn-sm" onclick={sendApply}>{$t('mkt.sendApply')}</button><button class="btn btn-sm" onclick={() => (applyFor = null)}>{$t('common.cancel')}</button></div>
      </div>
    {/if}
    <div class="scroll">
      <table class="tbl">
        <thead><tr><th>{$t('mkt.series')}</th><th>{$t('standings.team')}</th><th>{$t('mkt.prestige')}</th><th>{$t('mkt.status')}</th><th>{$t('mkt.reach')}</th><th>{$t('mkt.salary')}</th><th></th></tr></thead>
        <tbody>
          {#each posts as tm (tm.id)}
            {@const job = jobOf(tm.id)}
            {@const reach = jobReach(c, tm.id)}
            {@const ts = seriesOfTeam(c, tm.id)}
            {@const pending = m.applications?.some((a) => a.teamId === tm.id && a.status === 'pending')}
            <tr class:open={Boolean(job)}>
              <td><span class="stag" style="--sc: {SERIES_COLOR[ts]}">{sname(ts)}</span></td>
              <td><span class="row"><span class="teamdot" style="background: {tm.color}"></span>{tm.name}</span></td>
              <td class="mono" title={String(teamPrestige(c, tm.id))}>{stars(tm.id)}</td>
              <td class="small">{#if job}<strong style="color: var(--accent)">{$t(job.start === 'now' ? 'mkt.openNow' : 'mkt.openNext')}</strong>{:else}<span class="dim">{$t('mkt.held', { p: tm.principal })}</span>{/if}</td>
              <td class="small"><span style="color: {REACH_COLOR[reach]}">{$t(`mkt.reach.${reach}`)}</span> <span class="dim mono">({coteNeeded(c, tm.id)})</span></td>
              <td class="mono small">{k(salaryRange(c, tm.id)[0])}–{k(salaryRange(c, tm.id)[1])}</td>
              <td class="acts">
                {#if pending}<span class="tag">{$t('mkt.pendingApp')}</span>
                {:else}<button class="btn btn-sm" disabled={Boolean(m.pendingMove)} onclick={() => openApply(tm.id)}>{job ? $t('mkt.apply') : $t('mkt.applySpont')}</button>{/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>

  <div class="top">
    <section class="card col">
      <span class="card-title">{$t('mkt.apps')}</span>
      {#each apps as a}
        <div class="row small app"><span class="grow">{c.teams[a.teamId]?.name}{a.spontaneous ? ` · ${$t('mkt.spont')}` : ''}</span>
          <span class="tag" style="color: {a.status === 'offer' ? 'var(--green)' : a.status === 'rejected' ? 'var(--red)' : 'var(--accent)'}">{$t(`mkt.app.${a.status}`)}</span>
          {#if a.status === 'pending'}<span class="dim">{$t('mkt.answerAt', { n: a.answerRound + 1 })}</span>{/if}
          {#if a.reason}<span class="dim">{$t(a.reason)}</span>{/if}
        </div>
      {:else}<p class="dim small">{$t('mkt.noApp')}</p>{/each}
    </section>
    <section class="card col">
      <span class="card-title">{$t('mkt.retireTitle')}</span>
      <p class="dim small">{$t('mkt.retireHelp')}</p>
      <button class="btn btn-danger btn-sm" onclick={retire}>{$t('mkt.retire')}</button>
    </section>
  </div>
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
  .path { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .path li { display: flex; align-items: center; gap: 8px; font-size: 13px; background: var(--panel2); border-radius: 6px; padding: 5px 8px; }
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.04em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 15%, transparent); flex-shrink: 0; }
  select { min-height: 36px; border-radius: 8px; background: var(--panel2); color: var(--text); border: 1px solid var(--line2); padding: 0 8px; }
  .report { background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  .offer { border: 1px solid var(--line); border-left: 4px solid var(--tc); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
  .terms { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 6px; }
  .terms > div { background: var(--panel2); border-radius: 8px; padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; }
  .log { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 3px; }
  .log li { padding: 4px 8px; border-radius: 6px; background: var(--panel2); }
  .log li.me { border-left: 3px solid var(--accent); }
  .log li.team { border-left: 3px solid var(--tc); }
  .form { display: flex; flex-direction: column; gap: 8px; background: var(--panel2); border-radius: 10px; padding: 10px 12px; }
  .apply { border-left: 4px solid var(--tc); }
  tr.open td { background: rgba(245, 165, 36, 0.06); }
  .acts { text-align: right; white-space: nowrap; }
  .app { background: var(--panel2); border-radius: 6px; padding: 6px 8px; gap: 8px; }
  .past { padding: 4px 0; }
  @media (max-width: 1000px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
