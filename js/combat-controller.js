/**
 * MAIN ASKAR ONLINE — Centralized Combat Controller (Phase 5)
 * Manages local 1v1 player status, alternating turns, pending action selection,
 * deterministic resolution, Best-of-3 round/match tracking, and event notifications
 * to Arena characters, gestures, and Combat UI.
 */

import {
  COMBAT_PHASES,
  COMBAT_RULES,
  GAME_MODES,
  getOpponentSlot,
  getRulesForGameMode,
} from './combat-config.js';
import { validateCombatAction, commitCombatAction } from './combat-resolver.js';

export class CombatController {
  /**
   * @param {{
   *   rules?: typeof COMBAT_RULES,
   *   gameMode?: string,
   *   onChange?: (snapshot: object, event: object | null) => void
   * }} [options]
   */
  constructor(options = {}) {
    const baseRules = options.gameMode
      ? getRulesForGameMode(options.gameMode)
      : COMBAT_RULES;
    this.rules = Object.freeze({ ...baseRules, ...(options.rules || {}) });
    this.onChange = options.onChange || null;
    this._isResolvingLock = false;

    this.state = this._createFreshMatchState();
    this.pendingAction = null;
    this.lastEvent = null;
  }

  /**
   * Switch Local 1v1 game mode (BEST_OF_3 or REAL_LIFE) cleanly before starting.
   */
  setGameMode(modeId = GAME_MODES.BEST_OF_3) {
    this.rules = getRulesForGameMode(modeId);
    this.restartMatch();
    return this.rules.gameMode;
  }

  _createPlayerStatus(slot, isActiveTurn) {
    return {
      slot,
      health: this.rules.startingHealth,
      maxHealth: this.rules.maxHealth,
      ammo: this.rules.startingAmmo,
      maxAmmo: this.rules.maxAmmo,
      currentAction: null,
      hasLockedAction: false,
      isDefending: false,
      isAlive: true,
      isDefeated: false,
      isActiveTurn,
    };
  }

  _getStarterForRound(roundNumber) {
    if (!this.rules.alternateRoundStarter) {
      return this.rules.firstRoundStarter;
    }
    const first = this.rules.firstRoundStarter;
    const second = getOpponentSlot(first);
    return roundNumber % 2 === 1 ? first : second;
  }

  _createFreshMatchState() {
    const starter = this._getStarterForRound(1);
    return {
      phase: COMBAT_PHASES.ACTIVE_TURN,
      roundNumber: 1,
      turnNumber: 1,
      bestOfRounds: this.rules.bestOfRounds,
      winsRequired: this.rules.winsRequired,
      roundStarter: starter,
      activeTurn: starter,
      stagedActions: {
        player1: null,
        player2: null,
      },
      roundWinner: null,
      matchWinner: null,
      scores: {
        player1: 0,
        player2: 0,
      },
      players: {
        player1: this._createPlayerStatus('player1', starter === 'player1'),
        player2: this._createPlayerStatus('player2', starter === 'player2'),
      },
    };
  }

  /**
   * Validate an action without modifying state (used by UI and tests).
   */
  validateAction(playerSlot, actionId) {
    return validateCombatAction(this.state, playerSlot, actionId, this.rules);
  }

  /**
   * Select a pending action for a player during their active turn.
   * Rejects inactive players, ended rounds, or invalid actions (e.g. SHOOT with 0 ammo).
   */
  selectAction(playerSlot, actionId) {
    if (this._isResolvingLock) {
      return { ok: false, reason: 'TURN_LOCKED' };
    }

    const check = validateCombatAction(this.state, playerSlot, actionId, this.rules);
    if (!check.ok) {
      const rejectEvent = {
        type: 'ACTION_REJECTED',
        actor: playerSlot,
        action: actionId,
        reason: check.reason,
      };
      this.lastEvent = rejectEvent;
      this._emit(rejectEvent);
      return { ok: false, reason: check.reason };
    }

    this.pendingAction = actionId;
    const evt = {
      type: 'ACTION_SELECTED',
      actor: playerSlot,
      action: actionId,
    };
    this.lastEvent = evt;
    this._emit(evt);
    return { ok: true, actor: playerSlot, action: actionId };
  }

  cancelPendingAction() {
    if (!this.pendingAction) {
      return { ok: false, reason: 'NOTHING_SELECTED' };
    }
    const prev = this.pendingAction;
    this.pendingAction = null;
    const evt = {
      type: 'ACTION_CANCELLED',
      actor: this.state.activeTurn,
      action: prev,
    };
    this.lastEvent = evt;
    this._emit(evt);
    return { ok: true };
  }

  /**
   * Confirm the currently selected action for the active player and automatically resolve it.
   * Prevents multiple actions during the same turn via a synchronous lock.
   */
  confirmAction(explicitSlot = null) {
    if (this._isResolvingLock) {
      return { ok: false, reason: 'TURN_LOCKED' };
    }

    const actorSlot = explicitSlot || this.state.activeTurn;
    if (actorSlot !== this.state.activeTurn) {
      const rejectEvent = {
        type: 'ACTION_REJECTED',
        actor: actorSlot,
        action: this.pendingAction,
        reason: 'NOT_YOUR_TURN',
      };
      this.lastEvent = rejectEvent;
      this._emit(rejectEvent);
      return { ok: false, reason: 'NOT_YOUR_TURN' };
    }

    if (!this.pendingAction) {
      return { ok: false, reason: 'NO_ACTION_SELECTED' };
    }

    this._isResolvingLock = true;
    try {
      const actionToCommit = this.pendingAction;
      const result = commitCombatAction(this.state, actorSlot, actionToCommit, this.rules);

      if (!result.ok) {
        this.pendingAction = null;
        this.lastEvent = result.event;
        this._emit(result.event);
        return { ok: false, reason: result.reason };
      }

      this.state = result.nextState;
      this.pendingAction = null;
      this.lastEvent = result.event;
      this._emit(result.event);
      return { ok: true, event: result.event };
    } finally {
      this._isResolvingLock = false;
    }
  }

  /**
   * Advance to the next round after a round ends (within Best of 3).
   */
  startNextRound() {
    if (this.state.phase !== COMBAT_PHASES.ROUND_OVER) {
      return { ok: false, reason: 'ROUND_NOT_OVER' };
    }

    const nextRoundNum = this.state.roundNumber + 1;
    const starter = this._getStarterForRound(nextRoundNum);

    this.state = {
      ...this.state,
      phase: COMBAT_PHASES.ACTIVE_TURN,
      roundNumber: nextRoundNum,
      turnNumber: 1,
      roundStarter: starter,
      activeTurn: starter,
      stagedActions: {
        player1: null,
        player2: null,
      },
      roundWinner: null,
      players: {
        player1: this._createPlayerStatus('player1', starter === 'player1'),
        player2: this._createPlayerStatus('player2', starter === 'player2'),
      },
    };
    this.pendingAction = null;

    const evt = {
      type: 'ROUND_STARTED',
      roundNumber: nextRoundNum,
      activeTurn: starter,
    };
    this.lastEvent = evt;
    this._emit(evt);
    return { ok: true, roundNumber: nextRoundNum, activeTurn: starter };
  }

  /**
   * Restart the entire Best-of-3 match from Round 1.
   */
  restartMatch() {
    this.state = this._createFreshMatchState();
    this.pendingAction = null;
    const evt = {
      type: 'MATCH_RESTARTED',
      roundNumber: 1,
      activeTurn: this.state.activeTurn,
    };
    this.lastEvent = evt;
    this._emit(evt);
    return { ok: true };
  }

  getSnapshot() {
    return {
      ...this.state,
      stagedActions: {
        player1: Boolean(this.state.stagedActions?.player1),
        player2: Boolean(this.state.stagedActions?.player2),
      },
      scores: { ...this.state.scores },
      players: {
        player1: { ...this.state.players.player1 },
        player2: { ...this.state.players.player2 },
      },
      pendingAction: this.pendingAction,
      lastEvent: this.lastEvent,
      rules: this.rules,
    };
  }

  _emit(event) {
    if (typeof this.onChange === 'function') {
      this.onChange(this.getSnapshot(), event);
    }
  }
}
