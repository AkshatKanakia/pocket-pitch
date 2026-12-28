import { Rng, clamp, managerEffect, styleFit } from './core';
import type { Club, Manager, Style, World } from './types';

/** Overall rating from the four attributes: tactics count most. */
export const overallOf = (a: { tac: number; mot: number; lead: number; dev: number }) => Math.round(a.tac * 0.4 + a.mot * 0.2 + a.lead * 0.25 + a.dev * 0.15);

/** Gives a manager four attributes spread around his overall rating, so two 80-rated managers can be very different. */
export function rollAttributes(m: Manager, r: Rng) {
  const target = m.rating;
  const a = { tac: target + r.gauss() * 7, mot: target + r.gauss() * 9, lead: target + r.gauss() * 9, dev: target + r.gauss() * 10 };
  // shift so the weighted mix lands on the rating he already had
  const shift = target - (a.tac * 0.4 + a.mot * 0.2 + a.lead * 0.25 + a.dev * 0.15);
  m.tac = clamp(Math.round(a.tac + shift), 25, 99);
  m.mot = clamp(Math.round(a.mot + shift), 25, 99);
  m.lead = clamp(Math.round(a.lead + shift), 25, 99);
  m.dev = clamp(Math.round(a.dev + shift), 25, 99);
  m.rating = clamp(overallOf(m), 30, 99);
}

const CULTURES_BIG: Style[] = ['possession', 'attacking', 'possession', 'attacking', 'balanced', 'counter'];
const CULTURES: Style[] = ['balanced', 'attacking', 'defensive', 'possession', 'counter', 'balanced'];
/** A club's philosophy, fixed by its history: big clubs lean towards possession and attacking football. */
export function rollCulture(c: Club): Style {
  const r = new Rng(c.id * 7717 + 31);
  return r.pick(c.rep >= 78 ? CULTURES_BIG : CULTURES);
}

/** A manager takes over a club: his chemistry with it is rolled, and the dressing room gives him a fair start. */
export function joinClub(w: World, m: Manager, club: Club) {
  const r = new Rng(m.id * 92821 + club.id * 613 + w.season * 7 + w.day);
  m.chem = clamp(Math.round(r.gauss() * 1.1 * 10) / 10, -2.5, 2.5);
  m.room = clamp(58 + (m.lead - 60) * 0.3, 35, 80);
  m.games = 0;
}

/** After every match: results, leadership and motivation move the dressing room. */
export function afterMatch(w: World, club: Club, gf: number, ga: number, unhappy: number) {
  const m = club.managerId != null ? w.managers[club.managerId] : null;
  if (!m) return;
  const room = m.room ?? 60, lead = m.lead ?? m.rating;
  let d = gf > ga ? 1.6 : gf < ga ? -2.4 * (1.3 - lead / 100 * 0.6) : -0.2;
  // the hidden chemistry shows itself over time
  d += (m.chem ?? 0) * 0.25;
  // unhappy players in the squad poison the atmosphere
  d -= unhappy * 0.35 * (1.2 - lead / 100 * 0.5);
  // the room settles towards a level set by his leadership and motivation
  const target = 45 + lead * 0.22 + ((m.mot ?? m.rating) - 60) * 0.1;
  d += (target - room) * 0.03;
  m.room = clamp(Math.round((room + d) * 10) / 10, 5, 100);
  m.games = (m.games ?? 0) + 1;
}

export function roomLabel(room: number): { label: string; tone: 'good' | 'ok' | 'bad' } {
  if (room >= 75) return { label: 'Strongly behind him', tone: 'good' };
  if (room >= 60) return { label: 'Behind him', tone: 'good' };
  if (room >= 45) return { label: 'Mixed', tone: 'ok' };
  if (room >= 30) return { label: 'Doubts growing', tone: 'bad' };
  return { label: 'Lost the dressing room', tone: 'bad' };
}
/** How he suits the club, once he has been there long enough for anyone to tell (10 matches). */
export function fitLabel(w: World, m: Manager, club: Club): { label: string; tone: 'good' | 'ok' | 'bad' } {
  if ((m.games ?? 0) < 10) return { label: 'Too early to tell', tone: 'ok' };
  const v = styleFit(m.style, club.culture) + (m.chem ?? 0) * 0.8;
  if (v >= 1.5) return { label: 'Perfect fit', tone: 'good' };
  if (v >= 0.5) return { label: 'Good fit', tone: 'good' };
  if (v > -0.5) return { label: 'Average fit', tone: 'ok' };
  if (v > -1.5) return { label: 'Poor fit', tone: 'bad' };
  return { label: 'Not working out', tone: 'bad' };
}
/** For the user's club: the overall effect on results, in words. */
export function effectText(w: World, club: Club): string {
  const e = managerEffect(w, club);
  return `${e.total >= 0 ? '+' : ''}${e.total.toFixed(1)}`;
}

/**
 * Mid-season sackings: once a third of the league season has gone, boards of AI clubs lose patience with a manager
 * whose side is well below expectations, more quickly when the dressing room has turned against him.
 */
export function boardPatience(w: World, r: Rng, table: (leagueId: number) => { clubId: number; p: number }[], news: (c: Club, m: Manager, pos: number) => void) {
  for (const lg of w.leagues) {
    if (lg.kind !== 'pro') continue;
    const t = table(lg.id);
    const n = t.length;
    t.forEach((s, i) => {
      const c = w.clubs[s.clubId];
      if (c.id === w.userClubId || c.managerId == null || s.p < Math.max(8, Math.round((n - 1) * 0.3))) return;
      const m = w.managers[c.managerId];
      if (!m || (m.games ?? 99) < 8) return;
      const pos = i + 1, gap = pos - c.expect, room = m.room ?? 60;
      let p = 0;
      if (gap >= 4 && pos > n * 0.45) p = 0.02 + (gap - 4) * 0.012;
      if (pos > n - 3 && c.expect <= n - 5) p += 0.04;
      if (room < 30) p += 0.04;
      if (p > 0 && r.chance(Math.min(0.25, p))) {
        news(c, m, pos);
        c.managerId = null; m.clubId = null; m.sackedBy = c.id; m.chem = undefined; m.room = undefined; m.games = undefined;
        c.lineup = null;
      }
    });
  }
}
