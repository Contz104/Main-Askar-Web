/**
 * MAIN ASKAR ONLINE — Reusable Hand Gesture Selection UI (Phase 4)
 * Dynamically renders available gestures from gesture-config.js,
 * supports mouse, touchscreen, and keyboard selection, shows pre-confirmation
 * preview state, and exposes Confirm & Cancel actions with double-tap protection.
 */

import { listGestures, getGestureDisplayName } from './gesture-config.js';
import { t } from './i18n.js';

export class GestureSelectorUI {
  /**
   * @param {{
   *   container: HTMLElement,
   *   gestureState: import('./gesture-state.js').GestureStateManager,
   *   audioManager: import('./audio.js').AudioManager,
   *   isArenaActive: () => boolean,
   *   language?: string
   * }} options
   */
  constructor({ container, gestureState, audioManager, isArenaActive, language = 'en' }) {
    this.container = container;
    this.gestureState = gestureState;
    this.audio = audioManager;
    this.isArenaActive = isArenaActive;
    this.lang = language;
    this._bound = false;

    this.elements = {
      slotButtons: null,
      grid: null,
      previewBanner: null,
      btnConfirm: null,
      btnCancel: null,
    };

    this._renderStructure();
    this._bindEventsOnce();
    this.sync();
  }

  _renderStructure() {
    const gestures = listGestures();

    this.container.innerHTML = `
      <div class="gesture-toolbar">
        <div class="gesture-slot-switch" role="group" aria-label="Select player side">
          <button type="button" class="arcade-btn arcade-btn-xs gesture-slot-btn" data-gesture-slot="player1" aria-pressed="true">
            P1 RED
          </button>
          <button type="button" class="arcade-btn arcade-btn-xs gesture-slot-btn" data-gesture-slot="player2" aria-pressed="false">
            P2 BLUE
          </button>
        </div>
        <span class="gesture-preview-banner" id="gesture-preview-banner" role="status" aria-live="polite"></span>
      </div>

      <div class="gesture-cards-grid" id="gesture-cards-grid" role="group" aria-label="Available hand gestures">
        ${gestures
          .map(
            (g) => `
          <button
            type="button"
            class="gesture-card-btn"
            data-gesture-id="${g.id}"
            aria-pressed="false"
            title="${g.name} [${g.hotkey}]">
            <span class="gesture-hotkey" aria-hidden="true">${g.hotkey}</span>
            <img src="${g.src}" alt="${g.name}" class="pixel-img gesture-card-img" width="40" height="40">
            <span class="gesture-card-name" data-gesture-label="${g.id}">${g.name}</span>
          </button>`
          )
          .join('')}
      </div>

      <div class="gesture-confirm-bar">
        <button type="button" id="btn-gesture-cancel" class="arcade-btn arcade-btn-small gesture-cancel-btn" disabled>
          CANCEL
        </button>
        <button type="button" id="btn-gesture-confirm" class="arcade-btn arcade-btn-small arcade-btn-primary gesture-confirm-btn" disabled>
          CONFIRM GESTURE
        </button>
      </div>
    `;

    this.elements.slotButtons = this.container.querySelectorAll('[data-gesture-slot]');
    this.elements.grid = this.container.querySelector('#gesture-cards-grid');
    this.elements.previewBanner = this.container.querySelector('#gesture-preview-banner');
    this.elements.btnConfirm = this.container.querySelector('#btn-gesture-confirm');
    this.elements.btnCancel = this.container.querySelector('#btn-gesture-cancel');
  }

  _bindEventsOnce() {
    if (this._bound) return;
    this._bound = true;

    // Single delegated click listener inside the gesture selector container
    this.container.addEventListener('click', (event) => {
      const slotBtn = event.target.closest('button[data-gesture-slot]');
      if (slotBtn && !slotBtn.disabled) {
        const res = this.gestureState.setActiveSlot(slotBtn.dataset.gestureSlot);
        if (res.ok) this.audio?.playSfx('uiClick');
        return;
      }

      const cardBtn = event.target.closest('button[data-gesture-id]');
      if (cardBtn && !cardBtn.disabled) {
        const res = this.gestureState.selectPending(
          this.gestureState.activeSlot,
          cardBtn.dataset.gestureId
        );
        if (res.ok) this.audio?.playSfx('uiClick');
        return;
      }

      if (event.target.closest('#btn-gesture-confirm')) {
        const res = this.gestureState.confirm(this.gestureState.activeSlot);
        if (res.ok) this.audio?.playSfx('uiStart');
        return;
      }

      if (event.target.closest('#btn-gesture-cancel')) {
        const res = this.gestureState.cancel(this.gestureState.activeSlot);
        if (res.ok) this.audio?.playSfx('uiBack');
      }
    });

    // Keyboard shortcuts when Arena is active (1-4 select, Enter confirm, Backspace/C cancel, Q/E switch side)
    document.addEventListener('keydown', (event) => {
      if (!this.isArenaActive?.()) return;
      if (this.container.hidden || this.container.closest('[hidden]')) return;

      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const gestures = listGestures();
      const matched = gestures.find((g) => g.hotkey === event.key);
      if (matched) {
        event.preventDefault();
        const res = this.gestureState.selectPending(this.gestureState.activeSlot, matched.id);
        if (res.ok) this.audio?.playSfx('uiClick');
        return;
      }

      if (event.key === 'Enter' && this.gestureState.canConfirm(this.gestureState.activeSlot)) {
        // Avoid double-triggering if Confirm button itself has focus
        if (document.activeElement === this.elements.btnConfirm) return;
        event.preventDefault();
        const res = this.gestureState.confirm(this.gestureState.activeSlot);
        if (res.ok) this.audio?.playSfx('uiStart');
        return;
      }

      if (
        (event.key === 'Backspace' || event.key.toLowerCase() === 'c') &&
        this.gestureState.canCancel(this.gestureState.activeSlot)
      ) {
        event.preventDefault();
        const res = this.gestureState.cancel(this.gestureState.activeSlot);
        if (res.ok) this.audio?.playSfx('uiBack');
        return;
      }

      if (event.key.toLowerCase() === 'q') {
        const res = this.gestureState.setActiveSlot('player1');
        if (res.ok) this.audio?.playSfx('uiClick');
      } else if (event.key.toLowerCase() === 'e') {
        const res = this.gestureState.setActiveSlot('player2');
        if (res.ok) this.audio?.playSfx('uiClick');
      }
    });
  }

  setLanguage(lang) {
    this.lang = lang || 'en';
    this.sync();
  }

  /**
   * Synchronize all buttons, selection highlights, preview text, and localized labels.
   */
  sync() {
    const snap = this.gestureState.getMatchSnapshot();
    const activeSlot = snap.activeSlot;
    const activePlayer = snap[activeSlot];
    const lang = this.lang;

    // 1. Player slot buttons
    this.elements.slotButtons?.forEach((btn) => {
      const slot = btn.dataset.gestureSlot;
      const isSelected = slot === activeSlot;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.textContent = t(lang, slot === 'player1' ? 'arena.targetP1' : 'arena.targetP2');
    });

    // 2. Gesture cards (highlight pending preview & confirmed locked)
    this.container.querySelectorAll('button[data-gesture-id]').forEach((card) => {
      const gid = card.dataset.gestureId;
      const isPending = activePlayer.pendingGestureId === gid;
      const isConfirmed = !activePlayer.pendingGestureId && activePlayer.confirmedGestureId === gid;

      card.classList.toggle('is-pending', isPending);
      card.classList.toggle('is-confirmed', isConfirmed);
      card.setAttribute('aria-pressed', String(isPending || isConfirmed));

      const labelEl = card.querySelector('[data-gesture-label]');
      if (labelEl) {
        labelEl.textContent = getGestureDisplayName(gid, lang);
      }

      // Mirror preview thumbnail for Player 2 so visual orientation matches the arena
      const imgEl = card.querySelector('.gesture-card-img');
      if (imgEl) {
        imgEl.classList.toggle('is-mirrored', activeSlot === 'player2');
      }
    });

    // 3. Preview / Confirmation status banner
    if (this.elements.previewBanner) {
      const sideLabel = t(lang, activeSlot === 'player1' ? 'arena.targetP1' : 'arena.targetP2');
      if (activePlayer.pendingGestureId) {
        const gName = getGestureDisplayName(activePlayer.pendingGestureId, lang);
        this.elements.previewBanner.textContent = t(lang, 'gesture.previewStatus', {
          side: sideLabel,
          gesture: gName,
        });
        this.elements.previewBanner.className = 'gesture-preview-banner is-preview';
      } else if (activePlayer.confirmedGestureId) {
        const gName = getGestureDisplayName(activePlayer.confirmedGestureId, lang);
        this.elements.previewBanner.textContent = t(lang, 'gesture.confirmedStatus', {
          side: sideLabel,
          gesture: gName,
        });
        this.elements.previewBanner.className = 'gesture-preview-banner is-confirmed';
      } else {
        this.elements.previewBanner.textContent = t(lang, 'gesture.idlePrompt', {
          side: sideLabel,
        });
        this.elements.previewBanner.className = 'gesture-preview-banner';
      }
    }

    // 4. Confirm & Cancel buttons
    if (this.elements.btnConfirm) {
      this.elements.btnConfirm.disabled = !this.gestureState.canConfirm(activeSlot);
      this.elements.btnConfirm.textContent = t(lang, 'gesture.confirmBtn');
    }
    if (this.elements.btnCancel) {
      this.elements.btnCancel.disabled = !this.gestureState.canCancel(activeSlot);
      this.elements.btnCancel.textContent = activePlayer.pendingGestureId
        ? t(lang, 'gesture.cancelBtn')
        : t(lang, 'gesture.clearBtn');
    }
  }
}
