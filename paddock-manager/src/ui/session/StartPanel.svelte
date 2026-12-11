<script lang="ts">
  // Procédure de départ : grille, tour de formation, feux rouges, extinction.
  import type { Session } from '../../engine/session';
  import type { Difficulty } from '../../types';
  import { t } from '../../i18n';

  let { session, frame, difficulty, onStart, showGrid = true }: { session: Session; frame: number; difficulty: Difficulty; onStart: (mode: 'standing' | 'sc') => void; showGrid?: boolean } = $props();

  const advise = difficulty === 'exploration' || difficulty === 'facile' || difficulty === 'moyen';
  const st = $derived.by(() => {
    void frame;
    const lead = session.cars.find((c) => c.gridPos === 0);
    const progress = lead && session.startPhase === 'formation' ? Math.min(1, Math.max(0, (lead.dist - lead.slot + (lead.formDone ? 1 : 0)) / 1)) : 0;
    return { phase: session.startPhase, lights: session.lights, rain: session.rain, n: session.cars.filter((c) => c.status === 'run').length, progress, extra: session.formationLaps > 1 };
  });
  let goFlash = $state(false);
  let lastPhase = session.startPhase;
  $effect(() => {
    if (lastPhase === 'lights' && st.phase === 'racing') { goFlash = true; setTimeout(() => (goFlash = false), 1400); }
    lastPhase = st.phase;
  });
</script>

{#if st.phase === 'grid' && showGrid}
  <div class="sp card">
    <span class="card-title">{$t('start.title')}</span>
    <ul class="check">
      <li>✓ {$t('start.gridFormed', { n: st.n })}</li>
      <li>{st.rain > 0.5 ? '🌧' : '☀'} {st.rain > 0.5 ? $t('start.wet') : st.rain > 0.2 ? $t('start.damp') : $t('start.dry')}</li>
      <li class="dim">{$t('start.procedure')}</li>
    </ul>
    {#if st.rain > 0.5 && advise}<p class="advice">{$t('start.adviceSc')}</p>{/if}
    <div class="row wrap">
      <button class="btn btn-primary" onclick={() => onStart('standing')}>{$t('start.launch')}</button>
      <button class="btn" onclick={() => onStart('sc')}>{$t('start.launchSc')}</button>
    </div>
    <p class="dim small">{$t('start.help')}</p>
  </div>
{:else if st.phase === 'formation'}
  <div class="sp card slim">
    <span class="card-title">{st.extra ? $t('start.extraFormation') : $t('start.formation')}</span>
    <div class="bar"><div style="width: {st.progress * 100}%; background: var(--accent)"></div></div>
    <span class="small muted">{$t('start.formationHelp')}</span>
  </div>
{:else if st.phase === 'lights'}
  <div class="lights" role="img" aria-label="{st.lights}/5">
    {#each [0, 1, 2, 3, 4] as i}
      <div class="col1"><span class="lamp" class:on={st.lights > i}></span><span class="lamp" class:on={st.lights > i}></span></div>
    {/each}
  </div>
{/if}
{#if goFlash}<div class="go">{$t('start.go')}</div>{/if}

<style>
  .sp { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(420px, 92%); z-index: 6; display: flex; flex-direction: column; gap: 10px; background: rgba(22, 27, 34, 0.96); box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5); }
  .sp.slim { top: auto; bottom: 16px; transform: translateX(-50%); }
  .check { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; font-size: 14px; }
  .advice { margin: 0; background: rgba(62, 142, 247, 0.12); border: 1px solid rgba(62, 142, 247, 0.4); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
  .small { font-size: 12px; margin: 0; }
  .lights { position: absolute; left: 50%; top: 18px; transform: translateX(-50%); z-index: 6; display: flex; gap: 10px; background: #0b0d10; border: 2px solid #2a2f36; border-radius: 10px; padding: 10px 14px; box-shadow: 0 10px 30px rgba(0, 0, 0, 0.6); }
  .col1 { display: flex; flex-direction: column; gap: 6px; }
  .lamp { width: 30px; height: 30px; border-radius: 50%; background: #2a1414; border: 2px solid #3a2020; }
  .lamp.on { background: radial-gradient(circle at 40% 35%, #ff6b6b, #e5202a 60%, #8a0d12); border-color: #ff4d4d; box-shadow: 0 0 18px rgba(255, 40, 40, 0.8); }
  .go { position: absolute; left: 50%; top: 40%; transform: translate(-50%, -50%); z-index: 7; font-family: var(--display); font-size: 54px; font-weight: 800; color: #fff; text-shadow: 0 4px 24px rgba(48, 164, 108, 0.9); letter-spacing: 0.04em; pointer-events: none; animation: pop 1.4s ease-out forwards; }
  @keyframes pop { 0% { opacity: 0; transform: translate(-50%, -50%) scale(0.7); } 15% { opacity: 1; transform: translate(-50%, -50%) scale(1.05); } 80% { opacity: 1; } 100% { opacity: 0; transform: translate(-50%, -50%) scale(1); } }
</style>
