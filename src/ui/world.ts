// Football-world screens: your fixtures, league tables, cups & Europe, and the watchlist.
import { COUNTRIES, COUNTRY_NAME, countryLeagues, dateOf, money, ordinal, seasonLabel, shortDate, zones } from '../game/core';
import { compById, isEuro, lpTable, tieScore } from '../game/comps';
import { avgRating, compLeaders, leaders } from '../game/season';
import type { Comp, Fixture, Player, Tie, World } from '../game/types';
import { S, W, compTag, fixtureRow, me, roundLabel, scoreText, watchBtn } from './ctx';
import { esc, icon, jersey, posTag, resBadge } from './kit';
import { compStatus, playerRows, tableHtml, zoneLegend } from './screens';

// ---------- your fixtures ----------
export function fixturesScreen(): string {
  const w = W(), c = me();
  const fx = w.fixtures.filter(f => f.home === c.id || f.away === c.id).sort((a, b) => a.day - b.day);
  let month = '';
  const rows = fx.map(f => {
    const m = dateOf(w.season, f.day).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const head = m !== month ? `<tr class="sep"><td colspan="7"><h3 style="margin:8px 0 0">${m}</h3></td></tr>` : '';
    month = m;
    const home = f.home === c.id, o = w.clubs[home ? f.away : f.home];
    const gf = home ? f.hg : f.ag, ga = home ? f.ag : f.hg;
    const next = !f.played && f === fx.find(x => !x.played);
    return `${head}<tr class="${f.played ? 'click' : ''} ${next ? 'me' : ''}" ${f.played ? `data-a="result" data-id="${f.id}"` : ''}><td>${shortDate(w.season, f.day)}</td><td>${compTag(w, f)}</td><td class="muted">${esc(roundLabel(w, f))}</td>
      <td class="muted">${f.neutral ? 'N' : home ? 'H' : 'A'}</td><td>${jersey(o, 18)} <a href="#" data-a="club" data-id="${o.id}">${esc(o.name)}</a></td>
      <td>${f.played ? `${resBadge(gf, ga)} <b>${gf}–${ga}</b>${f.pens ? ` <span class="muted small">(${home ? f.pens[0] : f.pens[1]}–${home ? f.pens[1] : f.pens[0]} pens)</span>` : f.aet ? ' <span class="muted small">aet</span>' : ''}` : next ? '<span class="gold">Next</span>' : ''}</td></tr>`;
  }).join('');
  const played = fx.filter(f => f.played);
  const rec = played.reduce((s, f) => { const gf = f.home === c.id ? f.hg : f.ag, ga = f.home === c.id ? f.ag : f.hg; s[gf > ga ? 0 : gf === ga ? 1 : 2]++; return s; }, [0, 0, 0]);
  return `<div class="panel"><div class="ph"><h3 class="grow">${esc(c.name)} · ${seasonLabel(w.season)} fixtures</h3><span class="muted">${played.length} played · ${rec[0]}W ${rec[1]}D ${rec[2]}L · ${fx.length - played.length} to go</span></div>
    <p class="muted small" style="margin:0 0 8px">Cup ties are added as each round is drawn, so new fixtures appear during the season. League games that clash with a cup tie are moved to a midweek.</p>
    <div class="scroll"><table>${rows}</table></div></div>`;
}

// ---------- leagues ----------
export function leagueScreen(): string {
  const w = W();
  let lg = w.leagues[S.league];
  if (!lg || lg.kind !== 'pro') { lg = w.leagues[me().leagueId]; S.league = lg.id; }
  S.nat = lg.nat;
  let body: string;
  const z = zones(w, lg);
  if (S.leagueTab === 'stats') {
    const list = (title: string, key: 'goals' | 'assists' | 'rating' | 'cs', fmt: (p: Player) => string) => `<div class="panel flat" style="margin:0"><h3>${title}</h3><table>${leaders(w, lg.id, key, 10).map((p, i) => `<tr class="click ${p.clubId === w.userClubId ? 'me' : ''}" data-a="player" data-id="${p.id}"><td class="muted">${i + 1}</td><td>${esc(p.name)}</td><td>${jersey(w.clubs[p.clubId!], 16)} ${esc(w.clubs[p.clubId!].short)}</td><td class="num"><b>${fmt(p)}</b></td></tr>`).join('') || '<tr><td class="muted">No matches played yet.</td></tr>'}</table></div>`;
    body = `<p class="muted small" style="margin:0 0 10px">League matches only.</p><div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(330px,1fr))">${list('Top scorers', 'goals', p => String(p.cur.goals))}${list('Top assisters', 'assists', p => String(p.cur.assists))}${list('Best average rating', 'rating', p => avgRating(p).toFixed(2))}${list('Clean sheets', 'cs', p => String(p.cur.cs))}</div>`;
  } else if (S.leagueTab === 'fixtures') {
    const rounds = (lg.clubIds.length - 1) * 2;
    if (S.round < 1 || S.round > rounds) {
      const nx = w.fixtures.filter(f => f.leagueId === lg.id && !f.comp && !f.played).sort((a, b) => a.day - b.day)[0];
      S.round = nx ? nx.round : rounds;
    }
    const fx = w.fixtures.filter(f => f.leagueId === lg.id && !f.comp && f.round === S.round).sort((a, b) => a.day - b.day);
    body = `<div class="row" style="justify-content:center;margin-bottom:8px"><button class="btn small" data-a="round" data-d="-1">◀</button><b>Matchday ${S.round} of ${rounds}</b><button class="btn small" data-a="round" data-d="1">▶</button></div>${fx.map(f => fixtureRow(f, true)).join('')}`;
  } else {
    const rules: string[] = [];
    if (lg.tier === 1) rules.push(`The champions and the top ${lg.nat === 'FRA' ? 3 : 4} qualify for the Champions Cup; the next places go to the Continental and Conference Cups.`);
    else {
      rules.push(`Top ${z.up} promoted automatically.`);
      if (z.poTo) rules.push(z.poFrom === z.poTo ? `${ordinal(z.poFrom)} plays a two-legged play-off against the ${lg.nat === 'GER' ? 'third-from-bottom club of the division above' : 'next club'}.` : `${ordinal(z.poFrom)}–${ordinal(z.poTo)} play off for the last promotion place.`);
    }
    if (z.downPo) rules.push(lg.nat === 'ITA' && lg.tier === 2 ? 'The two clubs just above the drop meet in a play-out (unless the points gap is more than four).' : `${ordinal(lg.clubIds.length - z.down)} plays a relegation play-off against a club from the division below.`);
    if (z.down) rules.push(countryLeagues(w, lg.nat).length > lg.tier ? `Bottom ${z.down} relegated.` : `Bottom ${z.down} drop out of the league into non-league football (they keep playing in the cups).`);
    const po = w.comps.filter(c => c.kind === 'playoff' && c.po?.leagueId === lg.id && c.rounds.length);
    body = tableHtml(lg.id) + zoneLegend(w, lg.id) + `<p class="muted small" style="margin:10px 0 0">${rules.join(' ')}</p>`
      + (po.length ? `<div class="row" style="margin-top:10px">${po.map(c => `<button class="btn small" data-a="comp" data-t="${c.id}">${icon('trophy', 12)} ${esc(c.name)}</button>`).join('')}</div>` : '');
  }
  const divs = countryLeagues(w, S.nat);
  return `<div class="tabs">${COUNTRIES.map(n => `<button class="btn ${n === S.nat ? 'on' : ''}" data-a="lnat" data-t="${n}">${COUNTRY_NAME[n]}</button>`).join('')}</div>
    <div class="tabs">${divs.map(l => `<button class="btn small ${l.id === lg.id ? 'on' : ''}" data-a="league" data-id="${l.id}">${l.tier}. ${esc(l.name)}${l.id === me().leagueId ? ' ★' : ''}</button>`).join('')}</div>
    <div class="panel"><div class="ph"><h3 class="grow">${esc(lg.name)} <span class="muted">· ${lg.clubIds.length} clubs · tier ${lg.tier}</span></h3>
      <div class="tabs sub" style="margin:0">${[['table', 'Table'], ['stats', 'Stats'], ['fixtures', 'Fixtures']].map(([k, t]) => `<button class="btn small ${S.leagueTab === k ? 'on' : ''}" data-a="ltab" data-t="${k}">${t}</button>`).join('')}</div></div>${body}</div>`;
}

// ---------- cups & Europe ----------
const visibleComps = (w: World) => w.comps.filter(c => c.rounds.length);
function compsFor(w: World, group: string): Comp[] {
  const all = visibleComps(w);
  if (group === 'EUR') return all.filter(c => isEuro(c.id));
  return all.filter(c => c.nat === group && !isEuro(c.id)).sort((a, b) => (a.kind === 'playoff' ? 1 : 0) - (b.kind === 'playoff' ? 1 : 0));
}
const fxOf = (w: World, id: number) => w.fixtures.find(f => f.id === id);
function tieHtml(w: World, comp: Comp, t: Tie): string {
  const user = w.userClubId;
  const mine = t.a === user || t.b === user;
  const A = w.clubs[t.a], B = t.b >= 0 ? w.clubs[t.b] : null;
  if (t.bye || !B) return `<div class="tie ${mine ? 'mine' : ''}"><span class="a win">${esc(A.name)} ${jersey(A, 16)}</span><span class="sc"><small>bye</small></span><span></span></div>`;
  const fs = t.fx.map(id => fxOf(w, id)).filter((f): f is Fixture => !!f);
  const played = fs.filter(f => f.played);
  let sc: string;
  if (!played.length) sc = `<small>${fs[0] ? shortDate(w.season, fs[0].day) : ''}</small>v`;
  else if (fs.length === 1) { const f = fs[0]; const [ga, gb] = f.home === t.a ? [f.hg, f.ag] : [f.ag, f.hg]; sc = `${ga}–${gb}${f.pens ? `<small>${f.home === t.a ? f.pens[0] : f.pens[1]}–${f.home === t.a ? f.pens[1] : f.pens[0]} pens</small>` : f.aet ? '<small>aet</small>' : ''}`; }
  else {
    const [ga, gb] = tieScore(w, t), last = fs[fs.length - 1];
    const legs = fs.map(f => (f.played ? (f.home === t.a ? `${f.hg}–${f.ag}` : `${f.ag}–${f.hg}`) : shortDate(w.season, f.day))).join(', ');
    sc = `${ga}–${gb}<small>${played.length < fs.length ? legs : `agg · ${legs}`}${last.pens ? ` · ${last.home === t.a ? last.pens[0] : last.pens[1]}–${last.home === t.a ? last.pens[1] : last.pens[0]} p` : last.aet ? ' aet' : ''}</small>`;
  }
  const cls = (id: number) => (t.winner == null ? '' : t.winner === id ? 'win' : 'lose');
  const click = played.length ? `data-a="result" data-id="${played[played.length - 1].id}"` : '';
  return `<div class="tie ${mine ? 'mine' : ''} ${click ? 'click' : ''}" ${click} style="${click ? 'cursor:pointer' : ''}"><span class="a ${cls(t.a)}">${esc(A.name)} ${jersey(A, 16)}</span><span class="sc">${sc}</span><span class="${cls(t.b)}">${jersey(B, 16)} ${esc(B.name)}</span></div>`;
}
function roundDates(w: World, comp: Comp, ri: number): string {
  const days = [...new Set(w.fixtures.filter(f => f.comp === comp.id && f.round === ri + 1 && f.tie != null).map(f => f.day))].sort((a, b) => a - b);
  const src = days.length ? days : comp.rounds[ri].days;
  if (!src.length) return '';
  return src.length <= 2 ? src.map(d => shortDate(w.season, d)).join(' & ') : `${shortDate(w.season, src[0])} – ${shortDate(w.season, src[src.length - 1])}`;
}
function compDetail(w: World, comp: Comp): string {
  const user = w.userClubId;
  const holder = w.holders[comp.id];
  const parts: string[] = [];
  const status = compStatus(w, comp, user);
  parts.push(`<div class="ph"><h3 class="grow">${esc(comp.name)} <span class="muted">· ${seasonLabel(w.season)}</span></h3>${status ? `<span class="gold">${esc(status)}</span>` : ''}</div>
    <div class="row muted small" style="margin-bottom:6px">${holder != null && w.clubs[holder] ? `<span>Holders: ${jersey(w.clubs[holder], 16)} ${esc(w.clubs[holder].name)}</span>` : ''}
    ${comp.prize ? `<span>Winners' prize: ${money(comp.prize)}</span>` : ''}${comp.winner != null ? `<span class="gold">${icon('trophy', 12)} Winners: ${esc(w.clubs[comp.winner].name)}</span>` : ''}
    <span>${comp.rule === 'seed' ? 'Level ties: the higher-placed club goes through.' : 'Level ties: extra time and penalties' + (comp.rounds.some(r => r.legs === 2) ? ' (no away goals).' : '.')}</span></div>`);
  if (comp.lp) {
    const table = lpTable(w, comp);
    const playedMd = Math.max(0, ...w.fixtures.filter(f => f.comp === comp.id && f.tie == null && f.played).map(f => f.round));
    parts.push(`<div class="round-h"><h3>League phase</h3><span class="muted small">${comp.lp.done ? 'Complete' : `Matchday ${playedMd} of ${comp.lp.mds}`} · 36 clubs, ${comp.lp.mds} games each against different opponents</span></div>
      <div class="scroll"><table><tr><th>#</th><th>Club</th><th class="num">P</th><th class="num">W</th><th class="num">D</th><th class="num">L</th><th class="num">GD</th><th class="num">Pts</th></tr>
      ${table.map((s, i) => `<tr class="click ${s.clubId === user ? 'me' : ''} ${i < 8 ? 'z-r16' : i < 24 ? 'z-kpo' : 'z-out'}" data-a="club" data-id="${s.clubId}"><td>${i + 1}</td><td>${jersey(w.clubs[s.clubId], 16)} ${esc(w.clubs[s.clubId].name)} <span class="muted small">${esc(natLabel(w, s.clubId))}</span></td>
        <td class="num">${s.p}</td><td class="num">${s.w}</td><td class="num">${s.d}</td><td class="num">${s.l}</td><td class="num">${s.gd > 0 ? '+' : ''}${s.gd}</td><td class="num"><b>${s.pts}</b></td></tr>`).join('')}</table></div>
      <div class="legend"><span><i style="background:var(--green)"></i>1st–8th: round of 16</span><span><i style="background:var(--blue)"></i>9th–24th: knockout play-off</span><span><i style="background:var(--red)"></i>25th–36th: eliminated</span></div>`);
    const mineLp = w.fixtures.filter(f => f.comp === comp.id && f.tie == null && (f.home === user || f.away === user)).sort((a, b) => a.day - b.day);
    if (mineLp.length) parts.push(`<div class="round-h"><h3>Your league-phase games</h3></div>${mineLp.map(f => fixtureRow(f, true)).join('')}`);
  }
  comp.rounds.forEach((rd, ri) => {
    const ties = comp.ties.filter(t => t.round === ri);
    const head = `<div class="round-h"><h3>${esc(rd.name)}</h3><span class="muted small">${roundDates(w, comp, ri)}${rd.legs === 2 ? ' · two legs' : ''}${rd.neutral ? ' · neutral venue' : ''}</span></div>`;
    if (!ties.length) { parts.push(`${head}<p class="muted small" style="margin:0">${rd.drawn ? 'No ties.' : 'Not drawn yet.'}</p>`); return; }
    const mineFirst = ties.slice().sort((a, b) => +(b.a === user || b.b === user) - +(a.a === user || a.b === user));
    const big = ties.length > 16 && !ties.some(t => t.winner == null || t.a === user || t.b === user);
    const body = `<div class="ties">${mineFirst.map(t => tieHtml(w, comp, t)).join('')}</div>`;
    parts.push(big ? `<details>${head.replace('<div class="round-h">', '<summary class="round-h" style="cursor:pointer;display:flex">').replace(/<\/div>$/, '')} <span class="muted small">(${ties.length} ties — click to show)</span></summary>${body}</details>` : head + body);
  });
  const goals = compLeaders(w, comp.id, 'goals', 10);
  if (goals.length) {
    parts.push(`<div class="round-h"><h3>Top scorers</h3></div><table>${goals.map((s, i) => `<tr class="${w.players[s.id] ? 'click' : ''} ${s.clubId === user ? 'me' : ''}" ${w.players[s.id] ? `data-a="player" data-id="${s.id}"` : ''}><td class="muted">${i + 1}</td><td>${esc(s.name)}</td><td>${w.clubs[s.clubId] ? `${jersey(w.clubs[s.clubId], 16)} ${esc(w.clubs[s.clubId].name)}` : ''}</td><td class="num">${s.apps} apps</td><td class="num"><b>${s.goals}</b></td></tr>`).join('')}</table>`);
  }
  const past = w.history.slice().reverse().map(h => ({ season: h.season, r: h.cups?.find(c => c.id === comp.id) })).filter(x => x.r).slice(0, 10);
  if (past.length) parts.push(`<div class="round-h"><h3>Past finals</h3></div><table>${past.map(({ season, r }) => `<tr><td>${seasonLabel(season)}</td><td>${icon('trophy', 12)} <b>${esc(w.clubs[r!.winner]?.name ?? '?')}</b></td><td class="muted">${r!.score ?? ''}</td><td>${r!.runnerUp != null && r!.runnerUp >= 0 ? esc(w.clubs[r!.runnerUp]?.name ?? '') : ''}</td></tr>`).join('')}</table>`);
  return `<div class="panel">${parts.join('')}</div>`;
}
const natLabel = (w: World, clubId: number) => { const lg = w.leagues[w.clubs[clubId].leagueId]; return lg.kind === 'foreign' ? lg.name : lg.nat; };
export function compsScreen(): string {
  const w = W(), uc = me();
  const comps = visibleComps(w);
  if (!comps.length) return '<div class="panel"><p class="muted">No competitions this season yet.</p></div>';
  let comp = S.comp ? compById(w, S.comp) : null;
  if (!comp || !comp.rounds.length) {
    comp = comps.find(c => compStatus(w, c, uc.id) && c.kind !== 'super') ?? comps.find(c => c.nat === w.leagues[uc.leagueId].nat) ?? comps[0];
    S.comp = comp.id;
  }
  const group = S.compNat || (isEuro(comp.id) ? 'EUR' : comp.nat ?? 'EUR');
  S.compNat = group;
  const groups: [string, string][] = [['EUR', 'Europe'], ...COUNTRIES.map(n => [n, COUNTRY_NAME[n]] as [string, string])];
  const list = compsFor(w, group);
  return `<div class="tabs">${groups.map(([k, t]) => `<button class="btn ${k === group ? 'on' : ''}" data-a="cgroup" data-t="${k}">${k === 'EUR' ? icon('globe', 13) + ' ' : ''}${t}</button>`).join('')}</div>
    <div class="tabs sub">${list.map(c => `<button class="btn small ${c.id === comp!.id ? 'on' : ''}" data-a="comp" data-t="${c.id}">${compTag(w, { comp: c.id })} ${esc(c.name)}${compStatus(w, c, uc.id) ? ' ★' : ''}</button>`).join('') || '<span class="muted">Nothing here this season.</span>'}</div>
    ${list.some(c => c.id === comp!.id) ? compDetail(w, comp) : ''}`;
}

// ---------- watchlist ----------
export function watchScreen(): string {
  const w = W();
  const ps = w.watch.map(id => w.players[id]).filter((p): p is Player => !!p);
  const gone = w.watch.filter(id => !w.players[id]).map(id => ({ id, r: w.retired?.[id] }));
  const suggestions = Object.values(w.players).filter(p => p.academy === w.userClubId && p.clubId !== w.userClubId && !w.watch.includes(p.id)).slice(0, 12);
  return `<div class="panel"><div class="ph"><h3 class="grow">${icon('eye', 14)} Watchlist</h3><span class="muted small">${ps.length} player${ps.length === 1 ? '' : 's'}</span></div>
      <p class="muted small" style="margin:0 0 10px">Keep an eye on transfer targets, wonderkids or old favourites. You get news when a watched player moves, and players you watch are remembered after they retire. Add players with the <b>Watch</b> button on their profile or in your club's Alumni list.</p>
      ${ps.length ? playerRows(ps, 'watch') : '<p class="muted">Nobody on your watchlist yet.</p>'}</div>
    ${gone.length ? `<div class="panel"><h3>Retired</h3><table>${gone.map(g => `<tr><td><b>${esc(g.r?.name ?? 'Unknown')}</b></td><td class="muted">${g.r ? `Retired ${seasonLabel(g.r.season)}, aged ${g.r.age}${g.r.clubId != null ? ` at ${esc(w.clubs[g.r.clubId]?.name ?? '')}` : ''}` : ''}</td><td><button class="btn small" data-a="watch" data-id="${g.id}">Remove</button></td></tr>`).join('')}</table></div>` : ''}
    ${suggestions.length ? `<div class="panel"><h3>${icon('grad', 12)} Your academy graduates at other clubs</h3><table>${suggestions.map(p => `<tr class="click" data-a="player" data-id="${p.id}"><td><b>${esc(p.name)}</b></td><td>${posTag(p.pos)}</td><td class="num">${p.age}</td><td class="num">${p.ovr}/${p.pot}</td><td>${p.clubId != null ? `${jersey(w.clubs[p.clubId], 16)} ${esc(w.clubs[p.clubId].name)}` : '<span class="muted">Free agent</span>'}</td><td>${watchBtn(p.id)}</td></tr>`).join('')}</table></div>` : ''}`;
}

export { scoreText };
