<script lang="ts">
  import { onMount } from 'svelte';
  import { screen, career, showToast } from '../stores';
  import { t } from '../i18n';
  import { storage, type SaveMeta } from '../lib/storage';
  import { migrateCareer } from '../world/career';

  let saves: SaveMeta[] = $state([]);
  let loading = $state(true);
  onMount(refresh);

  async function refresh() {
    loading = true;
    try { saves = await storage.list(); } catch { saves = []; }
    loading = false;
  }
  async function open(id: string) {
    const c = await storage.load(id);
    if (!c) { showToast($t('load.error'), 'err'); return; }
    career.set(migrateCareer(c));
    screen.set(c.fired ? 'fired' : 'hub');
  }
  async function remove(s: SaveMeta) {
    if (!confirm($t('load.confirmDelete', { name: s.name }))) return;
    await storage.remove(s.id);
    await refresh();
  }
</script>

<main class="screen-center">
  <div class="card col box">
    <div class="row"><h1>{$t('load.title')}</h1><button class="btn btn-sm right" onclick={() => screen.set('menu')}>{$t('common.back')}</button></div>
    <p class="dim">{storage.remote() ? $t('load.remote') : $t('load.local')}</p>
    {#if loading}
      <p class="muted">{$t('common.loading')}</p>
    {:else if !saves.length}
      <p class="muted">{$t('load.empty')}</p>
    {:else}
      <ul class="list">
        {#each saves as s (s.id)}
          <li class="item">
            <button class="open" onclick={() => open(s.id)}>
              <strong>{s.name}</strong>
              <span class="dim">{$t('load.summary', { year: s.summary.year, round: s.summary.round + 1, diff: `diff.${s.summary.difficulty}` })} · {new Date(s.updatedAt).toLocaleString()}</span>
            </button>
            <button class="btn btn-sm btn-danger" onclick={() => remove(s)} aria-label={$t('load.delete', { name: s.name })}>{$t('common.delete')}</button>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</main>

<style>
  .box { width: min(640px, 100%); }
  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .item { display: flex; gap: 10px; align-items: center; }
  .open { flex: 1; text-align: left; display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; border-radius: 8px; border: 1px solid var(--line); background: var(--panel2); }
  .open:hover { border-color: var(--accent); }
</style>
