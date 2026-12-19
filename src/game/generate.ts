import leagueData from '../data/leagues.json';
import nonLeagueData from '../data/nonleague.json';
import europeData from '../data/europe.json';
import { NAMES, NAME_ALIAS } from '../data/names';
import { Rng, FORMATION_NAMES, baseBudget, calcOvr, calcValue, calcWage, clamp, clubLevel, dirtySquads, setExpectations, squadOf } from './core';
import type { Attrs, Club, League, LeagueKind, Manager, Player, Pos, Style, World } from './types';

interface ClubData { name: string; short: string; colors: string[]; rep: number; appeal: number }
interface LeagueData { name: string; country: string; nat: string; tier?: number; clubs: ClubData[] }
const LEAGUES = leagueData as LeagueData[];
const NONLEAGUE = nonLeagueData as LeagueData[];
const EUROPE = europeData as LeagueData[];

const SQUAD_TEMPLATE: Pos[] = ['GK', 'GK', 'GK', 'CB', 'CB', 'CB', 'CB', 'LB', 'LB', 'RB', 'RB', 'DM', 'DM', 'CM', 'CM', 'CM', 'AM', 'LW', 'LW', 'RW', 'RW', 'ST', 'ST', 'ST'];
const DEPTH_OFFSET = [3, 1, -3, -5];
const STYLES: Style[] = ['attacking', 'balanced', 'defensive', 'possession', 'counter'];
/** Rest-of-Europe guest clubs carry smaller squads (they only play European matches). */
const GUEST_TEMPLATE: Pos[] = ['GK', 'GK', 'CB', 'CB', 'CB', 'LB', 'RB', 'DM', 'CM', 'CM', 'CM', 'AM', 'LW', 'RW', 'RW', 'ST', 'ST', 'LB', 'CB', 'LW'];
const FOREIGN = ['BRA', 'NED', 'ARG', 'POR', 'ENG', 'ESP', 'GER', 'ITA', 'FRA'];
export const FREE_AGENT_TARGET = 170;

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
  const pool = NAMES[nat] ?? NAMES[NAME_ALIAS[nat]] ?? NAMES.ENG;
  return `${r.pick(pool.first)} ${r.pick(pool.last)}`;
}
/** A name not already used in `taken` (squads shouldn't have two players with the same name). */
function uniqueName(r: Rng, nat: string, taken: Set<string>): string {
  let n = makeName(r, nat);
  for (let i = 0; i < 12 && taken.has(n); i++) n = makeName(r, nat);
  taken.add(n);
  return n;
}
/** Bigger clubs recruit abroad more; lower divisions are mostly home-grown. */
const pickNat = (r: Rng, home: string, rep = 70) => (r.chance(rep >= 60 ? 0.62 : rep >= 40 ? 0.8 : 0.9) ? home : r.pick(FOREIGN));
export { clubLevel };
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
  if (clubId != null) dirtySquads();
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

/** Free agents come in every quality, roughly matching the spread of clubs that might sign them. */
export function makeFreeAgent(w: World, r: Rng): Player {
  const pos = r.pick(SQUAD_TEMPLATE);
  const pro = w.clubs.filter(c => !c.squadless);
  const lvl = pro.length ? clubLevel(r.pick(pro).rep) - 4 : 62;
  return makePlayer(w, r, r.pick(FOREIGN), pos, r.int(19, 33), lvl + r.gauss() * 4, null);
}

/** Academy graduate: young, raw, with room to grow. */
export function makeYouth(w: World, r: Rng, club: Club, pos?: Pos): Player {
  const lg = w.leagues[club.leagueId];
  const p = makePlayer(w, r, r.chance(0.7) ? lg.nat : r.pick(FOREIGN), pos ?? r.pick(SQUAD_TEMPLATE), r.int(17, 19), clubLevel(club.rep) - 11 + r.gauss() * 3, club.id);
  p.name = uniqueName(r, p.nat, new Set(squadOf(w, club.id).filter(q => q !== p).map(q => q.name)));
  p.pot = clamp(p.ovr + r.int(8, 22), p.ovr, 95);
  p.academy = club.id;
  p.value = calcValue(p);
  p.wage = Math.max(1000, Math.round(calcWage(p.value) * 0.6 / 500) * 500);
  p.contractEnd = w.season + r.int(2, 4);
  return p;
}

const historicTitles = (r: Rng, rep: number) => Math.max(0, Math.round(Math.pow(Math.max(0, rep - 68), 1.6) / 4 + r.gauss() * 2));
export const wageHeadroom = (rep: number) => 1.02 + Math.max(0, rep - 60) * 0.0015;

function addClub(w: World, r: Rng, league: League, cd: ClubData, squadless: boolean): Club {
  const id = w.clubs.length;
  const club: Club = {
    id, leagueId: league.id, name: cd.name, short: cd.short, colors: [cd.colors[0], cd.colors[1]], rep: cd.rep, appeal: cd.appeal ?? 60,
    titles: historicTitles(r, cd.rep), expect: 0,
    budget: squadless ? 0 : Math.round(baseBudget(cd.rep) * r.range(0.75, 1.25) / 100_000) * 100_000,
    wageBudget: 0, managerId: null, lineup: null, trophies: [], autoPick: true, userEdited: false, plan: null,
    ledger: {}, records: {}, past: [],
  };
  if (squadless) club.squadless = true;
  w.clubs.push(club); league.clubIds.push(id);
  return club;
}

/** Gives a club a full squad and a manager (new clubs, and non-league sides promoted into the pyramid). */
export function buildSquad(w: World, r: Rng, club: Club, template: Pos[] = SQUAD_TEMPLATE) {
  const nat = w.leagues[club.leagueId].nat;
  const level = clubLevel(club.rep);
  const count: Partial<Record<Pos, number>> = {};
  const squad: Player[] = [];
  const taken = new Set<string>();
  for (const pos of template) {
    const depth = count[pos] ?? 0; count[pos] = depth + 1;
    const age = r.int(18, 34);
    let target = level + DEPTH_OFFSET[Math.min(depth, 3)] + r.gauss() * 2;
    if (age < 22) target -= (22 - age) * 1.5;
    if (age > 31) target -= (age - 31) * 0.8;
    const pl = makePlayer(w, r, pickNat(r, nat, club.rep), pos, age, target, club.id);
    pl.name = taken.has(pl.name) ? uniqueName(r, pl.nat, taken) : (taken.add(pl.name), pl.name);
    squad.push(pl);
  }
  assignNumbers(squad, r);
  const free = Object.values(w.managers).filter(m => m.clubId == null && Math.abs(m.rating - (38 + club.rep * 0.5)) < 6);
  const mgr = free.length && r.chance(0.5) ? r.pick(free) : makeManager(w, r, pickNat(r, nat, club.rep), 38 + club.rep * 0.5 + r.gauss() * 4, null);
  mgr.clubId = club.id; mgr.cur = { season: w.season, clubId: club.id, w: 0, d: 0, l: 0 };
  club.managerId = mgr.id;
  club.squadless = false;
  club.lineup = null;
  club.wageBudget = Math.round((squad.reduce((s, p) => s + p.wage, 0) + mgr.wage) * wageHeadroom(club.rep) / 1000) * 1000;
  if (!club.budget) club.budget = Math.round(baseBudget(club.rep) / 100_000) * 100_000;
}

/**
 * A club that drops out of the professional pyramid keeps only its name: its best players become free agents, the
 * rest stay behind in non-league football (they leave the game), and the manager becomes available.
 */
export function dropSquad(w: World, club: Club) {
  const squad = squadOf(w, club.id).sort((a, b) => b.ovr - a.ovr);
  squad.forEach((p, i) => {
    if (i < 5 && p.age < 32) { p.clubId = null; p.cur.clubId = null; p.contractEnd = w.season; p.num = 0; }
    else { p.clubId = null; delete w.players[p.id]; }
  });
  const m = club.managerId != null ? w.managers[club.managerId] : null;
  if (m) m.clubId = null;
  club.managerId = null; club.lineup = null; club.plan = null; club.squadless = true; club.budget = 0; club.wageBudget = 0;
  dirtySquads();
}

function addLeague(w: World, ld: LeagueData, kind: LeagueKind): League {
  const league: League = { id: w.leagues.length, name: ld.name, country: ld.country, nat: ld.nat, clubIds: [], tier: ld.tier ?? 1, kind };
  w.leagues.push(league);
  return league;
}

/** Appends every division, non-league pool and European guest that the world doesn't have yet (new worlds and v1 saves). */
function addMissingClubs(w: World, r: Rng) {
  const have = new Set(w.leagues.map(l => l.name));
  for (const ld of LEAGUES) {
    if (have.has(ld.name)) continue;
    const lg = addLeague(w, ld, 'pro');
    for (const cd of ld.clubs) buildSquad(w, r, addClub(w, r, lg, cd, false));
  }
  for (const ld of NONLEAGUE) {
    if (have.has(ld.name)) continue;
    const lg = addLeague(w, ld, 'nonleague');
    for (const cd of ld.clubs) addClub(w, r, lg, cd, true);
  }
  for (const ld of EUROPE) {
    if (have.has(ld.name)) continue;
    const lg = addLeague(w, { ...ld, tier: 1 }, 'foreign');
    for (const cd of ld.clubs) buildSquad(w, r, addClub(w, r, lg, cd, false), GUEST_TEMPLATE);
  }
}

export function newWorld(seed: number, startYear = 2026): World {
  const r = new Rng(seed);
  const w: World = {
    version: 5, seed, season: startYear, day: 0, userClubId: -1, players: {}, managers: {}, clubs: [], leagues: [],
    fixtures: [], history: [], news: [], nextId: 1, settings: { halfMinutes: 3, difficulty: 'normal', sound: true, assist: true }, pendingReview: null, talks: {},
    comps: [], holders: {}, coef: {}, euro: null, watch: [], nextTie: 1,
  };
  for (let i = 0; i < 40; i++) makeManager(w, r, r.pick(FOREIGN), 40 + r.next() * 46, null);
  addMissingClubs(w, r);
  for (let i = 0; i < FREE_AGENT_TARGET; i++) makeFreeAgent(w, r);
  setExpectations(w);
  return w;
}

/** Brings saves from older versions up to date. Returns true if the season's calendar has to be rebuilt by the caller. */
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
  if (w.version < 5) migrateToV5(w);
  dirtySquads();
  return w;
}

/** v2.0: lower divisions, non-league and European clubs, cups, club records. */
function migrateToV5(w: World) {
  const r = new Rng(w.seed + 5555);
  for (const lg of w.leagues) { lg.tier = lg.tier ?? 1; lg.kind = lg.kind ?? 'pro'; }
  w.settings = { ...w.settings, sound: true, assist: true };
  w.comps = []; w.holders = {}; w.coef = {}; w.euro = null; w.watch = []; w.nextTie = 1;
  // last season's champions defend their titles in the super cups
  const last = w.history[w.history.length - 1];
  if (last) for (const l of last.leagues) w.holders[`L${l.leagueId}`] = l.champion;
  for (const c of w.clubs) {
    c.ledger = {}; c.records = {}; c.past = [];
    // rebuild each club's league history and player ledger from the season archives
    for (const h of w.history) {
      const lh = h.leagues.find(l => l.leagueId === c.leagueId);
      const pos = lh ? lh.table.findIndex(t => t.clubId === c.id) + 1 : 0;
      if (pos) c.past.push({ season: h.season, leagueId: c.leagueId, pos, note: pos === 1 ? 'Champions' : undefined });
    }
  }
  for (const p of Object.values(w.players)) {
    for (const line of p.history) if (line.clubId != null) addToLedger(w, p, line.clubId, line.season, line.apps, line.goals, line.assists, line.cs);
  }
  addMissingClubs(w, r);
  let free = Object.values(w.players).filter(p => p.clubId == null).length;
  while (free++ < FREE_AGENT_TARGET) makeFreeAgent(w, r);
  setExpectations(w);
  w.rebuild = true;
  w.version = 5;
}

/** Adds a season (or part of one) to a player's all-time record at a club. */
export function addToLedger(w: World, p: Player, clubId: number, season: number, apps: number, goals: number, assists: number, cs: number) {
  const c = w.clubs[clubId];
  if (!c || c.squadless || apps <= 0) return;
  c.ledger = c.ledger ?? {};
  const l = c.ledger[p.id] ?? (c.ledger[p.id] = { name: p.name, pos: p.pos, nat: p.nat, apps: 0, goals: 0, assists: 0, cs: 0, first: season, last: season, trophies: 0 });
  l.apps += apps; l.goals += goals; l.assists += assists; l.cs += cs;
  l.first = Math.min(l.first, season); l.last = Math.max(l.last, season); l.pos = p.pos;
  if (p.academy === clubId) l.academy = true;
}

function migrateToV2(w: World) {
  const r = new Rng(w.seed + 4242);
  const byName = new Map<string, number>();
  for (const ld of LEAGUES) for (const c of ld.clubs) byName.set(c.name, c.appeal);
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
