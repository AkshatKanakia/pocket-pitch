import { FORMATIONS, POS_GROUP, Rng, SEASON_LENGTH, absDay, autoLineup, fitnessOf, moraleOf, baseBudget, calcOvr, calcValue, clamp, expectText, getLineup, isAvailable, keyAttrs, managerOf, money, ordinal, seasonLabel, setExpectations, squadOf, teamStrength } from './core';
import { prepareLineup } from './coach';
import { FREE_AGENT_TARGET, assignNumbers, makeFreeAgent, makeYouth } from './generate';
import { addNews, aiDaily, processContracts, roundWage, wageBill } from './transfers';
import type { Award, BoardReview, Fixture, GoalEvent, LeagueHistory, Lineup, Player, Pos, Standing, World } from './types';

// ---------- Fixtures ----------
export function makeFixtures(w: World) {
  w.fixtures = [];
  const r = new Rng(w.seed + w.season * 31);
  let id = 1;
  for (const lg of w.leagues) {
    const teams = lg.clubIds.slice();
    for (let i = teams.length - 1; i > 0; i--) { const j = r.int(0, i);[teams[i], teams[j]] = [teams[j], teams[i]]; }
    const n = teams.length; const half = n - 1;
    const rounds: [number, number][][] = [];
    const arr = teams.slice();
    for (let rd = 0; rd < half; rd++) {
      const ms: [number, number][] = [];
      for (let i = 0; i < n / 2; i++) {
        const a = arr[i], b = arr[n - 1 - i];
        ms.push(rd % 2 === 0 ? [a, b] : [b, a]);
      }
      rounds.push(ms);
      arr.splice(1, 0, arr.pop()!);
    }
    const all = [...rounds, ...rounds.map(ms => ms.map(([a, b]) => [b, a] as [number, number]))];
    all.forEach((ms, rd) => {
      // 18-team leagues take a four-week winter break
      const day = 45 + rd * 7 + (n < 20 && rd >= 17 ? 28 : 0);
      for (const [home, away] of ms) w.fixtures.push({ id: id++, leagueId: lg.id, round: rd + 1, day, home, away, played: false, hg: 0, ag: 0 });
    });
  }
}

export function standings(w: World, leagueId: number): Standing[] {
  const map = new Map<number, Standing>();
  for (const id of w.leagues[leagueId].clubIds) map.set(id, { clubId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, form: [] });
  for (const f of w.fixtures) {
    if (f.leagueId !== leagueId || !f.played) continue;
    const h = map.get(f.home)!, a = map.get(f.away)!;
    h.p++; a.p++; h.gf += f.hg; h.ga += f.ag; a.gf += f.ag; a.ga += f.hg;
    if (f.hg > f.ag) { h.w++; a.l++; h.pts += 3; h.form.push('W'); a.form.push('L'); }
    else if (f.hg < f.ag) { a.w++; h.l++; a.pts += 3; h.form.push('L'); a.form.push('W'); }
    else { h.d++; a.d++; h.pts++; a.pts++; h.form.push('D'); a.form.push('D'); }
  }
  const out = [...map.values()];
  out.forEach(s => { s.gd = s.gf - s.ga; s.form = s.form.slice(-5); });
  return out.sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || w.clubs[x.clubId].name.localeCompare(w.clubs[y.clubId].name));
}

// ---------- Match simulation ----------
const SCORE_W: Record<Pos, number> = { GK: 0, CB: 0.35, LB: 0.4, RB: 0.4, DM: 0.5, CM: 1.2, AM: 2.2, LW: 2.6, RW: 2.6, ST: 3.6 };
const ASSIST_W: Record<Pos, number> = { GK: 0.05, CB: 0.4, LB: 1.5, RB: 1.5, DM: 1.2, CM: 2.5, AM: 3.5, LW: 3, RW: 3, ST: 1.5 };

export function expectedGoals(w: World, f: Fixture): [number, number] {
  const hc = w.clubs[f.home], ac = w.clubs[f.away];
  const hs = teamStrength(w, hc, getLineup(w, hc)), as = teamStrength(w, ac, getLineup(w, ac));
  const xh = 1.3 * Math.exp((hs.att - as.def + 0.5 * (hs.mid - as.mid)) / 30) * 1.08;
  const xa = 1.3 * Math.exp((as.att - hs.def + 0.5 * (as.mid - hs.mid)) / 30) * 0.93;
  return [clamp(xh, 0.15, 5), clamp(xa, 0.15, 5)];
}

export function pickGoal(w: World, lu: Lineup, r: Rng): { scorer: number | null; assist: number | null } {
  const slots = FORMATIONS[lu.formation] ?? FORMATIONS['4-4-2'];
  const items = lu.starters.map((id, i) => ({ p: w.players[id], pos: slots[i].pos })).filter(x => x.p);
  if (!items.length) return { scorer: null, assist: null };
  const sc = r.weighted(items, x => SCORE_W[x.pos] * Math.pow(x.p.attrs.sho / 70, 2) + 0.01);
  let assist: number | null = null;
  if (r.chance(0.74)) {
    const others = items.filter(x => x !== sc);
    if (others.length) assist = r.weighted(others, x => ASSIST_W[x.pos] * Math.pow(x.p.attrs.pas / 70, 2)).p.id;
  }
  return { scorer: sc.p.id, assist };
}

export function simulateScore(w: World, f: Fixture, r: Rng, fromMin = 0): { hg: number; ag: number; events: GoalEvent[] } {
  const [xh, xa] = expectedGoals(w, f);
  const frac = (90 - fromMin) / 90;
  const hg = r.poisson(xh * frac), ag = r.poisson(xa * frac);
  const events: GoalEvent[] = [];
  const hl = getLineup(w, w.clubs[f.home]), al = getLineup(w, w.clubs[f.away]);
  for (let i = 0; i < hg; i++) events.push({ min: r.int(fromMin + 1, 90), home: true, ...pickGoal(w, hl, r) });
  for (let i = 0; i < ag; i++) events.push({ min: r.int(fromMin + 1, 90), home: false, ...pickGoal(w, al, r) });
  events.sort((a, b) => a.min - b.min);
  return { hg, ag, events };
}

// ---------- Player development ----------
const ageFactor = (age: number) => (age <= 19 ? 2 : age <= 21 ? 1.6 : age <= 23 ? 1.25 : age <= 26 ? 0.8 : age <= 29 ? 0.4 : 0);
const gapFactor = (p: Player) => clamp((p.pot - p.ovr) / 5, 0.3, 1.5);
/** XP from one match: only good performances count, and young players with headroom learn fastest. */
export const matchXp = (p: Player, rating: number) => 12 * ageFactor(p.age) * clamp((rating - 5.8) / 1.2, 0, 2) * gapFactor(p);
/** A small weekly amount from training so unused youngsters still creep forward, much slower than playing. */
export const trainingXp = (p: Player) => (p.age <= 23 ? 1.2 * ageFactor(p.age) * gapFactor(p) : 0);
/** Expected XP per match at a 7.0 rating, used to show the player's growth speed. */
export const growthRate = (p: Player) => (p.ovr >= p.pot ? 0 : matchXp(p, 7));

function levelUp(p: Player) {
  const keys = keyAttrs(p.pos);
  const start = p.ovr;
  for (let i = 0; i < 20 && p.ovr <= start; i++) {
    const k = keys[Math.floor(Math.random() * keys.length)];
    if (p.attrs[k] >= 99) continue;
    p.attrs[k]++;
    p.ovr = calcOvr(p.pos, p.attrs);
  }
  p.value = calcValue(p);
}

export function gainXp(w: World, p: Player, amount: number) {
  if (p.ovr >= p.pot) { p.xp = 0; return; }
  p.xp += amount;
  while (p.xp >= 100 && p.ovr < p.pot) {
    p.xp -= 100;
    levelUp(p);
    if (p.clubId === w.userClubId) addNews(w, 'info', `📈 ${p.name} has improved to ${p.ovr} OVR.`);
  }
  if (p.ovr >= p.pot) p.xp = 0;
}

// ---------- Injuries & discipline ----------
const MINOR = ['Hamstring strain', 'Ankle knock', 'Calf strain', 'Dead leg', 'Groin strain', 'Back spasm'];
const MODERATE = ['Torn hamstring', 'Sprained ankle', 'Knee ligament strain', 'Broken toe', 'Thigh tear'];
const SERIOUS = ['Broken leg', 'Cruciate ligament injury', 'Torn calf muscle', 'Fractured foot', 'Achilles injury'];
export const durationText = (days: number) => (days < 14 ? `${days} days` : `${Math.round(days / 7)} weeks`);
/** Chance of picking up an injury in a match: weaker, older players break down more often. */
const injuryChance = (p: Player) => 0.034 * (1 + (70 - p.attrs.phy) / 60) * (p.age >= 31 ? 1.3 : 1) * (fitnessOf(p) < 80 ? 1 + (80 - fitnessOf(p)) / 30 : 1);
/** Running load per position: wide players and midfielders cover the most ground. */
const WORKLOAD: Record<Pos, number> = { GK: -12, CB: 3, LB: 8, RB: 8, DM: 6, CM: 8, AM: 6, LW: 7, RW: 7, ST: 5 };
/** Fitness used by a full match: stronger, younger players tire less. */
export const matchCost = (p: Player, slot: Pos) => (22 + WORKLOAD[slot]) * (1.25 - p.attrs.phy / 200) * (p.age >= 30 ? 1.1 : 1);
/** Fitness regained per day. */
export const dailyRecovery = (p: Player) => 2 + p.attrs.phy * 0.012 - (p.age >= 30 ? 0.6 : 0);

export function injure(w: World, p: Player, r: Rng, where = 'in the match') {
  const roll = r.next();
  const [type, days] = roll < 0.55 ? [r.pick(MINOR), r.int(5, 14)] : roll < 0.88 ? [r.pick(MODERATE), r.int(15, 45)] : [r.pick(SERIOUS), r.int(50, 160)];
  p.injury = { type, until: absDay(w) + days };
  if (p.clubId === w.userClubId) addNews(w, 'info', `🚑 ${p.name} picked up a ${type.toLowerCase()} ${where} — out for about ${durationText(days)}.`);
}

export interface CardEvent { id: number; yellows: number; red: boolean }
function applyCard(w: World, p: Player, yellow: boolean, red: boolean, secondYellow: boolean, r: Rng) {
  if (red) {
    p.cur.reds = (p.cur.reds ?? 0) + 1;
    const n = secondYellow ? 1 : r.int(1, 3);
    p.ban += n;
    if (p.clubId === w.userClubId) addNews(w, 'info', `🟥 ${p.name} was sent off and is suspended for ${n} match${n > 1 ? 'es' : ''}.`);
  } else if (yellow) {
    p.cur.yellows = (p.cur.yellows ?? 0) + 1;
    if (p.cur.yellows % 5 === 0) {
      p.ban += 1;
      if (p.clubId === w.userClubId) addNews(w, 'info', `🟨 ${p.name} has picked up ${p.cur.yellows} yellow cards and misses the next match.`);
    }
  }
}
const YELLOW_RATE: Record<Pos, number> = { GK: 0.05, CB: 0.21, LB: 0.19, RB: 0.19, DM: 0.24, CM: 0.16, AM: 0.11, LW: 0.1, RW: 0.1, ST: 0.13 };
const subFit = (pos: Pos, slot: Pos) => (pos === slot ? 1 : POS_GROUP[pos] === POS_GROUP[slot] ? 0.92 : 0.75);

/**
 * Applies a finished match (simulated or played) to the world: result, ratings, form, XP, cards, suspensions, injuries,
 * substitutes (simulated matches only) and the manager's record.
 */
export function finalizeMatch(w: World, f: Fixture, hg: number, ag: number, events: GoalEvent[], r: Rng,
  opts: { perf?: Record<number, number>; cards?: CardEvent[]; played?: boolean; subs?: { off: number; on: number; min: number }[] } = {}) {
  f.played = true; f.hg = hg; f.ag = ag;
  const user = f.home === w.userClubId || f.away === w.userClubId;
  if (user) f.events = events;
  for (const home of [true, false]) {
    const club = w.clubs[home ? f.home : f.away];
    const lu = getLineup(w, club);
    const slots = FORMATIONS[lu.formation] ?? FORMATIONS['4-4-2'];
    const gf = home ? hg : ag, ga = home ? ag : hg;
    const result = gf > ga ? 0.3 : gf < ga ? -0.3 : 0;
    const m = managerOf(w, club);
    if (m) { if (gf > ga) m.cur.w++; else if (gf < ga) m.cur.l++; else m.cur.d++; }
    // suspended players have now served this match
    for (const p of squadOf(w, club.id)) if (p.ban > 0) p.ban--;
    const ratings = new Map<number, number>();
    const minutes = new Map<number, { min: number; slot: Pos }>();
    const starterIds = lu.starters.filter(id => w.players[id]);
    lu.starters.forEach((id, i) => { if (w.players[id] && slots[i]) minutes.set(id, { min: 90, slot: slots[i].pos }); });
    lu.starters.forEach((id, i) => {
      const p = w.players[id]; if (!p || !slots[i]) return;
      const goals = events.filter(e => e.scorer === id).length;
      const assists = events.filter(e => e.assist === id).length;
      const grp = POS_GROUP[slots[i].pos];
      let rt = 6.4 + r.gauss() * 0.45 + goals * 0.9 + assists * 0.5 + result + (p.ovr - 75) * 0.015 + (opts.perf?.[id] ?? 0);
      if (grp === 'GK' || grp === 'DEF') { rt += ga === 0 ? 0.55 : -0.15 * ga; if (ga === 0) p.cur.cs++; }
      rt = clamp(rt, 4, 10);
      p.cur.apps++; p.cur.starts = (p.cur.starts ?? 0) + 1; p.cur.goals += goals; p.cur.assists += assists; p.cur.ratingSum += rt;
      ratings.set(id, rt);
    });
    // injuries
    const injured = starterIds.map(id => w.players[id]).filter(p => r.chance(injuryChance(p)));
    for (const p of injured) injure(w, p, r);
    // substitutes: injured players come off first, then up to three tactical changes
    if (!opts.played) {
      const bench = lu.bench.map(id => w.players[id]).filter(p => p && isAvailable(w, p));
      const outs: Player[] = [...injured];
      const tactical = starterIds.map(id => w.players[id]).filter(p => p.pos !== 'GK' && !outs.includes(p))
        .sort((a, b) => ((ratings.get(a.id) ?? 6) + (fitnessOf(a) - 85) * 0.02) - ((ratings.get(b.id) ?? 6) + (fitnessOf(b) - 85) * 0.02));
      const planned = r.int(1, 3);
      while (outs.length < planned && tactical.length) outs.push(tactical.shift()!);
      for (const off of outs.slice(0, 3)) {
        const offSlot = slots[lu.starters.indexOf(off.id)]?.pos ?? off.pos;
        const pool = bench.filter(b => (offSlot === 'GK') === (b.pos === 'GK'));
        if (!pool.length) continue;
        pool.sort((a, b) => b.ovr * subFit(b.pos, offSlot) - a.ovr * subFit(a.pos, offSlot));
        const sub = pool[0];
        bench.splice(bench.indexOf(sub), 1);
        const rt = clamp(6.3 + r.gauss() * 0.4 + result * 0.5 + (sub.ovr - 75) * 0.01, 5, 8.5);
        sub.cur.apps++; sub.cur.ratingSum += rt;
        ratings.set(sub.id, rt);
        const min = injured.includes(off) ? r.int(5, 80) : r.int(55, 85);
        minutes.set(off.id, { min, slot: offSlot });
        minutes.set(sub.id, { min: 90 - min, slot: offSlot });
      }
    }
    // substitutions made in a match the user played
    for (const s of opts.subs ?? []) {
      const on = w.players[s.on], off = w.players[s.off];
      if (!on || on.clubId !== club.id) continue;
      const offSlot = minutes.get(s.off)?.slot ?? off?.pos ?? on.pos;
      if (off) minutes.set(off.id, { min: s.min, slot: offSlot });
      minutes.set(on.id, { min: Math.max(1, 90 - s.min), slot: offSlot });
      const rt = clamp(6.3 + r.gauss() * 0.3 + result * 0.5 + (on.ovr - 75) * 0.01 + (opts.perf?.[on.id] ?? 0), 4.5, 9);
      on.cur.apps++; on.cur.ratingSum += rt;
      ratings.set(on.id, rt);
    }
    // fatigue: everyone who played loses fitness in proportion to the minutes they played
    for (const [id, m] of minutes) {
      const p = w.players[id];
      p.fitness = Math.max(30, fitnessOf(p) - matchCost(p, m.slot) * m.min / 90);
    }
    // cards
    if (opts.cards) {
      for (const c of opts.cards) { const p = w.players[c.id]; if (p && p.clubId === club.id) applyCard(w, p, c.yellows > 0, c.red, c.red && c.yellows >= 2, r); }
    } else {
      lu.starters.forEach((id, i) => {
        const p = w.players[id]; if (!p || !slots[i]) return;
        const yellow = r.chance(YELLOW_RATE[slots[i].pos]);
        const second = yellow && r.chance(0.04), straight = !yellow && r.chance(0.005);
        applyCard(w, p, yellow, second || straight, second, r);
      });
    }
    // form and development (substitutes learn at half speed)
    for (const [id, rt] of ratings) {
      const p = w.players[id];
      p.form = [...(p.form ?? []), Math.round(rt * 10) / 10].slice(-5);
      gainXp(w, p, matchXp(p, rt) * (starterIds.includes(id) ? 1 : 0.5));
    }
    // morale: players want minutes in line with their standing in the squad, and enjoy good games and wins
    const squad = squadOf(w, club.id);
    const key = new Set(autoLineup(squad, lu.formation).starters);
    const rotation = new Set(squad.filter(p => !key.has(p.id)).sort((a, b) => b.ovr - a.ovr).slice(0, 7).map(p => p.id));
    for (const p of squad) {
      const before = moraleOf(p);
      let d: number;
      if (ratings.has(p.id)) d = 1.2 + (ratings.get(p.id)! - 6.6) * 2 + (gf > ga ? 1.5 : gf < ga ? -1.5 : 0);
      else if (!isAvailable(w, p)) d = 0;
      else d = key.has(p.id) ? -3.5 : rotation.has(p.id) ? -1 : -0.3;
      p.morale = clamp(before + d, 5, 100);
      if (club.id === w.userClubId && before >= 30 && p.morale < 30) addNews(w, 'info', `😠 ${p.name} is unhappy with his situation at the club. Give him some games or he may want to leave.`);
    }
    if (club.id === w.userClubId) club.userEdited = false;
  }
}

// ---------- Calendar ----------
export const userFixtureToday = (w: World): Fixture | null =>
  w.fixtures.find(f => f.day === w.day && !f.played && (f.home === w.userClubId || f.away === w.userClubId)) ?? null;
export const nextUserFixture = (w: World): Fixture | null =>
  w.fixtures.filter(f => !f.played && (f.home === w.userClubId || f.away === w.userClubId)).sort((a, b) => a.day - b.day)[0] ?? null;

/** Plays every remaining fixture today (including the user's, if still unplayed) and moves to tomorrow. */
export function simDay(w: World) {
  const r = new Rng(w.seed * 13 + w.season * 1000 + w.day * 7 + 1);
  for (const f of w.fixtures) {
    if (f.day !== w.day || f.played) continue;
    // both coaches study the opponent and pick their team
    prepareLineup(w, w.clubs[f.home], w.clubs[f.away]);
    prepareLineup(w, w.clubs[f.away], w.clubs[f.home]);
    const res = simulateScore(w, f, r);
    finalizeMatch(w, f, res.hg, res.ag, res.events, r);
    if (f.home === w.userClubId || f.away === w.userClubId) {
      addNews(w, 'result', `${w.clubs[f.home].name} ${res.hg}–${res.ag} ${w.clubs[f.away].name}`);
    }
  }
  const now = absDay(w);
  for (const p of Object.values(w.players)) {
    const hurt = !!p.injury && p.injury.until > now;
    p.fitness = Math.min(hurt ? 75 : 100, fitnessOf(p) + dailyRecovery(p));
    if (hurt && p.fitness > 75) p.fitness = 75;
  }
  if (w.day % 7 === 3) {
    const today = absDay(w);
    for (const p of Object.values(w.players)) { const m = moraleOf(p); p.morale = m > 66 ? m - 0.4 : m < 64 ? m + 0.4 : m; }
    for (const p of Object.values(w.players)) {
      if (p.clubId == null) continue;
      if (p.age <= 23) gainXp(w, p, trainingXp(p));
      if (p.injury && p.injury.until <= today) {
        if (p.clubId === w.userClubId) addNews(w, 'info', `✅ ${p.name} has recovered from his ${p.injury.type.toLowerCase()} and is available again.`);
        p.injury = null;
      } else if (!p.injury && r.chance(0.0015)) injure(w, p, r, 'in training');
    }
  }
  aiDaily(w, r);
  w.day++;
  if (w.day >= SEASON_LENGTH) endSeason(w);
}

// ---------- Stats ----------
export const avgRating = (p: Player) => (p.cur.apps ? p.cur.ratingSum / p.cur.apps : 0);
export function leaders(w: World, leagueId: number, key: 'goals' | 'assists' | 'cs' | 'rating', n = 10): Player[] {
  const ids = new Set(w.leagues[leagueId].clubIds);
  const rounds = Math.max(1, ...w.fixtures.filter(f => f.leagueId === leagueId && f.played).map(f => f.round));
  let ps = Object.values(w.players).filter(p => p.clubId != null && ids.has(p.clubId) && p.cur.apps > 0);
  if (key === 'rating') ps = ps.filter(p => p.cur.apps >= Math.max(1, rounds * 0.6));
  if (key === 'cs') ps = ps.filter(p => p.pos === 'GK');
  const val = (p: Player) => (key === 'rating' ? avgRating(p) : p.cur[key]);
  return ps.filter(p => val(p) > 0).sort((a, b) => val(b) - val(a) || a.cur.apps - b.cur.apps).slice(0, n);
}

// ---------- End of season ----------
/** Ageing: veterans decline, and youngsters who barely played see their ceiling drop. */
function ageAndAdjust(w: World, p: Player, r: Rng) {
  p.age++;
  if (p.age >= 30) {
    const drop = r.int(0, p.age >= 33 ? 4 : 2);
    if (drop) {
      for (const k of keyAttrs(p.pos)) p.attrs[k] = clamp(p.attrs[k] - drop + (r.chance(0.3) ? r.int(-1, 1) : 0), 3, 99);
      p.attrs.pac = clamp(p.attrs.pac - r.int(0, 2), 3, 99);
      p.ovr = calcOvr(p.pos, p.attrs);
    }
  }
  if (p.age <= 24 && p.clubId != null) {
    const apps = p.cur.apps, rt = avgRating(p);
    if (apps < 8 && p.pot > p.ovr) {
      p.pot = Math.max(p.ovr, p.pot - r.int(1, 3));
      if (p.clubId === w.userClubId) addNews(w, 'info', `📉 ${p.name}'s development has stalled after only ${apps} appearances. His potential has dropped to ${p.pot}.`);
    } else if (p.age <= 22 && apps >= 20 && rt >= 7.1) {
      p.pot = Math.min(96, p.pot + r.int(1, 3));
      if (p.clubId === w.userClubId) addNews(w, 'info', `🌟 ${p.name} had a breakthrough season. His potential has risen to ${p.pot}.`);
    }
  }
  if (p.pot < p.ovr) p.pot = p.ovr;
  p.value = calcValue(p);
  if (p.clubId == null) p.wage = roundWage(p.value / 260);
}

function verdict(diff: number, champion: boolean): string {
  if (champion) return 'Outstanding — the board is delighted with the title.';
  if (diff >= 4) return 'Far beyond expectations. The board rewards you handsomely.';
  if (diff >= 1) return 'Better than expected. The board is pleased.';
  if (diff >= -1) return 'Roughly what the board expected.';
  if (diff >= -4) return 'Disappointing. The board has tightened the purse strings.';
  return 'Unacceptable. The board has slashed your budget.';
}

export function endSeason(w: World) {
  const r = new Rng(w.seed * 7 + w.season * 97);
  const label = seasonLabel(w.season);
  const leagues: LeagueHistory[] = [];
  const finish = new Map<number, number>();
  let userPos = 0;
  for (const lg of w.leagues) {
    const table = standings(w, lg.id);
    const champ = w.clubs[table[0].clubId];
    const title = `${lg.name} Champion`;
    champ.trophies.push({ season: w.season, title });
    for (const p of squadOf(w, champ.id)) if (p.cur.apps > 0) p.trophies.push({ season: w.season, title });
    const cm = managerOf(w, champ); if (cm) cm.trophies.push({ season: w.season, title });
    table.forEach((s, i) => {
      const c = w.clubs[s.clubId];
      finish.set(c.id, i + 1);
      if (c.id === w.userClubId) userPos = i + 1;
      const m = managerOf(w, c); if (m) m.cur.pos = i + 1;
      const expected = lg.clubIds.slice().sort((a, b) => w.clubs[b].rep - w.clubs[a].rep).indexOf(c.id);
      c.rep = clamp(Math.round((c.rep + (expected - i) * 0.2) * 10) / 10, 58, 95);
    });
    const awards: Award[] = [];
    const give = (titleA: string, p: Player | undefined, detail: string) => {
      if (!p) return;
      p.trophies.push({ season: w.season, title: `${lg.name} ${titleA}` });
      awards.push({ title: titleA, playerId: p.id, name: p.name, club: p.clubId != null ? w.clubs[p.clubId].name : '-', detail });
    };
    const g = leaders(w, lg.id, 'goals', 1)[0]; give('Golden Boot', g, `${g?.cur.goals} goals`);
    const a = leaders(w, lg.id, 'assists', 1)[0]; give('Playmaker Award', a, `${a?.cur.assists} assists`);
    const pl = leaders(w, lg.id, 'rating', 1)[0]; give('Player of the Season', pl, `${pl ? avgRating(pl).toFixed(2) : ''} avg rating`);
    const gl = leaders(w, lg.id, 'cs', 1)[0]; give('Golden Glove', gl, `${gl?.cur.cs} clean sheets`);
    const young = leaders(w, lg.id, 'rating', 400).find(p => p.age <= 21); give('Young Player of the Season', young, `${young ? avgRating(young).toFixed(2) : ''} avg rating, age ${young?.age}`);
    if (cm) { cm.trophies.push({ season: w.season, title: `${lg.name} Manager of the Season` }); awards.push({ title: 'Manager of the Season', managerId: cm.id, name: cm.name, club: champ.name, detail: `${cm.cur.w}W ${cm.cur.d}D ${cm.cur.l}L` }); }
    const best = leaders(w, lg.id, 'rating', 600);
    const tots: LeagueHistory['tots'] = [];
    const want: [string, number][] = [['GK', 1], ['DEF', 4], ['MID', 3], ['ATT', 3]];
    for (const [grp, n] of want) for (const p of best.filter(q => POS_GROUP[q.pos] === grp).slice(0, n)) {
      tots.push({ playerId: p.id, name: p.name, pos: p.pos, club: w.clubs[p.clubId!].name, rating: avgRating(p) });
      p.trophies.push({ season: w.season, title: `${lg.name} Team of the Season` });
    }
    leagues.push({ leagueId: lg.id, champion: champ.id, table: table.map(s => ({ clubId: s.clubId, pts: s.pts, gd: s.gd })), awards, tots });
    addNews(w, 'award', `${champ.name} are ${label} ${lg.name} champions!`);
  }

  // Managers: archive, sack strugglers
  for (const m of Object.values(w.managers)) {
    if (m.clubId != null || m.cur.w + m.cur.d + m.cur.l > 0) m.history.push({ ...m.cur });
    m.age++;
    if (m.clubId != null && m.clubId !== w.userClubId && m.cur.pos != null) {
      const n = w.leagues[w.clubs[m.clubId].leagueId].clubIds.length;
      if (m.cur.pos > n - 3 && r.chance(0.45)) { w.clubs[m.clubId].managerId = null; m.clubId = null; }
    }
    if (m.clubId == null && m.age > 70) { delete w.managers[m.id]; continue; }
    m.cur = { season: w.season + 1, clubId: m.clubId, w: 0, d: 0, l: 0 };
  }
  // Players: archive, age, retire
  for (const p of Object.values(w.players)) {
    if (p.cur.apps > 0 || p.clubId != null) p.history.push({ ...p.cur, ovr: p.ovr });
    ageAndAdjust(w, p, r);
    const retire = (p.age >= 34 && r.chance((p.age - 33) * 0.3)) || (p.clubId == null && p.age >= 33);
    if (retire) {
      if (p.clubId != null) addNews(w, 'info', `${p.name} (${w.clubs[p.clubId].name}) retires at ${p.age}.`);
      delete w.players[p.id];
    }
  }
  processContracts(w, r);
  for (const p of Object.values(w.players)) {
    p.cur = { season: w.season + 1, clubId: p.clubId, apps: 0, goals: 0, assists: 0, cs: 0, ratingSum: 0, ovr0: p.ovr };
    // pre-season: everyone is fresh again and moods settle halfway back to normal
    p.fitness = p.injury ? 75 : 100;
    p.morale = moraleOf(p) * 0.5 + 35;
  }

  // Academy call-ups keep every squad playable
  for (const c of w.clubs) {
    const squad = squadOf(w, c.id);
    const need: Pos[] = [];
    if (squad.filter(p => p.pos === 'GK').length < 2) need.push('GK');
    while (squad.length + need.length < 18) need.push(r.pick(['CB', 'LB', 'RB', 'CM', 'DM', 'AM', 'LW', 'RW', 'ST'] as Pos[]));
    for (const pos of need) {
      const y = makeYouth(w, r, c, pos);
      y.cur.season = w.season + 1;
      if (c.id === w.userClubId) addNews(w, 'info', `🎓 Academy graduate ${y.name} (${y.pos}, ${y.ovr}, potential ${y.pot}) has been promoted to the first team.`);
    }
    assignNumbers(squadOf(w, c.id), r);
  }

  // The board sets next season's budgets from this season's performance
  let board: BoardReview | undefined;
  for (const c of w.clubs) {
    const pos = finish.get(c.id) ?? c.expect;
    const diff = c.expect - pos, champ = pos === 1;
    const perfMult = clamp(1 + diff * 0.07 + (champ ? 0.25 : 0), 0.45, 1.9);
    const oldBudget = c.budget, oldWage = c.wageBudget;
    c.budget = Math.round((baseBudget(c.rep) * perfMult + Math.max(0, c.budget) * 0.25) / 500_000) * 500_000;
    const bill = wageBill(w, c.id);
    c.wageBudget = Math.round(Math.max(bill * 0.95, c.wageBudget * clamp(1 + diff * 0.015 + (champ ? 0.03 : 0), 0.93, 1.1)) / 1000) * 1000;
    if (c.id === w.userClubId) board = { expect: c.expect, pos, oldBudget, budget: c.budget, oldWageBudget: oldWage, wageBudget: c.wageBudget, verdict: verdict(diff, champ) };
  }
  w.history.push({ season: w.season, leagues, userPos, userClubId: w.userClubId, board });
  w.pendingReview = w.season;

  w.season++;
  let free = Object.values(w.players).filter(p => p.clubId == null).length;
  while (free++ < FREE_AGENT_TARGET) makeFreeAgent(w, r);
  w.day = 0;
  makeFixtures(w);
  setExpectations(w);
  const uc = w.clubs[w.userClubId];
  if (uc) {
    const size = w.leagues[uc.leagueId].clubIds.length;
    addNews(w, 'info', `New season ${seasonLabel(w.season)}. The board expects you to ${expectText(uc.expect, size)} (${ordinal(uc.expect)}). Transfer budget: ${money(uc.budget)}, wage budget ${money(uc.wageBudget)}/wk.`);
  }
}
