import { COUNTRIES, COUNTRY_NAME, Rng, clamp, countryLeagues, money, ordinal, shortDate, squadOf, wk, zones } from './core';
import { resolveClashes } from './calendar';
import { addNews } from './transfers';
import { standings, tableFrom } from './sim';
import type { Club, Comp, CompRound, Fixture, Standing, Tie, World } from './types';

// ---------- Names ----------
export const EURO_IDS = ['UCL', 'UEL', 'UECL'] as const;
export const COMP_NAMES: Record<string, [string, string]> = {
  'ENG-C': ['Albion Cup', 'ACUP'], 'ENG-LC': ['League Cup', 'LCUP'], 'ENG-S': ['Charity Shield', 'SHLD'],
  'ESP-C': ['Copa Ibérica', 'COPA'], 'ESP-S': ['Supercopa', 'SUPC'],
  'GER-C': ['Bundespokal', 'POKL'], 'GER-S': ['Supercup', 'SUPC'],
  'ITA-C': ['Coppa Nazionale', 'COPN'], 'ITA-S': ['Supercoppa', 'SUPC'],
  'FRA-C': ['Coupe Nationale', 'CDN'], 'FRA-S': ['Trophée des Champions', 'TDC'],
  UCL: ['Champions Cup', 'CHC'], UEL: ['Continental Cup', 'CNC'], UECL: ['Conference Cup', 'CFC'], USC: ['Super Cup', 'ESC'],
};
const PRIZE: Record<string, number> = {
  'ENG-C': 4_000_000, 'ENG-LC': 2_500_000, 'ESP-C': 3_000_000, 'GER-C': 3_500_000, 'ITA-C': 3_000_000, 'FRA-C': 2_000_000,
  'ENG-S': 1_000_000, 'ESP-S': 2_000_000, 'GER-S': 1_000_000, 'ITA-S': 2_000_000, 'FRA-S': 1_000_000, USC: 4_000_000,
};
/** European prize money: entry, league-phase win/draw, reaching each knockout round, and winning the final. */
const EURO_PRIZE: Record<string, { part: number; win: number; draw: number; rounds: number[]; champ: number }> = {
  UCL: { part: 18_600_000, win: 2_100_000, draw: 700_000, rounds: [1_000_000, 11_000_000, 12_500_000, 15_000_000, 18_500_000], champ: 6_500_000 },
  UEL: { part: 4_300_000, win: 450_000, draw: 150_000, rounds: [300_000, 1_750_000, 2_500_000, 4_000_000, 7_000_000], champ: 6_000_000 },
  UECL: { part: 3_200_000, win: 400_000, draw: 130_000, rounds: [200_000, 800_000, 1_300_000, 2_500_000, 4_000_000], champ: 3_000_000 },
};
export const isEuro = (id?: string) => id === 'UCL' || id === 'UEL' || id === 'UECL' || id === 'USC';

const D = (w: World, k: number, off = 0) => wk(w.season, k) + off;
const R = (name: string, legs: 1 | 2, days: number[], host: CompRound['host'], extra: Partial<CompRound> = {}): CompRound =>
  ({ name, legs, days, join: [], drawn: false, host, ...extra });

function newComp(w: World, id: string, kind: Comp['kind'], nat: string | null, rounds: CompRound[], rule: Comp['rule'] = 'pens', name?: string, short?: string): Comp {
  const [n, s] = COMP_NAMES[id] ?? [name ?? id, short ?? id];
  const c: Comp = { id, name: name ?? n, short: short ?? s, kind, nat, season: w.season, rounds, ties: [], rule, winner: null, runnerUp: null, stats: {}, seeds: {}, prize: PRIZE[id] };
  w.comps.push(c);
  return c;
}
export const compById = (w: World, id: string) => w.comps.find(c => c.id === id) ?? null;

/** Half of all prize money is added to the club's transfer budget (the rest covers costs). */
function pay(w: World, clubId: number, amount: number, why: string) {
  const c = w.clubs[clubId];
  if (!c || c.squadless || amount <= 0) return;
  c.budget += Math.round(amount * 0.5 / 10_000) * 10_000;
  if (clubId === w.userClubId && amount >= 500_000) addNews(w, 'info', `💰 ${why}: ${money(amount)} prize money (${money(Math.round(amount * 0.5))} added to your transfer budget).`);
}

// ---------- Rankings ----------
/** How a club finished last season (lower is better): tier first, then position. Unknown clubs rank by reputation. */
export function seasonRank(w: World, c: Club): number {
  const last = c.past?.[c.past.length - 1];
  if (last && last.season === w.season - 1) return w.leagues[last.leagueId].tier * 100 + last.pos;
  return w.leagues[c.leagueId].tier * 100 + 50 - c.rep / 2;
}
const ranked = (w: World, ids: number[]) => ids.slice().sort((a, b) => seasonRank(w, w.clubs[a]) - seasonRank(w, w.clubs[b]));
const tierOf = (w: World, id: number) => { const c = w.clubs[id], lg = w.leagues[c.leagueId]; return lg.kind === 'nonleague' ? 9 : lg.kind === 'foreign' ? 0 : lg.tier; };
const leagueClubs = (w: World, nat: string, tier: number) => countryLeagues(w, nat).find(l => l.tier === tier)?.clubIds.slice() ?? [];
const nonLeague = (w: World, nat: string) => w.leagues.find(l => l.kind === 'nonleague' && l.nat === nat)?.clubIds.slice() ?? [];
const topNonLeague = (w: World, nat: string, n: number) => nonLeague(w, nat).sort((a, b) => w.clubs[b].rep - w.clubs[a].rep).slice(0, n);

// ---------- Fixtures & ties ----------
function addTie(w: World, comp: Comp, ri: number, a: number, b: number, idx: number): Tie {
  const rd = comp.rounds[ri];
  const tie: Tie = { id: w.nextTie++, round: ri, a, b, fx: [], winner: null, sa: comp.seeds?.[a], sb: comp.seeds?.[b] };
  for (let l = 0; l < rd.legs; l++) {
    let day = rd.legs === 1 ? rd.days[idx % rd.days.length] : rd.days[l];
    if (day <= w.day) day = w.day + 1 + l * 4;
    const f: Fixture = {
      id: w.nextId++, leagueId: -1, round: ri + 1, day, home: l === 0 ? a : b, away: l === 0 ? b : a, played: false, hg: 0, ag: 0,
      comp: comp.id, tie: tie.id, label: rd.name,
    };
    if (rd.legs === 2) f.leg = (l + 1) as 1 | 2;
    if (rd.neutral) f.neutral = true;
    w.fixtures.push(f); tie.fx.push(f.id);
  }
  comp.ties.push(tie);
  return tie;
}

/** Orders a pair for hosting: [home in leg 1, the other]. */
function hostOrder(w: World, comp: Comp, rd: CompRound, x: number, y: number): [number, number] {
  const sx = comp.seeds?.[x] ?? 999, sy = comp.seeds?.[y] ?? 999;
  switch (rd.host) {
    case 'lower': {
      const tx = tierOf(w, x), ty = tierOf(w, y);
      if (tx !== ty) return tx > ty ? [x, y] : [y, x];
      return [x, y];
    }
    case 'seed':
      // single leg: the better seed hosts; two legs: the better seed hosts the second leg
      if (rd.legs === 1) return sx <= sy ? [x, y] : [y, x];
      return sx <= sy ? [y, x] : [x, y];
    default: return [x, y];
  }
}

function pickClub(w: World, p: { leagueId: number; pos: number }): number | null {
  const st = standings(w, p.leagueId);
  return st[p.pos - 1]?.clubId ?? null;
}

export function drawRound(w: World, comp: Comp, ri: number, r: Rng) {
  const rd = comp.rounds[ri];
  rd.drawn = true;
  const prev = comp.ties.filter(t => t.round === ri - 1);
  let parts = prev.map(t => t.winner).filter((x): x is number => x != null);
  for (const p of rd.pick ?? []) {
    const c = pickClub(w, p);
    if (c != null) { parts.push(c); comp.seeds![c] = comp.seeds![c] ?? p.pos - 100 * (4 - w.leagues[p.leagueId].tier); }
  }
  parts.push(...rd.join);
  parts = [...new Set(parts)];
  const pairs: [number, number][] = [];
  if (rd.pairing === 'bracket') {
    for (let i = 0; i + 1 < parts.length; i += 2) pairs.push([parts[i], parts[i + 1]]);
  } else if (rd.pairing === 'seeded') {
    const s = parts.slice().sort((a, b) => (comp.seeds?.[a] ?? 999) - (comp.seeds?.[b] ?? 999));
    while (s.length >= 2) pairs.push([s.shift()!, s.pop()!]);
    if (s.length) comp.ties.push({ id: w.nextTie++, round: ri, a: s[0], b: -1, fx: [], winner: s[0], bye: true });
  } else {
    const pool = parts.slice();
    if (pool.length % 2 === 1) {
      // odd number: the strongest club gets a bye
      const best = pool.reduce((a, b) => (w.clubs[b].rep > w.clubs[a].rep ? b : a));
      pool.splice(pool.indexOf(best), 1);
      comp.ties.push({ id: w.nextTie++, round: ri, a: best, b: -1, fx: [], winner: best, bye: true });
    }
    for (let i = pool.length - 1; i > 0; i--) { const j = r.int(0, i); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    for (let i = 0; i + 1 < pool.length; i += 2) pairs.push([pool[i], pool[i + 1]]);
  }
  pairs.forEach(([x, y], i) => { const [a, b] = hostOrder(w, comp, rd, x, y); addTie(w, comp, ri, a, b, i); });
  // tell the user who they've drawn
  const mine = comp.ties.find(t => t.round === ri && (t.a === w.userClubId || t.b === w.userClubId));
  if (mine) {
    if (mine.bye) addNews(w, 'info', `${comp.name} ${rd.name}: you have a bye into the next round.`);
    else {
      const f = w.fixtures.find(x => x.id === mine.fx[0])!;
      const opp = w.clubs[mine.a === w.userClubId ? mine.b : mine.a];
      const where = f.neutral ? 'at a neutral venue' : f.home === w.userClubId ? 'at home' : 'away';
      addNews(w, 'info', `🎟️ ${comp.name} ${rd.name}: ${opp.name} ${where}${rd.legs === 2 ? ' (two legs)' : ''}, ${shortDate(w.season, f.day)}.`);
    }
  }
  resolveClashes(w, new Set(pairs.flat()), (f, from) => {
    if (f.home === w.userClubId || f.away === w.userClubId) addNews(w, 'info', `📅 Your league match against ${w.clubs[f.home === w.userClubId ? f.away : f.home].name} moves from ${shortDate(w.season, from)} to ${shortDate(w.season, f.day)} because of the ${comp.name}.`);
  });
}

/** The aggregate before this match, if the match has to produce a winner (extra time and penalties). */
export function decider(w: World, f: Fixture): { agg: [number, number] } | null {
  if (!f.comp || f.tie == null) return null;
  const comp = compById(w, f.comp);
  if (!comp || comp.rule !== 'pens') return null;
  const tie = comp.ties.find(t => t.id === f.tie);
  if (!tie) return null;
  if (tie.fx.length === 1) return { agg: [0, 0] };
  if (f.leg !== 2) return null;
  const f1 = w.fixtures.find(x => x.id === tie.fx[0]);
  if (!f1 || !f1.played) return { agg: [0, 0] };
  return { agg: f1.home === f.home ? [f1.hg, f1.ag] : [f1.ag, f1.hg] };
}

function tieWinner(w: World, tie: Tie, fx: Map<number, Fixture>): number | null {
  const fs = tie.fx.map(id => fx.get(id));
  if (fs.some(f => !f || !f.played)) return null;
  let ga = 0, gb = 0;
  for (const f of fs as Fixture[]) { if (f.home === tie.a) { ga += f.hg; gb += f.ag; } else { ga += f.ag; gb += f.hg; } }
  if (ga !== gb) return ga > gb ? tie.a : tie.b;
  const last = fs[fs.length - 1]!;
  if (last.pens) return last.pens[0] > last.pens[1] ? last.home : last.away;
  return (tie.sa ?? 999) <= (tie.sb ?? 999) ? tie.a : tie.b;
}
/** Aggregate score of a tie from club `a`'s side, e.g. "3–2 agg". */
export function tieScore(w: World, tie: Tie): [number, number] {
  let ga = 0, gb = 0;
  for (const id of tie.fx) { const f = w.fixtures.find(x => x.id === id); if (!f?.played) continue; if (f.home === tie.a) { ga += f.hg; gb += f.ag; } else { ga += f.ag; gb += f.hg; } }
  return [ga, gb];
}

function finishComp(w: World, comp: Comp, final: Tie) {
  comp.winner = final.winner;
  comp.runnerUp = final.winner === final.a ? final.b : final.a;
  const champ = w.clubs[comp.winner!];
  if (comp.kind === 'playoff') {
    if (comp.winner === w.userClubId) addNews(w, 'award', `🎉 ${champ.name} win the ${comp.name}!`);
    else addNews(w, 'result', `${champ.name} win the ${comp.name}.`);
    return;
  }
  const title = comp.name;
  champ.trophies.push({ season: w.season, title });
  for (const p of squadOf(w, champ.id)) if (comp.stats[p.id]?.apps) p.trophies.push({ season: w.season, title });
  const m = champ.managerId != null ? w.managers[champ.managerId] : null;
  if (m) m.trophies.push({ season: w.season, title });
  addNews(w, 'award', `🏆 ${champ.name} win the ${comp.name}${comp.runnerUp != null && comp.runnerUp >= 0 ? `, beating ${w.clubs[comp.runnerUp].name} in the final` : ''}.`);
  const ep = EURO_PRIZE[comp.id];
  if (ep) pay(w, champ.id, ep.champ, `${comp.name} winners`);
  else if (comp.prize) { pay(w, champ.id, comp.prize, `${comp.name} winners`); if (comp.runnerUp != null && comp.runnerUp >= 0) pay(w, comp.runnerUp, comp.prize / 2, `${comp.name} runners-up`); }
}

/** Called after every match day: decides finished ties, completes league phases and draws the next rounds. */
export function advanceComps(w: World) {
  const r = new Rng(w.seed * 3 + w.season * 101 + w.day * 17);
  const fx = new Map(w.fixtures.map(f => [f.id, f]));
  maybeCreatePlayoffs(w);
  for (const comp of w.comps) {
    if (comp.winner != null) continue;
    for (const t of comp.ties) {
      if (t.winner != null) continue;
      t.winner = tieWinner(w, t, fx);
      if (t.winner == null) continue;
      const rd = comp.rounds[t.round];
      const ep = EURO_PRIZE[comp.id];
      if (ep && t.round + 1 < comp.rounds.length) pay(w, t.winner, ep.rounds[t.round + 1], `Reaching the ${comp.name} ${comp.rounds[t.round + 1].name}`);
      if (t.a === w.userClubId || t.b === w.userClubId) {
        const [ga, gb] = tieScore(w, t), me = t.a === w.userClubId;
        const score = rd.legs === 2 ? ` (${me ? ga : gb}–${me ? gb : ga} on aggregate)` : '';
        const last = rd === comp.rounds[comp.rounds.length - 1];
        if (!last) addNews(w, 'result', t.winner === w.userClubId ? `✅ Through to the ${comp.name} ${comp.rounds[t.round + 1].name}${score}!` : `❌ Knocked out of the ${comp.name} in the ${rd.name}${score}.`);
      }
    }
    if (comp.lp && !comp.lp.done) {
      const lpFx = w.fixtures.filter(f => f.comp === comp.id && f.tie == null);
      if (lpFx.length && lpFx.every(f => f.played)) finishLeaguePhase(w, comp, lpFx);
      continue;
    }
    const ri = comp.rounds.findIndex(x => !x.drawn);
    if (ri === -1) {
      const lastRound = comp.rounds.length - 1;
      const final = comp.ties.find(t => t.round === lastRound && !t.bye);
      if (final?.winner != null) finishComp(w, comp, final);
      continue;
    }
    if (ri > 0 && comp.ties.some(t => t.round === ri - 1 && t.winner == null)) continue;
    if (ri === 0 && comp.lp) continue;
    if (comp.rounds[ri].pick?.some(p => w.fixtures.some(f => f.leagueId === p.leagueId && !f.comp && !f.played))) continue;
    if (comp.kind === 'euro' && comp.lp && ri === 1) { drawEuroR16(w, comp); continue; }
    drawRound(w, comp, ri, r);
  }
}

// ---------- Domestic cups ----------
function createDomestic(w: World, r: Rng) {
  const euro = new Set([...(w.euro?.ucl ?? []), ...(w.euro?.uel ?? []), ...(w.euro?.uecl ?? [])]);
  const E1 = leagueClubs(w, 'ENG', 1), E2 = leagueClubs(w, 'ENG', 2), E3 = leagueClubs(w, 'ENG', 3), E4 = leagueClubs(w, 'ENG', 4);
  // Albion Cup (an FA Cup): non-league and the third and fourth tiers start in November, the top two tiers join in January
  const fac = newComp(w, 'ENG-C', 'cup', 'ENG', [
    R('First Round', 1, [D(w, 12)], 'draw', { join: [...E3, ...E4, ...topNonLeague(w, 'ENG', 32)] }),
    R('Second Round', 1, [D(w, 15)], 'draw'),
    R('Third Round', 1, [D(w, 20)], 'draw', { join: [...E1, ...E2] }),
    R('Fourth Round', 1, [D(w, 24)], 'draw'),
    R('Fifth Round', 1, [D(w, 26)], 'draw'),
    R('Quarter-final', 1, [D(w, 30)], 'draw'),
    R('Semi-final', 1, [D(w, 35), D(w, 35, 1)], 'draw', { neutral: true }),
    R('Final', 1, [D(w, 39)], 'draw', { neutral: true }),
  ]);
  // League Cup: Football League clubs first, then the top flight, European entrants last
  const lc = newComp(w, 'ENG-LC', 'cup', 'ENG', [
    R('First Round', 1, [D(w, -1, 4)], 'draw', { join: [...E2, ...E3, ...E4] }),
    R('Second Round', 1, [D(w, 1, 4)], 'draw', { join: E1.filter(c => !euro.has(c)) }),
    R('Third Round', 1, [D(w, 5, 4)], 'draw', { join: E1.filter(c => euro.has(c)) }),
    R('Fourth Round', 1, [D(w, 10, 4)], 'draw'),
    R('Quarter-final', 1, [D(w, 18, 4)], 'draw'),
    R('Semi-final', 2, [D(w, 21, 4), D(w, 25, 4)], 'draw'),
    R('Final', 1, [D(w, 31, 1)], 'draw', { neutral: true }),
  ]);
  // Copa Ibérica: lower-division side hosts single-leg ties; the super cup clubs enter later
  const S1 = leagueClubs(w, 'ESP', 1), S2 = leagueClubs(w, 'ESP', 2);
  const superEsp = superFour(w, 'ESP');
  const copa = newComp(w, 'ESP-C', 'cup', 'ESP', [
    R('First Round', 1, [D(w, 10, 4)], 'lower', { join: [...S2, ...S1.filter(c => !superEsp.includes(c)), ...topNonLeague(w, 'ESP', 18)] }),
    R('Round of 32', 1, [D(w, 15, 4)], 'lower', { join: superEsp.filter(c => S1.includes(c) || S2.includes(c)) }),
    R('Round of 16', 1, [D(w, 21, 4)], 'lower'),
    R('Quarter-final', 1, [D(w, 25, 4)], 'lower'),
    R('Semi-final', 2, [D(w, 26, 4), D(w, 32, 4)], 'draw'),
    R('Final', 1, [D(w, 35)], 'draw', { neutral: true }),
  ]);
  // Bundespokal: 64 clubs in August, amateur sides host the professionals
  const G1 = leagueClubs(w, 'GER', 1), G2 = leagueClubs(w, 'GER', 2), G3 = ranked(w, leagueClubs(w, 'GER', 3));
  const pokal = newComp(w, 'GER-C', 'cup', 'GER', [
    R('First Round', 1, [D(w, 0)], 'lower', { join: [...G1, ...G2, ...G3.slice(0, 4), ...topNonLeague(w, 'GER', 24)] }),
    R('Second Round', 1, [D(w, 10, 4)], 'lower'),
    R('Round of 16', 1, [D(w, 15, 4)], 'lower'),
    R('Quarter-final', 1, [D(w, 25, 4)], 'lower'),
    R('Semi-final', 1, [D(w, 35, 4)], 'lower'),
    R('Final', 1, [D(w, 40)], 'draw', { neutral: true }),
  ]);
  // Coppa Nazionale: seeded format, the better-ranked side hosts; eight top clubs join in the round of 16
  const I1 = ranked(w, leagueClubs(w, 'ITA', 1)), I2 = ranked(w, leagueClubs(w, 'ITA', 2));
  const coppa = newComp(w, 'ITA-C', 'cup', 'ITA', [
    R('Preliminary Round', 1, [D(w, -1, 1)], 'seed', { join: [...I2.slice(-4), ...topNonLeague(w, 'ITA', 4)] }),
    R('First Round', 1, [D(w, 0)], 'seed', { join: [...I1.slice(8), ...I2.slice(0, -4)] }),
    R('Second Round', 1, [D(w, 5, 4)], 'seed'),
    R('Round of 16', 1, [D(w, 15, 4)], 'seed', { join: I1.slice(0, 8) }),
    R('Quarter-final', 1, [D(w, 24, 4)], 'seed'),
    R('Semi-final', 2, [D(w, 32, 4), D(w, 35, 4)], 'draw'),
    R('Final', 1, [D(w, 38, 4)], 'draw', { neutral: true }),
  ]);
  [...I1, ...I2].forEach((c, i) => { coppa.seeds![c] = i + 1; });
  // Coupe Nationale: 64 clubs over the winter break, smaller club at home
  const F1 = leagueClubs(w, 'FRA', 1), F2 = leagueClubs(w, 'FRA', 2);
  const cdf = newComp(w, 'FRA-C', 'cup', 'FRA', [
    R('Round of 64', 1, [D(w, 18)], 'lower', { join: [...F1, ...F2, ...topNonLeague(w, 'FRA', 28)] }),
    R('Round of 32', 1, [D(w, 19)], 'lower'),
    R('Round of 16', 1, [D(w, 25, 4)], 'lower'),
    R('Quarter-final', 1, [D(w, 32, 4)], 'lower'),
    R('Semi-final', 1, [D(w, 35, 4)], 'lower'),
    R('Final', 1, [D(w, 39)], 'draw', { neutral: true }),
  ]);
  for (const c of [fac, lc, copa, pokal, coppa, cdf]) drawRound(w, c, 0, r);
}

/** Last season's champion, runner-up, cup winner and cup runner-up (duplicates replaced by the next league finisher). */
function superFour(w: World, nat: string): number[] {
  const top = countryLeagues(w, nat)[0];
  const order = lastTable(w, top.id);
  const champ = w.holders[`L${top.id}`] ?? order[0];
  const runner = w.holders[`L${top.id}-2`] ?? order.find(c => c !== champ);
  const cw = w.holders[`${nat}-C`], cr = w.holders[`${nat}-C-2`];
  const out: number[] = [];
  for (const c of [champ, cr, runner, cw]) {
    if (c == null || out.includes(c) || w.clubs[c]?.squadless) { const next = order.find(x => !out.includes(x) && x !== champ && x !== runner && x !== cw && x !== cr); if (next != null) out.push(next); }
    else out.push(c);
  }
  return out;
}
/** A league's clubs in last season's finishing order (or by reputation in a brand-new world). */
function lastTable(w: World, leagueId: number): number[] {
  const h = w.history[w.history.length - 1]?.leagues.find(l => l.leagueId === leagueId);
  const base = h ? h.table.map(t => t.clubId) : [];
  const rest = w.leagues[leagueId].clubIds.filter(c => !base.includes(c)).sort((a, b) => w.clubs[b].rep - w.clubs[a].rep);
  return [...base, ...rest];
}

function createSuperCups(w: World, r: Rng) {
  for (const nat of COUNTRIES) {
    const id = `${nat}-S`;
    const four = superFour(w, nat);
    if (nat === 'ESP' || nat === 'ITA') {
      // four-team mini tournament: champion v cup runner-up, league runner-up v cup winner
      const days = nat === 'ESP' ? [D(w, 20, 4), D(w, 20, 5)] : [D(w, 18, 4), D(w, 18, 5)];
      const c = newComp(w, id, 'super', nat, [R('Semi-final', 1, days, 'first', { neutral: true, drawn: true }), R('Final', 1, [nat === 'ESP' ? D(w, 21, 1) : D(w, 19, 2)], 'draw', { neutral: true })]);
      four.forEach((x, i) => { c.seeds![x] = i + 1; });
      addTie(w, c, 0, four[0], four[1], 0); addTie(w, c, 0, four[2], four[3], 1);
    } else {
      const day = nat === 'GER' ? D(w, -1) : D(w, -1, 1);
      const c = newComp(w, id, 'super', nat, [R('Final', 1, [day], 'first', { neutral: nat !== 'GER', drawn: true })]);
      addTie(w, c, 0, four[0], four[3] !== four[0] ? four[3] : four[2], 0);
    }
  }
  const ucl = w.holders.UCL, uel = w.holders.UEL;
  if (ucl != null && uel != null && ucl !== uel && !w.clubs[ucl].squadless && !w.clubs[uel].squadless) {
    const c = newComp(w, 'USC', 'super', null, [R('Final', 1, [D(w, -1, 4)], 'first', { neutral: true, drawn: true })]);
    addTie(w, c, 0, ucl, uel, 0);
  }
  void r;
}

// ---------- Europe ----------
/** Entrants for a brand-new world: the strongest clubs by reputation. */
function initialEuro(w: World): NonNullable<World['euro']> {
  const out = { ucl: [] as number[], uel: [] as number[], uecl: [] as number[] };
  for (const nat of COUNTRIES) {
    const order = lastTable(w, countryLeagues(w, nat)[0].id);
    const n = (nat === 'FRA' ? 3 : 4) + (nat === 'ENG' || nat === 'ESP' ? 1 : 0);
    out.ucl.push(...order.slice(0, n));
    out.uel.push(...order.slice(n, n + 2));
    out.uecl.push(order[n + 2]);
  }
  return out;
}

function createEuro(w: World, r: Rng) {
  const q = w.euro ?? initialEuro(w);
  const taken = new Set([...q.ucl, ...q.uel, ...q.uecl]);
  const guests = w.clubs.filter(c => w.leagues[c.leagueId].kind === 'foreign' && !taken.has(c.id))
    .map(c => ({ id: c.id, v: c.rep + r.gauss() * 3 })).sort((a, b) => b.v - a.v).map(x => x.id);
  const lists: Record<string, number[]> = { UCL: q.ucl.slice(0, 36), UEL: q.uel.slice(0, 36), UECL: q.uecl.slice(0, 36) };
  for (const id of EURO_IDS) while (lists[id].length < 36 && guests.length) lists[id].push(guests.shift()!);
  for (const id of EURO_IDS) {
    const thu = id !== 'UCL';
    const dd = thu ? 5 : 3;
    const lpWeeks = id === 'UECL' ? [6, 9, 11, 14, 16, 17] : [4, 6, 9, 11, 14, 16, 22, 23];
    const finalDay = id === 'UCL' ? D(w, 41) : id === 'UEL' ? D(w, 39, 4) : D(w, 40, 4);
    const comp = newComp(w, id, 'euro', null, [
      R('Knockout Play-off', 2, [D(w, 27, dd), D(w, 28, dd)], 'seed'),
      R('Round of 16', 2, [D(w, 29, dd), D(w, 30, dd)], 'seed'),
      R('Quarter-final', 2, [D(w, 33, dd), D(w, 34, dd)], 'seed', { pairing: 'bracket' }),
      R('Semi-final', 2, [D(w, 36, dd), D(w, 37, dd)], 'seed', { pairing: 'bracket' }),
      R('Final', 1, [finalDay], 'draw', { neutral: true, pairing: 'bracket' }),
    ]);
    const clubs = lists[id].filter(c => !w.clubs[c].squadless);
    const holder = id === 'UCL' ? w.holders.UCL : id === 'UEL' ? w.holders.UEL : w.holders.UECL;
    clubs.sort((a, b) => (b === holder ? 1 : 0) - (a === holder ? 1 : 0) || w.clubs[b].rep - w.clubs[a].rep);
    const games = id === 'UECL' ? drawLeaguePhase6(w, clubs, r) : drawLeaguePhase8(w, clubs, r);
    const pots = id === 'UECL' ? [0, 1, 2, 3, 4, 5].map(i => clubs.slice(i * 6, i * 6 + 6)) : [0, 1, 2, 3].map(i => clubs.slice(i * 9, i * 9 + 9));
    comp.lp = { clubs, pots, mds: lpWeeks.length, done: false };
    for (const g of games) {
      w.fixtures.push({ id: w.nextId++, leagueId: -1, round: g.md + 1, day: D(w, lpWeeks[g.md], dd), home: g.home, away: g.away, played: false, hg: 0, ag: 0, comp: id, label: `League Phase MD${g.md + 1}` });
    }
    for (const c of clubs) pay(w, c, EURO_PRIZE[id].part, `${comp.name} qualification`);
    if (clubs.includes(w.userClubId)) addNews(w, 'info', `🌍 ${comp.name} league phase draw: you face ${games.filter(g => g.home === w.userClubId || g.away === w.userClubId).sort((a, b) => a.md - b.md).map(g => w.clubs[g.home === w.userClubId ? g.away : g.home].name).join(', ')}.`);
  }
}

const natOf = (w: World, c: number) => w.leagues[w.clubs[c].leagueId].nat;
interface Game { home: number; away: number; md: number }

/** Country rules: no club meets a club from its own country, and no more than two opponents from any one country. */
function violations(w: World, games: Game[]): number {
  let v = 0;
  const seen = new Map<number, Map<string, number>>();
  for (const g of games) {
    const a = natOf(w, g.home), b = natOf(w, g.away);
    if (a === b) v += 10;
    for (const [me, other] of [[g.home, b], [g.away, a]] as [number, string][]) {
      let m = seen.get(me); if (!m) seen.set(me, m = new Map());
      const n = (m.get(other) ?? 0) + 1; m.set(other, n);
      if (n > 2) v += 1;
    }
  }
  return v;
}

/** Improves a draw by swapping clubs inside the same pot (the schedule's structure stays valid). */
function climb(w: World, slots: number[][], build: (s: number[][]) => Game[], r: Rng): Game[] {
  let best = build(slots), score = violations(w, best);
  for (let it = 0; it < 4000 && score > 0; it++) {
    const p = r.int(0, slots.length - 1), n = slots[p].length;
    const i = r.int(0, n - 1), j = r.int(0, n - 1);
    if (i === j) continue;
    [slots[p][i], slots[p][j]] = [slots[p][j], slots[p][i]];
    const g = build(slots), s = violations(w, g);
    if (s <= score) { best = g; score = s; } else [slots[p][i], slots[p][j]] = [slots[p][j], slots[p][i]];
  }
  return best;
}
const perm = (n: number, r: Rng) => { const a = [...Array(n).keys()]; for (let i = n - 1; i > 0; i--) { const j = r.int(0, i); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function derangement(n: number, r: Rng): number[] { for (;;) { const a = perm(n, r); if (a.every((x, i) => x !== i)) return a; } }

/**
 * 36-club league phase (4 pots of 9, two opponents from each pot, one at home and one away, eight match days).
 * Built algebraically so every club plays once per match day: cross-pot pairings are permutations, and the pots 1+2
 * and 3+4 form prism graphs whose Hamiltonian cycle splits their games into three more match days.
 */
function drawLeaguePhase8(w: World, clubs: number[], r: Rng): Game[] {
  const n = 9;
  const slots = [0, 1, 2, 3].map(p => perm(n, r).map(i => clubs[p * n + i]).filter(x => x != null));
  if (slots.some(s => s.length < n)) return [];
  const sig: Record<string, number[]> = {}, tauInv: Record<string, number[]> = {};
  for (const [p, q] of [[0, 1], [2, 3]]) { sig[`${p}${q}`] = derangement(n, r); tauInv[`${p}${q}`] = [...Array(n).keys()]; }
  for (const [p, q] of [[0, 2], [1, 3], [0, 3], [1, 2]]) { const s = perm(n, r); sig[`${p}${q}`] = s; tauInv[`${p}${q}`] = s.map((_, i) => s[(i + 1) % n]); }
  const mdOrder = perm(8, r);
  const build = (S: number[][]): Game[] => {
    const g: Game[] = [];
    const add = (h: number, a: number, md: number) => g.push({ home: h, away: a, md: mdOrder[md] });
    // σ: pot p hosts pot q; τ: pot q hosts pot p
    const sMd: Record<string, number> = { '01': 0, '23': 0, '02': 1, '13': 1, '03': 2, '12': 2 };
    const tMd: Record<string, number> = { '02': 3, '13': 3, '03': 4, '12': 4 };
    for (const key of Object.keys(sig)) {
      const p = +key[0], q = +key[1];
      for (let i = 0; i < n; i++) add(S[p][i], S[q][sig[key][i]], sMd[key]);
      if (tMd[key] != null) for (let i = 0; i < n; i++) add(S[q][tauInv[key][i]], S[p][i], tMd[key]);
    }
    // prisms: pots (0,1) and (2,3) — within-pot cycles plus the identity pairing, 3-edge-coloured
    for (const [a, b] of [[0, 1], [2, 3]]) {
      for (let i = 0; i < n; i++) {
        // cycle order index of edge a_i -> a_{i+1} is i (i < 8); b_{i+1} - b_i is 16 - i; a8-b8 is 8; b0-a0 is 17
        const ai = i < 8 ? (i % 2 === 0 ? 5 : 6) : 7; // a8 -> a0 is in the remaining matching
        add(S[a][i], S[a][(i + 1) % n], ai);
        const bi = i < 8 ? ((16 - i) % 2 === 0 ? 5 : 6) : 7;
        add(S[b][i], S[b][(i + 1) % n], bi);
        const v = i === 8 ? 5 : i === 0 ? 6 : 7; // a8-b8 (index 8, even), b0-a0 (index 17, odd)
        add(S[b][i], S[a][i], v);
      }
    }
    return g;
  };
  return climb(w, slots, build, r);
}

/** 36-club league phase with 6 pots of 6: one opponent from each pot, three home and three away, six match days. */
function drawLeaguePhase6(w: World, clubs: number[], r: Rng): Game[] {
  const n = 6;
  const slots = [0, 1, 2, 3, 4, 5].map(p => perm(n, r).map(i => clubs[p * n + i]).filter(x => x != null));
  if (slots.some(s => s.length < n)) return [];
  const sig: Record<string, number[]> = {};
  const factor: Record<string, number> = {};
  for (let m = 0; m < 5; m++) {
    const pairs = [[5, m], [(m + 1) % 5, (m + 4) % 5], [(m + 2) % 5, (m + 3) % 5]];
    for (const [x, y] of pairs) { const p = Math.min(x, y), q = Math.max(x, y); factor[`${p}${q}`] = m; sig[`${p}${q}`] = perm(n, r); }
  }
  const mdOrder = perm(6, r);
  const build = (S: number[][]): Game[] => {
    const edges: [number, number, number][] = [];
    for (const key of Object.keys(sig)) { const p = +key[0], q = +key[1]; for (let i = 0; i < n; i++) edges.push([S[p][i], S[q][sig[key][i]], factor[key]]); }
    for (let p = 0; p < 6; p++) for (let i = 0; i < n; i += 2) edges.push([S[p][i], S[p][i + 1], 5]);
    return orient(edges).map(([h, a, md]) => ({ home: h, away: a, md: mdOrder[md] }));
  };
  return climb(w, slots, build, r);
}

/** Eulerian orientation: every club has even degree, so walking Euler circuits gives each club 3 home and 3 away games. */
function orient(edges: [number, number, number][]): [number, number, number][] {
  const adj = new Map<number, number[]>();
  edges.forEach(([a, b], i) => { for (const v of [a, b]) { let l = adj.get(v); if (!l) adj.set(v, l = []); l.push(i); } });
  const used = new Array(edges.length).fill(false);
  const out: [number, number, number][] = [];
  for (const start of adj.keys()) {
    const stack = [start];
    while (stack.length) {
      const v = stack[stack.length - 1];
      const l = adj.get(v)!;
      while (l.length && used[l[l.length - 1]]) l.pop();
      if (!l.length) { stack.pop(); continue; }
      const e = l.pop()!; used[e] = true;
      const [a, b, md] = edges[e];
      const to = a === v ? b : a;
      out.push([v, to, md]);
      stack.push(to);
    }
  }
  return out;
}

export function lpTable(w: World, comp: Comp): Standing[] {
  if (!comp.lp) return [];
  return tableFrom(w, comp.lp.clubs, w.fixtures.filter(f => f.comp === comp.id && f.tie == null));
}

function finishLeaguePhase(w: World, comp: Comp, lpFx: Fixture[]) {
  comp.lp!.done = true;
  const table = lpTable(w, comp);
  table.forEach((s, i) => { comp.seeds![s.clubId] = i + 1; });
  const ep = EURO_PRIZE[comp.id];
  for (const f of lpFx) {
    if (f.hg > f.ag) pay(w, f.home, ep.win, ''); else if (f.ag > f.hg) pay(w, f.away, ep.win, ''); else { pay(w, f.home, ep.draw, ''); pay(w, f.away, ep.draw, ''); }
  }
  const pos = table.findIndex(s => s.clubId === w.userClubId) + 1;
  if (pos) addNews(w, 'result', pos <= 8 ? `🌍 You finished ${ordinal(pos)} in the ${comp.name} league phase — straight into the round of 16!` : pos <= 24 ? `🌍 You finished ${ordinal(pos)} in the ${comp.name} league phase and go into the knockout play-off.` : `🌍 You finished ${ordinal(pos)} in the ${comp.name} league phase and are out of Europe.`);
  // 9th v 24th, 10th v 23rd ... 16th v 17th; the better-placed side hosts the second leg
  comp.rounds[0].drawn = true;
  for (let i = 0; i < 8; i++) {
    const hi = table[8 + i]?.clubId, lo = table[23 - i]?.clubId;
    if (hi == null || lo == null) continue;
    addTie(w, comp, 0, lo, hi, i);
  }
  resolveClashes(w, new Set(table.slice(8, 24).map(s => s.clubId)));
}

/** Round of 16: the top eight meet the play-off winners, in a fixed bracket that keeps the top two seeds apart. */
function drawEuroR16(w: World, comp: Comp) {
  const rd = comp.rounds[1];
  rd.drawn = true;
  const po = comp.ties.filter(t => t.round === 0);
  const table = lpTable(w, comp);
  const order = [1, 8, 4, 5, 2, 7, 3, 6];
  order.forEach((seed, i) => {
    const top = table[seed - 1]?.clubId;
    const t = po[8 - seed];
    if (top == null || !t || t.winner == null) return;
    addTie(w, comp, 1, t.winner, top, i);
  });
  const clubs = comp.ties.filter(t => t.round === 1).flatMap(t => [t.a, t.b]);
  const mine = comp.ties.find(t => t.round === 1 && (t.a === w.userClubId || t.b === w.userClubId));
  if (mine) addNews(w, 'info', `🌍 ${comp.name} round of 16: you face ${w.clubs[mine.a === w.userClubId ? mine.b : mine.a].name}.`);
  resolveClashes(w, new Set(clubs));
}

// ---------- Play-offs ----------
const leagueDone = (w: World, lid: number) => !w.fixtures.some(f => f.leagueId === lid && !f.comp && !f.played);

function maybeCreatePlayoffs(w: World) {
  for (const nat of COUNTRIES) {
    const lgs = countryLeagues(w, nat);
    for (const lg of lgs) {
      promotionPlayoff(w, lg.id, lgs.find(l => l.tier === lg.tier - 1)?.id);
      const lower = lgs.find(l => l.tier === lg.tier + 1);
      if (nat === 'GER' && lower) relegationPlayoff(w, lg.id, lower.id);
      if (nat === 'ITA' && lg.tier === 2) playout(w, lg.id);
    }
  }
}

function promotionPlayoff(w: World, lid: number, upper: number | undefined) {
  const lg = w.leagues[lid], nat = lg.nat, z = zones(w, lg);
  if (!(z.poTo >= z.poFrom && z.poFrom > 0) || nat === 'GER' || compById(w, `PO-${lid}`) || !leagueDone(w, lid)) return;
  if (w.comps.some(c => c.id === `NOPO-${lid}`)) return;
  const st = standings(w, lid);
  const seeds: Record<number, number> = {};
  st.forEach((s, i) => { seeds[s.clubId] = i + 1; });
  const at = (p: number) => st[p - 1].clubId;
  const name = `${lg.name} Play-offs`;
  let rounds: CompRound[] = [];
  let rule: Comp['rule'] = 'pens';
  if (nat === 'ENG') {
    rounds = [R('Semi-final', 2, [D(w, 38), D(w, 38, 4)], 'seed', { pairing: 'seeded', join: [z.poFrom, z.poFrom + 1, z.poFrom + 2, z.poFrom + 3].map(at) }),
      R('Final', 1, [D(w, 40, lg.tier - 2)], 'draw', { neutral: true, pairing: 'seeded' })];
  } else if (nat === 'ESP') {
    rule = 'seed';
    rounds = [R('Semi-final', 2, [D(w, 39, 1), D(w, 39, 4)], 'seed', { pairing: 'seeded', join: [3, 4, 5, 6].map(at) }),
      R('Final', 2, [D(w, 40, 1), D(w, 41, 1)], 'seed', { pairing: 'seeded' })];
  } else if (nat === 'ITA') {
    rule = 'seed';
    if (st[2].pts - st[3].pts >= 14) {
      // third place is 14+ points clear: promoted without play-offs
      w.comps.push({ id: `NOPO-${lid}`, name, short: 'PO', kind: 'playoff', nat, season: w.season, rounds: [], ties: [], rule, winner: at(3), runnerUp: null, stats: {}, po: { leagueId: lid, kind: 'promotion' } });
      return;
    }
    rounds = [R('Preliminary', 1, [D(w, 37, 3)], 'seed', { pairing: 'seeded', join: [5, 6, 7, 8].map(at) }),
      R('Semi-final', 2, [D(w, 38), D(w, 38, 3)], 'seed', { pairing: 'seeded', join: [3, 4].map(at) }),
      R('Final', 2, [D(w, 39), D(w, 40)], 'seed', { pairing: 'seeded' })];
  } else if (nat === 'FRA' && upper != null) {
    rounds = [R('First Round', 1, [D(w, 37, 3)], 'seed', { pairing: 'seeded', join: [4, 5].map(at) }),
      R('Second Round', 1, [D(w, 38)], 'seed', { pairing: 'seeded', join: [at(3)] }),
      R('Barrage', 2, [D(w, 39, 5), D(w, 40, 1)], 'seed', { pairing: 'seeded', pick: [{ leagueId: upper, pos: 16 }] })];
  }
  if (!rounds.length) return;
  const c = newComp(w, `PO-${lid}`, 'playoff', nat, rounds, rule, name, 'PO');
  c.seeds = seeds;
  c.po = { leagueId: lid, kind: 'promotion', upper: nat === 'FRA' ? upper : undefined };
  drawRound(w, c, 0, new Rng(w.seed + lid * 7 + w.season));
  const me = st.findIndex(s => s.clubId === w.userClubId) + 1;
  if (me && rounds.some(x => x.join.includes(w.userClubId))) addNews(w, 'info', `🎯 You finished ${ordinal(me)} and are in the ${name}!`);
}

/** German relegation play-off: 16th of the higher division v 3rd of the lower one, over two legs. */
function relegationPlayoff(w: World, lid: number, lowerId: number) {
  if (compById(w, `REL-${lid}`) || !leagueDone(w, lid) || !leagueDone(w, lowerId)) return;
  const lg = w.leagues[lid];
  const a = standings(w, lid)[15]?.clubId, b = standings(w, lowerId)[2]?.clubId;
  if (a == null || b == null) return;
  const days = lg.tier === 1 ? [D(w, 39, 5), D(w, 40, 2)] : [D(w, 39, 6), D(w, 40, 3)];
  const c = newComp(w, `REL-${lid}`, 'playoff', lg.nat, [R('Relegation Play-off', 2, days, 'seed', { pairing: 'seeded', join: [a, b] })], 'pens', `${lg.name} Relegation Play-off`, 'REL');
  c.seeds = { [a]: 1, [b]: 2 };
  c.po = { leagueId: lowerId, kind: 'promotion', upper: lid };
  drawRound(w, c, 0, new Rng(w.seed + lid));
}

/** Italian play-out: 16th v 17th of the second tier when they finish within four points; the loser goes down. */
function playout(w: World, lid: number) {
  if (compById(w, `PLO-${lid}`) || w.comps.some(c => c.id === `NOPLO-${lid}`) || !leagueDone(w, lid)) return;
  const lg = w.leagues[lid], st = standings(w, lid);
  if (st[15].pts - st[16].pts > 4) { w.comps.push({ id: `NOPLO-${lid}`, name: `${lg.name} Play-out`, short: 'PLO', kind: 'playoff', nat: lg.nat, season: w.season, rounds: [], ties: [], rule: 'seed', winner: st[15].clubId, runnerUp: st[16].clubId, stats: {} }); return; }
  const a = st[15].clubId, b = st[16].clubId;
  const c = newComp(w, `PLO-${lid}`, 'playoff', lg.nat, [R('Play-out', 2, [D(w, 38, 1), D(w, 39, 1)], 'seed', { pairing: 'seeded', join: [a, b] })], 'seed', `${lg.name} Play-out`, 'PLO');
  c.seeds = { [a]: 16, [b]: 17 };
  c.po = { leagueId: lid, kind: 'playout' };
  drawRound(w, c, 0, new Rng(w.seed + lid));
}

// ---------- End of season ----------
/** Clubs that move up (into the next tier up) and down after the season, for one country. */
export function movements(w: World, nat: string): { up: Map<number, number[]>; down: Map<number, number[]>; notes: Map<number, string> } {
  const up = new Map<number, number[]>(), down = new Map<number, number[]>(), notes = new Map<number, string>();
  const add = (m: Map<number, number[]>, tier: number, c: number) => { const l = m.get(tier) ?? []; if (!l.includes(c)) l.push(c); m.set(tier, l); };
  for (const lg of countryLeagues(w, nat)) {
    const st = standings(w, lg.id), n = st.length, z = zones(w, lg);
    if (lg.tier > 1) for (let i = 0; i < z.up; i++) { add(up, lg.tier, st[i].clubId); notes.set(st[i].clubId, i === 0 ? 'Champions, promoted' : 'Promoted'); }
    for (let i = n - z.down; i < n; i++) { add(down, lg.tier, st[i].clubId); notes.set(st[i].clubId, 'Relegated'); }
    const po = compById(w, `PO-${lg.id}`);
    if (po?.winner != null) {
      if (po.winner !== undefined && w.clubs[po.winner].leagueId === lg.id) { add(up, lg.tier, po.winner); notes.set(po.winner, 'Promoted via the play-offs'); }
      const up16 = po.po?.upper != null ? po.ties.find(t => t.round === po.rounds.length - 1) : null;
      if (up16 && po.winner !== undefined && w.clubs[po.winner].leagueId === lg.id) {
        const loser = up16.a === po.winner ? up16.b : up16.a;
        if (w.clubs[loser]?.leagueId === po.po!.upper) { add(down, lg.tier - 1, loser); notes.set(loser, 'Relegated after the play-off'); }
      }
    }
    const nopo = compById(w, `NOPO-${lg.id}`);
    if (nopo?.winner != null) { add(up, lg.tier, nopo.winner); notes.set(nopo.winner, 'Promoted (play-offs not needed)'); }
    const rel = compById(w, `REL-${lg.id}`);
    if (rel?.winner != null && rel.po) {
      const lowerLg = rel.po.leagueId;
      const t = rel.ties[0];
      const loser = t.a === rel.winner ? t.b : t.a;
      if (w.clubs[rel.winner].leagueId === lowerLg) {
        add(up, lg.tier + 1, rel.winner); notes.set(rel.winner, 'Promoted via the relegation play-off');
        add(down, lg.tier, loser); notes.set(loser, 'Relegated after the play-off');
      }
    }
    const plo = compById(w, `PLO-${lg.id}`);
    if (lg.nat === 'ITA' && lg.tier === 2 && z.downPo) {
      if (plo?.winner != null) { const t = plo.ties[0]; const loser = t.a === plo.winner ? t.b : t.a; add(down, lg.tier, loser); notes.set(loser, 'Relegated after the play-out'); }
      else { add(down, lg.tier, st[16].clubId); notes.set(st[16].clubId, 'Relegated'); }
    }
  }
  return { up, down, notes };
}

/** European places for next season from the final tables, cup winners and title holders. */
export function euroQualifiers(w: World, eps: string[]): NonNullable<World['euro']> {
  const out = { ucl: [] as number[], uel: [] as number[], uecl: [] as number[] };
  const q = new Set<number>();
  const push = (list: number[], c: number | null | undefined) => { if (c != null && c >= 0 && !q.has(c) && !w.clubs[c].squadless) { list.push(c); q.add(c); return true; } return false; };
  const ucl = compById(w, 'UCL')?.winner, uel = compById(w, 'UEL')?.winner, uecl = compById(w, 'UECL')?.winner;
  push(out.ucl, ucl); push(out.ucl, uel); push(out.uel, uecl);
  for (const nat of COUNTRIES) {
    const order = standings(w, countryLeagues(w, nat)[0].id).map(s => s.clubId);
    const n = (nat === 'FRA' ? 3 : 4) + (eps.includes(nat) ? 1 : 0);
    let i = 0;
    const next = () => { while (i < order.length && q.has(order[i])) i++; return order[i++]; };
    for (let k = 0; k < n; k++) push(out.ucl, next());
    const cup = compById(w, `${nat}-C`)?.winner;
    if (!push(out.uel, cup)) push(out.uel, next());
    push(out.uel, next());
    const lc = nat === 'ENG' ? compById(w, 'ENG-LC')?.winner : null;
    if (!push(out.uecl, lc)) push(out.uecl, next());
  }
  return out;
}

/** Coefficient points this season: 2 per win, 1 per draw, 1 per knockout round reached, averaged over each country's clubs. */
export function seasonCoefficients(w: World): Record<string, number> {
  const pts: Record<string, number> = {}, n: Record<string, Set<number>> = {};
  for (const id of EURO_IDS) {
    const comp = compById(w, id); if (!comp) continue;
    for (const f of w.fixtures.filter(x => x.comp === id && x.played)) {
      for (const [c, gf, ga] of [[f.home, f.hg, f.ag], [f.away, f.ag, f.hg]]) {
        const nat = natOf(w, c);
        (n[nat] = n[nat] ?? new Set()).add(c);
        pts[nat] = (pts[nat] ?? 0) + (gf > ga ? 2 : gf === ga ? 1 : 0);
      }
    }
    for (const t of comp.ties) for (const c of [t.a, t.b]) if (c >= 0) { const nat = natOf(w, c); pts[nat] = (pts[nat] ?? 0) + 1; }
  }
  const out: Record<string, number> = {};
  for (const nat of Object.keys(pts)) out[nat] = Math.round(pts[nat] / Math.max(1, n[nat]?.size ?? 1) * 100) / 100;
  return out;
}

export function createSeasonComps(w: World) {
  const r = new Rng(w.seed * 11 + w.season * 7);
  w.comps = [];
  createSuperCups(w, r);
  createDomestic(w, r);
  createEuro(w, r);
  resolveClashes(w, w.clubs.map(c => c.id));
}

export const compLabel = (w: World, f: Fixture) => {
  if (!f.comp) return w.leagues[f.leagueId]?.name ?? '';
  const c = compById(w, f.comp);
  return c ? `${c.name} · ${f.label ?? ''}${f.leg ? ` (leg ${f.leg})` : ''}` : f.comp;
};
/** How much a fixture matters, used by coaches to decide whether to rotate. */
export function importance(w: World, f: Fixture, clubId: number): number {
  if (!f.comp) return 1;
  const comp = compById(w, f.comp);
  if (!comp || comp.kind === 'playoff' || comp.kind === 'euro') return 1;
  const ri = f.round - 1, last = comp.rounds.length - 1;
  if (ri >= last - 1) return 1;
  const opp = w.clubs[f.home === clubId ? f.away : f.home], me = w.clubs[clubId];
  const gap = me.rep - opp.rep;
  return clamp(ri >= last - 3 ? 0.85 : gap > 12 ? 0.35 : 0.6, 0.3, 1);
}
export const countryName = (nat: string) => COUNTRY_NAME[nat] ?? nat;

// ---------- Status lines ----------
/** One line on how a club is doing in a competition this season, or null if it isn't in it. */
export function compStatus(w: World, comp: Comp, clubId: number): string | null {
  if (!comp.rounds.length) return null;
  const ties = comp.ties.filter(t => t.a === clubId || t.b === clubId).sort((a, b) => a.round - b.round);
  const inLp = comp.lp?.clubs.includes(clubId);
  if (!ties.length) {
    if (inLp && comp.lp) {
      const played = w.fixtures.filter(f => f.comp === comp.id && f.tie == null && f.played && (f.home === clubId || f.away === clubId)).length;
      if (!comp.lp.done) return played ? `League phase: ${ordinal((comp.seeds?.[clubId] ?? lpPos(w, comp, clubId)))} after ${played} games` : 'League phase starts soon';
      const pos = comp.seeds?.[clubId] ?? 99;
      return pos <= 8 ? `Finished ${ordinal(pos)} — into the round of 16` : pos <= 24 ? `Finished ${ordinal(pos)} — knockout play-off` : `Out — finished ${ordinal(pos)} in the league phase`;
    }
    const ri = comp.rounds.findIndex(r => r.join.includes(clubId) || r.pick?.some(p => p.leagueId === w.clubs[clubId].leagueId));
    if (comp.rounds.some(r => r.join.includes(clubId))) return `Enters in the ${comp.rounds[ri].name}`;
    return null;
  }
  const t = ties[ties.length - 1], rd = comp.rounds[t.round];
  const opp = t.a === clubId ? t.b : t.a;
  if (t.winner == null) {
    const [ga, gb] = tieScore(w, t);
    const played = t.fx.some(id => w.fixtures.find(f => f.id === id)?.played);
    return `${rd.name}: v ${w.clubs[opp]?.name ?? '?'}${played ? ` (agg ${t.a === clubId ? ga : gb}–${t.a === clubId ? gb : ga})` : ''}`;
  }
  if (t.winner === clubId) {
    if (comp.winner === clubId) return comp.kind === 'playoff' ? 'Won the play-off!' : 'Winners!';
    const next = comp.rounds[t.round + 1];
    return t.bye ? `Bye into the ${next?.name ?? 'next round'}` : `Through to the ${next?.name ?? 'next round'}${next && !next.drawn ? ' (awaiting the draw)' : ''}`;
  }
  return `Out — lost to ${w.clubs[opp]?.name ?? '?'} in the ${rd.name.toLowerCase().startsWith('final') ? 'final' : rd.name}`;
}
function lpPos(w: World, comp: Comp, clubId: number): number {
  // league-phase position without importing the table builder into every render
  const fx = w.fixtures.filter(f => f.comp === comp.id && f.tie == null && f.played);
  const pts = new Map<number, [number, number, number]>();
  for (const c of comp.lp!.clubs) pts.set(c, [0, 0, 0]);
  for (const f of fx) {
    const h = pts.get(f.home)!, a = pts.get(f.away)!;
    h[1] += f.hg - f.ag; a[1] += f.ag - f.hg; h[2] += f.hg; a[2] += f.ag;
    if (f.hg > f.ag) h[0] += 3; else if (f.ag > f.hg) a[0] += 3; else { h[0]++; a[0]++; }
  }
  const order = [...pts.entries()].sort((x, y) => y[1][0] - x[1][0] || y[1][1] - x[1][1] || y[1][2] - x[1][2]).map(e => e[0]);
  return order.indexOf(clubId) + 1;
}
