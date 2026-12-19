// UI state shared by every screen, plus helpers that need the current world.
import { absDay, fitnessOf, formOf, moraleLabel, moraleOf, shortDate } from '../game/core';
import { compById } from '../game/comps';
import { prepareLineup } from '../game/coach';
import { importance } from '../game/comps';
import { durationText, nextUserFixture, userFixtureToday } from '../game/season';
import type { Backend, SlotMeta } from '../game/save';
import type { Offer, Talks } from '../game/transfers';
import type { Fixture, Player, World } from '../game/types';
import type { MatchStats } from '../match/MatchScene';
import { esc, icon, jersey } from './kit';

export interface Nav { screen: string; arg?: number }
export const S = {
  w: null as World | null, slot: 0, nav: { screen: 'title' } as Nav, stack: [] as Nav[],
  // leagues & competitions
  nat: 'ENG', league: 0, leagueTab: 'table', round: 0, comp: '', compNat: '',
  // club pages
  clubTab: 'squad',
  // market
  marketTab: 'players', f: { pos: 'ALL', q: '', sort: 'ovr', free: false, afford: false, league: 'all' },
  // new career
  newNat: 'ENG', newTier: 1, pendingWorld: null as World | null,
  sel: null as string | null,
  metas: [null, null, null] as (SlotMeta | null)[], backend: 'browser' as Backend, importSlot: 0,
  talks: null as Talks | null, offers: {} as Record<string, Offer[]>,
  lastMatch: null as { fid: number; stats: MatchStats; note?: string } | null,
};
export const W = () => S.w!;
export const me = () => W().clubs[W().userClubId];

// ---------- helpers that read the world ----------
export const clubName = (id: number | null | undefined) => (id == null || id < 0 ? '—' : W().clubs[id]?.name ?? '?');
export const clubLink = (id: number | null, size = 18) => (id == null ? '<span class="muted">Free agent</span>'
  : `<a href="#" data-a="club" data-id="${id}">${jersey(W().clubs[id], size)} ${esc(W().clubs[id].name)}</a>`);
export const kitName = (id: number, size = 18) => `${jersey(W().clubs[id], size)} ${esc(W().clubs[id].name)}`;

export function compTag(w: World, f: Fixture | { comp?: string }): string {
  if (!f.comp) return '<span class="tag L" title="League">LGE</span>';
  const c = compById(w, f.comp);
  if (!c) return `<span class="tag">${esc(f.comp)}</span>`;
  return `<span class="tag ${c.kind}" title="${esc(c.name)}">${esc(c.short)}</span>`;
}
export const roundLabel = (w: World, f: Fixture) => (f.comp ? `${f.label ?? ''}${f.leg ? ` · leg ${f.leg}` : ''}` : `Matchday ${f.round}`);
export const scoreText = (f: Fixture) => (f.played ? `${f.hg}–${f.ag}${f.pens ? ` <small>(${f.pens[0]}–${f.pens[1]} pens)</small>` : f.aet ? ' <small>aet</small>' : ''}` : 'v');

export function fixtureRow(f: Fixture, showDate = false): string {
  const w = W(), h = w.clubs[f.home], a = w.clubs[f.away];
  const mine = f.home === w.userClubId || f.away === w.userClubId;
  const click = f.played && (mine || f.events);
  return `<div class="row ${click ? 'click' : ''}" style="padding:4px 0;gap:6px;flex-wrap:nowrap;${mine ? 'font-weight:700' : ''}" ${click ? `data-a="result" data-id="${f.id}"` : ''}>
    ${showDate ? `<span class="muted small" style="min-width:86px">${shortDate(w.season, f.day)}</span>` : ''}
    <span class="grow" style="text-align:right">${esc(h.name)} ${jersey(h, 18)}</span>
    <span style="min-width:62px;text-align:center" class="${f.played ? 'gold' : 'muted'}">${scoreText(f)}</span>
    <span class="grow">${jersey(a, 18)} ${esc(a.name)}</span></div>`;
}

export const formBadge = (p: Player) => {
  if (!p.form?.length) return '<span class="muted">–</span>';
  const f = formOf(p);
  return `<span class="formv ${f >= 7.2 ? 'hot' : f >= 6.7 ? 'good' : f >= 6.2 ? 'ok' : 'cold'}" title="Last ${p.form.length} ratings: ${p.form.join(', ')}">${f.toFixed(1)}</span>`;
};
export const fitBadge = (p: Player) => { const f = Math.round(fitnessOf(p)); return `<span class="fitv ${f >= 90 ? 'good' : f >= 78 ? 'ok' : 'low'}" title="Match fitness">${f}%</span>`; };
export const moraleBadge = (p: Player) => { const m = moraleLabel(moraleOf(p)); return `<span class="int ${m.tone}" title="Morale ${Math.round(moraleOf(p))}/100">${m.label}</span>`; };
export function statusTag(p: Player): string {
  const today = absDay(W());
  if (p.injury && p.injury.until > today) return ` <span class="st" title="${esc(p.injury.type)}">${icon('cross', 10)} ${durationText(p.injury.until - today)}</span>`;
  if (p.ban > 0) return ` <span class="st" title="Suspended for ${p.ban} match${p.ban > 1 ? 'es' : ''}">${icon('red', 10)} ${p.ban}</span>`;
  return '';
}
export const watching = (id: number) => W().watch.includes(id);
export const watchBtn = (id: number, small = true) => `<button class="btn ${small ? 'small' : ''} ${watching(id) ? 'gold' : ''}" data-a="watch" data-id="${id}" title="${watching(id) ? 'Remove from your watchlist' : 'Add to your watchlist'}">${icon('eye', 12)} ${watching(id) ? 'Watching' : 'Watch'}</button>`;

/** Lets both coaches pick their teams for the user's next match, so screens show the real plan. */
export function prepNext(w: World): Fixture | null {
  const nf = userFixtureToday(w) ?? nextUserFixture(w);
  if (nf) {
    const h = w.clubs[nf.home], a = w.clubs[nf.away];
    if (!h.squadless) prepareLineup(w, h, a, importance(w, nf, h.id));
    if (!a.squadless) prepareLineup(w, a, h, importance(w, nf, a.id));
  }
  return nf;
}
