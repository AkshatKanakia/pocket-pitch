import { COUNTRIES, FORMATIONS, POS_GROUP, Rng, SEASON_LENGTH, absDay, autoLineup, devFactor, fitnessOf, moraleOf, baseBudget, calcOvr, calcValue, clamp, countryLeagues, dirtySquads, expectText, getLineup, isAvailable, keyAttrs, managerOf, money, ordinal, seasonLabel, sat0, setExpectations, squadOf } from './core';
import { afterMatch, boardPatience } from './managers';
import { prepareLineup } from './coach';
import { FREE_AGENT_TARGET, addToLedger, assignNumbers, buildSquad, dropSquad, makeFreeAgent, makeYouth } from './generate';
import { addNews, aiDaily, freeAgentWeek, processContracts, roundWage, wageBill } from './transfers';
import { advanceComps, compById, compStatus, createSeasonComps, decider, euroQualifiers, importance, movements, seasonCoefficients } from './comps';
import { leagueFixtures } from './calendar';
import { simPens, simulateScore, standings } from './sim';
import type { Award, BoardReview, Club, CompResult, Fixture, GoalEvent, LeagueHistory, Player, Pos, World } from './types';

export { simulateScore, standings } from './sim';

// ---------- Season set-up ----------
/** Builds a season: league calendars for every division, the domestic cups, super cups and European competitions. */
export function startSeason(w: World) {
  w.fixtures = [];
  for (const lg of w.leagues) if (lg.kind === 'pro') w.fixtures.push(...leagueFixtures(w, lg));
  createSeasonComps(w);
  w.rebuild = false;
}

/** v2 saves: rebuild the calendar for the new divisions, cups and Europe. */
export function migrateSeason(w: World) {
  if (!w.rebuild) return;
  if (!w.fixtures.some(f => f.played)) { startSeason(w); return; }
  // mid-season: keep the top-flight fixtures, give the new divisions a calendar and catch them up to today
  const r = new Rng(w.seed + 77);
  const have = new Set(w.fixtures.map(f => f.leagueId));
  for (const lg of w.leagues) {
    if (lg.kind !== 'pro' || have.has(lg.id)) continue;
    for (const f of leagueFixtures(w, lg)) {
      w.fixtures.push(f);
      if (f.day < w.day) { const res = simulateScore(w, f, r); finalizeMatch(w, f, res.hg, res.ag, res.events, r); }
    }
  }
  for (const p of Object.values(w.players)) { if (p.clubId !== w.userClubId) { p.fitness = 100; p.injury = null; p.ban = 0; } }
  w.comps = [];
  w.rebuild = false;
}

// ---------- Player development ----------
/** Competition for places: a young player with a rival of similar quality in his position trains harder (+25%). */
function rivalry(w: World, p: Player): number {
  if (p.clubId == null) return 1;
  return squadOf(w, p.clubId).some(q => q.id !== p.id && q.pos === p.pos && Math.abs(q.ovr - p.ovr) <= 3) ? 1.25 : 1;
}
const ageFactor = (age: number) => (age <= 19 ? 2 : age <= 21 ? 1.6 : age <= 23 ? 1.25 : age <= 26 ? 0.8 : age <= 29 ? 0.4 : 0);
const gapFactor = (p: Player) => clamp((p.pot - p.ovr) / 6, 0.3, 1.2);
/**
 * XP from one match: only good performances count, and young players with headroom learn fastest. `dev` is the
 * club's development factor (the manager's youth development, 0.8-1.2). A top prospect playing every week gains
 * about 5-7 OVR a season; v2.0 gave twice as much, so raw youngsters became stars within months.
 */
export const matchXp = (p: Player, rating: number, dev = 1) => 6.5 * ageFactor(p.age) * clamp((rating - 5.8) / 1.2, 0, 2) * gapFactor(p) * dev;
/** A small weekly amount from training so unused youngsters still creep forward, much slower than playing. */
export const trainingXp = (p: Player, dev = 1) => (p.age <= 23 ? 1.2 * ageFactor(p.age) * gapFactor(p) * dev : 0);
/** XP needed for the next point of OVR: the last steps towards world class are the hardest. */
export const levelCost = (ovr: number) => 100 * (1 + Math.max(0, ovr - 75) * 0.05);
/** Expected OVR gained per match at a 7.0 rating, scaled to 100 XP per point, used to show the player's growth speed. */
export const growthRate = (p: Player) => (p.ovr >= p.pot ? 0 : matchXp(p, 7) * 100 / levelCost(p.ovr));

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
  while (p.xp >= levelCost(p.ovr) && p.ovr < p.pot) {
    p.xp -= levelCost(p.ovr);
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
const injuryChance = (p: Player) => 0.034 * (p.pos === 'GK' ? 0.4 : 1) * (1 + (70 - Math.max(p.attrs.phy, p.pos === 'GK' ? 70 : 0)) / 60) * (p.age >= 31 ? 1.3 : 1) * (fitnessOf(p) < 80 ? 1 + (80 - fitnessOf(p)) / 30 : 1);
/** Running load per position: wide players and midfielders cover the most ground. */
const WORKLOAD: Record<Pos, number> = { GK: -12, CB: 3, LB: 8, RB: 8, DM: 6, CM: 8, AM: 6, LW: 7, RW: 7, ST: 5 };
/**
 * Fitness used by a full match: stronger, younger players tire less. A weekly match is now sustainable for almost
 * everyone, so first-choice players play most games and rotation comes from congested weeks, form and close rivals
 * (v2.0 drained ~27% a game and the best midfielders started barely half the league season).
 */
export const matchCost = (p: Player, slot: Pos) => (17 + WORKLOAD[slot] * 0.8) * (1.25 - p.attrs.phy / 200) * (p.age >= 30 ? 1.1 : 1);
/** Fitness regained per day. */
export const dailyRecovery = (p: Player) => 2 + p.attrs.phy * 0.012 - (p.age >= 30 ? 0.6 : 0);

export function injure(w: World, p: Player, r: Rng, where = 'in the match') {
  const roll = r.next();
  const [type, days] = roll < 0.55 ? [r.pick(MINOR), r.int(5, 14)] : roll < 0.88 ? [r.pick(MODERATE), r.int(15, 45)] : [r.pick(SERIOUS), r.int(50, 160)];
  p.injury = { type, until: absDay(w) + days };
  if (p.clubId === w.userClubId) addNews(w, 'info', `🚑 ${p.name} picked up ${/^[aeiou]/i.test(type) ? 'an' : 'a'} ${type.toLowerCase()} ${where} — out for about ${durationText(days)}.`);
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
 * substitutes (simulated matches only), club records and the manager's record. League matches count towards the
 * league statistics, cup and European matches towards the competition statistics.
 */
export function finalizeMatch(w: World, f: Fixture, hg: number, ag: number, events: GoalEvent[], r: Rng,
  opts: { perf?: Record<number, number>; cards?: CardEvent[]; played?: boolean; subs?: { off: number; on: number; min: number }[]; aet?: boolean; pens?: [number, number] } = {}) {
  f.played = true; f.hg = hg; f.ag = ag;
  if (opts.aet) f.aet = true;
  if (opts.pens) f.pens = opts.pens;
  const comp = f.comp ? compById(w, f.comp) : null;
  const league = !comp;
  const user = f.home === w.userClubId || f.away === w.userClubId;
  const lastRound = !!comp && f.tie != null && f.round === comp.rounds.length;
  if (user || lastRound || (comp && comp.kind !== 'cup')) f.events = events;
  const full = opts.aet ? 120 : 90;
  for (const home of [true, false]) {
    const club = w.clubs[home ? f.home : f.away];
    const gf = home ? hg : ag, ga = home ? ag : hg;
    noteRecord(w, club, gf, ga, home ? f.away : f.home, comp?.short ?? 'League');
    if (club.squadless) continue;
    const lu = getLineup(w, club);
    const slots = FORMATIONS[lu.formation] ?? FORMATIONS['4-4-2'];
    const result = gf > ga ? 0.3 : gf < ga ? -0.3 : 0;
    const m = managerOf(w, club);
    if (m && league) { if (gf > ga) m.cur.w++; else if (gf < ga) m.cur.l++; else m.cur.d++; }
    // suspended players have now served this match
    for (const p of squadOf(w, club.id)) if (p.ban > 0) p.ban--;
    const ratings = new Map<number, number>();
    const minutes = new Map<number, { min: number; slot: Pos }>();
    const starterIds = lu.starters.filter(id => w.players[id]);
    const line = (p: Player, goals: number, assists: number, rt: number, start: boolean, cs: boolean) => {
      if (league) {
        p.cur.apps++; p.cur.goals += goals; p.cur.assists += assists; p.cur.ratingSum += rt;
        if (start) p.cur.starts = (p.cur.starts ?? 0) + 1;
        if (cs) p.cur.cs++;
      } else {
        p.cur.capps = (p.cur.capps ?? 0) + 1; p.cur.cgoals = (p.cur.cgoals ?? 0) + goals; p.cur.cassists = (p.cur.cassists ?? 0) + assists;
        const st = comp!.stats[p.id] ?? (comp!.stats[p.id] = { name: p.name, clubId: club.id, apps: 0, goals: 0, assists: 0 });
        st.apps++; st.goals += goals; st.assists += assists; st.clubId = club.id;
      }
    };
    lu.starters.forEach((id, i) => { if (w.players[id] && slots[i]) minutes.set(id, { min: full, slot: slots[i].pos }); });
    lu.starters.forEach((id, i) => {
      const p = w.players[id]; if (!p || !slots[i]) return;
      const goals = events.filter(e => e.scorer === id).length;
      const assists = events.filter(e => e.assist === id).length;
      const grp = POS_GROUP[slots[i].pos];
      let rt = 6.4 + r.gauss() * 0.45 + goals * 0.9 + assists * 0.5 + result + (p.ovr - 75) * 0.015 + (opts.perf?.[id] ?? 0);
      const cs = (grp === 'GK' || grp === 'DEF') && ga === 0;
      if (grp === 'GK' || grp === 'DEF') rt += ga === 0 ? 0.55 : -0.15 * ga;
      rt = clamp(rt, 4, 10);
      line(p, goals, assists, rt, true, cs);
      ratings.set(id, rt);
    });
    // injuries
    const injured = starterIds.map(id => w.players[id]).filter(p => r.chance(injuryChance(p) * full / 90));
    for (const p of injured) injure(w, p, r);
    // substitutes: injured players come off first, then tactical changes (up to five)
    if (!opts.played) {
      const bench = lu.bench.map(id => w.players[id]).filter(p => p && isAvailable(w, p));
      const outs: Player[] = [...injured];
      const tactical = starterIds.map(id => w.players[id]).filter(p => p.pos !== 'GK' && !outs.includes(p))
        .sort((a, b) => ((ratings.get(a.id) ?? 6) + (fitnessOf(a) - 85) * 0.02) - ((ratings.get(b.id) ?? 6) + (fitnessOf(b) - 85) * 0.02));
      const planned = r.int(2, opts.aet ? 5 : 4);
      while (outs.length < planned && tactical.length) outs.push(tactical.shift()!);
      for (const off of outs.slice(0, 5)) {
        const offSlot = slots[lu.starters.indexOf(off.id)]?.pos ?? off.pos;
        const pool = bench.filter(b => (offSlot === 'GK') === (b.pos === 'GK'));
        if (!pool.length) continue;
        pool.sort((a, b) => b.ovr * subFit(b.pos, offSlot) - a.ovr * subFit(a.pos, offSlot));
        const sub = pool[0];
        bench.splice(bench.indexOf(sub), 1);
        const rt = clamp(6.3 + r.gauss() * 0.4 + result * 0.5 + (sub.ovr - 75) * 0.01, 5, 8.5);
        line(sub, 0, 0, rt, false, false);
        ratings.set(sub.id, rt);
        const min = injured.includes(off) ? r.int(5, 80) : r.int(55, 85);
        minutes.set(off.id, { min, slot: offSlot });
        minutes.set(sub.id, { min: full - min, slot: offSlot });
      }
    }
    // substitutions made in a match the user played
    for (const s of opts.subs ?? []) {
      const on = w.players[s.on], off = w.players[s.off];
      if (!on || on.clubId !== club.id) continue;
      const offSlot = minutes.get(s.off)?.slot ?? off?.pos ?? on.pos;
      if (off) minutes.set(off.id, { min: s.min, slot: offSlot });
      minutes.set(on.id, { min: Math.max(1, full - s.min), slot: offSlot });
      const goals = events.filter(e => e.scorer === on.id).length, assists = events.filter(e => e.assist === on.id).length;
      const rt = clamp(6.3 + r.gauss() * 0.3 + result * 0.5 + (on.ovr - 75) * 0.01 + goals * 0.8 + assists * 0.4 + (opts.perf?.[on.id] ?? 0), 4.5, 9.5);
      line(on, goals, assists, rt, false, false);
      ratings.set(on.id, rt);
    }
    // fatigue: everyone who played loses fitness in proportion to the minutes they played
    for (const [id, mm] of minutes) {
      const p = w.players[id];
      p.fitness = Math.max(30, fitnessOf(p) - matchCost(p, mm.slot) * mm.min / 90);
    }
    // cards (yellow-card bans only build up in the league)
    if (opts.cards) {
      for (const c of opts.cards) { const p = w.players[c.id]; if (p && p.clubId === club.id) applyCard(w, p, c.yellows > 0 && league, c.red, c.red && c.yellows >= 2, r); }
    } else {
      lu.starters.forEach((id, i) => {
        const p = w.players[id]; if (!p || !slots[i]) return;
        const yellow = r.chance(YELLOW_RATE[slots[i].pos]);
        const second = yellow && r.chance(0.04), straight = !yellow && r.chance(0.005);
        applyCard(w, p, yellow && league, second || straight, second, r);
      });
    }
    // form and development (substitutes learn at half speed; good coaches bring young players on faster)
    const dev = devFactor(m);
    for (const [id, rt] of ratings) {
      const p = w.players[id];
      p.form = [...(p.form ?? []), Math.round(rt * 10) / 10].slice(-5);
      gainXp(w, p, matchXp(p, rt, dev) * (starterIds.includes(id) ? 1 : 0.5));
    }
    // morale: players want minutes in line with their standing in the squad, and enjoy good games and wins
    const squad = squadOf(w, club.id);
    const key = new Set(autoLineup(squad, lu.formation).starters);
    const rotation = new Set(squad.filter(p => !key.has(p.id)).sort((a, b) => b.ovr - a.ovr).slice(0, 7).map(p => p.id));
    const weight = league ? 1 : 0.5;
    // a motivator lifts everyone who played; a strong leader softens the blow for those left out
    const lift = m ? (m.mot - 60) * 0.02 : -0.4, sting = m ? clamp(1.25 - m.lead / 200, 0.75, 1.15) : 1.2;
    for (const p of squad) {
      const before = moraleOf(p);
      let d: number;
      if (ratings.has(p.id)) d = 1.2 + lift + (ratings.get(p.id)! - 6.6) * 2 + (gf > ga ? 1.5 : gf < ga ? -1.5 : 0);
      else if (!isAvailable(w, p)) d = 0;
      else d = (key.has(p.id) ? -3.5 : rotation.has(p.id) ? -1 : -0.3) * weight * sting;
      p.morale = clamp(before + d, 5, 100);
      if (club.id === w.userClubId && before >= 30 && p.morale < 30) addNews(w, 'info', `😠 ${p.name} is unhappy with his situation at the club. Give him some games or he may want to leave.`);
    }
    afterMatch(w, club, gf, ga, squad.filter(p => moraleOf(p) < 35).length);
    if (club.id === w.userClubId && m && m.room != null && m.room < 30 && (m.games ?? 0) % 6 === 0) addNews(w, 'info', `⚠️ The players are turning against ${m.name}. The dressing room is close to lost.`);
    if (club.id === w.userClubId) club.userEdited = false;
  }
}

/** Biggest win and heaviest defeat in the club's history (since the career began). */
function noteRecord(w: World, club: Club, gf: number, ga: number, opp: number, comp: string) {
  const rec = club.records ?? (club.records = {});
  const m = gf - ga;
  if (m > 0 && (!rec.bigWin || m > rec.bigWin.gf - rec.bigWin.ga || (m === rec.bigWin.gf - rec.bigWin.ga && gf > rec.bigWin.gf))) rec.bigWin = { gf, ga, opp, season: w.season, comp };
  if (m < 0 && (!rec.bigLoss || -m > rec.bigLoss.ga - rec.bigLoss.gf || (-m === rec.bigLoss.ga - rec.bigLoss.gf && ga > rec.bigLoss.ga))) rec.bigLoss = { gf, ga, opp, season: w.season, comp };
}

// ---------- Calendar ----------
const mine = (w: World, f: Fixture) => f.home === w.userClubId || f.away === w.userClubId;
export const userFixtureToday = (w: World): Fixture | null =>
  w.fixtures.find(f => f.day === w.day && !f.played && mine(w, f)) ?? null;
export const nextUserFixture = (w: World): Fixture | null =>
  w.fixtures.filter(f => !f.played && mine(w, f)).sort((a, b) => a.day - b.day)[0] ?? null;

/** Simulates one fixture, with extra time and penalties when a knockout tie needs a winner. */
export function simFixture(w: World, f: Fixture, r: Rng) {
  const h = w.clubs[f.home], a = w.clubs[f.away];
  // both coaches study the opponent and pick their team (resting players for less important cup ties)
  if (!h.squadless) prepareLineup(w, h, a, importance(w, f, h.id));
  if (!a.squadless) prepareLineup(w, a, h, importance(w, f, a.id));
  const res = simulateScore(w, f, r);
  let aet = false, pens: [number, number] | undefined;
  const dec = decider(w, f);
  if (dec && dec.agg[0] + res.hg === dec.agg[1] + res.ag) {
    const et = simulateScore(w, f, r, 90, 120);
    res.hg += et.hg; res.ag += et.ag; res.events.push(...et.events); aet = true;
    if (dec.agg[0] + res.hg === dec.agg[1] + res.ag) pens = simPens(w, f, r);
  }
  finalizeMatch(w, f, res.hg, res.ag, res.events, r, { aet, pens });
  if (mine(w, f)) addNews(w, 'result', `${h.name} ${res.hg}–${res.ag} ${a.name}${aet ? ' (a.e.t.)' : ''}${pens ? `, ${pens[0]}–${pens[1]} on penalties` : ''}`);
}

/** Plays every remaining fixture today (including the user's, if still unplayed) and moves to tomorrow. */
export function simDay(w: World) {
  const r = new Rng(w.seed * 13 + w.season * 1000 + w.day * 7 + 1);
  for (const f of w.fixtures) if (f.day === w.day && !f.played) simFixture(w, f, r);
  advanceComps(w);
  // rest-of-Europe clubs play league football at home every weekend (off screen), so their regulars tire too
  if ((w.day - sat0(w.season)) % 7 === 0 && w.day >= sat0(w.season)) {
    for (const c of w.clubs) {
      if (c.squadless || w.leagues[c.leagueId].kind !== 'foreign') continue;
      const xi = squadOf(w, c.id).filter(p => isAvailable(w, p)).sort((a, b) => b.ovr - a.ovr).slice(0, 11);
      for (const p of xi) p.fitness = Math.max(55, fitnessOf(p) - matchCost(p, p.pos) * (0.7 + r.next() * 0.3));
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
    // moods drift back to normal, a little higher under a good motivator
    const calm = new Map<number, number>();
    for (const c of w.clubs) { const m = managerOf(w, c); calm.set(c.id, 65 + (m ? (m.mot - 60) * 0.12 : -3)); }
    for (const p of Object.values(w.players)) { const m = moraleOf(p), t = p.clubId != null ? calm.get(p.clubId) ?? 65 : 65; p.morale = m > t + 1 ? m - 0.4 : m < t - 1 ? m + 0.4 : m; }
    freeAgentWeek(w);
    const devs = new Map<number, number>();
    for (const c of w.clubs) devs.set(c.id, devFactor(managerOf(w, c)));
    for (const p of Object.values(w.players)) {
      if (p.clubId == null) continue;
      if (p.age <= 23) gainXp(w, p, trainingXp(p, devs.get(p.clubId) ?? 1) * rivalry(w, p));
      if (p.injury && p.injury.until <= today) {
        if (p.clubId === w.userClubId) addNews(w, 'info', `✅ ${p.name} has recovered from his ${p.injury.type.toLowerCase()} and is available again.`);
        p.injury = null;
      } else if (!p.injury && r.chance(0.0015)) injure(w, p, r, 'in training');
    }
  }
  if (w.day % 7 === 3) boardPatience(w, r, lid => standings(w, lid), (c, m, pos) => {
    const lg = w.leagues[c.leagueId];
    if (lg.tier === 1 || c.leagueId === w.clubs[w.userClubId]?.leagueId) addNews(w, 'transfer', `${c.name} have sacked ${m.name} with the club ${ordinal(pos)} in the ${lg.name} (the board expected ${ordinal(c.expect)}).`);
  });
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

/** Top scorers / assisters in a cup or European competition. */
export function compLeaders(w: World, compId: string, key: 'goals' | 'assists', n = 10) {
  const comp = compById(w, compId);
  if (!comp) return [];
  return Object.entries(comp.stats).map(([id, s]) => ({ id: +id, ...s })).filter(s => s[key] > 0).sort((a, b) => b[key] - a[key] || a.apps - b.apps).slice(0, n);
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
  if (p.clubId == null) p.wage = Math.min(p.wage, roundWage(p.value / 260));
}

function verdict(diff: number, champion: boolean, move: 'up' | 'down' | null, tier: number): string {
  if (move === 'up') return champion ? 'Champions and promoted — the board is ecstatic!' : 'Promotion! The board is thrilled and backs you in the market.';
  if (move === 'down') return 'Relegation. The board is bitterly disappointed and has cut the budgets.';
  if (champion) return tier === 1 ? 'Outstanding — the board is delighted with the title.' : 'Champions! The board is delighted.';
  if (diff >= 4) return 'Far beyond expectations. The board rewards you handsomely.';
  if (diff >= 1) return 'Better than expected. The board is pleased.';
  if (diff >= -1) return 'Roughly what the board expected.';
  if (diff >= -4) return 'Disappointing. The board has tightened the purse strings.';
  return 'Unacceptable. The board has slashed your budget.';
}

function moveClub(w: World, c: Club, leagueId: number) {
  const from = w.leagues[c.leagueId];
  from.clubIds = from.clubIds.filter(id => id !== c.id);
  w.leagues[leagueId].clubIds.push(c.id);
  c.leagueId = leagueId;
}

/** Keeps every division at its normal size whatever happened in the play-offs. */
function balance(w: World, nat: string, sizes: Map<number, number>, r: Rng) {
  const lgs = countryLeagues(w, nat);
  const nl = w.leagues.find(l => l.kind === 'nonleague' && l.nat === nat);
  for (let i = 0; i < lgs.length; i++) {
    const lg = lgs[i], want = sizes.get(lg.id) ?? lg.clubIds.length;
    const below = lgs[i + 1] ?? nl;
    if (!below) continue;
    while (lg.clubIds.length > want) {
      const c = w.clubs[lg.clubIds.slice().sort((a, b) => w.clubs[a].rep - w.clubs[b].rep)[0]];
      moveClub(w, c, below.id);
      if (below.kind === 'nonleague') { if (c.id === w.userClubId) w.jobless = true; dropSquad(w, c); }
    }
    while (lg.clubIds.length < want && below.clubIds.length) {
      const c = w.clubs[below.clubIds.slice().sort((a, b) => w.clubs[b].rep - w.clubs[a].rep)[0]];
      moveClub(w, c, lg.id);
      if (c.squadless) buildSquad(w, r, c);
    }
  }
}

/** Share of the money left at the end of a season that stays in the transfer budget. */
export const CARRY_SHARE = 0.5;
/** Share of it that the board turns into extra weekly wages (a year's worth). */
export const WAGE_SHARE = 0.1;

/** Typical reputation of a division, used to pull promoted and relegated clubs towards their new level over time. */
const leagueMeanRep = (w: World, lid: number) => { const ids = w.leagues[lid].clubIds; return ids.reduce((s, id) => s + w.clubs[id].rep, 0) / Math.max(1, ids.length); };

export function endSeason(w: World) {
  const r = new Rng(w.seed * 7 + w.season * 97);
  const label = seasonLabel(w.season);
  const leagues: LeagueHistory[] = [];
  const finish = new Map<number, { pos: number; tier: number; leagueId: number }>();
  let userPos = 0;
  const userLeague = w.clubs[w.userClubId]?.leagueId ?? -1;

  // ---- league tables, champions and awards ----
  for (const lg of w.leagues) {
    if (lg.kind !== 'pro') continue;
    const table = standings(w, lg.id);
    if (!table.length) continue;
    const champ = w.clubs[table[0].clubId];
    const title = `${lg.name} Champion`;
    champ.trophies.push({ season: w.season, title });
    if (lg.tier === 1) champ.titles++;
    for (const p of squadOf(w, champ.id)) if (p.cur.apps > 0) p.trophies.push({ season: w.season, title });
    const cm = managerOf(w, champ); if (cm) cm.trophies.push({ season: w.season, title });
    w.holders[`L${lg.id}`] = table[0].clubId;
    if (table[1]) w.holders[`L${lg.id}-2`] = table[1].clubId;
    const expected = lg.clubIds.slice().sort((a, b) => w.clubs[b].rep - w.clubs[a].rep);
    table.forEach((s, i) => {
      const c = w.clubs[s.clubId];
      finish.set(c.id, { pos: i + 1, tier: lg.tier, leagueId: lg.id });
      if (c.id === w.userClubId) userPos = i + 1;
      const m = managerOf(w, c); if (m) m.cur.pos = i + 1;
      c.rep = clamp(Math.round((c.rep + (expected.indexOf(c.id) - i) * 0.2) * 10) / 10, 5, 97);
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
    if (lg.tier === 1 || lg.id === userLeague) addNews(w, 'award', `${champ.name} are ${label} ${lg.name} champions!`);
  }

  // ---- cups and Europe ----
  const cups: CompResult[] = [];
  const userCups = w.comps.filter(c => c.rounds.length).map(c => ({ id: c.id, name: c.name, short: c.short, kind: c.kind, text: compStatus(w, c, w.userClubId) ?? '' })).filter(x => x.text);
  for (const c of w.comps) {
    if (c.winner == null || c.kind === 'playoff') continue;
    w.holders[c.id] = c.winner;
    if (c.runnerUp != null && c.runnerUp >= 0) w.holders[`${c.id}-2`] = c.runnerUp;
    const final = c.ties.find(t => t.round === c.rounds.length - 1 && !t.bye);
    const f = final ? w.fixtures.find(x => x.id === final.fx[final.fx.length - 1]) : null;
    const top = Object.values(c.stats).sort((a, b) => b.goals - a.goals)[0];
    const score = f ? `${f.home === c.winner ? f.hg : f.ag}–${f.home === c.winner ? f.ag : f.hg}${f.pens ? ` (${f.home === c.winner ? f.pens[0] : f.pens[1]}–${f.home === c.winner ? f.pens[1] : f.pens[0]} pens)` : f.aet ? ' (a.e.t.)' : ''}` : undefined;
    cups.push({ id: c.id, name: c.name, short: c.short, winner: c.winner, runnerUp: c.runnerUp, score, top: top?.goals ? { name: top.name, goals: top.goals } : undefined });
  }
  const coefs = seasonCoefficients(w);
  for (const nat of COUNTRIES) w.coef[nat] = [...(w.coef[nat] ?? []), coefs[nat] ?? 0].slice(-5);
  const eps = COUNTRIES.slice().sort((a, b) => (coefs[b] ?? 0) - (coefs[a] ?? 0)).slice(0, 2);
  w.euro = euroQualifiers(w, eps);
  const euroNews = (list: number[], name: string) => { if (list.includes(w.userClubId)) addNews(w, 'award', `🌍 You have qualified for next season's ${name}!`); };
  euroNews(w.euro.ucl, 'Champions Cup'); euroNews(w.euro.uel, 'Continental Cup'); euroNews(w.euro.uecl, 'Conference Cup');

  // ---- promotion and relegation (decided now, carried out after the archive) ----
  const moves: { club: Club; to: number; note: string }[] = [];
  const histMoves = new Map<number, { up: number[]; down: number[] }>();
  const sizes = new Map<number, number>();
  for (const lg of w.leagues) if (lg.kind === 'pro') sizes.set(lg.id, lg.clubIds.length);
  for (const nat of COUNTRIES) {
    const lgs = countryLeagues(w, nat);
    const nl = w.leagues.find(l => l.kind === 'nonleague' && l.nat === nat)!;
    const { up, down, notes } = movements(w, nat);
    for (const lg of lgs) {
      const hm = { up: lg.tier > 1 ? up.get(lg.tier) ?? [] : [], down: down.get(lg.tier) ?? [] };
      histMoves.set(lg.id, hm);
      const above = lgs.find(l => l.tier === lg.tier - 1), below = lgs.find(l => l.tier === lg.tier + 1) ?? nl;
      if (above) for (const c of hm.up) moves.push({ club: w.clubs[c], to: above.id, note: notes.get(c) ?? 'Promoted' });
      for (const c of hm.down) moves.push({ club: w.clubs[c], to: below.id, note: notes.get(c) ?? 'Relegated' });
    }
    // non-league clubs win promotion into the bottom division
    const bottom = lgs[lgs.length - 1];
    const drops = (down.get(bottom.tier) ?? []).length;
    const risers = nl.clubIds.map(id => ({ id, v: w.clubs[id].rep + r.gauss() * 5 })).sort((a, b) => b.v - a.v).slice(0, drops).map(x => x.id);
    for (const c of risers) moves.push({ club: w.clubs[c], to: bottom.id, note: 'Promoted from non-league' });
  }
  for (const l of leagues) { const hm = histMoves.get(l.leagueId); if (hm) { l.promoted = hm.up; l.relegated = hm.down; } }
  const moveOf = new Map(moves.map(m => [m.club.id, m]));

  // ---- the board's verdict and next season's budgets ----
  let board: BoardReview | undefined;
  for (const c of w.clubs) {
    if (c.squadless) continue;
    const fin = finish.get(c.id);
    const mv = moveOf.get(c.id);
    const dir: 'up' | 'down' | null = mv ? (mv.note.startsWith('Relegated') ? 'down' : 'up') : null;
    const pos = fin?.pos ?? c.expect;
    const diff = c.expect - pos, champ = pos === 1 && !!fin;
    if (dir === 'up') c.rep = clamp(c.rep + 3, 5, 97);
    if (dir === 'down') c.rep = clamp(c.rep - 3, 5, 97);
    const perfMult = clamp(1 + diff * 0.07 + (champ ? 0.25 : 0) + (dir === 'up' ? 0.4 : dir === 'down' ? -0.3 : 0), 0.4, 2);
    const oldBudget = c.budget, oldWage = c.wageBudget;
    // money left over: half stays in the transfer budget, a tenth goes into the wage budget (spread over a year), the
    // rest is taken by the board for running costs, the stadium, fees and profit
    const left = Math.max(0, c.budget);
    const carry = Math.round(left * CARRY_SHARE / 100_000) * 100_000;
    const bill = wageBill(w, c.id);
    const wageMult = clamp(1 + diff * 0.015 + (champ ? 0.03 : 0) + (dir === 'up' ? 0.15 : dir === 'down' ? -0.1 : 0), 0.85, 1.25);
    const fromSavings = Math.round(Math.min(left * WAGE_SHARE / 52, c.wageBudget * 0.25) / 1000) * 1000;
    c.budget = Math.round((baseBudget(c.rep) * perfMult + carry) / 100_000) * 100_000;
    c.wageBudget = Math.round(Math.max(bill * 0.95, c.wageBudget * wageMult + fromSavings) / 1000) * 1000;
    if (c.id === w.userClubId) board = { expect: c.expect, pos, oldBudget, budget: c.budget, oldWageBudget: oldWage, wageBudget: c.wageBudget, verdict: verdict(diff, champ, dir, fin?.tier ?? 1), note: mv?.note,
      carry, fromSavings, kept: Math.max(0, left - carry - fromSavings * 52) };
    if (fin) c.past = [...(c.past ?? []), { season: w.season, leagueId: fin.leagueId, pos: fin.pos, note: mv?.note ?? (champ ? 'Champions' : undefined) }];
  }

  // ---- club ledgers: every player's all-time record at each club ----
  for (const p of Object.values(w.players)) {
    const cid = p.cur.clubId;
    if (cid == null) continue;
    const apps = p.cur.apps + (p.cur.capps ?? 0);
    if (apps <= 0) continue;
    addToLedger(w, p, cid, w.season, apps, p.cur.goals + (p.cur.cgoals ?? 0), p.cur.assists + (p.cur.cassists ?? 0), p.cur.cs);
    const won = p.trophies.filter(t => t.season === w.season && !t.title.includes('Team of the Season')).length;
    const l = w.clubs[cid].ledger?.[p.id]; if (l) l.trophies += won;
  }

  // ---- managers: archive, sack strugglers ----
  for (const m of Object.values(w.managers)) {
    if (m.clubId != null || m.cur.w + m.cur.d + m.cur.l > 0) m.history.push({ ...m.cur });
    m.age++;
    if (m.clubId != null && m.clubId !== w.userClubId && m.cur.pos != null) {
      const c = w.clubs[m.clubId];
      const n = w.leagues[c.leagueId].clubIds.length;
      const miss = m.cur.pos - c.expect;
      const sack = (m.cur.pos > n - 3 && r.chance(0.45)) || (!!moveOf.get(c.id)?.note.startsWith('Relegated') && r.chance(0.35))
        || (miss >= 5 && r.chance(clamp(0.15 + (miss - 5) * 0.08 + ((m.room ?? 60) < 40 ? 0.2 : 0), 0, 0.8)));
      if (sack) { c.managerId = null; m.clubId = null; m.sackedBy = c.id; m.chem = undefined; m.room = undefined; m.games = undefined; }
    }
    if (m.clubId == null && m.age > 70) { delete w.managers[m.id]; continue; }
    m.cur = { season: w.season + 1, clubId: m.clubId, w: 0, d: 0, l: 0 };
  }
  // ---- players: archive, age, retire ----
  const remembered = new Set<number>(w.watch);
  for (const c of w.clubs) for (const id of Object.keys(c.ledger ?? {})) remembered.add(+id);
  w.retired = w.retired ?? {};
  for (const p of Object.values(w.players)) {
    if (p.cur.apps > 0 || (p.cur.capps ?? 0) > 0 || p.clubId != null) p.history.push({ ...p.cur, ovr: p.ovr });
    ageAndAdjust(w, p, r);
    const retire = (p.age >= 34 && r.chance((p.age - 33) * 0.3)) || (p.clubId == null && p.age >= 33);
    if (retire) {
      if (w.watch.includes(p.id)) addNews(w, 'info', `⭐ ${p.name} has retired at ${p.age}.`);
      else if (p.clubId != null && (p.clubId === w.userClubId || p.ovr >= 82)) addNews(w, 'info', `${p.name} (${w.clubs[p.clubId].name}) retires at ${p.age}.`);
      if (remembered.has(p.id)) w.retired[p.id] = { name: p.name, season: w.season, age: p.age, clubId: p.clubId };
      delete w.players[p.id];
    }
  }
  dirtySquads();
  processContracts(w, r);
  pruneLedgers(w);

  // ---- carry out promotion and relegation ----
  for (const m of moves) {
    const toLg = w.leagues[m.to];
    const wasPro = w.leagues[m.club.leagueId].kind === 'pro';
    moveClub(w, m.club, m.to);
    if (toLg.kind === 'nonleague' && wasPro) {
      if (m.club.id === w.userClubId) w.jobless = true;
      dropSquad(w, m.club);
      m.club.rep = clamp(m.club.rep - 4, 5, 97);
    } else if (toLg.kind === 'pro' && m.club.squadless) {
      m.club.rep = Math.max(m.club.rep, leagueMeanRep(w, m.to) - 8);
      buildSquad(w, r, m.club);
    }
    if (m.club.id === w.userClubId) addNews(w, 'award', m.note.startsWith('Relegated') ? `📉 ${m.club.name} have been relegated to the ${toLg.name}.` : `📈 ${m.club.name} are promoted to the ${toLg.name}!`);
  }
  for (const nat of COUNTRIES) balance(w, nat, sizes, r);
  // clubs drift towards their division's level; non-league reputations wander
  for (const lg of w.leagues) {
    if (lg.kind === 'foreign') continue;
    const mean = leagueMeanRep(w, lg.id);
    for (const id of lg.clubIds) {
      const c = w.clubs[id];
      c.rep = clamp(Math.round((c.rep + (mean - c.rep) * 0.04 + (lg.kind === 'nonleague' ? r.gauss() * 1.5 : 0)) * 10) / 10, 5, 97);
    }
  }
  for (const p of Object.values(w.players)) {
    p.cur = { season: w.season + 1, clubId: p.clubId, apps: 0, goals: 0, assists: 0, cs: 0, ratingSum: 0, ovr0: p.ovr };
    // pre-season: everyone is fresh again and moods settle halfway back to normal
    p.fitness = p.injury ? 75 : 100;
    p.morale = moraleOf(p) * 0.5 + 35;
  }

  // ---- academy call-ups keep every squad playable ----
  for (const c of w.clubs) {
    if (c.squadless) continue;
    const squad = squadOf(w, c.id);
    const need: Pos[] = [];
    if (squad.filter(p => p.pos === 'GK').length < 2) need.push('GK');
    // a yearly youth intake, bigger when the squad is thin
    const intake = squad.length < 22 ? r.int(2, 3) : squad.length < 25 ? r.int(1, 2) : r.int(0, 1);
    const outfield: Pos[] = ['CB', 'LB', 'RB', 'CM', 'DM', 'AM', 'LW', 'RW', 'ST'];
    for (let i = 0; i < intake; i++) need.push(r.pick(outfield));
    while (squad.length + need.length < 20) need.push(r.pick(outfield));
    for (const pos of need) {
      const y = makeYouth(w, r, c, pos);
      y.cur.season = w.season + 1;
      if (c.id === w.userClubId) addNews(w, 'info', `🎓 Academy graduate ${y.name} (${y.pos}, ${y.ovr}, potential ${y.pot}) has been promoted to the first team.`);
    }
    assignNumbers(squadOf(w, c.id), r);
  }

  w.history.push({ season: w.season, leagues, userPos, userClubId: w.userClubId, board, cups, userCups, userLeague });
  w.pendingReview = w.season;

  w.season++;
  let free = Object.values(w.players).filter(p => p.clubId == null).length;
  while (free++ < FREE_AGENT_TARGET) makeFreeAgent(w, r);
  w.day = 0;
  startSeason(w);
  setExpectations(w);
  const uc = w.clubs[w.userClubId];
  if (uc && !w.jobless) {
    addNews(w, 'info', `New season ${seasonLabel(w.season)} in the ${w.leagues[uc.leagueId].name}. The board expects you to ${expectText(w, uc)} (${ordinal(uc.expect)}). Transfer budget: ${money(uc.budget)}, wage budget ${money(uc.wageBudget)}/wk.`);
  }
}

/** Keeps each club's all-time ledger to the players worth remembering. */
function pruneLedgers(w: World) {
  for (const c of w.clubs) {
    if (!c.ledger) continue;
    const lines = Object.entries(c.ledger);
    if (lines.length < 40) continue;
    const keep = new Set<string>(squadOf(w, c.id).map(p => String(p.id)));
    for (const k of ['apps', 'goals', 'assists'] as const) lines.slice().sort((a, b) => b[1][k] - a[1][k]).slice(0, 15).forEach(([id]) => keep.add(id));
    for (const [id, l] of lines) if ((l.academy && l.apps >= 25) || l.trophies >= 2 || (c.id === w.userClubId && l.apps >= 10) || w.watch.includes(+id)) keep.add(id);
    for (const [id] of lines) if (!keep.has(id)) delete c.ledger[+id];
  }
}
