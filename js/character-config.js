/**
 * MAIN ASKAR ONLINE — Centralized Character Configuration (Phase 3)
 * Defines playable pixel-art characters, individual animation sprite-sheet paths,
 * frame dimensions, playback speeds, and default arena facing directions.
 *
 * Designed for easy roster expansion in future updates.
 * All paths are strictly relative for GitHub Pages static hosting.
 */

export const CHARACTER_STATES = Object.freeze({
  IDLE: 'IDLE',
  WALK: 'WALK',
  READY: 'READY',
  SHOOT: 'SHOOT',
  RELOAD: 'RELOAD',
  DEFEND: 'DEFEND',
  WAIT: 'WAIT',
  VICTORY: 'VICTORY',
  DEFEAT: 'DEFEAT',
});

export const CHARACTER_STATE_LIST = Object.freeze([
  CHARACTER_STATES.IDLE,
  CHARACTER_STATES.WALK,
  CHARACTER_STATES.READY,
  CHARACTER_STATES.SHOOT,
  CHARACTER_STATES.RELOAD,
  CHARACTER_STATES.DEFEND,
  CHARACTER_STATES.WAIT,
  CHARACTER_STATES.VICTORY,
  CHARACTER_STATES.DEFEAT,
]);

/**
 * Helper to build a consistent animation configuration block for a character folder.
 * Frame size is locked to 96x96 across all characters for matching arena proportions.
 */
function buildStandardAnimations(folder) {
  return Object.freeze({
    [CHARACTER_STATES.IDLE]: Object.freeze({
      src: `./assets/characters/${folder}/idle.png`,
      frameCount: 4,
      frameOrder: Object.freeze([0, 1, 2, 3]),
      fps: 5,
      loop: true,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
    [CHARACTER_STATES.WALK]: Object.freeze({
      src: `./assets/characters/${folder}/walk.png`,
      frameCount: 6,
      frameOrder: Object.freeze([0, 1, 2, 3, 4, 5]),
      fps: 9,
      loop: true,
      sheetWidth: 576,
      sheetHeight: 96,
    }),
    [CHARACTER_STATES.READY]: Object.freeze({
      src: `./assets/characters/${folder}/ready.png`,
      frameCount: 4,
      frameOrder: Object.freeze([0, 1, 2, 3]),
      fps: 6,
      loop: true,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
    // Phase 9.5 Combat Action Animations (reuses cached original pixel-art sheets + procedural pixel FX)
    [CHARACTER_STATES.SHOOT]: Object.freeze({
      src: `./assets/characters/${folder}/ready.png`,
      frameCount: 4,
      frameOrder: Object.freeze([1, 2, 3, 2]),
      fps: 11,
      loop: false,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
    [CHARACTER_STATES.RELOAD]: Object.freeze({
      src: `./assets/characters/${folder}/ready.png`,
      frameCount: 4,
      frameOrder: Object.freeze([0, 1, 0, 1]),
      fps: 8,
      loop: false,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
    [CHARACTER_STATES.DEFEND]: Object.freeze({
      src: `./assets/characters/${folder}/ready.png`,
      frameCount: 4,
      frameOrder: Object.freeze([3, 3, 2, 3]),
      fps: 7,
      loop: false,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
    [CHARACTER_STATES.WAIT]: Object.freeze({
      src: `./assets/characters/${folder}/idle.png`,
      frameCount: 4,
      frameOrder: Object.freeze([0, 1, 2, 3]),
      fps: 5,
      loop: false,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
    [CHARACTER_STATES.VICTORY]: Object.freeze({
      src: `./assets/characters/${folder}/victory.png`,
      frameCount: 4,
      frameOrder: Object.freeze([0, 1, 2, 3]),
      fps: 7,
      loop: false,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
    [CHARACTER_STATES.DEFEAT]: Object.freeze({
      src: `./assets/characters/${folder}/defeat.png`,
      frameCount: 4,
      frameOrder: Object.freeze([0, 1, 2, 3]),
      fps: 6,
      loop: false,
      sheetWidth: 384,
      sheetHeight: 96,
    }),
  });
}

export const CHARACTER_CATALOG = Object.freeze({
  red_soldier: Object.freeze({
    id: 'red_soldier',
    name: 'RED SOLDIER',
    nameMs: 'ASKAR MERAH',
    callsign: 'P1 • RED SQUAD',
    callsignMs: 'P1 • SKUAD MERAH',
    color: '#d94848',
    accentColor: '#d94848',
    badgeColor: '#f2c14e',
    defaultFacing: 'right',
    frameWidth: 96,
    frameHeight: 96,
    renderWidth: 96,
    renderHeight: 96,
    animations: buildStandardAnimations('red-soldier'),
  }),

  blue_soldier: Object.freeze({
    id: 'blue_soldier',
    name: 'BLUE SOLDIER',
    nameMs: 'ASKAR BIRU',
    callsign: 'P2 • BLUE SQUAD',
    callsignMs: 'P2 • SKUAD BIRU',
    color: '#3b82f6',
    accentColor: '#3b82f6',
    badgeColor: '#f2c14e',
    defaultFacing: 'left',
    frameWidth: 96,
    frameHeight: 96,
    renderWidth: 96,
    renderHeight: 96,
    animations: buildStandardAnimations('blue-soldier'),
  }),
});

export const DEFAULT_ARENA_MATCHUP = Object.freeze({
  player1: 'red_soldier',
  player2: 'blue_soldier',
});

export function getCharacterConfig(characterId) {
  return CHARACTER_CATALOG[characterId] || null;
}

export function listCharacterConfigs() {
  return Object.values(CHARACTER_CATALOG);
}
