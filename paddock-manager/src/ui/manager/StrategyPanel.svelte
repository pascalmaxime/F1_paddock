<script lang="ts">
  // Stratégie de course, sur la grille : pneus de départ et arrêts prévus pour chaque pilote.
  // Les durées de vie des gommes viennent des essais : plus on a roulé, plus l'estimation est précise.
  import type { Session, Tyre } from '../../engine/session';
  import { TYRE } from '../../engine/session';
  import { t } from '../../i18n';

  let { session: s, drivers, tyreLaps, year, onGo }: {
    session: Session; drivers: { id: string; name: string; color: string }[]; tyreLaps: Record<string, number>; year: number; onGo: () => void;
  } = $props();

  const laps = s.cfg.laps;
  const wet = s.rain > 0.5;
  const TYRE_COLOR: Record<string, string> = { S: '#E5484D', M: '#F5D90A', H: '#EDEDED', I: '#30A46C', W: '#3E8EF7' };
  // F2 : tendre et medium ; F3 : une seule gomme sèche
  const dry: Tyre[] = s.dryTyres();
  const choices: Tyre[] = wet ? ['I', 'W', ...dry] : dry;
  const feeder = (s.cfg.series ?? 'f1') !== 'f1';

  type Plan = { start: Tyre; stops: { lap: number; tyre: Tyre }[] };
  let plans: Record<string, Plan> = $state(Object.fromEntries(drivers.map((d) => {
    const car = s.carOf(d.id)!;
    return [d.id, { start: car.tyre, stops: car.plan.map((p) => ({ ...p })) }];
  })));

  const life = (ty: Tyre) => {
    const k = tyreLaps[ty] ?? 0;
    const unc = Math.round(8 / (1 + k / 6));
    const L = TYRE[ty].life;
    return { lo: Math.max(5, L - unc), hi: L + unc, known: k };
  };
  function stints(p: Plan) {
    const pts = [0, ...p.stops.map((x) => x.lap), laps];
    const tyres = [p.start, ...p.stops.map((x) => x.tyre)];
    return tyres.map((ty, i) => ({ ty, len: pts[i + 1] - pts[i] }));
  }
  const twoCompounds = (feeder ? s.cfg.series === 'f2' && s.cfg.kind === 'race' : year >= 2007) && !wet;
  function compoundsOk(p: Plan) {
    if (!twoCompounds || s.cfg.kind === 'sprint') return true;
    return new Set([p.start, ...p.stops.map((x) => x.tyre)].filter((x) => dry.includes(x))).size >= 2;
  }
  function addStop(id: string) {
    const p = plans[id];
    const n = p.stops.length + 1;
    const lap = Math.round((laps * n) / (n + 1));
    p.stops = [...p.stops, { lap, tyre: (dry.includes('M') ? 'M' : dry[0]) as Tyre }].sort((a, b) => a.lap - b.lap);
    // répartit les arrêts régulièrement
    p.stops = p.stops.map((x, i) => ({ ...x, lap: Math.round((laps * (i + 1)) / (p.stops.length + 1)) }));
  }
  function removeStop(id: string, i: number) { plans[id].stops = plans[id].stops.filter((_, j) => j !== i); }
  function go() {
    for (const d of drivers) s.setPlan(d.id, plans[d.id].start, plans[d.id].stops);
    onGo();
  }
</script>

<div class="strat card">
  <div class="row"><span class="card-title grow">{$t('strat.title')}</span><span class="dim small">{laps} {$t('common.laps')}</span></div>
  <div class="lives">
    {#each dry as ty}
      {@const l = life(ty)}
      <span class="small"><span class="tdot" style="background: {TYRE_COLOR[ty]}"></span>{$t(`tyre.${ty}`)} : <strong class="mono">{l.lo}–{l.hi}</strong> {$t('common.laps')}</span>
    {/each}
  </div>
  <p class="dim small">{$t('strat.lifeHelp')}</p>
  {#each drivers as d}
    {@const p = plans[d.id]}
    <div class="drv" style="--tc: {d.color}">
      <div class="row"><strong class="grow">{d.name}</strong><span class="dim small">{$t('strat.stops', { n: p.stops.length })}</span></div>
      <div class="row wrap">
        <span class="lbl">{$t('strat.start')}</span>
        {#each choices as ty}<button class="tsel" class:on={p.start === ty} style="--tyc: {TYRE_COLOR[ty]}" onclick={() => (p.start = ty)}>{ty}</button>{/each}
      </div>
      {#each p.stops as st, i}
        <div class="row wrap">
          <span class="lbl">{$t('strat.stopN', { n: i + 1 })}</span>
          <input type="number" min="1" max={laps - 1} bind:value={st.lap} class="lapin" aria-label={$t('strat.lap')} />
          {#each dry as ty}<button class="tsel" class:on={st.tyre === ty} style="--tyc: {TYRE_COLOR[ty]}" onclick={() => (st.tyre = ty)}>{ty}</button>{/each}
          <button class="ic" onclick={() => removeStop(d.id, i)} aria-label={$t('dp.dropStop')}>✕</button>
        </div>
      {/each}
      <div class="stints">
        {#each stints(p) as sti}
          {@const l = dry.includes(sti.ty) ? life(sti.ty) : null}
          <span class="stint" class:long={l && sti.len > l.hi} style="flex: {Math.max(1, sti.len)}; --tyc: {TYRE_COLOR[sti.ty]}">{sti.ty} · {sti.len}</span>
        {/each}
      </div>
      {#if stints(p).some((x) => dry.includes(x.ty) && x.len > life(x.ty).hi)}<p class="warn small">{$t('strat.tooLong')}</p>{/if}
      {#if !compoundsOk(p)}<p class="warn small">{$t('strat.twoCompounds')}</p>{/if}
      {#if p.stops.length < 3}<button class="btn btn-sm" onclick={() => addStop(d.id)}>{$t('dp.addStop')}</button>{/if}
    </div>
  {/each}
  <button class="btn btn-primary" onclick={go}>{$t('strat.go')}</button>
  <p class="dim small">{$t('strat.goHelp')}</p>
</div>

<style>
  .strat { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(600px, 94vw); max-height: 90vh; overflow: auto; z-index: 35; display: flex; flex-direction: column; gap: 10px; background: rgba(22, 27, 34, 0.97); box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5); }
  .small { font-size: 12px; }
  p { margin: 0; }
  .lives { display: flex; flex-wrap: wrap; gap: 14px; }
  .tdot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-right: 5px; }
  .drv { display: flex; flex-direction: column; gap: 8px; border-left: 4px solid var(--tc); padding: 8px 10px; background: var(--panel2); border-radius: 0 8px 8px 0; }
  .lbl { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--dim); width: 76px; }
  .tsel { width: 30px; height: 30px; border-radius: 50%; border: 2px solid var(--tyc); background: transparent; color: var(--tyc); font-weight: 800; font-size: 11px; opacity: 0.5; }
  .tsel.on { opacity: 1; background: color-mix(in srgb, var(--tyc) 22%, transparent); }
  .lapin { width: 64px; min-height: 30px; }
  .ic { width: 28px; height: 28px; border-radius: 6px; border: 1px solid var(--line2); background: transparent; }
  .stints { display: flex; gap: 2px; height: 22px; }
  .stint { display: flex; align-items: center; justify-content: center; font-size: 10.5px; font-weight: 700; color: #0e1116; background: var(--tyc); border-radius: 4px; min-width: 30px; }
  .stint.long { outline: 2px solid var(--red); }
  .warn { color: var(--red); }
</style>
