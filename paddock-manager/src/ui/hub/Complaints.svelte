<script lang="ts">
  import { career, touch, saveCareer, showToast } from '../../stores';
  import { t } from '../../i18n';
  import { resolveComplaint, hearAppeal, playerArgumentOptions, decideDeferred } from '../../world/complaints';
  import { ladder } from '../../world/rules';
  import { driverName } from '../../world/career';
  import type { Complaint, Incident, Penalty } from '../../types';
  import { sfx } from '../../lib/sound';

  const c = $derived($career!);
  const open = $derived(c.complaints.filter((x) => x.status === 'open'));
  const appeals = $derived(c.appeals.filter((a) => a.status === 'scheduled'));
  const done = $derived(c.complaints.filter((x) => x.status !== 'open'));
  let reviseFor: string | null = $state(null);
  let rResp: 'a' | 'b' | 'none' = $state('a');
  let rPen: Penalty = $state('warning');
  let chosenArgs: Record<string, string[]> = $state({});
  let defResp: Record<string, 'a' | 'b' | 'none'> = $state({});
  let defPen: Record<string, Penalty> = $state({});

  const decisionText = (inc: Incident) =>
    inc.decision ? `${inc.decision.responsible === 'none' ? $t('inc.nobody') : driverName(c, inc.decision.responsible === 'a' ? inc.a : inc.b!)} · ${$t(`pen.${inc.decision.penalty}`)}` : '—';

  function startRevise(cpl: Complaint) {
    reviseFor = cpl.id;
    rResp = cpl.incident.decision?.responsible ?? 'a';
    rPen = cpl.incident.decision?.penalty ?? 'warning';
  }
  function act(cpl: Complaint, action: 'maintain' | 'revise' | 'reject') {
    resolveComplaint(c, cpl.id, action, action === 'revise' ? { responsible: rResp, penalty: rResp === 'none' ? 'none' : rPen } : undefined);
    reviseFor = null;
    sfx.decision();
    touch();
    void saveCareer();
  }
  function toggleArg(apId: string, key: string) {
    const cur = chosenArgs[apId] ?? [];
    chosenArgs[apId] = cur.includes(key) ? cur.filter((k) => k !== key) : cur.length >= 2 ? [cur[1], key] : [...cur, key];
  }
  function hear(apId: string) {
    const v = hearAppeal(c, apId, chosenArgs[apId] ?? []);
    showToast(v === 'won' ? $t('appeal.wonToast') : $t('appeal.lostToast'), v === 'won' ? 'ok' : 'err');
    v === 'won' ? sfx.chequered() : sfx.red();
    touch();
    void saveCareer();
  }
  function decide(inc: Incident) {
    const resp = defResp[inc.id] ?? inc.decision?.responsible ?? 'a';
    const pen = resp === 'none' ? 'none' : defPen[inc.id] ?? 'warning';
    decideDeferred(c, inc.id, resp, pen);
    sfx.decision();
    touch();
    void saveCareer();
  }
</script>

<div class="col gap">
  {#if !open.length && !appeals.length && !c.deferred.length}
    <section class="card"><p class="muted">{$t('cpl.none')}</p></section>
  {/if}

  {#each c.deferred as inc (inc.id)}
    <section class="card col">
      <div class="row wrap"><span class="tag" style="color: var(--accent)">{$t('cpl.summons')}</span><strong>{$t(`inc.type.${inc.type}`)}</strong><span class="dim">{driverName(c, inc.a)}{inc.b ? ` / ${driverName(c, inc.b)}` : ''} · {$t('common.lap')} {inc.lap}</span></div>
      <div class="stmts">
        {#if inc.evidence.driverStatementA}<blockquote><strong>{driverName(c, inc.a)} :</strong> {$t(inc.evidence.driverStatementA, { a: '' })}</blockquote>{/if}
        {#if inc.b && inc.evidence.driverStatementB}<blockquote><strong>{driverName(c, inc.b)} :</strong> {$t(inc.evidence.driverStatementB, { a: '' })}</blockquote>{/if}
      </div>
      <div class="row wrap">
        <span class="dim small">{$t('inc.responsible')}</span>
        <div class="pills">
          <button class="pill" class:on={(defResp[inc.id] ?? 'a') === 'a'} onclick={() => (defResp[inc.id] = 'a')}>{driverName(c, inc.a)}</button>
          {#if inc.b}<button class="pill" class:on={defResp[inc.id] === 'b'} onclick={() => (defResp[inc.id] = 'b')}>{driverName(c, inc.b)}</button>{/if}
          <button class="pill" class:on={defResp[inc.id] === 'none'} onclick={() => (defResp[inc.id] = 'none')}>{$t('inc.racing')}</button>
        </div>
      </div>
      <div class="pills">
        {#each ladder(inc.type, c.rules) as p}
          <button class="pill" class:on={(defPen[inc.id] ?? 'warning') === p} disabled={defResp[inc.id] === 'none'} onclick={() => (defPen[inc.id] = p)}>{$t(`pen.${p}`)}</button>
        {/each}
      </div>
      <button class="btn btn-primary" onclick={() => decide(inc)}>{$t('cpl.decide')}</button>
    </section>
  {/each}

  {#each appeals as ap (ap.id)}
    {@const cpl = c.complaints.find((x) => x.id === ap.complaintId)}
    {#if cpl}
      <section class="card col hearing">
        <div class="row wrap"><span class="tag" style="color: var(--red)">{$t('appeal.title')}</span><strong>{c.teams[ap.teamId]?.name}</strong><span class="dim">{$t(`inc.type.${cpl.incident.type}`)} · {decisionText(cpl.incident)}</span></div>
        <div class="two">
          <div class="col">
            <span class="card-title">{$t('appeal.teamArgs')}</span>
            {#each ap.teamArguments as a}<div class="arg team">« {$t(a)} »</div>{/each}
          </div>
          <div class="col">
            <span class="card-title">{$t('appeal.yourArgs')}</span>
            {#each playerArgumentOptions(cpl.incident) as o}
              <button class="arg pick" class:on={(chosenArgs[ap.id] ?? []).includes(o.key)} onclick={() => toggleArg(ap.id, o.key)} aria-pressed={(chosenArgs[ap.id] ?? []).includes(o.key)}>{$t(o.key)}</button>
            {/each}
            <span class="dim small">{$t('appeal.help')}</span>
          </div>
        </div>
        <button class="btn btn-primary" disabled={!(chosenArgs[ap.id] ?? []).length} onclick={() => hear(ap.id)}>{$t('appeal.plead')}</button>
      </section>
    {/if}
  {/each}

  {#each open as cpl (cpl.id)}
    {@const inc = cpl.incident}
    <section class="card col">
      <div class="row wrap">
        <span class="tag" style="color: var(--red)">{$t(cpl.kind === 'contest' ? 'cpl.contest' : 'cpl.protest')}</span>
        <strong>{c.teams[cpl.teamId]?.name}</strong>
        <span class="dim">{c.calendar[cpl.round]?.name} · {$t('common.lap')} {inc.lap}</span>
      </div>
      <p class="muted m0">{$t(`inc.type.${inc.type}`)} — {driverName(c, inc.a)}{inc.b ? ` / ${driverName(c, inc.b)}` : ''}. {$t('cpl.yourDecision')} <strong class="txt">{decisionText(inc)}</strong></p>
      <div class="ev">
        {#if inc.type === 'collision' || inc.type === 'forcing'}
          <span>{$t('tele.overlap')} <strong class="mono">{inc.evidence.overlap} %</strong></span>
          <span>{$t('tele.space')} <strong class="mono">{inc.evidence.spaceLeft}</strong></span>
          <span>{$t('tele.braking')} <strong class="mono">{inc.evidence.brakingA > 0 ? '+' : ''}{inc.evidence.brakingA} m</strong></span>
        {/if}
        <span class="dim">{$t('cpl.evidenceSeen')} {Object.entries(inc.viewed).filter(([, v]) => v).map(([k]) => $t(`ev.${k}`)).join(', ') || $t('cpl.noEvidence')}</span>
      </div>
      {#if reviseFor === cpl.id}
        <div class="col revise">
          <div class="pills">
            <button class="pill" class:on={rResp === 'a'} onclick={() => (rResp = 'a')}>{driverName(c, inc.a)}</button>
            {#if inc.b}<button class="pill" class:on={rResp === 'b'} onclick={() => (rResp = 'b')}>{driverName(c, inc.b)}</button>{/if}
            <button class="pill" class:on={rResp === 'none'} onclick={() => (rResp = 'none')}>{$t('inc.racing')}</button>
          </div>
          <div class="pills">
            {#each ladder(inc.type, c.rules) as p}<button class="pill" class:on={rPen === p} disabled={rResp === 'none'} onclick={() => (rPen = p)}>{$t(`pen.${p}`)}</button>{/each}
          </div>
          <div class="row"><button class="btn btn-primary" onclick={() => act(cpl, 'revise')}>{$t('cpl.confirmRevise')}</button><button class="btn" onclick={() => (reviseFor = null)}>{$t('common.cancel')}</button></div>
        </div>
      {:else}
        <div class="row wrap">
          <button class="btn btn-primary" onclick={() => act(cpl, 'maintain')}>{$t('cpl.maintain')}</button>
          <button class="btn" onclick={() => startRevise(cpl)}>{$t('cpl.revise')}</button>
          {#if cpl.kind === 'protest'}<button class="btn btn-danger" onclick={() => act(cpl, 'reject')}>{$t('cpl.reject')}</button>{/if}
        </div>
      {/if}
    </section>
  {/each}

  {#if done.length}
    <section class="card col">
      <span class="card-title">{$t('cpl.history')}</span>
      {#each done as cpl}
        <div class="row small"><span class="tag">{$t(`cpl.st.${cpl.status}`)}</span><span>{c.teams[cpl.teamId]?.name ?? '—'}</span><span class="dim">{$t(`inc.type.${cpl.incident.type}`)} · {decisionText(cpl.incident)}</span></div>
      {/each}
      {#each c.appeals.filter((a) => a.status === 'done') as ap}
        <div class="row small"><span class="tag" style="color: {ap.verdict === 'won' ? 'var(--green)' : 'var(--red)'}">{$t(`appeal.${ap.verdict}`)}</span><span>{c.teams[ap.teamId]?.name}</span></div>
      {/each}
    </section>
  {/if}
</div>

<style>
  .gap { gap: 16px; }
  .small { font-size: 12px; }
  .m0 { margin: 0; }
  .txt { color: var(--text); }
  .ev { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; }
  .revise { background: var(--panel2); border-radius: 8px; padding: 12px; }
  .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
  .arg { padding: 10px 12px; border-radius: 8px; font-size: 13px; line-height: 1.4; }
  .arg.team { background: rgba(229, 72, 77, 0.08); border: 1px solid rgba(229, 72, 77, 0.3); }
  .arg.pick { text-align: left; border: 1px solid var(--line2); background: var(--panel2); }
  .arg.pick.on { border: 2px solid var(--accent); }
  .stmts { display: flex; flex-direction: column; gap: 8px; }
  blockquote { margin: 0; padding: 10px 12px; border-left: 3px solid var(--accent); background: var(--panel2); border-radius: 0 8px 8px 0; font-size: 13px; }
  @media (max-width: 700px) { .two { grid-template-columns: minmax(0, 1fr); } }
</style>
