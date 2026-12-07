/**
 * MAIN ASKAR ONLINE — Centralized Screen Navigation System (Phase 2)
 * Single source of truth for screen transitions, parent back hierarchy,
 * History API / browser Back integration, and keyboard navigation.
 */

export const SCREEN_PARENTS = Object.freeze({
  menu: null,
  online: 'menu',
  'create-room': 'online',
  'join-room': 'online',
  lobby: 'online',
  'quick-match': 'online',
  arena: 'online',
  'match-result': 'menu',
  'how-to-play': 'menu',
  settings: 'menu',
  about: 'menu',
});

export class NavigationManager {
  /**
   * @param {{
   *   screens: Record<string, HTMLElement | null>,
   *   onChange?: (nextScreen: string, prevScreen: string) => void
   * }} options
   */
  constructor({ screens, onChange }) {
    this.screens = screens;
    this.onChange = onChange || null;
    this.currentScreen = 'menu';
    this._isBound = false;

    this._handlePopState = this._handlePopState.bind(this);
    this._handleKeyDown = this._handleKeyDown.bind(this);
  }

  /**
   * Initialize navigation state from URL hash (if valid) and bind browser history once.
   */
  init() {
    if (this._isBound) return;
    this._isBound = true;

    window.addEventListener('popstate', this._handlePopState);
    document.addEventListener('keydown', this._handleKeyDown);

    const hashScreen = window.location.hash.replace(/^#/, '');
    const volatileScreens = new Set(['arena', 'lobby', 'match-result']);
    const initial =
      this._isValidScreen(hashScreen) && !volatileScreens.has(hashScreen) ? hashScreen : 'menu';

    try {
      window.history.replaceState({ screen: initial }, '', `#${initial}`);
    } catch {
      // Ignore History API restrictions in sandboxed iframes
    }

    this._activateScreen(initial, { focusFirst: false });
  }

  _isValidScreen(screenName) {
    return Boolean(screenName && Object.prototype.hasOwnProperty.call(this.screens, screenName) && this.screens[screenName]);
  }

  /**
   * Navigate forward to a target screen and record it in browser history.
   */
  goTo(screenName, { replace = false } = {}) {
    if (!this._isValidScreen(screenName) || screenName === this.currentScreen) {
      return false;
    }

    try {
      const state = { screen: screenName };
      if (replace) {
        window.history.replaceState(state, '', `#${screenName}`);
      } else {
        window.history.pushState(state, '', `#${screenName}`);
      }
    } catch {
      // Proceed gracefully if History API is unavailable
    }

    this._activateScreen(screenName, { focusFirst: true });
    return true;
  }

  /**
   * Navigate cleanly to the logical parent screen (or main menu).
   */
  back() {
    const parent = SCREEN_PARENTS[this.currentScreen] || 'menu';
    if (this.currentScreen === 'menu') return false;
    return this.goTo(parent);
  }

  /**
   * Return directly to the main menu.
   */
  goHome() {
    if (this.currentScreen === 'menu') return false;
    return this.goTo('menu');
  }

  _handlePopState(event) {
    const target = event.state?.screen || window.location.hash.replace(/^#/, '') || 'menu';
    const safeTarget = this._isValidScreen(target) ? target : 'menu';
    if (safeTarget !== this.currentScreen) {
      this._activateScreen(safeTarget, { focusFirst: false });
    }
  }

  _handleKeyDown(event) {
    // Allow normal typing inside text inputs except Escape
    const tag = event.target?.tagName;
    const isInputFocused = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

    // Let active confirmation dialog handle Escape / keyboard focus itself
    const confirmModal = document.getElementById('arcade-confirm-modal');
    if (confirmModal && !confirmModal.hidden) return;

    if (event.key === 'Escape' && this.currentScreen !== 'menu') {
      event.preventDefault();
      this.back();
      return;
    }

    if (isInputFocused) return;

    // Arrow key vertical navigation between interactive buttons inside the active screen
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const activeEl = this.screens[this.currentScreen];
      if (!activeEl) return;
      const focusables = Array.from(
        activeEl.querySelectorAll('button:not(:disabled), input:not(:disabled)')
      );
      if (focusables.length === 0) return;

      const idx = focusables.indexOf(document.activeElement);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const nextIdx =
        idx === -1
          ? delta > 0
            ? 0
            : focusables.length - 1
          : (idx + delta + focusables.length) % focusables.length;

      event.preventDefault();
      focusables[nextIdx].focus();
    }
  }

  _activateScreen(screenName, { focusFirst }) {
    const prevScreen = this.currentScreen;

    Object.entries(this.screens).forEach(([name, el]) => {
      if (!el) return;
      const isTarget = name === screenName;
      el.classList.toggle('screen-active', isTarget);
      el.setAttribute('aria-hidden', String(!isTarget));
    });

    this.currentScreen = screenName;

    if (typeof this.onChange === 'function') {
      this.onChange(screenName, prevScreen);
    }

    window.scrollTo({ top: 0, behavior: 'instant' });

    if (focusFirst) {
      const targetEl = this.screens[screenName];
      const firstControl = targetEl?.querySelector('input:not(:disabled), button.arcade-btn-primary:not(:disabled), button:not(:disabled)');
      if (firstControl) {
        firstControl.focus({ preventScroll: true });
      }
    }
  }
}
