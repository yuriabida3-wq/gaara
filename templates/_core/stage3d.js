/**
 * TechPulse Studio — Deterministic 3D Perspective Stage Renderer v3 (stage3d.js)
 * Pure deterministic seeded PRNG (mulberry32) with zero internal rAF loops.
 * Every pixel is a pure function of timeline time `t` so HyperFrames seeks identically.
 * v3 adds: 120 BPM harmonic pulse rings (matching templates/music/bed.mp3),
 * subtle anamorphic light sweep, and floating horizon data ticks.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TechPulseStage3D = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const clean = (hex || '#22d3ee').replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean.padEnd(6, '0').slice(0, 6);
    const n = parseInt(full, 16);
    return {
      r: (n >> 16) & 255,
      g: (n >> 8) & 255,
      b: n & 255,
    };
  }

  function create(canvas, options) {
    const ctx = canvas.getContext('2d');
    const seed = (options && options.seed) || 20261231;
    const rng = mulberry32(seed);

    const particles = [];
    const particleCount = (options && options.particleCount) || 64;
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        x: rng(),
        y: rng(),
        z: 0.25 + rng() * 0.95,
        radius: 1.2 + rng() * 5.6,
        speed: 0.018 + rng() * 0.055,
        drift: (rng() - 0.5) * 0.04,
        phase: rng() * Math.PI * 2,
        warm: rng() > 0.72,
      });
    }

    const rays = [];
    for (let i = 0; i < 6; i++) {
      rays.push({
        baseX: 0.1 + i * 0.16 + (rng() - 0.5) * 0.05,
        width: 0.08 + rng() * 0.08,
        angle: -0.36 + i * 0.15,
        speed: 0.18 + rng() * 0.22,
        phase: rng() * Math.PI * 2,
        alpha: 0.04 + rng() * 0.055,
      });
    }

    const ticks = [];
    for (let i = 0; i < 18; i++) {
      ticks.push({
        x: rng(),
        speed: 0.06 + rng() * 0.09,
        len: 10 + rng() * 24,
        alpha: 0.08 + rng() * 0.16,
      });
    }

    function render(t, duration, accentHex, impactPower) {
      const w = canvas.width;
      const h = canvas.height;
      if (!w || !h || !ctx) return;

      const time = Number.isFinite(t) ? t : 0;
      const dur = Math.max(duration || 6, 0.5);
      const progress = Math.max(0, Math.min(1, time / dur));
      const accent = hexToRgb(accentHex || '#22d3ee');
      const impact = Math.max(0, Math.min(1, impactPower || 0));

      // Subtle 120 BPM harmonic beat envelope synced to templates/music/bed.mp3
      const beatPhase = (time * 2.0) % 1.0;
      const beatPulse = Math.pow(Math.max(0, 1.0 - beatPhase * 2.4), 2.0);
      const energy = Math.min(1, impact * 0.85 + beatPulse * 0.22);

      // 1. Deep obsidian sky gradient
      const bg = ctx.createRadialGradient(
        w * 0.5,
        h * 0.35,
        w * 0.02,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.8
      );
      bg.addColorStop(
        0,
        `rgba(${Math.round(accent.r * (0.18 + energy * 0.08) + 10)}, ${Math.round(
          accent.g * (0.18 + energy * 0.08) + 16
        )}, ${Math.round(accent.b * (0.22 + energy * 0.09) + 28)}, 1)`
      );
      bg.addColorStop(0.55, '#060a13');
      bg.addColorStop(1, '#020409');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 2. Volumetric sweeping God rays
      const horizonY = h * (h > w ? 0.62 : 0.66);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < rays.length; i++) {
        const ray = rays[i];
        const sway = Math.sin(time * ray.speed + ray.phase) * w * 0.065;
        const cx = ray.baseX * w + sway;
        const halfW = ray.width * w;
        const spread = ray.angle * h * 0.85;
        const alpha = ray.alpha * (0.85 + 0.4 * energy);

        const grad = ctx.createLinearGradient(cx, 0, cx + spread, horizonY + h * 0.12);
        grad.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
        grad.addColorStop(0.32, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha})`);
        grad.addColorStop(0.76, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha * 0.45})`);
        grad.addColorStop(1, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);

        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx - halfW * 0.35, -20);
        ctx.lineTo(cx + halfW * 0.35, -20);
        ctx.lineTo(cx + spread + halfW * 1.45, horizonY + h * 0.16);
        ctx.lineTo(cx + spread - halfW * 1.45, horizonY + h * 0.16);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      // 3. Orbital rings + expanding beat sonar wave behind hero slot
      const ringCenterY = h * (h > w ? 0.38 : 0.44);
      const baseRadius = Math.min(w, h) * (h > w ? 0.34 : 0.36);
      ctx.save();
      ctx.translate(w * 0.5, ringCenterY);
      for (let r = 0; r < 3; r++) {
        const radius = baseRadius * (0.72 + r * 0.24) * (1 + beatPulse * 0.025);
        const rot = time * (r % 2 === 0 ? 0.2 : -0.14) + r * 0.9;
        ctx.save();
        ctx.rotate(rot);
        ctx.scale(1, 0.34 + r * 0.08);
        ctx.strokeStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.15 - r * 0.03 + energy * 0.14})`;
        ctx.lineWidth = r === 0 ? 2.2 : 1.3;
        ctx.setLineDash(r === 1 ? [14, 18] : []);
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Deterministic sonar ring expanding from center on scene impact
      if (time < 1.35) {
        const waveP = time / 1.35;
        const ease = 1 - Math.pow(1 - waveP, 3);
        ctx.strokeStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${(1 - waveP) * 0.38})`;
        ctx.lineWidth = 2.5 * (1 - waveP) + 0.5;
        ctx.beginPath();
        ctx.arc(0, 0, baseRadius * (0.25 + ease * 1.45), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Rushing 3D perspective horizon grid
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, w, h - horizonY);
      ctx.clip();

      const floorGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      floorGrad.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.17 + energy * 0.14})`);
      floorGrad.addColorStop(0.28, 'rgba(8, 14, 26, 0.55)');
      floorGrad.addColorStop(1, 'rgba(2, 4, 9, 0.96)');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      const vpX = w * 0.5 + Math.sin(time * 0.28) * w * 0.025;
      const linesV = 18;
      ctx.lineWidth = Math.max(1, w / 1280);
      for (let i = -linesV; i <= linesV; i++) {
        const spread = (i / linesV) * w * 1.45;
        const alpha = Math.max(0.03, 0.22 - (Math.abs(i) / linesV) * 0.18);
        ctx.strokeStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(vpX + spread * 0.03, horizonY);
        ctx.lineTo(vpX + spread, h + 10);
        ctx.stroke();
      }

      const speed = 0.58;
      const rows = 14;
      for (let i = 0; i < rows; i++) {
        const z = i / rows + ((time * speed) % (1 / rows));
        const depth = Math.pow(z, 2.35);
        const y = horizonY + depth * (h - horizonY);
        const alpha = 0.04 + depth * 0.3;
        ctx.strokeStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.restore();

      // 5. Glowing horizon seam + scrolling telemetry ticks
      const seam = ctx.createLinearGradient(w * 0.06, 0, w * 0.94, 0);
      seam.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
      seam.addColorStop(0.5, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.75 + energy * 0.24})`);
      seam.addColorStop(1, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
      ctx.fillStyle = seam;
      ctx.fillRect(0, horizonY - 1.5, w, 3);

      for (let i = 0; i < ticks.length; i++) {
        const tk = ticks[i];
        const x = (((tk.x + tk.speed * time) % 1) + 1) % 1;
        ctx.fillStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${tk.alpha * (0.7 + beatPulse * 0.6)})`;
        ctx.fillRect(x * w, horizonY - 3, tk.len * (w / 1280), 2);
      }

      const seamHalo = ctx.createRadialGradient(w * 0.5, horizonY, 4, w * 0.5, horizonY, w * 0.48);
      seamHalo.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.26 + energy * 0.24})`);
      seamHalo.addColorStop(1, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
      ctx.fillStyle = seamHalo;
      ctx.fillRect(0, horizonY - h * 0.16, w, h * 0.32);

      // 6. Subtle diagonal anamorphic light sweep across stage
      const sweepPos = ((time / Math.max(4.5, dur * 0.9)) % 1) * 1.6 - 0.3;
      const sx = sweepPos * w;
      const sweepW = w * 0.18;
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const swGrad = ctx.createLinearGradient(sx - sweepW, 0, sx + sweepW, h * 0.45);
      swGrad.addColorStop(0, 'rgba(255,255,255,0)');
      swGrad.addColorStop(0.5, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.045)`);
      swGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = swGrad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // 7. Drifting depth bokeh particles
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const px = (((p.x + p.drift * time + Math.sin(time * 0.35 + p.phase) * 0.015) % 1) + 1) % 1;
        const py = (((p.y - p.speed * time) % 1) + 1) % 1;
        const twinkle = 0.45 + 0.55 * Math.sin(time * 1.9 + p.phase);
        const radius = p.radius * (w / 1280 + 0.35) * p.z * (1 + progress * 0.08 + beatPulse * 0.04);
        const x = px * w;
        const y = py * h;
        const alpha = (0.14 + 0.3 * twinkle) * p.z;
        const col = p.warm
          ? `rgba(255, 255, 255, ${alpha})`
          : `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha})`;

        const pGrad = ctx.createRadialGradient(x, y, 0, x, y, radius * 2.2);
        pGrad.addColorStop(0, col);
        pGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pGrad;
        ctx.beginPath();
        ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    return { render };
  }

  return { create, mulberry32 };
});
