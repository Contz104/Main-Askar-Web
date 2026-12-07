/**
 * MAIN ASKAR ONLINE — Pixel-Perfect Canvas Rendering System (Phase 3)
 * Strictly decoupled from sprite loading and DOM UI logic.
 * Renders the 480x270 16:9 arena background and animated Red/Blue Soldier sprite frames
 * with image smoothing disabled and graceful missing-sprite fallback.
 */

import { GAME_CONFIG } from './config.js';
import { GestureRenderer } from './gesture-renderer.js';

export class Renderer {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {import('./asset-loader.js').AssetLoader} assetLoader
   * @param {import('./sprite-loader.js').CharacterSpriteLoader} spriteLoader
   * @param {import('./gesture-loader.js').GestureAssetLoader} [gestureLoader]
   */
  constructor(canvas, assetLoader, spriteLoader, gestureLoader = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.assetLoader = assetLoader;
    this.spriteLoader = spriteLoader;
    this.gestureRenderer = gestureLoader ? new GestureRenderer(gestureLoader) : null;

    this.logicalWidth = GAME_CONFIG.canvas.logicalWidth;
    this.logicalHeight = GAME_CONFIG.canvas.logicalHeight;
    this.showGuides = false;

    this.initCanvas();
  }

  initCanvas() {
    this.canvas.width = this.logicalWidth;
    this.canvas.height = this.logicalHeight;
    this.disableSmoothing();
  }

  disableSmoothing() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    if ('mozImageSmoothingEnabled' in ctx) ctx.mozImageSmoothingEnabled = false;
    if ('webkitImageSmoothingEnabled' in ctx) ctx.webkitImageSmoothingEnabled = false;
    if ('msImageSmoothingEnabled' in ctx) ctx.msImageSmoothingEnabled = false;
  }

  resize() {
    if (
      this.canvas.width !== this.logicalWidth ||
      this.canvas.height !== this.logicalHeight
    ) {
      this.canvas.width = this.logicalWidth;
      this.canvas.height = this.logicalHeight;
    }
    this.disableSmoothing();
  }

  setShowGuides(enabled) {
    this.showGuides = Boolean(enabled);
  }

  clientToLogical(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return { x: -1, y: -1 };
    }
    const scaleX = this.logicalWidth / rect.width;
    const scaleY = this.logicalHeight / rect.height;
    return {
      x: Math.floor((clientX - rect.left) * scaleX),
      y: Math.floor((clientY - rect.top) * scaleY),
    };
  }

  /**
   * Render one complete frame of the arena scene with animated characters.
   * @param {{ characters: import('./character.js').Character[], selectedId: string|null, hoveredId: string|null }} sceneState
   */
  render(sceneState) {
    const ctx = this.ctx;
    this.disableSmoothing();

    // 1. Retro Padang Kampung Background
    this._drawBackground(ctx);

    // 2. Optional Arena Alignment Guides
    if (this.showGuides) {
      this._drawArenaGuides(ctx, sceneState.characters);
    }

    // 3. Animated Characters Layer
    for (const character of sceneState.characters) {
      const isSelected = sceneState.selectedId === character.id;
      const isHovered = sceneState.hoveredId === character.id;
      const isActiveTurn = sceneState.activeTurnId === character.id;
      this._drawCharacter(ctx, character, { isSelected, isHovered, isActiveTurn });
    }

    // 4. Hand Gesture Callout Layer (Phase 4 — P1 left facing right, P2 right facing left)
    if (this.gestureRenderer && sceneState.gestures) {
      this.gestureRenderer.render(ctx, sceneState.gestures, sceneState.elapsedMs || 0);
    }

    // 5. Pixel Frame Corner Brackets
    this._drawStageAccents(ctx);
  }

  _drawBackground(ctx) {
    const bgImg = this.assetLoader.getImage('arenaBg');
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, this.logicalWidth, this.logicalHeight);
      return;
    }

    // Safe fallback backdrop if image is unavailable
    ctx.fillStyle = GAME_CONFIG.palette.deepGreen;
    ctx.fillRect(0, 0, this.logicalWidth, this.logicalHeight);
    ctx.fillStyle = GAME_CONFIG.palette.forestGreen;
    ctx.fillRect(0, 175, this.logicalWidth, 95);
    ctx.fillStyle = GAME_CONFIG.palette.arcadeGold;
    ctx.fillRect(20, 232, this.logicalWidth - 40, 2);
  }

  _drawCharacter(ctx, character, { isSelected, isHovered, isActiveTurn = false }) {
    const bounds = character.getBounds();
    const anim = character.getAnimationSnapshot();

    // Ground shadow anchored under feet
    ctx.save();
    ctx.fillStyle = 'rgba(10, 16, 11, 0.45)';
    const shadowW = 54;
    const shadowH = 10;
    const shadowX = Math.round(character.x - shadowW / 2);
    const shadowY = Math.round(character.y - 6);
    ctx.fillRect(shadowX + 4, shadowY, shadowW - 8, shadowH);
    ctx.fillRect(shadowX, shadowY + 2, shadowW, shadowH - 4);

    // Selection / Hover highlight ring
    if (isSelected || isHovered) {
      ctx.strokeStyle = isSelected
        ? GAME_CONFIG.palette.brightGold
        : 'rgba(242, 193, 78, 0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(shadowX - 4, shadowY - 2, shadowW + 8, shadowH + 4);
    }
    ctx.restore();

    // Fetch current animation frame from decoupled CharacterSpriteLoader
    const frameData = this.spriteLoader?.getFrameDrawData(
      character.characterId,
      anim.state,
      anim.frameIndex
    );

    if (frameData) {
      ctx.drawImage(
        frameData.image,
        frameData.sx,
        frameData.sy,
        frameData.sw,
        frameData.sh,
        bounds.left,
        bounds.top,
        bounds.width,
        bounds.height
      );
    } else {
      // Graceful distinct fallback silhouette if a sprite sheet is missing
      ctx.fillStyle = character.accentColor;
      ctx.fillRect(bounds.left + 24, bounds.top + 14, bounds.width - 48, bounds.height - 18);
      ctx.strokeStyle = GAME_CONFIG.palette.arcadeGold;
      ctx.lineWidth = 2;
      ctx.strokeRect(bounds.left + 24, bounds.top + 14, bounds.width - 48, bounds.height - 18);
    }

    // Crisp pixel pointer triangle above selected or active-turn fighter
    if (isSelected || isActiveTurn) {
      const cx = Math.round(character.x);
      const topY = bounds.top - 8;
      ctx.fillStyle = GAME_CONFIG.palette.bgBlack;
      ctx.fillRect(cx - 6, topY - 2, 12, 4);
      ctx.fillRect(cx - 4, topY + 2, 8, 3);
      ctx.fillRect(cx - 2, topY + 5, 4, 2);

      ctx.fillStyle = isSelected
        ? GAME_CONFIG.palette.brightGold
        : character.accentColor;
      ctx.fillRect(cx - 4, topY - 1, 8, 2);
      ctx.fillRect(cx - 2, topY + 1, 4, 2);
      ctx.fillRect(cx - 1, topY + 3, 2, 2);
    }

    // Compact ground slot tag (P1 / P2)
    this._drawSlotTag(ctx, character, isSelected);
  }

  _drawSlotTag(ctx, character, isSelected) {
    const label = character.id === 'player1' ? 'P1' : 'P2';
    const tagW = 26;
    const tagH = 12;
    const tx = Math.round(character.x - tagW / 2);
    const ty = Math.round(character.y + 8);

    ctx.fillStyle = GAME_CONFIG.palette.bgBlack;
    ctx.fillRect(tx - 1, ty - 1, tagW + 2, tagH + 2);

    ctx.fillStyle = isSelected ? GAME_CONFIG.palette.arcadeGold : character.accentColor;
    ctx.fillRect(tx, ty, tagW, tagH);

    ctx.fillStyle = isSelected ? GAME_CONFIG.palette.bgBlack : '#ffffff';
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, Math.round(character.x), ty + 6);
  }

  _drawArenaGuides(ctx, characters) {
    ctx.save();
    ctx.strokeStyle = 'rgba(242, 193, 78, 0.55)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(this.logicalWidth / 2, 0);
    ctx.lineTo(this.logicalWidth / 2, this.logicalHeight);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(75, 196, 116, 0.75)';
    ctx.beginPath();
    ctx.moveTo(0, GAME_CONFIG.arena.groundY);
    ctx.lineTo(this.logicalWidth, GAME_CONFIG.arena.groundY);
    ctx.stroke();

    ctx.setLineDash([]);
    for (const c of characters) {
      const b = c.getBounds();
      ctx.strokeStyle = c.accentColor;
      ctx.strokeRect(b.left + 0.5, b.top + 0.5, b.width - 1, b.height - 1);

      ctx.fillStyle = GAME_CONFIG.palette.brightGold;
      ctx.fillRect(Math.round(c.x) - 2, Math.round(c.y) - 2, 4, 4);
    }
    ctx.restore();
  }

  _drawStageAccents(ctx) {
    const w = this.logicalWidth;
    const h = this.logicalHeight;
    const len = 10;
    ctx.fillStyle = 'rgba(242, 193, 78, 0.55)';

    ctx.fillRect(6, 6, len, 2);
    ctx.fillRect(6, 6, 2, len);
    ctx.fillRect(w - 6 - len, 6, len, 2);
    ctx.fillRect(w - 8, 6, 2, len);
    ctx.fillRect(6, h - 8, len, 2);
    ctx.fillRect(6, h - 6 - len, 2, len);
    ctx.fillRect(w - 6 - len, h - 8, len, 2);
    ctx.fillRect(w - 8, h - 6 - len, 2, len);
  }
}
