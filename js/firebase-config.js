/**
 * MAIN ASKAR ONLINE — Centralized Firebase Configuration (Phase 7)
 *
 * STRICT ZERO-COST POLICY:
 * - Use Firebase Spark Plan (Free) ONLY.
 * - NEVER enable billing, NEVER upgrade to Blaze, NEVER enter payment details.
 * - NEVER place service account keys or admin credentials in frontend code.
 * - Public web app identifiers below are protected by restrictive Security Rules
 *   in database.rules.json.
 *
 * HOW TO CONFIGURE (See README.md for full Firebase Console Spark guide):
 * 1. Create a free Spark Plan project in Firebase Console.
 * 2. Enable Authentication -> Anonymous.
 * 3. Create a Realtime Database and publish database.rules.json.
 * 4. Register a Web App and paste its public config values below.
 */

export const FIREBASE_SDK_VERSION = '11.0.2';

export const FIREBASE_SDK_URLS = Object.freeze({
  app: `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`,
  auth: `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-auth.js`,
  database: `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-database.js`,
});

/**
 * Public Firebase Web App configuration (Spark Plan ONLY).
 * Leave empty until your Firebase Spark project is created in Firebase Console.
 * Local 1v1 gameplay works 100% offline even when these values are empty.
 */
export const FIREBASE_WEB_CONFIG = Object.freeze({
  apiKey: 'AIzaSyAuf8BwF7pDJeGMwqZNjN7XBTsmcOlFcp0',
  authDomain: 'main-askar-online.firebaseapp.com',
  databaseURL: 'https://main-askar-online-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'main-askar-online',
  storageBucket: 'main-askar-online.firebasestorage.app',
  messagingSenderId: '944852834362',
  appId: '1:944852834362:web:7fbf5c4da606d69f75bd03',
});

/**
 * Minimal Realtime Database logical root paths prepared for future multiplayer phases.
 */
export const DB_PATHS = Object.freeze({
  PLAYERS: 'players',
  ROOMS: 'rooms',
  MATCHES: 'matches',
  PRESENCE: 'presence',
});

/**
 * Verify whether a Firebase web config object contains valid HTTPS Spark settings.
 */
export function isFirebaseConfigComplete(cfg = FIREBASE_WEB_CONFIG) {
  if (!cfg || typeof cfg !== 'object') return false;
  const required = ['apiKey', 'authDomain', 'databaseURL', 'projectId', 'appId'];
  for (const field of required) {
    if (typeof cfg[field] !== 'string' || cfg[field].trim().length === 0) {
      return false;
    }
  }
  return cfg.databaseURL.trim().startsWith('https://');
}
