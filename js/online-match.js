/**
 * MAIN ASKAR ONLINE — Real-Time Online 1v1 Match Manager (Phase 9.5)
 *
 * Improvements over Phase 9 (100% Firebase Spark Free Plan):
 * - Game Modes: BEST_OF_3 (3 HP, 1 Ammo, BO3) & REAL_LIFE (1 HP, 0 Ammo, Sudden Elimination)
 * - Reliable Match Reconnection (localStorage session recovery + Rejoin by original Room Code)
 * - No forced/automatic victory on disconnect: reconnectable state + Mutual End Match + timeout -> ABANDONED (no winner)
 * - Synchronized 20-second Turn Timer (`turnDeadline` + `.info/serverTimeOffset`, never resets on refresh/reconnect)
 * - Automatic Valid Random Action when turn timer expires (deduplicated, rule-validated)
 * - Bilingual Turn Voice Alert integration ("Your Turn!" / "Giliran Awak!")
 * - Synchronized Character Action Animations (SHOOT, RELOAD, DEFEND, WAIT -> return to IDLE)
 */

import { DB_PATHS } from './firebase-config.js';
import { CONNECTION_STATES } from './firebase.js';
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
  ABANDONED: 'ABANDONED',
  CLOSED: 'CLOSED',
});

const ACTIVE_SESSION_STORAGE_KEY = 'mainAskarOnline.activeOnlineMatch.v1';
const DEFAULT_TURN_DURATION_MS = 20000; // 20 seconds per turn
const DEFAULT_RECONNECT_TIMEOUT_MS = 60000; // 60 seconds reconnect timeout (server rule >= 20s)
const ROUND_OVERLAY_DELAY_MS = 1700;
const MATCH_RESULT_DELAY_MS = 2400;
const ACTION_ANIM_DURATION_MS = 780;

function dbStatusToCombatPhase(status) {
  if (status === ONLINE_MATCH_STATUS.ROUND_OVER) return COMBAT_PHASES.ROUND_OVER;
  if (
    status === ONLINE_MATCH_STATUS.MATCH_OVER ||
    status === ONLINE_MATCH_STATUS.ABANDONED ||
    status === ONLINE_MATCH_STATUS.CLOSED
  ) {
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
   *   turnAlert?: import('./turn-alert.js').TurnAlertManager,
   *   getGame: () => import('./game.js').Game | null,
   *   navigation: import('./navigation.js').NavigationManager,
   *   audioManager: import('./audio.js').AudioManager,
   *   onUpdate?: (snapshot: object, event: object | null) => void,
   *   turnDurationMs?: number,
   *   reconnectTimeoutMs?: number,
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
    reconnectTimeoutMs = DEFAULT_RECONNECT_TIMEOUT_MS,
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
    this.reconnectTimeoutMs = reconnectTimeoutMs;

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
    this._disconnectHandle = null;
    this._enteringMatchId = null;
    this._enterPromise = null;
    this._submittingSeq = null;
    this._awaitingOwnActionWrite = false;
    this._resolvingTurnKey = null;
    this._autoSubmittedKeys = new Set();
    this._lastProcessedEventSeq = -1;
    this._lastRematchCount = 0;
    this._wasDisconnectedInMatch = false;
    this._isPlayingActionAnim = false;
    this._timers = new Set();
    this._matchTicker = null;

    // Watch Firebase connection state for automatic server-time sync & seamless reconnect
    this._fbUnsub = this.firebase.onStatusChange((snap) => {
      if (snap.status === CONNECTION_STATES.CONNECTED) {
        this._attachServerOffsetListener();
      }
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

  // -------------------------------------------------------------------------
  // Active Session Persistence & Match Reconnection (Phase 9.5)
  // -------------------------------------------------------------------------

  _saveActiveSession(payload) {
    try {
      window.localStorage.setItem(ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage restrictions
    }
  }

  _readSavedSession() {
    try {
      const raw = window.localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.matchId || !parsed?.roomCode || !parsed?.uid) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  clearSavedSession() {
    try {
      window.localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }

  /**
   * Check whether the authenticated player has an active reconnectable online match
   * (e.g., after accidental tab close, page refresh, or temporary network drop).
   */
  async checkReconnectableSession() {
    const saved = this._readSavedSession();
    if (!saved) return { available: false };

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { available: false, reason: 'NOT_CONNECTED' };

    if (saved.uid !== ctx.uid) {
      return { available: false, reason: 'UID_MISMATCH' };
    }

    try {
      const { ref, get } = ctx.sdk;
      const snap = await get(ref(ctx.db, `${DB_PATHS.MATCHES}/${saved.matchId}`));
      if (!snap.exists()) {
        this.clearSavedSession();
        return { available: false, reason: 'MATCH_MISSING' };
      }

      const match = snap.val();
      const isParticipant =
        match.players?.player1?.uid === ctx.uid || match.players?.player2?.uid === ctx.uid;
      if (!isParticipant) {
        this.clearSavedSession();
        return { available: false, reason: 'UNAUTHORIZED' };
      }

      const reconnectable =
        match.status === ONLINE_MATCH_STATUS.ACTIVE ||
        match.status === ONLINE_MATCH_STATUS.ROUND_OVER;
      if (!reconnectable) {
        this.clearSavedSession();
        return { available: false, reason: 'MATCH_ENDED', status: match.status };
      }

      return {
        available: true,
        matchId: saved.matchId,
        roomCode: match.roomCode,
        gameMode: match.gameMode || GAME_MODES.BEST_OF_3,
        roundNumber: match.roundNumber,
        role: match.players.player1.uid === ctx.uid ? 'player1' : 'player2',
        status: match.status,
      };
    } catch {
      return { available: false, reason: 'READ_FAILED' };
    }
  }

  /**
   * Reconnect directly to the saved active match without creating a new match.
   */
  async reconnectSavedMatch() {
    const check = await this.checkReconnectableSession();
    if (!check.available || !check.matchId) {
      return { ok: false, code: check.reason || 'NO_SAVED_MATCH' };
    }
    return this.enterMatch(check.matchId);
  }

  /**
   * Rejoin an existing match using its original Room Code.
   * Verifies authenticated UID against match participants; rejects unauthorized users.
   */
  async rejoinByRoomCode(rawCode) {
    const code = typeof rawCode === 'string' ? rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : '';
    if (!code || code.length < 4 || code.length > 12) {
      return { ok: false, code: 'INVALID_CODE' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED' };
    }

    try {
      const { ref, get } = ctx.sdk;
      const roomSnap = await get(ref(ctx.db, `${DB_PATHS.ROOMS}/${code}`));
      if (!roomSnap.exists()) {
        return { ok: false, code: 'ROOM_NOT_FOUND' };
      }
      const room = roomSnap.val();
      if (!room.matchId) {
        return { ok: false, code: 'NO_ACTIVE_MATCH' };
      }

      const isParticipant =
        room.players?.player1?.uid === ctx.uid || room.players?.player2?.uid === ctx.uid;
      if (!isParticipant) {
        return { ok: false, code: 'UNAUTHORIZED' };
      }

      const matchSnap = await get(ref(ctx.db, `${DB_PATHS.MATCHES}/${room.matchId}`));
      if (!matchSnap.exists()) {
        return { ok: false, code: 'MATCH_NOT_FOUND' };
      }
      const match = matchSnap.val();
      if (
        match.status !== ONLINE_MATCH_STATUS.ACTIVE &&
        match.status !== ONLINE_MATCH_STATUS.ROUND_OVER
      ) {
        return { ok: false, code: 'MATCH_ALREADY_ENDED' };
      }

      return this.enterMatch(room.matchId);
    } catch (err) {
      const isDenied = String(err?.code || err?.message || '').includes('PERMISSION_DENIED');
      return { ok: false, code: isDenied ? 'UNAUTHORIZED' : 'FIREBASE_ERROR' };
    }
  }

  // -------------------------------------------------------------------------
  // Match Initialization (Host Only — Respects Selected Game Mode)
  // -------------------------------------------------------------------------

  async initializeMatchFromRoom(roomCode, room, options = {}) {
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
      endMatchRequests: {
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
   * Enter or reconnect to a live online match, restoring exact match state & remaining timer.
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

    await this.leaveMatch({ silent: true, clearSaved: false });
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
    this._autoSubmittedKeys.clear();
    // On reconnect, treat existing lastEvent as already rendered (don't replay old animations!),
    // while resetting turnAlert so reconnecting on your own active turn still alerts once!
    this._lastProcessedEventSeq = typeof data.lastEvent?.seq === 'number' ? data.lastEvent.seq : -1;
    this._lastRematchCount = data.rematchCount || 0;
    this._wasDisconnectedInMatch = false;
    this._isPlayingActionAnim = false;

    this.turnAlert?.resetSession();
    this._clearArenaGestures();

    // Persist session in localStorage so accidental close / page refresh can reconnect!
    this._saveActiveSession({
      roomCode: data.roomCode,
      matchId,
      role,
      uid: ctx.uid,
      gameMode: modeId,
      savedAt: Date.now(),
    });

    // Register onDisconnect (marks disconnectedAt without declaring a winner!)
    await this._registerDisconnectHandler(matchId, role, ctx);

    // Mark local player connected in Firebase (does NOT touch turnDeadline!)
    if (!data.players[role]?.connected || data.players[role]?.disconnectedAt !== 0) {
      await update(ref(ctx.db, `${DB_PATHS.MATCHES}/${matchId}/players/${role}`), {
        connected: true,
        disconnectedAt: 0,
      }).catch(() => {});
    }

    this.firebase.writePlayerData({ status: 'in_match' }).catch(() => {});

    // Start 250ms ticker for synchronized 20s turn timer, auto-random action, and reconnect timeout
    this._startMatchTicker();

    if (this.navigation.currentScreen !== 'arena') {
      this.navigation.goTo('arena');
    }

    // Immediately sync UI, turn timer & turn voice alert from the fetched match snapshot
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
   * Leave the match locally. Preserves the match in Firebase so the player can reconnect
   * unless the match has already ended or `clearSaved` is explicitly true.
   */
  async leaveMatch({ silent = false, clearSaved = false } = {}) {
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

    const wasActive = this.isActive;
    const oldMatchId = this.matchId;
    const oldRole = this.localRole;
    const oldStatus = this.matchData?.status;

    if (
      clearSaved ||
      oldStatus === ONLINE_MATCH_STATUS.MATCH_OVER ||
      oldStatus === ONLINE_MATCH_STATUS.ABANDONED ||
      oldStatus === ONLINE_MATCH_STATUS.CLOSED
    ) {
      this.clearSavedSession();
    }

    // Reset active flags SYNCHRONOUSLY before awaiting Firebase cleanup so navigation
    // and listeners immediately know the player has exited the match.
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
    this._isPlayingActionAnim = false;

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

  /**
   * Compute all legal actions for `playerSlot` using the existing combat validator,
   * then pick ONE valid random action (never invalid!).
   */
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

  /**
   * Submit either a player's selected action or an automatic timeout random action
   * to the immutable `turnActions/{currentTurnKey}` node.
   */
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
  // Round Progression, Mutual Rematch, Mutual End Match & Disconnect Timeout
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
    if (
      this.matchData.status !== ONLINE_MATCH_STATUS.MATCH_OVER &&
      this.matchData.status !== ONLINE_MATCH_STATUS.ABANDONED &&
      this.matchData.status !== ONLINE_MATCH_STATUS.CLOSED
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
   * Optional Mutual End Match: player requests to end the match safely without awarding victory.
   * When BOTH players agree, match transitions to CLOSED with matchWinner = 'none'.
   */
  async requestEndMatch() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    if (
      this.matchData.status !== ONLINE_MATCH_STATUS.ACTIVE &&
      this.matchData.status !== ONLINE_MATCH_STATUS.ROUND_OVER
    ) {
      return { ok: false, reason: 'MATCH_ALREADY_ENDED' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    try {
      const { ref, set } = ctx.sdk;
      await set(
        ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}/endMatchRequests/${this.localRole}`),
        true
      );
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err?.message || 'END_MATCH_REQUEST_FAILED' };
    }
  }

  /**
   * Close match cleanly as CLOSED (no winner) once BOTH players agreed in endMatchRequests.
   */
  async _executeMutualEndMatch() {
    if (this._resolvingTurnKey === 'END_MATCH') return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;

    this._resolvingTurnKey = 'END_MATCH';
    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    try {
      await runTransaction(matchRef, (cur) => {
        if (!cur) return cur;
        if (
          cur.status === ONLINE_MATCH_STATUS.MATCH_OVER ||
          cur.status === ONLINE_MATCH_STATUS.ABANDONED ||
          cur.status === ONLINE_MATCH_STATUS.CLOSED
        ) {
          return cur;
        }
        if (cur.endMatchRequests?.player1 !== true || cur.endMatchRequests?.player2 !== true) {
          return cur;
        }
        const now = this.getServerNow();
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;
        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.CLOSED,
          matchWinner: 'none',
          updatedAt: now,
          lastEvent: {
            seq: nextEvtSeq,
            type: 'MATCH_ENDED_MUTUAL',
            outcome: 'MATCH_ENDED_MUTUAL',
            p1Action: 'NONE',
            p2Action: 'NONE',
            actor: 'none',
            target: 'none',
            damageDealt: 0,
            roundNumber: cur.roundNumber,
            roundWinner: 'none',
            matchWinner: 'none',
            nextTurn: 'none',
            autoRandom: false,
          },
        };
      });
    } catch {
      // Ignore concurrent transaction retry
    } finally {
      if (this._resolvingTurnKey === 'END_MATCH') {
        this._resolvingTurnKey = null;
      }
    }
  }

  /**
   * Mark match as ABANDONED / EXPIRED (NO automatic victory awarded!)
   * ONLY after the disconnected opponent has exceeded `reconnectTimeoutMs`.
   */
  async markMatchAbandoned() {
    if (!this.isActive || !this.matchData || !this.localRole) {
      return { ok: false, reason: 'NO_ACTIVE_MATCH' };
    }
    const opponentRole = getOpponentSlot(this.localRole);
    const opponent = this.matchData.players?.[opponentRole];
    if (!opponent || opponent.connected || !opponent.disconnectedAt) {
      return { ok: false, reason: 'OPPONENT_STILL_CONNECTED' };
    }
    if (this.getServerNow() - opponent.disconnectedAt < this.reconnectTimeoutMs) {
      return { ok: false, reason: 'TIMEOUT_NOT_REACHED' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return { ok: false, reason: 'NOT_CONNECTED' };

    const { ref, runTransaction } = ctx.sdk;
    const matchRef = ref(ctx.db, `${DB_PATHS.MATCHES}/${this.matchId}`);

    try {
      const tx = await runTransaction(matchRef, (cur) => {
        if (!cur) return cur;
        if (
          cur.status === ONLINE_MATCH_STATUS.MATCH_OVER ||
          cur.status === ONLINE_MATCH_STATUS.ABANDONED ||
          cur.status === ONLINE_MATCH_STATUS.CLOSED
        ) {
          return cur;
        }
        const opp = cur.players?.[opponentRole];
        if (!opp || opp.connected) return cur;

        const now = this.getServerNow();
        const nextEvtSeq = (cur.lastEvent?.seq || 0) + 1;
        return {
          ...cur,
          status: ONLINE_MATCH_STATUS.ABANDONED,
          matchWinner: 'none',
          updatedAt: now,
          lastEvent: {
            seq: nextEvtSeq,
            type: 'MATCH_ABANDONED',
            outcome: 'MATCH_ABANDONED',
            p1Action: 'NONE',
            p2Action: 'NONE',
            actor: 'none',
            target: opponentRole,
            damageDealt: 0,
            roundNumber: cur.roundNumber,
            roundWinner: 'none',
            matchWinner: 'none',
            nextTurn: 'none',
            autoRandom: false,
          },
        };
      });
      return { ok: Boolean(tx.committed) };
    } catch (err) {
      return { ok: false, reason: err?.message || 'ABANDON_FAILED' };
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

    // Clear saved reconnect pointer once match finishes cleanly
    if (
      match.status === ONLINE_MATCH_STATUS.MATCH_OVER ||
      match.status === ONLINE_MATCH_STATUS.ABANDONED ||
      match.status === ONLINE_MATCH_STATUS.CLOSED
    ) {
      this.clearSavedSession();
    }

    // 1. Detect mutual Rematch start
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
      this.turnAlert?.resetSession();

      // Re-save active session for the new rematch
      const ctx = this.firebase.getDatabaseContext();
      if (ctx.ok) {
        this._saveActiveSession({
          roomCode: match.roomCode,
          matchId: this.matchId,
          role: this.localRole,
          uid: ctx.uid,
          gameMode: modeId,
          savedAt: Date.now(),
        });
      }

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

    // 3. Either player (preferring Host) closes match if BOTH agreed to End Match
    if (
      (match.status === ONLINE_MATCH_STATUS.ACTIVE || match.status === ONLINE_MATCH_STATUS.ROUND_OVER) &&
      match.endMatchRequests?.player1 === true &&
      match.endMatchRequests?.player2 === true
    ) {
      this._executeMutualEndMatch();
    }

    // 4. Host executes Rematch if BOTH players agreed
    if (
      this.localRole === 'player1' &&
      (match.status === ONLINE_MATCH_STATUS.MATCH_OVER ||
        match.status === ONLINE_MATCH_STATUS.ABANDONED ||
        match.status === ONLINE_MATCH_STATUS.CLOSED) &&
      match.rematchRequests?.player1 === true &&
      match.rematchRequests?.player2 === true
    ) {
      this._hostExecuteRematch();
    }

    // 5. Process each authoritative event strictly ONCE (prevents repeated animations!)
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

    // 6. Bilingual Turn Alert (plays ONCE per active turn for the local player; fires on reconnect if still your turn!)
    const isMyActiveTurn =
      match.status === ONLINE_MATCH_STATUS.ACTIVE &&
      match.activeTurn === this.localRole &&
      this._submittingSeq !== match.actionSeq;
    if (isMyActiveTurn) {
      const alertTurnKey = `${this.matchId}:${match.rematchCount || 0}:${match.actionSeq}`;
      this.turnAlert?.notifyTurnIfNeeded({ turnKey: alertTurnKey, isMyTurn: true });
    }

    // 7. Sync idle/ready stances when active (and NOT mid-action animation!)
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

        return {
          ...cur,
          status: combatPhaseToDbStatus(ns.phase),
          roundNumber: ns.roundNumber,
          turnNumber: ns.turnNumber,
          actionSeq: nextSeq,
          currentTurnKey: nextTurnKey,
          turnDeadline: now + turnMs,
          roundStarter: ns.roundStarter,
          activeTurn: ns.activeTurn,
          roundWinner: ns.roundWinner || 'none',
          matchWinner: ns.matchWinner || 'none',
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
        if (!cur) return cur;
        if (
          cur.status !== ONLINE_MATCH_STATUS.MATCH_OVER &&
          cur.status !== ONLINE_MATCH_STATUS.ABANDONED &&
          cur.status !== ONLINE_MATCH_STATUS.CLOSED
        ) {
          return cur;
        }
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
          rematchCount: (cur.rematchCount || 0) + 1,
          updatedAt: now,
          scores: { player1: 0, player2: 0 },
          stagedActions: { player1: 'NONE', player2: 'NONE' },
          turnActions: null,
          rematchRequests: { player1: false, player2: false },
          endMatchRequests: { player1: false, player2: false },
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
      this.audio?.playSfx('uiStart');

      // 2. Play synchronized Character Action Animations (SHOOT / RELOAD / DEFEND / WAIT -> IDLE)!
      const game = this.getGame();
      this._isPlayingActionAnim = true;
      const endsRoundOrMatch =
        match.status === ONLINE_MATCH_STATUS.ROUND_OVER ||
        match.status === ONLINE_MATCH_STATUS.MATCH_OVER;

      if (game?.playActionAnimations) {
        game.playActionAnimations({
          p1Action: event.p1Action,
          p2Action: event.p2Action,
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
      event.type === 'MATCH_ABANDONED' ||
      event.type === 'MATCH_ENDED_MUTUAL' ||
      match.status === ONLINE_MATCH_STATUS.ABANDONED ||
      match.status === ONLINE_MATCH_STATUS.CLOSED
    ) {
      this._enterOnlineMatchOver(match, { delayAnimMs: 0, immediateResult: true });
    }
  }

  _enterOnlineMatchOver(match, { delayAnimMs = 0, immediateResult = false } = {}) {
    this._clearAllTimers();
    this.matchEndedAt = Date.now();
    this.isTransitionLocked = !immediateResult;
    this.showRoundOverlay = false;

    if (match.matchWinner && match.matchWinner !== 'none') {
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
      if (
        this.matchData?.status !== ONLINE_MATCH_STATUS.MATCH_OVER &&
        this.matchData?.status !== ONLINE_MATCH_STATUS.ABANDONED &&
        this.matchData?.status !== ONLINE_MATCH_STATUS.CLOSED
      ) {
        return;
      }
      this.isTransitionLocked = false;
      this.navigation.goTo('match-result');
      this._emit(this.lastEvent);
    }, delay);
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
    game.setCharacterState(waiting, CHARACTER_STATES.IDLE);
  }

  // -------------------------------------------------------------------------
  // Disconnect Presence & Synchronized 20s Turn Timer Ticker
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
      // Re-alert if it is still local player's turn after reconnecting!
      this.turnAlert?.resetSession();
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

      // 1. Check 20-second turn deadline -> automatic valid random action ONCE per turn!
      if (match.status === ONLINE_MATCH_STATUS.ACTIVE && typeof match.turnDeadline === 'number') {
        const isMyTurn = match.activeTurn === this.localRole;
        const activePlayerConnected = Boolean(match.players?.[match.activeTurn]?.connected);
        const fbConnected = this.firebase.getStatusSnapshot().status === CONNECTION_STATES.CONNECTED;
        const turnKey = match.currentTurnKey;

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

      // 2. Check reconnect timeout for disconnected opponent -> mark ABANDONED (NO winner awarded!)
      if (
        match.status === ONLINE_MATCH_STATUS.ACTIVE ||
        match.status === ONLINE_MATCH_STATUS.ROUND_OVER
      ) {
        const oppRole = getOpponentSlot(this.localRole);
        const opp = match.players?.[oppRole];
        if (
          opp &&
          !opp.connected &&
          opp.disconnectedAt > 0 &&
          now - opp.disconnectedAt >= this.reconnectTimeoutMs &&
          this._resolvingTurnKey !== 'ABANDON'
        ) {
          this._resolvingTurnKey = 'ABANDON';
          this.markMatchAbandoned().finally(() => {
            if (this._resolvingTurnKey === 'ABANDON') {
              this._resolvingTurnKey = null;
            }
          });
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
  // Snapshot Adapters (Reuses CombatUI & UIController cleanly!)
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

    const oppDisconnected = Boolean(opp && !opp.connected);
    const elapsedDisconnectedMs =
      oppDisconnected && opp.disconnectedAt > 0 ? Math.max(0, now - opp.disconnectedAt) : 0;
    const reconnectTimeoutRemainingSec = oppDisconnected
      ? Math.max(0, Math.ceil((this.reconnectTimeoutMs - elapsedDisconnectedMs) / 1000))
      : 0;

    const activePlayerConnected = Boolean(this.matchData.players?.[this.matchData.activeTurn]?.connected);
    const rawRemainingMs =
      typeof this.matchData.turnDeadline === 'number'
        ? Math.max(0, this.matchData.turnDeadline - now)
        : 0;
    const turnRemainingSec = Math.ceil(rawRemainingMs / 1000);
    const isTimerExpired =
      this.matchData.status === ONLINE_MATCH_STATUS.ACTIVE && rawRemainingMs <= 0;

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
      localConnected: Boolean(me?.connected && fbSnap.status === CONNECTION_STATES.CONNECTED),
      opponentConnected: Boolean(opp?.connected),
      reconnectTimeoutRemainingSec,
      turnDeadline: this.matchData.turnDeadline,
      turnDurationSec: Math.round((this.matchData.turnDurationMs || this.turnDurationMs) / 1000),
      turnRemainingSec,
      isTimerPaused: !activePlayerConnected,
      isTimerExpired,
      status: this.matchData.status,
      abandoned: this.matchData.status === ONLINE_MATCH_STATUS.ABANDONED,
      closedMutual: this.matchData.status === ONLINE_MATCH_STATUS.CLOSED,
      rematchRequests: {
        player1: Boolean(this.matchData.rematchRequests?.player1),
        player2: Boolean(this.matchData.rematchRequests?.player2),
      },
      localRequestedRematch: Boolean(this.matchData.rematchRequests?.[this.localRole]),
      opponentRequestedRematch: Boolean(this.matchData.rematchRequests?.[opponentRole]),
      localRequestedEnd: Boolean(this.matchData.endMatchRequests?.[this.localRole]),
      opponentRequestedEnd: Boolean(this.matchData.endMatchRequests?.[opponentRole]),
    };
  }

  getFlowSnapshot() {
    const combatSnap = this.getSnapshot();
    if (!combatSnap) return null;
    const isTerminal =
      this.matchData.status === ONLINE_MATCH_STATUS.MATCH_OVER ||
      this.matchData.status === ONLINE_MATCH_STATUS.ABANDONED ||
      this.matchData.status === ONLINE_MATCH_STATUS.CLOSED;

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
