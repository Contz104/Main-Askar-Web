/**
 * MAIN ASKAR ONLINE — Reusable Character Sprite Loader (Phase 3)
 * Strictly decoupled from Canvas rendering logic.
 * Loads individual transparent PNG sprite sheets, caches by URL to prevent duplication,
 * extracts frame source rectangles, and degrades gracefully if any sheet is missing.
 */

export class CharacterSpriteLoader {
  constructor() {
    /** @type {Map<string, Promise<HTMLImageElement | null>>} */
    this.urlPromiseCache = new Map();
    /** @type {Map<string, Map<string, { image: HTMLImageElement | null, frames: Array<{sx:number, sy:number, sw:number, sh:number}>, loaded: boolean }>>} */
    this.characterSheets = new Map();
    /** @type {string[]} */
    this.errors = [];
  }

  /**
   * Load all animation sprite sheets for an array of character configurations.
   * @param {Array<object>} characterConfigs
   * @param {(progress: { loaded: number, total: number, percent: number }) => void} [onProgress]
   */
  async loadAllCharacters(characterConfigs, onProgress) {
    const tasks = [];
    for (const config of characterConfigs) {
      for (const [state, anim] of Object.entries(config.animations || {})) {
        tasks.push({ config, state, anim });
      }
    }

    const total = tasks.length;
    let loaded = 0;

    const report = () => {
      loaded += 1;
      const percent = total > 0 ? Math.round((loaded / total) * 100) : 100;
      if (typeof onProgress === 'function') {
        onProgress({ loaded, total, percent });
      }
    };

    await Promise.all(
      tasks.map(async ({ config, state, anim }) => {
        await this._loadStateSheet(config, state, anim);
        report();
      })
    );

    return this.getLoadSummary();
  }

  async _loadStateSheet(config, state, anim) {
    if (!this.characterSheets.has(config.id)) {
      this.characterSheets.set(config.id, new Map());
    }

    const image = await this._loadImageCached(anim.src, `${config.id}:${state}`);
    const frames = this._extractFrames(config, anim, image);

    this.characterSheets.get(config.id).set(state, {
      image,
      frames,
      loaded: Boolean(image && image.naturalWidth > 0),
    });
  }

  _loadImageCached(src, label) {
    if (!src) {
      this.errors.push(`Missing sprite sheet path for ${label}`);
      return Promise.resolve(null);
    }
    if (this.urlPromiseCache.has(src)) {
      return this.urlPromiseCache.get(src);
    }

    const promise = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';

      img.onload = () => resolve(img);
      img.onerror = () => {
        const msg = `Failed to load sprite sheet "${label}" at ${src}`;
        this.errors.push(msg);
        console.warn(`[CharacterSpriteLoader] ${msg}`);
        resolve(null);
      };

      img.src = src;
    });

    this.urlPromiseCache.set(src, promise);
    return promise;
  }

  /**
   * Extract frame bounding rectangles from a sprite sheet based on configured frame size
   * and frame order (supports both single-row strips and multi-row sheets).
   */
  _extractFrames(config, anim, image) {
    const fw = config.frameWidth || 96;
    const fh = config.frameHeight || 96;
    const sheetW = image?.naturalWidth || anim.sheetWidth || fw * anim.frameCount;
    const cols = Math.max(1, Math.floor(sheetW / fw));
    const order =
      Array.isArray(anim.frameOrder) && anim.frameOrder.length > 0
        ? anim.frameOrder
        : Array.from({ length: anim.frameCount }, (_, i) => i);

    return order.map((cellIndex) => {
      const col = cellIndex % cols;
      const row = Math.floor(cellIndex / cols);
      return {
        sx: col * fw,
        sy: row * fh,
        sw: fw,
        sh: fh,
      };
    });
  }

  /**
   * Retrieve the exact image & source rectangle for rendering a given character animation frame.
   * Returns null gracefully if the sprite sheet failed to load.
   */
  getFrameDrawData(characterId, state, frameIndex = 0) {
    const charMap = this.characterSheets.get(characterId);
    if (!charMap) return null;

    const entry = charMap.get(state) || charMap.get('IDLE');
    if (!entry || !entry.loaded || !entry.image || entry.frames.length === 0) {
      return null;
    }

    const safeIndex = Math.max(0, Math.min(entry.frames.length - 1, frameIndex));
    const rect = entry.frames[safeIndex];
    return {
      image: entry.image,
      sx: rect.sx,
      sy: rect.sy,
      sw: rect.sw,
      sh: rect.sh,
    };
  }

  isStateLoaded(characterId, state) {
    return Boolean(this.characterSheets.get(characterId)?.get(state)?.loaded);
  }

  getLoadSummary() {
    let loadedSheets = 0;
    let totalSheets = 0;
    for (const charMap of this.characterSheets.values()) {
      for (const entry of charMap.values()) {
        totalSheets += 1;
        if (entry.loaded) loadedSheets += 1;
      }
    }
    return {
      loadedSheets,
      totalSheets,
      errors: [...this.errors],
    };
  }
}
