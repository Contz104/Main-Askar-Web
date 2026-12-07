# MAIN ASKAR ONLINE — Final Test Report (`v1.0.0`)

**Developer:** Starless Studio  
**Release Version:** `1.0.0`  
**Audit & Test Date:** 2026-12-08  
**Firebase Tier:** Spark (Free / No-Cost Plan — Billing Disabled)  
**Test Environment:** Local static HTTP server + Live Firebase Spark Realtime Database (`main-askar-online-default-rtdb.asia-southeast1.firebasedatabase.app`) + Live GitHub Pages HTTPS deployment (`https://contz104.github.io/Main-Askar-Web/`) using headless Microsoft Edge (Chromium CDP) across desktop, tablet, portrait mobile, and landscape mobile viewports.

> **Transparency Policy:** Every result below separates **PASS**, **FAIL**, and **NOT TESTED**. Emulated mobile/tablet viewports are never misrepresented as physical handheld device tests.

---

## 1. Feature Audit Results

| System | Feature | Status | Notes |
| :--- | :--- | :---: | :--- |
| **Main Menu** | Play Online, Create Room, Join Room, Game Mode Selection, Settings, About, How to Play | **PASS** | Verified navigation, History API back, `Escape` back, and zero overflow in EN & BM. |
| **Character System** | Player 1 (Red Soldier), Player 2 (Blue Soldier), all 9 animation states (`IDLE`, `WALK`, `READY`, `SHOOT`, `RELOAD`, `DEFEND`, `WAIT`, `VICTORY`, `DEFEAT`) | **PASS** | All 16/16 transparent sprite sheets loaded (`384×96` / `256×64`), foot-aligned, smooth return to `IDLE`. |
| **Combat System** | Shoot, Reload, Defend, Wait, HP, Ammo (`0–6`), Simultaneous Reveal, Double KO, Best of 3 (`3 HP / 1 Ammo`), Real Life Mode (`1 HP / 0 Ammo`) | **PASS** | Verified in both local (`e2e_simultaneous_combat.js`) and live online (`e2e_phase10.js`, `e2e_phase12_stress.js`) matches. |
| **Multiplayer** | Firebase init, Anonymous Auth, Room creation & 6-char codes, Room joining, Waiting Lobby, Ready toggles, Host-only Start Match | **PASS** | Verified with 3 separate authenticated browser sessions (distinct Anonymous UIDs). |
| **Multiplayer Sync** | Real-time action sync, turn validation, 20-second turn timer, automatic random valid action on timeout, Rematch | **PASS** | Real 20-second timer expiration verified (`autoRandom: true`, never picks illegal `SHOOT` at 0 ammo); mutual Rematch cleanly resets to Round 1 (`rematchCount: 1`). |
| **Voice Alerts** | English (`"Your Turn!"`) & Bahasa Melayu (`"Giliran Awak!"`), no duplicate alerts per turn | **PASS** | Verified in `e2e_phase10.js` with TurnAlertManager language switching and deduplication. |
| **Disconnect & End Game** | Firebase Presence disconnect detection, 3s grace anti-flicker, atomic Claim Victory (`COMPLETED`), Voluntary End Game Request (Accept / Decline / 30s Expiry / Cancel) | **PASS** | 12/12 checks passed in `e2e_disconnect_claim_endreq.js` (including network blip resistance and terminal result lock). |
| **Audio & Visuals** | 5 BGM themes (`menu`, `lobby`, `battle`, `victory`, `defeat`), 15+ SFX, 4 volume sliders (Master/Music/SFX/Voice), Mute (`M`), autoplay unlock, pooled pixel VFX | **PASS** | 10/10 checks passed in `e2e_phase10.js`; locked prior to user gesture and unlocks cleanly on interaction. |
| **UI & Persistence** | Responsive mobile/tablet/desktop UI, confirmation dialogs (Leave Lobby, Exit Active Match, Reset Settings), `localStorage` persistence, loading & error states | **PASS** | 15/15 checks passed in `e2e_phase11.js` across 6 viewports (`360×640` to `1280×820`) in EN & BM. |
| **Quick Match** | Automatic public matchmaking | **NOT TESTED** | Intentionally deferred as a "Coming Soon" placeholder (out of scope for `v1.0.0`). |

---

## 2. Bugs Discovered (During Phase 11–12 QA)

1. **[MINOR — Mobile Layout]** `<input class="arcade-input">` default intrinsic width pushed Create Room & Join Room containers to `392px` on `360px` and `390px` portrait phones.
2. **[MINOR — Modal Keyboard Navigation]** Pressing `Escape` while `#arcade-confirm-modal` was open closed the modal and fell through to `NavigationManager._handleKeyDown()`, unintentionally navigating out of the Waiting Lobby.
3. **[MAJOR — Touch Debounce]** Initial shared tap-debounce timestamp between action buttons and `#btn-combat-confirm` swallowed fast `<180ms` *Select Action → Confirm* clicks (caught immediately by `e2e_phase10.js` regression).
4. **[MINOR — Concurrent Join Race UX]** When two guests raced simultaneously to join the same 2-player room, Firebase Security Rules blocked the 2nd guest correctly, but `RoomManager.joinRoom()` returned raw `PERMISSION_DENIED` instead of the clearer `ROOM_FULL` error code.
5. **[MINOR — Production Hygiene]** `DevToolsController` (`Ctrl+Shift+D` / `?dev=1`) and `window.__MAIN_ASKAR_DEBUG__` were initialized unconditionally on production hosts.

---

## 3. Bugs Fixed

1. Added `width: 100%; min-width: 0; max-width: 100%` to `.arcade-input`, `.subscreen-container`, `.subscreen-body`, `.placeholder-hero`, `.join-room-form`, and `.join-input-row` in `css/style.css` — verified `0px` horizontal overflow across `360×640` and `390×844` in EN & BM.
2. Registered the confirmation modal's `Escape` listener in capture phase (`capture: true`) with `event.stopImmediatePropagation()` in `js/ui.js`, and added a modal-open guard in `js/navigation.js` — verified pressing `Escape` cancels the modal and stays in the Lobby.
3. Replaced the shared debounce timer in `js/combat-ui.js` with independent per-control timers (`_lastActionTapKey`/`_lastActionTapTs` for repeated taps on the same action button + `_lastConfirmTapTs` for Confirm) — verified fast *Select → Confirm* works instantaneously while accidental double-taps are still blocked.
4. Enhanced `RoomManager.joinRoom()` in `js/room-manager.js` to re-check room state on `PERMISSION_DENIED` and return user-friendly `ROOM_FULL`, `ROOM_CLOSED`, or `ROOM_STARTING` codes.
5. Gated `DevToolsController` and `window.__MAIN_ASKAR_DEBUG__` in `js/main.js` behind `IS_LOCAL_DEV` (`localhost` / `127.0.0.1` / `file:`), ensuring zero dev tools or debug globals are active in production on GitHub Pages.

---

## 4. Multiplayer Stress Test Results (`e2e_phase12_stress.js` + `e2e_disconnect_claim_endreq.js`)

| Test Scenario | Status | Verified Result |
| :--- | :---: | :--- |
| 3 concurrent authenticated browser sessions (distinct Anonymous UIDs) | **PASS** | 3 unique UIDs issued simultaneously (`CIfYbo`, `CYKgBY`, `xxxqEU`). |
| Near-simultaneous join race (P2 & P3 racing into same 2-player room) | **PASS** | Strictly 1 player joined (`OK`); 3rd player rejected cleanly (`ROOM_FULL`). |
| Multiple simultaneous independent rooms (`REAL_LIFE` + `BEST_OF_3`) | **PASS** | Independent 6-char rooms active concurrently with zero cross-room leakage. |
| `REAL_LIFE` mode start state (`1 HP`, `0 Ammo`) sync | **PASS** | Identical HP, ammo, turn, and `actionSeq` on both clients. |
| Real 20-second turn timer expiration + automatic valid random action | **PASS** | Expired at 20s → `autoRandom: true`, valid non-`SHOOT` move (`WAIT`) chosen, `actionSeq` advanced to `1` on both clients. |
| Duplicate action prevention under concurrent `Promise.all` confirm calls | **PASS** | First call succeeded, second rejected (`NO_ACTION_SELECTED`), `actionSeq` incremented strictly by `+1`. |
| `REAL_LIFE` 1-hit KO match completion | **PASS** | Both clients reached `MATCH_OVER`, identical winner (`player2`) and HP (`0` vs `1`). |
| Mutual Online Rematch (`1/2` → `2/2`) | **PASS** | Both clients reset cleanly to Round 1 (`rematchCount: 1`, `seq: 0`, fresh HP & ammo). |
| Repeated Create & Join room cycle in same sessions | **PASS** | Fresh room created and joined cleanly with zero stale listeners or ghost state. |
| Disconnect detection, 3s grace, Claim Victory, End Game Request (Accept/Decline) | **PASS** | 12/12 checks passed (`e2e_disconnect_claim_endreq.js`); network blip did not allow false victory claim. |
| Zero uncaught JavaScript runtime exceptions across all sessions | **PASS** | `0` uncaught exceptions across all 3 stress sessions and all regression suites. |

---

## 5. Firebase Security Review (`database.rules.json`)

### Live Penetration Probe Results (All Executed Against Live Firebase Spark RTDB)

| Security Check | Status | Result |
| :--- | :---: | :--- |
| Root default deny (`.read: false`, `.write: false`) | **PASS** | Verified in `database.rules.json`. |
| Outsider (3rd authenticated player) attempting to read active `matches/$matchId` | **PASS** | Strictly **DENIED** (`PERMISSION_DENIED`). |
| Outsider attempting to write `rooms/$roomCode/players/player2` on full room | **PASS** | Strictly **DENIED** (`PERMISSION_DENIED`). |
| Player 2 attempting to impersonate/overwrite Player 1 profile `players/$p1Uid` | **PASS** | Strictly **DENIED** (`PERMISSION_DENIED`). |
| Player 2 attempting to tamper with Player 1 HP `matches/$matchId/players/player1/health` | **PASS** | Strictly **DENIED** (`PERMISSION_DENIED`). |
| Player 2 submitting an action out-of-turn (`activeTurn === 'player1'`) | **PASS** | Strictly **DENIED** (`PERMISSION_DENIED`). |
| Player attempting to `SHOOT` with `0` ammo directly in RTDB (`REAL_LIFE` turn 1) | **PASS** | Strictly **DENIED** (`PERMISSION_DENIED`). |
| Claiming Victory while opponent is still online | **PASS** | Strictly **DENIED** by both client & Security Rules (`e2e_disconnect_claim_endreq.js`). |
| Overwriting a finalized match (`COMPLETED` / `ENDED_BY_AGREEMENT`) | **PASS** | Strictly **DENIED** by Security Rules (`e2e_disconnect_claim_endreq.js`). |

### Honest Client-Only Architecture Security Limitations
Because **MAIN ASKAR ONLINE** operates on a **100% free Firebase Spark Plan without server-side Cloud Functions**, the game is **well-hardened for casual play but NOT 100% cheat-proof**:
1. **Host-Authoritative Combat Resolution:** After both players write immutable turn entries to `turnActions/$seqKey`, Player 1 (`hostId`) computes and writes the resolved `health`, `ammo`, `scores`, and `status`. Security Rules enforce numeric bounds (`health` in `0..maxHealth`, `ammo` in `0..6`), immutable UIDs, strict turn sequencing, and terminal finality, preventing guest or outsider tampering — however, a heavily modified malicious Host client could theoretically compute biased combat outcomes within those valid bounds.
2. **Room Code Lookup Read Scope:** Authenticated anonymous clients can read `rooms/$roomCode` metadata if they know/guess a valid 4–12 character code (required for Join Room validation), though they cannot enter full/started/closed rooms and cannot read `matches/$matchId`.
3. **Anonymous Session Resets & Rate Limiting:** Clearing browser storage generates a new Anonymous UID. Without paid App Check / server rate limiting, determined spammers could create repeated rooms within Spark quotas.

---

## 6. Mobile Compatibility Results

| Test Case | Status | Details |
| :--- | :---: | :--- |
| Small Portrait Phone (`360×640`, EN & BM — Headless Edge Emulation) | **PASS** | `0px` horizontal overflow, canvas `338×190`, `86px` action targets, zero text clipping. |
| Standard Android Portrait (`390×844`, Online Arena — Headless Edge Emulation) | **PASS** | `0px` horizontal overflow, canvas `368×207`, online bar + 20s timer + controls non-overlapping. |
| Large Phone Portrait (`430×932` — Headless Edge Emulation) | **PASS** | `0px` horizontal overflow, canvas `408×230`, `86px` action targets. |
| Landscape Smartphone (`844×390` — Headless Edge Emulation) | **PASS** | `0px` horizontal overflow, canvas `314×177`, 4-across `44px` action cards above the fold. |
| Tablet Portrait (`768×1024`, Online Arena — Headless Edge Emulation) | **PASS** | `0px` horizontal overflow, canvas `738×415`, clean full HUD & action deck. |
| Touch Ergonomics (`touch-action: manipulation`, `user-select: none` on arena, `text` on inputs, per-control double-tap guard) | **PASS** | Verified via computed styles and rapid click automation. |
| **Physical Android Phone / iOS Safari Handset** | **NOT TESTED** | No physical mobile hardware attached to this environment; recommended for final owner spot-check on the live URL. |

---

## 7. Desktop Compatibility Results

| Test Case | Status | Details |
| :--- | :---: | :--- |
| Desktop Browser (`1280×820`, Microsoft Edge / Chromium) | **PASS** | All 11 screens, keyboard shortcuts (`1–4`, `Enter`, `Backspace/C`, `Escape`, `M`, Arrow keys), mouse clicks, full 16:9 canvas (`758×427`), and `localStorage` persistence verified with `0` console/page errors. |
| Firefox & macOS Safari Desktop | **NOT TESTED** | Only Chromium/Edge headless engine was available locally; standard Web APIs (Canvas 2D, Web Audio API, ES6 Modules, CSS Grid/Flex) are used without vendor lock-in. |

---

## 8. Performance Observations

- **Lightweight Total Asset Footprint:** All 34 art & audio assets (16 sprite sheets, padang arena background, UI illustrations, icons, gestures, retro WAVs) total **989.7 KB (< 1 MB)** on disk.
- **Zero Build Bloat:** Vanilla HTML5, CSS3, and modular ES6 JavaScript with zero third-party UI frameworks.
- **Canvas & Battery Efficiency:** Native `480×270` pixel-perfect Canvas 2D buffer (`imageSmoothingEnabled = false`), pooled fixed-cap (`72`) pixel VFX particles, `requestAnimationFrame` auto-pause on `document.visibilitychange`, and RAF-debounced `visualViewport` resizing.
- **Minimal Firebase Traffic:** Visual animations, VFX, SFX, and menu transitions perform **zero** Firebase reads or writes; RTDB writes occur strictly on room/match state transitions.

---

## 9. Deployment Verification (GitHub Pages — Live HTTPS)

Verified directly against **https://contz104.github.io/Main-Askar-Web/** (`e2e_prod_verify.js` — **6/6 PASSED**):

| Production Check | Status | Verified Result |
| :--- | :---: | :--- |
| Live HTTPS availability & `v1.0.0` release served | **PASS** | HTTP `200`, footer `STARLESS STUDIO • v1.0.0`, badge `RELEASE v1.0.0 • ONLINE 1v1`. |
| Production dev tools strictly disabled | **PASS** | `window.__MAIN_ASKAR_DEBUG__` is `undefined` and `#dev-tools-panel` stays hidden even with `?dev=1` and `Ctrl+Shift+D`. |
| Firebase Spark connection on deployed `contz104.github.io` HTTPS domain | **PASS** | Anonymous Auth + RTDB reached `CONNECTED` on both Desktop and Mobile Portrait sessions. |
| Browser refresh recovery (`#settings` reload) | **PASS** | Clean reload back to `#settings` (`screen-settings`) with zero errors. |
| Live 2-player online match via pure UI (Desktop `1280×820` + Mobile `390×844`) | **PASS** | Room `GHX5YU` created, joined, readied, started, played synchronized turn (`2/6` ammo on both clients), `mobileOverflowX=false`. |
| Live End Game Request → `MATCH ENDED BY AGREEMENT` | **PASS** | Both clients transitioned cleanly to `MATCH ENDED BY AGREEMENT` (`NO WINNER`). |
| Relative asset integrity & zero runtime errors | **PASS** | `0` failed requests (`HTTP 4xx/5xx`), `0` uncaught runtime exceptions. |

---

## 10. Known Limitations

1. **Physical Mobile Hardware:** Mobile/tablet/landscape testing was conducted via headless Chromium/Edge device emulation, not on a physical Android phone or iOS Safari device.
2. **Client-Only Security Ceiling:** Host-authoritative resolution on Firebase Spark Free Plan is hardened against casual tampering and guest/outsider cheating, but is not 100% cheat-proof against a maliciously modified Host client.
3. **Quick Match Placeholder:** Quick Match remains an intentional "Coming Soon" screen; public multiplayer uses private 6-character Room Codes.
4. **Provisional Ruleset Label:** In-game rules remain labeled "Provisional" until the developer decides to finalize or customize regional kampung variations.
5. **Voice Synthesis Variability:** Spoken turn alerts use the browser's `window.speechSynthesis` (Web Speech API); voice quality and Bahasa Melayu (`ms-MY`) voice availability vary by OS/browser, with an automatic synthesized chime fallback whenever speech is unavailable.
