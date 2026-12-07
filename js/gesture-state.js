/**
 * MAIN ASKAR ONLINE — Hand Gesture State & Validation Manager (Phase 4)
 * Strictly decoupled from combat resolution logic.
 * Manages per-player pending (preview) and confirmed (arena-locked) hand gestures,
 * validates inputs, and prevents accidental double selection or double confirmation.
 */

import { getGestureConfig } from './gesture-config.js';

const VALID_SLOTS = new Set(['player1', 'player2']);
const DEFAULT_DEBOUNCE_MS = 140;

export class GestureStateManager {
  /**
   * @param {{
   *   debounceMs?: number,
   *   onChange?: (snapshot: object, eventInfo: { type: string, slot?: string, gestureId?: string|null }) => void
   * }} [options]
   */
  constructor(options = {}) {
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    this.onChange = options.onChange || null;

    this.activeSlot = 'player1';
    this._lastActionAt = 0;

    this.players = {
      player1: {
        pendingGestureId: null,
        confirmedGestureId: null,
        confirmedAt: 0,
      },
      player2: {
        pendingGestureId: null,
        confirmedGestureId: null,
        confirmedAt: 0,
      },
    };
  }

  /**
   * Validate a player slot identifier.
   */
  validateSlot(slot) {
    return VALID_SLOTS.has(slot);
  }

  /**
   * Validate a gesture identifier against the configurable gesture catalog.
   */
  validateGestureId(gestureId) {
    return Boolean(gestureId && getGestureConfig(gestureId));
  }

  /**
   * Guard against rapid accidental double-taps / double-clicks.
   */
  _isDebounced(now = performance.now()) {
    if (now - this._lastActionAt < this.debounceMs) {
      return true;
    }
    this._lastActionAt = now;
    return false;
  }

  setActiveSlot(slot) {
    if (!this.validateSlot(slot) || slot === this.activeSlot) {
      return { ok: false, reason: 'unchanged_or_invalid_slot' };
    }
    this.activeSlot = slot;
    this._emit({ type: 'slot_changed', slot });
    return { ok: true, slot };
  }

  /**
   * Select a gesture as pending preview BEFORE confirmation.
   * Selecting the already-pending gesture does not duplicate or re-trigger.
   */
  selectPending(slot, gestureId, { bypassDebounce = false } = {}) {
    if (!this.validateSlot(slot)) {
      return { ok: false, reason: 'invalid_slot' };
    }
    if (!this.validateGestureId(gestureId)) {
      return { ok: false, reason: 'invalid_gesture' };
    }

    const p = this.players[slot];
    if (p.pendingGestureId === gestureId) {
      return { ok: false, reason: 'already_selected' };
    }
    if (!bypassDebounce && this._isDebounced()) {
      return { ok: false, reason: 'debounced' };
    }

    p.pendingGestureId = gestureId;
    this._emit({ type: 'pending_selected', slot, gestureId });
    return { ok: true, slot, gestureId };
  }

  /**
   * Confirm the currently pending gesture for a player slot and display it in the arena.
   */
  confirm(slot, { bypassDebounce = false } = {}) {
    if (!this.validateSlot(slot)) {
      return { ok: false, reason: 'invalid_slot' };
    }

    const p = this.players[slot];
    if (!p.pendingGestureId || !this.validateGestureId(p.pendingGestureId)) {
      return { ok: false, reason: 'no_pending_selection' };
    }
    if (!bypassDebounce && this._isDebounced()) {
      return { ok: false, reason: 'debounced' };
    }

    const confirmedId = p.pendingGestureId;
    p.confirmedGestureId = confirmedId;
    p.pendingGestureId = null;
    p.confirmedAt = Date.now();

    this._emit({ type: 'gesture_confirmed', slot, gestureId: confirmedId });
    return { ok: true, slot, gestureId: confirmedId };
  }

  /**
   * Cancel pending selection; if no pending selection exists, clears the confirmed gesture.
   */
  cancel(slot, { bypassDebounce = false } = {}) {
    if (!this.validateSlot(slot)) {
      return { ok: false, reason: 'invalid_slot' };
    }

    const p = this.players[slot];
    if (!p.pendingGestureId && !p.confirmedGestureId) {
      return { ok: false, reason: 'nothing_to_cancel' };
    }
    if (!bypassDebounce && this._isDebounced()) {
      return { ok: false, reason: 'debounced' };
    }

    if (p.pendingGestureId) {
      p.pendingGestureId = null;
      this._emit({ type: 'pending_cancelled', slot, gestureId: null });
      return { ok: true, slot, cleared: 'pending' };
    }

    p.confirmedGestureId = null;
    p.confirmedAt = 0;
    this._emit({ type: 'confirmed_cleared', slot, gestureId: null });
    return { ok: true, slot, cleared: 'confirmed' };
  }

  canConfirm(slot) {
    if (!this.validateSlot(slot)) return false;
    return Boolean(this.players[slot].pendingGestureId);
  }

  canCancel(slot) {
    if (!this.validateSlot(slot)) return false;
    const p = this.players[slot];
    return Boolean(p.pendingGestureId || p.confirmedGestureId);
  }

  getPlayerState(slot) {
    if (!this.validateSlot(slot)) return null;
    const p = this.players[slot];
    return {
      slot,
      pendingGestureId: p.pendingGestureId,
      confirmedGestureId: p.confirmedGestureId,
      displayGestureId: p.pendingGestureId || p.confirmedGestureId,
      isPreview: Boolean(p.pendingGestureId),
      isConfirmed: Boolean(!p.pendingGestureId && p.confirmedGestureId),
    };
  }

  /**
   * Read-only match gesture snapshot prepared for future Phase 5 combat resolution.
   */
  getMatchSnapshot() {
    return {
      activeSlot: this.activeSlot,
      player1: this.getPlayerState('player1'),
      player2: this.getPlayerState('player2'),
      bothConfirmed: Boolean(
        this.players.player1.confirmedGestureId &&
        this.players.player2.confirmedGestureId
      ),
    };
  }

  _emit(eventInfo) {
    if (typeof this.onChange === 'function') {
      this.onChange(this.getMatchSnapshot(), eventInfo);
    }
  }
}
