<script lang="ts">
  // Réglages de la voiture façon F1 Manager : 5 curseurs à gauche ; à droite, la voiture (la pièce touchée
  // s'allume) et 5 comportements qui bougent en direct. Le retour du pilote, après chaque sortie en essais,
  // dessine les zones idéales probables qui se resserrent. Parc fermé dès les qualifications.
  import { career, touch } from '../../stores';
  import { t } from '../../i18n';
  import { SETUP_KEYS, ensureSetup, estimatedConfidence } from '../../world/manager';
  import { BALANCE_KEYS, SETUP_PART, balanceOf, balanceZones, impact } from '../../world/setupBalance';
  import { driverName } from '../../world/career';
  import { rosterOf } from '../../world/feeder';
  import { pilotSetup } from '../../world/pilot';

  let { roundIdx, onClose }: { roundIdx: number; onClose: () => void } = $props();
  const c = $career!;
  // mode Manager : les deux (ou trois) voitures de l'écurie ; mode Pilote : la sienne
  const store = c.manager ? c.manager.setup : c.pilot!.setup;
  const ids = c.manager ? rosterOf(c, c.manager.teamId) : [c.pilot!.driverId];
  for (const id of ids) { if (c.manager) ensureSetup(c, id, roundIdx); else pilotSetup(c, roundIdx); }
  let current = $state(ids[0]);
  let tick = $state(0);
  const st = $derived(store[current]);
  const conf = $derived.by(() => { void tick; return Math.round(estimatedConfidence(st) * 100); });
  const values = $derived.by(() => { void tick; return [...st.values]; });
  const bal = $derived(balanceOf(values));
  const bz = $derived.by(() => { void tick; return balanceZones(st); });
  // réglage survolé ou manipulé : sa pièce s'allume, ses effets s'affichent sur les comportements
  let active: number | null = $state(null);
  let dir = $state(1); // sens du dernier mouvement : les flèches montrent son effet
  const part = $derived(active === null ? null : SETUP_PART[active]);

  function feel(i: number, v: number) {
    const z = st.zones[i];
    if (z.w > 0.42) return 'setup.unknown';
    if (v > z.c + z.w / 2) return `setup.${SETUP_KEYS[i]}.high`;
    if (v < z.c - z.w / 2) return `setup.${SETUP_KEYS[i]}.low`;
    return 'setup.ok';
  }
  function feelB(j: number) {
    const z = bz[j];
    if (z.w > 0.5) return 'setup.unknown';
    if (bal[j] > z.c + z.w / 2) return `setup.b.${BALANCE_KEYS[j]}.high`;
    if (bal[j] < z.c - z.w / 2) return `setup.b.${BALANCE_KEYS[j]}.low`;
    return 'setup.ok';
  }
  function set(i: number, v: number) {
    if (st.locked) return;
    if (v / 100 !== st.values[i]) dir = v / 100 > st.values[i] ? 1 : -1;
    st.values[i] = v / 100;
    active = i;
    tick++;
    touch();
  }
  function centre() {
    if (st.locked) return;
    st.values = st.zones.map((z) => z.c);
    tick++;
    touch();
  }
  // zone verte bornée à la piste du curseur (0 → 100 %)
  const zl = (z: { c: number; w: number }) => Math.max(0, z.c - z.w / 2);
  const zw = (z: { c: number; w: number }) => Math.max(0.02, Math.min(1, z.c + z.w / 2) - zl(z));
  // Manager : partir des réglages du coéquipier (chaque pilote a pourtant son idéal à lui)
  function copyTo(other: string) {
    if (st.locked || store[other].locked) return;
    store[other].values = [...st.values];
    tick++;
    touch();
  }
  // notre touche : le style du pilote se révèle avec ses retours (équilibre idéal de la voiture)
  const style = $derived.by(() => {
    const z = bz[0];
    if (z.w > 0.32) return '';
    return z.c > 0.6 ? 'setup.style.over' : z.c < 0.4 ? 'setup.style.under' : 'setup.style.neutral';
  });
  const arrows = (n: number) => (n > 0 ? '▲'.repeat(n) : n < 0 ? '▼'.repeat(-n) : '');
  // schéma : l'aileron s'épaissit avec l'incidence, les roues pivotent avec le pincement
  const fwT = $derived(4 + values[0] * 9);
  const rwT = $derived(5 + values[1] * 11);
  const arbW = $derived(1.5 + values[2] * 4.5);
  const toeDeg = $derived((values[4] - 0.5) * 14);
  const camb = $derived(0.35 + values[3] * 0.65);
</script>

<div class="scrim" role="presentation" onclick={onClose}></div>
<div class="setup card" role="dialog" aria-modal="true" aria-label={$t('setup.title')}>
  <div class="row head">
    <span class="card-title grow">{$t('setup.title')}</span>
    <button class="btn btn-sm" onclick={onClose}>{$t('dossier.close')}</button>
  </div>
  {#if ids.length > 1}
    <div class="pills">
      {#each ids as id}
        {@const pc = (void tick, Math.round(estimatedConfidence(store[id]) * 100))}
        <button class="pill" class:on={current === id} onclick={() => { current = id; active = null; tick++; }}>{driverName(c, id)} <span class="mono pc" style="color: {pc >= 75 ? 'var(--green)' : pc >= 50 ? 'var(--accent)' : 'var(--red)'}">{pc} %</span></button>
      {/each}
    </div>
  {/if}
  <div class="row conf">
    <span class="dim small grow">{$t('setup.confidence')} · {driverName(c, current)}</span>
    <strong class="mono" style="color: {conf >= 75 ? 'var(--green)' : conf >= 50 ? 'var(--accent)' : 'var(--red)'}">{conf} %</strong>
  </div>
  <span class="bar"><div style="width: {conf}%; background: {conf >= 75 ? 'var(--green)' : conf >= 50 ? 'var(--accent)' : 'var(--red)'}"></div></span>
  <p class="dim small">{st.laps ? $t('setup.laps', { n: st.laps }) : $t('setup.noLaps')}</p>
  {#if st.locked}<p class="lock small">🔒 {$t('setup.locked')}</p>{/if}
  {#if style}<p class="small style">🧭 {$t(ids.length > 1 ? 'setup.style.driver' : 'setup.style.me', { name: driverName(c, current) })} <strong>{$t(style)}</strong></p>{/if}

  <div class="cols">
    <section class="col params">
      {#each SETUP_KEYS as k, i}
        {@const z = st.zones[i]}
        {@const v = values[i]}
        <div class="param" class:act={active === i} role="group" onmouseenter={() => { if (active !== i) { active = i; dir = 1; } }} onfocusin={() => { if (active !== i) { active = i; dir = 1; } }}>
          <div class="row"><strong class="grow">{$t(`setup.${k}`)}</strong><span class="small" class:ok={feel(i, v) === 'setup.ok'}>{$t(feel(i, v))}</span></div>
          <div class="slider">
            <span class="zone" style="left: {zl(z) * 100}%; width: {zw(z) * 100}%"></span>
            <input type="range" min="0" max="100" value={Math.round(v * 100)} disabled={st.locked} oninput={(e) => set(i, Number((e.target as HTMLInputElement).value))} aria-label={$t(`setup.${k}`)} />
          </div>
          <div class="row ends small dim"><span class="grow">{$t(`setup.${k}.min`)}</span><span>{$t(`setup.${k}.max`)}</span></div>
        </div>
      {/each}
    </section>

    <section class="col right">
      <svg class="car" viewBox="0 0 240 300" role="img" aria-label={$t('setup.carLabel')}>
        <!-- aileron arrière -->
        <rect class="pt" class:hl={part === 'rearWing'} x="70" y={30 - rwT / 2} width="100" height={rwT} rx="3" />
        <rect class="pt" class:hl={part === 'rearWing'} x="66" y="20" width="6" height="22" rx="2" />
        <rect class="pt" class:hl={part === 'rearWing'} x="168" y="20" width="6" height="22" rx="2" />
        <!-- roues arrière -->
        {#each [[40, 62], [178, 62]] as [x, y]}
          <rect class="wheel" class:hl={part === 'wheels'} x={x} y={y} width="22" height="44" rx="6" style="opacity: {part === 'wheels' ? 1 : camb}" />
        {/each}
        <!-- barre anti-roulis arrière -->
        <line class="arb" class:hl={part === 'suspension'} x1="62" y1="84" x2="178" y2="84" stroke-width={arbW} />
        <!-- coque -->
        <path class="body" d="M104 40 L136 40 L150 110 L146 180 L132 250 L126 272 L114 272 L108 250 L94 180 L90 110 Z" />
        <ellipse class="cockpit" cx="120" cy="150" rx="11" ry="20" />
        <!-- barre anti-roulis avant -->
        <line class="arb" class:hl={part === 'suspension'} x1="62" y1="226" x2="178" y2="226" stroke-width={arbW} />
        <!-- roues avant (pincement) -->
        <g transform="rotate({toeDeg} 51 226)"><rect class="wheel" class:hl={part === 'wheels'} x="40" y="206" width="22" height="40" rx="6" style="opacity: {part === 'wheels' ? 1 : camb}" /></g>
        <g transform="rotate({-toeDeg} 189 226)"><rect class="wheel" class:hl={part === 'wheels'} x="178" y="206" width="22" height="40" rx="6" style="opacity: {part === 'wheels' ? 1 : camb}" /></g>
        <!-- aileron avant -->
        <rect class="pt" class:hl={part === 'frontWing'} x="62" y={280 - fwT / 2} width="116" height={fwT} rx="3" />
        {#if part}<text x="120" y="14" class="lbl">{$t(`setup.part.${part}`)}</text>{/if}
      </svg>

      <span class="card-title">{$t('setup.behaviour')}</span>
      {#each BALANCE_KEYS as b, j}
        {@const z = bz[j]}
        {@const fx = active === null ? 0 : impact(active, j) * dir}
        <div class="beh" class:touched={fx !== 0}>
          <div class="row">
            <strong class="grow">{$t(`setup.b.${b}`)}{#if fx}<span class="fx">{arrows(fx)}</span>{/if}</strong>
            <span class="small" class:ok={feelB(j) === 'setup.ok'}>{$t(feelB(j))}</span>
          </div>
          <div class="track">
            <span class="zone" style="left: {zl(z) * 100}%; width: {zw(z) * 100}%"></span>
            <span class="mark" style="left: {bal[j] * 100}%"></span>
          </div>
          <div class="row ends small dim"><span class="grow">{$t(`setup.b.${b}.min`)}</span><span>{$t(`setup.b.${b}.max`)}</span></div>
        </div>
      {/each}
      <p class="dim small">{$t('setup.b.help')}</p>
    </section>
  </div>

  <div class="row wrap">
    <button class="btn" disabled={st.locked || !st.laps} onclick={centre}>{$t('setup.centre')}</button>
    {#each ids.filter((x) => x !== current) as other}
      <button class="btn" disabled={st.locked || store[other].locked} onclick={() => copyTo(other)}>{$t('setup.copyTo', { name: driverName(c, other) })}</button>
    {/each}
    <span class="dim small grow">{$t('setup.help')}</span>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); z-index: 44; }
  .setup { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(980px, 96vw); max-height: 94vh; overflow: auto; z-index: 45; display: flex; flex-direction: column; gap: 10px; }
  .small { font-size: 12px; }
  p { margin: 0; }
  .conf strong { font-size: 20px; }
  .lock { color: var(--accent); font-weight: 700; }
  .style strong { color: var(--accent); }
  .pc { font-size: 11px; margin-left: 4px; }
  .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .params { gap: 8px; }
  .right { gap: 6px; }
  .param { display: flex; flex-direction: column; gap: 4px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; border: 1px solid transparent; }
  .param.act { border-color: var(--accent); }
  .ok { color: var(--green); font-weight: 700; }
  .slider { position: relative; height: 26px; display: flex; align-items: center; }
  .slider input { position: relative; width: 100%; z-index: 1; background: transparent; }
  .zone { position: absolute; top: 5px; height: 16px; border-radius: 8px; background: rgba(48, 164, 108, 0.35); border: 1px solid rgba(48, 164, 108, 0.7); }
  .ends { font-size: 10.5px; }
  .head { position: sticky; top: -16px; z-index: 2; background: var(--panel); margin: -16px -16px 0; padding: 12px 16px 8px; }
  .car { width: 100%; max-height: 200px; background: radial-gradient(ellipse at center, rgba(255, 255, 255, 0.04), transparent 70%); border-radius: 10px; }
  .car .body { fill: #3a4250; stroke: #59627a; stroke-width: 1.5; }
  .car .cockpit { fill: #11151b; }
  .car .pt { fill: #59627a; transition: fill 0.15s; }
  .car .wheel { fill: #1b1f26; stroke: #59627a; stroke-width: 1.5; transition: fill 0.15s; }
  .car .arb { stroke: #59627a; transition: stroke 0.15s; }
  .car .hl { fill: var(--accent); stroke: var(--accent); }
  .car .arb.hl { stroke: var(--accent); }
  .car .lbl { fill: var(--accent); font-size: 12px; font-weight: 700; text-anchor: middle; }
  .beh { display: flex; flex-direction: column; gap: 3px; background: var(--panel2); border-radius: 8px; padding: 7px 10px; border: 1px solid transparent; }
  .beh.touched { border-color: rgba(245, 165, 36, 0.45); }
  .fx { margin-left: 6px; font-size: 10px; color: var(--accent); letter-spacing: -1px; }
  .track { position: relative; height: 18px; border-radius: 9px; background: rgba(255, 255, 255, 0.06); }
  .track .zone { top: 1px; height: 14px; }
  .mark { position: absolute; top: -2px; width: 4px; height: 22px; margin-left: -2px; border-radius: 2px; background: #fff; box-shadow: 0 0 6px rgba(0, 0, 0, 0.6); transition: left 0.12s; }
  @media (max-width: 760px) { .cols { grid-template-columns: minmax(0, 1fr); } }
</style>
