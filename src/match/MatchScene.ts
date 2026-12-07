import Phaser from 'phaser';
import { FORMATIONS, POS_GROUP, clamp, rng } from '../game/core';
import type { Attrs, Difficulty, GoalEvent, Pos, Style } from '../game/types';

export interface MatchPlayer { id: number; name: string; num: number; pos: Pos; attrs: Attrs; skin: number; hair: number; ovr: number; fitness: number }
export interface MatchTeam { name: string; short: string; colors: [string, string]; formation: string; style: Style; human: boolean; players: MatchPlayer[]; bench: MatchPlayer[] }
export interface MatchStats { poss: number[]; shots: number[]; onTarget: number[]; passes: number[]; comp: number[]; tackles: number[]; inter: number[]; fouls: number[]; corners: number[] }
export interface MatchResult { hg: number; ag: number; events: GoalEvent[]; minute: number; finished: boolean; perf: Record<number, number>; stats: MatchStats; cards: { id: number; yellows: number; red: boolean }[]; subs: { off: number; on: number; min: number }[] }
export interface MatchSetup { home: MatchTeam; away: MatchTeam; halfSeconds: number; difficulty: Difficulty; onEnd: (r: MatchResult) => void }

// Pitch geometry in metres
const L = 105, W = 68, PX = 8, M = 44, CY = 34;
const GOAL_HALF = 3.66, BAR = 2.44, BOX_D = 16.5, BOX_HALF = 20.16, WALL_D = 9.15;
const G = 20, DT = 1 / 60, FRICTION = 0.6;
const VIEW_W = 640, VIEW_H = 360;
const SKIN = [0xffdbac, 0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524];
const HAIR = [0x2b1b0e, 0x111111, 0x6b4423, 0xd6a84f, 0xb5482a, 0x3a3a3a];

type Restart = 'kickoff' | 'throw' | 'corner' | 'goalkick' | 'freekick' | 'penalty';
interface PStat { passes: number; comp: number; tackles: number; inter: number; shots: number; onTarget: number; saves: number }
interface T { idx: 0 | 1; side: 1 | -1; info: MatchTeam; players: P[]; score: number; human: boolean; kit: number; kit2: number; gkKit: number; bench: MatchPlayer[]; subsUsed: number; nextSub: number }
interface P {
  info: MatchPlayer; a: Attrs; team: T; gk: boolean; pos: Pos; ax: number; ay: number;
  x: number; y: number; vx: number; vy: number; fx: number; fy: number; dvx: number; dvy: number;
  stun: number; fall: number; slide: number; sdx: number; sdy: number; slideHit: boolean;
  lunge: number; ldx: number; ldy: number; lungeHit: boolean;
  cooldown: number; tackleCd: number; protect: number; decide: number; setPiece: Restart | null;
  hold: { x: number; y: number } | null; yellow: number; off: boolean; anim: number; rx: number; ry: number; st: PStat;
  /** Energy left in this match (1 = fresh); tired players are slower. */
  energy: number;
}
interface Ball { x: number; y: number; z: number; vx: number; vy: number; vz: number; shot: boolean; receiver: P | null }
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

  constructor(private setup: MatchSetup, private root: HTMLElement) { super('match'); }

  // ---------- setup ----------
  create() {
    const mk = (info: MatchTeam, idx: 0 | 1): T => ({ idx, side: idx === 0 ? 1 : -1, info, players: [], score: 0, human: info.human, kit: hex(info.colors[0]), kit2: hex(info.colors[1]), gkKit: 0, bench: (info.bench ?? []).slice(), subsUsed: 0, nextSub: 55 + Math.floor(rng.next() * 10) });
    const home = mk(this.setup.home, 0), away = mk(this.setup.away, 1);
    if (cdist(home.kit, away.kit) < 130) {
      [away.kit, away.kit2] = [away.kit2, away.kit];
      if (cdist(home.kit, away.kit) < 130) { away.kit = cdist(home.kit, 0xffffff) > cdist(home.kit, 0x111827) ? 0xffffff : 0x111827; }
    }
    const gkOpts = [0xa3e635, 0xf97316, 0xa855f7, 0x22d3ee, 0xf472b6];
    home.gkKit = gkOpts.find(c => cdist(c, home.kit) > 150 && cdist(c, away.kit) > 150) ?? gkOpts[0];
    away.gkKit = gkOpts.find(c => c !== home.gkKit && cdist(c, home.kit) > 150 && cdist(c, away.kit) > 150) ?? gkOpts[1];
    this.teams = [home, away];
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
        };
        const h = this.homePos(p); p.x = h.x; p.y = h.y;
        tm.players.push(p); this.all.push(p);
      });
    }
    this.drawPitch();
    this.g = this.add.graphics();
    this.ui = this.add.graphics().setScrollFactor(0).setDepth(30);
    this.cameras.main.setBounds(0, 0, L * PX + 2 * M, W * PX + 2 * M).setRoundPixels(true);
    this.keys = this.input.keyboard!.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,Z,X,J,K,SHIFT,SPACE,ESC,P') as Record<string, Phaser.Input.Keyboard.Key>;
    this.buildHud();
    this.setRestart('kickoff', home, L / 2, CY, 'KICK OFF', 1.8);
  }

  private drawPitch() {
    const g = this.add.graphics();
    g.fillStyle(0x0b3d24).fillRect(0, 0, L * PX + 2 * M, W * PX + 2 * M);
    const cols = [this.teams[0].kit, this.teams[1].kit, 0xf8fafc, 0x1e293b, 0x334155, 0x475569, 0xfbbf24];
    for (const y0 of [2, W * PX + M + 16]) for (let y = y0; y < y0 + 24; y += 6) for (let x = 2; x < L * PX + 2 * M - 4; x += 6) {
      g.fillStyle(cols[Math.floor(Math.random() * cols.length)], 0.9).fillRect(x + (y % 12 ? 3 : 0), y, 4, 4);
    }
    g.fillStyle(0x0f172a).fillRect(M - 14, M - 14, L * PX + 28, 4).fillRect(M - 14, W * PX + M + 10, L * PX + 28, 4);
    for (let i = 0; i < 10; i++) g.fillStyle(i % 2 ? 0x2f9e58 : 0x35ad62).fillRect(M + i * L * PX / 10, M, L * PX / 10, W * PX);
    g.lineStyle(2, 0xffffff, 0.9);
    g.strokeRect(M, M, L * PX, W * PX);
    g.lineBetween(M + L * PX / 2, M, M + L * PX / 2, M + W * PX);
    g.strokeCircle(M + L * PX / 2, M + CY * PX, 9.15 * PX);
    g.fillStyle(0xffffff).fillCircle(M + L * PX / 2, M + CY * PX, 2);
    for (const s of [0, 1]) {
      const x0 = s ? M + (L - BOX_D) * PX : M;
      g.strokeRect(x0, M + (CY - BOX_HALF) * PX, BOX_D * PX, BOX_HALF * 2 * PX);
      g.strokeRect(s ? M + (L - 5.5) * PX : M, M + (CY - 9.16) * PX, 5.5 * PX, 18.32 * PX);
      g.fillCircle(s ? M + (L - 11) * PX : M + 11 * PX, M + CY * PX, 2);
      const gx = s ? M + L * PX : M - 18;
      g.fillStyle(0xffffff, 0.18).fillRect(gx, M + (CY - GOAL_HALF) * PX, 18, GOAL_HALF * 2 * PX);
      g.lineStyle(1, 0xffffff, 0.35);
      for (let i = 0; i <= 18; i += 4) g.lineBetween(gx + i, M + (CY - GOAL_HALF) * PX, gx + i, M + (CY + GOAL_HALF) * PX);
      for (let j = 0; j <= GOAL_HALF * 2 * PX; j += 4) g.lineBetween(gx, M + (CY - GOAL_HALF) * PX + j, gx + 18, M + (CY - GOAL_HALF) * PX + j);
      g.lineStyle(2, 0xffffff, 1).strokeRect(gx, M + (CY - GOAL_HALF) * PX, 18, GOAL_HALF * 2 * PX);
      g.lineStyle(2, 0xffffff, 0.9).fillStyle(0xffffff);
    }
  }

  private buildHud() {
    const [h, a] = this.teams;
    const chip = (t: T) => `<span class="m-chip" style="background:#${t.kit.toString(16).padStart(6, '0')}"></span>`;
    const hud = document.createElement('div');
    hud.className = 'm-hud';
    hud.innerHTML = `
      <div class="m-score">${chip(h)}<b>${h.info.short}</b><span id="m-sc">0 – 0</span><b>${a.info.short}</b>${chip(a)}<span class="m-clock" id="m-clock">0'</span></div>
      <div class="m-banner" id="m-banner"></div>
      <div class="m-ctrl" id="m-ctrl"></div>
      <div class="m-help">Move <kbd>WASD</kbd>/<kbd>Arrows</kbd> · Sprint <kbd>Shift</kbd><br>
        <b>Attack:</b> Pass <kbd>J</kbd>/<kbd>Z</kbd> · Shoot <kbd>K</kbd>/<kbd>X</kbd>/<kbd>Space</kbd> (hold = power, up/down = aim)<br>
        <b>Defend:</b> Switch <kbd>J</kbd>/<kbd>Z</kbd> · Tackle <kbd>K</kbd>/<kbd>X</kbd>/<kbd>Space</kbd> (close = standing, far = slide) · Pause &amp; subs <kbd>Esc</kbd></div>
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
      <button class="btn" data-m="sim">Sim to full time</button></div>`;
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
    const res: MatchResult = { hg: this.teams[0].score, ag: this.teams[1].score, events: this.goals, minute: finished ? 90 : this.minute(), finished, perf: this.perf(), stats: this.stats,
      cards: [...this.retired.filter(r => r.yellow > 0).map(r => ({ id: r.info.id, yellows: r.yellow, red: false })), ...this.all.filter(p => p.yellow > 0 || p.off).map(p => ({ id: p.info.id, yellows: p.yellow, red: p.off }))],
      subs: this.subsLog };
    this.phase = 'over'; this.paused = true;
    setTimeout(() => { this.game.destroy(true); this.root.innerHTML = ''; this.setup.onEnd(res); }, 0);
  }
  private minute() { return Math.min(90, Math.floor((this.half - 1) * 45 + (this.t / this.setup.halfSeconds) * 45) + (this.t > 0 ? 1 : 0)); }

  // ---------- helpers ----------
  private U(tm: T, x: number) { return tm.side === 1 ? x : L - x; }
  private goalX(tm: T) { return tm.side === 1 ? L : 0; }
  private ownGoalX(tm: T) { return tm.side === 1 ? 0 : L; }
  private opp(tm: T) { return this.teams[tm.idx === 0 ? 1 : 0]; }
  private homePos(p: P) { const s = p.team.side === 1; return { x: (s ? p.ax : 1 - p.ax) * L, y: (s ? p.ay : 1 - p.ay) * W }; }
  private ai(tm: T) { return !tm.human && this.opp(tm).human ? DIFF[this.setup.difficulty] : NEUTRAL; }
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
    const t = this.add.text(M + x * PX, M + y * PX - 30, text, { fontFamily: 'Fredoka, sans-serif', fontSize: '11px', fontStyle: 'bold', color, stroke: '#05081c', strokeThickness: 3, resolution: 2 }).setOrigin(0.5).setDepth(20);
    this.pops.push({ t, life: 1 });
  }
  private puff(x: number, y: number) { if (!this.silent) this.dust.push({ x, y, life: 0.4 }); }

  // ---------- ball actions ----------
  private gain(p: P) {
    const pp = this.pending;
    if (pp) { if (p.team === pp.team && p !== pp) { this.stats.comp[p.team.idx]++; pp.st.comp++; } this.pending = null; }
    if (this.lastKicker && this.lastKicker.team === p.team && this.lastKicker !== p) this.assistCand = this.lastKicker;
    else if (!this.lastKicker || this.lastKicker.team !== p.team) this.assistCand = null;
    this.owner = p; this.lastTouch = p; this.ball.shot = false; this.ball.receiver = null; this.ball.z = 0; this.ball.vz = 0;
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
  private kick(p: P, vx: number, vy: number, vz: number, shot = false, receiver: P | null = null) {
    const sp = Math.hypot(vx, vy) || 1;
    const b = this.ball;
    if (p.setPiece) this.endSetPiece(p);
    this.owner = null;
    Object.assign(b, { vx, vy, vz, shot, receiver, z: 0 });
    this.lastKicker = p; this.lastTouch = p; p.cooldown = 0.4; p.protect = 0;
    p.fx = vx / sp; p.fy = vy / sp;
    if (receiver && receiver.team.human && !receiver.gk) this.ctrl = receiver;
  }
  private countPass(p: P) { this.stats.passes[p.team.idx]++; p.st.passes++; this.pending = p; }
  private errMul(p: P) { return p.team.human ? 0.85 : this.ai(p.team).err; }

  /** Ground pass. Passing decides accuracy, weight and pace; pressure hurts players with poor composure. */
  private passTo(p: P, t: P) {
    const d0 = dist(p.x, p.y, t.x, t.y);
    if (d0 > 34) return this.lob(p, t.x + t.vx * 0.9, t.y + t.vy * 0.9, t);
    const q = p.a.pas / 100;
    const pressure = this.nearestOpp(p).d;
    const em = this.errMul(p) * (pressure < 2 ? 1 + (1 - p.a.dri / 100) * 0.8 : 1);
    let sp = clamp(9.5 + FRICTION * d0, 9, 18 + p.a.pas * 0.13);
    const lead = d0 / sp * (0.85 + rng.gauss() * (1 - q) * 0.6);
    const tx = clamp(t.x + t.vx * lead, 1, L - 1), ty = clamp(t.y + t.vy * lead, 1, W - 1);
    const err = rng.gauss() * Math.pow(1 - q, 1.5) * 0.28 * em;
    sp *= 1 + rng.gauss() * (1 - q) * 0.22 * em;
    const ang = Math.atan2(ty - p.y, tx - p.x) + err;
    this.countPass(p);
    this.kick(p, Math.cos(ang) * sp, Math.sin(ang) * sp, 0, false, t);
  }
  /** Lofted ball that lands (or arrives at head height for crosses) near the target. */
  private lob(p: P, tx: number, ty: number, receiver: P | null, opts: { sp?: number; arriveZ?: number; err?: number } = {}) {
    const q = p.a.pas / 100;
    const e = Math.pow(1 - q, 1.2) * 8 * this.errMul(p) * (opts.err ?? 1);
    tx = clamp(tx + rng.gauss() * e, 1, L - 1); ty = clamp(ty + rng.gauss() * e, 1, W - 1);
    const d = Math.max(4, dist(p.x, p.y, tx, ty));
    const sp = opts.sp ?? clamp(d * 0.72, 11, 23);
    const T = d / sp, az = opts.arriveZ ?? 0;
    const vz = (az + G * T * T / 2) / T;
    if (receiver) this.countPass(p);
    this.kick(p, (tx - p.x) / d * sp, (ty - p.y) / d * sp, vz, false, receiver);
  }
  private throwTo(p: P, t: P, long = false) {
    const d = dist(p.x, p.y, t.x, t.y);
    this.lob(p, t.x + t.vx * 0.5, t.y + t.vy * 0.5, t, { sp: clamp(d * 0.75, 8, long ? 17 : 14), arriveZ: 0.4, err: 0.6 });
  }
  private cross(p: P) {
    const tm = p.team, gx = this.goalX(tm);
    const targets = tm.players.filter(t => t !== p && !t.off && !t.gk && dist(t.x, t.y, gx, CY) < 18);
    if (targets.length) { const t = rng.pick(targets); return this.lob(p, t.x + t.vx * 0.6, t.y + t.vy * 0.6, t, { arriveZ: 1.8 }); }
    return this.lob(p, gx - tm.side * 9, CY + (rng.next() - 0.5) * 8, null, { arriveZ: 1.8 });
  }
  private shoot(p: P, aim: number, power: number) {
    const gx = this.goalX(p.team);
    const dG = dist(p.x, p.y, gx, CY);
    const s = p.a.sho / 100;
    const fk = p.setPiece === 'freekick';
    const pressure = this.nearestOpp(p).d;
    const err = (Math.pow(1 - s, 1.2) * 4.2 + dG * 0.055 + (power > 0.9 ? 0.7 : 0) + (pressure < 1.5 ? 0.8 : 0)) * (p.team.human ? 0.9 : this.ai(p.team).err);
    const ty = CY + aim * 3.1 + rng.gauss() * err;
    const dx = gx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, sp = 17 + power * (8 + s * 6);
    const vz = Math.max(0, 0.8 + power * 4.5 + rng.gauss() * 0.8 * (1.3 - s) + (power > 0.95 ? 2.5 : 0) + (fk ? 3 : 0));
    this.stats.shots[p.team.idx]++; p.st.shots++; this.lastShooter = p;
    this.kick(p, dx / d * sp, dy / d * sp, vz, true);
  }
  private bestPass(p: P): { t: P; score: number } | null {
    let best: P | null = null, bs = -1e9;
    const side = p.team.side, opps = this.opp(p.team).players;
    const range = 30 + p.a.pas * 0.2;
    for (const t of p.team.players) {
      if (t === p || t.off || t.gk) continue;
      const d = dist(p.x, p.y, t.x, t.y);
      if (d < 4 || d > range) continue;
      const open = Math.min(8, this.nearestOpp(t).d);
      // lane safety: can a defender get across in the time the ball takes to reach him?
      const ballSp = clamp(9.5 + FRICTION * d, 9, 18 + p.a.pas * 0.13);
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
      let s = (t.x - p.x) * side * 0.5 + open * 1.4 - tight - (d > 30 ? (d - 30) * 0.6 : 0) + rng.next() * 3;
      if (p.team.info.style === 'possession') s += 2;
      if (p.team.info.style === 'counter') s += (t.x - p.x) * side * 0.15;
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
    this.owner = null; this.ball.receiver = null; this.ball.shot = false; this.pending = null; this.spot = null;
    this.charging = false; this.charge = 0;
    for (const p of this.all) p.hold = null;
    if (type === 'corner') this.stats.corners[tm.idx]++;
    const act = tm.players.filter(p => !p.off);
    let taker: P;
    if (type === 'goalkick') taker = act.find(p => p.gk) ?? act[0];
    else if (type === 'kickoff') taker = [...act].reverse().find(p => p.pos === 'ST') ?? act[act.length - 1];
    else if (type === 'penalty') taker = act.filter(p => !p.gk).sort((a, b) => b.a.sho - a.a.sho)[0];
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
      } else if (type === 'penalty' && !p.gk) {
        pos = { x: gx - tm.side * (19 + rng.next() * 7), y: CY + (rng.next() - 0.5) * 34 };
      } else if (type === 'corner' && !p.gk && (mine ? ['ST', 'LW', 'RW', 'AM', 'CB'].includes(p.pos) : p.pos !== 'ST')) {
        pos = { x: gx - tm.side * (mine ? 5 + rng.next() * 9 : 3 + rng.next() * 8), y: CY + (rng.next() - 0.5) * 18 };
      } else pos = this.shape(p, mine ? 'attack' : 'defend', x, y);
      if (type === 'penalty' && p.gk && !mine) pos = { x: this.ownGoalX(p.team) + p.team.side * 0.4, y: CY };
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
  }

  // ---------- main loop ----------
  update(_: number, delta: number) {
    if (Phaser.Input.Keyboard.JustDown(this.keys.ESC) || Phaser.Input.Keyboard.JustDown(this.keys.P)) this.togglePause(!this.paused);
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
      this.deadT -= dt;
      physics(this.ball, dt);
      this.ball.x = clamp(this.ball.x, -2, L + 2); this.ball.y = clamp(this.ball.y, -2, W + 2);
      for (const p of this.all) { if (p.off) continue; p.stun = 0; p.fall = 0; p.slide = 0; p.lunge = 0; this.seek(p, p.rx, p.ry, 1.5); this.move(p, dt); }
      if (this.deadT <= 0) { if (this.afterDead) { const f = this.afterDead; this.afterDead = null; f(); } else this.applyRestart(); }
      return;
    }
    this.t += dt;
    if (this.t >= this.setup.halfSeconds && this.owner?.setPiece !== 'penalty') { this.endHalf(); return; }
    // players tire over the 90 minutes; fitter, stronger players last longer
    const drainScale = dt / (2 * this.setup.halfSeconds);
    for (const p of this.all) {
      if (p.off) continue;
      const rate = (0.22 + (1 - p.a.phy / 100) * 0.25) * (p.gk ? 0.3 : 1) * (Math.hypot(p.vx, p.vy) > 6 ? 1.3 : 0.9);
      p.energy = Math.max(0.35, p.energy - rate * drainScale);
    }
    for (const tm of this.teams) if (!tm.human) this.aiSubs(tm);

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
    const penalty = this.owner?.setPiece === 'penalty';
    for (const p of this.all) {
      if (p.off) continue;
      p.cooldown -= dt; p.tackleCd -= dt; p.protect -= dt; p.decide -= dt;
      if (p.fall > 0) { p.fall -= dt; p.dvx = p.dvy = 0; }
      else if (p.stun > 0) { p.stun -= dt; p.dvx = p.dvy = 0; }
      else if (p.slide > 0) this.slideStep(p, dt);
      else if (p.lunge > 0) this.lungeStep(p, dt);
      else if (penalty && p !== this.owner) { p.dvx = p.dvy = 0; if (p.gk) this.gkAI(p); }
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
      const react = passing && p.team !== passing ? 0.4 - p.a.def * 0.002 : 0;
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
    if (p.slide > 0) { p.vx = p.sdx * 10; p.vy = p.sdy * 10; }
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
    this.owner = null;
    if (this.half === 1) {
      this.phase = 'dead'; this.deadT = 3; this.banner('HALF TIME', 3);
      this.restart = null; this.spot = null;
      for (const p of this.all) { p.rx = p.x; p.ry = p.y; }
      this.afterDead = () => {
        this.half = 2; this.t = 0;
        for (const tm of this.teams) tm.side = (tm.side * -1) as 1 | -1;
        for (const p of this.all) { const h = this.homePos(p); p.x = h.x; p.y = h.y; }
        this.setRestart('kickoff', this.teams[1], L / 2, CY, 'SECOND HALF', 1.6);
      };
    } else {
      this.phase = 'over';
      const [h, a] = this.teams;
      const o = this.el('m-overlay'); o.classList.remove('hidden');
      const sc = (home: boolean) => this.goals.filter(e => e.home === home).map(e => `${this.nameOf(e.scorer)} ${e.min}'`).join(', ');
      o.innerHTML = `<div class="m-panel"><h2>Full time</h2>
        <p class="m-final">${h.info.name} <b>${h.score} – ${a.score}</b> ${a.info.name}</p>
        <p class="m-scorers">${sc(true) || '—'}<br>${sc(false) || '—'}</p>
        ${this.statsTable()}
        <button class="btn primary" data-m="done">Continue</button></div>`;
    }
  }
  private nameOf(id: number | null) { return id == null ? 'Own goal' : this.all.find(p => p.info.id === id)?.info.name ?? '?'; }

  // ---------- human control ----------
  private human(p: P, dt: number) {
    const k = this.keys;
    const ix = (k.RIGHT.isDown || k.D.isDown ? 1 : 0) - (k.LEFT.isDown || k.A.isDown ? 1 : 0);
    const iy = (k.DOWN.isDown || k.S.isDown ? 1 : 0) - (k.UP.isDown || k.W.isDown ? 1 : 0);
    const passDown = Phaser.Input.Keyboard.JustDown(k.Z) || Phaser.Input.Keyboard.JustDown(k.J);
    const shootKeys = [k.X, k.K, k.SPACE];
    const shootJust = shootKeys.map(q => Phaser.Input.Keyboard.JustDown(q)).some(Boolean);
    const shootHeld = shootKeys.some(q => q.isDown);
    const n = Math.hypot(ix, iy);
    const sprint = k.SHIFT.isDown && n > 0 && this.stamina > 0.05;
    this.stamina = clamp(this.stamina + (sprint ? -dt / (3.2 + p.a.phy * 0.03) : dt / 7), 0, 1);
    const sp0 = p.setPiece;
    const locked = sp0 === 'penalty' || sp0 === 'throw';
    if (n > 0 && !locked) { const sp = this.maxSpeed(p) * (sprint ? 1.15 : 1); p.dvx = ix / n * sp; p.dvy = iy / n * sp; }
    else if (n === 0 && !this.owner && this.ball.receiver === p) { const ri = this.reach.get(p); const t = ri ? this.path[ri.i] : this.ball; this.seek(p, t.x, t.y, 1); }
    else { p.dvx = 0; p.dvy = 0; }
    if (locked && n > 0) { p.fx = ix / n; p.fy = iy / n; }
    const dir = n > 0 ? { x: ix / n, y: iy / n } : { x: p.fx, y: p.fy };
    const pickTarget = (maxD: number, boxBonus = false) => {
      let best: P | null = null, bs = -1e9;
      for (const t of p.team.players) {
        if (t === p || t.off) continue;
        const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d > maxD) continue;
        const cos = (dx * dir.x + dy * dir.y) / d;
        const s = cos * 2 - d / 45 - (d < 4 ? 1 : 0) - (cos < 0.4 ? 2 : 0) - (t.gk ? 0.6 : 0) + (boxBonus && dist(t.x, t.y, this.goalX(p.team), CY) < 16 ? 3 : 0);
        if (s > bs) { bs = s; best = t; }
      }
      return best;
    };
    if (this.owner === p) {
      if (passDown) {
        const best = pickTarget(sp0 === 'throw' ? 25 : 70);
        if (best) { if (sp0 === 'throw') this.throwTo(p, best); else this.passTo(p, best); }
        return;
      }
      if (shootJust) { this.charging = true; this.charge = 0; }
      if (this.charging) {
        this.charge += dt;
        if (!shootHeld || this.charge >= 0.8) {
          const power = clamp(this.charge / 0.8, 0.3, 1);
          this.charging = false; this.charge = 0;
          const dG = dist(p.x, p.y, this.goalX(p.team), CY);
          if (sp0 === 'throw') { const t = pickTarget(32); if (t) this.throwTo(p, t, true); }
          else if (sp0 === 'corner' || dG > 40) {
            const t = pickTarget(70, true);
            if (t) this.lob(p, t.x + t.vx, t.y + t.vy, t, { arriveZ: dist(t.x, t.y, this.goalX(p.team), CY) < 18 ? 1.8 : 0 });
            else this.lob(p, p.x + dir.x * 35, p.y + dir.y * 35, null);
          } else this.shoot(p, iy, power);
        }
      }
    } else {
      this.charging = false;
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
    this.pop(v.x, v.y, 'FOUL!', '#fbbf24');
    if (this.inBox(f.team, x, y)) this.setRestart('penalty', tm, this.goalX(tm) - tm.side * 11, CY, 'PENALTY!' + note, 2.6);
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
      if (rec && !mineRec && ri && ri.d < 4 && ri.i < 10) return this.seek(p, target.x, target.y, 1);
      const s = this.shape(p, mineRec ? 'attack' : 'loose', b.x, b.y);
      return this.seek(p, s.x, s.y, 0.85);
    }
    if (o.team === tm) {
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
      const tLine = (p.x - b.x) / (b.vx || 0.001);
      if (tLine > 0 && tLine < 1.6) {
        const yAt = b.y + b.vy * tLine;
        if (Math.abs(yAt - CY) < GOAL_HALF + 2.5) {
          const sp = 5 + p.a.gk * 0.045;
          p.dvx = 0; p.dvy = clamp((yAt - p.y) * 8, -sp, sp); return;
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
      const reach = 1.5 + k.a.gk * 0.008, d = segDist(k.x, k.y, px, py, b.x, b.y);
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
      const pSave = clamp(0.45 + k.a.gk / 100 * 0.6 - (sp - 18) * 0.012 - (d / reach) * 0.15 + (facingHuman ? DIFF[this.setup.difficulty].gk : 0), 0.08, 0.95);
      if (rng.chance(pSave)) {
        const sh = this.lastShooter;
        if (sh && sh.team !== tm) { this.stats.onTarget[sh.team.idx]++; sh.st.onTarget++; }
        k.st.saves++;
        if (sp < 22 && rng.chance(0.6)) { this.gain(k); this.banner('Saved!', 1); return; }
        Object.assign(b, { vx: tm.side * (5 + rng.next() * 5), vy: (rng.chance(0.5) ? 1 : -1) * (4 + rng.next() * 6), vz: 3, shot: false, receiver: null });
        this.lastTouch = k; k.cooldown = 0.5; this.banner('Parried!', 1);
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
      const reach = b.receiver === p ? 1.25 : opp ? 0.75 + p.a.def * 0.004 : 0.95;
      if (segDist(p.x, p.y, px, py, b.x, b.y) > reach) continue;
      const dx = b.x - px, dy = b.y - py, l2 = dx * dx + dy * dy;
      cands.push({ p, t: l2 ? ((p.x - px) * dx + (p.y - py) * dy) / l2 : 0 });
    }
    cands.sort((a, c) => a.t - c.t);
    for (const { p } of cands) {
      const friendly = !kickerTeam || p.team === kickerTeam;
      if (friendly) { if (b.shot) continue; this.receive(p, sp); return; }
      let pc = clamp(1.25 - sp / 26 + (p.a.def - 60) * 0.008, 0.1, 0.97);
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

  /** First touch: a hard pass to a poor dribbler can bounce away. */
  private receive(p: P, sp: number) {
    const pBad = sp > 11 ? clamp((sp - 11) / 22 * (1.1 - p.a.dri / 100) * 1.1, 0, 0.35) : 0;
    if (rng.chance(pBad)) {
      const b = this.ball;
      b.vx = b.vx * 0.35 + rng.gauss() * 1.5; b.vy = b.vy * 0.35 + rng.gauss() * 1.5; b.receiver = null;
      p.cooldown = 0.25; this.lastTouch = p;
      if (p.team.human) this.pop(p.x, p.y, 'HEAVY TOUCH', '#fca5a5');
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
    if (b.x < 0 || b.x > L) {
      const right = b.x > L;
      const att = this.teams.find(tm => this.goalX(tm) === (right ? L : 0))!;
      const def = this.opp(att);
      if (Math.abs(b.y - CY) < GOAL_HALF && b.z < BAR) return this.goal(att);
      if (last && last.team === def) this.setRestart('corner', att, right ? L - 0.6 : 0.6, b.y < CY ? 0.6 : W - 0.6, 'CORNER');
      else this.setRestart('goalkick', def, right ? L - 5.5 : 5.5, CY + (b.y < CY ? -5 : 5), 'GOAL KICK');
    } else if (b.y < 0 || b.y > W) {
      const tm = last ? this.opp(last.team) : this.teams[0];
      this.setRestart('throw', tm, clamp(b.x, 1, L - 1), b.y < 0 ? 0.5 : W - 0.5, 'THROW-IN', 1.3);
    }
  }

  private goal(att: T) {
    att.score++;
    const k = this.lastKicker;
    const scorer = k && k.team === att ? k : null;
    const assist = scorer && this.assistCand && this.assistCand.team === att && this.assistCand !== scorer ? this.assistCand : null;
    if (scorer) { this.stats.onTarget[att.idx]++; scorer.st.onTarget++; }
    const min = this.minute();
    this.goals.push({ min, home: att.idx === 0, scorer: scorer?.info.id ?? null, assist: assist?.info.id ?? null });
    this.setRestart('kickoff', this.opp(att), L / 2, CY, `GOAL! ${scorer ? scorer.info.name : 'Own goal'} ${min}'`, 3);
    this.ball.vx *= 0.25; this.ball.vy *= 0.25;
  }

  // ---------- rendering ----------
  private draw() {
    const g = this.g, b = this.ball;
    g.clear();
    const fx = this.owner ? this.owner.x + this.owner.fx * 3 : b.x, fy = this.owner ? this.owner.y : b.y;
    this.cam.x += (fx - this.cam.x) * 0.1; this.cam.y += (fy - this.cam.y) * 0.1;
    this.cameras.main.centerOn(M + this.cam.x * PX, M + this.cam.y * PX);
    // set-piece exclusion zone
    const ex = this.ex;
    if (ex && ex.r > 2) {
      const cx = M + ex.x * PX, cy = M + ex.y * PX, R = ex.r * PX;
      g.lineStyle(1.5, 0xffffff, 0.6);
      for (let i = 0; i < 48; i += 2) { g.beginPath(); g.arc(cx, cy, R, i / 48 * Math.PI * 2, (i + 1) / 48 * Math.PI * 2); g.strokePath(); }
    }
    for (const d of this.dust) g.fillStyle(0xe2e8f0, Math.max(0, d.life * 1.6)).fillCircle(M + d.x * PX, M + d.y * PX, 3 + (0.4 - d.life) * 16);
    const ents: { y: number; p?: P }[] = this.all.filter(p => !p.off).map(p => ({ y: p.y, p }));
    ents.push({ y: b.y + 0.01 });
    ents.sort((a, c) => a.y - c.y);
    for (const e of ents) {
      if (e.p) this.drawPlayer(e.p);
      else {
        const sx = M + b.x * PX, sy = M + b.y * PX;
        g.fillStyle(0x000000, 0.3).fillEllipse(sx, sy + 1, 6, 3);
        g.fillStyle(0x111827).fillCircle(sx, sy - 2 - b.z * PX, 3.2);
        g.fillStyle(0xffffff).fillCircle(sx, sy - 2 - b.z * PX, 2.4);
      }
    }
    // radar
    const u = this.ui; u.clear();
    const rw = 105, rh = 68, rx = (VIEW_W - rw) / 2, ry = VIEW_H - rh - 6;
    u.fillStyle(0x03170c, 0.8).fillRect(rx - 2, ry - 2, rw + 4, rh + 4);
    u.lineStyle(1, 0xffffff, 0.4).strokeRect(rx, ry, rw, rh).lineBetween(rx + rw / 2, ry, rx + rw / 2, ry + rh);
    for (const p of this.all) {
      if (p.off) continue;
      u.fillStyle(p === this.ctrl ? 0xfde047 : p.gk ? p.team.gkKit : p.team.kit).fillRect(rx + p.x - 1, ry + p.y - 1, p === this.ctrl ? 3 : 2, p === this.ctrl ? 3 : 2);
    }
    u.fillStyle(0xffffff).fillRect(rx + clamp(b.x, 0, L) - 1, ry + clamp(b.y, 0, W) - 1, 2, 2);
  }

  private drawPlayer(p: P) {
    const g = this.g;
    let sx = Math.round(M + p.x * PX);
    const sy = Math.round(M + p.y * PX);
    const shirt = p.gk ? p.team.gkKit : p.team.kit, shorts = p.gk ? 0x1f2937 : p.team.kit2;
    const skin = SKIN[p.info.skin % SKIN.length], hair = HAIR[p.info.hair % HAIR.length];
    const moving = Math.hypot(p.vx, p.vy) > 0.6;
    g.fillStyle(0x000000, 0.28).fillEllipse(sx, sy, 12, 5);
    const isCtrl = p === this.ctrl && p.team.human;
    if (isCtrl) g.lineStyle(1.5, 0xfde047, 1).strokeEllipse(sx, sy, 16, 7);
    if (p.slide > 0 || p.fall > 0) {
      const dir = (p.slide > 0 ? p.sdx : p.fx) >= 0 ? 1 : -1;
      g.fillStyle(shirt).fillRect(sx - 5, sy - 6, 10, 5);
      g.fillStyle(shorts).fillRect(sx + dir * 5 - (dir > 0 ? 0 : 4), sy - 5, 4, 4);
      g.fillStyle(skin).fillCircle(sx - dir * 7, sy - 4, 3.5);
      if (p.fall > 0) g.fillStyle(0xfde047).fillRect(sx - dir * 7 - 1, sy - 11, 2, 2).fillRect(sx - dir * 7 + 3, sy - 10, 2, 2);
      return;
    }
    if (p.stun > 0) sx += Math.round(Math.sin(p.stun * 40));
    const lean = p.lunge > 0 ? Math.round(p.ldx * 3) : 0;
    const step = moving ? (Math.sin(p.anim) > 0 ? 1 : -1) : 0;
    const bob = moving && Math.sin(p.anim * 2) > 0 ? 1 : 0;
    g.fillStyle(0x111827).fillRect(sx - 3, sy - 3 - (step > 0 ? 1 : 0), 2, 3).fillRect(sx + 1, sy - 3 - (step < 0 ? 1 : 0), 2, 3);
    if (p.lunge > 0) { // outstretched leg
      g.fillStyle(0x111827).fillRect(sx + Math.round(p.ldx * 6) - 1, sy - 2 + Math.round(p.ldy * 3), 3, 2);
      g.fillStyle(shorts).fillRect(sx + Math.round(p.ldx * 3) - 1, sy - 4 + Math.round(p.ldy * 2), 3, 2);
    }
    g.fillStyle(shorts).fillRect(sx - 4 + lean, sy - 6 - bob, 8, 3);
    g.fillStyle(shirt).fillRect(sx - 4 + lean, sy - 12 - bob, 8, 6);
    g.fillStyle(skin).fillRect(sx - 6 + lean, sy - 11 - bob + (step > 0 ? 1 : 0), 2, 4).fillRect(sx + 4 + lean, sy - 11 - bob + (step < 0 ? 1 : 0), 2, 4);
    g.fillStyle(skin).fillCircle(sx + lean * 1.3, sy - 16 - bob, 4.5);
    g.fillStyle(hair).fillRect(sx - 4 + Math.round(lean * 1.3), sy - 21 - bob, 8, p.fy < -0.5 ? 6 : 3);
    if (p.fy >= -0.5) {
      const ex = p.fx > 0.35 ? 1 : p.fx < -0.35 ? -1 : 0;
      g.fillStyle(0x111827).fillRect(sx - 2 + ex + lean, sy - 17 - bob, 1, 2).fillRect(sx + 1 + ex + lean, sy - 17 - bob, 1, 2);
    }
    if (isCtrl) {
      g.fillStyle(0xfde047).fillTriangle(sx - 3, sy - 27 - bob, sx + 3, sy - 27 - bob, sx, sy - 23 - bob);
      if (this.charging) { g.fillStyle(0x111827).fillRect(sx - 9, sy - 32, 18, 3); g.fillStyle(this.charge > 0.72 ? 0xef4444 : 0x22c55e).fillRect(sx - 8, sy - 31, 16 * clamp(this.charge / 0.8, 0, 1), 1); }
    }
    if (p.yellow > 0) g.fillStyle(0xfde047).fillRect(sx + 6, sy - 22, 2, 3);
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
    audio: { noAudio: true },
  });
  (window as unknown as Record<string, unknown>).__ppScene = scene;
  return game;
}
