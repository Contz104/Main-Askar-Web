/**
 * MAIN ASKAR ONLINE — UI & Menu Controller (Phase 2: Main Menu & Navigation)
 * Strictly decoupled from Canvas rendering logic.
 * Coordinates NavigationManager, AudioManager, bilingual i18n, settings persistence,
 * Join Room form validation, fullscreen control, and Phase 1 Arena HUD sync.
 */

import { GAME_CONFIG } from './config.js?v=0.11.0';
import { NavigationManager } from './navigation.js?v=0.11.0';
import { SUPPORTED_LANGUAGES, applyTranslations, t } from './i18n.js?v=0.11.0';
import { BGM_TRACKS } from './audio.js?v=0.10.0';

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
    onCreateRoom,
    onJoinRoom,
    onToggleReady,
    onStartOnlineMatch,
    onLeaveRoom,
    onClaimVictory,
    onRequestEndGame,
    onAcceptEndGame,
    onDeclineEndGame,
    onTurnAlertLangChange,
    onTestTurnAlert,
    isOnlineMatchLive,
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
    this.onCreateRoom = onCreateRoom;
    this.onJoinRoom = onJoinRoom;
    this.onToggleReady = onToggleReady;
    this.onStartOnlineMatch = onStartOnlineMatch;
    this.onLeaveRoom = onLeaveRoom;
    this.onClaimVictory = onClaimVictory;
    this.onRequestEndGame = onRequestEndGame;
    this.onAcceptEndGame = onAcceptEndGame;
    this.onDeclineEndGame = onDeclineEndGame;
    this.onTurnAlertLangChange = onTurnAlertLangChange;
    this.onTestTurnAlert = onTestTurnAlert;
    this.isOnlineMatchLive = isOnlineMatchLive || (() => false);
    this._confirmResolver = null;
    this._confirmPrevFocus = null;
    this._startingMatch = false;

    this.settings = this._loadSettings();
    this.showArenaGuides = false;
    this.inspectedCharacter = null;
    this.animTarget = 'both';
    this.activeDockTab = 'combat';
    this.selectedCreateMode = 'BEST_OF_3';
    this.selectedLocalMode = 'BEST_OF_3';
    this._lastPlayers = { p1: null, p2: null };
    this._lastFlowSnap = null;
    this._lastFirebaseSnap = null;
    this._lastLobbySnap = null;
    this._eventsBound = false;

    this.screens = {
      menu: document.getElementById('screen-menu'),
      online: document.getElementById('screen-online'),
      'create-room': document.getElementById('screen-create-room'),
      'join-room': document.getElementById('screen-join-room'),
      lobby: document.getElementById('screen-lobby'),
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
      btnLoadingContinue: document.getElementById('btn-loading-continue'),

      // Phase 11 Confirmation Modal
      confirmModal: document.getElementById('arcade-confirm-modal'),
      confirmTitle: document.getElementById('confirm-modal-title'),
      confirmMessage: document.getElementById('confirm-modal-message'),
      btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
      btnConfirmOk: document.getElementById('btn-confirm-ok'),

      // Global Master Mute Button
      btnGlobalMute: document.getElementById('btn-global-mute'),
      globalMuteIcon: document.getElementById('global-mute-icon'),
      globalMuteLabel: document.getElementById('global-mute-label'),

      // Create & Join Room (Phase 8 & 9.5)
      createRoomForm: document.getElementById('create-room-form'),
      createPlayerName: document.getElementById('create-player-name'),
      createModeCards: document.querySelectorAll('.mode-select-card[data-game-mode]'),
      localModeBtns: document.querySelectorAll('.local-mode-btn[data-local-mode]'),
      btnCreateRoomSubmit: document.getElementById('btn-create-room-submit'),
      createRoomBtnLabel: document.getElementById('create-room-btn-label'),
      createRoomFeedback: document.getElementById('create-room-feedback'),

      joinForm: document.getElementById('join-room-form'),
      joinPlayerName: document.getElementById('join-player-name'),
      roomCodeInput: document.getElementById('room-code-input'),
      btnJoinSubmit: document.getElementById('btn-join-submit'),
      joinRoomBtnLabel: document.getElementById('join-room-btn-label'),
      joinFeedback: document.getElementById('join-room-feedback'),

      // Waiting Lobby (Phase 8 & 9.5)
      btnLobbyLeaveTop: document.getElementById('btn-lobby-leave-top'),
      btnLobbyLeave: document.getElementById('btn-lobby-leave'),
      btnLobbyCopyCode: document.getElementById('btn-lobby-copy-code'),
      btnLobbyReady: document.getElementById('btn-lobby-ready'),
      lobbyReadyBtnLabel: document.getElementById('lobby-ready-btn-label'),
      btnLobbyStart: document.getElementById('btn-lobby-start'),
      lobbyStartBtnLabel: document.getElementById('lobby-start-btn-label'),
      lobbyRoomStatus: document.getElementById('lobby-room-status'),
      lobbyRoomCode: document.getElementById('lobby-room-code'),
      lobbyModeBadge: document.getElementById('lobby-mode-badge'),
      lobbyConnPill: document.getElementById('lobby-conn-pill'),
      lobbyConnLabel: document.getElementById('lobby-conn-label'),
      lobbyP1Card: document.getElementById('lobby-p1-card'),
      lobbyP1Conn: document.getElementById('lobby-p1-conn'),
      lobbyP1Name: document.getElementById('lobby-p1-name'),
      lobbyP1Ready: document.getElementById('lobby-p1-ready'),
      lobbyP2Card: document.getElementById('lobby-p2-card'),
      lobbyP2Conn: document.getElementById('lobby-p2-conn'),
      lobbyP2Name: document.getElementById('lobby-p2-name'),
      lobbyP2Ready: document.getElementById('lobby-p2-ready'),
      lobbyNoticeBanner: document.getElementById('lobby-notice-banner'),

      // Settings (4 independent volume sliders + mute + language + voice alert + fullscreen)
      settingMaster: document.getElementById('setting-master'),
      settingMasterValue: document.getElementById('setting-master-value'),
      btnSettingsMute: document.getElementById('btn-settings-mute'),
      settingBgm: document.getElementById('setting-bgm'),
      settingBgmValue: document.getElementById('setting-bgm-value'),
      settingSfx: document.getElementById('setting-sfx'),
      settingSfxValue: document.getElementById('setting-sfx-value'),
      settingVoice: document.getElementById('setting-voice'),
      settingVoiceValue: document.getElementById('setting-voice-value'),
      langButtons: document.querySelectorAll('.lang-btn[data-lang]'),
      alertLangButtons: document.querySelectorAll('.alert-lang-btn[data-alert-lang]'),
      btnTestTurnAlert: document.getElementById('btn-test-turn-alert'),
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

      resultPanel: document.querySelector('#screen-match-result .match-result-panel'),
      resultHeading: document.getElementById('match-result-heading'),
      resultSubtitle: document.getElementById('match-result-subtitle'),
      resultWinnerName: document.getElementById('result-winner-name'),
      resultFinalScore: document.getElementById('result-final-score'),
      resultDuration: document.getElementById('result-duration'),
      resultTurns: document.getElementById('result-turns'),
      resultRematchStatus: document.getElementById('result-rematch-status'),
      resultRematchLabel: document.getElementById('result-rematch-label'),
      btnResultRematch: document.getElementById('btn-result-rematch'),
      btnResultMenu: document.getElementById('btn-result-menu'),

      // Online Arena Bar (Room, Mode, Disconnect Claim Victory, End Game Request)
      arenaOnlineBar: document.getElementById('arena-online-bar'),
      arenaOnlineRoom: document.getElementById('arena-online-room'),
      arenaOnlineMode: document.getElementById('arena-online-mode'),
      arenaOnlineRole: document.getElementById('arena-online-role'),
      arenaOnlineConn: document.getElementById('arena-online-conn'),
      arenaOpponentStatus: document.getElementById('arena-opponent-status'),
      btnClaimVictory: document.getElementById('btn-claim-victory'),
      btnEndMatch: document.getElementById('btn-end-match'),
      arenaEndRequestBanner: document.getElementById('arena-end-request-banner'),
      arenaEndRequestText: document.getElementById('arena-end-request-text'),
      arenaEndRequestActions: document.getElementById('arena-end-request-actions'),
      btnEndReqAccept: document.getElementById('btn-end-req-accept'),
      btnEndReqDecline: document.getElementById('btn-end-req-decline'),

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

      const master = Number(parsed.masterVolume);
      const bgm = Number(parsed.bgmVolume);
      const sfx = Number(parsed.sfxVolume);
      const voice = Number(parsed.voiceVolume);
      const lang = SUPPORTED_LANGUAGES.includes(parsed.language)
        ? parsed.language
        : defaults.language;
      const alertLang = SUPPORTED_LANGUAGES.includes(parsed.turnAlertLang)
        ? parsed.turnAlertLang
        : lang;

      return {
        masterVolume: Number.isFinite(master) ? Math.max(0, Math.min(100, Math.round(master))) : defaults.masterVolume,
        bgmVolume: Number.isFinite(bgm) ? Math.max(0, Math.min(100, Math.round(bgm))) : defaults.bgmVolume,
        sfxVolume: Number.isFinite(sfx) ? Math.max(0, Math.min(100, Math.round(sfx))) : defaults.sfxVolume,
        voiceVolume: Number.isFinite(voice) ? Math.max(0, Math.min(100, Math.round(voice))) : defaults.voiceVolume,
        language: lang,
        turnAlertLang: alertLang,
        muted: Boolean(parsed.muted),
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
    // 1. Sync all 4 independent audio volume channels & master mute state
    this.audio.setMasterVolume?.(this.settings.masterVolume);
    this.audio.setBgmVolume(this.settings.bgmVolume);
    this.audio.setSfxVolume(this.settings.sfxVolume);
    this.audio.setVoiceVolume?.(this.settings.voiceVolume);
    this.audio.setMuted(Boolean(this.settings.muted));
    this._syncMuteButton();

    if (this.elements.settingMaster) {
      this.elements.settingMaster.value = String(this.settings.masterVolume);
    }
    if (this.elements.settingMasterValue) {
      this.elements.settingMasterValue.textContent = `${this.settings.masterVolume}%`;
    }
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
    if (this.elements.settingVoice) {
      this.elements.settingVoice.value = String(this.settings.voiceVolume);
    }
    if (this.elements.settingVoiceValue) {
      this.elements.settingVoiceValue.textContent = `${this.settings.voiceVolume}%`;
    }

    // 2. Sync language & turn voice alert buttons, translate entire DOM
    this.elements.langButtons.forEach((btn) => {
      const isSelected = btn.dataset.lang === this.settings.language;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
    this.elements.alertLangButtons?.forEach((btn) => {
      const isSelected = btn.dataset.alertLang === this.settings.turnAlertLang;
      btn.classList.toggle('is-selected', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
    applyTranslations(this.settings.language);
    this.onTurnAlertLangChange?.(this.settings.turnAlertLang);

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
    if (this._lastLobbySnap) {
      this.syncLobbyUI(this._lastLobbySnap);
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

      const alertLangBtn = event.target.closest('.alert-lang-btn[data-alert-lang]');
      if (alertLangBtn && !alertLangBtn.disabled) {
        const nextAlertLang = alertLangBtn.dataset.alertLang;
        if (SUPPORTED_LANGUAGES.includes(nextAlertLang)) {
          this.settings.turnAlertLang = nextAlertLang;
          this._saveSettings();
          this._applySettings();
          this.audio.playSfx('uiClick');
          this._flashSettingsMessage(t(this.settings.language, 'settings.saved'));
        }
        return;
      }

      const modeCard = event.target.closest('.mode-select-card[data-game-mode]');
      if (modeCard) {
        this.selectedCreateMode = modeCard.dataset.gameMode === 'REAL_LIFE' ? 'REAL_LIFE' : 'BEST_OF_3';
        this.elements.createModeCards?.forEach((card) => {
          const active = card.dataset.gameMode === this.selectedCreateMode;
          card.classList.toggle('is-selected', active);
          card.setAttribute('aria-checked', String(active));
        });
        this.audio.playSfx('uiClick');
        return;
      }

      const localModeBtn = event.target.closest('.local-mode-btn[data-local-mode]');
      if (localModeBtn) {
        this.selectedLocalMode = localModeBtn.dataset.localMode === 'REAL_LIFE' ? 'REAL_LIFE' : 'BEST_OF_3';
        this.elements.localModeBtns?.forEach((btn) => {
          const active = btn.dataset.localMode === this.selectedLocalMode;
          btn.classList.toggle('is-selected', active);
          btn.setAttribute('aria-pressed', String(active));
        });
        this.audio.playSfx('uiClick');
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
          this.onStartLocalMatch(this.selectedLocalMode);
        } else {
          this.navigation.goTo('arena');
        }
      } else if (action === 'exit-arena') {
        if (this.isOnlineMatchLive()) {
          this.audio.playSfx('uiClick');
          const lang = this.settings.language;
          this.showConfirmDialog({
            title: t(lang, 'confirm.exitMatchTitle'),
            message: t(lang, 'confirm.exitMatchMsg'),
            confirmText: t(lang, 'confirm.exitMatchOk'),
            cancelText: t(lang, 'confirm.cancel'),
            danger: true,
          }).then((ok) => {
            if (!ok) return;
            this.audio.playSfx('uiBack');
            if (typeof this.onReturnToMenu === 'function') {
              this.onReturnToMenu();
            } else {
              this.navigation.goHome();
            }
          });
          return;
        }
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

    // Phase 8 Create Room Form
    this.elements.createRoomForm?.addEventListener('submit', (event) => {
      event.preventDefault();
      this._handleCreateRoomSubmit();
    });

    // Phase 8 Waiting Lobby Controls
    this.elements.btnLobbyCopyCode?.addEventListener('click', () => {
      this._handleCopyRoomCode();
    });

    this.elements.btnLobbyReady?.addEventListener('click', async () => {
      const res = await this.onToggleReady?.();
      this.audio.playSfx(res?.ok ? 'playerReady' : 'uiError');
    });

    this.elements.btnLobbyStart?.addEventListener('click', async () => {
      if (this._startingMatch || this.elements.btnLobbyStart?.disabled) return;
      this._startingMatch = true;
      const btn = this.elements.btnLobbyStart;
      const label = this.elements.lobbyStartBtnLabel;
      const lang = this.settings.language;
      if (btn) {
        btn.disabled = true;
        btn.classList.add('is-busy');
      }
      if (label) label.textContent = t(lang, 'lobby.startingMatchBtn');
      try {
        const res = await this.onStartOnlineMatch?.();
        this.audio.playSfx(res?.ok ? 'uiStart' : 'uiError');
      } finally {
        this._startingMatch = false;
        if (btn) btn.classList.remove('is-busy');
        if (label) label.textContent = t(this.settings.language, 'lobby.startMatchBtn');
        if (this._lastLobbySnap) this.syncLobbyUI(this._lastLobbySnap);
      }
    });

    const handleLeaveLobby = async () => {
      const lobby = this._lastLobbySnap;
      if (lobby?.inRoom && lobby.status !== 'CLOSED' && lobby.status !== 'STARTING') {
        this.audio.playSfx('uiClick');
        const lang = this.settings.language;
        const ok = await this.showConfirmDialog({
          title: t(lang, 'confirm.leaveLobbyTitle'),
          message: t(lang, lobby.isHost ? 'confirm.leaveLobbyHostMsg' : 'confirm.leaveLobbyGuestMsg'),
          confirmText: t(lang, 'confirm.leaveLobbyOk'),
          cancelText: t(lang, 'confirm.cancel'),
          danger: Boolean(lobby.isHost),
        });
        if (!ok) return;
      }
      this.audio.playSfx('uiBack');
      await this.onLeaveRoom?.();
      if (this.navigation.currentScreen === 'lobby') {
        this.navigation.goTo('online');
      }
    };
    this.elements.btnLobbyLeaveTop?.addEventListener('click', handleLeaveLobby);
    this.elements.btnLobbyLeave?.addEventListener('click', handleLeaveLobby);

    // Loading slow-network continue fallback
    this.elements.btnLoadingContinue?.addEventListener('click', () => {
      this.hideLoadingOverlay();
    });

    // Confirmation modal events
    this.elements.btnConfirmCancel?.addEventListener('click', () => this._resolveConfirm(false));
    this.elements.btnConfirmOk?.addEventListener('click', () => this._resolveConfirm(true));
    this.elements.confirmModal?.addEventListener('click', (event) => {
      if (event.target === this.elements.confirmModal) {
        this._resolveConfirm(false);
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.elements.confirmModal && !this.elements.confirmModal.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this._resolveConfirm(false);
      }
    }, true);

    // Claim Victory, End Game Request (Send / Accept / Decline) & Turn Voice Test
    this.elements.btnClaimVictory?.addEventListener('click', async () => {
      const res = await this.onClaimVictory?.();
      this.audio.playSfx(res?.ok ? 'uiStart' : 'uiError');
    });

    this.elements.btnEndMatch?.addEventListener('click', async () => {
      const res = await this.onRequestEndGame?.();
      this.audio.playSfx(res?.ok ? 'endRequest' : 'uiError');
    });

    this.elements.btnEndReqAccept?.addEventListener('click', async () => {
      const res = await this.onAcceptEndGame?.();
      this.audio.playSfx(res?.ok ? 'uiStart' : 'uiError');
    });

    this.elements.btnEndReqDecline?.addEventListener('click', async () => {
      const res = await this.onDeclineEndGame?.();
      this.audio.playSfx(res?.ok ? 'uiBack' : 'uiError');
    });

    this.elements.btnTestTurnAlert?.addEventListener('click', () => {
      this.onTestTurnAlert?.();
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

    // Settings: Master Volume slider & Settings Mute button
    this.elements.settingMaster?.addEventListener('input', (event) => {
      this.settings.masterVolume = Number(event.target.value);
      this._saveSettings();
      this._applySettings();
      this._flashSettingsMessage(t(this.settings.language, 'settings.saved'));
    });
    this.elements.settingMaster?.addEventListener('change', () => {
      this.audio.playSfx('uiClick');
    });
    this.elements.btnSettingsMute?.addEventListener('click', () => {
      this._toggleGlobalMute();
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

    // Settings: Voice Volume slider
    this.elements.settingVoice?.addEventListener('input', (event) => {
      this.settings.voiceVolume = Number(event.target.value);
      this._saveSettings();
      this._applySettings();
      this._flashSettingsMessage(t(this.settings.language, 'settings.saved'));
    });
    this.elements.settingVoice?.addEventListener('change', () => {
      this.onTestTurnAlert?.();
    });

    // Settings: Fullscreen toggle
    this.elements.btnFullscreen?.addEventListener('click', () => {
      this._toggleFullscreen();
    });
    document.addEventListener('fullscreenchange', () => {
      this._syncFullscreenButton();
    });

    // Global Master Mute Button + Keyboard Shortcut ('M')
    this.elements.btnGlobalMute?.addEventListener('click', () => {
      this._toggleGlobalMute();
    });
    document.addEventListener('keydown', (event) => {
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!event.ctrlKey && !event.metaKey && !event.altKey && event.key.toLowerCase() === 'm') {
        event.preventDefault();
        this._toggleGlobalMute();
      }
    });

    // Settings: Reset defaults (with confirmation dialog)
    this.elements.btnResetSettings?.addEventListener('click', async () => {
      this.audio.playSfx('uiClick');
      const lang = this.settings.language;
      const ok = await this.showConfirmDialog({
        title: t(lang, 'confirm.resetSettingsTitle'),
        message: t(lang, 'confirm.resetSettingsMsg'),
        confirmText: t(lang, 'confirm.resetSettingsOk'),
        cancelText: t(lang, 'confirm.cancel'),
        danger: true,
      });
      if (!ok) return;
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

    if (prevScreen === 'lobby' && nextScreen !== 'lobby' && nextScreen !== 'arena') {
      this.onLeaveRoom?.();
    }

    // Phase 10: Smooth contextual BGM theme switching per screen
    if (nextScreen === 'arena') {
      this.audio.setBgmTrack?.(BGM_TRACKS.BATTLE);
    } else if (nextScreen === 'lobby') {
      this.audio.setBgmTrack?.(BGM_TRACKS.LOBBY);
    } else if (nextScreen !== 'match-result') {
      this.audio.setBgmTrack?.(BGM_TRACKS.MENU);
    }

    // Clear stale Create/Join Room feedback when entering those screens
    if (nextScreen === 'create-room' && this.elements.createRoomFeedback) {
      this.elements.createRoomFeedback.textContent = '';
      this.elements.createRoomFeedback.className = 'form-feedback';
    }
    if (nextScreen === 'join-room' && this.elements.joinFeedback) {
      this.elements.joinFeedback.textContent = '';
      this.elements.joinFeedback.className = 'form-feedback';
      this.elements.roomCodeInput?.classList.remove('is-invalid');
    }
  }

  _translateRoomError(code, roomCode = '') {
    const lang = this.settings.language;
    const map = {
      EMPTY_CODE: 'joinRoom.errEmpty',
      INVALID_CODE: 'joinRoom.errShort',
      ROOM_NOT_FOUND: 'joinRoom.errNotFound',
      ROOM_FULL: 'joinRoom.errFull',
      ROOM_CLOSED: 'joinRoom.errClosed',
      ROOM_EXPIRED: 'joinRoom.errExpired',
      ROOM_STARTING: 'joinRoom.errStarting',
      NOT_CONNECTED: 'joinRoom.errOffline',
      PERMISSION_DENIED: 'joinRoom.errPermission',
    };
    return t(lang, map[code] || 'joinRoom.errGeneric', { code: roomCode });
  }

  async _handleCreateRoomSubmit() {
    const btn = this.elements.btnCreateRoomSubmit;
    const label = this.elements.createRoomBtnLabel;
    const feedback = this.elements.createRoomFeedback;
    const lang = this.settings.language;
    if (!btn || btn.disabled) return;

    const displayName = this.elements.createPlayerName?.value?.trim() || '';

    btn.disabled = true;
    btn.classList.add('is-busy');
    if (label) label.textContent = t(lang, 'createRoom.creating');
    if (feedback) {
      feedback.textContent = '';
      feedback.className = 'form-feedback';
    }

    try {
      const res = await this.onCreateRoom?.({
        displayName,
        gameMode: this.selectedCreateMode,
      });
      if (res?.ok) {
        this.audio.playSfx('roomCreate');
        this.navigation.goTo('lobby');
      } else {
        this.audio.playSfx('uiError');
        if (feedback) {
          feedback.className = 'form-feedback is-error';
          feedback.textContent = this._translateRoomError(res?.code);
        }
      }
    } finally {
      btn.disabled = false;
      btn.classList.remove('is-busy');
      if (label) label.textContent = t(this.settings.language, 'createRoom.createBtn');
    }
  }

  async _handleJoinRoomSubmit() {
    const input = this.elements.roomCodeInput;
    const feedback = this.elements.joinFeedback;
    const btn = this.elements.btnJoinSubmit;
    const label = this.elements.joinRoomBtnLabel;
    if (!input || !feedback) return;

    const code = input.value.trim().toUpperCase();
    const displayName = this.elements.joinPlayerName?.value?.trim() || '';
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
    feedback.className = 'form-feedback';
    feedback.textContent = '';

    if (btn) {
      btn.disabled = true;
      btn.classList.add('is-busy');
    }
    if (label) label.textContent = t(lang, 'joinRoom.joining');

    try {
      const res = await this.onJoinRoom?.(code, { displayName });
      if (res?.ok) {
        this.audio.playSfx('playerJoin');
        this.navigation.goTo('lobby');
      } else {
        input.classList.add('is-invalid');
        feedback.className = 'form-feedback is-error';
        feedback.textContent = this._translateRoomError(res?.code, code);
        this.audio.playSfx('uiError');
        input.focus();
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.classList.remove('is-busy');
      }
      if (label) label.textContent = t(this.settings.language, 'joinRoom.joinBtn');
    }
  }

  async _handleCopyRoomCode() {
    const code = this._lastLobbySnap?.roomCode;
    const btn = this.elements.btnLobbyCopyCode;
    if (!code || !btn) return;
    this.audio.playSfx('uiClick');
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Fallback copy for restricted environments
    }
    btn.textContent = t(this.settings.language, 'lobby.copiedBtn');
    clearTimeout(this._copyTimer);
    this._copyTimer = setTimeout(() => {
      btn.textContent = t(this.settings.language, 'lobby.copyBtn');
    }, 1500);
  }

  /**
   * Synchronize Phase 8 & 9.5 Online Waiting Lobby UI with live Firebase room snapshot.
   */
  syncLobbyUI(lobby) {
    if (!lobby) return;
    this._lastLobbySnap = lobby;
    const lang = this.settings.language;

    if (this.elements.lobbyRoomCode) {
      this.elements.lobbyRoomCode.textContent = lobby.roomCode || '------';
    }

    if (this.elements.lobbyModeBadge) {
      const isRealLife = lobby.gameMode === 'REAL_LIFE';
      const title = t(lang, isRealLife ? 'mode.realLifeTitle' : 'mode.bo3Title');
      const spec = t(lang, isRealLife ? 'mode.realLifeBadge' : 'mode.bo3Badge');
      this.elements.lobbyModeBadge.textContent = `${title} • ${spec}`;
      this.elements.lobbyModeBadge.classList.toggle('is-real-life', isRealLife);
    }

    // Room status badge (WAITING / READY / STARTING / CLOSED)
    const status = lobby.status || 'WAITING';
    if (this.elements.lobbyRoomStatus) {
      this.elements.lobbyRoomStatus.textContent = t(lang, `lobby.status${status}`);
      this.elements.lobbyRoomStatus.className =
        'lobby-status-pill ' +
        (status === 'READY'
          ? 'is-ready'
          : status === 'STARTING'
            ? 'is-starting'
            : status === 'CLOSED'
              ? 'is-closed'
              : 'is-waiting');
    }

    // Lobby connection pill
    const connState = lobby.connectionStatus || 'DISCONNECTED';
    if (this.elements.lobbyConnPill) {
      this.elements.lobbyConnPill.className =
        'conn-pill ' +
        (connState === 'CONNECTED'
          ? 'is-connected'
          : connState === 'CONNECTING'
            ? 'is-connecting'
            : connState === 'CONNECTION_ERROR'
              ? 'is-error'
              : 'is-disconnected');
    }
    if (this.elements.lobbyConnLabel) {
      const cKey =
        connState === 'CONNECTED'
          ? 'firebase.statusConnected'
          : connState === 'CONNECTING'
            ? 'firebase.statusConnecting'
            : connState === 'CONNECTION_ERROR'
              ? 'firebase.statusError'
              : 'firebase.statusDisconnected';
      this.elements.lobbyConnLabel.textContent = t(lang, cKey);
    }

    const youSuffix = ` ${t(lang, 'lobby.youTag')}`;

    // Player 1 card (Host)
    const p1 = lobby.player1;
    if (this.elements.lobbyP1Name) {
      const name = p1?.displayName || '---';
      this.elements.lobbyP1Name.textContent =
        p1 && p1.uid === lobby.localUid ? `${name}${youSuffix}` : name;
    }
    if (this.elements.lobbyP1Conn) {
      const online = Boolean(p1?.connected);
      this.elements.lobbyP1Conn.textContent = t(lang, online ? 'lobby.online' : 'lobby.offline');
      this.elements.lobbyP1Conn.className = `lobby-conn-tag ${online ? 'is-online' : 'is-offline'}`;
    }
    if (this.elements.lobbyP1Ready) {
      const rdy = Boolean(p1?.ready);
      this.elements.lobbyP1Ready.textContent = t(lang, rdy ? 'lobby.ready' : 'lobby.notReady');
      this.elements.lobbyP1Ready.className = `lobby-ready-badge ${rdy ? 'is-ready' : 'is-not-ready'}`;
    }
    this.elements.lobbyP1Card?.classList.toggle('is-ready-card', Boolean(p1?.ready && p1?.connected));

    // Player 2 card (Guest)
    const p2 = lobby.player2;
    this.elements.lobbyP2Card?.classList.toggle('is-empty', !p2);
    this.elements.lobbyP2Card?.classList.toggle('is-ready-card', Boolean(p2?.ready && p2?.connected));
    if (this.elements.lobbyP2Name) {
      if (!p2) {
        this.elements.lobbyP2Name.textContent = t(lang, 'lobby.waitingP2');
      } else {
        this.elements.lobbyP2Name.textContent =
          p2.uid === lobby.localUid ? `${p2.displayName}${youSuffix}` : p2.displayName;
      }
    }
    if (this.elements.lobbyP2Conn) {
      if (!p2) {
        this.elements.lobbyP2Conn.textContent = t(lang, 'lobby.openSlot');
        this.elements.lobbyP2Conn.className = 'lobby-conn-tag is-open';
      } else {
        const online = Boolean(p2.connected);
        this.elements.lobbyP2Conn.textContent = t(lang, online ? 'lobby.online' : 'lobby.offline');
        this.elements.lobbyP2Conn.className = `lobby-conn-tag ${online ? 'is-online' : 'is-offline'}`;
      }
    }
    if (this.elements.lobbyP2Ready) {
      if (!p2) {
        this.elements.lobbyP2Ready.textContent = t(lang, 'lobby.waiting');
        this.elements.lobbyP2Ready.className = 'lobby-ready-badge is-waiting';
      } else {
        const rdy = Boolean(p2.ready);
        this.elements.lobbyP2Ready.textContent = t(lang, rdy ? 'lobby.ready' : 'lobby.notReady');
        this.elements.lobbyP2Ready.className = `lobby-ready-badge ${rdy ? 'is-ready' : 'is-not-ready'}`;
      }
    }

    // Dynamic lobby notice banner
    if (this.elements.lobbyNoticeBanner) {
      let noticeText = '';
      let noticeClass = 'lobby-notice-banner';
      if (status === 'CLOSED') {
        noticeText = t(lang, 'lobby.noticeClosed');
        noticeClass += ' is-error';
      } else if (status === 'STARTING') {
        noticeText = t(lang, 'lobby.noticeStarting');
        noticeClass += ' is-success';
      } else if (!p2) {
        noticeText = t(lang, 'lobby.noticeWaitingP2', { code: lobby.roomCode || '------' });
      } else if (!lobby.bothConnected) {
        noticeText = t(lang, 'lobby.noticeDisconnected');
        noticeClass += ' is-error';
      } else if (lobby.bothReady) {
        noticeText = t(lang, lobby.isHost ? 'lobby.noticeHostCanStart' : 'lobby.noticeWaitHostStart');
        noticeClass += ' is-success';
      } else {
        noticeText = t(lang, 'lobby.noticeNeedReady');
      }
      this.elements.lobbyNoticeBanner.textContent = noticeText;
      this.elements.lobbyNoticeBanner.className = noticeClass;
    }

    // Ready button
    const locked =
      !lobby.inRoom ||
      status === 'CLOSED' ||
      status === 'STARTING' ||
      connState !== 'CONNECTED';

    if (this.elements.btnLobbyReady) {
      this.elements.btnLobbyReady.disabled = locked;
      this.elements.btnLobbyReady.classList.toggle('is-selected', Boolean(lobby.localReady));
    }
    if (this.elements.lobbyReadyBtnLabel) {
      this.elements.lobbyReadyBtnLabel.textContent = t(
        lang,
        lobby.localReady ? 'lobby.unreadyBtn' : 'lobby.readyBtn'
      );
    }

    // Host-Only Start Match button
    if (this.elements.btnLobbyStart) {
      this.elements.btnLobbyStart.hidden = !lobby.isHost;
      this.elements.btnLobbyStart.disabled = !lobby.canStartMatch || this._startingMatch;
    }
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

  _toggleGlobalMute() {
    this.settings.muted = !Boolean(this.settings.muted);
    this._saveSettings();
    this.audio.setMuted(this.settings.muted, { fromUser: true });
    this._syncMuteButton();
    if (!this.settings.muted) {
      this.audio.playSfx('uiClick');
    }
  }

  _syncMuteButton() {
    const btn = this.elements.btnGlobalMute;
    if (!btn) return;
    const isMuted = Boolean(this.settings.muted);
    const lang = this.settings.language;

    btn.classList.toggle('is-muted', isMuted);
    btn.setAttribute('aria-pressed', String(isMuted));
    btn.setAttribute('aria-label', t(lang, isMuted ? 'audio.unmuteAria' : 'audio.muteAria'));

    if (this.elements.globalMuteIcon) {
      this.elements.globalMuteIcon.textContent = isMuted ? '🔇' : '🔊';
    }
    if (this.elements.globalMuteLabel) {
      this.elements.globalMuteLabel.textContent = t(lang, isMuted ? 'audio.muted' : 'audio.soundOn');
    }
    if (this.elements.btnSettingsMute) {
      this.elements.btnSettingsMute.textContent = t(lang, isMuted ? 'settings.unmuteBtn' : 'settings.muteBtn');
      this.elements.btnSettingsMute.classList.toggle('is-selected', isMuted);
      this.elements.btnSettingsMute.setAttribute('aria-pressed', String(isMuted));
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

  showLoadingFallback() {
    if (this.elements.loadingOverlay?.classList.contains('is-hidden')) return;
    if (this.elements.loadingStatusText) {
      this.elements.loadingStatusText.textContent = t(this.settings.language, 'loading.slowHint');
    }
    if (this.elements.btnLoadingContinue) {
      this.elements.btnLoadingContinue.hidden = false;
    }
  }

  hideLoadingOverlay() {
    if (this.elements.btnLoadingContinue) {
      this.elements.btnLoadingContinue.hidden = true;
    }
    this.elements.loadingOverlay?.classList.add('is-hidden');
  }

  /**
   * Reusable accessible pixel-art confirmation modal for destructive/important actions.
   * Returns a Promise<boolean> resolving true on Confirm, false on Cancel/Escape/Backdrop.
   */
  showConfirmDialog({ title, message, confirmText, cancelText, danger = false } = {}) {
    const modal = this.elements.confirmModal;
    if (!modal) return Promise.resolve(true);

    if (this._confirmResolver) {
      this._resolveConfirm(false);
    }

    const lang = this.settings.language;
    this._confirmPrevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (this.elements.confirmTitle) {
      this.elements.confirmTitle.textContent = title || '';
    }
    if (this.elements.confirmMessage) {
      this.elements.confirmMessage.textContent = message || '';
    }
    if (this.elements.btnConfirmCancel) {
      this.elements.btnConfirmCancel.textContent = cancelText || t(lang, 'confirm.cancel');
    }
    if (this.elements.btnConfirmOk) {
      this.elements.btnConfirmOk.textContent = confirmText || 'OK';
      this.elements.btnConfirmOk.classList.toggle('arcade-btn-danger', Boolean(danger));
      this.elements.btnConfirmOk.classList.toggle('arcade-btn-primary', !danger);
    }

    modal.hidden = false;
    this.elements.btnConfirmCancel?.focus({ preventScroll: true });

    return new Promise((resolve) => {
      this._confirmResolver = resolve;
    });
  }

  _resolveConfirm(accepted) {
    const modal = this.elements.confirmModal;
    if (modal) modal.hidden = true;
    const resolver = this._confirmResolver;
    this._confirmResolver = null;
    if (this._confirmPrevFocus && typeof this._confirmPrevFocus.focus === 'function') {
      try {
        this._confirmPrevFocus.focus({ preventScroll: true });
      } catch {
        // Ignore focus errors if element was detached
      }
    }
    this._confirmPrevFocus = null;
    if (!accepted) {
      this.audio?.playSfx('uiBack');
    }
    resolver?.(Boolean(accepted));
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
    const online = flowSnap.online?.isOnline ? flowSnap.online : null;
    const p1Name = online ? online.p1Name : t(lang, 'combat.p1Name');
    const p2Name = online ? online.p2Name : t(lang, 'combat.p2Name');

    // Sync Arena HUD names for Online vs Local
    if (online) {
      if (this.elements.hudP1Name) this.elements.hudP1Name.textContent = p1Name;
      if (this.elements.hudP2Name) this.elements.hudP2Name.textContent = p2Name;
    }

    // 0. Phase 9.5 Online Arena Connection, Mode, 20s Turn Timer & Mutual End Match Bar
    if (this.elements.arenaOnlineBar) {
      this.elements.arenaOnlineBar.hidden = !online;
      if (online) {
        const hasWarning = !online.localConnected || !online.opponentConnected;
        this.elements.arenaOnlineBar.classList.toggle('is-warning', hasWarning);

        if (this.elements.arenaOnlineRoom) {
          this.elements.arenaOnlineRoom.textContent = t(lang, 'onlineMatch.roomTag', {
            code: online.roomCode || '------',
          });
        }
        if (this.elements.arenaOnlineMode) {
          this.elements.arenaOnlineMode.textContent = t(
            lang,
            online.gameMode === 'REAL_LIFE' ? 'mode.realLifeShort' : 'mode.bo3Short'
          );
        }
        if (this.elements.arenaOnlineRole) {
          this.elements.arenaOnlineRole.textContent = t(
            lang,
            online.localRole === 'player1' ? 'onlineMatch.roleP1' : 'onlineMatch.roleP2'
          );
        }
        if (this.elements.arenaOnlineConn) {
          this.elements.arenaOnlineConn.textContent = t(
            lang,
            online.localConnected ? 'firebase.statusConnected' : 'onlineMatch.youReconnecting'
          );
          this.elements.arenaOnlineConn.classList.toggle('is-offline', !online.localConnected);
        }
        if (this.elements.arenaOpponentStatus) {
          if (online.opponentConnected) {
            this.elements.arenaOpponentStatus.textContent = t(lang, 'onlineMatch.oppOnline');
            this.elements.arenaOpponentStatus.classList.remove('is-offline');
          } else {
            this.elements.arenaOpponentStatus.textContent = t(lang, 'onlineMatch.oppDisconnectedBanner');
            this.elements.arenaOpponentStatus.classList.add('is-offline');
          }
        }
        const isLive = online.status === 'ACTIVE' || online.status === 'ROUND_OVER';
        if (this.elements.btnClaimVictory) {
          const claimBtn = this.elements.btnClaimVictory;
          const showClaim = Boolean(isLive && online.opponentDisconnected && online.localConnected);
          claimBtn.hidden = !showClaim;
          if (showClaim) {
            claimBtn.disabled = !online.canClaimVictory;
            claimBtn.textContent = online.canClaimVictory
              ? t(lang, 'onlineMatch.claimVictoryBtn')
              : t(lang, 'onlineMatch.claimVictoryWait', {
                  sec: Math.max(1, online.claimGraceRemainingSec || 1),
                });
          }
        }
        if (this.elements.btnEndMatch) {
          const endBtn = this.elements.btnEndMatch;
          const showEndBtn = Boolean(isLive && online.opponentConnected);
          endBtn.hidden = !showEndBtn;
          if (showEndBtn) {
            const req = online.endGameRequest || {};
            endBtn.disabled = !req.canRequest;
            endBtn.textContent = req.isOutgoing
              ? t(lang, 'onlineMatch.endMatchRequested')
              : t(lang, 'onlineMatch.endMatchBtn');
          }
        }
      }
    }

    // 0b. Voluntary End Game Request Banner (Incoming Accept/Decline, Waiting, or Notice)
    if (this.elements.arenaEndRequestBanner) {
      const banner = this.elements.arenaEndRequestBanner;
      const req = online?.endGameRequest;
      const oppName = online ? (online.localRole === 'player1' ? online.p2Name : online.p1Name) : '';
      if (online && req?.isIncoming) {
        banner.hidden = false;
        banner.classList.remove('is-info');
        if (this.elements.arenaEndRequestText) {
          this.elements.arenaEndRequestText.textContent = t(lang, 'onlineMatch.endReqIncoming', {
            name: req.requestedByName || oppName,
            sec: req.remainingSec,
          });
        }
        if (this.elements.arenaEndRequestActions) {
          this.elements.arenaEndRequestActions.hidden = false;
        }
      } else if (online && req?.isOutgoing) {
        banner.hidden = false;
        banner.classList.add('is-info');
        if (this.elements.arenaEndRequestText) {
          this.elements.arenaEndRequestText.textContent = t(lang, 'onlineMatch.endReqWaiting', {
            name: oppName,
            sec: req.remainingSec,
          });
        }
        if (this.elements.arenaEndRequestActions) {
          this.elements.arenaEndRequestActions.hidden = true;
        }
      } else if (online && req?.notice) {
        banner.hidden = false;
        banner.classList.add('is-info');
        if (this.elements.arenaEndRequestText) {
          if (req.notice.code === 'DECLINED') {
            this.elements.arenaEndRequestText.textContent = t(lang, 'onlineMatch.endReqDeclined', {
              name: req.notice.responderName || oppName,
            });
          } else if (req.notice.code === 'EXPIRED') {
            this.elements.arenaEndRequestText.textContent = t(lang, 'onlineMatch.endReqExpired');
          } else {
            this.elements.arenaEndRequestText.textContent = t(lang, 'onlineMatch.endReqCancelled');
          }
        }
        if (this.elements.arenaEndRequestActions) {
          this.elements.arenaEndRequestActions.hidden = true;
        }
      } else {
        banner.hidden = true;
        if (this.elements.arenaEndRequestActions) {
          this.elements.arenaEndRequestActions.hidden = true;
        }
      }
    }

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
          const guestWait = Boolean(online && !online.isHost);
          this.elements.btnOverlayNextRound.disabled = guestWait;
          this.elements.btnOverlayNextRound.textContent = guestWait
            ? t(lang, 'onlineMatch.waitHostNextRound')
            : t(lang, 'combat.nextRoundBtn');
        }
      }
    }

    // 4. Match Result Screen stats & Online Rematch Status (Victory/Defeat, Claimed Victory, Ended by Agreement)
    const isEndedByAgreement = Boolean(online && online.endedByAgreement);
    if (combat.matchWinner || isEndedByAgreement) {
      const winnerName = combat.matchWinner
        ? combat.matchWinner === 'player1'
          ? p1Name
          : p2Name
        : t(lang, 'onlineMatch.noWinner');
      const totalSec = Math.max(1, Math.round(flowSnap.durationMs / 1000));
      const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
      const secs = String(totalSec % 60).padStart(2, '0');

      if (this.elements.resultPanel) {
        this.elements.resultPanel.classList.remove('is-victory', 'is-defeat', 'is-agreement');
        if (online?.endedByAgreement) {
          this.elements.resultPanel.classList.add('is-agreement');
        } else if (online?.localLost) {
          this.elements.resultPanel.classList.add('is-defeat');
        } else if (combat.matchWinner) {
          this.elements.resultPanel.classList.add('is-victory');
        }
      }

      if (this.elements.resultHeading) {
        if (online?.endedByAgreement) {
          this.elements.resultHeading.textContent = t(lang, 'onlineMatch.endedByAgreementTitle');
        } else if (online?.completedByDisconnect) {
          this.elements.resultHeading.textContent = t(
            lang,
            online.localWon ? 'onlineMatch.victoryTitle' : 'onlineMatch.defeatTitle',
            { winner: winnerName }
          );
        } else if (online && combat.matchWinner) {
          this.elements.resultHeading.textContent = t(
            lang,
            online.localWon ? 'onlineMatch.victoryTitle' : 'onlineMatch.defeatTitle',
            { winner: winnerName }
          );
        } else {
          this.elements.resultHeading.textContent = t(lang, 'combat.matchWinnerTitle', {
            winner: winnerName,
          });
        }
      }
      if (this.elements.resultSubtitle) {
        this.elements.resultSubtitle.textContent = online
          ? online.endedByAgreement
            ? t(lang, 'onlineMatch.endedByAgreementSub')
            : online.completedByDisconnect
              ? t(
                  lang,
                  online.localWon
                    ? 'onlineMatch.victoryClaimedWinnerSub'
                    : 'onlineMatch.victoryClaimedLoserSub'
                )
              : online.gameMode === 'REAL_LIFE'
                ? t(lang, 'onlineMatch.realLifeSub')
                : t(lang, 'onlineMatch.subtitle', { bo: combat.bestOfRounds })
          : t(lang, 'result.subtitle', { bo: combat.bestOfRounds });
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

      if (this.elements.resultRematchStatus) {
        const allowRematch = Boolean(online && online.canRematch);
        this.elements.resultRematchStatus.hidden = !allowRematch;
        if (allowRematch) {
          let rText = t(lang, 'onlineMatch.rematchHint');
          let isReady = false;
          if (online.localRequestedRematch && !online.opponentRequestedRematch) {
            rText = t(lang, 'onlineMatch.rematchWaiting');
          } else if (!online.localRequestedRematch && online.opponentRequestedRematch) {
            rText = t(lang, 'onlineMatch.rematchIncoming');
            isReady = true;
          }
          this.elements.resultRematchStatus.textContent = rText;
          this.elements.resultRematchStatus.classList.toggle('is-ready', isReady);
        }
      }

      if (this.elements.btnResultRematch && this.elements.resultRematchLabel) {
        if (online) {
          this.elements.btnResultRematch.hidden = !online.canRematch;
          this.elements.btnResultRematch.disabled = Boolean(online.localRequestedRematch);
          this.elements.resultRematchLabel.textContent = online.localRequestedRematch
            ? t(lang, 'onlineMatch.rematchWaitingBtn')
            : online.opponentRequestedRematch
              ? t(lang, 'onlineMatch.rematchAcceptBtn')
              : t(lang, 'result.rematchBtn');
        } else {
          this.elements.btnResultRematch.hidden = false;
          this.elements.btnResultRematch.disabled = false;
          this.elements.resultRematchLabel.textContent = t(lang, 'result.rematchBtn');
        }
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
