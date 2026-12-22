import { seaAudio } from '../audio/seaAudio';
import type { FacilityId } from '../data/orthodoxData';
import type { GameState } from '../state/gameState';

export interface SndtChapter {
  chapter: number;
  baseOffset: number;
  length: number;
  inits: number[];
  triggers: Record<string, number>;
  stageTables?: Array<Record<string, number>>;
  bytecodeHex: string;
}

export interface SndtScenarioFile {
  scenarioId: number;
  lineCount: number;
  chapterCount: number;
  messages: string[];
  chapters: SndtChapter[];
}

export interface SndtBeat {
  leftKao: string | null;
  rightKao: string | null;
  activeSlot: 0 | 1 | 2;
  speaker: string;
  text: string;
  bgKey?: 'harbor' | 'tavern' | 'market' | 'shipyard' | 'guild' | 'battle' | 'duel' | 'world';
  msgId: number;
}

export interface SndtSession {
  scenarioId: number;
  chapter: number;
  triggerKey: string;
  title: string;
  bytesHex: string;
  jumpBase: number;
  pc: number;
  slot: 0 | 1 | 2;
  leftKao: string | null;
  rightKao: string | null;
  leftName: string;
  rightName: string;
  pendingText: string | null;
  pendingMsgId: number;
  randReg: number;
  currentBeat: SndtBeat;
  afterAction: 'enterFacility' | 'departPort' | 'harbor' | 'resume';
  afterFacility?: FacilityId;
  bgKey: 'harbor' | 'tavern' | 'market' | 'shipyard' | 'guild' | 'battle' | 'duel' | 'world';
  chapterAdvanceOnEnd?: boolean;
}

// Authentic 1994 KOEI facility -> SNDT trigger low-byte map
export const FACILITY_TRIGGER_CODE: Record<FacilityId, number> = {
  market: 0x00,
  tavern: 0x01,
  shipyard: 0x02,
  harbor: 0x03,
  inn: 0x04,
  palace: 0x05,
  bank: 0x06,
  guild: 0x07,
  itemshop: 0x09,
  church: 0x0a,
};

const FACILITY_BG: Record<FacilityId, SndtSession['bgKey']> = {
  market: 'market',
  tavern: 'tavern',
  shipyard: 'shipyard',
  harbor: 'harbor',
  inn: 'tavern',
  palace: 'guild',
  bank: 'guild',
  guild: 'guild',
  itemshop: 'market',
  church: 'guild',
};

// Protagonist first name / surname & default KAO portrait lookup (mirrors DATA1[15])
const HERO_INFO: Record<number, { first: string; last: string; kao: string; homeIdx: number; openFac: FacilityId; title: string }> = {
  1: { first: '約翰', last: '法雷爾', kao: '00', homeIdx: 0, openFac: 'guild', title: '里斯本・法雷爾公爵府' },
  2: { first: '卡特琳娜', last: '艾蘭茨', kao: '01', homeIdx: 1, openFac: 'tavern', title: '塞維爾・序幕' },
  3: { first: '奧托', last: '斯賓諾拉', kao: '02', homeIdx: 29, openFac: 'palace', title: '倫敦・王室召見' },
  4: { first: '恩斯特', last: '洛佩斯', kao: '03', homeIdx: 33, openFac: 'guild', title: '阿母斯特丹・梅爾卡特的託付' },
  5: { first: '皮耶德', last: '康迪', kao: '04', homeIdx: 8, openFac: 'tavern', title: '熱那亞・尋寶人的啟程' },
  6: { first: '阿蘭', last: '維斯特', kao: '05', homeIdx: 2, openFac: 'tavern', title: '伊斯坦堡・少年商人的夢想' },
};

// Common authentic KOEI portrait mapping for SNDT `cc <charId>` opcodes
const SNDT_CHAR_KAO: Record<number, { kao: string; name: string }> = {
  0x0000: { kao: '00', name: '約翰' },
  0x0001: { kao: '01', name: '卡特琳娜' },
  0x0002: { kao: '02', name: '奧托' },
  0x0003: { kao: '03', name: '恩斯特' },
  0x0004: { kao: '04', name: '皮耶德' },
  0x0005: { kao: '05', name: '阿蘭' },
  0x0006: { kao: '06', name: '管家麥克' },
  0x0013: { kao: '19', name: '公爵夫人' },
  0x001f: { kao: '22', name: '洛克' },
  0x0021: { kao: '10', name: '多明戈' },
  0x0061: { kao: '19', name: '卡蕾珞娃' },
  0x0062: { kao: '19', name: '路琪亞' },
};

export class SndtVm {
  private cache = new Map<number, SndtScenarioFile>();
  private charNames: string[] = [];

  setCharacterNames(names: string[]): void {
    this.charNames = names;
  }

  async loadScenario(scenarioId: number): Promise<SndtScenarioFile | null> {
    if (this.cache.has(scenarioId)) return this.cache.get(scenarioId)!;
    try {
      const res = await fetch(`/data/dos/scenarios/snr${scenarioId}.json`);
      if (!res.ok) return null;
      const json = (await res.json()) as SndtScenarioFile;
      this.cache.set(scenarioId, json);
      return json;
    } catch {
      return null;
    }
  }

  async preloadForHero(scenarioId: number): Promise<void> {
    await Promise.all([this.loadScenario(0), this.loadScenario(scenarioId)]);
  }

  getScenarioCached(scenarioId: number): SndtScenarioFile | null {
    return this.cache.get(scenarioId) || null;
  }

  private hexToBytes(hex: string): Uint8Array {
    const out = new Uint8Array(hex.length >> 1);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  private formatText(raw: string, scenarioId: number): { speaker: string | null; text: string } {
    const info = HERO_INFO[scenarioId] || HERO_INFO[1];
    let text = raw
      .replace(/\$n/g, info.first)
      .replace(/\$s/g, info.last)
      .replace(/\$r\d+/g, '');

    // Extract authentic KOEI speaker header like `〔管家麥克〕\n...`
    let speaker: string | null = null;
    const m = text.match(/^〔([^〕]+)〕\s*\n?([\s\S]*)$/);
    if (m) {
      speaker = m[1].trim();
      text = m[2].trim();
    }
    return { speaker, text: text.trim() };
  }

  private resolveChar(charId: number, scenarioId: number): { kao: string; name: string } {
    const info = HERO_INFO[scenarioId] || HERO_INFO[1];
    if (charId === 0) {
      return { kao: info.kao, name: info.first };
    }
    if (SNDT_CHAR_KAO[charId]) {
      return SNDT_CHAR_KAO[charId];
    }
    const idx = charId & 0x7f;
    const name = this.charNames[idx] || '';
    return { kao: String(idx).padStart(2, '0'), name };
  }

  private findTriggerOffset(ch: SndtChapter, keyHex: string): number | null {
    const tables = ch.stageTables && ch.stageTables.length > 0 ? ch.stageTables : [ch.triggers];
    for (const tbl of tables) {
      if (tbl && keyHex in tbl) return tbl[keyHex];
    }
    return null;
  }

  public advanceSession(state: GameState, session: SndtSession): SndtBeat | null {
    const file = this.cache.get(session.scenarioId);
    if (!file) return null;
    const bytes = this.hexToBytes(session.bytesHex);
    const len = bytes.length;
    const flags = state.scenarioFlags;

    const u16 = (off: number) => ((bytes[off] << 8) | bytes[off + 1]) & 0xffff;

    let steps = 0;
    while (session.pc < len && steps < 1500) {
      steps++;
      const op = bytes[session.pc++];

      switch (op) {
        case 0xc0: {
          // Select portrait speaker slot: 0=narrator, 1=left, 2=right
          const slot = bytes[session.pc++] ?? 0;
          session.slot = slot === 1 ? 1 : slot === 2 ? 2 : 0;
          break;
        }
        case 0xcc: {
          // Assign portrait character ID to active slot
          if (session.pc + 2 > len) return null;
          const cid = u16(session.pc);
          session.pc += 2;
          const resolved = this.resolveChar(cid, session.scenarioId);
          if (session.slot === 1) {
            session.leftKao = resolved.kao;
            if (resolved.name) session.leftName = resolved.name;
          } else if (session.slot === 2) {
            session.rightKao = resolved.kao;
            if (resolved.name) session.rightName = resolved.name;
          }
          break;
        }
        case 0xc8: {
          // Load message string from SNR*.MES
          if (session.pc + 2 > len) return null;
          const mid = u16(session.pc);
          session.pc += 2;
          session.pendingMsgId = mid;
          session.pendingText = file.messages[mid] ?? '';
          break;
        }
        case 0xc7: {
          // Wait for confirm -> yield dialogue beat!
          if (session.pendingText) {
            const fmt = this.formatText(session.pendingText, session.scenarioId);
            const defaultName =
              session.slot === 1 ? session.leftName : session.slot === 2 ? session.rightName : '';
            const beat: SndtBeat = {
              leftKao: session.leftKao,
              rightKao: session.rightKao,
              activeSlot: session.slot,
              speaker: fmt.speaker || defaultName || '旁白',
              text: fmt.text,
              bgKey: session.bgKey,
              msgId: session.pendingMsgId,
            };
            session.pendingText = null;
            session.currentBeat = beat;
            return beat;
          }
          break;
        }
        case 0xc4: {
          // Clear portraits
          session.leftKao = null;
          session.rightKao = null;
          session.slot = 0;
          break;
        }
        case 0xca: {
          // BGM / short cue
          const val = bytes[session.pc++] ?? 0;
          if (val === 0x04) seaAudio.playBgm('tavern');
          else if (val === 0x02) seaAudio.playBgm('port');
          break;
        }
        case 0x2c: {
          // Set scenario flag: 2c <flag> <val>
          if (session.pc + 2 > len) return null;
          const flag = bytes[session.pc++];
          const val = bytes[session.pc++];
          flags[flag] = val;
          break;
        }
        case 0xad: {
          // Branch if flag != 0: ad <flag> <target u16BE>
          if (session.pc + 3 > len) return null;
          const flag = bytes[session.pc++];
          const target = u16(session.pc) + session.jumpBase;
          session.pc += 2;
          if ((flags[flag] || 0) !== 0 && target < len) {
            session.pc = target;
          }
          break;
        }
        case 0xac: {
          // Branch if flag == 0: ac <flag> <target u16BE>
          if (session.pc + 3 > len) return null;
          const flag = bytes[session.pc++];
          const target = u16(session.pc) + session.jumpBase;
          session.pc += 2;
          if ((flags[flag] || 0) === 0 && target < len) {
            session.pc = target;
          }
          break;
        }
        case 0xfe: {
          // Unconditional jump
          if (session.pc + 2 > len) return null;
          const target = u16(session.pc) + session.jumpBase;
          session.pc += 2;
          if (target < len && target !== session.pc - 3) {
            session.pc = target;
          }
          break;
        }
        case 0xeb: {
          // Randomizer seed for street NPC chatter: eb <u16> <mod>
          if (session.pc + 3 > len) return null;
          session.pc += 2;
          const mod = Math.max(1, bytes[session.pc++]);
          session.randReg = Math.floor(Math.random() * mod);
          break;
        }
        case 0x8c: {
          // Compare randReg: 8c <cmp u16> <target u16>
          if (session.pc + 4 > len) return null;
          const cmp = u16(session.pc);
          const target = u16(session.pc + 2) + session.jumpBase;
          session.pc += 4;
          if (session.randReg !== cmp && target < len) {
            session.pc = target;
          }
          break;
        }
        case 0x8e: {
          // Event action/flag helper (skip safely)
          session.pc = Math.min(len, session.pc + 4);
          break;
        }
        case 0x0c: {
          // Time/condition check (4 bytes operand)
          session.pc = Math.min(len, session.pc + 4);
          break;
        }
        case 0x08: {
          // Sub-condition header (e.g. 08 3a ff ff ff ff)
          if (session.pc + 5 <= len && bytes[session.pc + 1] === 0xff) {
            session.pc += 5;
          } else {
            session.pc = Math.min(len, session.pc + 3);
          }
          break;
        }
        case 0xdc: {
          // Item/equipment grant hook (skip operands safely; reward item if Lisbon Item Shop rapier!)
          session.pc = Math.min(len, session.pc + 8);
          if (session.scenarioId === 1 && session.triggerKey.endsWith('09')) {
            state.inventory['item_5'] = (state.inventory['item_5'] || 0) + 1;
          }
          break;
        }
        case 0xfa: {
          // Call sub-action / reward
          session.pc = Math.min(len, session.pc + 2);
          break;
        }
        case 0xf2:
        case 0xf8:
        case 0xf1: {
          // End of trigger block
          return null;
        }
        case 0xf0: {
          // Chapter/event boundary marker
          session.chapterAdvanceOnEnd = true;
          return null;
        }
        case 0xa0:
        case 0xa3: {
          // Condition table header inside event body — skip until 0xffff terminator if present
          let scan = session.pc;
          while (scan + 1 < len && !(bytes[scan] === 0xff && bytes[scan + 1] === 0xff) && scan - session.pc < 24) {
            scan++;
          }
          session.pc = scan + 2 <= len && bytes[scan] === 0xff ? scan + 2 : Math.min(len, session.pc + 2);
          break;
        }
        case 0xff: {
          // Marker/sentinel; stop cleanly if double 0xff
          if (bytes[session.pc] === 0xff) return null;
          break;
        }
        case 0xc9: {
          // Gold / minor numeric cue
          session.pc = Math.min(len, session.pc + 1);
          break;
        }
        default: {
          // Safely skip unrecognized byte without desyncing VM
          break;
        }
      }
    }
    return null;
  }

  public startTrigger(
    state: GameState,
    scenarioId: number,
    chapterIdx: number,
    keyHex: string,
    title: string,
    bgKey: SndtSession['bgKey'],
    afterAction: SndtSession['afterAction'],
    afterFacility?: FacilityId,
  ): SndtSession | null {
    const file = this.cache.get(scenarioId);
    if (!file || file.chapters.length === 0) return null;
    const ch = file.chapters[Math.min(chapterIdx, file.chapters.length - 1)];
    if (!ch) return null;
    const off = this.findTriggerOffset(ch, keyHex);
    if (off === null) return null;

    const info = HERO_INFO[scenarioId] || HERO_INFO[1];
    const jumpBase = ch.inits[0] || 0;
    const session: SndtSession = {
      scenarioId,
      chapter: ch.chapter,
      triggerKey: keyHex,
      title,
      bytesHex: ch.bytecodeHex,
      jumpBase,
      pc: off + jumpBase,
      slot: 0,
      leftKao: null,
      rightKao: null,
      leftName: '',
      rightName: info.first,
      pendingText: null,
      pendingMsgId: -1,
      randReg: 0,
      currentBeat: { leftKao: null, rightKao: null, activeSlot: 0, speaker: '', text: '', msgId: -1 },
      afterAction,
      afterFacility,
      bgKey,
    };

    const firstBeat = this.advanceSession(state, session);
    if (!firstBeat) return null;
    state.sndtSession = session;
    state.screen = 'cutscene';
    state.modal = null;
    return session;
  }

  public triggerOpeningEvent(state: GameState): SndtSession | null {
    const sid = state.scenarioId;
    const info = HERO_INFO[sid] || HERO_INFO[1];
    const file = this.cache.get(sid);
    if (!file || !file.chapters[0]) return null;
    const ch0 = file.chapters[0];

    // Pick the authentic Ch0 opening facility trigger for each protagonist
    const openCandidates: Record<number, string[]> = {
      1: ['0x0007', '0x0001'], // Joao: Mansion (Butler Mike / Duchess / Rocco)
      2: ['0x0101', '0x0107', '0x0105'], // Catalina: Seville Tavern / HQ
      3: ['0x1d05', '0x1d01'], // Otto: London Royal Audience
      4: ['0x2107', '0x21ff'], // Ernst: Amsterdam Mercator
      5: ['0x0801', '0x0803'], // Pietro: Genoa Tavern
      6: ['0x0201', '0x0203'], // Ali: Istanbul Tavern
    };
    const cands = openCandidates[sid] || Object.keys(ch0.triggers);
    for (const key of cands) {
      if (this.findTriggerOffset(ch0, key) !== null) {
        // Set flag 5=1 on Joao's first mansion arrival so Butler Mike delivers the iconic opening line!
        if (sid === 1 && key === '0x0007' && state.scenarioFlags[5] === undefined) {
          state.scenarioFlags[5] = 1;
        }
        const sess = this.startTrigger(state, sid, 0, key, info.title, FACILITY_BG[info.openFac], 'harbor');
        if (sess) return sess;
      }
    }
    return null;
  }

  public triggerFacilityEvent(state: GameState, portIndex: number, facilityId: FacilityId): SndtSession | null {
    const code = FACILITY_TRIGGER_CODE[facilityId];
    const keyHex = `0x${((portIndex << 8) | code).toString(16).padStart(4, '0')}`;
    const title = `原版劇情事件`;
    const bg = FACILITY_BG[facilityId];

    // Avoid firing an already-exhausted trigger over and over in the same chapter visit
    const seenKey = `ch${state.scenarioChapter}_${keyHex}`;
    if (state.firedTriggers[seenKey]) return null;

    const sess = this.startTrigger(
      state,
      state.scenarioId,
      state.scenarioChapter,
      keyHex,
      title,
      bg,
      'enterFacility',
      facilityId,
    );
    if (sess) {
      state.firedTriggers[seenKey] = 1;
      return sess;
    }
    return null;
  }

  public triggerDepartureEvent(state: GameState, portIndex: number): SndtSession | null {
    const ch = this.cache.get(state.scenarioId)?.chapters[state.scenarioChapter];
    if (!ch) return null;
    for (const keyHex of ['0xa001', '0xa003']) {
      const seenKey = `ch${state.scenarioChapter}_${portIndex}_${keyHex}`;
      if (state.firedTriggers[seenKey]) continue;
      if (this.findTriggerOffset(ch, keyHex) !== null) {
        const sess = this.startTrigger(state, state.scenarioId, state.scenarioChapter, keyHex, '出港・邂逅劇情', 'harbor', 'departPort');
        if (sess) {
          state.firedTriggers[seenKey] = 1;
          return sess;
        }
      }
    }
    return null;
  }

  public nextBeat(state: GameState): { done: boolean; afterAction: SndtSession['afterAction']; afterFacility?: FacilityId } {
    const sess = state.sndtSession;
    if (!sess) return { done: true, afterAction: 'harbor' };
    const beat = this.advanceSession(state, sess);
    if (beat) return { done: false, afterAction: sess.afterAction, afterFacility: sess.afterFacility };

    // Session finished
    const after = sess.afterAction;
    const fac = sess.afterFacility;
    if (sess.chapterAdvanceOnEnd) {
      const file = this.cache.get(sess.scenarioId);
      if (file && state.scenarioChapter + 1 < file.chapterCount) {
        state.scenarioChapter += 1;
      }
    }
    state.sndtSession = null;
    return { done: true, afterAction: after, afterFacility: fac };
  }
}

export const sndtVm = new SndtVm();
