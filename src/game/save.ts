import { fmtDate, seasonLabel } from './core';
import type { Player, World } from './types';

/**
 * Saves go to two places:
 *  - "disk": JSON files in the project's saves/ folder, through the dev server's /api/saves endpoint (survives browser resets)
 *  - "browser": IndexedDB, always written as a backup and used on its own when there is no dev server (static hosting)
 */
const DB = 'pocket-pitch'; const STORE = 'saves'; const META = 'pocket-pitch-slots';
export interface SlotMeta { club: string; date: string; season: number; savedAt?: number }
export type Backend = 'disk' | 'browser';

let backend: Backend | null = null;
export async function detectBackend(): Promise<Backend> {
  if (backend) return backend;
  try {
    const r = await fetch('/api/saves', { cache: 'no-store' });
    backend = r.ok && (r.headers.get('content-type') ?? '').includes('json') ? 'disk' : 'browser';
  } catch { backend = 'browser'; }
  return backend;
}

// ---------- IndexedDB ----------
function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const rq = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(rq.result); };
    t.onerror = () => { db.close(); rej(t.error); };
  });
}
function localMeta(): (SlotMeta | null)[] {
  try { const m = JSON.parse(localStorage.getItem(META) ?? '[]'); return [0, 1, 2].map(i => m[i] ?? null); }
  catch { return [null, null, null]; }
}
function setLocalMeta(slot: number, meta: SlotMeta | null) {
  const m = localMeta(); m[slot] = meta;
  try { localStorage.setItem(META, JSON.stringify(m)); } catch { /* storage unavailable */ }
}

// ---------- public API ----------
const metaFor = (w: World): SlotMeta => ({ club: w.clubs[w.userClubId]?.name ?? '?', date: fmtDate(w.season, w.day), season: w.season, savedAt: Date.now() });

export async function listSlots(): Promise<(SlotMeta | null)[]> {
  const local = localMeta();
  if ((await detectBackend()) === 'disk') {
    try {
      const disk = (await (await fetch('/api/saves', { cache: 'no-store' })).json()) as (SlotMeta | null)[];
      return [0, 1, 2].map(i => disk[i] ?? local[i] ?? null);
    } catch { /* fall through to the browser copy */ }
  }
  return local;
}

/**
 * Saves are big (thousands of players with years of history), so long decimals are trimmed to two places and each
 * player's season history is stored as compact arrays. `hydrate` turns them back into objects after loading.
 */
const H_KEYS = ['season', 'clubId', 'apps', 'goals', 'assists', 'cs', 'ratingSum', 'ovr0', 'ovr', 'yellows', 'reds', 'starts', 'capps', 'cgoals', 'cassists'] as const;
const round2 = (v: number) => Math.round(v * 100) / 100;
function trim(this: unknown, k: string, v: unknown): unknown {
  if (typeof v === 'number' && !Number.isInteger(v)) return round2(v);
  if (k === 'history' && Array.isArray(v) && v.length && typeof v[0] === 'object' && v[0] && 'apps' in v[0]) {
    return v.map((line: Record<string, number | null | undefined>) => {
      const a = H_KEYS.map(key => { const x = line[key]; return typeof x === 'number' ? (Number.isInteger(x) ? x : round2(x)) : x ?? 0; });
      while (a.length > 2 && a[a.length - 1] === 0) a.pop();
      return a;
    });
  }
  return v;
}
export const serialize = (w: World) => JSON.stringify(w, trim);
export function hydrate(w: World): World {
  for (const p of Object.values(w.players ?? {})) {
    if (!Array.isArray(p.history) || !p.history.length || !Array.isArray(p.history[0])) continue;
    p.history = (p.history as unknown as (number | null)[][]).map(a => {
      const line: Record<string, number | null> = { apps: 0, goals: 0, assists: 0, cs: 0, ratingSum: 0 };
      H_KEYS.forEach((key, i) => { if (i < a.length) line[key] = a[i]; });
      return line as unknown as Player['history'][number];
    });
  }
  return w;
}

export async function saveWorld(slot: number, w: World): Promise<void> {
  const meta = metaFor(w), json = serialize(w);
  let ok = false;
  if ((await detectBackend()) === 'disk') {
    const r = await fetch(`/api/saves/${slot}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: `{"meta":${JSON.stringify(meta)},"world":${json}}` });
    ok = r.ok;
  }
  try { await tx('readwrite', s => s.put(json, slot)); setLocalMeta(slot, meta); ok = true; } catch { /* browser storage unavailable */ }
  if (!ok) throw new Error('save failed');
}

export async function loadWorld(slot: number): Promise<World | null> {
  if ((await detectBackend()) === 'disk') {
    try { const r = await fetch(`/api/saves/${slot}`, { cache: 'no-store' }); if (r.ok) return hydrate((await r.json()) as World); } catch { /* try the browser copy */ }
  }
  const raw = await tx<string | undefined>('readonly', s => s.get(slot)).catch(() => undefined);
  return raw ? hydrate(JSON.parse(raw) as World) : null;
}

export async function deleteSave(slot: number): Promise<void> {
  if ((await detectBackend()) === 'disk') await fetch(`/api/saves/${slot}`, { method: 'DELETE' }).catch(() => undefined);
  await tx('readwrite', s => s.delete(slot)).catch(() => undefined);
  setLocalMeta(slot, null);
}

/** Downloads the career as a .json file the player can keep or move to another computer. */
export function exportWorld(w: World) {
  const club = (w.clubs[w.userClubId]?.name ?? 'career').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const blob = new Blob([serialize(w)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pocket-pitch-${club}-${seasonLabel(w.season).replace('/', '-')}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function readSaveFile(file: File): Promise<World> {
  const w = JSON.parse(await file.text()) as World;
  if (!w || !Array.isArray(w.clubs) || typeof w.players !== 'object' || typeof w.userClubId !== 'number') throw new Error('Not a Pocket Pitch save file.');
  return hydrate(w);
}
