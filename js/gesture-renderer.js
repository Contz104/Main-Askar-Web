/**
 * MAIN ASKAR ONLINE — Canvas Hand Gesture Renderer (Phase 4)
 * Strictly decoupled from selection UI and combat logic.
 * Draws Player 1's gesture on the left (facing RIGHT) and Player 2's gesture on the right
 * (horizontally mirrored to face LEFT) in responsive pixel-perfect 480x270 arena space.
 */

import { GAME_CONFIG } from './config.js';
import { getGestureConfig } from './gesture-config.js';

// Logical 480x270 anchor positions for P1 (left-center) & P2 (right-center) gesture callouts
const GESTURE_ANCHORS = Object.freeze({
  player1: Object.freeze({
    x: 184,
    y: 126,
    facing: 'right',
    teamColor: '#d94848',
  }),
  player2: Object.freeze({
    x: 296,
    y: 126,
    facing: 'left',
    teamColor: '#3b82f6',
  }),
});

export class GestureRenderer {
  /**
   * @param {import('./gesture-loader.js').GestureAssetLoader} gestureLoader
   */
  constructor(gestureLoader) {
    this.gestureLoader = gestureLoader;
  }

  /**
   * Render both players' active (preview or confirmed) hand gestures on the Canvas.
   * @param {CanvasRenderingContext2D} ctx
   * @param {{ player1: object, player2: object } | null} gestureSnapshot
   * @param {number} [elapsedMs]
   */
  render(ctx, gestureSnapshot, elapsedMs = 0) {
    if (!gestureSnapshot) return;

    this._drawSlotGesture(ctx, 'player1', gestureSnapshot.player1, elapsedMs);
    this._drawSlotGesture(ctx, 'player2', gestureSnapshot.player2, elapsedMs);
  }

  _drawSlotGesture(ctx, slotId, slotState, elapsedMs) {
    if (!slotState || !slotState.displayGestureId) return;

    const anchor = GESTURE_ANCHORS[slotId];
    const cfg = getGestureConfig(slotState.displayGestureId);
    if (!anchor || !cfg) return;

    const isPreview = slotState.isPreview;
    const boxSize = 54;
    const bob = isPreview ? Math.round(Math.sin(elapsedMs / 220) * 2) : 0;
    const bx = Math.round(anchor.x - boxSize / 2);
    const by = Math.round(anchor.y - boxSize / 2 + bob);

    ctx.save();

    // Outer shadow & retro pixel badge background
    ctx.fillStyle = 'rgba(8, 13, 10, 0.86)';
    ctx.fillRect(bx - 2, by - 2, boxSize + 4, boxSize + 4);

    // Inner backdrop tint
    ctx.fillStyle = isPreview
      ? 'rgba(28, 42, 32, 0.92)'
      : 'rgba(15, 28, 20, 0.96)';
    ctx.fillRect(bx, by, boxSize, boxSize);

    // Border: dashed gold for pending preview, solid glowing gold + team accent for confirmed
    if (isPreview) {
      ctx.strokeStyle = GAME_CONFIG.palette.arcadeGold;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(bx + 1, by + 1, boxSize - 2, boxSize - 2);
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = anchor.teamColor;
      ctx.lineWidth = 3;
      ctx.strokeRect(bx - 1, by - 1, boxSize + 2, boxSize + 2);
      ctx.strokeStyle = GAME_CONFIG.palette.brightGold;
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 2, by + 2, boxSize - 4, boxSize - 4);
    }

    // Small pixel pointer tail pointing down toward the character
    const tailX = slotId === 'player1' ? bx + 10 : bx + boxSize - 16;
    ctx.fillStyle = isPreview ? GAME_CONFIG.palette.arcadeGold : anchor.teamColor;
    ctx.fillRect(tailX, by + boxSize + 2, 6, 3);
    ctx.fillRect(tailX + (slotId === 'player1' ? -2 : 2), by + boxSize + 5, 4, 3);

    // Draw pixel-art hand gesture sprite (mirrored cleanly for Player 2 facing LEFT)
    const img = this.gestureLoader?.getImage(cfg.id);
    const drawSize = 44;
    const dx = Math.round(bx + (boxSize - drawSize) / 2);
    const dy = Math.round(by + (boxSize - drawSize) / 2);

    ctx.imageSmoothingEnabled = false;
    if (img) {
      ctx.save();
      if (isPreview) {
        ctx.globalAlpha = 0.82;
      }
      if (anchor.facing === 'left') {
        ctx.translate(dx + drawSize, dy);
        ctx.scale(-1, 1);
        ctx.drawImage(img, 0, 0, drawSize, drawSize);
      } else {
        ctx.drawImage(img, dx, dy, drawSize, drawSize);
      }
      ctx.restore();
    } else {
      // Graceful fallback text badge if PNG is unavailable
      ctx.fillStyle = cfg.accentColor;
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cfg.name.slice(0, 6), Math.round(anchor.x), Math.round(anchor.y + bob));
    }

    // Compact status tag above the gesture frame (PREVIEW vs gesture name)
    const tagText = isPreview ? 'PREVIEW' : cfg.name;
    const tagW = Math.max(48, tagText.length * 5 + 8);
    const tagH = 11;
    const tx = Math.round(anchor.x - tagW / 2);
    const ty = by - tagH - 3;

    ctx.fillStyle = GAME_CONFIG.palette.bgBlack;
    ctx.fillRect(tx - 1, ty - 1, tagW + 2, tagH + 2);

    ctx.fillStyle = isPreview ? GAME_CONFIG.palette.arcadeGold : anchor.teamColor;
    ctx.fillRect(tx, ty, tagW, tagH);

    ctx.fillStyle = isPreview ? GAME_CONFIG.palette.bgBlack : '#ffffff';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tagText, Math.round(anchor.x), ty + 5.5);

    ctx.restore();
  }
}
