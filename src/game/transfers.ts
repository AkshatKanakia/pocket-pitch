import { POS_GROUP, Rng, SEASON_LENGTH, absDay, baseBudget, calcWage, clamp, clubLevel, dirtySquads, money, squadOf, styleFit, windowOpen } from './core';
import { assignNumbers, makeManager, preferredYears } from './generate';
import { joinClub } from './managers';
import type { Club, Manager, News, Player, World } from './types';

export interface Result { ok: boolean; msg: string }
export interface Offer { clubId: number; fee: number; countered?: boolean }
export const MAX_SQUAD = 30;
export const MIN_SQUAD = 16;
/** Share of a sale the board lets a club reinvest in transfers. */
export const REINVEST = 0.6;

export function addNews(w: World, kind: News['kind'], text: string) {
  w.news.unshift({ season: w.season, day: w.day, text, kind });
  if (w.news.length > 80) w.news.length = 80;
}

export function wageBill(w: World, clubId: number): number {
  const c = w.clubs[clubId];
  const m = c.managerId != null ? w.managers[c.managerId] : null;
  return squadOf(w, clubId).reduce((s, p) => s + p.wage, 0) + (m?.wage ?? 0);
}
export const wageRoom = (w: World, clubId: number) => w.clubs[clubId].wageBudget - wageBill(w, clubId);

export const isBlocked = (w: World, key: string) => (w.talks[key] ?? -1) > absDay(w);
export const blockedDays = (w: World, key: string) => Math.max(0, (w.talks[key] ?? 0) - absDay(w));
export function block(w: World, key: string, days: number) { w.talks[key] = absDay(w) + days; }

const roundTo = (v: number, step: number) => Math.round(v / step) * step;
export const roundWage = (v: number) => Math.max(1000, roundTo(v, v >= 100_000 ? 5000 : 500));
const roundFee = (v: number) => Math.max(0, roundTo(v, v >= 10_000_000 ? 500_000 : 100_000));

function canSell(w: World, p: Player): boolean {
  if (p.clubId == null) return true;
  const squad = squadOf(w, p.clubId);
  if (squad.length <= 19) return false;
  return squad.filter(q => q.pos === p.pos).length > (p.pos === 'GK' ? 2 : 1);
}

/**
 * What a club can spend on one signing: its transfer budget, plus board backing for a marquee signing at the biggest
 * clubs (rep 78+) when the player would walk into the team. Without it nobody could afford the world's best players.
 */
export function spendingPower(c: Club, marquee: boolean): number {
  return Math.max(0, c.budget) + (marquee && c.rep >= 78 ? baseBudget(c.rep) * 1.5 : 0);
}
/** The best clubs always want the best players; everyone else shops within a band around their level. */
const tooGoodFor = (c: Club, ovr: number) => c.rep < 78 && ovr > clubLevel(c.rep) + 6;
/** He would be one of the club's two best players in his position. */
const wouldStart = (w: World, c: Club, p: Player) => squadOf(w, c.id).filter(q => q.id !== p.id && q.pos === p.pos && q.ovr >= p.ovr).length < 2;

export const yearsLeft = (w: World, p: Player) => p.contractEnd - w.season;
export const maxYears = (p: Player) => (p.age >= 33 ? 2 : p.age >= 30 ? 3 : 5);

export function askingPrice(w: World, p: Player): number {
  if (p.clubId == null) return 0;
  const squad = squadOf(w, p.clubId).sort((a, b) => b.ovr - a.ovr);
  const key = squad.indexOf(p) < 11;
  const yl = yearsLeft(w, p);
  const contractF = yl <= 0 ? 0.55 : yl === 1 ? 0.85 : 1;
  return roundFee(p.value * (key ? 1.45 : 1.2) * contractF);
}

/** Paying off the rest of a contract costs half of the remaining wages. */
export function releaseCost(w: World, p: Player): number {
  if (p.clubId == null) return 0;
  const weeks = Math.max(0, yearsLeft(w, p)) * 52 + Math.max(0, (SEASON_LENGTH - w.day) / 7);
  return roundTo(p.wage * weeks * 0.5, 10_000);
}

/** Contract end for a deal signed today: in the summer window the current season counts as year one. */
export const contractEndFor = (w: World, years: number) => w.season + years - (w.day <= 61 ? 1 : 0);

export function transferPlayer(w: World, p: Player, to: number | null, fee: number, wage?: number, years?: number) {
  const from = p.clubId;
  if (from != null) w.clubs[from].budget += Math.round(fee * REINVEST);
  if (to != null) w.clubs[to].budget -= fee;
  p.clubId = to; p.cur.clubId = to; p.num = 0;
  dirtySquads();
  if (to != null && to !== from) p.morale = 75; // a fresh start
  // club records: record signing and record sale
  if (fee > 0 && to != null && from != null) {
    const buyer = w.clubs[to].records ?? (w.clubs[to].records = {}), seller = w.clubs[from].records ?? (w.clubs[from].records = {});
    if (!buyer.buy || fee > buyer.buy.fee) buyer.buy = { pid: p.id, name: p.name, fee, season: w.season, club: from };
    if (!seller.sale || fee > seller.sale.fee) seller.sale = { pid: p.id, name: p.name, fee, season: w.season, club: to };
  }
  // at the end of a season his record is already archived (contract expiries run after that): don't bank it twice
  const last = p.history[p.history.length - 1];
  const archived = !!last && last.season === p.cur.season && last.clubId === from && last.apps === p.cur.apps && last.ratingSum === p.cur.ratingSum;
  if (from != null && from !== to && p.cur.apps + (p.cur.capps ?? 0) > 0 && !archived) {
    // bank this season's games for the old club before he leaves
    const c = w.clubs[from];
    if (c.ledger) {
      const l = c.ledger[p.id] ?? (c.ledger[p.id] = { name: p.name, pos: p.pos, nat: p.nat, apps: 0, goals: 0, assists: 0, cs: 0, first: w.season, last: w.season, trophies: 0 });
      l.apps += p.cur.apps + (p.cur.capps ?? 0); l.goals += p.cur.goals + (p.cur.cgoals ?? 0); l.assists += p.cur.assists + (p.cur.cassists ?? 0); l.cs += p.cur.cs;
      l.first = Math.min(l.first, w.season); l.last = w.season;
      if (p.academy === from) l.academy = true;
    }
    p.history.push({ ...p.cur, clubId: from, ovr: p.ovr });
    p.cur = { season: w.season, clubId: to, apps: 0, goals: 0, assists: 0, cs: 0, ratingSum: 0, ovr0: p.ovr, yellows: p.cur.yellows, reds: p.cur.reds };
  }
  if (to != null) {
    p.wage = wage ?? roundWage(Math.max(p.wage, calcWage(p.value)));
    p.contractEnd = contractEndFor(w, years ?? preferredYears(p.age));
    assignNumbers(squadOf(w, to), new Rng(p.id + w.day));
  } else {
    p.wage = roundWage(calcWage(p.value));
    p.contractEnd = w.season;
  }
  const club = to != null ? w.clubs[to] : null;
  if (club?.lineup) club.lineup = { ...club.lineup, bench: club.lineup.bench.filter(id => id !== p.id) };
}

// ---------- Interest ----------
export const LEAGUE_APPEAL: Record<string, number> = { ENG: 92, ESP: 88, ITA: 82, GER: 80, FRA: 74 };
/** How attractive a division is to players: top flights first, each tier below is a big step down. */
export const leagueAppeal = (w: World, leagueId: number) => {
  const lg = w.leagues[leagueId];
  if (lg.kind === 'foreign') return 45 + Math.max(0, w.clubs[lg.clubIds[0]]?.rep - 60) * 0.8;
  return clamp((LEAGUE_APPEAL[lg.nat] ?? 70) - (lg.tier - 1) * 22, 5, 100);
};
export interface Factor { label: string; score: number; weight: number }
export interface Interest { total: number; label: string; tone: 'good' | 'ok' | 'bad'; factors: Factor[]; notes: string[] }
export interface InterestCtx { clubId: number; squad: Player[]; teamAvg: number }

export function interestCtx(w: World, clubId: number): InterestCtx {
  const squad = squadOf(w, clubId);
  const best = squad.slice().sort((a, b) => b.ovr - a.ovr).slice(0, 11);
  return { clubId, squad, teamAvg: best.reduce((s, p) => s + p.ovr, 0) / Math.max(1, best.length) };
}

export function interestLabel(total: number): { label: string; tone: Interest['tone'] } {
  if (total >= 75) return { label: 'Very keen', tone: 'good' };
  if (total >= 60) return { label: 'Interested', tone: 'good' };
  if (total >= 45) return { label: 'Open to it', tone: 'ok' };
  if (total >= 30) return { label: 'Reluctant', tone: 'bad' };
  return { label: 'Not interested', tone: 'bad' };
}

export function playerInterest(w: World, p: Player, ctx: InterestCtx): Interest {
  const c = w.clubs[ctx.clubId], lg = w.leagues[c.leagueId];
  const own = p.clubId === ctx.clubId;
  const grp = POS_GROUP[p.pos];
  const slots = { GK: 1, DEF: 4, MID: 3, ATT: 3 }[grp];
  const better = ctx.squad.filter(q => q.id !== p.id && POS_GROUP[q.pos] === grp && q.ovr > p.ovr + 1).length;
  const playing = better < slots ? 100 - better * 10 : clamp(55 - (better - slots + 1) * 22, 0, 55);
  const factors: Factor[] = [
    { label: 'Club prestige', score: clamp((c.rep - 25) / 70 * 100, 0, 100), weight: 0.24 },
    { label: 'Squad quality', score: clamp(50 + (ctx.teamAvg - p.ovr) * 6, 0, 100), weight: 0.18 },
    { label: 'Playing time', score: playing, weight: 0.22 },
    { label: 'City', score: c.appeal, weight: 0.12 },
    { label: 'History', score: clamp(c.titles * 3 + c.trophies.length * 8, 0, 100), weight: 0.12 },
    { label: 'League', score: leagueAppeal(w, c.leagueId), weight: 0.12 },
  ];
  let total = factors.reduce((s, f) => s + f.score * f.weight, 0);
  const notes: string[] = [];
  if (!own && p.clubId != null) {
    const cur = w.clubs[p.clubId];
    const step = clamp((c.rep - cur.rep) * 1.3, -28, 12);
    total += step;
    if (step <= -6) notes.push(`Would be a step down from ${cur.name}`);
    else if (step >= 6) notes.push(`Sees ${c.name} as a step up`);
  }
  if (own) {
    const mood = p.morale ?? 70;
    total += 8 + (mood - 65) * 0.4;
    notes.push(mood < 40 ? 'Unhappy at the club' : mood >= 80 ? 'Very happy at the club' : 'Settled at the club');
  }
  if (p.nat === lg.nat) { total += 6; notes.push('Likes playing in his home country'); }
  if (p.age >= 32) { total += 6; notes.push('Wants regular football late in his career'); }
  total = Math.round(clamp(total, 0, 100));
  return { total, ...interestLabel(total), factors, notes };
}

// ---------- Negotiation ----------
export interface TalkLine { who: 'you' | 'them' | 'info'; text: string }
export interface Talks {
  kind: 'buy' | 'free' | 'renew'; pid: number; stage: 'fee' | 'contract' | 'done' | 'failed';
  fee: number; ask: number; clubMin: number; clubPatience: number;
  interest: Interest; prefYears: number; years: number; demand: number; minF: number; patience: number;
  log: TalkLine[];
}

const marketWage = (p: Player) => roundWage(calcWage(p.value));
export function wageDemand(t: Talks, years: number) { return roundWage(t.demand * (1 + Math.abs(years - t.prefYears) * 0.05)); }

export function startTalks(w: World, p: Player): { talks?: Talks; error?: string } {
  const club = w.clubs[w.userClubId];
  const kind: Talks['kind'] = p.clubId === club.id ? 'renew' : p.clubId == null ? 'free' : 'buy';
  if (kind === 'renew' && yearsLeft(w, p) > 1) return { error: `${p.name} still has ${yearsLeft(w, p) + 1} seasons left on his deal. Contracts can be extended in their final two seasons.` };
  if (kind !== 'renew' && squadOf(w, club.id).length >= MAX_SQUAD) return { error: `Your squad is full (${MAX_SQUAD} players). Release or sell someone first.` };
  if (isBlocked(w, `con:${p.id}`)) return { error: `${p.name} isn't willing to talk to you again yet (${blockedDays(w, `con:${p.id}`)} days).` };
  const r = new Rng(p.id * 9973 + w.season * 31 + Math.floor(w.day / 14));
  let fee = 0, ask = 0, clubMin = 0;
  if (kind === 'buy') {
    const seller = w.clubs[p.clubId!];
    if (!windowOpen(w.day)) return { error: 'The transfer window is closed. Windows are open 1 Jul – 31 Aug and 1 – 31 Jan. Free agents can sign any time.' };
    if (isBlocked(w, `buy:${p.id}`)) return { error: `${seller.name} won't negotiate for ${p.name} again yet (${blockedDays(w, `buy:${p.id}`)} days).` };
    if (!canSell(w, p)) return { error: `${seller.name} can't afford to lose ${p.name} — they're too short in that position.` };
    const base = askingPrice(w, p);
    clubMin = roundFee(base * r.range(0.88, 1.02));
    ask = roundFee(base * 1.12);
  }
  const interest = playerInterest(w, p, interestCtx(w, club.id));
  if (interest.total < 25) return { error: `${p.name} isn't interested in joining ${club.name}.${interest.notes.length ? ' ' + interest.notes[0] + '.' : ''}` };
  const prefYears = Math.min(preferredYears(p.age), maxYears(p));
  const base = kind === 'renew' ? Math.max(marketWage(p), p.wage) : kind === 'buy' ? Math.max(marketWage(p), p.wage * 1.1) : Math.min(marketWage(p), p.wage);
  const mult = Math.max(0.85, 1 + (65 - interest.total) * 0.012);
  const t: Talks = {
    kind, pid: p.id, stage: kind === 'buy' ? 'fee' : 'contract', fee, ask, clubMin, clubPatience: 4,
    interest, prefYears, years: prefYears, demand: roundWage(base * mult), minF: r.range(0.9, 0.97), patience: kind === 'renew' ? 4 : 3, log: [],
  };
  if (kind === 'buy') t.log.push({ who: 'them', text: `${w.clubs[p.clubId!].name}: "We value ${p.name} at around ${money(ask)}."` });
  else t.log.push({ who: 'them', text: `${p.name}'s agent: "He's looking for about ${money(wageDemand(t, prefYears))}/wk over ${prefYears} year${prefYears > 1 ? 's' : ''}."` });
  return { talks: t };
}

export function bidFee(w: World, t: Talks, amount: number): Result {
  const p = w.players[t.pid], club = w.clubs[w.userClubId], seller = w.clubs[p.clubId!];
  amount = roundFee(amount);
  if (amount > club.budget) return { ok: false, msg: `You only have ${money(club.budget)} in your transfer budget.` };
  t.log.push({ who: 'you', text: `You offer ${money(amount)}.` });
  if (amount >= t.clubMin) {
    t.fee = amount; t.stage = 'contract';
    t.log.push({ who: 'them', text: `${seller.name}: "Deal. You can talk to ${p.name} about personal terms."` });
    t.log.push({ who: 'them', text: `${p.name}'s agent: "He's looking for about ${money(wageDemand(t, t.prefYears))}/wk over ${t.prefYears} year${t.prefYears > 1 ? 's' : ''}."` });
    return { ok: true, msg: 'Fee agreed.' };
  }
  if (amount >= t.clubMin * 0.8) {
    t.clubPatience--;
    t.ask = Math.max(t.clubMin, roundFee((t.ask + amount) / 2));
    if (t.clubPatience > 0) t.log.push({ who: 'them', text: `${seller.name}: "Not enough. We'd accept ${money(t.ask)}."` });
  } else {
    t.clubPatience -= 2;
    if (t.clubPatience > 0) t.log.push({ who: 'them', text: `${seller.name}: "That's well short of our valuation. We want around ${money(t.ask)}."` });
  }
  if (t.clubPatience <= 0) {
    t.stage = 'failed'; block(w, `buy:${p.id}`, 21);
    t.log.push({ who: 'them', text: `${seller.name} have broken off talks for 21 days.` });
  }
  return { ok: true, msg: '' };
}

export function offerWage(w: World, t: Talks, wage: number, years: number): Result {
  const p = w.players[t.pid], club = w.clubs[w.userClubId];
  wage = roundWage(wage);
  years = clamp(Math.round(years), 1, maxYears(p));
  const room = wageRoom(w, club.id) + (t.kind === 'renew' ? p.wage : 0);
  if (wage > room) return { ok: false, msg: `That's more than your wage budget allows. You have ${money(Math.max(0, room))}/wk available.` };
  if (t.kind === 'buy' && t.fee > club.budget) return { ok: false, msg: `You no longer have the ${money(t.fee)} needed for the fee.` };
  t.years = years;
  t.log.push({ who: 'you', text: `You offer ${money(wage)}/wk for ${years} year${years > 1 ? 's' : ''}.` });
  const want = wageDemand(t, years), min = want * t.minF;
  if (wage >= min) { completeTalks(w, t, wage, years); return { ok: true, msg: '' }; }
  if (wage >= min * 0.85) {
    t.patience--;
    const counter = roundWage(Math.max(min, (want + wage) / 2));
    t.demand = counter / (1 + Math.abs(years - t.prefYears) * 0.05);
    if (t.patience > 0) t.log.push({ who: 'them', text: `Agent: "We're close. He'd sign for ${money(counter)}/wk over ${years} year${years > 1 ? 's' : ''}."` });
  } else {
    t.patience -= 2;
    if (t.patience > 0) t.log.push({ who: 'them', text: `Agent: "That's not a serious offer. He wants around ${money(want)}/wk."` });
  }
  if (t.patience <= 0) {
    t.stage = 'failed'; block(w, `con:${p.id}`, t.kind === 'renew' ? 45 : 30);
    t.log.push({ who: 'them', text: t.kind === 'renew' ? `${p.name} is unhappy and won't discuss a new deal for 45 days.` : `${p.name} has walked away from the deal.` });
  }
  return { ok: true, msg: '' };
}

function completeTalks(w: World, t: Talks, wage: number, years: number) {
  const p = w.players[t.pid], club = w.clubs[w.userClubId];
  t.stage = 'done';
  if (t.kind === 'renew') {
    p.wage = wage; p.contractEnd = w.season + years;
    addNews(w, 'transfer', `${p.name} signs a new contract with ${club.name} until Jun ${p.contractEnd + 1}.`);
    t.log.push({ who: 'info', text: `${p.name} has signed a new ${years}-year deal at ${money(wage)}/wk.` });
    return;
  }
  const from = p.clubId != null ? w.clubs[p.clubId] : null;
  transferPlayer(w, p, club.id, t.fee, wage, years);
  addNews(w, 'transfer', from ? `${club.name} sign ${p.name} (${p.pos}, ${p.ovr}) from ${from.name} for ${money(t.fee)}.` : `${club.name} sign free agent ${p.name} (${p.pos}, ${p.ovr}).`);
  t.log.push({ who: 'info', text: `${p.name} joins ${club.name}${t.fee ? ` for ${money(t.fee)}` : ' on a free'} — ${money(wage)}/wk until Jun ${p.contractEnd + 1}.` });
}

// ---------- Selling ----------
export function seekOffers(w: World, p: Player): Offer[] {
  if (p.clubId == null) return [];
  const r = new Rng(p.id * 7919 + w.season * 400 + Math.floor(w.day / 7));
  const quality = Math.max(p.ovr, p.age < 24 ? (p.ovr + p.pot) / 2 : p.ovr);
  const yl = yearsLeft(w, p);
  const val = p.value * (yl <= 0 ? 0.55 : yl === 1 ? 0.85 : 1);
  const elite = quality >= 84 && p.age <= 30;
  const power = (c: Club) => spendingPower(c, wouldStart(w, c, p));
  const cands = w.clubs.filter(c => !c.squadless && c.id !== p.clubId && w.leagues[c.leagueId].kind !== 'nonleague' && !isBlocked(w, `sell:${p.id}:${c.id}`) && power(c) >= val * 0.75
    && !tooGoodFor(c, quality) && (clubLevel(c.rep) >= quality - 10 || c.rep >= 78) && squadOf(w, c.id).length < 28);
  const n = Math.min(cands.length, p.age > 32 ? r.int(0, 1) : elite ? r.int(1, 3) : r.int(0, 3));
  const out: Offer[] = [];
  for (let i = 0; i < n; i++) {
    const c = cands.splice(Math.floor(r.next() * cands.length), 1)[0];
    out.push({ clubId: c.id, fee: Math.min(power(c), roundFee(val * r.range(elite ? 0.85 : 0.72, elite ? 1.1 : 1.05))) });
  }
  return out.sort((a, b) => b.fee - a.fee);
}

/** Ask a bidding club for more money. */
export function counterOffer(w: World, p: Player, o: Offer, ask: number): { res: 'accept' | 'counter' | 'withdraw'; fee: number } {
  const r = new Rng(p.id * 31 + o.clubId * 977 + w.season * 7 + Math.floor(w.day / 7));
  const max = Math.min(spendingPower(w.clubs[o.clubId], wouldStart(w, w.clubs[o.clubId], p)), roundFee(o.fee * r.range(1.04, 1.26)));
  ask = roundFee(ask);
  if (ask <= max) return { res: 'accept', fee: ask };
  if (!o.countered && ask <= max * 1.15 && max > o.fee) return { res: 'counter', fee: max };
  block(w, `sell:${p.id}:${o.clubId}`, 21);
  return { res: 'withdraw', fee: 0 };
}

// ---------- Unsolicited bids for the user's best players ----------
const MAX_BIDS = 3;
const quality = (p: Player) => Math.max(p.ovr, p.age < 24 ? (p.ovr + p.pot) / 2 : p.ovr);

/** Open bids for one of the user's players (they're also listed among his offers). */
export const bidsFor = (w: World, pid: number): Offer[] => (w.bids ?? []).filter(b => b.pid === pid);
export function removeBid(w: World, pid: number, clubId?: number) {
  if (w.bids) w.bids = w.bids.filter(b => !(b.pid === pid && (clubId == null || b.clubId === clubId)));
}

/**
 * While a window is open, clubs at least as big as the user's come in for his best players without being asked.
 * The better the player, the more often. A bid stays open for a week; turning it down (or asking for too much) puts
 * that club off for three weeks.
 */
function aiBids(w: World, r: Rng) {
  const user = w.clubs[w.userClubId];
  const today = absDay(w);
  w.bids = (w.bids ?? []).filter(b => b.until >= today && w.players[b.pid]?.clubId === user.id && windowOpen(w.day));
  if (!windowOpen(w.day) || w.day % 7 !== 2 || !user || user.squadless) return;
  const stars = squadOf(w, user.id).filter(p => quality(p) >= 80 && p.age <= 31 && !w.bids!.some(b => b.pid === p.id))
    .sort((a, b) => quality(b) - quality(a)).slice(0, 6);
  for (const p of stars) {
    if (w.bids.length >= MAX_BIDS) break;
    const q = quality(p);
    if (!r.chance(clamp(0.04 + (q - 80) * 0.02, 0.04, 0.25))) continue;
    const yl = yearsLeft(w, p);
    const val = p.value * (yl <= 0 ? 0.6 : yl === 1 ? 0.85 : 1);
    const power = (c: Club) => spendingPower(c, wouldStart(w, c, p));
    const cands = w.clubs.filter(c => !c.squadless && c.id !== user.id && w.leagues[c.leagueId].kind !== 'nonleague' && c.rep >= user.rep - 3
      && !isBlocked(w, `sell:${p.id}:${c.id}`) && !tooGoodFor(c, q) && wouldStart(w, c, p) && power(c) >= val * 0.9 && squadOf(w, c.id).length < 28);
    if (!cands.length) continue;
    const c = cands.sort((a, b) => b.rep - a.rep)[Math.floor(r.next() * Math.min(4, cands.length))];
    const fee = Math.min(power(c), roundFee(val * r.range(0.9, 1.15)));
    w.bids.push({ pid: p.id, clubId: c.id, fee, until: today + 7 });
    addNews(w, 'transfer', `📩 ${c.name} have bid ${money(fee)} for ${p.name}. The offer stays open for a week: see the Home screen or his profile.`);
    break; // at most one new bid a week
  }
}

export function acceptOffer(w: World, p: Player, o: Offer): Result {
  if (!windowOpen(w.day)) return { ok: false, msg: 'The transfer window is closed, so the deal cannot go through yet.' };
  if (squadOf(w, w.userClubId).length <= MIN_SQUAD) return { ok: false, msg: `You need at least ${MIN_SQUAD} players in your squad.` };
  const from = w.clubs[p.clubId!];
  transferPlayer(w, p, o.clubId, o.fee);
  removeBid(w, p.id);
  addNews(w, 'transfer', `${w.clubs[o.clubId].name} sign ${p.name} (${p.pos}, ${p.ovr}) from ${from.name} for ${money(o.fee)}.`);
  return { ok: true, msg: `${p.name} sold to ${w.clubs[o.clubId].name} for ${money(o.fee)}. The board adds ${money(Math.round(o.fee * REINVEST))} (${REINVEST * 100}%) to your transfer budget.` };
}

export function releasePlayer(w: World, p: Player): Result {
  const club = w.clubs[w.userClubId];
  if (squadOf(w, club.id).length <= MIN_SQUAD) return { ok: false, msg: `You need at least ${MIN_SQUAD} players in your squad.` };
  const cost = releaseCost(w, p);
  if (cost > club.budget) return { ok: false, msg: `Paying off ${p.name}'s contract costs ${money(cost)} — you only have ${money(club.budget)}.` };
  club.budget -= cost;
  transferPlayer(w, p, null, 0);
  addNews(w, 'transfer', `${club.name} release ${p.name} (${p.pos}, ${p.ovr}).`);
  return { ok: true, msg: `${p.name} has been released${cost ? ` (pay-off ${money(cost)})` : ''} and is now a free agent.` };
}

// ---------- Managers ----------
export const managerCompensation = (m: Manager) => (m.clubId == null ? 0 : m.wage * 20);
export const managerPayoff = (m: Manager) => m.wage * 26;

function setManager(w: World, club: Club, m: Manager | null) {
  const old = club.managerId != null ? w.managers[club.managerId] : null;
  if (old) { old.clubId = null; old.chem = undefined; old.room = undefined; old.games = undefined; }
  club.managerId = m ? m.id : null;
  if (m) {
    if (m.clubId != null) w.clubs[m.clubId].managerId = null;
    if (m.cur.w + m.cur.d + m.cur.l > 0) { m.history.push({ ...m.cur }); }
    m.clubId = club.id; m.cur = { season: w.season, clubId: club.id, w: 0, d: 0, l: 0 };
    joinClub(w, m, club);
  }
}

export function hireManager(w: World, m: Manager): Result {
  const club = w.clubs[w.userClubId];
  const old = club.managerId != null ? w.managers[club.managerId] : null;
  const fee = managerCompensation(m);
  if (wageBill(w, club.id) - (old?.wage ?? 0) + m.wage > club.wageBudget) return { ok: false, msg: `${m.name}'s wages (${money(m.wage)}/wk) don't fit your wage budget.` };
  if (m.clubId != null) {
    const other = w.clubs[m.clubId];
    if (club.rep < other.rep - 2) return { ok: false, msg: `${m.name} is happy at ${other.name} and turned you down.` };
    if (fee > club.budget) return { ok: false, msg: `You need ${money(fee)} to pay ${other.name} compensation.` };
    club.budget -= fee; other.budget += fee;
  }
  setManager(w, club, m);
  club.lineup = null;
  addNews(w, 'transfer', `${club.name} appoint ${m.name} as manager${old ? `, replacing ${old.name}` : ''}.`);
  return { ok: true, msg: `${m.name} is your new manager.` };
}

export function releaseManager(w: World): Result {
  const club = w.clubs[w.userClubId];
  const old = club.managerId != null ? w.managers[club.managerId] : null;
  if (!old) return { ok: false, msg: 'You have no manager.' };
  const cost = managerPayoff(old);
  if (cost > club.budget) return { ok: false, msg: `Sacking ${old.name} costs ${money(cost)} in compensation — you only have ${money(club.budget)}.` };
  club.budget -= cost;
  setManager(w, club, null);
  addNews(w, 'transfer', `${club.name} part ways with manager ${old.name}.`);
  return { ok: true, msg: `${old.name} has left the club (compensation ${money(cost)}). Hire a replacement — without a manager your team plays worse.` };
}

export function seekManagerOffers(w: World, m: Manager): Offer[] {
  const r = new Rng(m.id * 104729 + w.season * 400 + Math.floor(w.day / 7));
  const cands = w.clubs.filter(c => {
    if (c.id === m.clubId) return false;
    const cur = c.managerId != null ? w.managers[c.managerId] : null;
    return !c.squadless && (!cur || cur.rating < m.rating - 2) && c.budget > m.wage * 20;
  });
  const n = Math.min(cands.length, r.int(0, 2));
  const out: Offer[] = [];
  for (let i = 0; i < n; i++) {
    const c = cands.splice(Math.floor(r.next() * cands.length), 1)[0];
    out.push({ clubId: c.id, fee: Math.round(m.wage * r.range(14, 24) / 10_000) * 10_000 });
  }
  return out.sort((a, b) => b.fee - a.fee);
}

export function acceptManagerOffer(w: World, m: Manager, o: Offer): Result {
  const club = w.clubs[w.userClubId]; const to = w.clubs[o.clubId];
  club.managerId = null; m.clubId = null;
  setManager(w, to, m);
  club.budget += o.fee; to.budget -= o.fee;
  addNews(w, 'transfer', `${to.name} appoint ${m.name} from ${club.name} for ${money(o.fee)} compensation.`);
  return { ok: true, msg: `${m.name} has joined ${to.name}. You received ${money(o.fee)}.` };
}

// ---------- AI activity ----------
export function aiDaily(w: World, r: Rng) {
  for (const c of w.clubs) {
    if (c.managerId != null || c.id === w.userClubId || c.squadless) continue;
    // the board shortlists the best managers it can attract and prefers one whose style suits the club
    const free = Object.values(w.managers).filter(m => m.clubId == null && m.sackedBy !== c.id && m.rating <= 46 + c.rep * 0.5).sort((a, b) => b.rating - a.rating).slice(0, 4);
    const m = free.sort((a, b) => (b.rating + styleFit(b.style, c.culture) * 3) - (a.rating + styleFit(a.style, c.culture) * 3))[0]
      ?? makeManager(w, r, w.leagues[c.leagueId].nat, 36 + c.rep * 0.5 + r.gauss() * 3, null);
    setManager(w, c, m);
    if (w.leagues[c.leagueId].tier === 1 || c.leagueId === w.clubs[w.userClubId]?.leagueId) addNews(w, 'transfer', `${c.name} appoint ${m.name} as manager.`);
  }
  aiFreeAgents(w, r);
  aiBids(w, r);
  if (!windowOpen(w.day)) return;
  const all = Object.values(w.players);
  const buyers = w.clubs.filter(c => !c.squadless && c.id !== w.userClubId);
  for (let k = 0; k < 4; k++) {
    const buyer = r.pick(buyers);
    const squad = squadOf(w, buyer.id);
    if (squad.length >= 27) continue;
    const pos = r.pick(squad).pos;
    const level = clubLevel(buyer.rep);
    const cands = all.filter(p => p.pos === pos && p.clubId !== buyer.id && p.clubId !== w.userClubId && p.ovr >= level && !tooGoodFor(buyer, p.ovr) && p.age < 32
      && (p.clubId == null || (askingPrice(w, p) <= spendingPower(buyer, p.ovr >= level + 4 && wouldStart(w, buyer, p)) && w.clubs[p.clubId].rep < buyer.rep + 3 && canSell(w, p))));
    if (!cands.length) continue;
    const p = r.pick(cands);
    const from = p.clubId != null ? w.clubs[p.clubId] : null;
    const fee = from ? askingPrice(w, p) : 0;
    transferPlayer(w, p, buyer.id, fee);
    const notable = fee >= 15_000_000 || p.ovr >= 80 || w.watch.includes(p.id) || from?.id === w.userClubId || w.clubs[buyer.id].leagueId === w.clubs[w.userClubId]?.leagueId;
    if (notable) addNews(w, 'transfer', from ? `${buyer.name} sign ${p.name} (${p.pos}, ${p.ovr}) from ${from.name} for ${money(fee)}.` : `${buyer.name} sign free agent ${p.name} (${p.pos}, ${p.ovr}).`);
    const now = squadOf(w, buyer.id);
    if (now.length > 25) {
      const worst = now.filter(q => q.pos === pos).sort((a, b) => a.ovr - b.ovr)[0];
      if (worst && worst !== p) transferPlayer(w, worst, null, 0);
    }
  }
}

/**
 * Free agents find clubs all year round. The better the player, the faster a club that he would walk into (and that
 * can find the wages) snaps him up, so the world's best are never left unsigned. Players who ask for more than
 * anyone will pay wait, and lower their demands week by week (see freeAgentWeek).
 */
function aiFreeAgents(w: World, r: Rng) {
  const free = Object.values(w.players).filter(p => p.clubId == null && p.ovr >= 58 && p.age <= 34).sort((a, b) => b.ovr - a.ovr).slice(0, 50);
  const open = windowOpen(w.day);
  for (const p of free) {
    const chance = clamp(0.025 + (p.ovr - 65) * 0.006, 0.01, 0.25) * (open ? 1 : 0.5) * (p.age >= 32 ? 0.5 : 1);
    if (!r.chance(chance)) continue;
    const clubs = w.clubs.filter(c => !c.squadless && c.id !== w.userClubId && w.leagues[c.leagueId].kind !== 'nonleague'
      && p.ovr >= clubLevel(c.rep) - 3 && !tooGoodFor(c, p.ovr) && wouldStart(w, c, p) && squadOf(w, c.id).length < 28
      && p.wage <= Math.max(0, wageRoom(w, c.id)) + c.wageBudget * 0.15);
    if (!clubs.length) continue;
    // the most prestigious of the interested clubs usually wins him
    const c = r.weighted(clubs.sort((a, b) => b.rep - a.rep).slice(0, 4), x => Math.pow(x.rep, 2));
    transferPlayer(w, p, c.id, 0, p.wage);
    if (p.ovr >= 80 || w.watch.includes(p.id) || c.leagueId === w.clubs[w.userClubId]?.leagueId) addNews(w, 'transfer', `${c.name} sign free agent ${p.name} (${p.pos}, ${p.ovr}).`);
    const now = squadOf(w, c.id);
    if (now.length > 27) { const worst = now.filter(q => q.pos === p.pos && q !== p).sort((a, b) => a.ovr - b.ovr)[0]; if (worst) transferPlayer(w, worst, null, 0); }
  }
}
/** Weekly: unsigned free agents lower their wage demands (down to 40% of their market wage). */
export function freeAgentWeek(w: World) {
  for (const p of Object.values(w.players)) {
    if (p.clubId != null) continue;
    p.wage = roundWage(Math.max(calcWage(p.value) * 0.4, p.wage * 0.97));
  }
}

/** End-of-season contract expiries. AI clubs renew most players; the user's expiring players leave for free. */
export function processContracts(w: World, r: Rng) {
  for (const p of Object.values(w.players)) {
    if (p.clubId == null || p.contractEnd > w.season) continue;
    const club = w.clubs[p.clubId];
    if (club.id === w.userClubId) {
      addNews(w, 'transfer', `${p.name}'s contract has expired and he leaves ${club.name} on a free transfer.`);
      transferPlayer(w, p, null, 0);
      continue;
    }
    const squad = squadOf(w, club.id);
    const weak = squad.filter(q => q.pos === p.pos).sort((a, b) => a.ovr - b.ovr)[0] === p;
    if ((p.age >= 33 && r.chance(0.6)) || (squad.length > 25 && weak && r.chance(0.6))) { transferPlayer(w, p, null, 0); continue; }
    p.contractEnd = w.season + Math.min(preferredYears(p.age), maxYears(p));
    p.wage = roundWage(Math.max(p.wage, calcWage(p.value) * 0.9));
  }
}
