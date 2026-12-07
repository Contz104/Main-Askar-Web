/**
 * MAIN ASKAR ONLINE — Audio Manager (Phase 10: Animation & Sound Polish)
 *
 * Zero-cost, mobile-optimized 16-bit retro audio architecture:
 * - 4 independent volume channels: Master, Music (BGM), Sound Effects (SFX), and Voice
 * - Instant Master Mute / Unmute silencing HTML5 audio, Web Audio BGM, active SFX & speech
 * - 5 original BGM tracks with smooth screen switching:
 *     'menu' (Kampung Arcade WAV / synth), 'lobby' (Tactical Waiting Pulse),
 *     'battle' (16-Bit Kampung Duel), 'victory' (Victory Fanfare), 'defeat' (Defeat Cadence)
 * - 15+ distinct original 16-bit SFX (UI, room, join, ready, disconnect, turn, countdown,
 *   shoot, reload, defend, block, damage, victory, defeat, endRequest, matchEnded)
 * - Strict browser autoplay policy compliance: audio only starts after user interaction.
 */

export const BGM_TRACKS = Object.freeze({
  MENU: 'menu',
  LOBBY: 'lobby',
  BATTLE: 'battle',
  VICTORY: 'victory',
  DEFEAT: 'defeat',
  NONE: 'none',
});

// MIDI note number to Hz helper
function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Original zero-cost 16-bit chiptune patterns (step duration in ms, melody & bass MIDI notes; 0 = rest)
const SYNTH_TRACK_PATTERNS = Object.freeze({
  [BGM_TRACKS.MENU]: Object.freeze({
    stepMs: 210,
    loop: true,
    leadWave: 'square',
    bassWave: 'triangle',
    lead: [72, 0, 76, 79, 81, 0, 79, 76, 74, 0, 77, 79, 76, 0, 72, 0],
    bass: [48, 0, 55, 0, 53, 0, 55, 0, 50, 0, 55, 0, 48, 0, 52, 0],
  }),
  [BGM_TRACKS.LOBBY]: Object.freeze({
    stepMs: 240,
    loop: true,
    leadWave: 'triangle',
    bassWave: 'sine',
    lead: [69, 0, 72, 0, 76, 0, 74, 72, 69, 0, 71, 0, 72, 0, 67, 0],
    bass: [45, 0, 45, 52, 48, 0, 48, 55, 45, 0, 45, 50, 43, 0, 47, 0],
  }),
  [BGM_TRACKS.BATTLE]: Object.freeze({
    stepMs: 145,
    loop: true,
    leadWave: 'square',
    bassWave: 'triangle',
    lead: [
      76, 76, 0, 79, 81, 0, 79, 76,
      74, 74, 0, 76, 79, 0, 76, 74,
      72, 72, 0, 76, 79, 81, 79, 76,
      74, 76, 79, 0, 76, 0, 0, 0,
    ],
    bass: [
      45, 45, 52, 45, 45, 45, 52, 45,
      43, 43, 50, 43, 43, 43, 50, 43,
      41, 41, 48, 41, 43, 43, 50, 43,
      45, 45, 52, 45, 45, 0, 48, 52,
    ],
    percussion: true,
  }),
  [BGM_TRACKS.VICTORY]: Object.freeze({
    stepMs: 155,
    loop: false,
    leadWave: 'square',
    bassWave: 'triangle',
    lead: [72, 76, 79, 84, 0, 81, 83, 84, 84, 0, 79, 84, 88, 88, 0, 0],
    bass: [48, 52, 55, 60, 0, 53, 55, 60, 60, 0, 55, 60, 64, 64, 0, 0],
  }),
  [BGM_TRACKS.DEFEAT]: Object.freeze({
    stepMs: 250,
    loop: false,
    leadWave: 'triangle',
    bassWave: 'sine',
    lead: [69, 0, 67, 0, 65, 0, 64, 62, 60, 60, 0, 0],
    bass: [45, 0, 43, 0, 41, 0, 40, 38, 36, 36, 0, 0],
  }),
});

export class AudioManager {
  /**
   * @param {import('./asset-loader.js').AssetLoader} assetLoader
   */
  constructor(assetLoader) {
    this.assetLoader = assetLoader;

    // 4 independent volume channels (0.0 to 1.0)
    this.masterVolume = 1.0;
    this.bgmVolume = 0.45;
    this.sfxVolume = 0.75;
    this.voiceVolume = 0.85;
    this.muted = false;

    this.bgmKey = 'bgmKampung';
    this.bgmAudio = null;
    this.currentTrack = BGM_TRACKS.MENU;
    this.userUnlocked = false;

    this._activeSfx = new Set();
    this._audioCtx = null;
    this._bgmMasterGain = null;
    this._sfxMasterGain = null;
    this._noiseBuffer = null;
    this._synthTimer = null;
    this._synthStep = 0;
    this._sfxPlayedLog = [];

    this._bindUnlockGesture();
  }

  _bindUnlockGesture() {
    const unlock = () => {
      if (this.userUnlocked) return;
      this.userUnlocked = true;
      this._ensureAudioContext();
      this._syncBgmPlayback();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  _ensureAudioContext() {
    if (!this.userUnlocked) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      if (!this._audioCtx) {
        this._audioCtx = new AudioCtx();
        this._bgmMasterGain = this._audioCtx.createGain();
        this._sfxMasterGain = this._audioCtx.createGain();
        this._bgmMasterGain.connect(this._audioCtx.destination);
        this._sfxMasterGain.connect(this._audioCtx.destination);
        this._syncGainNodes();
      }
      if (this._audioCtx.state === 'suspended') {
        this._audioCtx.resume().catch(() => {});
      }
      return this._audioCtx;
    } catch {
      return null;
    }
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buffer;
    return buffer;
  }

  getEffectiveBgmVolume() {
    if (this.muted) return 0;
    return Math.max(0, Math.min(1, this.masterVolume * this.bgmVolume));
  }

  getEffectiveSfxVolume() {
    if (this.muted) return 0;
    return Math.max(0, Math.min(1, this.masterVolume * this.sfxVolume));
  }

  getEffectiveVoiceVolume() {
    if (this.muted) return 0;
    return Math.max(0, Math.min(1, this.masterVolume * this.voiceVolume));
  }

  _syncGainNodes() {
    const now = this._audioCtx?.currentTime || 0;
    if (this._bgmMasterGain) {
      this._bgmMasterGain.gain.setTargetAtTime(this.getEffectiveBgmVolume() * 0.28, now, 0.03);
    }
    if (this._sfxMasterGain) {
      this._sfxMasterGain.gain.setTargetAtTime(this.getEffectiveSfxVolume() * 0.55, now, 0.015);
    }
  }

  /**
   * Initialize looping menu BGM element once assets are preloaded.
   */
  initBgm() {
    const loaded = this.assetLoader.getAudio(this.bgmKey);
    if (loaded) {
      this.bgmAudio = loaded;
      this.bgmAudio.loop = true;
      this.bgmAudio.volume = this.getEffectiveBgmVolume();
    }
    this._syncBgmPlayback();
  }

  /**
   * Switch active BGM theme cleanly across screens without interrupting gameplay.
   * @param {'menu'|'lobby'|'battle'|'victory'|'defeat'|'none'} trackName
   */
  setBgmTrack(trackName, { restart = false } = {}) {
    const valid = Object.values(BGM_TRACKS).includes(trackName) ? trackName : BGM_TRACKS.MENU;
    if (valid === this.currentTrack && !restart) {
      this._syncBgmPlayback();
      return;
    }
    this.currentTrack = valid;
    this._stopSynthBgm();
    if (this.bgmAudio && valid !== BGM_TRACKS.MENU && !this.bgmAudio.paused) {
      try {
        this.bgmAudio.pause();
      } catch {
        // Ignore
      }
    }
    this._synthStep = 0;
    this._syncBgmPlayback();
  }

  getCurrentTrack() {
    return this.currentTrack;
  }

  getAudioStateSnapshot() {
    return {
      masterVolume: Math.round(this.masterVolume * 100),
      bgmVolume: Math.round(this.bgmVolume * 100),
      sfxVolume: Math.round(this.sfxVolume * 100),
      voiceVolume: Math.round(this.voiceVolume * 100),
      muted: this.muted,
      currentTrack: this.currentTrack,
      userUnlocked: this.userUnlocked,
      recentSfx: this._sfxPlayedLog.slice(-12),
    };
  }

  // -------------------------------------------------------------------------
  // 4 Independent Volume Controls & Global Mute
  // -------------------------------------------------------------------------

  setMasterVolume(percent) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.masterVolume = clamped / 100;
    this._syncGainNodes();
    this._syncBgmPlayback();
  }

  setBgmVolume(percent) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.bgmVolume = clamped / 100;
    this._syncGainNodes();
    this._syncBgmPlayback();
  }

  setSfxVolume(percent) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.sfxVolume = clamped / 100;
    this._syncGainNodes();
  }

  setVoiceVolume(percent) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.voiceVolume = clamped / 100;
  }

  setMuted(muted, { fromUser = false } = {}) {
    this.muted = Boolean(muted);
    if (!this.muted && fromUser) {
      this.userUnlocked = true;
      this._ensureAudioContext();
    }

    if (this.bgmAudio) {
      this.bgmAudio.muted = this.muted;
      this.bgmAudio.volume = this.getEffectiveBgmVolume();
      if (this.muted) {
        try {
          this.bgmAudio.pause();
        } catch {
          // Ignore
        }
      }
    }

    if (this.muted) {
      this._stopSynthBgm();
      for (const sfx of Array.from(this._activeSfx)) {
        try {
          sfx.muted = true;
          sfx.volume = 0;
          sfx.pause();
        } catch {
          // Ignore
        }
      }
      this._activeSfx.clear();
      try {
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // Ignore
      }
    }

    this._syncGainNodes();
    this._syncBgmPlayback();
  }

  isMuted() {
    return this.muted;
  }

  // -------------------------------------------------------------------------
  // BGM Playback (WAV for Main Menu + Lightweight Web Audio Chiptune for Other Screens)
  // -------------------------------------------------------------------------

  _stopSynthBgm() {
    if (this._synthTimer) {
      clearInterval(this._synthTimer);
      this._synthTimer = null;
    }
  }

  _startSynthBgm(trackName) {
    const pattern = SYNTH_TRACK_PATTERNS[trackName];
    if (!pattern) return;
    const ctx = this._ensureAudioContext();
    if (!ctx || !this._bgmMasterGain) return;

    if (this._synthTimer) return;

    const playStep = () => {
      if (this.muted || this.getEffectiveBgmVolume() <= 0 || this.currentTrack !== trackName) {
        this._stopSynthBgm();
        return;
      }
      const stepIdx = this._synthStep;
      const len = pattern.lead.length;
      if (!pattern.loop && stepIdx >= len) {
        this._stopSynthBgm();
        return;
      }

      const idx = stepIdx % len;
      const now = ctx.currentTime;
      const dur = (pattern.stepMs / 1000) * 0.85;

      const leadMidi = pattern.lead[idx];
      if (leadMidi > 0) {
        this._scheduleTone(ctx, this._bgmMasterGain, {
          freq: midiToHz(leadMidi),
          type: pattern.leadWave,
          start: now,
          duration: dur,
          gain: 0.34,
        });
      }

      const bassMidi = pattern.bass[idx];
      if (bassMidi > 0) {
        this._scheduleTone(ctx, this._bgmMasterGain, {
          freq: midiToHz(bassMidi),
          type: pattern.bassWave,
          start: now,
          duration: dur * 1.05,
          gain: 0.42,
        });
      }

      if (pattern.percussion && idx % 2 === 1) {
        this._scheduleNoise(ctx, this._bgmMasterGain, {
          start: now,
          duration: 0.045,
          gain: idx % 4 === 3 ? 0.22 : 0.09,
          highpass: idx % 4 === 3 ? 1400 : 4800,
        });
      }

      this._synthStep += 1;
    };

    playStep();
    this._synthTimer = setInterval(playStep, pattern.stepMs);
  }

  _syncBgmPlayback() {
    const effVol = this.getEffectiveBgmVolume();
    this._syncGainNodes();

    if (this.muted || effVol <= 0 || this.currentTrack === BGM_TRACKS.NONE) {
      this._stopSynthBgm();
      if (this.bgmAudio) {
        this.bgmAudio.muted = true;
        this.bgmAudio.volume = 0;
        if (!this.bgmAudio.paused) {
          try {
            this.bgmAudio.pause();
          } catch {
            // Ignore
          }
        }
      }
      return;
    }

    if (!this.userUnlocked) return;

    // Main Menu uses the original looping kampung WAV when loaded; falls back to synth seamlessly
    if (this.currentTrack === BGM_TRACKS.MENU && this.bgmAudio) {
      this._stopSynthBgm();
      this.bgmAudio.muted = false;
      this.bgmAudio.volume = effVol;
      if (this.bgmAudio.paused) {
        const p = this.bgmAudio.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (this.muted || this.getEffectiveBgmVolume() <= 0 || this.currentTrack !== BGM_TRACKS.MENU) {
              this.bgmAudio.muted = true;
              this.bgmAudio.volume = 0;
              this.bgmAudio.pause();
            }
          }).catch(() => {});
        }
      }
      return;
    }

    // Lobby, Battle, Victory, Defeat (and Menu fallback) use crisp 16-bit Web Audio chiptune
    if (this.bgmAudio && !this.bgmAudio.paused) {
      try {
        this.bgmAudio.pause();
      } catch {
        // Ignore
      }
    }
    this._startSynthBgm(this.currentTrack);
  }

  // -------------------------------------------------------------------------
  // Low-Level Web Audio Primitives (Zero Memory Leak, Auto-Disconnected)
  // -------------------------------------------------------------------------

  _scheduleTone(ctx, dest, { freq, endFreq = null, type = 'square', start, duration, gain = 0.4 }) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, freq), start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
    }

    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(gain, start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + duration + 0.015);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  _scheduleNoise(ctx, dest, { start, duration = 0.1, gain = 0.35, highpass = 800 }) {
    const src = ctx.createBufferSource();
    src.buffer = this._getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(highpass, start);

    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(start);
    src.stop(start + duration + 0.015);
    src.onended = () => {
      try {
        src.disconnect();
        filter.disconnect();
        g.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  // -------------------------------------------------------------------------
  // 15+ Distinct Original Retro Sound Effects
  // -------------------------------------------------------------------------

  /**
   * Play a named sound effect respecting Master Volume, SFX Volume, and Mute state.
   */
  playSfx(key) {
    if (!key) return;
    const effVol = this.getEffectiveSfxVolume();
    if (this.muted || effVol <= 0) return;

    this._sfxPlayedLog.push({ key, at: Date.now() });
    if (this._sfxPlayedLog.length > 40) {
      this._sfxPlayedLog.shift();
    }

    // Play preloaded WAV for classic UI sounds when available
    const baseAudio = this.assetLoader?.getAudio?.(key);
    if (baseAudio) {
      try {
        // Cap simultaneous HTML5 SFX clones for mobile memory safety
        if (this._activeSfx.size >= 8) {
          const oldest = this._activeSfx.values().next().value;
          if (oldest) {
            try {
              oldest.pause();
            } catch {
              // Ignore
            }
            this._activeSfx.delete(oldest);
          }
        }
        const clone = baseAudio.cloneNode();
        clone.muted = false;
        clone.volume = Math.min(1, effVol * 0.7);
        this._activeSfx.add(clone);
        const cleanup = () => this._activeSfx.delete(clone);
        clone.addEventListener('ended', cleanup, { once: true });
        clone.addEventListener('error', cleanup, { once: true });
        const p = clone.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => cleanup());
        }
        return;
      } catch {
        // Fall through to Web Audio synth
      }
    }

    // Play crisp procedural 16-bit Web Audio SFX
    const ctx = this._ensureAudioContext();
    if (!ctx || !this._sfxMasterGain) return;
    const dest = this._sfxMasterGain;
    const now = ctx.currentTime;

    switch (key) {
      case 'roomCreate':
        this._scheduleTone(ctx, dest, { freq: 523, type: 'square', start: now, duration: 0.08, gain: 0.35 });
        this._scheduleTone(ctx, dest, { freq: 659, type: 'square', start: now + 0.07, duration: 0.08, gain: 0.35 });
        this._scheduleTone(ctx, dest, { freq: 784, type: 'square', start: now + 0.14, duration: 0.14, gain: 0.4 });
        break;

      case 'playerJoin':
        this._scheduleTone(ctx, dest, { freq: 587, type: 'triangle', start: now, duration: 0.09, gain: 0.5 });
        this._scheduleTone(ctx, dest, { freq: 880, type: 'square', start: now + 0.08, duration: 0.14, gain: 0.38 });
        break;

      case 'playerReady':
        this._scheduleTone(ctx, dest, { freq: 740, type: 'square', start: now, duration: 0.055, gain: 0.35 });
        this._scheduleTone(ctx, dest, { freq: 988, type: 'square', start: now + 0.055, duration: 0.1, gain: 0.42 });
        break;

      case 'playerDisconnect':
        this._scheduleTone(ctx, dest, { freq: 440, endFreq: 260, type: 'sawtooth', start: now, duration: 0.18, gain: 0.38 });
        this._scheduleTone(ctx, dest, { freq: 240, endFreq: 165, type: 'sawtooth', start: now + 0.18, duration: 0.22, gain: 0.38 });
        break;

      case 'turnNotify':
        this._scheduleTone(ctx, dest, { freq: 659, type: 'square', start: now, duration: 0.07, gain: 0.32 });
        this._scheduleTone(ctx, dest, { freq: 988, type: 'triangle', start: now + 0.07, duration: 0.12, gain: 0.45 });
        break;

      case 'countdownWarn':
        this._scheduleTone(ctx, dest, { freq: 880, endFreq: 760, type: 'square', start: now, duration: 0.075, gain: 0.36 });
        break;

      case 'shoot':
        // Punchy 16-bit cap-gun crack + rapid downward laser punch
        this._scheduleNoise(ctx, dest, { start: now, duration: 0.11, gain: 0.52, highpass: 950 });
        this._scheduleTone(ctx, dest, { freq: 920, endFreq: 170, type: 'square', start: now, duration: 0.13, gain: 0.46 });
        break;

      case 'reload':
        // Mechanical chamber click + upward energy charge
        this._scheduleNoise(ctx, dest, { start: now, duration: 0.04, gain: 0.3, highpass: 2400 });
        this._scheduleTone(ctx, dest, { freq: 392, type: 'square', start: now + 0.03, duration: 0.07, gain: 0.35 });
        this._scheduleTone(ctx, dest, { freq: 523, endFreq: 784, type: 'triangle', start: now + 0.1, duration: 0.13, gain: 0.45 });
        break;

      case 'defend':
        // Resonant defensive barrier chime
        this._scheduleTone(ctx, dest, { freq: 440, endFreq: 660, type: 'triangle', start: now, duration: 0.16, gain: 0.48 });
        this._scheduleTone(ctx, dest, { freq: 880, type: 'sine', start: now + 0.04, duration: 0.16, gain: 0.32 });
        break;

      case 'block':
        // Metallic shield deflection clang
        this._scheduleTone(ctx, dest, { freq: 1180, endFreq: 620, type: 'square', start: now, duration: 0.12, gain: 0.42 });
        this._scheduleTone(ctx, dest, { freq: 1560, endFreq: 980, type: 'triangle', start: now + 0.02, duration: 0.14, gain: 0.4 });
        break;

      case 'damage':
        // Retro crunch impact + low thud
        this._scheduleNoise(ctx, dest, { start: now, duration: 0.14, gain: 0.55, highpass: 400 });
        this._scheduleTone(ctx, dest, { freq: 240, endFreq: 75, type: 'sawtooth', start: now, duration: 0.18, gain: 0.55 });
        break;

      case 'victory':
        this._scheduleTone(ctx, dest, { freq: 523, type: 'square', start: now, duration: 0.09, gain: 0.38 });
        this._scheduleTone(ctx, dest, { freq: 659, type: 'square', start: now + 0.09, duration: 0.09, gain: 0.38 });
        this._scheduleTone(ctx, dest, { freq: 784, type: 'square', start: now + 0.18, duration: 0.09, gain: 0.4 });
        this._scheduleTone(ctx, dest, { freq: 1046, type: 'square', start: now + 0.27, duration: 0.28, gain: 0.46 });
        break;

      case 'defeat':
        this._scheduleTone(ctx, dest, { freq: 392, type: 'triangle', start: now, duration: 0.16, gain: 0.48 });
        this._scheduleTone(ctx, dest, { freq: 349, type: 'triangle', start: now + 0.16, duration: 0.16, gain: 0.46 });
        this._scheduleTone(ctx, dest, { freq: 311, type: 'triangle', start: now + 0.32, duration: 0.18, gain: 0.44 });
        this._scheduleTone(ctx, dest, { freq: 261, endFreq: 220, type: 'sawtooth', start: now + 0.5, duration: 0.3, gain: 0.35 });
        break;

      case 'endRequest':
        this._scheduleTone(ctx, dest, { freq: 659, type: 'triangle', start: now, duration: 0.09, gain: 0.45 });
        this._scheduleTone(ctx, dest, { freq: 523, type: 'triangle', start: now + 0.1, duration: 0.09, gain: 0.45 });
        this._scheduleTone(ctx, dest, { freq: 659, type: 'square', start: now + 0.2, duration: 0.12, gain: 0.34 });
        break;

      case 'matchEnded':
        this._scheduleTone(ctx, dest, { freq: 523, type: 'triangle', start: now, duration: 0.16, gain: 0.44 });
        this._scheduleTone(ctx, dest, { freq: 659, type: 'triangle', start: now, duration: 0.16, gain: 0.34 });
        this._scheduleTone(ctx, dest, { freq: 392, type: 'triangle', start: now + 0.18, duration: 0.24, gain: 0.44 });
        break;

      default:
        this._scheduleTone(ctx, dest, { freq: 640, type: 'square', start: now, duration: 0.055, gain: 0.32 });
        break;
    }
  }
}
