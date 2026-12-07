import type { Attrs, Club, Lineup, Manager, Player, Pos, World } from './types';

// ---------- RNG ----------
export class Rng {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0 || 1; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(a: number, b: number) { return a + Math.floor(this.next() * (b - a + 1)); }
  range(a: number, b: number) { return a + this.next() * (b - a); }
  pick<T>(arr: T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p: number) { return this.next() < p; }
  gauss() { return (this.next() + this.next() + this.next() + this.next() - 2) * 1.22; }
  poisson(lambda: number) {
    const L = Math.exp(-lambda); let k = 0; let p = 1;
    do { k++; p *= this.next(); } while (p > L);
    return k - 1;
  }
  weighted<T>(items: T[], w: (t: T) => number): T {
    const ws = items.map(w); const total = ws.reduce((a, b) => a + b, 0);
    let r = this.next() * total;
    for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
  }
}
// Non-seeded shared RNG for live play
export const rng = new Rng((Date.now() ^ (Math.random() * 1e9)) >>> 0);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ---------- Positions & formations ----------
export const POS_ORDER: Pos[] = ['GK', 'CB', 'LB', 'RB', 'DM', 'CM', 'AM', 'LW', 'RW', 'ST'];
export const POS_GROUP: Record<Pos, 'GK' | 'DEF' | 'MID' | 'ATT'> = {
  GK: 'GK', CB: 'DEF', LB: 'DEF', RB: 'DEF', DM: 'MID', CM: 'MID', AM: 'MID', LW: 'ATT', RW: 'ATT', ST: 'ATT',
};

const OVR_W: Record<Pos, Partial<Attrs>> = {
  GK: { gk: 0.85, phy: 0.1, pas: 0.05 },
  CB: { def: 0.5, phy: 0.3, pac: 0.1, pas: 0.1 },
  LB: { def: 0.35, pac: 0.25, pas: 0.15, phy: 0.15, dri: 0.1 },
  RB: { def: 0.35, pac: 0.25, pas: 0.15, phy: 0.15, dri: 0.1 },
  DM: { def: 0.35, pas: 0.3, phy: 0.2, dri: 0.1, pac: 0.05 },
  CM: { pas: 0.4, dri: 0.2, def: 0.15, phy: 0.1, sho: 0.1, pac: 0.05 },
  AM: { pas: 0.3, dri: 0.3, sho: 0.25, pac: 0.15 },
  LW: { pac: 0.3, dri: 0.3, sho: 0.2, pas: 0.2 },
  RW: { pac: 0.3, dri: 0.3, sho: 0.2, pas: 0.2 },
  ST: { sho: 0.5, pac: 0.2, dri: 0.15, phy: 0.15 },
};
export const keyAttrs = (pos: Pos) => Object.keys(OVR_W[pos]) as (keyof Attrs)[];
export function calcOvr(pos: Pos, a: Attrs): number {
  let s = 0;
  for (const [k, w] of Object.entries(OVR_W[pos])) s += a[k as keyof Attrs] * (w as number);
  return Math.round(s);
}

export interface Slot { pos: Pos; x: number; y: number }
const GK: Slot = { pos: 'GK', x: 0.04, y: 0.5 };
const back4: Slot[] = [
  { pos: 'LB', x: 0.22, y: 0.14 }, { pos: 'CB', x: 0.17, y: 0.38 }, { pos: 'CB', x: 0.17, y: 0.62 }, { pos: 'RB', x: 0.22, y: 0.86 },
];
export const FORMATIONS: Record<string, Slot[]> = {
  '4-4-2': [GK, ...back4,
    { pos: 'LW', x: 0.47, y: 0.12 }, { pos: 'CM', x: 0.41, y: 0.38 }, { pos: 'CM', x: 0.41, y: 0.62 }, { pos: 'RW', x: 0.47, y: 0.88 },
    { pos: 'ST', x: 0.7, y: 0.4 }, { pos: 'ST', x: 0.7, y: 0.6 }],
  '4-3-3': [GK, ...back4,
    { pos: 'DM', x: 0.33, y: 0.5 }, { pos: 'CM', x: 0.46, y: 0.3 }, { pos: 'CM', x: 0.46, y: 0.7 },
    { pos: 'LW', x: 0.68, y: 0.14 }, { pos: 'ST', x: 0.74, y: 0.5 }, { pos: 'RW', x: 0.68, y: 0.86 }],
  '4-2-3-1': [GK, ...back4,
    { pos: 'DM', x: 0.33, y: 0.37 }, { pos: 'DM', x: 0.33, y: 0.63 },
    { pos: 'LW', x: 0.6, y: 0.14 }, { pos: 'AM', x: 0.57, y: 0.5 }, { pos: 'RW', x: 0.6, y: 0.86 },
    { pos: 'ST', x: 0.75, y: 0.5 }],
  '3-5-2': [GK,
    { pos: 'CB', x: 0.18, y: 0.27 }, { pos: 'CB', x: 0.16, y: 0.5 }, { pos: 'CB', x: 0.18, y: 0.73 },
    { pos: 'LB', x: 0.42, y: 0.1 }, { pos: 'DM', x: 0.33, y: 0.5 }, { pos: 'CM', x: 0.47, y: 0.34 }, { pos: 'CM', x: 0.47, y: 0.66 }, { pos: 'RB', x: 0.42, y: 0.9 },
    { pos: 'ST', x: 0.71, y: 0.4 }, { pos: 'ST', x: 0.71, y: 0.6 }],
  '5-3-2': [GK,
    { pos: 'LB', x: 0.27, y: 0.1 }, { pos: 'CB', x: 0.18, y: 0.3 }, { pos: 'CB', x: 0.16, y: 0.5 }, { pos: 'CB', x: 0.18, y: 0.7 }, { pos: 'RB', x: 0.27, y: 0.9 },
    { pos: 'CM', x: 0.43, y: 0.28 }, { pos: 'DM', x: 0.37, y: 0.5 }, { pos: 'CM', x: 0.43, y: 0.72 },
    { pos: 'ST', x: 0.7, y: 0.4 }, { pos: 'ST', x: 0.7, y: 0.6 }],
};
export const FORMATION_NAMES = Object.keys(FORMATIONS);

const NEAR: [Pos, Pos, number][] = [
  ['LB', 'RB', 0.93], ['LW', 'RW', 0.94], ['DM', 'CM', 0.94], ['CM', 'AM', 0.94], ['AM', 'LW', 0.9], ['AM', 'RW', 0.9],
  ['ST', 'AM', 0.88], ['ST', 'LW', 0.88], ['ST', 'RW', 0.88], ['CB', 'DM', 0.88], ['CB', 'LB', 0.85], ['CB', 'RB', 0.85],
  ['LB', 'LW', 0.85], ['RB', 'RW', 0.85], ['LB', 'DM', 0.8], ['RB', 'DM', 0.8], ['CM', 'LW', 0.82], ['CM', 'RW', 0.82],
];
export function posFit(player: Pos, slot: Pos): number {
  if (player === slot) return 1;
  if (player === 'GK' || slot === 'GK') return 0.3;
  for (const [a, b, f] of NEAR) if ((a === player && b === slot) || (b === player && a === slot)) return f;
  return 0.72;
}

// ---------- World helpers ----------
export const squadOf = (w: World, clubId: number): Player[] =>
  Object.values(w.players).filter(p => p.clubId === clubId).sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || b.ovr - a.ovr);
export const managerOf = (w: World, c: Club): Manager | null => (c.managerId != null ? w.managers[c.managerId] ?? null : null);

/** Greedy best-fit lineup. `score` rates a player in a slot (default: rating × positional fit). */
export function autoLineup(squad: Player[], formation: string, score: (p: Player, slot: Pos) => number = (p, slot) => p.ovr * posFit(p.pos, slot)): Lineup {
  const slots = FORMATIONS[formation] ?? FORMATIONS['4-4-2'];
  const pairs: { s: number; p: Player; score: number }[] = [];
  slots.forEach((sl, s) => squad.forEach(p => pairs.push({ s, p, score: score(p, sl.pos) })));
  pairs.sort((a, b) => b.score - a.score);
  const starters: number[] = new Array(slots.length).fill(-1);
  const used = new Set<number>();
  for (const pr of pairs) {
    if (starters[pr.s] !== -1 || used.has(pr.p.id)) continue;
    starters[pr.s] = pr.p.id; used.add(pr.p.id);
  }
  const rest = squad.filter(p => !used.has(p.id)).sort((a, b) => b.ovr - a.ovr);
  const bench: Player[] = [];
  const gk = rest.find(p => p.pos === 'GK'); if (gk) bench.push(gk);
  for (const p of rest) { if (bench.length >= 7) break; if (!bench.includes(p) && p.pos !== 'GK') bench.push(p); }
  return { formation: FORMATIONS[formation] ? formation : '4-4-2', starters, bench: bench.map(p => p.id) };
}

/** Fit to play: not injured and not suspended. */
export const isAvailable = (w: World, p: Player) => (!p.injury || p.injury.until <= absDay(w)) && !(p.ban > 0);
/** Average of the last five match ratings (6.6 = neutral when there's no history). */
export const formOf = (p: Player) => (p.form?.length ? p.form.reduce((a, b) => a + b, 0) / p.form.length : 6.6);
export const availableSquad = (w: World, clubId: number) => squadOf(w, clubId).filter(p => isAvailable(w, p));
export const fitnessOf = (p: Player) => p.fitness ?? 100;
export const moraleOf = (p: Player) => p.morale ?? 70;
export function moraleLabel(m: number): { label: string; tone: 'good' | 'ok' | 'bad' } {
  if (m >= 85) return { label: 'Superb', tone: 'good' };
  if (m >= 68) return { label: 'Good', tone: 'good' };
  if (m >= 50) return { label: 'Okay', tone: 'ok' };
  if (m >= 30) return { label: 'Low', tone: 'bad' };
  return { label: 'Unhappy', tone: 'bad' };
}
/** How much tiredness and mood change a player's effective rating in simulated matches. */
export const conditionBonus = (p: Player) => -Math.max(0, 85 - fitnessOf(p)) * 0.2 + (moraleOf(p) - 65) * 0.03;

/** Returns a valid lineup for a club, replacing anyone who is injured, suspended or no longer at the club. */
export function getLineup(w: World, club: Club): Lineup {
  const squad = availableSquad(w, club.id);
  const mgr = managerOf(w, club);
  const formation = club.lineup?.formation ?? mgr?.formation ?? '4-4-2';
  if (!club.lineup) { club.lineup = autoLineup(squad, formation); return club.lineup; }
  const ids = new Set(squad.map(p => p.id));
  const lu = club.lineup;
  const seen = new Set<number>();
  const starters = lu.starters.map(id => (ids.has(id) && !seen.has(id) ? (seen.add(id), id) : -1));
  if (starters.length !== 11 || starters.includes(-1)) {
    const slots = FORMATIONS[formation];
    const free = squad.filter(p => !seen.has(p.id));
    for (let s = 0; s < 11; s++) {
      if (starters[s] !== undefined && starters[s] !== -1) continue;
      free.sort((a, b) => b.ovr * posFit(b.pos, slots[s].pos) - a.ovr * posFit(a.pos, slots[s].pos));
      const p = free.shift(); if (!p) break;
      starters[s] = p.id; seen.add(p.id);
    }
  }
  let bench = lu.bench.filter(id => ids.has(id) && !seen.has(id));
  bench.forEach(id => seen.add(id));
  for (const p of squad.slice().sort((a, b) => b.ovr - a.ovr)) {
    if (bench.length >= 7) break;
    if (!seen.has(p.id)) { bench.push(p.id); seen.add(p.id); }
  }
  bench = bench.slice(0, 7);
  club.lineup = { formation, starters, bench };
  return club.lineup;
}

const STR_W: Record<Pos, [number, number, number]> = {
  GK: [0, 0, 1.6], CB: [0, 0.1, 1], LB: [0.1, 0.3, 0.8], RB: [0.1, 0.3, 0.8], DM: [0.1, 0.8, 0.6],
  CM: [0.3, 1, 0.3], AM: [0.7, 0.8, 0.05], LW: [0.8, 0.5, 0.1], RW: [0.8, 0.5, 0.1], ST: [1, 0.2, 0],
};
/** How attacking/defensive a formation's shape is (sum of attack and defence weights across its slots). */
export function shapeOf(formation: string): { att: number; def: number } {
  const slots = FORMATIONS[formation] ?? FORMATIONS['4-4-2'];
  return { att: slots.reduce((s, sl) => s + STR_W[sl.pos][0], 0), def: slots.reduce((s, sl) => s + STR_W[sl.pos][2], 0) };
}
export interface Strength { att: number; mid: number; def: number; ovr: number }
export function teamStrength(w: World, club: Club, lu: Lineup): Strength {
  const slots = FORMATIONS[lu.formation] ?? FORMATIONS['4-4-2'];
  const sum = [0, 0, 0]; const ws = [0, 0, 0]; let tot = 0; let n = 0;
  lu.starters.forEach((id, i) => {
    const p = w.players[id]; if (!p || !slots[i]) return;
    // players in form play above their rating, players out of form below it
    const eff = p.ovr * posFit(p.pos, slots[i].pos) + (formOf(p) - 6.6) * 1.2 + conditionBonus(p);
    const wt = STR_W[slots[i].pos];
    for (let k = 0; k < 3; k++) { sum[k] += eff * wt[k]; ws[k] += wt[k]; }
    tot += eff; n++;
  });
  const missing = (11 - n) * 4; // playing short-handed hurts
  const shape = shapeOf(lu.formation);
  let att = sum[0] / (ws[0] || 1) - missing + (shape.att - 3.6) * 2.5;
  let mid = sum[1] / (ws[1] || 1) - missing;
  let def = sum[2] / (ws[2] || 1) - missing + (shape.def - 6.6) * 2.5;
  const m = managerOf(w, club);
  const bonus = m ? (m.rating - 70) * 0.06 : -2;
  att += bonus; mid += bonus; def += bonus;
  const st = m?.style ?? 'balanced';
  if (st === 'attacking') { att += 1.5; def -= 1.5; }
  if (st === 'defensive') { att -= 1.5; def += 1.5; }
  if (st === 'possession') { mid += 1.5; att -= 0.5; }
  if (st === 'counter') { att += 0.8; mid -= 1; def += 0.4; }
  return { att, mid, def, ovr: n ? tot / n : 0 };
}

// ---------- Money ----------
export function calcValue(p: { ovr: number; pot: number; age: number }): number {
  const base = Math.pow(1.18, p.ovr - 60) * 500_000;
  let af = 1.15;
  if (p.age < 22) af = 1.2 + Math.max(0, p.pot - p.ovr) * 0.05;
  else if (p.age >= 33) af = 0.3;
  else if (p.age >= 31) af = 0.55;
  else if (p.age >= 28) af = 0.9;
  const v = base * af;
  return Math.max(50_000, Math.round(v / 50_000) * 50_000);
}
export const calcWage = (value: number) => Math.max(1_000, Math.round(value / 260 / 500) * 500);
export function money(v: number): string {
  if (v < 0) return '-' + money(-v);
  if (v >= 1_000_000) return '€' + (v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1) + 'M';
  if (v >= 1_000) return '€' + Math.round(v / 1_000) + 'K';
  return '€' + v;
}

// ---------- Calendar ----------
export const SEASON_LENGTH = 322;
export function dateOf(season: number, day: number): Date { return new Date(season, 6, 1 + day); }
export function fmtDate(season: number, day: number): string {
  return dateOf(season, day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}
export const windowOpen = (day: number) => day <= 61 || (day >= 184 && day <= 214);
export const seasonLabel = (season: number) => `${season}/${String((season + 1) % 100).padStart(2, '0')}`;
/** A day counter that keeps increasing across seasons (used for cool-downs). */
export const absDay = (w: World) => w.season * 400 + w.day;
export const contractText = (end: number) => `Jun ${end + 1}`;

// ---------- Board & finances ----------
/** The board's baseline transfer allocation for a club of this reputation. */
export const baseBudget = (rep: number) => Math.max(1_000_000, Math.round(3_000_000 * Math.pow(1.117, rep - 65) / 500_000) * 500_000);
export function setExpectations(w: World) {
  for (const lg of w.leagues) lg.clubIds.slice().sort((a, b) => w.clubs[b].rep - w.clubs[a].rep).forEach((id, i) => { w.clubs[id].expect = i + 1; });
}
export function expectText(pos: number, size: number): string {
  if (pos === 1) return 'win the league';
  if (pos <= 4) return 'finish in the top four';
  if (pos <= 7) return 'push for the European places';
  if (pos <= Math.ceil(size / 2)) return 'finish in the top half';
  if (pos <= size - 4) return 'a safe mid-table finish';
  return 'stay out of the bottom three';
}
export const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
