import { fmtDate } from './core';
import type { World } from './types';

const DB = 'pocket-pitch'; const STORE = 'saves'; const META = 'pocket-pitch-slots';
export interface SlotMeta { club: string; date: string; season: number }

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

export function slotMeta(): (SlotMeta | null)[] {
  try { const m = JSON.parse(localStorage.getItem(META) ?? '[]'); return [0, 1, 2].map(i => m[i] ?? null); }
  catch { return [null, null, null]; }
}
function setMeta(slot: number, meta: SlotMeta | null) {
  const m = slotMeta(); m[slot] = meta;
  try { localStorage.setItem(META, JSON.stringify(m)); } catch { /* ignore */ }
}

export async function saveWorld(slot: number, w: World): Promise<void> {
  await tx('readwrite', s => s.put(JSON.stringify(w), slot));
  setMeta(slot, { club: w.clubs[w.userClubId]?.name ?? '?', date: fmtDate(w.season, w.day), season: w.season });
}
export async function loadWorld(slot: number): Promise<World | null> {
  const raw = await tx<string | undefined>('readonly', s => s.get(slot));
  return raw ? (JSON.parse(raw) as World) : null;
}
export async function deleteSave(slot: number): Promise<void> {
  await tx('readwrite', s => s.delete(slot));
  setMeta(slot, null);
}
