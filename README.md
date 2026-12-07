# MAIN ASKAR ONLINE

A nostalgic 16-bit pixel-art browser game inspired by the classic Malaysian childhood playground game **"Main Askar"**, designed for Android, Tablet, and Desktop web browsers with a **100% zero-cost** development and hosting architecture.

---

## Project Status

- **Current Phase:** Phase 11 — UI Polish & Mobile Optimization (`v0.11.0`)
- **Developer:** Starless Studio
- **Implemented:** Complete Phases 1–10 features + **Phase 11 UI Polish & Mobile Optimization**: unified 16-bit black/gold/dark-green visual design system across every screen, mobile-first responsive layouts for small Android phones (`360×640`), standard/large phones, landscape smartphones (`844×390`), tablets (`768×1024`), and desktops (`1280×820`) with `env(safe-area-inset-*)` and `100dvh` viewport support, touch ergonomics (`touch-action: manipulation`, accidental double-tap debounce, selection prevention on gameplay controls while preserving normal scrolling/inputs), accessible pixel-art confirmation dialogs (leaving Waiting Lobby, exiting active Online Match, resetting Settings), async button busy states, bounded loading-screen safety fallback (never stuck), high-contrast `:focus-visible` outlines, and `visibilitychange` + `visualViewport` mobile performance optimizations — 100% **Firebase Spark Free Plan**.
- **Deferred to Future Phases:** Phase 12 final release QA & production launch checklist.

---

## Strict Zero-Cost Architecture

- **Frontend:** Vanilla HTML5, CSS3, ES6 JavaScript, HTML5 Canvas 2D API (zero paid libraries or build tools required).
- **Fonts:** Free SIL Open Font License pixel typography (`Press Start 2P`, `VT323`) with crisp monospace offline fallback.
- **Assets:** Original AI-generated & handcrafted pixel art + original synthesized chiptune `.wav` SFX.
- **Hosting:** GitHub Pages (100% free static hosting, strictly relative asset paths).
- **Backend Foundation:** Firebase Realtime Database + Anonymous Authentication on the **Spark (No-Cost / Free)** plan ONLY — **never** upgrade to Blaze, **never** enter payment/credit card details, **never** introduce paid APIs or paid dependencies.

---

## Folder Structure

```text
main-askar-online/
├── index.html
├── database.rules.json         # Restrictive Firebase Realtime Database Security Rules
├── css/
│   └── style.css
├── js/
│   ├── main.js                 # App entry point & bootstrap
│   ├── config.js               # Canvas settings, palette, relative asset manifest, fighter slots
│   ├── asset-loader.js         # Preloader for images & retro audio with progress reporting
│   ├── audio.js                # Phase 10 5-track BGM, 15+ SFX & 4-channel volume manager
│   ├── vfx.js                  # Phase 10 lightweight pooled 16-bit pixel VFX & micro screen shake
│   ├── turn-alert.js           # Phase 9.5 Bilingual Turn Voice Alert ("Your Turn!" / "Giliran Awak!")
│   ├── i18n.js                 # Bilingual English & Bahasa Melayu translation dictionary
│   ├── navigation.js           # Centralized screen navigation, History API back support & keyboard nav
│   ├── character-config.js     # Centralized Red & Blue Soldier roster & animation definitions
│   ├── sprite-loader.js        # Reusable transparent PNG sprite-sheet loader & frame extractor
│   ├── animation-controller.js # State machine (IDLE, WALK, READY, VICTORY, DEFEAT) & loop timing
│   ├── character.js            # Character entity combining config + AnimationController
│   ├── gesture-config.js       # Configurable provisional gesture definitions (PISTOL/FIST/OPEN_HAND/DEFEND)
│   ├── gesture-loader.js       # Reusable transparent PNG gesture loader with caching
│   ├── gesture-state.js        # Per-player preview/confirm/cancel state, validation & debounce
│   ├── gesture-renderer.js     # Pixel-perfect Canvas hand gesture callout renderer
│   ├── gesture-ui.js           # Reusable mouse/touch/keyboard gesture selection bar
│   ├── combat-config.js        # Centralized provisional combat rules & Best-of-3 balance
│   ├── combat-resolver.js      # Deterministic action validation & combat resolution engine
│   ├── combat-controller.js    # Centralized turn, player status & round/match manager
│   ├── combat-ui.js            # Local 1v1 combat dock & live health/ammo/score HUD sync
│   ├── match-flow.js           # Centralized local match lifecycle, intros, transitions & result flow
│   ├── dev-tools.js            # Hidden developer testing mode (?dev=1 or Ctrl+Shift+D)
│   ├── renderer.js             # Pixel-perfect Canvas 2D renderer (decoupled from UI)
│   ├── game.js                 # Arena lifecycle, render loop & unified mouse/touch input
│   ├── ui.js                   # Menu UI, Join Room validation, settings persistence, HUD & Firebase status sync
│   ├── firebase-config.js      # Centralized Firebase Web SDK URLs, Spark config & DB paths
│   ├── firebase.js             # Firebase Realtime Database service, Anonymous Auth & sync helpers
│   ├── room-manager.js         # Phase 8 Online Room creation, joining, lobby, ready & presence sync
│   └── online-match.js         # Phase 9 Real-time Online 1v1 Match sync, transactions & rematch
├── assets/
│   ├── characters/
│   │   ├── player1-idle.png
│   │   └── player2-idle.png
│   ├── backgrounds/
│   │   └── arena-padang.png
│   ├── icons/
│   │   ├── favicon.png
│   │   ├── icon-ammo.png
│   │   ├── icon-heart.png
│   │   └── icon-shield.png
│   ├── ui/
│   │   └── logo-emblem.png
│   └── audio/
│       ├── ui-back.wav
│       ├── ui-click.wav
│       └── ui-start.wav
└── README.md
```

---

## Running Locally

Because the project uses standard ES6 modules (`type="module"`), serve the `main-askar-online/` directory with any free local static web server (do not open `index.html` directly via `file://`).

### Option 1: Python (built-in)

```bash
cd main-askar-online
python -m http.server 8080
```

Then open `http://localhost:8080` in your browser.

### Option 2: Node.js (`npx serve`)

```bash
cd main-askar-online
npx serve . -l 8080
```

### Option 3: VS Code Live Server

Open the `main-askar-online/` folder in VS Code and click **Go Live** on `index.html`.

---

## Deploying to GitHub Pages (Free)

All assets and scripts use relative paths (`./assets/...`, `./js/...`, `./css/...`) and require zero backend servers.

1. Create a free repository on GitHub (e.g., `main-askar-online`).
2. Push the contents of the `main-askar-online/` folder to the `main` branch so `index.html` is at the repository root (or inside `/docs` if preferred):
   ```bash
   cd main-askar-online
   git init
   git add .
   git commit -m "Phase 1: Project Foundation"
   git branch -M main
   git remote add origin https://github.com/<your-username>/main-askar-online.git
   git push -u origin main
   ```
3. On GitHub, open **Settings → Pages**.
4. Under **Build and deployment → Source**, choose **Deploy from a branch**.
5. Select branch `main` and folder `/ (root)` (or `/docs` if you placed files there), then click **Save**.
6. Wait 1–2 minutes and open `https://<your-username>.github.io/main-askar-online/`.

---

## Firebase Spark Plan Setup (100% Free — No Credit Card)

> **STRICT ZERO-COST RULE:** Stay on the **Spark (No-cost)** plan at all times. Do **NOT** upgrade to Blaze, do **NOT** enable billing, and do **NOT** enter credit/debit card details. Local 1v1 gameplay works 100% offline even if you skip this setup.

### Step 1: Create a Free Firebase Project
1. Go to [Firebase Console](https://console.firebase.google.com/) and sign in with your Google account.
2. Click **Create a project** (or **Add project**) and name it (e.g., `main-askar-online`).
3. You may disable Google Analytics (optional, not required) and click **Create project**.
4. Confirm in the bottom-left sidebar that your project shows **Spark (No-cost)**. Do **not** click Upgrade.

### Step 2: Enable Anonymous Authentication
1. In the left menu under **Product categories**, click **Security → Authentication** (or type `Authentication` in **Search for products** at the top left), then click **Get started**.
2. Open the **Sign-in method** tab.
3. Click **Anonymous**, toggle **Enable** ON, and click **Save**.
4. *(For GitHub Pages)* Open **Authentication → Settings → Authorized domains**, click **Add domain**, and add `<your-username>.github.io` (keep `localhost` enabled for local testing).

### Step 3: Create the Realtime Database (Spark Plan)
1. In the left menu under **Product categories**, click **Databases & Storage → Realtime Database** (or search `Realtime Database`), then click **Create Database**.
2. Pick the closest free region (e.g., **Singapore `asia-southeast1`** for Malaysia).
3. Choose **Start in locked mode** and click **Enable**.
4. Copy the HTTPS Database URL shown at the top (e.g., `https://<project-id>-default-rtdb.asia-southeast1.firebasedatabase.app`).

### Step 4: Publish Restrictive Security Rules (`database.rules.json`)
1. Open the **Rules** tab inside **Realtime Database**.
2. Copy the entire contents of `database.rules.json` from this repository and paste it into the Rules editor.
3. Click **Publish**.
4. *(Recommended)* Open the **Rules Playground (Simulator)** in the Rules tab and verify:
   - Unauthenticated read/write on `/players/testUid` → **Denied**.
   - Authenticated (`uid: "userA"`) write to `/players/userA` with `{ displayName: "ASKAR-1", createdAt: 1700000000000, lastSeen: 1700000000000, status: "idle" }` → **Allowed**.
   - Authenticated (`uid: "userA"`) write to `/players/userB` → **Denied**.

### Step 5: Register Web App & Paste Public Config
1. In the left menu, click **Settings → General** → scroll to **Your apps** → click the **Web (`</>`)** icon.
2. Give it a nickname (e.g., `Main Askar Web`). Do **not** check Firebase Hosting (we use free GitHub Pages). Click **Register app**.
3. Copy the `firebaseConfig` fields (`apiKey`, `authDomain`, `databaseURL`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`) into `FIREBASE_WEB_CONFIG` inside `js/firebase-config.js`.
   - *Security Note:* Firebase Web App config fields are public client identifiers (not private server secrets). Security is enforced by Anonymous Auth + `database.rules.json`. **Never** place Firebase Admin SDK service-account JSON keys in frontend code.
4. Reload the game locally or push to GitHub Pages, open **Play Online**, and verify the Firebase Spark status bar changes from `DISCONNECTED` to `CONNECTED` with your Anonymous Session ID.

### Minimal Realtime Database Schema (Spark-Efficient)

```text
/
├── players/{uid}
│   ├── displayName   (string, 1–24 chars)
│   ├── createdAt     (number, immutable epoch ms)
│   ├── lastSeen      (number, epoch ms)
│   └── status        ('idle' | 'in_room' | 'in_match')
├── presence/{uid}
│   ├── online        (boolean, auto-removed via onDisconnect)
│   ├── lastChanged   (number, epoch ms)
│   └── currentRoomId (optional string, <= 12 chars)
├── rooms/{roomCode}  (Phase 8 live private 1v1 rooms — max 2 players)
│   ├── hostId        (string, immutable auth.uid)
│   ├── status        ('WAITING' | 'READY' | 'STARTING' | 'CLOSED')
│   ├── createdAt     (number, immutable epoch ms)
│   ├── updatedAt     (number, epoch ms)
│   ├── expiresAt     (number, immutable epoch ms)
│   └── players/
│       ├── player1/  { uid, displayName, role: 'host', ready, connected, joinedAt, lastSeen }
│       └── player2/  { uid, displayName, role: 'guest', ready, connected, joinedAt, lastSeen }
├── matches/{matchId} (Phase 9 real-time online 1v1 matches)
    ├── roomCode, hostId, status ('ACTIVE'|'ROUND_OVER'|'MATCH_OVER'|'ABANDONED')
    ├── roundNumber, turnNumber, actionSeq, currentTurnKey ('a0', 'a1', ...)
    ├── roundStarter, activeTurn, roundWinner, matchWinner, rematchCount
    ├── scores: { player1, player2 }
    ├── players/{player1|player2}: { uid, displayName, health, maxHealth, ammo, maxAmmo, isDefending, currentAction, connected, disconnectedAt }
    ├── stagedActions: { player1, player2 }
    ├── turnActions/{seqKey}: { seq, turnNumber, roundNumber, actor, uid, action, submittedAt } (append-only, rule-validated)
    ├── rematchRequests: { player1, player2 } (self-only booleans; both true required to reset match)
    └── lastEvent: { seq, type, outcome, p1Action, p2Action, actor, target, damageDealt, ... }
```

---

## Replacing Placeholder Assets

Every sprite, icon, and background is referenced through `GAME_CONFIG.assets` in `js/config.js`. To swap a placeholder with final artwork later, simply replace the corresponding PNG file using the same filename and transparent background dimensions:

- `assets/characters/player1-idle.png` — `96×96` PNG (transparent background, facing right)
- `assets/characters/player2-idle.png` — `96×96` PNG (transparent background, facing left)
- `assets/backgrounds/arena-padang.png` — `480×270` PNG (16:9 native pixel art)
- `assets/ui/logo-emblem.png` — `64×64` PNG (transparent background)
- `assets/icons/favicon.png` — `32×32` PNG (transparent background)
