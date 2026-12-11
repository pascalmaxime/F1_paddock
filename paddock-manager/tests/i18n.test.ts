import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import fr from '../src/i18n/fr';
import en from '../src/i18n/en';
import { penaltyGuide, neutralTable } from '../src/engine/guide';
import { rulesFor } from '../src/world/rules';
import type { IncidentType } from '../src/types';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|svelte)$/.test(f) ? [p] : [];
  });
}

const PREFIXES = ['mail', 'cause', 'feed', 'radio', 'role', 'hint', 'stmt', 'detail', 'arg', 'flag', 'pen', 'inc', 'rep', 'diff', 'bg', 'session', 'offer', 'circuit', 'region', 'reg', 'home', 'cal', 'wk', 'race', 'season', 'fired', 'new', 'menu', 'load', 'options', 'nodata', 'common', 'standings', 'stats', 'career', 'cpl', 'appeal', 'ev', 'tele', 'mails', 'hub', 'flagstate', 'narr', 'gauge', 'mark', 'guide', 'prev', 'dossier', 'start', 'tower', 'abort', 'crash', 'report', 'focus', 'ana', 'replay', 'plan', 'mhome', 'dev', 'fin', 'drv', 'stw', 'dp', 'strat', 'setup', 'sd', 'ms', 'part', 'tier', 'temper', 'plea', 'eng', 'tyre', 'job', 'mkt', 'sup', 'ws', 'prog', 'pil', 'phome', 'pteam', 'pmk', 'pfia', 'ps', 'mo', 'vote', 'obj', 'attr', 'act', 'fia', 'arg'];

describe('traductions', () => {
  it('le français et l’anglais ont exactement les mêmes clés', () => {
    const missingEn = Object.keys(fr).filter((k) => !(k in en));
    const missingFr = Object.keys(en).filter((k) => !(k in fr));
    expect(missingEn).toEqual([]);
    expect(missingFr).toEqual([]);
  });

  it('toutes les clés utilisées dans le code existent', () => {
    const used = new Set<string>();
    const re = new RegExp(`['\`](${PREFIXES.join('|')})\\.([A-Za-z0-9_.-]+)['\`]`, 'g');
    for (const f of files('src')) {
      if (f.includes('i18n')) continue;
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(re)) {
        const key = `${m[1]}.${m[2]}`;
        if (key.endsWith('.')) continue;
        used.add(key);
      }
    }
    const missing = [...used].filter((k) => !(k in fr) && !k.includes('${'));
    expect(missing).toEqual([]);
  });

  it('familles du mode Manager (suffixes)', () => {
    const missing: string[] = [];
    for (const p of ['frontWing', 'rearWing', 'floor', 'sidepods', 'suspension', 'chassis']) if (!(`part.${p}.desc` in fr)) missing.push(`part.${p}.desc`);
    for (const k of ['frontWing', 'rearWing', 'antiRoll', 'camber', 'toe']) for (const x of ['low', 'high', 'min', 'max']) if (!(`setup.${k}.${x}` in fr)) missing.push(`setup.${k}.${x}`);
    for (const d of ['exploration', 'facile', 'moyen', 'difficile', 'realite']) if (!(`diff.m.${d}.desc` in fr)) missing.push(`diff.m.${d}.desc`);
    for (const b of ['pilote', 'commissaire', 'juriste', 'ingenieur']) if (!(`bg.m.${b}.desc` in fr)) missing.push(`bg.m.${b}.desc`);
    for (const t of ['agressif', 'regulier', 'rale', 'calme']) if (!(`temper.${t}.m` in fr)) missing.push(`temper.${t}.m`);
    for (const k of ['welcome', 'objectives', 'devDone', 'devFlop', 'newSeason', 'warning', 'convocation', 'fired', 'teamRenamed', 'appealWon', 'appealLost']) for (const x of ['subject', 'body']) if (!(`mail.m.${k}.${x}` in fr)) missing.push(`mail.m.${k}.${x}`);
    if (!('mail.m.newSeasonReset.body' in fr)) missing.push('mail.m.newSeasonReset.body');
    const src = readFileSync('src/world/stewards.ts', 'utf8');
    for (const m of src.matchAll(/add\('([a-zA-Z0-9.]+)'/g)) if (!(`plea.${m[1]}` in fr) || !(`plea.${m[1]}` in en)) missing.push(`plea.${m[1]}`);
    expect(missing).toEqual([]);
  });

  it('les familles dynamiques sont complètes', () => {
    const fam: Record<string, string[]> = {
      'diff.': ['exploration', 'facile', 'moyen', 'difficile', 'realite'],
      'pen.': ['none', 'warning', 'position', 'p5', 'p10', 'dt', 'sg', 'bw', 'grid3', 'grid5', 'dsq'],
      'inc.type.': ['collision', 'forcing', 'track_limits', 'unsafe_release', 'pit_speeding', 'crash', 'impeding', 'technical', 'quota', 'jump_start'],
      'inc.status.': ['pending', 'decided', 'expired', 'deferred', 'auto', 'cleared', 'intervention', 'recovering'],
      'session.': ['fp1', 'fp2', 'fp3', 'quali', 'sq', 'sprint', 'race'],
      'flagstate.': ['green', 'yellow', 'vsc', 'sc', 'red', 'chequered'],
      'feed.inc.': ['collision', 'forcing', 'track_limits', 'unsafe_release', 'pit_speeding', 'crash', 'impeding', 'technical'],
      'mails.kind.': ['all', 'fia', 'team', 'driver', 'media', 'promoter', 'internal'],
      'region.': ['europe', 'asie', 'moyen-orient', 'ameriques', 'oceanie', 'afrique'],
      'bg.': ['pilote', 'commissaire', 'juriste', 'ingenieur'],
      'cpl.st.': ['maintained', 'revised', 'rejected', 'appeal', 'open'],
      'reg.kind.': ['new', 'improve', 'none'],
      'reg.st.': ['pour', 'contre', 'indecis'],
      'race.tab.': ['track', 'tower', 'incidents', 'radio'],
      'rep.': ['fia', 'fans', 'teams', 'drivers'],
      'race.slow.': ['incident', 'crash', 'clear', 'stall'],
      'rep.m.': ['fia', 'fans', 'teams', 'drivers'],
      'bg.m.': ['pilote', 'commissaire', 'juriste', 'ingenieur'],
      'part.': ['frontWing', 'rearWing', 'floor', 'sidepods', 'suspension', 'chassis'],
      'dev.int.': ['1', '2', '3'],
      'dp.pace.': ['0', '1', '2', '3'],
      'dp.ers.': ['0', '1', '2', '3'],
      'tyre.': ['S', 'M', 'H', 'I', 'W'],
      'tier.': ['pillar', 'established', 'fragile'],
      'temper.': ['agressif', 'regulier', 'rale', 'calme'],
      'setup.': ['frontWing', 'rearWing', 'antiRoll', 'camber', 'toe'],
      'ms.tab.': ['track', 'drivers', 'tower', 'radio'],
      'ana.sev.': ['1', '2', '3'],
      'mkt.tier.': ['star', 'top', 'known', 'rising', 'unknown'],
      'mkt.reach.': ['easy', 'ok', 'hard', 'out'],
      'mkt.src.': ['approach', 'application', 'headhunter', 'renewal'],
      'mkt.st.': ['accepted', 'refused', 'withdrawn', 'expired', 'open'],
      'mkt.app.': ['pending', 'offer', 'rejected'],
      'mkt.end.': ['left', 'fired', 'expired', 'current'],
      'mkt.res.': ['accepted', 'counter', 'final', 'walkaway', 'invalid'],
      'mkt.move.': ['up', 'same', 'down'],
      'session.f.': ['fp1', 'quali', 'sprint', 'race'],
      'prog.': ['engineering', 'simulator', 'coaching', 'engineering.effect', 'simulator.effect', 'coaching.effect', 'engineering.desc', 'simulator.desc', 'coaching.desc'],
      'new.series.': ['f1', 'f2', 'f3'],
      'standings.cat.': ['F1', 'F2', 'F3', 'reserve', 'retired'],
      'job.why.': ['gone', 'noVacancy', 'level', 'otherCandidate', 'tooExpensive', 'seasonOver'],
      'job.hh.': ['offer', 'notReady', 'closed', 'nothing'],
      // mode Pilote
      'pil.role.': ['n1', 'equal', 'n2'],
      'pil.profile.': ['talent', 'fighter', 'tactician', 'technician', 'rainmaster', 'talent.desc', 'fighter.desc', 'tactician.desc', 'technician.desc', 'rainmaster.desc'],
      'pil.end.': ['left', 'dropped', 'expired', 'current'],
      'attr.': ['pace', 'racecraft', 'consistency', 'wet', 'tyres', 'feedback', 'pace.desc', 'racecraft.desc', 'consistency.desc', 'wet.desc', 'tyres.desc', 'feedback.desc'],
      'act.': ['sim', 'fitness', 'media', 'factory', 'rest', 'sim.desc', 'fitness.desc', 'media.desc', 'factory.desc', 'rest.desc'],
      'obj.': ['champPos', 'beatMate', 'points', 'podiums', 'wins', 'poles', 'champPos.now', 'beatMate.now', 'points.now', 'podiums.now', 'wins.now', 'poles.now'],
      'rep.p.': ['fia', 'fans', 'teams', 'drivers'],
      'diff.p.': ['exploration.desc', 'facile.desc', 'moyen.desc', 'difficile.desc', 'realite.desc'],
      'new.p.series.': ['f1', 'f2', 'f3'],
      'pmk.src.': ['approach', 'application', 'agent', 'renewal'],
      'pmk.why.': ['gone', 'licence', 'noSeat', 'level', 'otherDriver', 'tooExpensive', 'seasonOver'],
      'pmk.agent.': ['offer', 'notReady', 'closed', 'noSeat', 'licence', 'nothing'],
      'ps.tab.': ['track', 'car', 'tower', 'radio'],
      'pfia.vote.': ['pour', 'contre', 'abst'],
      'pfia.g.': ['regulation', 'trackLimits', 'sprints', 'safety', 'calendar'],
      'vote.role.': ['me', 'mate', 'tp', 'factory'],
      'mo.t.': ['start', 'attack', 'defend', 'teamOrder', 'askMate', 'pitCall', 'scPit', 'rain', 'dry', 'tyres', 'mistake', 'qualiTraffic', 'qualiFinal', 'claim'],
      'mo.d.': ['start', 'attack', 'defend', 'teamOrder', 'askMate', 'pitCall', 'scPit', 'rain', 'dry', 'tyres', 'mistake', 'qualiTraffic', 'qualiFinal', 'claim'],
      'mo.k.': ['start', 'attack', 'defend', 'teamOrder', 'askMate', 'pitCall', 'scPit', 'rain', 'dry', 'tyres', 'mistake', 'qualiTraffic', 'qualiFinal', 'claim']
    };
    const missing: string[] = [];
    for (const [p, list] of Object.entries(fam)) for (const k of list) if (!(p + k in fr)) missing.push(p + k);
    expect(missing).toEqual([]);
  });

  it('mode Pilote : votes, choix en séance, libellés complets', async () => {
    const { TOPIC_OPTIONS } = await import('../src/world/teamVotes');
    const missing: string[] = [];
    for (const [topic, opts] of Object.entries(TOPIC_OPTIONS)) {
      for (const k of [`vote.t.${topic}`, `vote.d.${topic}`, `vote.mail.${topic}`]) if (!(k in fr) || !(k in en)) missing.push(k);
      for (const o of opts) for (const k of [`vote.o.${topic}.${o}`, `vote.e.${topic}.${o}`]) if (!(k in fr) || !(k in en)) missing.push(k);
    }
    // chaque choix posé par le moteur a son libellé court et sa description
    const src = readFileSync('src/engine/session.ts', 'utf8');
    for (const m of src.matchAll(/key: '(mo\.c\.[a-zA-Z.]+)'/g)) for (const k of [m[1], `${m[1]}.d`]) if (!(k in fr)) missing.push(k);
    for (const ty of ['S', 'M', 'H']) for (const k of [`mo.c.pit.${ty}`, `mo.c.pit.${ty}.d`]) if (!(k in fr)) missing.push(k);
    for (const m of src.matchAll(/'(mo\.out\.[a-zA-Z]+)'/g)) if (!(m[1] in fr)) missing.push(m[1]);
    expect([...new Set(missing)]).toEqual([]);
  });

  it('le guide des sanctions et le tableau des neutralisations sont traduits à toutes les époques', () => {
    const types: IncidentType[] = ['collision', 'forcing', 'track_limits', 'unsafe_release', 'pit_speeding', 'impeding', 'technical', 'quota', 'jump_start'];
    const missing: string[] = [];
    for (const year of [2005, 2014, 2026]) {
      const rules = rulesFor(year);
      for (const ty of types) for (const g of penaltyGuide(ty, rules)) if (!(g.key in fr) || !(g.key in en)) missing.push(g.key);
      for (const timed of [true, false]) for (const r of neutralTable(rules, timed)) if (!(r.detail in fr)) missing.push(r.detail);
    }
    for (const d of ['debris', 'offline', 'ontrack', 'barrier']) if (!(`narr.crash.${d}` in fr)) missing.push(`narr.crash.${d}`);
    expect([...new Set(missing)]).toEqual([]);
  });
});
