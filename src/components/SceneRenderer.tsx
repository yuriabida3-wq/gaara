import React from 'react';
import {
  ACCENT_PALETTES,
  type AccentTheme,
  type EpisodeScene,
} from '../types/episode.ts';
import { clamp01, easeInOutCubic, easeOutBack, easeOutExpo } from '../lib/stageEngine.ts';
import { sanitizeUrl } from '../lib/validate.ts';

interface SceneRendererProps {
  scene: EpisodeScene;
  localTime: number;
  duration: number;
  accent: AccentTheme;
  isVertical: boolean;
}

function renderHighlighted(text: string, phrase: string | undefined, colorHex: string, progress: number) {
  if (!phrase?.trim()) return text;
  const idx = text.toLowerCase().indexOf(phrase.toLowerCase());
  if (idx === -1) return text;
  const sweep = easeOutExpo(clamp01((progress - 0.16) / 0.28));
  return (
    <>
      {text.slice(0, idx)}
      <span
        style={{
          backgroundImage: `linear-gradient(90deg, ${colorHex}42 0%, ${colorHex}42 100%)`,
          backgroundSize: `${sweep * 100}% 100%`,
          backgroundRepeat: 'no-repeat',
          boxShadow: `inset 0 -3px 0 ${colorHex}`,
          padding: '0 6px',
          borderRadius: 4,
          color: '#ffffff',
        }}
      >
        {text.slice(idx, idx + phrase.length)}
      </span>
      {text.slice(idx + phrase.length)}
    </>
  );
}

export const SceneRenderer: React.FC<SceneRendererProps> = ({
  scene,
  localTime,
  duration,
  accent,
  isVertical,
}) => {
  const pal = ACCENT_PALETTES[accent];
  const d = scene.data;
  const p = clamp01(localTime / Math.max(duration, 0.2));
  const enterFast = easeOutExpo(clamp01(localTime / 0.48));
  const enterMid = easeOutExpo(clamp01((localTime - 0.08) / 0.65));
  const slamScale = 1 + (1 - easeOutBack(clamp01(localTime / 0.52))) * 0.08;
  const sweepX = -115 + easeInOutCubic(clamp01((localTime - 0.25) / Math.min(1.6, duration * 0.55))) * 235;
  const padX = isVertical ? 72 : 112;

  const eyebrowEl = d.eyebrow ? (
    <div
      className="font-mono-num"
      style={{
        fontSize: isVertical ? 22 : 20,
        fontWeight: 600,
        letterSpacing: '0.18em',
        textTransform: 'uppercase',
        color: pal.hex,
        marginBottom: 20,
        opacity: 0.7 + enterFast * 0.3,
        transform: `translateY(${(1 - enterFast) * 14}px)`,
      }}
    >
      {d.eyebrow}
    </div>
  ) : null;

  const specular = (
    <div
      className="tp-specular-sweep"
      style={{
        position: 'absolute',
        inset: '-25%',
        pointerEvents: 'none',
        transform: `translateX(${sweepX}%)`,
      }}
    />
  );

  switch (scene.type) {
    case 'hook_slam':
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
          }}
        >
          {eyebrowEl}
          <h1
            className="font-display"
            style={{
              fontSize: isVertical ? 116 : 144,
              lineHeight: 0.94,
              textTransform: 'uppercase',
              color: '#ffffff',
              maxWidth: isVertical ? 940 : 1540,
              textShadow: `0 16px 48px rgba(0,0,0,0.88), 0 0 40px ${pal.hex}55`,
              transform: `scale(${slamScale})`,
              opacity: 0.92 + enterFast * 0.08,
            }}
          >
            {d.headline}
          </h1>
          {d.subline && (
            <p
              style={{
                marginTop: 28,
                fontSize: isVertical ? 32 : 30,
                color: '#cbd5e1',
                maxWidth: isVertical ? 880 : 1180,
                lineHeight: 1.36,
                opacity: 0.35 + enterMid * 0.65,
                transform: `translateY(${(1 - enterMid) * 28}px)`,
              }}
            >
              {d.subline}
            </p>
          )}
          {d.stakes && (
            <div
              className="tp-stage-card font-mono-num"
              style={{
                position: 'relative',
                overflow: 'hidden',
                marginTop: 36,
                padding: '20px 36px',
                borderRadius: 16,
                borderColor: `${pal.hex}77`,
                fontSize: isVertical ? 23 : 21,
                color: pal.hex,
                opacity: 0.35 + enterMid * 0.65,
                transform: `translateY(${(1 - enterMid) * 32}px)`,
              }}
            >
              {specular}
              {d.stakes}
            </div>
          )}
        </div>
      );

    case 'vs_battle': {
      const L = d.left ?? {
        name: 'LEFT',
        subtitle: 'Contender A',
        metric_label: 'SCORE',
        value: 0,
        max_value: 100,
        unit: 'pts',
      };
      const R = d.right ?? {
        name: 'RIGHT',
        subtitle: 'Contender B',
        metric_label: 'SCORE',
        value: 0,
        max_value: 100,
        unit: 'pts',
      };
      const barP = easeOutExpo(clamp01((localTime - 0.14) / 1.15));
      const tiltL = 20 * (1 - enterMid) + 4;
      const tiltR = -20 * (1 - enterMid) - 4;
      const renderContender = (c: typeof L, side: 'L' | 'R') => {
        const pct = Math.min(100, (c.value / Math.max(c.max_value || 1, 1)) * 100) * barP;
        const rot = side === 'L' ? tiltL : tiltR;
        const shiftX = (side === 'L' ? -1 : 1) * (1 - enterMid) * 60;
        const animVal = Math.round(c.value * barP);
        return (
          <div
            className="tp-stage-card"
            style={{
              position: 'relative',
              overflow: 'hidden',
              flex: 1,
              padding: isVertical ? 36 : 44,
              borderRadius: 22,
              borderColor: c.winner ? pal.hex : 'rgba(255,255,255,0.14)',
              boxShadow: c.winner
                ? `0 0 60px ${pal.hex}36, 0 28px 70px rgba(0,0,0,0.72)`
                : undefined,
              transform: `translateX(${shiftX}px) rotateY(${rot}deg)`,
              opacity: 0.4 + enterMid * 0.6,
            }}
          >
            {specular}
            <div
              className="font-mono-num"
              style={{
                fontSize: 18,
                color: c.winner ? pal.hex : '#94a3b8',
                marginBottom: 10,
                letterSpacing: '0.12em',
              }}
            >
              {c.winner ? 'WINNER · LEADER' : 'CONTENDER'}
            </div>
            <div className="font-display" style={{ fontSize: isVertical ? 54 : 60, color: '#fff' }}>
              {c.name}
            </div>
            <div style={{ fontSize: isVertical ? 22 : 20, color: '#94a3b8', marginTop: 6 }}>
              {c.subtitle}
            </div>
            <div style={{ marginTop: 28, display: 'flex', alignItems: 'baseline', gap: 12 }}>
              <span
                className="font-mono-num"
                style={{
                  fontSize: isVertical ? 68 : 78,
                  fontWeight: 700,
                  color: c.winner ? pal.hex : '#e2e8f0',
                }}
              >
                {animVal}
              </span>
              <span className="font-mono-num" style={{ fontSize: 24, color: '#94a3b8' }}>
                {c.unit}
              </span>
            </div>
            <div
              style={{
                marginTop: 18,
                height: 16,
                borderRadius: 999,
                background: 'rgba(255,255,255,0.1)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${pct}%`,
                  borderRadius: 999,
                  background: c.winner
                    ? `linear-gradient(90deg, ${pal.secondary}, ${pal.hex})`
                    : 'rgba(148,163,184,0.65)',
                }}
              />
            </div>
            <div
              className="font-mono-num"
              style={{ marginTop: 12, fontSize: 16, color: '#94a3b8' }}
            >
              {c.metric_label}
            </div>
          </div>
        );
      };

      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {eyebrowEl}
          <h2
            className="font-display"
            style={{
              fontSize: isVertical ? 88 : 104,
              color: '#fff',
              textTransform: 'uppercase',
              marginBottom: 38,
              textAlign: 'center',
            }}
          >
            {d.headline}
          </h2>
          <div
            style={{
              width: '100%',
              maxWidth: isVertical ? 920 : 1540,
              display: 'flex',
              flexDirection: isVertical ? 'column' : 'row',
              gap: 32,
              perspective: 1200,
            }}
          >
            {renderContender(L, 'L')}
            {renderContender(R, 'R')}
          </div>
          {d.verdict && (
            <div
              className="font-mono-num"
              style={{
                marginTop: 28,
                fontSize: isVertical ? 24 : 22,
                color: pal.hex,
                letterSpacing: '0.08em',
                opacity: enterMid,
              }}
            >
              {d.verdict}
            </div>
          )}
        </div>
      );
    }

    case 'big_stat': {
      const targetVal = Number(d.stat_value ?? 0);
      const dec = Number(d.stat_decimals ?? 0);
      const pctTarget = Math.max(0, Math.min(100, Number(d.ring_percent ?? targetVal)));
      const ringP = easeOutExpo(clamp01((localTime - 0.06) / 1.25));
      const r = 190;
      const circ = 2 * Math.PI * r;
      const offset = circ * (1 - (pctTarget / 100) * ringP);
      const shownVal = (targetVal * ringP).toFixed(dec);

      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
          }}
        >
          {eyebrowEl}
          <h2
            className="font-display"
            style={{
              fontSize: isVertical ? 76 : 84,
              color: '#fff',
              textTransform: 'uppercase',
              marginBottom: 26,
            }}
          >
            {d.headline}
          </h2>
          <div
            style={{
              position: 'relative',
              width: 440,
              height: 440,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <svg
              width={440}
              height={440}
              viewBox="0 0 440 440"
              style={{ transform: `rotate(${-90 + localTime * 12}deg)` }}
            >
              <circle
                cx="220"
                cy="220"
                r={r}
                fill="none"
                stroke="rgba(255,255,255,0.1)"
                strokeWidth="18"
              />
              <circle
                cx="220"
                cy="220"
                r={r}
                fill="none"
                stroke={pal.hex}
                strokeWidth="18"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={offset}
                style={{ filter: `drop-shadow(0 0 18px ${pal.hex})` }}
              />
            </svg>
            <div
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <div
                className="font-mono-num"
                style={{
                  fontSize: 112,
                  fontWeight: 700,
                  color: '#fff',
                  lineHeight: 1,
                  textShadow: `0 0 42px ${pal.hex}88`,
                }}
              >
                {d.stat_prefix || ''}
                {shownVal}
                {d.stat_suffix || ''}
              </div>
              {d.delta && (
                <div
                  className="font-mono-num"
                  style={{ marginTop: 16, fontSize: 21, color: pal.hex }}
                >
                  {d.delta}
                </div>
              )}
            </div>
          </div>
          {d.stat_label && (
            <p
              style={{
                marginTop: 22,
                fontSize: 29,
                color: '#e2e8f0',
                maxWidth: 960,
              }}
            >
              {d.stat_label}
            </p>
          )}
          {d.subline && (
            <p style={{ marginTop: 12, fontSize: 23, color: '#94a3b8', maxWidth: 960 }}>
              {d.subline}
            </p>
          )}
        </div>
      );
    }

    case 'bench_race': {
      const rows = Array.isArray(d.rows) ? d.rows : [];
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {eyebrowEl}
          <h2
            className="font-display"
            style={{
              fontSize: isVertical ? 84 : 100,
              color: '#fff',
              textTransform: 'uppercase',
              marginBottom: 12,
              textAlign: 'center',
            }}
          >
            {d.headline}
          </h2>
          {d.subline && (
            <p style={{ fontSize: 24, color: '#94a3b8', marginBottom: 34, textAlign: 'center' }}>
              {d.subline}
            </p>
          )}
          <div
            className="tp-stage-card"
            style={{
              position: 'relative',
              overflow: 'hidden',
              width: '100%',
              maxWidth: isVertical ? 920 : 1480,
              padding: '42px 46px',
              borderRadius: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 30,
            }}
          >
            {specular}
            {rows.map((row, i) => {
              const rp = easeOutExpo(clamp01((localTime - (0.14 + i * 0.14)) / 1.05));
              const pct = Math.min(100, (row.value / Math.max(row.max_value || 100, 1)) * 100) * rp;
              return (
                <div key={`${row.label}-${i}`}>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'baseline',
                      marginBottom: 10,
                    }}
                  >
                    <span
                      style={{
                        fontSize: isVertical ? 26 : 25,
                        fontWeight: 700,
                        color: row.highlight ? '#fff' : '#cbd5e1',
                      }}
                    >
                      {row.label}
                      {row.note && (
                        <span
                          className="font-mono-num"
                          style={{
                            fontSize: 17,
                            color: row.highlight ? pal.hex : '#64748b',
                            marginLeft: 12,
                          }}
                        >
                          · {row.note}
                        </span>
                      )}
                    </span>
                    <span
                      className="font-mono-num"
                      style={{
                        fontSize: 28,
                        fontWeight: 700,
                        color: row.highlight ? pal.hex : '#e2e8f0',
                      }}
                    >
                      {Math.round(row.value * rp)} {row.unit}
                    </span>
                  </div>
                  <div
                    style={{
                      height: 22,
                      borderRadius: 999,
                      background: 'rgba(255,255,255,0.08)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${pct}%`,
                        borderRadius: 999,
                        background: row.highlight
                          ? `linear-gradient(90deg, ${pal.secondary}, ${pal.hex})`
                          : 'rgba(148,163,184,0.52)',
                        boxShadow: row.highlight ? `0 0 24px ${pal.hex}77` : 'none',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case 'headline_zoom': {
      const tilt = -1.4 + p * 2.0;
      const scale = 0.96 + p * 0.06;
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {eyebrowEl}
          <article
            style={{
              width: '100%',
              maxWidth: isVertical ? 920 : 1320,
              padding: isVertical ? 50 : '58px 70px',
              borderRadius: 22,
              background: 'linear-gradient(155deg, #f8fafc 0%, #e2e8f0 100%)',
              color: '#0f172a',
              boxShadow: `0 36px 80px rgba(0,0,0,0.72), 0 0 40px ${pal.hex}28`,
              transform: `scale(${scale}) rotate(${tilt}deg)`,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '2px solid rgba(15,23,42,0.14)',
                paddingBottom: 18,
                marginBottom: 28,
              }}
            >
              <span
                className="font-mono-num"
                style={{ fontSize: 20, fontWeight: 700, letterSpacing: '0.08em' }}
              >
                {d.publication || 'PRESS SOURCE'}
              </span>
              <span className="font-mono-num" style={{ fontSize: 18, color: '#475569' }}>
                {d.article_date || ''}
              </span>
            </div>
            <h2
              style={{
                fontWeight: 800,
                fontSize: isVertical ? 52 : 58,
                lineHeight: 1.09,
                color: '#020617',
                marginBottom: 24,
              }}
            >
              {d.headline}
            </h2>
            <p
              style={{
                fontSize: isVertical ? 30 : 28,
                lineHeight: 1.48,
                color: '#1e293b',
              }}
            >
              {renderHighlighted(d.excerpt || '', d.highlight_phrase, pal.hex, p)}
            </p>
          </article>
        </div>
      );
    }

    case 'terminal_demo': {
      const lines = Array.isArray(d.terminal_lines) ? d.terminal_lines : [];
      const cmd = d.prompt_cmd || 'bench run';
      const typedChars = Math.min(cmd.length, Math.floor(Math.max(localTime, 0.1) * 44));
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {eyebrowEl}
          <h2
            className="font-display"
            style={{
              fontSize: isVertical ? 76 : 86,
              color: '#fff',
              textTransform: 'uppercase',
              marginBottom: 28,
              textAlign: 'center',
            }}
          >
            {d.headline}
          </h2>
          <div
            className="tp-stage-card"
            style={{
              width: '100%',
              maxWidth: isVertical ? 920 : 1420,
              borderRadius: 20,
              background: 'rgba(4, 7, 14, 0.96)',
              borderColor: `${pal.hex}66`,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '18px 28px',
                borderBottom: '1px solid rgba(255,255,255,0.1)',
                background: 'rgba(255,255,255,0.03)',
              }}
            >
              <span className="font-mono-num" style={{ fontSize: 18, color: '#94a3b8' }}>
                techpulse@lab — zsh
              </span>
              {d.output_badge && (
                <span
                  className="font-mono-num"
                  style={{ fontSize: 18, fontWeight: 700, color: pal.hex }}
                >
                  {d.output_badge}
                </span>
              )}
            </div>
            <div
              className="font-mono-num"
              style={{
                padding: '32px 34px',
                fontSize: isVertical ? 24 : 25,
                lineHeight: 1.72,
              }}
            >
              <div style={{ color: pal.hex, marginBottom: 14 }}>
                $ {cmd.slice(0, typedChars)}
                <span style={{ opacity: Math.floor(localTime * 3) % 2 === 0 ? 1 : 0 }}>_</span>
              </div>
              {lines.map((line, idx) => {
                const lineP = easeOutExpo(clamp01((localTime - (0.55 + idx * 0.55)) / 0.35));
                return (
                  <div
                    key={idx}
                    style={{
                      color: idx === lines.length - 1 ? '#ffffff' : '#dbe7f8',
                      opacity: lineP,
                      transform: `translateX(${(1 - lineP) * -14}px)`,
                    }}
                  >
                    {line}
                  </div>
                );
              })}
            </div>
          </div>
          {d.caveat && (
            <div
              className="tp-stage-card"
              style={{
                marginTop: 26,
                padding: '18px 28px',
                borderRadius: 14,
                maxWidth: isVertical ? 920 : 1280,
                borderColor: `${pal.hex}66`,
                fontSize: isVertical ? 24 : 22,
                color: '#dbe7f8',
                lineHeight: 1.4,
                opacity: 0.5 + enterMid * 0.5,
              }}
            >
              <strong
                className="font-mono-num"
                style={{ color: pal.hex, marginRight: 10 }}
              >
                CATCH:
              </strong>
              {d.caveat}
            </div>
          )}
        </div>
      );
    }

    case 'tweet_card':
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {eyebrowEl}
          <div
            className="tp-stage-card"
            style={{
              position: 'relative',
              overflow: 'hidden',
              width: '100%',
              maxWidth: isVertical ? 920 : 1280,
              padding: isVertical ? 48 : '56px 64px',
              borderRadius: 24,
              transform: `translateY(${(1 - enterMid) * 28}px)`,
            }}
          >
            {specular}
            <div style={{ display: 'flex', alignItems: 'center', gap: 22, marginBottom: 28 }}>
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 999,
                  background: `linear-gradient(135deg, ${pal.secondary}, ${pal.hex})`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 30,
                  fontWeight: 800,
                  color: '#04060b',
                }}
              >
                {(d.display_name || 'T').slice(0, 1)}
              </div>
              <div>
                <div style={{ fontSize: 30, fontWeight: 700, color: '#fff' }}>
                  {d.display_name || 'Field Engineer'}
                </div>
                <div className="font-mono-num" style={{ fontSize: 20, color: '#94a3b8' }}>
                  {d.handle || '@analyst'} · {d.post_date || ''}
                </div>
              </div>
            </div>
            <p
              style={{
                fontSize: isVertical ? 36 : 38,
                lineHeight: 1.4,
                color: '#f1f5f9',
                fontWeight: 500,
              }}
            >
              “{renderHighlighted(d.quote || d.headline, d.highlight_words, pal.hex, p)}”
            </p>
          </div>
        </div>
      );

    case 'evidence_pan': {
      const safeSrc = sanitizeUrl(d.image_url);
      const cx = Math.max(10, Math.min(90, Number(d.callout_x ?? 68)));
      const cy = Math.max(10, Math.min(90, Number(d.callout_y ?? 44)));
      const panScale = 1 + easeInOutCubic(p) * 0.2;
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {eyebrowEl}
          <h2
            className="font-display"
            style={{
              fontSize: isVertical ? 76 : 82,
              color: '#fff',
              textTransform: 'uppercase',
              marginBottom: 26,
              textAlign: 'center',
            }}
          >
            {d.headline}
          </h2>
          <div
            className="tp-stage-card"
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: isVertical ? 920 : 1380,
              height: isVertical ? 680 : 540,
              borderRadius: 22,
              overflow: 'hidden',
              background: '#070d18',
            }}
          >
            <div
              style={{
                position: 'relative',
                width: '100%',
                height: '100%',
                transformOrigin: `${cx}% ${cy}%`,
                transform: `scale(${panScale})`,
              }}
            >
              {safeSrc ? (
                <img
                  src={safeSrc}
                  alt={d.image_caption || d.headline}
                  referrerPolicy="no-referrer"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <svg
                  viewBox="0 0 1200 540"
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'block',
                    background: 'linear-gradient(180deg, #081121 0%, #04070e 100%)',
                  }}
                >
                  <g stroke="rgba(255,255,255,0.08)" strokeWidth="1">
                    {[90, 180, 270, 360, 450].map((y) => (
                      <line key={y} x1="70" y1={y} x2="1130" y2={y} />
                    ))}
                    {[200, 400, 600, 800, 1000].map((x) => (
                      <line key={x} x1={x} y1="60" x2={x} y2="480" />
                    ))}
                  </g>
                  <polyline
                    fill="none"
                    stroke={pal.hex}
                    strokeWidth="6"
                    points="90,415 260,365 440,320 620,255 810,215 970,130 1110,110"
                  />
                  <polyline
                    fill="none"
                    stroke="rgba(148,163,184,0.65)"
                    strokeWidth="4"
                    strokeDasharray="10 8"
                    points="90,395 260,342 440,305 620,295 810,338 970,392 1110,420"
                  />
                </svg>
              )}
              <div
                style={{
                  position: 'absolute',
                  left: `${cx}%`,
                  top: `${cy}%`,
                  width: 112,
                  height: 112,
                  marginLeft: -56,
                  marginTop: -56,
                  borderRadius: 999,
                  border: `4px solid ${pal.hex}`,
                  boxShadow: `0 0 36px ${pal.hex}`,
                  transform: `scale(${0.92 + Math.sin(localTime * 4) * 0.06})`,
                }}
              />
              <div
                className="font-mono-num"
                style={{
                  position: 'absolute',
                  left: `${cx}%`,
                  top: `calc(${cy}% - 96px)`,
                  transform: 'translateX(-50%)',
                  background: 'rgba(4,6,11,0.92)',
                  border: `1px solid ${pal.hex}`,
                  padding: '6px 14px',
                  borderRadius: 6,
                  fontSize: 17,
                  color: pal.hex,
                  whiteSpace: 'nowrap',
                }}
              >
                {d.callout_label || 'KEY REGION'}
              </div>
            </div>
          </div>
          {d.image_caption && (
            <p
              style={{
                marginTop: 18,
                fontSize: 21,
                color: '#94a3b8',
                textAlign: 'center',
                maxWidth: 1100,
              }}
            >
              {d.image_caption}
            </p>
          )}
        </div>
      );
    }

    case 'timeline_node': {
      const steps = Array.isArray(d.steps) ? d.steps : [];
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          {eyebrowEl}
          <h2
            className="font-display"
            style={{
              fontSize: isVertical ? 84 : 100,
              color: '#fff',
              textTransform: 'uppercase',
              marginBottom: 40,
              textAlign: 'center',
            }}
          >
            {d.headline}
          </h2>
          <div
            style={{
              width: '100%',
              maxWidth: isVertical ? 920 : 1520,
              display: 'flex',
              flexDirection: isVertical ? 'column' : 'row',
              gap: 28,
              alignItems: 'stretch',
            }}
          >
            {steps.map((st, idx) => {
              const sp = easeOutBack(clamp01((localTime - (0.1 + idx * 0.28)) / 0.55));
              return (
                <div
                  key={`${st.date}-${idx}`}
                  className="tp-stage-card"
                  style={{
                    flex: 1,
                    padding: 34,
                    borderRadius: 20,
                    borderColor: st.active ? pal.hex : 'rgba(255,255,255,0.14)',
                    opacity: 0.35 + clamp01(sp) * 0.65,
                    transform: `translateY(${(1 - clamp01(sp)) * 28}px)`,
                  }}
                >
                  <div
                    className="font-mono-num"
                    style={{
                      fontSize: 19,
                      color: st.active ? pal.hex : '#94a3b8',
                      marginBottom: 12,
                    }}
                  >
                    0{idx + 1} · {st.date}
                  </div>
                  <div
                    style={{
                      fontSize: 30,
                      fontWeight: 700,
                      color: '#fff',
                      marginBottom: 12,
                    }}
                  >
                    {st.title}
                  </div>
                  <div style={{ fontSize: 22, color: '#94a3b8', lineHeight: 1.42 }}>
                    {st.detail}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case 'chapter_bumper':
      return (
        <div
          style={{
            width: '100%',
            padding: `0 ${padX}px`,
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <div
            className="font-mono-num"
            style={{
              fontSize: 30,
              letterSpacing: '0.28em',
              color: pal.hex,
              marginBottom: 16,
            }}
          >
            CHAPTER {d.chapter_number || '02'}
          </div>
          <h2
            className="font-display"
            style={{
              fontSize: isVertical ? 112 : 148,
              color: '#fff',
              textTransform: 'uppercase',
              textShadow: `0 0 46px ${pal.hex}66`,
              transform: `scale(${slamScale})`,
            }}
          >
            {d.headline}
          </h2>
          {d.subline && (
            <p style={{ marginTop: 22, fontSize: 29, color: '#cbd5e1' }}>{d.subline}</p>
          )}
        </div>
      );
  }
};
