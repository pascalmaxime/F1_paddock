// Années fictives (après la dernière saison réelle) : contrats et offres des circuits,
// calendrier, évolution des écuries et des pilotes, départs, relève F3 → F2 → F1.
import type { Career, Circuit, Contract, Driver, Mail, Offer, RaceEvent, Team } from '../types';
import { Rng, hashStr } from '../lib/rng';
import { clamp, uid } from '../lib/util';
import { addMail, fiaMail } from './mails';
import { applyRep } from './reputation';
import { rulesFor } from './rules';
import { autoOrder, slotDays } from './planner';
import { GEN_FIRST, GEN_LAST, GEN_NAT, GEN_TEAMS, GEN_PRINCIPALS, teamColor } from './meta';
import { f1Teams } from './feeder';

const rngFor = (c: Career, salt: string) => new Rng((c.rng ^ hashStr(`${c.year}-${c.round}-${salt}`)) >>> 0);

const REGION_FEE: Record<string, [number, number]> = {
  'moyen-orient': [45, 70], asie: [30, 55], ameriques: [30, 55], europe: [15, 35], oceanie: [25, 40], afrique: [25, 45]
};

function feeFor(c: Circuit, rng: Rng): number {
  const [a, b] = REGION_FEE[c.region] ?? [20, 40];
  const prestigeFactor = c.prestige === 3 ? 0.8 : 1; // les classiques paient moins mais rapportent en image
  return Math.round(rng.range(a, b) * prestigeFactor);
}

/** Contrats de départ pour les circuits du calendrier actuel */
export function initContracts(c: Career, circuits: Record<string, Circuit>) {
  const rng = rngFor(c, 'contracts');
  c.contracts = [];
  const seen = new Set<string>();
  for (const ev of c.calendar) {
    if (seen.has(ev.circuitId)) continue;
    seen.add(ev.circuitId);
    const circ = circuits[ev.circuitId];
    const fee = circ ? feeFor(circ, rng) : 30;
    const k: Contract = { circuitId: ev.circuitId, fee, from: c.year, until: c.year + rng.int(1, 7) };
    // l'ouverture et la finale de la saison réelle tiennent à leur place (et paient pour)
    if (ev === c.calendar[0]) k.slot = { zone: 'start', within: 2, bonus: Math.max(3, Math.round(fee * 0.15)) };
    else if (ev === c.calendar[c.calendar.length - 1]) k.slot = { zone: 'end', within: 1, bonus: Math.max(3, Math.round(fee * 0.15)) };
    c.contracts.push(k);
  }
  c.revenueTarget = Math.round(c.contracts.reduce((s, k) => s + k.fee, 0) * 1.06);
  c.nextCalendar = c.contracts.filter((k) => k.until >= c.year + 1).map((k) => k.circuitId);
}

/** Nouvelles offres de circuits (choix dans les mails, effet dans « Calendrier N+1 ») */
export function generateOffers(c: Career, circuits: Record<string, Circuit>, n: number) {
  const rng = rngFor(c, `offers-${c.offers.length}`);
  const taken = new Set([...c.contracts.filter((k) => k.until >= c.year).map((k) => k.circuitId), ...c.offers.filter((o) => o.status === 'open').map((o) => o.circuitId)]);
  const pool = Object.values(circuits).filter((x) => !x.excluded && !taken.has(x.id) && x.lat !== 0);
  // renouvellements pour les contrats qui se terminent cette année
  const expiring = c.contracts.filter((k) => k.until === c.year && !c.offers.some((o) => o.circuitId === k.circuitId && o.status === 'open'));
  for (const k of expiring.slice(0, 2)) pushOffer(c, circuits[k.circuitId], rng, true, k.slot);
  rng.shuffle(pool);
  pool.sort((a, b) => (b.lastYear ?? 0) - (a.lastYear ?? 0) + rng.range(-12, 12));
  for (const circ of pool.slice(0, n)) pushOffer(c, circ, rng, false);
}

function pushOffer(c: Career, circ: Circuit | undefined, rng: Rng, renewal: boolean, keepSlot?: Offer['slot']) {
  if (!circ) return;
  const works = renewal ? 0 : circ.firstYear ? (circ.safety < 72 ? 1 : 0) : 2;
  const offer: Offer = {
    id: uid('offer'), circuitId: circ.id, forYear: c.year + 1 + works,
    fee: Math.round(feeFor(circ, rng) * (renewal ? 1.05 : 1)), years: rng.int(3, 8), works, status: 'open'
  };
  // certains promoteurs veulent une date précise (ouverture, fin de saison) et paient un bonus pour l'avoir
  if (keepSlot) offer.slot = { ...keepSlot };
  else if (!works && rng.chance(0.4)) {
    const zone = rng.chance(0.6) ? 'start' : 'end';
    offer.slot = { zone, within: zone === 'start' ? rng.int(4, 6) : rng.int(3, 5), bonus: Math.max(3, Math.round(offer.fee * rng.range(0.15, 0.3))) };
  }
  c.offers.push(offer);
  const body = works ? 'mail.offer.bodyWorks' : offer.slot ? (offer.slot.zone === 'start' ? 'mail.offer.bodyStart' : 'mail.offer.bodyEnd') : 'mail.offer.body';
  addMail(c, {
    from: circ.name, fromRole: 'role.promoter', kind: 'promoter',
    subjectKey: renewal ? 'mail.renewal.subject' : 'mail.offer.subject', bodyKey: body,
    params: { circuit: circ.name, country: circ.country, fee: offer.fee, years: offer.years, year: offer.forYear, works, n: offer.slot?.within ?? 0, bonus: offer.slot?.bonus ?? 0 },
    choices: [{ id: 'accept', labelKey: 'mail.choice.accept' }, { id: 'refuse', labelKey: 'mail.choice.refuse' }],
    action: { type: 'offer', data: { offerId: offer.id } },
    expiresRound: c.round + 5
  });
}

export function offerHandler(c: Career, m: Mail, choice: string) {
  const offer = c.offers.find((o) => o.id === m.action?.data?.offerId);
  if (!offer || offer.status !== 'open') return;
  if (choice === 'accept') {
    offer.status = 'accepted';
    c.contracts = c.contracts.filter((k) => !(k.circuitId === offer.circuitId && k.until <= c.year));
    c.contracts.push({ circuitId: offer.circuitId, fee: offer.fee, from: offer.forYear, until: offer.forYear + offer.years - 1, ...(offer.slot ? { slot: { ...offer.slot } } : {}) });
    if (offer.forYear === c.year + 1 && !c.nextCalendar.includes(offer.circuitId)) c.nextCalendar.push(offer.circuitId);
    applyRep(c, 'fia', 0.5, 'cause.offerAccepted', { circuit: m.params.circuit });
  } else {
    offer.status = 'refused';
  }
}

export function contractRevenue(c: Career, year: number, list = c.nextCalendar): number {
  return list.reduce((s, id) => s + (c.contracts.find((k) => k.circuitId === id && k.from <= year && k.until >= year)?.fee ?? 0), 0);
}

/** Circuits disponibles pour l'année N+1 (contrat valide) */
export function availableForNext(c: Career): string[] {
  const y = c.year + 1;
  return [...new Set(c.contracts.filter((k) => k.from <= y && k.until >= y).map((k) => k.circuitId))];
}

/** week-end sprint ? (répartis régulièrement dans la saison) */
export function isSprintSlot(year: number, custom: Career['rules']['custom'], n: number, i: number): boolean {
  const rules = rulesFor(year, custom);
  const sprintCount = rules.custom ? rules.custom.sprints : rules.sprint ? 6 : 0;
  return sprintCount > 0 && i % Math.max(1, Math.floor(n / sprintCount)) === 1;
}

export function buildFictionalCalendar(c: Career, circuits: Record<string, Circuit>): RaceEvent[] {
  let ids = [...new Set(c.nextCalendar)].filter((id) => circuits[id]);
  const planned = c.calendarPlanned === c.year + 1 && ids.length >= 3;
  if (!planned) {
    const avail = availableForNext(c).filter((id) => circuits[id] && !ids.includes(id));
    while (ids.length < 20 && avail.length) ids.push(avail.shift()!);
    if (ids.length < 16) ids = [...new Set([...ids, ...c.calendar.map((e) => e.circuitId)])].slice(0, 22);
    // sans planification : ordre conseillé (contraintes de date, trajet court)
    ids = autoOrder(c, circuits, ids, c.year + 1);
  }
  const slots = slotDays(ids.length);
  const year = c.year + 1;
  return ids.map((id, i) => {
    const circ = circuits[id];
    const date = new Date(Date.UTC(year, 0, 1) + slots[i] * 86400000).toISOString().slice(0, 10);
    const lengthKm = (circ?.baseLap ?? 85) * 0.0555;
    return {
      round: i + 1,
      name: circ ? `${circ.country} GP` : id,
      circuitId: id,
      date,
      laps: id === 'monaco' ? 78 : Math.max(44, Math.min(78, Math.ceil(305 / lengthKm))),
      sprint: isSprintSlot(year, c.rules.custom, ids.length, i),
      status: 'upcoming' as const
    };
  });
}

// ---------- Écuries ----------

export function maybeAnnounceWithdrawal(c: Career) {
  if (c.withdrawal || c.round !== Math.floor(c.calendar.length * 0.6)) return;
  const rng = rngFor(c, 'withdraw');
  const ranks = Object.entries(c.standings.teams).sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const candidates = f1Teams(c).filter((t) => t.active && t.tier === 'fragile');
  let best: { t: Team; p: number } | null = null;
  for (const t of candidates) {
    let p = 0.03;
    if (t.finances < 30) p += 0.25;
    if (ranks.indexOf(t.id) >= 0 && ranks.indexOf(t.id) < 2) p += 0.1;
    if ((c.reputation.byTeam[t.id] ?? 55) < 30) p += 0.15;
    p = Math.min(0.6, p);
    if (rng.chance(p) && (!best || p > best.p)) best = { t, p };
  }
  if (best) {
    c.withdrawal = { teamId: best.t.id, announcedRound: c.round };
    fiaMail(c, 'mail.withdrawal.subject', 'mail.withdrawal.body', { team: best.t.name, year: c.year + 1 }, { teamId: best.t.id });
  }
}

function genName(rng: Rng) {
  return { first: rng.pick(GEN_FIRST), last: rng.pick(GEN_LAST) };
}

export function genDriver(c: Career, rng: Rng, age: number, cat: Driver['category'], skillBase: number, academy?: string): Driver {
  const n = genName(rng);
  const potential = clamp(Math.round(rng.gauss(skillBase + 12, 6)), 60, 99);
  return {
    id: uid('gen'), code: n.last.slice(0, 3).toUpperCase(), first: n.first, last: n.last,
    nationality: rng.pick(GEN_NAT), birthYear: c.year - age,
    skill: clamp(Math.round(rng.gauss(skillBase, 4)), 45, 90), potential,
    temperament: rng.pick(['agressif', 'regulier', 'rale', 'calme'] as const),
    popularity: 20 + rng.int(0, 20), category: cat, academy, superLicence: cat === 'F2' ? rng.int(5, 30) : 0, licence: [], generated: true
  };
}

/** Pas de données F2/F3 réelles pour l'instant : on génère une relève crédible */
function ensureJuniors(c: Career, rng: Rng) {
  if (c.juniorsInit || c.feeder) return;
  const academies = f1Teams(c).filter((t) => t.active).map((t) => t.id);
  for (let i = 0; i < 12; i++) {
    const d = genDriver(c, rng, rng.int(19, 22), 'F2', 70, rng.chance(0.5) ? rng.pick(academies) : undefined);
    c.drivers[d.id] = d;
  }
  for (let i = 0; i < 12; i++) {
    const d = genDriver(c, rng, rng.int(17, 19), 'F3', 63, rng.chance(0.4) ? rng.pick(academies) : undefined);
    c.drivers[d.id] = d;
  }
  c.juniorsInit = true;
}

function age(c: Career, d: Driver, year = c.year) {
  return year - d.birthYear;
}

/** Évolution du monde entre deux saisons fictives (appelée avant de passer à c.year + 1) */
export function evolveFictionalSeason(c: Career, _circuits: Record<string, Circuit>) {
  const rng = rngFor(c, 'season-evolve');
  const nextYear = c.year + 1;
  ensureJuniors(c, rng);

  // 1. Réglementation en vigueur l'an prochain
  const reg = c.regulation.pending;
  let reset: 'big' | 'small' | 'none' = 'none';
  if (reg?.adopted && reg.effectiveYear === nextYear) {
    reset = reg.kind === 'new' ? 'big' : reg.kind === 'improve' ? 'small' : 'none';
    c.rules = rulesFor(nextYear, reg.settings);
    c.regulation.history.push(reg);
    c.regulation.pending = undefined;
    if (reg.kind === 'new') c.regulation.nextBigReset = nextYear + 5;
  } else {
    c.rules = rulesFor(nextYear, c.rules.custom);
    if (nextYear >= c.regulation.nextBigReset && !reg) {
      reset = 'big';
      c.regulation.nextBigReset = nextYear + 5;
      fiaMail(c, 'mail.autoRegs.subject', 'mail.autoRegs.body', { year: nextYear });
    }
  }

  // 2. Classement de la saison → finances
  const ranked = Object.entries(c.standings.teams).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  for (const t of f1Teams(c)) {
    if (!t.active) continue;
    const rank = ranked.indexOf(t.id);
    const prize = rank >= 0 ? (ranked.length - rank) * 1.2 : 0;
    t.finances = clamp(Math.round(t.finances * 0.85 + prize + rng.gauss(4, 6) + (t.tier === 'pillar' ? 8 : 0)), t.tier === 'pillar' ? 60 : 5, 100);
    t.tech = clamp(Math.round(t.tech + (t.finances - t.tech) * 0.15 + rng.gauss(0, 2)), 30, 99);
  }

  // 3. Départ annoncé d'une écurie
  if (c.withdrawal) {
    const t = c.teams[c.withdrawal.teamId];
    if (t) {
      if (t.tier === 'established') {
        // rachat plutôt que disparition
        const newName = rng.pick(GEN_TEAMS);
        t.name = newName;
        t.finances = 60;
        fiaMail(c, 'mail.buyout.subject', 'mail.buyout.body', { team: newName });
      } else {
        t.active = false;
        for (const d of c.lineup[t.id] ?? []) {
          if (c.drivers[d]) { c.drivers[d].teamId = undefined; c.drivers[d].category = 'reserve'; }
        }
        delete c.lineup[t.id];
        const name = GEN_TEAMS.find((n) => !f1Teams(c).some((x) => x.name === n)) ?? `Team ${nextYear}`;
        // hors mode Directeur, la FIA décide seule de l'arrivée d'une nouvelle écurie
        if (!isDirectorMode(c)) {
          if (rng.chance(0.6)) createTeam(c, name);
        } else addMail(c, {
          from: rng.pick(GEN_PRINCIPALS), fromRole: 'role.candidate', kind: 'team',
          subjectKey: 'mail.newTeam.subject', bodyKey: 'mail.newTeam.body', params: { team: name, year: nextYear },
          choices: [{ id: 'accept', labelKey: 'mail.choice.acceptTeam' }, { id: 'refuse', labelKey: 'mail.choice.refuse' }],
          action: { type: 'newteam', data: { name } }
        });
      }
    }
    c.withdrawal = undefined;
  }

  // 4. Voitures : refonte (cartes rebattues) ou développement (convergence)
  const active = f1Teams(c).filter((t) => t.active);
  for (const t of active) {
    if (reset === 'big') t.rating = clamp(52 + t.tech * 0.22 + t.finances * 0.12 + rng.gauss(0, 9), 45, 100);
    else if (reset === 'small') t.rating = clamp(t.rating * 0.8 + (52 + t.tech * 0.22 + t.finances * 0.12) * 0.2 + rng.gauss(0, 3), 45, 100);
    else t.rating = clamp(t.rating + (t.tech - 55) * 0.05 + (96 - t.rating) * 0.12 + rng.gauss(0, 1.5), 45, 100);
  }
  const top = Math.max(...active.map((t) => t.rating));
  for (const t of active) t.rating = Math.round((t.rating + (99 - top)) * 10) / 10;

  // 5. Pilotes : âge, progression, retraites
  for (const d of Object.values(c.drivers)) {
    if (d.category === 'retired') continue;
    // les jeunes de F2 / F3 progressent avec leur série (feeder.ts) ; le joueur (mode Pilote) par ses qualités
    if (c.feeder && (d.category === 'F2' || d.category === 'F3')) continue;
    if (d.id === c.pilot?.driverId) continue;
    const a = age(c, d, nextYear);
    if (a <= 26) d.skill = clamp(d.skill + Math.max(0, (d.potential - d.skill) * 0.25) + rng.gauss(0.5, 1), 40, 99);
    else if (a <= 32) d.skill = clamp(d.skill + rng.gauss(0, 0.8), 40, 99);
    else d.skill = clamp(d.skill - rng.range(0.8, 2.2), 40, 99);
    d.skill = Math.round(d.skill * 10) / 10;
    const retire = (d.category === 'F1' || d.category === 'reserve') && (a >= 39 || (a >= 34 && d.skill < 76 && rng.chance(0.35)) || (d.category === 'reserve' && a >= 32 && rng.chance(0.4)));
    const juniorQuit = (d.category === 'F2' || d.category === 'F3') && a >= 26;
    if (retire || juniorQuit) {
      if (d.category === 'F1' && d.teamId) {
        addMail(c, { from: 'Presse internationale', fromRole: 'role.media', kind: 'media', subjectKey: 'mail.retire.subject', bodyKey: 'mail.retire.body', params: { driver: `${d.first} ${d.last}`, age: a } });
      }
      d.category = 'retired';
      if (d.teamId && c.lineup[d.teamId]) c.lineup[d.teamId] = c.lineup[d.teamId].filter((x) => x !== d.id);
      d.teamId = undefined;
    }
  }

  // 6. Relève : sans monde F2/F3 (anciennes sauvegardes), une relève simplifiée
  if (!c.feeder) {
    const f2 = Object.values(c.drivers).filter((d) => d.category === 'F2').sort((a, b) => b.skill + rng.gauss(0, 3) - (a.skill + rng.gauss(0, 3)));
    const slPoints = [40, 30, 25, 20, 10, 8, 6, 4, 3, 2];
    f2.forEach((d, i) => (d.superLicence += slPoints[i] ?? 0));
    const f3 = Object.values(c.drivers).filter((d) => d.category === 'F3').sort((a, b) => b.skill - a.skill);
    f3.slice(0, 5).forEach((d) => { d.category = 'F2'; d.superLicence += 10; });
    const academies = active.map((t) => t.id);
    for (let i = 0; i < 6; i++) {
      const d = genDriver(c, rng, rng.int(16, 18), 'F3', 62, rng.chance(0.4) ? rng.pick(academies) : undefined);
      c.drivers[d.id] = d;
    }
  }

  // 7. Remplir les baquets libres
  fillSeats(c, rng, nextYear);
}

function fillSeats(c: Career, rng: Rng, year: number) {
  const active = f1Teams(c).filter((t) => t.active).sort((a, b) => b.rating - a.rating);
  for (const t of active) {
    c.lineup[t.id] = (c.lineup[t.id] ?? []).filter((id) => c.drivers[id]?.category === 'F1');
    while (c.lineup[t.id].length < 2) {
      const pool = Object.values(c.drivers).filter((d) =>
        (d.category === 'reserve' || d.category === 'F2' || (d.category === 'F1' && !d.teamId)) && year - d.birthYear >= 18 && !d.id.startsWith('reserve_') && d.id !== c.pilot?.driverId
      );
      if (!pool.length) {
        const d = genDriver(c, rng, rng.int(20, 23), 'F2', 70);
        c.drivers[d.id] = d;
        continue;
      }
      // les jeunes de F2 valent par leur potentiel et leur classement (le champion F2 est très demandé)
      const feederBonus = (d: Driver) => (d.category === 'F2' && d.feederRank ? Math.max(0, 6 - d.feederRank) * 1.2 : 0);
      const value = (d: Driver) => d.skill + (d.category === 'F2' ? (d.potential - d.skill) * 0.35 : 0) + feederBonus(d) + (d.academy === t.id ? 6 : 0) + rng.gauss(0, 2);
      pool.sort((a, b) => value(b) - value(a));
      const pick = pool[0];
      // la dérogation se demande au directeur de course (en mode Manager ou Pilote, la FIA tranche seule)
      if (pick.category === 'F2' && pick.superLicence < 40 && isDirectorMode(c)) {
        addMail(c, {
          from: t.principal, fromRole: 'role.teamPrincipal', teamId: t.id, kind: 'team',
          subjectKey: 'mail.derogation.subject', bodyKey: 'mail.derogation.body',
          params: { team: t.name, driver: `${pick.first} ${pick.last}`, points: pick.superLicence },
          choices: [{ id: 'accept', labelKey: 'mail.choice.grant' }, { id: 'refuse', labelKey: 'mail.choice.refuse' }],
          action: { type: 'derogation', data: { driverId: pick.id, teamId: t.id } }
        });
      }
      pick.category = 'F1';
      pick.teamId = t.id;
      c.lineup[t.id].push(pick.id);
    }
  }
}

export function derogationHandler(c: Career, m: Mail, choice: string) {
  const { driverId, teamId } = (m.action?.data ?? {}) as { driverId: string; teamId: string };
  if (choice === 'accept') {
    applyRep(c, 'teams', 1.5, 'cause.derogationGranted', {}, { team: teamId });
    applyRep(c, 'fia', -1, 'cause.derogationGranted');
    return;
  }
  applyRep(c, 'fia', 1, 'cause.derogationRefused');
  applyRep(c, 'teams', -1.5, 'cause.derogationRefused', {}, { team: teamId });
  const d = c.drivers[driverId];
  if (!d) return;
  d.category = 'F2';
  // il retrouve son baquet de F2 s'il en avait un
  d.teamId = Object.entries(c.feeder?.lineup ?? {}).find(([, ids]) => ids.includes(driverId))?.[0];
  c.lineup[teamId] = (c.lineup[teamId] ?? []).filter((x) => x !== driverId);
  fillSeats(c, rngFor(c, 'derog'), c.year);
}

const isDirectorMode = (c: Career) => !c.mode || c.mode === 'director';

/** une nouvelle écurie entre en F1 (ses deux baquets sont pourvus tout de suite) */
function createTeam(c: Career, name: string) {
  const rng = rngFor(c, 'newteam');
  const id = `gen_${hashStr(name + c.year).toString(36)}`;
  const t: Team = {
    id, name, color: teamColor(id), nationality: 'International', tier: 'fragile', principal: rng.pick(GEN_PRINCIPALS),
    finances: 55, tech: 55, rating: 60 + rng.range(0, 8), active: true, generated: true
  };
  c.teams[id] = t;
  c.lineup[id] = [];
  fillSeats(c, rng, c.year);
}

export function newTeamHandler(c: Career, m: Mail, choice: string) {
  if (choice !== 'accept') {
    applyRep(c, 'fans', -1, 'cause.newTeamRefused');
    return;
  }
  const name = String(m.action?.data?.name ?? 'New Team');
  createTeam(c, name);
  applyRep(c, 'fans', 1.5, 'cause.newTeamAccepted', { team: name });
  applyRep(c, 'fia', 1, 'cause.newTeamAccepted', { team: name });
}
