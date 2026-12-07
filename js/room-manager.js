/**
 * MAIN ASKAR ONLINE — Online Room Manager (Phase 8)
 *
 * Implements private 1v1 online room creation, joining, live Waiting Lobby sync,
 * Player Ready system, Host-only match start, and disconnect/reconnect handling
 * over Firebase Realtime Database (Spark Free Plan ONLY).
 *
 * NOTE: Phase 8 intentionally stops at room status === 'STARTING'.
 * Online combat synchronization & matchmaking are deferred to future phases.
 */

import { DB_PATHS } from './firebase-config.js';
import { CONNECTION_STATES } from './firebase.js';
import { GAME_MODES } from './combat-config.js';

export const ROOM_STATUSES = Object.freeze({
  WAITING: 'WAITING',
  READY: 'READY',
  STARTING: 'STARTING',
  CLOSED: 'CLOSED',
});

export const ROOM_CODE_LENGTH = 6;
export const ROOM_TTL_MS = 30 * 60 * 1000; // 30 minutes
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_VALID_REGEX = /^[A-Z0-9]{4,12}$/;
const MAX_CREATE_ATTEMPTS = 6;

/**
 * Generate an easy-to-share, unambiguous 6-character uppercase room code.
 */
export function generateRoomCode(length = ROOM_CODE_LENGTH) {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

/**
 * Sanitize and normalize user-entered room codes.
 */
export function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function sanitizePlayerName(rawName, uid) {
  const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
  if (trimmed.length >= 1) {
    return trimmed.slice(0, 24);
  }
  const suffix = typeof uid === 'string' && uid.length >= 4 ? uid.slice(0, 4).toUpperCase() : '0000';
  return `ASKAR-${suffix}`;
}

export class RoomManager {
  /**
   * @param {{
   *   firebaseService: import('./firebase.js').FirebaseService,
   *   onRoomChange?: (lobbySnapshot: ReturnType<RoomManager['getLobbySnapshot']>) => void,
   *   onRoomNotice?: (notice: { type: string, code: string, roomCode?: string }) => void,
   * }} deps
   */
  constructor({ firebaseService, onRoomChange, onRoomNotice }) {
    this.firebase = firebaseService;
    this.onRoomChange = onRoomChange || null;
    this.onRoomNotice = onRoomNotice || null;

    this.currentRoomCode = null;
    this.currentRoom = null;
    this.localRole = null; // 'player1' | 'player2' | null
    this.isBusy = false;
    this.lastError = null;

    this._roomUnsubscribe = null;
    this._disconnectHandle = null;
    this._wasDisconnectedInRoom = false;

    // Watch Firebase connection state so brief disconnects recover cleanly without deleting the room
    this._fbUnsub = this.firebase.onStatusChange((snap) => {
      if (!this.currentRoomCode || !this.localRole) return;
      if (snap.status === CONNECTION_STATES.CONNECTED) {
        if (this._wasDisconnectedInRoom) {
          this._wasDisconnectedInRoom = false;
          this._handleReconnectedToRoom().catch(() => {});
        }
      } else if (
        snap.status === CONNECTION_STATES.DISCONNECTED ||
        snap.status === CONNECTION_STATES.CONNECTION_ERROR
      ) {
        this._wasDisconnectedInRoom = true;
      }
      this._emit();
    });
  }

  /**
   * Create a new private online room with a unique room code and immutable gameMode.
   * Assigns creator as Host & Player 1 with initial status WAITING.
   */
  async createRoom({ displayName = null, gameMode = GAME_MODES.BEST_OF_3 } = {}) {
    if (this.isBusy) {
      return { ok: false, code: 'BUSY', message: 'A room action is already in progress.' };
    }

    const validMode =
      gameMode === GAME_MODES.REAL_LIFE ? GAME_MODES.REAL_LIFE : GAME_MODES.BEST_OF_3;

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED', message: ctx.error?.message || 'Not connected to Firebase.' };
    }

    this.isBusy = true;
    this.lastError = null;

    try {
      // Leave any existing room BEFORE emitting busy state so stale STARTING rooms aren't re-emitted
      if (this.currentRoomCode) {
        await this.leaveRoom({ silent: true });
      }
      this._emit();

      const { ref, get, set } = ctx.sdk;
      const safeName = sanitizePlayerName(displayName || ctx.displayName, ctx.uid);

      for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt += 1) {
        const roomCode = generateRoomCode(ROOM_CODE_LENGTH);
        const roomRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${roomCode}`);

        // Prevent duplicate room codes before attempting creation
        const existing = await get(roomRef);
        if (existing.exists()) {
          continue;
        }

        const now = Date.now();
        const roomPayload = {
          hostId: ctx.uid,
          gameMode: validMode,
          status: ROOM_STATUSES.WAITING,
          createdAt: now,
          updatedAt: now,
          expiresAt: now + ROOM_TTL_MS,
          players: {
            player1: {
              uid: ctx.uid,
              displayName: safeName,
              role: 'host',
              ready: false,
              connected: true,
              joinedAt: now,
              lastSeen: now,
            },
          },
        };

        try {
          await set(roomRef, roomPayload);
        } catch (err) {
          // If another player claimed the same room code at the exact same ms, retry with a new code
          const errCode = String(err?.code || err?.message || '');
          if (errCode.includes('PERMISSION_DENIED') && attempt < MAX_CREATE_ATTEMPTS - 1) {
            const recheck = await get(roomRef).catch(() => null);
            if (recheck && recheck.exists()) {
              continue;
            }
          }
          throw err;
        }

        this.currentRoomCode = roomCode;
        this.currentRoom = roomPayload;
        this.localRole = 'player1';
        this._wasDisconnectedInRoom = false;

        await this._registerRoomDisconnectHandler(roomCode, 'player1', ctx);
        this._attachRoomListener(roomCode, ctx);
        this.firebase.updatePresence(true, roomCode).catch(() => {});
        this.firebase.writePlayerData({ displayName: safeName, status: 'in_room' }).catch(() => {});

        this._emit();
        return { ok: true, roomCode, role: 'player1', room: roomPayload };
      }

      return {
        ok: false,
        code: 'CODE_COLLISION',
        message: 'Could not allocate a unique room code. Please try again.',
      };
    } catch (err) {
      const code = this._mapFirebaseError(err);
      this.lastError = { code, message: err?.message || 'Failed to create room.' };
      this._emit();
      return { ok: false, code, message: this.lastError.message };
    } finally {
      this.isBusy = false;
      this._emit();
    }
  }

  /**
   * Join an existing online room by room code as Player 2 (max 2 players).
   * Validates room existence, status, expiration, and capacity.
   */
  async joinRoom(rawCode, { displayName = null } = {}) {
    if (this.isBusy) {
      return { ok: false, code: 'BUSY', message: 'A room action is already in progress.' };
    }

    const roomCode = normalizeRoomCode(rawCode);
    if (!roomCode) {
      return { ok: false, code: 'EMPTY_CODE', message: 'Please enter a room code.' };
    }
    if (!ROOM_CODE_VALID_REGEX.test(roomCode)) {
      return { ok: false, code: 'INVALID_CODE', message: 'Room code must be 4–12 letters or numbers.' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED', message: ctx.error?.message || 'Not connected to Firebase.' };
    }

    this.isBusy = true;
    this.lastError = null;

    try {
      // Leave any previous room BEFORE emitting busy state so stale STARTING rooms aren't re-emitted
      if (this.currentRoomCode && this.currentRoomCode !== roomCode) {
        await this.leaveRoom({ silent: true });
      }
      this._emit();

      const { ref, get, update } = ctx.sdk;
      const roomRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${roomCode}`);
      const snap = await get(roomRef);

      if (!snap.exists()) {
        return { ok: false, code: 'ROOM_NOT_FOUND', message: `Room "${roomCode}" does not exist.` };
      }

      const room = snap.val();
      const now = Date.now();

      if (room.status === ROOM_STATUSES.CLOSED) {
        return { ok: false, code: 'ROOM_CLOSED', message: 'This room has been closed by the host.' };
      }

      if (typeof room.expiresAt === 'number' && room.expiresAt <= now) {
        return { ok: false, code: 'ROOM_EXPIRED', message: 'This room has expired.' };
      }

      const p1 = room.players?.player1 || null;
      const p2 = room.players?.player2 || null;
      const safeName = sanitizePlayerName(displayName || ctx.displayName, ctx.uid);

      // Reject joining if the match has already started (no match reconnection / rejoin by code)
      if (room.status === ROOM_STATUSES.STARTING) {
        return { ok: false, code: 'ROOM_STARTING', message: 'This match has already started.' };
      }

      // Allow Host to reconnect into their own existing waiting room
      if (room.hostId === ctx.uid && p1?.uid === ctx.uid) {
        await update(roomRef, {
          'players/player1/connected': true,
          'players/player1/lastSeen': now,
          updatedAt: now,
        });
        this.currentRoomCode = roomCode;
        this.currentRoom = room;
        this.localRole = 'player1';
        this._wasDisconnectedInRoom = false;

        await this._registerRoomDisconnectHandler(roomCode, 'player1', ctx);
        this._attachRoomListener(roomCode, ctx);
        this.firebase.updatePresence(true, roomCode).catch(() => {});
        this.firebase.writePlayerData({ displayName: safeName, status: 'in_room' }).catch(() => {});
        this._emit();
        return { ok: true, roomCode, role: 'player1', reconnected: true };
      }

      // Allow Player 2 to reconnect into their own existing slot
      if (p2?.uid === ctx.uid) {
        await update(roomRef, {
          'players/player2/connected': true,
          'players/player2/lastSeen': now,
          updatedAt: now,
        });
        this.currentRoomCode = roomCode;
        this.currentRoom = room;
        this.localRole = 'player2';
        this._wasDisconnectedInRoom = false;

        await this._registerRoomDisconnectHandler(roomCode, 'player2', ctx);
        this._attachRoomListener(roomCode, ctx);
        this.firebase.updatePresence(true, roomCode).catch(() => {});
        this.firebase.writePlayerData({ displayName: safeName, status: 'in_room' }).catch(() => {});
        this._emit();
        return { ok: true, roomCode, role: 'player2', reconnected: true };
      }

      // Reject joining if room is already full (3rd player) or already starting
      if (p2 && p2.uid) {
        return { ok: false, code: 'ROOM_FULL', message: 'This room is already full (2/2 players).' };
      }

      if (room.status !== ROOM_STATUSES.WAITING) {
        return { ok: false, code: 'ROOM_STARTING', message: 'This room is no longer accepting players.' };
      }

      const player2Payload = {
        uid: ctx.uid,
        displayName: safeName,
        role: 'guest',
        ready: false,
        connected: true,
        joinedAt: now,
        lastSeen: now,
      };

      await update(roomRef, {
        'players/player2': player2Payload,
        updatedAt: now,
      });

      this.currentRoomCode = roomCode;
      this.currentRoom = {
        ...room,
        updatedAt: now,
        players: {
          ...room.players,
          player2: player2Payload,
        },
      };
      this.localRole = 'player2';
      this._wasDisconnectedInRoom = false;

      await this._registerRoomDisconnectHandler(roomCode, 'player2', ctx);
      this._attachRoomListener(roomCode, ctx);
      this.firebase.updatePresence(true, roomCode).catch(() => {});
      this.firebase.writePlayerData({ displayName: safeName, status: 'in_room' }).catch(() => {});

      this._emit();
      return { ok: true, roomCode, role: 'player2', room: this.currentRoom };
    } catch (err) {
      let code = this._mapFirebaseError(err);
      let message = err?.message || 'Failed to join room.';
      // If a concurrent join race caused Firebase Rules to reject player2 write, map cleanly to ROOM_FULL/CLOSED/STARTING
      if (code === 'PERMISSION_DENIED') {
        try {
          const { ref, get } = ctx.sdk;
          const latestSnap = await get(ref(ctx.db, `${DB_PATHS.ROOMS}/${roomCode}`));
          if (latestSnap.exists()) {
            const latest = latestSnap.val();
            if (latest.status === ROOM_STATUSES.CLOSED) {
              code = 'ROOM_CLOSED';
              message = 'This room has been closed by the host.';
            } else if (latest.status === ROOM_STATUSES.STARTING) {
              code = 'ROOM_STARTING';
              message = 'This match has already started.';
            } else if (latest.players?.player2?.uid && latest.players.player2.uid !== ctx.uid) {
              code = 'ROOM_FULL';
              message = 'This room is already full (2/2 players).';
            }
          }
        } catch {
          // Keep original PERMISSION_DENIED code if re-read fails
        }
      }
      this.lastError = { code, message };
      this._emit();
      return { ok: false, code, message };
    } finally {
      this.isBusy = false;
      this._emit();
    }
  }

  /**
   * Toggle (or explicitly set) ONLY the authenticated player's own Ready status.
   */
  async toggleReady(explicitValue = null) {
    if (!this.currentRoomCode || !this.localRole || !this.currentRoom) {
      return { ok: false, code: 'NOT_IN_ROOM', message: 'You are not in a room.' };
    }
    if (
      this.currentRoom.status === ROOM_STATUSES.CLOSED ||
      this.currentRoom.status === ROOM_STATUSES.STARTING
    ) {
      return { ok: false, code: 'ROOM_LOCKED', message: 'Room readiness can no longer be changed.' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED', message: 'Not connected to Firebase.' };
    }

    const role = this.localRole;
    const otherRole = role === 'player1' ? 'player2' : 'player1';
    const me = this.currentRoom.players?.[role];
    const other = this.currentRoom.players?.[otherRole];
    if (!me) {
      return { ok: false, code: 'SLOT_MISSING', message: 'Player slot not found in room.' };
    }

    const nextReady = explicitValue === null ? !Boolean(me.ready) : Boolean(explicitValue);
    const bothReadyAndConnected =
      nextReady === true &&
      Boolean(other) &&
      other.connected === true &&
      other.ready === true;

    const nextStatus = bothReadyAndConnected ? ROOM_STATUSES.READY : ROOM_STATUSES.WAITING;
    const now = Date.now();

    try {
      const { ref, update } = ctx.sdk;
      const roomRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${this.currentRoomCode}`);
      await update(roomRef, {
        [`players/${role}/ready`]: nextReady,
        [`players/${role}/connected`]: true,
        [`players/${role}/lastSeen`]: now,
        status: nextStatus,
        updatedAt: now,
      });
      return { ok: true, ready: nextReady, status: nextStatus };
    } catch (err) {
      const code = this._mapFirebaseError(err);
      return { ok: false, code, message: err?.message || 'Failed to update ready state.' };
    }
  }

  /**
   * Host-only action to start the online match when BOTH players are connected and Ready.
   * Optionally attaches an initialized `matchId` (Phase 9) atomically so both players enter the Arena together.
   */
  async startMatch(matchId = null) {
    if (!this.currentRoomCode || !this.currentRoom) {
      return { ok: false, code: 'NOT_IN_ROOM', message: 'You are not in a room.' };
    }

    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) {
      return { ok: false, code: 'NOT_CONNECTED', message: 'Not connected to Firebase.' };
    }

    if (this.localRole !== 'player1' || this.currentRoom.hostId !== ctx.uid) {
      return { ok: false, code: 'HOST_ONLY', message: 'Only the Host can start the match.' };
    }

    const p1 = this.currentRoom.players?.player1;
    const p2 = this.currentRoom.players?.player2;
    if (!p2 || !p2.uid) {
      return { ok: false, code: 'PLAYER2_MISSING', message: 'Waiting for Player 2 to join.' };
    }
    if (!p1?.connected || !p2.connected) {
      return { ok: false, code: 'PLAYER_DISCONNECTED', message: 'Both players must be connected to start.' };
    }
    if (!p1?.ready || !p2.ready) {
      return { ok: false, code: 'PLAYERS_NOT_READY', message: 'Both players must be Ready to start.' };
    }

    try {
      const { ref, update } = ctx.sdk;
      const roomRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${this.currentRoomCode}`);
      const patch = {
        status: ROOM_STATUSES.STARTING,
        updatedAt: Date.now(),
      };
      if (typeof matchId === 'string' && matchId.length > 0) {
        patch.matchId = matchId;
      }
      await update(roomRef, patch);
      return { ok: true, status: ROOM_STATUSES.STARTING, matchId: patch.matchId || null };
    } catch (err) {
      const code = this._mapFirebaseError(err);
      return { ok: false, code, message: err?.message || 'Failed to start match.' };
    }
  }

  /**
   * Detach the local room listener & local room state without modifying Firebase.
   * Used when leaving an online match to Main Menu so stale STARTING room snapshots
   * never pull the player back into a finished or exited Arena, while preserving
   * active matches for Room Code reconnection.
   */
  detachLocalRoom({ silent = true } = {}) {
    this._detachRoomListener();
    if (this._disconnectHandle) {
      this._disconnectHandle.cancel().catch(() => {});
      this._disconnectHandle = null;
    }
    this.currentRoomCode = null;
    this.currentRoom = null;
    this.localRole = null;
    this._wasDisconnectedInRoom = false;
    if (!silent) {
      this._emit();
    }
  }

  /**
   * Safely leave the active room:
   * - Cancels onDisconnect hooks first
   * - Host leaving sets room status to CLOSED
   * - Player 2 leaving removes player2 slot and resets room status to WAITING
   */
  async leaveRoom({ silent = false } = {}) {
    const roomCode = this.currentRoomCode;
    const role = this.localRole;
    const room = this.currentRoom;

    // Detach listener immediately so we don't process our own leave write as an external notice
    this._detachRoomListener();

    const ctx = this.firebase.getDatabaseContext();
    if (this._disconnectHandle) {
      try {
        await this._disconnectHandle.cancel();
      } catch {
        // Ignore if already offline
      }
      this._disconnectHandle = null;
    }

    this.currentRoomCode = null;
    this.currentRoom = null;
    this.localRole = null;
    this._wasDisconnectedInRoom = false;

    if (roomCode && role && ctx.ok) {
      try {
        const { ref, update } = ctx.sdk;
        const roomRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${roomCode}`);
        const now = Date.now();

        if (role === 'player1') {
          if (room?.status !== ROOM_STATUSES.CLOSED) {
            await update(roomRef, {
              'players/player1/connected': false,
              'players/player1/ready': false,
              'players/player1/lastSeen': now,
              status: ROOM_STATUSES.CLOSED,
              updatedAt: now,
            });
          }
        } else if (role === 'player2') {
          const patch = {
            'players/player2': null,
            updatedAt: now,
          };
          if (room?.status === ROOM_STATUSES.WAITING || room?.status === ROOM_STATUSES.READY) {
            patch.status = ROOM_STATUSES.WAITING;
          }
          await update(roomRef, patch);
        }
      } catch {
        // Best-effort cleanup if room already closed or network dropped
      }

      this.firebase.updatePresence(true, null).catch(() => {});
      this.firebase.writePlayerData({ status: 'idle' }).catch(() => {});
    }

    if (!silent) {
      this._emit();
    }
    return { ok: true };
  }

  /**
   * Compute a clean read-only snapshot for the Waiting Lobby UI.
   */
  getLobbySnapshot() {
    const fbSnap = this.firebase.getStatusSnapshot();
    const room = this.currentRoom;
    const p1 = room?.players?.player1 || null;
    const p2 = room?.players?.player2 || null;

    const isHost = Boolean(room && this.localRole === 'player1' && room.hostId === fbSnap.session?.uid);
    const localPlayer = this.localRole && room?.players ? room.players[this.localRole] || null : null;
    const bothConnected = Boolean(p1?.connected && p2?.connected);
    const bothReady = Boolean(p1?.ready && p2?.ready);
    const canStartMatch =
      isHost &&
      bothConnected &&
      bothReady &&
      (room?.status === ROOM_STATUSES.READY || room?.status === ROOM_STATUSES.WAITING);

    return {
      inRoom: Boolean(this.currentRoomCode && room),
      roomCode: this.currentRoomCode,
      matchId: room?.matchId || null,
      gameMode: room?.gameMode || GAME_MODES.BEST_OF_3,
      localRole: this.localRole,
      isHost,
      isBusy: this.isBusy,
      connectionStatus: fbSnap.status,
      localUid: fbSnap.session?.uid || null,
      status: room?.status || null,
      hostId: room?.hostId || null,
      createdAt: room?.createdAt || null,
      expiresAt: room?.expiresAt || null,
      player1: p1 ? { ...p1 } : null,
      player2: p2 ? { ...p2 } : null,
      localReady: Boolean(localPlayer?.ready),
      bothConnected,
      bothReady,
      canStartMatch,
      lastError: this.lastError,
    };
  }

  // -------------------------------------------------------------------------
  // Internal Realtime Listeners & Disconnect/Reconnect Helpers
  // -------------------------------------------------------------------------

  async _registerRoomDisconnectHandler(roomCode, role, ctx) {
    const { ref, onDisconnect, serverTimestamp } = ctx.sdk;
    if (this._disconnectHandle) {
      try {
        await this._disconnectHandle.cancel();
      } catch {
        // Ignore
      }
    }
    const playerRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${roomCode}/players/${role}`);
    const handle = onDisconnect(playerRef);
    await handle.update({
      connected: false,
      ready: false,
      lastSeen: serverTimestamp(),
    });
    this._disconnectHandle = handle;
  }

  async _handleReconnectedToRoom() {
    if (!this.currentRoomCode || !this.localRole) return;
    const ctx = this.firebase.getDatabaseContext();
    if (!ctx.ok) return;

    const { ref, update } = ctx.sdk;
    const roomRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${this.currentRoomCode}`);
    const now = Date.now();

    try {
      await this._registerRoomDisconnectHandler(this.currentRoomCode, this.localRole, ctx);
      await update(roomRef, {
        [`players/${this.localRole}/connected`]: true,
        [`players/${this.localRole}/lastSeen`]: now,
        updatedAt: now,
      });
      this.firebase.updatePresence(true, this.currentRoomCode).catch(() => {});
      this.onRoomNotice?.({ type: 'info', code: 'RECONNECTED', roomCode: this.currentRoomCode });
    } catch {
      // Room may have closed while disconnected; live listener will notify cleanly
    }
  }

  _attachRoomListener(roomCode, ctx) {
    this._detachRoomListener();
    const { ref, onValue, update } = ctx.sdk;
    const roomRef = ref(ctx.db, `${DB_PATHS.ROOMS}/${roomCode}`);

    this._roomUnsubscribe = onValue(
      roomRef,
      (snap) => {
        if (this.currentRoomCode !== roomCode) return;

        if (!snap.exists()) {
          this.currentRoom = null;
          this.onRoomNotice?.({ type: 'error', code: 'ROOM_DELETED', roomCode });
          this._emit();
          return;
        }

        const room = snap.val();
        const prevStatus = this.currentRoom?.status || null;
        this.currentRoom = room;

        const p1 = room.players?.player1 || null;
        const p2 = room.players?.player2 || null;

        // If room was READY but someone disconnected or left, Host gently reconciles back to WAITING
        if (
          this.localRole === 'player1' &&
          room.hostId === ctx.uid &&
          room.status === ROOM_STATUSES.READY &&
          (!p2 || !p2.connected || !p2.ready || !p1?.connected || !p1?.ready)
        ) {
          update(roomRef, { status: ROOM_STATUSES.WAITING, updatedAt: Date.now() }).catch(() => {});
        }

        // If Player 2 left while Host was Ready, reset Host's own ready flag to avoid stale ready state
        if (
          this.localRole === 'player1' &&
          room.hostId === ctx.uid &&
          !p2 &&
          p1?.ready === true &&
          room.status === ROOM_STATUSES.WAITING
        ) {
          update(roomRef, {
            'players/player1/ready': false,
            updatedAt: Date.now(),
          }).catch(() => {});
        }

        if (room.status === ROOM_STATUSES.CLOSED && prevStatus !== ROOM_STATUSES.CLOSED) {
          this.onRoomNotice?.({ type: 'warning', code: 'ROOM_CLOSED', roomCode });
        } else if (room.status === ROOM_STATUSES.STARTING && prevStatus !== ROOM_STATUSES.STARTING) {
          this.onRoomNotice?.({
            type: 'success',
            code: 'MATCH_STARTING',
            roomCode,
            matchId: room.matchId || null,
          });
        }

        this._emit();
      },
      (err) => {
        this.lastError = {
          code: this._mapFirebaseError(err),
          message: err?.message || 'Room synchronization error.',
        };
        this._emit();
      }
    );
  }

  _detachRoomListener() {
    if (this._roomUnsubscribe) {
      try {
        this._roomUnsubscribe();
      } catch {
        // Ignore
      }
      this._roomUnsubscribe = null;
    }
  }

  _mapFirebaseError(err) {
    const raw = String(err?.code || err?.message || '').toUpperCase();
    if (raw.includes('PERMISSION_DENIED')) return 'PERMISSION_DENIED';
    if (raw.includes('NETWORK')) return 'NETWORK_ERROR';
    return 'FIREBASE_ERROR';
  }

  _emit() {
    this.onRoomChange?.(this.getLobbySnapshot());
  }
}
