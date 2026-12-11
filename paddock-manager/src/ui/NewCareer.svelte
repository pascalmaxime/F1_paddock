<script lang="ts">
  import { onMount } from 'svelte';
  import { screen, career, settings, showToast, saveCareer, newMode } from '../stores';
  import { t } from '../i18n';
  import { loadIndex, loadSeason } from '../world/data';
  import { newCareer } from '../world/career';
  import { rulesFor } from '../world/rules';
  import { fiaPresident, NATIONALITY_NAMES, teamColor, tierOf, PRINCIPALS_2026 } from '../world/meta';
  import { budgetFor, costCapFor, startingCote } from '../world/manager';
  import { buildFeederWorld, seriesName, SERIES_COLOR } from '../world/feeder';
  import { PROFILES, ATTRS, startingAttrs, startingPilotCote, pilotSkill } from '../world/pilot';
  import type { Background, DataSeason, Difficulty, PilotProfile, SeriesId } from '../types';
  import { sfx } from '../lib/sound';

  let step = $state(1);
  let years: number[] = $state([]);
  let year = $state(2026);
  let info: DataSeason | null = $state(null);
  let prevChampion = $state('');
  let difficulty: Difficulty = $state('moyen');
  let first = $state('');
  let last = $state('');
  let nationality = $state(0);
  let age = $state(42);
  let avatar = $state(0);
  let background: Background = $state('commissaire');
  let style = $state(50);
  let busy = $state(false);
  const pilot = $newMode === 'pilot';
  /** manager et pilote choisissent une écurie (le pilote, son premier baquet) */
  const manager = $newMode === 'manager' || pilot;
  let teamId = $state('');
  /** mode Manager : F1, ou une écurie de F2 / F3 pour faire ses armes ; mode Pilote : F3 par défaut */
  let series: SeriesId = $state(pilot ? 'f3' : 'f1');
  const feederWorld = $derived(series !== 'f1' ? buildFeederWorld(year) : null);
  const STEPS = pilot ? ['new.step.year', 'new.step.seat', 'new.step.difficulty', 'new.step.driver'] : manager ? ['new.step.year', 'new.step.team', 'new.step.difficulty', 'new.step.character'] : ['new.step.year', 'new.step.difficulty', 'new.step.character'];
  // numéro d'étape « logique » : 1 année, 2 écurie (manager), 3 difficulté, 4 personnage
  const view = $derived(manager ? step : step === 1 ? 1 : step + 1);
  // ---- mode Pilote : numéro, profil, âge selon la série
  let number = $state(27);
  let profile: PilotProfile = $state('talent');
  if (pilot) { age = 17; background = 'pilote'; }
  $effect(() => { if (pilot) age = series === 'f1' ? 21 : series === 'f2' ? 19 : 17; });
  const preview = $derived(startingAttrs(series, profile, difficulty));

  /** écuries de l'année : note moyenne, rang, pilotes du premier GP, budget estimé */
  const teamCards = $derived.by(() => {
    if (feederWorld) {
      const fw = feederWorld;
      const ts = fw.teams.filter((x) => x.series === series);
      const skill = (id: string) => { const ds = (fw.lineup[id] ?? []).map((d) => fw.drivers.find((x) => x.id === d)?.skill ?? 65); return ds.reduce((a, b) => a + b, 0) / Math.max(1, ds.length); };
      const ranked = [...ts].sort((a, b) => b.rating + skill(b.id) * 0.5 - (a.rating + skill(a.id) * 0.5));
      return ranked.map((tm, i) => ({
        id: tm.id, name: tm.name, color: tm.color, tier: tm.tier, rank: i + 1, rating: Math.round(tm.rating),
        principal: tm.principal as string | undefined,
        drivers: (fw.lineup[tm.id] ?? []).map((d) => fw.drivers.find((x) => x.id === d)).filter(Boolean).map((d) => `${d!.first} ${d!.last}`),
        budget: budgetFor(tm, year), prestige: tm.prestige ?? 50,
        out: (() => { const ds = (fw.lineup[tm.id] ?? []).map((d) => fw.drivers.find((x) => x.id === d)).filter(Boolean); const w = [...ds].sort((a, b) => a!.skill - b!.skill)[0]; return w ? `${w.first} ${w.last}` : ''; })()
      }));
    }
    if (!info) return [];
    const avg = (id: string) => { const p = info!.perf[id] ?? [70]; return p.reduce((a, b) => a + b, 0) / p.length; };
    const first = info.entries[String(info.races[0]?.round ?? 1)] ?? Object.values(info.entries)[0] ?? [];
    const strength = (id: string) => { const ds = first.filter((e) => e.teamId === id).map((e) => info!.skill[e.driverId] ?? 75); return avg(id) + (ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : 75) * 0.5; };
    const ranked = [...info.teams].sort((a, b) => strength(b.id) - strength(a.id));
    return ranked.map((tm, i) => {
      const finances = Math.max(25, Math.min(95, Math.round(avg(tm.id) * 0.8)));
      const drivers = first.filter((e) => e.teamId === tm.id).map((e) => info!.drivers.find((d) => d.id === e.driverId)).filter(Boolean).map((d) => `${d!.first} ${d!.last}`);
      const weakest = [...first.filter((e) => e.teamId === tm.id)].sort((a, b) => (info!.skill[a.driverId] ?? 75) - (info!.skill[b.driverId] ?? 75))[0];
      const wd = weakest ? info!.drivers.find((d) => d.id === weakest.driverId) : undefined;
      return {
        id: tm.id, name: tm.name, color: teamColor(tm.id), tier: tierOf(tm.id), rank: i + 1, rating: Math.round(avg(tm.id)),
        principal: year >= 2026 ? PRINCIPALS_2026[tm.id] : undefined, drivers,
        budget: budgetFor({ finances } as never, year), prestige: 0, out: wd ? `${wd.first} ${wd.last}` : ''
      };
    });
  });
  $effect(() => { if (manager && teamCards.length && !teamCards.some((x) => x.id === teamId)) teamId = teamCards[Math.min(teamCards.length - 1, 5)].id; });
  const pickedTeam = $derived(teamCards.find((x) => x.id === teamId));

  const DIFFS: Difficulty[] = ['exploration', 'facile', 'moyen', 'difficile', 'realite'];
  const BGS: Background[] = ['pilote', 'commissaire', 'juriste', 'ingenieur'];
  const AVATAR_COLORS = ['#F5A524', '#22D3EE', '#A78BFA', '#30A46C', '#E5484D', '#3E8EF7'];

  onMount(async () => {
    const idx = await loadIndex();
    years = idx?.years ?? [];
    year = years.includes(2026) ? 2026 : years[years.length - 1] ?? 2026;
    await pickYear(year);
  });

  async function pickYear(y: number) {
    year = y;
    info = await loadSeason(y);
    prevChampion = '';
    const prev = await loadSeason(y - 1);
    if (prev) {
      const pts: Record<string, number> = {};
      for (const r of prev.races) for (const res of r.results ?? []) pts[res.driverId] = (pts[res.driverId] ?? 0) + res.points;
      const best = Object.entries(pts).sort((a, b) => b[1] - a[1])[0];
      const d = best && prev.drivers.find((x) => x.id === best[0]);
      if (d) prevChampion = `${d.first} ${d.last}`;
    }
  }

  function novelties(y: number): string[] {
    const r = rulesFor(y), p = rulesFor(y - 1);
    const out: string[] = [];
    if (r.timePenalties && !p.timePenalties) out.push('new.rule.timePenalties');
    if (r.vsc && !p.vsc) out.push('new.rule.vsc');
    if (r.sprint && !p.sprint) out.push('new.rule.sprint');
    if (!r.refuelling && p.refuelling) out.push('new.rule.noRefuel');
    if (r.drs && !p.drs) out.push('new.rule.drs');
    if (r.licencePoints && !p.licencePoints) out.push('new.rule.licence');
    if (y === 2026) out.push('new.rule.2026');
    if (y === 2022) out.push('new.rule.2022');
    return out;
  }

  const eraDifficulty = (y: number) => (y < 2014 ? 'new.era.old' : y < 2021 ? 'new.era.mid' : 'new.era.modern');

  async function start() {
    if (!first.trim() || !last.trim()) { showToast($t('new.nameRequired'), 'err'); return; }
    busy = true;
    try {
      const c = await newCareer({
        year, difficulty,
        character: { first: first.trim(), last: last.trim(), nationality: NATIONALITY_NAMES.en[nationality], age, avatar, background, style },
        ...(pilot ? { mode: 'pilot' as const, teamId, pilot: { series, profile, number: Math.max(2, Math.min(99, Math.round(number))) } } : manager ? { mode: 'manager' as const, teamId } : {})
      });
      career.set(c);
      await saveCareer();
      sfx.chequered();
      screen.set('hub');
    } catch (e) {
      showToast(String((e as Error).message), 'err');
    }
    busy = false;
  }
</script>

<main class="wrap-new">
  <header class="row top">
    <button class="btn btn-sm" onclick={() => (step > 1 ? (step -= 1) : screen.set('menu'))}>{$t('common.back')}</button>
    <ol class="steps" aria-label={$t('new.steps')}>
      {#each STEPS as k, i}
        <li class:on={step === i + 1} class:done={step > i + 1}>{i + 1}. {$t(k)}</li>
      {/each}
    </ol>
  </header>

  {#if view === 1}
    <section class="col">
      <h1>{$t('new.yearTitle')}</h1>
      <p class="muted">{$t('new.yearHelp')}</p>
      <div class="years" role="listbox" aria-label={$t('new.step.year')}>
        {#each years as y}
          <button role="option" aria-selected={y === year} class="year" class:on={y === year} onclick={() => pickYear(y)}>{y}</button>
        {/each}
      </div>
      {#if info}
        <div class="card yearcard">
          <div class="row wrap">
            <h2 class="big">{year}</h2>
            <span class="tag" style="color: var(--accent)">{$t(eraDifficulty(year))}</span>
          </div>
          <div class="facts">
            <div><span class="dim">{$t('new.races')}</span><strong>{info.races.length}</strong></div>
            <div><span class="dim">{$t('new.firstGp')}</span><strong>{info.races[0]?.name ?? '—'}</strong></div>
            <div><span class="dim">{$t('new.teams')}</span><strong>{info.teams.length}</strong></div>
            <div><span class="dim">{$t('new.prevChampion')}</span><strong>{prevChampion || '—'}</strong></div>
            <div><span class="dim">{$t('new.president')}</span><strong>{fiaPresident(year)}</strong></div>
          </div>
          <div class="pills">
            {#each info.teams as tm}<span class="tag">{tm.name}</span>{/each}
          </div>
          {#if novelties(year).length}
            <div class="col nov">
              <span class="card-title">{$t('new.novelties')}</span>
              {#each novelties(year) as n}<span>• {$t(n)}</span>{/each}
            </div>
          {/if}
          {#if year === 2000}<p class="dim">{$t('new.whiting')}</p>{/if}
          <p class="dim">{$t('new.fictionNote', { last: 2026 })}</p>
        </div>
      {/if}
      <button class="btn btn-primary next" onclick={() => (step += 1)}>{$t('common.next')}</button>
    </section>
  {:else if view === 2}
    <section class="col">
      <h1>{$t(pilot ? 'new.p.seatTitle' : 'new.teamTitle')}</h1>
      <p class="muted">{$t(pilot ? 'new.p.seatHelp' : 'new.teamHelp')}</p>
      <div class="series" role="tablist" aria-label={$t('new.series')}>
        {#each ['f1', 'f2', 'f3'] as const as s}
          <button role="tab" aria-selected={series === s} class="ser" class:on={series === s} style="--sc: {SERIES_COLOR[s]}" onclick={() => { series = s; teamId = ''; }}>
            <strong>{seriesName(s, year)}</strong>
            <span class="muted small">{$t(pilot ? `new.p.series.${s}` : `new.series.${s}`)}</span>
            <span class="dim small">{$t('new.series.cote', { n: pilot ? startingPilotCote(s, difficulty) : startingCote(s, background) })}</span>
          </button>
        {/each}
      </div>
      <div class="teams" role="listbox" aria-label={$t('new.step.team')}>
        {#each teamCards as tm (tm.id)}
          <button role="option" aria-selected={teamId === tm.id} class="teamc" class:on={teamId === tm.id} style="--tc: {tm.color}" onclick={() => (teamId = tm.id)}>
            <span class="row"><span class="tbar"></span><strong class="grow">{tm.name}</strong><span class="mono dim">#{tm.rank}</span></span>
            <span class="dim small">{tm.drivers.join(' · ') || '—'}</span>
            <span class="row small">{#if series === 'f1'}<span class="tag">{$t(`tier.${tm.tier}`)}</span>{:else}<span class="tag">{'★'.repeat(Math.max(1, Math.round(tm.prestige / 20)))}</span>{/if}{#if !pilot}<span class="muted">{$t('new.teamBudget', { v: tm.budget })}</span>{/if}</span>
          </button>
        {/each}
      </div>
      {#if pickedTeam}
        <div class="card teamsum" style="--tc: {pickedTeam.color}">
          <div class="row wrap"><span class="tbar big"></span><h2 class="grow">{pickedTeam.name}</h2>{#if !pilot}<span class="tag" style="color: var(--accent)">{$t('new.teamTarget', { n: pickedTeam.rank })}</span>{/if}</div>
          {#if pilot}
          <div class="facts">
            <div><span class="dim">{$t('new.teamCar')}</span><strong>{$t('new.teamCarRank', { n: pickedTeam.rank, total: teamCards.length })}</strong></div>
            <div><span class="dim">{$t('new.p.replaces')}</span><strong>{pickedTeam.out || '—'}</strong></div>
            <div><span class="dim">{$t('new.p.role')}</span><strong>{$t(series === 'f1' && pickedTeam.rank <= 3 ? 'pil.role.n2' : 'pil.role.equal')}</strong></div>
            <div><span class="dim">{$t('new.p.contract')}</span><strong>{$t(series === 'f1' ? 'new.p.twoYears' : 'new.p.oneYear')}</strong></div>
          </div>
          <p class="muted small">{$t(pickedTeam.rank <= 3 ? 'new.p.teamTop' : pickedTeam.rank <= 6 ? 'new.p.teamMid' : 'new.p.teamBack')}</p>
          {:else}
          <div class="facts">
            <div><span class="dim">{$t('new.teamCar')}</span><strong>{$t('new.teamCarRank', { n: pickedTeam.rank, total: teamCards.length })}</strong></div>
            <div><span class="dim">{$t('new.teamBudgetLabel')}</span><strong>{pickedTeam.budget} M$</strong></div>
            {#if series === 'f1'}<div><span class="dim">{$t('new.teamCap')}</span><strong>{costCapFor(year) ? `${costCapFor(year)} M$` : $t('new.noCap')}</strong></div>{:else}<div><span class="dim">{$t('new.teamDrivers')}</span><strong>{pickedTeam.drivers.length}</strong></div>{/if}
            {#if pickedTeam.principal}<div><span class="dim">{$t('new.teamReplace')}</span><strong>{pickedTeam.principal}</strong></div>{/if}
          </div>
          <p class="muted small">{$t(pickedTeam.rank <= 3 ? 'new.teamTop' : pickedTeam.rank <= 6 ? 'new.teamMid' : 'new.teamBack')}</p>
          {#if series !== 'f1'}<p class="muted small">{$t('new.feederNote', { s: seriesName(series, year) })}</p>{/if}
          {/if}
        </div>
      {/if}
      <button class="btn btn-primary next" disabled={!teamId} onclick={() => (step += 1)}>{$t('common.next')}</button>
    </section>
  {:else if view === 3}
    <section class="col">
      <h1>{$t('new.diffTitle')}</h1>
      <div class="diffs">
        {#each DIFFS as d}
          <button class="diff" class:on={difficulty === d} onclick={() => (difficulty = d)} aria-pressed={difficulty === d}>
            <span class="diff-name">{$t(`diff.${d}`)}</span>
            <span class="tag" style="color: {d === 'exploration' ? 'var(--green)' : d === 'realite' ? 'var(--red)' : 'var(--accent)'}">{$t(`diff.${d}.fire`)}</span>
            <span class="muted">{$t(pilot ? `diff.p.${d}.desc` : manager ? `diff.m.${d}.desc` : `diff.${d}.desc`)}</span>
          </button>
        {/each}
      </div>
      <button class="btn btn-primary next" onclick={() => (step += 1)}>{$t('common.next')}</button>
    </section>
  {:else}
    <section class="col">
      <h1>{$t(pilot ? 'new.p.driverTitle' : 'new.charTitle')}</h1>
      <div class="card charform">
        <div class="two">
          <label>{$t('new.first')}<input bind:value={first} maxlength="24" autocomplete="given-name" /></label>
          <label>{$t('new.last')}<input bind:value={last} maxlength="24" autocomplete="family-name" /></label>
          <label>{$t('new.nationality')}
            <select bind:value={nationality}>
              {#each NATIONALITY_NAMES[$settings.lang] as n, i}<option value={i}>{n}</option>{/each}
            </select>
          </label>
          {#if pilot}
            <label>{$t('new.age')} — {age}<input type="range" min="16" max="30" bind:value={age} /></label>
            <label>{$t('new.p.number')}<input type="number" min="2" max="99" bind:value={number} /></label>
          {:else}
            <label>{$t('new.age')} — {age}<input type="range" min="30" max="65" bind:value={age} /></label>
          {/if}
        </div>
        {#if pilot}
          <div class="col">
            <span class="card-title">{$t('new.p.profile')}</span>
            <div class="bgs">
              {#each PROFILES as pr}
                <button class="bg" class:on={profile === pr} onclick={() => (profile = pr)} aria-pressed={profile === pr}>
                  <strong>{$t(`pil.profile.${pr}`)}</strong>
                  <span class="muted">{$t(`pil.profile.${pr}.desc`)}</span>
                </button>
              {/each}
            </div>
          </div>
          <div class="attrs">
            {#each ATTRS as a}<div><span class="dim small">{$t(`attr.${a}`)}</span><strong class="mono">{preview[a]}</strong></div>{/each}
            <div><span class="dim small">{$t('pil.skill')}</span><strong class="mono" style="color: var(--accent)">{pilotSkill(preview).toFixed(1)}</strong></div>
          </div>
        {/if}
        {#if !pilot}
        <div class="col">
          <span class="card-title">{$t('new.avatar')}</span>
          <div class="row wrap">
            {#each AVATAR_COLORS as col, i}
              <button class="av" class:on={avatar === i} style="border-color: {col}" onclick={() => (avatar = i)} aria-label={$t('new.avatarN', { n: i + 1 })}>
                {(first[0] ?? '?').toUpperCase()}{(last[0] ?? '').toUpperCase()}
              </button>
            {/each}
          </div>
        </div>
        <div class="col">
          <span class="card-title">{$t('new.background')}</span>
          <div class="bgs">
            {#each BGS as b}
              <button class="bg" class:on={background === b} onclick={() => (background = b)} aria-pressed={background === b}>
                <strong>{$t(manager ? `bg.m.${b}` : `bg.${b}`)}</strong>
                <span class="muted">{$t(manager ? `bg.m.${b}.desc` : `bg.${b}.desc`)}</span>
              </button>
            {/each}
          </div>
        </div>
        {/if}
        {#if !manager}
        <label>
          <span class="row"><span>{$t('new.styleLax')}</span><span class="right">{$t('new.styleStrict')}</span></span>
          <input type="range" min="0" max="100" bind:value={style} aria-label={$t('new.style')} />
        </label>
        {/if}
      </div>
      <div class="card summary">
        <span class="dim">{pilot ? $t('new.p.summary', { year, team: pickedTeam?.name ?? '', s: seriesName(series, year), diff: `diff.${difficulty}`, profile: `pil.profile.${profile}` }) : manager ? $t('new.m.summary', { year, team: pickedTeam?.name ?? '', diff: `diff.${difficulty}`, bg: `bg.m.${background}` }) : $t('new.summary', { year, diff: `diff.${difficulty}`, bg: `bg.${background}` })}</span>
      </div>
      <button class="btn btn-primary next" disabled={busy} onclick={start}>{busy ? $t('common.loading') : $t(pilot ? 'new.p.start' : 'new.start')}</button>
    </section>
  {/if}
</main>

<style>
  .wrap-new { max-width: 980px; margin: 0 auto; padding: 24px 20px 48px; display: flex; flex-direction: column; gap: 20px; }
  .top { justify-content: space-between; flex-wrap: wrap; }
  .steps { display: flex; gap: 14px; list-style: none; margin: 0; padding: 0; color: var(--dim); font-size: 13px; flex-wrap: wrap; }
  .steps li.on { color: var(--accent); font-weight: 700; }
  .steps li.done { color: var(--muted); }
  .years { display: flex; flex-wrap: wrap; gap: 6px; }
  .year { min-width: 64px; min-height: 40px; border-radius: 8px; border: 1px solid var(--line2); background: var(--panel); font-family: var(--mono); font-weight: 700; }
  .year.on { background: var(--accent); color: #0e1116; border-color: var(--accent); }
  .yearcard { display: flex; flex-direction: column; gap: 14px; }
  .big { font-size: 40px; }
  .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; }
  .facts > div { display: flex; flex-direction: column; gap: 3px; background: var(--panel2); border-radius: 8px; padding: 10px 12px; }
  .nov { gap: 4px; }
  .next { align-self: flex-end; min-width: 180px; }
  .diffs { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .diff { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; text-align: left; padding: 16px; border-radius: 12px; border: 1px solid var(--line); background: var(--panel); }
  .diff.on { border: 2px solid var(--accent); background: rgba(245, 165, 36, 0.08); }
  .diff-name { font-family: var(--display); font-size: 18px; font-weight: 700; }
  .charform { display: flex; flex-direction: column; gap: 18px; }
  .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .av { width: 48px; height: 48px; border-radius: 50%; border: 3px solid; background: #2a3340; font-weight: 700; }
  .av.on { box-shadow: 0 0 0 3px var(--bg), 0 0 0 5px var(--accent); }
  .bgs { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
  .bg { display: flex; flex-direction: column; gap: 6px; text-align: left; padding: 12px 14px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel2); }
  .bg.on { border: 2px solid var(--accent); }
  .attrs { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; }
  .attrs > div { display: flex; flex-direction: column; gap: 2px; background: var(--panel2); border-radius: 8px; padding: 8px 10px; }
  .attrs strong { font-size: 18px; }
  .teams { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
  .series { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .ser { display: flex; flex-direction: column; gap: 4px; text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); border-top: 3px solid var(--sc); }
  .ser.on { border-color: var(--sc); background: color-mix(in srgb, var(--sc) 10%, var(--panel)); }
  .ser strong { font-family: var(--display); font-size: 18px; color: var(--sc); }
  .teamc { display: flex; flex-direction: column; gap: 6px; text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--line); background: var(--panel); }
  .teamc.on { border: 2px solid var(--tc); background: color-mix(in srgb, var(--tc) 10%, var(--panel)); }
  .tbar { width: 5px; height: 18px; border-radius: 2px; background: var(--tc); flex-shrink: 0; }
  .tbar.big { height: 30px; width: 6px; }
  .teamsum { display: flex; flex-direction: column; gap: 12px; border-left: 4px solid var(--tc); }
  .small { font-size: 12px; }
  @media (max-width: 640px) { .two { grid-template-columns: minmax(0, 1fr); } }
</style>
