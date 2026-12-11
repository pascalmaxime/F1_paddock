<script lang="ts">
  // Pilotes de l'écurie : niveau, moral, permis, résultats et duel entre coéquipiers (trois pilotes en F3).
  import { career } from '../../stores';
  import { t } from '../../i18n';
  import { driverName, licenceTotal } from '../../world/career';
  import { playerSeries, seriesDriverStandings } from '../../world/manager';
  import { rosterOf } from '../../world/feeder';
  import type { SessionResultRow } from '../../types';

  const c = $derived($career!);
  const m = $derived(c.manager!);
  const s = $derived(playerSeries(c));
  const team = $derived(c.teams[m.teamId]);
  const ids = $derived(m.unemployed ? [] : rosterOf(c, m.teamId));
  /** courses disputées par la série du joueur (F2 / F3 : sprint et course principale) */
  const races = $derived.by((): { name: string; rows: SessionResultRow[] }[] => {
    if (s === 'f1') return c.calendar.filter((e) => e.status === 'done').map((e) => ({ name: e.name, rows: e.result ?? [] }));
    const out: { name: string; rows: SessionResultRow[] }[] = [];
    const res = c.feeder?.[s].results ?? {};
    for (const k of Object.keys(res).map(Number).sort((a, b) => a - b)) {
      const name = c.calendar[k]?.name ?? '';
      if (res[String(k)].sprint) out.push({ name: `${name} (S)`, rows: res[String(k)].sprint! });
      if (res[String(k)].feature) out.push({ name, rows: res[String(k)].feature! });
    }
    return out;
  });
  const resultOf = (rows: SessionResultRow[], id: string) => rows.find((r) => r.driverId === id);
  /** duel interne : nombre de courses terminées devant les coéquipiers */
  const duel = $derived.by(() => {
    if (ids.length < 2) return null;
    const best: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
    for (const r of races) {
      const mine = ids.map((id) => resultOf(r.rows, id)).filter(Boolean) as SessionResultRow[];
      if (mine.length < 2) continue;
      const top = [...mine].sort((a, b) => a.pos - b.pos)[0];
      best[top.driverId]++;
    }
    return best;
  });
  const pts = $derived(seriesDriverStandings(c, s));
</script>

{#if m.unemployed}
  <section class="card"><p class="muted">{$t('mhome.freeHelp')}</p></section>
{:else}
<div class="dgrid" class:three={ids.length >= 3}>
  {#each ids as id, i}
    {@const d = c.drivers[id]}
    {@const morale = Math.round(c.reputation.byDriver[id] ?? c.reputation.drivers)}
    {#if d}
      <section class="card col dcard" style="--tc: {team?.color}">
        <div class="row"><span class="num mono">{i + 1}</span><div class="col tight grow"><h2>{d.first} {d.last}</h2><span class="dim small">{d.nationality} · {c.year - d.birthYear} {$t('drv.years')}</span></div><span class="code mono">{d.code}</span></div>
        <div class="stats">
          <div><span class="dim small">{$t('drv.skill')}</span><strong class="mono">{Math.round(d.skill)}</strong><span class="bar"><div style="width: {d.skill}%; background: var(--accent)"></div></span></div>
          <div><span class="dim small">{$t('drv.morale')}</span><strong class="mono" style="color: {morale >= 60 ? 'var(--green)' : morale >= 40 ? 'var(--accent)' : 'var(--red)'}">{morale}</strong><span class="bar"><div style="width: {morale}%; background: {morale >= 60 ? 'var(--green)' : morale >= 40 ? 'var(--accent)' : 'var(--red)'}"></div></span></div>
          {#if s === 'f1'}
            <div><span class="dim small">{$t('drv.popularity')}</span><strong class="mono">{Math.round(d.popularity)}</strong><span class="bar"><div style="width: {d.popularity}%; background: var(--purple)"></div></span></div>
          {:else}
            <div><span class="dim small">{$t('ws.potential')}</span><strong class="mono">{Math.round(d.potential)}</strong><span class="bar"><div style="width: {d.potential}%; background: var(--green)"></div></span></div>
          {/if}
          <div><span class="dim small">{$t('drv.points')}</span><strong class="mono">{pts[id] ?? 0}</strong>{#if s !== 'f1'}<span class="dim small">{$t('drv.superLicence', { n: d.superLicence })}</span>{/if}</div>
        </div>
        <div class="row wrap small">
          <span class="tag">{$t(`temper.${d.temperament}`)}</span>
          {#if s === 'f1' && c.rules.licencePoints}<span class="tag" style="color: {licenceTotal(c, d) >= 8 ? 'var(--red)' : 'var(--muted)'}">{$t('drv.licence', { n: licenceTotal(c, d) })}</span>{/if}
          {#if d.bannedNext}<span class="tag" style="color: var(--red)">{$t('drv.banned')}</span>{/if}
          {#if d.academy && c.teams[d.academy]}<span class="tag" style="color: {c.teams[d.academy].color}">{$t('drv.academy', { team: c.teams[d.academy].name })}</span>{/if}
        </div>
        <p class="dim small">{$t(`temper.${d.temperament}.m`)}</p>
        <div class="results">
          {#each races as r}
            {@const x = resultOf(r.rows, id)}
            <span class="res mono" class:pts={(x?.points ?? 0) > 0} class:dnf={x && x.status !== 'ok'} title={r.name}>{x ? (x.status === 'ok' ? x.pos : 'X') : '—'}</span>
          {/each}
        </div>
      </section>
    {/if}
  {/each}
  {#if duel}
    <section class="card col">
      <span class="card-title">{$t('drv.duel')}</span>
      {#each ids as id}
        <div class="row duel"><strong class="grow">{driverName(c, id)}</strong><span class="mono big">{duel[id] ?? 0}</span></div>
      {/each}
      <p class="dim small">{$t('drv.moraleHelp')}</p>
    </section>
  {/if}
</div>
{/if}

<style>
  .dgrid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
  .dgrid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .dcard { border-top: 4px solid var(--tc); }
  .tight { gap: 2px; }
  .small { font-size: 12.5px; }
  p { margin: 0; }
  h2 { margin: 0; font-size: 20px; }
  .num { font-size: 26px; color: var(--dim); width: 30px; }
  .code { font-size: 18px; font-weight: 800; color: var(--tc); }
  .stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .stats > div { background: var(--panel2); border-radius: 8px; padding: 8px 10px; display: flex; flex-direction: column; gap: 4px; }
  .results { display: flex; flex-wrap: wrap; gap: 4px; }
  .res { width: 26px; height: 24px; border-radius: 5px; background: var(--panel2); display: inline-flex; align-items: center; justify-content: center; font-size: 11px; color: var(--dim); }
  .res.pts { background: rgba(48, 164, 108, 0.18); color: #b8e6c9; }
  .res.dnf { background: rgba(229, 72, 77, 0.18); color: #ffb4a8; }
  .duel { gap: 12px; }
  .big { font-size: 22px; font-weight: 800; }
  @media (max-width: 1100px) { .dgrid.three { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 860px) { .dgrid, .dgrid.three { grid-template-columns: minmax(0, 1fr); } }
</style>
