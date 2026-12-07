/**
 * MAIN ASKAR ONLINE — Real-Time Online 1v1 Match Manager (Phase 9)
 *
 * Synchronizes 1v1 online gameplay over Firebase Realtime Database (Spark Free Plan):
 * - Reuses the exact deterministic combat rules & simultaneous confirm/reveal engine
 *   from js/combat-config.js and js/combat-resolver.js
 * - Append-only turn action log (`turnActions/{currentTurnKey}`) validated by Security Rules
 * - Host-authoritative atomic `runTransaction` state resolution
 * - Best-of-3 round sync, mutual-consent Rematch, and graceful disconnect/reconnect grace period
 */

import { DB_PATHS } from './firebase-config.js';
import { CONNECTION_STATES } from './firebase.js';
import { CHARACTER_STATES } from './character-config.js';
import {
  COMBAT_PHASES,
  COMBAT_RULES,
  getCombatActionDef,
  getOpponentSlot,
} from './combat-config.js';
import { validateCombatAction, commitCombatAction } from './combat-resolver.js';

export const ONLINE_MATCH_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  ROUND_OVER: 'ROUND_OVER',
  MATCH_OVER: 'MATCH_OVER',
  ABANDONED: 'ABANDONED',
});

const DEFAULT_DISCONNECT_GRACE_MS = 25000; // 25s grace period (server rule enforces >= 20s)
const ROUND_OVERLAY_DELAY_MS = 1700;
const MATCH_RESULT_DELAY_MS = 2400;

function dbStatusToCombatPhase(status) {
  if (status === ONLINE_MATCH_STATUS.ROUND_OVER) return COMBAT_PHASES.ROUND_OVER;
  if (status === ONLINE_MATCH_STATUS.MATCH_OVER || status === ONLINE_MATCH_STATUS.ABANDONED) {
    return COMBAT_PHASES.MATCH_OVER;
  }
  return COMBAT_PHASES.ACTIVE_TURN;
}

function combatPhaseToDbStatus(phase) {
  if (phase === COMBAT_PHASES.ROUND_OVER) return ONLINE_MATCH_STATUS.ROUND_OVER;
  if (phase === COMBAT_PHASES.MATCH_OVER) return ONLINE_MATCH_STATUS.MATCH_OVER;
  return ONLINE_MATCH_STATUS.ACTIVE;
}

export class OnlineMatchManager {
  /**
   * @param {{
   *   firebaseService: import('./firebase.js').FirebaseService,
   *   gestureState: import('./gesture-state.js').GestureStateManager,
   *   getGame: () => import('./game.js').Game | null,
   *   navigation: import('./navigation.js').NavigationManager,
   *   audioManager: import('./audio.js').AudioManager,
   *   onUpdate?: (snapshot: object, event: object | null) => void,
   *   disconnectGraceMs?: number,
   * }} deps
   */
  constructor({
    firebaseService,
    gestureState,
    getGame,
    navigation,
    audioManager,
    onUpdate,
    disconnectGraceMs = DEFAULT_DISCONNECT_GRACE_MS,
  }) {
    this.firebase = firebaseService;
    this.gestureState = gestureState;
    this.getGame = getGame;
    this.navigation = navigation;
    this.audio = audioManager;
    this.onUpdate = onUpdate || null;

    this.rules = COMBAT_RULES;
    this.disconnectGraceMs = disconnectGraceMs;

    this.isActive = false;
    this.matchId = null;
    this.roomCode = null;
    this.localRole = null; // 'player1' | 'player2'
    this.matchData = null;

    this.pendingAction = null;
    this.lastEvent = null;
    this.showRoundOverlay = false;
    this.isTransitionLocked = false;
    this.matchStartedAt = 0;
    this.matchEndedAt = 0;

    this._matchUnsubscribe = null;
    this._disconnectHandle = null;
    this._submittingSeq = null;
    this._awaitingOwnActionWrite = false;
    this._resolvingTurnKey = null;
    this._lastProcessedEventSeq = -1;
    this._lastRematchCount = 0;
    this._wasDisconnectedInMatch = false;
    this._timers = new Set();
    this._graceTicker = null;

    // Auto-restore connection state in active online match when network returns
    this._fbUnsub = this.firebase.onStatusChange((snap) => {
      if (!this.isActive || !this.matchId || !this.localRole) return;
      if (snap.status === CONNECTION_STATES.CONNECTED) {
        if (this._wasDisconnectedInMatch) {
          this._wasDisconnectedInMatch = false;
          this._handleLocalReconnect().catch(() => {});
        }
      } else if (
        snap.status === CONNECTION_STATES.DISCONNECTED ||
        snap.status === CONNECTION_STATES.CONNECTION_ERROR
      ) {
        this._wasDisconnectedInMatch = true;
      }
      this._emit(this.lastEvent);
    });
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
      if (this.gestureState.players[slot]?.pendingGestureId) {
        this.gestureState.cancel(slot, { bypassDebounce: true });
      }
      if (this.gestureState.players[slot]?.confirmedGestureId) {
        this.gestureState.cancel(slot, { bypassDebounce: true });
      }
    }
  }

  /**
   * Host-only: create an initial authoritative online match node in Firebase from a ready room.
   */
  async initializeMatchFromRoom(roomCode, room) {
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED', message: 'Firebase is disconnected.' };
    }
    if (!room || room.hostId !== ctx.uid) {
      return { ok: false, code: 'HOST_ONLY', message: 'Only the Host can initialize the match.' };
    }

    const p1 = room.players?.player1;
    const p2 = room.players?.player2;
    if (!p1?.uid || !p2?.uid || p1.uid === p2.uid) {
      return { ok: false, code: 'NEED_TWO_PLAYERS', message: 'Exactly two distinct players are required.' };
    }
    if (!p1.connected || !p2.connected || !p1.ready || !p2.ready) {
      return { ok: false, code: 'PLAYERS_NOT_READY', message: 'Both players must be connected and Ready.' };
    }

    const now = Date.now();
    const matchId = `M_${roomCode}_${now}`;
    const starter = this.rules.firstRoundStarter;

    const initialMatch = {
      roomCode,
      hostId: p1.uid,
      status: ONLINE_MATCH_STATUS.ACTIVE,
      roundNumber: 1,
      turnNumber: 1,
      actionSeq: 0,
      currentTurnKey: 'a0',
      roundStarter: starter,
      activeTurn: starter,
      roundWinner: 'none',
      matchWinner: 'none',
      rematchCount: 0,
      createdAt: now,
      updatedAt: now,
      scores: {
        player1: 0,
        player2: 0,
      },
      players: {
        player1: {
          uid: p1.uid,
          displayName: p1.displayName,
          health: this.rules.startingHealth,
          maxHealth: this.rules.maxHealth,
          ammo: this.rules.startingAmmo,
          maxAmmo: this.rules.maxAmmo,
          isDefending: false,
          currentAction: 'NONE',
          connected: true,
          disconnectedAt: 0,
        },
        player2: {
          uid: p2.uid,
          displayName: p2.displayName,
          health: this.rules.startingHealth,
          maxHealth: this.rules.maxHealth,
          ammo: this.rules.startingAmmo,
          maxAmmo: this.rules.maxAmmo,
          isDefending: false,
          currentAction: 'NONE',
          connected: true,
          disconnectedAt: 0,
        },
      },
      stagedActions: {
        player1: 'NONE',
        player2: 'NONE',
      },
      rematchRequests: {
        player1: false,
        player2: false,
      },
      lastEvent: {
        seq: 0,
        type: 'MATCH_STARTED',
        outcome: 'NONE',
        p1Action: 'NONE',
        p2Action: 'NONE',
        actor: 'none',
        target: 'none',
        damageDealt: 0,
        roundNumber: 1,
        roundWinner: 'none',
        matchWinner: 'none',
        nextTurn: starter,
      },
    };

    try {
      const { ref, set } = ctx.sdk;
      await set(ref(ctx.db, `${DB_PATHS.MATCHES}/${matchId}`), initialMatch);
      return { ok: true, matchId, match: initialMatch };
    } catch (err) {
      return {
        ok: false,
        code: String(err?.code || err?.message || 'FIREBASE_ERROR').includes('PERMISSION_DENIED')
          ? 'PERMISSION_DENIED'
          : 'FIREBASE_ERROR',
        message: err?.message || 'Failed to initialize online match.',
      };
    }
  }

  /**
   * Enter a live online match, attach Firebase realtime listener & presence, and open Arena.
   */
  async enterMatch(matchId) {
    if (!matchId) return { ok: false, code: 'INVALID_MATCH_ID' };
    if (this.isActive && this.matchId === matchId) {
      return { ok: true, matchId, alreadyActive: true };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED' };
    }

    await this.leaveMatch({ silent: true });

    const { ref, get, onValue, update } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${matchId}`);
    const snap = await get(matchRef);
    if (!snap.exists()) {
      return { ok: false, code: 'MATCH_NOT_FOUND' };
    }

    const data = snap.val();
    const role =
      data.players?.player1?.uid === ctx.uid
        ? 'player1'
        : data.players?.player2?.uid === ctx.uid
          ? 'player2'
          : null;

    if (!role) {
      return { ok: false, code: 'NOT_PARTICIPANT' };
    }

    this.isActive = true;
    this.matchId = matchId;
    this.roomCode = data.roomCode;
    this.localRole = role;
    this.matchData = data;
    this.pendingAction = null;
    this.showRoundOverlay = false;
    this.isTransitionLocked = false;
    this.matchStartedAt = data.createdAt || Date.now();
    this.matchEndedAt = 0;
    this._submittingSeq = null;
    this._awaitingOwnActionWrite = false;
    this._resolvingTurnKey = null;
    this._lastProcessedEventSeq = -1;
    this._lastRematchCount = data.rematchCount || 0;
    this._wasDisconnectedInMatch = false;

    this._clearArenaGestures();

    // Register onDisconnect (marks disconnectedAt without immediately forfeiting!)
    await this._registerDisconnectHandler(matchId, role, ctx);

    // Ensure local player is marked connected in match
    if (!data.players[role]?.connected || data.players[role]?.disconnectedAt !== 0) {
      update(ref(ctx.db, `${DB_PATHS.MATCHES}/${matchId}/players/${role}`), {
        connected: true,
        disconnectedAt: 0,
      }).catch(() => {});
    }

    this.firebase.writePlayerData({ status: 'in_match' }).catch(() => {});

    // Start 1-second grace-period ticker for opponent disconnect countdown
    this._startGraceTicker();

    // Navigate both players into the existing Arena screen
    if (this.navigation.currentScreen !== 'arena') {
      this.navigation.goTo('arena');
    }

    // Attach single efficient realtime listener on matches/{matchId}
    this._matchUnsubscribe = onValue(
      matchRef,
      (liveSnap) => {
        if (!this.isActive || this.matchId !== matchId) return;
        if (!liveSnap.exists()) return;
        this._handleMatchSnapshot(liveSnap.val());
      },
      (err) => {
        console.warn('[OnlineMatchManager] Match listener error:', err);
      }
    );

    return { ok: true, matchId, role };
  }

  /**
   * Cleanly detach listeners, cancel onDisconnect, and exit online match mode.
   */
  async leaveMatch({ silent = false } = {}) {
    this._clearAllTimers();
    this._stopGraceTicker();
    this._clearArenaGestures();

    if (this._matchUnsubscribe) {
      try {
        this._matchUnsubscribe();
      } catch {
        // Ignore
      }
      this._matchUnsubscribe = null;
    }

    if (this._disconnectHandle) {
      try {
        await this._disconnectHandle.cancel();
      } catch {
        // Ignore
      }
      this._disconnectHandle = null;
    }

    const wasActive = this.isActive;
    const oldMatchId = this.matchId;
    const oldRole = this.localRole;

    this.isActive = false;
    this.matchId = null;
    this.roomCode = null;
    this.localRole = null;
    this.matchData = null;
    this.pendingAction = null;
    this.lastEvent = null;
    this.showRoundOverlay = false;
    this.isTransitionLocked = false;
    this._submittingSeq = null;
    this._awaitingOwnActionWrite = false;
    this._resolvingTurnKey = null;

    if (wasActive && oldMatchId && oldRole) {
      const ctx = this.firebase.getDatabaseContext();
      if (ctx.ok) {
        const { ref, update } = ctx.sdk;
        update(ref(ctx.db, `${DB_PATHS.MATCHES}/${oldMatchId}/players/${oldRole}`), {
          connected: false,
          disconnectedAt: Date.now(),
        }).catch(() => {});
        this.firebase.writePlayerData({ status: 'idle' }).catch(() => {});
      }
    }

    if (!silent) {
      this._emit(null);
    }
    return { ok: true };
  }

  // -------------------------------------------------------------------------
  // CombatController-Compatible Player Action API (Used by CombatUI!)
  // -------------------------------------------------------------------------

  validateAction(playerSlot, actionId) {
    if (!this.isActive || !this.matchData) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    if (playerSlot !== this.localRole) {
      return { ok: false, reason: 'NOT_YOUR_TURN' };
    }
    if (this._submittingSeq === this.matchData.actionSeq) {
      return { ok: false, reason: 'TURN_LOCKED' };
    }
    const combatState = this._dbMatchToCombatState(this.matchData);
    return validateCombatAction(combatState, playerSlot, actionId, this.rules);
  }

  selectAction(playerSlot, actionId) {
    if (!this.isActive || !this.matchData) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    const check = this.validateAction(playerSlot, actionId);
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
      actor: this.localRole,
      action: prev,
    };
    this.lastEvent = evt;
    this._emit(evt);
    return { ok: true };
  }

  /**
   * Submit the selected action to Firebase's immutable `turnActions/{currentTurnKey}` slot.
   * Security Rules strictly enforce activeTurn, uid ownership, ammo rules, and no duplicates/replays.
   */
  async confirmAction(explicitSlot = null) {
    if (!this.isActive || !this.matchData) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }

    const slot = explicitSlot || this.localRole;
    if (slot !== this.localRole || this.matchData.activeTurn !== this.localRole) {
      const rejectEvent = {
        type: 'ACTION_REJECTED',
        actor: slot,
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

    if (this._submittingSeq === this.matchData.actionSeq) {
      return { ok: false, reason: 'DUPLICATE_SUBMISSION' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, reason: 'NOT_CONNECTED' };
    }

    const actionToSubmit = this.pendingAction;
    const check = this.validateAction(this.localRole, actionToSubmit);
    if (!check.ok) {
      return { ok: false, reason: check.reason };
    }

    const seq = this.matchData.actionSeq;
    const turnKey = this.matchData.currentTurnKey;
    this._submittingSeq = seq;
    this._awaitingOwnActionWrite = true;
    this.pendingAction = null;
    this._emit(this.lastEvent);

    try {
      const { ref, set } = ctx.sdk;
      const actionRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/turnActions/${turnKey}`);
      await set(actionRef, {
        seq,
        turnNumber: this.matchData.turnNumber,
        roundNumber: this.matchData.roundNumber,
        actor: this.localRole,
        uid: ctx.uid,
        action: actionToSubmit,
        submittedAt: Date.now(),
      });
      this._awaitingOwnActionWrite = false;
      // If local player is Host, now that the server confirmed turnActions/{turnKey}, resolve atomically!
      if (this.localRole === 'player1' && this.matchData?.currentTurnKey === turnKey) {
        this._hostResolvePendingAction(turnKey);
      }
      return { ok: true, seq, action: actionToSubmit };
    } catch (err) {
      this._awaitingOwnActionWrite = false;
      // Release lock so player can retry if a transient error occurred
      if (this._submittingSeq === seq) {
        this._submittingSeq = null;
      }
      const isDenied = String(err?.code || err?.message || '').includes('PERMISSION_DENIED');
      const rejectEvent = {
        type: 'ACTION_REJECTED',
        actor: this.localRole,
        action: actionToSubmit,
        reason: isDenied ? 'RULE_REJECTED' : 'NETWORK_ERROR',
      };
      this.lastEvent = rejectEvent;
      this._emit(rejectEvent);
      return { ok: false, reason: rejectEvent.reason };
    }
  }

  /**
   * Host-only: advance from ROUND_OVER to the next round via atomic Firebase transaction.
   */
  async startNextRound() {
    if (!this.isActive || !this.matchData) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    if (this.localRole !== 'player1') {
      return { ok: false, reason: 'HOST_ONLY' };
    }
    if (this.matchData.status !== ONLINE_MATCH_STATUS.ROUND_OVER) {
      return { ok: false, reason: 'ROUND_NOT_OVER' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    try {
      const tx = await runTransaction(matchRef, (cur) => {
        if (!cur || cur.status !== ONLINE_MATCH_STATUS.ROUND_OVER) return cur;
        const nextRound = (cur.roundNumber || 1) + 1;
        const first = this.rules.firstRoundStarter;
        const starter = this.rules.alternateRoundStarter
          ? nextRound % 2 === 1
            ? first
            : getOpponentSlot(first)
          : first;
        const now = Date.now();
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;

        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.ACTIVE,
          roundNumber: nextRound,
          turnNumber: 1,
          roundStarter: starter,
          activeTurn: starter,
          roundWinner: 'none',
          updatedAt: now,
          stagedActions: { player1: 'NONE', player2: 'NONE' },
          players: {
            player1: {
              ...cur.players.player1,
              health: this.rules.startingHealth,
              ammo: this.rules.startingAmmo,
              isDefending: false,
              currentAction: 'NONE',
            },
            player2: {
              ...cur.players.player2,
              health: this.rules.startingHealth,
              ammo: this.rules.startingAmmo,
              isDefending: false,
              currentAction: 'NONE',
            },
          },
          lastEvent: {
            seq: nextEvtSeq,
            type: 'ROUND_STARTED',
            outcome: 'NONE',
            p1Action: 'NONE',
            p2Action: 'NONE',
            actor: 'none',
            target: 'none',
            damageDealt: 0,
            roundNumber: nextRound,
            roundWinner: 'none',
            matchWinner: 'none',
            nextTurn: starter,
          },
        };
      });
      return { ok: Boolean(tx.committed) };
    } catch (err) {
      return { ok: false, reason: err?.message || 'NEXT_ROUND_FAILED' };
    }
  }

  /**
   * Request (or accept) an online Rematch. Only starts when BOTH players agree!
   */
  async requestRematch() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    if (
      this.matchData.status !== ONLINE_MATCH_STATUS.MATCH_OVER &&
      this.matchData.status !== ONLINE_MATCH_STATUS.ABANDONED
    ) {
      return { ok: false, reason: 'MATCH_NOT_OVER' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    try {
      const { ref, set } = ctx.sdk;
      await set(
        ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/rematchRequests/${this.localRole}`),
        true
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err?.message || 'REMATCH_REQUEST_FAILED' };
    }
  }

  /**
   * Claim victory if opponent has remained permanently disconnected past the grace period.
   */
  async claimDisconnectVictory() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    const opponentRole = getOpponentSlot(this.localRole);
    const opponent = this.matchData.players?.[opponentRole];
    if (!opponent || opponent.connected || !opponent.disconnectedAt) {
      return { ok: false, reason: 'OPPONENT_STILL_CONNECTED' };
    }
    if (Date.now() - opponent.disconnectedAt < this.disconnectGraceMs) {
      return { ok: false, reason: 'GRACE_PERIOD_ACTIVE' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    try {
      const tx = await runTransaction(matchRef, (cur) => {
        if (!cur) return cur;
        if (cur.status === ONLINE_MATCH_STATUS.MATCH_OVER || cur.status === ONLINE_MATCH_STATUS.ABANDONED) {
          return cur;
        }
        const opp = cur.players?.[opponentRole];
        if (!opp || opp.connected) return cur;

        const now = Date.now();
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;
        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.ABANDONED,
          matchWinner: this.localRole,
          updatedAt: now,
          lastEvent: {
            seq: nextEvtSeq,
            type: 'OPPONENT_FORFEIT',
            outcome: 'OPPONENT_FORFEIT',
            p1Action: 'NONE',
            p2Action: 'NONE',
            actor: this.localRole,
            target: opponentRole,
            damageDealt: 0,
            roundNumber: cur.roundNumber,
            roundWinner: this.localRole,
            matchWinner: this.localRole,
            nextTurn: 'none',
          },
        };
      });
      return { ok: Boolean(tx.committed) };
    } catch (err) {
      return { ok: false, reason: err?.message || 'CLAIM_FAILED' };
    }
  }

  // -------------------------------------------------------------------------
  // Authoritative Snapshot Handling & Host Transaction Resolution
  // -------------------------------------------------------------------------

  _handleMatchSnapshot(match) {
    const prevRematchCount = this._lastRematchCount;
    this.matchData = match;

    // Release submission lock once actionSeq advances
    if (this._submittingSeq !== null && match.actionSeq > this._submittingSeq) {
      this._submittingSeq = null;
    }

    // 1. Detect mutual Rematch start (both players agreed & Host reset the match)
    if ((match.rematchCount || 0) > prevRematchCount) {
      this._lastRematchCount = match.rematchCount;
      this._clearAllTimers();
      this._clearArenaGestures();
      this.pendingAction = null;
      this.showRoundOverlay = false;
      this.isTransitionLocked = false;
      this.matchStartedAt = match.updatedAt || Date.now();
      this.matchEndedAt = 0;
      this._submittingSeq = null;
      this._resolvingTurnKey = null;
      if (this.navigation.currentScreen !== 'arena') {
        this.navigation.goTo('arena');
      }
    }

    // 2. Host checks if there's an unresolved verified turnAction for currentTurnKey
    if (
      this.localRole === 'player1' &&
      !this._awaitingOwnActionWrite &&
      match.status === ONLINE_MATCH_STATUS.ACTIVE &&
      match.turnActions &&
      match.turnActions[match.currentTurnKey]
    ) {
      this._hostResolvePendingAction(match.currentTurnKey);
    }

    // 3. Host checks if BOTH players agreed to Rematch
    if (
      this.localRole === 'player1' &&
      (match.status === ONLINE_MATCH_STATUS.MATCH_OVER || match.status === ONLINE_MATCH_STATUS.ABANDONED) &&
      match.rematchRequests?.player1 === true &&
      match.rematchRequests?.player2 === true
    ) {
      this._hostExecuteRematch();
    }

    // 4. Process new authoritative event once per sequence number for gestures, SFX, animations & delays
    const rawEvt = match.lastEvent || null;
    const evtSeq = typeof rawEvt?.seq === 'number' ? rawEvt.seq : -1;
    const normalizedEvt = this._normalizeDbEvent(rawEvt);

    if (evtSeq > this._lastProcessedEventSeq) {
      this._lastProcessedEventSeq = evtSeq;
      this.lastEvent = normalizedEvt;
      this._applyEventVisuals(match, normalizedEvt);
    } else if (this.lastEvent?.type !== 'ACTION_SELECTED' && this.lastEvent?.type !== 'ACTION_REJECTED') {
      this.lastEvent = normalizedEvt;
    }

    // 5. Sync character stances when active
    if (match.status === ONLINE_MATCH_STATUS.ACTIVE) {
      this._syncCharactersForTurn(match);
    }

    this._emit(this.lastEvent);
  }

  async _hostResolvePendingAction(turnKey) {
    if (this._resolvingTurnKey === turnKey) return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;

    this._resolvingTurnKey = turnKey;
    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    try {
      await runTransaction(matchRef, (cur) => {
        if (!cur || cur.status !== ONLINE_MATCH_STATUS.ACTIVE) return cur;
        if (cur.currentTurnKey !== turnKey) return cur;
        const entry = cur.turnActions?.[turnKey];
        if (!entry) return cur;

        const combatState = this._dbMatchToCombatState(cur);
        const result = commitCombatAction(combatState, entry.actor, entry.action, this.rules);
        if (!result.ok) {
          return cur;
        }

        const nextSeq = (cur.actionSeq || 0) + 1;
        const nextTurnKey = `a${nextSeq}`;
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;
        const ns = result.nextState;
        const ev = result.event;

        return {
          ...cur,
          status: combatPhaseToDbStatus(ns.phase),
          roundNumber: ns.roundNumber,
          turnNumber: ns.turnNumber,
          actionSeq: nextSeq,
          currentTurnKey: nextTurnKey,
          roundStarter: ns.roundStarter,
          activeTurn: ns.activeTurn,
          roundWinner: ns.roundWinner || 'none',
          matchWinner: ns.matchWinner || 'none',
          updatedAt: Date.now(),
          scores: {
            player1: ns.scores.player1,
            player2: ns.scores.player2,
          },
          stagedActions: {
            player1: ns.stagedActions?.player1 || 'NONE',
            player2: ns.stagedActions?.player2 || 'NONE',
          },
          players: {
            player1: {
              ...cur.players.player1,
              health: ns.players.player1.health,
              ammo: ns.players.player1.ammo,
              isDefending: Boolean(ns.players.player1.isDefending),
              currentAction: ns.players.player1.currentAction || 'NONE',
            },
            player2: {
              ...cur.players.player2,
              health: ns.players.player2.health,
              ammo: ns.players.player2.ammo,
              isDefending: Boolean(ns.players.player2.isDefending),
              currentAction: ns.players.player2.currentAction || 'NONE',
            },
          },
          lastEvent: {
            seq: nextEvtSeq,
            type: ev.type,
            outcome: ev.outcome || 'NONE',
            p1Action: ev.p1Action || 'NONE',
            p2Action: ev.p2Action || 'NONE',
            actor: ev.actor || 'none',
            target: ev.target || 'none',
            damageDealt: Number(ev.damageDealt) || 0,
            roundNumber: ev.roundNumber || ns.roundNumber,
            roundWinner: ev.roundWinner || 'none',
            matchWinner: ev.matchWinner || 'none',
            nextTurn: ev.nextTurn || 'none',
          },
        };
      });
    } catch (err) {
      console.warn('[OnlineMatchManager] Host transaction resolution failed:', err);
    } finally {
      if (this._resolvingTurnKey === turnKey) {
        this._resolvingTurnKey = null;
      }
    }
  }

  async _hostExecuteRematch() {
    if (this._resolvingTurnKey === 'REMATCH') return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;

    this._resolvingTurnKey = 'REMATCH';
    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    try {
      await runTransaction(matchRef, (cur) => {
        if (!cur) return cur;
        if (cur.status !== ONLINE_MATCH_STATUS.MATCH_OVER && cur.status !== ONLINE_MATCH_STATUS.ABANDONED) {
          return cur;
        }
        if (cur.rematchRequests?.player1 !== true || cur.rematchRequests?.player2 !== true) {
          return cur;
        }

        const now = Date.now();
        const starter = this.rules.firstRoundStarter;
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;

        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.ACTIVE,
          roundNumber: 1,
          turnNumber: 1,
          actionSeq: 0,
          currentTurnKey: 'a0',
          roundStarter: starter,
          activeTurn: starter,
          roundWinner: 'none',
          matchWinner: 'none',
          rematchCount: (cur.rematchCount || 0) + 1,
          updatedAt: now,
          scores: { player1: 0, player2: 0 },
          stagedActions: { player1: 'NONE', player2: 'NONE' },
          turnActions: null,
          rematchRequests: { player1: false, player2: false },
          players: {
            player1: {
              ...cur.players.player1,
              health: this.rules.startingHealth,
              ammo: this.rules.startingAmmo,
              isDefending: false,
              currentAction: 'NONE',
            },
            player2: {
              ...cur.players.player2,
              health: this.rules.startingHealth,
              ammo: this.rules.startingAmmo,
              isDefending: false,
              currentAction: 'NONE',
            },
          },
          lastEvent: {
            seq: nextEvtSeq,
            type: 'REMATCH_STARTED',
            outcome: 'NONE',
            p1Action: 'NONE',
            p2Action: 'NONE',
            actor: 'none',
            target: 'none',
            damageDealt: 0,
            roundNumber: 1,
            roundWinner: 'none',
            matchWinner: 'none',
            nextTurn: starter,
          },
        };
      });
    } catch (err) {
      console.warn('[OnlineMatchManager] Host rematch transaction failed:', err);
    } finally {
      if (this._resolvingTurnKey === 'REMATCH') {
        this._resolvingTurnKey = null;
      }
    }
  }

  _applyEventVisuals(match, event) {
    if (!event) return;

    if (event.type === 'ACTION_LOCKED') {
      this._clearArenaGestures();
      this.audio?.playSfx('uiClick');
      return;
    }

    if (event.type === 'ROUND_STARTED' || event.type === 'REMATCH_STARTED' || event.type === 'MATCH_STARTED') {
      this._clearAllTimers();
      this._clearArenaGestures();
      this.showRoundOverlay = false;
      this.isTransitionLocked = false;
      this._syncCharactersForTurn(match);
      return;
    }

    if (event.type === 'TURN_RESOLVED') {
      // Reveal BOTH players' confirmed hand gestures simultaneously!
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
      this.audio?.playSfx('uiStart');

      if (match.status === ONLINE_MATCH_STATUS.ROUND_OVER) {
        this._clearAllTimers();
        this.isTransitionLocked = true;
        this.showRoundOverlay = false;
        this._playVictoryDefeatAnimations(match.roundWinner);
        this._schedule(() => {
          if (!this.isActive || this.matchData?.status !== ONLINE_MATCH_STATUS.ROUND_OVER) return;
          this.isTransitionLocked = false;
          this.showRoundOverlay = true;
          this._emit(this.lastEvent);
        }, ROUND_OVERLAY_DELAY_MS);
      } else if (match.status === ONLINE_MATCH_STATUS.MATCH_OVER) {
        this._enterOnlineMatchOver(match);
      }
      return;
    }

    if (event.type === 'OPPONENT_FORFEIT' || match.status === ONLINE_MATCH_STATUS.ABANDONED) {
      this._enterOnlineMatchOver(match);
    }
  }

  _enterOnlineMatchOver(match) {
    this._clearAllTimers();
    this.matchEndedAt = Date.now();
    this.isTransitionLocked = true;
    this.showRoundOverlay = false;
    this._playVictoryDefeatAnimations(match.matchWinner);

    this._schedule(() => {
      if (!this.isActive) return;
      if (
        this.matchData?.status !== ONLINE_MATCH_STATUS.MATCH_OVER &&
        this.matchData?.status !== ONLINE_MATCH_STATUS.ABANDONED
      ) {
        return;
      }
      this.isTransitionLocked = false;
      this.navigation.goTo('match-result');
      this._emit(this.lastEvent);
    }, MATCH_RESULT_DELAY_MS);
  }

  _playVictoryDefeatAnimations(winnerSlot) {
    const game = this.getGame();
    if (!game || !winnerSlot || winnerSlot === 'none') return;
    game.setActiveTurn(null);
    if (winnerSlot === 'draw') {
      game.setCharacterState('both', CHARACTER_STATES.DEFEAT);
      return;
    }
    const loserSlot = getOpponentSlot(winnerSlot);
    game.setCharacterState(winnerSlot, CHARACTER_STATES.VICTORY);
    game.setCharacterState(loserSlot, CHARACTER_STATES.DEFEAT);
  }

  _syncCharactersForTurn(match) {
    const game = this.getGame();
    if (!game || !match) return;
    const active = match.activeTurn;
    const waiting = getOpponentSlot(active);
    game.setActiveTurn(active);
    game.setCharacterState(active, CHARACTER_STATES.READY);
    game.setCharacterState(
      waiting,
      match.players?.[waiting]?.isDefending ? CHARACTER_STATES.READY : CHARACTER_STATES.IDLE
    );
  }

  // -------------------------------------------------------------------------
  // Disconnect / Reconnect Presence Helpers
  // -------------------------------------------------------------------------

  async _registerDisconnectHandler(matchId, role, ctx) {
    const { ref, onDisconnect, serverTimestamp } = ctx.sdk;
    if (this._disconnectHandle) {
      try {
        await this._disconnectHandle.cancel();
      } catch {
        // Ignore
      }
    }
    const playerRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${matchId}/players/${role}`);
    const handle = onDisconnect(playerRef);
    await handle.update({
      connected: false,
      disconnectedAt: serverTimestamp(),
    });
    this._disconnectHandle = handle;
  }

  async _handleLocalReconnect() {
    if (!this.isActive || !this.matchId || !this.localRole) return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;

    const { ref, update } = ctx.sdk;
    try {
      await this._registerDisconnectHandler(this.matchId, this.localRole, ctx);
      await update(ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/players/${this.localRole}`), {
        connected: true,
        disconnectedAt: 0,
      });
    } catch {
      // Listener will report latest match status cleanly
    }
  }

  _startGraceTicker() {
    this._stopGraceTicker();
    this._graceTicker = setInterval(() => {
      if (!this.isActive || !this.matchData) return;
      const opponentRole = getOpponentSlot(this.localRole);
      const opp = this.matchData.players?.[opponentRole];
      if (opp && !opp.connected) {
        this._emit(this.lastEvent);
      }
    }, 1000);
  }

  _stopGraceTicker() {
    if (this._graceTicker) {
      clearInterval(this._graceTicker);
      this._graceTicker = null;
    }
  }

  // -------------------------------------------------------------------------
  // Snapshot Adapters (Reuses CombatUI & UIController cleanly!)
  // -------------------------------------------------------------------------

  _dbMatchToCombatState(match) {
    const p1 = match.players.player1;
    const p2 = match.players.player2;
    return {
      phase: dbStatusToCombatPhase(match.status),
      roundNumber: match.roundNumber,
      turnNumber: match.turnNumber,
      bestOfRounds: this.rules.bestOfRounds,
      winsRequired: this.rules.winsRequired,
      roundStarter: match.roundStarter,
      activeTurn: match.activeTurn,
      stagedActions: {
        player1: match.stagedActions?.player1 && match.stagedActions.player1 !== 'NONE'
          ? match.stagedActions.player1
          : null,
        player2: match.stagedActions?.player2 && match.stagedActions.player2 !== 'NONE'
          ? match.stagedActions.player2
          : null,
      },
      roundWinner: match.roundWinner === 'none' ? null : match.roundWinner,
      matchWinner: match.matchWinner === 'none' ? null : match.matchWinner,
      scores: {
        player1: match.scores?.player1 || 0,
        player2: match.scores?.player2 || 0,
      },
      players: {
        player1: {
          slot: 'player1',
          health: p1.health,
          maxHealth: p1.maxHealth,
          ammo: p1.ammo,
          maxAmmo: p1.maxAmmo,
          currentAction: p1.currentAction === 'NONE' ? null : p1.currentAction,
          hasLockedAction: Boolean(match.stagedActions?.player1 && match.stagedActions.player1 !== 'NONE'),
          isDefending: Boolean(p1.isDefending),
          isAlive: p1.health > 0,
          isDefeated: p1.health <= 0,
          isActiveTurn: match.activeTurn === 'player1',
        },
        player2: {
          slot: 'player2',
          health: p2.health,
          maxHealth: p2.maxHealth,
          ammo: p2.ammo,
          maxAmmo: p2.maxAmmo,
          currentAction: p2.currentAction === 'NONE' ? null : p2.currentAction,
          hasLockedAction: Boolean(match.stagedActions?.player2 && match.stagedActions.player2 !== 'NONE'),
          isDefending: Boolean(p2.isDefending),
          isAlive: p2.health > 0,
          isDefeated: p2.health <= 0,
          isActiveTurn: match.activeTurn === 'player2',
        },
      },
    };
  }

  _normalizeDbEvent(raw) {
    if (!raw) return null;
    return {
      seq: raw.seq,
      type: raw.type,
      outcome: raw.outcome === 'NONE' ? null : raw.outcome,
      p1Action: raw.p1Action === 'NONE' ? null : raw.p1Action,
      p2Action: raw.p2Action === 'NONE' ? null : raw.p2Action,
      actor: raw.actor === 'none' ? null : raw.actor,
      target: raw.target === 'none' ? null : raw.target,
      damageDealt: raw.damageDealt || 0,
      roundNumber: raw.roundNumber || 1,
      roundWinner: raw.roundWinner === 'none' ? null : raw.roundWinner,
      matchWinner: raw.matchWinner === 'none' ? null : raw.matchWinner,
      nextTurn: raw.nextTurn === 'none' ? null : raw.nextTurn,
    };
  }

  /**
   * CombatUI-compatible snapshot.
   */
  getSnapshot() {
    if (!this.matchData) return null;
    const combat = this._dbMatchToCombatState(this.matchData);
    return {
      ...combat,
      stagedActions: {
        player1: Boolean(combat.stagedActions.player1),
        player2: Boolean(combat.stagedActions.player2),
      },
      pendingAction: this.pendingAction,
      lastEvent: this.lastEvent,
      rules: this.rules,
      // Extra online metadata consumed by CombatUI & Arena HUD
      online: this.getOnlineMeta(),
    };
  }

  getOnlineMeta() {
    if (!this.isActive || !this.matchData) {
      return { isOnline: false };
    }
    const fbSnap = this.firebase.getStatusSnapshot();
    const opponentRole = getOpponentSlot(this.localRole);
    const me = this.matchData.players?.[this.localRole];
    const opp = this.matchData.players?.[opponentRole];
    const oppDisconnected = Boolean(opp && !opp.connected);
    const elapsedDisconnectedMs =
      oppDisconnected && opp.disconnectedAt > 0 ? Math.max(0, Date.now() - opp.disconnectedAt) : 0;
    const graceRemainingSec = oppDisconnected
      ? Math.max(0, Math.ceil((this.disconnectGraceMs - elapsedDisconnectedMs) / 1000))
      : 0;
    const canClaimForfeit =
      oppDisconnected &&
      graceRemainingSec === 0 &&
      this.matchData.status !== ONLINE_MATCH_STATUS.MATCH_OVER &&
      this.matchData.status !== ONLINE_MATCH_STATUS.ABANDONED;

    return {
      isOnline: true,
      matchId: this.matchId,
      roomCode: this.roomCode,
      localRole: this.localRole,
      isHost: this.localRole === 'player1',
      isMyTurn:
        this.matchData.status === ONLINE_MATCH_STATUS.ACTIVE &&
        this.matchData.activeTurn === this.localRole,
      isSubmitting: this._submittingSeq === this.matchData.actionSeq,
      connectionStatus: fbSnap.status,
      p1Name: this.matchData.players.player1.displayName,
      p2Name: this.matchData.players.player2.displayName,
      localConnected: Boolean(me?.connected && fbSnap.status === CONNECTION_STATES.CONNECTED),
      opponentConnected: Boolean(opp?.connected),
      graceRemainingSec,
      canClaimForfeit,
      status: this.matchData.status,
      abandoned: this.matchData.status === ONLINE_MATCH_STATUS.ABANDONED,
      rematchRequests: {
        player1: Boolean(this.matchData.rematchRequests?.player1),
        player2: Boolean(this.matchData.rematchRequests?.player2),
      },
      localRequestedRematch: Boolean(this.matchData.rematchRequests?.[this.localRole]),
      opponentRequestedRematch: Boolean(this.matchData.rematchRequests?.[opponentRole]),
    };
  }

  getFlowSnapshot() {
    const combatSnap = this.getSnapshot();
    if (!combatSnap) return null;
    const flowState =
      this.matchData.status === ONLINE_MATCH_STATUS.MATCH_OVER ||
      this.matchData.status === ONLINE_MATCH_STATUS.ABANDONED
        ? this.navigation.currentScreen === 'match-result'
          ? 'MATCH_RESULT'
          : 'ROUND_TRANSITION'
        : this.matchData.status === ONLINE_MATCH_STATUS.ROUND_OVER
          ? 'ROUND_TRANSITION'
          : 'PLAYER_TURN';

    const end = this.matchEndedAt || Date.now();
    return {
      flowState,
      isTransitionLocked: this.isTransitionLocked,
      showRoundOverlay: this.showRoundOverlay,
      durationMs: Math.max(0, end - this.matchStartedAt),
      totalTurnsPlayed: Math.floor((this.matchData.actionSeq || 0) / 2),
      combat: combatSnap,
      online: combatSnap.online,
    };
  }

  _emit(event) {
    if (typeof this.onUpdate === 'function' && this.isActive && this.matchData) {
      this.onUpdate(this.getFlowSnapshot(), event);
    }
  }
}
