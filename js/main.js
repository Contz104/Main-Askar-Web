/**
 * MAIN ASKAR ONLINE — Application Entry Point (Phase 7: Firebase Integration)
 * Preserves all Phase 1–6 systems (Main Menu, Characters, Gestures, Local 1v1 Combat,
 * Match Flow, Dev Mode) and adds non-blocking Firebase Spark Realtime Database &
 * Anonymous Auth foundation with live connection status indicators.
 */

import { GAME_CONFIG } from './config.js?v=1.0.0';
import { listCharacterConfigs } from './character-config.js?v=0.10.1';
import { listGestures } from './gesture-config.js';
import { AssetLoader } from './asset-loader.js';
import { CharacterSpriteLoader } from './sprite-loader.js';
import { GestureAssetLoader } from './gesture-loader.js';
import { GestureStateManager } from './gesture-state.js';
import { GestureSelectorUI } from './gesture-ui.js';
import { CombatController } from './combat-controller.js?v=0.9.5';
import { CombatUI } from './combat-ui.js?v=1.0.0';
import { MatchFlowController } from './match-flow.js?v=0.10.0';
import { DevToolsController } from './dev-tools.js';
import { AudioManager } from './audio.js?v=0.10.0';
import { TurnAlertManager } from './turn-alert.js?v=0.10.0';
import { Game } from './game.js?v=1.0.0';
import { UIController } from './ui.js?v=1.0.0';
import { firebaseService } from './firebase.js';
import { RoomManager } from './room-manager.js?v=1.0.0';
import { OnlineMatchManager } from './online-match.js?v=0.10.0';
import { t } from './i18n.js?v=1.0.0';

const IS_LOCAL_DEV =
  window.location.hostname === '127.0.0.1' ||
  window.location.hostname === 'localhost' ||
  window.location.protocol === 'file:';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    throw new Error('Required #game-canvas element was not found in index.html.');
  }

  const assetLoader = new AssetLoader(GAME_CONFIG.assets);
  const spriteLoader = new CharacterSpriteLoader();
  const gestureLoader = new GestureAssetLoader();
  const audioManager = new AudioManager(assetLoader);
  const turnAlert = new TurnAlertManager({ audioManager, language: 'en' });

  let game = null;
  let gestureUI = null;
  let combatUI = null;
  let matchFlow = null;
  let devTools = null;
  let roomManager = null;
  let onlineMatch = null;

  const gestureState = new GestureStateManager({
    onChange: () => {
      gestureUI?.sync();
      game?.renderOnce();
    },
  });

  const combatController = new CombatController({
    onChange: (snap, event) => {
      if (onlineMatch?.isActive) return;
      matchFlow?.handleCombatChange(snap, event);
      combatUI?.sync(snap, event);
      devTools?.refreshInspector();
    },
  });

  const ui = new UIController({
    audioManager,
    onStartLocalMatch: (modeId = 'BEST_OF_3') => {
      onlineMatch?.leaveMatch({ silent: true });
      roomManager?.detachLocalRoom();
      combatController.setGameMode(modeId);
      ui._setDockTab('combat');
      matchFlow?.startLocalMatch();
    },
    onReturnToMenu: () => {
      if (onlineMatch?.isActive) {
        onlineMatch.leaveMatch();
        roomManager?.detachLocalRoom();
        ui.navigation.goHome();
      } else {
        roomManager?.detachLocalRoom();
        matchFlow?.returnToMenu();
      }
    },
    onEnterArena: () => {
      game?.start();
    },
    onExitArena: () => {
      game?.stop();
      if (onlineMatch?.isActive) {
        if (ui.navigation.currentScreen !== 'match-result') {
          onlineMatch.leaveMatch();
          roomManager?.detachLocalRoom();
        }
      } else {
        matchFlow?.handleArenaExited();
      }
    },
    onGuidesToggle: (enabled) => {
      game?.setShowGuides(enabled);
    },
    onCharacterStateSelect: (target, state) => {
      game?.setCharacterState(target, state);
      ui.syncArenaCharacterHud(game?.player1, game?.player2);
    },
    onLanguageChange: (lang) => {
      gestureUI?.setLanguage(lang);
      combatUI?.setLanguage(lang);
    },
    onTurnAlertLangChange: (alertLang) => {
      turnAlert.setLanguage(alertLang);
    },
    onTestTurnAlert: () => {
      turnAlert.playNow();
    },
    onSkipIntro: () => {
      matchFlow?.finishIntro();
    },
    onProceedNextRound: () => {
      if (onlineMatch?.isActive) {
        return onlineMatch.startNextRound();
      }
      return matchFlow?.proceedNextRound();
    },
    onRematch: () => {
      if (onlineMatch?.isActive) {
        onlineMatch.requestRematch();
        return;
      }
      ui._setDockTab('combat');
      matchFlow?.rematch();
    },
    onRetryFirebase: () => {
      firebaseService.reconnect().catch(() => { });
    },
    onCreateRoom: (opts) => roomManager?.createRoom(opts),
    onJoinRoom: (code, opts) => roomManager?.joinRoom(code, opts),
    onToggleReady: () => roomManager?.toggleReady(),
    onStartOnlineMatch: async () => {
      if (!roomManager || !onlineMatch) return { ok: false };
      const initRes = await onlineMatch.initializeMatchFromRoom(
        roomManager.currentRoomCode,
        roomManager.currentRoom
      );
      if (!initRes.ok) return initRes;
      return roomManager.startMatch(initRes.matchId);
    },
    onLeaveRoom: () => roomManager?.leaveRoom(),
    onClaimVictory: () => onlineMatch?.claimVictory(),
    onRequestEndGame: () => onlineMatch?.requestEndGame(),
    onAcceptEndGame: () => onlineMatch?.acceptEndGameRequest(),
    onDeclineEndGame: () => onlineMatch?.declineEndGameRequest(),
    isOnlineMatchLive: () => {
      const st = onlineMatch?.matchData?.status;
      return Boolean(onlineMatch?.isActive && (st === 'ACTIVE' || st === 'ROUND_OVER'));
    },
  });

  turnAlert.setLanguage(ui.settings.turnAlertLang || ui.settings.language);

  // Phase 9.5: Real-Time Online 1v1 Match Manager (Game Modes, 20s Timer, Turn Alert, Reconnect)
  onlineMatch = new OnlineMatchManager({
    firebaseService,
    gestureState,
    turnAlert,
    getGame: () => game,
    navigation: ui.navigation,
    audioManager,
    onUpdate: (flowSnap, event) => {
      if (!flowSnap) return;
      ui.syncMatchFlowUI(flowSnap);
      combatUI?.sync(flowSnap.combat, event);
    },
  });

  // Phase 8 & 10: Online Room Manager with join/disconnect SFX & single-entry Arena handoff
  let lastAutoEnteredMatchId = null;
  let lastLobbyHadP2 = false;
  let lastLobbyBothConnected = false;
  roomManager = new RoomManager({
    firebaseService,
    onRoomChange: (lobbySnap) => {
      ui.syncLobbyUI(lobbySnap);
      const hasP2 = Boolean(lobbySnap.inRoom && lobbySnap.player2);
      if (hasP2 && !lastLobbyHadP2 && lobbySnap.isHost) {
        audioManager.playSfx('playerJoin');
      }
      if (lastLobbyBothConnected && lobbySnap.inRoom && !lobbySnap.bothConnected && lobbySnap.status !== 'CLOSED') {
        audioManager.playSfx('playerDisconnect');
      }
      lastLobbyHadP2 = hasP2;
      lastLobbyBothConnected = Boolean(lobbySnap.inRoom && lobbySnap.bothConnected);

      if (
        lobbySnap.inRoom &&
        !lobbySnap.isBusy &&
        lobbySnap.status === 'STARTING' &&
        lobbySnap.matchId &&
        lobbySnap.matchId !== lastAutoEnteredMatchId &&
        (!onlineMatch.isActive || onlineMatch.matchId !== lobbySnap.matchId)
      ) {
        lastAutoEnteredMatchId = lobbySnap.matchId;
        ui._setDockTab('combat');
        onlineMatch.enterMatch(lobbySnap.matchId).catch(() => {});
      }
    },
    onRoomNotice: (notice) => {
      if (notice?.code === 'MATCH_STARTING') {
        audioManager.playSfx('uiStart');
      } else if (notice?.code === 'ROOM_CLOSED') {
        audioManager.playSfx('uiError');
      }
    },
  });

  // Subscribe UI to Firebase Spark connection state & kick off non-blocking init
  firebaseService.onStatusChange((snap) => {
    ui.syncFirebaseStatus(snap);
  });
  firebaseService.init().catch(() => {
    // Connection errors are handled internally via CONNECTION_ERROR state
  });

  // Centralized Match Flow Controller (single source of truth for match lifecycle)
  matchFlow = new MatchFlowController({
    combatController,
    gestureState,
    getGame: () => game,
    navigation: ui.navigation,
    audioManager,
    onFlowChange: (flowSnap) => {
      ui.syncMatchFlowUI(flowSnap);
      combatUI?.sync(flowSnap.combat, flowSnap.combat.lastEvent);
      devTools?.refreshInspector();
    },
  });

  // Mount Local + Online 1v1 Combat UI inside the Arena dock
  const combatContainer = document.getElementById('combat-selector-panel');
  if (combatContainer) {
    combatUI = new CombatUI({
      container: combatContainer,
      combatController,
      getActiveController: () => (onlineMatch?.isActive ? onlineMatch : combatController),
      audioManager,
      isArenaActive: () => ui.navigation.currentScreen === 'arena',
      isInputLocked: () =>
        onlineMatch?.isActive
          ? Boolean(onlineMatch.isTransitionLocked)
          : Boolean(matchFlow?.isTransitionLocked),
      isHideLocalPreview: () => Boolean(matchFlow?.hideLocalPreview),
      onToggleHidePreview: () => matchFlow?.toggleHideLocalPreview(),
      onNextRound: () =>
        onlineMatch?.isActive ? onlineMatch.startNextRound() : matchFlow?.proceedNextRound(),
      onRestartMatch: () =>
        onlineMatch?.isActive ? null : matchFlow?.rematch({ skipIntro: true }),
      language: ui.settings.language,
    });
  }

  // Mount preserved Phase 4 Hand Gesture Selection UI inside the Arena dock
  const gestureContainer = document.getElementById('gesture-selector-panel');
  if (gestureContainer) {
    gestureUI = new GestureSelectorUI({
      container: gestureContainer,
      gestureState,
      audioManager,
      isArenaActive: () => ui.navigation.currentScreen === 'arena',
      language: ui.settings.language,
    });
  }

  // Developer Testing Mode: strictly disabled in production (local dev hosts only)
  const devPanel = document.getElementById('dev-tools-panel');
  if (devPanel && IS_LOCAL_DEV) {
    devTools = new DevToolsController({ panel: devPanel, matchFlow });
  }

  // Preload shared assets + character sprite sheets + hand gesture PNGs in parallel
  // Bounded safety timers guarantee players are NEVER stuck on an infinite loading screen.
  let basePct = 0;
  let spritePct = 0;
  let gesturePct = 0;
  const updateTotalProgress = () => {
    const combined = Math.round(basePct * 0.4 + spritePct * 0.4 + gesturePct * 0.2);
    ui.updateLoadingProgress(Math.max(10, combined));
  };
  updateTotalProgress();

  const slowNetworkTimer = setTimeout(() => {
    ui.showLoadingFallback();
  }, 4000);

  let assetResult = { errors: [] };
  let spriteResult = { errors: [] };
  let gestureResult = { errors: [] };
  try {
    const loadPromise = Promise.all([
      assetLoader.loadAll(({ percent }) => {
        basePct = percent;
        updateTotalProgress();
      }),
      spriteLoader.loadAllCharacters(listCharacterConfigs(), ({ percent }) => {
        spritePct = percent;
        updateTotalProgress();
      }),
      gestureLoader.loadAll(listGestures(), ({ percent }) => {
        gesturePct = percent;
        updateTotalProgress();
      }),
    ]);

    const timeoutPromise = new Promise((resolve) =>
      setTimeout(() => resolve([{ errors: ['Asset preload timed out'] }, { errors: [] }, { errors: [] }]), 8000)
    );

    [assetResult, spriteResult, gestureResult] = await Promise.race([loadPromise, timeoutPromise]);
  } catch (preloadErr) {
    console.warn('[MainAskarOnline] Non-fatal preload error:', preloadErr);
  } finally {
    clearTimeout(slowNetworkTimer);
  }

  if (assetResult.errors.length > 0) {
    console.warn('[MainAskarOnline] Asset warnings:', assetResult.errors);
  }
  if (spriteResult.errors.length > 0) {
    console.warn('[MainAskarOnline] Character sprite warnings:', spriteResult.errors);
  }
  if (gestureResult.errors.length > 0) {
    console.warn('[MainAskarOnline] Hand gesture asset warnings:', gestureResult.errors);
  }

  // Initialize original looping retro chiptune BGM
  audioManager.initBgm();

  // Initialize animated Game Arena with Red Soldier (P1), Blue Soldier (P2) & Hand Gesture Renderer
  game = new Game({
    canvas,
    assetLoader,
    spriteLoader,
    gestureLoader,
    gestureState,
    onCharacterInspect: (character) => {
      ui.updateArenaInspection(character);
      if (character && ui.activeDockTab === 'gestures') {
        gestureState.setActiveSlot(character.id);
      }
    },
    onCharacterStateChange: () => {
      ui.syncArenaCharacterHud(game.player1, game.player2);
    },
  });

  game.setShowGuides(ui.showArenaGuides);
  ui.syncArenaCharacterHud(game.player1, game.player2);
  gestureUI?.sync();
  combatUI?.sync(combatController.getSnapshot(), null);
  game.renderOnce();

  // Developer testing handle: strictly disabled in production builds
  if (IS_LOCAL_DEV) {
    window.__MAIN_ASKAR_DEBUG__ = {
      getGame: () => game,
      getAudioManager: () => audioManager,
      getSpriteSummary: () => spriteLoader.getLoadSummary(),
      getGestureSummary: () => gestureLoader.getSummary(),
      getGestureState: () => gestureState,
      getCombatController: () => combatController,
      getMatchFlow: () => matchFlow,
      getFirebaseService: () => firebaseService,
      getRoomManager: () => roomManager,
      getOnlineMatch: () => onlineMatch,
      getTurnAlert: () => turnAlert,
      enableDevMode: (on = true) => devTools?.setEnabled(on),
    };
  }

  if (ui.navigation.currentScreen === 'arena') {
    matchFlow.startLocalMatch();
  }

  ui.updateLoadingProgress(100, t(ui.settings.language, 'loading.ready'));
  setTimeout(() => {
    ui.hideLoadingOverlay();
  }, 180);
}

document.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch((error) => {
    console.error('[MainAskarOnline] Initialization error:', error);
    document.getElementById('loading-overlay')?.classList.add('is-hidden');
  });
});
