import './style.css';
import { FORMATIONS, FORMATION_NAMES, POS_GROUP, POS_ORDER, Rng, SEASON_LENGTH, absDay, autoLineup, availableSquad, fitnessOf, formOf, isAvailable, moraleLabel, moraleOf, contractText, dateOf, expectText, fmtDate, getLineup, managerOf, money, ordinal, posFit, rng, seasonLabel, squadOf, teamStrength, windowOpen } from './game/core';
import { migrateWorld, newWorld } from './game/generate';
import { deleteSave, detectBackend, exportWorld, listSlots, loadWorld, readSaveFile, saveWorld, type Backend, type SlotMeta } from './game/save';
import { prepareLineup } from './game/coach';
import { avgRating, durationText, finalizeMatch, growthRate, leaders, makeFixtures, nextUserFixture, simDay, simulateScore, standings, userFixtureToday } from './game/season';
import {
  REINVEST, acceptManagerOffer, acceptOffer, addNews, bidFee, counterOffer, hireManager, interestCtx, managerCompensation, managerPayoff, maxYears, offerWage,
  playerInterest, releaseCost, releaseManager, releasePlayer, seekManagerOffers, seekOffers, startTalks, wageBill, wageDemand, wageRoom, yearsLeft,
  type Interest, type InterestCtx, type Offer, type Result, type Talks,
} from './game/transfers';
import type { Club, Difficulty, Fixture, Player, Pos, World } from './game/types';
import { launchMatch, type MatchResult, type MatchStats, type MatchTeam } from './match/MatchScene';

const $app = document.getElementById('app')!;
const $modal = document.getElementById('modal-root')!;
const $match = document.getElementById('match-root')!;

interface Nav { screen: string; arg?: number }
const S = {
  w: null as World | null, slot: 0, nav: { screen: 'title' } as Nav, stack: [] as Nav[],
  league: 0, leagueTab: 'table', round: 0, marketTab: 'players', newLeague: 0,
  f: { pos: 'ALL', q: '', sort: 'ovr', free: false, afford: false },
  sel: null as string | null, pendingWorld: null as World | null,
  metas: [null, null, null] as (SlotMeta | null)[], backend: 'browser' as Backend, importSlot: 0,
  talks: null as Talks | null, offers: {} as Record<string, Offer[]>, lastMatch: null as { fid: number; stats: MatchStats } | null,
};
const W = () => S.w!;
const me = () => W().clubs[W().userClubId];

// ---------- small render helpers ----------
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
function crest(c: Club, s = 26): string {
  const [a, b] = c.colors;
  const pat = [
    `<rect x="13" y="0" width="6" height="36" fill="${b}"/>`, `<rect x="0" y="12" width="32" height="7" fill="${b}"/>`,
    `<polygon points="0,0 10,0 32,28 32,36 22,36 0,8" fill="${b}"/>`, `<rect x="16" y="0" width="16" height="36" fill="${b}"/>`,
    `<polygon points="0,10 16,22 32,10 32,17 16,29 0,17" fill="${b}"/>`,
  ][c.id % 5];
  const sh = 'M2 2h28v18c0 8-6 12-14 14C8 32 2 28 2 20z';
  return `<svg class="crest" width="${s}" height="${Math.round(s * 1.125)}" viewBox="0 0 32 36"><defs><clipPath id="sh${c.id}"><path d="${sh}"/></clipPath></defs><g clip-path="url(#sh${c.id})"><rect width="32" height="36" fill="${a}"/>${pat}</g><path d="${sh}" fill="none" stroke="#05081c" stroke-width="2.5"/></svg>`;
}
const ovr = (v: number) => `<span class="ovr t${v >= 85 ? 3 : v >= 78 ? 2 : v >= 70 ? 1 : 0}">${v}</span>`;
const posTag = (p: Pos) => `<span class="pos ${POS_GROUP[p]}">${p}</span>`;
const flag = (nat: string) => `<span class="muted">${nat}</span>`;
const clubLink = (id: number | null) => (id == null ? '<span class="muted">Free agent</span>' : `<a href="#" data-a="club" data-id="${id}">${crest(W().clubs[id], 18)} ${W().clubs[id].name}</a>`);
const stars = (rep: number) => { const n = Math.max(1, Math.min(5, Math.round((rep - 58) / 7))); return `<span class="stars">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`; };
const textOn = (hexc: string) => { const n = parseInt(hexc.slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#05081c' : '#ffffff'; };

function toast(msg: string, bad = false) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 4200);
}
const report = (r: Result) => toast(r.msg, !r.ok);
function modal(html: string) { $modal.innerHTML = `<div class="modal">${html}</div>`; }
function closeModal() { $modal.innerHTML = ''; }
function save() { if (S.w && S.w.userClubId >= 0) saveWorld(S.slot, S.w).catch(() => toast('Could not save the game.', true)); }
async function refreshSlots() { S.backend = await detectBackend(); S.metas = await listSlots(); if (S.nav.screen === 'title') render(); }
function go(screen: string, arg?: number, push = true) {
  if (push && S.nav.screen !== screen) S.stack.push(S.nav);
  if (S.stack.length > 30) S.stack.shift();
  S.nav = { screen, arg }; S.sel = null; render(); window.scrollTo(0, 0);
}

// ---------- screens ----------
function render() {
  const sc = S.nav.screen;
  if (sc === 'title') return void ($app.innerHTML = titleScreen());
  if (sc === 'new') return void ($app.innerHTML = newScreen());
  const body: Record<string, () => string> = {
    home: homeScreen, squad: () => squadScreen(W().userClubId), club: () => squadScreen(S.nav.arg!), lineup: lineupScreen,
    player: () => playerScreen(S.nav.arg!), manager: () => managerScreen(S.nav.arg!), market: marketScreen,
    league: leagueScreen, history: historyScreen, settings: settingsScreen,
  };
  $app.innerHTML = topBar() + (body[sc] ?? homeScreen)();
  if (W().pendingReview != null && !$modal.innerHTML) showReview();
}

function titleScreen(): string {
  const metas = S.metas;
  return `<div class="title"><div class="logo">POCKET <span>PITCH</span></div>
    <div class="tag">Run a club. Pick the team. Play the match.</div>
    <div class="slots">${metas.map((m, i) => `<div class="panel slot">
      <div class="grow"><b>Save ${i + 1}</b><br><span class="muted">${m ? `${esc(m.club)} · ${m.date}` : 'Empty slot'}</span></div>
      ${m ? `<button class="btn primary" data-a="load" data-id="${i}">Continue</button><button class="btn danger small" data-a="delsave" data-id="${i}">Delete</button>`
      : `<button class="btn gold" data-a="newgame" data-id="${i}">New career</button><button class="btn small" data-a="import" data-id="${i}">Import file</button>`}</div>`).join('')}</div>
    <p class="${S.backend === 'disk' ? 'green' : 'muted'}" style="margin-top:22px">${S.backend === 'disk'
      ? '💾 Progress is saved to the <code>saves/</code> folder in the game’s project directory, so it survives closing the browser.'
      : '💾 Progress is saved in this browser. Use <b>Export save</b> in Settings to keep a backup file.'}</p>
    <input type="file" id="importfile" accept=".json,application/json" class="hidden">
    <p class="muted" style="margin-top:26px">All clubs, players and managers are fictional. Edit <code>src/data/leagues.json</code> to rename them.</p></div>`;
}

function newScreen(): string {
  const w = S.pendingWorld!;
  const lg = w.leagues[S.newLeague];
  return `<div class="row" style="margin:10px 0 14px"><button class="btn small" data-a="title">← Back</button><h2 style="margin:0">Choose your club</h2></div>
    <div class="tabs">${w.leagues.map(l => `<button class="btn ${l.id === S.newLeague ? 'on' : ''}" data-a="newleague" data-id="${l.id}">${l.name} <span class="muted">(${l.country})</span></button>`).join('')}</div>
    <div class="grid3">${lg.clubIds.map(id => {
      const c = w.clubs[id]; const sq = Object.values(w.players).filter(p => p.clubId === id);
      const avg = Math.round(sq.sort((a, b) => b.ovr - a.ovr).slice(0, 11).reduce((s, p) => s + p.ovr, 0) / 11);
      return `<div class="clubcard" data-a="pickclub" data-id="${id}">${crest(c, 44)}<div class="grow"><b>${c.name}</b><br>${stars(c.rep)}<br><span class="muted">Best XI ${avg} · Budget ${money(c.budget)}</span></div></div>`;
    }).join('')}</div>`;
}

function topBar(): string {
  const w = W(), c = me();
  const tabs: [string, string][] = [['home', 'Home'], ['squad', 'Squad'], ['lineup', 'Lineup'], ['market', 'Market'], ['league', 'League'], ['history', 'History'], ['settings', 'Settings']];
  const cur = S.nav.screen;
  return `<div class="top">${crest(c, 38)}<div class="grow"><div class="name">${c.name}</div><span class="muted">${w.leagues[c.leagueId].name} · ${seasonLabel(w.season)}</span></div>
    <div class="stat"><small>Date</small>${fmtDate(w.season, w.day)}</div>
    <div class="stat"><small>Transfer budget</small><span class="gold">${money(c.budget)}</span></div>
    <div class="stat"><small>Wages / week</small>${money(wageBill(w, c.id))} <span class="muted">of ${money(c.wageBudget)}</span></div>
    <div class="stat"><small>Transfer window</small><span class="${windowOpen(w.day) ? 'green' : 'red'}">${windowOpen(w.day) ? 'Open' : 'Closed'}</span></div></div>
    <div class="nav">${tabs.map(([k, t]) => `<button class="btn ${cur === k ? 'on' : ''}" data-a="go" data-s="${k}">${t}</button>`).join('')}
    ${S.stack.length && !tabs.some(t => t[0] === cur) ? '<button class="btn right" data-a="back">← Back</button>' : ''}</div>`;
}

function tableHtml(leagueId: number, only?: number[]): string {
  const w = W(), st = standings(w, leagueId), n = st.length;
  const rows = st.map((s, i) => ({ s, i })).filter(r => !only || only.includes(r.i));
  return `<div class="scroll"><table><tr><th>#</th><th>Club</th><th class="num">P</th><th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">GF</th><th class="num">GA</th><th class="num">GD</th><th class="num">Pts</th><th>Form</th></tr>
    ${rows.map(({ s, i }) => `<tr class="click ${s.clubId === w.userClubId ? 'me' : ''} ${i === 0 ? 'zone-top' : i < 4 ? 'zone-eu' : i >= n - 3 ? 'zone-bot' : ''}" data-a="club" data-id="${s.clubId}">
      <td>${i + 1}</td><td>${crest(w.clubs[s.clubId], 18)} ${w.clubs[s.clubId].name}</td><td class="num">${s.p}</td><td class="num">${s.w}</td><td class="num">${s.d}</td><td class="num">${s.l}</td>
      <td class="num">${s.gf}</td><td class="num">${s.ga}</td><td class="num">${s.gd > 0 ? '+' : ''}${s.gd}</td><td class="num"><b>${s.pts}</b></td>
      <td class="form">${s.form.map(f => `<i class="${f}">${f}</i>`).join('')}</td></tr>`).join('')}</table></div>`;
}

function homeScreen(): string {
  const w = W(), c = me();
  const today = userFixtureToday(w), next = today ?? nextUserFixture(w);
  let card: string;
  if (next) {
    prepNext(w);
    const h = w.clubs[next.home], a = w.clubs[next.away];
    const hs = teamStrength(w, h, getLineup(w, h)), as = teamStrength(w, a, getLineup(w, a));
    const plan = c.plan;
    const out = squadOf(w, c.id).filter(p => !isAvailable(w, p));
    const days = next.day - w.day;
    card = `<h3>${today ? 'Match day!' : 'Next match'} · Matchday ${next.round} · ${fmtDate(w.season, next.day)}</h3>
      <div class="vs"><div class="team">${crest(h, 54)}<br>${h.name}<br><span class="muted">Team rating ${Math.round(hs.ovr)}</span></div><div class="mid">VS</div>
      <div class="team">${crest(a, 54)}<br>${a.name}<br><span class="muted">Team rating ${Math.round(as.ovr)}</span></div></div>
      ${plan ? `<div class="plan"><b>Coach's plan · ${plan.formation}</b> — ${esc(plan.notes[0] ?? '')} <a href="#" data-a="go" data-s="lineup">See the lineup</a>
        ${out.length ? `<br><span class="red">Unavailable: ${out.map(p => `${p.name}${statusTag(p)}`).join(', ')}</span>` : ''}</div>` : ''}
      <div class="row" style="justify-content:center">${today
        ? `<button class="btn primary big" data-a="play">▶ Play match</button><button class="btn big" data-a="simmatch">Sim match</button><button class="btn" data-a="go" data-s="lineup">Edit lineup</button>`
        : `<button class="btn primary big" data-a="advance">Advance to match day <span style="font-weight:400">(${days} day${days === 1 ? '' : 's'})</span></button>`}
      <button class="btn" data-a="simto">Sim to date…</button></div>`;
  } else {
    card = `<h3>Season complete</h3><p>All ${seasonLabel(w.season)} fixtures have been played.</p><div class="row"><button class="btn primary big" data-a="endseason">Finish the season</button></div>`;
  }
  const st = standings(w, c.leagueId); const pos = st.findIndex(s => s.clubId === c.id);
  const from = Math.max(0, Math.min(st.length - 7, pos - 3));
  const res = w.fixtures.filter(f => f.played && (f.home === c.id || f.away === c.id)).sort((a, b) => b.day - a.day).slice(0, 5);
  const m = managerOf(w, c);
  const size = w.leagues[c.leagueId].clubIds.length;
  const expiring = squadOf(w, c.id).filter(p => yearsLeft(w, p) <= 0);
  const board = `<div class="panel"><h3>Board</h3><p style="margin:0 0 6px">The board expects you to <b>${expectText(c.expect, size)}</b> <span class="muted">(${ordinal(c.expect)})</span>.</p>
    <p class="muted" style="margin:0">Next season's transfer budget depends on where you finish compared with this target. Only ${REINVEST * 100}% of sale fees can be reinvested.</p>
    ${expiring.length ? `<p style="margin:10px 0 0"><span class="red">⚠ ${expiring.length} contract${expiring.length > 1 ? 's' : ''} expire this summer:</span> ${expiring.map(p => `<a href="#" data-a="player" data-id="${p.id}">${p.name}</a>`).join(', ')}. Renew them or they leave for free.</p>` : ''}</div>`;
  return `<div class="grid2"><div>
    <div class="panel">${card}</div>${board}
    <div class="panel"><div class="row"><h3 class="grow">${w.leagues[c.leagueId].name}</h3><button class="btn small" data-a="go" data-s="league">Full table</button></div>${tableHtml(c.leagueId, [...Array(7)].map((_, i) => from + i))}</div>
    </div><div>
    <div class="panel"><h3>Club</h3><div class="kv"><div><small>League position</small><b>${pos + 1}${['st', 'nd', 'rd'][pos] ?? 'th'}</b></div><div><small>Squad</small><b>${squadOf(w, c.id).length}</b></div>
      <div><small>Manager</small><b style="font-size:15px">${m ? `<a href="#" data-a="manager" data-id="${m.id}">${m.name}</a>` : '<span class="red">None!</span>'}</b></div><div><small>Trophies</small><b>${c.trophies.length}</b></div>
      <div><small>Squad fitness</small><b>${Math.round(squadOf(w, c.id).reduce((s, p) => s + fitnessOf(p), 0) / Math.max(1, squadOf(w, c.id).length))}%</b></div><div><small>Squad morale</small><b>${moraleLabel(squadOf(w, c.id).reduce((s, p) => s + moraleOf(p), 0) / Math.max(1, squadOf(w, c.id).length)).label}</b></div></div></div>
    <div class="panel"><h3>Recent results</h3>${res.length ? res.map(f => fixtureRow(f)).join('') : '<span class="muted">No matches played yet.</span>'}</div>
    <div class="panel"><h3>News</h3><div class="news">${w.news.slice(0, 40).map(n => `<div><small>${dateOf(n.season, n.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small>${n.kind === 'award' ? '🏆 ' : n.kind === 'transfer' ? '🔁 ' : ''}${n.text}</div>`).join('') || '<span class="muted">Nothing yet.</span>'}</div></div>
    </div></div>`;
}

function fixtureRow(f: Fixture): string {
  const w = W(), h = w.clubs[f.home], a = w.clubs[f.away];
  const mine = f.home === w.userClubId || f.away === w.userClubId;
  return `<div class="row ${mine && f.played ? 'click' : ''}" style="padding:4px 0;gap:6px;${mine ? 'font-weight:700' : ''}" ${mine && f.played ? `data-a="result" data-id="${f.id}"` : ''}>
    <span class="grow" style="text-align:right">${h.name} ${crest(h, 18)}</span><span style="min-width:54px;text-align:center" class="${f.played ? 'gold' : 'muted'}">${f.played ? `${f.hg} – ${f.ag}` : 'v'}</span><span class="grow">${crest(a, 18)} ${a.name}</span></div>`;
}

const formBadge = (p: Player) => {
  if (!p.form?.length) return '<span class="muted">–</span>';
  const f = formOf(p);
  return `<span class="formv ${f >= 7.2 ? 'hot' : f >= 6.7 ? 'good' : f >= 6.2 ? 'ok' : 'cold'}" title="Last ${p.form.length} ratings: ${p.form.join(', ')}">${f.toFixed(1)}</span>`;
};
const fitBadge = (p: Player) => { const f = Math.round(fitnessOf(p)); return `<span class="fitv ${f >= 90 ? 'good' : f >= 78 ? 'ok' : 'low'}" title="Match fitness">${f}%</span>`; };
const moraleBadge = (p: Player) => { const m = moraleLabel(moraleOf(p)); return `<span class="int ${m.tone}" title="Morale ${Math.round(moraleOf(p))}/100">${m.label}</span>`; };
function statusTag(p: Player): string {
  const today = absDay(W());
  if (p.injury && p.injury.until > today) return ` <span class="st inj" title="${esc(p.injury.type)}">🚑 ${durationText(p.injury.until - today)}</span>`;
  if (p.ban > 0) return ` <span class="st ban" title="Suspended for ${p.ban} match${p.ban > 1 ? 'es' : ''}">🟥 ${p.ban}</span>`;
  return '';
}
/** Lets both coaches pick their teams for the user's next match, so screens show the real plan. */
function prepNext(w: World): Fixture | null {
  const nf = userFixtureToday(w) ?? nextUserFixture(w);
  if (nf) { prepareLineup(w, w.clubs[nf.home], w.clubs[nf.away]); prepareLineup(w, w.clubs[nf.away], w.clubs[nf.home]); }
  return nf;
}
const interestTag = (i: Interest) => `<span class="int ${i.tone}" title="Interest ${i.total}/100">${i.label}</span>`;
const gain = (p: Player) => { const g = p.ovr - (p.cur.ovr0 ?? p.ovr); return g > 0 ? ` <span class="green" title="This season">+${g}</span>` : g < 0 ? ` <span class="red" title="This season">${g}</span>` : ''; };
function contractCell(p: Player): string {
  if (p.clubId == null) return '<span class="muted">—</span>';
  const yl = yearsLeft(W(), p);
  return `<span class="${yl <= 0 ? 'red' : yl === 1 ? 'gold' : ''}">${contractText(p.contractEnd)}</span>`;
}
/** mine = your squad (contracts, growth); other/market = scouting view (interest in joining you). */
function playerRows(ps: Player[], mode: 'mine' | 'other' | 'market'): string {
  const w = W();
  const ctx: InterestCtx | null = mode === 'mine' ? null : interestCtx(w, w.userClubId);
  return `<div class="scroll"><table><tr><th>#</th><th>Name</th><th>Pos</th><th class="num">Age</th><th>Nat</th><th>OVR</th><th>POT</th>${mode === 'market' ? '<th>Club</th>' : ''}
    <th class="num">Value</th><th class="num">Wage</th><th>${mode === 'mine' ? 'Contract' : 'Interest'}</th><th>Form</th>${mode === 'mine' ? '<th>Fitness</th><th>Morale</th>' : ''}<th class="num">Apps</th><th class="num">G</th><th class="num">A</th><th class="num">Rat</th></tr>
    ${ps.map(p => `<tr class="click" data-a="player" data-id="${p.id}"><td class="muted">${p.num || '-'}</td><td><b>${p.name}</b>${statusTag(p)} <span class="muted small">${p.role}</span></td><td>${posTag(p.pos)}</td><td class="num">${p.age}</td><td>${flag(p.nat)}</td><td>${ovr(p.ovr)}${gain(p)}</td><td>${ovr(p.pot)}</td>
      ${mode === 'market' ? `<td>${p.clubId == null ? '<span class="green">Free agent</span>' : crest(w.clubs[p.clubId], 16) + ' ' + w.clubs[p.clubId].short}</td>` : ''}
      <td class="num">${money(p.value)}</td><td class="num">${money(p.wage)}</td><td>${ctx ? interestTag(playerInterest(w, p, ctx)) : contractCell(p)}</td><td>${formBadge(p)}</td>${mode === 'mine' ? `<td>${fitBadge(p)}</td><td>${moraleBadge(p)}</td>` : ''}
      <td class="num">${p.cur.apps}</td><td class="num">${p.cur.goals}</td><td class="num">${p.cur.assists}</td><td class="num">${p.cur.apps ? avgRating(p).toFixed(2) : '-'}</td></tr>`).join('')}</table></div>`;
}

function squadScreen(clubId: number): string {
  const w = W(), c = w.clubs[clubId], sq = squadOf(w, clubId), m = managerOf(w, c);
  const mine = clubId === w.userClubId;
  return `<div class="panel"><div class="row">${crest(c, 46)}<div class="grow"><h2 style="margin:0">${c.name}</h2>${stars(c.rep)} <span class="muted">· ${w.leagues[c.leagueId].name} · ${sq.length} players · avg age ${(sq.reduce((s, p) => s + p.age, 0) / sq.length).toFixed(1)}</span></div>
    <span class="trophy" title="League titles in club history">🏆 ${c.titles + c.trophies.filter(t => t.title.endsWith('Champion')).length} league titles</span>
    <span class="trophy" title="How attractive the city is to players">🏙 City appeal ${c.appeal}</span></div>
    ${mine ? `<div class="kv" style="margin-top:12px"><div><small>Transfer budget</small><b class="gold">${money(c.budget)}</b></div><div><small>Wage bill</small><b>${money(wageBill(w, c.id))}</b></div>
      <div><small>Wage budget</small><b>${money(c.wageBudget)}</b></div><div><small>Wage room</small><b class="${wageRoom(w, c.id) > 0 ? 'green' : 'red'}">${money(Math.max(0, wageRoom(w, c.id)))}/wk</b></div></div>` : ''}</div>
    <div class="panel"><h3>Manager</h3>${m ? `<div class="row click" data-a="manager" data-id="${m.id}" style="cursor:pointer">${ovr(m.rating)} <b>${m.name}</b> ${flag(m.nat)} <span class="muted">· Age ${m.age} · ${m.formation} · ${m.style} · ${money(m.wage)}/wk · ${m.cur.w}W ${m.cur.d}D ${m.cur.l}L</span><button class="btn small right">View</button></div>`
      : `<span class="red">No manager.</span> ${mine ? '<button class="btn small gold" data-a="mktab" data-t="managers">Find a manager</button>' : ''}`}</div>
    <div class="panel"><h3>Players</h3>${playerRows(sq, mine ? 'mine' : 'other')}</div>`;
}

function lineupScreen(): string {
  const w = W(), c = me();
  const nf = prepNext(w);
  const opp = nf ? w.clubs[nf.home === c.id ? nf.away : nf.home] : null;
  const lu = getLineup(w, c), slots = FORMATIONS[lu.formation], sq = squadOf(w, c.id);
  const inXI = new Set(lu.starters), onBench = new Set(lu.bench);
  const res = sq.filter(p => !inXI.has(p.id) && !onBench.has(p.id) && isAvailable(w, p));
  const out = sq.filter(p => !isAvailable(w, p));
  const st = teamStrength(w, c, lu), m = managerOf(w, c);
  const li = (p: Player, tok: string) => `<div class="li ${S.sel === tok ? 'sel' : ''}" data-a="pickslot" data-t="${tok}">${posTag(p.pos)} ${ovr(p.ovr)} <span class="grow">${p.name}</span>${formBadge(p)}${fitBadge(p)}<span class="muted">${p.age}y</span></div>`;
  const plan = c.plan;
  return `<div class="grid2"><div>
    <div class="panel"><div class="row"><h3 class="grow" style="margin:0">Starting XI${opp ? ` <span class="muted" style="font-size:14px">vs ${opp.name}</span>` : ''}</h3>
      <select data-c="formation">${FORMATION_NAMES.map(f => `<option ${f === lu.formation ? 'selected' : ''}>${f}</option>`).join('')}</select>
      <button class="btn small gold" data-a="autolineup">Coach's pick</button></div>
      <label class="row" style="margin:10px 0 4px;gap:8px"><input type="checkbox" data-c="autopick" ${c.autoPick ? 'checked' : ''}> Let the coach pick the team before every match</label>
      <p class="muted" style="margin:0 0 8px">Click a player, then another to swap them. ${c.autoPick ? 'Your changes apply to the next match only; after that the coach picks again.' : 'Coach selection is off: your lineup is kept from match to match (unavailable players are replaced automatically).'}</p>
      <div class="pitch">${lu.starters.map((id, i) => {
        const p = w.players[id], s = slots[i]; if (!p || !s) return '';
        const fit = posFit(p.pos, s.pos); const tok = 's:' + i;
        return `<div class="chip ${S.sel === tok ? 'sel' : ''} ${fit < 0.85 ? 'bad' : ''}" style="left:${9 + s.x * 84}%;top:${8 + s.y * 84}%" data-a="pickslot" data-t="${tok}">
          <div class="dot" style="background:${p.pos === 'GK' && s.pos === 'GK' ? '#f59e0b' : c.colors[0]};color:${p.pos === 'GK' && s.pos === 'GK' ? '#05081c' : textOn(c.colors[0])}">${Math.round(p.ovr * fit)}</div><div class="nm"><b>${s.pos}</b> ${p.name.split(' ').slice(-1)[0]}</div><div class="fitbar"><i style="width:${Math.round(fitnessOf(p))}%;background:${fitnessOf(p) >= 90 ? 'var(--green)' : fitnessOf(p) >= 78 ? 'var(--gold)' : 'var(--red)'}"></i></div></div>`;
      }).join('')}</div>
      <div class="kv" style="margin-top:12px"><div><small>Attack</small><b>${Math.round(st.att)}</b></div><div><small>Midfield</small><b>${Math.round(st.mid)}</b></div><div><small>Defence</small><b>${Math.round(st.def)}</b></div><div><small>Team rating</small><b>${Math.round(st.ovr)}</b></div></div></div>
    ${plan ? `<div class="panel"><h3>${c.autoPick && !c.userEdited ? `${m ? esc(m.name) : 'The coach'}'s plan` : 'Team selection'}${opp ? ` vs ${opp.name}` : ''}</h3>
      <ul class="notes">${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
      ${plan.missing.length ? `<p class="red" style="margin:6px 0 0">Missing from his best XI: ${plan.missing.map(esc).join(', ')}</p>` : ''}
      <p class="muted" style="margin:8px 0 0">The coach weighs form (last 5 ratings), the opponent's attack and defence, their pace and physicality, and ${m ? `his own ${m.style} style` : 'his style'} when he picks the team.</p></div>` : ''}
    </div><div>
    <div class="panel"><h3>Bench</h3>${lu.bench.map((id, i) => (w.players[id] ? li(w.players[id], 'b:' + i) : '')).join('')}</div>
    <div class="panel"><h3>Reserves</h3>${res.map(p => li(p, 'r:' + p.id)).join('') || '<span class="muted">None</span>'}</div>
    ${out.length ? `<div class="panel"><h3>Unavailable</h3>${out.map(p => `<div class="li" style="cursor:default;opacity:.75">${posTag(p.pos)} ${ovr(p.ovr)} <span class="grow">${p.name}</span>${statusTag(p)}</div>`).join('')}</div>` : ''}
    </div></div>`;
}

function interestPanel(i: Interest): string {
  const col = (s: number) => (s >= 65 ? 'var(--green)' : s >= 40 ? 'var(--blue)' : 'var(--red)');
  return `<div class="panel"><h3>Interest in joining you</h3><div class="row" style="margin-bottom:8px">${interestTag(i)} <b>${i.total}/100</b></div>
    ${i.factors.map(f => `<div class="attr"><span>${f.label}</span><div class="bar"><i style="width:${Math.round(f.score)}%;background:${col(f.score)}"></i></div><b>${Math.round(f.score)}</b></div>`).join('')}
    ${i.notes.length ? `<p class="muted" style="margin:8px 0 0">${i.notes.join(' · ')}</p>` : ''}
    <p class="muted" style="margin:6px 0 0">The less interested a player is, the higher the wages he'll demand. Below 25 he won't talk to you at all.</p></div>`;
}

const dots = (n: number, total: number) => `<span class="dots">${'●'.repeat(Math.max(0, n))}${'○'.repeat(Math.max(0, total - Math.max(0, n)))}</span>`;
function talksModal(keepWage?: number) {
  const t = S.talks; if (!t) return closeModal();
  const w = W(), p = w.players[t.pid], club = me();
  const seller = t.kind === 'buy' && p.clubId != null && p.clubId !== club.id ? w.clubs[p.clubId] : null;
  const title = t.kind === 'renew' ? `New contract for ${p.name}` : t.kind === 'free' ? `Signing ${p.name}` : `Transfer talks: ${p.name}`;
  const room = wageRoom(w, club.id) + (t.kind === 'renew' ? p.wage : 0);
  let body = '';
  if (t.stage === 'fee' && seller) {
    body = `<div class="row"><b class="grow">Step 1 · Agree a fee with ${seller.name}</b><span class="muted">Their patience ${dots(t.clubPatience, 4)}</span></div>
      <p class="muted" style="margin:6px 0">Your transfer budget: <b class="gold">${money(club.budget)}</b> · Player value ${money(p.value)}</p>
      <div class="row"><span>€</span><input id="tfee" type="number" min="0" step="100000" value="${Math.min(t.ask, club.budget)}" style="width:170px">
      <button class="btn primary" data-a="tfee">Submit bid</button><button class="btn" data-a="tclose">Walk away</button></div>`;
  } else if (t.stage === 'contract') {
    const want = wageDemand(t, t.years);
    body = `${t.kind === 'buy' ? `<p class="green" style="margin:0 0 6px">✔ Fee agreed with the club: ${money(t.fee)}</p>` : ''}
      <div class="row"><b class="grow">${t.kind === 'buy' ? 'Step 2 · ' : ''}Personal terms with ${p.name}</b><span class="muted">His patience ${dots(t.patience, t.kind === 'renew' ? 4 : 3)}</span></div>
      <p class="muted" style="margin:6px 0">Asking around <b class="gold">${money(want)}/wk</b> for ${t.years} year${t.years > 1 ? 's' : ''} (prefers ${t.prefYears}) · Your wage room: <b class="${room > 0 ? 'green' : 'red'}">${money(Math.max(0, room))}/wk</b>${t.kind === 'renew' ? ` (includes his current ${money(p.wage)})` : ''}</p>
      <div class="row"><span>€</span><input id="twage" type="number" min="0" step="500" value="${keepWage ?? Math.min(room, Math.round(want * 0.9 / 500) * 500)}" style="width:130px"><span>/wk for</span>
      <select id="tyears" data-c="tyears">${Array.from({ length: maxYears(p) }, (_, i) => i + 1).map(y => `<option value="${y}" ${y === t.years ? 'selected' : ''}>${y} year${y > 1 ? 's' : ''}${y === t.prefYears ? ' ★' : ''}</option>`).join('')}</select>
      <button class="btn primary" data-a="twage">Offer contract</button><button class="btn" data-a="tclose">Walk away</button></div>`;
  } else if (t.stage === 'done') {
    body = `<p class="green" style="font-size:18px;margin:6px 0">✔ Deal complete!</p><div class="row" style="justify-content:flex-end"><button class="btn primary" data-a="tclose">Great</button></div>`;
  } else {
    body = `<p class="red" style="font-size:18px;margin:6px 0">✖ Talks have broken down.</p><div class="row" style="justify-content:flex-end"><button class="btn" data-a="tclose">Close</button></div>`;
  }
  modal(`<div class="row" style="margin-bottom:10px"><h3 class="grow" style="margin:0">${title}</h3>${interestTag(t.interest)}</div>
    <div class="talklog">${t.log.map(l => `<div class="tl ${l.who}">${esc(l.text)}</div>`).join('')}</div>${body}`);
  const log = $modal.querySelector('.talklog'); if (log) log.scrollTop = log.scrollHeight;
}

function trophiesHtml(tr: { season: number; title: string }[]): string {
  return tr.length ? tr.slice().reverse().map(t => `<span class="trophy">🏆 ${t.title} <span class="muted">${seasonLabel(t.season)}</span></span>`).join('') : '<span class="muted">No trophies yet.</span>';
}

function playerScreen(id: number): string {
  const w = W(), p = w.players[id];
  if (!p) return `<div class="panel">This player has retired.</div>`;
  const c = p.clubId != null ? w.clubs[p.clubId] : null;
  const mine = p.clubId === w.userClubId;
  const names: [keyof Player['attrs'], string][] = [['pac', 'Pace'], ['sho', 'Shooting'], ['pas', 'Passing'], ['dri', 'Dribbling'], ['def', 'Defending'], ['phy', 'Physical'], ['gk', 'Goalkeeping']];
  const lines = [...p.history, p.cur].reverse();
  const yl = yearsLeft(w, p);
  let actions: string;
  if (mine) actions = `<button class="btn gold" data-a="seek" data-id="${p.id}">Look for offers</button>
    ${yl <= 1 ? `<button class="btn primary" data-a="negotiate" data-id="${p.id}">Offer new contract</button>` : ''}
    <button class="btn danger" data-a="release" data-id="${p.id}">Release (pay-off ${money(releaseCost(w, p))})</button>`;
  else actions = `<button class="btn primary" data-a="negotiate" data-id="${p.id}">${c ? 'Start transfer talks' : 'Offer a contract'}</button>
    <span class="muted">Value ${money(p.value)}${c ? '' : ` · Asking around ${money(p.wage)}/wk`}</span>`;
  const interest = mine ? null : playerInterest(w, p, interestCtx(w, w.userClubId));
  const xpPct = p.ovr >= p.pot ? 100 : Math.round(p.xp);
  const rate = growthRate(p);
  const growth = p.ovr >= p.pot ? 'Has reached his potential' : rate >= 20 ? "Developing fast" : rate >= 9 ? 'Developing steadily' : rate > 0 ? 'Developing slowly' : 'No longer developing';
  return `<div class="panel"><div class="row"><div class="shirt" style="background:${c ? c.colors[0] : '#55608f'};color:${c ? textOn(c.colors[0]) : '#fff'}">${p.num || '–'}</div>
      <div class="grow"><h2 style="margin:0">${p.name}</h2>${posTag(p.pos)} <span class="gold">${p.role}</span> ${flag(p.nat)} <span class="muted">· Age ${p.age} ·</span> ${clubLink(p.clubId)}</div>
      <div style="text-align:center"><small class="muted">OVR</small><br>${ovr(p.ovr)}</div><div style="text-align:center"><small class="muted">POT</small><br>${ovr(p.pot)}</div></div>
    <div class="row" style="margin-top:12px">${actions}</div>
    <div class="row" style="margin-top:12px;gap:16px">${statusTag(p) ? `<span><b>Status:</b>${statusTag(p)} ${p.injury && p.injury.until > absDay(w) ? esc(p.injury.type) : p.ban > 0 ? 'Suspended' : ''}</span>` : '<span><b>Status:</b> <span class="green">Available</span></span>'}
      <span><b>Form:</b> ${formBadge(p)} ${p.form?.length ? `<span class="muted">(${p.form.join(' · ')})</span>` : ''}</span>
      <span><b>Cards:</b> 🟨 ${p.cur.yellows ?? 0} 🟥 ${p.cur.reds ?? 0} <span class="muted">(5 yellows = 1-match ban)</span></span>
      <span><b>Starts:</b> ${p.cur.starts ?? 0} of ${p.cur.apps} apps</span>
      ${p.clubId != null ? `<span><b>Fitness:</b> ${fitBadge(p)}</span><span><b>Morale:</b> ${moraleBadge(p)}</span>` : ''}</div></div>
    <div class="grid2"><div>
      <div class="panel"><h3>Attributes</h3>${names.filter(([k]) => (p.pos === 'GK') === (k === 'gk') || k === 'phy' || k === 'pas' || p.pos !== 'GK').map(([k, n]) => `<div class="attr"><span>${n}</span><div class="bar"><i style="width:${p.attrs[k]}%;background:${p.attrs[k] >= 80 ? 'var(--gold)' : p.attrs[k] >= 65 ? 'var(--green)' : p.attrs[k] >= 45 ? 'var(--blue)' : 'var(--red)'}"></i></div><b>${p.attrs[k]}</b></div>`).join('')}</div>
      <div class="panel"><h3>Development</h3>
        <div class="attr" style="grid-template-columns:96px 1fr 60px"><span>Progress</span><div class="bar"><i style="width:${xpPct}%;background:var(--gold)"></i></div><b>${p.ovr >= p.pot ? 'MAX' : `${xpPct}/100`}</b></div>
        <p style="margin:6px 0"><b>${growth}.</b> ${p.ovr - (p.cur.ovr0 ?? p.ovr) > 0 ? `<span class="green">+${p.ovr - (p.cur.ovr0 ?? p.ovr)} OVR this season.</span>` : ''}</p>
        <p class="muted" style="margin:0">Players earn XP from good match ratings (6.0+), most of all when they're young and far from their potential. Each 100 XP adds +1 OVR. Youngsters who don't play barely progress, and their potential drops if they make fewer than 8 appearances in a season.</p></div>
      <div class="panel"><h3>Contract</h3><div class="kv"><div><small>Value</small><b>${money(p.value)}</b></div><div><small>Wage / week</small><b>${money(p.wage)}</b></div>
        <div><small>Contract until</small><b class="${c && yl <= 0 ? 'red' : ''}">${c ? contractText(p.contractEnd) : '—'}</b></div>${mine ? `<div><small>Release pay-off</small><b>${money(releaseCost(w, p))}</b></div>` : ''}</div>
        ${mine && yl <= 1 ? `<p class="${yl <= 0 ? 'red' : 'gold'}" style="margin:10px 0 0">${yl <= 0 ? 'His contract expires this summer — renew it or he leaves for free.' : 'Entering the final year next season. You can offer an extension now.'}</p>` : ''}</div>
      ${interest ? interestPanel(interest) : ''}
    </div><div>
      <div class="panel"><h3>Career</h3><div class="scroll"><table><tr><th>Season</th><th>Club</th><th class="num">OVR</th><th class="num">Apps</th><th class="num">G</th><th class="num">A</th><th class="num">CS</th><th class="num">Rat</th></tr>
        ${lines.map(l => `<tr><td>${seasonLabel(l.season)}</td><td>${l.clubId != null ? crest(w.clubs[l.clubId], 16) + ' ' + w.clubs[l.clubId].name : '<span class="muted">—</span>'}</td>
          <td class="num">${l.ovr0 != null ? `${l.ovr0}→${l.ovr ?? p.ovr}` : '-'}</td><td class="num">${l.apps}</td><td class="num">${l.goals}</td><td class="num">${l.assists}</td><td class="num">${l.cs}</td><td class="num">${l.apps ? (l.ratingSum / l.apps).toFixed(2) : '-'}</td></tr>`).join('')}
        <tr><td colspan="3"><b>Total</b></td><td class="num"><b>${lines.reduce((s, l) => s + l.apps, 0)}</b></td><td class="num"><b>${lines.reduce((s, l) => s + l.goals, 0)}</b></td><td class="num"><b>${lines.reduce((s, l) => s + l.assists, 0)}</b></td><td class="num"><b>${lines.reduce((s, l) => s + l.cs, 0)}</b></td><td></td></tr></table></div></div>
      <div class="panel"><h3>Trophies & awards</h3>${trophiesHtml(p.trophies)}</div>
    </div></div>`;
}

function managerScreen(id: number): string {
  const w = W(), m = w.managers[id];
  if (!m) return `<div class="panel">This manager has retired.</div>`;
  const mine = m.clubId === w.userClubId;
  const lines = [...m.history, m.cur].reverse();
  const fee = managerCompensation(m);
  const actions = mine ? `<button class="btn gold" data-a="mseek" data-id="${m.id}">Look for offers</button><button class="btn danger" data-a="mrelease">Sack (compensation ${money(managerPayoff(m))})</button>`
    : `<button class="btn primary" data-a="hire" data-id="${m.id}">Hire${fee ? ` (${money(fee)} compensation)` : ''} · ${money(m.wage)}/wk</button>`;
  return `<div class="panel"><div class="row"><div class="shirt" style="background:#222d75">👔</div>
      <div class="grow"><h2 style="margin:0">${m.name}</h2><span class="pos">MGR</span> ${flag(m.nat)} <span class="muted">· Age ${m.age} ·</span> ${clubLink(m.clubId)}</div>
      <div style="text-align:center"><small class="muted">Rating</small><br>${ovr(m.rating)}</div></div><div class="row" style="margin-top:12px">${actions}</div></div>
    <div class="grid2"><div><div class="panel"><h3>Profile</h3><div class="kv"><div><small>Formation</small><b>${m.formation}</b></div><div><small>Style</small><b style="text-transform:capitalize">${m.style}</b></div><div><small>Wage / week</small><b>${money(m.wage)}</b></div></div>
      <p class="muted">The manager picks the lineup, sets the formation and style, and a better rating gives the whole team a boost.</p></div>
      <div class="panel"><h3>Trophies & awards</h3>${trophiesHtml(m.trophies)}</div></div>
    <div><div class="panel"><h3>Career</h3><div class="scroll"><table><tr><th>Season</th><th>Club</th><th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">Finish</th></tr>
      ${lines.map(l => `<tr><td>${seasonLabel(l.season)}</td><td>${l.clubId != null ? crest(w.clubs[l.clubId], 16) + ' ' + w.clubs[l.clubId].name : '<span class="muted">Unattached</span>'}</td><td class="num">${l.w}</td><td class="num">${l.d}</td><td class="num">${l.l}</td><td class="num">${l.pos ?? '-'}</td></tr>`).join('')}</table></div></div></div></div>`;
}

function marketList(): string {
  const w = W(), f = S.f;
  if (S.marketTab === 'managers') {
    const ms = Object.values(w.managers).filter(m => m.clubId !== w.userClubId && (!f.free || m.clubId == null) && m.name.toLowerCase().includes(f.q.toLowerCase())).sort((a, b) => b.rating - a.rating).slice(0, 70);
    return `<div class="scroll"><table><tr><th>Name</th><th>Rating</th><th class="num">Age</th><th>Nat</th><th>Formation</th><th>Style</th><th>Club</th><th class="num">Wage</th><th class="num">Compensation</th></tr>
      ${ms.map(m => `<tr class="click" data-a="manager" data-id="${m.id}"><td><b>${m.name}</b></td><td>${ovr(m.rating)}</td><td class="num">${m.age}</td><td>${flag(m.nat)}</td><td>${m.formation}</td><td style="text-transform:capitalize">${m.style}</td>
      <td>${m.clubId == null ? '<span class="green">Free agent</span>' : crest(w.clubs[m.clubId], 16) + ' ' + w.clubs[m.clubId].name}</td><td class="num">${money(m.wage)}</td><td class="num">${m.clubId == null ? '-' : money(managerCompensation(m))}</td></tr>`).join('')}</table></div>`;
  }
  const budget = me().budget;
  let ps = Object.values(w.players).filter(p => p.clubId !== w.userClubId && (f.pos === 'ALL' || p.pos === f.pos || POS_GROUP[p.pos] === f.pos)
    && (!f.free || p.clubId == null) && (!f.afford || p.clubId == null || p.value * 1.2 <= budget) && (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())));
  const key = f.sort as 'ovr' | 'pot' | 'value' | 'age';
  ps = ps.sort((a, b) => (key === 'age' ? a.age - b.age : b[key] - a[key]) || b.ovr - a.ovr);
  return `<p class="muted" style="margin:0 0 8px">${ps.length} players found${ps.length > 80 ? ' (showing the first 80)' : ''}. Interest shows how keen each player is to join you — the less interested, the higher the wages he'll ask for.</p>${playerRows(ps.slice(0, 80), 'market')}`;
}
function marketScreen(): string {
  const f = S.f, w = W();
  return `<div class="tabs"><button class="btn ${S.marketTab === 'players' ? 'on' : ''}" data-a="mktab" data-t="players">Players</button><button class="btn ${S.marketTab === 'managers' ? 'on' : ''}" data-a="mktab" data-t="managers">Managers</button></div>
    <div class="panel"><div class="row">
      <input data-c="q" placeholder="Search name…" value="${esc(f.q)}" style="width:180px">
      ${S.marketTab === 'players' ? `<select data-c="pos">${['ALL', 'GK', 'DEF', 'MID', 'ATT', ...POS_ORDER.slice(1)].map(p => `<option ${p === f.pos ? 'selected' : ''}>${p}</option>`).join('')}</select>
      <select data-c="sort">${[['ovr', 'Best overall'], ['pot', 'Best potential'], ['value', 'Most valuable'], ['age', 'Youngest']].map(([k, t]) => `<option value="${k}" ${k === f.sort ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <label><input type="checkbox" data-c="afford" ${f.afford ? 'checked' : ''}> Affordable</label>` : ''}
      <label><input type="checkbox" data-c="free" ${f.free ? 'checked' : ''}> Free agents only</label>
      <span class="right ${windowOpen(w.day) ? 'green' : 'red'}">Window ${windowOpen(w.day) ? 'open' : 'closed — free agents only'}</span></div></div>
    <div class="panel" id="mk-list">${marketList()}</div>`;
}

function leagueScreen(): string {
  const w = W(), lg = w.leagues[S.league];
  let body: string;
  if (S.leagueTab === 'table') body = tableHtml(lg.id) + `<p class="muted" style="margin:10px 0 0"><span class="gold">■</span> Champion &nbsp; <span style="color:var(--blue)">■</span> Top four &nbsp; <span class="red">■</span> Bottom three</p>`;
  else if (S.leagueTab === 'stats') {
    const list = (title: string, key: 'goals' | 'assists' | 'rating' | 'cs', fmt: (p: Player) => string) => `<div class="panel" style="margin:0"><h3>${title}</h3><table>${leaders(w, lg.id, key, 10).map((p, i) => `<tr class="click ${p.clubId === w.userClubId ? 'me' : ''}" data-a="player" data-id="${p.id}"><td class="muted">${i + 1}</td><td>${p.name}</td><td>${crest(w.clubs[p.clubId!], 16)} ${w.clubs[p.clubId!].short}</td><td class="num"><b>${fmt(p)}</b></td></tr>`).join('') || '<tr><td class="muted">No matches played yet.</td></tr>'}</table></div>`;
    body = `<div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(330px,1fr))">${list('Top scorers', 'goals', p => String(p.cur.goals))}${list('Top assisters', 'assists', p => String(p.cur.assists))}${list('Best average rating', 'rating', p => avgRating(p).toFixed(2))}${list('Clean sheets', 'cs', p => String(p.cur.cs))}</div>`;
  } else {
    const rounds = (lg.clubIds.length - 1) * 2;
    if (S.round < 1 || S.round > rounds) {
      const nx = w.fixtures.filter(f => f.leagueId === lg.id && !f.played).sort((a, b) => a.day - b.day)[0];
      S.round = nx ? nx.round : rounds;
    }
    const fx = w.fixtures.filter(f => f.leagueId === lg.id && f.round === S.round);
    body = `<div class="row" style="justify-content:center;margin-bottom:8px"><button class="btn small" data-a="round" data-d="-1">◀</button><b>Matchday ${S.round} of ${rounds}</b><span class="muted">${fx[0] ? fmtDate(w.season, fx[0].day) : ''}</span><button class="btn small" data-a="round" data-d="1">▶</button></div>${fx.map(fixtureRow).join('')}`;
  }
  return `<div class="tabs">${w.leagues.map(l => `<button class="btn ${l.id === S.league ? 'on' : ''}" data-a="league" data-id="${l.id}">${l.name}</button>`).join('')}</div>
    <div class="tabs">${[['table', 'Table'], ['stats', 'Stats'], ['fixtures', 'Fixtures & results']].map(([k, t]) => `<button class="btn small ${S.leagueTab === k ? 'on' : ''}" data-a="ltab" data-t="${k}">${t}</button>`).join('')}</div>
    <div class="panel">${body}</div>`;
}

function seasonHtml(season: number, open: boolean): string {
  const w = W(), h = w.history.find(x => x.season === season);
  if (!h) return '';
  return `<details class="panel" ${open ? 'open' : ''}><summary style="cursor:pointer;font-size:18px"><b>${seasonLabel(season)}</b> <span class="muted">· ${w.clubs[h.userClubId].name} finished ${h.userPos}${['st', 'nd', 'rd'][h.userPos - 1] ?? 'th'}</span></summary>
    ${h.leagues.map(l => `<h3 style="margin-top:14px">${w.leagues[l.leagueId].name}</h3>
      <p style="margin:4px 0">🏆 Champions: ${crest(w.clubs[l.champion], 18)} <b>${w.clubs[l.champion].name}</b> <span class="muted">(${l.table[0].pts} pts)</span></p>
      ${l.awards.map(a => `<span class="trophy">${a.title}: <b>${a.playerId != null && w.players[a.playerId] ? `<a href="#" data-a="player" data-id="${a.playerId}">${a.name}</a>` : a.name}</b> <span class="muted">${a.club} · ${a.detail}</span></span>`).join('')}
      <p class="muted" style="margin:6px 0 0">Team of the Season: ${l.tots.map(t => `${t.pos} ${t.name} (${t.rating.toFixed(2)})`).join(' · ')}</p>`).join('')}</details>`;
}
function historyScreen(): string {
  const w = W(), c = me();
  return `<div class="panel"><h3>${c.name} trophy cabinet</h3>${trophiesHtml(c.trophies)}</div>
    ${w.history.length ? w.history.slice().reverse().map((h, i) => seasonHtml(h.season, i === 0)).join('') : '<div class="panel muted">Season history, champions and award winners will appear here once your first season is finished.</div>'}`;
}

function settingsScreen(): string {
  const s = W().settings;
  return `<div class="panel"><h3>Match settings</h3><div class="row">
      <label>Half length <select data-c="half">${[1, 2, 3, 4, 5, 6].map(m => `<option value="${m}" ${m === s.halfMinutes ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>
      <label>Difficulty <select data-c="diff">${['easy', 'normal', 'hard'].map(d => `<option ${d === s.difficulty ? 'selected' : ''}>${d}</option>`).join('')}</select></label></div></div>
    <div class="panel"><h3>Match controls</h3><p>Move <kbd>WASD</kbd> or <kbd>Arrow keys</kbd> · Sprint <kbd>Shift</kbd></p>
      <p><b>With the ball:</b> Pass <kbd>J</kbd>/<kbd>Z</kbd> (towards the direction you hold) · Shoot <kbd>K</kbd>/<kbd>X</kbd>/<kbd>Space</kbd> — hold for power, hold up/down to aim for a corner. Far from goal it plays a long ball instead.</p>
      <p><b>Without the ball:</b> Switch player <kbd>J</kbd>/<kbd>Z</kbd> · Tackle <kbd>K</kbd>/<kbd>X</kbd>/<kbd>Space</kbd> — close to the carrier it's a standing tackle, further away a slide. Tackling from behind often gives away a foul. Pause <kbd>Esc</kbd>.</p>
      <p class="muted">Attributes matter: Pace sets top speed and acceleration, Dribbling keeps the ball close and beats tackles, Passing sets accuracy and pace of passes, Shooting sets accuracy and power, Defending wins tackles and interceptions, Physical wins headers and shoulder-to-shoulder duels.</p></div>
    <div class="panel"><h3>Game</h3><p class="muted">The game saves automatically to slot ${S.slot + 1} after every match and transfer.</p><div class="row"><button class="btn primary" data-a="savenow">Save now</button><button class="btn" data-a="export">Export save file</button><button class="btn" data-a="quit">Save & quit to title</button></div>
      <p class="muted" style="margin:10px 0 0">${S.backend === 'disk' ? 'Saves are written to the <code>saves/</code> folder in the project.' : 'Saves are kept in this browser only.'} An exported file can be loaded with <b>Import file</b> on the title screen, on any computer.</p></div>`;
}

// ---------- modals ----------
function matchStatsHtml(s: MatchStats, hs: string, as: string): string {
  const pt = s.poss[0] + s.poss[1] || 1, pc = (i: number) => (s.passes[i] ? Math.round(s.comp[i] / s.passes[i] * 100) : 0);
  const rows: [string, string, string][] = [
    [`${Math.round(s.poss[0] / pt * 100)}%`, 'Possession', `${Math.round(s.poss[1] / pt * 100)}%`],
    [`${s.shots[0]} (${s.onTarget[0]})`, 'Shots (on target)', `${s.shots[1]} (${s.onTarget[1]})`],
    [`${pc(0)}%`, 'Pass accuracy', `${pc(1)}%`], [`${s.tackles[0]}`, 'Tackles won', `${s.tackles[1]}`], [`${s.inter[0]}`, 'Interceptions', `${s.inter[1]}`],
  ];
  return `<table class="m-stats" style="margin:12px auto 0"><tr><th>${hs}</th><th></th><th>${as}</th></tr>${rows.map(r => `<tr><td>${r[0]}</td><th>${r[1]}</th><td>${r[2]}</td></tr>`).join('')}</table>`;
}
function resultModal(f: Fixture) {
  const w = W(), h = w.clubs[f.home], a = w.clubs[f.away];
  const nm = (id: number | null) => (id == null ? 'Own goal' : w.players[id]?.name ?? '?');
  const ev = (home: boolean) => (f.events ?? []).filter(e => e.home === home).map(e => `<div>⚽ ${nm(e.scorer)} ${e.min}'${e.assist != null ? ` <span class="muted">(${nm(e.assist)})</span>` : ''}</div>`).join('') || '<span class="muted">—</span>';
  const uh = f.home === w.userClubId; const gf = uh ? f.hg : f.ag, ga = uh ? f.ag : f.hg;
  modal(`<h3 style="text-align:center">${gf > ga ? 'Victory!' : gf < ga ? 'Defeat' : 'Draw'} · Matchday ${f.round}</h3>
    <div class="vs"><div class="team">${crest(h, 48)}<br>${h.name}</div><div class="mid">${f.hg} – ${f.ag}</div><div class="team">${crest(a, 48)}<br>${a.name}</div></div>
    <div class="grid2" style="grid-template-columns:1fr 1fr"><div style="text-align:center">${ev(true)}</div><div style="text-align:center">${ev(false)}</div></div>
    ${S.lastMatch?.fid === f.id ? matchStatsHtml(S.lastMatch.stats, h.short, a.short) : ''}
    <div class="row" style="justify-content:center;margin-top:16px"><button class="btn primary" data-a="close">Continue</button></div>`);
}
function showReview() {
  const w = W(); const season = w.pendingReview!; const h = w.history.find(x => x.season === season);
  if (!h) { w.pendingReview = null; return; }
  const mine = h.leagues.find(l => l.leagueId === w.clubs[h.userClubId].leagueId)!;
  const won = mine.champion === h.userClubId;
  modal(`<h2 style="text-align:center">${seasonLabel(season)} season review</h2>
    <p style="text-align:center;font-size:20px">${won ? '🏆 <b class="gold">CHAMPIONS!</b> ' : ''}${w.clubs[h.userClubId].name} finished <b>${h.userPos}${['st', 'nd', 'rd'][h.userPos - 1] ?? 'th'}</b> in the ${w.leagues[mine.leagueId].name}.</p>
    <h3>Champions</h3>${h.leagues.map(l => `<div class="row" style="padding:3px 0">${crest(w.clubs[l.champion], 20)} <b>${w.clubs[l.champion].name}</b> <span class="muted">${w.leagues[l.leagueId].name}</span></div>`).join('')}
    <h3 style="margin-top:12px">${w.leagues[mine.leagueId].name} awards</h3>${mine.awards.map(a => `<div style="padding:3px 0">🏅 ${a.title}: <b>${a.name}</b> <span class="muted">${a.club} · ${a.detail}</span></div>`).join('')}
    ${h.board ? `<h3 style="margin-top:12px">Board review</h3>
      <p style="margin:4px 0">Target: <b>${ordinal(h.board.expect)}</b> · Finished: <b>${ordinal(h.board.pos)}</b> — ${h.board.verdict}</p>
      <div class="kv"><div><small>Transfer budget</small><b class="gold">${money(h.board.budget)}</b></div><div><small>Last season</small><b>${money(h.board.oldBudget)} left</b></div>
      <div><small>Wage budget</small><b>${money(h.board.wageBudget)}/wk</b></div><div><small>Change</small><b class="${h.board.wageBudget >= h.board.oldWageBudget ? 'green' : 'red'}">${h.board.wageBudget >= h.board.oldWageBudget ? '+' : ''}${money(h.board.wageBudget - h.board.oldWageBudget)}/wk</b></div></div>` : ''}
    <p class="muted">Players have aged a year, veterans have declined or retired, expired contracts have ended and academy graduates have joined squads that were short.</p>
    <div class="row" style="justify-content:center"><button class="btn primary big" data-a="closereview">Start ${seasonLabel(season + 1)}</button></div>`);
}
const offerKey = (kind: 'p' | 'm', id: number) => `${kind}:${id}:${W().season}:${Math.floor(W().day / 7)}`;
function offersFor(kind: 'p' | 'm', id: number): Offer[] {
  const w = W(), key = offerKey(kind, id);
  return (S.offers[key] ??= kind === 'p' ? seekOffers(w, w.players[id]) : seekManagerOffers(w, w.managers[id]));
}
function offersModal(kind: 'p' | 'm', id: number) {
  const w = W(), offers = offersFor(kind, id);
  const title = kind === 'p' ? `Offers for ${w.players[id].name} (value ${money(w.players[id].value)})` : `Offers for ${w.managers[id].name}`;
  modal(`<h3>${title}</h3>${offers.length ? offers.map((o, i) => `<div class="row" style="padding:6px 0">${crest(w.clubs[o.clubId], 24)} <b class="grow">${w.clubs[o.clubId].name}</b><span class="gold">${money(o.fee)}</span>
      ${kind === 'p' && !o.countered ? `<input id="ctr${i}" type="number" step="100000" value="${Math.round(o.fee * 1.15 / 100_000) * 100_000}" style="width:130px"><button class="btn small" data-a="counter" data-id="${id}" data-i="${i}">Ask for more</button>` : ''}
      <button class="btn small primary" data-a="accept" data-k="${kind}" data-id="${id}" data-i="${i}">Accept</button></div>`).join('')
    : '<p class="muted">No clubs are interested right now. Try again next week, or release them.</p>'}
    ${offers.length && kind === 'p' ? `<p class="muted">Ask for more and the club may raise its bid once — push too hard and they walk away. The board lets you reinvest ${REINVEST * 100}% of any fee.</p>` : ''}
    ${offers.length && kind === 'p' && !windowOpen(w.day) ? '<p class="red">The transfer window is closed — offers can only be accepted while it is open.</p>' : ''}
    <div class="row" style="justify-content:flex-end;margin-top:10px"><button class="btn" data-a="close">Close</button></div>`);
}
function confirmModal(text: string, action: string, id?: number) {
  modal(`<p style="font-size:18px">${text}</p><div class="row" style="justify-content:flex-end"><button class="btn" data-a="close">Cancel</button><button class="btn danger" data-a="${action}" data-id="${id ?? ''}">Confirm</button></div>`);
}

// ---------- game flow ----------
async function simUntil(stop: (w: World) => boolean) {
  const w = W(); const startSeason = w.season;
  modal('<h3 style="text-align:center">Simulating…</h3><p class="muted" style="text-align:center" id="simday"></p>');
  let n = 0;
  while (!stop(w) && w.season === startSeason) {
    simDay(w);
    if (++n % 4 === 0) { const el = document.getElementById('simday'); if (el) el.textContent = fmtDate(w.season, w.day); await new Promise(r => setTimeout(r)); }
  }
  closeModal(); save(); render();
}

function matchTeam(c: Club, human: boolean): MatchTeam {
  const w = W(), lu = getLineup(w, c), slots = FORMATIONS[lu.formation], m = managerOf(w, c);
  return {
    name: c.name, short: c.short, colors: c.colors, formation: lu.formation, style: m?.style ?? 'balanced', human,
    players: lu.starters.filter(id => w.players[id]).map((id, i) => { const p = w.players[id]; return { id: p.id, name: p.name, num: p.num, pos: slots[i].pos, attrs: p.attrs, skin: p.skin, hair: p.hair, ovr: p.ovr, fitness: fitnessOf(p) }; }),
    bench: lu.bench.map(id => w.players[id]).filter(p => p && isAvailable(w, p)).map(p => ({ id: p.id, name: p.name, num: p.num, pos: p.pos, attrs: p.attrs, skin: p.skin, hair: p.hair, ovr: p.ovr, fitness: fitnessOf(p) })),
  };
}
function playMatch() {
  const w = W(), f = userFixtureToday(w); if (!f) return;
  const watch = location.search.includes('watch');
  prepNext(w);
  $app.classList.add('hidden');
  launchMatch({
    home: matchTeam(w.clubs[f.home], !watch && f.home === w.userClubId), away: matchTeam(w.clubs[f.away], !watch && f.away === w.userClubId),
    halfSeconds: w.settings.halfMinutes * 60, difficulty: w.settings.difficulty,
    onEnd: (r: MatchResult) => {
      $match.classList.add('hidden'); $app.classList.remove('hidden');
      let { hg, ag } = r; const events = r.events.slice();
      if (!r.finished) { const rest = simulateScore(w, f, rng, r.minute); hg += rest.hg; ag += rest.ag; events.push(...rest.events); }
      finalizeMatch(w, f, hg, ag, events, rng, { perf: r.perf, cards: r.cards, played: true, subs: r.subs });
      S.lastMatch = r.finished ? { fid: f.id, stats: r.stats } : null;
      addNews(w, 'result', `${w.clubs[f.home].name} ${hg}–${ag} ${w.clubs[f.away].name}`);
      simDay(w); save(); go('home', undefined, false); resultModal(f);
    },
  });
}

// ---------- actions ----------
type D = DOMStringMap;
const A: Record<string, (d: D) => void | Promise<void>> = {
  go: d => { S.stack = []; go(d.s!); },
  back: () => { const p = S.stack.pop(); if (p) go(p.screen, p.arg, false); },
  title: () => { S.w = null; S.stack = []; go('title', undefined, false); void refreshSlots(); },
  close: closeModal,
  newgame: d => { S.slot = +d.id!; S.pendingWorld = newWorld((Date.now() % 2147483647) | 0); S.newLeague = 0; go('new', undefined, false); },
  newleague: d => { S.newLeague = +d.id!; render(); },
  pickclub: d => {
    const w = S.pendingWorld!; w.userClubId = +d.id!; S.w = w; S.pendingWorld = null;
    makeFixtures(w); S.league = w.clubs[w.userClubId].leagueId; S.round = 0;
    addNews(w, 'info', `Welcome to ${w.clubs[w.userClubId].name}! The transfer window is open until 31 Aug and the season kicks off on 15 Aug.`);
    save(); S.stack = []; go('home', undefined, false);
  },
  load: async d => {
    try { const w = await loadWorld(+d.id!); if (!w) return toast('That save could not be found.', true); S.w = migrateWorld(w); S.slot = +d.id!; S.league = w.clubs[w.userClubId].leagueId; S.round = 0; S.stack = []; go('home', undefined, false); }
    catch { toast('Could not load the save.', true); }
  },
  delsave: d => confirmModal(`Delete save ${+d.id! + 1}? This cannot be undone.`, 'delsave2', +d.id!),
  delsave2: async d => { await deleteSave(+d.id!); closeModal(); await refreshSlots(); },
  import: d => { S.importSlot = +d.id!; (document.getElementById('importfile') as HTMLInputElement | null)?.click(); },
  export: () => { exportWorld(W()); toast('Save file downloaded.'); },
  club: d => go(+d.id! === W().userClubId ? 'squad' : 'club', +d.id!),
  player: d => go('player', +d.id!),
  manager: d => go('manager', +d.id!),
  league: d => { S.league = +d.id!; S.round = 0; render(); },
  ltab: d => { S.leagueTab = d.t!; render(); },
  round: d => { S.round = Math.max(1, Math.min((W().leagues[S.league].clubIds.length - 1) * 2, S.round + +d.d!)); render(); },
  mktab: d => { S.marketTab = d.t!; if (S.nav.screen !== 'market') { S.stack = []; go('market'); } else render(); },
  result: d => { const f = W().fixtures.find(x => x.id === +d.id!); if (f) resultModal(f); },
  // calendar
  advance: () => simUntil(w => !!userFixtureToday(w) || !nextUserFixture(w)),
  endseason: () => simUntil(() => false),
  simmatch: () => { const w = W(), f = userFixtureToday(w); if (!f) return; simDay(w); save(); render(); resultModal(f); },
  play: playMatch,
  simto: () => {
    const w = W(); const iso = (day: number) => { const dt = dateOf(w.season, day); return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; };
    modal(`<h3>Sim to date</h3><p class="muted">Every match up to that date is simulated, including your own (your saved lineup is used).</p>
      <div class="row"><input type="date" id="simdate" min="${iso(w.day + 1)}" max="${iso(SEASON_LENGTH)}" value="${iso(Math.min(SEASON_LENGTH, w.day + 28))}"><button class="btn primary" data-a="simto2">Simulate</button><button class="btn" data-a="close">Cancel</button></div>`);
  },
  simto2: () => {
    const w = W(); const v = (document.getElementById('simdate') as HTMLInputElement).value; if (!v) return;
    const [y, m, dd] = v.split('-').map(Number);
    const target = Math.round((new Date(y, m - 1, dd).getTime() - dateOf(w.season, 0).getTime()) / 86400000);
    if (target <= w.day) return toast('Pick a later date.', true);
    return simUntil(x => x.day >= target);
  },
  closereview: () => { W().pendingReview = null; closeModal(); save(); render(); },
  // lineup
  autolineup: () => { const c = me(); c.userEdited = false; if (!c.autoPick) c.autoPick = true; prepNext(W()); S.sel = null; save(); render(); toast("The coach has picked the team for the next match."); },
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
    else { list.splice(i, 1); save(); toast(`${name} think you're asking too much and have withdrawn their offer.`, true); }
    offersModal('p', p.id);
  },
  accept: d => {
    const w = W(); let r: Result;
    const kind = d.k === 'p' ? 'p' : 'm', o = offersFor(kind, +d.id!)[+d.i!];
    if (!o) return;
    if (kind === 'p') r = acceptOffer(w, w.players[+d.id!], o);
    else r = acceptManagerOffer(w, w.managers[+d.id!], o);
    closeModal(); if (r.ok) { save(); S.stack = []; go('squad', undefined, false); } report(r);
  },
  release: d => {
    const p = W().players[+d.id!], cost = releaseCost(W(), p);
    confirmModal(`Release <b>${p.name}</b>? You must pay off half of his remaining contract — <b>${money(cost)}</b> — from your transfer budget (${money(me().budget)} available).`, 'release2', p.id);
  },
  release2: d => { const r = releasePlayer(W(), W().players[+d.id!]); closeModal(); if (r.ok) { save(); S.stack = []; go('squad', undefined, false); } report(r); },
  mrelease: () => {
    const m = managerOf(W(), me());
    confirmModal(`Sack <b>${m?.name}</b>? His compensation of <b>${money(m ? managerPayoff(m) : 0)}</b> comes out of your transfer budget, and without a manager your team plays worse until you hire one.`, 'mrelease2');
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
  if (c === 'q') S.f.q = el.value;
  if (c === 'pos') S.f.pos = el.value;
  if (c === 'sort') S.f.sort = el.value;
  if (c === 'free') S.f.free = (el as HTMLInputElement).checked;
  if (c === 'afford') S.f.afford = (el as HTMLInputElement).checked;
  const list = document.getElementById('mk-list'); if (list) list.innerHTML = marketList();
}
document.addEventListener('input', onInput);

// expose a few things for debugging in the console
Object.assign(window as unknown as Record<string, unknown>, { __pp: S, __ppRng: Rng });
document.addEventListener('change', async e => {
  const el = e.target as HTMLInputElement;
  if (el.id !== 'importfile' || !el.files?.length) return;
  try {
    const w = migrateWorld(await readSaveFile(el.files[0]));
    await saveWorld(S.importSlot, w);
    toast(`Imported ${w.clubs[w.userClubId].name} into save ${S.importSlot + 1}.`);
    await refreshSlots();
  } catch (err) { toast(err instanceof Error ? err.message : 'Could not import that file.', true); }
  el.value = '';
});
render();
void refreshSlots();
