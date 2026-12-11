<script lang="ts">
  import { screen, settings, career } from '../stores';
  import { t } from '../i18n';
  import { sfx } from '../lib/sound';

  const back = () => screen.set($career ? 'hub' : 'menu');
</script>

<main class="screen-center">
  <div class="card col opt">
    <h1>{$t('options.title')}</h1>
    <div class="col">
      <span class="card-title">{$t('options.language')}</span>
      <div class="pills">
        <button class="pill" class:on={$settings.lang === 'fr'} onclick={() => ($settings.lang = 'fr')}>Français</button>
        <button class="pill" class:on={$settings.lang === 'en'} onclick={() => ($settings.lang = 'en')}>English</button>
      </div>
    </div>
    <label>
      {$t('options.volume')} — {Math.round($settings.volume * 100)} %
      <input type="range" min="0" max="1" step="0.05" bind:value={$settings.volume} onchange={() => sfx.incident()} />
    </label>
    <div class="col">
      <span class="card-title">{$t('options.practice')}</span>
      <div class="pills">
        <button class="pill" class:on={$settings.simulatePractice} onclick={() => ($settings.simulatePractice = true)}>{$t('options.practiceSim')}</button>
        <button class="pill" class:on={!$settings.simulatePractice} onclick={() => ($settings.simulatePractice = false)}>{$t('options.practicePlay')}</button>
      </div>
    </div>
    <div class="col">
      <span class="card-title">{$t('options.speed')}</span>
      <div class="pills">
        {#each [1, 4, 16] as s}
          <button class="pill" class:on={$settings.defaultSpeed === s} onclick={() => ($settings.defaultSpeed = s)}>x{s}</button>
        {/each}
      </div>
    </div>
    <button class="btn btn-primary" onclick={back}>{$t('common.back')}</button>
  </div>
</main>

<style>
  .opt { width: min(460px, 100%); gap: 20px; }
</style>
