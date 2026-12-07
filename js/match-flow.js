/**
 * MAIN ASKAR ONLINE — Centralized Match Flow Controller (Phase 6)
 * Single source of truth coordinating the complete local 1v1 game loop:
 *   IDLE_MENU -> MATCH_INTRO -> PLAYER_TURN <-> TURN_TRANSITION
 *   -> ROUND_TRANSITION -> MATCH_RESULT -> (REMATCH | IDLE_MENU)
 *
 * Prevents duplicated state management, cleans up all timers on exit/rematch,
 * tracks accurate match duration, and guards against accidental double actions.
 */

import { CHARACTER_STATES } from './character-config.js';
import { COMBAT_PHASES, getCombatActionDef } from './combat-config.js';
import { BGM_TRACKS } from './audio.js?v=0.10.0';

export const FLOW_STATES = Object.freeze({
  IDLE_MENU: 'IDLE_MENU',
  MATCH_INTRO: 'MATCH_INTRO',
  PLAYER_TURN: 'PLAYER_TURN',
  TURN_TRANSITION: 'TURN_TRANSITION',
  ROUND_TRANSITION: 'ROUND_TRANSITION',
  MATCH_RESULT: 'MATCH_RESULT',
});

export class MatchFlowController {
  /**
   * @param {{
   *   combatController: import('./combat-controller.js').CombatController,
   *   gestureState: import('./gesture-state.js').GestureStateManager,
   *   getGame: () => import('./game.js').Game | null,
   *   navigation: import('./navigation.js').NavigationManager,
   *   audioManager: import('./audio.js').AudioManager,
   *   onFlowChange?: (flowSnapshot: object) => void,
   *   introDurationMs?: number,
   *   turnTransitionMs?: number,
   *   matchResultDelayMs?: number
   * }} deps
   */
  constructor({
    combatController,
    gestureState,
    getGame,
    navigation,
    audioManager,
    onFlowChange,
    introDurationMs = 950,
    turnTransitionMs = 380,
    roundOverlayDelayMs = 1700,
    matchResultDelayMs = 2400,
  }) {
    this.combat = combatController;
    this.gestureState = gestureState;
    this.getGame = getGame;
    this.navigation = navigation;
    this.audio = audioManager;
    this.onFlowChange = onFlowChange || null;

    this.introDurationMs = introDurationMs;
    this.turnTransitionMs = turnTransitionMs;
    this.roundOverlayDelayMs = roundOverlayDelayMs;
    this.matchResultDelayMs = matchResultDelayMs;

    this.flowState = FLOW_STATES.IDLE_MENU;
    this.showRoundOverlay = false;
    this.matchStartedAt = 0;
    this.matchEndedAt = 0;
    this.totalTurnsPlayed = 0;
    this.isTransitionLocked = false;
    this.hideLocalPreview = this._loadHideLocalPreview();
    this._timers = new Set();
  }

  _loadHideLocalPreview() {
    try {
      return window.localStorage.getItem('mainAskarLocalHidePreview') === 'true';
    } catch {
      return false;
    }
  }

  setHideLocalPreview(hidden) {
    this.hideLocalPreview = Boolean(hidden);
    try {
      window.localStorage.setItem('mainAskarLocalHidePreview', String(this.hideLocalPreview));
    } catch {
      // Ignore storage restrictions
    }

    const snap = this.combat.getSnapshot();
    const activeSlot = snap?.activeTurn;
    if (this.hideLocalPreview) {
      for (const slot of ['player1', 'player2']) {
        if (this.gestureState.players[slot]?.pendingGestureId) {
          this.gestureState.cancel(slot, { bypassDebounce: true });
        }
      }
    } else if (activeSlot && snap?.pendingAction && snap.phase === COMBAT_PHASES.ACTIVE_TURN) {
      const def = getCombatActionDef(snap.pendingAction);
      if (def) {
        this.gestureState.selectPending(activeSlot, def.gestureId, { bypassDebounce: true });
      }
    }

    this._emit();
    return this.hideLocalPreview;
  }

  toggleHideLocalPreview() {
    return this.setHideLocalPreview(!this.hideLocalPreview);
  }

  _schedule(fn, delayMs) {
    const id = setTimeout(() => {
      this._timers.delete(id);
      fn();
    }, delayMs);
    this._timers.add(id);
    return id;
  }

  _clearAllTimers() {
    for (const id of this._timers) {
      clearTimeout(id);
    }
    this._timers.clear();
  }

  _clearArenaGestures() {
    for (const slot of ['player1', 'player2']) {
      if (this.gestureState.players[slot].pendingGestureId) {
        this.gestureState.cancel(slot, { bypassDebounce: true });
      }
      if (this.gestureState.players[slot].confirmedGestureId) {
        this.gestureState.cancel(slot, { bypassDebounce: true });
      }
    }
  }

  /**
   * Start a brand-new local 1v1 match from Round 1 with clean reset state.
   */
  startLocalMatch({ skipIntro = false } = {}) {
    this._clearAllTimers();
    this._clearArenaGestures();

    this.isTransitionLocked = false;
    this.showRoundOverlay = false;
    this.totalTurnsPlayed = 0;
    this.matchStartedAt = Date.now();
    this.matchEndedAt = 0;

    // Reset CombatController cleanly (Round 1, 0-0, full HP/starting ammo)
    this.combat.restartMatch();

    // Navigate into Arena if not already there
    if (this.navigation.currentScreen !== 'arena') {
      this.navigation.goTo('arena');
    }

    const game = this.getGame();
    if (skipIntro) {
      this.flowState = FLOW_STATES.PLAYER_TURN;
      this._syncCharactersForTurn();
      this._emit();
      return;
    }

    // Play animated Match Introduction
    this.flowState = FLOW_STATES.MATCH_INTRO;
    this.isTransitionLocked = true;
    if (game) {
      game.setActiveTurn(null);
      game.setCharacterState('both', CHARACTER_STATES.WALK);
    }
    this._emit();

    this._schedule(() => {
      this.finishIntro();
    }, this.introDurationMs);
  }

  /**
   * Complete or skip Match Intro and unlock Player 1's opening turn.
   */
  finishIntro() {
    if (this.flowState !== FLOW_STATES.MATCH_INTRO) return;
    this._clearAllTimers();
    this.isTransitionLocked = false;
    this.flowState = FLOW_STATES.PLAYER_TURN;
    this._syncCharactersForTurn();
    this._emit();
  }

  /**
   * Handle CombatController change events to drive transitions, gestures, and animations.
   */
  handleCombatChange(snap, event) {
    const game = this.getGame();

    if (event?.type === 'ACTION_SELECTED') {
      if (this.hideLocalPreview) {
        if (this.gestureState.players[event.actor]?.pendingGestureId) {
          this.gestureState.cancel(event.actor, { bypassDebounce: true });
        }
      } else {
        const def = getCombatActionDef(event.action);
        if (def) {
          this.gestureState.selectPending(event.actor, def.gestureId, { bypassDebounce: true });
        }
      }
      this._emit();
      return;
    }

    if (event?.type === 'ACTION_CANCELLED') {
      if (this.gestureState.players[event.actor]?.pendingGestureId) {
        this.gestureState.cancel(event.actor, { bypassDebounce: true });
      }
      this._emit();
      return;
    }

    if (event?.type === 'ACTION_REJECTED') {
      this._emit();
      return;
    }

    if (event?.type === 'ACTION_LOCKED') {
      // First player locked in secretly — clear old revealed gestures and pass turn to second player
      this._clearArenaGestures();
      this._enterTurnTransition(snap);
      return;
    }

    if (event?.type === 'TURN_RESOLVED' || event?.type === 'ACTION_RESOLVED') {
      this.totalTurnsPlayed += 1;

      // Reveal BOTH players' confirmed hand gestures simultaneously on the Canvas!
      const p1Def = getCombatActionDef(event.p1Action);
      const p2Def = getCombatActionDef(event.p2Action);
      if (p1Def) {
        this.gestureState.selectPending('player1', p1Def.gestureId, { bypassDebounce: true });
        this.gestureState.confirm('player1', { bypassDebounce: true });
      }
      if (p2Def) {
        this.gestureState.selectPending('player2', p2Def.gestureId, { bypassDebounce: true });
        this.gestureState.confirm('player2', { bypassDebounce: true });
      }

      // Phase 10: Play crisp combat action SFX + synchronized animations & pixel VFX
      const p1Act = event.p1Action;
      const p2Act = event.p2Action;
      if (p1Act === 'SHOOT' || p2Act === 'SHOOT') {
        this.audio?.playSfx('shoot');
      } else if (p1Act === 'RELOAD' || p2Act === 'RELOAD') {
        this.audio?.playSfx('reload');
      } else if (p1Act === 'DEFEND' || p2Act === 'DEFEND') {
        this.audio?.playSfx('defend');
      }
      if (event.outcome === 'SHOT_BLOCKED') {
        setTimeout(() => this.audio?.playSfx('block'), 120);
      } else if (
        event.outcome === 'SHOT_HIT' ||
        event.outcome === 'SHOT_REDUCED' ||
        event.outcome === 'DOUBLE_HIT' ||
        event.outcome === 'DOUBLE_KO'
      ) {
        setTimeout(() => this.audio?.playSfx('damage'), 140);
      }

      const endsNow = snap.phase === COMBAT_PHASES.MATCH_OVER || snap.phase === COMBAT_PHASES.ROUND_OVER;
      if (game?.playActionAnimations && (p1Act || p2Act)) {
        game.playActionAnimations({
          p1Action: p1Act,
          p2Action: p2Act,
          outcome: event.outcome,
          target: event.target,
          damageDealt: event.damageDealt,
          durationMs: 780,
          returnToIdle: !endsNow,
        });
      }

      if (snap.phase === COMBAT_PHASES.MATCH_OVER) {
        this._enterMatchOver(snap);
      } else if (snap.phase === COMBAT_PHASES.ROUND_OVER) {
        this._enterRoundOver(snap);
      } else {
        this._enterTurnTransition(snap);
      }
      return;
    }

    if (event?.type === 'ROUND_STARTED') {
      this._clearAllTimers();
      this._clearArenaGestures();
      game?.clearVfx?.();
      this.isTransitionLocked = false;
      this.showRoundOverlay = false;
      this.flowState = FLOW_STATES.PLAYER_TURN;
      this._syncCharactersForTurn();
      this._emit();
      return;
    }

    if (event?.type === 'MATCH_RESTARTED') {
      this._clearArenaGestures();
      game?.clearVfx?.();
      if (game && this.flowState !== FLOW_STATES.MATCH_INTRO) {
        this._syncCharactersForTurn();
      }
      this._emit();
    }
  }

  _enterTurnTransition(snap) {
    this._clearAllTimers();
    this.flowState = FLOW_STATES.TURN_TRANSITION;
    this.isTransitionLocked = true;
    const isRevealBeat = snap.lastEvent?.type === 'TURN_RESOLVED';
    if (!isRevealBeat) {
      this._syncCharactersForTurn();
    }
    this._emit();

    const waitMs = isRevealBeat ? 820 : this.turnTransitionMs;
    this._schedule(() => {
      if (this.flowState !== FLOW_STATES.TURN_TRANSITION) return;
      this.isTransitionLocked = false;
      this.flowState = FLOW_STATES.PLAYER_TURN;
      this._syncCharactersForTurn();
      this._emit();
    }, waitMs);
  }

  _enterRoundOver(snap) {
    this._clearAllTimers();
    this.flowState = FLOW_STATES.ROUND_TRANSITION;
    this.isTransitionLocked = true;
    this.showRoundOverlay = false;
    this._playVictoryDefeatAnimations(snap.roundWinner);
    this._emit();

    // Let Victory & Defeat animations play visibly before showing the Round Complete overlay
    this._schedule(() => {
      if (this.flowState !== FLOW_STATES.ROUND_TRANSITION) return;
      this.isTransitionLocked = false;
      this.showRoundOverlay = true;
      this._emit();
    }, this.roundOverlayDelayMs);
  }

  _enterMatchOver(snap) {
    this._clearAllTimers();
    this.matchEndedAt = Date.now();
    this.isTransitionLocked = true;
    this.showRoundOverlay = false;
    this.flowState = FLOW_STATES.ROUND_TRANSITION;
    this._playVictoryDefeatAnimations(snap.matchWinner);
    this._emit();

    // Let Victory & Defeat animations play visibly before transitioning to Match Result Screen
    this.audio?.playSfx('victory');
    this._schedule(() => {
      this.isTransitionLocked = false;
      this.flowState = FLOW_STATES.MATCH_RESULT;
      this.audio?.setBgmTrack?.(BGM_TRACKS.VICTORY, { restart: true });
      this.navigation.goTo('match-result');
      this._emit();
    }, this.matchResultDelayMs);
  }

  _playVictoryDefeatAnimations(winnerSlot) {
    const game = this.getGame();
    if (!game || !winnerSlot) return;
    game.setActiveTurn(null);
    game.triggerVictoryDefeatVfx?.(winnerSlot);
    if (winnerSlot === 'draw') {
      game.setCharacterState('both', CHARACTER_STATES.DEFEAT);
      return;
    }
    const loserSlot = winnerSlot === 'player1' ? 'player2' : 'player1';
    game.setCharacterState(winnerSlot, CHARACTER_STATES.VICTORY);
    game.setCharacterState(loserSlot, CHARACTER_STATES.DEFEAT);
  }

  _syncCharactersForTurn() {
    const game = this.getGame();
    if (!game) return;
    const snap = this.combat.getSnapshot();
    if (snap.phase !== COMBAT_PHASES.ACTIVE_TURN) return;

    const active = snap.activeTurn;
    const waiting = active === 'player1' ? 'player2' : 'player1';
    game.setActiveTurn(active);
    game.setCharacterState(active, CHARACTER_STATES.READY);
    game.setCharacterState(
      waiting,
      snap.players[waiting].isDefending ? CHARACTER_STATES.READY : CHARACTER_STATES.IDLE
    );
  }

  /**
   * Proceed from Round Transition to the next round.
   */
  proceedNextRound() {
    if (this.flowState !== FLOW_STATES.ROUND_TRANSITION) return { ok: false };
    const snap = this.combat.getSnapshot();
    if (snap.phase !== COMBAT_PHASES.ROUND_OVER) return { ok: false };
    return this.combat.startNextRound();
  }

  /**
   * Cleanly restart a full Best-of-3 rematch from Match Result or Arena.
   */
  rematch({ skipIntro = false } = {}) {
    this.audio?.playSfx('uiStart');
    this.startLocalMatch({ skipIntro });
  }

  /**
   * Cleanly exit back to Main Menu and reset timers/match state so nothing leaks.
   */
  returnToMenu() {
    this._clearAllTimers();
    this._clearArenaGestures();
    this.isTransitionLocked = false;
    this.showRoundOverlay = false;
    this.flowState = FLOW_STATES.IDLE_MENU;
    this.combat.restartMatch();
    this.navigation.goHome();
    this._emit();
  }

  /**
   * Called if user exits Arena via Escape/Browser Back.
   */
  handleArenaExited() {
    if (this.flowState === FLOW_STATES.MATCH_RESULT) return;
    this._clearAllTimers();
    this.isTransitionLocked = false;
    this.flowState = FLOW_STATES.IDLE_MENU;
    this._emit();
  }

  /**
   * Developer Testing Mode helper: inject controlled combat state for scenario testing.
   */
  applyDevScenario(scenarioId) {
    this._clearAllTimers();
    this._clearArenaGestures();
    this.isTransitionLocked = false;
    this.showRoundOverlay = false;

    if (this.navigation.currentScreen !== 'arena') {
      this.navigation.goTo('arena');
    }

    this.combat.restartMatch();
    this.matchStartedAt = Date.now();
    this.matchEndedAt = 0;

    const s = this.combat.state;
    if (scenarioId === 'low-hp') {
      s.players.player1.health = 1;
      s.players.player2.health = 1;
      s.players.player1.ammo = 2;
      s.players.player2.ammo = 2;
    } else if (scenarioId === 'zero-ammo') {
      s.players.player1.ammo = 0;
      s.players.player2.ammo = 1;
    } else if (scenarioId === 'guard-vs-shoot') {
      s.players.player1.ammo = 2;
      s.players.player2.ammo = 1;
      s.stagedActions = { player1: null, player2: null };
    } else if (scenarioId === 'match-point') {
      s.roundNumber = 3;
      s.scores.player1 = 1;
      s.scores.player2 = 1;
      s.players.player1.health = 1;
      s.players.player2.health = 1;
      s.players.player1.ammo = 1;
      s.players.player2.ammo = 1;
    }

    this.flowState = FLOW_STATES.PLAYER_TURN;
    this._syncCharactersForTurn();
    this.combat._emit({
      type: 'ROUND_STARTED',
      roundNumber: s.roundNumber,
      activeTurn: s.activeTurn,
    });
    this._emit();
    return this.getFlowSnapshot();
  }

  getMatchDurationMs() {
    if (!this.matchStartedAt) return 0;
    const end = this.matchEndedAt || Date.now();
    return Math.max(0, end - this.matchStartedAt);
  }

  getFlowSnapshot() {
    const combatSnap = this.combat.getSnapshot();
    return {
      flowState: this.flowState,
      isTransitionLocked: this.isTransitionLocked,
      showRoundOverlay: this.showRoundOverlay,
      durationMs: this.getMatchDurationMs(),
      totalTurnsPlayed: this.totalTurnsPlayed,
      combat: combatSnap,
    };
  }

  _emit() {
    if (typeof this.onFlowChange === 'function') {
      this.onFlowChange(this.getFlowSnapshot());
    }
  }
}
