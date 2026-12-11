<script lang="ts">
  // Fiche du pilote : qualités (l'expérience se dépense point par point), licences, palmarès, choix en piste.
  import { career, touch, saveCareer, screen, showToast } from '../../stores';
  import { t, lang } from '../../i18n';
  import { nationalityLabel } from '../../world/meta';
  import { sfx } from '../../lib/sound';
  import { licenceTotal } from '../../world/career';
  import { seriesName, SERIES_COLOR } from '../../world/feeder';
  import { ATTRS, attrCost, spendXp, pilotSkill, retirePilot } from '../../world/pilot';
  import type { PilotAttr } from '../../types';
  import { choiceKey } from './fmt';

  const c = $derived($career!);
  const p = $derived(c.pilot!);
  const d = $derived(c.drivers[p.driverId]);
  const age = $derived(d ? c.year - d.birthYear : 0);
  const skill = $derived(pilotSkill(p.attrs));
  const sname = (s: 'f1' | 'f2' | 'f3') => seriesName(s, c.year);
  const totals = $derived(p.history.reduce((a, h) => ({ wins: a.wins + h.wins, podiums: a.podiums + h.podiums, poles: a.poles + h.poles, titles: a.titles + (h.pos === 1 && h.points > 0 ? 1 : 0) }), { wins: p.season.wins, podiums: p.season.podiums, poles: p.season.poles, titles: 0 }));

  function up(a: PilotAttr) {
    if (spendXp(c, a)) { sfx.click(); touch(); void saveCareer(); }
    else showToast($t('pil.xpShort'), 'err');
  }
  function retire() {
    if (!confirm($t('pil.confirmRetire'))) return;
    retirePilot(c);
    touch();
    void saveCareer();
    screen.set('fired');
  }
  const attrColor = (v: number) => (v >= 85 ? 'var(--purple)' : v >= 75 ? 'var(--green)' : v >= 65 ? 'var(--accent)' : 'var(--red)');
</script>

<div class="pp">
  <div class="top">
    <section class="card col id">
      <div class="row wrap">
        <span class="num mono">{p.number}</span>
        <div class="col tight grow">
          <h2>{c.character.first} {c.character.last}</h2>
          <span class="muted small">{nationalityLabel(d?.nationality, $lang)} · {$t('pil.age', { n: age })} · {$t(`pil.profile.${p.profile}`)}</span>
        </div>
        {#if !p.free}<span class="stag" style="--sc: {SERIES_COLOR[p.series]}">{sname(p.series)}</span>{/if}
      </div>
      <div class="facts">
        <div><span class="dim small">{$t('pil.skill')}</span><strong class="mono">{skill.toFixed(1)}</strong></div>
        <div><span class="dim small">{$t('pil.potential')}</span><strong class="mono">{p.potential}</strong></div>
        <div><span class="dim small">{$t('pil.form')}</span><strong class="mono">{Math.round(p.form)}</strong></div>
        <div><span class="dim small">{$t('pil.superLicence')}</span><strong class="mono" style="color: {(d?.superLicence ?? 0) >= 40 ? 'var(--green)' : 'var(--text)'}">{d?.superLicence ?? 0}</strong></div>
        {#if c.rules.licencePoints && d}<div><span class="dim small">{$t('pil.penaltyPts')}</span><strong class="mono" style="color: {licenceTotal(c, d) >= 8 ? 'var(--red)' : 'var(--text)'}">{licenceTotal(c, d)} / 12</strong></div>{/if}
        <div><span class="dim small">{$t('pil.career')}</span><strong class="mono">{totals.titles}🏆 {totals.wins}V {totals.podiums}P</strong></div>
      </div>
      <p class="dim small">{$t(`pil.profile.${p.profile}.desc`)}</p>
    </section>

    <section class="card col">
      <div class="row"><span class="card-title grow">{$t('pil.attrs')}</span><span class="xp mono">{$t('pil.xp', { n: p.xp })}</span></div>
      {#each ATTRS as a}
        {@const v = p.attrs[a]}
        {@const cost = attrCost(v)}
        <div class="attr">
          <div class="row small"><strong class="grow">{$t(`attr.${a}`)}</strong><strong class="mono" style="color: {attrColor(v)}">{Math.round(v)}</strong>
            <button class="btn btn-sm plus" disabled={p.xp < cost || v >= p.potential} onclick={() => up(a)} title={$t('pil.cost', { n: cost })}>+1 <span class="dim">({cost})</span></button>
          </div>
          <div class="abar"><div style="width: {v}%; background: {attrColor(v)}"></div><span class="pot" style="left: {p.potential}%" title={$t('pil.potential')}></span></div>
          <span class="dim tiny">{$t(`attr.${a}.desc`)}</span>
        </div>
      {/each}
      <p class="dim small">{$t('pil.attrsHelp')}</p>
    </section>
  </div>

  <div class="top">
    <section class="card col">
      <span class="card-title">{$t('pil.history')}</span>
      <div class="scroll">
        <table class="tbl">
          <thead><tr><th>{$t('pil.year')}</th><th>{$t('mkt.series')}</th><th>{$t('standings.team')}</th><th>Pos</th><th>{$t('common.pts')}</th><th>V</th><th>Pod</th><th>Pole</th><th>{$t('pil.objShort')}</th></tr></thead>
          <tbody>
            {#each [...p.history].reverse() as h}
              <tr>
                <td class="mono">{h.year}</td>
                <td><span class="stag" style="--sc: {SERIES_COLOR[h.series]}">{seriesName(h.series, h.year)}</span></td>
                <td>{c.teams[h.teamId]?.name ?? h.teamId}</td>
                <td class="mono"><strong>P{h.pos}</strong></td>
                <td class="mono">{h.points}</td>
                <td class="mono">{h.wins}</td>
                <td class="mono">{h.podiums}</td>
                <td class="mono">{h.poles}</td>
                <td class="mono">{h.objectives}/{h.total}</td>
              </tr>
            {:else}
              <tr><td colspan="9" class="dim">{$t('pil.noHistory')}</td></tr>
            {/each}
          </tbody>
        </table>
      </div>
      <span class="card-title">{$t('mkt.path')}</span>
      <ol class="path">
        {#each p.posts as x}
          <li><span class="stag" style="--sc: {SERIES_COLOR[x.series]}">{seriesName(x.series, x.from)}</span><span class="grow">{x.name}</span><span class="mono dim">{x.from}{x.to && x.to !== x.from ? `–${x.to}` : ''}</span>{#if x.end && x.end !== 'current'}<span class="tag" style="color: {x.end === 'dropped' ? 'var(--red)' : 'var(--muted)'}">{$t(`pil.end.${x.end}`)}</span>{/if}</li>
        {/each}
      </ol>
    </section>

    <section class="card col">
      <span class="card-title">{$t('pil.moments')}</span>
      <p class="dim small">{$t('pil.momentsHelp')}</p>
      {#each p.moments.slice(0, 16) as m}
        <div class="mom small">
          <span class="dim mono">{m.year} · R{m.round + 1}</span>
          <strong>{$t(`mo.k.${m.kind}`)}</strong>
          <span class="grow">{m.choice !== 'none' ? $t(choiceKey(m.kind, m.choice)) + ' → ' : ''}{$t(m.outcome, m.params ?? {})}</span>
        </div>
      {:else}
        <p class="dim small">{$t('pil.noMoments')}</p>
      {/each}
      <span class="card-title">{$t('mkt.retireTitle')}</span>
      <p class="dim small">{$t('pil.retireHelp')}</p>
      <button class="btn btn-danger btn-sm" onclick={retire}>{$t('pil.retire')}</button>
    </section>
  </div>
</div>

<style>
  .pp { display: flex; flex-direction: column; gap: 16px; }
  .top { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .tight { gap: 2px; }
  h2 { margin: 0; }
  p { margin: 0; }
  .small { font-size: 12.5px; }
  .tiny { font-size: 11px; }
  .num { font-size: 34px; font-weight: 800; color: var(--accent); min-width: 56px; text-align: center; border: 2px solid var(--accent); border-radius: 10px; padding: 2px 6px; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
  .facts > div { background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 2px; }
  .facts strong { font-size: 18px; }
  .xp { color: var(--accent); font-weight: 800; }
  .attr { display: flex; flex-direction: column; gap: 4px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; }
  .attr .row { gap: 8px; align-items: center; }
  .plus { min-width: 74px; }
  .abar { position: relative; height: 8px; border-radius: 4px; background: var(--panel); }
  .abar > div { height: 100%; border-radius: 4px; }
  .pot { position: absolute; top: -3px; width: 2px; height: 14px; background: #fff; opacity: 0.7; }
  .path { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .path li { display: flex; align-items: center; gap: 8px; font-size: 13px; background: var(--panel2); border-radius: 6px; padding: 5px 8px; }
  .mom { display: flex; gap: 8px; flex-wrap: wrap; background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  .stag { font-size: 10px; font-weight: 800; letter-spacing: 0.05em; padding: 2px 6px; border-radius: 4px; color: var(--sc); background: color-mix(in srgb, var(--sc) 15%, transparent); }
  @media (max-width: 1000px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
