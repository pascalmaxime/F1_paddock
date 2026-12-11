<script lang="ts">
  // La FIA vue par le pilote : règlement en vigueur et à venir, projets votés par les écuries,
  // consultation des pilotes (GPDA), calendrier qui change.
  import { career, touch, saveCareer, hubSection } from '../../stores';
  import { t } from '../../i18n';
  import { sfx } from '../../lib/sound';
  import { rulesFor } from '../../world/rules';
  import { circuitsSync } from '../../world/data';
  import { aiTeamStances, castGpda, gpdaResult, gpdaWeight, proposalHighlights } from '../../world/fiaAi';
  import { fiaPresident } from '../../world/meta';

  const c = $derived($career!);
  const p = $derived(c.pilot!);
  const prop = $derived(c.fiaAi?.proposal);
  const stances = $derived(prop ? aiTeamStances(c, prop.kind as 'new' | 'improve', prop.settings) : {});
  const counts = $derived(Object.values(stances).reduce((a, v) => ({ ...a, [v.stance]: (a[v.stance] ?? 0) + 1 }), {} as Record<string, number>));
  const gpdaOpen = $derived(p.gpda.filter((g) => g.status === 'open'));
  const gpdaDone = $derived(p.gpda.filter((g) => g.status === 'done').slice(0, 4));
  const news = $derived((c.fiaAi?.news ?? []).slice(0, 12));
  const nextReal = $derived(c.year + 1 <= c.lastRealSeason);
  const eraRules = $derived([
    ['reg.era.timePenalties', c.rules.timePenalties], ['reg.era.vsc', c.rules.vsc], ['reg.era.licence', c.rules.licencePoints],
    ['reg.era.sprint', c.rules.sprint], ['reg.era.refuel', c.rules.refuelling], ['reg.era.drs', c.rules.drs], ['reg.era.fl', c.rules.fastestLapPoint]
  ] as [string, boolean][]);
  /** saisons réelles : ce qui change l'an prochain (règlement de l'époque) */
  const realChanges = $derived.by(() => {
    if (!nextReal) return [];
    const r = rulesFor(c.year + 1), q = rulesFor(c.year);
    const out: string[] = [];
    if (r.timePenalties && !q.timePenalties) out.push('new.rule.timePenalties');
    if (r.vsc && !q.vsc) out.push('new.rule.vsc');
    if (r.sprint && !q.sprint) out.push('new.rule.sprint');
    if (!r.refuelling && q.refuelling) out.push('new.rule.noRefuel');
    if (r.drs && !q.drs) out.push('new.rule.drs');
    if (r.licencePoints && !q.licencePoints) out.push('new.rule.licence');
    if (c.year + 1 === 2026) out.push('new.rule.2026');
    if (c.year + 1 === 2022) out.push('new.rule.2022');
    return out;
  });
  const nextCalendar = $derived(c.year + 1 > c.lastRealSeason ? [...new Set(c.nextCalendar)].map((id) => circuitsSync()[id]?.name ?? id) : []);
  function vote(id: string, v: 'pour' | 'contre' | 'abst') {
    if (castGpda(c, id, v)) { sfx.click(); touch(); void saveCareer(); }
  }
  const stColor: Record<string, string> = { pour: 'var(--green)', contre: 'var(--red)', indecis: 'var(--accent)' };
</script>

<div class="fia">
  <div class="top">
    <section class="card col">
      <span class="card-title">{$t('reg.current', { year: c.year })}</span>
      <div class="era">
        {#each eraRules as [key, on]}<div class="row"><span class="dot" style="background: {on ? 'var(--green)' : 'var(--line2)'}"></span><span class:dim={!on}>{$t(key)}</span></div>{/each}
        <div class="row"><span class="dim">{$t('reg.era.points')}</span><span class="mono">{c.rules.points.join('-')}</span></div>
      </div>
      {#if c.rules.custom}<span class="tag" style="color: var(--purple)">{$t('reg.customActive', { engine: c.rules.custom.engine })}</span>{/if}
      <span class="dim small">{$t('pfia.president', { name: fiaPresident(c.year) })}</span>
    </section>

    <section class="card col">
      <span class="card-title">{$t('pfia.next', { year: c.year + 1 })}</span>
      {#if nextReal}
        {#each realChanges as r}<span class="small">• {$t(r)}</span>{:else}<span class="dim small">{$t('pfia.noChange')}</span>{/each}
      {:else if c.regulation.pending}
        <p class="small">{$t('pfia.pending', { year: c.regulation.pending.effectiveYear, kind: `reg.kind.${c.regulation.pending.kind}` })}</p>
        {#each proposalHighlights(c, c.regulation.pending.settings) as h}<span class="small">• {$t(h)}</span>{/each}
      {:else}
        <span class="dim small">{$t('pfia.stable')}</span>
      {/if}
      {#if nextCalendar.length}
        <span class="card-title">{$t('pfia.calendar', { n: nextCalendar.length })}</span>
        <p class="small muted">{nextCalendar.join(' · ')}</p>
      {/if}
    </section>
  </div>

  {#if prop}
    <section class="card col">
      <div class="row wrap"><span class="card-title grow">{$t('pfia.proposal', { year: prop.effectiveYear })}</span><span class="tag">{$t(`reg.kind.${prop.kind}`)}</span><span class="tag">{$t('pfia.voteAt', { gp: c.calendar[Math.min(prop.voteRound, c.calendar.length - 1)]?.name ?? '' })}</span></div>
      <div class="hl">{#each proposalHighlights(c, prop.settings) as h}<span class="chip">{$t(h)}</span>{/each}</div>
      <div class="row wrap small counts">
        <span style="color: var(--green)">{$t('reg.st.pour')} {counts.pour ?? 0}</span>
        <span style="color: var(--red)">{$t('reg.st.contre')} {counts.contre ?? 0}</span>
        <span style="color: var(--accent)">{$t('reg.st.indecis')} {counts.indecis ?? 0}</span>
        <span class="dim">{$t('pfia.threshold')}</span>
      </div>
      <div class="teams">
        {#each Object.entries(stances) as [id, st]}
          <div class="tm small" class:mine={id === p.teamId}><span class="tb" style="background: {c.teams[id]?.color}"></span><span class="grow">{c.teams[id]?.name}</span><strong style="color: {stColor[id === p.teamId && prop.teamVote ? prop.teamVote : st.stance]}">{$t(`reg.st.${id === p.teamId && prop.teamVote ? prop.teamVote : st.stance}`)}</strong></div>
        {/each}
      </div>
      {#if !p.free && p.series === 'f1'}
        <p class="small muted">{prop.teamVote ? $t('pfia.teamDecided', { v: `reg.st.${prop.teamVote}` }) : $t('pfia.teamDeciding')}</p>
        {#if !prop.teamVote}<button class="btn btn-sm" onclick={() => hubSection.set('pteam')}>{$t('pfia.toTeam')}</button>{/if}
      {/if}
    </section>
  {/if}

  <div class="top">
    <section class="card col">
      <span class="card-title">{$t('pfia.gpda')}</span>
      <p class="dim small">{$t('pfia.gpdaHelp', { w: gpdaWeight(c).toFixed(1) })}</p>
      {#each gpdaOpen as g (g.id)}
        {@const r = gpdaResult(c, g)}
        <div class="gpda">
          <strong>{$t(`pfia.g.${g.topic}`, g.params)}</strong>
          <div class="row small"><span style="color: var(--green)">{$t('reg.st.pour')} {r.pour.toFixed(1)}</span><span style="color: var(--red)">{$t('reg.st.contre')} {r.contre.toFixed(1)}</span><span class="dim">{$t('pfia.gpdaClose', { gp: c.calendar[Math.min(g.deadline + 1, c.calendar.length - 1)]?.name ?? '' })}</span></div>
          <div class="row wrap">
            {#each ['pour', 'contre', 'abst'] as const as v}
              <button class="btn btn-sm" class:btn-primary={g.mine === v} onclick={() => vote(g.id, v)}>{$t(`pfia.vote.${v}`)}</button>
            {/each}
          </div>
        </div>
      {:else}
        <p class="dim small">{p.series === 'f1' && !p.free ? $t('pfia.noGpda') : $t('pfia.notMember')}</p>
      {/each}
      {#each gpdaDone as g}
        <div class="row small hist"><span class="grow">{$t(`pfia.g.${g.topic}`, g.params)}</span><strong style="color: {g.result === 'pour' ? 'var(--green)' : 'var(--red)'}">{$t(`reg.st.${g.result}`)}</strong>{#if g.mine && g.mine !== 'abst'}<span class="tag">{$t('pfia.youVoted', { v: `reg.st.${g.mine}` })}</span>{/if}</div>
      {/each}
    </section>

    <section class="card col">
      <span class="card-title">{$t('pfia.news')}</span>
      {#each news as n}
        <div class="small newsline"><span class="mono dim">{n.year}</span> {$t(n.key, n.params)}</div>
      {:else}
        <p class="dim small">{$t('pfia.noNews')}</p>
      {/each}
    </section>
  </div>
</div>

<style>
  .fia { display: flex; flex-direction: column; gap: 16px; }
  .top { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .small { font-size: 12.5px; }
  p { margin: 0; }
  .era { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; font-size: 13px; }
  .era .row { gap: 8px; }
  .dot { width: 9px; height: 9px; border-radius: 50%; }
  .hl { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { font-size: 12px; padding: 3px 9px; border-radius: 10px; background: var(--panel2); border: 1px solid var(--line2); }
  .counts { gap: 14px; }
  .teams { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 4px; }
  .tm { display: flex; align-items: center; gap: 8px; background: var(--panel2); border-radius: 6px; padding: 5px 8px; }
  .tm.mine { outline: 1px solid var(--accent); }
  .tb { width: 4px; height: 14px; border-radius: 2px; }
  .gpda { display: flex; flex-direction: column; gap: 6px; border: 1px solid var(--line); border-left: 4px solid var(--purple); border-radius: 10px; padding: 10px 12px; }
  .gpda .row { gap: 12px; }
  .hist { gap: 8px; background: var(--panel2); border-radius: 6px; padding: 5px 8px; }
  .newsline { background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  @media (max-width: 1000px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
