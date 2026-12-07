/**
 * MAIN ASKAR ONLINE — Reusable Character Animation Controller (Phase 3)
 * Handles state switching (IDLE, WALK, READY, VICTORY, DEFEAT),
 * configurable playback speeds, frame timing, looping & non-looping playback,
 * and smooth transitions between animation states.
 */

import { CHARACTER_STATES } from './character-config.js';

const MAX_DELTA_MS = 100; // Prevent huge frame jumps after tab backgrounding

export class AnimationController {
  /**
   * @param {Record<string, { frameCount: number, fps: number, loop: boolean }>} animationsConfig
   * @param {{
   *   initialState?: string,
   *   speedMultiplier?: number,
   *   onStateChange?: (nextState: string, prevState: string) => void,
   *   onAnimationComplete?: (state: string) => void
   * }} [options]
   */
  constructor(animationsConfig, options = {}) {
    this.animations = animationsConfig || {};
    this.speedMultiplier = Math.max(0.1, Number(options.speedMultiplier) || 1);
    this.onStateChange = options.onStateChange || null;
    this.onAnimationComplete = options.onAnimationComplete || null;

    const initial = options.initialState && this.animations[options.initialState]
      ? options.initialState
      : CHARACTER_STATES.IDLE;

    this.state = initial;
    this.frameIndex = 0;
    this.elapsedMs = 0;
    this.isFinished = false;
  }

  /**
   * Switch animation state cleanly.
   * Re-selecting the same looping state preserves smooth playback unless forceRestart is true.
   */
  setState(nextState, { forceRestart = false } = {}) {
    if (!this.animations[nextState]) {
      console.warn(`[AnimationController] Unknown animation state "${nextState}"`);
      return false;
    }

    const prevState = this.state;
    const isSameState = prevState === nextState;

    if (isSameState && !forceRestart && !this.isFinished) {
      return false;
    }

    this.state = nextState;
    this.frameIndex = 0;
    this.elapsedMs = 0;
    this.isFinished = false;

    if (!isSameState && typeof this.onStateChange === 'function') {
      this.onStateChange(nextState, prevState);
    }

    return true;
  }

  setSpeedMultiplier(multiplier) {
    const val = Number(multiplier);
    if (Number.isFinite(val) && val > 0) {
      this.speedMultiplier = Math.max(0.1, Math.min(4, val));
    }
  }

  /**
   * Advance animation timing by deltaMs.
   * Non-looping animations (VICTORY, DEFEAT) stop cleanly on their final frame.
   */
  update(deltaMs) {
    const anim = this.animations[this.state];
    if (!anim || anim.frameCount <= 1 || anim.fps <= 0 || this.isFinished) {
      return;
    }

    const safeDelta = Math.max(0, Math.min(MAX_DELTA_MS, Number(deltaMs) || 0));
    const frameDurationMs = 1000 / (anim.fps * this.speedMultiplier);

    this.elapsedMs += safeDelta;

    while (this.elapsedMs >= frameDurationMs) {
      this.elapsedMs -= frameDurationMs;

      if (this.frameIndex + 1 < anim.frameCount) {
        this.frameIndex += 1;
      } else if (anim.loop) {
        this.frameIndex = 0;
      } else {
        // Non-looping animation finished: hold final frame cleanly
        this.frameIndex = anim.frameCount - 1;
        this.elapsedMs = 0;
        this.isFinished = true;
        if (typeof this.onAnimationComplete === 'function') {
          this.onAnimationComplete(this.state);
        }
        break;
      }
    }
  }

  getSnapshot() {
    const anim = this.animations[this.state] || { frameCount: 1, fps: 0, loop: true };
    return {
      state: this.state,
      frameIndex: this.frameIndex,
      frameCount: anim.frameCount,
      fps: anim.fps,
      loop: anim.loop,
      isFinished: this.isFinished,
    };
  }
}
