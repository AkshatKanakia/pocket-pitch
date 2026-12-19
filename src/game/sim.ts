import { FORMATIONS, Rng, clamp, getLineup, teamStrength } from './core';
import { makeName } from './generate';
import type { Club, Fixture, GoalEvent, Lineup, Pos, World } from './types';

// ---------- League tables ----------
import type { Standing } from './types';
export function tableFrom(w: World, clubIds: number[], fixtures: Fixture[]): Standing[] {
  const map = new Map<number, Standing>();
  for (const id of clubIds) map.set(id, { clubId: id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, form: [] });
  for (const f of fixtures) {
    if (!f.played) continue;
    const h = map.get(f.home), a = map.get(f.away);
    if (!h || !a) continue;
    h.p++; a.p++; h.gf += f.hg; h.ga += f.ag; a.gf += f.ag; a.ga += f.hg;
    if (f.hg > f.ag) { h.w++; a.l++; h.pts += 3; h.form.push('W'); a.form.push('L'); }
    else if (f.hg < f.ag) { a.w++; h.l++; a.pts += 3; h.form.push('L'); a.form.push('W'); }
    else { h.d++; a.d++; h.pts++; a.pts++; h.form.push('D'); a.form.push('D'); }
  }
  const out = [...map.values()];
  out.forEach(s => { s.gd = s.gf - s.ga; s.form = s.form.slice(-5); });
  return out.sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || y.w - x.w || w.clubs[x.clubId].name.localeCompare(w.clubs[y.clubId].name));
}
export function standings(w: World, leagueId: number): Standing[] {
  return tableFrom(w, w.leagues[leagueId].clubIds, w.fixtures.filter(f => f.leagueId === leagueId && !f.comp));
}

// ---------- Match simulation ----------
const SCORE_W: Record<Pos, number> = { GK: 0, CB: 0.35, LB: 0.4, RB: 0.4, DM: 0.5, CM: 1.2, AM: 2.2, LW: 2.6, RW: 2.6, ST: 3.6 };
const ASSIST_W: Record<Pos, number> = { GK: 0.05, CB: 0.4, LB: 1.5, RB: 1.5, DM: 1.2, CM: 2.5, AM: 3.5, LW: 3, RW: 3, ST: 1.5 };

export function expectedGoals(w: World, f: Fixture): [number, number] {
  const hc = w.clubs[f.home], ac = w.clubs[f.away];
  const hs = teamStrength(w, hc, getLineup(w, hc)), as = teamStrength(w, ac, getLineup(w, ac));
  const homeAdv = f.neutral ? 1 : 1.08, awayDis = f.neutral ? 1 : 0.93;
  const xh = 1.3 * Math.exp((hs.att - as.def + 0.5 * (hs.mid - as.mid)) / 30) * homeAdv;
  const xa = 1.3 * Math.exp((as.att - hs.def + 0.5 * (as.mid - hs.mid)) / 30) * awayDis;
  return [clamp(xh, 0.15, 5), clamp(xa, 0.15, 5)];
}

/** A made-up scorer for clubs without a stored squad (non-league sides). */
function guestScorer(club: Club, r: Rng): string {
  const nat = club.short && club.leagueId >= 0 ? (club as Club & { nat?: string }).nat : undefined;
  return makeName(r, nat ?? 'ENG');
}

export function pickGoal(w: World, club: Club, lu: Lineup, r: Rng): { scorer: number | null; assist: number | null; name?: string } {
  if (club.squadless) return { scorer: null, assist: null, name: guestScorer({ ...club, nat: w.leagues[club.leagueId].nat } as Club, r) };
  const slots = FORMATIONS[lu.formation] ?? FORMATIONS['4-4-2'];
  const items = lu.starters.map((id, i) => ({ p: w.players[id], pos: slots[i]?.pos })).filter(x => x.p && x.pos);
  if (!items.length) return { scorer: null, assist: null };
  const sc = r.weighted(items, x => SCORE_W[x.pos] * Math.pow(x.p.attrs.sho / 70, 2) + 0.01);
  let assist: number | null = null;
  if (r.chance(0.74)) {
    const others = items.filter(x => x !== sc);
    if (others.length) assist = r.weighted(others, x => ASSIST_W[x.pos] * Math.pow(x.p.attrs.pas / 70, 2)).p.id;
  }
  return { scorer: sc.p.id, assist };
}

export function simulateScore(w: World, f: Fixture, r: Rng, fromMin = 0, toMin = 90): { hg: number; ag: number; events: GoalEvent[] } {
  const [xh, xa] = expectedGoals(w, f);
  const frac = (toMin - fromMin) / 90;
  const hg = r.poisson(xh * frac), ag = r.poisson(xa * frac);
  const events: GoalEvent[] = [];
  const hcl = w.clubs[f.home], acl = w.clubs[f.away];
  const hl = getLineup(w, hcl), al = getLineup(w, acl);
  for (let i = 0; i < hg; i++) events.push({ min: r.int(fromMin + 1, toMin), home: true, ...pickGoal(w, hcl, hl, r) });
  for (let i = 0; i < ag; i++) events.push({ min: r.int(fromMin + 1, toMin), home: false, ...pickGoal(w, acl, al, r) });
  events.sort((a, b) => a.min - b.min);
  return { hg, ag, events };
}

/** Penalty shoot-out between two clubs: best of five, then sudden death. */
export function simPens(w: World, f: Fixture, r: Rng): [number, number] {
  const skill = (c: Club) => {
    if (c.squadless) return { sho: clubSkill(c), gk: clubSkill(c) };
    const lu = getLineup(w, c);
    const ps = lu.starters.map(id => w.players[id]).filter(Boolean);
    const gk = ps.find(p => p.pos === 'GK');
    const sho = ps.filter(p => p.pos !== 'GK').map(p => p.attrs.sho).sort((a, b) => b - a).slice(0, 5);
    return { sho: sho.length ? sho.reduce((a, b) => a + b, 0) / sho.length : 60, gk: gk?.attrs.gk ?? 60 };
  };
  const h = skill(w.clubs[f.home]), a = skill(w.clubs[f.away]);
  const p = (sho: number, gk: number) => clamp(0.76 + (sho - gk) * 0.004, 0.6, 0.9);
  let hs = 0, as = 0;
  for (let i = 0; i < 5; i++) {
    if (r.chance(p(h.sho, a.gk))) hs++;
    if (hs > as + (5 - i)) break;
    if (r.chance(p(a.sho, h.gk))) as++;
    if (as > hs + (4 - i) || hs > as + (4 - i)) break;
  }
  while (hs === as) { const x = r.chance(p(h.sho, a.gk)), y = r.chance(p(a.sho, h.gk)); hs += +x; as += +y; }
  return [hs, as];
}
const clubSkill = (c: Club) => clamp(Math.round(46 + c.rep * 0.42), 40, 90);
