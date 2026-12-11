<script lang="ts">
  // Dossier d'incident : ce qui s'est passé, les preuves (replay 3D, jauges avec les seuils du
  // règlement, version des pilotes), la règle, le guide des sanctions, les précédents, puis la
  // décision avec un aperçu de son effet. Les accidents ont leur propre déroulé :
  // neutraliser → envoyer les commissaires → relancer.
  import type { Session } from '../../engine/session';
  import type { Career, Incident, Penalty } from '../../types';
  import { t, lang } from '../../i18n';
  import { narrate, evidenceGauges, penaltyGuide, matchingPenalty, highlightGuide, neutralTable, previewPenalty, type EvidenceGauge } from '../../engine/guide';
  import { analyse } from '../../engine/analysis';
  import { ladder, licencePointsFor } from '../../world/rules';
  import { driverName, licenceTotal } from '../../world/career';
  import { fmtClock } from '../../lib/util';
  import Replay3D from './Replay3D.svelte';
  import Replay from './Replay.svelte';

  let { session: s, incidentId, frame, career: c, gl, top = 0, onClose, onValidate, onDefer, onMarshals, onDeploy, onRestart }: {
    session: Session; incidentId: string; frame: number; career: Career; gl: boolean; top?: number;
    onClose: () => void; onValidate: (resp: 'a' | 'b' | 'none', pen: Penalty) => void; onDefer?: () => void;
    onMarshals: () => void; onDeploy: (level: number) => void; onRestart: () => void;
  } = $props();

  const raw = $derived(s.incidents.find((i) => i.id === incidentId)!);
  // copie fraîche à chaque image (le moteur modifie l'incident en place)
  const inc = $derived.by(() => { void frame; const i = s.incidents.find((x) => x.id === incidentId); return i ? { ...i, viewed: { ...i.viewed }, evidence: { ...i.evidence }, recovery: i.recovery ? { ...i.recovery } : undefined } : null; });
  const live = $derived.by(() => { void frame; return { t: s.t, flag: s.flag }; });

  let resp: 'a' | 'b' | 'none' | null = $state(null);
  let pen: Penalty | null = $state(null);
  let evTab: 'replay' | 'telemetry' | 'statements' = $state('replay');
  const timed = s.isTimed();

  const codeOf = (id?: string) => s.codeOf(id);
  const colorOf = (id?: string) => s.carOf(id)?.color ?? '#888';
  const easyAid = c.difficulty === 'exploration' || c.difficulty === 'facile' || c.difficulty === 'moyen';

  const story = $derived(inc ? narrate(inc as Incident, codeOf) : []);
  const gauges = $derived(inc ? evidenceGauges(inc as Incident) : []);
  const an = $derived(inc ? analyse(inc as Incident, c.difficulty) : null);
  const guide = $derived(inc ? penaltyGuide(inc.type, c.rules) : []);
  const match = $derived(inc && highlightGuide(c.difficulty) ? matchingPenalty(inc as Incident, c.rules) : null);
  const precedents = $derived(inc ? [...c.log].reverse().filter((l) => l.type === inc.type && l.incidentId !== inc.id).slice(0, 3) : []);
  const preview = $derived(inc && resp && (pen || resp === 'none') ? previewPenalty(s, raw, resp, resp === 'none' ? 'none' : pen!) : null);
  const remaining = $derived(inc?.deadline !== undefined && inc.status === 'pending' ? Math.max(0, Math.ceil(inc.deadline - live.t)) : null);
  const licence = $derived.by(() => {
    if (!inc || !resp || resp === 'none' || !pen || !c.rules.licencePoints) return null;
    const id = resp === 'a' ? inc.a : inc.b;
    const d = id ? c.drivers[id] : undefined;
    const add = licencePointsFor(pen);
    return d && add ? { add, total: licenceTotal(c, d) + add } : null;
  });

  // le replay est vu dès qu'il est affiché ; la télémétrie dès qu'on ouvre l'onglet
  $effect(() => {
    if (!raw || raw.type === 'crash') return;
    if (evTab === 'replay' && !raw.viewed.replay) raw.viewed.replay = true;
    if (evTab === 'telemetry' && !raw.viewed.telemetry) raw.viewed.telemetry = true;
  });
  $effect(() => { if (!gl && evTab === 'replay') evTab = 'telemetry'; });

  function openStatements() {
    evTab = 'statements';
    s.requestStatements(incidentId);
  }
  function pct(g: EvidenceGauge, v: number) {
    return Math.max(0, Math.min(100, ((v - g.min) / (g.max - g.min)) * 100));
  }
  const fmt = (g: EvidenceGauge) => `${g.value > 0 && g.min < 0 ? '+' : ''}${g.value.toLocaleString($lang === 'en' ? 'en-GB' : 'fr-FR', { minimumFractionDigits: g.decimals ?? 0, maximumFractionDigits: g.decimals ?? 0, useGrouping: false })}${g.unit ? ` ${g.unit}` : ''}`;
  const level = (n: number) => $t(['flag.none', 'flag.yellow', 'flag.vsc', 'flag.sc', 'flag.red'][n] ?? 'flag.none');
  const flagLevel = (f: string) => ({ green: 0, yellow: 1, vsc: 2, sc: 3, red: 4, chequered: 0 })[f] ?? 0;
  const neutralRows = $derived(neutralTable(c.rules, timed));
  const sessionTime = (i: { t: number; lap: number }) => (timed ? fmtClock(i.t) : `${$t('race.lap')} ${i.lap}`);
  const gpName = (year: number, round: number) => (year === c.year ? c.calendar[round]?.name : null) ?? `${year}`;
</script>

{#if inc}
  <div class="scrim" role="presentation" style="top: {top}px" onclick={onClose}></div>
  <div class="dossier" style="top: {top}px" role="dialog" aria-modal="true" aria-label={$t(`inc.type.${inc.type}`)}>
    <header class="dhead">
      <div class="col tight grow">
        <span class="kicker">{$t('dossier.kicker')} · {sessionTime(inc)} · {$t('dossier.corner', { n: inc.corner })}</span>
        <h2>
          {$t(`inc.type.${inc.type}`)}
          <span class="who"><span class="cbar" style="background: {colorOf(inc.a)}"></span>{codeOf(inc.a)}{#if inc.b}<span class="dim"> / </span><span class="cbar" style="background: {colorOf(inc.b)}"></span>{codeOf(inc.b)}{/if}</span>
        </h2>
      </div>
      {#if remaining !== null}<span class="timer mono" class:hot={remaining < 30}>{$t('dossier.timeLeft', { s: remaining })}</span>{/if}
      <button class="btn btn-sm" onclick={onClose}>{$t('dossier.close')}</button>
    </header>

    <div class="dbody">
      <!-- colonne gauche : récit + preuves -->
      <section class="colA">
        <div class="block">
          <span class="card-title">{$t('dossier.what')}</span>
          <ul class="story">
            {#each story as l}<li>{$t(l.key, l.params)}</li>{/each}
          </ul>
        </div>

        {#if inc.type === 'crash'}
          <div class="block">
            <span class="card-title">{$t('ana.ruleTitle')}</span>
            <p class="rule">{$t('ana.rule.crash')}</p>
            <p class="small muted">{$t('crash.why')}</p>
          </div>
        {/if}
        {#if inc.type !== 'crash'}
          <div class="block">
            <div class="pills">
              {#if gl}<button class="pill" class:on={evTab === 'replay'} onclick={() => (evTab = 'replay')}>{$t('ev.replay')}{inc.viewed.replay ? ' ✓' : ''}</button>{/if}
              <button class="pill" class:on={evTab === 'telemetry'} onclick={() => (evTab = 'telemetry')}>{$t('ev.telemetry')}{inc.viewed.telemetry ? ' ✓' : ''}</button>
              <button class="pill" class:on={evTab === 'statements'} onclick={openStatements}>{$t('ev.statements')}{inc.viewed.statements ? ' ✓' : ''}</button>
            </div>
            {#if evTab === 'replay' && gl}
              {#key incidentId}<Replay3D incident={raw} track={s.track} colorA={colorOf(inc.a)} colorB={colorOf(inc.b)} codeA={codeOf(inc.a)} codeB={codeOf(inc.b)} />{/key}
            {:else if evTab === 'replay'}
              <Replay incident={raw} colorA={colorOf(inc.a)} colorB={colorOf(inc.b)} codeA={codeOf(inc.a)} codeB={codeOf(inc.b)} />
            {:else if evTab === 'telemetry'}
              {#if gauges.length}
                <div class="gauges">
                  {#each gauges as g}
                    <div class="g">
                      <div class="row"><span class="grow small">{$t(g.key, { a: codeOf(inc.a), b: codeOf(inc.b) })}</span><strong class="mono">{fmt(g)}</strong></div>
                      <div class="track">
                        {#each g.marks as m}<span class="mk" style="left: {pct(g, m.at)}%"><span class="mkl">{$t(m.key)}</span></span>{/each}
                        <span class="val" style="left: {pct(g, g.value)}%"></span>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="dim small">{$t('dossier.noGauge')}</p>
              {/if}
              {#if inc.evidence.detail && inc.type !== 'collision'}<p class="muted small">{$t(inc.evidence.detail)}</p>{/if}
            {:else}
              {#if inc.evidence.driverStatementA}
                <blockquote><strong>{codeOf(inc.a)} :</strong> {$t(inc.evidence.driverStatementA, { a: codeOf(inc.a), b: codeOf(inc.b) })}</blockquote>
                {#if inc.evidence.driverStatementB}<blockquote><strong>{codeOf(inc.b)} :</strong> {$t(inc.evidence.driverStatementB, { a: codeOf(inc.b), b: codeOf(inc.a) })}</blockquote>{/if}
                <p class="dim small">{$t('dossier.statementsNote')}</p>
              {:else}
                <p class="dim small">{$t('common.loading')}</p>
              {/if}
            {/if}
          </div>

          {#if an && an.readings.length}
            <div class="block">
              <span class="card-title">{$t('ana.readings')}</span>
              <ul class="readings">
                {#each an.readings as r}
                  <li><span>{$t(r.key, { ...r.params, a: codeOf(inc.a), b: codeOf(inc.b) })}</span>{#if r.lean}<span class="lean lean-{r.lean}">{$t(`ana.lean.${r.lean}`, { a: codeOf(inc.a), b: codeOf(inc.b) })}</span>{/if}</li>
                {/each}
              </ul>
            </div>
          {/if}
        {/if}
      </section>

      <!-- colonne droite : règle, guide, décision -->
      <section class="colB">
        {#if inc.type !== 'crash'}
          <div class="block">
            <span class="card-title">{$t('ana.ruleTitle')}</span>
            <p class="rule">{$t(an?.rule ?? `ana.rule.${inc.type}`)}</p>
          </div>

          <div class="block">
            <span class="card-title">{$t('dossier.guide')}</span>
            <table class="guide">
              <tbody>
                {#each guide as g}
                  <tr class:match={match === g.pen} class:sel={pen === g.pen && resp !== 'none'}>
                    <td class="pn">{$t(`pen.${g.pen}`)}</td>
                    <td class="small">{$t(g.key)}{#if match === g.pen}<span class="mtag">{$t('dossier.matches')}</span>{/if}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {#if inc.severity && (inc.type === 'collision')}<p class="small muted">{$t('ana.consequence')} : {$t(`ana.sev.${inc.severity}`)}</p>{/if}
          </div>

          {#if precedents.length}
            <div class="block">
              <span class="card-title">{$t('dossier.precedents')}</span>
              <ul class="prec">
                {#each precedents as p}
                  <li class="small"><span class="dim">{gpName(p.year, p.round)}</span> · {$t(`ana.sev.${p.severity}`)} → <strong>{$t(`pen.${p.penalty}`)}</strong> {p.driverId ? `(${driverName(c, p.driverId)})` : ''}</li>
                {/each}
              </ul>
              <span class="dim small">{$t('dossier.precedentsHelp')}</span>
            </div>
          {/if}

          {#if an?.verdict}
            <div class="verdict"><strong>{$t('ana.verdict')} :</strong> {$t(`ana.verdict.${an.verdict}`, { a: codeOf(inc.a), b: codeOf(inc.b) })}</div>
          {/if}

          {#if inc.status === 'pending'}
            <div class="block decide">
              <span class="card-title">{$t('dossier.step1')}</span>
              <div class="whoBtns">
                <button class="who-b" class:on={resp === 'a'} onclick={() => (resp = 'a')}><span class="cbar" style="background: {colorOf(inc.a)}"></span>{driverName(c, inc.a)}</button>
                {#if inc.b}<button class="who-b" class:on={resp === 'b'} onclick={() => (resp = 'b')}><span class="cbar" style="background: {colorOf(inc.b)}"></span>{driverName(c, inc.b)}</button>{/if}
                <button class="who-b" class:on={resp === 'none'} onclick={() => { resp = 'none'; pen = 'none'; }}>{inc.b ? $t('inc.racing') : $t('inc.noFault')}</button>
              </div>
              {#if resp && resp !== 'none'}
                <span class="card-title">{$t('dossier.step2')}</span>
                <div class="penBtns">
                  {#each ladder(inc.type, c.rules).filter((p) => p !== 'none') as p}
                    <button class="pen-b" class:on={pen === p} onclick={() => (pen = p)}>{$t(`pen.${p}`)}</button>
                  {/each}
                </div>
              {/if}
              {#if preview}
                <p class="preview">{$t(preview.key, preview.params)}{#if licence} {$t('prev.licence', { n: licence.add, total: licence.total })}{/if}</p>
              {/if}
              <div class="row">
                <button class="btn btn-primary grow" disabled={!resp || (resp !== 'none' && !pen)} onclick={() => resp && onValidate(resp, resp === 'none' ? 'none' : pen!)}>
                  {resp ? $t('inc.validate', { p: resp === 'none' ? 'pen.none' : pen ? `pen.${pen}` : '…' }) : $t('dossier.chooseFirst')}
                </button>
                {#if !timed && onDefer}<button class="btn" onclick={onDefer} title={$t('inc.deferHelp')}>{$t('inc.defer')}</button>{/if}
              </div>
            </div>
          {:else if inc.decision}
            <div class="decided">{$t('inc.decided', { p: `pen.${inc.decision.penalty}` })}{inc.decision.responsible !== 'none' ? ` — ${codeOf(inc.decision.responsible === 'a' ? inc.a : inc.b)}` : ''}</div>
          {/if}
        {:else}
          <!-- accident : neutraliser → commissaires → relancer -->
          <div class="block">
            <span class="card-title">{$t('crash.step1')}</span>
            <p class="small muted">{$t('crash.step1Help')}</p>
            <table class="guide">
              <tbody>
                {#each neutralRows as row}
                  {@const isMatch = easyAid && row.detail === inc.evidence.detail}
                  <tr class:match={isMatch}>
                    <td class="small">{$t(row.detail)}{#if isMatch}<span class="mtag">{$t('crash.thisCase')}</span>{/if}</td>
                    <td class="pn"><button class="btn btn-sm" class:btn-primary={isMatch} disabled={inc.status !== 'pending' || flagLevel(live.flag) === row.level} onclick={() => onDeploy(row.level)}>{level(row.level)}</button></td>
                  </tr>
                {/each}
              </tbody>
            </table>
            <span class="small">{$t('crash.current', { f: $t(`flagstate.${live.flag}`) })}</span>
          </div>
          <div class="block">
            <span class="card-title">{$t('crash.step2')}</span>
            {#if inc.status === 'pending' && !inc.recovery}
              {#if (live.flag === 'green' || live.flag === 'yellow') && (inc.neutralisation ?? 0) >= 2}<p class="warnline small">⚠ {$t('inc.marshalsUnsafe')}</p>{/if}
              <button class="btn btn-primary" onclick={onMarshals}>{$t('inc.marshals')}</button>
            {:else if inc.status === 'pending' && inc.recovery}
              <div class="recbar"><span style="width: {Math.min(100, ((live.t - inc.recovery.start) / (inc.recovery.until - inc.recovery.start)) * 100)}%"></span></div>
              <span class="small">{$t('inc.recovering', { s: Math.max(0, Math.ceil(inc.recovery.until - live.t)) })}</span>
            {:else}
              <p class="okline small">✓ {$t('crash.done')}</p>
            {/if}
          </div>
          <div class="block">
            <span class="card-title">{$t('crash.step3')}</span>
            {#if inc.status === 'cleared'}
              <p class="small">{$t('inc.cleared')}</p>
              <button class="btn btn-primary" disabled={live.flag === 'green' || live.flag === 'chequered'} onclick={onRestart}>{$t('race.endNeutral')}</button>
            {:else}
              <p class="dim small">{$t('crash.step3Wait')}</p>
            {/if}
          </div>
        {/if}
      </section>
    </div>
  </div>
{/if}

<style>
  .scrim { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.3); z-index: 18; }
  .dossier { position: fixed; top: 0; right: 0; bottom: 0; width: min(1020px, 78vw); z-index: 19; background: var(--bg2); border-left: 1px solid var(--line2); box-shadow: -20px 0 50px rgba(0, 0, 0, 0.5); display: flex; flex-direction: column; }
  .dhead { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--line); }
  .kicker { font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  h2 { font-size: 20px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  .who { display: inline-flex; align-items: center; gap: 6px; font-family: var(--mono); font-size: 16px; }
  .cbar { display: inline-block; width: 4px; height: 16px; border-radius: 2px; }
  .timer { background: rgba(245, 165, 36, 0.14); color: var(--accent); padding: 6px 10px; border-radius: 8px; font-weight: 700; }
  .timer.hot { background: rgba(229, 72, 77, 0.18); color: #ff8c8f; }
  .tight { gap: 3px; }
  .dbody { flex: 1; overflow: auto; display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 16px; padding: 16px 18px; align-items: start; }
  .colA, .colB { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .block { display: flex; flex-direction: column; gap: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px 14px; }
  .block .card-title { margin: 0; }
  .story { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; font-size: 14px; line-height: 1.45; }
  .small { font-size: 12.5px; }
  .gauges { display: flex; flex-direction: column; gap: 22px; padding: 4px 2px 18px; }
  .g { display: flex; flex-direction: column; gap: 8px; }
  .track { position: relative; height: 10px; background: linear-gradient(90deg, #232a33, #2c3440); border-radius: 5px; }
  .mk { position: absolute; top: -4px; width: 2px; height: 18px; background: #F5D90A; transform: translateX(-1px); }
  .mkl { position: absolute; top: 20px; left: 50%; transform: translateX(-50%); white-space: nowrap; font-size: 10.5px; color: #e9d76b; }
  .val { position: absolute; top: -5px; width: 20px; height: 20px; border-radius: 50%; background: var(--accent); border: 3px solid #0e1116; transform: translateX(-10px); box-shadow: 0 0 0 2px var(--accent); }
  blockquote { margin: 0; padding: 8px 10px; border-left: 3px solid var(--accent); background: var(--panel2); border-radius: 0 8px 8px 0; font-size: 13px; }
  .readings { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .readings li { display: flex; gap: 8px; justify-content: space-between; align-items: flex-start; font-size: 13px; background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  .lean { flex-shrink: 0; font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: 4px; white-space: nowrap; }
  .lean-a, .lean-b { color: #ffb4a8; background: rgba(229, 72, 77, 0.16); }
  .lean-none { color: #b8e6c9; background: rgba(48, 164, 108, 0.16); }
  .rule { margin: 0; font-size: 13.5px; line-height: 1.5; color: #d3dae2; }
  table.guide { width: 100%; border-collapse: collapse; }
  table.guide td { padding: 6px 6px; border-bottom: 1px solid #222a33; vertical-align: top; }
  table.guide tr.match td { background: rgba(245, 165, 36, 0.09); }
  table.guide tr.sel td { box-shadow: inset 0 0 0 1px var(--accent); }
  .pn { font-weight: 700; white-space: nowrap; font-size: 13px; width: 1%; }
  .mtag { margin-left: 6px; font-size: 10.5px; font-weight: 700; color: var(--accent); white-space: nowrap; }
  .prec { margin: 0; padding-left: 16px; display: flex; flex-direction: column; gap: 4px; }
  .verdict { font-size: 13.5px; background: rgba(62, 142, 247, 0.12); border: 1px solid rgba(62, 142, 247, 0.45); border-radius: 10px; padding: 10px 12px; }
  .decide { border-color: var(--accent); position: sticky; bottom: 0; z-index: 2; box-shadow: 0 -12px 24px rgba(10, 13, 18, 0.85); }
  .whoBtns, .penBtns { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
  .who-b, .pen-b { min-height: 42px; border-radius: 8px; border: 1px solid var(--line2); background: var(--panel2); display: inline-flex; align-items: center; justify-content: center; gap: 8px; font-size: 13.5px; font-weight: 600; padding: 0 10px; }
  .who-b.on, .pen-b.on { border: 2px solid var(--accent); background: rgba(245, 165, 36, 0.14); }
  .preview { margin: 0; font-size: 13px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; }
  .decided { color: var(--green); font-weight: 700; background: rgba(48, 164, 108, 0.12); border-radius: 10px; padding: 10px 12px; }
  .warnline { color: var(--red); margin: 0; }
  .okline { color: var(--green); margin: 0; }
  .recbar { height: 8px; background: var(--panel2); border-radius: 4px; overflow: hidden; }
  .recbar span { display: block; height: 100%; background: var(--accent); }
  @media (max-width: 900px) {
    .dossier { width: 100vw; top: 0 !important; z-index: 45; }
    .scrim { top: 0 !important; z-index: 44; }
    .dbody { grid-template-columns: minmax(0, 1fr); padding: 12px; }
  }
</style>
