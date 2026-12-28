// Club-management screens: home, club pages (squad, history, records, alumni), lineup, player, manager, market, settings.
import {
  FORMATIONS, FORMATION_NAMES, POS_GROUP, POS_ORDER, absDay, contractText, expectText, fitnessOf, getLineup, isAvailable, managerOf,
  managerEffect, moraleLabel, moraleOf, money, ordinal, posFit, seasonLabel, shortDate, squadOf, styleFit, teamStrength, windowOpen, zones,
} from '../game/core';
import { fitLabel, roomLabel } from '../game/managers';
import { compById, compStatus, importance } from '../game/comps';
import { avgRating, growthRate, levelCost, nextUserFixture, standings, userFixtureToday } from '../game/season';
import {
  REINVEST, interestCtx, managerCompensation, managerPayoff, playerInterest, releaseCost, wageBill, wageRoom, yearsLeft, type Interest, type InterestCtx,
} from '../game/transfers';
import type { Club, Fixture, Manager, Player, World } from '../game/types';
import {
  S, W, clubLink, compTag, fitBadge, fixtureRow, formBadge, kitName, me, moraleBadge, prepNext, roundLabel, scoreText, statusTag, watchBtn,
} from './ctx';
import { attrColor, esc, flag, icon, jersey, ovr, posTag, resBadge, seg, stars, textOn } from './kit';

// ---------- league table ----------
export function zoneClass(w: World, leagueId: number, i: number, n: number): string {
  const lg = w.leagues[leagueId];
  if (lg.kind !== 'pro') return '';
  const z = zones(w, lg), p = i + 1;
  if (lg.tier === 1) {
    const ucl = lg.nat === 'FRA' ? 3 : 4;
    if (p === 1) return 'z-champ';
    if (p <= ucl) return 'z-ucl';
    if (p <= ucl + 2) return 'z-uel';
    if (p === ucl + 3) return 'z-uecl';
  } else {
    if (p === 1) return 'z-champ';
    if (p <= z.up) return 'z-up';
    if (z.poTo && p >= z.poFrom && p <= z.poTo) return 'z-po';
  }
  if (z.down && p > n - z.down) return 'z-down';
  if (z.downPo && p > n - z.down - z.downPo) return 'z-dpo';
  return '';
}
export function zoneLegend(w: World, leagueId: number): string {
  const lg = w.leagues[leagueId], z = zones(w, lg);
  const items: [string, string][] = [['var(--yellow)', 'Champions']];
  if (lg.tier === 1) items.push(['var(--blue)', 'Champions Cup'], ['var(--orange)', 'Continental Cup'], ['var(--purple)', 'Conference Cup']);
  else {
    if (z.up > 1) items.push(['var(--green)', `Promoted (top ${z.up})`]);
    if (z.poTo) items.push(['var(--blue)', z.poFrom === z.poTo ? `${ordinal(z.poFrom)}: promotion play-off` : `${ordinal(z.poFrom)}–${ordinal(z.poTo)}: play-offs`]);
  }
  if (z.downPo) items.push(['var(--orange)', z.downPo === 1 ? 'Relegation play-off' : 'Relegation play-out']);
  if (z.down) items.push(['var(--red)', `Relegated (bottom ${z.down})`]);
  return `<div class="legend">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}${lg.tier === 1 ? '<span>European places also depend on the cup winners.</span>' : ''}</div>`;
}
export function tableHtml(leagueId: number, only?: number[]): string {
  const w = W(), st = standings(w, leagueId), n = st.length;
  const rows = st.map((s, i) => ({ s, i })).filter(r => !only || only.includes(r.i));
  return `<div class="scroll"><table><tr><th>#</th><th>Club</th><th class="num">P</th><th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">GF</th><th class="num">GA</th><th class="num">GD</th><th class="num">Pts</th><th>Form</th></tr>
    ${rows.map(({ s, i }) => `<tr class="click ${s.clubId === w.userClubId ? 'me' : ''} ${zoneClass(w, leagueId, i, n)}" data-a="club" data-id="${s.clubId}">
      <td>${i + 1}</td><td>${jersey(w.clubs[s.clubId], 18)} ${esc(w.clubs[s.clubId].name)}</td><td class="num">${s.p}</td><td class="num">${s.w}</td><td class="num">${s.d}</td><td class="num">${s.l}</td>
      <td class="num">${s.gf}</td><td class="num">${s.ga}</td><td class="num">${s.gd > 0 ? '+' : ''}${s.gd}</td><td class="num"><b>${s.pts}</b></td>
      <td class="form">${s.form.map(f => `<i class="${f}">${f}</i>`).join('')}</td></tr>`).join('')}</table></div>`;
}

export const userComps = (w: World) => w.comps.filter(c => compStatus(w, c, w.userClubId) != null);

export { compStatus };

// ---------- home ----------
function nextMatchCard(w: World, c: Club): string {
  const today = userFixtureToday(w), next = today ?? nextUserFixture(w);
  if (!next) {
    return `<h3>Season complete</h3><p>All of your ${seasonLabel(w.season)} matches have been played. The rest of the football world still has a few games to finish.</p>
      <div class="row"><button class="btn primary big" data-a="endseason">Finish the season</button></div>`;
  }
  prepNext(w);
  const h = w.clubs[next.home], a = w.clubs[next.away];
  const hs = teamStrength(w, h, getLineup(w, h)), as = teamStrength(w, a, getLineup(w, a));
  const out = squadOf(w, c.id).filter(p => !isAvailable(w, p));
  const days = next.day - w.day;
  const comp = next.comp ? compById(w, next.comp) : null;
  let mid = 'VS';
  if (next.leg === 2 && comp) {
    const tie = comp.ties.find(t => t.id === next.tie), f1 = tie && w.fixtures.find(f => f.id === tie.fx[0]);
    if (f1?.played) mid = `VS<small>1st leg ${f1.home === next.home ? `${f1.hg}–${f1.ag}` : `${f1.ag}–${f1.hg}`}</small>`;
  }
  const imp = importance(w, next, c.id);
  return `<div class="compline">${compTag(w, next)} ${esc(comp ? comp.name : w.leagues[next.leagueId].name).toUpperCase()} · ${esc(roundLabel(w, next)).toUpperCase()}${next.neutral ? ' · NEUTRAL VENUE' : ''}</div>
    <div class="vs"><div class="team">${jersey(h, 64)}<br>${esc(h.name)}<br><span class="muted small">Team rating ${Math.round(hs.ovr)}</span></div><div class="mid">${mid}</div>
    <div class="team">${jersey(a, 64)}<br>${esc(a.name)}<br><span class="muted small">Team rating ${Math.round(as.ovr)}</span></div></div>
    ${c.plan ? `<div class="plan"><b>Coach's plan · ${c.plan.formation}</b> — ${esc(c.plan.notes[0] ?? '')}${imp < 0.9 ? ' <span class="gold">He may rest a few regulars.</span>' : ''} <a href="#" data-a="go" data-s="lineup">See the lineup</a>
      ${out.length ? `<br><span class="red">Unavailable: ${out.map(p => `${esc(p.name)}${statusTag(p)}`).join(', ')}</span>` : ''}</div>` : ''}
    <div class="row" style="justify-content:center">${today
      ? `<button class="btn primary big" data-a="play">▶ Play match</button><button class="btn" data-a="simmatch">Sim match</button><button class="btn" data-a="go" data-s="lineup">Edit lineup</button>`
      : `<button class="btn primary big" data-a="advance">Advance ${days} day${days === 1 ? '' : 's'}</button>`}
      <button class="btn" data-a="simto">Sim to date…</button></div>
    <p class="muted small center" style="margin:10px 0 0">${shortDate(w.season, next.day)}${next.comp ? '' : ` · ${next.home === c.id ? 'Home' : 'Away'}`}</p>`;
}
export function homeScreen(): string {
  const w = W(), c = me();
  const st = standings(w, c.leagueId); const pos = st.findIndex(s => s.clubId === c.id);
  const from = Math.max(0, Math.min(st.length - 7, pos - 3));
  const mine = w.fixtures.filter(f => f.home === c.id || f.away === c.id);
  const res = mine.filter(f => f.played).sort((a, b) => b.day - a.day).slice(0, 5);
  const upcoming = mine.filter(f => !f.played).sort((a, b) => a.day - b.day).slice(1, 6);
  const m = managerOf(w, c), sq = squadOf(w, c.id);
  const expiring = sq.filter(p => yearsLeft(w, p) <= 0);
  const comps = userComps(w);
  const oppRow = (f: Fixture) => {
    const home = f.home === c.id, o = w.clubs[home ? f.away : f.home];
    const gf = home ? f.hg : f.ag, ga = home ? f.ag : f.hg;
    return `<div class="row ${f.played ? 'click' : ''}" style="padding:4px 0;flex-wrap:nowrap" ${f.played ? `data-a="result" data-id="${f.id}"` : ''}>
      <span class="muted small" style="min-width:86px">${shortDate(w.season, f.day)}</span>${compTag(w, f)}<span class="muted small" style="min-width:14px">${f.neutral ? 'N' : home ? 'H' : 'A'}</span>
      <span class="grow">${jersey(o, 18)} ${esc(o.name)}</span>${f.played ? `${resBadge(gf, ga)} <b>${gf}–${ga}</b>${f.pens ? ` <span class="muted small">(${home ? f.pens[0] : f.pens[1]}–${home ? f.pens[1] : f.pens[0]} p)</span>` : f.aet ? ' <span class="muted small">aet</span>' : ''}` : ''}</div>`;
  };
  return `<div class="grid2"><div>
    <div class="panel"><div class="ph"><h3 class="grow">${userFixtureToday(w) ? 'Match day!' : 'Next match'}</h3></div>${nextMatchCard(w, c)}</div>
    ${bidsPanel(w)}
    <div class="panel"><h3>Board</h3><p style="margin:0 0 6px">The board expects you to <b>${expectText(w, c)}</b> <span class="muted">(${ordinal(c.expect)})</span>.</p>
      <p class="muted small" style="margin:0">Next season's budgets depend on where you finish compared with this target. Prize money from cups and Europe adds to your budget, and only ${REINVEST * 100}% of sale fees can be reinvested.</p>
      ${expiring.length ? `<p style="margin:10px 0 0"><span class="red">⚠ ${expiring.length} contract${expiring.length > 1 ? 's expire' : ' expires'} this summer:</span> ${expiring.map(p => `<a href="#" data-a="player" data-id="${p.id}">${esc(p.name)}</a>`).join(', ')}.</p>` : ''}</div>
    <div class="panel"><div class="ph"><h3 class="grow">${esc(w.leagues[c.leagueId].name)}</h3><button class="btn small" data-a="go" data-s="league">Full table</button></div>${tableHtml(c.leagueId, [...Array(7)].map((_, i) => from + i))}</div>
    </div><div>
    <div class="panel"><h3>Club</h3><div class="kv"><div><small>Position</small><b>${ordinal(pos + 1)}</b></div><div><small>Squad</small><b>${sq.length}</b></div>
      <div><small>Manager</small><b style="font-size:15px">${m ? `<a href="#" data-a="manager" data-id="${m.id}">${esc(m.name)}</a>` : '<span class="red">None!</span>'}</b></div>
      <div><small>Dressing room</small>${m ? tagOf(roomLabel(m.room ?? 60)) : '<span class="muted">—</span>'}</div><div><small>Trophies</small><b>${icon('trophy', 14)} ${c.trophies.length}</b></div>
      <div><small>Fitness</small><b>${Math.round(sq.reduce((s, p) => s + fitnessOf(p), 0) / Math.max(1, sq.length))}%</b></div><div><small>Morale</small><b>${moraleLabel(sq.reduce((s, p) => s + moraleOf(p), 0) / Math.max(1, sq.length)).label}</b></div></div></div>
    ${comps.length ? `<div class="panel"><h3>Competitions</h3><div class="status-box">${comps.map(cp => `<div data-a="comp" data-t="${cp.id}">${compTag(w, { comp: cp.id })}<b>${esc(cp.name)}</b><span class="muted grow" style="text-align:right">${esc(compStatus(w, cp, c.id) ?? '')}</span></div>`).join('')}</div></div>` : ''}
    <div class="panel"><div class="ph"><h3 class="grow">Coming up</h3><button class="btn small" data-a="go" data-s="fixtures">All fixtures</button></div>${upcoming.map(oppRow).join('') || '<span class="muted">Nothing else scheduled.</span>'}</div>
    <div class="panel"><h3>Recent results</h3>${res.map(oppRow).join('') || '<span class="muted">No matches played yet.</span>'}</div>
    <div class="panel"><h3>News</h3><div class="news">${w.news.slice(0, 50).map(n => `<div><small>${shortDate(n.season, n.day)}</small>${n.kind === 'award' ? icon('trophy', 12) + ' ' : n.kind === 'transfer' ? icon('coin', 11) + ' ' : ''}${n.text}</div>`).join('') || '<span class="muted">Nothing yet.</span>'}</div></div>
    </div></div>`;
}

// ---------- player lists ----------
const interestTag = (i: Interest) => `<span class="int ${i.tone}" title="Interest ${i.total}/100">${i.label}</span>`;
const gain = (p: Player) => { const g = p.ovr - (p.cur.ovr0 ?? p.ovr); return g > 0 ? ` <span class="green" title="This season">+${g}</span>` : g < 0 ? ` <span class="red" title="This season">${g}</span>` : ''; };
function contractCell(p: Player): string {
  if (p.clubId == null) return '<span class="muted">—</span>';
  const yl = yearsLeft(W(), p);
  return `<span class="${yl <= 0 ? 'red' : yl === 1 ? 'gold' : ''}">${contractText(p.contractEnd)}</span>`;
}
const allApps = (p: Player) => p.cur.apps + (p.cur.capps ?? 0);
const allGoals = (p: Player) => p.cur.goals + (p.cur.cgoals ?? 0);
const allAssists = (p: Player) => p.cur.assists + (p.cur.cassists ?? 0);
/** mine = your squad (contracts, growth); other/market = scouting view (interest in joining you). */
export function playerRows(ps: Player[], mode: 'mine' | 'other' | 'market' | 'watch'): string {
  const w = W();
  const ctx: InterestCtx | null = mode === 'mine' ? null : interestCtx(w, w.userClubId);
  const showClub = mode === 'market' || mode === 'watch';
  return `<div class="scroll"><table><tr><th>#</th><th>Name</th><th>Pos</th><th class="num">Age</th><th>Nat</th><th>OVR</th><th>POT</th>${showClub ? '<th>Club</th>' : ''}
    <th class="num">Value</th><th class="num">Wage</th><th>${mode === 'mine' ? 'Contract' : 'Interest'}</th><th>Form</th>${mode === 'mine' ? '<th>Fitness</th><th>Morale</th>' : ''}<th class="num" title="All competitions">Apps</th><th class="num">G</th><th class="num">A</th><th class="num" title="League average rating">Rat</th>${mode === 'watch' ? '<th></th>' : ''}</tr>
    ${ps.map(p => `<tr class="click" data-a="player" data-id="${p.id}"><td class="muted">${p.num || '-'}</td><td><b>${esc(p.name)}</b>${p.academy === p.clubId && p.clubId != null ? ` <span title="Academy graduate">${icon('grad', 12)}</span>` : ''}${statusTag(p)} <span class="muted small">${esc(p.role)}</span></td><td>${posTag(p.pos)}</td><td class="num">${p.age}</td><td>${flag(p.nat)}</td><td>${ovr(p.ovr)}${gain(p)}</td><td>${ovr(p.pot)}</td>
      ${showClub ? `<td>${p.clubId == null ? '<span class="green">Free agent</span>' : `${jersey(w.clubs[p.clubId], 16)} ${esc(w.clubs[p.clubId].short)}`}</td>` : ''}
      <td class="num">${money(p.value)}</td><td class="num">${money(p.wage)}</td><td>${ctx ? (p.clubId === w.userClubId ? '<span class="muted">Yours</span>' : interestTag(playerInterest(w, p, ctx))) : contractCell(p)}</td><td>${formBadge(p)}</td>${mode === 'mine' ? `<td>${fitBadge(p)}</td><td>${moraleBadge(p)}</td>` : ''}
      <td class="num">${allApps(p)}</td><td class="num">${allGoals(p)}</td><td class="num">${allAssists(p)}</td><td class="num">${p.cur.apps ? avgRating(p).toFixed(2) : '-'}</td>${mode === 'watch' ? `<td>${watchBtn(p.id)}</td>` : ''}</tr>`).join('')}</table></div>`;
}

// ---------- club pages ----------
export interface AllTime { id: number; name: string; pos: Player['pos']; apps: number; goals: number; assists: number; cs: number; first: number; last: number; academy: boolean; current: boolean; trophies: number }
/** A club's all-time record per player: banked seasons plus the current season for today's squad. */
export function allTime(w: World, c: Club): AllTime[] {
  const out = new Map<number, AllTime>();
  for (const [k, l] of Object.entries(c.ledger ?? {})) {
    out.set(+k, { id: +k, name: l.name, pos: l.pos, apps: l.apps, goals: l.goals, assists: l.assists, cs: l.cs, first: l.first, last: l.last, academy: !!l.academy, current: false, trophies: l.trophies });
  }
  for (const p of squadOf(w, c.id)) {
    const e = out.get(p.id) ?? { id: p.id, name: p.name, pos: p.pos, apps: 0, goals: 0, assists: 0, cs: 0, first: w.season, last: w.season, academy: p.academy === c.id, current: true, trophies: 0 };
    e.apps += allApps(p); e.goals += allGoals(p); e.assists += allAssists(p); e.cs += p.cur.cs; e.current = true; e.last = w.season; e.pos = p.pos;
    if (p.academy === c.id) e.academy = true;
    out.set(p.id, e);
  }
  return [...out.values()];
}
function clubHeader(w: World, c: Club): string {
  const lg = w.leagues[c.leagueId], m = managerOf(w, c), sq = squadOf(w, c.id), mine = c.id === w.userClubId;
  const tabs: [string, string][] = [['squad', 'Squad'], ['history', 'History'], ['records', 'Records'], ['alumni', 'Alumni']];
  return `<div class="panel"><div class="row">${jersey(c, 64)}<div class="grow"><h2 style="margin:0 0 6px">${esc(c.name)}</h2>${stars(c.rep)} <span class="muted">· ${esc(lg.name)}${lg.kind === 'pro' ? ` (tier ${lg.tier})` : ''}${sq.length ? ` · ${sq.length} players · avg age ${(sq.reduce((s, p) => s + p.age, 0) / sq.length).toFixed(1)}` : ''}</span>
      <br><span class="muted small">Manager: ${m ? `<a href="#" data-a="manager" data-id="${m.id}">${esc(m.name)}</a> (${m.rating}, ${m.formation}, ${m.style})` : 'none'}${c.culture ? ` · Club philosophy: <b style="text-transform:capitalize">${c.culture}</b>` : ''}</span></div>
      <span class="trophy" title="Trophies won during your career">${icon('trophy', 14)} ${c.trophies.length}</span>
      <span class="trophy" title="League titles before your career began">${icon('star', 12)} ${c.titles} historic titles</span>
      <span class="trophy" title="How attractive the city is to players">City appeal ${c.appeal}</span></div>
    ${mine ? `<div class="kv" style="margin-top:12px"><div><small>Transfer budget</small><b class="gold">${money(c.budget)}</b></div><div><small>Wage bill</small><b>${money(wageBill(w, c.id))}</b></div>
      <div><small>Wage budget</small><b>${money(c.wageBudget)}</b></div><div><small>Wage room</small><b class="${wageRoom(w, c.id) > 0 ? 'green' : 'red'}">${money(Math.max(0, wageRoom(w, c.id)))}/wk</b></div></div>` : ''}</div>
    <div class="tabs">${tabs.map(([k, t]) => `<button class="btn ${S.clubTab === k ? 'on' : ''}" data-a="ctab" data-t="${k}">${t}</button>`).join('')}</div>`;
}
export function clubScreen(clubId: number): string {
  const w = W(), c = w.clubs[clubId];
  const tab = S.clubTab;
  let body: string;
  if (tab === 'history') body = clubHistory(w, c);
  else if (tab === 'records') body = clubRecords(w, c);
  else if (tab === 'alumni') body = clubAlumni(w, c);
  else {
    const m = managerOf(w, c), sq = squadOf(w, clubId), mine = clubId === w.userClubId;
    body = c.squadless ? `<div class="panel"><p>${esc(c.name)} are a non-league side. They only appear in the cups, so their squad isn't tracked.</p></div>`
      : `<div class="panel"><h3>Manager</h3>${m ? `<div class="row click" data-a="manager" data-id="${m.id}" style="cursor:pointer">${ovr(m.rating)} <b>${esc(m.name)}</b> ${flag(m.nat)} <span class="muted">· Age ${m.age} · ${m.formation} · ${m.style} · ${money(m.wage)}/wk · ${m.cur.w}W ${m.cur.d}D ${m.cur.l}L</span><button class="btn small right">View</button></div>`
        : `<span class="red">No manager.</span> ${mine ? '<button class="btn small gold" data-a="mktab" data-t="managers">Find a manager</button>' : ''}`}</div>
      <div class="panel"><h3>Players</h3>${playerRows(sq.slice().sort((a, b) => POS_ORDER.indexOf(a.pos) - POS_ORDER.indexOf(b.pos) || b.ovr - a.ovr), mine ? 'mine' : 'other')}</div>`;
  }
  return clubHeader(w, c) + body;
}
function clubHistory(w: World, c: Club): string {
  const groups = new Map<string, number[]>();
  for (const t of c.trophies) groups.set(t.title, [...(groups.get(t.title) ?? []), t.season]);
  const cabinet = groups.size ? `<div class="cabinet">${[...groups.entries()].sort((a, b) => b[1].length - a[1].length).map(([title, ss]) => `<div>${icon('trophy', 34)}<span class="n">×${ss.length}</span><b>${esc(title)}</b><span class="muted small">${ss.map(seasonLabel).join(', ')}</span></div>`).join('')}</div>`
    : '<p class="muted">No trophies won yet during your career.</p>';
  const past = (c.past ?? []).slice().reverse();
  const curPos = w.leagues[c.leagueId].kind === 'pro' ? standings(w, c.leagueId).findIndex(s => s.clubId === c.id) + 1 : 0;
  // a block chart of league finishes: taller = higher up the pyramid
  const score = (lid: number, pos: number) => { const lg = w.leagues[lid]; return lg ? Math.max(1, Math.round((5 - lg.tier) * 6 + (lg.clubIds.length - pos + 1) / lg.clubIds.length * 6)) : 1; };
  const seasons = (c.past ?? []).slice(-14);
  const chart = seasons.length > 1 ? `<div class="chart">${seasons.map(s => `<div class="col" title="${seasonLabel(s.season)}: ${ordinal(s.pos)} in ${esc(w.leagues[s.leagueId]?.name ?? '')}"><span>${s.pos}</span>${'<i></i>'.repeat(Math.min(14, Math.round(score(s.leagueId, s.pos) / 2)))}</div>`).join('')}</div>
    <div class="chart-x">${seasons.map(s => `<span>${String(s.season % 100).padStart(2, '0')}</span>`).join('')}</div><p class="muted small">Taller columns = higher up the league pyramid. The number is the final position.</p>` : '';
  return `<div class="grid2"><div>
    <div class="panel"><h3>Trophy cabinet</h3>${cabinet}${c.titles ? `<p class="muted small" style="margin:12px 0 0">Plus ${c.titles} league title${c.titles > 1 ? 's' : ''} before your career began.</p>` : ''}</div>
    ${chart ? `<div class="panel"><h3>League finishes</h3>${chart}</div>` : ''}</div>
    <div><div class="panel"><h3>Season by season</h3><div class="scroll"><table><tr><th>Season</th><th>Division</th><th class="num">Pos</th><th>Notes</th></tr>
      ${curPos ? `<tr class="me"><td>${seasonLabel(w.season)}</td><td>${esc(w.leagues[c.leagueId].name)}</td><td class="num">${ordinal(curPos)}</td><td class="muted">In progress</td></tr>` : ''}
      ${past.map(s => {
        const won = c.trophies.filter(t => t.season === s.season).map(t => t.title);
        return `<tr><td>${seasonLabel(s.season)}</td><td>${esc(w.leagues[s.leagueId]?.name ?? '?')}</td><td class="num">${s.pos ? ordinal(s.pos) : '—'}</td><td>${s.note ? `<span class="${/Relegated/.test(s.note) ? 'red' : /Promoted|Champions/.test(s.note) ? 'green' : ''}">${esc(s.note)}</span> ` : ''}${won.map(t => `<span class="gold">${icon('trophy', 11)} ${esc(t)}</span>`).join(' ')}</td></tr>`;
      }).join('') || '<tr><td colspan="4" class="muted" style="white-space:normal">The club\'s history starts at the end of your first season.</td></tr>'}</table></div></div></div></div>`;
}
function topList(w: World, rows: AllTime[], key: 'apps' | 'goals' | 'assists' | 'cs', title: string): string {
  const list = rows.filter(r => r[key] > 0 && (key !== 'cs' || r.pos === 'GK')).sort((a, b) => b[key] - a[key] || b.apps - a.apps).slice(0, 10);
  const max = Math.max(1, ...list.map(r => r[key]));
  return `<div class="panel"><h3>${title}</h3>${list.length ? `<table>${list.map((r, i) => `<tr class="${w.players[r.id] ? 'click' : ''}" ${w.players[r.id] ? `data-a="player" data-id="${r.id}"` : ''}>
    <td class="muted">${i + 1}</td><td>${r.current ? `<b>${esc(r.name)}</b>` : esc(r.name)}${r.academy ? ` <span title="Academy graduate">${icon('grad', 11)}</span>` : ''} <span class="muted small">${seasonLabel(r.first).slice(0, 4)}–${r.current ? 'now' : String(r.last + 1)}</span></td>
    <td style="width:38%">${seg(r[key], max, 16, 'var(--yellow)')}</td><td class="num"><b>${r[key]}</b></td></tr>`).join('')}</table>` : '<p class="muted">No records yet.</p>'}</div>`;
}
function clubRecords(w: World, c: Club): string {
  const rec = c.records ?? {}, rows = allTime(w, c);
  const res = (r?: { gf: number; ga: number; opp: number; season: number; comp: string }) => (r ? `<b>${r.gf}–${r.ga}</b> v ${esc(w.clubs[r.opp]?.name ?? '?')} <span class="muted small">(${esc(r.comp)}, ${seasonLabel(r.season)})</span>` : '<span class="muted">—</span>');
  const deal = (d?: { pid: number; name: string; fee: number; season: number; club: number | null }, dir = 'from') => (d ? `<b>${money(d.fee)}</b> · ${w.players[d.pid] ? `<a href="#" data-a="player" data-id="${d.pid}">${esc(d.name)}</a>` : esc(d.name)} <span class="muted small">${dir} ${esc(w.clubs[d.club ?? -1]?.name ?? '?')}, ${seasonLabel(d.season)}</span>` : '<span class="muted">—</span>');
  return `<div class="panel"><h3>Club records <span class="muted small">(since ${seasonLabel(w.history[0]?.season ?? w.season)})</span></h3><div class="kv" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr))">
      <div><small>Biggest win</small>${res(rec.bigWin)}</div><div><small>Heaviest defeat</small>${res(rec.bigLoss)}</div>
      <div><small>Record signing</small>${deal(rec.buy, 'from')}</div><div><small>Record sale</small>${deal(rec.sale, 'to')}</div></div></div>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(360px,1fr))">${topList(w, rows, 'apps', 'Most appearances')}${topList(w, rows, 'goals', 'Top scorers')}${topList(w, rows, 'assists', 'Most assists')}${topList(w, rows, 'cs', 'Most clean sheets')}</div>
    <p class="muted small">All competitions. Records start when your career began; current players include this season's games.</p>`;
}
function clubAlumni(w: World, c: Club): string {
  const rows = allTime(w, c).filter(r => !r.current).sort((a, b) => b.apps - a.apps).slice(0, 60);
  const now = (id: number) => {
    const p = w.players[id];
    if (p) return p.clubId == null ? '<span class="muted">Free agent</span>' : `${jersey(w.clubs[p.clubId], 16)} ${esc(w.clubs[p.clubId].name)} <span class="muted small">(${p.age}, ${p.ovr})</span>`;
    const r = w.retired?.[id];
    return r ? `<span class="muted">Retired ${seasonLabel(r.season).slice(0, 4)}, aged ${r.age}</span>` : '<span class="muted">Retired</span>';
  };
  return `<div class="panel"><h3>Former players</h3><p class="muted small" style="margin:0 0 10px">Everyone who played for ${esc(c.name)} since your career began, and where they are now. ${icon('grad', 11)} = academy graduate. Watch a player to follow his career.</p>
    ${rows.length ? `<div class="scroll"><table><tr><th>Name</th><th>Pos</th><th>Years</th><th class="num">Apps</th><th class="num">G</th><th class="num">A</th><th>Now</th><th></th></tr>
      ${rows.map(r => `<tr class="${w.players[r.id] ? 'click' : ''}" ${w.players[r.id] ? `data-a="player" data-id="${r.id}"` : ''}><td><b>${esc(r.name)}</b>${r.academy ? ` ${icon('grad', 11)}` : ''}</td><td>${posTag(r.pos)}</td>
        <td>${seasonLabel(r.first).slice(0, 4)}–${r.last + 1}</td><td class="num">${r.apps}</td><td class="num">${r.goals}</td><td class="num">${r.assists}</td><td>${now(r.id)}</td><td>${w.players[r.id] ? watchBtn(r.id) : ''}</td></tr>`).join('')}</table></div>`
      : '<p class="muted">No former players yet. Players who leave or retire will be listed here.</p>'}</div>`;
}

// ---------- lineup ----------
export function lineupScreen(): string {
  const w = W(), c = me();
  const nf = prepNext(w);
  const opp = nf ? w.clubs[nf.home === c.id ? nf.away : nf.home] : null;
  const lu = getLineup(w, c), slots = FORMATIONS[lu.formation], sq = squadOf(w, c.id);
  const inXI = new Set(lu.starters), onBench = new Set(lu.bench);
  const res = sq.filter(p => !inXI.has(p.id) && !onBench.has(p.id) && isAvailable(w, p));
  const out = sq.filter(p => !isAvailable(w, p));
  const st = teamStrength(w, c, lu), m = managerOf(w, c);
  const li = (p: Player, tok: string) => `<div class="li ${S.sel === tok ? 'sel' : ''}" data-a="pickslot" data-t="${tok}">${posTag(p.pos)} ${ovr(p.ovr)} <span class="grow">${esc(p.name)}</span>${formBadge(p)}${fitBadge(p)}<span class="muted">${p.age}y</span></div>`;
  const plan = c.plan;
  return `<div class="grid2"><div>
    <div class="panel"><div class="ph"><h3 class="grow">Starting XI${opp ? ` <span class="muted">vs ${esc(opp.name)}</span>` : ''}</h3>
      <select data-c="formation">${FORMATION_NAMES.map(f => `<option ${f === lu.formation ? 'selected' : ''}>${f}</option>`).join('')}</select>
      <button class="btn small gold" data-a="autolineup">Coach's pick</button></div>
      ${nf ? `<p class="muted small" style="margin:0 0 8px">${compTag(w, nf)} ${esc(roundLabel(w, nf))} · ${shortDate(w.season, nf.day)}</p>` : ''}
      <label class="row" style="margin:6px 0 4px;gap:8px"><input type="checkbox" data-c="autopick" ${c.autoPick ? 'checked' : ''}> Let the coach pick the team before every match</label>
      <p class="muted small" style="margin:0 0 10px">Click a player, then another to swap them. ${c.autoPick ? 'Your changes apply to the next match only; after that the coach picks again.' : 'Coach selection is off: your lineup is kept from match to match (unavailable players are replaced automatically).'}</p>
      <div class="pitch">${lu.starters.map((id, i) => {
        const p = w.players[id], s = slots[i]; if (!p || !s) return '';
        const fit = posFit(p.pos, s.pos); const tok = 's:' + i;
        const gk = p.pos === 'GK' && s.pos === 'GK';
        return `<div class="chip ${S.sel === tok ? 'sel' : ''} ${fit < 0.85 ? 'bad' : ''}" style="left:${9 + s.x * 84}%;top:${8 + s.y * 84}%" data-a="pickslot" data-t="${tok}">
          <div class="dot" style="background:${gk ? '#f59e0b' : c.colors[0]};color:${gk ? '#080b1f' : textOn(c.colors[0])}">${Math.round(p.ovr * fit)}</div><div class="nm"><b>${s.pos}</b> ${esc(p.name.split(' ').slice(-1)[0])}</div><div class="fitbar"><i style="width:${Math.round(fitnessOf(p))}%;background:${fitnessOf(p) >= 90 ? 'var(--green)' : fitnessOf(p) >= 78 ? 'var(--yellow)' : 'var(--red)'}"></i></div></div>`;
      }).join('')}</div>
      <div class="kv" style="margin-top:16px"><div><small>Attack</small><b>${Math.round(st.att)}</b></div><div><small>Midfield</small><b>${Math.round(st.mid)}</b></div><div><small>Defence</small><b>${Math.round(st.def)}</b></div><div><small>Team rating</small><b>${Math.round(st.ovr)}</b></div></div></div>
    ${plan ? `<div class="panel"><h3>${c.autoPick && !c.userEdited ? `${m ? esc(m.name) : 'The coach'}'s plan` : 'Team selection'}${opp ? ` vs ${esc(opp.name)}` : ''}</h3>
      <ul class="notes">${plan.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>
      ${plan.missing.length ? `<p class="red" style="margin:6px 0 0">Missing from his best XI: ${plan.missing.map(esc).join(', ')}</p>` : ''}
      <p class="muted small" style="margin:8px 0 0">The coach weighs form, fitness, the opponent's attack, defence, pace and physicality, ${m ? `his own ${m.style} style` : 'his style'} and how important the match is (he rests regulars in early cup rounds).</p></div>` : ''}
    </div><div>
    <div class="panel"><h3>Bench</h3>${lu.bench.map((id, i) => (w.players[id] ? li(w.players[id], 'b:' + i) : '')).join('')}</div>
    <div class="panel"><h3>Reserves</h3>${res.map(p => li(p, 'r:' + p.id)).join('') || '<span class="muted">None</span>'}</div>
    ${out.length ? `<div class="panel"><h3>Unavailable</h3>${out.map(p => `<div class="li" style="cursor:default;opacity:.75">${posTag(p.pos)} ${ovr(p.ovr)} <span class="grow">${esc(p.name)}</span>${statusTag(p)}</div>`).join('')}</div>` : ''}
    </div></div>`;
}

// ---------- player ----------
function interestPanel(i: Interest): string {
  const col = (s: number) => (s >= 65 ? 'var(--green)' : s >= 40 ? 'var(--blue)' : 'var(--red)');
  return `<div class="panel"><h3>Interest in joining you</h3><div class="row" style="margin-bottom:8px">${interestTag(i)} <b>${i.total}/100</b></div>
    ${i.factors.map(f => `<div class="attr"><span>${f.label}</span>${seg(f.score, 100, 20, col(f.score))}<b>${Math.round(f.score)}</b></div>`).join('')}
    ${i.notes.length ? `<p class="muted small" style="margin:8px 0 0">${i.notes.map(esc).join(' · ')}</p>` : ''}
    <p class="muted small" style="margin:6px 0 0">The less interested a player is, the higher the wages he'll demand. Below 25 he won't talk to you at all.</p></div>`;
}
export function trophiesHtml(tr: { season: number; title: string }[]): string {
  return tr.length ? tr.slice().reverse().map(t => `<span class="trophy">${icon(/Player|Scorer|Season|Assist|Glove|Young|Manager/.test(t.title) ? 'medal' : 'trophy', 13)} ${esc(t.title)} <span class="muted">${seasonLabel(t.season)}</span></span>`).join('') : '<span class="muted">No trophies yet.</span>';
}
export function playerScreen(id: number): string {
  const w = W(), p = w.players[id];
  if (!p) {
    const r = w.retired?.[id];
    return `<div class="panel">${r ? `<h2>${esc(r.name)}</h2><p>Retired in ${seasonLabel(r.season)} at the age of ${r.age}${r.clubId != null ? `, last playing for ${clubLink(r.clubId)}` : ''}.</p>` : 'This player has retired.'}</div>`;
  }
  const c = p.clubId != null ? w.clubs[p.clubId] : null;
  const mine = p.clubId === w.userClubId;
  const names: [keyof Player['attrs'], string][] = [['pac', 'Pace'], ['sho', 'Shooting'], ['pas', 'Passing'], ['dri', 'Dribbling'], ['def', 'Defending'], ['phy', 'Physical'], ['gk', 'Goalkeeping']];
  const lines = [...p.history, p.cur].reverse();
  const yl = yearsLeft(w, p);
  let actions: string;
  if (mine) actions = `<button class="btn gold" data-a="seek" data-id="${p.id}">Look for offers</button>
    ${yl <= 1 ? `<button class="btn primary" data-a="negotiate" data-id="${p.id}">Offer new contract</button>` : ''}
    <button class="btn danger" data-a="release" data-id="${p.id}">Release (pay-off ${money(releaseCost(w, p))})</button>`;
  else actions = `<button class="btn primary" data-a="negotiate" data-id="${p.id}">${c ? 'Start transfer talks' : 'Offer a contract'}</button>${watchBtn(p.id, false)}
    <span class="muted">Value ${money(p.value)}${c ? '' : ` · Asking around ${money(p.wage)}/wk`}</span>`;
  const interest = mine ? null : playerInterest(w, p, interestCtx(w, w.userClubId));
  const need = Math.round(levelCost(p.ovr));
  const xpPct = p.ovr >= p.pot ? 100 : Math.round(p.xp / need * 100);
  const rate = growthRate(p);
  const growth = p.ovr >= p.pot ? 'Has reached his potential' : rate >= 12 ? 'Developing fast' : rate >= 5 ? 'Developing steadily' : rate > 0 ? 'Developing slowly' : 'No longer developing';
  const sum = (k: 'apps' | 'goals' | 'assists' | 'cs' | 'capps' | 'cgoals' | 'cassists') => lines.reduce((s, l) => s + (l[k] ?? 0), 0);
  const today = absDay(w);
  return `<div class="panel"><div class="row"><div class="shirt" style="background:${c ? c.colors[0] : '#55608f'};color:${c ? textOn(c.colors[0]) : '#fff'}">${p.num || '–'}</div>
      <div class="grow"><h2 style="margin:0 0 6px">${esc(p.name)}</h2>${posTag(p.pos)} <span class="gold">${esc(p.role)}</span> ${flag(p.nat)} <span class="muted">· Age ${p.age} ·</span> ${clubLink(p.clubId)}${p.academy != null ? ` <span class="muted small">${icon('grad', 11)} ${esc(w.clubs[p.academy]?.name ?? '')} academy</span>` : ''}</div>
      <div class="center"><small class="muted">OVR</small><br>${ovr(p.ovr)}</div><div class="center"><small class="muted">POT</small><br>${ovr(p.pot)}</div></div>
    <div class="row" style="margin-top:12px">${actions}</div>
    <div class="row" style="margin-top:12px;gap:16px">${statusTag(p) ? `<span><b>Status:</b>${statusTag(p)} ${p.injury && p.injury.until > today ? esc(p.injury.type) : p.ban > 0 ? 'Suspended' : ''}</span>` : '<span><b>Status:</b> <span class="green">Available</span></span>'}
      <span><b>Form:</b> ${formBadge(p)} ${p.form?.length ? `<span class="muted">(${p.form.join(' · ')})</span>` : ''}</span>
      <span><b>Cards:</b> ${icon('yellow', 10)} ${p.cur.yellows ?? 0} ${icon('red', 10)} ${p.cur.reds ?? 0} <span class="muted small">(5 league yellows = 1-match ban)</span></span>
      ${p.clubId != null ? `<span><b>Fitness:</b> ${fitBadge(p)}</span><span><b>Morale:</b> ${moraleBadge(p)}</span>` : ''}</div></div>
    <div class="grid2"><div>
      <div class="panel"><h3>Attributes</h3>${names.filter(([k]) => (p.pos === 'GK') === (k === 'gk') || k === 'phy' || k === 'pas' || p.pos !== 'GK').map(([k, n]) => `<div class="attr"><span>${n}</span>${seg(p.attrs[k], 100, 20, attrColor(p.attrs[k]))}<b>${p.attrs[k]}</b></div>`).join('')}</div>
      <div class="panel"><h3>Development</h3>
        <div class="attr" style="grid-template-columns:100px 1fr 84px"><span>Progress</span>${seg(xpPct, 100, 20, 'var(--yellow)')}<b>${p.ovr >= p.pot ? 'MAX' : `${Math.round(p.xp)}/${need}`}</b></div>
        <p style="margin:6px 0"><b>${growth}.</b> ${p.ovr - (p.cur.ovr0 ?? p.ovr) > 0 ? `<span class="green">+${p.ovr - (p.cur.ovr0 ?? p.ovr)} OVR this season.</span>` : ''}</p>
        <p class="muted small" style="margin:0">Players earn XP from good match ratings (6.0+), most of all when they're young and far from their potential. Each step of XP adds +1 OVR, and the steps get longer from 76 OVR upwards, so becoming world class takes years. Youngsters who don't play barely progress, and their potential drops if they make fewer than 8 appearances in a season.</p></div>
      <div class="panel"><h3>Contract</h3><div class="kv"><div><small>Value</small><b>${money(p.value)}</b></div><div><small>Wage / week</small><b>${money(p.wage)}</b></div>
        <div><small>Contract until</small><b class="${c && yl <= 0 ? 'red' : ''}">${c ? contractText(p.contractEnd) : '—'}</b></div>${mine ? `<div><small>Release pay-off</small><b>${money(releaseCost(w, p))}</b></div>` : ''}</div>
        ${mine && yl <= 1 ? `<p class="${yl <= 0 ? 'red' : 'gold'}" style="margin:10px 0 0">${yl <= 0 ? 'His contract expires this summer — renew it or he leaves for free.' : 'Entering the final year next season. You can offer an extension now.'}</p>` : ''}</div>
      ${interest ? interestPanel(interest) : ''}
    </div><div>
      <div class="panel"><h3>Career</h3><div class="scroll"><table><tr><th>Season</th><th>Club</th><th class="num">OVR</th><th class="num" title="League">Lg</th><th class="num">G</th><th class="num">A</th><th class="num" title="Cups and Europe">Cup</th><th class="num">G</th><th class="num">CS</th><th class="num">Rat</th></tr>
        ${lines.map(l => `<tr><td>${seasonLabel(l.season)}</td><td>${l.clubId != null && w.clubs[l.clubId] ? `${jersey(w.clubs[l.clubId], 16)} ${esc(w.clubs[l.clubId].name)}` : '<span class="muted">—</span>'}</td>
          <td class="num">${l.ovr0 != null ? `${l.ovr0}→${l.ovr ?? p.ovr}` : '-'}</td><td class="num">${l.apps}</td><td class="num">${l.goals}</td><td class="num">${l.assists}</td><td class="num">${l.capps ?? 0}</td><td class="num">${l.cgoals ?? 0}</td><td class="num">${l.cs}</td><td class="num">${l.apps ? (l.ratingSum / l.apps).toFixed(2) : '-'}</td></tr>`).join('')}
        <tr><td colspan="3"><b>Total</b></td><td class="num"><b>${sum('apps')}</b></td><td class="num"><b>${sum('goals')}</b></td><td class="num"><b>${sum('assists')}</b></td><td class="num"><b>${sum('capps')}</b></td><td class="num"><b>${sum('cgoals')}</b></td><td class="num"><b>${sum('cs')}</b></td><td></td></tr></table></div></div>
      <div class="panel"><h3>Trophies & awards</h3>${trophiesHtml(p.trophies)}</div>
    </div></div>`;
}

// ---------- manager ----------
const MGR_ATTRS: [keyof Pick<Manager, 'tac' | 'mot' | 'lead' | 'dev'>, string][] = [['tac', 'Tactics'], ['mot', 'Motivation'], ['lead', 'Leadership'], ['dev', 'Development']];
const tagOf = (t: { label: string; tone: string }) => `<span class="int ${t.tone}">${esc(t.label)}</span>`;
const devFactorPct = (m: Manager) => Math.round(Math.min(125, Math.max(75, 100 + (m.dev - 60) * 0.7)));
/** How the manager is getting on at his club: style fit, chemistry (once known), dressing room and his overall effect. */
function managerFitPanel(w: World, m: Manager): string {
  const c = m.clubId != null ? w.clubs[m.clubId] : null;
  const mine = W().clubs[w.userClubId];
  if (!c) {
    const f = styleFit(m.style, mine.culture);
    return `<div class="panel"><h3>At your club</h3><p style="margin:0">${esc(mine.name)} play <b style="text-transform:capitalize">${mine.culture ?? 'balanced'}</b> football. His ${m.style} style ${f > 0 ? '<span class="green">suits the club</span>' : f < 0 ? '<span class="red">clashes with the club</span>' : 'neither suits nor clashes with the club'}.</p>
      <p class="muted small" style="margin:6px 0 0">Nobody knows how he will get on with the players until he has been in charge for a while: even a highly rated manager can fail.</p></div>`;
  }
  const e = managerEffect(w, c), f = styleFit(m.style, c.culture), known = (m.games ?? 0) >= 10;
  const num = (v: number) => `<b class="${v > 0.05 ? 'green' : v < -0.05 ? 'red' : ''}">${v > 0 ? '+' : ''}${v.toFixed(1)}</b>`;
  return `<div class="panel"><h3>At ${esc(c.name)}</h3><div class="kv">
      <div><small>Club philosophy</small><b style="text-transform:capitalize">${c.culture ?? 'balanced'}</b></div><div><small>Style fit</small>${f > 0 ? '<b class="green">Suits the club</b>' : f < 0 ? '<b class="red">Clashes</b>' : '<b>Neutral</b>'}</div>
      <div><small>How it's going</small>${tagOf(fitLabel(w, m, c))}</div><div><small>Dressing room</small>${tagOf(roomLabel(m.room ?? 60))}</div></div>
    <p style="margin:10px 0 0">Effect on the team: ${known ? num(e.total) : `${num(e.total - e.chem)} <b>± ?</b>`} <span class="muted small">(tactics ${num(e.tactics)} · style ${num(e.fit)} · chemistry ${known ? num(e.chem) : '<b>?</b>'} · dressing room ${num(e.room)})</span></p>
    <p class="muted small" style="margin:6px 0 0">Points added to the team's attack, midfield and defence in every match. Wins lift the dressing room, bad runs drain it (less so under a strong leader), and unhappy players drag it down. Lose it and the results follow.</p></div>`;
}

export function managerScreen(id: number): string {
  const w = W(), m = w.managers[id];
  if (!m) return `<div class="panel">This manager has retired.</div>`;
  const mine = m.clubId === w.userClubId;
  const lines = [...m.history, m.cur].reverse();
  const fee = managerCompensation(m);
  const actions = mine ? `<button class="btn gold" data-a="mseek" data-id="${m.id}">Look for offers</button><button class="btn danger" data-a="mrelease">Sack (compensation ${money(managerPayoff(m))})</button>`
    : `<button class="btn primary" data-a="hire" data-id="${m.id}">Hire${fee ? ` (${money(fee)} compensation)` : ''} · ${money(m.wage)}/wk</button>`;
  return `<div class="panel"><div class="row"><div class="shirt" style="background:var(--panel3)">${icon('whistle', 30)}</div>
      <div class="grow"><h2 style="margin:0 0 6px">${esc(m.name)}</h2><span class="pos">MGR</span> ${flag(m.nat)} <span class="muted">· Age ${m.age} ·</span> ${clubLink(m.clubId)}</div>
      <div class="center"><small class="muted">Rating</small><br>${ovr(m.rating)}</div></div><div class="row" style="margin-top:12px">${actions}</div></div>
    <div class="grid2"><div><div class="panel"><h3>Profile</h3><div class="kv"><div><small>Formation</small><b>${m.formation}</b></div><div><small>Style</small><b style="text-transform:capitalize">${m.style}</b></div><div><small>Wage / week</small><b>${money(m.wage)}</b></div></div>
      ${MGR_ATTRS.map(([k, n]) => `<div class="attr"><span>${n}</span>${seg(m[k], 100, 20, attrColor(m[k]))}<b>${m[k]}</b></div>`).join('')}
      <p class="muted small">Tactics decide most of his effect on results. Motivation lifts the players' morale, leadership keeps the dressing room together through bad runs and softens the blow for players he leaves out, and development speeds up young players' progress (${Math.round((devFactorPct(m)))}% under him).</p></div>
      ${managerFitPanel(w, m)}
      <div class="panel"><h3>Trophies & awards</h3>${trophiesHtml(m.trophies)}</div></div>
    <div><div class="panel"><h3>Career</h3><div class="scroll"><table><tr><th>Season</th><th>Club</th><th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">Finish</th></tr>
      ${lines.map(l => `<tr><td>${seasonLabel(l.season)}</td><td>${l.clubId != null ? kitName(l.clubId, 16) : '<span class="muted">Unattached</span>'}</td><td class="num">${l.w}</td><td class="num">${l.d}</td><td class="num">${l.l}</td><td class="num">${l.pos ?? '-'}</td></tr>`).join('')}</table></div></div></div></div>`;
}

// ---------- market ----------
export function marketList(): string {
  const w = W(), f = S.f;
  if (S.marketTab === 'managers') {
    const ms = Object.values(w.managers).filter(m => m.clubId !== w.userClubId && (!f.free || m.clubId == null) && m.name.toLowerCase().includes(f.q.toLowerCase())).sort((a, b) => b.rating - a.rating).slice(0, 70);
    const cult = me().culture;
    return `<p class="muted small" style="margin:0 0 8px">Your club's philosophy is <b style="text-transform:capitalize">${cult ?? 'balanced'}</b>: a manager whose style matches it gets more out of the players, and one whose style clashes with it gets less. TAC tactics · MOT motivation · LEA leadership · DEV player development.</p>
      <div class="scroll"><table><tr><th>Name</th><th>Rating</th><th class="num">TAC</th><th class="num">MOT</th><th class="num">LEA</th><th class="num">DEV</th><th class="num">Age</th><th>Nat</th><th>Formation</th><th>Style</th><th>Club</th><th class="num">Wage</th><th class="num">Compensation</th></tr>
      ${ms.map(m => `<tr class="click" data-a="manager" data-id="${m.id}"><td><b>${esc(m.name)}</b></td><td>${ovr(m.rating)}</td><td class="num">${m.tac}</td><td class="num">${m.mot}</td><td class="num">${m.lead}</td><td class="num">${m.dev}</td><td class="num">${m.age}</td><td>${flag(m.nat)}</td><td>${m.formation}</td><td style="text-transform:capitalize">${m.style}${styleFit(m.style, cult) > 0 ? ' <span class="green" title="Suits your club">✔</span>' : styleFit(m.style, cult) < 0 ? ' <span class="red" title="Clashes with your club">✖</span>' : ''}</td>
      <td>${m.clubId == null ? '<span class="green">Free agent</span>' : kitName(m.clubId, 16)}</td><td class="num">${money(m.wage)}</td><td class="num">${m.clubId == null ? '-' : money(managerCompensation(m))}</td></tr>`).join('')}</table></div>`;
  }
  const budget = me().budget;
  const lgOk = (p: Player) => {
    if (f.league === 'all') return true;
    if (p.clubId == null) return false;
    const lg = w.leagues[w.clubs[p.clubId].leagueId];
    return f.league === 'foreign' ? lg.kind === 'foreign' : f.league.startsWith('nat:') ? lg.kind === 'pro' && lg.nat === f.league.slice(4) : String(lg.id) === f.league;
  };
  let ps = Object.values(w.players).filter(p => p.clubId !== w.userClubId && (f.pos === 'ALL' || p.pos === f.pos || POS_GROUP[p.pos] === f.pos)
    && (!f.free || p.clubId == null) && (!f.afford || p.clubId == null || p.value * 1.2 <= budget) && (!f.q || p.name.toLowerCase().includes(f.q.toLowerCase())) && lgOk(p));
  const key = f.sort as 'ovr' | 'pot' | 'value' | 'age';
  ps = ps.sort((a, b) => (key === 'age' ? a.age - b.age : b[key] - a[key]) || b.ovr - a.ovr);
  return `<p class="muted small" style="margin:0 0 8px">${ps.length} players found${ps.length > 80 ? ' (showing the first 80)' : ''}. Interest shows how keen each player is to join you — the less interested, the higher the wages he'll ask for.</p>${playerRows(ps.slice(0, 80), 'market')}`;
}
export function marketScreen(): string {
  const f = S.f, w = W();
  const leagues = w.leagues.filter(l => l.kind === 'pro').sort((a, b) => a.nat.localeCompare(b.nat) || a.tier - b.tier);
  return `<div class="tabs"><button class="btn ${S.marketTab === 'players' ? 'on' : ''}" data-a="mktab" data-t="players">Players</button><button class="btn ${S.marketTab === 'managers' ? 'on' : ''}" data-a="mktab" data-t="managers">Managers</button></div>
    <div class="panel"><div class="row">
      <input data-c="q" placeholder="Search name…" value="${esc(f.q)}" style="width:180px">
      ${S.marketTab === 'players' ? `<select data-c="pos">${['ALL', 'GK', 'DEF', 'MID', 'ATT', ...POS_ORDER.slice(1)].map(p => `<option ${p === f.pos ? 'selected' : ''}>${p}</option>`).join('')}</select>
      <select data-c="mleague"><option value="all">All leagues</option>${['ENG', 'ESP', 'GER', 'ITA', 'FRA'].map(n => `<option value="nat:${n}" ${f.league === 'nat:' + n ? 'selected' : ''}>All of ${n}</option>`).join('')}
        ${leagues.map(l => `<option value="${l.id}" ${f.league === String(l.id) ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}<option value="foreign" ${f.league === 'foreign' ? 'selected' : ''}>Rest of Europe</option></select>
      <select data-c="sort">${[['ovr', 'Best overall'], ['pot', 'Best potential'], ['value', 'Most valuable'], ['age', 'Youngest']].map(([k, t]) => `<option value="${k}" ${k === f.sort ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <label><input type="checkbox" data-c="afford" ${f.afford ? 'checked' : ''}> Affordable</label>` : ''}
      <label><input type="checkbox" data-c="free" ${f.free ? 'checked' : ''}> Free agents only</label>
      <span class="right ${windowOpen(w.day) ? 'green' : 'red'}">Window ${windowOpen(w.day) ? 'open' : 'closed — free agents only'}</span></div></div>
    <div class="panel" id="mk-list">${marketList()}</div>`;
}

// ---------- settings ----------
/** Body text style, kept per browser (it's a display preference, not part of the career). */
export const textFont = (): 'pixel' | 'clear' => { try { return localStorage.getItem('pp-text') === 'clear' ? 'clear' : 'pixel'; } catch { return 'pixel'; } };
export function applyTextFont(v?: 'pixel' | 'clear') {
  if (v) { try { localStorage.setItem('pp-text', v); } catch { /* storage unavailable */ } }
  document.documentElement.classList.toggle('clear-text', (v ?? textFont()) === 'clear');
}
/** Bids other clubs have made for the user's players without being asked. */
function bidsPanel(w: World): string {
  const bids = (w.bids ?? []).filter(b => w.players[b.pid]?.clubId === w.userClubId);
  if (!bids.length) return '';
  return `<div class="panel"><h3>Bids for your players</h3>${bids.map(b => { const p = w.players[b.pid], cl = w.clubs[b.clubId];
    return `<div class="row" style="padding:4px 0;flex-wrap:nowrap">${jersey(cl, 20)}<span class="grow"><b>${esc(cl.name)}</b> bid <b class="gold">${money(b.fee)}</b> for ${posTag(p.pos)} <a href="#" data-a="player" data-id="${p.id}">${esc(p.name)}</a> ${ovr(p.ovr)}</span>
      <span class="muted small">until ${shortDate(w.season, b.until - w.season * 400)}</span><button class="btn small gold" data-a="seek" data-id="${p.id}">Respond</button></div>`; }).join('')}
    <p class="muted small" style="margin:6px 0 0">Accept, ask for more or turn them down. A bid you ignore lapses after a week. The board lets you reinvest ${REINVEST * 100}% of any fee.</p></div>`;
}

export function settingsScreen(): string {
  const s = W().settings;
  return `<div class="panel"><h3>Match settings</h3><div class="row">
      <label>Half length <select data-c="half">${[1, 2, 3, 4, 5, 6].map(m => `<option value="${m}" ${m === s.halfMinutes ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>
      <label>Difficulty <select data-c="diff">${['easy', 'normal', 'hard'].map(d => `<option ${d === s.difficulty ? 'selected' : ''}>${d}</option>`).join('')}</select></label>
      <label><input type="checkbox" data-c="assist" ${s.assist ? 'checked' : ''}> Assisted passing</label>
      <label><input type="checkbox" data-c="sound" ${s.sound ? 'checked' : ''}> Sound</label></div>
      <p class="muted small" style="margin:10px 0 0">Assisted passing aims your passes at the team-mate you're facing and leads him into space; turn it off for fully manual aim. Your passer's Passing attribute and the pressure on him still decide how accurate the pass is.</p>
      <p class="muted small" style="margin:6px 0 0">Difficulty sets how sharp the opponents are in matches you play. The gap in quality between the two teams also counts: a much stronger side is quicker, more accurate and harder to get past.</p></div>
    <div class="panel"><h3>Display</h3><div class="row">
      <label>Text <select data-c="textfont"><option value="pixel" ${textFont() === 'pixel' ? 'selected' : ''}>Pixel</option><option value="clear" ${textFont() === 'clear' ? 'selected' : ''}>Clear (no pixel font)</option></select></label></div>
      <p class="muted small" style="margin:10px 0 0">Headings keep the pixel look either way. This setting is saved in this browser.</p></div>
    <div class="panel"><h3>Match controls</h3>
      <div class="scroll"><table><tr><th>Action</th><th>Keyboard</th><th>Gamepad</th></tr>
        <tr><td>Move</td><td><kbd>WASD</kbd> / <kbd>Arrows</kbd></td><td>Left stick / D-pad</td></tr>
        <tr><td>Sprint</td><td><kbd>Shift</kbd></td><td>RB / RT (R1 / R2)</td></tr>
        <tr><td>Short pass · switch player</td><td><kbd>J</kbd> / <kbd>Z</kbd></td><td>A / ✕</td></tr>
        <tr><td>Through ball</td><td><kbd>L</kbd> / <kbd>C</kbd></td><td>X / ▢</td></tr>
        <tr><td>Lofted pass · cross</td><td><kbd>I</kbd> / <kbd>V</kbd></td><td>Y / △</td></tr>
        <tr><td>Shoot (hold for power) · tackle</td><td><kbd>K</kbd> / <kbd>X</kbd> / <kbd>Space</kbd></td><td>B / ○</td></tr>
        <tr><td>Dive (your keeper, at a penalty)</td><td>Hold <kbd>W</kbd>/<kbd>S</kbd> or <kbd>↑</kbd>/<kbd>↓</kbd></td><td>Left stick up / down</td></tr>
        <tr><td>Pause · substitutions</td><td><kbd>Esc</kbd></td><td>Start</td></tr>
        <tr><td>Sound on/off · hide controls card</td><td><kbd>M</kbd> · <kbd>H</kbd></td><td>—</td></tr></table></div>
      <p class="muted small" style="margin:10px 0 0">Keyboard and controller both work at any time: a controller is picked up as soon as you press one of its buttons during a match. Press a pass or shot button while a pass is on its way to you to play it first time. Offside is given if a team-mate is beyond the second-last defender when you pass to him. Attributes matter: Pace sets top speed, Dribbling keeps the ball close, Passing sets the accuracy and pace of passes, Shooting sets accuracy and power, Defending wins tackles and interceptions, Physical wins headers and duels.</p></div>
    <div class="panel"><h3>Game</h3><p class="muted">The game saves automatically to slot ${S.slot + 1} after every match and transfer.</p><div class="row"><button class="btn primary" data-a="savenow">Save now</button><button class="btn" data-a="export">Export save file</button><button class="btn" data-a="quit">Save & quit to title</button></div>
      <p class="muted small" style="margin:10px 0 0">${S.backend === 'disk' ? 'Saves are written to the <code>saves/</code> folder in the project.' : 'Saves are kept in this browser only.'} An exported file can be loaded with <b>Import file</b> on the title screen, on any computer.</p></div>`;
}

export { scoreText };
