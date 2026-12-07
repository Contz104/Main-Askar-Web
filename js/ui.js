/**
 * MAIN ASKAR ONLINE — UI & Menu Controller (Phase 2: Main Menu & Navigation)
 * Strictly decoupled from Canvas rendering logic.
 * Coordinates NavigationManager, AudioManager, bilingual i18n, settings persistence,
 * Join Room form validation, fullscreen control, and Phase 1 Arena HUD sync.
 */

import { GAME_CONFIG } from './config.js';
import { NavigationManager } from './navigation.js';
import { SUPPORTED_LANGUAGES, applyTranslations, t } from './i18n.js';

const SETTINGS_STORAGE_KEY = 'mainAskarOnline.settings.v2';

export class UIController {
  /**
   * @param {{
   *   audioManager: import('./audio.js').AudioManager,
   *   onEnterArena: () => void,
   *   onExitArena: () => void,
   *   onGuidesToggle: (enabled: boolean) => void
   * }} hooks
   */
  constructor({
    audioManager,
    onStartLocalMatch,
    onReturnToMenu,
    onEnterArena,
    onExitArena,
    onGuidesToggle,
    onCharacterStateSelect,
    onLanguageChange,
    onSkipIntro,
    onProceedNextRound,
    onRematch,
    onRetryFirebase,
  }) {
    this.audio = audioManager;
    this.onStartLocalMatch = onStartLocalMatch;
    this.onReturnToMenu = onReturnToMenu;
    this.onEnterArena = onEnterArena;
    this.onExitArena = onExitArena;
    this.onGuidesToggle = onGuidesToggle;
    this.onCharacterStateSelect = onCharacterStateSelect;
    this.onLanguageChange = onLanguageChange;
    this.onSkipIntro = onSkipIntro;
    this.onProceedNextRound = onProceedNextRound;
    this.onRematch = onRematch;
    this.onRetryFirebase = onRetryFirebase;

    this.settings = this._loadSettings();
    this.showArenaGuides = false;
    this.inspectedCharacter = null;
    this.animTarget = 'both';
    this.activeDockTab = 'combat';
    this._lastPlayers = { p1: null, p2: null };
    this._lastFlowSnap = null;
    this._lastFirebaseSnap = null;
    this._eventsBound = false;

    this.screens = {
      menu: document.getElementById('screen-menu'),
      online: document.getElementById('screen-online'),
      'create-room': document.getElementById('screen-create-room'),
      'join-room': document.getElementById('screen-join-room'),
      'quick-match': document.getElementById('screen-quick-match'),
      'how-to-play': document.getElementById('screen-how-to-play'),
      settings: document.getElementById('screen-settings'),
      about: document.getElementById('screen-about'),
      arena: document.getElementById('screen-arena'),
      'match-result': document.getElementById('screen-match-result'),
    };

    this.elements = {
      loadingOverlay: document.getElementById('loading-overlay'),
      loadingBarFill: document.getElementById('loading-bar-fill'),
      loadingStatusText: document.getElementById('loading-status-text'),

      // Join Room
      joinForm: document.getElementById('join-room-form'),
      roomCodeInput: document.getElementById('room-code-input'),
      joinFeedback: document.getElementById('join-room-feedback'),

      // Settings (4 focused controls)
      settingBgm: document.getElementById('setting-bgm'),
      settingBgmValue: document.getElementById('setting-bgm-value'),
      settingSfx: document.getElementById('setting-sfx'),
      settingSfxValue: document.getElementById('setting-sfx-value'),
      langButtons: document.querySelectorAll('.lang-btn[data-lang]'),
      btnFullscreen: document.getElementById('btn-fullscreen-toggle'),
      btnResetSettings: document.getElementById('btn-reset-settings'),
      settingsFeedback: document.getElementById('settings-feedback'),

      // Arena HUD & Phase 3 Animation Controls
      btnToggleGuides: document.getElementById('btn-toggle-guides'),
      arenaHint: document.getElementById('arena-interaction-hint'),
      hudP1Name: document.getElementById('hud-p1-name'),
      hudP1Callsign: document.getElementById('hud-p1-callsign'),
      hudP1State: document.getElementById('hud-p1-state'),
      hudP2Name: document.getElementById('hud-p2-name'),
      hudP2Callsign: document.getElementById('hud-p2-callsign'),
      hudP2State: document.getElementById('hud-p2-state'),
      animTargetBtns: document.querySelectorAll('[data-anim-target]'),
      animStateBtns: document.querySelectorAll('[data-anim-state]'),
      dockTabBtns: document.querySelectorAll('[data-dock-tab]'),
      dockPanelCombat: document.getElementById('dock-panel-combat'),
      dockPanelGestures: document.getElementById('dock-panel-gestures'),
      dockPanelAnimations: document.getElementById('dock-panel-animations'),

      // Phase 6 Stage Overlays & Match Result Screen
      introOverlay: document.getElementById('arena-intro-overlay'),
      introTitle: document.getElementById('intro-matchup-title'),
      introSubtitle: document.getElementById('intro-round-subtitle'),
      btnSkipIntro: document.getElementById('btn-skip-intro'),
      turnBanner: document.getElementById('arena-turn-banner'),
      turnBannerText: document.getElementById('arena-turn-banner-text'),
      roundOverlay: document.getElementById('arena-round-overlay'),
      roundOverlayBadge: document.getElementById('round-overlay-badge'),
      roundOverlayWinner: document.getElementById('round-overlay-winner'),
      roundOverlayScore: document.getElementById('round-overlay-score'),
      btnOverlayNextRound: document.getElementById('btn-overlay-next-round'),

      resultHeading: document.getElementById('match-result-heading'),
      resultSubtitle: document.getElementById('match-result-subtitle'),
      resultWinnerName: document.getElementById('result-winner-name'),
      resultFinalScore: document.getElementById('result-final-score'),
      resultDuration: document.getElementById('result-duration'),
      resultTurns: document.getElementById('result-turns'),
      btnResultRematch: document.getElementById('btn-result-rematch'),
      btnResultMenu: document.getElementById('btn-result-menu'),

      // Phase 7 Firebase Connection Status UI
      menuConnPill: document.getElementById('menu-conn-pill'),
      menuConnLabel: document.getElementById('menu-conn-label'),
      firebaseStatusBar: document.getElementById('firebase-status-bar'),
      firebaseStatusLabel: document.getElementById('firebase-status-label'),
      firebaseStatusDetail: document.getElementById('firebase-status-detail'),
      btnFirebaseRetry: document.getElementById('btn-firebase-retry'),
    };

    this.navigation = new NavigationManager({
      screens: this.screens,
      onChange: (nextScreen, prevScreen) => this._handleScreenChange(nextScreen, prevScreen),
    });

    this._applySettings();
    this._bindEventsOnce();
    this.navigation.init();
  }

  _loadSettings() {
    const defaults = { ...GAME_CONFIG.defaultSettings };
    try {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);

      const bgm = Number(parsed.bgmVolume);
      const sfx = Number(parsed.sfxVolume);
      const lang = SUPPORTED_LANGUAGES.includes(parsed.language)
        ? parsed.language
        : defaults.language;

      return {
        bgmVolume: Number.isFinite(bgm) ? Math.max(0, Math.min(100, Math.round(bgm))) : defaults.bgmVolume,
        sfxVolume: Number.isFinite(sfx) ? Math.max(0, Math.min(100, Math.round(sfx))) : defaults.sfxVolume,
        language: lang,
      };
    } catch {
      return defaults;
    }
  }

  _saveSettings() {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }

  _applySettings() {
    // 1. Sync audio volumes
    this.audio.setBgmVolume(this.settings.bgmVolume);
    this.audio.setSfxVolume(this.settings.sfxVolume);

    if (this.elements.settingBgm) {
      this.elements.settingBgm.value = String(this.settings.bgmVolume);
    }
    if (this.elements.settingBgmValue) {
      this.elements.settingBgmValue.textContent = `${this.settings.bgmVolume}%`;
    }
    if (this.elements.settingSfx) {
      this.elements.settingSfx.value = String(this.settings.sfxVolume);
    }
    if (this.elements.settingSfxValue) {
      this.elements.settingSfxValue.textContent = `${this.settings.sfxVolume}%`;
    }

    // 2. Sync language buttons & translate entire DOM
    this.elements.langButtons.forEach((btn) => {
      const isSelected = btn.dataset.lang === this.settings.language;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
    applyTranslations(this.settings.language);

    // 3. Sync dynamic localized controls (Fullscreen, Arena Guides, Arena HUD, Gesture UI)
    this._syncFullscreenButton();
    this._syncGuidesButton();
    if (this._lastPlayers.p1 || this._lastPlayers.p2) {
      this.syncArenaCharacterHud(this._lastPlayers.p1, this._lastPlayers.p2);
    }
    this._renderArenaHint();
    if (this._lastFlowSnap) {
      this.syncMatchFlowUI(this._lastFlowSnap);
    }
    if (this._lastFirebaseSnap) {
      this.syncFirebaseStatus(this._lastFirebaseSnap);
    }
    this.onLanguageChange?.(this.settings.language);
  }

  _bindEventsOnce() {
    if (this._eventsBound) return;
    this._eventsBound = true;

    // Single delegated click listener for all navigation & language buttons
    document.addEventListener('click', (event) => {
      const langBtn = event.target.closest('.lang-btn[data-lang]');
      if (langBtn && !langBtn.disabled) {
        const nextLang = langBtn.dataset.lang;
        if (SUPPORTED_LANGUAGES.includes(nextLang) && nextLang !== this.settings.language) {
          this.settings.language = nextLang;
          this._saveSettings();
          this._applySettings();
          this.audio.playSfx('uiClick');
          this._flashSettingsMessage(t(this.settings.language, 'settings.saved'));
        }
        return;
      }

      const dockTabBtn = event.target.closest('button[data-dock-tab]');
      if (dockTabBtn && !dockTabBtn.disabled) {
        this._setDockTab(dockTabBtn.dataset.dockTab);
        this.audio.playSfx('uiClick');
        return;
      }

      const targetBtn = event.target.closest('button[data-anim-target]');
      if (targetBtn && !targetBtn.disabled) {
        this.animTarget = targetBtn.dataset.animTarget;
        this._syncAnimTargetButtons();
        this.audio.playSfx('uiClick');
        return;
      }

      const stateBtn = event.target.closest('button[data-anim-state]');
      if (stateBtn && !stateBtn.disabled) {
        const state = stateBtn.dataset.animState;
        this.audio.playSfx('uiClick');
        this.onCharacterStateSelect?.(this.animTarget, state);
        return;
      }

      const actionBtn = event.target.closest('button[data-action]');
      if (!actionBtn || actionBtn.disabled) return;

      const action = actionBtn.dataset.action;
      if (action === 'navigate') {
        this.audio.playSfx('uiClick');
        this.navigation.goTo(actionBtn.dataset.target);
      } else if (action === 'back') {
        this.audio.playSfx('uiBack');
        this.navigation.back();
      } else if (action === 'open-arena') {
        this.audio.playSfx('uiStart');
        if (typeof this.onStartLocalMatch === 'function') {
          this.onStartLocalMatch();
        } else {
          this.navigation.goTo('arena');
        }
      } else if (action === 'exit-arena') {
        this.audio.playSfx('uiBack');
        if (typeof this.onReturnToMenu === 'function') {
          this.onReturnToMenu();
        } else {
          this.navigation.goHome();
        }
      }
    });

    // Phase 6 Match Flow overlay & result buttons
    this.elements.btnSkipIntro?.addEventListener('click', () => {
      this.audio.playSfx('uiStart');
      this.onSkipIntro?.();
    });

    this.elements.btnOverlayNextRound?.addEventListener('click', () => {
      this.audio.playSfx('uiStart');
      this.onProceedNextRound?.();
    });

    this.elements.btnResultRematch?.addEventListener('click', () => {
      this.onRematch?.();
    });

    this.elements.btnResultMenu?.addEventListener('click', () => {
      this.audio.playSfx('uiBack');
      this.onReturnToMenu?.();
    });

    // Phase 7 Firebase Retry Button
    this.elements.btnFirebaseRetry?.addEventListener('click', () => {
      this.audio.playSfx('uiClick');
      this.onRetryFirebase?.();
    });

    // Single delegated pointer press feedback for mouse & touchscreen
    let activePressed = null;
    const clearPressed = () => {
      if (activePressed) {
        activePressed.classList.remove('is-pressed');
        activePressed = null;
      }
    };
    document.addEventListener('pointerdown', (event) => {
      const btn = event.target.closest('.arcade-btn, .mode-card-btn, .gesture-card-btn');
      if (btn && !btn.disabled) {
        clearPressed();
        activePressed = btn;
        btn.classList.add('is-pressed');
      }
    });
    document.addEventListener('pointerup', clearPressed);
    document.addEventListener('pointercancel', clearPressed);

    // Join Room form validation (prevents page reload, zero Firebase calls)
    this.elements.joinForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      this._handleJoinRoomSubmit();
    });

    this.elements.roomCodeInput?.addEventListener('input', (event) => {
      const cleaned = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (event.target.value !== cleaned) {
        event.target.value = cleaned;
      }
      this.elements.roomCodeInput.classList.remove('is-invalid');
      if (this.elements.joinFeedback) {
        this.elements.joinFeedback.textContent = '';
        this.elements.joinFeedback.className = 'form-feedback';
      }
    });

    // Settings: BGM Volume slider
    this.elements.settingBgm?.addEventListener('input', (event) => {
      this.settings.bgmVolume = Number(event.target.value);
      this._saveSettings();
      this._applySettings();
      this._flashSettingsMessage(t(this.settings.language, 'settings.saved'));
    });

    // Settings: SFX Volume slider
    this.elements.settingSfx?.addEventListener('input', (event) => {
      this.settings.sfxVolume = Number(event.target.value);
      this._saveSettings();
      this._applySettings();
      this._flashSettingsMessage(t(this.settings.language, 'settings.saved'));
    });
    this.elements.settingSfx?.addEventListener('change', () => {
      this.audio.playSfx('uiClick');
    });

    // Settings: Fullscreen toggle
    this.elements.btnFullscreen?.addEventListener('click', () => {
      this._toggleFullscreen();
    });
    document.addEventListener('fullscreenchange', () => {
      this._syncFullscreenButton();
    });

    // Settings: Reset defaults
    this.elements.btnResetSettings?.addEventListener('click', () => {
      this.settings = { ...GAME_CONFIG.defaultSettings };
      this._saveSettings();
      this._applySettings();
      this.audio.playSfx('uiBack');
      this._flashSettingsMessage(t(this.settings.language, 'settings.restored'));
    });

    // Preserved Phase 1 Arena quick toggle for anchor alignment guides
    this.elements.btnToggleGuides?.addEventListener('click', () => {
      this.showArenaGuides = !this.showArenaGuides;
      this._syncGuidesButton();
      this.onGuidesToggle?.(this.showArenaGuides);
      this.audio.playSfx('uiClick');
    });
  }

  _handleScreenChange(nextScreen, prevScreen) {
    if (prevScreen === 'arena' && nextScreen !== 'arena') {
      this.onExitArena?.();
    } else if (nextScreen === 'arena') {
      this.onEnterArena?.();
    }

    // Clear stale Join Room feedback when entering/leaving Join Room
    if (nextScreen === 'join-room' && this.elements.joinFeedback) {
      this.elements.joinFeedback.textContent = '';
      this.elements.joinFeedback.className = 'form-feedback';
      this.elements.roomCodeInput?.classList.remove('is-invalid');
    }
  }

  _handleJoinRoomSubmit() {
    const input = this.elements.roomCodeInput;
    const feedback = this.elements.joinFeedback;
    if (!input || !feedback) return;

    const code = input.value.trim().toUpperCase();
    const lang = this.settings.language;

    if (!code) {
      input.classList.add('is-invalid');
      feedback.className = 'form-feedback is-error';
      feedback.textContent = t(lang, 'joinRoom.errEmpty');
      this.audio.playSfx('uiError');
      input.focus();
      return;
    }

    if (code.length < 4 || !/^[A-Z0-9]+$/.test(code)) {
      input.classList.add('is-invalid');
      feedback.className = 'form-feedback is-error';
      feedback.textContent = t(lang, 'joinRoom.errShort');
      this.audio.playSfx('uiError');
      input.focus();
      return;
    }

    input.classList.remove('is-invalid');
    feedback.className = 'form-feedback is-success';
    feedback.textContent = t(lang, 'joinRoom.placeholderResult', { code });
    this.audio.playSfx('uiClick');
  }

  _isFullscreenSupported() {
    return Boolean(
      document.fullscreenEnabled &&
      typeof document.documentElement.requestFullscreen === 'function'
    );
  }

  _syncFullscreenButton() {
    const btn = this.elements.btnFullscreen;
    if (!btn) return;
    const lang = this.settings.language;

    if (!this._isFullscreenSupported()) {
      btn.disabled = true;
      btn.textContent = t(lang, 'settings.fullscreenUnsupported');
      return;
    }

    btn.disabled = false;
    const isFs = Boolean(document.fullscreenElement);
    btn.textContent = t(
      lang,
      isFs ? 'settings.fullscreenExit' : 'settings.fullscreenEnter'
    );
  }

  async _toggleFullscreen() {
    if (!this._isFullscreenSupported()) return;
    this.audio.playSfx('uiClick');
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on restricted environments
    } finally {
      this._syncFullscreenButton();
    }
  }

  _syncGuidesButton() {
    if (!this.elements.btnToggleGuides) return;
    const key = this.showArenaGuides ? 'arena.guidesOn' : 'arena.guidesOff';
    this.elements.btnToggleGuides.textContent = t(this.settings.language, key);
  }

  _flashSettingsMessage(text) {
    const el = this.elements.settingsFeedback;
    if (!el) return;
    el.textContent = text;
    clearTimeout(this._feedbackTimer);
    this._feedbackTimer = setTimeout(() => {
      el.textContent = '';
    }, 1800);
  }

  updateLoadingProgress(percent, label) {
    if (this.elements.loadingBarFill) {
      this.elements.loadingBarFill.style.width = `${percent}%`;
    }
    if (this.elements.loadingStatusText) {
      this.elements.loadingStatusText.textContent =
        label || `${t(this.settings.language, 'loading.preparing')} ${percent}%`;
    }
  }

  hideLoadingOverlay() {
    this.elements.loadingOverlay?.classList.add('is-hidden');
  }

  updateArenaInspection(character) {
    this.inspectedCharacter = character || null;
    if (character) {
      this.audio.playSfx('uiClick');
      this.animTarget = character.id;
      this._syncAnimTargetButtons();
    }
    this._renderArenaHint();
  }

  _setDockTab(tabName) {
    const valid = ['combat', 'gestures', 'animations'];
    this.activeDockTab = valid.includes(tabName) ? tabName : 'combat';

    if (this.elements.dockPanelCombat) {
      this.elements.dockPanelCombat.hidden = this.activeDockTab !== 'combat';
    }
    if (this.elements.dockPanelGestures) {
      this.elements.dockPanelGestures.hidden = this.activeDockTab !== 'gestures';
    }
    if (this.elements.dockPanelAnimations) {
      this.elements.dockPanelAnimations.hidden = this.activeDockTab !== 'animations';
    }

    this.elements.dockTabBtns?.forEach((btn) => {
      const active = btn.dataset.dockTab === this.activeDockTab;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-selected', String(active));
    });
  }

  _syncAnimTargetButtons() {
    this.elements.animTargetBtns.forEach((btn) => {
      const active = btn.dataset.animTarget === this.animTarget;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  /**
   * Sync Player 1 (Red Soldier) & Player 2 (Blue Soldier) names and active animation states in HUD.
   */
  syncArenaCharacterHud(p1, p2) {
    this._lastPlayers = { p1, p2 };
    const lang = this.settings.language;

    if (p1) {
      if (this.elements.hudP1Name) this.elements.hudP1Name.textContent = p1.getDisplayName(lang);
      if (this.elements.hudP1Callsign) this.elements.hudP1Callsign.textContent = p1.getDisplayCallsign(lang);
      if (this.elements.hudP1State) this.elements.hudP1State.textContent = p1.state;
    }
    if (p2) {
      if (this.elements.hudP2Name) this.elements.hudP2Name.textContent = p2.getDisplayName(lang);
      if (this.elements.hudP2Callsign) this.elements.hudP2Callsign.textContent = p2.getDisplayCallsign(lang);
      if (this.elements.hudP2State) this.elements.hudP2State.textContent = p2.state;
    }

    // Highlight active state button if both match or selected target matches
    const refChar =
      this.animTarget === 'player1'
        ? p1
        : this.animTarget === 'player2'
          ? p2
          : p1 && p2 && p1.state === p2.state
            ? p1
            : null;

    this.elements.animStateBtns.forEach((btn) => {
      const isCurrent = Boolean(refChar && btn.dataset.animState === refChar.state);
      btn.classList.toggle('is-selected', isCurrent);
      btn.setAttribute('aria-pressed', String(isCurrent));
    });

    this._renderArenaHint();
  }

  /**
   * Synchronize Phase 6 Match Intro, Turn Transition, Round Transition, and Match Result Screen.
   */
  syncMatchFlowUI(flowSnap) {
    this._lastFlowSnap = flowSnap;
    const lang = this.settings.language;
    const combat = flowSnap.combat;
    const p1Name = t(lang, 'combat.p1Name');
    const p2Name = t(lang, 'combat.p2Name');

    // 1. Match Intro Overlay
    if (this.elements.introOverlay) {
      const showIntro = flowSnap.flowState === 'MATCH_INTRO';
      this.elements.introOverlay.hidden = !showIntro;
      if (showIntro) {
        if (this.elements.introTitle) {
          this.elements.introTitle.textContent = `${p1Name} VS ${p2Name}`;
        }
        if (this.elements.introSubtitle) {
          this.elements.introSubtitle.textContent = t(lang, 'flow.introSubtitle', {
            round: combat.roundNumber,
          });
        }
      }
    }

    // 2. Brief Turn Transition Banner
    if (this.elements.turnBanner) {
      const showTurn = flowSnap.flowState === 'TURN_TRANSITION';
      this.elements.turnBanner.hidden = !showTurn;
      this.elements.turnBanner.classList.toggle('is-p1', combat.activeTurn === 'player1');
      this.elements.turnBanner.classList.toggle('is-p2', combat.activeTurn === 'player2');
      if (showTurn && this.elements.turnBannerText) {
        this.elements.turnBannerText.textContent = t(
          lang,
          combat.activeTurn === 'player1' ? 'flow.p1TurnBanner' : 'flow.p2TurnBanner'
        );
      }
    }

    // 3. Round Transition Overlay (delayed so Victory/Defeat animations are clearly visible first)
    if (this.elements.roundOverlay) {
      const showRound =
        flowSnap.flowState === 'ROUND_TRANSITION' &&
        flowSnap.showRoundOverlay === true &&
        combat.phase === 'ROUND_OVER';
      this.elements.roundOverlay.hidden = !showRound;
      if (showRound) {
        const winName = combat.roundWinner === 'player1' ? p1Name : p2Name;
        if (this.elements.roundOverlayBadge) {
          this.elements.roundOverlayBadge.textContent = t(lang, 'flow.roundCompleteBadge', {
            round: combat.roundNumber,
          });
        }
        if (this.elements.roundOverlayWinner) {
          this.elements.roundOverlayWinner.textContent =
            combat.roundWinner === 'draw'
              ? t(lang, 'combat.roundDrawTitle', { round: combat.roundNumber })
              : t(lang, 'combat.roundWinnerTitle', {
                  winner: winName,
                  round: combat.roundNumber,
                });
        }
        if (this.elements.roundOverlayScore) {
          this.elements.roundOverlayScore.textContent = t(lang, 'combat.scoreSummary', {
            p1: combat.scores.player1,
            p2: combat.scores.player2,
            bo: combat.bestOfRounds,
          });
        }
        if (this.elements.btnOverlayNextRound) {
          this.elements.btnOverlayNextRound.textContent = t(lang, 'combat.nextRoundBtn');
        }
      }
    }

    // 4. Match Result Screen stats
    if (combat.matchWinner) {
      const winnerName = combat.matchWinner === 'player1' ? p1Name : p2Name;
      const totalSec = Math.max(1, Math.round(flowSnap.durationMs / 1000));
      const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const secs = String(totalSec % 60).padStart(2, '0');

      if (this.elements.resultHeading) {
        this.elements.resultHeading.textContent = t(lang, 'combat.matchWinnerTitle', {
          winner: winnerName,
        });
      }
      if (this.elements.resultSubtitle) {
        this.elements.resultSubtitle.textContent = t(lang, 'result.subtitle', {
          bo: combat.bestOfRounds,
        });
      }
      if (this.elements.resultWinnerName) {
        this.elements.resultWinnerName.textContent = winnerName;
      }
      if (this.elements.resultFinalScore) {
        this.elements.resultFinalScore.textContent = `${combat.scores.player1} - ${combat.scores.player2}`;
      }
      if (this.elements.resultDuration) {
        this.elements.resultDuration.textContent = `${mins}:${secs}`;
      }
      if (this.elements.resultTurns) {
        this.elements.resultTurns.textContent = String(flowSnap.totalTurnsPlayed);
      }
    }
  }

  /**
   * Synchronize Phase 7 Firebase connection status indicators (Main Menu pill & Play Online bar).
   */
  syncFirebaseStatus(snapshot) {
    if (!snapshot) return;
    this._lastFirebaseSnap = snapshot;
    const lang = this.settings.language;

    const status = snapshot.status || 'DISCONNECTED';
    const stateClass =
      status === 'CONNECTED'
        ? 'is-connected'
        : status === 'CONNECTING'
          ? 'is-connecting'
          : status === 'CONNECTION_ERROR'
            ? 'is-error'
            : 'is-disconnected';

    const statusKey =
      status === 'CONNECTED'
        ? 'firebase.statusConnected'
        : status === 'CONNECTING'
          ? 'firebase.statusConnecting'
          : status === 'CONNECTION_ERROR'
            ? 'firebase.statusError'
            : 'firebase.statusDisconnected';

    const statusLabel = t(lang, statusKey);

    let detailText = '';
    if (status === 'CONNECTED') {
      const shortUid = snapshot.session?.uid
        ? `${snapshot.session.uid.slice(0, 8)}...`
        : 'ANON';
      detailText = t(lang, 'firebase.detailConnected', { uid: shortUid });
    } else if (status === 'CONNECTING') {
      detailText = t(lang, 'firebase.detailConnecting');
    } else if (status === 'CONNECTION_ERROR') {
      detailText = t(lang, 'firebase.detailError', {
        code: snapshot.error?.code || 'network-error',
      });
    } else if (!snapshot.configured || snapshot.reason === 'NOT_CONFIGURED') {
      detailText = t(lang, 'firebase.detailNotConfigured');
    } else {
      detailText = t(lang, 'firebase.detailDisconnected');
    }

    const applyStateClasses = (el) => {
      if (!el) return;
      el.classList.remove('is-connected', 'is-connecting', 'is-disconnected', 'is-error');
      el.classList.add(stateClass);
    };

    applyStateClasses(this.elements.menuConnPill);
    applyStateClasses(this.elements.firebaseStatusBar);

    if (this.elements.menuConnLabel) {
      this.elements.menuConnLabel.textContent = statusLabel;
    }
    if (this.elements.firebaseStatusLabel) {
      this.elements.firebaseStatusLabel.textContent = statusLabel;
    }
    if (this.elements.firebaseStatusDetail) {
      this.elements.firebaseStatusDetail.textContent = detailText;
    }

    if (this.elements.btnFirebaseRetry) {
      const canRetry =
        Boolean(snapshot.configured) &&
        (status === 'CONNECTION_ERROR' || status === 'DISCONNECTED');
      this.elements.btnFirebaseRetry.hidden = !canRetry;
    }
  }

  _renderArenaHint() {
    if (!this.elements.arenaHint) return;
    const lang = this.settings.language;
    if (this.inspectedCharacter) {
      const c = this.inspectedCharacter;
      const dir = t(lang, c.facing === 'right' ? 'arena.facingRight' : 'arena.facingLeft');
      const stateLabel = t(lang, 'arena.state');
      this.elements.arenaHint.textContent = `${c.getDisplayName(lang)} (${c.getDisplayCallsign(lang)}) • ${dir} • ${stateLabel}: ${c.state}`;
    } else {
      this.elements.arenaHint.textContent = t(lang, 'arena.hintDefault');
    }
  }
}
