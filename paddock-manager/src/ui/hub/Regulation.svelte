<script lang="ts">
  import { career, touch, saveCareer, showToast } from '../../stores';
  import { t } from '../../i18n';
  import { defaultRegulation, projectRegulation, ladder } from '../../world/rules';
  import { canProposeRegulation, stanceDetails, submitRegulation, effectiveYearFor } from '../../world/regulation';
  import { initials } from '../../lib/util';
  import type { RegulationProposal, RegulationSettings } from '../../types';
  import { sfx } from '../../lib/sound';

  const c = $derived($career!);
  let kind = $state<RegulationProposal['kind']>('new');
  // point de départ : la réglementation en vigueur
  const currentSettings = (): RegulationSettings => ({ ...($career!.rules.custom ?? defaultRegulation($career!.year)) });
  let s: RegulationSettings = $state(currentSettings());
  let negotiated = $state(false);
  const proj = $derived(projectRegulation(s));
  const cur = $derived(projectRegulation(c.rules.custom ?? defaultRegulation(c.year)));
  const details = $derived(stanceDetails(c, kind, s));
  const stances = $derived(Object.fromEntries(Object.entries(details).map(([id, d]) => [id, d.stance])) as Record<string, 'pour' | 'contre' | 'indecis'>);
  const counts = $derived(Object.values(stances).reduce((acc, v) => ({ ...acc, [v]: (acc[v] ?? 0) + 1 }), {} as Record<string, number>));
  const total = $derived(Object.keys(stances).length);
  const required = $derived(Math.ceil((total * 8) / 11));
  const can = $derived(canProposeRegulation(c));
  const locked = $derived(kind === 'none');
  const improve = $derived(kind === 'improve');

  type Opt<T> = { v: T; k: string };
  const groups: { key: string; field: keyof RegulationSettings; opts: Opt<unknown>[]; improveOk?: boolean }[] = [
    { key: 'reg.engine', field: 'engine', opts: ['V6', 'V8', 'V10', 'V12'].map((v) => ({ v, k: v })) },
    { key: 'reg.intake', field: 'intake', opts: [{ v: 'atmo', k: 'reg.atmo' }, { v: 'turbo', k: 'reg.turbo' }, { v: 'biturbo', k: 'reg.biturbo' }] },
    { key: 'reg.fuel', field: 'fuel', opts: [{ v: 'essence', k: 'reg.essence' }, { v: 'durable', k: 'reg.durable' }, { v: 'bio', k: 'reg.bio' }], improveOk: true },
    { key: 'reg.ers', field: 'ers', opts: [{ v: 'mguk', k: 'MGU-K' }, { v: 'mguk_mguh', k: 'MGU-K + MGU-H' }, { v: 'none', k: 'reg.none' }] },
    { key: 'reg.aero', field: 'aero', opts: [{ v: 'effet_sol', k: 'reg.groundEffect' }, { v: 'ailerons', k: 'reg.wings' }, { v: 'mixte', k: 'reg.mixed' }] },
    { key: 'reg.activeAero', field: 'activeAero', opts: [{ v: 'none', k: 'reg.none' }, { v: 'drs', k: 'DRS' }, { v: 'active', k: 'reg.activeFull' }], improveOk: true },
    { key: 'reg.rims', field: 'rims', opts: [{ v: 13, k: 'reg.rims13' }, { v: 18, k: 'reg.rims18' }] },
    { key: 'reg.blankets', field: 'blankets', opts: [{ v: true, k: 'common.yes' }, { v: false, k: 'common.no' }], improveOk: true },
    { key: 'reg.refuel', field: 'refuelling', opts: [{ v: false, k: 'reg.forbidden' }, { v: true, k: 'reg.allowed' }], improveOk: true },
    { key: 'reg.sprints', field: 'sprints', opts: [0, 6, 8, 12].map((v) => ({ v, k: String(v) })), improveOk: true },
    { key: 'reg.budget', field: 'budgetCap', opts: [{ v: -5, k: '−5 %' }, { v: 0, k: 'reg.unchanged' }, { v: 5, k: '+5 %' }], improveOk: true },
    { key: 'reg.points', field: 'pointsTop', opts: [{ v: 10, k: 'Top 10' }, { v: 12, k: 'Top 12' }], improveOk: true },
    { key: 'reg.limits', field: 'trackLimitsStrict', opts: [{ v: false, k: 'reg.limitsNormal' }, { v: true, k: 'reg.limitsStrict' }], improveOk: true }
  ];
  const set = (field: keyof RegulationSettings, v: unknown) => {
    (s as unknown as Record<string, unknown>)[field] = v;
  };
  const disabled = (g: (typeof groups)[number]) => locked || (improve && !g.improveOk);

  function submit() {
    const p = submitRegulation(c, kind, $state.snapshot(s) as RegulationSettings, negotiated);
    sfx.decision();
    showToast(p.adopted ? $t('reg.adoptedToast') : $t('reg.rejectedToast'), p.adopted ? 'ok' : 'err');
    touch();
    void saveCareer();
  }
  const stanceColor = { pour: 'var(--green)', contre: 'var(--red)', indecis: 'var(--accent)' };
  const eraRules = $derived([
    ['reg.era.timePenalties', c.rules.timePenalties], ['reg.era.vsc', c.rules.vsc], ['reg.era.licence', c.rules.licencePoints],
    ['reg.era.sprint', c.rules.sprint], ['reg.era.refuel', c.rules.refuelling], ['reg.era.drs', c.rules.drs], ['reg.era.fl', c.rules.fastestLapPoint]
  ] as [string, boolean][]);
</script>

<div class="col gap">
  <section class="card col">
    <span class="card-title">{$t('reg.current', { year: c.year })}</span>
    <div class="era">
      {#each eraRules as [k, on]}<div class="row"><span class="dot" style="background: {on ? 'var(--green)' : 'var(--line2)'}"></span><span class:dim={!on}>{$t(k)}</span></div>{/each}
      <div class="row"><span class="dim">{$t('reg.era.points')}</span><span class="mono">{c.rules.points.join('-')}</span></div>
    </div>
    <span class="dim small">{$t('reg.sanctionsAvail')} {ladder('collision', c.rules).map((p) => $t(`pen.${p}`)).join(' · ')}</span>
    {#if c.rules.custom}<span class="tag" style="color: var(--purple)">{$t('reg.customActive', { engine: c.rules.custom.engine })}</span>{/if}
  </section>

  {#if c.regulation.pending}
    <section class="card col">
      <h2>{$t('reg.pendingTitle', { year: c.regulation.pending.effectiveYear })}</h2>
      <p class="muted">{$t(`reg.kind.${c.regulation.pending.kind}`)} · {c.regulation.pending.settings.engine} · {$t('reg.pendingBody')}</p>
    </section>
  {:else if !can}
    <section class="card"><p class="muted">{$t('reg.notYet', { year: c.lastRealSeason + 1 })}</p></section>
  {:else}
    <section class="col gap">
      <div class="row wrap"><h2 class="grow">{$t('reg.proposalTitle', { year: effectiveYearFor(c, kind) })}</h2><span class="muted small">{$t('reg.voteRule')}</span></div>
      <div class="modes" role="radiogroup" aria-label={$t('reg.type')}>
        {#each ['new', 'improve', 'none'] as k}
          <button role="radio" aria-checked={kind === k} class="mode" class:on={kind === k} onclick={() => (kind = k as RegulationProposal['kind'])}>
            <span class="row"><span class="radio" class:on={kind === k}></span><strong>{$t(`reg.kind.${k}`)}</strong><span class="tag right" style="color: {k === 'new' ? 'var(--red)' : k === 'improve' ? 'var(--accent)' : 'var(--green)'}">{$t(`reg.cost.${k}`)}</span></span>
            <span class="muted small">{$t(`reg.kindDesc.${k}`)}</span>
          </button>
        {/each}
      </div>
      <div class="cols">
        <div class="card col">
          <span class="card-title accent">{$t('reg.settings')}</span>
          {#each groups as g}
            <div class="col tight" class:faded={disabled(g)}>
              <span class="small strong">{$t(g.key)}</span>
              <div class="pills">
                {#each g.opts as o}
                  <button class="pill" class:on={s[g.field] === o.v} disabled={disabled(g)} onclick={() => set(g.field, o.v)}>{$t(o.k)}</button>
                {/each}
              </div>
            </div>
          {/each}
          <label class:faded={locked || improve}>{$t('reg.electric')} — {s.electricShare} %<input type="range" min="0" max="60" step="5" bind:value={s.electricShare} disabled={locked || improve} /></label>
          <label class:faded={locked}>{$t('reg.downforce')} — {s.downforce}<input type="range" min="0" max="100" step="5" bind:value={s.downforce} disabled={locked} /></label>
          <label class:faded={locked}>{$t('reg.weight')} — {s.minWeight} kg<input type="range" min="700" max="820" step="5" bind:value={s.minWeight} disabled={locked} /></label>
        </div>
        <div class="col gap">
          <div class="card col">
            <span class="card-title">{$t('reg.projection')}</span>
            <div class="proj">
              {#each [
                ['reg.p.power', proj.power, cur.power, ' ch', 1],
                ['reg.p.rpm', proj.rpm, cur.rpm, '', 0],
                ['reg.p.top', proj.topSpeed, cur.topSpeed, ' km/h', 1],
                ['reg.p.lap', proj.lapDelta, cur.lapDelta, ' s', -1],
                ['reg.p.overtaking', proj.overtaking, cur.overtaking, ' %', 1],
                ['reg.p.reliability', proj.reliability, cur.reliability, ' %', 1],
                ['reg.p.cost', proj.cost, cur.cost, ' M$', -1]
              ] as [string, number, number, string, number][] as [k, v, before, unit, good]}
                {@const dlt = Math.round((v - before) * 10) / 10}
                <div>
                  <span class="dim">{$t(k)}</span>
                  <strong class="mono">{k === 'reg.p.lap' && v > 0 ? '+' : ''}{v}{unit}</strong>
                  <span class="mono small" style="color: {dlt === 0 || good === 0 ? 'var(--dim)' : dlt * good > 0 ? 'var(--green)' : 'var(--red)'}">{dlt === 0 ? $t('reg.same') : `${dlt > 0 ? '▲' : '▼'} ${Math.abs(dlt)}${unit}`}</span>
                </div>
              {/each}
              <div><span class="dim">{$t('reg.p.sound')}</span><strong>{'●'.repeat(proj.sound)}{'○'.repeat(5 - proj.sound)}</strong><span class="dim small">{$t('reg.today')} {'●'.repeat(cur.sound)}</span></div>
              <div><span class="dim">{$t('reg.p.hierarchy')}</span><strong style="color: var(--purple)">{$t(kind === 'new' ? 'reg.h.reset' : kind === 'improve' ? 'reg.h.small' : 'reg.h.none')}</strong></div>
            </div>
            <p class="dim small">{$t('reg.projHelp')}</p>
            <div class="impact">
              {#each Object.entries(proj.impact) as [g, v]}
                <div><span class="dim small">{$t(`rep.${g}`)}</span><strong class="mono" style="color: {v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : 'var(--dim)'}">{v > 0 ? '+' : ''}{locked ? 0 : v}</strong></div>
              {/each}
            </div>
          </div>
          <div class="card col">
            <div class="row small wrap">
              <span class="card-title grow">{$t('reg.votes', { n: required, total })}</span>
              <strong style="color: var(--green)">{counts.pour ?? 0} {$t('reg.for')}</strong>
              <strong style="color: var(--accent)">{counts.indecis ?? 0} {$t('reg.undecided')}</strong>
              <strong style="color: var(--red)">{counts.contre ?? 0} {$t('reg.against')}</strong>
            </div>
            <div class="vbar" aria-hidden="true">
              <span class="vb pour" style="width: {((counts.pour ?? 0) / Math.max(1, total)) * 100}%"></span>
              <span class="vb indecis" style="width: {((counts.indecis ?? 0) / Math.max(1, total)) * 100}%"></span>
              <span class="thr" style="left: {(required / Math.max(1, total)) * 100}%"></span>
            </div>
            <p class="small muted">{(counts.pour ?? 0) >= required ? $t('reg.voteOk') : $t('reg.voteMissing', { n: required - (counts.pour ?? 0), u: counts.indecis ?? 0 })}</p>
            <div class="votes">
              {#each Object.entries(details) as [id, d]}
                {@const tm = c.teams[id]}
                <div class="vote">
                  <span class="avatar sm" style="border-color: {tm?.color}">{initials(tm?.principal ?? '')}</span>
                  <div class="col grow vt">
                    <span class="ell"><strong>{tm?.name}</strong> <span class="dim">· {tm?.principal}</span></span>
                    <span class="dim why">{$t(d.reason)}</span>
                  </div>
                  <span class="st" style="color: {stanceColor[d.stance]}">{$t(`reg.st.${d.stance}`)}</span>
                </div>
              {/each}
            </div>
            <label class="row check"><input type="checkbox" bind:checked={negotiated} /> {$t('reg.negotiate')}</label>
            <button class="btn btn-primary" onclick={submit}>{kind === 'none' ? $t('reg.confirmNone') : $t('reg.submit')}</button>
          </div>
        </div>
      </div>
    </section>
  {/if}

  {#if c.regulation.history.length}
    <section class="card col">
      <span class="card-title">{$t('reg.history')}</span>
      {#each [...c.regulation.history].reverse() as h}
        <div class="row small"><span class="mono dim">{h.submittedYear}</span><span>{$t(`reg.kind.${h.kind}`)}</span><span class="dim">{h.settings.engine} · {$t(h.adopted ? 'reg.adopted' : 'reg.rejected')}</span></div>
      {/each}
    </section>
  {/if}
</div>

<style>
  .gap { gap: 16px; }
  .tight { gap: 6px; }
  .small { font-size: 12px; }
  .strong { font-weight: 600; }
  .accent { color: var(--accent); }
  .era { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; font-size: 13px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
  .modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .mode { display: flex; flex-direction: column; gap: 6px; text-align: left; padding: 14px 16px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); }
  .mode.on { border: 2px solid var(--accent); background: rgba(245, 165, 36, 0.1); }
  .radio { width: 16px; height: 16px; border-radius: 50%; border: 2px solid #5a6472; flex-shrink: 0; }
  .radio.on { border: 5px solid var(--accent); }
  .cols { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .faded { opacity: 0.45; }
  .proj { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .proj > div, .impact > div { background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
  .impact { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .votes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .vote { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 6px; background: var(--panel2); font-size: 12px; min-height: 40px; }
  .vt { gap: 1px; min-width: 0; }
  .why { font-size: 11px; line-height: 1.3; }
  .st { font-size: 11px; font-weight: 700; white-space: nowrap; }
  .vbar { position: relative; height: 10px; background: rgba(229, 72, 77, 0.35); border-radius: 5px; display: flex; overflow: visible; }
  .vb { height: 100%; }
  .vb.pour { background: var(--green); border-radius: 5px 0 0 5px; }
  .vb.indecis { background: var(--accent); }
  .thr { position: absolute; top: -4px; width: 2px; height: 18px; background: #fff; }
  .proj > div .small { font-size: 11px; }
  .avatar.sm { width: 22px; height: 22px; font-size: 9px; }
  .ell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .check { gap: 8px; color: var(--text); flex-direction: row; }
  .check input { min-height: 0; width: 18px; height: 18px; }
  @media (max-width: 1000px) { .cols, .modes { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 560px) { .votes { grid-template-columns: minmax(0, 1fr); } .proj { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
