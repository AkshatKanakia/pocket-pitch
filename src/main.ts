import './style.css';
import leagueData from './data/leagues.json';
import {
  COUNTRIES, COUNTRY_NAME, FORMATIONS, Rng, SEASON_LENGTH, autoLineup, availableSquad, calcOvr, clubLevel, countryLeagues, dateOf, expectText,
  fitnessOf, fmtDate, getLineup, isAvailable, managerOf, money, ordinal, rng, seasonLabel, shortDate, squadOf, teamStrength, windowOpen,
} from './game/core';
import { ARCHETYPES, makeAttrs, makeName, migrateWorld, newWorld } from './game/generate';
import { deleteSave, detectBackend, exportWorld, listSlots, loadWorld, readSaveFile, saveWorld } from './game/save';
import { compById, decider } from './game/comps';
import { finalizeMatch, migrateSeason, nextUserFixture, simDay, simulateScore, startSeason, userFixtureToday } from './game/season';
import { simPens } from './game/sim';
import {
  REINVEST, acceptManagerOffer, acceptOffer, addNews, bidFee, bidsFor, block, removeBid, counterOffer, hireManager, maxYears, offerWage, releaseCost, releaseManager, releasePlayer,
  managerPayoff, seekManagerOffers, seekOffers, startTalks, wageBill, wageDemand, wageRoom, type Offer, type Result,
} from './game/transfers';
import type { Club, Difficulty, Fixture, GoalEvent, Pos, World } from './game/types';
import { launchMatch, type MatchPlayer, type MatchResult, type MatchStats, type MatchTeam } from './match/MatchScene';
import { S, W, compTag, me, prepNext, roundLabel } from './ui/ctx';
import { esc, icon, jersey, stars } from './ui/kit';
import { applyTextFont, clubScreen, homeScreen, lineupScreen, managerScreen, marketList, marketScreen, playerScreen, settingsScreen, trophiesHtml } from './ui/screens';
import { compsScreen, fixturesScreen, leagueScreen, watchScreen } from './ui/world';

const $app = document.getElementById('app')!;
const $modal = document.getElementById('modal-root')!;
const $match = document.getElementById('match-root')!;

function toast(msg: string, bad = false) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 4200);
}
const report = (r: Result) => toast(r.msg, !r.ok);
function modal(html: string, wide = false) { $modal.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`; }
function closeModal() { $modal.innerHTML = ''; }
function save() { if (S.w && S.w.userClubId >= 0) saveWorld(S.slot, S.w).catch(() => toast('Could not save the game.', true)); }
async function refreshSlots() { S.backend = await detectBackend(); S.metas = await listSlots(); if (S.nav.screen === 'title') render(); }
function go(screen: string, arg?: number, push = true) {
  if (push && (S.nav.screen !== screen || S.nav.arg !== arg)) S.stack.push(S.nav);
  if (S.stack.length > 30) S.stack.shift();
  S.nav = { screen, arg }; S.sel = null; render(); window.scrollTo(0, 0);
}

// ---------- screens ----------
const NAV: [string, string][] = [['home', 'Home'], ['squad', 'Squad'], ['lineup', 'Lineup'], ['fixtures', 'Fixtures'], ['market', 'Market'], ['league', 'Leagues'], ['cups', 'Cups'], ['club', 'Club'], ['watch', 'Watchlist'], ['settings', 'Settings']];
function render() {
  const sc = S.nav.screen;
  if (sc === 'title') return void ($app.innerHTML = titleScreen());
  if (sc === 'new') return void ($app.innerHTML = newScreen());
  const w = W();
  const body: Record<string, () => string> = {
    home: homeScreen, squad: () => clubScreen(w.userClubId), club: () => clubScreen(S.nav.arg ?? w.userClubId), lineup: lineupScreen,
    player: () => playerScreen(S.nav.arg!), manager: () => managerScreen(S.nav.arg!), market: marketScreen, fixtures: fixturesScreen,
    league: leagueScreen, cups: compsScreen, watch: watchScreen, settings: settingsScreen,
  };
  $app.innerHTML = topBar() + (body[sc] ?? homeScreen)();
  if (!$modal.innerHTML) {
    if (w.pendingReview != null) showReview();
    else if (w.jobless) jobModal();
  }
}

const TITLE_KITS = (() => {
  const all = (leagueData as unknown as { clubs: { colors: [string, string]; rep: number }[] }[]).flatMap(l => l.clubs);
  return all.filter(c => c.rep >= 85).slice(0, 10).map((c, i) => ({ id: 9000 + i * 3 + 1, colors: c.colors }));
})();
function titleScreen(): string {
  const metas = S.metas;
  return `<div class="title"><div class="logo">POCKET<br><span>PITCH</span></div>
    <div class="logo-sub">RUN A CLUB · PICK THE TEAM · PLAY THE MATCH</div><div class="ver">v2.1</div>
    <div class="kits">${TITLE_KITS.map(k => jersey(k, 44)).join('')}</div>
    <div class="slots">${metas.map((m, i) => `<div class="panel slot">
      <div class="grow"><h3 style="margin:0 0 4px">Save ${i + 1}</h3><span class="muted">${m ? `${esc(m.club)} · ${m.date}` : 'Empty slot'}</span></div>
      ${m ? `<button class="btn primary" data-a="load" data-id="${i}">Continue</button><button class="btn danger small" data-a="delsave" data-id="${i}">Delete</button>`
      : `<button class="btn gold" data-a="newgame" data-id="${i}">New career</button><button class="btn small" data-a="import" data-id="${i}">Import file</button>`}</div>`).join('')}</div>
    <p class="${S.backend === 'disk' ? 'green' : 'muted'}" style="margin-top:26px">${S.backend === 'disk'
      ? 'Progress is saved to the <code>saves/</code> folder in the game’s project directory, so it survives closing the browser.'
      : 'Progress is saved in this browser. Use <b>Export save</b> in Settings to keep a backup file.'}</p>
    <input type="file" id="importfile" accept=".json,application/json" class="hidden">
    <p class="muted small" style="margin-top:20px">All clubs, players and managers are fictional. Edit <code>src/data/leagues.json</code> to rename them.</p></div>`;
}

function newScreen(): string {
  const w = S.pendingWorld!;
  const divs = countryLeagues(w, S.newNat);
  const lg = divs.find(l => l.tier === S.newTier) ?? divs[0];
  const tierNote = ['', 'The top flight: big budgets, title races and Europe.', 'The second tier: fight for promotion to the big time.', 'Third tier: a long climb ahead.', 'Fourth tier: the very bottom of the pro pyramid — drop out and you lose your job.'][lg.tier] ?? '';
  return `<div class="row" style="margin:10px 0 18px"><button class="btn small" data-a="title">← Back</button><h2 style="margin:0">Choose your club</h2></div>
    <div class="tabs">${COUNTRIES.map(n => `<button class="btn ${n === S.newNat ? 'on' : ''}" data-a="newnat" data-t="${n}">${COUNTRY_NAME[n]}</button>`).join('')}</div>
    <div class="tabs sub">${divs.map(l => `<button class="btn ${l.id === lg.id ? 'on' : ''}" data-a="newtier" data-id="${l.tier}">${l.tier}. ${esc(l.name)}</button>`).join('')}</div>
    <p class="muted" style="margin:0 0 14px">${tierNote}</p>
    <div class="grid3">${lg.clubIds.slice().sort((a, b) => w.clubs[b].rep - w.clubs[a].rep).map(id => {
      const c = w.clubs[id]; const sq = squadOf(w, id).sort((a, b) => b.ovr - a.ovr);
      const avg = Math.round(sq.slice(0, 11).reduce((s, p) => s + p.ovr, 0) / 11);
      return `<div class="clubcard" data-a="pickclub" data-id="${id}">${jersey(c, 48)}<div class="grow"><b>${esc(c.name)}</b><br>${stars(c.rep)}<br><span class="muted small">Best XI ${avg} · Budget ${money(c.budget)}<br>Board: ${esc(expectText(w, c))}</span></div></div>`;
    }).join('')}</div>`;
}

function topBar(): string {
  const w = W(), c = me();
  let cur = S.nav.screen;
  if (cur === 'club' && (S.nav.arg == null || S.nav.arg === w.userClubId)) cur = S.clubTab === 'squad' ? 'squad' : 'club';
  const inNav = NAV.some(t => t[0] === S.nav.screen) && !(S.nav.screen === 'club' && S.nav.arg != null && S.nav.arg !== w.userClubId);
  return `<div class="top">${jersey(c, 46)}<div class="grow"><div class="name">${esc(c.name)}</div><span class="muted">${esc(w.leagues[c.leagueId].name)} · ${seasonLabel(w.season)}</span></div>
    <div class="stat"><small>Date</small>${fmtDate(w.season, w.day)}</div>
    <div class="stat"><small>Transfer budget</small><span class="gold">${money(c.budget)}</span></div>
    <div class="stat"><small>Wages / week</small>${money(wageBill(w, c.id))} <span class="muted">of ${money(c.wageBudget)}</span></div>
    <div class="stat"><small>Window</small><span class="${windowOpen(w.day) ? 'green' : 'red'}">${windowOpen(w.day) ? 'Open' : 'Closed'}</span></div></div>
    <div class="nav">${NAV.map(([k, t]) => `<button class="btn ${cur === k ? 'on' : ''}" data-a="go" data-s="${k}">${t}</button>`).join('')}
    ${S.stack.length && !inNav ? '<button class="btn right" data-a="back">← Back</button>' : ''}</div>`;
}

// ---------- modals ----------
const dots = (n: number, total: number) => `<span class="dots">${'●'.repeat(Math.max(0, n))}${'○'.repeat(Math.max(0, total - Math.max(0, n)))}</span>`;
const interestTag = (i: { tone: string; total: number; label: string }) => `<span class="int ${i.tone}" title="Interest ${i.total}/100">${i.label}</span>`;
function talksModal(keepWage?: number) {
  const t = S.talks; if (!t) return closeModal();
  const w = W(), p = w.players[t.pid], club = me();
  const seller = t.kind === 'buy' && p.clubId != null && p.clubId !== club.id ? w.clubs[p.clubId] : null;
  const title = t.kind === 'renew' ? `New contract for ${p.name}` : t.kind === 'free' ? `Signing ${p.name}` : `Transfer talks: ${p.name}`;
  const room = wageRoom(w, club.id) + (t.kind === 'renew' ? p.wage : 0);
  let body = '';
  if (t.stage === 'fee' && seller) {
    body = `<div class="row"><b class="grow">Step 1 · Agree a fee with ${esc(seller.name)}</b><span class="muted">Their patience ${dots(t.clubPatience, 4)}</span></div>
      <p class="muted" style="margin:6px 0">Your transfer budget: <b class="gold">${money(club.budget)}</b> · Player value ${money(p.value)}</p>
      <div class="row"><span>€</span><input id="tfee" type="number" min="0" step="100000" value="${Math.min(t.ask, club.budget)}" style="width:170px">
      <button class="btn primary" data-a="tfee">Submit bid</button><button class="btn" data-a="tclose">Walk away</button></div>`;
  } else if (t.stage === 'contract') {
    const want = wageDemand(t, t.years);
    body = `${t.kind === 'buy' ? `<p class="green" style="margin:0 0 6px">✔ Fee agreed with the club: ${money(t.fee)}</p>` : ''}
      <div class="row"><b class="grow">${t.kind === 'buy' ? 'Step 2 · ' : ''}Personal terms with ${esc(p.name)}</b><span class="muted">His patience ${dots(t.patience, t.kind === 'renew' ? 4 : 3)}</span></div>
      <p class="muted" style="margin:6px 0">Asking around <b class="gold">${money(want)}/wk</b> for ${t.years} year${t.years > 1 ? 's' : ''} (prefers ${t.prefYears}) · Your wage room: <b class="${room > 0 ? 'green' : 'red'}">${money(Math.max(0, room))}/wk</b>${t.kind === 'renew' ? ` (includes his current ${money(p.wage)})` : ''}</p>
      <div class="row"><span>€</span><input id="twage" type="number" min="0" step="500" value="${keepWage ?? Math.min(room, Math.round(want * 0.9 / 500) * 500)}" style="width:130px"><span>/wk for</span>
      <select id="tyears" data-c="tyears">${Array.from({ length: maxYears(p) }, (_, i) => i + 1).map(y => `<option value="${y}" ${y === t.years ? 'selected' : ''}>${y} year${y > 1 ? 's' : ''}${y === t.prefYears ? ' ★' : ''}</option>`).join('')}</select>
      <button class="btn primary" data-a="twage">Offer contract</button><button class="btn" data-a="tclose">Walk away</button></div>`;
  } else if (t.stage === 'done') {
    body = `<p class="big-banner green">Deal complete!</p><div class="row" style="justify-content:flex-end"><button class="btn primary" data-a="tclose">Great</button></div>`;
  } else {
    body = `<p class="big-banner red">Talks broke down</p><div class="row" style="justify-content:flex-end"><button class="btn" data-a="tclose">Close</button></div>`;
  }
  modal(`<div class="row" style="margin-bottom:10px"><h3 class="grow" style="margin:0">${esc(title)}</h3>${interestTag(t.interest)}</div>
    <div class="talklog">${t.log.map(l => `<div class="tl ${l.who}">${esc(l.text)}</div>`).join('')}</div>${body}`);
  const log = $modal.querySelector('.talklog'); if (log) log.scrollTop = log.scrollHeight;
}

function matchStatsHtml(s: MatchStats, hs: string, as: string): string {
  const pt = s.poss[0] + s.poss[1] || 1, pc = (i: number) => (s.passes[i] ? Math.round(s.comp[i] / s.passes[i] * 100) : 0);
  const rows: [string, string, string][] = [
    [`${Math.round(s.poss[0] / pt * 100)}%`, 'Possession', `${Math.round(s.poss[1] / pt * 100)}%`],
    [`${s.shots[0]} (${s.onTarget[0]})`, 'Shots (on target)', `${s.shots[1]} (${s.onTarget[1]})`],
    [`${pc(0)}%`, 'Pass accuracy', `${pc(1)}%`], [`${s.tackles[0]}`, 'Tackles won', `${s.tackles[1]}`], [`${s.inter[0]}`, 'Interceptions', `${s.inter[1]}`],
    [`${s.corners?.[0] ?? 0}`, 'Corners', `${s.corners?.[1] ?? 0}`], [`${s.fouls?.[0] ?? 0}`, 'Fouls', `${s.fouls?.[1] ?? 0}`],
  ];
  return `<table class="m-stats" style="margin:12px auto 0"><tr><th>${esc(hs)}</th><th></th><th>${esc(as)}</th></tr>${rows.map(r => `<tr><td>${r[0]}</td><th>${r[1]}</th><td>${r[2]}</td></tr>`).join('')}</table>`;
}
function resultModal(f: Fixture) {
  const w = W(), h = w.clubs[f.home], a = w.clubs[f.away];
  const nm = (e: GoalEvent) => e.name ?? (e.scorer == null ? 'Own goal' : w.players[e.scorer]?.name ?? '?');
  const am = (id: number | null) => (id == null ? '' : w.players[id]?.name ?? '');
  const ev = (home: boolean) => (f.events ?? []).filter(e => e.home === home).sort((x, y) => x.min - y.min).map(e => `<div>${icon('ball', 11)} ${esc(nm(e))} ${e.min > 90 && !f.aet ? `90+${e.min - 90}` : e.min}'${am(e.assist) ? ` <span class="muted small">(${esc(am(e.assist))})</span>` : ''}</div>`).join('') || '<span class="muted">—</span>';
  const mine = f.home === w.userClubId || f.away === w.userClubId;
  const uh = f.home === w.userClubId; const gf = uh ? f.hg : f.ag, ga = uh ? f.ag : f.hg;
  let won = gf > ga ? 1 : gf < ga ? -1 : 0;
  if (!won && f.pens) won = (uh ? f.pens[0] > f.pens[1] : f.pens[1] > f.pens[0]) ? 1 : -1;
  const comp = f.comp ? compById(w, f.comp) : null;
  const tie = comp?.ties.find(t => t.id === f.tie);
  let tieLine = '';
  if (tie && tie.fx.length === 2 && f.leg === 2) {
    const f1 = w.fixtures.find(x => x.id === tie.fx[0]);
    if (f1) { const hAgg = f.hg + (f1.home === f.home ? f1.hg : f1.ag), aAgg = f.ag + (f1.home === f.home ? f1.ag : f1.hg); tieLine = `Aggregate ${hAgg}–${aAgg}`; }
  }
  modal(`<div class="compline">${compTag(w, f)} ${esc(comp ? comp.name : w.leagues[f.leagueId]?.name ?? '').toUpperCase()} · ${esc(roundLabel(w, f)).toUpperCase()}</div>
    ${mine ? `<div class="big-banner ${won > 0 ? 'green' : won < 0 ? 'red' : ''}">${won > 0 ? 'VICTORY!' : won < 0 ? 'DEFEAT' : 'DRAW'}</div>` : ''}
    <div class="vs"><div class="team">${jersey(h, 56)}<br>${esc(h.name)}</div><div class="mid">${f.hg} – ${f.ag}${f.pens ? `<small>${f.pens[0]}–${f.pens[1]} on penalties</small>` : f.aet ? '<small>after extra time</small>' : ''}${tieLine ? `<small>${tieLine}</small>` : ''}</div><div class="team">${jersey(a, 56)}<br>${esc(a.name)}</div></div>
    <div class="grid2" style="grid-template-columns:1fr 1fr"><div class="center">${ev(true)}</div><div class="center">${ev(false)}</div></div>
    ${S.lastMatch?.fid === f.id ? matchStatsHtml(S.lastMatch.stats, h.short, a.short) + (S.lastMatch.note ? `<p class="muted small center">${esc(S.lastMatch.note)}</p>` : '') : ''}
    <div class="row" style="justify-content:center;margin-top:16px"><button class="btn primary" data-a="close">Continue</button></div>`);
}
function showReview() {
  const w = W(); const season = w.pendingReview!; const h = w.history.find(x => x.season === season);
  if (!h) { w.pendingReview = null; return; }
  const uc = w.clubs[h.userClubId];
  const lid = h.userLeague ?? uc.leagueId;
  const mine = h.leagues.find(l => l.leagueId === lid) ?? h.leagues[0];
  const won = mine.champion === h.userClubId;
  const note = uc.past?.find(p => p.season === season)?.note;
  const trophies = uc.trophies.filter(t => t.season === season);
  const champs = h.leagues.slice().sort((a, b) => (w.leagues[a.leagueId].nat.localeCompare(w.leagues[b.leagueId].nat)) || w.leagues[a.leagueId].tier - w.leagues[b.leagueId].tier);
  modal(`<h2 class="center">${seasonLabel(season)} season review</h2>
    ${won ? '<div class="big-banner">CHAMPIONS!</div>' : ''}
    <p class="center" style="font-size:19px">${jersey(uc, 30)} ${esc(uc.name)} finished <b>${ordinal(h.userPos)}</b> in the ${esc(w.leagues[lid].name)}.${note ? ` <b class="${/Relegated/.test(note) ? 'red' : 'green'}">${esc(note)}</b>` : ''}</p>
    ${trophies.length ? `<div class="center">${trophiesHtml(trophies)}</div>` : ''}
    ${h.userCups?.length ? `<h3 style="margin-top:14px">Your competitions</h3>${h.userCups.map(c => `<div class="row" style="padding:3px 0"><span class="tag ${c.kind}">${esc(c.short)}</span><b>${esc(c.name)}</b><span class="muted">${esc(c.text)}</span></div>`).join('')}` : ''}
    ${h.board ? `<h3 style="margin-top:14px">Board review</h3>
      <p style="margin:4px 0">Target: <b>${ordinal(h.board.expect)}</b> · Finished: <b>${ordinal(h.board.pos)}</b> — ${esc(h.board.verdict)}</p>
      <div class="kv"><div><small>Transfer budget</small><b class="gold">${money(h.board.budget)}</b></div><div><small>Last season</small><b>${money(h.board.oldBudget)} left</b></div>
      <div><small>Wage budget</small><b>${money(h.board.wageBudget)}/wk</b></div><div><small>Change</small><b class="${h.board.wageBudget >= h.board.oldWageBudget ? 'green' : 'red'}">${h.board.wageBudget >= h.board.oldWageBudget ? '+' : ''}${money(h.board.wageBudget - h.board.oldWageBudget)}/wk</b></div></div>
      ${h.board.carry != null && h.board.oldBudget > 0 ? `<p class="muted small" style="margin:8px 0 0">Of the ${money(h.board.oldBudget)} you had left, <b class="gold">${money(h.board.carry)}</b> stays in your transfer budget${h.board.fromSavings ? ` and <b class="green">${money(h.board.fromSavings)}/wk</b> is added to your wage budget` : ''}. The board keeps ${money(h.board.kept ?? 0)} for running costs, the stadium, fees and profit.</p>` : ''}` : ''}
    <h3 style="margin-top:14px">${esc(w.leagues[mine.leagueId].name)} awards</h3>${mine.awards.map(a => `<div style="padding:3px 0">${icon('medal', 12)} ${esc(a.title)}: <b>${esc(a.name)}</b> <span class="muted">${esc(a.club)} · ${esc(a.detail)}</span></div>`).join('')}
    <div class="grid2" style="grid-template-columns:1fr 1fr;margin-top:6px"><div><h3 style="margin-top:10px">Champions</h3>${champs.map(l => `<div class="row small" style="padding:2px 0;flex-wrap:nowrap">${jersey(w.clubs[l.champion], 16)} <b>${esc(w.clubs[l.champion].name)}</b> <span class="muted">${esc(w.leagues[l.leagueId].name)}</span></div>`).join('')}</div>
    <div><h3 style="margin-top:10px">Cup winners</h3>${(h.cups ?? []).map(c => `<div class="row small" style="padding:2px 0;flex-wrap:nowrap">${jersey(w.clubs[c.winner], 16)} <b>${esc(w.clubs[c.winner].name)}</b> <span class="muted">${esc(c.name)}</span></div>`).join('') || '<span class="muted">—</span>'}</div></div>
    <p class="muted small">Players have aged a year, veterans have declined or retired, expired contracts have ended and academy graduates have joined the squads.</p>
    <div class="row" style="justify-content:center"><button class="btn primary big" data-a="closereview">Start ${seasonLabel(season + 1)}</button></div>`, true);
}
/** When the user's club drops out of the pro pyramid the board lets him go: offers from clubs at a similar level. */
function jobOffers(w: World): number[] {
  const old = w.clubs[w.userClubId];
  const r = new Rng(w.seed + w.season * 31);
  const cands = w.clubs.filter(c => !c.squadless && w.leagues[c.leagueId].kind === 'pro' && c.id !== old.id && c.rep <= old.rep + 10)
    .sort((a, b) => Math.abs(a.rep - old.rep) - Math.abs(b.rep - old.rep)).slice(0, 20).map(c => c.id);
  for (let i = cands.length - 1; i > 0; i--) { const j = r.int(0, i); [cands[i], cands[j]] = [cands[j], cands[i]]; }
  return cands.slice(0, 6).sort((a, b) => w.clubs[b].rep - w.clubs[a].rep);
}
function jobModal() {
  const w = W(), old = w.clubs[w.userClubId];
  modal(`<h2 class="center">Out of a job</h2>
    <p>${esc(old.name)} have dropped out of the professional leagues and can no longer keep you on. Your work has not gone unnoticed, though — these clubs would like you to take over:</p>
    <div class="grid3" style="grid-template-columns:1fr 1fr">${jobOffers(w).map(id => { const c = w.clubs[id]; return `<div class="clubcard" data-a="takejob" data-id="${id}">${jersey(c, 40)}<div class="grow"><b>${esc(c.name)}</b><br>${stars(c.rep)}<br><span class="muted small">${esc(w.leagues[c.leagueId].name)} · Budget ${money(c.budget)}</span></div></div>`; }).join('')}</div>`, true);
}
const offerKey = (kind: 'p' | 'm', id: number) => `${kind}:${id}:${W().season}:${Math.floor(W().day / 7)}`;
function offersFor(kind: 'p' | 'm', id: number): Offer[] {
  const w = W(), key = offerKey(kind, id);
  if (kind === 'm') return (S.offers[key] ??= seekManagerOffers(w, w.managers[id]));
  // clubs that have already bid come first; the rest are the clubs he finds this week
  const bids = bidsFor(w, id);
  const found = (S.offers[key] ??= seekOffers(w, w.players[id])).filter(o => !bids.some(b => b.clubId === o.clubId));
  return [...bids, ...found];
}
/** Takes an offer off the list, whether it came as a bid or from looking for offers. */
function dropOffer(id: number, o: Offer) {
  removeBid(W(), id, o.clubId);
  const cached = S.offers[offerKey('p', id)]; const i = cached?.indexOf(o) ?? -1;
  if (cached && i >= 0) cached.splice(i, 1);
}
function offersModal(kind: 'p' | 'm', id: number) {
  const w = W(), offers = offersFor(kind, id);
  const title = kind === 'p' ? `Offers for ${w.players[id].name} (value ${money(w.players[id].value)})` : `Offers for ${w.managers[id].name}`;
  modal(`<h3>${esc(title)}</h3>${offers.length ? offers.map((o, i) => `<div class="row" style="padding:6px 0">${jersey(w.clubs[o.clubId], 26)} <b class="grow">${esc(w.clubs[o.clubId].name)}</b><span class="gold">${money(o.fee)}</span>
      ${kind === 'p' && !o.countered ? `<input id="ctr${i}" type="number" step="100000" value="${Math.round(o.fee * 1.15 / 100_000) * 100_000}" style="width:130px"><button class="btn small" data-a="counter" data-id="${id}" data-i="${i}">Ask for more</button>` : ''}
      <button class="btn small primary" data-a="accept" data-k="${kind}" data-id="${id}" data-i="${i}">Accept</button>${'until' in o ? `<button class="btn small danger" data-a="rejectbid" data-id="${id}" data-i="${i}">Reject</button>` : ''}</div>
      ${'until' in o ? `<div class="muted small" style="margin:-4px 0 4px 34px">Bid made without being asked · open until ${shortDate(w.season, (o as { until: number }).until - w.season * 400)}</div>` : ''}`).join('')
    : '<p class="muted">No clubs are interested right now. Try again next week, or release them.</p>'}
    ${offers.length && kind === 'p' ? `<p class="muted small">Ask for more and the club may raise its bid once — push too hard and they walk away. The board lets you reinvest ${REINVEST * 100}% of any fee.</p>` : ''}
    ${offers.length && kind === 'p' && !windowOpen(w.day) ? '<p class="red">The transfer window is closed — offers can only be accepted while it is open.</p>' : ''}
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-a="close">Close</button></div>`);
}
function confirmModal(text: string, action: string, id?: number) {
  modal(`<p style="font-size:18px">${text}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-a="close">Cancel</button><button class="btn danger" data-a="${action}" data-id="${id ?? ''}">Confirm</button></div>`);
}

// ---------- game flow ----------
async function simUntil(stop: (w: World) => boolean) {
  const w = W(); const startSeason = w.season;
  modal('<h3 class="center">Simulating…</h3><p class="muted center" id="simday"></p>');
  let n = 0;
  while (!stop(w) && w.season === startSeason) {
    simDay(w);
    if (++n % 3 === 0) { const el = document.getElementById('simday'); if (el) el.textContent = fmtDate(w.season, w.day); await new Promise(r => setTimeout(r)); }
  }
  closeModal(); save(); render();
}

const toMatchPlayer = (p: { id: number; name: string; num: number; attrs: MatchPlayer['attrs']; skin: number; hair: number; ovr: number }, pos: Pos, fitness: number): MatchPlayer =>
  ({ id: p.id, name: p.name, num: p.num, pos, attrs: p.attrs, skin: p.skin, hair: p.hair, ovr: p.ovr, fitness });
/** Non-league cup opponents have no stored squad: make one up for the day (negative ids, never saved). */
function tempTeam(w: World, c: Club): { players: MatchPlayer[]; bench: MatchPlayer[] } {
  const r = new Rng(c.id * 7919 + w.season);
  const nat = w.leagues[c.leagueId].nat, level = clubLevel(c.rep) - 2;
  const make = (pos: Pos, i: number): MatchPlayer => {
    const role = r.pick(ARCHETYPES[pos]).name;
    const attrs = makeAttrs(r, pos, level + r.gauss() * 3, role);
    return { id: -(i + 1), name: makeName(r, nat), num: i + 1, pos, attrs, skin: r.int(0, 3), hair: r.int(0, 4), ovr: calcOvr(pos, attrs), fitness: 100 };
  };
  const slots = FORMATIONS['4-4-2'];
  return { players: slots.map((s, i) => make(s.pos, i)), bench: (['GK', 'CB', 'CM', 'LW', 'ST'] as Pos[]).map((p, i) => make(p, 11 + i)) };
}
function matchTeam(c: Club, human: boolean): MatchTeam {
  const w = W(), m = managerOf(w, c);
  if (c.squadless) { const t = tempTeam(w, c); return { name: c.name, short: c.short, colors: c.colors, pattern: c.id % 8, formation: '4-4-2', style: 'balanced', human, ...t }; }
  const lu = getLineup(w, c), slots = FORMATIONS[lu.formation];
  return {
    name: c.name, short: c.short, colors: c.colors, pattern: c.id % 8, formation: lu.formation, style: m?.style ?? 'balanced', human,
    players: lu.starters.filter(id => w.players[id]).map((id, i) => toMatchPlayer(w.players[id], slots[i].pos, fitnessOf(w.players[id]))),
    bench: lu.bench.map(id => w.players[id]).filter(p => p && isAvailable(w, p)).map(p => toMatchPlayer(p, p.pos, fitnessOf(p))),
  };
}
function playMatch() {
  const w = W(), f = userFixtureToday(w); if (!f) return;
  const watchOnly = location.search.includes('watch');
  prepNext(w);
  const home = matchTeam(w.clubs[f.home], !watchOnly && f.home === w.userClubId), away = matchTeam(w.clubs[f.away], !watchOnly && f.away === w.userClubId);
  const names = new Map<number, string>([...home.players, ...home.bench, ...away.players, ...away.bench].filter(p => p.id < 0).map(p => [p.id, p.name]));
  const dec = decider(w, f);
  $app.classList.add('hidden');
  launchMatch({
    home, away, halfSeconds: w.settings.halfMinutes * 60, difficulty: w.settings.difficulty,
    assist: w.settings.assist, sound: w.settings.sound,
    knockout: dec ? { agg: dec.agg, label: compById(w, f.comp!)?.name ?? '' } : undefined,
    onEnd: (r: MatchResult) => {
      $match.classList.add('hidden'); $app.classList.remove('hidden');
      let { hg, ag } = r; const events = r.events.slice();
      let aet = !!r.aet, pens = r.pens;
      const notes: string[] = [];
      if (!r.finished && r.minute < 90) { const rest = simulateScore(w, f, rng, r.minute); hg += rest.hg; ag += rest.ag; events.push(...rest.events); notes.push('The rest of the match was simulated.'); }
      // a knockout tie still level after 90 minutes needs extra time and penalties (the scene plays them live unless you simmed)
      if (dec && !pens && dec.agg[0] + hg === dec.agg[1] + ag && !(r.finished && !aet)) {
        const from = aet ? Math.max(90, r.minute) : 90;
        if (from < 120) { const et = simulateScore(w, f, rng, from, 120); hg += et.hg; ag += et.ag; events.push(...et.events); }
        aet = true;
        if (dec.agg[0] + hg === dec.agg[1] + ag) pens = simPens(w, f, rng);
        notes.push('Extra time and penalties were simulated.');
      }
      // stand-in players of non-league sides only leave their names behind
      const fixed = events.map(e => (e.scorer != null && e.scorer < 0 ? { ...e, scorer: null, name: names.get(e.scorer) ?? 'Unknown', assist: null } : e.assist != null && e.assist < 0 ? { ...e, assist: null } : e));
      const perf = Object.fromEntries(Object.entries(r.perf).filter(([id]) => +id >= 0));
      finalizeMatch(w, f, hg, ag, fixed, rng, { perf, cards: r.cards.filter(c => c.id >= 0), played: true, subs: r.subs.filter(s => s.on >= 0 && s.off >= 0), aet, pens });
      S.lastMatch = r.finished ? { fid: f.id, stats: r.stats, note: notes.join(' ') } : null;
      addNews(w, 'result', `${w.clubs[f.home].name} ${hg}–${ag} ${w.clubs[f.away].name}${aet ? ' (a.e.t.)' : ''}${pens ? `, ${pens[0]}–${pens[1]} on penalties` : ''}`);
      simDay(w); save(); go('home', undefined, false); resultModal(f);
    },
  });
}

// ---------- actions ----------
type D = DOMStringMap;
const EURO = ['UCL', 'UEL', 'UECL', 'USC'];
const A: Record<string, (d: D) => void | Promise<void>> = {
  go: d => { S.stack = []; if (d.s === 'squad') S.clubTab = 'squad'; if (d.s === 'club') { S.clubTab = 'history'; return go('club', W().userClubId, false); } go(d.s!); },
  back: () => { const p = S.stack.pop(); if (p) go(p.screen, p.arg, false); },
  title: () => { S.w = null; S.stack = []; go('title', undefined, false); void refreshSlots(); },
  close: closeModal,
  newgame: d => { S.slot = +d.id!; S.pendingWorld = newWorld((Date.now() % 2147483647) | 0); S.newNat = 'ENG'; S.newTier = 1; go('new', undefined, false); },
  newnat: d => { S.newNat = d.t!; S.newTier = 1; render(); },
  newtier: d => { S.newTier = +d.id!; render(); },
  pickclub: d => {
    const w = S.pendingWorld!; w.userClubId = +d.id!; S.w = w; S.pendingWorld = null;
    startSeason(w); S.league = w.clubs[w.userClubId].leagueId; S.round = 0; S.comp = ''; S.compNat = '';
    const first = nextUserFixture(w);
    addNews(w, 'info', `Welcome to ${w.clubs[w.userClubId].name}! The transfer window is open until 31 Aug${first ? ` and your first match is on ${dateOf(w.season, first.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}. The board expects you to ${expectText(w, w.clubs[w.userClubId])}.`);
    save(); S.stack = []; go('home', undefined, false);
  },
  load: async d => {
    try {
      const w = await loadWorld(+d.id!); if (!w) return toast('That save could not be found.', true);
      S.w = migrateWorld(w); migrateSeason(S.w); S.slot = +d.id!; S.league = S.w.clubs[S.w.userClubId].leagueId; S.round = 0; S.comp = ''; S.compNat = ''; S.stack = [];
      go('home', undefined, false);
    } catch (e) { console.error(e); toast('Could not load the save.', true); }
  },
  delsave: d => confirmModal(`Delete save ${+d.id! + 1}? This cannot be undone.`, 'delsave2', +d.id!),
  delsave2: async d => { await deleteSave(+d.id!); closeModal(); await refreshSlots(); },
  import: d => { S.importSlot = +d.id!; (document.getElementById('importfile') as HTMLInputElement | null)?.click(); },
  export: () => { exportWorld(W()); toast('Save file downloaded.'); },
  club: d => { closeModal(); S.clubTab = 'squad'; go(+d.id! === W().userClubId ? 'squad' : 'club', +d.id!); },
  ctab: d => { S.clubTab = d.t!; render(); },
  player: d => { closeModal(); go('player', +d.id!); },
  manager: d => go('manager', +d.id!),
  league: d => { S.league = +d.id!; S.round = 0; render(); },
  lnat: d => { const w = W(); S.nat = d.t!; const mine = w.leagues[me().leagueId]; S.league = mine.nat === d.t ? mine.id : countryLeagues(w, d.t!)[0].id; S.round = 0; render(); },
  ltab: d => { S.leagueTab = d.t!; render(); },
  round: d => { S.round = Math.max(1, Math.min((W().leagues[S.league].clubIds.length - 1) * 2, S.round + +d.d!)); render(); },
  comp: d => { closeModal(); const c = compById(W(), d.t!); S.comp = d.t!; S.compNat = c ? (c.nat && !EURO.includes(c.id) ? c.nat : 'EUR') : ''; if (S.nav.screen !== 'cups') { S.stack = []; go('cups'); } else render(); },
  cgroup: d => { S.compNat = d.t!; const w = W(); const first = w.comps.find(c => c.rounds.length && (d.t === 'EUR' ? EURO.includes(c.id) : c.nat === d.t && !EURO.includes(c.id))); S.comp = first?.id ?? ''; render(); },
  mktab: d => { S.marketTab = d.t!; if (S.nav.screen !== 'market') { S.stack = []; go('market'); } else render(); },
  result: d => { const f = W().fixtures.find(x => x.id === +d.id!); if (f) resultModal(f); },
  watch: d => {
    const w = W(), id = +d.id!, i = w.watch.indexOf(id);
    if (i >= 0) w.watch.splice(i, 1); else w.watch.push(id);
    save(); render(); toast(i >= 0 ? 'Removed from your watchlist.' : `${w.players[id]?.name ?? 'Player'} added to your watchlist.`);
  },
  // calendar
  advance: () => simUntil(w => !!userFixtureToday(w) || !nextUserFixture(w)),
  endseason: () => simUntil(() => false),
  simmatch: () => { const w = W(), f = userFixtureToday(w); if (!f) return; S.lastMatch = null; simDay(w); save(); render(); resultModal(f); },
  play: playMatch,
  simto: () => {
    const w = W(); const iso = (day: number) => { const dt = dateOf(w.season, day); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
    modal(`<h3>Sim to date</h3><p class="muted">Every match up to that date is simulated, including your own (the coach picks the team unless you turned that off).</p>
      <div class="row"><input type="date" id="simdate" min="${iso(w.day + 1)}" max="${iso(SEASON_LENGTH - 1)}" value="${iso(Math.min(SEASON_LENGTH - 1, w.day + 28))}"><button class="btn primary" data-a="simto2">Simulate</button><button class="btn" data-a="close">Cancel</button></div>`);
  },
  simto2: () => {
    const w = W(); const v = (document.getElementById('simdate') as HTMLInputElement).value; if (!v) return;
    const [y, m, dd] = v.split('-').map(Number);
    const target = Math.round((new Date(y, m - 1, dd).getTime() - dateOf(w.season, 0).getTime()) / 86400000);
    if (target <= w.day) return toast('Pick a later date.', true);
    return simUntil(x => x.day >= target);
  },
  closereview: () => { W().pendingReview = null; closeModal(); save(); render(); },
  takejob: d => {
    const w = W(), c = w.clubs[+d.id!];
    w.userClubId = c.id; w.jobless = false; c.autoPick = true; c.userEdited = false;
    S.league = c.leagueId; S.comp = ''; S.compNat = '';
    addNews(w, 'info', `You take charge of ${c.name} in the ${w.leagues[c.leagueId].name}. The board expects you to ${expectText(w, c)}.`);
    closeModal(); save(); S.stack = []; go('home', undefined, false);
  },
  // lineup
  autolineup: () => { const c = me(); c.userEdited = false; if (!c.autoPick) c.autoPick = true; prepNext(W()); S.sel = null; save(); render(); toast('The coach has picked the team for the next match.'); },
  pickslot: d => {
    const tok = d.t!;
    if (!S.sel) { S.sel = tok; return render(); }
    if (S.sel === tok) { S.sel = null; return render(); }
    const lu = getLineup(W(), me());
    const read = (t: string) => { const [k, v] = t.split(':'); return k === 's' ? lu.starters[+v] : k === 'b' ? lu.bench[+v] : +v; };
    const write = (t: string, id: number) => { const [k, v] = t.split(':'); if (k === 's') lu.starters[+v] = id; else if (k === 'b') lu.bench[+v] = id; };
    const a = read(S.sel), b = read(tok);
    write(S.sel, b); write(tok, a);
    me().userEdited = true;
    S.sel = null; save(); render();
  },
  // transfers
  negotiate: d => {
    const r = startTalks(W(), W().players[+d.id!]);
    if (r.error) return toast(r.error, true);
    S.talks = r.talks!; talksModal();
  },
  tfee: () => {
    const t = S.talks; if (!t) return;
    const r = bidFee(W(), t, +(document.getElementById('tfee') as HTMLInputElement).value || 0);
    if (!r.ok) toast(r.msg, true);
    if (t.stage === 'failed') save();
    talksModal();
  },
  twage: () => {
    const t = S.talks; if (!t) return;
    const wage = +(document.getElementById('twage') as HTMLInputElement).value || 0;
    const years = +(document.getElementById('tyears') as HTMLSelectElement).value || t.years;
    const r = offerWage(W(), t, wage, years);
    if (!r.ok) toast(r.msg, true);
    if (t.stage === 'done' || t.stage === 'failed') save();
    talksModal(t.stage === 'contract' ? undefined : wage);
  },
  tclose: () => { S.talks = null; closeModal(); render(); },
  seek: d => offersModal('p', +d.id!),
  mseek: d => offersModal('m', +d.id!),
  counter: d => {
    const w = W(), p = w.players[+d.id!], list = offersFor('p', p.id), i = +d.i!, o = list[i];
    if (!o) return;
    const ask = +(document.getElementById('ctr' + i) as HTMLInputElement).value || 0;
    const res = counterOffer(w, p, o, ask), name = w.clubs[o.clubId].name;
    if (res.res === 'accept') { o.fee = res.fee; o.countered = true; toast(`${name} agree to ${money(res.fee)}. Click Accept to complete the sale.`); }
    else if (res.res === 'counter') { o.fee = res.fee; o.countered = true; toast(`${name} raise their bid to ${money(res.fee)} — their final offer.`); }
    else { dropOffer(p.id, o); save(); toast(`${name} think you're asking too much and have withdrawn their offer.`, true); }
    offersModal('p', p.id);
  },
  accept: d => {
    const w = W(); let r: Result;
    const kind = d.k === 'p' ? 'p' : 'm', o = offersFor(kind, +d.id!)[+d.i!];
    if (!o) return;
    if (kind === 'p') r = acceptOffer(w, w.players[+d.id!], o);
    else r = acceptManagerOffer(w, w.managers[+d.id!], o);
    closeModal(); if (r.ok) { save(); S.stack = []; S.clubTab = 'squad'; go('squad', undefined, false); } report(r);
  },
  rejectbid: d => {
    const w = W(), o = offersFor('p', +d.id!)[+d.i!];
    if (!o) return;
    block(w, `sell:${d.id}:${o.clubId}`, 21);
    dropOffer(+d.id!, o); save();
    toast(`You turn down ${w.clubs[o.clubId].name}'s bid.`);
    offersModal('p', +d.id!); render();
  },
  release: d => {
    const p = W().players[+d.id!], cost = releaseCost(W(), p);
    confirmModal(`Release <b>${esc(p.name)}</b>? You must pay off half of his remaining contract — <b>${money(cost)}</b> — from your transfer budget (${money(me().budget)} available).`, 'release2', p.id);
  },
  release2: d => { const r = releasePlayer(W(), W().players[+d.id!]); closeModal(); if (r.ok) { save(); S.stack = []; go('squad', undefined, false); } report(r); },
  mrelease: () => {
    const m = managerOf(W(), me());
    confirmModal(`Sack <b>${esc(m?.name ?? '')}</b>? His compensation of <b>${money(m ? managerPayoff(m) : 0)}</b> comes out of your transfer budget, and without a manager your team plays worse until you hire one.`, 'mrelease2');
  },
  mrelease2: () => { const r = releaseManager(W()); closeModal(); if (r.ok) { save(); S.stack = []; go('squad', undefined, false); } report(r); },
  hire: d => { const r = hireManager(W(), W().managers[+d.id!]); if (r.ok) save(); render(); report(r); },
  savenow: () => { save(); toast('Game saved.'); },
  quit: async () => { if (S.w) await saveWorld(S.slot, S.w).catch(() => undefined); A.title({}); },
};

document.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest('[data-a]') as HTMLElement | null;
  if (!el) return;
  if (el.tagName === 'A') e.preventDefault();
  e.stopPropagation();
  const fn = A[el.dataset.a!];
  if (fn) void fn(el.dataset);
});
function onInput(e: Event) {
  const el = e.target as HTMLInputElement | HTMLSelectElement; const c = el.dataset?.c; if (!c || !S.w) return;
  const w = W();
  if (c === 'tyears' && S.talks) { S.talks.years = +el.value; const wage = +(document.getElementById('twage') as HTMLInputElement)?.value || undefined; return talksModal(wage); }
  if (c === 'formation') { const cl = me(); cl.lineup = autoLineup(availableSquad(w, cl.id), el.value); cl.userEdited = true; S.sel = null; save(); return render(); }
  if (c === 'autopick') { const cl = me(); cl.autoPick = (el as HTMLInputElement).checked; cl.userEdited = false; prepNext(w); save(); return render(); }
  if (c === 'half') { w.settings.halfMinutes = +el.value; return save(); }
  if (c === 'diff') { w.settings.difficulty = el.value as Difficulty; return save(); }
  if (c === 'assist') { w.settings.assist = (el as HTMLInputElement).checked; return save(); }
  if (c === 'sound') { w.settings.sound = (el as HTMLInputElement).checked; return save(); }
  if (c === 'textfont') { applyTextFont(el.value === 'clear' ? 'clear' : 'pixel'); return render(); }
  if (c === 'q') S.f.q = el.value;
  if (c === 'pos') S.f.pos = el.value;
  if (c === 'sort') S.f.sort = el.value;
  if (c === 'mleague') S.f.league = el.value;
  if (c === 'free') S.f.free = (el as HTMLInputElement).checked;
  if (c === 'afford') S.f.afford = (el as HTMLInputElement).checked;
  const list = document.getElementById('mk-list'); if (list) list.innerHTML = marketList();
}
document.addEventListener('input', onInput);

// expose a few things for debugging in the console
Object.assign(window as unknown as Record<string, unknown>, { __pp: S, __ppRng: Rng, __ppStrength: teamStrength, __ppMatchTeam: matchTeam });
document.addEventListener('change', async e => {
  const el = e.target as HTMLInputElement;
  if (el.id !== 'importfile' || !el.files?.length) return;
  try {
    const w = migrateWorld(await readSaveFile(el.files[0])); migrateSeason(w);
    await saveWorld(S.importSlot, w);
    toast(`Imported ${w.clubs[w.userClubId].name} into save ${S.importSlot + 1}.`);
    await refreshSlots();
  } catch (err) { toast(err instanceof Error ? err.message : 'Could not import that file.', true); }
  el.value = '';
});
render();
applyTextFont();
void refreshSlots();
