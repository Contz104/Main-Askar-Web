/**
 * MAIN ASKAR ONLINE — Character Entity Module (Phase 3)
 * Combines centralized character configuration with the reusable AnimationController.
 * Supports IDLE, WALK, READY, VICTORY, and DEFEAT states with clean arena bounds
 * and hit-testing.
 */

import { GAME_CONFIG } from './config.js?v=0.11.0';
import { CHARACTER_STATES, getCharacterConfig } from './character-config.js?v=0.10.1';
import { AnimationController } from './animation-controller.js';

export class Character {
  /**
   * @param {{ slotId: 'player1'|'player2', characterId: string, x: number, y: number }} arenaSlot
   * @param {{
   *   onStateChange?: (character: Character, nextState: string, prevState: string) => void,
   *   onAnimationComplete?: (character: Character, state: string) => void
   * }} [callbacks]
   */
  constructor(arenaSlot, callbacks = {}) {
    const config = getCharacterConfig(arenaSlot.characterId);
    if (!config) {
      throw new Error(`Unknown characterId "${arenaSlot.characterId}" in CHARACTER_CATALOG.`);
    }

    this.id = arenaSlot.slotId; // 'player1' | 'player2'
    this.characterId = config.id;
    this.config = config;

    this.name = config.name;
    this.nameMs = config.nameMs;
    this.callsign = config.callsign;
    this.callsignMs = config.callsignMs;
    this.color = config.color;
    this.accentColor = config.accentColor;
    this.badgeColor = config.badgeColor;
    this.facing = config.defaultFacing; // 'right' | 'left'

    // Ground-center anchor coordinates in logical 480x270 canvas space
    this.x = arenaSlot.x;
    this.y = arenaSlot.y;
    this.renderWidth = config.renderWidth;
    this.renderHeight = config.renderHeight;

    // Reserved combat placeholders
    this.hp = GAME_CONFIG.futureRules.maxHealth;
    this.ammo = 0;

    // Phase 9.5 & 10 active combat action visual effect + hit-flash state
    this.actionEffect = null; // { type, elapsedMs, durationMs }
    this.hitFlashMs = 0;
    this.hitFlashDurationMs = 280;

    // Reusable animation controller
    this.animator = new AnimationController(config.animations, {
      initialState: CHARACTER_STATES.IDLE,
      onStateChange: (nextState, prevState) => {
        callbacks.onStateChange?.(this, nextState, prevState);
      },
      onAnimationComplete: (finishedState) => {
        callbacks.onAnimationComplete?.(this, finishedState);
      },
    });
  }

  get state() {
    return this.animator.state;
  }

  setState(nextState, options = {}) {
    if (
      nextState !== CHARACTER_STATES.SHOOT &&
      nextState !== CHARACTER_STATES.RELOAD &&
      nextState !== CHARACTER_STATES.DEFEND &&
      nextState !== CHARACTER_STATES.WAIT
    ) {
      this.actionEffect = null;
    }
    return this.animator.setState(nextState, options);
  }

  /**
   * Play a combat action animation (SHOOT, RELOAD, DEFEND, WAIT) with pixel FX.
   */
  playActionAnimation(actionType, durationMs = 780) {
    const valid =
      actionType === CHARACTER_STATES.SHOOT ||
      actionType === CHARACTER_STATES.RELOAD ||
      actionType === CHARACTER_STATES.DEFEND ||
      actionType === CHARACTER_STATES.WAIT;
    const state = valid ? actionType : CHARACTER_STATES.WAIT;

    this.actionEffect = {
      type: state,
      elapsedMs: 0,
      durationMs: Math.max(200, Number(durationMs) || 780),
    };
    return this.animator.setState(state, { forceRestart: true });
  }

  clearActionEffect() {
    this.actionEffect = null;
  }

  triggerHitFlash(durationMs = 280) {
    this.hitFlashDurationMs = Math.max(120, Number(durationMs) || 280);
    this.hitFlashMs = this.hitFlashDurationMs;
  }

  setAnimationSpeed(multiplier) {
    this.animator.setSpeedMultiplier(multiplier);
  }

  update(deltaMs) {
    this.animator.update(deltaMs);
    const safeDelta = Math.max(0, Math.min(100, Number(deltaMs) || 0));
    if (this.actionEffect) {
      this.actionEffect.elapsedMs += safeDelta;
      if (this.actionEffect.elapsedMs >= this.actionEffect.durationMs) {
        this.actionEffect = null;
      }
    }
    if (this.hitFlashMs > 0) {
      this.hitFlashMs = Math.max(0, this.hitFlashMs - safeDelta);
    }
  }

  getAnimationSnapshot() {
    return this.animator.getSnapshot();
  }

  /**
   * Returns localized display name ('en' | 'ms').
   */
  getDisplayName(lang = 'en') {
    return lang === 'ms' ? this.nameMs : this.name;
  }

  getDisplayCallsign(lang = 'en') {
    return lang === 'ms' ? this.callsignMs : this.callsign;
  }

  /**
   * Integer-aligned logical bounding box for pixel-perfect drawing & hit testing.
   */
  getBounds() {
    const left = Math.round(this.x - this.renderWidth / 2);
    const top = Math.round(this.y - this.renderHeight);
    return {
      left,
      top,
      width: this.renderWidth,
      height: this.renderHeight,
      right: left + this.renderWidth,
      bottom: top + this.renderHeight,
    };
  }

  containsPoint(logicalX, logicalY) {
    const b = this.getBounds();
    return (
      logicalX >= b.left &&
      logicalX <= b.right &&
      logicalY >= b.top &&
      logicalY <= b.bottom
    );
  }
}
