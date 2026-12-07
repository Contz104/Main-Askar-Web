/**
 * MAIN ASKAR ONLINE — Hidden Developer Testing Mode (Phase 6)
 * Remains strictly hidden from normal players.
 * Activate ONLY via URL query `?dev=1`, keyboard `Ctrl+Shift+D`,
 * or `window.__MAIN_ASKAR_DEBUG__.enableDevMode()`.
 */

export class DevToolsController {
  /**
   * @param {{
   *   panel: HTMLElement,
   *   matchFlow: import('./match-flow.js').MatchFlowController
   * }} options
   */
  constructor({ panel, matchFlow }) {
    this.panel = panel;
    this.matchFlow = matchFlow;
    this.enabled = false;
    this.inspectorOpen = false;
    this._bound = false;

    this._renderPanel();
    this._bindEventsOnce();

    // Auto-enable ONLY when URL explicitly requests ?dev=1
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('dev') === '1') {
        this.setEnabled(true);
      }
    } catch {
      // Ignore URL parsing issues
    }
  }

  _renderPanel() {
    if (!this.panel) return;
    this.panel.hidden = true;
    this.panel.innerHTML = `
      <div class="dev-panel-header">
        <span class="dev-badge">DEV TEST MODE</span>
        <button type="button" class="dev-btn dev-btn-close" data-dev-action="close" aria-label="Close Dev Tools">✕</button>
      </div>
      <div class="dev-btn-grid">
        <button type="button" class="dev-btn" data-dev-action="quick-start">QUICK LOCAL MATCH</button>
        <button type="button" class="dev-btn" data-dev-action="reset">RESET MATCH</button>
        <button type="button" class="dev-btn" data-dev-action="scenario" data-scenario="low-hp">SCENARIO: 1 HP DUEL</button>
        <button type="button" class="dev-btn" data-dev-action="scenario" data-scenario="zero-ammo">SCENARIO: 0 AMMO</button>
        <button type="button" class="dev-btn" data-dev-action="scenario" data-scenario="guard-vs-shoot">SCENARIO: GUARD VS SHOT</button>
        <button type="button" class="dev-btn" data-dev-action="scenario" data-scenario="match-point">SCENARIO: MATCH POINT (1-1)</button>
        <button type="button" class="dev-btn" data-dev-action="toggle-state">INSPECT STATE</button>
      </div>
      <pre id="dev-state-inspector" class="dev-state-inspector" hidden></pre>
    `;
    this.inspectorEl = this.panel.querySelector('#dev-state-inspector');
  }

  _bindEventsOnce() {
    if (this._bound) return;
    this._bound = true;

    // Hidden developer hotkey: Ctrl + Shift + D
    document.addEventListener('keydown', (event) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        this.setEnabled(!this.enabled);
      }
    });

    this.panel?.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-dev-action]');
      if (!btn) return;

      const action = btn.dataset.devAction;
      if (action === 'close') {
        this.setEnabled(false);
      } else if (action === 'quick-start') {
        this.matchFlow.startLocalMatch({ skipIntro: true });
      } else if (action === 'reset') {
        this.matchFlow.rematch({ skipIntro: true });
      } else if (action === 'scenario') {
        this.matchFlow.applyDevScenario(btn.dataset.scenario);
      } else if (action === 'toggle-state') {
        this.inspectorOpen = !this.inspectorOpen;
        if (this.inspectorEl) {
          this.inspectorEl.hidden = !this.inspectorOpen;
          this.refreshInspector();
        }
      }
    });
  }

  setEnabled(isEnabled) {
    this.enabled = Boolean(isEnabled);
    if (this.panel) {
      this.panel.hidden = !this.enabled;
    }
    if (this.enabled) {
      this.refreshInspector();
    }
  }

  refreshInspector() {
    if (!this.enabled || !this.inspectorOpen || !this.inspectorEl) return;
    const snap = this.matchFlow.getFlowSnapshot();
    const summary = {
      flowState: snap.flowState,
      locked: snap.isTransitionLocked,
      round: snap.combat.roundNumber,
      turn: snap.combat.turnNumber,
      activeTurn: snap.combat.activeTurn,
      scores: snap.combat.scores,
      p1: {
        hp: snap.combat.players.player1.health,
        ammo: snap.combat.players.player1.ammo,
        def: snap.combat.players.player1.isDefending,
      },
      p2: {
        hp: snap.combat.players.player2.health,
        ammo: snap.combat.players.player2.ammo,
        def: snap.combat.players.player2.isDefending,
      },
      durationSec: Number((snap.durationMs / 1000).toFixed(1)),
    };
    this.inspectorEl.textContent = JSON.stringify(summary, null, 2);
  }
}
