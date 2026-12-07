/**
 * MAIN ASKAR ONLINE — Firebase Realtime Database Service (Phase 7)
 *
 * Establishes the backend foundation for future online multiplayer phases:
 * - Official Firebase Web Modular SDK (ESM CDN — static GitHub Pages compatible)
 * - Firebase Spark Plan (Free) ONLY — strict zero-cost policy
 * - Anonymous Authentication player session foundation
 * - Connection state monitoring & graceful offline fallback
 * - Reusable Realtime Database sync helpers (players, rooms, presence)
 *
 * NOTE: Phase 7 intentionally does NOT implement online rooms, matchmaking,
 * or online combat synchronization. Local 1v1 gameplay works 100% offline.
 */

import {
  FIREBASE_SDK_URLS,
  FIREBASE_WEB_CONFIG,
  DB_PATHS,
  isFirebaseConfigComplete,
} from './firebase-config.js';

export const CONNECTION_STATES = Object.freeze({
  DISCONNECTED: 'DISCONNECTED',
  CONNECTING: 'CONNECTING',
  CONNECTED: 'CONNECTED',
  CONNECTION_ERROR: 'CONNECTION_ERROR',
});

// Backwards-compatible export preserved from Phase 1 stub
export const MULTIPLAYER_STATUS = Object.freeze({
  OFFLINE_PROTOTYPE: CONNECTION_STATES.DISCONNECTED,
  ...CONNECTION_STATES,
});

const VALID_PLAYER_STATUSES = new Set(['idle', 'in_room', 'in_match']);
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{4,12}$/;
const DEFAULT_CONNECT_TIMEOUT_MS = 10000;

function withTimeout(promise, ms, timeoutCode = 'connection-timeout') {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error(`Firebase operation timed out after ${ms}ms.`);
      err.code = timeoutCode;
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    clearTimeout(timerId);
  });
}

function sanitizeDisplayName(name, fallbackUid = '') {
  const raw = typeof name === 'string' ? name.trim() : '';
  if (raw.length >= 1) {
    return raw.slice(0, 24);
  }
  const suffix = fallbackUid ? fallbackUid.slice(0, 4).toUpperCase() : '0000';
  return `ASKAR-${suffix}`;
}

export class FirebaseService {
  constructor(defaultConfig = FIREBASE_WEB_CONFIG) {
    this._defaultConfig = defaultConfig;
    this._activeConfig = defaultConfig;

    this.status = CONNECTION_STATES.DISCONNECTED;
    this.configured = isFirebaseConfigComplete(defaultConfig);
    this.reason = this.configured ? 'IDLE' : 'NOT_CONFIGURED';
    this.error = null;

    this.session = {
      uid: null,
      isAnonymous: false,
      displayName: null,
    };

    // SDK module references (loaded lazily only when configured)
    this._sdk = null;
    this._app = null;
    this._auth = null;
    this._db = null;

    // Lifecycle & subscription tracking
    this._initRunId = 0;
    this._playerCreatedAt = null;
    this._authUnsubscribe = null;
    this._connectedUnsubscribe = null;
    this._activeListeners = new Set();
    this._statusSubscribers = new Set();
    this._networkEventsBound = false;
  }

  /**
   * Subscribe to connection & session status changes.
   * Immediately invokes listener with the current status snapshot.
   * @param {(snapshot: ReturnType<FirebaseService['getStatusSnapshot']>) => void} listener
   * @returns {() => void} unsubscribe
   */
  onStatusChange(listener) {
    if (typeof listener !== 'function') {
      return () => {};
    }
    this._statusSubscribers.add(listener);
    listener(this.getStatusSnapshot());
    return () => {
      this._statusSubscribers.delete(listener);
    };
  }

  /**
   * Return an immutable snapshot of Firebase connectivity and anonymous session state.
   */
  getStatusSnapshot() {
    return Object.freeze({
      status: this.status,
      configured: this.configured,
      reason: this.reason,
      error: this.error ? { ...this.error } : null,
      session: { ...this.session },
    });
  }

  /**
   * Expose the active authenticated Firebase Realtime Database context
   * for modular services (such as Phase 8 RoomManager) when connected.
   */
  getDatabaseContext() {
    const guard = this._requireConnectedSession();
    if (!guard.ok) {
      return { ok: false, error: guard.error };
    }
    return {
      ok: true,
      db: this._db,
      sdk: this._sdk.database,
      uid: this.session.uid,
      displayName: this.session.displayName || sanitizeDisplayName('', this.session.uid),
    };
  }

  /**
   * Initialize Firebase Realtime Database and Anonymous Authentication.
   * Non-blocking for local gameplay: if unconfigured or unreachable, degrades cleanly.
   *
   * @param {Record<string, string>|null} [overrideConfig=null] Optional config override
   * @param {{ timeoutMs?: number }} [options]
   */
  async init(overrideConfig = null, options = {}) {
    const runId = ++this._initRunId;
    const cfg = overrideConfig || this._defaultConfig;
    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : DEFAULT_CONNECT_TIMEOUT_MS;

    this._activeConfig = cfg;
    this.configured = isFirebaseConfigComplete(cfg);
    this._bindNetworkEventsOnce();

    // Cleanly tear down any prior app/listeners before initializing
    await this._teardownInternal({ removePresence: false });

    if (!this.configured) {
      this._setState(CONNECTION_STATES.DISCONNECTED, {
        reason: 'NOT_CONFIGURED',
        error: null,
      });
      return {
        ok: false,
        status: this.status,
        reason: this.reason,
        message: 'Firebase Spark config is not set yet. Local 1v1 mode works offline.',
      };
    }

    this._setState(CONNECTION_STATES.CONNECTING, {
      reason: 'INITIALIZING',
      error: null,
    });

    try {
      const sdk = await withTimeout(this._loadOfficialSdk(), timeoutMs, 'sdk-load-timeout');
      if (runId !== this._initRunId) {
        return { ok: false, status: this.status, reason: 'SUPERSEDED' };
      }

      const appName = `main-askar-spark-${runId}`;
      this._app = sdk.app.initializeApp(
        {
          apiKey: cfg.apiKey.trim(),
          authDomain: cfg.authDomain.trim(),
          databaseURL: cfg.databaseURL.trim(),
          projectId: cfg.projectId.trim(),
          storageBucket: (cfg.storageBucket || '').trim(),
          messagingSenderId: (cfg.messagingSenderId || '').trim(),
          appId: cfg.appId.trim(),
        },
        appName
      );

      this._auth = sdk.auth.getAuth(this._app);
      this._db = sdk.database.getDatabase(this._app);

      // Observe anonymous auth session state
      this._authUnsubscribe = sdk.auth.onAuthStateChanged(this._auth, (user) => {
        if (runId !== this._initRunId) return;
        if (user) {
          this.session = {
            uid: user.uid,
            isAnonymous: Boolean(user.isAnonymous),
            displayName: sanitizeDisplayName(this.session.displayName, user.uid),
          };
        } else {
          this.session = { uid: null, isAnonymous: false, displayName: null };
        }
        this._emitStatus();
      });

      // Sign in anonymously (zero-cost Spark plan, no password or personal info required)
      const cred = await withTimeout(
        sdk.auth.signInAnonymously(this._auth),
        timeoutMs,
        'auth-timeout'
      );
      if (runId !== this._initRunId) {
        return { ok: false, status: this.status, reason: 'SUPERSEDED' };
      }

      const uid = cred?.user?.uid || this._auth.currentUser?.uid || null;
      this.session = {
        uid,
        isAnonymous: true,
        displayName: sanitizeDisplayName(this.session.displayName, uid || ''),
      };

      // Monitor live Realtime Database connection state via `.info/connected`
      await this._attachConnectionMonitor(runId, timeoutMs);

      if (runId !== this._initRunId) {
        return { ok: false, status: this.status, reason: 'SUPERSEDED' };
      }

      return {
        ok: this.status === CONNECTION_STATES.CONNECTED,
        status: this.status,
        uid: this.session.uid,
      };
    } catch (err) {
      if (runId !== this._initRunId) {
        return { ok: false, status: this.status, reason: 'SUPERSEDED' };
      }
      await this._teardownInternal({ removePresence: false });
      const normalized = this._normalizeError(err);
      this._setState(CONNECTION_STATES.CONNECTION_ERROR, {
        reason: normalized.code,
        error: normalized,
      });
      return {
        ok: false,
        status: this.status,
        error: normalized,
      };
    }
  }

  /**
   * Re-attempt Firebase connection after a disconnect or error.
   */
  async reconnect() {
    return this.init(this._activeConfig);
  }

  /**
   * Cleanly disconnect from Firebase and clear temporary presence/session listeners.
   */
  async disconnect() {
    ++this._initRunId;
    await this.clearSessionData();
    await this._teardownInternal({ removePresence: false });
    this._setState(CONNECTION_STATES.DISCONNECTED, {
      reason: this.configured ? 'MANUAL_DISCONNECT' : 'NOT_CONFIGURED',
      error: null,
    });
    return { ok: true, status: this.status };
  }

  /**
   * Write minimal authenticated player profile data to `/players/{uid}`.
   * Enforces schema rules defined in `database.rules.json`.
   * @param {{ displayName?: string, status?: 'idle'|'in_room'|'in_match' }} [partialProfile]
   */
  async writePlayerData(partialProfile = {}) {
    const guard = this._requireConnectedSession();
    if (!guard.ok) return guard;

    try {
      const { ref, get, set } = this._sdk.database;
      const uid = this.session.uid;
      const playerRef = ref(this._db, `${DB_PATHS.PLAYERS}/${uid}`);
      const now = Date.now();

      // Preserve immutable `createdAt` timestamp if a record already exists
      if (this._playerCreatedAt === null) {
        const existingSnap = await get(playerRef);
        const existingVal = existingSnap.exists() ? existingSnap.val() : null;
        this._playerCreatedAt =
          existingVal && typeof existingVal.createdAt === 'number' ? existingVal.createdAt : now;
      }

      const displayName = sanitizeDisplayName(
        partialProfile.displayName ?? this.session.displayName,
        uid
      );
      const status = VALID_PLAYER_STATUSES.has(partialProfile.status)
        ? partialProfile.status
        : 'idle';

      const payload = {
        displayName,
        createdAt: this._playerCreatedAt,
        lastSeen: now,
        status,
      };

      await set(playerRef, payload);
      this.session.displayName = displayName;
      this._emitStatus();

      return { ok: true, path: `${DB_PATHS.PLAYERS}/${uid}`, data: payload };
    } catch (err) {
      return { ok: false, error: this._normalizeError(err) };
    }
  }

  /**
   * Read room metadata once from `/rooms/{roomId}`.
   * @param {string} roomId
   */
  async readRoomData(roomId) {
    const cleanId = typeof roomId === 'string' ? roomId.trim() : '';
    if (!ROOM_ID_PATTERN.test(cleanId)) {
      return {
        ok: false,
        error: {
          code: 'invalid-room-id',
          message: 'Room ID must be 4–12 letters, numbers, dashes, or underscores.',
        },
      };
    }

    const guard = this._requireConnectedSession();
    if (!guard.ok) return guard;

    try {
      const { ref, get } = this._sdk.database;
      const roomRef = ref(this._db, `${DB_PATHS.ROOMS}/${cleanId}`);
      const snap = await get(roomRef);
      return {
        ok: true,
        exists: snap.exists(),
        data: snap.exists() ? snap.val() : null,
      };
    } catch (err) {
      return { ok: false, error: this._normalizeError(err) };
    }
  }

  /**
   * Subscribe to realtime updates at `/rooms/{roomId}`.
   * Returns a safe unsubscribe callback even if currently disconnected.
   * @param {string} roomId
   * @param {(data: Record<string, unknown>|null) => void} onData
   * @param {(error: { code: string, message: string }) => void} [onError]
   * @returns {() => void} unsubscribe
   */
  listenRoomUpdates(roomId, onData, onError) {
    const cleanId = typeof roomId === 'string' ? roomId.trim() : '';
    if (!ROOM_ID_PATTERN.test(cleanId)) {
      onError?.({
        code: 'invalid-room-id',
        message: 'Room ID must be 4–12 letters, numbers, dashes, or underscores.',
      });
      return () => {};
    }

    const guard = this._requireConnectedSession();
    if (!guard.ok) {
      onError?.(guard.error);
      return () => {};
    }

    const { ref, onValue } = this._sdk.database;
    const roomRef = ref(this._db, `${DB_PATHS.ROOMS}/${cleanId}`);

    const rawUnsub = onValue(
      roomRef,
      (snap) => {
        onData?.(snap.exists() ? snap.val() : null);
      },
      (err) => {
        onError?.(this._normalizeError(err));
      }
    );

    const safeUnsub = () => {
      try {
        rawUnsub();
      } catch {
        // Ignore already-detached listener
      }
      this._activeListeners.delete(safeUnsub);
    };

    this._activeListeners.add(safeUnsub);
    return safeUnsub;
  }

  /**
   * Update minimal online presence at `/presence/{uid}` with automatic disconnect cleanup.
   * @param {boolean} [online=true]
   * @param {string|null} [currentRoomId=null]
   */
  async updatePresence(online = true, currentRoomId = null) {
    const guard = this._requireConnectedSession();
    if (!guard.ok) return guard;

    try {
      const { ref, set, remove, onDisconnect } = this._sdk.database;
      const uid = this.session.uid;
      const presenceRef = ref(this._db, `${DB_PATHS.PRESENCE}/${uid}`);

      if (!online) {
        await remove(presenceRef);
        return { ok: true, online: false };
      }

      const payload = {
        online: true,
        lastChanged: Date.now(),
      };
      if (typeof currentRoomId === 'string' && ROOM_ID_PATTERN.test(currentRoomId.trim())) {
        payload.currentRoomId = currentRoomId.trim();
      }

      // Register server-side cleanup so temporary presence is removed if the tab closes
      await onDisconnect(presenceRef).remove();
      await set(presenceRef, payload);

      return { ok: true, online: true, data: payload };
    } catch (err) {
      return { ok: false, error: this._normalizeError(err) };
    }
  }

  /**
   * Detach active database listeners and remove temporary presence records cleanly.
   */
  async clearSessionData() {
    for (const unsub of Array.from(this._activeListeners)) {
      unsub();
    }
    this._activeListeners.clear();

    if (this._sdk && this._db && this.session.uid && this.status === CONNECTION_STATES.CONNECTED) {
      try {
        const { ref, remove } = this._sdk.database;
        const presenceRef = ref(this._db, `${DB_PATHS.PRESENCE}/${this.session.uid}`);
        await remove(presenceRef);
      } catch {
        // Ignore cleanup failure when already offline
      }
    }

    return { ok: true };
  }

  // -------------------------------------------------------------------------
  // Internal SDK, Connection Monitoring & Error Handling Helpers
  // -------------------------------------------------------------------------

  async _loadOfficialSdk() {
    if (this._sdk) return this._sdk;
    const [app, auth, database] = await Promise.all([
      import(FIREBASE_SDK_URLS.app),
      import(FIREBASE_SDK_URLS.auth),
      import(FIREBASE_SDK_URLS.database),
    ]);
    this._sdk = { app, auth, database };
    return this._sdk;
  }

  _attachConnectionMonitor(runId, timeoutMs) {
    return new Promise((resolve, reject) => {
      const { ref, onValue } = this._sdk.database;
      const connectedRef = ref(this._db, '.info/connected');
      let settled = false;

      const timerId = setTimeout(() => {
        if (!settled) {
          settled = true;
          const err = new Error('Realtime Database connection could not be established in time.');
          err.code = 'database-connect-timeout';
          reject(err);
        }
      }, timeoutMs);

      this._connectedUnsubscribe = onValue(
        connectedRef,
        (snap) => {
          if (runId !== this._initRunId) return;
          const isConnected = snap.val() === true;

          if (isConnected) {
            this._setState(CONNECTION_STATES.CONNECTED, {
              reason: 'ONLINE',
              error: null,
            });
            // Best-effort initial player & presence sync (never fails connection if rules differ)
            this.updatePresence(true).catch(() => {});
            this.writePlayerData({ status: 'idle' }).catch(() => {});

            if (!settled) {
              settled = true;
              clearTimeout(timerId);
              resolve(true);
            }
          } else if (settled) {
            // Live disconnect after previously being connected (SDK auto-reconnects when network returns)
            this._setState(CONNECTION_STATES.DISCONNECTED, {
              reason: 'NETWORK_LOST',
              error: null,
            });
          }
        },
        (err) => {
          if (runId !== this._initRunId) return;
          if (!settled) {
            settled = true;
            clearTimeout(timerId);
            reject(err);
          } else {
            const normalized = this._normalizeError(err);
            this._setState(CONNECTION_STATES.CONNECTION_ERROR, {
              reason: normalized.code,
              error: normalized,
            });
          }
        }
      );
    });
  }

  async _teardownInternal({ removePresence }) {
    if (removePresence) {
      await this.clearSessionData();
    } else {
      for (const unsub of Array.from(this._activeListeners)) {
        unsub();
      }
      this._activeListeners.clear();
    }

    if (this._connectedUnsubscribe) {
      try {
        this._connectedUnsubscribe();
      } catch {
        // Ignore
      }
      this._connectedUnsubscribe = null;
    }

    if (this._authUnsubscribe) {
      try {
        this._authUnsubscribe();
      } catch {
        // Ignore
      }
      this._authUnsubscribe = null;
    }

    if (this._app && this._sdk?.app?.deleteApp) {
      try {
        await this._sdk.app.deleteApp(this._app);
      } catch {
        // Ignore teardown errors
      }
    }

    this._app = null;
    this._auth = null;
    this._db = null;
    this._playerCreatedAt = null;
    this.session = { uid: null, isAnonymous: false, displayName: null };
  }

  _bindNetworkEventsOnce() {
    if (this._networkEventsBound || typeof window === 'undefined') return;
    this._networkEventsBound = true;

    window.addEventListener('offline', () => {
      if (this.configured && this.status === CONNECTION_STATES.CONNECTED) {
        this._setState(CONNECTION_STATES.DISCONNECTED, {
          reason: 'BROWSER_OFFLINE',
          error: null,
        });
      }
    });

    window.addEventListener('online', () => {
      if (
        this.configured &&
        (this.status === CONNECTION_STATES.DISCONNECTED ||
          this.status === CONNECTION_STATES.CONNECTION_ERROR)
      ) {
        this.reconnect();
      }
    });
  }

  _requireConnectedSession() {
    if (!this.configured) {
      return {
        ok: false,
        error: {
          code: 'not-configured',
          message: 'Firebase Spark config has not been configured yet.',
        },
      };
    }
    if (this.status !== CONNECTION_STATES.CONNECTED || !this._db || !this.session.uid) {
      return {
        ok: false,
        error: {
          code: 'not-connected',
          message: 'Firebase Realtime Database is currently disconnected.',
        },
      };
    }
    return { ok: true };
  }

  _setState(nextStatus, { reason, error }) {
    this.status = nextStatus;
    this.reason = reason || nextStatus;
    this.error = error || null;
    this._emitStatus();
  }

  _emitStatus() {
    const snap = this.getStatusSnapshot();
    for (const fn of this._statusSubscribers) {
      try {
        fn(snap);
      } catch {
        // Keep status notification loop resilient
      }
    }
  }

  _normalizeError(err) {
    const code = typeof err?.code === 'string' ? err.code : 'firebase-error';
    const message =
      typeof err?.message === 'string' && err.message.trim().length > 0
        ? err.message.trim()
        : 'Unable to connect to Firebase Realtime Database.';
    return { code, message };
  }
}

export const firebaseService = new FirebaseService();
export const multiplayerService = firebaseService;
