/**
 * MAIN ASKAR ONLINE — Centralized Combat Configuration (Phase 5)
 *
 * IMPORTANT:
 * All combat actions, resource values, and Best-of-3 match settings below are
 * PROVISIONAL gameplay mechanics (not confirmed historical rules of the traditional
 * Malaysian childhood game). Keep all balance adjustments centralized here.
 */

import { GESTURE_TYPES } from './gesture-config.js';

export const COMBAT_ACTIONS = Object.freeze({
  SHOOT: 'SHOOT',
  RELOAD: 'RELOAD',
  DEFEND: 'DEFEND',
  WAIT: 'WAIT',
});

export const COMBAT_ACTION_ORDER = Object.freeze([
  COMBAT_ACTIONS.SHOOT,
  COMBAT_ACTIONS.RELOAD,
  COMBAT_ACTIONS.DEFEND,
  COMBAT_ACTIONS.WAIT,
]);

export const COMBAT_PHASES = Object.freeze({
  ACTIVE_TURN: 'ACTIVE_TURN',
  ROUND_OVER: 'ROUND_OVER',
  MATCH_OVER: 'MATCH_OVER',
});

export const GAME_MODES = Object.freeze({
  BEST_OF_3: 'BEST_OF_3',
  REAL_LIFE: 'REAL_LIFE',
});

export const GAME_MODE_CONFIGS = Object.freeze({
  [GAME_MODES.BEST_OF_3]: Object.freeze({
    id: GAME_MODES.BEST_OF_3,
    startingHealth: 3,
    maxHealth: 3,
    startingAmmo: 1,
    maxAmmo: 6,
    bestOfRounds: 3,
    winsRequired: 2,
    labelKey: 'mode.bo3Title',
    descKey: 'mode.bo3Desc',
    badgeKey: 'mode.bo3Badge',
  }),
  [GAME_MODES.REAL_LIFE]: Object.freeze({
    id: GAME_MODES.REAL_LIFE,
    startingHealth: 1,
    maxHealth: 1,
    startingAmmo: 0,
    maxAmmo: 6,
    bestOfRounds: 1,
    winsRequired: 1,
    labelKey: 'mode.realLifeTitle',
    descKey: 'mode.realLifeDesc',
    badgeKey: 'mode.realLifeBadge',
  }),
});

/**
 * Centralized, configurable combat balance and default Best-of-3 match rules.
 */
export const COMBAT_RULES = Object.freeze({
  provisional: true,
  gameMode: GAME_MODES.BEST_OF_3,
  startingHealth: 3,
  maxHealth: 3,
  startingAmmo: 1,
  maxAmmo: 6,
  shootAmmoCost: 1,
  shootDamage: 1,
  reloadAmmoGain: 1,
  // 0 = full damage block when defending; configurable (e.g. 0.5 for 50% reduction)
  defendDamageMultiplier: 0,
  // Simultaneous reveal rules (both players lock in before resolution)
  simultaneousResolution: true,
  shootClashCancelsDamage: false,
  reloadInterruptedByHit: false,
  bestOfRounds: 3,
  winsRequired: 2,
  firstRoundStarter: 'player1',
  alternateRoundStarter: true,
  turnDurationMs: 20000,
});

export function getGameModeConfig(modeId) {
  return GAME_MODE_CONFIGS[modeId] || GAME_MODE_CONFIGS[GAME_MODES.BEST_OF_3];
}

export function getRulesForGameMode(modeId = GAME_MODES.BEST_OF_3) {
  const modeCfg = getGameModeConfig(modeId);
  return Object.freeze({
    ...COMBAT_RULES,
    gameMode: modeCfg.id,
    startingHealth: modeCfg.startingHealth,
    maxHealth: modeCfg.maxHealth,
    startingAmmo: modeCfg.startingAmmo,
    maxAmmo: modeCfg.maxAmmo,
    bestOfRounds: modeCfg.bestOfRounds,
    winsRequired: modeCfg.winsRequired,
  });
}

/**
 * Metadata mapping each provisional combat action to its existing Phase 4
 * pixel-art Hand Gesture asset, hotkey, and bilingual label keys.
 */
export const COMBAT_ACTION_DEFINITIONS = Object.freeze({
  [COMBAT_ACTIONS.SHOOT]: Object.freeze({
    id: COMBAT_ACTIONS.SHOOT,
    gestureId: GESTURE_TYPES.PISTOL,
    hotkey: '1',
    iconSrc: './assets/gestures/pistol.png',
    labelKey: 'combat.actionShoot',
    subKey: 'combat.subShoot',
    requiresAmmo: true,
  }),
  [COMBAT_ACTIONS.RELOAD]: Object.freeze({
    id: COMBAT_ACTIONS.RELOAD,
    gestureId: GESTURE_TYPES.FIST,
    hotkey: '2',
    iconSrc: './assets/gestures/fist.png',
    labelKey: 'combat.actionReload',
    subKey: 'combat.subReload',
    requiresAmmo: false,
  }),
  [COMBAT_ACTIONS.DEFEND]: Object.freeze({
    id: COMBAT_ACTIONS.DEFEND,
    gestureId: GESTURE_TYPES.DEFEND,
    hotkey: '3',
    iconSrc: './assets/gestures/defend.png',
    labelKey: 'combat.actionDefend',
    subKey: 'combat.subDefend',
    requiresAmmo: false,
  }),
  [COMBAT_ACTIONS.WAIT]: Object.freeze({
    id: COMBAT_ACTIONS.WAIT,
    gestureId: GESTURE_TYPES.OPEN_HAND,
    hotkey: '4',
    iconSrc: './assets/gestures/open-hand.png',
    labelKey: 'combat.actionWait',
    subKey: 'combat.subWait',
    requiresAmmo: false,
  }),
});

export function getCombatActionDef(actionId) {
  return COMBAT_ACTION_DEFINITIONS[actionId] || null;
}

export function listCombatActions() {
  return COMBAT_ACTION_ORDER.map((id) => COMBAT_ACTION_DEFINITIONS[id]);
}

export function getOpponentSlot(slot) {
  return slot === 'player1' ? 'player2' : 'player1';
}
