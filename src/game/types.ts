export type Pos = 'GK' | 'CB' | 'LB' | 'RB' | 'DM' | 'CM' | 'AM' | 'LW' | 'RW' | 'ST';
export type Style = 'attacking' | 'balanced' | 'defensive' | 'possession' | 'counter';
export type Difficulty = 'easy' | 'normal' | 'hard';

export interface Attrs { pac: number; sho: number; pas: number; dri: number; def: number; phy: number; gk: number }

export interface SeasonLine {
  season: number; clubId: number | null;
  /** League matches only (used for league awards and leaderboards). */
  apps: number; goals: number; assists: number; cs: number; ratingSum: number;
  /** OVR at the start of the season (filled when the line is created) and at the end (filled when archived). */
  ovr0?: number; ovr?: number;
  /** Cards this season, all competitions (5 yellows = 1-match ban). */
  yellows?: number; reds?: number;
  /** League starts (apps also counts substitute appearances). */
  starts?: number;
  /** Cup and European matches. */
  capps?: number; cgoals?: number; cassists?: number;
}
export interface Injury { type: string; until: number /* absolute day the player is fit again */ }
export interface Trophy { season: number; title: string }

export interface Player {
  id: number; name: string; nat: string; age: number; pos: Pos; role: string;
  attrs: Attrs; ovr: number; pot: number; xp: number;
  clubId: number | null; wage: number; contractEnd: number; value: number; num: number;
  /** Match ratings from the last five appearances, newest last. */
  form: number[]; injury: Injury | null; /** Matches still to serve. */ ban: number;
  /** Match fitness 0-100: drops when he plays, recovers day by day. */
  fitness: number;
  /** Happiness 0-100: rises with playing time, good games and wins. */
  morale: number;
  skin: number; hair: number;
  cur: SeasonLine; history: SeasonLine[]; trophies: Trophy[];
  retired?: boolean;
  /** Came through this club's academy. */
  academy?: number;
}

export interface ManagerLine { season: number; clubId: number | null; w: number; d: number; l: number; pos?: number }
export interface Manager {
  id: number; name: string; nat: string; age: number;
  /** Overall rating: a weighted mix of the four attributes below. */
  rating: number;
  /** Tactics: game plans and in-match decisions (the biggest effect on results). */
  tac: number;
  /** Motivation: lifts the players' morale and keeps it up. */
  mot: number;
  /** Leadership / man-management: keeps the dressing room together, softens the blow when players are left out. */
  lead: number;
  /** Player development: how quickly young players improve under him. */
  dev: number;
  formation: string; style: Style; clubId: number | null; wage: number;
  cur: ManagerLine; history: ManagerLine[]; trophies: Trophy[];
  /** How well he and the current club suit each other, beyond style (hidden, -2.5 to 2.5). Rolled when he joins. */
  chem?: number;
  /** Dressing room at the current club, 0-100: rises with wins and leadership, collapses with bad runs. */
  room?: number;
  /** Matches in charge of the current club (the board and the players only know what they have after a while). */
  games?: number;
  /** the club that last sacked him: its board won't take him back */
  sackedBy?: number;
}

export interface Lineup { formation: string; starters: number[]; bench: number[] }

/** A player's all-time record at one club (kept after he leaves or retires). */
export interface LedgerLine {
  name: string; pos: Pos; nat: string; apps: number; goals: number; assists: number; cs: number;
  first: number; last: number; trophies: number; academy?: boolean;
}
export interface ClubRecords {
  bigWin?: { gf: number; ga: number; opp: number; season: number; comp: string };
  bigLoss?: { gf: number; ga: number; opp: number; season: number; comp: string };
  buy?: { pid: number; name: string; fee: number; season: number; club: number | null };
  sale?: { pid: number; name: string; fee: number; season: number; club: number | null };
}
export interface ClubSeason { season: number; leagueId: number; pos: number; note?: string }

export interface Club {
  id: number; leagueId: number; name: string; short: string; colors: [string, string];
  rep: number; appeal: number; titles: number; expect: number;
  budget: number; wageBudget: number; managerId: number | null;
  lineup: Lineup | null; trophies: Trophy[];
  /** User club only: let the coach pick the team before every match. */
  autoPick: boolean;
  /** User club only: the user changed the lineup for the next match. */
  userEdited: boolean;
  plan: CoachPlan | null;
  /** The club's footballing philosophy: managers whose style matches it get more out of the players. */
  culture?: Style;
  /** Non-league cup sides exist only as a name and a rating: no players, no manager. */
  squadless?: boolean;
  /** All-time player records at the club (since the career started). */
  ledger?: Record<number, LedgerLine>;
  records?: ClubRecords;
  /** Final league position each season. */
  past?: ClubSeason[];
}
export interface CoachPlan { vs: number; formation: string; notes: string[]; missing: string[] }
/** pro = a division with fixtures; nonleague = pool of cup sides below the pyramid; foreign = rest-of-Europe clubs (no league fixtures). */
export type LeagueKind = 'pro' | 'nonleague' | 'foreign';
export interface League { id: number; name: string; country: string; nat: string; clubIds: number[]; tier: number; kind: LeagueKind }

export interface GoalEvent { min: number; home: boolean; scorer: number | null; assist: number | null; /** Scorer name for sides without a stored squad. */ name?: string }
export interface Fixture {
  id: number; leagueId: number; round: number; day: number; home: number; away: number;
  played: boolean; hg: number; ag: number; events?: GoalEvent[];
  /** Competition id; undefined = league match. */
  comp?: string;
  tie?: number; leg?: 1 | 2; neutral?: boolean;
  aet?: boolean; pens?: [number, number];
  label?: string;
}

// ---------- Cups, Europe and play-offs ----------
export type CompKind = 'cup' | 'super' | 'euro' | 'playoff';
/** What happens when a knockout tie is level after normal time: extra time & penalties, or the higher seed goes through. */
export type TieRule = 'pens' | 'seed';
export interface CompRound {
  name: string; legs: 1 | 2;
  /** Two-legged rounds: [leg 1, leg 2]. Single-leg rounds: ties are spread over these days in turn. */
  days: number[];
  /** Clubs entering the competition at this round. */
  join: number[];
  /** Clubs entering from a league table, resolved when the round is drawn (e.g. the 16th-placed top-flight club). */
  pick?: { leagueId: number; pos: number }[];
  drawn: boolean;
  /** Who plays at home (single leg) or hosts the first leg: drawn, the lower-ranked side, the worse seed (so the better seed hosts the second leg), or the first club listed. */
  host: 'draw' | 'lower' | 'seed' | 'first';
  neutral?: boolean;
  /** draw = open draw; seeded = best seed v worst seed; bracket = winners of neighbouring ties meet. */
  pairing?: 'draw' | 'seeded' | 'bracket';
}
export interface Tie {
  id: number; round: number; a: number; b: number; fx: number[]; winner: number | null;
  bye?: boolean;
  /** Seeding positions (lower = better) used for 'seed' tie-breaks and bracket order. */
  sa?: number; sb?: number;
}
export interface CompStat { name: string; clubId: number; apps: number; goals: number; assists: number }
export interface LeaguePhase { clubs: number[]; pots: number[][]; mds: number; done: boolean }
export interface Comp {
  id: string; name: string; short: string; kind: CompKind; nat: string | null; season: number;
  rounds: CompRound[]; ties: Tie[]; rule: TieRule;
  lp?: LeaguePhase;
  winner: number | null; runnerUp: number | null;
  stats: Record<number, CompStat>;
  /** Seeding positions of the clubs (league position or league-phase rank; lower is better). */
  seeds?: Record<number, number>;
  /** Prize money for winning it (half goes to the transfer budget). */
  prize?: number;
  /** Play-offs: which league they decide and what for. */
  po?: { leagueId: number; kind: 'promotion' | 'relegation' | 'playout'; upper?: number; lower?: number };
}
export interface CompResult { id: string; name: string; short: string; winner: number; runnerUp: number | null; score?: string; top?: { name: string; goals: number } }

export interface Award { title: string; playerId?: number; managerId?: number; name: string; club: string; detail: string }
export interface LeagueHistory {
  leagueId: number; champion: number; table: { clubId: number; pts: number; gd: number }[];
  awards: Award[]; tots: { playerId: number; name: string; pos: Pos; club: string; rating: number }[];
  promoted?: number[]; relegated?: number[];
}
export interface BoardReview {
  expect: number; pos: number; oldBudget: number; budget: number; oldWageBudget: number; wageBudget: number; verdict: string; note?: string;
  /** v2.1: what happened to the money left over (kept in the transfer budget, added to wages, taken by the board). */
  carry?: number; fromSavings?: number; kept?: number;
}
export interface SeasonHistory {
  season: number; leagues: LeagueHistory[]; userPos: number; userClubId: number; board?: BoardReview;
  cups?: CompResult[];
  /** How the user's club did in each competition. */
  userCups?: { id: string; name: string; short: string; kind: CompKind; text: string }[];
  /** League the user's club played in that season. */
  userLeague?: number;
}

export interface News { season: number; day: number; text: string; kind: 'transfer' | 'result' | 'award' | 'info' }

export interface World {
  version: number; seed: number; season: number; day: number; userClubId: number;
  players: Record<number, Player>; managers: Record<number, Manager>;
  clubs: Club[]; leagues: League[]; fixtures: Fixture[];
  history: SeasonHistory[]; news: News[]; nextId: number;
  settings: { halfMinutes: number; difficulty: Difficulty; sound: boolean; assist: boolean };
  pendingReview: number | null;
  /** Negotiation cool-downs: key -> absolute day until which talks are blocked. */
  talks: Record<string, number>;
  /** v2.1: bids AI clubs have made for the user's players without being asked; each stays open for a week. */
  bids?: { pid: number; clubId: number; fee: number; until: number; countered?: boolean }[];
  /** This season's cups, European competitions and play-offs. */
  comps: Comp[];
  /** Winners of last season's competitions (comp id -> club), for super cups and European places. */
  holders: Record<string, number>;
  /** European coefficient: season scores per country, newest last. */
  coef: Record<string, number[]>;
  /** Clubs entering this/next season's European competitions. */
  euro: { ucl: number[]; uel: number[]; uecl: number[] } | null;
  /** Players the user is keeping an eye on. */
  watch: number[];
  nextTie: number;
  /** Retired players who are still remembered (watchlist and club legends). */
  retired?: Record<number, { name: string; season: number; age: number; clubId: number | null }>;
  /** Set by the v2 migration: the current season's calendar must be rebuilt. */
  rebuild?: boolean;
  /** The board dismissed the user (club dropped out of the pyramid); pick a new club. */
  jobless?: boolean;
}

export interface Standing {
  clubId: number; p: number; w: number; d: number; l: number; gf: number; ga: number; gd: number; pts: number;
  form: string[];
}
