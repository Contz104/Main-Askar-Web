/**
 * MAIN ASKAR ONLINE — Application Entry Point (Phase 7: Firebase Integration)
 * Preserves all Phase 1–6 systems (Main Menu, Characters, Gestures, Local 1v1 Combat,
 * Match Flow, Dev Mode) and adds non-blocking Firebase Spark Realtime Database &
 * Anonymous Auth foundation with live connection status indicators.
 */

import { GAME_CONFIG } from './config.js?v=0.9.0';
import { listCharacterConfigs } from './character-config.js';
import { listGestures } from './gesture-config.js';
import { AssetLoader } from './asset-loader.js';
import { CharacterSpriteLoader } from './sprite-loader.js';
import { GestureAssetLoader } from './gesture-loader.js';
import { GestureStateManager } from './gesture-state.js';
import { GestureSelectorUI } from './gesture-ui.js';
import { CombatController } from './combat-controller.js';
import { CombatUI } from './combat-ui.js?v=0.9.0';
import { MatchFlowController } from './match-flow.js';
import { DevToolsController } from './dev-tools.js';
import { AudioManager } from './audio.js?v=0.9.0';
import { Game } from './game.js';
import { UIController } from './ui.js?v=0.9.0';
import { firebaseService } from './firebase.js';
import { RoomManager } from './room-manager.js?v=0.9.0';
import { OnlineMatchManager } from './online-match.js?v=0.9.0';
import { t } from './i18n.js?v=0.9.0';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas');
  if (!canvas) {
    throw new Error('Required #game-canvas element was not found in index.html.');
  }

  const assetLoader = new AssetLoader(GAME_CONFIG.assets);
  const spriteLoader = new CharacterSpriteLoader();
  const gestureLoader = new GestureAssetLoader();
  const audioManager = new AudioManager(assetLoader);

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
    onStartLocalMatch: () => {
      onlineMatch?.leaveMatch({ silent: true });
      ui._setDockTab('combat');
      matchFlow?.startLocalMatch();
    },
    onReturnToMenu: () => {
      if (onlineMatch?.isActive) {
        onlineMatch.leaveMatch();
        roomManager?.leaveRoom();
        ui.navigation.goHome();
      } else {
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
          roomManager?.leaveRoom();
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
      firebaseService.reconnect().catch(() => {});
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
    onClaimForfeit: () => onlineMatch?.claimDisconnectVictory(),
  });

  // Phase 9: Real-Time Online 1v1 Match Manager (reuses CombatUI, Arena & combat-resolver)
  onlineMatch = new OnlineMatchManager({
    firebaseService,
    gestureState,
    getGame: () => game,
    navigation: ui.navigation,
    audioManager,
    onUpdate: (flowSnap, event) => {
      if (!flowSnap) return;
      ui.syncMatchFlowUI(flowSnap);
      combatUI?.sync(flowSnap.combat, event);
    },
  });

  // Phase 8: Centralized Online Room Manager (Create/Join/Lobby/Ready/Host Start -> Phase 9 Arena handoff)
  roomManager = new RoomManager({
    firebaseService,
    onRoomChange: (lobbySnap) => {
      ui.syncLobbyUI(lobbySnap);
      if (
        lobbySnap.inRoom &&
        lobbySnap.status === 'STARTING' &&
        lobbySnap.matchId &&
        !onlineMatch.isActive
      ) {
        ui._setDockTab('combat');
        onlineMatch.enterMatch(lobbySnap.matchId).catch(() => {});
      }
    },
    onRoomNotice: (notice) => {
      if (notice?.code === 'MATCH_STARTING') {
        audioManager.playSfx('uiStart');
        if (notice.matchId && !onlineMatch.isActive) {
          ui._setDockTab('combat');
          onlineMatch.enterMatch(notice.matchId).catch(() => {});
        }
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

  // Mount Hidden Developer Testing Mode (strictly hidden unless ?dev=1 or Ctrl+Shift+D)
  const devPanel = document.getElementById('dev-tools-panel');
  if (devPanel) {
    devTools = new DevToolsController({ panel: devPanel, matchFlow });
  }

  // Preload shared assets + character sprite sheets + hand gesture PNGs in parallel
  let basePct = 0;
  let spritePct = 0;
  let gesturePct = 0;
  const updateTotalProgress = () => {
    const combined = Math.round(basePct * 0.4 + spritePct * 0.4 + gesturePct * 0.2);
    ui.updateLoadingProgress(Math.max(10, combined));
  };
  updateTotalProgress();

  const [assetResult, spriteResult, gestureResult] = await Promise.all([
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

  // Read-only debug & developer testing handle
  window.__MAIN_ASKAR_DEBUG__ = {
    getGame: () => game,
    getSpriteSummary: () => spriteLoader.getLoadSummary(),
    getGestureSummary: () => gestureLoader.getSummary(),
    getGestureState: () => gestureState,
    getCombatController: () => combatController,
    getMatchFlow: () => matchFlow,
    getFirebaseService: () => firebaseService,
    getRoomManager: () => roomManager,
    getOnlineMatch: () => onlineMatch,
    enableDevMode: (on = true) => devTools?.setEnabled(on),
  };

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
  });
});
