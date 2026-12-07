/**
 * MAIN ASKAR ONLINE — Audio Manager (Phase 2)
 * Controls looping original chiptune BGM and UI sound effects with independent
 * volume levels (0–100). Handles browser autoplay policies and missing files safely.
 */

export class AudioManager {
  /**
   * @param {import('./asset-loader.js').AssetLoader} assetLoader
   */
  constructor(assetLoader) {
    this.assetLoader = assetLoader;
    this.bgmVolume = 0.45;
    this.sfxVolume = 0.75;
    this.muted = false;
    this.bgmKey = 'bgmKampung';
    this.bgmAudio = null;
    this.userUnlocked = false;
    this._activeSfx = new Set();

    this._bindUnlockGesture();
  }

  _bindUnlockGesture() {
    const unlock = () => {
      if (this.userUnlocked) return;
      this.userUnlocked = true;
      this._syncBgmPlayback();
    };
    window.addEventListener('pointerdown', unlock, { once: true, passive: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  /**
   * Initialize looping BGM element once assets are preloaded.
   */
  initBgm() {
    const loaded = this.assetLoader.getAudio(this.bgmKey);
    if (!loaded) return;
    this.bgmAudio = loaded;
    this.bgmAudio.loop = true;
    this.bgmAudio.volume = this.bgmVolume;
    this._syncBgmPlayback();
  }

  /**
   * Set Background Music volume (0 to 100).
   */
  setBgmVolume(percent) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.bgmVolume = clamped / 100;
    if (this.bgmAudio) {
      this.bgmAudio.volume = this.bgmVolume;
    }
    this._syncBgmPlayback();
  }

  /**
   * Set Sound Effects volume (0 to 100).
   */
  setSfxVolume(percent) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.sfxVolume = clamped / 100;
  }

  /**
   * Master Mute / Unmute toggle (preserves configured BGM and SFX volumes).
   */
  setMuted(muted) {
    this.muted = Boolean(muted);
    if (!this.muted) {
      this.userUnlocked = true;
    }

    if (this.bgmAudio) {
      this.bgmAudio.muted = this.muted;
      this.bgmAudio.volume = this.muted ? 0 : this.bgmVolume;
      if (this.muted) {
        try {
          this.bgmAudio.pause();
        } catch {
          // Ignore pause errors
        }
      }
    }

    // Immediately silence any currently playing SFX clones when muting
    if (this.muted) {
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
    }

    this._syncBgmPlayback();
  }

  isMuted() {
    return this.muted;
  }

  _syncBgmPlayback() {
    if (!this.bgmAudio) return;
    this.bgmAudio.muted = this.muted;
    if (this.muted || this.bgmVolume <= 0) {
      this.bgmAudio.volume = 0;
      if (!this.bgmAudio.paused) {
        this.bgmAudio.pause();
      }
      return;
    }
    if (!this.userUnlocked) return;

    this.bgmAudio.volume = this.bgmVolume;
    if (this.bgmAudio.paused) {
      const p = this.bgmAudio.play();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          // Guard against race where user muted while play() promise was pending
          if (this.muted || this.bgmVolume <= 0) {
            this.bgmAudio.muted = true;
            this.bgmAudio.volume = 0;
            this.bgmAudio.pause();
          }
        }).catch(() => {
          // Safely ignore autoplay restrictions until user gesture
        });
      }
    }
  }

  /**
   * Play a short UI SFX at the configured SFX volume.
   * Silently no-ops if muted, volume is 0, or audio asset is missing.
   */
  playSfx(key) {
    if (this.muted || this.sfxVolume <= 0) return;
    const baseAudio = this.assetLoader.getAudio(key);
    if (!baseAudio) return;

    try {
      const clone = baseAudio.cloneNode();
      clone.muted = false;
      clone.volume = Math.min(1, this.sfxVolume * 0.65);
      this._activeSfx.add(clone);
      const cleanup = () => this._activeSfx.delete(clone);
      clone.addEventListener('ended', cleanup, { once: true });
      clone.addEventListener('error', cleanup, { once: true });
      const p = clone.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          cleanup();
        });
      }
    } catch {
      // Remain completely functional if audio fails
    }
  }
}
