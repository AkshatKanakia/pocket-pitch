import { Rng, sat0, wk } from './core';
import type { Fixture, League, World } from './types';

/**
 * The season calendar works in league weeks: week k starts on the Saturday wk(season, k) (week 0 is mid-August).
 * Within a week: Sat +0, Sun +1, Tue +3, Wed +4, Thu +5. Week -1 is the weekend of the super cups.
 */
export const INTL_BREAKS = [3, 8, 13, 31];
/** Weeks with European matches (Tuesday and Thursday). */
export const EURO_WEEKS = [4, 6, 9, 11, 14, 16, 17, 22, 23, 27, 28, 29, 30, 33, 34, 36, 37];
/** Midweeks each country keeps free for its cups. */
export const CUP_MIDWEEKS: Record<string, number[]> = {
  ENG: [-1, 1, 5, 10, 18, 21, 25],
  ESP: [10, 15, 20, 21, 25, 26, 32],
  GER: [10, 15, 25, 35],
  ITA: [5, 15, 18, 24, 32, 35, 38],
  FRA: [25, 32, 35],
};

export interface LeagueCal { start: number; end: number; breaks: boolean; blocked: number[]; winter: number[] }
/** When each division plays: first and last week, whether it stops for internationals, and weekends given to the cup. */
export function leagueCal(lg: League): LeagueCal {
  const key = `${lg.nat}${lg.tier}`;
  switch (key) {
    case 'ENG1': return { start: 0, end: 40, breaks: true, blocked: [20, 24, 39], winter: [] };
    case 'ENG2': return { start: 0, end: 37, breaks: true, blocked: [20, 24], winter: [] };
    case 'ENG3': case 'ENG4': return { start: 0, end: 37, breaks: false, blocked: [12, 15, 20], winter: [] };
    case 'ESP1': return { start: 0, end: 40, breaks: true, blocked: [], winter: [] };
    case 'ESP2': return { start: 0, end: 38, breaks: true, blocked: [], winter: [] };
    case 'GER1': case 'GER2': return { start: 1, end: 38, breaks: true, blocked: [], winter: [19, 20] };
    case 'GER3': return { start: 1, end: 38, breaks: false, blocked: [], winter: [19, 20] };
    case 'ITA1': return { start: 1, end: 40, breaks: true, blocked: [], winter: [] };
    case 'ITA2': return { start: 1, end: 37, breaks: true, blocked: [], winter: [] };
    case 'FRA1': return { start: 0, end: 38, breaks: true, blocked: [], winter: [18, 19] };
    case 'FRA2': return { start: 0, end: 37, breaks: true, blocked: [], winter: [18, 19] };
  }
  return { start: 0, end: 37, breaks: true, blocked: [], winter: [] };
}
export const weekOf = (season: number, day: number) => Math.floor((day - sat0(season)) / 7);
/** Last day a league's regular season may use. */
export const leagueEndDay = (w: World, lg: League) => wk(w.season, leagueCal(lg).end);

function spread<T>(items: T[], n: number): T[] {
  if (n <= 0) return [];
  if (items.length <= n) return items.slice();
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(items[Math.round(i * (items.length - 1) / Math.max(1, n - 1))]);
  return out;
}

/** The match days of a league's rounds: weekends first, topped up with midweek rounds where the calendar is free. */
export function roundDays(w: World, lg: League, rounds: number): number[] {
  const cal = leagueCal(lg);
  const off = new Set([...cal.blocked, ...cal.winter, ...(cal.breaks ? INTL_BREAKS : [])]);
  const weekends: number[] = [];
  for (let k = cal.start; k <= cal.end; k++) if (!off.has(k)) weekends.push(k);
  const days = spread(weekends, rounds).map(k => wk(w.season, k));
  let need = rounds - days.length;
  if (need > 0) {
    const busy = new Set([...(CUP_MIDWEEKS[lg.nat] ?? []), ...cal.winter, ...(cal.breaks ? INTL_BREAKS : []), ...(lg.tier === 1 ? EURO_WEEKS : [])]);
    const cands: number[] = [];
    for (let k = cal.start + 1; k < cal.end; k++) if (!busy.has(k)) cands.push(k);
    const mids = spread(cands, need).map(k => wk(w.season, k) + (lg.tier === 1 ? 4 : 3));
    days.push(...mids);
    need -= mids.length;
    // a very crowded calendar: use the remaining Tuesdays, then Thursdays
    for (let k = cal.start + 1; need > 0 && k < cal.end; k++) {
      for (const d of [3, 5]) {
        const day = wk(w.season, k) + d;
        if (need > 0 && !days.includes(day)) { days.push(day); need--; }
      }
    }
  }
  return days.sort((a, b) => a - b);
}

/** Double round robin with the circle method; each club alternates home and away as much as possible. */
export function leagueFixtures(w: World, lg: League): Fixture[] {
  const r = new Rng(w.seed + w.season * 31 + lg.id * 977);
  const teams = lg.clubIds.slice();
  for (let i = teams.length - 1; i > 0; i--) { const j = r.int(0, i); [teams[i], teams[j]] = [teams[j], teams[i]]; }
  const n = teams.length, half = n - 1;
  const rounds: [number, number][][] = [];
  const arr = teams.slice();
  for (let rd = 0; rd < half; rd++) {
    const ms: [number, number][] = [];
    for (let i = 0; i < n / 2; i++) {
      const a = arr[i], b = arr[n - 1 - i];
      // a club's slot moves one place each round, so alternating by slot alternates home and away
      const aHome = i === 0 ? rd % 2 === 0 : i % 2 === 0;
      ms.push(aHome ? [a, b] : [b, a]);
    }
    rounds.push(ms);
    arr.splice(1, 0, arr.pop()!);
  }
  const all = [...rounds, ...rounds.map(ms => ms.map(([a, b]) => [b, a] as [number, number]))];
  const days = roundDays(w, lg, all.length);
  const out: Fixture[] = [];
  all.forEach((ms, rd) => {
    for (const [home, away] of ms) out.push({ id: w.nextId++, leagueId: lg.id, round: rd + 1, day: days[rd], home, away, played: false, hg: 0, ag: 0 });
  });
  return out;
}

/**
 * Cup and European ties take priority: a league match within a day of one of them is moved to the nearest free
 * midweek (both clubs need two clear days either side), as in real life.
 */
export function resolveClashes(w: World, clubs: Iterable<number>, notify?: (f: Fixture, from: number) => void) {
  const byClub = new Map<number, Fixture[]>();
  for (const f of w.fixtures) {
    if (f.played || f.day < w.day) continue;
    for (const c of [f.home, f.away]) { let a = byClub.get(c); if (!a) byClub.set(c, a = []); a.push(f); }
  }
  const free = (club: number, day: number, skip: Fixture) => (byClub.get(club) ?? []).every(g => g === skip || Math.abs(g.day - day) > 2);
  for (const club of clubs) {
    for (const g of (byClub.get(club) ?? []).slice()) {
      if (g.comp) continue;
      const clash = (byClub.get(club) ?? []).some(h => h !== g && h.comp && Math.abs(h.day - g.day) <= 1);
      if (!clash) continue;
      const lg = w.leagues[g.leagueId];
      const last = leagueEndDay(w, lg) - 1;
      const base = weekOf(w.season, g.day);
      let moved = false;
      for (let step = 0; step <= 16 && !moved; step++) {
        const k = base + (step % 2 === 0 ? step / 2 : -(step + 1) / 2);
        for (const d of [3, 4, 2]) {
          const day = wk(w.season, k) + d;
          if (day <= w.day || day > last) continue;
          if (free(g.home, day, g) && free(g.away, day, g)) { const from = g.day; g.day = day; notify?.(g, from); moved = true; break; }
        }
      }
    }
  }
}
