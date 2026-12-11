<script lang="ts">
  import { onMount } from 'svelte';
  import { screen, toast, career } from './stores';
  import { afterRace, seasonOver } from './world/career';
  import { t } from './i18n';
  import { loadIndex, loadCircuits } from './world/data';
  import Menu from './ui/Menu.svelte';
  import Options from './ui/Options.svelte';
  import LoadGame from './ui/LoadGame.svelte';
  import NewCareer from './ui/NewCareer.svelte';
  import Hub from './ui/hub/Hub.svelte';
  import Weekend from './ui/Weekend.svelte';
  import SessionView from './ui/session/SessionView.svelte';
  import ManagerSession from './ui/manager/ManagerSession.svelte';
  import PilotSession from './ui/pilot/PilotSession.svelte';
  import { isManager } from './world/manager';
  import { isPilot } from './world/pilot';
  import SeasonEnd from './ui/SeasonEnd.svelte';
  import Planner from './ui/Planner.svelte';
  import Fired from './ui/Fired.svelte';

  // outil de test : ?debug expose quelques accès dans la console
  if (typeof location !== 'undefined' && location.search.includes('debug')) (window as unknown as { __pm: unknown }).__pm = { career, screen, afterRace, seasonOver };

  onMount(async () => {
    const index = await loadIndex();
    if (!index || !index.years?.length) {
      screen.set('nodata');
      return;
    }
    try {
      await loadCircuits();
      screen.set('menu');
    } catch {
      screen.set('nodata');
    }
  });
</script>

{#if $screen === 'loading'}
  <div class="screen-center"><p class="muted">{$t('common.loading')}</p></div>
{:else if $screen === 'nodata'}
  <div class="screen-center">
    <div class="card nodata">
      <h1>{$t('nodata.title')}</h1>
      <p class="muted">{$t('nodata.body')}</p>
      <pre>npm run data</pre>
      <p class="dim">{$t('nodata.after')}</p>
    </div>
  </div>
{:else if $screen === 'menu'}
  <Menu />
{:else if $screen === 'options'}
  <Options />
{:else if $screen === 'load'}
  <LoadGame />
{:else if $screen === 'new'}
  <NewCareer />
{:else if $screen === 'hub'}
  <Hub />
{:else if $screen === 'weekend'}
  <Weekend />
{:else if $screen === 'session' && isManager($career)}
  <ManagerSession />
{:else if $screen === 'session' && isPilot($career)}
  <PilotSession />
{:else if $screen === 'session'}
  <SessionView />
{:else if $screen === 'seasonEnd'}
  <SeasonEnd />
{:else if $screen === 'planner'}
  <Planner />
{:else if $screen === 'fired'}
  <Fired />
{/if}

{#if $toast}
  <div class="toast" class:err={$toast.tone === 'err'} role="status">{$toast.text}</div>
{/if}

<style>
  .nodata { max-width: 520px; display: flex; flex-direction: column; gap: 12px; }
  pre { background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; font-family: var(--mono); color: var(--accent); margin: 0; }
</style>
