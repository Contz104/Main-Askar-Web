/**
 * MAIN ASKAR ONLINE — Global Configuration (Phase 3: Pixel Art Character System)
 * Preserves Phase 1 & Phase 2 configuration while integrating Phase 3 character
 * arena slots and version metadata.
 *
 * All asset paths are strictly relative for GitHub Pages static hosting.
 */

export const GAME_CONFIG = Object.freeze({
  title: 'MAIN ASKAR ONLINE',
  developer: 'Starless Studio',
  subtitle: 'PERTARUNGAN PADANG KAMPUNG',
  version: '0.9.5',
  genre: 'Casual / Competitive',
  platform: 'Web Browser',
  phase: 'PHASE 9.5 — MULTIPLAYER IMPROVEMENTS & MODES',

  // Internal pixel-art canvas resolution (16:9 widescreen, 16-bit native scale)
  canvas: Object.freeze({
    logicalWidth: 480,
    logicalHeight: 270,
    aspectRatio: 16 / 9,
    pixelPerfect: true,
  }),

  // Core retro Malaysian arcade color palette (Black, Gold, Dark Green)
  palette: Object.freeze({
    bgBlack: '#0c100d',
    deepGreen: '#13261a',
    forestGreen: '#1d3b28',
    mossGreen: '#2d5a3b',
    arcadeGold: '#f2c14e',
    brightGold: '#ffe38f',
    shadowGold: '#9c6e1b',
    chalkWhite: '#f4f0dc',
    crimson: '#d94848',
    royalBlue: '#3b82f6',
  }),

  // Relative shared UI/background/audio asset manifest (GitHub Pages compatible)
  // Character sprite sheets are managed separately via js/character-config.js & js/sprite-loader.js
  assets: Object.freeze({
    images: Object.freeze({
      arenaBg: './assets/backgrounds/arena-padang.png',
      logoEmblem: './assets/ui/logo-emblem.png',
      iconHeart: './assets/icons/icon-heart.png',
      iconAmmo: './assets/icons/icon-ammo.png',
      iconShield: './assets/icons/icon-shield.png',
      howtoReload: './assets/ui/howto-reload.png',
      howtoShoot: './assets/ui/howto-shoot.png',
      howtoDefend: './assets/ui/howto-defend.png',
    }),
    audio: Object.freeze({
      uiClick: './assets/audio/ui-click.wav',
      uiBack: './assets/audio/ui-back.wav',
      uiStart: './assets/audio/ui-start.wav',
      uiError: './assets/audio/ui-error.wav',
      bgmKampung: './assets/audio/bgm-kampung-arcade.wav',
    }),
  }),

  // Arena spatial positioning for Player 1 (left) and Player 2 (right)
  arena: Object.freeze({
    groundY: 232,
    player1: Object.freeze({
      slotId: 'player1',
      characterId: 'red_soldier',
      x: 124,
      y: 230,
    }),
    player2: Object.freeze({
      slotId: 'player2',
      characterId: 'blue_soldier',
      x: 356,
      y: 230,
    }),
  }),

  // Sensible default user preferences (persisted in localStorage)
  defaultSettings: Object.freeze({
    bgmVolume: 45,
    sfxVolume: 75,
    language: 'en',
    turnAlertLang: 'en',
    muted: false,
  }),

  // Reserved match structure constants for future phases
  futureRules: Object.freeze({
    maxHealth: 3,
    maxAmmo: 6,
    roomCodeLength: 6,
  }),
});
