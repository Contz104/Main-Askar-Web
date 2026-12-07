/**
 * MAIN ASKAR ONLINE — Deterministic Combat Validation & Resolution Engine (Phase 5)
 * Pure logic module: validates player actions, enforces turn & resource constraints,
 * resolves damage/defence/reload/wait deterministically, and detects round/match end.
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
 * Deterministically resolve a validated player action and return a new state + report.
 * Does not mutate input state directly if cloned; callers receive the authoritative next state.
 */
export function resolveCombatAction(currentState, playerSlot, actionId, rules) {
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

  // Clone state cleanly for deterministic transitions
  const nextState = {
    ...currentState,
    scores: { ...currentState.scores },
    players: {
      player1: { ...currentState.players.player1 },
      player2: { ...currentState.players.player2 },
    },
  };

  const actor = nextState.players[playerSlot];
  const opponent = nextState.players[opponentSlot];

  // Actor starts a new action on their turn, replacing any prior defensive stance
  actor.isDefending = false;
  actor.currentAction = actionId;

  let outcome = 'WAITED';
  let damageDealt = 0;
  let wasBlocked = false;
  let ammoDelta = 0;

  switch (actionId) {
    case COMBAT_ACTIONS.SHOOT: {
      actor.ammo = Math.max(0, actor.ammo - rules.shootAmmoCost);
      ammoDelta = -rules.shootAmmoCost;

      if (opponent.isDefending) {
        const reducedDamage = Math.max(
          0,
          Math.floor(rules.shootDamage * rules.defendDamageMultiplier)
        );
        opponent.isDefending = false;
        wasBlocked = reducedDamage < rules.shootDamage;
        damageDealt = reducedDamage;
        opponent.health = Math.max(0, opponent.health - damageDealt);
        outcome = damageDealt === 0 ? 'SHOT_BLOCKED' : 'SHOT_REDUCED';
      } else {
        damageDealt = rules.shootDamage;
        opponent.health = Math.max(0, opponent.health - damageDealt);
        outcome = 'SHOT_HIT';
      }
      break;
    }

    case COMBAT_ACTIONS.RELOAD: {
      const before = actor.ammo;
      actor.ammo = Math.min(rules.maxAmmo, actor.ammo + rules.reloadAmmoGain);
      ammoDelta = actor.ammo - before;
      outcome = 'RELOADED';
      break;
    }

    case COMBAT_ACTIONS.DEFEND: {
      actor.isDefending = true;
      outcome = 'DEFENDING';
      break;
    }

    case COMBAT_ACTIONS.WAIT: {
      outcome = 'WAITED';
      break;
    }
  }

  // Update alive / defeated flags deterministically
  opponent.isAlive = opponent.health > 0;
  opponent.isDefeated = !opponent.isAlive;
  actor.isAlive = actor.health > 0;
  actor.isDefeated = !actor.isAlive;

  // Detect round & Best-of-3 match completion
  let roundWinner = null;
  let matchWinner = null;

  if (opponent.isDefeated) {
    roundWinner = playerSlot;
    nextState.roundWinner = roundWinner;
    nextState.scores[roundWinner] += 1;

    if (nextState.scores[roundWinner] >= rules.winsRequired) {
      matchWinner = roundWinner;
      nextState.matchWinner = matchWinner;
      nextState.phase = COMBAT_PHASES.MATCH_OVER;
    } else {
      nextState.phase = COMBAT_PHASES.ROUND_OVER;
    }

    actor.isActiveTurn = false;
    opponent.isActiveTurn = false;
  } else {
    // Switch turns cleanly to the other player
    nextState.activeTurn = opponentSlot;
    nextState.turnNumber += 1;
    nextState.phase = COMBAT_PHASES.ACTIVE_TURN;
    actor.isActiveTurn = false;
    opponent.isActiveTurn = true;
  }

  return {
    ok: true,
    reason: null,
    nextState,
    event: {
      type: 'ACTION_RESOLVED',
      actor: playerSlot,
      target: opponentSlot,
      action: actionId,
      outcome,
      damageDealt,
      wasBlocked,
      ammoDelta,
      roundNumber: nextState.roundNumber,
      roundWinner,
      matchWinner,
      nextTurn: nextState.phase === COMBAT_PHASES.ACTIVE_TURN ? nextState.activeTurn : null,
    },
  };
}
