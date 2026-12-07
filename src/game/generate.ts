import leagueData from '../data/leagues.json';
import { NAMES } from '../data/names';
import { Rng, FORMATION_NAMES, baseBudget, calcOvr, calcValue, calcWage, clamp, setExpectations, squadOf } from './core';
import type { Attrs, Club, League, Manager, Player, Pos, Style, World } from './types';

const SQUAD_TEMPLATE: Pos[] = ['GK', 'GK', 'GK', 'CB', 'CB', 'CB', 'CB', 'LB', 'LB', 'RB', 'RB', 'DM', 'DM', 'CM', 'CM', 'CM', 'AM', 'LW', 'LW', 'RW', 'RW', 'ST', 'ST', 'ST'];
const DEPTH_OFFSET = [3, 1, -3, -5];
const STYLES: Style[] = ['attacking', 'balanced', 'defensive', 'possession', 'counter'];
const FOREIGN = ['BRA', 'NED', 'ARG', 'POR', 'ENG', 'ESP', 'GER', 'ITA', 'FRA'];
export const FREE_AGENT_TARGET = 110;

type AK = keyof Attrs;
type Mods = Partial<Record<AK, number>>;
/** How each attribute sits relative to the player's level for a typical player in that position. */
const PROFILE: Record<Pos, Mods> = {
  GK: { gk: 0, phy: -14, pas: -25, pac: -35, dri: -40, sho: -50, def: -45 },
  CB: { def: 2, phy: 2, pac: -10, pas: -14, dri: -24, sho: -32 },
  LB: { def: -2, pac: 2, pas: -6, phy: -8, dri: -8, sho: -26 },
  RB: { def: -2, pac: 2, pas: -6, phy: -8, dri: -8, sho: -26 },
  DM: { def: 0, pas: -1, phy: -2, dri: -10, pac: -14, sho: -20 },
  CM: { pas: 1, dri: -3, def: -12, phy: -9, sho: -10, pac: -9 },
  AM: { pas: 1, dri: 1, sho: -3, pac: -6, phy: -18, def: -32 },
  LW: { pac: 2, dri: 1, sho: -6, pas: -7, phy: -18, def: -34 },
  RW: { pac: 2, dri: 1, sho: -6, pas: -7, phy: -18, def: -34 },
  ST: { sho: 1, pac: -3, dri: -7, phy: -5, pas: -16, def: -40 },
};
const FB = [{ name: 'Attacking Full-Back', mod: { pac: 5, dri: 6, pas: 3, def: -6 } }, { name: 'Defensive Full-Back', mod: { def: 5, phy: 4, dri: -6 } }, { name: 'Wing-Back', mod: { pac: 7, phy: 3, def: -3, pas: -2 } }];
const WING = [{ name: 'Speedster', mod: { pac: 10, dri: 2, pas: -5, phy: -3 } }, { name: 'Inside Forward', mod: { sho: 7, dri: 4, pas: -4 } }, { name: 'Classic Winger', mod: { pas: 7, pac: 3, sho: -6 } }];
/** Player roles add a distinct shape on top of the position profile. */
export const ARCHETYPES: Record<Pos, { name: string; mod: Mods }[]> = {
  GK: [{ name: 'Shot Stopper', mod: { gk: 2, pas: -4 } }, { name: 'Sweeper Keeper', mod: { pas: 8, pac: 8 } }],
  CB: [{ name: 'Stopper', mod: { phy: 6, def: 2, pac: -6, pas: -4 } }, { name: 'Ball-Playing CB', mod: { pas: 10, dri: 4, phy: -4 } }, { name: 'Quick CB', mod: { pac: 10, phy: -5 } }],
  LB: FB, RB: FB,
  DM: [{ name: 'Destroyer', mod: { def: 5, phy: 6, pas: -6, dri: -4 } }, { name: 'Deep Playmaker', mod: { pas: 8, dri: 3, def: -4, phy: -4 } }],
  CM: [{ name: 'Box-to-Box', mod: { phy: 6, def: 5, pac: 3, dri: -5 } }, { name: 'Playmaker', mod: { pas: 8, dri: 4, phy: -6, def: -4 } }, { name: 'Mezzala', mod: { dri: 6, sho: 6, def: -6 } }],
  AM: [{ name: 'Creator', mod: { pas: 6, dri: 4, sho: -4 } }, { name: 'Shadow Striker', mod: { sho: 8, pac: 4, pas: -5 } }, { name: 'Trickster', mod: { dri: 8, pac: 3, pas: -3, phy: -4 } }],
  LW: WING, RW: WING,
  ST: [{ name: 'Poacher', mod: { sho: 6, pac: 3, phy: -5, pas: -4 } }, { name: 'Target Man', mod: { phy: 12, sho: 2, pac: -9, dri: -5 } }, { name: 'Speed Striker', mod: { pac: 10, phy: -4, pas: -3 } }, { name: 'Complete Forward', mod: { pas: 6, dri: 4, sho: -1 } }],
};

export function makeName(r: Rng, nat: string): string {
  const pool = NAMES[nat] ?? NAMES.ENG;
  return `${r.pick(pool.first)} ${r.pick(pool.last)}`;
}
/** A name not already used in `taken` (squads shouldn't have two players with the same name). */
function uniqueName(r: Rng, nat: string, taken: Set<string>): string {
  let n = makeName(r, nat);
  for (let i = 0; i < 12 && taken.has(n); i++) n = makeName(r, nat);
  taken.add(n);
  return n;
}
const pickNat = (r: Rng, home: string) => (r.chance(0.62) ? home : r.pick(FOREIGN));
export const clubLevel = (rep: number) => 46 + rep * 0.42;
export const preferredYears = (age: number) => (age <= 23 ? 5 : age <= 28 ? 4 : age <= 31 ? 3 : age <= 33 ? 2 : 1);

export function makeAttrs(r: Rng, pos: Pos, target: number, role: string): Attrs {
  const prof = PROFILE[pos];
  const arch = ARCHETYPES[pos].find(a => a.name === role)?.mod ?? {};
  const a: Attrs = { pac: 0, sho: 0, pas: 0, dri: 0, def: 0, phy: 0, gk: 0 };
  const keys = Object.keys(a) as AK[];
  const shiftable = keys.filter(k => pos === 'GK' || k !== 'gk');
  for (const k of keys) {
    if (k === 'gk' && pos !== 'GK') a.gk = r.int(5, 15);
    else a[k] = target + (prof[k] ?? -20) + (arch[k] ?? 0) + r.gauss() * 4;
  }
  for (let i = 0; i < 4; i++) {
    const diff = target - calcOvr(pos, a);
    if (Math.abs(diff) < 0.5) break;
    for (const k of shiftable) a[k] += diff;
  }
  for (const k of keys) a[k] = clamp(Math.round(a[k]), 3, 99);
  return a;
}

export function makePlayer(w: World, r: Rng, nat: string, pos: Pos, age: number, target: number, clubId: number | null): Player {
  target = clamp(Math.round(target), 40, 94);
  const role = r.pick(ARCHETYPES[pos]).name;
  const a = makeAttrs(r, pos, target, role);
  const ovr = calcOvr(pos, a);
  const pot = clamp(age < 27 ? ovr + r.int(0, Math.round((27 - age) * 1.6)) : ovr, ovr, 96);
  const value = calcValue({ ovr, pot, age });
  const id = w.nextId++;
  const p: Player = {
    id, name: makeName(r, nat), nat, age, pos, role, attrs: a, ovr, pot, xp: 0, clubId, value,
    wage: Math.max(1000, Math.round(calcWage(value) * r.range(0.8, 1.15) / 500) * 500),
    contractEnd: clubId == null ? w.season : w.season + (r.chance(0.12) ? 0 : r.int(1, Math.max(1, Math.min(4, preferredYears(age))))),
    form: [], injury: null, ban: 0, fitness: 100, morale: 70,
    num: 0, skin: r.int(0, 4), hair: r.int(0, 5),
    cur: { season: w.season, clubId, apps: 0, goals: 0, assists: 0, cs: 0, ratingSum: 0, ovr0: ovr }, history: [], trophies: [],
  };
  w.players[id] = p;
  return p;
}

export function makeManager(w: World, r: Rng, nat: string, rating: number, clubId: number | null): Manager {
  rating = clamp(Math.round(rating), 45, 96);
  const id = w.nextId++;
  const m: Manager = {
    id, name: makeName(r, nat), nat, age: r.int(38, 66), rating, formation: r.pick(FORMATION_NAMES), style: r.pick(STYLES),
    clubId, wage: Math.max(5000, Math.round(Math.pow(rating - 45, 2) * 55 / 1000) * 1000),
    cur: { season: w.season, clubId, w: 0, d: 0, l: 0 }, history: [], trophies: [],
  };
  w.managers[id] = m;
  return m;
}

export function assignNumbers(squad: Player[], r: Rng) {
  const used = new Set(squad.filter(p => p.num > 0).map(p => p.num));
  for (const p of squad) {
    if (p.num > 0) continue;
    let n = p.pos === 'GK' && !used.has(1) ? 1 : r.int(2, 40);
    while (used.has(n)) n = n >= 99 ? 2 : n + 1;
    p.num = n; used.add(n);
  }
}

export function makeFreeAgent(w: World, r: Rng): Player {
  const pos = r.pick(SQUAD_TEMPLATE);
  return makePlayer(w, r, r.pick(FOREIGN), pos, r.int(19, 33), 62 + r.gauss() * 5, null);
}

/** Academy graduate: young, raw, with room to grow. */
export function makeYouth(w: World, r: Rng, club: Club, pos?: Pos): Player {
  const lg = w.leagues[club.leagueId];
  const p = makePlayer(w, r, r.chance(0.7) ? lg.nat : r.pick(FOREIGN), pos ?? r.pick(SQUAD_TEMPLATE), r.int(17, 19), clubLevel(club.rep) - 11 + r.gauss() * 3, club.id);
  p.name = uniqueName(r, p.nat, new Set(squadOf(w, club.id).filter(q => q !== p).map(q => q.name)));
  p.pot = clamp(p.ovr + r.int(8, 22), p.ovr, 95);
  p.value = calcValue(p);
  p.wage = Math.max(1000, Math.round(calcWage(p.value) * 0.6 / 500) * 500);
  p.contractEnd = w.season + r.int(2, 4);
  return p;
}

const historicTitles = (r: Rng, rep: number) => Math.max(0, Math.round(Math.pow(Math.max(0, rep - 68), 1.6) / 4 + r.gauss() * 2));
export const wageHeadroom = (rep: number) => 1.02 + Math.max(0, rep - 60) * 0.0015;

export function newWorld(seed: number, startYear = 2026): World {
  const r = new Rng(seed);
  const w: World = {
    version: 4, seed, season: startYear, day: 0, userClubId: -1, players: {}, managers: {}, clubs: [], leagues: [],
    fixtures: [], history: [], news: [], nextId: 1, settings: { halfMinutes: 3, difficulty: 'normal' }, pendingReview: null, talks: {},
  };
  (leagueData as { name: string; country: string; nat: string; clubs: { name: string; short: string; colors: string[]; rep: number; appeal: number }[] }[]).forEach((ld, li) => {
    const league: League = { id: li, name: ld.name, country: ld.country, nat: ld.nat, clubIds: [] };
    for (const cd of ld.clubs) {
      const id = w.clubs.length;
      const club: Club = {
        id, leagueId: li, name: cd.name, short: cd.short, colors: [cd.colors[0], cd.colors[1]], rep: cd.rep, appeal: cd.appeal ?? 60,
        titles: historicTitles(r, cd.rep), expect: 0,
        budget: Math.round(baseBudget(cd.rep) * r.range(0.75, 1.25) / 500_000) * 500_000,
        wageBudget: 0, managerId: null, lineup: null, trophies: [], autoPick: true, userEdited: false, plan: null,
      };
      w.clubs.push(club); league.clubIds.push(id);
      const level = clubLevel(cd.rep);
      const count: Partial<Record<Pos, number>> = {};
      const squad: Player[] = [];
      const taken = new Set<string>();
      for (const pos of SQUAD_TEMPLATE) {
        const depth = count[pos] ?? 0; count[pos] = depth + 1;
        const age = r.int(18, 34);
        let target = level + DEPTH_OFFSET[Math.min(depth, 3)] + r.gauss() * 2;
        if (age < 22) target -= (22 - age) * 1.5;
        if (age > 31) target -= (age - 31) * 0.8;
        const pl = makePlayer(w, r, pickNat(r, ld.nat), pos, age, target, id);
        pl.name = taken.has(pl.name) ? uniqueName(r, pl.nat, taken) : (taken.add(pl.name), pl.name);
        squad.push(pl);
      }
      assignNumbers(squad, r);
      const mgr = makeManager(w, r, pickNat(r, ld.nat), 38 + cd.rep * 0.5 + r.gauss() * 4, id);
      club.managerId = mgr.id;
      club.wageBudget = Math.round((squad.reduce((s, p) => s + p.wage, 0) + mgr.wage) * wageHeadroom(cd.rep) / 1000) * 1000;
    }
    w.leagues.push(league);
  });
  for (let i = 0; i < FREE_AGENT_TARGET; i++) makeFreeAgent(w, r);
  for (let i = 0; i < 24; i++) makeManager(w, r, r.pick(FOREIGN), 58 + r.next() * 28, null);
  setExpectations(w);
  return w;
}

/** Brings saves from older versions up to date. */
export function migrateWorld(w: World): World {
  if ((w.version ?? 1) < 2) migrateToV2(w);
  if (w.version < 3) {
    // v1.2: form, injuries, suspensions and coach selection
    for (const p of Object.values(w.players)) { p.form = p.form ?? []; p.injury = p.injury ?? null; p.ban = p.ban ?? 0; }
    for (const c of w.clubs) { c.autoPick = c.autoPick ?? true; c.userEdited = c.userEdited ?? false; c.plan = c.plan ?? null; }
    w.version = 3;
  }
  if (w.version < 4) {
    // v1.3: fatigue and morale
    for (const p of Object.values(w.players)) { p.fitness = p.fitness ?? 100; p.morale = p.morale ?? 70; }
    w.version = 4;
  }
  return w;
}

function migrateToV2(w: World) {
  const r = new Rng(w.seed + 4242);
  const byName = new Map<string, number>();
  for (const ld of leagueData as { clubs: { name: string; appeal: number }[] }[]) for (const c of ld.clubs) byName.set(c.name, c.appeal);
  w.talks = w.talks ?? {};
  for (const p of Object.values(w.players)) {
    p.xp = p.xp ?? 0;
    p.role = p.role ?? r.pick(ARCHETYPES[p.pos]).name;
    p.contractEnd = p.contractEnd ?? (p.clubId == null ? w.season : w.season + r.int(0, Math.min(3, preferredYears(p.age))));
    p.cur.ovr0 = p.cur.ovr0 ?? p.ovr;
  }
  for (const c of w.clubs) {
    c.appeal = c.appeal ?? byName.get(c.name) ?? 60;
    c.titles = c.titles ?? historicTitles(r, c.rep);
    c.budget = Math.min(c.budget, Math.round(baseBudget(c.rep) * 1.25 / 500_000) * 500_000);
    const bill = squadOf(w, c.id).reduce((s, p) => s + p.wage, 0) + (c.managerId != null ? w.managers[c.managerId]?.wage ?? 0 : 0);
    c.wageBudget = Math.round(bill * wageHeadroom(c.rep) / 1000) * 1000;
  }
  setExpectations(w);
  w.version = 2;
}
