/**
 * MAIN ASKAR ONLINE — Pixel-Perfect Canvas Rendering System (Phase 3)
 * Strictly decoupled from sprite loading and DOM UI logic.
 * Renders the 480x270 16:9 arena background and animated Red/Blue Soldier sprite frames
 * with image smoothing disabled and graceful missing-sprite fallback.
 */

import { GAME_CONFIG } from './config.js?v=0.10.0';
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

    const shake = sceneState.vfx?.getShakeOffset?.() || { x: 0, y: 0 };
    ctx.save();
    if (shake.x !== 0 || shake.y !== 0) {
      ctx.translate(shake.x, shake.y);
    }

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
      this._drawCharacter(ctx, character, {
        isSelected,
        isHovered,
        isActiveTurn,
        elapsedMs: sceneState.elapsedMs || 0,
      });
    }

    // 4. Hand Gesture Callout Layer (Phase 4 — P1 left facing right, P2 right facing left)
    if (this.gestureRenderer && sceneState.gestures) {
      this.gestureRenderer.render(ctx, sceneState.gestures, sceneState.elapsedMs || 0);
    }

    // 5. Phase 10 Pixel VFX Particles, Impact Popups & Countdown Warning Pulse
    if (sceneState.vfx) {
      sceneState.vfx.render(ctx, this.logicalWidth, this.logicalHeight, sceneState.elapsedMs || 0);
    }

    // 6. Pixel Frame Corner Brackets
    this._drawStageAccents(ctx);
    ctx.restore();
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

  _drawCharacter(ctx, character, { isSelected, isHovered, isActiveTurn = false, elapsedMs = 0 }) {
    const bounds = character.getBounds();
    const anim = character.getAnimationSnapshot();

    // Ground shadow + animated active-turn beacon ring anchored under feet
    ctx.save();
    ctx.fillStyle = 'rgba(10, 16, 11, 0.45)';
    const shadowW = 54;
    const shadowH = 10;
    const shadowX = Math.round(character.x - shadowW / 2);
    const shadowY = Math.round(character.y - 6);
    ctx.fillRect(shadowX + 4, shadowY, shadowW - 8, shadowH);
    ctx.fillRect(shadowX, shadowY + 2, shadowW, shadowH - 4);

    if (isActiveTurn) {
      const pulse = Math.round(Math.sin(elapsedMs / 190) * 2);
      ctx.strokeStyle = GAME_CONFIG.palette.arcadeGold;
      ctx.lineWidth = 2;
      ctx.strokeRect(
        shadowX - 4 - pulse,
        shadowY - 2,
        shadowW + 8 + pulse * 2,
        shadowH + 4
      );
    }

    // Victory glowing gold floor aura
    if (anim.state === 'VICTORY') {
      ctx.fillStyle = 'rgba(242, 193, 78, 0.28)';
      ctx.fillRect(shadowX - 6, shadowY - 2, shadowW + 12, shadowH + 4);
    }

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

    // Phase 9.5 & 10 dynamic pixel motion offsets during combat actions, victory, and hit flinch
    const fx = character.actionEffect;
    const dir = character.facing === 'right' ? 1 : -1;
    let offsetX = 0;
    let offsetY = 0;
    if (fx) {
      const p = Math.min(1, fx.elapsedMs / Math.max(1, fx.durationMs));
      if (fx.type === 'SHOOT') {
        offsetX = p < 0.25 ? dir * 7 : p < 0.55 ? -dir * 5 : 0;
      } else if (fx.type === 'RELOAD') {
        offsetY = Math.round(Math.sin(p * Math.PI * 4) * -3);
      } else if (fx.type === 'DEFEND') {
        offsetX = -dir * 4;
      } else if (fx.type === 'WAIT') {
        offsetY = Math.round(Math.sin(p * Math.PI * 2) * -1);
      }
    } else if (anim.state === 'VICTORY') {
      offsetY = Math.round(Math.abs(Math.sin(elapsedMs / 180)) * -4);
    }
    if (character.hitFlashMs > 0) {
      const hp = character.hitFlashMs / Math.max(1, character.hitFlashDurationMs);
      offsetX += Math.round(-dir * 5 * hp);
    }

    const drawLeft = Math.round(bounds.left + offsetX);
    const drawTop = Math.round(bounds.top + offsetY);

    if (frameData) {
      ctx.save();
      if (character.hitFlashMs > 0 && Math.floor(character.hitFlashMs / 45) % 2 === 0) {
        ctx.filter = 'brightness(2.2) contrast(1.2)';
      }
      ctx.drawImage(
        frameData.image,
        frameData.sx,
        frameData.sy,
        frameData.sw,
        frameData.sh,
        drawLeft,
        drawTop,
        bounds.width,
        bounds.height
      );
      ctx.restore();
    } else {
      // Graceful distinct fallback silhouette if a sprite sheet is missing
      ctx.fillStyle = character.accentColor;
      ctx.fillRect(drawLeft + 24, drawTop + 14, bounds.width - 48, bounds.height - 18);
      ctx.strokeStyle = GAME_CONFIG.palette.arcadeGold;
      ctx.lineWidth = 2;
      ctx.strokeRect(drawLeft + 24, drawTop + 14, bounds.width - 48, bounds.height - 18);
    }

    // Defeat spinning dizzy stars above defeated fighter
    if (anim.state === 'DEFEAT') {
      const cx = Math.round(character.x);
      const starY = Math.round(drawTop + 26);
      for (let i = 0; i < 3; i += 1) {
        const ang = elapsedMs / 280 + (i * Math.PI * 2) / 3;
        const sx = Math.round(cx + Math.cos(ang) * 14);
        const sy = Math.round(starY + Math.sin(ang) * 4);
        ctx.fillStyle = '#0c100d';
        ctx.fillRect(sx - 1, sy - 1, 5, 5);
        ctx.fillStyle = i % 2 === 0 ? '#ffe38f' : '#f4f0dc';
        ctx.fillRect(sx, sy, 3, 3);
      }
    }

    // Phase 9.5 & 10 pixel-art Combat Action Visual Effects (SHOOT / RELOAD / DEFEND / WAIT)
    if (fx) {
      this._drawActionEffect(ctx, character, drawLeft, drawTop, bounds, fx, dir);
    }

    // Crisp bobbing pixel pointer triangle above selected or active-turn fighter
    if (isSelected || isActiveTurn) {
      const cx = Math.round(character.x);
      const bob = isActiveTurn ? Math.round(Math.sin(elapsedMs / 160) * 2) : 0;
      const topY = bounds.top - 9 + bob;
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

  _drawActionEffect(ctx, character, drawLeft, drawTop, bounds, fx, dir) {
    const p = Math.min(1, fx.elapsedMs / Math.max(1, fx.durationMs));
    const cx = Math.round(character.x);
    const midY = Math.round(drawTop + bounds.height * 0.48);

    ctx.save();
    if (fx.type === 'SHOOT') {
      // Muzzle flash star & horizontal 16-bit golden pixel tracer beam
      const muzzleX = cx + dir * 28;
      if (p < 0.45) {
        ctx.fillStyle = '#fff3b0';
        ctx.fillRect(muzzleX - 4, midY - 4, 8, 8);
        ctx.fillStyle = '#f2c14e';
        ctx.fillRect(muzzleX - 7, midY - 1, 14, 2);
        ctx.fillRect(muzzleX - 1, midY - 7, 2, 14);
      }
      if (p < 0.72) {
        const travel = Math.round(p * 185);
        const beamX = dir > 0 ? muzzleX + travel : muzzleX - travel - 24;
        ctx.fillStyle = '#0c100d';
        ctx.fillRect(beamX - 1, midY - 3, 26, 6);
        ctx.fillStyle = '#ffe38f';
        ctx.fillRect(beamX, midY - 2, 24, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(beamX + (dir > 0 ? 14 : 2), midY - 1, 8, 2);
      }
    } else if (fx.type === 'RELOAD') {
      // Golden pixel reload energy aura + rising sparks + "+1" pixel badge
      const rise = Math.round(p * 22);
      ctx.fillStyle = 'rgba(242, 193, 78, 0.35)';
      ctx.fillRect(cx - 24, Math.round(character.y - 12 - rise * 0.3), 48, 4);
      ctx.fillStyle = '#ffe38f';
      ctx.fillRect(cx - 18, Math.round(midY + 12 - rise), 4, 4);
      ctx.fillRect(cx + 14, Math.round(midY + 6 - rise), 4, 4);
      ctx.fillRect(cx - 2, Math.round(midY - 8 - rise), 4, 4);

      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0c100d';
      ctx.fillText('+1 AMMO', cx + 1, Math.round(drawTop + 6 - rise * 0.5) + 1);
      ctx.fillStyle = '#ffe38f';
      ctx.fillText('+1 AMMO', cx, Math.round(drawTop + 6 - rise * 0.5));
    } else if (fx.type === 'DEFEND') {
      // Curved 16-bit cyan & gold defensive pixel shield barrier in front of fighter
      const shieldX = cx + dir * 24;
      const alpha = p < 0.8 ? 0.85 : Math.max(0, (1 - p) * 4);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#60a5fa';
      ctx.fillRect(shieldX - 3, drawTop + 20, 6, 48);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(shieldX - 1, drawTop + 24, 2, 40);
      ctx.fillStyle = '#f2c14e';
      ctx.fillRect(shieldX - 4, drawTop + 18, 8, 3);
      ctx.fillRect(shieldX - 4, drawTop + 67, 8, 3);
    } else if (fx.type === 'WAIT') {
      // Calm animated pixel wait dots ("• • •")
      const dots = Math.min(3, Math.floor(p * 4) + 1);
      for (let i = 0; i < dots; i += 1) {
        const dx = cx - 10 + i * 10;
        const dy = drawTop + 8;
        ctx.fillStyle = '#0c100d';
        ctx.fillRect(dx - 1, dy - 1, 5, 5);
        ctx.fillStyle = '#f4f0dc';
        ctx.fillRect(dx, dy, 3, 3);
      }
    }
    ctx.restore();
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
