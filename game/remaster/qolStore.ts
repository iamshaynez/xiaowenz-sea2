/**
 * IndexedDB persistence for remaster QoL data (price ledger, dialogue backlog /见闻录, save-file backups).
 *
 * Uses its OWN database ('xiaowenz-sea2-qol', version 1) — never opens or bumps version of the kernel
 * save-mirror DB 'xiaowenz-sea2-kernel' in game/kernel/saves.ts, so zero version/upgrade races can occur.
 * All records stored here are UI-side notes or verbatim copies of files the kernel itself wrote;
 * NOTHING here writes guest RAM or modifies KOUKAI2.DAT bytes.
 */
const DB_NAME = 'xiaowenz-sea2-qol';
const DB_VER = 1;
export const KV_STORE = 'kv';
export const BACKUP_STORE = 'backups';

let dbPromise: Promise<IDBDatabase> | null = null;

function openQolDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(KV_STORE)) {
          db.createObjectStore(KV_STORE, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(BACKUP_STORE)) {
          db.createObjectStore(BACKUP_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { try { db.close(); } catch { /* ignore */ } dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => { dbPromise = null; reject(req.error ?? new Error('indexedDB open failed')); };
      req.onblocked = () => { dbPromise = null; reject(new Error('indexedDB open blocked')); };
    } catch (e) {
      dbPromise = null;
      reject(e);
    }
  });
  return dbPromise;
}

export async function kvGet<T>(key: string): Promise<T | null> {
  try {
    const db = await openQolDb();
    return await new Promise<T | null>((resolve) => {
      try {
        const tx = db.transaction(KV_STORE, 'readonly');
        const req = tx.objectStore(KV_STORE).get(key);
        req.onsuccess = () => resolve((req.result ? req.result.value : null) as T | null);
        req.onerror = () => resolve(null);
        tx.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  } catch { return null; }
}

export async function kvPut(key: string, value: unknown): Promise<boolean> {
  try {
    const db = await openQolDb();
    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(KV_STORE, 'readwrite');
        tx.objectStore(KV_STORE).put({ key, value });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch { resolve(false); }
    });
  } catch { return false; }
}

export interface SaveFileBackupRecord {
  id: string;                 // unique id e.g. ts + counter
  createdAt: number;          // wall clock ms
  reason: string;             // 'overwrite-before' | 'manual' | 'milestone-port' etc.
  label: string;              // human summary e.g. slot previews
  byteLength: number;
  contents: Uint8Array;       // verbatim KOUKAI2.DAT bytes as produced by kernel
}

export async function backupPut(rec: SaveFileBackupRecord): Promise<boolean> {
  try {
    const db = await openQolDb();
    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(BACKUP_STORE, 'readwrite');
        tx.objectStore(BACKUP_STORE).put(rec);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
        tx.onabort = () => resolve(false);
      } catch { resolve(false); }
    });
  } catch { return false; }
}

export async function backupListMeta(): Promise<Array<Omit<SaveFileBackupRecord, 'contents'>>> {
  try {
    const db = await openQolDb();
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(BACKUP_STORE, 'readonly');
        const req = tx.objectStore(BACKUP_STORE).getAll();
        req.onsuccess = () => {
          const arr = (req.result || []) as SaveFileBackupRecord[];
          arr.sort((a, b) => b.createdAt - a.createdAt);
          resolve(arr.map(({ id, createdAt, reason, label, byteLength }) => ({ id, createdAt, reason, label, byteLength })));
        };
        req.onerror = () => resolve([]);
      } catch { resolve([]); }
    });
  } catch { return []; }
}

export async function backupGet(id: string): Promise<SaveFileBackupRecord | null> {
  try {
    const db = await openQolDb();
    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(BACKUP_STORE, 'readonly');
        const req = tx.objectStore(BACKUP_STORE).get(id);
        req.onsuccess = () => resolve((req.result as SaveFileBackupRecord) ?? null);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  } catch { return null; }
}

export async function backupDelete(id: string): Promise<boolean> {
  try {
    const db = await openQolDb();
    return await new Promise<boolean>((resolve) => {
      try {
        const tx = db.transaction(BACKUP_STORE, 'readwrite');
        tx.objectStore(BACKUP_STORE).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch { resolve(false); }
    });
  } catch { return false; }
}

export async function backupPrune(keep: number): Promise<void> {
  try {
    const db = await openQolDb();
    const all = await new Promise<SaveFileBackupRecord[]>((resolve) => {
      const tx = db.transaction(BACKUP_STORE, 'readonly');
      const req = tx.objectStore(BACKUP_STORE).getAll();
      req.onsuccess = () => resolve((req.result || []) as SaveFileBackupRecord[]);
      req.onerror = () => resolve([]);
    });
    all.sort((a, b) => b.createdAt - a.createdAt);
    const excess = all.slice(Math.max(0, keep));
    if (!excess.length) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BACKUP_STORE, 'readwrite');
      const store = tx.objectStore(BACKUP_STORE);
      for (const r of excess) store.delete(r.id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch { /* ignore */ }
}
