/**
 * TechPulse Studio — Deterministic 3D Perspective Stage Renderer (stage3d.js)
 * Pure deterministic seeded PRNG (mulberry32) with zero internal rAF loops.
 * Every pixel is a pure function of timeline time `t` so HyperFrames seeks identically.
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
    const particleCount = (options && options.particleCount) || 54;
    for (let i = 0; i < particleCount; i++) {
      particles.push({
        x: rng(),
        y: rng(),
        z: 0.25 + rng() * 0.95,
        radius: 1.2 + rng() * 5.6,
        speed: 0.018 + rng() * 0.05,
        drift: (rng() - 0.5) * 0.04,
        phase: rng() * Math.PI * 2,
        warm: rng() > 0.72,
      });
    }

    const rays = [];
    for (let i = 0; i < 5; i++) {
      rays.push({
        baseX: 0.14 + i * 0.18 + (rng() - 0.5) * 0.05,
        width: 0.09 + rng() * 0.08,
        angle: -0.34 + i * 0.16,
        speed: 0.18 + rng() * 0.22,
        phase: rng() * Math.PI * 2,
        alpha: 0.045 + rng() * 0.055,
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

      // 1. Deep obsidian sky gradient
      const bg = ctx.createRadialGradient(
        w * 0.5,
        h * 0.36,
        w * 0.02,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.78
      );
      bg.addColorStop(
        0,
        `rgba(${Math.round(accent.r * 0.18 + 12)}, ${Math.round(
          accent.g * 0.18 + 18
        )}, ${Math.round(accent.b * 0.22 + 30)}, 1)`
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
        const sway = Math.sin(time * ray.speed + ray.phase) * w * 0.06;
        const cx = ray.baseX * w + sway;
        const halfW = ray.width * w;
        const spread = ray.angle * h * 0.85;
        const alpha = ray.alpha * (0.85 + 0.35 * impact);

        const grad = ctx.createLinearGradient(cx, 0, cx + spread, horizonY + h * 0.1);
        grad.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
        grad.addColorStop(0.32, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha})`);
        grad.addColorStop(0.75, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha * 0.45})`);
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

      // 3. Orbital rings behind hero slot
      const ringCenterY = h * (h > w ? 0.38 : 0.44);
      const baseRadius = Math.min(w, h) * (h > w ? 0.34 : 0.36);
      ctx.save();
      ctx.translate(w * 0.5, ringCenterY);
      for (let r = 0; r < 3; r++) {
        const radius = baseRadius * (0.72 + r * 0.24);
        const rot = time * (r % 2 === 0 ? 0.18 : -0.13) + r * 0.9;
        ctx.save();
        ctx.rotate(rot);
        ctx.scale(1, 0.34 + r * 0.08);
        ctx.strokeStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.14 - r * 0.03 + impact * 0.12})`;
        ctx.lineWidth = r === 0 ? 2 : 1.25;
        ctx.setLineDash(r === 1 ? [14, 18] : []);
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      // 4. Rushing 3D perspective horizon grid
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, horizonY, w, h - horizonY);
      ctx.clip();

      const floorGrad = ctx.createLinearGradient(0, horizonY, 0, h);
      floorGrad.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.16 + impact * 0.12})`);
      floorGrad.addColorStop(0.28, 'rgba(8, 14, 26, 0.55)');
      floorGrad.addColorStop(1, 'rgba(2, 4, 9, 0.96)');
      ctx.fillStyle = floorGrad;
      ctx.fillRect(0, horizonY, w, h - horizonY);

      const vpX = w * 0.5 + Math.sin(time * 0.28) * w * 0.025;
      const linesV = 18;
      ctx.lineWidth = Math.max(1, w / 1280);
      for (let i = -linesV; i <= linesV; i++) {
        const spread = (i / linesV) * w * 1.45;
        const alpha = Math.max(0.03, 0.22 - Math.abs(i) / linesV * 0.18);
        ctx.strokeStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(vpX + spread * 0.03, horizonY);
        ctx.lineTo(vpX + spread, h + 10);
        ctx.stroke();
      }

      const speed = 0.55;
      const rows = 14;
      for (let i = 0; i < rows; i++) {
        const z = ((i / rows) + (time * speed) % (1 / rows));
        const depth = Math.pow(z, 2.35);
        const y = horizonY + depth * (h - horizonY);
        const alpha = 0.04 + depth * 0.28;
        ctx.strokeStyle = `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${alpha})`;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      ctx.restore();

      // 5. Glowing horizon seam
      const seam = ctx.createLinearGradient(w * 0.08, 0, w * 0.92, 0);
      seam.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
      seam.addColorStop(0.5, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.72 + impact * 0.25})`);
      seam.addColorStop(1, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
      ctx.fillStyle = seam;
      ctx.fillRect(0, horizonY - 1.5, w, 3);

      const seamHalo = ctx.createRadialGradient(
        w * 0.5,
        horizonY,
        4,
        w * 0.5,
        horizonY,
        w * 0.45
      );
      seamHalo.addColorStop(0, `rgba(${accent.r}, ${accent.g}, ${accent.b}, ${0.26 + impact * 0.22})`);
      seamHalo.addColorStop(1, `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0)`);
      ctx.fillStyle = seamHalo;
      ctx.fillRect(0, horizonY - h * 0.16, w, h * 0.32);

      // 6. Drifting depth bokeh particles
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const px = ((p.x + p.drift * time + Math.sin(time * 0.35 + p.phase) * 0.015) % 1 + 1) % 1;
        const py = ((p.y - p.speed * time) % 1 + 1) % 1;
        const twinkle = 0.45 + 0.55 * Math.sin(time * 1.9 + p.phase);
        const radius = p.radius * (w / 1280 + 0.35) * p.z * (1 + progress * 0.08);
        const x = px * w;
        const y = py * h;
        const alpha = (0.14 + 0.28 * twinkle) * p.z;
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
