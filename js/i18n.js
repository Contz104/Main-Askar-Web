/**
 * MAIN ASKAR ONLINE — Bilingual Internationalization (English & Bahasa Melayu)
 * Provides real-time UI translation across all Phase 2 screens and the Phase 1 Arena HUD.
 */

export const SUPPORTED_LANGUAGES = Object.freeze(['en', 'ms']);

export const TRANSLATIONS = Object.freeze({
  en: Object.freeze({
    // Loading
    'loading.title': 'LOADING PADANG...',
    'loading.preparing': 'PREPARING ASSETS',
    'loading.ready': 'READY!',

    // Common
    'common.back': '◀ BACK',
    'common.menu': '◀ MENU',
    'common.comingSoon': 'COMING SOON',
    'common.provisional': 'PROVISIONAL RULESET',

    // Main Menu
    'menu.kicker': '★ NOSTALGIC MALAYSIAN PLAYGROUND ★',
    'menu.tagline': '16-BIT CHILDHOOD DUEL',
    'menu.playOnline': 'PLAY ONLINE',
    'menu.howToPlay': 'HOW TO PLAY',
    'menu.settings': 'SETTINGS',
    'menu.about': 'ABOUT',
    'menu.phaseBadge': 'PHASE 7 • FIREBASE FOUNDATION',
    'menu.footerNote': 'STARLESS STUDIO • v0.7.0',

    // Play Hub
    'online.title': 'PLAY',
    'online.subtitle': 'Start a complete Local 1v1 Match or preview upcoming online multiplayer modes.',
    'online.createRoom': 'CREATE ROOM',
    'online.createRoomDesc': 'Host a private 1v1 kampung match room for a friend.',
    'online.joinRoom': 'JOIN ROOM',
    'online.joinRoomDesc': 'Enter a room code to join a friend’s duel.',
    'online.quickMatch': 'QUICK MATCH',
    'online.quickMatchDesc': 'Auto-match against another player online.',
    'online.arenaTag': 'PLAYABLE NOW • LOCAL 1v1',
    'online.arenaTitle': 'LOCAL MATCH (1v1)',
    'online.arenaDesc': 'Play a complete Best-of-3 local 1v1 duel on the same device with animated fighters, hand gestures, and turn-based combat.',
    'online.openArena': 'START LOCAL MATCH',

    // Create Room Placeholder Screen
    'createRoom.title': 'CREATE ROOM',
    'createRoom.badge': 'FUTURE PHASE',
    'createRoom.heading': 'ONLINE ROOMS COMING SOON',
    'createRoom.body': 'Online rooms will be implemented in a future phase using Firebase Realtime Database on the free Spark plan.',
    'createRoom.detail': 'When enabled, you will be able to create a private room code and invite a rival to a live 1v1 duel right in your browser.',
    'createRoom.previewLabel': 'SAMPLE ROOM CODE',
    'createRoom.previewCode': '------',
    'createRoom.status': 'OFFLINE MODE • NOT CONNECTED TO FIREBASE',

    // Join Room Screen
    'joinRoom.title': 'JOIN ROOM',
    'joinRoom.badge': 'OFFLINE PREVIEW',
    'joinRoom.heading': 'ENTER ROOM CODE',
    'joinRoom.desc': 'Type a friend’s room code below. Online connection will be enabled in a future phase.',
    'joinRoom.inputLabel': 'ROOM CODE',
    'joinRoom.placeholder': 'E.G. ASKAR1',
    'joinRoom.joinBtn': 'JOIN ROOM',
    'joinRoom.errEmpty': 'Please enter a room code before joining.',
    'joinRoom.errShort': 'Room code must be at least 4 characters (letters or numbers).',
    'joinRoom.placeholderResult': 'Code "{code}" validated! Online room joining will connect in a future phase.',

    // Quick Match Screen
    'quickMatch.title': 'QUICK MATCH',
    'quickMatch.badge': 'COMING SOON',
    'quickMatch.heading': 'QUICK MATCH IS COMING SOON',
    'quickMatch.body': 'Automatic 1v1 online matchmaking is planned for a future phase once room synchronization and combat mechanics are complete.',
    'quickMatch.note': 'Zero-cost architecture: planned for Firebase Spark free tier with no paid matchmaking servers.',

    // How To Play Screen
    'howto.title': 'HOW TO PLAY',
    'howto.provisionalTitle': 'PROVISIONAL MECHANICS NOTICE',
    'howto.provisionalBody': 'The original traditional Malaysian "Main Askar" ruleset varies by school and kampung and is not yet finalized here. All gameplay rules below are clearly marked as PROVISIONAL until the authentic ruleset is confirmed.',
    'howto.introHeading': '1. GAME INTRODUCTION',
    'howto.introBody': 'MAIN ASKAR ONLINE revives the nostalgic Malaysian childhood hand-gesture duel played after school on kampung fields and corridors, reimagined as a crisp 16-bit browser arcade game.',
    'howto.conceptHeading': '2. BASIC GAMEPLAY CONCEPT (PROVISIONAL)',
    'howto.conceptBody': 'Two players stand face-to-face and choose one hand gesture simultaneously on each rhythmic beat. Winning depends on reading your rival’s rhythm, building charges safely, and striking at the right moment.',
    'howto.gesturesHeading': '3. HAND GESTURES (PROVISIONAL)',
    'howto.reloadTitle': 'RELOAD (CHARGE)',
    'howto.reloadDesc': 'Provisional: Clap or charge up to gain +1 ammo point. Leaves you open if your rival shoots!',
    'howto.shootTitle': 'SHOOT (FINGER-GUN)',
    'howto.shootDesc': 'Provisional: Spend 1 ammo point with a playful finger-gun gesture to strike an unguarded rival.',
    'howto.defendTitle': 'DEFEND (SHIELD)',
    'howto.defendDesc': 'Provisional: Cross your arms to block an incoming shot safely without spending ammo.',
    'howto.combatHeading': '4. BASIC COMBAT CONCEPT (PROVISIONAL)',
    'howto.combatRule1': 'SHOOT beats RELOAD — catching a reloading rival scores a hit.',
    'howto.combatRule2': 'DEFEND blocks SHOOT — neither player takes damage.',
    'howto.combatRule3': 'SHOOT vs SHOOT — both players hit each other and lose HP.',
    'howto.combatRule4': 'No ammo? You cannot shoot until you reload first.',
    'howto.sequenceHeading': '5. EXAMPLE MATCH SEQUENCE (PROVISIONAL)',
    'howto.turn1': 'TURN 1 — Both P1 and P2 choose RELOAD. Both now hold 1 Ammo.',
    'howto.turn2': 'TURN 2 — P1 chooses SHOOT, P2 chooses DEFEND. P2 blocks the shot! P1 is back to 0 Ammo; P2 still holds 1 Ammo.',
    'howto.turn3': 'TURN 3 — P1 chooses RELOAD to recover, while P2 chooses SHOOT. P2’s shot lands and wins the round!',

    // Settings Screen
    'settings.title': 'SETTINGS',
    'settings.bgmLabel': 'BACKGROUND MUSIC VOLUME',
    'settings.bgmDesc': 'Adjust the looping retro kampung chiptune soundtrack.',
    'settings.sfxLabel': 'SOUND EFFECTS VOLUME',
    'settings.sfxDesc': 'Adjust button click, navigation, and alert volume.',
    'settings.langLabel': 'LANGUAGE',
    'settings.langDesc': 'Switch interface language immediately.',
    'settings.fullscreenLabel': 'FULLSCREEN MODE',
    'settings.fullscreenDesc': 'Expand the game to fill your display where supported.',
    'settings.fullscreenEnter': 'ENTER FULLSCREEN',
    'settings.fullscreenExit': 'EXIT FULLSCREEN',
    'settings.fullscreenUnsupported': 'NOT SUPPORTED',
    'settings.resetBtn': 'RESET DEFAULTS',
    'settings.saved': 'SETTINGS SAVED',
    'settings.restored': 'DEFAULTS RESTORED',

    // About Screen
    'about.title': 'ABOUT',
    'about.tagline': 'Reviving nostalgic Malaysian childhood games for the modern web.',
    'about.description': 'MAIN ASKAR ONLINE celebrates the joyful afternoons Malaysian kids spent playing hand-gesture "Main Askar" on schoolyards and kampung fields — reimagined with original 16-bit pixel art so anyone can relive the rivalry for free in any browser.',
    'about.labelTitle': 'GAME TITLE',
    'about.labelDeveloper': 'DEVELOPER',
    'about.labelVersion': 'VERSION',
    'about.labelGenre': 'GENRE',
    'about.labelPlatform': 'PLATFORM',
    'about.valTitle': 'MAIN ASKAR ONLINE',
    'about.valDeveloper': 'Starless Studio',
    'about.valVersion': '0.7.0',
    'about.valGenre': 'Casual / Competitive',
    'about.valPlatform': 'Web Browser',

    // Arena (Phase 3–5)
    'arena.prototype': 'LOCAL 1v1',
    'arena.hintDefault': 'PLAY LOCAL 1v1 COMBAT BELOW • BEST OF 3',
    'arena.guidesOn': 'GUIDES: ON',
    'arena.guidesOff': 'GUIDES: OFF',
    'arena.tabCombat': 'COMBAT',
    'arena.tabGestures': 'GESTURES',
    'arena.tabAnimations': 'ANIMATIONS',
    'arena.targetBoth': 'BOTH',
    'arena.targetP1': 'P1 RED',
    'arena.targetP2': 'P2 BLUE',
    'arena.stateIdle': 'IDLE',
    'arena.stateWalk': 'WALK',
    'arena.stateReady': 'READY',
    'arena.stateVictory': 'VICTORY',
    'arena.stateDefeat': 'DEFEAT',
    'arena.facingRight': 'FACING RIGHT',
    'arena.facingLeft': 'FACING LEFT',
    'arena.state': 'STATE',

    // Hand Gesture Selector (Phase 4)
    'gesture.idlePrompt': '{side}: PICK A GESTURE (KEYS 1-4)',
    'gesture.previewStatus': '{side} PREVIEW: {gesture} — CONFIRM OR CANCEL',
    'gesture.confirmedStatus': '{side} CONFIRMED: {gesture}',
    'gesture.confirmBtn': 'CONFIRM GESTURE',
    'gesture.cancelBtn': 'CANCEL',
    'gesture.clearBtn': 'CLEAR',

    // Local 1v1 Combat Mechanics (Phase 5 — Provisional)
    'combat.p1Name': 'RED SOLDIER',
    'combat.p2Name': 'BLUE SOLDIER',
    'combat.p1TurnPill': 'P1 RED TURN',
    'combat.p2TurnPill': 'P2 BLUE TURN',
    'combat.roundOverPill': 'ROUND {round} OVER',
    'combat.matchOverPill': 'MATCH OVER',
    'combat.roundBadge': 'R{round} • BO{bo}',
    'combat.actionShoot': 'SHOOT',
    'combat.actionReload': 'RELOAD',
    'combat.actionDefend': 'DEFEND',
    'combat.actionWait': 'WAIT',
    'combat.subShoot': '-1 AMMO • 1 DMG',
    'combat.subReload': '+1 AMMO',
    'combat.subDefend': 'BLOCK SHOT',
    'combat.subWait': 'PASS TURN',
    'combat.subNoAmmo': 'NO AMMO!',
    'combat.subAmmoFull': 'AMMO FULL',
    'combat.confirmBtn': 'CONFIRM ACTION',
    'combat.restartShort': 'RESTART',
    'combat.nextRoundBtn': 'NEXT ROUND ▶',
    'combat.restartMatchBtn': 'RESTART MATCH',
    'combat.roundWinnerTitle': '{winner} WINS ROUND {round}!',
    'combat.roundDrawTitle': 'ROUND {round} DRAW! (DOUBLE KO)',
    'combat.matchWinnerTitle': '{winner} WINS THE MATCH!',
    'combat.scoreSummary': 'SCORE: P1 {p1} - {p2} P2 (BEST OF {bo})',
    'combat.msgStart': 'ROUND {round} — {player}, CHOOSE AN ACTION!',
    'combat.msgRestarted': 'MATCH RESTARTED! {player} GOES FIRST.',
    'combat.msgSelected': '{player} SELECTED {action} — CONFIRM OR CANCEL',
    'combat.msgCancelled': '{player} CANCELLED SELECTION.',
    'combat.msgActionLocked': '{actor} LOCKED IN! {next}, CHOOSE YOUR ACTION!',
    'combat.msgShotClash': 'CLASH! BOTH SHOT — SHOTS CANCELLED (0 DMG)!',
    'combat.msgDoubleHit': 'DOUBLE HIT! BOTH PLAYERS SHOT & LOST {dmg} HP!',
    'combat.msgDoubleKo': 'DOUBLE KO! BOTH SOLDIERS FELL — ROUND {round} DRAW!',
    'combat.msgShotHit': '{actor} SHOOTS! {target} TAKES {dmg} DMG!',
    'combat.msgShotHitSimultaneous': 'HIT! {actor} SHOOTS {target} ({targetAction}) FOR {dmg} DMG!',
    'combat.msgShotBlocked': 'BLOCKED! {target} DEFENDED {actor}’S SHOT (0 DMG)!',
    'combat.msgShotReduced': '{target} REDUCED {actor}’S SHOT TO {dmg} DMG!',
    'combat.msgBothReloaded': 'BOTH PLAYERS RELOADED (+1 AMMO)!',
    'combat.msgSimultaneousNoDmg': 'REVEAL: P1 {p1Action} vs P2 {p2Action} — NO DAMAGE!',
    'combat.msgReloaded': '{actor} RELOADED (+{gain} AMMO).',
    'combat.msgDefending': '{actor} RAISED DEFENCE GUARD!',
    'combat.msgWaited': '{actor} PASSED THEIR TURN.',
    'combat.msgRoundWin': '{winner} DEFEATED RIVAL & WON ROUND {round}!',
    'combat.msgMatchWin': '{winner} IS CHAMPION ({p1} - {p2})!',
    'combat.errNoAmmo': 'INVALID: NO AMMO! RELOAD FIRST.',
    'combat.errAmmoFull': 'INVALID: AMMO IS ALREADY FULL!',
    'combat.errNotTurn': 'INVALID: NOT THAT PLAYER’S TURN!',
    'combat.errRoundEnded': 'ROUND HAS ENDED — START NEXT ROUND OR RESTART.',
    'combat.errInvalid': 'INVALID ACTION.',

    // Match Flow Overlays & Result Screen (Phase 6)
    'flow.introBadge': 'LOCAL 1v1 • BEST OF 3',
    'flow.introSubtitle': 'ROUND {round} — GET READY!',
    'flow.startNowBtn': 'FIGHT! ▶',
    'flow.p1TurnBanner': '▶ P1 RED SOLDIER TURN!',
    'flow.p2TurnBanner': '▶ P2 BLUE SOLDIER TURN!',
    'flow.roundCompleteBadge': 'ROUND {round} COMPLETE',
    'result.badge': 'MATCH COMPLETE',
    'result.subtitle': 'LOCAL 1v1 CHAMPION • BEST OF {bo}',
    'result.labelWinner': 'WINNING PLAYER',
    'result.labelScore': 'FINAL SCORE',
    'result.labelDuration': 'MATCH DURATION',
    'result.labelTurns': 'TURNS PLAYED',
    'result.rematchBtn': 'REMATCH',
    'result.menuBtn': 'RETURN TO MAIN MENU',

    // Firebase Connection Status (Phase 7 — Spark Free Tier)
    'firebase.label': 'FIREBASE SPARK',
    'firebase.statusConnected': 'CONNECTED',
    'firebase.statusConnecting': 'CONNECTING...',
    'firebase.statusDisconnected': 'DISCONNECTED',
    'firebase.statusError': 'CONNECTION ERROR',
    'firebase.detailNotConfigured': 'Spark config pending — Local 1v1 works 100% offline.',
    'firebase.detailConnecting': 'Connecting to Firebase Realtime Database (Spark free tier)...',
    'firebase.detailConnected': 'Realtime Database ready • Anonymous Session: {uid}',
    'firebase.detailDisconnected': 'Offline — Local 1v1 remains playable. Tap Retry to reconnect.',
    'firebase.detailError': 'Connection failed ({code}) — Local 1v1 works offline.',
    'firebase.retryBtn': 'RETRY',
  }),

  ms: Object.freeze({
    // Loading
    'loading.title': 'MEMUATKAN PADANG...',
    'loading.preparing': 'MENYEDIAKAN ASET',
    'loading.ready': 'SEDIA!',

    // Common
    'common.back': '◀ KEMBALI',
    'common.menu': '◀ MENU',
    'common.comingSoon': 'AKAN DATANG',
    'common.provisional': 'PERATURAN SEMENTARA',

    // Main Menu
    'menu.kicker': '★ EDISI NOSTALGIA KAMPUNG ★',
    'menu.tagline': 'PERTARUNGAN 16-BIT ZAMAN KANAK-KANAK',
    'menu.playOnline': 'MAIN DALAM TALIAN',
    'menu.howToPlay': 'CARA BERMAIN',
    'menu.settings': 'TETAPAN',
    'menu.about': 'TENTANG',
    'menu.phaseBadge': 'FASA 7 • ASAS FIREBASE',
    'menu.footerNote': 'STARLESS STUDIO • v0.7.0',

    // Play Hub
    'online.title': 'MAIN',
    'online.subtitle': 'Mulakan Perlawanan Lokal 1v1 lengkap atau lihat pratonton mod dalam talian.',
    'online.createRoom': 'CIPTA BILIK',
    'online.createRoomDesc': 'Buka bilik pertarungan 1v1 peribadi untuk kawan.',
    'online.joinRoom': 'SERTAI BILIK',
    'online.joinRoomDesc': 'Masukkan kod bilik untuk menyertai perlawanan kawan.',
    'online.quickMatch': 'PERLAWANAN PANTAS',
    'online.quickMatchDesc': 'Padanan automatik dengan pemain lain secara dalam talian.',
    'online.arenaTag': 'BOLEH DIMAINKAN • LOKAL 1v1',
    'online.arenaTitle': 'PERLAWANAN LOKAL (1v1)',
    'online.arenaDesc': 'Main perlawanan Terbaik dari 3 di peranti yang sama dengan watak animasi, isyarat tangan, dan sistem giliran.',
    'online.openArena': 'MULA PERLAWANAN LOKAL',

    // Create Room Placeholder Screen
    'createRoom.title': 'CIPTA BILIK',
    'createRoom.badge': 'FASA AKAN DATANG',
    'createRoom.heading': 'BILIK DALAM TALIAN AKAN DATANG',
    'createRoom.body': 'Bilik dalam talian akan dibina pada fasa akan datang menggunakan Firebase Realtime Database (pelan Spark percuma).',
    'createRoom.detail': 'Apabila siap nanti, anda boleh mencipta kod bilik peribadi dan mengajak kawan berlawan 1v1 terus di pelayar.',
    'createRoom.previewLabel': 'CONTOH KOD BILIK',
    'createRoom.previewCode': '------',
    'createRoom.status': 'MOD LUAR TALIAN • BELUM DISAMBUNG KE FIREBASE',

    // Join Room Screen
    'joinRoom.title': 'SERTAI BILIK',
    'joinRoom.badge': 'PRATONTON LUAR TALIAN',
    'joinRoom.heading': 'MASUKKAN KOD BILIK',
    'joinRoom.desc': 'Taip kod bilik kawan di bawah. Sambungan dalam talian akan diaktifkan pada fasa akan datang.',
    'joinRoom.inputLabel': 'KOD BILIK',
    'joinRoom.placeholder': 'CTH: ASKAR1',
    'joinRoom.joinBtn': 'SERTAI BILIK',
    'joinRoom.errEmpty': 'Sila masukkan kod bilik sebelum menyertai.',
    'joinRoom.errShort': 'Kod bilik mestilah sekurang-kurangnya 4 aksara (huruf atau nombor).',
    'joinRoom.placeholderResult': 'Kod "{code}" disahkan! Fungsi sertai bilik akan disambungkan pada fasa akan datang.',

    // Quick Match Screen
    'quickMatch.title': 'PERLAWANAN PANTAS',
    'quickMatch.badge': 'AKAN DATANG',
    'quickMatch.heading': 'PERLAWANAN PANTAS AKAN DATANG',
    'quickMatch.body': 'Padanan automatik 1v1 dirancang untuk fasa akan datang selepas penyelarasan bilik dan mekanik pertarungan siap.',
    'quickMatch.note': 'Seni bina tanpa kos: dirancang untuk pelan percuma Firebase Spark tanpa pelayan berbayar.',

    // How To Play Screen
    'howto.title': 'CARA BERMAIN',
    'howto.provisionalTitle': 'NOTIS PERATURAN SEMENTARA',
    'howto.provisionalBody': 'Peraturan tradisional permainan "Main Askar" berbeza mengikut sekolah dan kampung serta belum dimuktamadkan sepenuhnya di sini. Semua mekanik di bawah dilabel sebagai SEMENTARA sehingga peraturan asal disahkan.',
    'howto.introHeading': '1. PENGENALAN PERMAINAN',
    'howto.introBody': 'MAIN ASKAR ONLINE menghidupkan kembali nostalgia permainan isyarat tangan zaman kanak-kanak Malaysia di padang sekolah dan kampung dalam gaya arked 16-bit.',
    'howto.conceptHeading': '2. KONSEP ASAS PERMAINAN (SEMENTARA)',
    'howto.conceptBody': 'Dua pemain berdepan antara satu sama lain dan memilih satu isyarat tangan serentak pada setiap rentak. Kemenangan bergantung pada bacaan gerak lawan, mengumpul caj peluru, dan menyerang pada masa tepat.',
    'howto.gesturesHeading': '3. ISYARAT TANGAN (SEMENTARA)',
    'howto.reloadTitle': 'ISI PELURU (CAJ)',
    'howto.reloadDesc': 'Sementara: Tepuk atau kumpul tenaga untuk +1 peluru. Anda terdedah jika lawan menembak!',
    'howto.shootTitle': 'TEMBAK (ISYARAT JARI)',
    'howto.shootDesc': 'Sementara: Guna 1 peluru dengan isyarat jari mainan untuk mengenakan lawan yang tidak bertahan.',
    'howto.defendTitle': 'TAMPAN (PERISAI)',
    'howto.defendDesc': 'Sementara: Silangkan tangan untuk menangkis tembakan lawan tanpa menggunakan peluru.',
    'howto.combatHeading': '4. KONSEP PERTARUNGAN ASAS (SEMENTARA)',
    'howto.combatRule1': 'TEMBAK menewaskan ISI PELURU — menembak lawan yang sedang mengisi peluru mendapat mata.',
    'howto.combatRule2': 'TAMPAN menyekat TEMBAK — tiada pemain yang cedera.',
    'howto.combatRule3': 'TEMBAK lawan TEMBAK — kedua-dua pemain saling terkena dan kurang HP.',
    'howto.combatRule4': 'Tiada peluru? Anda perlu isi peluru dahulu sebelum menembak.',
    'howto.sequenceHeading': '5. CONTOH TURUTAN PERLAWANAN (SEMENTARA)',
    'howto.turn1': 'GILIRAN 1 — P1 dan P2 memilih ISI PELURU. Kedua-duanya kini ada 1 Peluru.',
    'howto.turn2': 'GILIRAN 2 — P1 memilih TEMBAK, P2 memilih TAMPAN. P2 berjaya menyekat! P1 kembali 0 Peluru; P2 kekal 1 Peluru.',
    'howto.turn3': 'GILIRAN 3 — P1 memilih ISI PELURU, manakala P2 memilih TEMBAK. Tembakan P2 mengena dan memenangi pusingan!',

    // Settings Screen
    'settings.title': 'TETAPAN',
    'settings.bgmLabel': 'KELANTANGAN MUZIK LATAR',
    'settings.bgmDesc': 'Laras kelantangan muzik chiptune nostalgia kampung.',
    'settings.sfxLabel': 'KELANTANGAN KESAN BUNYI',
    'settings.sfxDesc': 'Laras bunyi klik butang, navigasi, dan amaran.',
    'settings.langLabel': 'BAHASA',
    'settings.langDesc': 'Tukar bahasa antara muka serta-merta.',
    'settings.fullscreenLabel': 'MOD SKRIN PENUH',
    'settings.fullscreenDesc': 'Paparkan permainan memenuhi skrin jika disokong pelayar.',
    'settings.fullscreenEnter': 'BUKA SKRIN PENUH',
    'settings.fullscreenExit': 'KELUAR SKRIN PENUH',
    'settings.fullscreenUnsupported': 'TIDAK DISOKONG',
    'settings.resetBtn': 'SET SEMULA ASAL',
    'settings.saved': 'TETAPAN DISIMPAN',
    'settings.restored': 'TETAPAN ASAL DIPULIHKAN',

    // About Screen
    'about.title': 'TENTANG',
    'about.tagline': 'Menghidupkan semula permainan nostalgia zaman kanak-kanak Malaysia di pelayar moden.',
    'about.description': 'MAIN ASKAR ONLINE meraikan kenangan manis petang zaman sekolah bermain isyarat tangan "Main Askar" bersama rakan-rakan di padang kampung — direka semula dengan seni piksel 16-bit asli secara percuma di web.',
    'about.labelTitle': 'TAJUK PERMAINAN',
    'about.labelDeveloper': 'PEMBANGUN',
    'about.labelVersion': 'VERSI',
    'about.labelGenre': 'GENRE',
    'about.labelPlatform': 'PLATFORM',
    'about.valTitle': 'MAIN ASKAR ONLINE',
    'about.valDeveloper': 'Starless Studio',
    'about.valVersion': '0.7.0',
    'about.valGenre': 'Kasual / Kompetitif',
    'about.valPlatform': 'Pelayar Web',

    // Arena (Phase 3–5)
    'arena.prototype': 'LOKAL 1v1',
    'arena.hintDefault': 'MAIN PERTARUNGAN 1v1 DI BAWAH • TERBAIK DARI 3',
    'arena.guidesOn': 'PANDUAN: HIDUP',
    'arena.guidesOff': 'PANDUAN: MATI',
    'arena.tabCombat': 'PERTARUNGAN',
    'arena.tabGestures': 'ISYARAT',
    'arena.tabAnimations': 'ANIMASI',
    'arena.targetBoth': 'KEDUA-DUA',
    'arena.targetP1': 'P1 MERAH',
    'arena.targetP2': 'P2 BIRU',
    'arena.stateIdle': 'DIAM',
    'arena.stateWalk': 'JALAN',
    'arena.stateReady': 'SEDIA',
    'arena.stateVictory': 'MENANG',
    'arena.stateDefeat': 'KALAH',
    'arena.facingRight': 'MENGHADAP KANAN',
    'arena.facingLeft': 'MENGHADAP KIRI',
    'arena.state': 'STATUS',

    // Hand Gesture Selector (Phase 4)
    'gesture.idlePrompt': '{side}: PILIH ISYARAT (KEKUNCI 1-4)',
    'gesture.previewStatus': 'PRATONTON {side}: {gesture} — SAHKAN ATAU BATAL',
    'gesture.confirmedStatus': '{side} DISAHKAN: {gesture}',
    'gesture.confirmBtn': 'SAHKAN ISYARAT',
    'gesture.cancelBtn': 'BATAL',
    'gesture.clearBtn': 'PADAM',

    // Local 1v1 Combat Mechanics (Phase 5 — Sementara)
    'combat.p1Name': 'ASKAR MERAH',
    'combat.p2Name': 'ASKAR BIRU',
    'combat.p1TurnPill': 'GILIRAN P1 MERAH',
    'combat.p2TurnPill': 'GILIRAN P2 BIRU',
    'combat.roundOverPill': 'PUSINGAN {round} TAMAT',
    'combat.matchOverPill': 'PERLAWANAN TAMAT',
    'combat.roundBadge': 'P{round} • BO{bo}',
    'combat.actionShoot': 'TEMBAK',
    'combat.actionReload': 'ISI PELURU',
    'combat.actionDefend': 'TAMPAN',
    'combat.actionWait': 'TUNGGU',
    'combat.subShoot': '-1 PELURU • 1 DMG',
    'combat.subReload': '+1 PELURU',
    'combat.subDefend': 'SEKAT TEMBAKAN',
    'combat.subWait': 'LEPAS GILIRAN',
    'combat.subNoAmmo': 'TIADA PELURU!',
    'combat.subAmmoFull': 'PELURU PENUH',
    'combat.confirmBtn': 'SAHKAN AKSI',
    'combat.restartShort': 'MULA SEMULA',
    'combat.nextRoundBtn': 'PUSINGAN SETERUSNYA ▶',
    'combat.restartMatchBtn': 'MULA SEMULA PERLAWANAN',
    'combat.roundWinnerTitle': '{winner} MENANG PUSINGAN {round}!',
    'combat.roundDrawTitle': 'PUSINGAN {round} SERI! (DOUBLE KO)',
    'combat.matchWinnerTitle': '{winner} JUARA PERLAWANAN!',
    'combat.scoreSummary': 'SKOR: P1 {p1} - {p2} P2 (TERBAIK DARI {bo})',
    'combat.msgStart': 'PUSINGAN {round} — {player}, PILIH AKSI ANDA!',
    'combat.msgRestarted': 'PERLAWANAN DIMULAKAN SEMULA! {player} MULA DAHULU.',
    'combat.msgSelected': '{player} PILIH {action} — SAHKAN ATAU BATAL',
    'combat.msgCancelled': '{player} MEMBATALKAN PILIHAN.',
    'combat.msgActionLocked': '{actor} KUNCI AKSI! {next}, PILIH AKSI ANDA!',
    'combat.msgShotClash': 'BERTEMBUNG! KEDUA-DUA MENEMBAK — TEMBAKAN TERBATAL (0 DMG)!',
    'combat.msgDoubleHit': 'SALING KENA! KEDUA-DUA MENEMBAK & KURANG {dmg} HP!',
    'combat.msgDoubleKo': 'DOUBLE KO! KEDUA-DUA TUMBANG — PUSINGAN {round} SERI!',
    'combat.msgShotHit': '{actor} MENEMBAK! {target} KENA {dmg} DMG!',
    'combat.msgShotHitSimultaneous': 'KENA! {actor} MENEMBAK {target} ({targetAction}) — {dmg} DMG!',
    'combat.msgShotBlocked': 'DISEKAT! {target} MENAMPAN TEMBAKAN {actor} (0 DMG)!',
    'combat.msgShotReduced': '{target} MENGURANGKAN TEMBAKAN {actor} KEPADA {dmg} DMG!',
    'combat.msgBothReloaded': 'KEDUA-DUA PEMAIN MENGISI PELURU (+1 PELURU)!',
    'combat.msgSimultaneousNoDmg': 'DEDAHAN: P1 {p1Action} lwn P2 {p2Action} — TIADA KECEDERAAN!',
    'combat.msgReloaded': '{actor} MENGISI PELURU (+{gain} PELURU).',
    'combat.msgDefending': '{actor} MENGANGKAT PERTAHANAN!',
    'combat.msgWaited': '{actor} MELEPASKAN GILIRAN.',
    'combat.msgRoundWin': '{winner} MENUMPASKAN LAWAN & MENANG PUSINGAN {round}!',
    'combat.msgMatchWin': '{winner} JUARA ({p1} - {p2})!',
    'combat.errNoAmmo': 'TIDAK SAH: TIADA PELURU! ISI PELURU DAHULU.',
    'combat.errAmmoFull': 'TIDAK SAH: PELURU SUDAH PENUH!',
    'combat.errNotTurn': 'TIDAK SAH: BUKAN GILIRAN PEMAIN ITU!',
    'combat.errRoundEnded': 'PUSINGAN TAMAT — TERUSKAN ATAU MULA SEMULA.',
    'combat.errInvalid': 'AKSI TIDAK SAH.',

    // Match Flow Overlays & Result Screen (Phase 6)
    'flow.introBadge': 'LOKAL 1v1 • TERBAIK DARI 3',
    'flow.introSubtitle': 'PUSINGAN {round} — BERSEDIA!',
    'flow.startNowBtn': 'MULA! ▶',
    'flow.p1TurnBanner': '▶ GILIRAN P1 ASKAR MERAH!',
    'flow.p2TurnBanner': '▶ GILIRAN P2 ASKAR BIRU!',
    'flow.roundCompleteBadge': 'PUSINGAN {round} TAMAT',
    'result.badge': 'PERLAWANAN TAMAT',
    'result.subtitle': 'JUARA LOKAL 1v1 • TERBAIK DARI {bo}',
    'result.labelWinner': 'PEMENANG',
    'result.labelScore': 'SKOR AKHIR',
    'result.labelDuration': 'TEMPOH PERLAWANAN',
    'result.labelTurns': 'JUMLAH GILIRAN',
    'result.rematchBtn': 'LAWAN SEMULA',
    'result.menuBtn': 'KEMBALI KE MENU UTAMA',

    // Status Sambungan Firebase (Fasa 7 — Pelan Spark Percuma)
    'firebase.label': 'FIREBASE SPARK',
    'firebase.statusConnected': 'DISAMBUNG',
    'firebase.statusConnecting': 'MENYAMBUNG...',
    'firebase.statusDisconnected': 'TERPUTUS',
    'firebase.statusError': 'RALAT SAMBUNGAN',
    'firebase.detailNotConfigured': 'Konfigurasi Spark belum diisi — Lokal 1v1 berfungsi 100% luar talian.',
    'firebase.detailConnecting': 'Menyambung ke Firebase Realtime Database (pelan Spark percuma)...',
    'firebase.detailConnected': 'Realtime Database sedia • Sesi Tanpa Nama: {uid}',
    'firebase.detailDisconnected': 'Luar talian — Lokal 1v1 masih boleh dimainkan. Tekan Cuba Semula.',
    'firebase.detailError': 'Sambungan gagal ({code}) — Lokal 1v1 berfungsi luar talian.',
    'firebase.retryBtn': 'CUBA SEMULA',
  }),
});

/**
 * Look up a localized string with optional `{token}` replacements.
 */
export function t(lang, key, params = null) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
  let text = dict[key] ?? TRANSLATIONS.en[key] ?? key;
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      text = text.replace(`{${k}}`, String(v));
    });
  }
  return text;
}

/**
 * Apply translations to all annotated elements in the DOM.
 */
export function applyTranslations(lang) {
  const safeLang = SUPPORTED_LANGUAGES.includes(lang) ? lang : 'en';
  document.documentElement.lang = safeLang;

  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    el.textContent = t(safeLang, key);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    el.setAttribute('placeholder', t(safeLang, key));
  });

  document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const key = el.dataset.i18nAria;
    el.setAttribute('aria-label', t(safeLang, key));
  });
}
