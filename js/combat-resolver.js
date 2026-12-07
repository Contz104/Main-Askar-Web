/**
 * MAIN ASKAR ONLINE — Deterministic Simultaneous Combat Resolution Engine
 * Pure logic module: validates player actions, enforces turn & resource constraints,
 * stages each player's secret choice, resolves BOTH players' actions simultaneously
 * once both have confirmed (SHOOT vs DEFEND blocks damage, SHOOT vs SHOOT clashes),
 * and detects round/match end.
 *
 * Strictly decoupled from DOM UI, Canvas rendering, and networking.
 */

import {
  COMBAT_ACTIONS,
  COMBAT_PHASES,
  getCombatActionDef,
  getOpponentSlot,
} from './combat-config.js';

const VALID_SLOTS = new Set(['player1', 'player2']);

/**
 * Validate whether `playerSlot` may legally perform `actionId` in `state`.
 * @returns {{ ok: boolean, reason: string | null }}
 */
export function validateCombatAction(state, playerSlot, actionId, rules) {
  if (!state || !VALID_SLOTS.has(playerSlot)) {
    return { ok: false, reason: 'INVALID_PLAYER' };
  }

  if (state.phase === COMBAT_PHASES.ROUND_OVER || state.phase === COMBAT_PHASES.MATCH_OVER) {
    return { ok: false, reason: 'ROUND_ENDED' };
  }

  if (state.phase !== COMBAT_PHASES.ACTIVE_TURN) {
    return { ok: false, reason: 'TURN_LOCKED' };
  }

  if (state.activeTurn !== playerSlot) {
    return { ok: false, reason: 'NOT_YOUR_TURN' };
  }

  if (state.stagedActions?.[playerSlot]) {
    return { ok: false, reason: 'ALREADY_LOCKED' };
  }

  const actor = state.players[playerSlot];
  const opponent = state.players[getOpponentSlot(playerSlot)];

  if (!actor || !actor.isAlive || actor.isDefeated) {
    return { ok: false, reason: 'PLAYER_DEFEATED' };
  }

  if (!opponent || !opponent.isAlive || opponent.isDefeated) {
    return { ok: false, reason: 'OPPONENT_ALREADY_DEFEATED' };
  }

  if (!getCombatActionDef(actionId)) {
    return { ok: false, reason: 'INVALID_ACTION' };
  }

  if (actionId === COMBAT_ACTIONS.SHOOT && actor.ammo < rules.shootAmmoCost) {
    return { ok: false, reason: 'NO_AMMO' };
  }

  if (actionId === COMBAT_ACTIONS.RELOAD && actor.ammo >= rules.maxAmmo) {
    return { ok: false, reason: 'AMMO_FULL' };
  }

  return { ok: true, reason: null };
}

/**
 * Stage a player's confirmed action. If only one player has locked in so far,
 * hold resolution and pass the turn to the second player. Once BOTH players
 * have confirmed, resolve both actions simultaneously!
 */
export function commitCombatAction(currentState, playerSlot, actionId, rules) {
  const check = validateCombatAction(currentState, playerSlot, actionId, rules);
  if (!check.ok) {
    return {
      ok: false,
      reason: check.reason,
      nextState: currentState,
      event: {
        type: 'ACTION_REJECTED',
        actor: playerSlot,
        action: actionId,
        reason: check.reason,
      },
    };
  }

  const opponentSlot = getOpponentSlot(playerSlot);
  const existingStaged = currentState.stagedActions || { player1: null, player2: null };
  const nextStaged = {
    player1: existingStaged.player1 || null,
    player2: existingStaged.player2 || null,
    [playerSlot]: actionId,
  };

  // Case 1: First player just locked in — do NOT resolve yet! Pass secretly to opponent.
  if (!nextStaged[opponentSlot]) {
    const nextState = {
      ...currentState,
      activeTurn: opponentSlot,
      stagedActions: nextStaged,
      scores: { ...currentState.scores },
      players: {
        player1: {
          ...currentState.players.player1,
          isActiveTurn: opponentSlot === 'player1',
          hasLockedAction: Boolean(nextStaged.player1),
        },
        player2: {
          ...currentState.players.player2,
          isActiveTurn: opponentSlot === 'player2',
          hasLockedAction: Boolean(nextStaged.player2),
        },
      },
    };

    return {
      ok: true,
      reason: null,
      nextState,
      event: {
        type: 'ACTION_LOCKED',
        actor: playerSlot,
        nextTurn: opponentSlot,
        roundNumber: nextState.roundNumber,
      },
    };
  }

  // Case 2: BOTH players have confirmed — resolve simultaneously!
  return resolveSimultaneousTurn(currentState, nextStaged.player1, nextStaged.player2, rules);
}

/**
 * Deterministically resolve both players' confirmed actions at the exact same moment.
 */
export function resolveSimultaneousTurn(currentState, p1Action, p2Action, rules) {
  const nextState = {
    ...currentState,
    stagedActions: { player1: null, player2: null },
    scores: { ...currentState.scores },
    players: {
      player1: { ...currentState.players.player1, hasLockedAction: false },
      player2: { ...currentState.players.player2, hasLockedAction: false },
    },
  };

  const p1 = nextState.players.player1;
  const p2 = nextState.players.player2;

  p1.currentAction = p1Action;
  p2.currentAction = p2Action;
  p1.isDefending = p1Action === COMBAT_ACTIONS.DEFEND;
  p2.isDefending = p2Action === COMBAT_ACTIONS.DEFEND;

  let p1AmmoDelta = 0;
  let p2AmmoDelta = 0;
  let p1DamageTaken = 0;
  let p2DamageTaken = 0;

  const p1Shoots = p1Action === COMBAT_ACTIONS.SHOOT;
  const p2Shoots = p2Action === COMBAT_ACTIONS.SHOOT;

  // 1. Spend ammo for any player who shot
  if (p1Shoots) {
    p1.ammo = Math.max(0, p1.ammo - rules.shootAmmoCost);
    p1AmmoDelta -= rules.shootAmmoCost;
  }
  if (p2Shoots) {
    p2.ammo = Math.max(0, p2.ammo - rules.shootAmmoCost);
    p2AmmoDelta -= rules.shootAmmoCost;
  }

  // 2. Resolve shots, shields, and clashes simultaneously
  let outcome = 'NO_DAMAGE';
  let shooter = null;
  let target = null;
  let damageDealt = 0;
  let wasBlocked = false;

  if (p1Shoots && p2Shoots) {
    if (rules.shootClashCancelsDamage !== false) {
      outcome = 'SHOT_CLASH';
      damageDealt = 0;
    } else {
      p1DamageTaken = rules.shootDamage;
      p2DamageTaken = rules.shootDamage;
      p1.health = Math.max(0, p1.health - p1DamageTaken);
      p2.health = Math.max(0, p2.health - p2DamageTaken);
      outcome = 'DOUBLE_HIT';
      damageDealt = rules.shootDamage;
    }
  } else if (p1Shoots || p2Shoots) {
    shooter = p1Shoots ? 'player1' : 'player2';
    target = p1Shoots ? 'player2' : 'player1';
    const targetPlayer = p1Shoots ? p2 : p1;

    if (targetPlayer.isDefending) {
      const reducedDamage = Math.max(
        0,
        Math.floor(rules.shootDamage * rules.defendDamageMultiplier)
      );
      wasBlocked = reducedDamage < rules.shootDamage;
      damageDealt = reducedDamage;
      targetPlayer.health = Math.max(0, targetPlayer.health - damageDealt);
      if (target === 'player1') p1DamageTaken = damageDealt;
      else p2DamageTaken = damageDealt;
      outcome = damageDealt === 0 ? 'SHOT_BLOCKED' : 'SHOT_REDUCED';
    } else {
      damageDealt = rules.shootDamage;
      targetPlayer.health = Math.max(0, targetPlayer.health - damageDealt);
      if (target === 'player1') p1DamageTaken = damageDealt;
      else p2DamageTaken = damageDealt;
      outcome = 'SHOT_HIT';
    }
  }

  // 3. Apply reloads (optionally interruptible if rules.reloadInterruptedByHit is enabled)
  if (p1Action === COMBAT_ACTIONS.RELOAD && !(rules.reloadInterruptedByHit && p1DamageTaken > 0)) {
    const before = p1.ammo;
    p1.ammo = Math.min(rules.maxAmmo, p1.ammo + rules.reloadAmmoGain);
    p1AmmoDelta += p1.ammo - before;
  }
  if (p2Action === COMBAT_ACTIONS.RELOAD && !(rules.reloadInterruptedByHit && p2DamageTaken > 0)) {
    const before = p2.ammo;
    p2.ammo = Math.min(rules.maxAmmo, p2.ammo + rules.reloadAmmoGain);
    p2AmmoDelta += p2.ammo - before;
  }

  if (outcome === 'NO_DAMAGE') {
    if (p1Action === COMBAT_ACTIONS.RELOAD && p2Action === COMBAT_ACTIONS.RELOAD) {
      outcome = 'BOTH_RELOADED';
    }
  }

  // 4. Update alive / defeated flags deterministically
  p1.isAlive = p1.health > 0;
  p1.isDefeated = !p1.isAlive;
  p2.isAlive = p2.health > 0;
  p2.isDefeated = !p2.isAlive;

  // 5. Detect round & Best-of-3 match completion (including simultaneous Double KO draw)
  let roundWinner = null;
  let matchWinner = null;

  if (p1.isDefeated && p2.isDefeated) {
    roundWinner = 'draw';
    outcome = 'DOUBLE_KO';
    nextState.roundWinner = 'draw';
    nextState.phase = COMBAT_PHASES.ROUND_OVER;
    p1.isActiveTurn = false;
    p2.isActiveTurn = false;
  } else if (p1.isDefeated && !p2.isDefeated) {
    roundWinner = 'player2';
  } else if (p2.isDefeated && !p1.isDefeated) {
    roundWinner = 'player1';
  }

  if (roundWinner && roundWinner !== 'draw') {
    nextState.roundWinner = roundWinner;
    nextState.scores[roundWinner] += 1;

    if (nextState.scores[roundWinner] >= rules.winsRequired) {
      matchWinner = roundWinner;
      nextState.matchWinner = matchWinner;
      nextState.phase = COMBAT_PHASES.MATCH_OVER;
    } else {
      nextState.phase = COMBAT_PHASES.ROUND_OVER;
    }

    p1.isActiveTurn = false;
    p2.isActiveTurn = false;
  } else if (!roundWinner) {
    // Next simultaneous beat begins with the round's starter slot
    const nextStarter = currentState.roundStarter || 'player1';
    nextState.activeTurn = nextStarter;
    nextState.turnNumber += 1;
    nextState.phase = COMBAT_PHASES.ACTIVE_TURN;
    p1.isActiveTurn = nextStarter === 'player1';
    p2.isActiveTurn = nextStarter === 'player2';
  }

  return {
    ok: true,
    reason: null,
    nextState,
    event: {
      type: 'TURN_RESOLVED',
      p1Action,
      p2Action,
      actor: shooter,
      target,
      outcome,
      damageDealt,
      p1DamageTaken,
      p2DamageTaken,
      p1AmmoDelta,
      p2AmmoDelta,
      wasBlocked,
      roundNumber: nextState.roundNumber,
      roundWinner,
      matchWinner,
      nextTurn: nextState.phase === COMBAT_PHASES.ACTIVE_TURN ? nextState.activeTurn : null,
    },
  };
}

// Backwards-compatible alias
export const resolveCombatAction = commitCombatAction;
