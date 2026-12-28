import Phaser from 'phaser';
import { FORMATIONS, POS_GROUP, clamp, rng } from '../game/core';
import type { Attrs, Difficulty, GoalEvent, Pos, Style } from '../game/types';

export interface MatchPlayer { id: number; name: string; num: number; pos: Pos; attrs: Attrs; skin: number; hair: number; ovr: number; fitness: number }
export interface MatchTeam { name: string; short: string; colors: [string, string]; formation: string; style: Style; human: boolean; players: MatchPlayer[]; bench: MatchPlayer[]; /** Shirt design (club id % 8, same as the kit icons). */ pattern?: number }
export interface MatchStats { poss: number[]; shots: number[]; onTarget: number[]; passes: number[]; comp: number[]; tackles: number[]; inter: number[]; fouls: number[]; corners: number[] }
export interface MatchResult { hg: number; ag: number; events: GoalEvent[]; minute: number; finished: boolean; perf: Record<number, number>; stats: MatchStats; cards: { id: number; yellows: number; red: boolean }[]; subs: { off: number; on: number; min: number }[]; aet?: boolean; pens?: [number, number] }
export interface MatchSetup {
  home: MatchTeam; away: MatchTeam; halfSeconds: number; difficulty: Difficulty; onEnd: (r: MatchResult) => void;
  /** Passes are aimed at the intended receiver (on by default). */
  assist?: boolean; sound?: boolean;
  /** Knockout tie: aggregate before this match (home side first). Level after 90 minutes means extra time and penalties. */
  knockout?: { agg: [number, number]; label: string };
}

// Pitch geometry in metres
const L = 105, W = 68, PX = 8, M = 44, CY = 34;
const GOAL_HALF = 3.66, BAR = 2.44, BOX_D = 16.5, BOX_HALF = 20.16, WALL_D = 9.15;
const G = 20, DT = 1 / 60, FRICTION = 0.6;
const VIEW_W = 640, VIEW_H = 360;
const PXF = '"Press Start 2P", monospace';
const INK = 0x080b1f;
const SKIN = [0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524];
const HAIR = [0x2b1b0e, 0x111111, 0x6b4423, 0xd6a84f, 0xb5482a, 0x3a3a3a];

type Restart = 'kickoff' | 'throw' | 'corner' | 'goalkick' | 'freekick' | 'penalty';
interface PStat { passes: number; comp: number; tackles: number; inter: number; shots: number; onTarget: number; saves: number }
interface T { idx: 0 | 1; side: 1 | -1; info: MatchTeam; players: P[]; score: number; human: boolean; kit: number; kit2: number; gkKit: number; pat: number; bench: MatchPlayer[]; subsUsed: number; nextSub: number }
interface P {
  info: MatchPlayer; a: Attrs; team: T; gk: boolean; pos: Pos; ax: number; ay: number;
  x: number; y: number; vx: number; vy: number; fx: number; fy: number; dvx: number; dvy: number;
  stun: number; fall: number; slide: number; sdx: number; sdy: number; slideHit: boolean;
  lunge: number; ldx: number; ldy: number; lungeHit: boolean;
  cooldown: number; tackleCd: number; protect: number; decide: number; setPiece: Restart | null;
  hold: { x: number; y: number } | null; yellow: number; off: boolean; anim: number; rx: number; ry: number; st: PStat;
  /** Energy left in this match (1 = fresh); tired players are slower. */
  energy: number;
  /** Goalkeeper dive: time left and direction (+1/-1 on the y axis). */
  dive: number; ddy: number;
  /** Attacking run in behind: time left, direction, and cooldown before the next one. */
  run: number; rux: number; ruy: number; runCd: number;
}
type KickKind = 'pass' | 'through' | 'lob' | 'cross' | 'shot' | 'clear';
interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; shot: boolean; receiver: P | null; kind?: KickKind; spin?: number; pen?: boolean }
/** One replay frame: ball plus every player's drawable state. */
interface Frame { b: [number, number, number]; p: number[][] }
const FRAME_KEYS = ['x', 'y', 'vx', 'vy', 'fx', 'fy', 'anim', 'slide', 'fall', 'lunge', 'ldx', 'ldy', 'sdx', 'stun', 'dive', 'ddy'] as const;
interface Pop { t: Phaser.GameObjects.Text; life: number }
interface Excl { x: number; y: number; r: number; team: T }

const hex = (s: string) => parseInt(s.replace('#', ''), 16);
const cdist = (a: number, b: number) => Math.hypot(((a >> 16) & 255) - ((b >> 16) & 255), ((a >> 8) & 255) - ((b >> 8) & 255), (a & 255) - (b & 255));
const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const t = l2 ? clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
/** Difficulty only changes how the AI plays against a human team. */
const DIFF: Record<Difficulty, { spd: number; err: number; tk: number; win: number; gk: number }> = {
  easy: { spd: 0.92, err: 1.5, tk: 0.55, win: -0.1, gk: -0.08 },
  normal: { spd: 0.97, err: 1.15, tk: 0.8, win: -0.03, gk: 0 },
  hard: { spd: 1.0, err: 0.9, tk: 1.05, win: 0.04, gk: 0.06 },
};
const NEUTRAL = { spd: 1, err: 1, tk: 1, win: 0, gk: 0 };
type Mod = typeof NEUTRAL;
/** Average rating of a team's starting eleven. */
const teamOvr = (t: MatchTeam) => { const xs = t.players.slice(0, 11).map(p => p.ovr); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 70; };
/**
 * How the AI plays against a human team: the difficulty setting, adjusted by the gap in quality between the two
 * elevens, so a much better side is quicker, sharper and harder to get past, and a much weaker one is easier to beat.
 */
export function aiModifier(diff: Difficulty, aiOvr: number, humanOvr: number): Mod {
  const d = DIFF[diff], g = clamp(aiOvr - humanOvr, -12, 12);
  return { spd: d.spd * (1 + g * 0.004), err: d.err * clamp(1 - g * 0.03, 0.6, 1.4), tk: d.tk * clamp(1 + g * 0.035, 0.6, 1.45), win: d.win + g * 0.006, gk: d.gk + g * 0.004 };
}

function physics(b: Ball, dt: number) {
  if (b.z > 0 || b.vz > 0) {
    b.vz -= G * dt; b.z += b.vz * dt;
    if (b.z <= 0) { b.z = 0; if (b.vz < -3) { b.vz = -b.vz * 0.45; b.vx *= 0.75; b.vy *= 0.75; } else b.vz = 0; }
  } else {
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 0) { const ns = Math.max(0, sp - (FRICTION * sp + 1.5) * dt); b.vx *= ns / sp; b.vy *= ns / sp; }
  }
  b.x += b.vx * dt; b.y += b.vy * dt;
}

// A rolling ball slows as dv/dt = -(FRICTION·v + 1.5), so its speed, travel time and distance have closed forms.
const KF = 1.5 / FRICTION;
/** Distance a ground ball rolls while slowing from v0 to ve. */
const rollDist = (v0: number, ve: number) => (v0 - ve) / FRICTION - KF / FRICTION * Math.log((v0 + KF) / (ve + KF));
const rollTime = (v0: number, ve: number) => Math.log((v0 + KF) / (ve + KF)) / FRICTION;
/** Kick speed that covers d metres and still has speed ve when it gets there. */
function speedFor(d: number, ve: number): number {
  let lo = ve, hi = 70;
  for (let i = 0; i < 28; i++) { const m = (lo + hi) / 2; if (rollDist(m, ve) < d) lo = m; else hi = m; }
  return hi;
}
/** Seconds for a ball kicked at v0 to roll d metres (Infinity if it stops short). */
function arriveTime(v0: number, d: number): number {
  if (rollDist(v0, 0) < d) return Infinity;
  let lo = 0, hi = v0;
  for (let i = 0; i < 28; i++) { const m = (lo + hi) / 2; if (rollDist(v0, m) > d) lo = m; else hi = m; }
  return rollTime(v0, lo);
}

/** Tiny synthesized sound effects (no audio files). */
class Sfx {
  ctx: AudioContext | null = null;
  private crowd: AudioBufferSourceNode | null = null;
  private crowdGain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  constructor(public on: boolean) {
    if (!on) return;
    try { this.ctx = new AudioContext(); } catch { this.ctx = null; }
  }
  private ok() { return this.on && this.ctx && this.ctx.state !== 'closed'; }
  private noiseBuf() {
    if (!this.noise && this.ctx) {
      const n = this.ctx.sampleRate * 2, buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      this.noise = buf;
    }
    return this.noise!;
  }
  private tone(freq: number, len: number, type: OscillatorType, vol: number, at = 0, slide?: number) {
    if (!this.ok()) return;
    const c = this.ctx!, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + len);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + len + 0.02);
  }
  private burst(len: number, vol: number, freq: number, at = 0, q = 1) {
    if (!this.ok()) return;
    const c = this.ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.25, len / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(c.destination); s.start(t); s.stop(t + len + 0.05);
  }
  kick(power: number) { this.tone(140, 0.09, 'sine', 0.25 + power * 0.25, 0, 55); this.burst(0.05, 0.08 + power * 0.1, 1800, 0, 0.8); }
  thud() { this.tone(90, 0.12, 'sine', 0.3, 0, 45); }
  whistle(n = 1, long = false) {
    for (let i = 0; i < n; i++) {
      const at = i * 0.32, len = long && i === n - 1 ? 0.75 : 0.22;
      this.tone(2350, len, 'square', 0.035, at); this.tone(2420, len, 'sine', 0.05, at);
    }
  }
  roar(big = true) {
    this.burst(big ? 3.2 : 1.4, big ? 0.35 : 0.16, 700, 0, 0.6);
    if (big) [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, 'square', 0.05, 0.1 + i * 0.11));
  }
  groan() { this.burst(1.3, 0.14, 380, 0, 0.7); }
  startCrowd() {
    if (!this.ok() || this.crowd) return;
    const c = this.ctx!, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf(); s.loop = true; f.type = 'lowpass'; f.frequency.value = 520; g.gain.value = 0.035;
    s.connect(f).connect(g).connect(c.destination); s.start();
    this.crowd = s; this.crowdGain = g;
  }
  setOn(on: boolean) {
    this.on = on;
    if (on && !this.ctx) { try { this.ctx = new AudioContext(); } catch { this.ctx = null; } }
    if (this.crowdGain) this.crowdGain.gain.value = on ? 0.035 : 0;
    if (on) this.startCrowd();
  }
  close() { try { this.crowd?.stop(); void this.ctx?.close(); } catch { /* already closed */ } }
}

export class MatchScene extends Phaser.Scene {
  private teams!: [T, T];
  private all: P[] = [];
  private ball: Ball = { x: L / 2, y: CY, z: 0, vx: 0, vy: 0, vz: 0, shot: false, receiver: null };
  private owner: P | null = null;
  private lastKicker: P | null = null;
  private lastTouch: P | null = null;
  private assistCand: P | null = null;
  private lastShooter: P | null = null;
  private pending: P | null = null;
  private ctrl: P | null = null;
  phase: 'play' | 'dead' | 'over' = 'dead';
  paused = false;
  private deadT = 0;
  private restart: { type: Restart; team: T; x: number; y: number; taker: P; ux: number; uy: number } | null = null;
  private spot: { x: number; y: number } | null = null;
  private afterDead: (() => void) | null = null;
  half = 1; t = 0;
  private goals: GoalEvent[] = [];
  private path: { x: number; y: number; z: number }[] = [];
  private reach = new Map<P, { i: number; d: number }>();
  private chaser: (P | null)[] = [null, null];
  private near2: (P | null)[][] = [[null, null], [null, null]];
  private ex: Excl | null = null;
  private g!: Phaser.GameObjects.Graphics;
  private ui!: Phaser.GameObjects.Graphics;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private acc = 0; private cam = { x: L / 2, y: CY };
  private stamina = 1; private charge = 0; private charging = false;
  private bannerT = 0; private hudCache = '';
  private pops: Pop[] = [];
  private dust: { x: number; y: number; life: number }[] = [];
  stats: MatchStats = { poss: [0, 0], shots: [0, 0], onTarget: [0, 0], passes: [0, 0], comp: [0, 0], tackles: [0, 0], inter: [0, 0], fouls: [0, 0], corners: [0, 0] };
  speedMul = 1;
  /** Players who were substituted off: their stats and cards still count. */
  private retired: { info: MatchPlayer; st: PStat; yellow: number }[] = [];
  private subsLog: { off: number; on: number; min: number }[] = [];
  private subOff: number | null = null;
  /** Skip popups and effects (used by automated tests). */
  silent = false;
  private sfx!: Sfx;
  /** Attackers caught offside when the last pass was played; touching the ball before a defender does is an offence. */
  private offside: Set<P> | null = null;
  /** Last few seconds of play for the goal replay (30 frames a second). */
  private frames: Frame[] = [];
  private frameTick = 0;
  private replay: { frames: Frame[]; t: number } | null = null;
  private replayText: Phaser.GameObjects.Text | null = null;
  /** Penalty shootout state. */
  private so: { order: P[][]; idx: [number, number]; kicks: boolean[][]; turn: 0 | 1; shotT: number; live: boolean } | null = null;
  private pens: [number, number] | null = null;
  private forcedTaker: P | null = null;
  /** Teammate the pass button would pick right now (drawn under him). */
  private aimTarget: P | null = null;
  private aimT = 0;
  private padPrev: boolean[] = [];
  private padNow: boolean[] = [];
  /** The AI's modifiers against a human team (difficulty plus the quality gap). */
  private aiMod: Mod = NEUTRAL;

  constructor(private setup: MatchSetup, private root: HTMLElement) { super('match'); }

  // ---------- setup ----------
  create() {
    const mk = (info: MatchTeam, idx: 0 | 1): T => ({ idx, side: idx === 0 ? 1 : -1, info, players: [], score: 0, human: info.human, kit: hex(info.colors[0]), kit2: hex(info.colors[1]), gkKit: 0, pat: info.pattern ?? 0, bench: (info.bench ?? []).slice(), subsUsed: 0, nextSub: 55 + Math.floor(rng.next() * 10) });
    const home = mk(this.setup.home, 0), away = mk(this.setup.away, 1);
    if (cdist(home.kit, away.kit) < 130) {
      // away side change to their second colours, or a plain white/black change strip
      [away.kit, away.kit2] = [away.kit2, away.kit];
      if (cdist(home.kit, away.kit) < 130) { away.kit = cdist(home.kit, 0xffffff) > cdist(home.kit, 0x111827) ? 0xffffff : 0x111827; away.pat = 0; }
    }
    const gkOpts = [0xa3e635, 0xf97316, 0xa855f7, 0x22d3ee, 0xf472b6];
    home.gkKit = gkOpts.find(c => cdist(c, home.kit) > 150 && cdist(c, away.kit) > 150) ?? gkOpts[0];
    away.gkKit = gkOpts.find(c => c !== home.gkKit && cdist(c, home.kit) > 150 && cdist(c, away.kit) > 150) ?? gkOpts[1];
    this.teams = [home, away];
    const human = this.teams.find(t => t.human), cpu = this.teams.find(t => !t.human);
    if (human && cpu) this.aiMod = aiModifier(this.setup.difficulty, teamOvr(cpu.info), teamOvr(human.info));
    for (const tm of this.teams) {
      const slots = FORMATIONS[tm.info.formation] ?? FORMATIONS['4-4-2'];
      tm.info.players.slice(0, 11).forEach((info, i) => {
        const s = slots[i];
        const p: P = {
          info, a: info.attrs, team: tm, gk: s.pos === 'GK', pos: s.pos, ax: s.x, ay: s.y, x: 0, y: 0, vx: 0, vy: 0, fx: tm.side, fy: 0, dvx: 0, dvy: 0,
          stun: 0, fall: 0, slide: 0, sdx: 0, sdy: 0, slideHit: false, lunge: 0, ldx: 0, ldy: 0, lungeHit: false,
          cooldown: 0, tackleCd: 0, protect: 0, decide: 0, setPiece: null, hold: null, yellow: 0, off: false, anim: rng.next() * 6, rx: 0, ry: 0,
          st: { passes: 0, comp: 0, tackles: 0, inter: 0, shots: 0, onTarget: 0, saves: 0 },
          energy: clamp((info.fitness ?? 100) / 100, 0.3, 1),
          dive: 0, ddy: 0, run: 0, rux: 0, ruy: 0, runCd: 2 + rng.next() * 4,
        };
        const h = this.homePos(p); p.x = h.x; p.y = h.y;
        tm.players.push(p); this.all.push(p);
      });
    }
    this.drawPitch();
    this.g = this.add.graphics();
    this.ui = this.add.graphics().setScrollFactor(0).setDepth(30);
    this.cameras.main.setBounds(0, 0, L * PX + 2 * M, W * PX + 2 * M).setRoundPixels(true);
    this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,Z,X,C,V,J,K,L,I,M,H,SHIFT,SPACE,ESC,P') as Record<string, Phaser.Input.Keyboard.Key>;
    this.sfx = new Sfx(!this.silent && this.setup.sound !== false);
    this.sfx.startCrowd();
    this.buildHud();
    this.setRestart('kickoff', home, L / 2, CY, 'KICK OFF', 1.8);
    this.renderAgg();
    this.events.once('destroy', () => this.sfx.close());
  }

  /** The stadium is drawn once into a texture: crowd, ad boards, striped grass and pixel-perfect lines. */
  private drawPitch() {
    const Wd = L * PX + 2 * M, Hd = W * PX + 2 * M;
    const g = this.add.graphics();
    const r = (c: number, x: number, y: number, w: number, h: number, a = 1) => g.fillStyle(c, a).fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
    r(0x0f1a45, 0, 0, Wd, Hd);
    // the crowd, mostly in the two clubs' colours
    const [h, a] = this.teams;
    const shirts = [h.kit, h.kit, h.kit2, a.kit, a.kit2, 0xfff6dc, 0x2a3c80, 0x1b2b66];
    const fan = (x: number, y: number) => {
      if (Math.random() < 0.12) return;
      r(shirts[Math.floor(Math.random() * shirts.length)], x, y + 2, 4, 3);
      r(SKIN[Math.floor(Math.random() * SKIN.length)], x + 1, y, 2, 2);
    };
    for (let y = 2; y < M - 20; y += 6) for (let x = 2 + (y % 12 ? 3 : 0); x < Wd - 5; x += 6) { fan(x, y); fan(x, Hd - y - 6); }
    for (let x = 2; x < M - 24; x += 6) for (let y = M - 18; y < Hd - M + 12; y += 6) { fan(x, y); fan(Wd - x - 5, y); }
    // advertising boards
    const boards = [0xffd23f, 0x1f8b95, h.kit, 0xff5d6c, 0x5ab8ff, a.kit];
    for (const y of [M - 18, Hd - M + 10]) {
      r(INK, M - 12, y - 1, L * PX + 24, 10);
      for (let i = 0, x = M - 11; x < Wd - M + 11; i++, x += 56) {
        const w = Math.min(54, Wd - M + 11 - x), c = boards[i % boards.length];
        r(c, x, y, w, 8);
        r(0xfff6dc, x + 6, y + 3, Math.min(14, w - 8), 2); r(0xfff6dc, x + 24, y + 3, Math.min(6, Math.max(0, w - 26)), 2);
      }
    }
    // grass with mowing stripes and a little texture
    r(0x2a9152, M - 8, M - 8, L * PX + 16, W * PX + 16);
    const bands = 14, bw = L * PX / bands;
    for (let i = 0; i < bands; i++) r(i % 2 ? 0x2f9e58 : 0x38ad63, M + i * bw, M, bw, W * PX);
    for (let y = M - 8; y < M + W * PX + 8; y += 4) for (let x = M - 8 + ((y / 4) % 2) * 2; x < M + L * PX + 8; x += 4) if (Math.random() < 0.16) r(0x000000, x, y, 2, 2, 0.06);
    // markings, 2px wide
    const LINE = 0xf4f7ec;
    const X = (m: number) => M + m * PX, Y = (m: number) => M + m * PX;
    const ln = (x: number, y: number, w: number, hh: number) => r(LINE, x, y, w, hh);
    const box = (x: number, y: number, w: number, hh: number) => { ln(x - 1, y - 1, w + 2, 2); ln(x - 1, y + hh - 1, w + 2, 2); ln(x - 1, y - 1, 2, hh + 2); ln(x + w - 1, y - 1, 2, hh + 2); };
    const ring = (cx: number, cy: number, rad: number, keep?: (x: number, y: number) => boolean) => {
      const n = Math.ceil(rad * 7);
      for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, x = cx + Math.cos(t) * rad, y = cy + Math.sin(t) * rad; if (!keep || keep(x, y)) ln(x - 1, y - 1, 2, 2); }
    };
    box(X(0), Y(0), L * PX, W * PX);
    ln(X(L / 2) - 1, Y(0), 2, W * PX);
    ring(X(L / 2), Y(CY), 9.15 * PX); ln(X(L / 2) - 2, Y(CY) - 2, 4, 4);
    for (const s of [0, 1]) {
      box(s ? X(L - BOX_D) : X(0), Y(CY - BOX_HALF), BOX_D * PX, BOX_HALF * 2 * PX);
      box(s ? X(L - 5.5) : X(0), Y(CY - 9.16), 5.5 * PX, 18.32 * PX);
      const spot = X(s ? L - 11 : 11);
      ln(spot - 2, Y(CY) - 2, 4, 4);
      ring(spot, Y(CY), 9.15 * PX, x => (s ? x < X(L - BOX_D) - 2 : x > X(BOX_D) + 2));
      // the goal: net, then posts and bar
      const gx = s ? X(L) + 1 : X(0) - 19, gy = Y(CY - GOAL_HALF), gh = GOAL_HALF * 2 * PX;
      r(0x0b2a18, gx, gy, 18, gh, 0.55);
      for (let i = 0; i <= 18; i += 3) r(0xdfe6ee, gx + i, gy, 1, gh, 0.45);
      for (let j = 0; j <= gh; j += 3) r(0xdfe6ee, gx, gy + j, 18, 1, 0.45);
      r(0xffffff, gx, gy - 2, 18, 3); r(0xffffff, gx, gy + gh - 1, 18, 3); r(0xffffff, s ? gx : gx + 16, gy - 2, 3, gh + 4);
      r(INK, gx, gy + 1, 18, 1, 0.5);
    }
    // corner arcs and flags
    for (const [cx, cy] of [[0, 0], [L, 0], [0, W], [L, W]]) {
      ring(X(cx), Y(cy), PX, (x, y) => x >= X(0) - 1 && x <= X(L) + 1 && y >= Y(0) - 1 && y <= Y(W) + 1);
      r(0xffffff, X(cx) - 1, Y(cy) - 12, 1, 12); r(0xffd23f, X(cx) - (cx ? 5 : -0), Y(cy) - 12, 5, 4);
    }
    g.generateTexture('pitch', Wd, Hd);
    g.destroy();
    this.add.image(0, 0, 'pitch').setOrigin(0, 0).setDepth(-1);
  }

  private buildHud() {
    const [h, a] = this.teams;
    const chip = (t: T) => `<span class="m-chip" style="background:#${t.kit.toString(16).padStart(6, '0')}"></span>`;
    const hud = document.createElement('div');
    hud.className = 'm-hud';
    hud.innerHTML = `
      <div class="m-score">${chip(h)}<b>${h.info.short}</b><span id="m-sc">0 – 0</span><b>${a.info.short}</b>${chip(a)}<span class="m-clock" id="m-clock">0'</span></div>
      <div class="m-sub-score" id="m-agg"></div>
      <div class="m-banner" id="m-banner"></div>
      <div class="m-ctrl" id="m-ctrl"></div>
      <div class="m-help" id="m-help"><div class="m-help-tip">Controls <kbd>H</kbd></div><div class="m-help-full">Move <kbd>WASD</kbd>/<kbd>Arrows</kbd> · Sprint <kbd>Shift</kbd> · Hide this <kbd>H</kbd><br>
        <b>Attack:</b> Pass <kbd>J</kbd>/<kbd>Z</kbd> · Through ball <kbd>L</kbd>/<kbd>C</kbd> · Lob/cross <kbd>I</kbd>/<kbd>V</kbd> · Shoot <kbd>K</kbd>/<kbd>X</kbd>/<kbd>Space</kbd> (hold = power)<br>
        <b>Defend:</b> Switch <kbd>J</kbd>/<kbd>Z</kbd> · Tackle <kbd>K</kbd>/<kbd>X</kbd>/<kbd>Space</kbd> · Pause &amp; subs <kbd>Esc</kbd> · Sound <kbd>M</kbd><br>
        <span class="muted">Controller: A pass · X through · Y lob · B shoot · RB sprint · Start pause</span></div></div>
      <div class="m-overlay hidden" id="m-overlay"></div>`;
    this.root.appendChild(hud);
    hud.addEventListener('click', e => {
      const el = (e.target as HTMLElement).closest('[data-m]') as HTMLElement | null;
      if (!el) return;
      if (el.dataset.m === 'resume') this.togglePause(false);
      if (el.dataset.m === 'sim') this.finish(false);
      if (el.dataset.m === 'done') this.finish(true);
      const ht = this.teams.find(t => t.human);
      if (ht && el.dataset.m === 'off') { this.subOff = Number(el.dataset.id); this.renderPause(); }
      if (ht && el.dataset.m === 'on' && this.subOff != null) {
        const p = ht.players.find(q => q.info.id === this.subOff), info = ht.bench.find(b => b.id === Number(el.dataset.id));
        if (p && info) this.substitute(ht, p, info);
        this.subOff = null; this.hudCache = ''; this.renderPause();
      }
    });
  }
  private el(id: string) { return this.root.querySelector('#' + id) as HTMLElement; }
  private banner(text: string, secs = 2) { const b = this.el('m-banner'); b.textContent = text; b.classList.add('show'); this.bannerT = secs; }

  private togglePause(on: boolean) {
    if (this.phase === 'over') return;
    this.paused = on;
    const o = this.el('m-overlay');
    o.classList.toggle('hidden', !on);
    if (on) this.renderPause();
  }
  private renderPause() {
    const o = this.el('m-overlay');
    const ht = this.teams.find(t => t.human);
    const bar = (e: number) => `<span class="m-en"><i style="width:${Math.round(e * 100)}%;background:${e > 0.75 ? '#2fd67b' : e > 0.55 ? '#ffcc33' : '#ff5d6c'}"></i></span>`;
    const subs = ht ? `<div class="m-subs"><h3>Substitutions <span class="muted">(${3 - ht.subsUsed} left)</span></h3>
      ${ht.subsUsed >= 3 || !ht.bench.length ? '<p class="muted">No substitutions left.</p>' : `<p class="muted">${this.subOff == null ? 'Pick a player to take off.' : 'Now pick who comes on.'}</p>
      <div class="m-subgrid"><div>${ht.players.filter(p => !p.off).map(p => `<button class="m-sub ${this.subOff === p.info.id ? 'sel' : ''}" data-m="off" data-id="${p.info.id}"><b>${p.pos}</b> ${p.info.name} ${bar(p.energy)}</button>`).join('')}</div>
      <div>${ht.bench.map(b => `<button class="m-sub" data-m="on" data-id="${b.id}" ${this.subOff == null ? 'disabled' : ''}><b>${b.pos}</b> ${b.name} <span class="muted">${b.ovr}</span> ${bar(b.fitness / 100)}</button>`).join('')}</div></div>`}</div>` : '';
    o.innerHTML = `<div class="m-panel"><h2>Paused</h2>
      <p>${this.teams[0].info.name} ${this.teams[0].score} – ${this.teams[1].score} ${this.teams[1].info.name} · ${this.minute()}'</p>
      ${subs}
      ${this.statsTable()}
      <button class="btn primary" data-m="resume">Resume</button>
      <button class="btn" data-m="sim">${this.so ? 'Sim the shootout' : 'Sim to full time'}</button></div>`;
  }
  /** Replaces a player on the pitch with one from the bench, in the same position. */
  private substitute(tm: T, p: P, info: MatchPlayer) {
    if (tm.subsUsed >= 3 || p.off) return;
    this.retired.push({ info: p.info, st: p.st, yellow: p.yellow });
    this.subsLog.push({ off: p.info.id, on: info.id, min: this.minute() });
    tm.bench = tm.bench.filter(b => b.id !== info.id);
    tm.subsUsed++;
    p.info = info; p.a = info.attrs; p.energy = clamp(info.fitness / 100, 0.3, 1); p.yellow = 0;
    p.st = { passes: 0, comp: 0, tackles: 0, inter: 0, shots: 0, onTarget: 0, saves: 0 };
    this.pop(p.x, p.y, `ON: ${info.name}`, this.tone(tm));
  }
  /** The AI changes tired players from around the hour mark. */
  private aiSubs(tm: T) {
    if (tm.subsUsed >= 3 || !tm.bench.length || this.minute() < tm.nextSub) return;
    tm.nextSub = this.minute() + 8 + Math.floor(rng.next() * 8);
    const tired = tm.players.filter(p => !p.off && !p.gk && p !== this.owner).sort((a, b) => a.energy - b.energy)[0];
    if (!tired || tired.energy > 0.8) return;
    const grp = POS_GROUP[tired.pos];
    const pool = tm.bench.filter(b => b.pos !== 'GK').sort((a, b) => (POS_GROUP[b.pos] === grp ? 10 : 0) + b.ovr - ((POS_GROUP[a.pos] === grp ? 10 : 0) + a.ovr));
    if (pool[0]) this.substitute(tm, tired, pool[0]);
  }
  private statsTable(): string {
    const s = this.stats, [h, a] = this.teams;
    const pt = s.poss[0] + s.poss[1] || 1;
    const pc = (i: number) => (s.passes[i] ? Math.round(s.comp[i] / s.passes[i] * 100) : 0);
    const rows: [string, string, string][] = [
      [`${Math.round(s.poss[0] / pt * 100)}%`, 'Possession', `${Math.round(s.poss[1] / pt * 100)}%`],
      [`${s.shots[0]} (${s.onTarget[0]})`, 'Shots (on target)', `${s.shots[1]} (${s.onTarget[1]})`],
      [`${s.comp[0]}/${s.passes[0]} · ${pc(0)}%`, 'Passes completed', `${s.comp[1]}/${s.passes[1]} · ${pc(1)}%`],
      [`${s.tackles[0]}`, 'Tackles won', `${s.tackles[1]}`],
      [`${s.inter[0]}`, 'Interceptions', `${s.inter[1]}`],
      [`${s.fouls[0]}`, 'Fouls', `${s.fouls[1]}`],
      [`${s.corners[0]}`, 'Corners', `${s.corners[1]}`],
    ];
    return `<table class="m-stats"><tr><th>${h.info.short}</th><th></th><th>${a.info.short}</th></tr>${rows.map(r => `<tr><td>${r[0]}</td><th>${r[1]}</th><td>${r[2]}</td></tr>`).join('')}</table>`;
  }
  private perf(): Record<number, number> {
    const out: Record<number, number> = {};
    const score = (s: PStat, yellow: number, off: boolean) => clamp(s.comp * 0.03 - (s.passes - s.comp) * 0.05 + s.tackles * 0.15 + s.inter * 0.1 + s.onTarget * 0.12 + s.saves * 0.2 - (yellow ? 0.3 : 0) - (off ? 1 : 0), -1.2, 1.5);
    for (const r of this.retired) out[r.info.id] = score(r.st, r.yellow, false);
    for (const p of this.all) out[p.info.id] = score(p.st, p.yellow, p.off);
    return out;
  }
  private finish(finished: boolean) {
    const et = this.half >= 3;
    const res: MatchResult = { hg: this.teams[0].score, ag: this.teams[1].score, events: this.goals, minute: finished ? (et ? 120 : 90) : this.minute(), finished, perf: this.perf(), stats: this.stats,
      cards: [...this.retired.filter(r => r.yellow > 0).map(r => ({ id: r.info.id, yellows: r.yellow, red: false })), ...this.all.filter(p => p.yellow > 0 || p.off).map(p => ({ id: p.info.id, yellows: p.yellow, red: p.off }))],
      subs: this.subsLog, aet: et || undefined, pens: finished && this.pens ? this.pens : undefined };
    this.phase = 'over'; this.paused = true; this.sfx.close();
    setTimeout(() => { this.game.destroy(true); this.root.innerHTML = ''; this.setup.onEnd(res); }, 0);
  }
  /** Extra-time halves last a third as long as normal halves (15 v 45 minutes). */
  private periodLen() { return this.half <= 2 ? this.setup.halfSeconds : this.setup.halfSeconds / 3; }
  private minute() {
    if (this.half >= 5) return 120;
    const [start, len] = this.half <= 2 ? [(this.half - 1) * 45, 45] : [90 + (this.half - 3) * 15, 15];
    return Math.min(start + len, start + Math.floor(this.t / this.periodLen() * len) + (this.t > 0 ? 1 : 0));
  }
  /** Knockout tie level on aggregate (no away goals)? */
  private tieLevel() {
    const k = this.setup.knockout;
    return !!k && k.agg[0] + this.teams[0].score === k.agg[1] + this.teams[1].score;
  }

  // ---------- helpers ----------
  private U(tm: T, x: number) { return tm.side === 1 ? x : L - x; }
  private goalX(tm: T) { return tm.side === 1 ? L : 0; }
  private ownGoalX(tm: T) { return tm.side === 1 ? 0 : L; }
  private opp(tm: T) { return this.teams[tm.idx === 0 ? 1 : 0]; }
  private homePos(p: P) { const s = p.team.side === 1; return { x: (s ? p.ax : 1 - p.ax) * L, y: (s ? p.ay : 1 - p.ay) * W }; }
  private ai(tm: T) { return !tm.human && this.opp(tm).human ? this.aiMod : NEUTRAL; }
  /** Pace drives top speed; dribbling decides how much speed you keep with the ball. */
  private maxSpeed(p: P) {
    let s = (4.0 + p.a.pac * 0.05) * this.ai(p.team).spd * (0.82 + 0.18 * p.energy);
    if (this.owner === p) s *= 0.78 + p.a.dri * 0.0016;
    return s;
  }
  private accel(p: P) { return 15 + p.a.pac * 0.18; }
  private nearestOpp(p: P, x = p.x, y = p.y): { o: P | null; d: number } {
    let o: P | null = null, d = 1e9;
    for (const q of this.opp(p.team).players) { if (q.off) continue; const dd = dist(x, y, q.x, q.y); if (dd < d) { d = dd; o = q; } }
    return { o, d };
  }
  private inBox(tm: T, x: number, y: number) { return this.U(tm, x) < BOX_D && Math.abs(y - CY) < BOX_HALF; } // tm's own box
  private seek(p: P, tx: number, ty: number, frac = 1) {
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    if (d < 0.15) { p.dvx = 0; p.dvy = 0; return; }
    const sp = this.maxSpeed(p) * frac * Math.min(1, d / 1.2);
    p.dvx = dx / d * sp; p.dvy = dy / d * sp;
  }
  private closest(tm: T, x: number, y: number, except: P | null = null): P | null {
    let b: P | null = null, bd = 1e9;
    for (const p of tm.players) { if (p.off || p.gk || p === except) continue; const d = dist(p.x, p.y, x, y); if (d < bd) { bd = d; b = p; } }
    return b;
  }
  /** Popup colour: green when it's good for the human, red when bad, gold for AI vs AI. */
  private tone(tm: T) { return tm.human ? '#4ade80' : this.opp(tm).human ? '#f87171' : '#fde68a'; }
  private pop(x: number, y: number, text: string, color = '#ffffff') {
    if (this.silent) return;
    if (this.pops.length > 6) this.pops.shift()!.t.destroy();
    const t = this.add.text(Math.round(M + x * PX), Math.round(M + y * PX - 34), text, { fontFamily: PXF, fontSize: '8px', color, stroke: '#080b1f', strokeThickness: 3 }).setOrigin(0.5).setDepth(20);
    this.pops.push({ t, life: 1 });
  }
  private puff(x: number, y: number) { if (!this.silent) this.dust.push({ x, y, life: 0.4 }); }

  // ---------- ball actions ----------
  private gain(p: P) {
    if (this.phase === 'play' && this.so?.live && p !== this.forcedTaker) { this.penResult(false); return; }
    if (this.phase === 'play' && this.offsideCall(p)) return;
    const pp = this.pending;
    if (pp) { if (p.team === pp.team && p !== pp) { this.stats.comp[p.team.idx]++; pp.st.comp++; } this.pending = null; }
    if (this.lastKicker && this.lastKicker.team === p.team && this.lastKicker !== p) this.assistCand = this.lastKicker;
    else if (!this.lastKicker || this.lastKicker.team !== p.team) this.assistCand = null;
    this.owner = p; this.lastTouch = p; this.ball.shot = false; this.ball.pen = false; this.ball.receiver = null; this.ball.z = 0; this.ball.vz = 0;
    p.decide = 0.25 + rng.next() * 0.2; p.lunge = 0;
    if (p.team.human && !p.gk) { this.ctrl = p; this.charging = false; this.charge = 0; }
    else {
      const ht = this.opp(p.team);
      if (ht.human && (!this.ctrl || dist(this.ctrl.x, this.ctrl.y, p.x, p.y) > 12)) this.ctrl = this.closest(ht, p.x, p.y);
    }
    if (p.gk) { p.decide = 1.1; p.protect = 5; }
  }
  private endSetPiece(p: P) {
    p.setPiece = null; p.protect = Math.min(p.protect, 0.5);
    for (const q of this.all) q.hold = null;
    this.spot = null;
  }
  private kick(p: P, vx: number, vy: number, vz: number, shot = false, receiver: P | null = null, kind: KickKind = shot ? 'shot' : 'pass') {
    const sp = Math.hypot(vx, vy) || 1;
    const b = this.ball;
    const restart = p.setPiece === 'throw' || p.setPiece === 'corner' || p.setPiece === 'goalkick' || p.setPiece === 'kickoff';
    if (p.setPiece) this.endSetPiece(p);
    this.markOffside(p, restart);
    this.owner = null;
    Object.assign(b, { vx, vy, vz, shot, receiver, z: 0, kind });
    this.lastKicker = p; this.lastTouch = p; p.cooldown = 0.4; p.protect = 0;
    p.fx = vx / sp; p.fy = vy / sp;
    if (receiver && receiver.team.human && !receiver.gk) this.ctrl = receiver;
    this.sfx.kick(clamp(sp / 30, 0, 1));
  }
  /** Snapshot of who is in an offside position at the moment the ball is played. */
  private markOffside(k: P, restart: boolean) {
    this.offside = null;
    if (restart) return;
    const set = new Set<P>();
    for (const q of k.team.players) if (q !== k && !q.off && this.isOffsidePos(q)) set.add(q);
    if (set.size) this.offside = set;
  }
  /** Offside line for team tm's attackers (in tm's attacking coordinates): the second-last opponent. */
  private lineU(tm: T) {
    const us = this.opp(tm).players.filter(o => !o.off).map(o => this.U(tm, o.x)).sort((a, c) => c - a);
    return Math.max(L / 2, us[1] ?? L);
  }
  /** In the opponents' half, ahead of the ball and of the second-last defender. */
  private isOffsidePos(q: P, ballX = this.ball.x) {
    const tm = q.team, u = this.U(tm, q.x);
    if (u <= L / 2 || u <= this.U(tm, ballX) + 0.3) return false;
    const us = this.opp(tm).players.filter(o => !o.off).map(o => this.U(tm, o.x)).sort((a, c) => c - a);
    return u > (us[1] ?? L) + 0.3;
  }
  /** Calls offside if this player was offside when the ball was played to him. */
  private offsideCall(p: P): boolean {
    const set = this.offside;
    if (!set) return false;
    if (p.team !== this.lastKicker?.team) { this.offside = null; return false; }
    if (!set.has(p)) return false;
    this.offside = null;
    const opp = this.opp(p.team);
    this.pop(p.x, p.y, 'OFFSIDE', '#ffd23f');
    this.sfx.whistle();
    this.setRestart('freekick', opp, clamp(p.x, 1, L - 1), clamp(p.y, 1, W - 1), 'OFFSIDE', 1.8);
    return true;
  }
  private countPass(p: P) { this.stats.passes[p.team.idx]++; p.st.passes++; this.pending = p; }
  private errMul(p: P) { return p.team.human ? 0.85 : this.ai(p.team).err; }

  /** Passing accuracy: assisted passes (and the AI) are tight; pressure hurts players with poor dribbling/composure. */
  private assisted(p: P) { return !p.team.human || this.setup.assist !== false; }
  private passNoise(p: P) {
    const q = p.a.pas / 100, press = this.nearestOpp(p).d;
    const pressMul = press < 2.5 ? 1 + (2.5 - press) / 2.5 * (1.25 - p.a.dri / 100) : 1;
    return { q, pressMul, mul: this.errMul(p) * pressMul };
  }
  /** Plans a ground ball to meet a moving receiver: where they meet, and how hard to hit it so it arrives at `arrive` m/s. */
  private plan(p: P, t: P, arrive: number, maxSp: number, lead = 1) {
    let tx = t.x, ty = t.y, v0 = arrive, T = 0;
    for (let i = 0; i < 4; i++) {
      const d = Math.max(1, dist(p.x, p.y, tx, ty));
      v0 = Math.min(maxSp, speedFor(d, arrive));
      T = arriveTime(v0, d); if (!isFinite(T)) T = d / Math.max(3, v0 * 0.6);
      tx = clamp(t.x + t.vx * T * lead, 1, L - 1); ty = clamp(t.y + t.vy * T * lead, 1, W - 1);
    }
    return { tx, ty, v0, T };
  }
  /** Ground pass to a teammate's feet (or into his stride if he is moving). */
  private passTo(p: P, t: P) {
    const d0 = dist(p.x, p.y, t.x, t.y);
    if (d0 > 36) return this.lob(p, t.x, t.y, t, { lead: true });
    const { q, mul } = this.passNoise(p);
    const maxSp = 20 + p.a.pas * 0.13;
    const pl = this.plan(p, t, clamp(6.5 + d0 * 0.15, 8, 12.5), maxSp);
    const base = this.assisted(p) ? 0.03 : 0.1;
    const err = rng.gauss() * base * (0.35 + 1.7 * Math.pow(1 - q, 1.5)) * mul;
    const sp = pl.v0 * (1 + rng.gauss() * (1 - q) * (this.assisted(p) ? 0.08 : 0.16) * mul);
    const ang = Math.atan2(pl.ty - p.y, pl.tx - p.x) + err;
    this.countPass(p);
    this.kick(p, Math.cos(ang) * sp, Math.sin(ang) * sp, 0, false, t, 'pass');
  }
  /** Where a through ball for `t` should go: into space ahead of his run, timed so he gets there with the ball. */
  private throughPlan(p: P, t: P, dir?: { x: number; y: number }) {
    const side = p.team.side;
    let rx: number = side, ry = clamp((CY - t.y) / 40, -0.45, 0.45);
    if (t.run > 0) { rx = t.rux; ry = t.ruy; }
    if (dir) { rx = rx * 0.4 + dir.x * 0.6; ry = ry * 0.4 + dir.y * 0.6; }
    const n = Math.hypot(rx, ry) || 1; rx /= n; ry /= n;
    const ms = this.maxSpeed(t) * 1.05, maxSp = 20 + p.a.pas * 0.13;
    let best: { tx: number; ty: number; v0: number; T: number } | null = null;
    for (let k = 4; k <= 24; k += 1) {
      const tx = clamp(t.x + rx * k, 2, L - 2), ty = clamp(t.y + ry * k, 2, W - 2);
      if (this.U(p.team, tx) > L - 3) break;
      const d = dist(p.x, p.y, tx, ty), v0 = Math.min(maxSp, speedFor(d, 4.5));
      const T = arriveTime(v0, d);
      if (!isFinite(T)) break;
      best = { tx, ty, v0, T };
      if (dist(t.x, t.y, tx, ty) / ms + 0.25 >= T) break; // from here on the runner would arrive after the ball
    }
    return best;
  }
  /** Through ball into space for a runner. Harder than a pass: weight matters. */
  private throughTo(p: P, t: P, dir?: { x: number; y: number }) {
    const pl = this.throughPlan(p, t, dir);
    if (!pl) return this.passTo(p, t);
    const { q, mul } = this.passNoise(p);
    const base = this.assisted(p) ? 0.04 : 0.11;
    const err = rng.gauss() * base * (0.4 + 1.8 * Math.pow(1 - q, 1.4)) * mul;
    const sp = pl.v0 * (1 + rng.gauss() * (1 - q) * 0.14 * mul);
    const ang = Math.atan2(pl.ty - p.y, pl.tx - p.x) + err;
    if (t.run <= 0) { const d = Math.hypot(pl.tx - t.x, pl.ty - t.y) || 1; t.rux = (pl.tx - t.x) / d; t.ruy = (pl.ty - t.y) / d; }
    t.run = Math.max(t.run, pl.T + 0.6);
    this.countPass(p);
    this.kick(p, Math.cos(ang) * sp, Math.sin(ang) * sp, 0, false, t, 'through');
  }
  /** Lofted ball that lands (or arrives at head height for crosses) near the target. */
  private lob(p: P, tx: number, ty: number, receiver: P | null, opts: { sp?: number; arriveZ?: number; err?: number; lead?: boolean; kind?: KickKind } = {}) {
    const q = p.a.pas / 100;
    if (receiver && opts.lead) {
      // aim where the receiver will be when the ball comes down
      const T0 = Math.max(4, dist(p.x, p.y, tx, ty)) / clamp(dist(p.x, p.y, tx, ty) * 0.72, 11, 23);
      tx = receiver.x + receiver.vx * T0 * 0.8; ty = receiver.y + receiver.vy * T0 * 0.8;
    }
    const e = Math.pow(1 - q, 1.2) * 8 * this.errMul(p) * (opts.err ?? 1) * (this.assisted(p) ? 0.5 : 1) * this.passNoise(p).pressMul;
    tx = clamp(tx + rng.gauss() * e, 1, L - 1); ty = clamp(ty + rng.gauss() * e, 1, W - 1);
    const d = Math.max(4, dist(p.x, p.y, tx, ty));
    const sp = opts.sp ?? clamp(d * 0.72, 11, 23);
    const T = d / sp, az = opts.arriveZ ?? 0;
    const vz = (az + G * T * T / 2) / T;
    if (receiver) this.countPass(p);
    this.kick(p, (tx - p.x) / d * sp, (ty - p.y) / d * sp, vz, false, receiver, opts.kind ?? (az > 1 ? 'cross' : 'lob'));
  }
  private throwTo(p: P, t: P, long = false) {
    const d = dist(p.x, p.y, t.x, t.y);
    this.lob(p, t.x + t.vx * 0.5, t.y + t.vy * 0.5, t, { sp: clamp(d * 0.75, 8, long ? 17 : 14), arriveZ: 0.4, err: 0.6 });
  }
  private cross(p: P) {
    const tm = p.team, gx = this.goalX(tm);
    const targets = tm.players.filter(t => t !== p && !t.off && !t.gk && dist(t.x, t.y, gx, CY) < 18);
    if (targets.length) { const t = rng.pick(targets); return this.lob(p, t.x, t.y, t, { arriveZ: 1.8, lead: true }); }
    return this.lob(p, gx - tm.side * 9, CY + (rng.next() - 0.5) * 8, null, { arriveZ: 1.8 });
  }
  private shoot(p: P, aim: number, power: number) {
    const gx = this.goalX(p.team);
    const dG = dist(p.x, p.y, gx, CY);
    const s = p.a.sho / 100;
    const fk = p.setPiece === 'freekick', pen = p.setPiece === 'penalty';
    const pressure = this.nearestOpp(p).d;
    const err = (Math.pow(1 - s, 1.2) * 4.2 + dG * 0.055 + (power > 0.9 ? 0.7 : 0) + (pressure < 1.5 ? 0.8 : 0)) * (p.team.human ? 0.9 : this.ai(p.team).err) * (pen ? 0.5 : 1);
    const ty = CY + aim * 3.1 + rng.gauss() * err;
    const dx = gx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, sp = 17 + power * (8 + s * 6);
    const vz = Math.max(0, 0.8 + power * 4.5 + rng.gauss() * 0.8 * (1.3 - s) + (power > 0.95 ? 2.5 : 0) + (fk ? 3 : 0) - (pen ? 1.5 : 0));
    this.stats.shots[p.team.idx]++; p.st.shots++; this.lastShooter = p;
    this.kick(p, dx / d * sp, dy / d * sp, vz, true);
    if (pen) {
      // the keeper has to guess: a human keeper dives the way you hold up/down
      this.ball.pen = true;
      const k = this.opp(p.team).players.find(q => q.gk && !q.off);
      if (k) {
        let dir = 0;
        if (k.team.human) { const ax = this.axis(); dir = Math.abs(ax.y) > 0.3 ? Math.sign(ax.y) : 0; }
        else { const right = Math.sign(ty - CY) || 1, r = rng.next(); dir = r < 0.1 ? 0 : r < 0.56 + (k.a.gk - 70) * 0.004 ? right : -right; }
        if (dir) { k.dive = 0.9; k.ddy = dir * (5.5 + k.a.gk * 0.04); }
      }
    }
  }
  private bestPass(p: P): { t: P; score: number } | null {
    let best: P | null = null, bs = -1e9;
    const side = p.team.side, opps = this.opp(p.team).players;
    const range = 30 + p.a.pas * 0.2;
    for (const t of p.team.players) {
      if (t === p || t.off || t.gk) continue;
      const d = dist(p.x, p.y, t.x, t.y);
      if (d < 4 || d > range || this.isOffsidePos(t, p.x)) continue;
      const open = Math.min(8, this.nearestOpp(t).d);
      // lane safety: can a defender get across in the time the ball takes to reach him?
      const ballSp = clamp(8 + d * 0.42, 9, 20 + p.a.pas * 0.13);
      let safety = 99;
      const ux = (t.x - p.x) / d, uy = (t.y - p.y) / d;
      if (d <= 34) for (const o of opps) {
        if (o.off) continue;
        const pr = (o.x - p.x) * ux + (o.y - p.y) * uy;
        if (pr < 0.5 || pr > d + 1) continue;
        const lat = Math.abs((o.x - p.x) * uy - (o.y - p.y) * ux);
        const cover = 1.0 + this.maxSpeed(o) * Math.max(0, pr / ballSp - (0.4 - o.a.def * 0.002));
        safety = Math.min(safety, lat - cover);
      }
      // good passers trust themselves to thread tighter balls
      const tight = safety < 0 ? 12 - safety * 2 - (p.a.pas - 65) * 0.1 : safety < 1.5 ? 4 : 0;
      // forward is good, but a 40-yard ball is not automatically better than a 15-yard one
      const prog = clamp((t.x - p.x) * side, -12, 18);
      let s = prog * 0.45 + open * 1.4 - tight - (d > 25 ? (d - 25) * 0.5 : 0) + rng.next() * 3 - (open < 2.2 ? (2.2 - open) * 3 : 0);
      if (p.team.info.style === 'possession') s += 2 - Math.max(0, d - 18) * 0.25;
      if (p.team.info.style === 'counter') s += prog * 0.2;
      if (s > bs) { bs = s; best = t; }
    }
    return best ? { t: best, score: bs } : null;
  }

  // ---------- restarts ----------
  private shape(p: P, state: 'attack' | 'defend' | 'loose', bx: number, by: number) {
    const tm = p.team, grp = POS_GROUP[p.pos];
    if (p.gk) {
      const gx = this.ownGoalX(tm), dx = bx - gx, dy = by - CY, d = Math.hypot(dx, dy) || 1;
      const r = clamp(d * 0.1, 1.2, 5);
      return { x: gx + dx / d * r, y: clamp(CY + dy / d * r, CY - 4, CY + 4) };
    }
    const ballU = this.U(tm, bx), ballV = tm.side === 1 ? by : W - by;
    const st = tm.info.style;
    let push = state === 'attack' ? 8 : state === 'defend' ? -8 : 0;
    if (st === 'attacking') push += 3; if (st === 'defensive') push -= 3;
    let u = p.ax * L + (ballU - L / 2) * 0.55 + push;
    if (state === 'attack' && grp === 'ATT') u = Math.max(u, ballU + (p.pos === 'ST' ? 10 : 5));
    if (state === 'attack' && p.pos === 'AM') u = Math.max(u, ballU + 2);
    if (state !== 'defend') {
      let line = 0;
      for (const o of this.opp(tm).players) if (!o.gk && !o.off) line = Math.max(line, this.U(tm, o.x));
      if (grp !== 'DEF') u = Math.min(u, Math.max(line - 1, ballU));
    }
    u = clamp(u, 5, grp === 'DEF' ? 72 : 100);
    const homeV = p.ay * W;
    let v = homeV + (ballV - homeV) * (state === 'attack' && (p.pos === 'LW' || p.pos === 'RW') ? 0.08 : 0.22);
    v = clamp(v, 3, W - 3);
    let x = tm.side === 1 ? u : L - u, y = tm.side === 1 ? v : W - v;
    if (state === 'defend' && (grp === 'DEF' || p.pos === 'DM')) {
      const { o, d } = this.nearestOpp(p, x, y);
      if (o && d < 10 && !o.gk) {
        const gx = this.ownGoalX(tm), dx = gx - o.x, dy = CY - o.y, dd = Math.hypot(dx, dy) || 1;
        x += (o.x + dx / dd * 1.6 - x) * 0.55; y += (o.y + dy / dd * 1.6 - y) * 0.55;
      }
    }
    return { x, y };
  }

  /** Opponents must stay this far from a set piece until it is taken. */
  private exclusion(): Excl | null {
    const rad = (t: Restart) => (t === 'throw' ? 3 : t === 'penalty' ? 0 : WALL_D);
    if (this.phase === 'dead' && this.restart) return { x: this.restart.x, y: this.restart.y, r: rad(this.restart.type), team: this.restart.team };
    const o = this.owner;
    if (o && o.setPiece && this.spot) return { x: this.spot.x, y: this.spot.y, r: rad(o.setPiece), team: o.team };
    return null;
  }

  private setRestart(type: Restart, tm: T, x: number, y: number, text: string, delay = 1.7) {
    this.phase = 'dead'; this.deadT = delay; this.afterDead = null;
    this.owner = null; this.ball.receiver = null; this.ball.shot = false; this.ball.pen = false; this.pending = null; this.spot = null;
    this.charging = false; this.charge = 0; this.offside = null; this.queued = null; this.aimTarget = null;
    for (const p of this.all) p.hold = null;
    if (type === 'corner') this.stats.corners[tm.idx]++;
    const act = tm.players.filter(p => !p.off);
    let taker: P;
    if (type === 'goalkick') taker = act.find(p => p.gk) ?? act[0];
    else if (type === 'kickoff') taker = [...act].reverse().find(p => p.pos === 'ST') ?? act[act.length - 1];
    else if (type === 'penalty') taker = this.so && this.forcedTaker ? this.forcedTaker : act.filter(p => !p.gk).sort((a, b) => b.a.sho - a.a.sho)[0];
    else taker = act.filter(p => !p.gk).sort((a, b) => dist(a.x, a.y, x, y) - dist(b.x, b.y, x, y))[0];
    const gx = this.goalX(tm);
    const aim = type === 'penalty' || type === 'freekick' ? { x: gx, y: CY } : type === 'corner' ? { x: gx - tm.side * 11, y: CY }
      : type === 'throw' ? { x: x + tm.side * 6, y: CY } : type === 'kickoff' ? { x: x - tm.side * 5, y } : { x: L / 2, y: CY };
    const ad = dist(x, y, aim.x, aim.y) || 1, ux = (aim.x - x) / ad, uy = (aim.y - y) / ad;
    this.restart = { type, team: tm, x, y, taker, ux, uy };
    for (const p of this.all) {
      if (p.off) continue;
      const mine = p.team === tm;
      let pos: { x: number; y: number };
      if (type === 'kickoff') {
        const u = p.gk ? 3 : Math.min(p.ax * L * 0.66 + 2, 50);
        pos = { x: p.team.side === 1 ? u : L - u, y: (p.team.side === 1 ? p.ay : 1 - p.ay) * W };
        if (!mine && dist(pos.x, pos.y, L / 2, CY) < 10) pos.x = L / 2 - p.team.side * 10.5;
      } else if (type === 'penalty' && !p.gk && this.so) {
        pos = { x: L / 2 + (rng.next() - 0.5) * 9, y: CY + (rng.next() - 0.5) * 14 }; // shootout: everyone else waits in the centre circle
      } else if (type === 'penalty' && !p.gk) {
        pos = { x: gx - tm.side * (19 + rng.next() * 7), y: CY + (rng.next() - 0.5) * 34 };
      } else if (type === 'corner' && !p.gk && (mine ? ['ST', 'LW', 'RW', 'AM', 'CB'].includes(p.pos) : p.pos !== 'ST')) {
        pos = { x: gx - tm.side * (mine ? 5 + rng.next() * 9 : 3 + rng.next() * 8), y: CY + (rng.next() - 0.5) * 18 };
      } else pos = this.shape(p, mine ? 'attack' : 'defend', x, y);
      if (type === 'penalty' && p.gk && !mine) pos = { x: this.ownGoalX(p.team) + p.team.side * 0.4, y: CY };
      if (type === 'penalty' && p.gk && mine && this.so) pos = { x: L - BOX_D - 2, y: CY + BOX_HALF - 2 };
      if (!mine && type !== 'kickoff' && type !== 'penalty') {
        const r = type === 'throw' ? 3.5 : WALL_D + 0.4;
        const d = dist(pos.x, pos.y, x, y);
        if (d < r) { const dx = (pos.x - x) || 0.1, dy = (pos.y - y) || 0.1, dd = Math.hypot(dx, dy); pos.x = x + dx / dd * r; pos.y = y + dy / dd * r; }
      }
      p.rx = clamp(pos.x, 0.5, L - 0.5); p.ry = clamp(pos.y, 0.5, W - 0.5);
    }
    // defensive wall for free kicks within shooting range
    const dG = dist(x, y, gx, CY);
    if (type === 'freekick' && dG < 32) {
      const n = dG < 20 ? 4 : dG < 26 ? 3 : 2;
      const wx = x + (gx - x) / dG * WALL_D, wy = y + (CY - y) / dG * WALL_D;
      const nx = -(CY - y) / dG, ny = (gx - x) / dG;
      this.opp(tm).players.filter(p => !p.off && !p.gk).sort((a, b) => dist(a.rx, a.ry, wx, wy) - dist(b.rx, b.ry, wx, wy)).slice(0, n)
        .forEach((p, i) => { const o = (i - (n - 1) / 2) * 0.8; p.rx = wx + nx * o; p.ry = wy + ny * o; p.hold = { x: p.rx, y: p.ry }; });
    }
    // taker stands just behind the ball, facing into play
    taker.rx = clamp(x - ux * 0.7, -1, L + 1); taker.ry = clamp(y - uy * 0.7, -1, W + 1);
    if (text) this.banner(text, delay + 0.4);
  }

  private applyRestart() {
    const r = this.restart!;
    for (const p of this.all) {
      if (p.off) continue;
      p.x = p.rx; p.y = p.ry; p.vx = p.vy = p.dvx = p.dvy = 0; p.stun = 0; p.fall = 0; p.slide = 0; p.lunge = 0; p.cooldown = 0; p.setPiece = null;
      const gx = this.goalX(p.team); p.fx = Math.sign(gx - p.x) || 1; p.fy = 0;
    }
    Object.assign(this.ball, { x: r.x, y: r.y, z: 0, vx: 0, vy: 0, vz: 0 });
    this.lastKicker = null; this.assistCand = null; this.pending = null;
    this.gain(r.taker);
    r.taker.fx = r.ux; r.taker.fy = r.uy;
    r.taker.setPiece = r.type; r.taker.protect = r.type === 'penalty' ? 8 : 4; r.taker.decide = 0.8 + rng.next() * 0.5;
    this.spot = { x: r.x, y: r.y };
    for (const tm of this.teams) if (tm.human && this.owner?.team !== tm) this.ctrl = this.closest(tm, this.ball.x, this.ball.y);
    this.phase = 'play'; this.restart = null;
    if (r.type === 'kickoff' || r.type === 'penalty') this.sfx.whistle();
  }

  // ---------- main loop ----------
  update(_: number, delta: number) {
    const JD = Phaser.Input.Keyboard.JustDown, k = this.keys;
    this.pollPad();
    if (JD(k.ESC) || JD(k.P) || this.padJust(9)) this.togglePause(!this.paused);
    if (JD(k.M)) { this.sfx.setOn(!this.sfx.on); this.banner(this.sfx.on ? 'SOUND ON' : 'SOUND OFF', 1); }
    if (JD(k.H)) { this.helpT = 1e9; this.el('m-help').classList.toggle('mini'); }
    // the controls card shrinks to a small tag once the match is under way
    if (this.helpT < 20 && this.phase === 'play' && !this.paused) { this.helpT += delta / 1000; if (this.helpT >= 20) this.el('m-help').classList.add('mini'); }
    if (this.replay && this.replay.t > 0 && (JD(k.SPACE) || JD(k.J) || JD(k.Z) || JD(k.K) || JD(k.X) || this.padJust(0))) { this.replay = null; this.deadT = Math.min(this.deadT, 1.2); }
    if (!this.paused) {
      this.acc += Math.min(delta, 50) / 1000 * this.speedMul;
      while (this.acc >= DT) { this.step(DT); this.acc -= DT; }
    }
    this.draw();
    this.updateFx(delta / 1000);
    this.updateHud(delta / 1000);
  }

  step(dt: number) {
    if (this.phase === 'over') return;
    this.ex = this.exclusion();
    if (this.phase === 'dead') {
      if (this.replay) { this.replay.t += dt; if (this.replay.t * 22.5 >= this.replay.frames.length + 12) { this.replay = null; this.deadT = Math.min(this.deadT, 1.2); } }
      this.deadT -= dt;
      physics(this.ball, dt);
      this.ball.x = clamp(this.ball.x, -2, L + 2); this.ball.y = clamp(this.ball.y, -2, W + 2);
      for (const p of this.all) { if (p.off) continue; p.stun = 0; p.fall = 0; p.slide = 0; p.lunge = 0; this.seek(p, p.rx, p.ry, 1.5); this.move(p, dt); }
      if (this.deadT <= 0) { if (this.afterDead) { const f = this.afterDead; this.afterDead = null; f(); } else this.applyRestart(); }
      return;
    }
    if (!this.so) {
      this.t += dt;
      if (this.t >= this.periodLen() && this.owner?.setPiece !== 'penalty') { this.endHalf(); return; }
      // players tire over the 90 minutes; fitter, stronger players last longer
      const drainScale = dt / (2 * this.setup.halfSeconds);
      for (const p of this.all) {
        if (p.off) continue;
        const rate = (0.22 + (1 - p.a.phy / 100) * 0.25) * (p.gk ? 0.3 : 1) * (Math.hypot(p.vx, p.vy) > 6 ? 1.3 : 0.9);
        p.energy = Math.max(0.3, p.energy - rate * drainScale);
      }
      for (const tm of this.teams) if (!tm.human) this.aiSubs(tm);
    } else if (!this.owner && this.so.live) {
      this.so.shotT += dt;
      if (this.so.shotT > 2.4) { this.penResult(false); return; }
    }
    this.record();

    const b = this.ball, o = this.owner;
    if (o) {
      this.stats.poss[o.team.idx] += dt;
      if (o.setPiece && this.spot) {
        b.x = this.spot.x; b.y = this.spot.y;
        if (o.setPiece !== 'penalty' && o.setPiece !== 'throw' && dist(o.x, o.y, this.spot.x, this.spot.y) > 1.6) this.endSetPiece(o);
      } else {
        const off = 0.55 + (1 - o.a.dri / 100) * 0.7; // poor dribblers keep the ball further from their feet
        b.x = o.x + o.fx * off; b.y = o.y + o.fy * off;
      }
      b.z = 0; b.vx = o.vx; b.vy = o.vy;
      if (!o.setPiece && (b.x < 0 || b.x > L || b.y < 0 || b.y > W)) {
        // carried over the line
        this.owner = null; this.lastTouch = o; o.cooldown = 0.4;
        this.checkBounds();
        if (this.phase !== 'play') return;
      }
    } else if (this.lastTouch) this.stats.poss[this.lastTouch.team.idx] += dt;

    if (!this.owner) this.predict();
    else { this.path.length = 0; this.reach.clear(); }
    for (const tm of this.teams) {
      const s = tm.players.filter(p => !p.off && !p.gk).sort((p, q) => dist(p.x, p.y, b.x, b.y) - dist(q.x, q.y, b.x, b.y));
      this.near2[tm.idx] = [s[0] ?? null, s[1] ?? null];
    }
    const penalty = this.owner?.setPiece === 'penalty' || !!this.so;
    const kicking = (this.owner ?? this.lastKicker)?.team;
    for (const p of this.all) {
      if (p.off) continue;
      p.cooldown -= dt; p.tackleCd -= dt; p.protect -= dt; p.decide -= dt; p.run -= dt; p.runCd -= dt;
      if (p.dive > 0) { p.dive -= dt; p.dvx = p.dvy = 0; }
      else if (p.fall > 0) { p.fall -= dt; p.dvx = p.dvy = 0; }
      else if (p.stun > 0) { p.stun -= dt; p.dvx = p.dvy = 0; }
      else if (p.slide > 0) this.slideStep(p, dt);
      else if (p.lunge > 0) this.lungeStep(p, dt);
      else if (penalty && p !== this.owner) { p.dvx = p.dvy = 0; if (p.gk && p.team !== kicking) this.gkAI(p); }
      else if (p === this.ctrl && p.team.human) this.human(p, dt);
      else if (p.gk) this.gkAI(p);
      else this.fieldAI(p, dt);
      if (this.phase !== 'play') return;
      this.move(p, dt);
    }
    this.collide(dt);
    if (!this.owner && this.phase === 'play') {
      const px = b.x, py = b.y;
      physics(b, dt);
      this.resolveFreeBall(px, py);
      if (this.phase === 'play' && !this.owner) this.checkBounds();
    }
  }

  /** Predicts the free ball's path and works out who can get there first. */
  private predict() {
    const c: Ball = { ...this.ball }; this.path.length = 0;
    for (let i = 0; i < 30; i++) { for (let k = 0; k < 6; k++) physics(c, DT); this.path.push({ x: clamp(c.x, 0.5, L - 0.5), y: clamp(c.y, 0.5, W - 0.5), z: c.z }); }
    this.reach.clear(); this.chaser = [null, null];
    const best = [1e9, 1e9];
    const passing = this.ball.receiver ? this.lastKicker?.team ?? null : null;
    for (const p of this.all) {
      if (p.off || p.gk) continue;
      const ms = this.maxSpeed(p);
      // defenders need a moment to read a pass; better defenders react sooner
      const react = passing && p.team !== passing ? 0.48 - p.a.def * 0.002 : 0;
      for (let i = 0; i < this.path.length; i++) {
        const pt = this.path[i]; if (pt.z > 2.5) continue;
        const d = dist(p.x, p.y, pt.x, pt.y);
        if (d <= ms * Math.max(0, (i + 1) * 0.1 - react) + 0.6) {
          this.reach.set(p, { i, d });
          const score = i + d * 0.01;
          if (score < best[p.team.idx]) { best[p.team.idx] = score; this.chaser[p.team.idx] = p; }
          break;
        }
      }
    }
  }

  private move(p: P, dt: number) {
    if (p.dive > 0.4) { p.vx = 0; p.vy = p.ddy; }
    else if (p.dive > 0) { p.vx *= 0.8; p.vy *= 0.8; }
    else if (p.slide > 0) { p.vx = p.sdx * 10; p.vy = p.sdy * 10; }
    else if (p.lunge > 0) { const s = this.maxSpeed(p) * 1.2; p.vx = p.ldx * s; p.vy = p.ldy * s; }
    else if (p.fall > 0) { p.vx *= 0.85; p.vy *= 0.85; }
    else {
      const ax = p.dvx - p.vx, ay = p.dvy - p.vy, a = Math.hypot(ax, ay), max = this.accel(p) * dt;
      if (a <= max) { p.vx = p.dvx; p.vy = p.dvy; } else { p.vx += ax / a * max; p.vy += ay / a * max; }
    }
    p.x = clamp(p.x + p.vx * dt, -1.5, L + 1.5); p.y = clamp(p.y + p.vy * dt, -1.5, W + 1.5);
    const ex = this.ex;
    if (ex && ex.r > 0 && p.team !== ex.team) {
      const dx = p.x - ex.x, dy = p.y - ex.y, d = Math.hypot(dx, dy);
      if (d < ex.r) {
        if (d > 1e-3) { p.x = ex.x + dx / d * ex.r; p.y = ex.y + dy / d * ex.r; }
        else { p.x = ex.x - p.team.side * ex.r; }
      }
    }
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > 0.6 && p.fall <= 0) { p.fx = p.vx / sp; p.fy = p.vy / sp; p.anim += dt * (6 + sp * 1.6); }
  }

  /** Players can't overlap; the stronger player pushes the weaker one aside. */
  private collide(dt: number) {
    const ps = this.all.filter(p => !p.off && p.fall <= 0);
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], c = ps[j];
      const dx = c.x - a.x, dy = c.y - a.y, d = Math.hypot(dx, dy);
      if (d >= 0.8 || d < 1e-4) continue;
      const ov = 0.8 - d, nx = dx / d, ny = dy / d;
      const wa = c.a.phy / (a.a.phy + c.a.phy);
      a.x -= nx * ov * wa; a.y -= ny * ov * wa; c.x += nx * ov * (1 - wa); c.y += ny * ov * (1 - wa);
      const ex = this.ex;
      if (ex && ex.r > 0) for (const q of [a, c]) {
        if (q.team === ex.team) continue;
        const qd = dist(q.x, q.y, ex.x, ex.y);
        if (qd < ex.r && qd > 1e-3) { q.x = ex.x + (q.x - ex.x) / qd * ex.r; q.y = ex.y + (q.y - ex.y) / qd * ex.r; }
      }
      const o = this.owner;
      if (!o || a.team === c.team || (a !== o && c !== o)) continue;
      const def = a === o ? c : a;
      const diff = o.a.phy - def.a.phy;
      const slow = clamp(0.985 + diff * 0.0007, 0.955, 1);
      o.vx *= slow; o.vy *= slow;
      if (diff > 10 && rng.chance(dt * 0.7)) this.pop(o.x, o.y, 'HOLDS HIM OFF', this.tone(o.team));
      if (diff < -10 && !o.gk && o.protect <= 0 && def.tackleCd <= 0 && rng.chance(dt * 1.2)) {
        def.tackleCd = 1;
        if (rng.chance(0.5)) {
          o.stun = 0.35; this.lastKicker = null;
          this.stats.tackles[def.team.idx]++; def.st.tackles++;
          this.pop(def.x, def.y, 'SHOULDERED OFF', this.tone(def.team)); this.puff(o.x, o.y);
          this.gain(def);
          return;
        }
      }
    }
  }

  private endHalf() {
    this.owner = null; this.queued = null;
    const pause = (wait: number) => {
      this.phase = 'dead'; this.deadT = wait; this.restart = null; this.spot = null; this.offside = null;
      for (const p of this.all) { p.rx = p.x; p.ry = p.y; }
    };
    const swap = (next: number, kick: T, text: string, wait: number) => {
      pause(wait);
      this.afterDead = () => {
        this.half = next; this.t = 0;
        for (const tm of this.teams) tm.side = (tm.side * -1) as 1 | -1;
        for (const p of this.all) { const h = this.homePos(p); p.x = h.x; p.y = h.y; }
        this.setRestart('kickoff', kick, L / 2, CY, text, 1.6);
      };
    };
    if (this.half === 1) { this.banner('HALF TIME', 3); this.sfx.whistle(2, true); return swap(2, this.teams[1], 'SECOND HALF', 3); }
    if ((this.half === 2 || this.half === 4) && !this.tieLevel()) return this.fullTime();
    if (this.half === 2) { this.banner('EXTRA TIME', 3); this.sfx.whistle(2, true); return swap(3, this.teams[0], 'EXTRA TIME', 3); }
    if (this.half === 3) { this.banner('ET HALF TIME', 2); this.sfx.whistle(2); return swap(4, this.teams[1], 'ET SECOND HALF', 2); }
    // still level after 120 minutes
    pause(3); this.banner('PENALTIES!', 3); this.sfx.whistle(2, true);
    this.afterDead = () => this.startShootout();
  }
  private fullTime() {
    this.phase = 'over'; this.replay = null;
    this.sfx.whistle(3, true);
    const [h, a] = this.teams, k = this.setup.knockout;
    const o = this.el('m-overlay'); o.classList.remove('hidden');
    const sc = (home: boolean) => this.goals.filter(e => e.home === home).map(e => `${this.nameOf(e.scorer)} ${e.min}'`).join(', ');
    const extra = this.pens ? `<p class="m-scorers">After extra time · <b class="gold">${this.pens[0]}–${this.pens[1]}</b> on penalties</p>` : this.half >= 3 ? '<p class="m-scorers">After extra time</p>' : '';
    const agg = k && (k.agg[0] || k.agg[1]) ? `<p class="m-scorers">Aggregate ${k.agg[0] + h.score}–${k.agg[1] + a.score}</p>` : '';
    o.innerHTML = `<div class="m-panel"><h2>Full time</h2>
      <p class="m-final">${h.info.name} <b>${h.score} – ${a.score}</b> ${a.info.name}</p>${extra}${agg}
      <p class="m-scorers">${sc(true) || '—'}<br>${sc(false) || '—'}</p>
      ${this.statsTable()}
      <button class="btn primary" data-m="done">Continue</button></div>`;
  }

  // ---------- penalty shootout ----------
  private startShootout() {
    const order = this.teams.map(tm => tm.players.filter(p => !p.off && !p.gk).sort((a, b) => b.a.sho + b.a.pas * 0.2 - (a.a.sho + a.a.pas * 0.2)));
    this.so = { order, idx: [0, 0], kicks: [[], []], turn: 0, shotT: 0, live: false };
    this.half = 5; this.t = 0;
    this.renderAgg();
    this.nextPen();
  }
  private nextPen() {
    const so = this.so!, tm = this.teams[so.turn], opp = this.opp(tm), order = so.order[so.turn];
    // every kick goes in at the same end
    tm.side = 1; opp.side = -1;
    const taker = order[so.idx[so.turn]++ % order.length];
    this.forcedTaker = taker;
    const hint = opp.human ? ' · HOLD UP/DOWN TO DIVE' : '';
    this.setRestart('penalty', tm, L - 11, CY, `${tm.info.short}: ${taker.info.name.toUpperCase()}${hint}`, 1.8);
    so.live = true; so.shotT = 0;
  }
  private penResult(scored: boolean) {
    const so = this.so;
    if (!so || !so.live) return;
    so.live = false;
    so.kicks[so.turn].push(scored);
    if (scored) this.sfx.roar(true); else this.sfx.groan();
    this.banner(scored ? 'SCORED!' : 'MISSED!', 1.4);
    this.renderAgg();
    const [a, b] = so.kicks, ga = a.filter(Boolean).length, gb = b.filter(Boolean).length;
    let done = false;
    if (a.length <= 5 && b.length <= 5) done = ga + (5 - a.length) < gb || gb + (5 - b.length) < ga;
    if (!done && a.length === b.length && a.length >= 5) done = ga !== gb;
    this.phase = 'dead'; this.owner = null; this.restart = null; this.spot = null;
    for (const p of this.all) { p.rx = p.x; p.ry = p.y; }
    if (done) { this.pens = [ga, gb]; this.deadT = 2.2; this.afterDead = () => this.fullTime(); return; }
    so.turn = so.turn === 0 ? 1 : 0;
    this.deadT = 1.4; this.afterDead = () => this.nextPen();
  }
  /** Line under the scoreboard: the tie's aggregate, or the shootout so far. */
  private renderAgg() {
    const el = this.el('m-agg'); if (!el) return;
    const k = this.setup.knockout, [h, a] = this.teams;
    if (this.so) {
      const row = (i: number) => {
        const ks = this.so!.kicks[i], n = Math.max(5, this.so!.kicks[0].length, this.so!.kicks[1].length);
        return `<span class="m-pens"><b>${this.teams[i].info.short}</b>${Array.from({ length: n }, (_, j) => `<i class="${ks[j] == null ? '' : ks[j] ? 'g' : 'm'}"></i>`).join('')}</span>`;
      };
      el.innerHTML = `${row(0)}${row(1)}`;
    } else if (k) el.textContent = `${k.label}${k.agg[0] || k.agg[1] ? ` · Agg ${k.agg[0] + h.score}–${k.agg[1] + a.score}` : ''}`;
    else el.textContent = '';
    el.classList.toggle('hidden', !el.innerHTML);
  }

  /** Stores the last four seconds of play for the goal replay. */
  private record() {
    if (this.silent || ++this.frameTick % 2) return;
    const b = this.ball;
    this.frames.push({ b: [b.x, b.y, b.z], p: this.all.map(p => FRAME_KEYS.map(k => (p as unknown as Record<string, number>)[k])) });
    if (this.frames.length > 120) this.frames.shift();
  }
  private nameOf(id: number | null) { return id == null ? 'Own goal' : this.all.find(p => p.info.id === id)?.info.name ?? '?'; }

  // ---------- input: keyboard, plus a controller if one is plugged in ----------
  private pad(): Phaser.Input.Gamepad.Gamepad | null {
    const gp = this.input.gamepad;
    return gp && gp.total ? gp.pad1 ?? null : null;
  }
  private pollPad() {
    const pad = this.pad();
    this.padPrev = this.padNow;
    this.padNow = pad ? pad.buttons.map(b => b.pressed) : [];
  }
  /** True once per press. */
  private padJust(i: number) {
    if (this.padNow[i] && !this.padPrev[i]) { this.padPrev[i] = true; return true; }
    return false;
  }
  private axis() {
    const k = this.keys;
    let x = (k.RIGHT.isDown || k.D.isDown ? 1 : 0) - (k.LEFT.isDown || k.A.isDown ? 1 : 0);
    let y = (k.DOWN.isDown || k.S.isDown ? 1 : 0) - (k.UP.isDown || k.W.isDown ? 1 : 0);
    const pad = this.pad();
    if (pad && !x && !y) {
      const sx = pad.leftStick.x, sy = pad.leftStick.y;
      if (Math.hypot(sx, sy) > 0.3) { x = sx; y = sy; }
      else { x = (pad.right ? 1 : 0) - (pad.left ? 1 : 0); y = (pad.down ? 1 : 0) - (pad.up ? 1 : 0); }
    }
    return { x, y };
  }
  private queued: { a: 'pass' | 'through' | 'lob' | 'shoot'; t: number } | null = null;
  private helpT = 0;

  /** Which teammate a pass in direction `dir` goes to: the one best lined up, nearer and open preferred. */
  private pickTarget(p: P, dir: { x: number; y: number }, maxD: number, mode: 'pass' | 'through' | 'lob' = 'pass', boxBonus = false): P | null {
    let best: P | null = null, bs = -1e9;
    const opps = this.opp(p.team).players;
    for (const t of p.team.players) {
      if (t === p || t.off) continue;
      const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1;
      if (d > maxD) continue;
      const cos = (dx * dir.x + dy * dir.y) / d;
      let s = cos * 2.2 - d / 45 - (d < 4 ? 1 : 0) - (cos < 0.35 ? 2.5 : 0) - (t.gk ? 0.8 : 0);
      if (boxBonus && dist(t.x, t.y, this.goalX(p.team), CY) < 16) s += 2.5;
      if (mode === 'through') s += (this.U(p.team, t.x) - this.U(p.team, p.x)) / 18 + (t.run > 0 ? 1.2 : 0) - (t.gk ? 9 : 0);
      if (mode === 'pass') {
        // a defender sitting in the lane makes that pass less attractive
        for (const o of opps) if (!o.off && segDist(o.x, o.y, p.x, p.y, t.x, t.y) < 1.2 && dist(o.x, o.y, p.x, p.y) < d) { s -= 0.7; break; }
      }
      if (s > bs) { bs = s; best = t; }
    }
    return best;
  }

  // ---------- human control ----------
  private human(p: P, dt: number) {
    const k = this.keys, JD = Phaser.Input.Keyboard.JustDown;
    const { x: ix, y: iy } = this.axis();
    const pad = this.pad();
    const passDown = JD(k.Z) || JD(k.J) || this.padJust(0);
    const throughDown = JD(k.C) || JD(k.L) || this.padJust(2);
    const lobDown = JD(k.V) || JD(k.I) || this.padJust(3);
    const shootKeys = [k.X, k.K, k.SPACE];
    const shootJust = shootKeys.map(q => JD(q)).some(Boolean) || this.padJust(1);
    const shootHeld = shootKeys.some(q => q.isDown) || !!pad?.buttons[1]?.pressed;
    const n = Math.hypot(ix, iy);
    const sprint = (k.SHIFT.isDown || !!pad?.buttons[5]?.pressed || !!pad?.buttons[7]?.pressed) && n > 0 && this.stamina > 0.05;
    this.stamina = clamp(this.stamina + (sprint ? -dt / (3.2 + p.a.phy * 0.03) : dt / 7), 0, 1);
    if (this.queued && this.t - this.queued.t > 1.5) this.queued = null;
    const sp0 = p.setPiece;
    const dir = n > 0 ? { x: ix / n, y: iy / n } : { x: p.fx, y: p.fy };
    // a pass is on its way to him: he runs to meet it by himself (press a button now for a first-time ball)
    const b = this.ball;
    if (!this.owner && b.receiver === p && this.lastKicker && this.lastKicker.team === p.team && this.lastKicker !== p) {
      const ri = this.reach.get(p), t = ri ? this.path[ri.i] : this.path[this.path.length - 1] ?? b;
      this.seek(p, t.x, t.y, 1);
      const a = passDown ? 'pass' : throughDown ? 'through' : lobDown ? 'lob' : shootJust ? 'shoot' : null;
      if (a) { this.queued = { a, t: this.t }; this.pop(p.x, p.y, a === 'shoot' ? 'FIRST TIME!' : 'ONE-TOUCH', '#ffe9a8'); }
      return;
    }
    const locked = sp0 === 'penalty' || sp0 === 'throw';
    if (n > 0 && !locked) { const sp = this.maxSpeed(p) * (sprint ? 1.15 : 1); p.dvx = ix / n * sp; p.dvy = iy / n * sp; }
    else { p.dvx = 0; p.dvy = 0; }
    if (locked && n > 0) { p.fx = ix / n; p.fy = iy / n; }
    if (this.owner === p) {
      const q = this.queued?.a ?? null; this.queued = null;
      const gx = this.goalX(p.team), dG = dist(p.x, p.y, gx, CY);
      this.aimT -= dt;
      if (this.aimT <= 0) { this.aimT = 0.08; this.aimTarget = sp0 === 'penalty' ? null : this.pickTarget(p, dir, 70); }
      if (passDown || q === 'pass') {
        const t = this.pickTarget(p, dir, sp0 === 'throw' ? 25 : 70);
        if (t) { if (sp0 === 'throw') this.throwTo(p, t); else if (sp0 !== 'penalty') this.passTo(p, t); }
        return;
      }
      if ((throughDown || q === 'through') && sp0 !== 'penalty') {
        const t = this.pickTarget(p, dir, sp0 === 'throw' ? 25 : 55, 'through');
        if (t) { if (sp0 === 'throw') this.throwTo(p, t); else this.throughTo(p, t, n > 0 ? dir : undefined); }
        return;
      }
      if ((lobDown || q === 'lob') && sp0 !== 'penalty') {
        if (sp0 === 'throw') { const t = this.pickTarget(p, dir, 32); if (t) this.throwTo(p, t, true); return; }
        const t = this.pickTarget(p, dir, 75, 'lob', true);
        if (t) this.lob(p, t.x, t.y, t, { arriveZ: dist(t.x, t.y, gx, CY) < 18 ? 1.8 : 0, lead: true });
        else this.lob(p, p.x + dir.x * 30, p.y + dir.y * 30, null);
        return;
      }
      if (q === 'shoot' && dG < 35) { this.shoot(p, iy, 0.8); return; }
      if (shootJust) { this.charging = true; this.charge = 0; }
      if (this.charging) {
        this.charge += dt;
        if (!shootHeld || this.charge >= 0.8) {
          const power = clamp(this.charge / 0.8, 0.3, 1);
          this.charging = false; this.charge = 0;
          if (sp0 === 'throw') { const t = this.pickTarget(p, dir, 32); if (t) this.throwTo(p, t, true); }
          else if (sp0 === 'corner') {
            const t = this.pickTarget(p, dir, 70, 'lob', true);
            if (t) this.lob(p, t.x, t.y, t, { arriveZ: 1.8, lead: true }); else this.cross(p);
          } else if (dG > 40) {
            const t = this.pickTarget(p, dir, 70, 'lob');
            if (t) this.lob(p, t.x, t.y, t, { lead: true }); else this.lob(p, p.x + dir.x * 35, p.y + dir.y * 35, null, { kind: 'clear' });
          } else this.shoot(p, iy, power);
        }
      }
    } else {
      this.charging = false; this.aimTarget = null;
      if (passDown) {
        const c1 = this.closest(p.team, this.ball.x, this.ball.y);
        this.ctrl = c1 !== p ? c1 : this.closest(p.team, this.ball.x, this.ball.y, p) ?? p;
      } else if (shootJust) {
        const o = this.owner;
        if (o && o.team !== p.team && dist(p.x, p.y, this.ball.x, this.ball.y) < 2.6) this.tryLunge(p);
        else if (!o || o.team !== p.team) this.startSlide(p, dir);
      }
    }
  }

  // ---------- tackling ----------
  private tryLunge(p: P) {
    if (p.lunge > 0 || p.tackleCd > 0) return;
    const b = this.ball, tx = b.x + b.vx * 0.12, ty = b.y + b.vy * 0.12, d = dist(p.x, p.y, tx, ty) || 1;
    p.lunge = 0.28; p.ldx = (tx - p.x) / d; p.ldy = (ty - p.y) / d; p.lungeHit = false;
    p.tackleCd = p.team.human ? 0.6 : 0.9;
  }
  private lungeStep(p: P, dt: number) {
    p.lunge -= dt;
    const o = this.owner, b = this.ball;
    if (!p.lungeHit) {
      const reach = 1.0 + p.a.def * 0.004;
      if (o && o.team !== p.team && dist(p.x, p.y, b.x, b.y) < reach) { this.resolveTackle(p, o); return; }
      if (!o && b.z < 1 && p.cooldown <= 0 && dist(p.x, p.y, b.x, b.y) < 1.0) { p.lungeHit = true; p.lunge = 0; this.gain(p); return; }
    }
    if (p.lunge <= 0 && !p.lungeHit) {
      p.stun = 0.32;
      if (o && o.team !== p.team && dist(p.x, p.y, o.x, o.y) < 2.5) this.pop(o.x, o.y, o.a.dri >= 75 ? 'SKILLED PAST' : 'EVADED', this.tone(o.team));
    }
  }
  /** Standing tackle: defending vs dribbling, strength vs strength, and the angle of approach. */
  private resolveTackle(d: P, o: P) {
    d.lungeHit = true; d.lunge = 0;
    if (o.protect > 0 || o.gk) { d.stun = 0.3; return; }
    const dd = dist(d.x, d.y, o.x, o.y) || 1;
    const rel = ((d.x - o.x) * o.fx + (d.y - o.y) * o.fy) / dd; // >0: defender in front of the carrier
    const angle = rel > 0.3 ? 0.06 : rel < -0.3 ? -0.18 : 0;
    const adj = !d.team.human && o.team.human ? this.ai(d.team).win : 0;
    const pr = clamp(0.36 + (d.a.def - o.a.dri) * 0.014 + (d.a.phy - o.a.phy) * 0.005 + angle + adj, 0.07, 0.82);
    const foulP = 0.05 + (rel < -0.3 ? 0.3 : 0) + (d.a.def < 60 ? 0.05 : 0);
    if (rng.chance(foulP)) { this.foul(d, o); return; }
    this.puff((d.x + o.x) / 2, (d.y + o.y) / 2);
    if (rng.chance(pr)) {
      o.stun = 0.35; o.cooldown = 0.5;
      if (d.a.phy - o.a.phy > 8 && rng.chance(0.5)) { o.fall = 0.7; o.stun = 0; }
      this.lastKicker = null;
      this.stats.tackles[d.team.idx]++; d.st.tackles++;
      this.pop(d.x, d.y, 'TACKLE!', this.tone(d.team));
      if (rng.chance(0.65)) this.gain(d);
      else {
        this.owner = null; this.pending = null; this.lastTouch = d;
        Object.assign(this.ball, { vx: d.ldx * 6 + rng.gauss() * 2, vy: d.ldy * 6 + rng.gauss() * 2, vz: 0.5, shot: false, receiver: null });
      }
    } else {
      d.stun = 0.45;
      if (o.a.phy - d.a.phy > 10) { d.fall = 0.6; d.stun = 0; }
      o.protect = 0.35;
      this.pop(o.x, o.y, o.a.phy - d.a.phy > 8 ? 'TOO STRONG' : o.a.dri >= 75 ? 'SKILLED PAST' : 'EVADED', this.tone(o.team));
    }
  }
  private startSlide(p: P, dir: { x: number; y: number }) {
    if (p.tackleCd > 0) return;
    p.slide = 0.38; p.sdx = dir.x; p.sdy = dir.y; p.slideHit = false; p.tackleCd = 0.8;
    this.puff(p.x, p.y);
  }
  private slideStep(p: P, dt: number) {
    p.slide -= dt;
    const b = this.ball, o = this.owner;
    if (!p.slideHit && b.z < 1 && (dist(p.x, p.y, b.x, b.y) < 1.2 || (o && o.team !== p.team && dist(p.x, p.y, o.x, o.y) < 0.9))) {
      p.slideHit = true;
      if (o && o.team !== p.team) {
        if (!o.gk && o.protect <= 0) {
          const behind = p.sdx * o.fx + p.sdy * o.fy > 0.4;
          if (rng.chance(behind ? 0.7 : 0.1 + (1 - p.a.def / 100) * 0.15)) { this.foul(p, o); return; }
          if (rng.chance(clamp(0.55 + (p.a.def - o.a.dri) * 0.01, 0.2, 0.9))) {
            o.fall = 0.6; o.cooldown = 0.7; this.owner = null; this.pending = null; this.assistCand = null;
            Object.assign(b, { vx: p.sdx * 9, vy: p.sdy * 9, vz: 1.5, shot: false, receiver: null });
            this.lastTouch = p; this.lastKicker = p;
            this.stats.tackles[p.team.idx]++; p.st.tackles++;
            this.pop(p.x, p.y, 'SLIDE TACKLE!', this.tone(p.team)); this.puff(o.x, o.y);
          } else { o.protect = 0.3; this.pop(o.x, o.y, 'HURDLED', this.tone(o.team)); }
        }
      } else if (!o) {
        Object.assign(b, { vx: p.sdx * 9, vy: p.sdy * 9, vz: 1.5, shot: false, receiver: null });
        this.lastTouch = p; this.lastKicker = p; this.pending = null;
      }
    }
    if (p.slide <= 0) p.stun = 0.5;
  }

  private foul(f: P, v: P) {
    const tm = v.team, x = clamp(v.x, 1, L - 1), y = clamp(v.y, 1, W - 1);
    this.stats.fouls[f.team.idx]++;
    v.fall = 0.8;
    let note = '';
    const r = rng.next();
    if (r < 0.04) { f.off = true; note = ` Red card: ${f.info.name}!`; }
    else if (r < 0.3) { f.yellow++; note = f.yellow >= 2 ? ` Second yellow — ${f.info.name} is off!` : ` Yellow card: ${f.info.name}.`; if (f.yellow >= 2) f.off = true; }
    if (f.off) { f.x = -50; f.y = -50; if (this.ctrl === f) this.ctrl = this.closest(f.team, x, y); }
    f.slide = 0; f.stun = 0; f.lunge = 0;
    this.pop(v.x, v.y, 'FOUL!', '#ffd23f');
    this.sfx.whistle();
    if (this.inBox(f.team, x, y)) this.setRestart('penalty', tm, this.goalX(tm) - tm.side * 11, CY, 'PENALTY!' + note + (f.team.human ? ' HOLD UP/DOWN TO DIVE' : ''), 2.6);
    else this.setRestart('freekick', tm, x, y, 'FREE KICK.' + note, 2.2);
  }

  // ---------- AI ----------
  private maybeLunge(p: P, o: P, d: number, dt: number) {
    if (o.gk || o.protect > 0 || p.tackleCd > 0 || d > 2.0 || d < 0.3) return;
    const rel = ((p.x - o.x) * o.fx + (p.y - o.y) * o.fy) / (d || 1);
    const rate = (0.5 + p.a.def / 100 * 1.3) * (o.team.human ? this.ai(p.team).tk : 1) * (rel < -0.3 ? 0.35 : 1);
    if (rng.chance(rate * dt)) this.tryLunge(p);
  }

  private fieldAI(p: P, dt: number) {
    const b = this.ball, o = this.owner, tm = p.team;
    if (o === p) return this.carrierAI(p);
    if (p.hold && o?.setPiece) return this.seek(p, p.hold.x, p.hold.y, 1);
    if (!o) {
      const rec = b.receiver;
      const mineRec = !!rec && rec.team === tm && !rec.off;
      const ri = this.reach.get(p);
      const target = ri ? this.path[ri.i] : this.path[this.path.length - 1] ?? b;
      if (rec === p) return this.seek(p, target.x, target.y, 1);
      const chaser = this.chaser[tm.idx] ?? this.near2[tm.idx][0];
      const recOk = mineRec && this.reach.has(rec!);
      if (p === chaser && !recOk) return this.seek(p, target.x, target.y, 1);
      // step into the passing lane if the ball is coming close
      if (rec && !mineRec && ri && ri.d < 3.2 && ri.i < 9) return this.seek(p, target.x, target.y, 1);
      const s = this.shape(p, mineRec ? 'attack' : 'loose', b.x, b.y);
      return this.seek(p, s.x, s.y, 0.85);
    }
    if (o.team === tm) {
      if (p.run > 0 && !o.setPiece) {
        // bend the run along the defensive line so he is still onside when the ball is played
        let tx = p.x + p.rux * 6, ty = p.y + p.ruy * 6;
        const line = this.lineU(tm);
        if (this.U(tm, tx) > line - 0.3) { const u = Math.max(line - 0.3, this.U(tm, p.x)); tx = tm.side === 1 ? u : L - u; ty = p.y + (Math.abs(p.ruy) > 0.15 ? Math.sign(p.ruy) : (CY > p.y ? 1 : -1)) * 5; }
        return this.seek(p, tx, ty, 1);
      }
      this.maybeRun(p, o, dt);
      const s = this.shape(p, 'attack', b.x, b.y);
      return this.seek(p, s.x, s.y, 0.9);
    }
    const s = this.shape(p, 'defend', b.x, b.y);
    if (o.setPiece) return this.seek(p, s.x, s.y, 0.9);
    const gx = this.ownGoalX(tm);
    const [c1, c2] = this.near2[tm.idx];
    const userFar = !this.ctrl || dist(this.ctrl.x, this.ctrl.y, b.x, b.y) > 8;
    const presser = tm.human ? (c1 !== this.ctrl && userFar ? c1 : null) : c1;
    const cover = tm.human ? (c1 === this.ctrl ? c2 : c1 === presser ? c2 : c1) : c2;
    const d = dist(p.x, p.y, b.x, b.y);
    if (p === presser && !o.gk) {
      this.maybeLunge(p, o, d, dt);
      if (p.lunge > 0) return;
      // jockey goal-side of the carrier rather than running straight into him
      const dx = gx - o.x, dy = CY - o.y, dd = Math.hypot(dx, dy) || 1;
      if (d > 4) return this.seek(p, b.x + o.vx * 0.3, b.y + o.vy * 0.3, 1);
      return this.seek(p, o.x + dx / dd * 1.2 + o.vx * 0.25, o.y + dy / dd * 1.2 + o.vy * 0.25, 1);
    }
    if (p === cover && !o.gk) {
      if (this.U(tm, o.x) < 36) { this.maybeLunge(p, o, d, dt); if (p.lunge > 0) return; return this.seek(p, b.x, b.y, 1); }
      const dx = gx - o.x, dy = CY - o.y, dd = Math.hypot(dx, dy) || 1;
      return this.seek(p, o.x + dx / dd * 4.5, o.y + dy / dd * 4.5, 1);
    }
    if (d < 1.8) { this.maybeLunge(p, o, d, dt); if (p.lunge > 0) return; }
    this.seek(p, s.x, s.y, 0.92);
  }

  /** Forwards (and sometimes full-backs) time runs in behind the defensive line, starting from an onside position. */
  private maybeRun(p: P, o: P, dt: number) {
    if (p.runCd > 0 || p.gk || o.setPiece || o.gk) return;
    const tm = p.team, grp = POS_GROUP[p.pos];
    const rate = p.pos === 'ST' ? 0.4 : p.pos === 'LW' || p.pos === 'RW' ? 0.28 : p.pos === 'AM' ? 0.15 : p.pos === 'LB' || p.pos === 'RB' ? 0.05 : grp === 'MID' ? 0.05 : 0;
    if (!rate || !rng.chance(rate * dt)) return;
    const u = this.U(tm, p.x), ballU = this.U(tm, o.x);
    if (ballU < 28 || u < ballU - 6) return;
    const us = this.opp(tm).players.filter(q => !q.off).map(q => this.U(tm, q.x)).sort((a, c) => c - a);
    const line = us[1] ?? L;
    if (u > line + 0.3 || line > L - 9) return; // already offside, or no space in behind
    let ry = p.pos === 'LB' || p.pos === 'RB' ? 0 : (CY - p.y) / 30 * (p.pos === 'ST' ? 0.4 : 0.8) + (rng.next() - 0.5) * 0.6;
    ry = clamp(ry, -0.7, 0.7);
    const n = Math.hypot(1, ry);
    p.rux = tm.side / n; p.ruy = ry / n;
    p.run = 1.2 + rng.next() * 0.6; p.runCd = 3.5 + rng.next() * 4;
  }
  /** A safe through ball for a teammate who is making a run, if there is one. */
  private throughOption(p: P): P | null {
    const tm = p.team, u = this.U(tm, p.x);
    for (const t of tm.players) {
      if (t === p || t.off || t.gk || t.run <= 0 || this.isOffsidePos(t, p.x) || dist(p.x, p.y, t.x, t.y) > 45) continue;
      const pl = this.throughPlan(p, t);
      if (!pl || this.U(tm, pl.tx) < u + 6) continue;
      // the runner is already moving; defenders still have to turn and react
      const runT = dist(t.x, t.y, pl.tx, pl.ty) / this.maxSpeed(t);
      let safe = true;
      for (const q of this.opp(tm).players) {
        if (q.off) continue;
        const tq = dist(q.x, q.y, pl.tx, pl.ty) / (this.maxSpeed(q) * (q.gk ? 1.1 : 1)) + (q.gk ? 0.3 : 0.5);
        if (tq < Math.max(runT, pl.T * 0.8) + 0.1 || (!q.gk && segDist(q.x, q.y, p.x, p.y, pl.tx, pl.ty) < 1.3)) { safe = false; break; }
      }
      if (safe) return t;
    }
    return null;
  }

  private carrierAI(p: P) {
    const tm = p.team, side = tm.side, gx = this.goalX(tm);
    const dG = dist(p.x, p.y, gx, CY), u = this.U(tm, p.x);
    const { o: near, d: pressure } = this.nearestOpp(p);
    const mates = tm.players.filter(t => t !== p && !t.off && !t.gk);
    if (p.setPiece) {
      p.dvx = p.dvy = 0;
      if (p.decide > 0) return;
      const sp = p.setPiece;
      if (sp === 'penalty') return this.shoot(p, (rng.chance(0.5) ? 1 : -1) * (0.6 + rng.next() * 0.35), 0.7 + rng.next() * 0.2);
      if (sp === 'throw') {
        const near = mates.filter(t => dist(t.x, t.y, p.x, p.y) < 22).sort((a, c) => this.nearestOpp(c).d - this.nearestOpp(a).d);
        const t = near[0] ?? mates.sort((a, c) => dist(a.x, a.y, p.x, p.y) - dist(c.x, c.y, p.x, p.y))[0];
        return t ? this.throwTo(p, t) : undefined;
      }
      if (sp === 'corner' || (sp === 'freekick' && dG >= 27 && u > 62)) return this.cross(p);
      if (sp === 'freekick' && dG < 27) return this.shoot(p, (rng.chance(0.5) ? 1 : -1) * (0.5 + rng.next() * 0.45), 0.8);
      const bp = this.bestPass(p);
      if (bp) return this.passTo(p, bp.t);
      const t = mates.sort((a, c) => dist(a.x, a.y, p.x, p.y) - dist(c.x, c.y, p.x, p.y))[0];
      return t ? this.passTo(p, t) : this.shoot(p, 0, 0.6);
    }
    const wide = Math.abs(p.y - CY) > 12;
    const nearByline = u > L - 4 && Math.abs(p.y - CY) > GOAL_HALF;
    if (nearByline || p.y < 1.5 || p.y > W - 1.5) p.decide = 0; // about to run out of play: act now
    if (p.decide <= 0) {
      p.decide = 0.25 + rng.next() * 0.3;
      const angleOk = Math.abs(p.y - CY) < dG * 0.85 + 3;
      const gkAim = () => { const k = this.opp(tm).players.find(q => q.gk && !q.off); return (k && k.y > CY ? -1 : 1) * (0.5 + rng.next() * 0.45); };
      const longRange = 0.12 * Math.pow(p.a.sho / 75, 2) * (tm.info.style === 'attacking' ? 1.4 : 1);
      if (angleOk && ((dG < 11 && rng.chance(0.7)) || (dG < 22 && pressure > 2.2 && rng.chance(longRange)))) return this.shoot(p, gkAim(), 0.55 + rng.next() * 0.35);
      if (u > 86 && wide && rng.chance(nearByline ? 1 : 0.45)) return this.cross(p);
      const tb = pressure > 1.2 && u > 25 ? this.throughOption(p) : null;
      if (tb && rng.chance(0.45 + p.a.pas * 0.004)) return this.throughTo(p, tb);
      const bp = this.bestPass(p);
      const panic = 2.2 + (1 - p.a.dri / 100) * 2.2; // poor dribblers release the ball earlier
      if (bp) {
        if (pressure < panic && bp.score > -4) return this.passTo(p, bp.t);
        if (bp.score > (tm.info.style === 'possession' ? 7 : 10) - (p.a.pas - 70) * 0.08 && rng.chance(0.55)) return this.passTo(p, bp.t);
      }
      if (nearByline && bp) return this.passTo(p, bp.t);
      if (pressure < 2 && u < 30) return this.lob(p, p.x + side * 35, p.y + (rng.next() - 0.5) * 20, null); // clearance
    }
    // dribble: skilful players swerve around defenders earlier and harder
    const h = this.homePos(p);
    let tx = u > 72 ? gx - side * (u > L - 8 ? 6 : 0) : p.x + side * 12;
    let ty = u > 72 ? CY + clamp(p.y - CY, -6, 6) * 0.5 : p.y + (h.y - p.y) * 0.15;
    let dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const avoid = 3 + p.a.dri / 100 * 2.5;
    if (near && pressure < avoid) {
      const vx = near.x - p.x, vy = near.y - p.y;
      if (vx * dx + vy * dy > 0) { const sgn = dx * vy - dy * vx > 0 ? -1 : 1; const f = 0.5 + p.a.dri / 100 * 0.7; const ndx = dx - dy * sgn * f, ndy = dy + dx * sgn * f; dx = ndx; dy = ndy; }
    }
    if (p.y < 4) dy = Math.max(dy, 0.4); if (p.y > W - 4) dy = Math.min(dy, -0.4);
    d = Math.hypot(dx, dy) || 1; tx = p.x + dx / d * 10; ty = p.y + dy / d * 10;
    this.seek(p, tx, ty, 1);
  }

  private gkAI(p: P) {
    const b = this.ball, tm = p.team, gx = this.ownGoalX(tm);
    if (this.owner === p) {
      p.dvx = p.dvy = 0;
      if (p.decide > 0) return;
      const mates = tm.players.filter(t => t !== p && !t.off);
      if (p.setPiece === 'goalkick' || rng.chance(0.4)) {
        const fwd = mates.filter(t => this.U(tm, t.x) > 32);
        if (fwd.length) { const t = rng.pick(fwd); return this.lob(p, t.x, t.y, t, { arriveZ: 1.6 }); }
      }
      const open = mates.filter(t => this.nearestOpp(t).d > 7 && dist(t.x, t.y, p.x, p.y) < 36).sort((a, c) => this.nearestOpp(c).d - this.nearestOpp(a).d)[0];
      if (open) return this.passTo(p, open);
      const t = rng.pick(mates); return this.lob(p, t.x, t.y, t, { arriveZ: 1.6 });
    }
    const toward = (gx - b.x) * b.vx > 0;
    if (!this.owner && toward && Math.hypot(b.vx, b.vy) > 6) {
      if (b.pen) { p.dvx = p.dvy = 0; return; } // a penalty: he has already guessed
      const tLine = (p.x - b.x) / (b.vx || 0.001);
      if (tLine > 0 && tLine < 1.6) {
        const yAt = b.y + b.vy * tLine;
        if (Math.abs(yAt - CY) < GOAL_HALF + 2.5) {
          const sp = 5 + p.a.gk * 0.045, need = yAt - p.y;
          // too far to shuffle across in time: throw himself at it
          if (b.shot && tLine < 0.7 && Math.abs(need) > 1.1 && Math.abs(need) > sp * tLine * 0.6) {
            const ds = 5.5 + p.a.gk * 0.04;
            p.dive = 0.9; p.ddy = clamp(need / Math.max(0.2, Math.min(0.5, tLine)), -ds, ds); return;
          }
          p.dvx = 0; p.dvy = clamp(need * 8, -sp, sp); return;
        }
      }
    }
    if (!this.owner && this.inBox(tm, b.x, b.y) && b.z < 1.5 && Math.hypot(b.vx, b.vy) < 9) {
      let mine = true; const dm = dist(p.x, p.y, b.x, b.y);
      for (const q of this.all) if (q !== p && !q.off && dist(q.x, q.y, b.x, b.y) < dm - 1) { mine = false; break; }
      if (mine) return this.seek(p, b.x, b.y, 1);
    }
    const s = this.shape(p, 'defend', b.x, b.y);
    this.seek(p, s.x, s.y, 0.9);
  }

  // ---------- ball resolution ----------
  /** Checks everyone the ball passed near this tick (not just where it ended up), so lanes can be cut out. */
  private resolveFreeBall(px: number, py: number) {
    const b = this.ball, sp = Math.hypot(b.vx, b.vy);
    // goalkeepers
    for (const tm of this.teams) {
      const k = tm.players.find(p => p.gk && !p.off);
      if (!k || k.cooldown > 0 || k.stun > 0 || k.fall > 0 || b.z > 2.7 || !this.inBox(tm, k.x, k.y) || this.lastKicker === k) continue;
      const reach = 1.5 + k.a.gk * 0.008 + (k.dive > 0.4 ? 0.5 : k.dive > 0 ? -0.5 : 0), d = segDist(k.x, k.y, px, py, b.x, b.y);
      if (d > reach) continue;
      if (!b.shot) {
        if (b.z > 0.6 && !rng.chance(0.75 + k.a.gk * 0.002)) {
          k.cooldown = 0.6; this.lastTouch = k; this.pending = null;
          b.vx *= 0.3; b.vy *= 0.3; b.vz = 1; b.receiver = null;
          this.pop(k.x, k.y, 'FUMBLED', this.tone(this.opp(tm)));
          return;
        }
        this.gain(k); return;
      }
      const facingHuman = !tm.human && this.opp(tm).human;
      const pSave = clamp(0.45 + k.a.gk / 100 * 0.6 - (sp - 18) * 0.012 - (d / reach) * 0.15 + (facingHuman ? this.aiMod.gk : 0), 0.08, 0.95) * (b.pen ? 0.62 : 1);
      if (rng.chance(pSave)) {
        const sh = this.lastShooter;
        if (sh && sh.team !== tm) { this.stats.onTarget[sh.team.idx]++; sh.st.onTarget++; }
        k.st.saves++;
        this.sfx.thud(); this.sfx.roar(false);
        if (sp < 22 && rng.chance(k.dive > 0 ? 0.3 : 0.6)) { this.gain(k); this.banner('SAVED!', 1); return; }
        Object.assign(b, { vx: tm.side * (5 + rng.next() * 5), vy: (rng.chance(0.5) ? 1 : -1) * (4 + rng.next() * 6), vz: 3, shot: false, receiver: null, pen: false });
        this.lastTouch = k; k.cooldown = 0.5; this.banner('PARRIED!', 1);
        if (this.so) this.penResult(false);
      } else k.cooldown = 0.9;
      return;
    }
    // aerial challenges
    if (b.z >= 1.2 && b.z <= 2.8) {
      const cands = this.all.filter(p => !p.off && !p.gk && p.cooldown <= 0 && p.stun <= 0 && p.fall <= 0 && p.slide <= 0 && segDist(p.x, p.y, px, py, b.x, b.y) < 1.1);
      if (!cands.length) return;
      const rec = b.receiver;
      const contested = cands.some(p => rec && p.team !== rec.team);
      // an unchallenged receiver brings a dropping ball down with his chest
      if (rec && cands.includes(rec) && !contested && b.vz < 0 && b.z < 2.1 && !this.headerChance(rec)) { this.receive(rec, sp * 0.6); return; }
      this.header(cands);
      return;
    }
    if (b.z >= 1.2) return;
    // on the ground: whoever the ball reaches first along its path
    const kickerTeam = this.lastKicker?.team ?? null;
    const cands: { p: P; t: number }[] = [];
    for (const p of this.all) {
      if (p.off || p.gk || p.cooldown > 0 || p.stun > 0 || p.fall > 0 || p.slide > 0) continue;
      const opp = kickerTeam && p.team !== kickerTeam;
      const reach = b.receiver === p ? 1.3 : opp ? 0.7 + p.a.def * 0.005 : 0.95;
      if (segDist(p.x, p.y, px, py, b.x, b.y) > reach) continue;
      const dx = b.x - px, dy = b.y - py, l2 = dx * dx + dy * dy;
      cands.push({ p, t: l2 ? ((p.x - px) * dx + (p.y - py) * dy) / l2 : 0 });
    }
    cands.sort((a, c) => a.t - c.t);
    for (const { p } of cands) {
      const friendly = !kickerTeam || p.team === kickerTeam;
      if (friendly) { if (b.shot) continue; this.receive(p, sp); return; }
      let pc = clamp(1.2 - sp / 24 + (p.a.def - 60) * 0.009, 0.1, 0.96);
      if (b.shot) pc *= 0.5;
      if (rng.chance(pc)) {
        if (sp > 8) { this.stats.inter[p.team.idx]++; p.st.inter++; this.pop(p.x, p.y, b.shot ? 'BLOCKED & WON' : 'INTERCEPTED', this.tone(p.team)); }
        this.gain(p); return;
      }
      const a = Math.atan2(b.vy, b.vx) + (rng.next() - 0.5) * 2.0;
      Object.assign(b, { vx: Math.cos(a) * sp * 0.4, vy: Math.sin(a) * sp * 0.4, vz: 1.5 + rng.next() * 2, shot: false, receiver: null });
      this.lastTouch = p; p.cooldown = 0.35; this.pending = null;
      this.pop(p.x, p.y, 'BLOCKED', this.tone(p.team)); this.puff(b.x, b.y);
      return;
    }
  }

  /** First touch: pace on the ball, pressure and a bouncing ball can all beat a poor dribbler. */
  private receive(p: P, sp: number) {
    if (this.offsideCall(p)) return;
    const b = this.ball, skill = p.a.dri / 100, press = this.nearestOpp(p).d;
    let pBad = 0.02 + Math.max(0, sp - 9.5) * 0.024 * (1.15 - skill) + (press < 2 ? (2 - press) * 0.06 * (1.1 - skill) : 0);
    if (b.z > 0.3) pBad += 0.08 * (1.1 - skill);
    if (b.kind === 'through' || b.kind === 'lob') pBad += 0.03;
    if (rng.chance(clamp(pBad, 0, 0.45))) {
      const a = Math.atan2(b.vy, b.vx) + rng.gauss() * 0.9;
      const out = sp * (0.35 + rng.next() * 0.25) + 1.5;
      Object.assign(b, { vx: Math.cos(a) * out, vy: Math.sin(a) * out, vz: rng.chance(0.4) ? 1.5 : 0, receiver: null });
      p.cooldown = 0.3; this.lastTouch = p; this.pending = null;
      this.pop(p.x, p.y, 'HEAVY TOUCH', p.team.human ? '#ff9aa4' : '#ffe9a8');
      return;
    }
    this.gain(p);
  }

  /** Is this player in a spot to attack the ball with a header at goal? */
  private headerChance(p: P) {
    const gx = this.goalX(p.team);
    return dist(p.x, p.y, gx, CY) < 15 && Math.abs(p.y - CY) < 12 && !!this.lastKicker && this.lastKicker.team === p.team && this.lastKicker !== p;
  }
  /** Aerial duel: physicality wins headers. */
  private header(cands: P[]) {
    const b = this.ball;
    const scored = cands.map(p => ({ p, s: p.a.phy * 0.7 + rng.next() * 30 + (p === b.receiver ? 6 : 0) })).sort((a, c) => c.s - a.s);
    const p = scored[0].p, tm = p.team, gx = this.goalX(tm);
    if (this.offsideCall(p)) return;
    const dG = dist(p.x, p.y, gx, CY);
    const fromMate = !!this.lastKicker && this.lastKicker.team === tm && this.lastKicker !== p;
    const pp = this.pending;
    if (pp && pp.team === tm && pp !== p) { this.stats.comp[tm.idx]++; pp.st.comp++; }
    this.pending = null;
    p.cooldown = 0.3; this.lastTouch = p;
    if (cands.length > 1) this.pop(p.x, p.y, 'WON IN THE AIR', this.tone(tm));
    if (dG < 15 && fromMate && Math.abs(p.y - CY) < 12) {
      this.assistCand = this.lastKicker;
      const err = (1 - p.a.sho / 100) * 3.5 + dG * 0.06;
      const ty = CY + (rng.chance(0.5) ? 1 : -1) * (1 + rng.next() * 2.2) + rng.gauss() * err;
      const dx = gx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, sp = 12 + p.a.phy * 0.06;
      Object.assign(b, { vx: dx / d * sp, vy: dy / d * sp, vz: rng.range(-1, 1.5), shot: true, receiver: null });
      this.lastKicker = p; this.lastShooter = p; this.stats.shots[tm.idx]++; p.st.shots++;
      this.pop(p.x, p.y - 1, 'HEADER!', this.tone(tm));
      return;
    }
    // the intended receiver who wins the duel can cushion it down (good dribblers more often)
    if (p === b.receiver && this.U(tm, p.x) >= 35 && rng.chance(0.35 + p.a.dri * 0.004)) { this.gain(p); return; }
    this.lastKicker = p;
    if (this.U(tm, p.x) < 35) {
      const a = (tm.side === 1 ? 0 : Math.PI) + (rng.next() - 0.5) * 1.4;
      Object.assign(b, { vx: Math.cos(a) * 15, vy: Math.sin(a) * 15, vz: 4.5, shot: false, receiver: null });
      return;
    }
    const mate = this.closest(tm, p.x + tm.side * 5, p.y, p);
    if (mate && dist(mate.x, mate.y, p.x, p.y) < 16) {
      const d = dist(mate.x, mate.y, p.x, p.y) || 1;
      Object.assign(b, { vx: (mate.x - p.x) / d * 9, vy: (mate.y - p.y) / d * 9, vz: 1.5, shot: false, receiver: mate });
    } else Object.assign(b, { vx: tm.side * 8, vy: rng.gauss() * 3, vz: 1.5, shot: false, receiver: null });
  }

  private checkBounds() {
    const b = this.ball;
    const last = this.lastTouch;
    if (this.so) {
      if (b.x < 0 || b.x > L || b.y < 0 || b.y > W) this.penResult((b.x > L || b.x < 0) && Math.abs(b.y - CY) < GOAL_HALF && b.z < BAR);
      return;
    }
    if (b.x < 0 || b.x > L) {
      const right = b.x > L;
      const att = this.teams.find(tm => this.goalX(tm) === (right ? L : 0))!;
      const def = this.opp(att);
      if (Math.abs(b.y - CY) < GOAL_HALF && b.z < BAR) return this.goal(att);
      if (b.shot) { this.sfx.groan(); this.pop(clamp(b.x, 2, L - 2), clamp(b.y, 2, W - 2), Math.abs(b.y - CY) < GOAL_HALF + 1.5 ? 'OFF THE POST!' : 'WIDE', '#ffe9a8'); }
      if (last && last.team === def) this.setRestart('corner', att, right ? L - 0.6 : 0.6, b.y < CY ? 0.6 : W - 0.6, 'CORNER');
      else this.setRestart('goalkick', def, right ? L - 5.5 : 5.5, CY + (b.y < CY ? -5 : 5), 'GOAL KICK');
    } else if (b.y < 0 || b.y > W) {
      const tm = last ? this.opp(last.team) : this.teams[0];
      this.setRestart('throw', tm, clamp(b.x, 1, L - 1), b.y < 0 ? 0.5 : W - 0.5, 'THROW-IN', 1.3);
    }
  }

  private goal(att: T) {
    if (this.so) { this.penResult(true); return; }
    att.score++;
    const k = this.lastKicker;
    const scorer = k && k.team === att ? k : null;
    const assist = scorer && this.assistCand && this.assistCand.team === att && this.assistCand !== scorer ? this.assistCand : null;
    if (scorer) { this.stats.onTarget[att.idx]++; scorer.st.onTarget++; }
    const min = this.minute();
    this.goals.push({ min, home: att.idx === 0, scorer: scorer?.info.id ?? null, assist: assist?.info.id ?? null });
    this.sfx.roar(true);
    const frames = this.frames; this.frames = [];
    const replay = !this.silent && frames.length >= 40 ? frames.length / 22.5 + 0.5 : 0;
    this.setRestart('kickoff', this.opp(att), L / 2, CY, '', 3 + replay);
    this.banner(`GOAL! ${scorer ? scorer.info.name.toUpperCase() : 'OWN GOAL'} ${min}'`, 2.4);
    if (replay) this.replay = { frames, t: -2 };
    this.renderAgg();
    this.ball.vx *= 0.25; this.ball.vy *= 0.25;
  }

  // ---------- rendering (everything is drawn with whole-pixel rectangles) ----------
  private draw() {
    const g = this.g, live = this.ball;
    g.clear();
    const rp = this.replay && this.replay.t > 0 ? this.replay.frames[Math.min(this.replay.frames.length - 1, Math.floor(this.replay.t * 22.5))] : null;
    const b = rp ? { x: rp.b[0], y: rp.b[1], z: rp.b[2] } : live;
    const fx = rp ? b.x : this.owner ? this.owner.x + this.owner.fx * 3 : b.x, fy = rp ? b.y : this.owner ? this.owner.y : b.y;
    this.cam.x += (fx - this.cam.x) * (rp ? 0.2 : 0.1); this.cam.y += (fy - this.cam.y) * (rp ? 0.2 : 0.1);
    this.cameras.main.centerOn(Math.round(M + this.cam.x * PX), Math.round(M + this.cam.y * PX));
    if (!this.replayText && !this.silent) this.replayText = this.add.text(14, 12, 'REPLAY', { fontFamily: PXF, fontSize: '8px', color: '#ffd23f', stroke: '#080b1f', strokeThickness: 3 }).setScrollFactor(0).setDepth(31);
    this.replayText?.setVisible(!!rp && Math.floor(this.time.now / 400) % 2 === 0);
    const R = (c: number, x: number, y: number, w: number, h: number, a = 1) => g.fillStyle(c, a).fillRect(Math.round(x), Math.round(y), w, h);
    // set-piece exclusion zone: dotted pixel ring
    const ex = rp ? null : this.ex;
    if (ex && ex.r > 2) {
      const cx = M + ex.x * PX, cy = M + ex.y * PX, Rr = ex.r * PX;
      for (let i = 0; i < 64; i += 2) { const t = i / 64 * Math.PI * 2; R(0xffffff, cx + Math.cos(t) * Rr - 1, cy + Math.sin(t) * Rr - 1, 2, 2, 0.7); }
    }
    for (const d of this.dust) { const r = Math.round(2 + (0.4 - d.life) * 10); R(0xe8eef2, M + d.x * PX - r, M + d.y * PX - r / 2, r * 2, r, Math.max(0, d.life * 1.5)); }
    // through-ball / pass target marker under the teammate the pass button would pick
    const tgt = rp ? null : this.aimTarget;
    if (tgt && this.owner && this.owner.team.human && !tgt.off) {
      const tx = Math.round(M + tgt.x * PX), ty = Math.round(M + tgt.y * PX), c = this.isOffsidePos(tgt, live.x) ? 0xff5d6c : 0xffd23f;
      const blink = Math.floor(this.time.now / 250) % 2 ? 1 : 0;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x0 = tx + sx * (7 + blink), y0 = ty + sy * (3 + blink);
        R(c, x0 - (sx > 0 ? 2 : 0), y0 - (sy > 0 ? 0 : 0), 3, 1); R(c, x0 - (sx > 0 ? 0 : 0), y0 - (sy > 0 ? 1 : 0), 1, 2);
      }
    }
    const players: P[] = rp ? this.all.map((p, i) => { const o = Object.create(p) as P; const v = rp.p[i]; FRAME_KEYS.forEach((k, j) => { (o as unknown as Record<string, number>)[k] = v[j]; }); return o; }) : this.all;
    const ents: { y: number; p?: P }[] = players.filter(p => !p.off).map(p => ({ y: p.y, p }));
    ents.push({ y: b.y + 0.01 });
    ents.sort((a, c) => a.y - c.y);
    for (const e of ents) {
      if (e.p) this.drawPlayer(e.p, !!rp);
      else {
        const sx = Math.round(M + b.x * PX), sy = Math.round(M + b.y * PX), bz = Math.round(b.z * PX);
        R(0x000000, sx - 2, sy, 5, 2, 0.3);
        const y = sy - 3 - bz;
        R(INK, sx - 2, y - 1, 5, 3); R(INK, sx - 1, y - 2, 3, 5);
        R(0xffffff, sx - 1, y - 1, 3, 3);
        R(0x9aa5b1, sx, y, 1, 1); R(0x9aa5b1, sx + 1, y + 1, 1, 1);
      }
    }
    // radar
    const u = this.ui; u.clear();
    const rw = 105, rh = 68, rx = (VIEW_W - rw) / 2, ry = VIEW_H - rh - 8;
    u.fillStyle(INK, 0.85).fillRect(rx - 3, ry - 3, rw + 6, rh + 6);
    u.fillStyle(0x1d6b3d, 0.9).fillRect(rx, ry, rw, rh);
    u.fillStyle(0xffffff, 0.35).fillRect(rx + rw / 2, ry, 1, rh);
    for (const p of players) {
      if (p.off) continue;
      const me = p === this.ctrl && !rp;
      u.fillStyle(me ? 0xffd23f : p.gk ? p.team.gkKit : p.team.kit).fillRect(Math.round(rx + p.x - 1), Math.round(ry + p.y - 1), me ? 3 : 2, me ? 3 : 2);
    }
    u.fillStyle(0xffffff).fillRect(Math.round(rx + clamp(b.x, 0, L) - 1), Math.round(ry + clamp(b.y, 0, W) - 1), 2, 2);
  }

  /** Pixel shirt: 8 x 7 with the club's pattern (same designs as the kit icons in the menus). */
  private shirt(x: number, y: number, tm: T, gk: boolean) {
    const g = this.g, main = gk ? tm.gkKit : tm.kit, alt = gk ? INK : tm.kit2;
    g.fillStyle(main).fillRect(x, y, 8, 7);
    if (gk) { g.fillStyle(alt, 0.5).fillRect(x, y + 3, 8, 1); return; }
    g.fillStyle(alt);
    switch (tm.pat) {
      case 1: g.fillRect(x + 1, y, 2, 7).fillRect(x + 5, y, 2, 7); break; // stripes
      case 2: g.fillRect(x, y + 1, 8, 2).fillRect(x, y + 5, 8, 1); break; // hoops
      case 3: g.fillRect(x + 4, y, 4, 7); break; // halves
      case 4: for (let i = 0; i < 7; i++) g.fillRect(x + i + 1, y + i, 2, 1); break; // sash
      case 5: g.fillRect(x + 3, y, 2, 7); break; // centre stripe
      case 6: g.fillRect(x, y + 2, 8, 2); break; // chest band
      default: g.fillRect(x + 3, y, 2, 1); // collar
    }
  }

  private drawPlayer(p: P, replay = false) {
    const g = this.g;
    let sx = Math.round(M + p.x * PX);
    const sy = Math.round(M + p.y * PX);
    const tm = p.team, sleeve = p.gk ? tm.gkKit : tm.pat === 7 ? tm.kit2 : tm.kit;
    const shorts = p.gk ? 0x1f2937 : tm.kit2 === tm.kit ? 0xfff6dc : tm.kit2;
    const socks = p.gk ? tm.gkKit : tm.kit;
    const skin = SKIN[p.info.skin % SKIN.length], hair = HAIR[p.info.hair % HAIR.length];
    const R = (c: number, x: number, y: number, w: number, h: number, a = 1) => g.fillStyle(c, a).fillRect(x, y, w, h);
    const moving = Math.hypot(p.vx, p.vy) > 0.6;
    R(0x000000, sx - 5, sy - 1, 10, 3, 0.25); R(0x000000, sx - 4, sy - 2, 8, 5, 0.12);
    const isCtrl = !replay && p === this.ctrl && tm.human;
    if (isCtrl) { R(0xffd23f, sx - 8, sy + 1, 4, 1); R(0xffd23f, sx + 4, sy + 1, 4, 1); R(0xffd23f, sx - 8, sy - 1, 1, 2); R(0xffd23f, sx + 7, sy - 1, 1, 2); }
    // goalkeeper dive: body flat out, stretched up or down the screen
    if (p.dive > 0) {
      const d = p.ddy >= 0 ? 1 : -1, lift = p.dive > 0.4 ? 4 : 0;
      const top = d > 0 ? sy - 8 - lift : sy - 22 - lift;
      R(INK, sx - 5, top - 1, 10, 22);
      R(socks, sx - 3, d > 0 ? top : top + 15, 6, 5);
      R(shorts, sx - 4, d > 0 ? top + 5 : top + 12, 8, 3);
      this.shirt(sx - 4, d > 0 ? top + 8 : top + 5, tm, true);
      R(skin, sx - 3, d > 0 ? top + 15 : top, 6, 5);
      R(sleeve, sx - 5, d > 0 ? top + 18 : top - 2, 3, 3); R(sleeve, sx + 2, d > 0 ? top + 18 : top - 2, 3, 3);
      return;
    }
    if (p.slide > 0 || p.fall > 0) {
      const dir = (p.slide > 0 ? p.sdx : p.fx) >= 0 ? 1 : -1;
      R(INK, sx - 10, sy - 7, 20, 7);
      this.shirt(sx - 4, sy - 7, tm, p.gk);
      R(shorts, dir > 0 ? sx + 4 : sx - 8, sy - 6, 4, 4);
      R(socks, dir > 0 ? sx + 8 : sx - 10, sy - 5, 2, 3);
      R(skin, dir > 0 ? sx - 10 : sx + 4, sy - 7, 6, 6); R(hair, dir > 0 ? sx - 10 : sx + 8, sy - 7, 2, 6);
      if (p.fall > 0) { const t = Math.floor(this.time.now / 120) % 3; R(0xffd23f, sx - 3 + t * 3, sy - 12, 2, 2); }
      return;
    }
    if (p.stun > 0) sx += Math.round(Math.sin(p.stun * 40));
    const lean = p.lunge > 0 ? Math.round(p.ldx * 2) : 0;
    const step = moving ? (Math.sin(p.anim) > 0 ? 1 : -1) : 0;
    const bob = moving && Math.sin(p.anim * 2) > 0 ? 1 : 0;
    const up = p.fy < -0.5, face = p.fx > 0.35 ? 1 : p.fx < -0.35 ? -1 : 0;
    const top = sy - 22 - bob;
    // outline silhouette first, then the colours on top
    R(INK, sx - 4 + lean, top - 1, 8, 8);
    R(INK, sx - 7 + lean, top + 6, 14, 7);
    R(INK, sx - 5 + lean, top + 6, 10, 11);
    R(INK, sx - 4, sy - 7, 8, 8);
    // legs: socks and boots, one lifted mid-stride
    R(socks, sx - 3, sy - 6 - (step > 0 ? 1 : 0), 2, 4); R(socks, sx + 1, sy - 6 - (step < 0 ? 1 : 0), 2, 4);
    R(skin, sx - 3, sy - 7 - (step > 0 ? 1 : 0), 2, 1); R(skin, sx + 1, sy - 7 - (step < 0 ? 1 : 0), 2, 1);
    R(INK, sx - 3, sy - 2 - (step > 0 ? 1 : 0), 2, 2); R(INK, sx + 1, sy - 2 - (step < 0 ? 1 : 0), 2, 2);
    if (p.lunge > 0) { R(socks, sx + Math.round(p.ldx * 5) - 1, sy - 3 + Math.round(p.ldy * 2), 3, 2); R(INK, sx + Math.round(p.ldx * 7) - 1, sy - 3 + Math.round(p.ldy * 2), 2, 2); }
    // shorts, shirt, arms
    R(shorts, sx - 4 + lean, top + 14, 8, 3);
    this.shirt(sx - 4 + lean, top + 7, tm, p.gk);
    const swing = moving ? step : 0;
    R(sleeve, sx - 6 + lean, top + 7, 2, 3); R(sleeve, sx + 4 + lean, top + 7, 2, 3);
    R(skin, sx - 6 + lean, top + 10 + swing, 2, 2); R(skin, sx + 4 + lean, top + 10 - swing, 2, 2);
    if (p.gk) { R(0xfff6dc, sx - 6 + lean, top + 11 + swing, 2, 2); R(0xfff6dc, sx + 4 + lean, top + 11 - swing, 2, 2); }
    // head
    R(skin, sx - 3 + lean, top, 6, 6);
    R(hair, sx - 3 + lean, top, 6, up ? 6 : 2);
    if (!up) { R(hair, sx - 3 + lean + (face < 0 ? 5 : 0), top + 2, 1, face ? 2 : 1); R(INK, sx - 2 + face + lean, top + 3, 1, 1); R(INK, sx + 1 + face + lean, top + 3, 1, 1); }
    else R(0xffffff, sx - 1 + lean, top + 9, 2, 3); // a hint of the shirt number from behind
    if (isCtrl) {
      const ay = top - 7 - (Math.floor(this.time.now / 300) % 2);
      R(INK, sx - 4, ay - 1, 9, 5); R(0xffd23f, sx - 3, ay, 7, 1); R(0xffd23f, sx - 2, ay + 1, 5, 1); R(0xffd23f, sx - 1, ay + 2, 3, 1); R(0xffd23f, sx, ay + 3, 1, 1);
      if (this.charging) { R(INK, sx - 10, top - 14, 20, 4); R(this.charge > 0.72 ? 0xff5d6c : 0x2fd67b, sx - 9, top - 13, Math.round(18 * clamp(this.charge / 0.8, 0, 1)), 2); }
    }
    if (p.yellow > 0) R(0xffd23f, sx + 6, top - 2, 2, 3);
  }

  private updateFx(dt: number) {
    for (const d of this.dust) d.life -= dt;
    this.dust = this.dust.filter(d => d.life > 0);
    for (const p of this.pops) { p.life -= dt; p.t.y -= 16 * dt; p.t.setAlpha(clamp(p.life * 1.6, 0, 1)); }
    this.pops = this.pops.filter(p => { if (p.life > 0) return true; p.t.destroy(); return false; });
  }

  private updateHud(dt: number) {
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.el('m-banner').classList.remove('show'); }
    const c = this.ctrl;
    const key = `${this.teams[0].score}-${this.teams[1].score}|${this.minute()}|${c?.info.id}|${Math.round(this.stamina * 20)}|${Math.round((c?.energy ?? 0) * 50)}`;
    if (key === this.hudCache) return;
    this.hudCache = key;
    this.el('m-sc').textContent = `${this.teams[0].score} – ${this.teams[1].score}`;
    this.el('m-clock').textContent = `${this.minute()}'`;
    const tier = (v: number) => (v >= 80 ? 't3' : v >= 68 ? 't2' : v >= 55 ? 't1' : 't0');
    const attrs = (['pac', 'dri', 'pas', 'sho', 'def', 'phy'] as const).map(k => `<span class="${tier(c?.a[k] ?? 0)}">${k.toUpperCase()} ${c?.a[k]}</span>`).join('');
    this.el('m-ctrl').innerHTML = c && c.team.human ? `<b>#${c.info.num} ${c.info.name}</b> <span class="m-pos">${c.pos}</span><span class="m-stam"><i style="width:${Math.round(this.stamina * 100)}%"></i></span> <span class="muted">Energy ${Math.round(c.energy * 100)}%</span><div class="m-attrs">${attrs}</div>` : '';
  }
}

export function launchMatch(setup: MatchSetup): Phaser.Game {
  const root = document.getElementById('match-root')!;
  root.innerHTML = '<div id="m-canvas"></div>';
  root.classList.remove('hidden');
  const scene = new MatchScene(setup, root);
  const game = new Phaser.Game({
    type: Phaser.AUTO, parent: 'm-canvas', width: VIEW_W, height: VIEW_H, pixelArt: true, backgroundColor: '#0b3d24',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }, scene,
    audio: { noAudio: true }, input: { gamepad: true },
  });
  (window as unknown as Record<string, unknown>).__ppScene = scene;
  return game;
}
