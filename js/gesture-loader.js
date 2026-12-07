/**
 * MAIN ASKAR ONLINE — Hand Gesture Asset Loader (Phase 4)
 * Strictly decoupled from rendering and selection UI.
 * Loads individual transparent PNG gesture icons with URL deduplication
 * and graceful fallback if any file is missing.
 */

export class GestureAssetLoader {
  constructor() {
    /** @type {Map<string, Promise<HTMLImageElement | null>>} */
    this.urlCache = new Map();
    /** @type {Map<string, HTMLImageElement>} */
    this.images = new Map();
    /** @type {string[]} */
    this.errors = [];
  }

  /**
   * Preload all configured gesture PNG assets.
   * @param {Array<{ id: string, src: string }>} gestureConfigs
   * @param {(progress: { loaded: number, total: number, percent: number }) => void} [onProgress]
   */
  async loadAll(gestureConfigs, onProgress) {
    const total = gestureConfigs.length;
    let loaded = 0;

    const report = () => {
      loaded += 1;
      const percent = total > 0 ? Math.round((loaded / total) * 100) : 100;
      if (typeof onProgress === 'function') {
        onProgress({ loaded, total, percent });
      }
    };

    await Promise.all(
      gestureConfigs.map(async (cfg) => {
        const img = await this._loadCached(cfg.src, cfg.id);
        if (img) {
          this.images.set(cfg.id, img);
        }
        report();
      })
    );

    return this.getSummary();
  }

  _loadCached(src, id) {
    if (!src) {
      this.errors.push(`Missing asset path for gesture "${id}"`);
      return Promise.resolve(null);
    }
    if (this.urlCache.has(src)) {
      return this.urlCache.get(src);
    }

    const promise = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';

      img.onload = () => resolve(img);
      img.onerror = () => {
        const msg = `Failed to load gesture asset "${id}" at ${src}`;
        this.errors.push(msg);
        console.warn(`[GestureAssetLoader] ${msg}`);
        resolve(null);
      };

      img.src = src;
    });

    this.urlCache.set(src, promise);
    return promise;
  }

  getImage(gestureId) {
    return this.images.get(gestureId) || null;
  }

  getSummary() {
    return {
      loadedGestures: this.images.size,
      totalGestures: this.urlCache.size,
      errors: [...this.errors],
    };
  }
}
