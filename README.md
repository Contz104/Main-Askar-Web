# MAIN ASKAR ONLINE

> **A nostalgic 16-bit pixel-art Malaysian playground duel — free to play directly in your web browser.**

**Play Live:** https://contz104.github.io/Main-Askar-Web/

---

## Release Information

| Field | Details |
| :--- | :--- |
| **Game Title** | MAIN ASKAR ONLINE |
| **Developer** | Starless Studio |
| **Version** | `1.0.0` |
| **Genre** | Online Multiplayer Casual Game |
| **Platform** | Web Browser (Static HTML5 / Canvas 2D / ES6) |
| **Supported Devices** | Android, Desktop and Tablet (Portrait & Landscape) |
| **Languages** | English (`EN`) & Bahasa Melayu (`BM`) |
| **Hosting & Backend** | GitHub Pages + Firebase Spark (Free Plan Only) |

---

## 1. Game Introduction

**MAIN ASKAR ONLINE** revives the beloved Malaysian childhood hand-gesture game *"Main Askar"* played after school on kampung fields (*padang kampung*) and school corridors. Reimagined in an original 16-bit black, gold, and dark-green military-playground aesthetic, two rivals — **Red Soldier (P1)** and **Blue Soldier (P2)** — face off in a tense battle of rhythm, bluffing, ammo management, and split-second timing.

No downloads, no accounts, and no paid servers required — open the link on your phone, tablet, or computer and start dueling immediately.

---

## 2. Key Features

- **Real-Time Online 1v1 Multiplayer:** Create a private 6-character Room Code and duel a friend live via Firebase Realtime Database (Spark Free Plan) with Anonymous Authentication.
- **Local 1v1 Mode (100% Offline):** Play pass-and-play on a single device with an optional **Hide Preview (`SOROK PRATONTON`)** privacy toggle so Player 1's move stays hidden until both players lock in.
- **Two Game Modes:** **Best of 3** (classic 3 HP tactical duel) and **Real Life Mode** (1 HP, 0 starting ammo, sudden-death 1-hit elimination).
- **20-Second Synced Turn Timer & Auto-Action:** Keeps matches brisk — if time runs out, a valid random non-illegal action is selected automatically.
- **Bilingual Turn Voice Alerts:** Spoken *"Your Turn!"* (English) or *"Giliran Awak!"* (Bahasa Melayu) alerts via Web Speech API + retro chime fallback.
- **Original 16-Bit Pixel Art, Animations & VFX:** 9 animation states (`IDLE`, `WALK`, `READY`, `SHOOT`, `RELOAD`, `DEFEND`, `WAIT`, `VICTORY`, `DEFEAT`), muzzle sparks, projectile tracers, reload bursts, shield blocks, hit impact flashes, micro screen shake, and victory confetti.
- **Original Retro Audio & 4-Channel Settings:** 5 contextual chiptune themes (Main Menu, Waiting Lobby, Battle, Victory, Defeat), 15+ SFX, independent Master / Music / SFX / Voice volume sliders, global Mute (`M`), and `localStorage` persistence.
- **Fair Disconnect & End-Game Controls:** Firebase Presence disconnect detection with atomic **Claim Victory** (after a 3-second anti-flicker grace period) and voluntary **End Game Request** (Accept / Decline / 30s expiry — ends as `ENDED_BY_AGREEMENT` with no winner).
- **Mobile-First Responsive UI:** Designed for small Android phones (`360×640`), large phones, landscape smartphones, tablets, and desktops with touch ergonomics, safe-area insets, and pixel-art confirmation dialogs.

---

## 3. How to Play

> *Note: Traditional Malaysian "Main Askar" rules vary by kampung and school. The current ruleset is clearly marked as provisional in the in-game How to Play guide.*

Each turn, both players lock in one of four actions simultaneously before both moves are revealed:

| Action | Effect | Notes |
| :--- | :--- | :--- |
| **SHOOT** (`TEMBAK`) | Spend `1` Ammo to deal `1` HP damage | Requires at least `1` Ammo. Hits unguarded opponents (`RELOAD` / `WAIT`). |
| **RELOAD** (`ISI PELURU`) | Gain `+1` Ammo (up to `6` max) | Leaves you exposed if the opponent chooses `SHOOT`. |
| **DEFEND** (`PERTAHAN`) | Block incoming `SHOOT` (`0` damage) | Costs `0` Ammo. |
| **WAIT** (`TUNGGU`) | Pass turn without spending or gaining Ammo | Useful for baiting or reading your rival. |

### Simultaneous Reveal Outcomes
- **SHOOT vs RELOAD / WAIT:** Shooter lands a clean hit (`-1 HP`).
- **SHOOT vs DEFEND:** Shot is blocked (`0 DMG`), shooter still spends `1` Ammo.
- **SHOOT vs SHOOT:** Both players hit each other (`-1 HP` each). If both drop to `0 HP` simultaneously, it triggers a **Double KO** round draw!
- **RELOAD vs RELOAD:** Both safely gain `+1` Ammo.

---

## 4. Game Modes

1. **Best of 3 (`BEST_OF_3`)**
   - Starting stats: **3 HP**, **1 Ammo** (max 6).
   - First player to win **2 rounds** wins the match.
2. **Real Life Mode (`REAL_LIFE`)**
   - Starting stats: **1 HP**, **0 Ammo** (max 6).
   - You must reload before you can shoot — **one clean hit wins immediately!**

---

## 5. Controls

### Mobile & Tablet (Touch)
- Tap any action card (**SHOOT**, **RELOAD**, **DEFEND**, **WAIT**) to select, then tap **CONFIRM ACTION** (or **CANCEL** to change your mind).
- Built-in per-control double-tap protection prevents accidental duplicate clicks while keeping fast *Select → Confirm* taps instant.
- Tap the top-right **SOUND: ON / MUTED** pill at any time to mute or unmute all audio.

### Desktop (Mouse & Keyboard)
- **Click** any menu button or action card.
- **Arena Action Hotkeys:** `1` = Shoot, `2` = Reload, `3` = Defend, `4` = Wait, `Enter` = Confirm Action, `Backspace` / `C` = Cancel Selection.
- **Navigation & Audio:** `Up` / `Down` arrows navigate menu buttons, `Escape` goes back or closes confirmation modals, and `M` toggles Global Master Mute.

---

## 6. Multiplayer Instructions

1. From the **Main Menu**, tap **PLAY ONLINE**.
2. **Player 1 (Host):** Tap **CREATE ROOM**, enter an optional callsign, choose **Best of 3** or **Real Life Mode**, and tap **CREATE PRIVATE ROOM**.
3. Copy the 6-character **Room Code** using **COPY CODE** and share it with your friend.
4. **Player 2 (Guest):** Tap **JOIN ROOM**, enter the 6-character Room Code (and optional callsign), and tap **JOIN ROOM**.
5. Inside the **Waiting Lobby**, both players tap **READY UP**. Once both are ready, the Host taps **START MATCH**.
6. During the match:
   - Watch the active turn banner and **20-second timer** beside it.
   - If an opponent disconnects (closes tab or loses internet), wait through the 3-second grace countdown and tap **CLAIM VICTORY** to finalize the match.
   - To stop a friendly match peacefully, tap **END GAME** to send an **End Game Request** (expires in 30 seconds; opponent may **ACCEPT** or **DECLINE**).
   - After a match ends, both players can tap **REMATCH** to start a fresh synced match immediately, or **RETURN TO MAIN MENU**.

---

## 7. Firebase Setup Overview (Spark Free Plan)

**MAIN ASKAR ONLINE** uses a **100% zero-cost** static architecture:

- **Hosting:** GitHub Pages (deployed automatically from `main` via `.github/workflows/static.yml`).
- **Database:** Firebase Realtime Database on the **Spark (No-Cost) Plan**.
- **Authentication:** Firebase **Anonymous Authentication** (no email/password or personal data collected).
- **Security Rules:** Defined in [`database.rules.json`](./database.rules.json) and published in Firebase Console → Realtime Database → Rules.
- **Authorized Domains:** Ensure your deployed GitHub Pages hostname (e.g. `<username>.github.io`) is listed under Firebase Console → Authentication → Settings → Authorized domains.
- **Client Configuration:** Public web app configuration lives in [`js/firebase-config.js`](./js/firebase-config.js). **Never** commit service account JSON files, private keys, or admin secrets to this repository, and **never** upgrade to a paid plan unless intentionally desired.

### Running Locally
Because the project uses vanilla ES6 modules with strictly relative paths, no bundler or build step is required:

```bash
# Serve the repository root with any static HTTP server, e.g.:
npx serve .
# or Python:
python -m http.server 8080
```

---

## 8. Project Structure

```text
main-askar-online/
├── index.html                  # Single-page multi-screen shell & semantic modals
├── database.rules.json         # Restrictive Firebase Realtime Database Security Rules
├── README.md                   # Public v1.0.0 documentation
├── FINAL_TEST_REPORT.md        # Phase 12 QA, security & deployment verification report
├── .github/workflows/
│   └── static.yml              # Official GitHub Pages static deployment workflow
├── css/
│   └── style.css               # 16-bit retro Malaysian arcade & mobile-first responsive CSS
├── js/
│   ├── main.js                 # Entry point, asset preload safety net & production guards
│   ├── config.js               # Global configuration, palette & relative asset manifest
│   ├── i18n.js                 # Complete English (EN) & Bahasa Melayu (BM) dictionary
│   ├── navigation.js           # Screen routing, History API back support & keyboard nav
│   ├── ui.js                   # Menu, Lobby, Settings, Arena HUD & Confirmation Dialogs
│   ├── game.js                 # Canvas loop, visibility pause & visualViewport resize
│   ├── renderer.js             # Pixel-perfect 480×270 16:9 Canvas 2D renderer
│   ├── character.js            # Character state machine & sprite animation controller
│   ├── character-config.js     # Red Soldier (P1) & Blue Soldier (P2) animation roster
│   ├── sprite-loader.js        # Transparent PNG sprite-sheet loader & frame slicer
│   ├── animation-controller.js # Deterministic frame timing & non-looping action playback
│   ├── gesture-config.js       # Hand gesture definitions & icons
│   ├── gesture-loader.js       # Hand gesture PNG preloader
│   ├── gesture-state.js        # Local/online hand gesture preview & reveal state
│   ├── gesture-renderer.js     # Canvas hand gesture callout renderer
│   ├── gesture-ui.js           # Reusable gesture selection UI
│   ├── combat-config.js        # Best of 3 & Real Life Mode rules & balance
│   ├── combat-resolver.js      # Deterministic simultaneous-reveal combat engine
│   ├── combat-controller.js    # Local 1v1 combat state manager
│   ├── combat-ui.js            # Combat HUD, per-control touch debounce & hotkeys
│   ├── match-flow.js           # Local match intro, round transitions & result screens
│   ├── vfx.js                  # Pooled 16-bit pixel VFX, floating popups & screen shake
│   ├── audio.js                # 5-track Web Audio BGM, 15+ SFX & 4-channel volume mix
│   ├── turn-alert.js           # Bilingual EN/BM spoken turn alerts + chime fallback
│   ├── firebase-config.js      # Public Firebase Web SDK config (Spark Free Plan)
│   ├── firebase.js             # Firebase RTDB, Anonymous Auth & Presence manager
│   ├── room-manager.js         # Private Room Code lifecycle & Waiting Lobby sync
│   ├── online-match.js         # Real-time 1v1 sync, 20s timer, Claim Victory & End Request
│   └── dev-tools.js            # Local-only developer testing helper (disabled in prod)
└── assets/                     # Original pixel-art sprites, UI icons, padang BG & retro WAVs (< 1 MB total)
```

---

## 9. Credits

- **Concept, Direction & Production:** Starless Studio
- **Pixel Art & Sprites:** Original 16-bit pixel art created specifically for MAIN ASKAR ONLINE
- **Typography:** `Press Start 2P` and `VT323` (SIL Open Font License via Google Fonts, with monospace fallback)
- **Audio & Chiptune Music:** Original Web Audio API synthesized retro chiptune soundtrack and sound effects
- **Backend & Hosting:** Firebase Realtime Database (Spark Free Plan) & GitHub Pages

---

## 10. Version History

- **`v1.0.0` (Phase 12 — Public Release):** Final QA audit, 3-session multiplayer stress & live Firebase Security Rules penetration testing, concurrent join-race `ROOM_FULL` error handling, production dev-tools gating, final documentation (`README.md`, `FINAL_TEST_REPORT.md`), and live GitHub Pages deployment verification.
- **`v0.11.0` (Phase 11):** Mobile-first responsive polish (`360px`–`1280px` + landscape smartphones), safe-area insets, pixel-art confirmation dialogs, touch double-tap debounce, loading safety guards, and `visibilitychange` loop optimization.
- **`v0.10.0` (Phase 10):** 9 character animations, custom Red/Blue Soldier action sprite sheets, pooled 16-bit pixel VFX, 5 BGM themes, 15+ SFX, and 4-channel audio volume controls.
- **`v0.1.0` – `v0.9.8` (Phases 1–9.5):** Core Canvas arena, bilingual EN/BM UI, local simultaneous combat, Firebase Spark integration, private Room Codes, real-time 1v1 multiplayer, Best of 3 & Real Life Mode, 20-second turn timer, bilingual turn voice alerts, Disconnect Detection + Claim Victory, and Voluntary End Game Request.
