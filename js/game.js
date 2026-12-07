/**
 * MAIN ASKAR ONLINE — Game Arena Controller (Phase 3: Animated Character System)
 * Manages the arena scene, animated Red Soldier (P1) & Blue Soldier (P2),
 * delta-time animation loop, state switching, and unified mouse/touch input.
 *
 * Phase 3 Scope: Character sprite & animation system ONLY (no combat/multiplayer yet).
 */

import { GAME_CONFIG } from './config.js?v=0.11.0';
import { Character } from './character.js?v=0.11.0';
import { Renderer } from './renderer.js?v=0.11.0';
import { VfxManager } from './vfx.js?v=0.10.0';

export class Game {
  /**
   * @param {{
   *   canvas: HTMLCanvasElement,
   *   assetLoader: import('./asset-loader.js').AssetLoader,
   *   spriteLoader: import('./sprite-loader.js').CharacterSpriteLoader,
   *   onCharacterInspect?: (character: Character | null) => void,
   *   onCharacterStateChange?: (character: Character, nextState: string) => void
   * }} options
   */
  constructor({
    canvas,
    assetLoader,
    spriteLoader,
    gestureLoader,
    gestureState,
    onCharacterInspect,
    onCharacterStateChange,
  }) {
    this.canvas = canvas;
    this.assetLoader = assetLoader;
    this.spriteLoader = spriteLoader;
    this.gestureLoader = gestureLoader || null;
    this.gestureState = gestureState || null;
    this.onCharacterInspect = onCharacterInspect || null;
    this.onCharacterStateChange = onCharacterStateChange || null;

    this.renderer = new Renderer(canvas, assetLoader, spriteLoader, gestureLoader);
    this.vfx = new VfxManager();

    const charCallbacks = {
      onStateChange: (character, nextState) => {
        this.onCharacterStateChange?.(character, nextState);
      },
    };

    // Player 1 (Red Soldier, left, facing right) & Player 2 (Blue Soldier, right, facing left)
    this.player1 = new Character(GAME_CONFIG.arena.player1, charCallbacks);
    this.player2 = new Character(GAME_CONFIG.arena.player2, charCallbacks);
    this.characters = [this.player1, this.player2];

    this.selectedId = null;
    this.hoveredId = null;
    this.activeTurnId = 'player1';
    this.isRunning = false;
    this.isPausedByVisibility = false;
    this.rafId = null;
    this._resizeRaf = null;
    this.lastTimestamp = 0;
    this.elapsedMs = 0;
    this._actionAnimTimer = null;

    this._boundLoop = this._loop.bind(this);
    this._boundResize = this._scheduleResize.bind(this);
    this._boundVisibilityChange = this._handleVisibilityChange.bind(this);
    this._boundPointerDown = this._handlePointerDown.bind(this);
    this._boundPointerMove = this._handlePointerMove.bind(this);
    this._boundPointerLeave = this._handlePointerLeave.bind(this);

    this._bindCanvasEvents();
  }

  _bindCanvasEvents() {
    this.canvas.addEventListener('pointerdown', this._boundPointerDown);
    this.canvas.addEventListener('pointermove', this._boundPointerMove);
    this.canvas.addEventListener('pointerleave', this._boundPointerLeave);
    window.addEventListener('resize', this._boundResize, { passive: true });
    window.addEventListener('orientationchange', this._boundResize, { passive: true });
    window.visualViewport?.addEventListener('resize', this._boundResize, { passive: true });
    document.addEventListener('visibilitychange', this._boundVisibilityChange);
  }

  _scheduleResize() {
    if (this._resizeRaf !== null) return;
    this._resizeRaf = window.requestAnimationFrame(() => {
      this._resizeRaf = null;
      this.handleResize();
    });
  }

  _handleVisibilityChange() {
    if (!this.isRunning) return;
    if (document.hidden) {
      this.isPausedByVisibility = true;
      if (this.rafId !== null) {
        window.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else if (this.isPausedByVisibility) {
      this.isPausedByVisibility = false;
      this.lastTimestamp = performance.now();
      this.handleResize();
      if (this.rafId === null) {
        this.rafId = window.requestAnimationFrame(this._boundLoop);
      }
    }
  }

  start() {
    if (this.isRunning) {
      this.renderOnce();
      return;
    }
    this.isRunning = true;
    this.isPausedByVisibility = Boolean(document.hidden);
    this.lastTimestamp = performance.now();
    this.handleResize();
    if (!this.isPausedByVisibility) {
      this.rafId = window.requestAnimationFrame(this._boundLoop);
    }
  }

  stop() {
    this.isRunning = false;
    this.isPausedByVisibility = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this._resizeRaf !== null) {
      window.cancelAnimationFrame(this._resizeRaf);
      this._resizeRaf = null;
    }
  }

  handleResize() {
    this.renderer.resize();
    if (this.isRunning) {
      this.renderOnce();
    }
  }

  setShowGuides(enabled) {
    this.renderer.setShowGuides(enabled);
    if (this.isRunning) {
      this.renderOnce();
    }
  }

  setActiveTurn(slotId) {
    this.activeTurnId = slotId || null;
    if (this.isRunning) {
      this.renderOnce();
    }
  }

  /**
   * Switch animation state for 'player1', 'player2', or 'both'.
   * Non-looping states force restart so re-triggering replays cleanly.
   */
  setCharacterState(target, state) {
    const forceRestart =
      state === 'VICTORY' ||
      state === 'DEFEAT' ||
      state === 'SHOOT' ||
      state === 'RELOAD' ||
      state === 'DEFEND' ||
      state === 'WAIT';
    const targets =
      target === 'player1'
        ? [this.player1]
        : target === 'player2'
          ? [this.player2]
          : this.characters;

    for (const c of targets) {
      c.setState(state, { forceRestart });
    }
    this.renderOnce();
  }

  /**
   * Phase 9.5 & 10: Play synchronized combat action animations (SHOOT, RELOAD, DEFEND, WAIT)
   * + pixel VFX particles (muzzle sparks, reload energy, shield block, hit impact & screen shake),
   * then automatically return both characters to IDLE.
   */
  playActionAnimations({
    p1Action,
    p2Action,
    outcome = null,
    target = null,
    damageDealt = 0,
    durationMs = 780,
    returnToIdle = true,
    onComplete = null,
  }) {
    if (this._actionAnimTimer) {
      clearTimeout(this._actionAnimTimer);
      this._actionAnimTimer = null;
    }

    if (p1Action) {
      this.player1.playActionAnimation(p1Action, durationMs);
      const b1 = this.player1.getBounds();
      const midY1 = Math.round(b1.top + b1.height * 0.48);
      if (p1Action === 'SHOOT') this.vfx.spawnShootSparks(this.player1.x + 28, midY1, 1);
      else if (p1Action === 'RELOAD') this.vfx.spawnReloadSparks(this.player1.x, midY1);
    }
    if (p2Action) {
      this.player2.playActionAnimation(p2Action, durationMs);
      const b2 = this.player2.getBounds();
      const midY2 = Math.round(b2.top + b2.height * 0.48);
      if (p2Action === 'SHOOT') this.vfx.spawnShootSparks(this.player2.x - 28, midY2, -1);
      else if (p2Action === 'RELOAD') this.vfx.spawnReloadSparks(this.player2.x, midY2);
    }

    // Impact / Block pixel VFX timed cleanly with projectile arrival
    if (outcome === 'SHOT_HIT' || outcome === 'SHOT_REDUCED') {
      const victim = target === 'player1' ? this.player1 : this.player2;
      const vb = victim.getBounds();
      this.vfx.spawnHitImpact(victim.x, Math.round(vb.top + vb.height * 0.48), damageDealt || 1);
      victim.triggerHitFlash(300);
    } else if (outcome === 'DOUBLE_HIT' || outcome === 'DOUBLE_KO') {
      const b1 = this.player1.getBounds();
      const b2 = this.player2.getBounds();
      this.vfx.spawnHitImpact(this.player1.x, Math.round(b1.top + b1.height * 0.48), damageDealt || 1);
      this.vfx.spawnHitImpact(this.player2.x, Math.round(b2.top + b2.height * 0.48), damageDealt || 1);
      this.player1.triggerHitFlash(300);
      this.player2.triggerHitFlash(300);
    } else if (outcome === 'SHOT_BLOCKED') {
      const defender = target === 'player1' ? this.player1 : this.player2;
      const db = defender.getBounds();
      const dir = defender.facing === 'right' ? 1 : -1;
      this.vfx.spawnShieldBlock(defender.x + dir * 22, Math.round(db.top + db.height * 0.48), dir);
    }

    this.renderOnce();

    this._actionAnimTimer = setTimeout(() => {
      this._actionAnimTimer = null;
      this.player1.clearActionEffect();
      this.player2.clearActionEffect();
      if (returnToIdle) {
        this.player1.setState('IDLE');
        this.player2.setState('IDLE');
        this.renderOnce();
      }
      onComplete?.();
    }, durationMs);
  }

  /**
   * Trigger victory confetti & defeat puff pixel VFX cleanly without touching combat state.
   */
  triggerVictoryDefeatVfx(winnerSlot) {
    if (!winnerSlot || winnerSlot === 'none') return;
    if (winnerSlot === 'draw') {
      this.vfx.spawnDefeatPuff(this.player1.x, this.player1.y);
      this.vfx.spawnDefeatPuff(this.player2.x, this.player2.y);
      return;
    }
    const winner = winnerSlot === 'player1' ? this.player1 : this.player2;
    const loser = winnerSlot === 'player1' ? this.player2 : this.player1;
    this.vfx.spawnVictoryConfetti(winner.x, winner.y, winner.accentColor);
    this.vfx.spawnDefeatPuff(loser.x, loser.y);
  }

  setCountdownWarning(active) {
    this.vfx.setCountdownWarning(active);
  }

  clearVfx() {
    this.vfx.clear();
  }

  getCharacter(slotId) {
    return slotId === 'player1' ? this.player1 : slotId === 'player2' ? this.player2 : null;
  }

  renderOnce() {
    this.renderer.render({
      characters: this.characters,
      selectedId: this.selectedId,
      hoveredId: this.hoveredId,
      activeTurnId: this.activeTurnId,
      gestures: this.gestureState ? this.gestureState.getMatchSnapshot() : null,
      vfx: this.vfx,
      elapsedMs: this.elapsedMs,
    });
  }

  _loop(timestamp) {
    if (!this.isRunning) return;

    const deltaMs = this.lastTimestamp ? timestamp - this.lastTimestamp : 16.67;
    this.lastTimestamp = timestamp;
    this.elapsedMs += Math.min(100, Math.max(0, deltaMs));

    for (const character of this.characters) {
      character.update(deltaMs);
    }
    this.vfx.update(deltaMs);

    this.renderOnce();
    this.rafId = window.requestAnimationFrame(this._boundLoop);
  }

  _findCharacterAt(clientX, clientY) {
    const point = this.renderer.clientToLogical(clientX, clientY);
    for (const character of this.characters) {
      if (character.containsPoint(point.x, point.y)) {
        return character;
      }
    }
    return null;
  }

  _handlePointerDown(event) {
    const hit = this._findCharacterAt(event.clientX, event.clientY);
    this.selectedId = hit ? hit.id : null;
    this.renderOnce();

    if (typeof this.onCharacterInspect === 'function') {
      this.onCharacterInspect(hit);
    }
  }

  _handlePointerMove(event) {
    if (event.pointerType === 'touch') return;
    const hit = this._findCharacterAt(event.clientX, event.clientY);
    const nextHover = hit ? hit.id : null;
    if (nextHover !== this.hoveredId) {
      this.hoveredId = nextHover;
      this.canvas.style.cursor = nextHover ? 'pointer' : 'default';
    }
  }

  _handlePointerLeave() {
    this.hoveredId = null;
    this.canvas.style.cursor = 'default';
  }
}
