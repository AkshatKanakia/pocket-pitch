export type Pos = 'GK' | 'CB' | 'LB' | 'RB' | 'DM' | 'CM' | 'AM' | 'LW' | 'RW' | 'ST';
export type Style = 'attacking' | 'balanced' | 'defensive' | 'possession' | 'counter';
export type Difficulty = 'easy' | 'normal' | 'hard';

export interface Attrs { pac: number; sho: number; pas: number; dri: number; def: number; phy: number; gk: number }

export interface SeasonLine {
  season: number; clubId: number | null;
  apps: number; goals: number; assists: number; cs: number; ratingSum: number;
  /** OVR at the start of the season (filled when the line is created) and at the end (filled when archived). */
  ovr0?: number; ovr?: number;
  /** Cards this season (5 yellows = 1-match ban). */
  yellows?: number; reds?: number;
  /** League starts (apps also counts substitute appearances). */
  starts?: number;
}
export interface Injury { type: string; until: number /* absolute day the player is fit again */ }
export interface Trophy { season: number; title: string }

export interface Player {
  id: number; name: string; nat: string; age: number; pos: Pos; role: string;
  attrs: Attrs; ovr: number; pot: number; xp: number;
  clubId: number | null; wage: number; contractEnd: number; value: number; num: number;
  /** Match ratings from the last five appearances, newest last. */
  form: number[]; injury: Injury | null; /** League matches still to serve. */ ban: number;
  /** Match fitness 0-100: drops when he plays, recovers day by day. */
  fitness: number;
  /** Happiness 0-100: rises with playing time, good games and wins. */
  morale: number;
  skin: number; hair: number;
  cur: SeasonLine; history: SeasonLine[]; trophies: Trophy[];
  retired?: boolean;
}

export interface ManagerLine { season: number; clubId: number | null; w: number; d: number; l: number; pos?: number }
export interface Manager {
  id: number; name: string; nat: string; age: number; rating: number;
  formation: string; style: Style; clubId: number | null; wage: number;
  cur: ManagerLine; history: ManagerLine[]; trophies: Trophy[];
}

export interface Lineup { formation: string; starters: number[]; bench: number[] }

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
}
export interface CoachPlan { vs: number; formation: string; notes: string[]; missing: string[] }
export interface League { id: number; name: string; country: string; nat: string; clubIds: number[] }

export interface GoalEvent { min: number; home: boolean; scorer: number | null; assist: number | null }
export interface Fixture {
  id: number; leagueId: number; round: number; day: number; home: number; away: number;
  played: boolean; hg: number; ag: number; events?: GoalEvent[];
}

export interface Award { title: string; playerId?: number; managerId?: number; name: string; club: string; detail: string }
export interface LeagueHistory {
  leagueId: number; champion: number; table: { clubId: number; pts: number; gd: number }[];
  awards: Award[]; tots: { playerId: number; name: string; pos: Pos; club: string; rating: number }[];
}
export interface BoardReview { expect: number; pos: number; oldBudget: number; budget: number; oldWageBudget: number; wageBudget: number; verdict: string }
export interface SeasonHistory { season: number; leagues: LeagueHistory[]; userPos: number; userClubId: number; board?: BoardReview }

export interface News { season: number; day: number; text: string; kind: 'transfer' | 'result' | 'award' | 'info' }

export interface World {
  version: number; seed: number; season: number; day: number; userClubId: number;
  players: Record<number, Player>; managers: Record<number, Manager>;
  clubs: Club[]; leagues: League[]; fixtures: Fixture[];
  history: SeasonHistory[]; news: News[]; nextId: number;
  settings: { halfMinutes: number; difficulty: Difficulty };
  pendingReview: number | null;
  /** Negotiation cool-downs: key -> absolute day until which talks are blocked. */
  talks: Record<string, number>;
}

export interface Standing {
  clubId: number; p: number; w: number; d: number; l: number; gf: number; ga: number; gd: number; pts: number;
  form: string[];
}
