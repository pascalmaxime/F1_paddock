<script lang="ts">
  // Dossier des commissaires vu par l'écurie : les mêmes preuves que le directeur de course,
  // et la possibilité de plaider avant la décision. Un argument contredit par les preuves se retourne contre toi.
  import type { Session } from '../../engine/session';
  import type { Career } from '../../types';
  import { t, lang } from '../../i18n';
  import { narrate, evidenceGauges, penaltyGuide, type EvidenceGauge } from '../../engine/guide';
  import { pleaArgs } from '../../world/stewards';
  import { rosterOf } from '../../world/feeder';
  import { fmtClock } from '../../lib/util';
  import { sfx } from '../../lib/sound';
  import Replay3D from '../session/Replay3D.svelte';
  import Replay from '../session/Replay.svelte';

  let { session: s, incidentId, frame, career: c, gl, onClose }: {
    session: Session; incidentId: string; frame: number; career: Career; gl: boolean; onClose: () => void;
  } = $props();

  const m = c.manager!;
  const mine = new Set(rosterOf(c, m.teamId));
  const raw = s.incidents.find((i) => i.id === incidentId)!;
  const inc = $derived.by(() => { void frame; const i = s.incidents.find((x) => x.id === incidentId)!; return { ...i, plea: i.plea ? { ...i.plea } : undefined, decision: i.decision ? { ...i.decision } : undefined }; });
  const now = $derived.by(() => { void frame; return s.t; });
  const codeOf = (id?: string) => s.codeOf(id);
  const colorOf = (id?: string) => s.carOf(id)?.color ?? '#888';
  const story = narrate(raw, codeOf);
  const gauges = evidenceGauges(raw);
  const args = pleaArgs(raw, mine);
  const guide = penaltyGuide(raw.type, c.rules);
  let tab: 'replay' | 'telemetry' = $state(gl ? 'replay' : 'telemetry');
  let picked: string | null = $state(null);
  const timed = s.isTimed();
  const left = $derived(inc.decideAt !== undefined && inc.status === 'pending' ? Math.max(0, Math.ceil(inc.decideAt - now)) : null);

  function pct(g: EvidenceGauge, v: number) { return Math.max(0, Math.min(100, ((v - g.min) / (g.max - g.min)) * 100)); }
  const fmt = (g: EvidenceGauge) => `${g.value > 0 && g.min < 0 ? '+' : ''}${g.value.toLocaleString($lang === 'en' ? 'en-GB' : 'fr-FR', { minimumFractionDigits: g.decimals ?? 0, maximumFractionDigits: g.decimals ?? 0, useGrouping: false })}${g.unit ? ` ${g.unit}` : ''}`;
  function plead() {
    const a = args.find((x) => x.id === picked);
    if (!a) return;
    if (s.plead(incidentId, m.teamId, a.id, a.valid, a.side)) sfx.radio();
  }
  const pickedArg = $derived(args.find((x) => x.id === picked));
</script>

<div class="scrim" role="presentation" onclick={onClose}></div>
<div class="sd" role="dialog" aria-modal="true" aria-label={$t(`inc.type.${inc.type}`)}>
  <header class="row">
    <div class="col tight grow">
      <span class="kicker">{$t('sd.kicker')} · {timed ? fmtClock(inc.t) : `${$t('race.lap')} ${inc.lap}`} · {$t('dossier.corner', { n: inc.corner })}</span>
      <h2>{$t(`inc.type.${inc.type}`)} <span class="who mono"><span class="cbar" style="background: {colorOf(inc.a)}"></span>{codeOf(inc.a)}{#if inc.b} / <span class="cbar" style="background: {colorOf(inc.b)}"></span>{codeOf(inc.b)}{/if}</span></h2>
    </div>
    {#if left !== null}<span class="timer mono">{$t('sd.decisionIn', { s: left })}</span>{/if}
    <button class="btn btn-sm" onclick={onClose}>{$t('dossier.close')}</button>
  </header>
  <div class="body">
    <section class="col gap">
      <div class="block">
        <span class="card-title">{$t('dossier.what')}</span>
        <ul class="story">{#each story as l}<li>{$t(l.key, l.params)}</li>{/each}</ul>
      </div>
      <div class="block">
        <div class="pills">
          {#if gl}<button class="pill" class:on={tab === 'replay'} onclick={() => (tab = 'replay')}>{$t('ev.replay')}</button>{/if}
          <button class="pill" class:on={tab === 'telemetry'} onclick={() => (tab = 'telemetry')}>{$t('ev.telemetry')}</button>
        </div>
        {#if tab === 'replay' && gl}
          <Replay3D incident={raw} track={s.track} colorA={colorOf(inc.a)} colorB={colorOf(inc.b)} codeA={codeOf(inc.a)} codeB={codeOf(inc.b)} />
        {:else if tab === 'replay'}
          <Replay incident={raw} colorA={colorOf(inc.a)} colorB={colorOf(inc.b)} codeA={codeOf(inc.a)} codeB={codeOf(inc.b)} />
        {:else if gauges.length}
          <div class="gauges">
            {#each gauges as g}
              <div class="g" class:hl={pickedArg?.gauge === g.key}>
                <div class="row"><span class="grow small">{$t(g.key, { a: codeOf(inc.a), b: codeOf(inc.b) })}</span><strong class="mono">{fmt(g)}</strong></div>
                <div class="track">
                  {#each g.marks as mk}<span class="mk" style="left: {pct(g, mk.at)}%"><span class="mkl">{$t(mk.key)}</span></span>{/each}
                  <span class="val" style="left: {pct(g, g.value)}%"></span>
                </div>
              </div>
            {/each}
          </div>
        {:else}
          <p class="dim small">{$t('dossier.noGauge')}</p>
        {/if}
      </div>
    </section>
    <section class="col gap">
      <div class="block">
        <span class="card-title">{$t('ana.ruleTitle')}</span>
        <p class="rule">{$t(`ana.rule.${inc.type}`)}</p>
        <table class="guide"><tbody>{#each guide as g}<tr><td class="pn">{$t(`pen.${g.pen}`)}</td><td class="small">{$t(g.key)}</td></tr>{/each}</tbody></table>
      </div>
      <div class="block plea">
        <span class="card-title">{$t('sd.plead')}</span>
        {#if inc.decision}
          {@const target = inc.decision.responsible === 'a' ? inc.a : inc.decision.responsible === 'b' ? inc.b : undefined}
          <p class="decided" class:bad={target && mine.has(target) && inc.decision.penalty !== 'none'}>{$t('sd.decided', { p: `pen.${inc.decision.penalty}`, a: target ? codeOf(target) : '—' })}</p>
          {#if inc.plea}<p class="small dim">{$t('sd.yourPlea', { arg: `plea.${inc.plea.arg}` })}</p>{/if}
          <p class="small dim">{$t('sd.reviewLater')}</p>
        {:else if inc.plea}
          <p class="small">{$t('sd.sent', { arg: `plea.${inc.plea.arg}` })}</p>
          <p class="small dim">{$t('sd.waiting')}</p>
        {:else if args.length}
          <p class="small dim">{$t('sd.pleadHelp')}</p>
          <div class="args">
            {#each args as a}
              <button class="arg" class:on={picked === a.id} onclick={() => { picked = a.id; if (a.gauge) tab = 'telemetry'; }}>
                <span class="tag small">{$t(a.side === 'defend' ? 'sd.defend' : 'sd.accuse')}</span>
                <span>{$t(a.key, { a: codeOf(inc.a), b: codeOf(inc.b) })}</span>
              </button>
            {/each}
          </div>
          <div class="row">
            <button class="btn btn-primary grow" disabled={!picked} onclick={plead}>{$t('sd.send')}</button>
            <button class="btn" onclick={onClose}>{$t('sd.noPlea')}</button>
          </div>
          <p class="small dim">{$t('sd.risk')}</p>
        {:else}
          <p class="small dim">{$t('sd.nothing')}</p>
        {/if}
      </div>
    </section>
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.35); z-index: 40; }
  .sd { position: fixed; top: 0; right: 0; bottom: 0; width: min(980px, 80vw); z-index: 41; background: var(--bg2); border-left: 1px solid var(--line2); box-shadow: -20px 0 50px rgba(0, 0, 0, 0.5); display: flex; flex-direction: column; }
  header { gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--line); }
  .kicker { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  h2 { font-size: 20px; display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .who { display: inline-flex; align-items: center; gap: 5px; font-size: 16px; }
  .cbar { display: inline-block; width: 4px; height: 16px; border-radius: 2px; }
  .tight { gap: 3px; }
  .timer { background: rgba(245, 165, 36, 0.14); color: var(--accent); padding: 6px 10px; border-radius: 8px; font-weight: 700; }
  .body { flex: 1; overflow: auto; display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); gap: 16px; padding: 16px 18px; align-items: start; }
  .gap { gap: 14px; }
  .block { display: flex; flex-direction: column; gap: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
  .story { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; font-size: 14px; line-height: 1.45; }
  .small { font-size: 12.5px; }
  p { margin: 0; }
  .rule { font-size: 13.5px; line-height: 1.5; color: #d3dae2; }
  table.guide { width: 100%; border-collapse: collapse; }
  table.guide td { padding: 5px 6px; border-bottom: 1px solid #222a33; vertical-align: top; }
  .pn { font-weight: 700; white-space: nowrap; width: 1%; font-size: 13px; }
  .gauges { display: flex; flex-direction: column; gap: 22px; padding: 4px 2px 18px; }
  .g { display: flex; flex-direction: column; gap: 8px; border-radius: 8px; padding: 4px; }
  .g.hl { background: rgba(245, 165, 36, 0.1); box-shadow: 0 0 0 1px var(--accent); }
  .track { position: relative; height: 10px; background: linear-gradient(90deg, #232a33, #2c3440); border-radius: 5px; }
  .mk { position: absolute; top: -4px; width: 2px; height: 18px; background: #F5D90A; transform: translateX(-1px); }
  .mkl { position: absolute; top: 20px; left: 50%; transform: translateX(-50%); white-space: nowrap; font-size: 10.5px; color: #e9d76b; }
  .val { position: absolute; top: -5px; width: 20px; height: 20px; border-radius: 50%; background: var(--accent); border: 3px solid #0e1116; transform: translateX(-10px); }
  .plea { border-color: var(--accent); }
  .args { display: flex; flex-direction: column; gap: 6px; }
  .arg { display: flex; align-items: flex-start; gap: 8px; text-align: left; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line2); background: var(--panel2); font-size: 13px; }
  .arg.on { border: 2px solid var(--accent); background: rgba(245, 165, 36, 0.1); }
  .decided { font-weight: 700; color: var(--green); }
  .decided.bad { color: var(--red); }
  @media (max-width: 900px) { .sd { width: 100vw; } .body { grid-template-columns: minmax(0, 1fr); padding: 12px; } }
</style>
