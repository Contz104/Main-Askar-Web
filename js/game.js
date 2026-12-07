/**
 * MAIN ASKAR ONLINE — Game Arena Controller (Phase 3: Animated Character System)
 * Manages the arena scene, animated Red Soldier (P1) & Blue Soldier (P2),
 * delta-time animation loop, state switching, and unified mouse/touch input.
 *
 * Phase 3 Scope: Character sprite & animation system ONLY (no combat/multiplayer yet).
 */

import { GAME_CONFIG } from './config.js';
import { Character } from './character.js';
import { Renderer } from './renderer.js';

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
    this.rafId = null;
    this.lastTimestamp = 0;
    this.elapsedMs = 0;

    this._boundLoop = this._loop.bind(this);
    this._boundResize = this.handleResize.bind(this);
    this._boundPointerDown = this._handlePointerDown.bind(this);
    this._boundPointerMove = this._handlePointerMove.bind(this);
    this._boundPointerLeave = this._handlePointerLeave.bind(this);

    this._bindCanvasEvents();
  }

  _bindCanvasEvents() {
    this.canvas.addEventListener('pointerdown', this._boundPointerDown);
    this.canvas.addEventListener('pointermove', this._boundPointerMove);
    this.canvas.addEventListener('pointerleave', this._boundPointerLeave);
    window.addEventListener('resize', this._boundResize);
    window.addEventListener('orientationchange', this._boundResize);
  }

  start() {
    if (this.isRunning) {
      this.renderOnce();
      return;
    }
    this.isRunning = true;
    this.lastTimestamp = performance.now();
    this.handleResize();
    this.rafId = window.requestAnimationFrame(this._boundLoop);
  }

  stop() {
    this.isRunning = false;
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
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
   * Non-looping states (VICTORY, DEFEAT) force restart so re-triggering replays cleanly.
   */
  setCharacterState(target, state) {
    const forceRestart = state === 'VICTORY' || state === 'DEFEAT';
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
