import {
  calcPlayerCombatStats,
  pushLog,
  type DuelAttackMove,
  type DuelDefendMove,
  type DuelState,
  type GameState,
} from '../state/gameState';
import { resolveBattleVictoryFromDuel } from './battleSystem';

const ATK_LABELS: Record<DuelAttackMove, string> = {
  light: '轻击',
  heavy: '重击',
  thrust: '突刺',
};
const DEF_LABELS: Record<DuelDefendMove, string> = {
  dodge: '闪避',
  block: '格挡',
  parry: '招架',
};

const ATK_MOVES: DuelAttackMove[] = ['light', 'heavy', 'thrust'];
const DEF_MOVES: DuelDefendMove[] = ['dodge', 'block', 'parry'];

// True symmetric RPS counter matrix:
// Attack breaks Defense: heavy > block, light > parry, thrust > dodge
// Defense counters Attack: dodge > heavy, block > light, parry > thrust
function calcMatchup(atk: DuelAttackMove, def: DuelDefendMove): { mult: number; note: string } {
  if (atk === 'heavy' && def === 'block') return { mult: 1.65, note: '重击震开格挡！' };
  if (atk === 'light' && def === 'parry') return { mult: 1.45, note: '轻击抢先破开招架！' };
  if (atk === 'thrust' && def === 'dodge') return { mult: 1.55, note: '突刺精准追击闪避！' };

  if (atk === 'heavy' && def === 'dodge') return { mult: 0.35, note: '重击落空，被灵活闪避！' };
  if (atk === 'light' && def === 'block') return { mult: 0.4, note: '轻击被稳稳格挡！' };
  if (atk === 'thrust' && def === 'parry') return { mult: 0.35, note: '突刺被精准招架！' };

  return { mult: 0.95, note: '势均力敌的交锋！' };
}

export function startDeckDuel(state: GameState, fromBattle: boolean): void {
  const enemyName = state.battle?.enemyName ? `${state.battle.enemyName}船长` : '独眼海盗船长';
  const enemyKao = state.battle?.enemyKao || '23';
  const tier = Math.min(4, state.bountiesWon + state.chapter - 1);
  const duel: DuelState = {
    enemyName,
    enemyKao,
    enemyAtk: 28 + tier * 6,
    enemyDef: 18 + tier * 5,
    phase: 'attack',
    playerHp: state.playerHp,
    playerMaxHp: state.playerMaxHp,
    enemyHp: 90 + tier * 18,
    enemyMaxHp: 90 + tier * 18,
    round: 1,
    lastPlayerMove: null,
    lastEnemyMove: null,
    log: [`双阶段甲板单挑开始！先由你【进攻】，下回合切换【防守】！`],
    finished: false,
    victory: false,
    rewardGold: 950 + tier * 350,
    fromBattle,
  };
  state.duel = duel;
  state.screen = 'duel';
  state.modal = null;
  pushLog(state, `拔剑迎战「${enemyName}」！`);
}

export function playDuelAttack(state: GameState, move: DuelAttackMove): void {
  const d = state.duel;
  if (!d || d.finished || d.phase !== 'attack') return;
  const pStats = calcPlayerCombatStats(state);
  const eDef = DEF_MOVES[Math.floor(Math.random() * DEF_MOVES.length)];
  const matchup = calcMatchup(move, eDef);
  const baseDmg = Math.max(8, pStats.atk - d.enemyDef * 0.45 + (move === 'heavy' ? 8 : move === 'thrust' ? 4 : 0));
  const dmg = Math.max(4, Math.round(baseDmg * matchup.mult * (0.9 + Math.random() * 0.2)));

  d.enemyHp = Math.max(0, d.enemyHp - dmg);
  d.lastPlayerMove = ATK_LABELS[move];
  d.lastEnemyMove = DEF_LABELS[eDef];
  d.log.unshift(`第${d.round}回合[攻]：你使出「${ATK_LABELS[move]}」，敌方「${DEF_LABELS[eDef]}」— ${matchup.note} 敌方 HP -${dmg}`);

  if (d.enemyHp <= 0) {
    d.finished = true;
    d.victory = true;
    state.playerHp = Math.max(20, d.playerHp);
    state.gold += d.rewardGold;
    state.fame += 110;
    d.log.unshift(`胜利！击败 ${d.enemyName}，获赏 ${d.rewardGold}G、声望 +110！`);
    pushLog(state, `甲板单挑获胜！击败 ${d.enemyName}。`);
    if (d.fromBattle && state.battle) {
      resolveBattleVictoryFromDuel(state);
    }
    return;
  }

  d.phase = 'defend';
}

export function playDuelDefend(state: GameState, move: DuelDefendMove): void {
  const d = state.duel;
  if (!d || d.finished || d.phase !== 'defend') return;
  const pStats = calcPlayerCombatStats(state);
  const eAtk = ATK_MOVES[Math.floor(Math.random() * ATK_MOVES.length)];
  const matchup = calcMatchup(eAtk, move);
  const baseDmg = Math.max(7, d.enemyAtk - pStats.def * 0.55 + (eAtk === 'heavy' ? 6 : 0));
  const dmg = Math.max(3, Math.round(baseDmg * matchup.mult * (0.88 + Math.random() * 0.22)));

  d.playerHp = Math.max(0, d.playerHp - dmg);
  state.playerHp = d.playerHp;
  d.lastPlayerMove = DEF_LABELS[move];
  d.lastEnemyMove = ATK_LABELS[eAtk];
  d.log.unshift(`第${d.round}回合[守]：敌方「${ATK_LABELS[eAtk]}」，你选择「${DEF_LABELS[move]}」— ${matchup.note} 你 HP -${dmg}`);

  if (d.playerHp <= 0) {
    d.finished = true;
    d.victory = false;
    state.playerHp = 25;
    state.gold = Math.max(0, state.gold - 300);
    d.log.unshift(`力竭负伤撤退！损失 300G 医药费。`);
    pushLog(state, `甲板单挑落败，受伤退回船舱。`);
    return;
  }

  d.round += 1;
  d.phase = 'attack';
}

export function exitDuel(state: GameState): void {
  const d = state.duel;
  state.duel = null;
  if (d?.fromBattle && state.battle) {
    if (d.victory) {
      state.screen = 'battle';
      state.modal = 'captureLoot';
    } else {
      state.screen = 'battle';
    }
  } else {
    state.screen = 'world';
  }
}
