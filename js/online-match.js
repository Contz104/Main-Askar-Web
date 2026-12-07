/**
 * MAIN ASKAR ONLINE — Real-Time Online 1v1 Match Manager
 *
 * Features (100% Firebase Spark Free Plan):
 * - Game Modes: BEST_OF_3 (3 HP, 1 Ammo, BO3) & REAL_LIFE (1 HP, 0 Ammo, Sudden Elimination)
 * - Firebase Presence Disconnection Detection (no automatic match termination on disconnect)
 * - Presence-Validated CLAIM VICTORY (`COMPLETED`, winner/loser synced, anti-duplicate, anti-flicker grace)
 * - Voluntary END GAME REQUEST (`PENDING` -> Accept [`ENDED_BY_AGREEMENT`, no winner] / Decline [continue] / Auto-Expiry / Requester Disconnect Cleanup)
 * - Synchronized 20-second Turn Timer (`turnDeadline` + `.info/serverTimeOffset`) + Automatic Valid Random Action
 * - Bilingual Turn Voice Alert integration ("Your Turn!" / "Giliran Awak!")
 * - Synchronized Character Action Animations (SHOOT, RELOAD, DEFEND, WAIT -> return to IDLE)
 */

import { DB_PATHS } from './firebase-config.js';
import { CONNECTION_STATES } from './firebase.js';
import { BGM_TRACKS } from './audio.js?v=0.10.0';
import { CHARACTER_STATES } from './character-config.js';
import {
  COMBAT_ACTION_ORDER,
  COMBAT_PHASES,
  GAME_MODES,
  getCombatActionDef,
  getOpponentSlot,
  getRulesForGameMode,
} from './combat-config.js';
import { validateCombatAction, commitCombatAction } from './combat-resolver.js';

export const ONLINE_MATCH_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  ROUND_OVER: 'ROUND_OVER',
  MATCH_OVER: 'MATCH_OVER',
  COMPLETED: 'COMPLETED',
  ENDED_BY_AGREEMENT: 'ENDED_BY_AGREEMENT',
});

export const END_REQUEST_STATUS = Object.freeze({
  NONE: 'NONE',
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  DECLINED: 'DECLINED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
});

const DEFAULT_TURN_DURATION_MS = 20000; // 20 seconds per turn
const DEFAULT_CLAIM_GRACE_MS = 3000; // 3s anti-flicker grace so brief temporary blips don't trigger false claims
const DEFAULT_END_REQUEST_EXPIRY_MS = 30000; // 30s expiry for pending End Game Requests
const ROUND_OVERLAY_DELAY_MS = 1700;
const MATCH_RESULT_DELAY_MS = 2400;
const ACTION_ANIM_DURATION_MS = 780;

function createEmptyEndGameRequest() {
  return {
    id: 'none',
    status: END_REQUEST_STATUS.NONE,
    requestedBy: 'none',
    requestedByUid: '',
    requestedByName: '',
    createdAt: 0,
    expiresAt: 0,
    respondedBy: 'none',
    respondedAt: 0,
  };
}

function isTerminalStatus(status) {
  return (
    status === ONLINE_MATCH_STATUS.MATCH_OVER ||
    status === ONLINE_MATCH_STATUS.COMPLETED ||
    status === ONLINE_MATCH_STATUS.ENDED_BY_AGREEMENT
  );
}

function dbStatusToCombatPhase(status) {
  if (status === ONLINE_MATCH_STATUS.ROUND_OVER) return COMBAT_PHASES.ROUND_OVER;
  if (isTerminalStatus(status)) return COMBAT_PHASES.MATCH_OVER;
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
   *   turnAlert?: import('./turn-alert.js').TurnAlertManager,
   *   getGame: () => import('./game.js').Game | null,
   *   navigation: import('./navigation.js').NavigationManager,
   *   audioManager: import('./audio.js').AudioManager,
   *   onUpdate?: (snapshot: object, event: object | null) => void,
   *   turnDurationMs?: number,
   *   claimGraceMs?: number,
   *   endRequestExpiryMs?: number,
   * }} deps
   */
  constructor({
    firebaseService,
    gestureState,
    turnAlert = null,
    getGame,
    navigation,
    audioManager,
    onUpdate,
    turnDurationMs = DEFAULT_TURN_DURATION_MS,
    claimGraceMs = DEFAULT_CLAIM_GRACE_MS,
    endRequestExpiryMs = DEFAULT_END_REQUEST_EXPIRY_MS,
  }) {
    this.firebase = firebaseService;
    this.gestureState = gestureState;
    this.turnAlert = turnAlert;
    this.getGame = getGame;
    this.navigation = navigation;
    this.audio = audioManager;
    this.onUpdate = onUpdate || null;

    this.rules = getRulesForGameMode(GAME_MODES.BEST_OF_3);
    this.turnDurationMs = turnDurationMs;
    this.claimGraceMs = claimGraceMs;
    this.endRequestExpiryMs = endRequestExpiryMs;

    this.isActive = false;
    this.matchId = null;
    this.roomCode = null;
    this.gameMode = GAME_MODES.BEST_OF_3;
    this.localRole = null; // 'player1' | 'player2'
    this.matchData = null;

    this.pendingAction = null;
    this.lastEvent = null;
    this.showRoundOverlay = false;
    this.isTransitionLocked = false;
    this.matchStartedAt = 0;
    this.matchEndedAt = 0;

    this._serverTimeOffsetMs = 0;
    this._offsetUnsubscribe = null;
    this._matchUnsubscribe = null;
    this._oppPresenceUnsubscribe = null;
    this._opponentPresence = null;
    this._disconnectHandle = null;
    this._enteringMatchId = null;
    this._enterPromise = null;
    this._submittingSeq = null;
    this._awaitingOwnActionWrite = false;
    this._resolvingTurnKey = null;
    this._claimingVictory = false;
    this._handlingEndReqAction = false;
    this._autoSubmittedKeys = new Set();
    this._lastProcessedEventSeq = -1;
    this._lastRematchCount = 0;
    this._wasTemporarilyOffline = false;
    this._isPlayingActionAnim = false;
    this._endRequestNotice = null;
    this._endRequestNoticeTimer = null;
    this._lastEndRequestSig = null;
    this._lastCountdownWarnKey = null;
    this._lastOpponentConnected = true;
    this._timers = new Set();
    this._matchTicker = null;

    // Remove any legacy reconnection session key from older versions
    try {
      window.localStorage.removeItem('mainAskarOnline.activeOnlineMatch.v1');
    } catch {
      // Ignore
    }

    // Monitor local Firebase connection state for temporary network hiccups on the same open page
    this.firebase.onStatusChange((snap) => {
      if (!this.isActive || !this.matchId || !this.localRole) return;
      if (snap.status === CONNECTION_STATES.CONNECTED && this._wasTemporarilyOffline) {
        this._wasTemporarilyOffline = false;
        this._restoreLocalPresenceInMatch();
      } else if (
        snap.status === CONNECTION_STATES.DISCONNECTED ||
        snap.status === CONNECTION_STATES.CONNECTION_ERROR
      ) {
        this._wasTemporarilyOffline = true;
      }
      this._emit(this.lastEvent);
    });
  }

  getServerNow() {
    return Date.now() + (this._serverTimeOffsetMs || 0);
  }

  _attachServerOffsetListener() {
    if (this._offsetUnsubscribe) return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;
    const { ref, onValue } = ctx.sdk;
    this._offsetUnsubscribe = onValue(ref(ctx.db, '.info/serverTimeOffset'), (snap) => {
      const val = snap.val();
      if (typeof val === 'number' && Number.isFinite(val)) {
        this._serverTimeOffsetMs = val;
      }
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
    if (this._endRequestNoticeTimer) {
      clearTimeout(this._endRequestNoticeTimer);
      this._endRequestNoticeTimer = null;
    }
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

  _setTransientEndRequestNotice(code, extra = {}) {
    if (this._endRequestNoticeTimer) {
      clearTimeout(this._endRequestNoticeTimer);
      this._endRequestNoticeTimer = null;
    }
    this._endRequestNotice = { code, ...extra, at: Date.now() };
    this._endRequestNoticeTimer = setTimeout(() => {
      this._endRequestNotice = null;
      this._endRequestNoticeTimer = null;
      this._emit(this.lastEvent);
    }, 4500);
  }

  // -------------------------------------------------------------------------
  // Match Initialization & Live Entry
  // -------------------------------------------------------------------------

  /**
   * Host-only: create an initial authoritative match node in `/matches/{matchId}`.
   */
  async initializeMatchFromRoom(roomCode, room, options = {}) {
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED', message: 'Not connected to Firebase.' };
    }
    this._attachServerOffsetListener();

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

    const modeId =
      room.gameMode === GAME_MODES.REAL_LIFE ? GAME_MODES.REAL_LIFE : GAME_MODES.BEST_OF_3;
    const modeRules = getRulesForGameMode(modeId);
    const turnMs =
      Number(options.turnDurationMs) >= 3000 ? Number(options.turnDurationMs) : this.turnDurationMs;

    const now = this.getServerNow();
    const matchId = `M_${roomCode}_${Date.now()}`;
    const starter = modeRules.firstRoundStarter;

    const initialMatch = {
      roomCode,
      hostId: p1.uid,
      gameMode: modeId,
      status: ONLINE_MATCH_STATUS.ACTIVE,
      roundNumber: 1,
      turnNumber: 1,
      actionSeq: 0,
      currentTurnKey: 'a0',
      turnDeadline: now + turnMs,
      turnDurationMs: turnMs,
      roundStarter: starter,
      activeTurn: starter,
      roundWinner: 'none',
      matchWinner: 'none',
      matchLoser: 'none',
      winReason: 'NONE',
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
          health: modeRules.startingHealth,
          maxHealth: modeRules.maxHealth,
          ammo: modeRules.startingAmmo,
          maxAmmo: modeRules.maxAmmo,
          isDefending: false,
          currentAction: 'NONE',
          connected: true,
          disconnectedAt: 0,
        },
        player2: {
          uid: p2.uid,
          displayName: p2.displayName,
          health: modeRules.startingHealth,
          maxHealth: modeRules.maxHealth,
          ammo: modeRules.startingAmmo,
          maxAmmo: modeRules.maxAmmo,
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
      endGameRequest: createEmptyEndGameRequest(),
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
        autoRandom: false,
      },
    };

    try {
      const { ref, set } = ctx.sdk;
      await set(ref(ctx.db, `${DB_PATHS.MATCHES}/${matchId}`), initialMatch);
      return { ok: true, matchId, gameMode: modeId, match: initialMatch };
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
   * Enter a newly started live online match.
   */
  async enterMatch(matchId) {
    if (!matchId) return { ok: false, code: 'INVALID_MATCH_ID' };
    if (this.isActive && this.matchId === matchId) {
      return { ok: true, matchId, alreadyActive: true };
    }
    if (this._enteringMatchId === matchId && this._enterPromise) {
      return this._enterPromise;
    }

    this._enteringMatchId = matchId;
    this._enterPromise = this._enterMatchInternal(matchId).finally(() => {
      if (this._enteringMatchId === matchId) {
        this._enteringMatchId = null;
        this._enterPromise = null;
      }
    });
    return this._enterPromise;
  }

  async _enterMatchInternal(matchId) {
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED' };
    }

    await this.leaveMatch({ silent: true });
    this._attachServerOffsetListener();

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

    const modeId =
      data.gameMode === GAME_MODES.REAL_LIFE ? GAME_MODES.REAL_LIFE : GAME_MODES.BEST_OF_3;
    const opponentRole = getOpponentSlot(role);
    const oppUid = data.players?.[opponentRole]?.uid || null;

    this.isActive = true;
    this.matchId = matchId;
    this.roomCode = data.roomCode;
    this.gameMode = modeId;
    this.rules = getRulesForGameMode(modeId);
    this.localRole = role;
    this.matchData = data;
    this.pendingAction = null;
    this.showRoundOverlay = data.status === ONLINE_MATCH_STATUS.ROUND_OVER;
    this.isTransitionLocked = false;
    this.matchStartedAt = data.createdAt || Date.now();
    this.matchEndedAt = 0;
    this._submittingSeq = null;
    this._awaitingOwnActionWrite = false;
    this._resolvingTurnKey = null;
    this._claimingVictory = false;
    this._handlingEndReqAction = false;
    this._autoSubmittedKeys.clear();
    this._lastProcessedEventSeq = typeof data.lastEvent?.seq === 'number' ? data.lastEvent.seq : -1;
    this._lastRematchCount = data.rematchCount || 0;
    this._wasTemporarilyOffline = false;
    this._isPlayingActionAnim = false;
    this._endRequestNotice = null;
    this._lastEndRequestSig = null;
    this._lastCountdownWarnKey = null;
    this._lastOpponentConnected = true;
    this._opponentPresence = { online: true, currentRoomId: data.roomCode };
    this.getGame()?.clearVfx?.();

    this.turnAlert?.resetSession();
    this._clearArenaGestures();

    // Register Firebase presence & onDisconnect handlers so disconnect is detected authoritatively
    await this._registerDisconnectHandler(matchId, role, ctx);
    await this.firebase.updatePresence(true, data.roomCode).catch(() => {});

    if (!data.players[role]?.connected || data.players[role]?.disconnectedAt !== 0) {
      await update(ref(ctx.db, `${DB_PATHS.MATCHES}/${matchId}/players/${role}`), {
        connected: true,
        disconnectedAt: 0,
      }).catch(() => {});
    }

    this.firebase.writePlayerData({ status: 'in_match' }).catch(() => {});

    // Listen to opponent's Firebase presence node directly (`presence/{oppUid}`)
    if (oppUid) {
      const oppPresRef = ref(ctx.db, `${DB_PATHS.PRESENCE}/${oppUid}`);
      this._oppPresenceUnsubscribe = onValue(
        oppPresRef,
        (presSnap) => {
          if (!this.isActive || this.matchId !== matchId) return;
          this._opponentPresence = presSnap.exists() ? presSnap.val() : null;
          this._emit(this.lastEvent);
        },
        () => {}
      );
    }

    // Start 250ms ticker for synchronized 20s turn timer, Claim Victory grace, & End Request expiry
    this._startMatchTicker();

    if (this.navigation.currentScreen !== 'arena') {
      this.navigation.goTo('arena');
    }

    // Immediately sync UI, turn timer & turn voice alert from initial match snapshot
    this._handleMatchSnapshot(data);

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

    return { ok: true, matchId, role, gameMode: modeId };
  }

  /**
   * Leave the match locally and mark this player disconnected in Firebase (if still active)
   * while clearing room presence so the opponent can detect disconnection cleanly.
   */
  async leaveMatch({ silent = false } = {}) {
    this._clearAllTimers();
    this._stopMatchTicker();
    this._clearArenaGestures();

    if (this._matchUnsubscribe) {
      try {
        this._matchUnsubscribe();
      } catch {
        // Ignore
      }
      this._matchUnsubscribe = null;
    }

    if (this._oppPresenceUnsubscribe) {
      try {
        this._oppPresenceUnsubscribe();
      } catch {
        // Ignore
      }
      this._oppPresenceUnsubscribe = null;
    }

    const wasActive = this.isActive;
    const oldMatchId = this.matchId;
    const oldRole = this.localRole;

    // Reset active flags SYNCHRONOUSLY before any await so navigation & listeners update immediately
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
    this._claimingVictory = false;
    this._handlingEndReqAction = false;
    this._isPlayingActionAnim = false;
    this._opponentPresence = null;
    this._endRequestNotice = null;
    this._lastEndRequestSig = null;
    this._lastCountdownWarnKey = null;
    this._lastOpponentConnected = true;
    this.getGame()?.setCountdownWarning?.(false);
    this.getGame()?.clearVfx?.();

    const disconnectHandle = this._disconnectHandle;
    this._disconnectHandle = null;
    if (disconnectHandle) {
      try {
        await disconnectHandle.cancel();
      } catch {
        // Ignore
      }
    }

    if (wasActive && oldMatchId && oldRole) {
      const ctx = this.firebase.getDatabaseContext();
      if (ctx.ok) {
        const { ref, update } = ctx.sdk;
        update(ref(ctx.db, `${DB_PATHS.MATCHES}/${oldMatchId}/players/${oldRole}`), {
          connected: false,
          disconnectedAt: this.getServerNow(),
        }).catch(() => {});
        this.firebase.updatePresence(true, null).catch(() => {});
        this.firebase.writePlayerData({ status: 'idle' }).catch(() => {});
      }
    }

    if (!silent) {
      this._emit(null);
    }
    return { ok: true };
  }

  // -------------------------------------------------------------------------
  // Action Validation, Manual Submission & Automatic Valid Random Action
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

  pickValidRandomAction(playerSlot) {
    if (!this.matchData) return null;
    const combatState = this._dbMatchToCombatState(this.matchData);
    const validActions = COMBAT_ACTION_ORDER.filter(
      (act) => validateCombatAction(combatState, playerSlot, act, this.rules).ok
    );
    if (validActions.length === 0) return null;

    let idx = 0;
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      idx = buf[0] % validActions.length;
    } else {
      idx = Math.floor(Math.random() * validActions.length);
    }
    return validActions[idx];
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

  async confirmAction(explicitSlot = null, { overrideAction = null, autoRandom = false } = {}) {
    if (!this.isActive || !this.matchData) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }

    const slot = explicitSlot || this.localRole;
    if (slot !== this.localRole || this.matchData.activeTurn !== this.localRole) {
      const rejectEvent = {
        type: 'ACTION_REJECTED',
        actor: slot,
        action: overrideAction || this.pendingAction,
        reason: 'NOT_YOUR_TURN',
      };
      this.lastEvent = rejectEvent;
      this._emit(rejectEvent);
      return { ok: false, reason: 'NOT_YOUR_TURN' };
    }

    const actionToSubmit = overrideAction || this.pendingAction;
    if (!actionToSubmit) {
      return { ok: false, reason: 'NO_ACTION_SELECTED' };
    }

    if (this._submittingSeq === this.matchData.actionSeq) {
      return { ok: false, reason: 'DUPLICATE_SUBMISSION' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, reason: 'NOT_CONNECTED' };
    }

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
        autoRandom: Boolean(autoRandom),
        submittedAt: this.getServerNow(),
      });
      this._awaitingOwnActionWrite = false;

      if (this.localRole === 'player1' && this.matchData?.currentTurnKey === turnKey) {
        this._hostResolvePendingAction(turnKey);
      }
      return { ok: true, seq, action: actionToSubmit, autoRandom: Boolean(autoRandom) };
    } catch (err) {
      this._awaitingOwnActionWrite = false;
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

  // -------------------------------------------------------------------------
  // Presence-Validated CLAIM VICTORY (Single Atomic Winner Claim)
  // -------------------------------------------------------------------------

  _isOpponentConfirmedDisconnected(match, now = this.getServerNow()) {
    if (!match || !this.localRole) {
      return { disconnected: false, graceMet: false, graceRemainingSec: 0 };
    }
    const opponentRole = getOpponentSlot(this.localRole);
    const opp = match.players?.[opponentRole];
    const matchPlayerDisconnected = Boolean(opp && opp.connected === false && opp.disconnectedAt > 0);
    const presenceConfirmsOffline =
      !this._opponentPresence ||
      this._opponentPresence.online !== true ||
      this._opponentPresence.currentRoomId !== match.roomCode;

    const disconnected = matchPlayerDisconnected && presenceConfirmsOffline;
    if (!disconnected) {
      return { disconnected: false, graceMet: false, graceRemainingSec: 0 };
    }

    const elapsedMs = Math.max(0, now - opp.disconnectedAt);
    const graceRemainingMs = Math.max(0, this.claimGraceMs - elapsedMs);
    return {
      disconnected: true,
      graceMet: elapsedMs >= this.claimGraceMs,
      graceRemainingSec: Math.ceil(graceRemainingMs / 1000),
    };
  }

  /**
   * Claim Victory when the opponent has genuinely disconnected (confirmed by Firebase presence).
   * Atomically sets `status = 'COMPLETED'`, `matchWinner = localRole`, `matchLoser = opponentRole`.
   * Rejects if opponent is online, local player is offline, or a claim/result already exists.
   */
  async claimVictory() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    if (this._claimingVictory) {
      return { ok: false, reason: 'CLAIM_IN_PROGRESS' };
    }
    if (
      this.matchData.status !== ONLINE_MATCH_STATUS.ACTIVE &&
      this.matchData.status !== ONLINE_MATCH_STATUS.ROUND_OVER
    ) {
      return { ok: false, reason: 'MATCH_ALREADY_FINALIZED' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, reason: 'NOT_CONNECTED' };
    }

    const me = this.matchData.players?.[this.localRole];
    if (!me?.connected) {
      return { ok: false, reason: 'LOCAL_DISCONNECTED' };
    }

    const discCheck = this._isOpponentConfirmedDisconnected(this.matchData);
    if (!discCheck.disconnected) {
      return { ok: false, reason: 'OPPONENT_ONLINE' };
    }
    if (!discCheck.graceMet) {
      return { ok: false, reason: 'GRACE_PERIOD_ACTIVE', remainingSec: discCheck.graceRemainingSec };
    }

    const opponentRole = getOpponentSlot(this.localRole);
    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    this._claimingVictory = true;
    try {
      let abortReason = null;
      const tx = await runTransaction(matchRef, (cur) => {
        if (!cur) return cur;
        if (
          cur.status !== ONLINE_MATCH_STATUS.ACTIVE &&
          cur.status !== ONLINE_MATCH_STATUS.ROUND_OVER
        ) {
          abortReason = 'MATCH_ALREADY_FINALIZED';
          return; // abort transaction
        }
        if (cur.victoryClaim) {
          abortReason = 'DUPLICATE_CLAIM';
          return;
        }
        const curMe = cur.players?.[this.localRole];
        const curOpp = cur.players?.[opponentRole];
        if (!curMe?.connected) {
          abortReason = 'LOCAL_DISCONNECTED';
          return;
        }
        if (!curOpp || curOpp.connected !== false || !(curOpp.disconnectedAt > 0)) {
          abortReason = 'OPPONENT_ONLINE';
          return;
        }

        const now = this.getServerNow();
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;
        const clearedReq =
          cur.endGameRequest?.status === END_REQUEST_STATUS.PENDING
            ? {
                ...cur.endGameRequest,
                status: END_REQUEST_STATUS.CANCELLED,
                respondedBy: this.localRole,
                respondedAt: now,
              }
            : cur.endGameRequest || createEmptyEndGameRequest();

        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.COMPLETED,
          matchWinner: this.localRole,
          matchLoser: opponentRole,
          winReason: 'OPPONENT_DISCONNECTED',
          victoryClaim: {
            claimedBy: this.localRole,
            claimedByUid: ctx.uid,
            claimedAt: now,
          },
          endGameRequest: clearedReq,
          updatedAt: now,
          lastEvent: {
            seq: nextEvtSeq,
            type: 'VICTORY_CLAIMED',
            outcome: 'OPPONENT_DISCONNECTED',
            p1Action: 'NONE',
            p2Action: 'NONE',
            actor: this.localRole,
            target: opponentRole,
            damageDealt: 0,
            roundNumber: cur.roundNumber,
            roundWinner: 'none',
            matchWinner: this.localRole,
            nextTurn: 'none',
            autoRandom: false,
          },
        };
      });

      if (!tx.committed) {
        return { ok: false, reason: abortReason || 'CLAIM_ABORTED' };
      }
      return {
        ok: true,
        status: ONLINE_MATCH_STATUS.COMPLETED,
        matchWinner: this.localRole,
        matchLoser: opponentRole,
      };
    } catch (err) {
      const isDenied = String(err?.code || err?.message || '').includes('PERMISSION_DENIED');
      return {
        ok: false,
        reason: isDenied ? 'RULE_REJECTED' : err?.message || 'CLAIM_FAILED',
      };
    } finally {
      this._claimingVictory = false;
    }
  }

  // -------------------------------------------------------------------------
  // Voluntary END GAME REQUEST (Request, Accept, Decline, Auto-Expire, Disconnect Safe)
  // -------------------------------------------------------------------------

  /**
   * Request ending the current match voluntarily.
   * Only ONE active pending request may exist at a time; prevents duplicate requests.
   */
  async requestEndGame({ expiresInMs = null } = {}) {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    if (
      this.matchData.status !== ONLINE_MATCH_STATUS.ACTIVE &&
      this.matchData.status !== ONLINE_MATCH_STATUS.ROUND_OVER
    ) {
      return { ok: false, reason: 'MATCH_ALREADY_FINALIZED' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    const opponentRole = getOpponentSlot(this.localRole);
    if (!this.matchData.players?.[opponentRole]?.connected) {
      return { ok: false, reason: 'OPPONENT_DISCONNECTED' };
    }

    const durationMs =
      Number(expiresInMs) >= 2000 && Number(expiresInMs) <= 60000
        ? Number(expiresInMs)
        : this.endRequestExpiryMs;

    const { ref, runTransaction } = ctx.sdk;
    const reqRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/endGameRequest`);
    const myName = this.matchData.players?.[this.localRole]?.displayName || this.localRole;

    this._handlingEndReqAction = true;
    try {
      let abortReason = null;
      const tx = await runTransaction(reqRef, (cur) => {
        const now = this.getServerNow();
        if (cur && cur.status === END_REQUEST_STATUS.PENDING && cur.expiresAt > now) {
          abortReason = 'DUPLICATE_REQUEST';
          return; // abort: a valid pending request already exists
        }
        return {
          id: `egr_${Date.now()}_${this.localRole}`,
          status: END_REQUEST_STATUS.PENDING,
          requestedBy: this.localRole,
          requestedByUid: ctx.uid,
          requestedByName: String(myName).slice(0, 24),
          createdAt: now,
          expiresAt: now + durationMs,
          respondedBy: 'none',
          respondedAt: 0,
        };
      });

      if (!tx.committed) {
        return { ok: false, reason: abortReason || 'REQUEST_ABORTED' };
      }
      return { ok: true, request: tx.snapshot.val() };
    } catch (err) {
      const isDenied = String(err?.code || err?.message || '').includes('PERMISSION_DENIED');
      return { ok: false, reason: isDenied ? 'RULE_REJECTED' : err?.message || 'REQUEST_FAILED' };
    } finally {
      this._handlingEndReqAction = false;
    }
  }

  /**
   * Accept an incoming End Game Request from the opponent.
   * Atomically ends the match as `ENDED_BY_AGREEMENT` with NO winner awarded.
   */
  async acceptEndGameRequest() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    const req = this.matchData.endGameRequest;
    if (!req || req.status !== END_REQUEST_STATUS.PENDING) {
      return { ok: false, reason: 'NO_PENDING_REQUEST' };
    }
    if (req.requestedBy === this.localRole) {
      return { ok: false, reason: 'CANNOT_SELF_ACCEPT' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    this._handlingEndReqAction = true;
    try {
      let abortReason = null;
      const tx = await runTransaction(matchRef, (cur) => {
        if (!cur) return cur;
        if (
          cur.status !== ONLINE_MATCH_STATUS.ACTIVE &&
          cur.status !== ONLINE_MATCH_STATUS.ROUND_OVER
        ) {
          abortReason = 'MATCH_ALREADY_FINALIZED';
          return;
        }
        const curReq = cur.endGameRequest;
        const now = this.getServerNow();
        if (!curReq || curReq.status !== END_REQUEST_STATUS.PENDING) {
          abortReason = 'NO_PENDING_REQUEST';
          return;
        }
        if (curReq.requestedBy === this.localRole) {
          abortReason = 'CANNOT_SELF_ACCEPT';
          return;
        }
        if (curReq.expiresAt <= now) {
          abortReason = 'REQUEST_EXPIRED';
          return;
        }
        if (!cur.players?.[curReq.requestedBy]?.connected) {
          abortReason = 'REQUESTER_DISCONNECTED';
          return;
        }

        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;
        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.ENDED_BY_AGREEMENT,
          matchWinner: 'none',
          matchLoser: 'none',
          winReason: 'ENDED_BY_AGREEMENT',
          updatedAt: now,
          endGameRequest: {
            ...curReq,
            status: END_REQUEST_STATUS.ACCEPTED,
            respondedBy: this.localRole,
            respondedAt: now,
          },
          lastEvent: {
            seq: nextEvtSeq,
            type: 'ENDED_BY_AGREEMENT',
            outcome: 'ENDED_BY_AGREEMENT',
            p1Action: 'NONE',
            p2Action: 'NONE',
            actor: this.localRole,
            target: curReq.requestedBy,
            damageDealt: 0,
            roundNumber: cur.roundNumber,
            roundWinner: 'none',
            matchWinner: 'none',
            nextTurn: 'none',
            autoRandom: false,
          },
        };
      });

      if (!tx.committed) {
        return { ok: false, reason: abortReason || 'ACCEPT_ABORTED' };
      }
      return { ok: true, status: ONLINE_MATCH_STATUS.ENDED_BY_AGREEMENT };
    } catch (err) {
      const isDenied = String(err?.code || err?.message || '').includes('PERMISSION_DENIED');
      return { ok: false, reason: isDenied ? 'RULE_REJECTED' : err?.message || 'ACCEPT_FAILED' };
    } finally {
      this._handlingEndReqAction = false;
    }
  }

  /**
   * Decline an incoming End Game Request from the opponent.
   * The match continues normally.
   */
  async declineEndGameRequest() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    const req = this.matchData.endGameRequest;
    if (!req || req.status !== END_REQUEST_STATUS.PENDING) {
      return { ok: false, reason: 'NO_PENDING_REQUEST' };
    }
    if (req.requestedBy === this.localRole) {
      return { ok: false, reason: 'CANNOT_SELF_DECLINE' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    const { ref, runTransaction } = ctx.sdk;
    const reqRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/endGameRequest`);

    this._handlingEndReqAction = true;
    try {
      let abortReason = null;
      const tx = await runTransaction(reqRef, (cur) => {
        if (!cur || cur.status !== END_REQUEST_STATUS.PENDING) {
          abortReason = 'NO_PENDING_REQUEST';
          return;
        }
        if (cur.requestedBy === this.localRole) {
          abortReason = 'CANNOT_SELF_DECLINE';
          return;
        }
        return {
          ...cur,
          status: END_REQUEST_STATUS.DECLINED,
          respondedBy: this.localRole,
          respondedAt: this.getServerNow(),
        };
      });

      if (!tx.committed) {
        return { ok: false, reason: abortReason || 'DECLINE_ABORTED' };
      }
      return { ok: true, status: END_REQUEST_STATUS.DECLINED };
    } catch (err) {
      const isDenied = String(err?.code || err?.message || '').includes('PERMISSION_DENIED');
      return { ok: false, reason: isDenied ? 'RULE_REJECTED' : err?.message || 'DECLINE_FAILED' };
    } finally {
      this._handlingEndReqAction = false;
    }
  }

  async _clearExpiredOrDisconnectedEndRequest(targetStatus) {
    if (!this.isActive || !this.matchData || this._handlingEndReqAction) return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;

    const { ref, runTransaction } = ctx.sdk;
    const reqRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/endGameRequest`);
    this._handlingEndReqAction = true;
    try {
      await runTransaction(reqRef, (cur) => {
        if (!cur || cur.status !== END_REQUEST_STATUS.PENDING) return;
        const now = this.getServerNow();
        if (targetStatus === END_REQUEST_STATUS.EXPIRED && cur.expiresAt > now) {
          return;
        }
        return {
          ...cur,
          status: targetStatus,
          respondedBy: this.localRole || 'none',
          respondedAt: now,
        };
      });
    } catch {
      // Ignore concurrent cleanup
    } finally {
      this._handlingEndReqAction = false;
    }
  }

  // -------------------------------------------------------------------------
  // Round Progression & Normal Match-Over Mutual Rematch
  // -------------------------------------------------------------------------

  async startNextRound() {
    if (!this.isActive || !this.matchData) return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    if (this.localRole !== 'player1') return { ok: false, reason: 'HOST_ONLY' };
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
        const modeRules = getRulesForGameMode(cur.gameMode);
        const nextRound = (cur.roundNumber || 1) + 1;
        const first = modeRules.firstRoundStarter;
        const starter = modeRules.alternateRoundStarter
          ? nextRound % 2 === 1
            ? first
            : getOpponentSlot(first)
          : first;
        const now = this.getServerNow();
        const turnMs = cur.turnDurationMs || this.turnDurationMs;
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;

        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.ACTIVE,
          roundNumber: nextRound,
          turnNumber: 1,
          turnDeadline: now + turnMs,
          roundStarter: starter,
          activeTurn: starter,
          roundWinner: 'none',
          updatedAt: now,
          stagedActions: { player1: 'NONE', player2: 'NONE' },
          players: {
            player1: {
              ...cur.players.player1,
              health: modeRules.startingHealth,
              ammo: modeRules.startingAmmo,
              isDefending: false,
              currentAction: 'NONE',
            },
            player2: {
              ...cur.players.player2,
              health: modeRules.startingHealth,
              ammo: modeRules.startingAmmo,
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
            autoRandom: false,
          },
        };
      });
      return { ok: Boolean(tx.committed) };
    } catch (err) {
      return { ok: false, reason: err?.message || 'NEXT_ROUND_FAILED' };
    }
  }

  async requestRematch() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    if (this.matchData.status !== ONLINE_MATCH_STATUS.MATCH_OVER) {
      return { ok: false, reason: 'REMATCH_NOT_AVAILABLE' };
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

  // -------------------------------------------------------------------------
  // Authoritative Snapshot Handling & Host Transaction Resolution
  // -------------------------------------------------------------------------

  _handleMatchSnapshot(match) {
    const prevRematchCount = this._lastRematchCount;
    this.matchData = match;
    const modeId =
      match.gameMode === GAME_MODES.REAL_LIFE ? GAME_MODES.REAL_LIFE : GAME_MODES.BEST_OF_3;
    this.gameMode = modeId;
    this.rules = getRulesForGameMode(modeId);

    // Release submission lock once actionSeq advances
    if (this._submittingSeq !== null && match.actionSeq > this._submittingSeq) {
      this._submittingSeq = null;
    }

    // Track End Game Request status transitions for clean user feedback notices
    const req = match.endGameRequest;
    if (req && req.id && req.id !== 'none') {
      const sig = `${req.id}:${req.status}`;
      if (sig !== this._lastEndRequestSig) {
        this._lastEndRequestSig = sig;
        if (req.status === END_REQUEST_STATUS.DECLINED) {
          const oppName =
            req.respondedBy === 'player1'
              ? match.players.player1.displayName
              : match.players.player2.displayName;
          this._setTransientEndRequestNotice('DECLINED', { responderName: oppName });
          this.audio?.playSfx('uiBack');
        } else if (req.status === END_REQUEST_STATUS.EXPIRED) {
          this._setTransientEndRequestNotice('EXPIRED');
        } else if (req.status === END_REQUEST_STATUS.CANCELLED) {
          this._setTransientEndRequestNotice('CANCELLED');
        } else if (req.status === END_REQUEST_STATUS.PENDING && req.requestedBy !== this.localRole) {
          this.audio?.playSfx('endRequest');
        }
      }
    }

    // Play disconnect alert SFX once if opponent transitions from online -> disconnected
    const oppRoleNow = getOpponentSlot(this.localRole);
    const oppNowOnline = Boolean(match.players?.[oppRoleNow]?.connected);
    if (this._lastOpponentConnected && !oppNowOnline && !isTerminalStatus(match.status)) {
      this.audio?.playSfx('playerDisconnect');
    }
    this._lastOpponentConnected = oppNowOnline;

    // 1. Detect mutual Rematch start (from normal combat MATCH_OVER only)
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
      this._awaitingOwnActionWrite = false;
      this._resolvingTurnKey = null;
      this._autoSubmittedKeys.clear();
      this._isPlayingActionAnim = false;
      this._endRequestNotice = null;
      this._lastEndRequestSig = null;
      this.turnAlert?.resetSession();

      if (this.navigation.currentScreen !== 'arena') {
        this.navigation.goTo('arena');
      }
    }

    // 2. Host resolves pending verified turnAction
    if (
      this.localRole === 'player1' &&
      !this._awaitingOwnActionWrite &&
      match.status === ONLINE_MATCH_STATUS.ACTIVE &&
      match.turnActions &&
      match.turnActions[match.currentTurnKey]
    ) {
      this._hostResolvePendingAction(match.currentTurnKey);
    }

    // 3. Host executes Rematch if BOTH players agreed after normal MATCH_OVER
    if (
      this.localRole === 'player1' &&
      match.status === ONLINE_MATCH_STATUS.MATCH_OVER &&
      match.rematchRequests?.player1 === true &&
      match.rematchRequests?.player2 === true
    ) {
      this._hostExecuteRematch();
    }

    // 4. Process each authoritative event strictly ONCE (prevents repeated animations!)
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

    // 5. Bilingual Turn Alert + crisp turnNotify ping (plays ONCE per active turn for the local player)
    const isMyActiveTurn =
      match.status === ONLINE_MATCH_STATUS.ACTIVE &&
      match.activeTurn === this.localRole &&
      this._submittingSeq !== match.actionSeq;
    if (isMyActiveTurn) {
      const alertTurnKey = `${this.matchId}:${match.rematchCount || 0}:${match.actionSeq}`;
      const alertRes = this.turnAlert?.notifyTurnIfNeeded({ turnKey: alertTurnKey, isMyTurn: true });
      if (alertRes?.played) {
        this.audio?.playSfx('turnNotify');
      }
    }

    // 6. Sync idle/ready stances when active (and NOT mid-action animation!)
    if (match.status === ONLINE_MATCH_STATUS.ACTIVE && !this._isPlayingActionAnim) {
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

        const modeRules = getRulesForGameMode(cur.gameMode);
        const combatState = this._dbMatchToCombatState(cur, modeRules);
        const result = commitCombatAction(combatState, entry.actor, entry.action, modeRules);
        if (!result.ok) {
          return cur;
        }

        const nextSeq = (cur.actionSeq || 0) + 1;
        const nextTurnKey = `a${nextSeq}`;
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;
        const now = this.getServerNow();
        const turnMs = cur.turnDurationMs || this.turnDurationMs;
        const ns = result.nextState;
        const ev = result.event;
        const nextStatus = combatPhaseToDbStatus(ns.phase);
        const winner = ns.matchWinner || 'none';
        const loser = winner === 'player1' ? 'player2' : winner === 'player2' ? 'player1' : 'none';
        const winReason = nextStatus === ONLINE_MATCH_STATUS.MATCH_OVER ? 'COMBAT' : 'NONE';

        return {
          ...cur,
          status: nextStatus,
          roundNumber: ns.roundNumber,
          turnNumber: ns.turnNumber,
          actionSeq: nextSeq,
          currentTurnKey: nextTurnKey,
          turnDeadline: now + turnMs,
          roundStarter: ns.roundStarter,
          activeTurn: ns.activeTurn,
          roundWinner: ns.roundWinner || 'none',
          matchWinner: winner,
          matchLoser: loser,
          winReason,
          updatedAt: now,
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
            autoRandom: Boolean(entry.autoRandom),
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
        if (!cur || cur.status !== ONLINE_MATCH_STATUS.MATCH_OVER) return cur;
        if (cur.rematchRequests?.player1 !== true || cur.rematchRequests?.player2 !== true) {
          return cur;
        }

        const modeRules = getRulesForGameMode(cur.gameMode);
        const now = this.getServerNow();
        const turnMs = cur.turnDurationMs || this.turnDurationMs;
        const starter = modeRules.firstRoundStarter;
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;

        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.ACTIVE,
          roundNumber: 1,
          turnNumber: 1,
          actionSeq: 0,
          currentTurnKey: 'a0',
          turnDeadline: now + turnMs,
          roundStarter: starter,
          activeTurn: starter,
          roundWinner: 'none',
          matchWinner: 'none',
          matchLoser: 'none',
          winReason: 'NONE',
          victoryClaim: null,
          rematchCount: (cur.rematchCount || 0) + 1,
          updatedAt: now,
          scores: { player1: 0, player2: 0 },
          stagedActions: { player1: 'NONE', player2: 'NONE' },
          turnActions: null,
          rematchRequests: { player1: false, player2: false },
          endGameRequest: createEmptyEndGameRequest(),
          players: {
            player1: {
              ...cur.players.player1,
              health: modeRules.startingHealth,
              ammo: modeRules.startingAmmo,
              isDefending: false,
              currentAction: 'NONE',
            },
            player2: {
              ...cur.players.player2,
              health: modeRules.startingHealth,
              ammo: modeRules.startingAmmo,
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
            autoRandom: false,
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
      this.getGame()?.clearVfx?.();
      this.getGame()?.setCountdownWarning?.(false);
      this.showRoundOverlay = false;
      this.isTransitionLocked = false;
      this._isPlayingActionAnim = false;
      this._syncCharactersForTurn(match);
      return;
    }

    if (event.type === 'TURN_RESOLVED') {
      // 1. Reveal BOTH players' confirmed hand gestures simultaneously!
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

      // 2. Phase 10 distinct action & impact SFX (never repeated on Firebase updates!)
      if (event.p1Action === 'SHOOT' || event.p2Action === 'SHOOT') {
        this.audio?.playSfx('shoot');
      } else if (event.p1Action === 'RELOAD' || event.p2Action === 'RELOAD') {
        this.audio?.playSfx('reload');
      } else if (event.p1Action === 'DEFEND' || event.p2Action === 'DEFEND') {
        this.audio?.playSfx('defend');
      }
      if (event.outcome === 'SHOT_BLOCKED') {
        setTimeout(() => this.audio?.playSfx('block'), 110);
      } else if (
        event.outcome === 'SHOT_HIT' ||
        event.outcome === 'SHOT_REDUCED' ||
        event.outcome === 'DOUBLE_HIT' ||
        event.outcome === 'DOUBLE_KO'
      ) {
        setTimeout(() => this.audio?.playSfx('damage'), 120);
      }

      // 3. Play synchronized Character Action Animations + Pixel VFX (SHOOT / RELOAD / DEFEND / WAIT -> IDLE)!
      const game = this.getGame();
      this._isPlayingActionAnim = true;
      const endsRoundOrMatch =
        match.status === ONLINE_MATCH_STATUS.ROUND_OVER ||
        isTerminalStatus(match.status);

      if (game?.playActionAnimations) {
        game.playActionAnimations({
          p1Action: event.p1Action,
          p2Action: event.p2Action,
          outcome: event.outcome,
          target: event.target,
          damageDealt: event.damageDealt,
          durationMs: ACTION_ANIM_DURATION_MS,
          returnToIdle: !endsRoundOrMatch,
          onComplete: () => {
            this._isPlayingActionAnim = false;
            if (this.isActive && this.matchData?.status === ONLINE_MATCH_STATUS.ACTIVE) {
              this._syncCharactersForTurn(this.matchData);
            }
          },
        });
      } else {
        this._isPlayingActionAnim = false;
      }

      if (match.status === ONLINE_MATCH_STATUS.ROUND_OVER) {
        this._clearAllTimers();
        this.isTransitionLocked = true;
        this.showRoundOverlay = false;
        this._schedule(() => {
          this._isPlayingActionAnim = false;
          this._playVictoryDefeatAnimations(match.roundWinner);
        }, 420);
        this._schedule(() => {
          if (!this.isActive || this.matchData?.status !== ONLINE_MATCH_STATUS.ROUND_OVER) return;
          this.isTransitionLocked = false;
          this.showRoundOverlay = true;
          this._emit(this.lastEvent);
        }, ROUND_OVERLAY_DELAY_MS);
      } else if (match.status === ONLINE_MATCH_STATUS.MATCH_OVER) {
        this._enterOnlineMatchOver(match, { delayAnimMs: 420 });
      }
      return;
    }

    if (
      event.type === 'VICTORY_CLAIMED' ||
      event.type === 'ENDED_BY_AGREEMENT' ||
      match.status === ONLINE_MATCH_STATUS.COMPLETED ||
      match.status === ONLINE_MATCH_STATUS.ENDED_BY_AGREEMENT
    ) {
      this._enterOnlineMatchOver(match, { delayAnimMs: 0, immediateResult: true });
    }
  }

  _enterOnlineMatchOver(match, { delayAnimMs = 0, immediateResult = false } = {}) {
    this._clearAllTimers();
    this.getGame()?.setCountdownWarning?.(false);
    this.matchEndedAt = Date.now();
    this.isTransitionLocked = !immediateResult;
    this.showRoundOverlay = false;

    const isAgreement = match.status === ONLINE_MATCH_STATUS.ENDED_BY_AGREEMENT;
    const localWon = Boolean(match.matchWinner && match.matchWinner === this.localRole);

    if (isAgreement) {
      this.audio?.playSfx('matchEnded');
    } else if (match.matchWinner && match.matchWinner !== 'none') {
      this.audio?.playSfx(localWon ? 'victory' : 'defeat');
      if (delayAnimMs > 0) {
        this._schedule(() => {
          this._isPlayingActionAnim = false;
          this._playVictoryDefeatAnimations(match.matchWinner);
        }, delayAnimMs);
      } else {
        this._playVictoryDefeatAnimations(match.matchWinner);
      }
    }

    const delay = immediateResult ? 250 : MATCH_RESULT_DELAY_MS;
    this._schedule(() => {
      if (!this.isActive) return;
      if (!isTerminalStatus(this.matchData?.status)) {
        return;
      }
      this.isTransitionLocked = false;
      if (isAgreement) {
        this.audio?.setBgmTrack?.(BGM_TRACKS.MENU);
      } else {
        this.audio?.setBgmTrack?.(localWon ? BGM_TRACKS.VICTORY : BGM_TRACKS.DEFEAT, { restart: true });
      }
      this.navigation.goTo('match-result');
      this._emit(this.lastEvent);
    }, delay);
  }

  _playVictoryDefeatAnimations(winnerSlot) {
    const game = this.getGame();
    if (!game || !winnerSlot || winnerSlot === 'none') return;
    game.setActiveTurn(null);
    game.triggerVictoryDefeatVfx?.(winnerSlot);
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
    game.setCharacterState(waiting, CHARACTER_STATES.IDLE);
  }

  // -------------------------------------------------------------------------
  // Presence, Disconnect Detection & 250ms Match Ticker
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

  /**
   * If a brief temporary network hiccup occurred while the player kept the same page open,
   * restore their match presence immediately so no false victory claim can occur.
   */
  async _restoreLocalPresenceInMatch() {
    if (!this.isActive || !this.matchId || !this.localRole) return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;

    const { ref, update } = ctx.sdk;
    try {
      await this._registerDisconnectHandler(this.matchId, this.localRole, ctx);
      await this.firebase.updatePresence(true, this.roomCode);
      await update(ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/players/${this.localRole}`), {
        connected: true,
        disconnectedAt: 0,
      });
    } catch {
      // Listener will report latest match status cleanly
    }
  }

  _startMatchTicker() {
    this._stopMatchTicker();
    this._matchTicker = setInterval(() => {
      if (!this.isActive || !this.matchData) return;
      const match = this.matchData;
      const now = this.getServerNow();

      // 1. Check 20-second turn deadline -> countdown warning (<=5s) + automatic valid random action ONCE per turn!
      let showCountdownWarn = false;
      if (match.status === ONLINE_MATCH_STATUS.ACTIVE && typeof match.turnDeadline === 'number') {
        const isMyTurn = match.activeTurn === this.localRole;
        const activePlayerConnected = Boolean(match.players?.[match.activeTurn]?.connected);
        const fbConnected = this.firebase.getStatusSnapshot().status === CONNECTION_STATES.CONNECTED;
        const turnKey = match.currentTurnKey;
        const remainingSec = Math.ceil(Math.max(0, match.turnDeadline - now) / 1000);

        if (isMyTurn && activePlayerConnected && remainingSec > 0 && remainingSec <= 5) {
          showCountdownWarn = true;
          const warnKey = `${turnKey}:${remainingSec}`;
          if (this._lastCountdownWarnKey !== warnKey) {
            this._lastCountdownWarnKey = warnKey;
            this.audio?.playSfx('countdownWarn');
          }
        }

        if (
          isMyTurn &&
          activePlayerConnected &&
          fbConnected &&
          now >= match.turnDeadline &&
          this._submittingSeq !== match.actionSeq &&
          !this._autoSubmittedKeys.has(turnKey) &&
          !match.turnActions?.[turnKey]
        ) {
          this._autoSubmittedKeys.add(turnKey);
          const randomAction = this.pickValidRandomAction(this.localRole);
          if (randomAction) {
            this.confirmAction(this.localRole, {
              overrideAction: randomAction,
              autoRandom: true,
            }).catch(() => {});
          }
        }
      }
      this.getGame()?.setCountdownWarning?.(showCountdownWarn);

      // 2. Automatically clear expired End Game Requests or cancel if requester disconnected
      if (
        (match.status === ONLINE_MATCH_STATUS.ACTIVE || match.status === ONLINE_MATCH_STATUS.ROUND_OVER) &&
        match.endGameRequest?.status === END_REQUEST_STATUS.PENDING
      ) {
        const req = match.endGameRequest;
        const requesterConnected = Boolean(match.players?.[req.requestedBy]?.connected);
        if (!requesterConnected) {
          this._clearExpiredOrDisconnectedEndRequest(END_REQUEST_STATUS.CANCELLED);
        } else if (typeof req.expiresAt === 'number' && now >= req.expiresAt) {
          this._clearExpiredOrDisconnectedEndRequest(END_REQUEST_STATUS.EXPIRED);
        }
      }

      this._emit(this.lastEvent);
    }, 250);
  }

  _stopMatchTicker() {
    if (this._matchTicker) {
      clearInterval(this._matchTicker);
      this._matchTicker = null;
    }
  }

  // -------------------------------------------------------------------------
  // Snapshot Adapters
  // -------------------------------------------------------------------------

  _dbMatchToCombatState(match, rulesOverride = null) {
    const activeRules = rulesOverride || getRulesForGameMode(match.gameMode);
    const p1 = match.players.player1;
    const p2 = match.players.player2;
    return {
      phase: dbStatusToCombatPhase(match.status),
      gameMode: activeRules.gameMode,
      roundNumber: match.roundNumber,
      turnNumber: match.turnNumber,
      bestOfRounds: activeRules.bestOfRounds,
      winsRequired: activeRules.winsRequired,
      roundStarter: match.roundStarter,
      activeTurn: match.activeTurn,
      stagedActions: {
        player1:
          match.stagedActions?.player1 && match.stagedActions.player1 !== 'NONE'
            ? match.stagedActions.player1
            : null,
        player2:
          match.stagedActions?.player2 && match.stagedActions.player2 !== 'NONE'
            ? match.stagedActions.player2
            : null,
      },
      roundWinner: match.roundWinner === 'none' ? null : match.roundWinner,
      matchWinner: match.matchWinner === 'none' ? null : match.matchWinner,
      matchLoser: match.matchLoser === 'none' ? null : match.matchLoser,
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
      autoRandom: Boolean(raw.autoRandom),
    };
  }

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
    const now = this.getServerNow();

    const localConnected = Boolean(me?.connected && fbSnap.status === CONNECTION_STATES.CONNECTED);
    const discInfo = this._isOpponentConfirmedDisconnected(this.matchData, now);
    const opponentConnected = Boolean(opp?.connected && !discInfo.disconnected);
    const isMatchLive =
      this.matchData.status === ONLINE_MATCH_STATUS.ACTIVE ||
      this.matchData.status === ONLINE_MATCH_STATUS.ROUND_OVER;

    const canClaimVictory = Boolean(
      isMatchLive && localConnected && discInfo.disconnected && discInfo.graceMet && !this._claimingVictory
    );

    const activePlayerConnected = Boolean(this.matchData.players?.[this.matchData.activeTurn]?.connected);
    const rawRemainingMs =
      typeof this.matchData.turnDeadline === 'number'
        ? Math.max(0, this.matchData.turnDeadline - now)
        : 0;
    const turnRemainingSec = Math.ceil(rawRemainingMs / 1000);
    const isTimerExpired =
      this.matchData.status === ONLINE_MATCH_STATUS.ACTIVE && rawRemainingMs <= 0;

    // End Game Request state
    const rawReq = this.matchData.endGameRequest || createEmptyEndGameRequest();
    const isEndReqPending =
      isMatchLive &&
      rawReq.status === END_REQUEST_STATUS.PENDING &&
      typeof rawReq.expiresAt === 'number' &&
      rawReq.expiresAt > now;
    const endReqRemainingSec = isEndReqPending
      ? Math.max(0, Math.ceil((rawReq.expiresAt - now) / 1000))
      : 0;
    const endReqIsOutgoing = isEndReqPending && rawReq.requestedBy === this.localRole;
    const endReqIsIncoming = isEndReqPending && rawReq.requestedBy !== this.localRole;

    const matchWinner = this.matchData.matchWinner === 'none' ? null : this.matchData.matchWinner;
    const matchLoser = this.matchData.matchLoser === 'none' ? null : this.matchData.matchLoser;

    return {
      isOnline: true,
      matchId: this.matchId,
      roomCode: this.roomCode,
      gameMode: this.gameMode,
      localRole: this.localRole,
      isHost: this.localRole === 'player1',
      isMyTurn:
        this.matchData.status === ONLINE_MATCH_STATUS.ACTIVE &&
        this.matchData.activeTurn === this.localRole,
      isSubmitting: this._submittingSeq === this.matchData.actionSeq,
      connectionStatus: fbSnap.status,
      p1Name: this.matchData.players.player1.displayName,
      p2Name: this.matchData.players.player2.displayName,
      localConnected,
      opponentConnected,
      opponentDisconnected: discInfo.disconnected,
      claimGraceRemainingSec: discInfo.graceRemainingSec,
      canClaimVictory,
      claimingVictory: this._claimingVictory,
      turnDeadline: this.matchData.turnDeadline,
      turnDurationSec: Math.round((this.matchData.turnDurationMs || this.turnDurationMs) / 1000),
      turnRemainingSec,
      isTimerPaused: !activePlayerConnected,
      isTimerExpired,
      status: this.matchData.status,
      winReason: this.matchData.winReason || 'NONE',
      matchWinner,
      matchLoser,
      localWon: Boolean(matchWinner && matchWinner === this.localRole),
      localLost: Boolean(matchLoser && matchLoser === this.localRole),
      completedByDisconnect: this.matchData.status === ONLINE_MATCH_STATUS.COMPLETED,
      endedByAgreement: this.matchData.status === ONLINE_MATCH_STATUS.ENDED_BY_AGREEMENT,
      canRematch: this.matchData.status === ONLINE_MATCH_STATUS.MATCH_OVER,
      rematchRequests: {
        player1: Boolean(this.matchData.rematchRequests?.player1),
        player2: Boolean(this.matchData.rematchRequests?.player2),
      },
      localRequestedRematch: Boolean(this.matchData.rematchRequests?.[this.localRole]),
      opponentRequestedRematch: Boolean(this.matchData.rematchRequests?.[opponentRole]),
      endGameRequest: {
        id: rawReq.id || 'none',
        status: rawReq.status || END_REQUEST_STATUS.NONE,
        isPending: isEndReqPending,
        isOutgoing: endReqIsOutgoing,
        isIncoming: endReqIsIncoming,
        requestedBy: rawReq.requestedBy || 'none',
        requestedByName: rawReq.requestedByName || '',
        remainingSec: endReqRemainingSec,
        canRequest: Boolean(isMatchLive && localConnected && opponentConnected && !isEndReqPending),
        notice: this._endRequestNotice,
      },
    };
  }

  getFlowSnapshot() {
    const combatSnap = this.getSnapshot();
    if (!combatSnap) return null;
    const isTerminal = isTerminalStatus(this.matchData.status);

    const flowState = isTerminal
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
