/**
 * MAIN ASKAR ONLINE — Local 1v1 Combat UI Controller (Phase 5)
 * Displays live player health, ammunition, defence status, active turn,
 * Best-of-3 round & match score, available provisional actions (reusing Phase 4
 * pixel-art hand gesture icons), combat messages, and round/match restart controls.
 */

import {
  COMBAT_ACTIONS,
  COMBAT_PHASES,
  listCombatActions,
} from './combat-config.js';
import { t } from './i18n.js?v=0.11.0';

export class CombatUI {
  /**
   * @param {{
   *   container: HTMLElement,
   *   combatController: import('./combat-controller.js').CombatController,
   *   audioManager: import('./audio.js').AudioManager,
   *   isArenaActive: () => boolean,
   *   language?: string
   * }} options
   */
  constructor({
    container,
    combatController,
    getActiveController,
    audioManager,
    isArenaActive,
    isInputLocked,
    isHideLocalPreview,
    onToggleHidePreview,
    onNextRound,
    onRestartMatch,
    language = 'en',
  }) {
    this.container = container;
    this.combat = combatController;
    this.getActiveController = getActiveController || (() => this.combat);
    this.audio = audioManager;
    this.isArenaActive = isArenaActive;
    this.isInputLocked = isInputLocked || (() => false);
    this.isHideLocalPreview = isHideLocalPreview || (() => false);
    this.onToggleHidePreview = onToggleHidePreview || null;
    this.onNextRound = onNextRound || (() => this.combat.startNextRound());
    this.onRestartMatch = onRestartMatch || (() => this.combat.restartMatch());
    this.lang = language;
    this._bound = false;
    this._lastSnap = null;
    this._lastActionTapKey = '';
    this._lastActionTapTs = 0;
    this._lastConfirmTapTs = 0;

    this.hud = {
      p1Card: document.querySelector('.player-hud-left'),
      p2Card: document.querySelector('.player-hud-right'),
      p1Hearts: document.getElementById('hud-p1-hearts'),
      p2Hearts: document.getElementById('hud-p2-hearts'),
      p1Ammo: document.getElementById('hud-p1-ammo'),
      p2Ammo: document.getElementById('hud-p2-ammo'),
      p1Guard: document.getElementById('hud-p1-guard'),
      p2Guard: document.getElementById('hud-p2-guard'),
      roundBadge: document.getElementById('hud-round-badge'),
      scoreBadge: document.getElementById('hud-score-badge'),
    };

    this.elements = {};
    this._renderStructure();
    this._bindEventsOnce();
    this.sync(this.combat.getSnapshot(), null);
  }

  _renderStructure() {
    const actions = listCombatActions();

    this.container.innerHTML = `
      <div class="combat-toolbar">
        <div class="combat-turn-group">
          <span id="combat-turn-pill" class="combat-turn-pill">P1 TURN</span>
          <span id="arena-turn-timer" class="turn-timer-pill" aria-live="off" hidden>⏱ 20s</span>
          <span id="combat-provisional-tag" class="combat-provisional-tag">PROVISIONAL</span>
        </div>
        <span id="combat-message-banner" class="combat-message-banner" role="status" aria-live="polite"></span>
        <div class="combat-toolbar-actions">
          <button type="button" id="btn-toggle-hide-preview" class="arcade-btn arcade-btn-xs btn-hide-preview" aria-pressed="false">HIDE PREVIEW: OFF</button>
          <button type="button" id="btn-combat-restart-mini" class="arcade-btn arcade-btn-xs">RESTART</button>
        </div>
      </div>

      <div id="combat-actions-grid" class="combat-actions-grid" role="group" aria-label="Combat actions">
        ${actions
          .map(
            (a) => `
          <button
            type="button"
            class="gesture-card-btn combat-action-btn"
            data-combat-action="${a.id}"
            aria-pressed="false">
            <span class="gesture-hotkey" aria-hidden="true">${a.hotkey}</span>
            <img src="${a.iconSrc}" alt="${a.id}" class="pixel-img gesture-card-img combat-action-img" width="38" height="38">
            <span class="gesture-card-name" data-combat-label="${a.id}">${a.id}</span>
            <small class="combat-action-sub" data-combat-sub="${a.id}"></small>
          </button>`
          )
          .join('')}
      </div>

      <div id="combat-confirm-bar" class="gesture-confirm-bar">
        <button type="button" id="btn-combat-cancel" class="arcade-btn arcade-btn-small" disabled>CANCEL</button>
        <button type="button" id="btn-combat-confirm" class="arcade-btn arcade-btn-small arcade-btn-primary" disabled>CONFIRM ACTION</button>
      </div>

      <div id="combat-result-bar" class="combat-result-bar" hidden>
        <div class="combat-result-text">
          <strong id="combat-result-title"></strong>
          <span id="combat-result-sub"></span>
        </div>
        <button type="button" id="btn-combat-next-round" class="arcade-btn arcade-btn-small arcade-btn-primary">
          NEXT ROUND
        </button>
        <button type="button" id="btn-combat-restart-match" class="arcade-btn arcade-btn-small arcade-btn-primary" hidden>
          RESTART MATCH
        </button>
      </div>
    `;

    this.elements = {
      turnPill: this.container.querySelector('#combat-turn-pill'),
      turnTimer: this.container.querySelector('#arena-turn-timer'),
      provisionalTag: this.container.querySelector('#combat-provisional-tag'),
      messageBanner: this.container.querySelector('#combat-message-banner'),
      btnHidePreview: this.container.querySelector('#btn-toggle-hide-preview'),
      btnRestartMini: this.container.querySelector('#btn-combat-restart-mini'),
      actionsGrid: this.container.querySelector('#combat-actions-grid'),
      confirmBar: this.container.querySelector('#combat-confirm-bar'),
      btnCancel: this.container.querySelector('#btn-combat-cancel'),
      btnConfirm: this.container.querySelector('#btn-combat-confirm'),
      resultBar: this.container.querySelector('#combat-result-bar'),
      resultTitle: this.container.querySelector('#combat-result-title'),
      resultSub: this.container.querySelector('#combat-result-sub'),
      btnNextRound: this.container.querySelector('#btn-combat-next-round'),
      btnRestartMatch: this.container.querySelector('#btn-combat-restart-match'),
    };
  }

  _bindEventsOnce() {
    if (this._bound) return;
    this._bound = true;

    this.container.addEventListener('click', (event) => {
      if (this.isInputLocked()) return;
      const now = performance.now();
      const ctrl = this.getActiveController();
      const snap = ctrl?.getSnapshot?.();
      if (!snap) return;

      const actionBtn = event.target.closest('button[data-combat-action]');
      if (actionBtn && !actionBtn.disabled) {
        const tapKey = actionBtn.dataset.combatAction;
        if (tapKey === this._lastActionTapKey && now - this._lastActionTapTs < 180) return;
        this._lastActionTapKey = tapKey;
        this._lastActionTapTs = now;
        const actorSlot = snap.online?.isOnline ? snap.online.localRole : snap.activeTurn;
        const res = ctrl.selectAction(actorSlot, tapKey);
        this.audio?.playSfx(res.ok ? 'uiClick' : 'uiError');
        return;
      }

      if (event.target.closest('#btn-combat-confirm')) {
        if (now - this._lastConfirmTapTs < 250) return;
        this._lastConfirmTapTs = now;
        Promise.resolve(ctrl.confirmAction()).then((res) => {
          this.audio?.playSfx(res?.ok ? 'uiStart' : 'uiError');
        });
        return;
      }

      if (event.target.closest('#btn-combat-cancel')) {
        const res = ctrl.cancelPendingAction();
        if (res.ok) this.audio?.playSfx('uiBack');
        return;
      }

      if (event.target.closest('#btn-combat-next-round')) {
        Promise.resolve(this.onNextRound()).then((res) => {
          if (res?.ok) this.audio?.playSfx('uiStart');
        });
        return;
      }

      if (event.target.closest('#btn-toggle-hide-preview')) {
        if (!snap.online?.isOnline && typeof this.onToggleHidePreview === 'function') {
          this.onToggleHidePreview();
          this.audio?.playSfx('uiClick');
        }
        return;
      }

      if (
        event.target.closest('#btn-combat-restart-match') ||
        event.target.closest('#btn-combat-restart-mini')
      ) {
        this.onRestartMatch();
        this.audio?.playSfx('uiStart');
      }
    });

    // Keyboard shortcuts when Arena & Combat tab are active (1-4 select, Enter confirm, Backspace/C cancel)
    document.addEventListener('keydown', (event) => {
      if (!this.isArenaActive?.() || this.isInputLocked()) return;
      if (this.container.hidden || this.container.closest('[hidden]')) return;

      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const ctrl = this.getActiveController();
      const snap = ctrl?.getSnapshot?.();
      if (!snap) return;

      if (snap.online?.isOnline && (!snap.online.isMyTurn || snap.online.isSubmitting || !snap.online.localConnected)) {
        return;
      }

      if (snap.phase === COMBAT_PHASES.ACTIVE_TURN) {
        const actorSlot = snap.online?.isOnline ? snap.online.localRole : snap.activeTurn;
        const matched = listCombatActions().find((a) => a.hotkey === event.key);
        if (matched) {
          event.preventDefault();
          const res = ctrl.selectAction(actorSlot, matched.id);
          this.audio?.playSfx(res.ok ? 'uiClick' : 'uiError');
          return;
        }

        if (event.key === 'Enter' && snap.pendingAction) {
          if (document.activeElement === this.elements.btnConfirm) return;
          event.preventDefault();
          Promise.resolve(ctrl.confirmAction()).then((res) => {
            this.audio?.playSfx(res?.ok ? 'uiStart' : 'uiError');
          });
          return;
        }

        if ((event.key === 'Backspace' || event.key.toLowerCase() === 'c') && snap.pendingAction) {
          event.preventDefault();
          const res = ctrl.cancelPendingAction();
          if (res.ok) this.audio?.playSfx('uiBack');
        }
      }
    });
  }

  setLanguage(lang) {
    this.lang = lang || 'en';
    const ctrl = this.getActiveController();
    const snap = ctrl?.getSnapshot?.() || this._lastSnap;
    if (snap) {
      this.sync(snap, snap.lastEvent || null);
    }
  }

  _getPlayerName(slot, snap = this._lastSnap) {
    if (snap?.online?.isOnline) {
      return slot === 'player1' ? snap.online.p1Name : snap.online.p2Name;
    }
    return t(this.lang, slot === 'player1' ? 'combat.p1Name' : 'combat.p2Name');
  }

  _getActionName(actionId) {
    const map = {
      [COMBAT_ACTIONS.SHOOT]: 'combat.actionShoot',
      [COMBAT_ACTIONS.RELOAD]: 'combat.actionReload',
      [COMBAT_ACTIONS.DEFEND]: 'combat.actionDefend',
      [COMBAT_ACTIONS.WAIT]: 'combat.actionWait',
    };
    return t(this.lang, map[actionId] || actionId);
  }

  _formatCombatMessage(snap, event) {
    const lang = this.lang;
    if (event?.type === 'ENDED_BY_AGREEMENT') {
      return t(lang, 'onlineMatch.endedByAgreementSub');
    }
    if (event?.type === 'VICTORY_CLAIMED') {
      return t(
        lang,
        snap.online?.localWon
          ? 'onlineMatch.victoryClaimedWinnerSub'
          : 'onlineMatch.victoryClaimedLoserSub'
      );
    }

    if (snap.online?.isOnline && snap.phase === COMBAT_PHASES.ACTIVE_TURN) {
      if (snap.online.isSubmitting) {
        return t(lang, 'onlineMatch.submitting');
      }
      if (!event || event.type === 'MATCH_STARTED' || event.type === 'ROUND_STARTED' || event.type === 'REMATCH_STARTED') {
        if (snap.online.isMyTurn) {
          return t(lang, 'onlineMatch.yourTurn');
        }
        return t(lang, 'onlineMatch.waitOpponent', {
          opponent: this._getPlayerName(snap.activeTurn, snap),
        });
      }
    }

    if (!event) {
      return t(lang, 'combat.msgStart', {
        round: snap.roundNumber,
        player: this._getPlayerName(snap.activeTurn, snap),
      });
    }

    const actorName = event.actor ? this._getPlayerName(event.actor, snap) : '';
    const targetName = event.target ? this._getPlayerName(event.target, snap) : '';

    if (event.type === 'ACTION_REJECTED') {
      if (event.reason === 'NO_AMMO') return t(lang, 'combat.errNoAmmo');
      if (event.reason === 'AMMO_FULL') return t(lang, 'combat.errAmmoFull');
      if (event.reason === 'NOT_YOUR_TURN') return t(lang, 'combat.errNotTurn');
      if (event.reason === 'ROUND_ENDED' || event.reason === 'PLAYER_DEFEATED') {
        return t(lang, 'combat.errRoundEnded');
      }
      return t(lang, 'combat.errInvalid');
    }

    if (event.type === 'ACTION_SELECTED') {
      if (!snap.online?.isOnline && this.isHideLocalPreview()) {
        return t(lang, 'combat.msgSelectedHidden', {
          player: actorName,
        });
      }
      return t(lang, 'combat.msgSelected', {
        player: actorName,
        action: this._getActionName(event.action),
      });
    }

    if (event.type === 'ACTION_CANCELLED') {
      return t(lang, 'combat.msgCancelled', { player: actorName });
    }

    if (event.type === 'ROUND_STARTED') {
      return t(lang, 'combat.msgStart', {
        round: event.roundNumber,
        player: this._getPlayerName(event.activeTurn),
      });
    }

    if (event.type === 'MATCH_RESTARTED') {
      return t(lang, 'combat.msgRestarted', {
        player: this._getPlayerName(event.activeTurn),
      });
    }

    if (event.type === 'ACTION_LOCKED') {
      const prefix = event.autoRandom ? t(lang, 'onlineMatch.autoActionPrefix') : '';
      return (
        prefix +
        t(lang, 'combat.msgActionLocked', {
          actor: actorName,
          next: this._getPlayerName(event.nextTurn, snap),
        })
      );
    }

    if (event.type === 'TURN_RESOLVED' || event.type === 'ACTION_RESOLVED') {
      const prefix = event.autoRandom ? t(lang, 'onlineMatch.autoActionPrefix') : '';
      if (event.matchWinner) {
        return (
          prefix +
          t(lang, 'combat.msgMatchWin', {
            winner: this._getPlayerName(event.matchWinner, snap),
            p1: snap.scores.player1,
            p2: snap.scores.player2,
          })
        );
      }
      if (event.roundWinner === 'draw' || event.outcome === 'DOUBLE_KO') {
        return prefix + t(lang, 'combat.msgDoubleKo', { round: event.roundNumber });
      }
      if (event.roundWinner) {
        return (
          prefix +
          t(lang, 'combat.msgRoundWin', {
            winner: this._getPlayerName(event.roundWinner, snap),
            round: event.roundNumber,
          })
        );
      }
      if (event.outcome === 'SHOT_CLASH') {
        return prefix + t(lang, 'combat.msgShotClash');
      }
      if (event.outcome === 'DOUBLE_HIT') {
        return prefix + t(lang, 'combat.msgDoubleHit', { dmg: event.damageDealt });
      }
      if (event.outcome === 'SHOT_HIT') {
        const targetAct = event.target === 'player1' ? event.p1Action : event.p2Action;
        return (
          prefix +
          t(lang, 'combat.msgShotHitSimultaneous', {
            actor: actorName,
            target: targetName,
            targetAction: this._getActionName(targetAct),
            dmg: event.damageDealt,
          })
        );
      }
      if (event.outcome === 'SHOT_BLOCKED') {
        return (
          prefix +
          t(lang, 'combat.msgShotBlocked', {
            actor: actorName,
            target: targetName,
          })
        );
      }
      if (event.outcome === 'SHOT_REDUCED') {
        return (
          prefix +
          t(lang, 'combat.msgShotReduced', {
            actor: actorName,
            target: targetName,
            dmg: event.damageDealt,
          })
        );
      }
      if (event.outcome === 'BOTH_RELOADED') {
        return prefix + t(lang, 'combat.msgBothReloaded');
      }
      if (event.p1Action && event.p2Action) {
        return (
          prefix +
          t(lang, 'combat.msgSimultaneousNoDmg', {
            p1Action: this._getActionName(event.p1Action),
            p2Action: this._getActionName(event.p2Action),
          })
        );
      }
    }

    return t(lang, 'combat.msgStart', {
      round: snap.roundNumber,
      player: this._getPlayerName(snap.activeTurn),
    });
  }

  _syncHudHearts(container, health, maxHealth) {
    if (!container) return;
    const hearts = container.querySelectorAll('.hud-heart-icon');
    hearts.forEach((img, index) => {
      img.hidden = index >= maxHealth;
      const filled = index < health;
      img.classList.toggle('is-empty', !filled);
      img.setAttribute('aria-hidden', 'true');
    });
    container.setAttribute('aria-label', `${health}/${maxHealth} HP`);
  }

  /**
   * Synchronize Arena Top HUD & Combat Dock with the latest authoritative combat state.
   */
  sync(snap, event = null) {
    if (!snap) return;
    this._lastSnap = snap;
    const ctrl = this.getActiveController();
    const lang = this.lang;
    const p1 = snap.players.player1;
    const p2 = snap.players.player2;
    const online = snap.online?.isOnline ? snap.online : null;
    const isLocked = this.isInputLocked();
    const isRoundActive = snap.phase === COMBAT_PHASES.ACTIVE_TURN;
    const canActNow = online
      ? isRoundActive && !isLocked && online.isMyTurn && !online.isSubmitting && online.localConnected
      : isRoundActive && !isLocked;
    const viewedSlot = online ? online.localRole : snap.activeTurn;
    const activePlayer = snap.players[viewedSlot];

    // 1. Top Arena HUD (Health, Ammo, Defend Guard, Active Turn Highlight, Round & BO3 Score)
    this._syncHudHearts(this.hud.p1Hearts, p1.health, p1.maxHealth);
    this._syncHudHearts(this.hud.p2Hearts, p2.health, p2.maxHealth);

    if (this.hud.p1Ammo) this.hud.p1Ammo.textContent = `${p1.ammo}/${p1.maxAmmo}`;
    if (this.hud.p2Ammo) this.hud.p2Ammo.textContent = `${p2.ammo}/${p2.maxAmmo}`;

    if (this.hud.p1Guard) this.hud.p1Guard.hidden = !p1.isDefending;
    if (this.hud.p2Guard) this.hud.p2Guard.hidden = !p2.isDefending;

    this.hud.p1Card?.classList.toggle('is-active-turn', isRoundActive && p1.isActiveTurn);
    this.hud.p2Card?.classList.toggle('is-active-turn', isRoundActive && p2.isActiveTurn);
    this.hud.p1Card?.classList.toggle('is-defeated', p1.isDefeated);
    this.hud.p2Card?.classList.toggle('is-defeated', p2.isDefeated);

    if (this.hud.roundBadge) {
      const isRealLife = snap.rules?.gameMode === 'REAL_LIFE';
      this.hud.roundBadge.textContent = isRealLife
        ? t(lang, 'mode.realLifeHud')
        : t(lang, 'combat.roundBadge', {
            round: snap.roundNumber,
            bo: snap.bestOfRounds,
          });
    }
    if (this.hud.scoreBadge) {
      this.hud.scoreBadge.textContent = `${snap.scores.player1} - ${snap.scores.player2}`;
    }

    // 2. Turn Pill & Provisional Tag
    if (this.elements.turnPill) {
      if (snap.phase === COMBAT_PHASES.MATCH_OVER) {
        this.elements.turnPill.textContent = t(lang, 'combat.matchOverPill');
        this.elements.turnPill.className = 'combat-turn-pill is-match-over';
      } else if (snap.phase === COMBAT_PHASES.ROUND_OVER) {
        this.elements.turnPill.textContent = t(lang, 'combat.roundOverPill', { round: snap.roundNumber });
        this.elements.turnPill.className = 'combat-turn-pill is-round-over';
      } else {
        this.elements.turnPill.textContent = t(
          lang,
          snap.activeTurn === 'player1' ? 'combat.p1TurnPill' : 'combat.p2TurnPill'
        );
        this.elements.turnPill.className = `combat-turn-pill ${
          snap.activeTurn === 'player1' ? 'is-p1' : 'is-p2'
        }`;
      }
    }

    // 2b. Synchronized 20s Turn Timer right beside Player Turn (Online mode only)
    if (this.elements.turnTimer) {
      const timerEl = this.elements.turnTimer;
      const showTimer = Boolean(online && online.status === 'ACTIVE');
      timerEl.hidden = !showTimer;
      if (showTimer) {
        timerEl.classList.remove('is-warn', 'is-danger', 'is-paused');
        if (online.isTimerPaused) {
          timerEl.textContent = t(lang, 'onlineMatch.timerPaused');
          timerEl.classList.add('is-paused');
        } else if (online.isTimerExpired) {
          timerEl.textContent = t(lang, 'onlineMatch.timerExpired');
          timerEl.classList.add('is-danger');
        } else {
          timerEl.textContent = `⏱ ${online.turnRemainingSec}s`;
          if (online.turnRemainingSec <= 5) timerEl.classList.add('is-danger');
          else if (online.turnRemainingSec <= 10) timerEl.classList.add('is-warn');
        }
      }
    }

    if (this.elements.provisionalTag) {
      this.elements.provisionalTag.textContent = t(lang, 'common.provisional');
    }

    const hidePreviewActive = !online && Boolean(this.isHideLocalPreview());
    if (this.elements.btnHidePreview) {
      this.elements.btnHidePreview.hidden = Boolean(online);
      this.elements.btnHidePreview.classList.toggle('is-active', hidePreviewActive);
      this.elements.btnHidePreview.setAttribute('aria-pressed', String(hidePreviewActive));
      this.elements.btnHidePreview.textContent = t(
        lang,
        hidePreviewActive ? 'combat.hidePreviewOn' : 'combat.hidePreviewOff'
      );
    }

    if (this.elements.btnRestartMini) {
      this.elements.btnRestartMini.hidden = Boolean(online);
      this.elements.btnRestartMini.textContent = t(lang, 'combat.restartShort');
    }

    // 3. Live Combat Message Banner
    if (this.elements.messageBanner) {
      this.elements.messageBanner.textContent = this._formatCombatMessage(snap, event);
      const isErr = event?.type === 'ACTION_REJECTED';
      const isHit =
        event?.outcome === 'SHOT_HIT' ||
        event?.outcome === 'SHOT_REDUCED' ||
        event?.outcome === 'DOUBLE_HIT' ||
        event?.outcome === 'DOUBLE_KO';
      const isWin = Boolean(
        (event?.roundWinner && event.roundWinner !== 'draw') || event?.matchWinner
      );
      this.elements.messageBanner.className =
        'combat-message-banner' +
        (isErr ? ' is-error' : isWin ? ' is-win' : isHit ? ' is-hit' : '');
    }

    // 4. Action Buttons (update labels, mirror for P2, highlight pending, disable when round over)
    listCombatActions().forEach((def) => {
      const btn = this.container.querySelector(`button[data-combat-action="${def.id}"]`);
      if (!btn) return;

      const labelEl = btn.querySelector('[data-combat-label]');
      const subEl = btn.querySelector('[data-combat-sub]');
      const imgEl = btn.querySelector('.combat-action-img');

      if (labelEl) labelEl.textContent = t(lang, def.labelKey);
      if (subEl) {
        if (def.id === COMBAT_ACTIONS.SHOOT && activePlayer.ammo < snap.rules.shootAmmoCost) {
          subEl.textContent = t(lang, 'combat.subNoAmmo');
        } else if (def.id === COMBAT_ACTIONS.RELOAD && activePlayer.ammo >= activePlayer.maxAmmo) {
          subEl.textContent = t(lang, 'combat.subAmmoFull');
        } else {
          subEl.textContent = t(lang, def.subKey);
        }
      }
      if (imgEl) {
        imgEl.classList.toggle('is-mirrored', viewedSlot === 'player2');
      }

      const check = ctrl.validateAction(viewedSlot, def.id);
      const isSelected = canActNow && snap.pendingAction === def.id;
      const showSelectedHighlight = isSelected && !hidePreviewActive;

      // Disable buttons during transitions, opponent's turn (online), or after round/match ends
      btn.disabled = !canActNow;
      btn.classList.toggle('is-pending', showSelectedHighlight);
      btn.classList.toggle('is-unavailable', canActNow && !check.ok);
      btn.setAttribute('aria-pressed', String(showSelectedHighlight));
    });

    // 5. Confirm / Cancel Bar vs Round/Match Result Bar
    if (this.elements.confirmBar) {
      this.elements.confirmBar.hidden = !isRoundActive;
    }
    if (this.elements.btnConfirm) {
      const submitting = Boolean(online?.isSubmitting);
      this.elements.btnConfirm.disabled = !canActNow || !snap.pendingAction || submitting;
      this.elements.btnConfirm.classList.toggle('is-busy', submitting);
      this.elements.btnConfirm.textContent = submitting
        ? t(lang, 'onlineMatch.submitting')
        : hidePreviewActive && snap.pendingAction
          ? t(lang, 'combat.confirmHiddenBtn')
          : t(lang, 'combat.confirmBtn');
    }
    if (this.elements.btnCancel) {
      this.elements.btnCancel.disabled = !canActNow || !snap.pendingAction;
      this.elements.btnCancel.textContent = t(lang, 'gesture.cancelBtn');
    }

    if (this.elements.resultBar) {
      this.elements.resultBar.hidden = isRoundActive;
      if (!isRoundActive) {
        const isMatch = snap.phase === COMBAT_PHASES.MATCH_OVER;
        const winnerSlot = isMatch ? snap.matchWinner : snap.roundWinner;
        const winnerName = this._getPlayerName(winnerSlot);

        if (this.elements.resultTitle) {
          this.elements.resultTitle.textContent = isMatch
            ? t(lang, 'combat.matchWinnerTitle', { winner: winnerName })
            : winnerSlot === 'draw'
              ? t(lang, 'combat.roundDrawTitle', { round: snap.roundNumber })
              : t(lang, 'combat.roundWinnerTitle', { winner: winnerName, round: snap.roundNumber });
        }
        if (this.elements.resultSub) {
          this.elements.resultSub.textContent = t(lang, 'combat.scoreSummary', {
            p1: snap.scores.player1,
            p2: snap.scores.player2,
            bo: snap.bestOfRounds,
          });
        }
        if (this.elements.btnNextRound) {
          this.elements.btnNextRound.hidden = isMatch;
          const guestBlocked = Boolean(online && !online.isHost);
          this.elements.btnNextRound.disabled = guestBlocked;
          this.elements.btnNextRound.textContent = guestBlocked
            ? t(lang, 'onlineMatch.waitHostNextRound')
            : t(lang, 'combat.nextRoundBtn');
        }
        if (this.elements.btnRestartMatch) {
          this.elements.btnRestartMatch.hidden = !isMatch || Boolean(online);
          this.elements.btnRestartMatch.textContent = t(lang, 'combat.restartMatchBtn');
        }
      }
    }
  }
}
