/**
 * File-layer save backups ("时光保险箱") — 100% file-level, zero guest RAM writes, zero game rules.
 *
 * What it does:
 *  - Copies the kernel-written `GAME/KOUKAI2.DAT` bytes verbatim out of emulator C: into our own IndexedDB DB
 *    ('xiaowenz-sea2-qol', store 'backups'). Never interprets or synthesizes save blocks.
 *  - Automatic "覆盖前备份": `save_game` hook fires at function ENTRY, before kernel writes any bytes (slot picker
 *    and confirm dialog still ahead). Polling hookHits('save_game') on a 600ms interval captures the OLD file
 *    before it is overwritten.
 *  - Restore writes the verbatim backup bytes back to `GAME/KOUKAI2.DAT` via js-dos `ci.fsWriteFile`, verifies byte
 *    equality by reading it back, optionally syncs to kernel's own save mirror (saves.ts storeFile when persistence
 *    enabled), and lets the player load any slot via the KERNEL's own `load_game` (SaveRunner.quickLoadFromSlot).
 *
 * Browser `?nosave=1` (used by test suites so tests never touch player profiles) disables automatic persistence;
 * URL `?backuptest=1` explicitly opts in for dedicated backup tests running in fresh isolated browser contexts.
 */
import { backupPut, backupListMeta, backupGet, backupDelete, backupPrune, type SaveFileBackupRecord } from './qolStore';
import { storeFile } from '../kernel/saves';

export interface SlotFilePreview {
  index: number;
  empty: boolean;
  dateText: string;
  portIndex: number;
  heroIndex: number;
  money: number;
}

/** Parse slot previews from a raw KOUKAI2.DAT byte array (same header/block offsets as model.refreshSaveSlots). */
export function parseSaveFileSlotPreviews(raw: Uint8Array): SlotFilePreview[] {
  const out: SlotFilePreview[] = [];
  const u16 = (o: number) => (raw[o] | (raw[o + 1] << 8));
  void u16;
  for (let s = 0; s < 10; s++) {
    const hOff = 1 + s * 15;
    if (hOff + 15 > raw.length || raw[hOff] === 0) {
      out.push({ index: s, empty: true, dateText: '', portIndex: 0xff, heroIndex: 0, money: 0 });
      continue;
    }
    const portHdr = raw[hOff + 12];
    const base = 0x97 + s * 0x8074;
    let heroIndex = 0, money = 0, portIndex = portHdr, dateText = '';
    if (base + 0x1600 <= raw.length) {
      heroIndex = raw[base + (0x12b5 - 0xca4)] ?? 0;
      const mo = base + (0x12ae - 0xca4);
      money = (raw[mo] | (raw[mo + 1] << 8) | (raw[mo + 2] << 16) | (raw[mo + 3] << 24)) >>> 0;
      portIndex = raw[base + (0xcae - 0xca4)] ?? portHdr;
      const yr = 1501 + (raw[base + (0xcaa - 0xca4)] ?? 0);
      const moM = 1 + (raw[base + (0xcab - 0xca4)] ?? 0);
      const dy = 1 + (raw[base + (0xcac - 0xca4)] ?? 0);
      dateText = `${yr}/${moM}/${dy}`;
    }
    out.push({ index: s, empty: false, dateText, portIndex, heroIndex, money });
  }
  return out;
}

export interface BackupListItem {
  id: string;
  createdAt: number;
  reason: string;
  label: string;
  byteLength: number;
  previews: SlotFilePreview[];
}

function summarizeLabel(raw: Uint8Array): string {
  const pv = parseSaveFileSlotPreviews(raw);
  const nonEmpty = pv.filter((p) => !p.empty);
  if (!nonEmpty.length) return '存檔文件（全部槽位為空）';
  const first = nonEmpty[0];
  return `${nonEmpty.length} 個存檔槽 · 首槽 #${first.index + 1}：${first.dateText} · 港${first.portIndex === 0xff ? '海上' : first.portIndex} · 金幣 ${first.money}`;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class SaveBackups {
  private obs: { armed?: boolean; hookHits?: (n: string) => number } | null = null;
  private lastSaveHits = -1;
  private lastAutoAt = 0;
  private busy = false;
  private autoOverwrite = true;
  private persistAllowed = true;
  private items: BackupListItem[] = [];
  private listeners = new Set<() => void>();
  note = '';

  constructor() {
    try {
      const v = localStorage.getItem('remaster_backup_overwrite');
      if (v !== null) this.autoOverwrite = v === '1';
    } catch { /* ignore */ }
  }

  setContext(opts: { getObs: () => { armed?: boolean; hookHits?: (n: string) => number } | null; getCi: () => { fsReadFile: (p: string) => Promise<Uint8Array>; fsWriteFile: (p: string, b: Uint8Array) => Promise<void> } | null; noSave: boolean; allowBackupTest: boolean }): void {
    this.getObsFn = opts.getObs;
    this.getCiFn = opts.getCi;
    this.persistAllowed = !opts.noSave || opts.allowBackupTest;
  }

  private getObsFn: (() => { armed?: boolean; hookHits?: (n: string) => number } | null) | null = null;
  private getCiFn: (() => { fsReadFile: (p: string) => Promise<Uint8Array>; fsWriteFile: (p: string, b: Uint8Array) => Promise<void> } | null) | null = null;
  voidContextFields(): void { void this.obs; }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private emit(): void {
    for (const fn of this.listeners) { try { fn(); } catch { /* ignore */ } }
  }

  isAutoOverwriteEnabled(): boolean { return this.autoOverwrite; }

  setAutoOverwrite(on: boolean): void {
    this.autoOverwrite = !!on;
    try { localStorage.setItem('remaster_backup_overwrite', this.autoOverwrite ? '1' : '0'); } catch { /* ignore */ }
    this.emit();
  }

  isPersistAllowed(): boolean { return this.persistAllowed; }

  listItems(): BackupListItem[] { return this.items.slice(); }

  isBusy(): boolean { return this.busy; }

  /** Poll hookHits('save_game'); on increment snapshot the OLD KOUKAI2.DAT before kernel overwrites it. */
  tick(): void {
    if (!this.persistAllowed || !this.autoOverwrite || this.busy || this.busyAuto) return;
    const obs = this.getObsFn ? this.getObsFn() : null;
    const hh = obs && obs.armed && typeof obs.hookHits === 'function' ? obs.hookHits : null;
    if (!hh || !obs) return;
    let hits = 0;
    try { hits = hh.call(obs, 'save_game'); } catch { return; }
    if (this.lastSaveHits < 0) { this.lastSaveHits = hits; return; }
    if (hits === this.lastSaveHits) return;
    this.lastSaveHits = hits;
    const now = Date.now();
    if (now - this.lastAutoAt < 12000) return;
    this.lastAutoAt = now;
    void this.capture('overwrite-before');
  }

  private busyAuto = false;

  async refreshList(): Promise<void> {
    const metas = await backupListMeta();
    const items: BackupListItem[] = [];
    for (const m of metas.slice(0, 30)) {
      // Read full record to parse previews (329KB each, max 30 -> bounded read on refresh only)
      const rec = await backupGet(m.id);
      const previews = rec && rec.contents ? parseSaveFileSlotPreviews(rec.contents) : [];
      items.push({ ...m, previews });
    }
    this.items = items;
    this.emit();
  }

  async capture(reason = 'manual'): Promise<SaveFileBackupRecord | null> {
    const ci = this.getCiFn ? this.getCiFn() : null;
    if (!ci || this.busy) return null;
    this.busy = true;
    try {
      const raw = await ci.fsReadFile('GAME/KOUKAI2.DAT');
      const bytes = raw instanceof Uint8Array ? new Uint8Array(raw) : new Uint8Array(raw);
      if (bytes.length !== 328991) {
        this.note = `存檔文件大小異常（${bytes.length}），為安全未備份`;
        this.emit();
        return null;
      }
      const now = Date.now();
      const rec: SaveFileBackupRecord = {
        id: `${now}_${Math.floor(Math.random() * 100000)}`,
        createdAt: now,
        reason,
        label: summarizeLabel(bytes),
        byteLength: bytes.length,
        contents: bytes,
      };
      await backupPut(rec);
      await backupPrune(25);
      this.note = `已建立備份（${reason === 'manual' ? '手動' : '覆蓋前自動'}）`;
      await this.refreshList();
      return rec;
    } catch (e) {
      this.note = `備份失敗：${e instanceof Error ? e.message : String(e)}`;
      this.emit();
      return null;
    } finally {
      this.busy = false;
      this.emit();
    }
  }

  /** Write verbatim backup bytes back to emulator GAME/KOUKAI2.DAT and verify byte-for-byte equality. */
  async restoreFileToEmulator(id: string): Promise<boolean> {
    const ci = this.getCiFn ? this.getCiFn() : null;
    if (!ci || this.busy) return false;
    this.busy = true;
    this.busyAuto = true;
    try {
      const rec = await backupGet(id);
      if (!rec || !rec.contents || rec.contents.length !== 328991) {
        this.note = '備份記錄不存在或大小不符';
        return false;
      }
      await ci.fsWriteFile('GAME/KOUKAI2.DAT', new Uint8Array(rec.contents));
      // Read back and verify exact byte match before declaring restored
      const check = await ci.fsReadFile('GAME/KOUKAI2.DAT');
      const got = check instanceof Uint8Array ? check : new Uint8Array(check);
      if (!bytesEqual(got, rec.contents)) {
        this.note = '寫回 C 盤後校驗不一致（未執行讀檔）';
        return false;
      }
      // Also update kernel's own IndexedDB mirror so next browser refresh sees same file (unless ?nosave=1)
      if (!this.getCiFn || true) {
        try {
          const params = new URLSearchParams(location.search);
          if (params.get('nosave') !== '1') await storeFile('GAME/KOUKAI2.DAT', new Uint8Array(rec.contents));
        } catch { /* ignore */ }
      }
      this.note = '備份已寫回 C:KOUKAI2.DAT 並通過逐字節校驗；請由原版讀檔功能讀取槽位';
      return true;
    } catch (e) {
      this.note = `恢復失敗：${e instanceof Error ? e.message : String(e)}`;
      return false;
    } finally {
      this.busy = false;
      this.busyAuto = false;
      this.emit();
    }
  }

  async remove(id: string): Promise<boolean> {
    const ok = await backupDelete(id);
    await this.refreshList();
    return ok;
  }
}
