<script lang="ts">
  import { onMount } from 'svelte';
  import { screen, career, showToast, newMode } from '../stores';
  import { t } from '../i18n';
  import { storage, type SaveMeta } from '../lib/storage';
  import { sfx } from '../lib/sound';
  import { migrateCareer } from '../world/career';

  let saves: SaveMeta[] = $state([]);
  const portal = typeof window !== 'undefined' ? window.PADDOCK?.portal : undefined;
  onMount(async () => {
    try { saves = await storage.list(); } catch { saves = []; }
  });

  async function continueLast() {
    sfx.click();
    const c = saves[0] ? await storage.load(saves[0].id) : null;
    if (!c) { showToast($t('load.error'), 'err'); return; }
    career.set(migrateCareer(c));
    screen.set(c.fired ? 'fired' : 'hub');
  }
</script>

<main class="menu">
  {#if portal}<a class="portal" href={portal}>{$t('menu.portal')}</a>{/if}
  <header class="brand">
    <span class="kicker">{$t('menu.kicker')}</span>
    <h1>Paddock Manager</h1>
    <span class="rule" aria-hidden="true"></span>
  </header>

  <section class="modes" aria-label={$t('menu.chooseMode')}>
    <button class="mode main" onclick={() => { sfx.click(); newMode.set('director'); screen.set('new'); }}>
      <span class="mode-kicker">{$t('menu.v1')}</span>
      <span class="mode-title">{$t('menu.director')}</span>
      <span class="mode-desc">{$t('menu.directorDesc')}</span>
    </button>
    <button class="mode main" onclick={() => { sfx.click(); newMode.set('manager'); screen.set('new'); }}>
      <span class="mode-kicker">{$t('menu.new')}</span>
      <span class="mode-title">{$t('menu.manager')}</span>
      <span class="mode-desc">{$t('menu.managerDesc2')}</span>
    </button>
    <button class="mode main" onclick={() => { sfx.click(); newMode.set('pilot'); screen.set('new'); }}>
      <span class="mode-kicker">{$t('menu.new')}</span>
      <span class="mode-title">{$t('menu.driver')}</span>
      <span class="mode-desc">{$t('menu.driverDesc2')}</span>
    </button>
  </section>

  <nav class="actions">
    <button class="btn btn-primary" disabled={!saves.length} onclick={continueLast}>{$t('menu.continue')}</button>
    <button class="btn" onclick={() => screen.set('load')}>{$t('menu.load')}</button>
    <button class="btn" onclick={() => screen.set('options')}>{$t('menu.options')}</button>
  </nav>
  {#if saves[0]}
    <p class="dim last">{$t('menu.lastSave', { name: saves[0].name, year: saves[0].summary.year })}</p>
  {/if}
</main>

<style>
  .portal { position: absolute; top: 16px; left: 16px; color: var(--muted); font-size: 13px; text-decoration: none; }
  .portal:hover { color: var(--text); }
  .menu { position: relative; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 36px; padding: 32px 20px; background: radial-gradient(1200px 600px at 50% -10%, rgba(245, 165, 36, 0.08), transparent 60%); }
  .brand { text-align: center; display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .kicker { font-size: 12px; letter-spacing: 0.2em; color: var(--dim); }
  .brand h1 { font-size: clamp(36px, 7vw, 64px); letter-spacing: -0.01em; }
  .rule { width: 80px; height: 3px; background: var(--accent); border-radius: 2px; }
  .modes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; width: min(980px, 100%); }
  .mode { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; text-align: left; padding: 22px; border-radius: 14px; border: 1px solid var(--line); background: var(--panel); min-height: 170px; }
  .mode.main { border: 2px solid var(--accent); background: linear-gradient(180deg, rgba(245, 165, 36, 0.1), var(--panel)); }
  .mode.main:hover { background: linear-gradient(180deg, rgba(245, 165, 36, 0.16), var(--panel)); }
  .mode.off { opacity: 0.5; }
  .mode-kicker { font-size: 11px; font-weight: 700; letter-spacing: 0.1em; color: var(--accent); text-transform: uppercase; }
  .mode.off .mode-kicker { color: var(--dim); }
  .mode-title { font-family: var(--display); font-size: 24px; font-weight: 700; }
  .mode-desc { color: var(--muted); line-height: 1.45; }
  .actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
  .actions .btn { min-width: 160px; }
  .last { margin: -20px 0 0; font-size: 13px; }
  @media (max-width: 760px) { .modes { grid-template-columns: minmax(0, 1fr); } .mode { min-height: 0; } }
</style>
