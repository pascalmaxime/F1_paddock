<script lang="ts">
  // « Analyse des commissaires » : règle de référence, barème, lecture des preuves et avis,
  // de plus en plus discrets à mesure que la difficulté monte.
  import type { Difficulty, Incident } from '../../types';
  import { analyse } from '../../engine/analysis';
  import { t } from '../../i18n';

  let { incident, codeA, codeB, difficulty }: { incident: Incident; codeA: string; codeB: string; difficulty: Difficulty } = $props();
  const an = $derived(analyse(incident, difficulty));
  const P = $derived({ a: codeA, b: codeB });
  const leanLabel = (l: string | null) => (l ? $t(`ana.lean.${l}`, P) : '');
</script>

<section class="ana">
  <span class="card-title">{$t('ana.title')}</span>
  <p class="rule"><strong>{$t('ana.ruleTitle')} :</strong> {$t(an.rule)}</p>
  <p class="small muted"><strong>{$t('ana.scaleTitle')} :</strong> {$t(an.scale)}</p>
  {#if an.consequence}<p class="small"><strong>{$t('ana.consequence')} :</strong> {$t(an.consequence)}</p>{/if}

  {#if an.readings.length}
    <span class="sub">{$t('ana.readings')}</span>
    <ul>
      {#each an.readings as r}
        <li>
          <span>{$t(r.key, { ...r.params, ...P })}</span>
          {#if r.lean}<span class="lean lean-{r.lean}">{leanLabel(r.lean)}</span>{/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="small dim">{$t('ana.rawHelp', { d: $t(`diff.${difficulty}`) })}</p>
  {/if}

  {#if an.verdict}
    <div class="verdict">
      <strong>{$t('ana.verdict')} :</strong> {$t(`ana.verdict.${an.verdict}`, P)}
      {#if an.suggested}<span class="dim"> · {$t('ana.suggested', { p: $t(`pen.${an.suggested}`) })}</span>{/if}
    </div>
  {/if}
</section>

<style>
  .ana { display: flex; flex-direction: column; gap: 6px; border-top: 1px solid var(--line); padding-top: 10px; }
  .rule { margin: 0; font-size: 12.5px; line-height: 1.5; color: #c9d1da; }
  p { margin: 0; }
  .small { font-size: 12px; }
  .sub { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--dim); margin-top: 4px; }
  ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  li { display: flex; gap: 8px; align-items: flex-start; justify-content: space-between; font-size: 12.5px; line-height: 1.45; background: var(--panel2); border-radius: 6px; padding: 6px 8px; }
  .lean { flex-shrink: 0; font-size: 11px; font-weight: 700; padding: 2px 6px; border-radius: 4px; white-space: nowrap; }
  .lean-a, .lean-b { color: #ffb4a8; background: rgba(229, 72, 77, 0.16); }
  .lean-none { color: #b8e6c9; background: rgba(48, 164, 108, 0.16); }
  .verdict { font-size: 13px; background: rgba(245, 165, 36, 0.12); border: 1px solid rgba(245, 165, 36, 0.4); border-radius: 8px; padding: 8px 10px; }
</style>
