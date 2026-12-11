<script lang="ts">
  import { career, touch, hubSection, saveCareer, type HubSection } from '../../stores';
  import { t } from '../../i18n';
  import { chooseMail } from '../../world/mails';
  import { MAIL_HANDLERS } from '../../world/actions';
  import { isManager } from '../../world/manager';
  import { initials } from '../../lib/util';
  import type { Mail } from '../../types';
  import { sfx } from '../../lib/sound';

  const c = $derived($career!);
  let filter: 'all' | Mail['kind'] = $state('all');
  let selectedId: string | null = $state(null);
  const FILTERS: ('all' | Mail['kind'])[] = $derived(isManager(c) || c.mode === 'pilot' ? ['all', 'team', 'internal', 'media', 'fia'] : ['all', 'fia', 'team', 'driver', 'media', 'promoter']);
  const list = $derived(c.mails.filter((m) => filter === 'all' || m.kind === filter));
  const selected = $derived(c.mails.find((m) => m.id === selectedId) ?? list[0]);
  const tc = (id?: string) => (id ? c.teams[id]?.color ?? '#888' : 'var(--line2)');
  const KIND_COLOR: Record<string, string> = { fia: 'var(--blue)', team: 'var(--accent)', driver: 'var(--purple)', media: 'var(--cyan)', promoter: 'var(--green)', internal: 'var(--dim)' };

  $effect(() => {
    if (selected && !selected.read) {
      selected.read = true;
      touch();
    }
  });

  function choose(m: Mail, id: string) {
    if (chooseMail(c, m.id, id, MAIL_HANDLERS)) {
      sfx.decision();
      touch();
      void saveCareer();
    }
  }
  const expired = (m: Mail) => m.expiresRound !== undefined && m.year === c.year && c.round > m.expiresRound && !m.chosen;
</script>

<div class="mails">
  <section class="card list" aria-label={$t('mails.inbox')}>
    <div class="pills filters" role="group" aria-label={$t('mails.filter')}>
      {#each FILTERS as f}
        <button class="pill" class:on={filter === f} onclick={() => (filter = f)}>{$t(`mails.kind.${f}`)}</button>
      {/each}
    </div>
    <div class="items">
      {#each list as m (m.id)}
        <button class="item" class:on={selected?.id === m.id} onclick={() => (selectedId = m.id)}>
          <span class="avatar" style="border-color: {m.teamId ? tc(m.teamId) : KIND_COLOR[m.kind]}">{initials(m.from)}</span>
          <span class="col tight grow">
            <span class="row"><span class="from" class:unread={!m.read}>{m.from}</span><span class="dim when">{m.year} · {$t('mails.round', { n: m.round + 1 })}</span></span>
            <span class="muted subj">{$t(m.subjectKey, m.params)}</span>
            <span class="row">
              <span class="tag" style="color: {KIND_COLOR[m.kind]}">{$t(`mails.kind.${m.kind}`)}</span>
              {#if m.choices && !m.chosen && !expired(m)}<span class="tag" style="color: var(--accent)">{$t('mails.choiceNeeded')}</span>{/if}
            </span>
          </span>
        </button>
      {:else}
        <p class="dim pad">{$t('mails.empty')}</p>
      {/each}
    </div>
  </section>

  {#if selected}
    <article class="card open">
      <div class="row">
        <span class="avatar big" style="border-color: {selected.teamId ? tc(selected.teamId) : KIND_COLOR[selected.kind]}">{initials(selected.from)}</span>
        <div class="col tight">
          <strong>{selected.from}</strong>
          <span class="dim">{$t(selected.fromRole)}{selected.teamId && c.teams[selected.teamId] ? ` · ${c.teams[selected.teamId].name}` : ''}</span>
        </div>
      </div>
      <h2>{$t(selected.subjectKey, selected.params)}</h2>
      <p class="body">{$t(selected.bodyKey, selected.params)}</p>
      {#if selected.action?.type === 'offer'}
        {@const o = c.offers.find((x) => x.id === selected.action?.data?.offerId)}
        {#if o}
          <div class="facts">
            <div><span class="dim">{$t('offer.fee')}</span><strong style="color: var(--green)">{o.fee} M$ / {$t('offer.year')}</strong></div>
            <div><span class="dim">{$t('offer.duration')}</span><strong>{o.years} {$t('offer.years')} · {o.forYear}–{o.forYear + o.years - 1}</strong></div>
            <div><span class="dim">{$t('offer.works')}</span><strong style="color: {o.works ? 'var(--accent)' : 'var(--green)'}">{o.works ? $t('offer.worksN', { n: o.works }) : $t('offer.ready')}</strong></div>
            <div><span class="dim">{$t('offer.status')}</span><strong>{$t(`offer.st.${o.status}`)}</strong></div>
          </div>
        {/if}
      {/if}
      {#if selected.choices}
        <div class="choices">
          {#if selected.chosen}
            <span class="tag" style="color: var(--green)">{$t('mails.chosen', { c: selected.choices.find((x) => x.id === selected.chosen)?.labelKey ?? '' })}</span>
          {:else if expired(selected)}
            <span class="tag" style="color: var(--red)">{$t('mails.expired')}</span>
          {:else}
            {#each selected.choices as ch, i}
              <button class={i === 0 ? 'btn btn-primary' : 'btn'} onclick={() => choose(selected, ch.id)}>{$t(ch.labelKey)}</button>
            {/each}
          {/if}
        </div>
      {/if}
      {#if selected.action?.type === 'goto'}
        {@const target = String(selected.action?.data?.screen ?? 'complaints')}
        <button class="btn" onclick={() => hubSection.set(target as HubSection)}>{$t(target === 'market' || target === 'pmarket' ? 'mails.openMarket' : target === 'pteam' ? 'mails.openTeam' : 'mails.openComplaints')}</button>
      {/if}
    </article>
  {/if}
</div>

<style>
  .mails { display: grid; grid-template-columns: 420px minmax(0, 1fr); gap: 16px; align-items: start; }
  .list { padding: 12px 0; display: flex; flex-direction: column; gap: 8px; max-height: calc(100vh - 200px); }
  .filters { padding: 0 12px; }
  .items { overflow: auto; }
  .item { display: flex; gap: 12px; width: 100%; text-align: left; padding: 10px 14px; border: 0; border-top: 1px solid #1f262f; background: transparent; }
  .item.on { background: var(--panel2); box-shadow: inset 3px 0 0 var(--accent); }
  .tight { gap: 3px; }
  .item .grow { min-width: 0; }
  .from { font-size: 13px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .from.unread { color: #fff; font-weight: 700; }
  .when { font-size: 11px; margin-left: auto; white-space: nowrap; }
  .subj { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pad { padding: 0 14px; }
  .open { display: flex; flex-direction: column; gap: 14px; }
  .avatar.big { width: 44px; height: 44px; font-size: 14px; }
  .body { margin: 0; line-height: 1.6; color: #c9d1da; white-space: pre-line; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; }
  .facts > div { background: var(--panel2); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; }
  .choices { display: flex; gap: 10px; flex-wrap: wrap; border-top: 1px solid var(--line); padding-top: 14px; }
  @media (max-width: 900px) { .mails { grid-template-columns: minmax(0, 1fr); } .list { max-height: 50vh; } }
</style>
