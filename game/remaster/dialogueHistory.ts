/**
 * DialogueHistory: session Backlog (最近 300 页，自动回放内核已显示的对话/报告原文) + persistent 见闻录
 * (per-hero story pages auto-archived from real observed text + user-starred lines in IndexedDB).
 *
 * Hard boundary: ONLY stores and replays text the kernel itself already printed on screen. Never predicts
 * branches, never infers quest states, never writes guest RAM. Uses qolStore IndexedDB (`kv` store), Node-safe import.
 */
import { kvGet, kvPut } from './qolStore';
import type { ModelSnapshot } from './model';

export interface BacklogEntry {
  id: number;
  text: string;
  dateText: string;
  place: string;
  story: boolean;
  at: number;
}

export interface JournalEntry {
  id: string;
  text: string;
  dateText: string;
  place: string;
  starred: boolean;
  at: number;
}

interface JournalPersist {
  version: number;
  heroIndex: number;
  items: JournalEntry[];
}

export class DialogueHistory {
  private backlog: BacklogEntry[] = [];
  private nextId = 1;
  private journal: JournalEntry[] = [];
  private heroIndex = -1;
  private loadedHero = -1;
  private dirtyJournal = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  // Page stability tracking state
  private lastRaw = '';
  private stableSince = 0;
  private lastBacklogText = '';
  private lastEligible = false;
  private lastAutoJournaled = '';

  setScope(heroIndex: number): void {
    if (heroIndex === this.heroIndex) return;
    this.flushJournalNow();
    this.heroIndex = heroIndex;
    this.journal = [];
    if (heroIndex < 0 || this.loadedHero === heroIndex) return;
    this.loadedHero = heroIndex;
    void kvGet<JournalPersist>(`journalV1:${heroIndex}`).then((d) => {
      if (this.heroIndex !== heroIndex || !d || !Array.isArray(d.items)) return;
      this.journal = d.items;
    }).catch(() => undefined);
  }

  private scheduleFlush(): void {
    this.dirtyJournal = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushJournalNow();
    }, 3000);
  }

  flushJournalNow(): void {
    if (!this.dirtyJournal || this.heroIndex < 0) return;
    this.dirtyJournal = false;
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = null; }
    const payload: JournalPersist = { version: 1, heroIndex: this.heroIndex, items: this.journal.slice(-300) };
    void kvPut(`journalV1:${this.heroIndex}`, payload).catch(() => undefined);
  }

  private cleanLineText(snap: ModelSnapshot): string {
    const lines = snap.dialogue.lines || [];
    return lines
      .map((s) => String(s || '').trim())
      .filter((s) => s.length > 0 && !/^商品名\s/.test(s) && !/^\d+$/.test(s))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /** Called on a periodic timer (~180ms) from main.ts with current snapshot. */
  feed(snap: ModelSnapshot, heroIndex: number, portName: string, dateText: string): void {
    this.setScope(heroIndex);
    if (snap.sessionEnd || snap.newGame || snap.saveLoad) {
      this.lastEligible = false;
      this.lastRaw = '';
      this.settledEmitted = false;
      return;
    }
    const isStory = snap.scene === 'story';
    const eligible = !snap.yesNoPrompt && (isStory || (snap.waitState.boxWaiting && !snap.menu.open));
    const txt = eligible ? this.cleanLineText(snap) : '';
    const valid = txt.replace(/\s+/g, '').length >= 4 && txt !== '……';
    const now = Date.now();

    if (eligible && valid) {
      if (txt !== this.lastRaw) {
        this.lastRaw = txt;
        this.stableSince = now;
        this.settledEmitted = false;
      } else if (now - this.stableSince >= 240 && !this.settledEmitted) {
        this.settledEmitted = true;
        this.commitBacklog(txt, dateText, portName, isStory);
        if (isStory) this.addToJournalInternal(txt, dateText, portName, false);
      }
    } else if (this.lastEligible || this.lastRaw !== '') {
      this.lastRaw = '';
      this.settledEmitted = false;
    }
    this.lastEligible = eligible && valid;
  }

  private settledEmitted = false;

  private commitBacklog(text: string, dateText: string, place: string, story: boolean): void {
    const clean = text.trim();
    if (clean.length < 4) return;
    if (clean === this.lastBacklogText) return; // consecutive duplicate page dedupe
    this.lastBacklogText = clean;
    this.backlog.push({ id: this.nextId++, text: clean, dateText, place, story, at: Date.now() });
    if (this.backlog.length > 300) this.backlog = this.backlog.slice(-300);
  }

  private addToJournalInternal(text: string, dateText: string, place: string, starred: boolean): JournalEntry | null {
    const clean = text.trim();
    if (clean.length < 4) return null;
    const existing = this.journal.find((j) => j.text === clean);
    if (existing) {
      if (starred && !existing.starred) { existing.starred = true; this.scheduleFlush(); }
      return existing;
    }
    const entry: JournalEntry = {
      id: `${Date.now()}_${this.nextId++}`,
      text: clean, dateText, place, starred, at: Date.now(),
    };
    this.journal.push(entry);
    if (this.journal.length > 300) this.journal = this.journal.slice(-300);
    this.scheduleFlush();
    return entry;
  }

  starBacklogEntry(id: number, dateText: string, place: string): JournalEntry | null {
    const b = this.backlog.find((x) => x.id === id);
    if (!b) return null;
    return this.addToJournalInternal(b.text, b.dateText || dateText, b.place || place, true);
  }

  toggleJournalStar(entryId: string): void {
    const e = this.journal.find((j) => j.id === entryId);
    if (!e) return;
    e.starred = !e.starred;
    this.scheduleFlush();
  }

  clearBacklog(): void {
    this.backlog = [];
    this.lastBacklogText = '';
  }

  getBacklog(): BacklogEntry[] { return this.backlog.slice(); }
  getJournal(): JournalEntry[] { return this.journal.slice(); }

  /** Flush any pending settled text immediately (useful in tests before reading getBacklog()). */
  flushPendingForTest(dateText = '', place = ''): void {
    if (this.lastRaw && !this.settledEmitted) {
      this.settledEmitted = true;
      this.commitBacklog(this.lastRaw, dateText, place, false);
    }
  }
}

export function escapeHtmlLocal(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      default: return '&#39;';
    }
  });
}

/** Pure HTML renderer: escapes text then highlights exact port-name occurrences (sorted longest-first). */
export function formatJournalTextHtml(text: string, portNames: string[]): string {
  const names = Array.from(new Set(portNames.filter((n) => n && n.trim().length >= 2).map((n) => n.trim())))
    .sort((a, b) => b.length - a.length);
  if (!names.length) return escapeHtmlLocal(text);
  // Build regex with escaped literals (escape regex special chars)
  const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(' + names.map(escRe).join('|') + ')', 'g');
  const parts = text.split(re);
  return parts.map((part, i) => (i % 2 === 1 ? `<mark class="bl-port-mark">${escapeHtmlLocal(part)}</mark>` : escapeHtmlLocal(part))).join('');
}
