/**
 * Save files of the unmodified kernel, kept in the browser.
 *
 * The emulator's C: drive lives in worker memory and is gone when the page is closed, so every
 * file the original program writes (KOUKAI2.DAT: the ten save slots, USERNAME.DAT: the last name
 * typed) is copied into IndexedDB after the program has written it, and put back in front of the
 * pristine files at the next boot. Nothing is interpreted: the bytes are the program's own.
 *
 *   loadSavedFiles()           boot entries for the files stored earlier (later entries override)
 *   storeFile(name, contents)  keep GAME/<name>
 *   syncSaves(ci, names)       copy each file out of the emulator when its bytes changed
 */
export interface SavedFile {
  path: string;          // as the emulator sees it: "GAME/KOUKAI2.DAT"
  contents: Uint8Array;
  time: number;
}

export const SAVED_FILES = ['KOUKAI2.DAT', 'USERNAME.DAT'];

const DB_NAME = 'xiaowenz-sea2-kernel';
const STORE = 'files';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'path' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'));
  });
}

function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB request failed'));
    tx.oncomplete = () => db.close();
    tx.onabort = () => reject(tx.error ?? new Error('indexedDB transaction aborted'));
  }));
}

/** The files stored earlier, as boot entries for the emulator. */
export async function loadSavedFiles(): Promise<SavedFile[]> {
  const all = await withStore<SavedFile[]>('readonly', (s) => s.getAll() as IDBRequest<SavedFile[]>);
  return (all ?? []).filter((f) => f && f.contents).map((f) =>
    ({ path: f.path, contents: new Uint8Array(f.contents), time: f.time }));
}

export function storeFile(path: string, contents: Uint8Array): Promise<void> {
  return withStore('readwrite', (s) => s.put({ path, contents, time: Date.now() } as SavedFile)).then(() => undefined);
}

const lastStored = new Map<string, string>();

function signature(contents: Uint8Array): string {
  // FNV-1a over every byte: a save differs from the previous one in a few bytes only
  let h = 0x811c9dc5;
  for (let i = 0; i < contents.length; i++) { h ^= contents[i]; h = Math.imul(h, 0x01000193) >>> 0; }
  return `${contents.length}:${h}`;
}

async function readFile(ci: any, path: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await ci.fsReadFile(path));
  } catch {
    return null;                                    // the program has not written it yet
  }
}

/** Note the files as they are before the program runs, so that a file the program never wrote is not stored. */
export async function rememberFiles(ci: any, names: string[] = SAVED_FILES): Promise<void> {
  for (const name of names) {
    const path = `GAME/${name}`;
    const contents = await readFile(ci, path);
    if (contents) lastStored.set(path, signature(contents));
  }
}

/** Copy each file out of the running emulator into IndexedDB when it differs from the last copy kept. */
export async function syncSaves(ci: any, names: string[] = SAVED_FILES): Promise<string[]> {
  const done: string[] = [];
  for (const name of names) {
    const path = `GAME/${name}`;
    const contents = await readFile(ci, path);
    if (!contents) continue;
    const sig = signature(contents);
    if (lastStored.get(path) === sig) continue;
    await storeFile(path, contents);
    lastStored.set(path, sig);
    done.push(name);
  }
  return done;
}
