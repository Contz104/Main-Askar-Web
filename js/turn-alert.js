/**
 * MAIN ASKAR ONLINE — Bilingual Turn Voice Alert System (Phase 9.5)
 * Plays a free, zero-cost spoken voice alert when it becomes the local player's turn:
 *   - English: "Your Turn!"
 *   - Bahasa Melayu: "Giliran Awak!"
 *
 * Uses the browser's built-in Web Speech API (speechSynthesis) with graceful fallback
 * to an original chiptune audio notification if speech synthesis is unavailable.
 * Respects existing AudioManager mute & SFX volume settings and prevents duplicate alerts.
 */

export const TURN_ALERT_PHRASES = Object.freeze({
  en: 'Your Turn!',
  ms: 'Giliran Awak!',
});

export class TurnAlertManager {
  /**
   * @param {{
   *   audioManager: import('./audio.js').AudioManager,
   *   language?: 'en' | 'ms',
   * }} options
   */
  constructor({ audioManager, language = 'en' }) {
    this.audio = audioManager;
    this.language = language === 'ms' ? 'ms' : 'en';
    this._lastAlertedTurnKey = null;
    this._lastAlertRecord = null;
    this._alertCount = 0;
  }

  setLanguage(lang) {
    this.language = lang === 'ms' ? 'ms' : 'en';
  }

  getLanguage() {
    return this.language;
  }

  /**
   * Reset deduplication tracking when entering or reconnecting to a match,
   * so reconnecting on your own active turn still triggers the alert once.
   */
  resetSession() {
    this._lastAlertedTurnKey = null;
  }

  getLastAlert() {
    return this._lastAlertRecord ? { ...this._lastAlertRecord } : null;
  }

  getAlertCount() {
    return this._alertCount;
  }

  /**
   * Trigger a voice/sound turn alert ONLY if it is the local player's turn
   * and this exact turnKey has not already been alerted.
   *
   * @param {{ turnKey: string, isMyTurn: boolean }} params
   */
  notifyTurnIfNeeded({ turnKey, isMyTurn }) {
    if (!isMyTurn || !turnKey) {
      return { played: false, reason: 'NOT_LOCAL_TURN' };
    }

    if (this._lastAlertedTurnKey === turnKey) {
      return { played: false, reason: 'ALREADY_ALERTED' };
    }

    // Mark alerted immediately so rapid Firebase updates cannot double-fire
    this._lastAlertedTurnKey = turnKey;

    const effectiveVoice = this.audio?.getEffectiveVoiceVolume
      ? this.audio.getEffectiveVoiceVolume()
      : this.audio
        ? this.audio.sfxVolume
        : 0.85;

    if (this.audio?.isMuted?.() || effectiveVoice <= 0) {
      this._lastAlertRecord = {
        turnKey,
        lang: this.language,
        text: TURN_ALERT_PHRASES[this.language],
        method: 'muted',
        timestamp: Date.now(),
      };
      return { played: false, reason: 'MUTED', record: this._lastAlertRecord };
    }

    return this.playNow(turnKey);
  }

  /**
   * Immediately play the configured language alert (used by notifyTurnIfNeeded & settings preview).
   */
  playNow(turnKey = `preview-${Date.now()}`) {
    const lang = this.language;
    const text = TURN_ALERT_PHRASES[lang] || TURN_ALERT_PHRASES.en;
    const rawVoiceVol = this.audio?.getEffectiveVoiceVolume
      ? this.audio.getEffectiveVoiceVolume()
      : this.audio
        ? this.audio.sfxVolume
        : 0.85;
    const volume = Math.max(0.05, Math.min(1, rawVoiceVol));

    let method = 'fallback';
    const hasSpeech =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.SpeechSynthesisUtterance === 'function';

    if (hasSpeech) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new window.SpeechSynthesisUtterance(text);
        utterance.lang = lang === 'ms' ? 'ms-MY' : 'en-US';
        utterance.volume = volume;
        utterance.rate = 1.04;
        utterance.pitch = 1.05;

        const voices = window.speechSynthesis.getVoices?.() || [];
        if (voices.length > 0) {
          const preferred =
            lang === 'ms'
              ? voices.find((v) => /^ms\b/i.test(v.lang)) ||
                voices.find((v) => /^id\b/i.test(v.lang))
              : voices.find((v) => /^en-(US|GB)/i.test(v.lang)) ||
                voices.find((v) => /^en\b/i.test(v.lang));
          if (preferred) {
            utterance.voice = preferred;
          }
        }

        utterance.onerror = () => {
          this.audio?.playSfx('turnNotify');
        };

        window.speechSynthesis.speak(utterance);
        method = 'speech';
      } catch {
        this.audio?.playSfx('turnNotify');
        method = 'fallback';
      }
    } else {
      this.audio?.playSfx('turnNotify');
      method = 'fallback';
    }

    this._alertCount += 1;
    this._lastAlertRecord = {
      turnKey,
      lang,
      text,
      method,
      timestamp: Date.now(),
    };

    return { played: true, method, record: this._lastAlertRecord };
  }
}
