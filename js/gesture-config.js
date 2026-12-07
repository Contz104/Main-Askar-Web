/**
 * MAIN ASKAR ONLINE — Configurable Hand Gesture Definitions (Phase 4)
 *
 * IMPORTANT:
 * These 4 gestures (PISTOL, FIST, OPEN_HAND, DEFEND) are PROVISIONAL initial
 * definitions and NOT confirmed historical rules of the traditional Malaysian
 * childhood game. All gesture entries are data-driven so rules and gesture sets
 * can be revised cleanly in future phases without modifying UI or rendering code.
 *
 * All paths are strictly relative for GitHub Pages static hosting.
 */

export const GESTURE_TYPES = Object.freeze({
  PISTOL: 'PISTOL',
  FIST: 'FIST',
  OPEN_HAND: 'OPEN_HAND',
  DEFEND: 'DEFEND',
});

export const GESTURE_CATALOG = Object.freeze({
  [GESTURE_TYPES.PISTOL]: Object.freeze({
    id: GESTURE_TYPES.PISTOL,
    name: 'PISTOL',
    nameMs: 'PISTOL JARI',
    shortDesc: 'Finger-gun gesture (provisional)',
    shortDescMs: 'Isyarat pistol jari (sementara)',
    hotkey: '1',
    accentColor: '#f2c14e',
    src: './assets/gestures/pistol.png',
    width: 64,
    height: 64,
    defaultFacing: 'right',
    provisional: true,
  }),

  [GESTURE_TYPES.FIST]: Object.freeze({
    id: GESTURE_TYPES.FIST,
    name: 'FIST',
    nameMs: 'GENGGAM',
    shortDesc: 'Closed fist gesture (provisional)',
    shortDescMs: 'Isyarat genggaman tangan (sementara)',
    hotkey: '2',
    accentColor: '#e87a48',
    src: './assets/gestures/fist.png',
    width: 64,
    height: 64,
    defaultFacing: 'right',
    provisional: true,
  }),

  [GESTURE_TYPES.OPEN_HAND]: Object.freeze({
    id: GESTURE_TYPES.OPEN_HAND,
    name: 'OPEN HAND',
    nameMs: 'TAPAK TANGAN',
    shortDesc: 'Open palm gesture (provisional)',
    shortDescMs: 'Isyarat tapak tangan terbuka (sementara)',
    hotkey: '3',
    accentColor: '#56c271',
    src: './assets/gestures/open-hand.png',
    width: 64,
    height: 64,
    defaultFacing: 'right',
    provisional: true,
  }),

  [GESTURE_TYPES.DEFEND]: Object.freeze({
    id: GESTURE_TYPES.DEFEND,
    name: 'DEFEND',
    nameMs: 'TAMPAN',
    shortDesc: 'Defensive guard gesture (provisional)',
    shortDescMs: 'Isyarat tangan bertahan (sementara)',
    hotkey: '4',
    accentColor: '#5ba4f5',
    src: './assets/gestures/defend.png',
    width: 64,
    height: 64,
    defaultFacing: 'right',
    provisional: true,
  }),
});

export const GESTURE_ORDER = Object.freeze([
  GESTURE_TYPES.PISTOL,
  GESTURE_TYPES.FIST,
  GESTURE_TYPES.OPEN_HAND,
  GESTURE_TYPES.DEFEND,
]);

export function getGestureConfig(gestureId) {
  return GESTURE_CATALOG[gestureId] || null;
}

export function listGestures() {
  return GESTURE_ORDER.map((id) => GESTURE_CATALOG[id]);
}

export function getGestureDisplayName(gestureId, lang = 'en') {
  const cfg = getGestureConfig(gestureId);
  if (!cfg) return '';
  return lang === 'ms' ? cfg.nameMs : cfg.name;
}
