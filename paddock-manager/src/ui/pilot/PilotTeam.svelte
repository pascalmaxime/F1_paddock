<script lang="ts">
  // L'écurie du pilote : relations (team principal, coéquipier, usine), voiture et développement,
  // décisions internes votées (le joueur peut convaincre les autres avant le vote).
  import { career, touch, saveCareer, showToast } from '../../stores';
  import { t } from '../../i18n';
  import { sfx } from '../../lib/sound';
  import { driverName, teamRating } from '../../world/career';
  import { gaugeKey, teamRank } from '../../world/manager';
  import { seriesName, SERIES_COLOR, teamsOf } from '../../world/feeder';
  import { matesOf, teamExpectedRank } from '../../world/pilot';
  import { VOTERS, castVote, lobby, lobbyChance, resolveVote, tally, voteWeight } from '../../world/teamVotes';
  import type { TeamVote, Voter } from '../../types';

  const c = $derived($career!);
  const p = $derived(c.pilot!);
  const team = $derived(p.free ? undefined : c.teams[p.teamId]);
  const s = $derived(p.series);
  const mates = $derived(matesOf(c));
  const open = $derived(p.votes.filter((v) => v.status === 'open'));
  const done = $derived(p.votes.filter((v) => v.status === 'done' && v.result).slice(0, 8));
  const rating = $derived(team ? teamRating(c, team.id, Math.min(c.round, c.calendar.length - 1)) : 0);
  const rivals = $derived(teamsOf(c, s).map((tm) => ({ id: tm.id, name: tm.name, color: tm.color, r: teamRating(c, tm.id, Math.min(c.round, c.calendar.length - 1)) })).sort((a, b) => b.r - a.r));
  const relColor = (v: number) => (v >= 62 ? 'var(--green)' : v >= 42 ? 'var(--accent)' : 'var(--red)');
  const voterName = (v: Voter) => (v === 'me' ? $t('vote.who.me') : v === 'mate' ? (mates[0] ? driverName(c, mates[0]) : $t('vote.who.mate')) : v === 'tp' ? team?.principal ?? $t('vote.who.tp') : $t('vote.who.factory'));
  const roleOf = (v: Voter) => $t(`vote.role.${v}`);

  function vote(v: TeamVote, opt: string) {
    if (castVote(c, v.id, opt)) { sfx.click(); touch(); void saveCareer(); }
  }
  function convince(v: TeamVote, who: Voter) {
    const r = lobby(c, v.id, who);
    if (r === 'invalid') return;
    sfx.decision();
    showToast($t(r === 'ok' ? 'vote.lobbyOk' : 'vote.lobbyNo', { who: voterName(who) }), r === 'ok' ? 'ok' : 'err');
    touch();
    void saveCareer();
  }
  function decide(v: TeamVote) {
    const r = resolveVote(c, v.id);
    if (!r) return;
    sfx.chequered();
    showToast($t('vote.decided', { opt: $t(`vote.o.${v.topic}.${r}`) }));
    touch();
    void saveCareer();
  }
  const deadlineGp = (v: TeamVote) => c.calendar[Math.min(v.deadline, c.calendar.length - 1)]?.name ?? '';
</script>

{#if p.free}
  <section class="card"><p class="muted">{$t('pteam.free')}</p></section>
{:else}
  <div class="pt">
    <div class="top">
      <section class="card col me" style="--tc: {team?.color}">
        <div class="row wrap"><span class="tbar"></span><h2 class="grow">{team?.name}</h2><span class="stag" style="--sc: {SERIES_COLOR[s]}">{seriesName(s, c.year)}</span></div>
        <div class="facts">
          <div><span class="dim small">{$t('pteam.tp')}</span><strong>{team?.principal}</strong></div>
          <div><span class="dim small">{$t('pteam.role')}</span><strong>{$t(`pil.role.${p.contract?.role ?? 'equal'}`)}</strong></div>
          <div><span class="dim small">{$t('pteam.policy')}</span><strong>{$t(`vote.o.policy.${p.policy}`)}</strong></div>
          {#if s === 'f1'}
            <div><span class="dim small">{$t('pteam.concept')}</span><strong>{$t(`vote.o.concept.${p.concept}`)}</strong></div>
            <div><span class="dim small">{$t('pteam.reliability')}</span><strong>{$t(`vote.o.reliability.${p.reliability}`)}</strong></div>
            <div><span class="dim small">{$t('pteam.focus')}</span><strong>{$t(`vote.o.nextYear.${p.dev.focus}`)}</strong></div>
          {:else}
            <div><span class="dim small">{$t('pteam.testing')}</span><strong>{p.testing ? $t(`vote.o.budget.${p.testing}`) : '—'}</strong></div>
          {/if}
        </div>
      </section>

      <section class="card col">
        <span class="card-title">{$t('pteam.relations')}</span>
        {#each [{ k: gaugeKey(c, 'fia'), v: c.reputation.fia, who: team?.principal ?? '' }, { k: 'pil.rel.mate', v: p.rel.mate, who: mates.map((id) => driverName(c, id)).join(', ') }, { k: 'pil.rel.factory', v: p.rel.factory, who: $t('vote.who.factory') }] as r}
          <div class="rel">
            <div class="row small"><strong class="grow">{$t(r.k)}</strong><span class="dim">{r.who}</span><strong class="mono" style="color: {relColor(r.v)}">{Math.round(r.v)}</strong></div>
            <span class="bar"><div style="width: {r.v}%; background: {relColor(r.v)}"></div></span>
          </div>
        {/each}
        <p class="dim small">{$t('pteam.relHelp')}</p>
      </section>
    </div>

    <div class="top">
      <section class="card col">
        <span class="card-title">{$t('pteam.car')}</span>
        <div class="row wrap big">
          <div class="col tight"><span class="dim small">{$t('pteam.rating')}</span><strong class="mono">{rating.toFixed(1)}</strong></div>
          <div class="col tight"><span class="dim small">{$t('pteam.rank')}</span><strong class="mono">{c.calendar.some((e) => e.status === 'done') ? `P${teamRank(c, p.teamId)}` : '—'}</strong><span class="dim small">{$t('pteam.expected', { n: teamExpectedRank(c, p.teamId) })}</span></div>
          {#if s === 'f1'}
            <div class="col tight"><span class="dim small">{$t('pteam.devNow')}</span><strong class="mono" style="color: var(--green)">+{p.dev.now.toFixed(2)}</strong></div>
            <div class="col tight"><span class="dim small">{$t('pteam.devNext')}</span><strong class="mono" style="color: var(--cyan)">+{p.dev.next.toFixed(2)}</strong></div>
          {/if}
        </div>
        {#if p.dev.carry && p.dev.carry.year === c.year && p.dev.carry.teamId === p.teamId}<p class="small note">{$t('pteam.carry', { v: p.dev.carry.v.toFixed(1) })}</p>{/if}
        {#if p.upgradeFor && p.upgradeFor.until >= c.round}<p class="small note">{p.upgradeFor.driverId === 'none' ? $t('pteam.upgradeWait') : $t('pteam.upgradeFor', { a: driverName(c, p.upgradeFor.driverId) })}</p>{/if}
        <p class="dim small">{$t(s === 'f1' ? 'pteam.devHelp' : 'pteam.specHelp')}</p>
        <div class="rivals">
          {#each rivals as r, i}
            <div class="row small" class:mine={r.id === p.teamId}><span class="mono dim">{i + 1}</span><span class="tb" style="background: {r.color}"></span><span class="grow">{r.name}</span><span class="mono">{r.r.toFixed(1)}</span></div>
          {/each}
        </div>
      </section>

      <section class="card col">
        <span class="card-title">{$t('pteam.votes')}</span>
        <p class="dim small">{$t('pteam.votesHelp')}</p>
        {#each open as v (v.id)}
          {@const tl = tally(c, v)}
          <div class="vote">
            <div class="row wrap"><strong class="grow">{$t(`vote.t.${v.topic}`)}</strong><span class="tag">{$t('pteam.deadline', { gp: deadlineGp(v) })}</span></div>
            <p class="small muted">{$t(`vote.d.${v.topic}`, v.params ?? {})}</p>
            <div class="opts">
              {#each v.options as o}
                <div class="opt" class:mine={v.stances.me === o}>
                  <div class="row"><strong class="grow">{$t(`vote.o.${v.topic}.${o}`)}</strong><span class="mono small">{tl[o].toFixed(1)}</span></div>
                  <span class="small dim">{$t(`vote.e.${v.topic}.${o}`)}</span>
                  <div class="row wrap who">
                    {#each VOTERS.filter((w) => v.stances[w] === o) as w}<span class="chip" class:me={w === 'me'}>{roleOf(w)} ×{voteWeight(c, w)}</span>{/each}
                  </div>
                  <button class="btn btn-sm" class:btn-primary={v.stances.me === o} onclick={() => vote(v, o)}>{v.stances.me === o ? $t('pteam.myVote') : $t('pteam.voteFor')}</button>
                </div>
              {/each}
            </div>
            <div class="voters">
              {#each VOTERS.filter((w) => w !== 'me') as w}
                {@const same = v.stances[w] === v.stances.me}
                <div class="voter small">
                  <span class="grow"><strong>{roleOf(w)}</strong> <span class="dim">{voterName(w)}</span> → {$t(`vote.o.${v.topic}.${v.stances[w]}`)} <span class="dim">· {$t(v.reasons[w] ?? '')}</span></span>
                  {#if v.stances.me && !same && !v.lobbied.includes(w)}
                    <button class="btn btn-sm" onclick={() => convince(v, w)}>{$t('pteam.convince', { n: Math.round(lobbyChance(c, v, w) * 100) })}</button>
                  {:else if v.lobbied.includes(w) && !same}<span class="tag">{$t('pteam.tried')}</span>{/if}
                </div>
              {/each}
            </div>
            <div class="row"><button class="btn btn-primary btn-sm" disabled={!v.stances.me} onclick={() => decide(v)}>{$t('pteam.decide')}</button><span class="dim small">{$t('pteam.decideHelp')}</span></div>
          </div>
        {:else}
          <p class="dim small">{$t('pteam.noVote')}</p>
        {/each}
        {#if done.length}
          <span class="card-title">{$t('pteam.history')}</span>
          {#each done as v}
            <div class="row small hist"><span class="grow">{$t(`vote.t.${v.topic}`)} <span class="dim mono">{v.year}</span></span><strong>{$t(`vote.o.${v.topic}.${v.result}`)}</strong>{#if v.stances.me}<span class="tag" style="color: {v.stances.me === v.result ? 'var(--green)' : 'var(--red)'}">{$t(v.stances.me === v.result ? 'pteam.won' : 'pteam.lost')}</span>{/if}</div>
          {/each}
        {/if}
      </section>
    </div>
  </div>
{/if}

<style>
  .pt { display: flex; flex-direction: column; gap: 16px; }
  .top { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .me { border-left: 4px solid var(--tc); }
  .tbar { width: 6px; height: 28px; border-radius: 2px; background: var(--tc); }
  h2 { margin: 0; }
  p { margin: 0; }
  .small { font-size: 12.5px; }
  .tight { gap: 2px; }
  .big { gap: 22px; }
  .big strong { font-size: 22px; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
  .facts > div { background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
  .rel { display: flex; flex-direction: column; gap: 4px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; }
  .rel .row { gap: 8px; }
  .note { background: rgba(62, 142, 247, 0.1); border: 1px solid rgba(62, 142, 247, 0.35); border-radius: 8px; padding: 8px 10px; }
  .rivals { display: flex; flex-direction: column; gap: 3px; }
  .rivals .row { gap: 8px; padding: 3px 6px; border-radius: 6px; }
  .rivals .mine { background: rgba(245, 165, 36, 0.12); font-weight: 700; }
  .tb { width: 4px; height: 14px; border-radius: 2px; }
  .vote { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--line); border-left: 4px solid var(--accent); border-radius: 10px; padding: 12px; }
  .opts { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; }
  .opt { display: flex; flex-direction: column; gap: 6px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; border: 1px solid transparent; }
  .opt.mine { border-color: var(--accent); }
  .who { gap: 4px; min-height: 22px; }
  .chip { font-size: 11px; padding: 2px 7px; border-radius: 10px; background: var(--panel); border: 1px solid var(--line2); }
  .chip.me { border-color: var(--accent); color: var(--accent); }
  .voters { display: flex; flex-direction: column; gap: 4px; }
  .voter { display: flex; align-items: center; gap: 8px; background: var(--panel2); border-radius: 6px; padding: 6px 8px; flex-wrap: wrap; }
  .hist { gap: 8px; background: var(--panel2); border-radius: 6px; padding: 5px 8px; }
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 15%, transparent); }
  @media (max-width: 1000px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
