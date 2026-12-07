/**
 * MAIN ASKAR ONLINE — Lightweight 16-Bit Pixel VFX Manager (Phase 10)
 *
 * Strictly visual-only (never alters combat state or writes to Firebase).
 * Uses a small fixed particle cap (MAX_PARTICLES = 72) and integer pixel rendering
 * for crisp 60fps performance on both desktop and Android mobile browsers.
 */

const MAX_PARTICLES = 72;
const MAX_POPUPS = 10;

export class VfxManager {
  constructor() {
    this.particles = [];
    this.popups = [];
    this.shakeMs = 0;
    this.shakeDurationMs = 1;
    this.shakeIntensity = 0;
    this.countdownWarning = false;
    this._confettiTimer = 0;
    this._victoryTarget = null;
  }

  clear() {
    this.particles.length = 0;
    this.popups.length = 0;
    this.shakeMs = 0;
    this.countdownWarning = false;
    this._victoryTarget = null;
  }

  setCountdownWarning(active) {
    this.countdownWarning = Boolean(active);
  }

  triggerScreenShake(intensity = 3, durationMs = 220) {
    this.shakeIntensity = Math.min(5, Math.max(1, intensity));
    this.shakeDurationMs = Math.max(80, durationMs);
    this.shakeMs = this.shakeDurationMs;
  }

  _pushParticle(p) {
    if (this.particles.length >= MAX_PARTICLES) {
      this.particles.shift();
    }
    this.particles.push(p);
  }

  _pushPopup(pop) {
    if (this.popups.length >= MAX_POPUPS) {
      this.popups.shift();
    }
    this.popups.push(pop);
  }

  spawnShootSparks(x, y, dir = 1) {
    const colors = ['#ffffff', '#ffe38f', '#f2c14e', '#ff9f43'];
    for (let i = 0; i < 8; i += 1) {
      const speed = 45 + Math.random() * 85;
      const spread = (Math.random() - 0.5) * 65;
      this._pushParticle({
        x,
        y,
        vx: dir * speed,
        vy: spread,
        gravity: 90,
        size: i % 3 === 0 ? 3 : 2,
        color: colors[i % colors.length],
        lifeMs: 240 + Math.random() * 140,
        maxLifeMs: 380,
      });
    }
  }

  spawnReloadSparks(x, y) {
    const colors = ['#ffe38f', '#f2c14e', '#a7f3d0'];
    for (let i = 0; i < 10; i += 1) {
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 34,
        y: y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 18,
        vy: -32 - Math.random() * 38,
        gravity: -10,
        size: i % 2 === 0 ? 3 : 2,
        color: colors[i % colors.length],
        lifeMs: 380 + Math.random() * 200,
        maxLifeMs: 580,
      });
    }
  }

  spawnShieldBlock(x, y, dir = 1) {
    const colors = ['#e0f2fe', '#60a5fa', '#ffe38f'];
    for (let i = 0; i < 12; i += 1) {
      const angle = (Math.random() - 0.5) * Math.PI;
      const speed = 40 + Math.random() * 75;
      this._pushParticle({
        x,
        y: y + (Math.random() - 0.5) * 26,
        vx: dir * Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 15,
        gravity: 110,
        size: i % 3 === 0 ? 3 : 2,
        color: colors[i % colors.length],
        lifeMs: 320 + Math.random() * 180,
        maxLifeMs: 500,
      });
    }
    this._pushPopup({
      text: 'BLOCKED!',
      x,
      y: y - 28,
      vy: -20,
      color: '#93c5fd',
      lifeMs: 700,
      maxLifeMs: 700,
    });
  }

  spawnHitImpact(x, y, damage = 1) {
    const colors = ['#ffffff', '#ff6b6b', '#f2c14e', '#d94848'];
    for (let i = 0; i < 16; i += 1) {
      const angle = (Math.PI * 2 * i) / 16 + (Math.random() - 0.5) * 0.3;
      const speed = 42 + Math.random() * 90;
      this._pushParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        gravity: 165,
        size: i % 4 === 0 ? 4 : 2,
        color: colors[i % colors.length],
        lifeMs: 340 + Math.random() * 200,
        maxLifeMs: 540,
      });
    }
    this.triggerScreenShake(3.2, 240);
    this._pushPopup({
      text: `-${damage} HP`,
      x,
      y: y - 28,
      vy: -26,
      color: '#ff8585',
      lifeMs: 780,
      maxLifeMs: 780,
    });
  }

  spawnVictoryConfetti(x, y, teamColor = '#f2c14e') {
    this._victoryTarget = { x, y, teamColor, remainingMs: 2200 };
    this._burstConfetti(x, y, teamColor, 18);
  }

  _burstConfetti(x, y, teamColor, count = 10) {
    const colors = ['#ffe38f', '#f2c14e', teamColor, '#7ee39b', '#ffffff'];
    for (let i = 0; i < count; i += 1) {
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 32,
        y: y - 42 + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 90,
        vy: -55 - Math.random() * 65,
        gravity: 135,
        size: i % 2 === 0 ? 3 : 2,
        color: colors[i % colors.length],
        lifeMs: 720 + Math.random() * 450,
        maxLifeMs: 1170,
      });
    }
  }

  spawnDefeatPuff(x, y) {
    const colors = ['#c7d2c9', '#8c9c90', '#f4f0dc'];
    for (let i = 0; i < 12; i += 1) {
      this._pushParticle({
        x: x + (Math.random() - 0.5) * 28,
        y: y - 4,
        vx: (Math.random() - 0.5) * 55,
        vy: -12 - Math.random() * 34,
        gravity: 50,
        size: i % 2 === 0 ? 4 : 3,
        color: colors[i % colors.length],
        lifeMs: 420 + Math.random() * 260,
        maxLifeMs: 680,
      });
    }
  }

  update(deltaMs) {
    const dtMs = Math.min(80, Math.max(0, Number(deltaMs) || 0));
    const dtSec = dtMs / 1000;

    if (this.shakeMs > 0) {
      this.shakeMs = Math.max(0, this.shakeMs - dtMs);
    }

    if (this._victoryTarget) {
      this._victoryTarget.remainingMs -= dtMs;
      this._confettiTimer += dtMs;
      if (this._confettiTimer >= 360 && this._victoryTarget.remainingMs > 0) {
        this._confettiTimer = 0;
        this._burstConfetti(this._victoryTarget.x, this._victoryTarget.y, this._victoryTarget.teamColor, 8);
      }
      if (this._victoryTarget.remainingMs <= 0) {
        this._victoryTarget = null;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.lifeMs -= dtMs;
      if (p.lifeMs <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dtSec;
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
    }

    for (let i = this.popups.length - 1; i >= 0; i -= 1) {
      const pop = this.popups[i];
      pop.lifeMs -= dtMs;
      if (pop.lifeMs <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y += pop.vy * dtSec;
    }
  }

  getShakeOffset() {
    if (this.shakeMs <= 0) return { x: 0, y: 0 };
    const ratio = this.shakeMs / Math.max(1, this.shakeDurationMs);
    const mag = this.shakeIntensity * ratio;
    return {
      x: Math.round((Math.random() * 2 - 1) * mag),
      y: Math.round((Math.random() * 2 - 1) * mag),
    };
  }

  render(ctx, logicalWidth, logicalHeight, elapsedMs = 0) {
    // 1. Crisp integer-aligned pixel particles
    if (this.particles.length > 0) {
      ctx.save();
      for (const p of this.particles) {
        const alpha = Math.max(0, Math.min(1, p.lifeMs / Math.max(1, p.maxLifeMs * 0.45)));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.restore();
    }

    // 2. Floating pixel combat popups (-1 HP / BLOCKED!)
    if (this.popups.length > 0) {
      ctx.save();
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const pop of this.popups) {
        const alpha = Math.max(0, Math.min(1, pop.lifeMs / Math.max(1, pop.maxLifeMs * 0.4)));
        ctx.globalAlpha = alpha;
        const px = Math.round(pop.x);
        const py = Math.round(pop.y);
        ctx.fillStyle = '#0c100d';
        ctx.fillText(pop.text, px + 1, py + 1);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, px, py);
      }
      ctx.restore();
    }

    // 3. Countdown Warning Edge Pulse (<= 5s remaining in Online Arena)
    if (this.countdownWarning) {
      const pulse = 0.22 + Math.abs(Math.sin(elapsedMs / 160)) * 0.34;
      ctx.save();
      ctx.strokeStyle = `rgba(255, 76, 76, ${pulse.toFixed(2)})`;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, logicalWidth - 6, logicalHeight - 6);
      ctx.restore();
    }
  }
}
