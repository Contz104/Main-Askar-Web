/**
 * MAIN ASKAR ONLINE — Asset Loader Module
 * Preloads relative-path image and audio assets with progress tracking
 * and safe error handling for static GitHub Pages hosting.
 */

export class AssetLoader {
  constructor(manifest) {
    this.manifest = manifest;
    this.images = new Map();
    this.audio = new Map();
    this.errors = [];
  }

  /**
   * Preload all configured images and initialize audio elements.
   * @param {(progress: { loaded: number, total: number, percent: number, key: string }) => void} [onProgress]
   */
  async loadAll(onProgress) {
    const imageEntries = Object.entries(this.manifest.images || {});
    const audioEntries = Object.entries(this.manifest.audio || {});
    const total = imageEntries.length + audioEntries.length;
    let loaded = 0;

    const report = (key) => {
      loaded += 1;
      const percent = total > 0 ? Math.round((loaded / total) * 100) : 100;
      if (typeof onProgress === 'function') {
        onProgress({ loaded, total, percent, key });
      }
    };

    const imagePromises = imageEntries.map(([key, src]) =>
      this._loadImage(key, src).finally(() => report(key))
    );

    const audioPromises = audioEntries.map(([key, src]) =>
      this._loadAudio(key, src).finally(() => report(key))
    );

    await Promise.all([...imagePromises, ...audioPromises]);

    return {
      imagesLoaded: this.images.size,
      audioLoaded: this.audio.size,
      errors: [...this.errors],
    };
  }

  _loadImage(key, src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';

      img.onload = () => {
        this.images.set(key, img);
        resolve(img);
      };

      img.onerror = () => {
        const message = `Failed to load image asset "${key}" at ${src}`;
        this.errors.push(message);
        console.warn(`[AssetLoader] ${message}`);
        resolve(null);
      };

      img.src = src;
    });
  }

  _loadAudio(key, src) {
    return new Promise((resolve) => {
      try {
        const audio = new Audio();
        audio.preload = 'auto';
        audio.src = src;

        let settled = false;
        const finish = (ok) => {
          if (settled) return;
          settled = true;
          if (ok) {
            this.audio.set(key, audio);
          }
          resolve(ok ? audio : null);
        };

        audio.addEventListener('canplaythrough', () => finish(true), { once: true });
        audio.addEventListener('loadeddata', () => finish(true), { once: true });
        audio.addEventListener(
          'error',
          () => {
            const message = `Failed to load audio asset "${key}" at ${src}`;
            this.errors.push(message);
            console.warn(`[AssetLoader] ${message}`);
            finish(false);
          },
          { once: true }
        );

        // Safety timeout so mobile browsers that defer audio preload never stall startup
        setTimeout(() => finish(true), 1200);
      } catch (err) {
        this.errors.push(`Audio unavailable for "${key}": ${err.message}`);
        resolve(null);
      }
    });
  }

  getImage(key) {
    return this.images.get(key) || null;
  }

  getAudio(key) {
    return this.audio.get(key) || null;
  }

  /**
   * Play a short retro sound effect if audio is enabled and available.
   */
  playSfx(key, enabled = true) {
    if (!enabled) return;
    const baseAudio = this.audio.get(key);
    if (!baseAudio) return;

    try {
      const clone = baseAudio.cloneNode();
      clone.volume = 0.45;
      const playPromise = clone.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Ignore browser autoplay restrictions until user gesture
        });
      }
    } catch {
      // Fail gracefully on restricted environments
    }
  }
}
