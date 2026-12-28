import { FORMATIONS, POS_GROUP, absDay, autoLineup, availableSquad, clamp, fitnessOf, formOf, getLineup, isAvailable, managerOf, moraleOf, posFit, shapeOf, squadOf, teamStrength } from './core';
import type { Club, CoachPlan, Lineup, Player, Pos, Style, World } from './types';

/** What the coach knows about the next opponent. */
interface Ctx { threat: number; edge: number; paceNeed: number; physNeed: number; style: Style; rotate: number; key: Set<number> }

const DEFENDERS: Pos[] = ['CB', 'LB', 'RB'];
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r0 = (v: number) => Math.round(v);
/** Possessive that reads naturally for names ending in s ("Mersey Rovers'"). */
const poss = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

/** Bonus points on top of rating × fit when the coach picks a player for a slot, split by reason. */
function bonuses(p: Player, slot: Pos, ctx: Ctx | null) {
  const b = {
    form: (formOf(p) - 6.6) * 2.5,
    // tired players get rested: below 82% fitness each point costs more and more, so a clearly better player still
    // plays when slightly tired, while two players of similar quality share the games
    rest: -Math.pow(Math.max(0, 82 - fitnessOf(p)), 1.35) * 0.3,
    mood: (moraleOf(p) - 65) * 0.03,
    pace: 0, strength: 0, cover: 0, threat: 0, style: 0, rotate: 0,
  };
  if (ctx) {
    // in less important cup ties the regulars are rested and squad players get a game
    if (ctx.rotate > 0 && ctx.key.has(p.id)) b.rotate = -ctx.rotate * 9;
    if (DEFENDERS.includes(slot)) b.pace = (p.attrs.pac - 70) * 0.08 * ctx.paceNeed;
    if (slot === 'CB' || slot === 'DM') b.strength = (p.attrs.phy - 70) * 0.06 * ctx.physNeed;
    if (ctx.threat > 1.5 && ['DM', 'CM', 'LB', 'RB'].includes(slot)) b.cover = (p.attrs.def - 60) * 0.04 * Math.min(ctx.threat, 8) / 4;
    if (ctx.edge > 1.5 && ['AM', 'LW', 'RW', 'ST'].includes(slot)) b.threat = (p.attrs.sho + p.attrs.dri - 140) * 0.02 * Math.min(ctx.edge, 8) / 4;
    // the manager's style: possession sides build from the back, counter-attacking sides go direct with pace
    if (ctx.style === 'possession' && ['GK', 'CB', 'DM', 'CM'].includes(slot)) b.style = (p.attrs.pas - 65) * 0.06;
    if (ctx.style === 'counter' && ['LW', 'RW', 'ST'].includes(slot)) b.style = (p.attrs.pac - 70) * 0.06;
    if (ctx.style === 'attacking' && ['AM', 'LW', 'RW', 'ST'].includes(slot)) b.style = (p.attrs.sho - 70) * 0.04;
    if (ctx.style === 'defensive' && ['CB', 'LB', 'RB', 'DM'].includes(slot)) b.style = (p.attrs.def - 70) * 0.04;
  }
  return b;
}
const slotScore = (p: Player, slot: Pos, ctx: Ctx | null) => {
  const b = bonuses(p, slot, ctx);
  return p.ovr * posFit(p.pos, slot) + b.form + b.rest + b.mood + b.pace + b.strength + b.cover + b.threat + b.style + b.rotate;
};

/** Explains a selection by the factor that gave the player the biggest edge over the man he replaced. */
function reason(p: Player, slot: Pos, ctx: Ctx, out: Player | undefined): string {
  const bp = bonuses(p, slot, ctx), bo = out ? bonuses(out, slot, ctx) : null;
  const edge = (k: keyof typeof bp) => bp[k] - (bo ? bo[k] : 0);
  const keys: (keyof typeof bp)[] = ['rotate', 'rest', 'form', 'pace', 'strength', 'cover', 'threat', 'style', 'mood'];
  const top = keys.sort((a, b) => edge(b) - edge(a))[0];
  if (edge(top) < 0.3) return 'a slightly better fit for this game';
  switch (top) {
    case 'rotate': return out ? `${out.name} is rested for this cup tie` : 'a chance for a squad player';
    case 'rest': return out ? `${out.name} is tired (${Math.round(fitnessOf(out))}% fitness) and gets a rest` : 'fresher legs';
    case 'mood': return 'in a better frame of mind';
    case 'form': return `in better form (${formOf(p).toFixed(1)} avg rating${out ? ` vs ${formOf(out).toFixed(1)}` : ''})`;
    case 'pace': return `quicker (pace ${p.attrs.pac}${out ? ` vs ${out.attrs.pac}` : ''}) against their fast forwards`;
    case 'strength': return `stronger (PHY ${p.attrs.phy}${out ? ` vs ${out.attrs.phy}` : ''}) against a physical side`;
    case 'cover': return `more defensive cover (DEF ${p.attrs.def}${out ? ` vs ${out.attrs.def}` : ''}) against a dangerous attack`;
    case 'threat': return 'more attacking threat against a weaker defence';
    default: return `suits the manager's ${ctx.style} style`;
  }
}

/** The opponent's likely XI: their last lineup, minus anyone now unavailable. */
function expectedLineup(w: World, club: Club): Lineup {
  if (club.lineup) return getLineup(w, club);
  return autoLineup(availableSquad(w, club.id), managerOf(w, club)?.formation ?? '4-4-2');
}

export function coachLineup(w: World, club: Club, opp: Club, importance = 1): { lineup: Lineup; plan: CoachPlan } {
  const mgr = managerOf(w, club);
  const base = mgr?.formation ?? '4-4-2';
  const style: Style = mgr?.style ?? 'balanced';
  // better managers adapt more to the opponent; weaker ones stick to what they know
  const flex = mgr ? clamp((mgr.rating - 50) / 40, 0.15, 1) : 0.3;
  const squad = availableSquad(w, club.id);
  const oppLu = expectedLineup(w, opp);
  const oppSt = teamStrength(w, opp, oppLu);
  const usSt = teamStrength(w, club, autoLineup(squad, base));
  const threat = oppSt.att - usSt.def, edge = usSt.att - oppSt.def;
  const oppSlots = FORMATIONS[oppLu.formation] ?? FORMATIONS['4-4-2'];
  const oppXI = oppLu.starters.map((id, i) => ({ p: w.players[id], pos: oppSlots[i]?.pos })).filter(x => x.p && x.pos);
  const oppPace = avg(oppXI.filter(x => POS_GROUP[x.pos] === 'ATT' || x.pos === 'AM').map(x => x.p.attrs.pac)) || 70;
  const oppPhys = avg(oppXI.filter(x => x.pos !== 'GK').map(x => x.p.attrs.phy)) || 68;
  const ctx: Ctx = { threat, edge, paceNeed: clamp((oppPace - 79) / 6, 0, 1.5), physNeed: clamp((oppPhys - 76) / 5, 0, 1.5), style, rotate: clamp(1 - importance, 0, 0.7), key: new Set(importance < 1 ? autoLineup(squad, base).starters : []) };

  const cands = new Set<string>([base]);
  if (threat > 1.5) ['5-3-2', '3-5-2', '4-2-3-1'].forEach(f => cands.add(f));
  if (edge > 1.5) ['4-3-3', '4-4-2', '4-2-3-1'].forEach(f => cands.add(f));
  const wDef = 1 + clamp(threat, 0, 10) * 0.12 * flex, wAtt = 1 + clamp(edge, 0, 10) * 0.12 * flex;
  let best: { f: string; lu: Lineup; val: number } | null = null;
  for (const f of cands) {
    const lu = autoLineup(squad, f, (p, slot) => slotScore(p, slot, ctx));
    const st = teamStrength(w, club, lu);
    const val = st.att * wAtt + st.mid + st.def * wDef + (f === base ? 0.6 + 1.8 * (1 - flex) : 0);
    if (!best || val > best.val) best = { f, lu, val };
  }
  const chosen = best!;

  // explain the decisions
  const notes: string[] = [];
  const sb = shapeOf(base), sf = shapeOf(chosen.f);
  if (ctx.rotate >= 0.3) notes.push(`Rotates the squad for this cup tie and gives some fringe players a game.`);
  if (chosen.f === base) notes.push(`Sticks with his preferred ${base}.`);
  else if (sf.def > sb.def + 0.3 && threat > 1.5) notes.push(`Switches from his usual ${base} to a more defensive ${chosen.f}: ${poss(opp.name)} attack (${r0(oppSt.att)}) is a threat to our defence (${r0(usSt.def)}).`);
  else if (sf.att > sb.att + 0.3 && edge > 1.5) notes.push(`Goes more attacking with a ${chosen.f} (usually ${base}): our attack (${r0(usSt.att)}) should cause their defence (${r0(oppSt.def)}) problems.`);
  else notes.push(`Changes from his usual ${base} to a ${chosen.f} to get the best out of the players available.`);
  if (ctx.paceNeed > 0.4) notes.push(`${poss(opp.name)} forwards are quick (pace ${r0(oppPace)}), so pace at the back matters.`);
  if (ctx.physNeed > 0.4) notes.push(`${opp.name} are a physical side (${r0(oppPhys)} PHY on average).`);
  const neutral = autoLineup(squad, chosen.f);
  const neutralSet = new Set(neutral.starters), chosenSet = new Set(chosen.lu.starters);
  const dropped = neutral.starters.filter(id => !chosenSet.has(id));
  chosen.lu.starters.map((id, i) => ({ id, i })).filter(x => !neutralSet.has(x.id)).slice(0, 3).forEach((x, k) => {
    const p = w.players[x.id], slot = FORMATIONS[chosen.f][x.i].pos, out = w.players[dropped[k]];
    notes.push(`${p.name} starts${out ? ` ahead of ${out.name}` : ''}: ${reason(p, slot, ctx, out)}.`);
  });
  const ideal = autoLineup(squadOf(w, club.id), chosen.f);
  const missing = ideal.starters.map(id => w.players[id]).filter(p => p && !isAvailable(w, p))
    .map(p => `${p.name} (${p.injury && p.injury.until > absDay(w) ? 'injured' : 'suspended'})`);
  return { lineup: chosen.lu, plan: { vs: opp.id, formation: chosen.f, notes, missing } };
}

/**
 * Sets the club's lineup for its next match. AI clubs always let the coach decide. The user's club does too unless the
 * user has edited the lineup for this match, or turned coach selection off.
 */
export function prepareLineup(w: World, club: Club, opp: Club, importance = 1): Lineup {
  if (club.id === w.userClubId && club.lineup && (club.userEdited || !club.autoPick)) {
    const lu = getLineup(w, club);
    club.plan = { vs: opp.id, formation: lu.formation, notes: [club.autoPick ? 'You picked the team for this match. The coach takes over again afterwards.' : 'Coach selection is off, so your saved lineup is used (unavailable players are replaced automatically).'], missing: [] };
    return lu;
  }
  const { lineup, plan } = coachLineup(w, club, opp, importance);
  club.lineup = lineup; club.plan = plan;
  return lineup;
}
