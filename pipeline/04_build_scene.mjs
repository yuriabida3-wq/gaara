#!/usr/bin/env node
/**
 * TechPulse Studio — Pipeline 04: HyperFrames Scene Compiler
 * Compiles any of the 10 scene types into a standalone, lint-clean HyperFrames HTML composition.
 * Usage:
 *   node pipeline/04_build_scene.mjs <episode.json> --scene <id|index> --aspect <16:9|9:16> --out <dir> [--timings timings.json]
 */
import fs from 'fs';
import path from 'path';

const ACCENTS = {
  cyan: { hex: '#22d3ee', rgb: '34, 211, 238', secondary: '#3b82f6' },
  red: { hex: '#f43f5e', rgb: '244, 63, 94', secondary: '#fb923c' },
  amber: { hex: '#f59e0b', rgb: '245, 158, 11', secondary: '#facc15' },
  violet: { hex: '#a78bfa', rgb: '167, 139, 250', secondary: '#38bdf8' },
};

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      out[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    } else if (!out.episode) {
      out.episode = a;
    }
  }
  return out;
}

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (s.startsWith('/') || /^https?:\/\//i.test(s) || /^data:image\//i.test(s)) {
    return esc(s);
  }
  return '';
}

function highlightSubstring(text, phrase, colorHex) {
  const safeText = esc(text);
  const needle = String(phrase ?? '').trim();
  if (!needle) return safeText;
  const safeNeedle = esc(needle);
  const idx = safeText.toLowerCase().indexOf(safeNeedle.toLowerCase());
  if (idx === -1) return safeText;
  return (
    safeText.slice(0, idx) +
    `<mark class="tp-mark" style="background:${colorHex}33;color:#fff;padding:0 6px;border-radius:4px;box-shadow:inset 0 -3px 0 ${colorHex};">${safeText.slice(
      idx,
      idx + safeNeedle.length
    )}</mark>` +
    safeText.slice(idx + safeNeedle.length)
  );
}

function renderSceneInner(scene, accent, isVertical) {
  const d = scene.data || {};
  const padX = isVertical ? '72px' : '110px';
  const hSize = isVertical ? '92px' : '108px';

  const eyebrow = d.eyebrow
    ? `<div class="tp-eyebrow anim-in" style="font-size:${isVertical ? 22 : 20}px;margin-bottom:20px;">${esc(
        d.eyebrow
      )}</div>`
    : '';

  const caveatBlock = d.caveat
    ? `<div class="tp-bevel-card anim-up" style="margin-top:26px;padding:18px 26px;max-width:${
        isVertical ? '920px' : '1200px'
      };border-color:${accent.hex}66;font-size:${
        isVertical ? 24 : 22
      }px;color:#dbe7f8;line-height:1.38;"><strong style="color:${accent.hex};font-family:var(--font-mono);margin-right:10px;">CATCH:</strong>${esc(
        d.caveat
      )}</div>`
    : '';

  switch (scene.type) {
    case 'hook_slam':
      return `
        <div style="width:100%;padding:0 ${padX};text-align:center;display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <h1 class="tp-display anim-slam" style="font-size:${
            isVertical ? '118px' : '142px'
          };max-width:${isVertical ? '940px' : '1520px'};color:#fff;text-shadow:0 12px 44px rgba(0,0,0,0.85), 0 0 38px ${accent.hex}44;">
            ${esc(d.headline)}
          </h1>
          ${
            d.subline
              ? `<p class="anim-up" style="margin-top:26px;font-size:${
                  isVertical ? 32 : 30
                }px;color:#cbd5e1;max-width:${isVertical ? '860px' : '1180px'};line-height:1.35;">${esc(
                  d.subline
                )}</p>`
              : ''
          }
          ${
            d.stakes
              ? `<div class="tp-bevel-card anim-up" style="margin-top:34px;padding:18px 34px;font-family:var(--font-mono);font-size:${
                  isVertical ? 22 : 21
                }px;color:${accent.hex};border-color:${accent.hex}66;">${esc(
                  d.stakes
                )}<div class="tp-specular"></div></div>`
              : ''
          }
        </div>`;

    case 'vs_battle': {
      const L = d.left || { name: 'LEFT', subtitle: '', metric_label: '', value: 0, max_value: 100, unit: '' };
      const R = d.right || { name: 'RIGHT', subtitle: '', metric_label: '', value: 0, max_value: 100, unit: '' };
      const lp = Math.min(100, Math.round((L.value / Math.max(L.max_value || 1, 1)) * 100));
      const rp = Math.min(100, Math.round((R.value / Math.max(R.max_value || 1, 1)) * 100));
      const renderCard = (c, pct, cls) => `
        <div class="tp-bevel-card ${cls}" style="flex:1;padding:${
        isVertical ? '32px' : '42px'
      };border-color:${c.winner ? accent.hex : 'rgba(255,255,255,0.14)'};${
        c.winner ? `box-shadow:0 0 60px ${accent.hex}33, 0 28px 70px rgba(0,0,0,0.72);` : ''
      }">
          <div class="tp-specular"></div>
          <div class="tp-mono" style="font-size:18px;color:${
            c.winner ? accent.hex : '#94a3b8'
          };margin-bottom:10px;">${c.winner ? 'WINNER · LEADER' : 'CONTENDER'}</div>
          <div class="tp-display" style="font-size:${isVertical ? '52px' : '58px'};color:#fff;">${esc(c.name)}</div>
          <div style="font-size:${isVertical ? 22 : 20}px;color:#94a3b8;margin-top:6px;">${esc(c.subtitle)}</div>
          <div style="margin-top:28px;display:flex;align-items:baseline;gap:12px;">
            <span class="tp-mono" style="font-size:${isVertical ? '66px' : '74px'};font-weight:700;color:${
              c.winner ? accent.hex : '#e2e8f0'
            };">${esc(c.value)}</span>
            <span class="tp-mono" style="font-size:24px;color:#94a3b8;">${esc(c.unit)}</span>
          </div>
          <div style="margin-top:16px;height:14px;border-radius:999px;background:rgba(255,255,255,0.1);overflow:hidden;">
            <div class="anim-bar" data-target="${pct}" style="height:100%;width:0%;border-radius:999px;background:${
              c.winner ? `linear-gradient(90deg,${accent.secondary},${accent.hex})` : 'rgba(148,163,184,0.65)'
            };"></div>
          </div>
          <div class="tp-mono" style="margin-top:10px;font-size:16px;color:#94a3b8;">${esc(c.metric_label)}</div>
        </div>`;
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <h2 class="tp-display anim-in" style="font-size:${hSize};color:#fff;margin-bottom:36px;text-align:center;">${esc(
        d.headline
      )}</h2>
          <div style="width:100%;max-width:${isVertical ? '920px' : '1520px'};display:flex;flex-direction:${
        isVertical ? 'column' : 'row'
      };gap:32px;perspective:1200px;">
            ${renderCard(L, lp, 'anim-tilt-l')}
            ${renderCard(R, rp, 'anim-tilt-r')}
          </div>
          ${
            d.verdict
              ? `<div class="tp-mono anim-up" style="margin-top:28px;font-size:${
                  isVertical ? 24 : 22
                }px;color:${accent.hex};letter-spacing:0.08em;">${esc(d.verdict)}</div>`
              : ''
          }
        </div>`;
    }

    case 'big_stat': {
      const pct = Math.max(0, Math.min(100, Number(d.ring_percent ?? d.stat_value ?? 75)));
      const circumference = 2 * Math.PI * 190;
      const targetOffset = circumference * (1 - pct / 100);
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;text-align:center;">
          ${eyebrow}
          <h2 class="tp-display anim-in" style="font-size:${
            isVertical ? '72px' : '78px'
          };color:#fff;margin-bottom:26px;">${esc(d.headline)}</h2>
          <div style="position:relative;width:440px;height:440px;display:flex;align-items:center;justify-content:center;">
            <svg width="440" height="440" viewBox="0 0 440 440" style="transform:rotate(-90deg);">
              <circle cx="220" cy="220" r="190" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="18" />
              <circle class="anim-ring" cx="220" cy="220" r="190" fill="none" stroke="${accent.hex}" stroke-width="18" stroke-linecap="round"
                stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${circumference.toFixed(1)}" data-target-offset="${targetOffset.toFixed(1)}" />
            </svg>
            <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;">
              <div class="tp-mono anim-counter" data-target="${Number(d.stat_value || 0)}" data-decimals="${Number(
        d.stat_decimals || 0
      )}" data-prefix="${esc(d.stat_prefix || '')}" data-suffix="${esc(
        d.stat_suffix || ''
      )}" style="font-size:112px;font-weight:700;color:#fff;line-height:1;text-shadow:0 0 36px ${accent.hex}66;">
                ${esc(d.stat_prefix || '')}${esc(d.stat_value ?? 0)}${esc(d.stat_suffix || '')}
              </div>
              ${
                d.delta
                  ? `<div class="tp-mono" style="margin-top:16px;font-size:20px;color:${accent.hex};">${esc(
                      d.delta
                    )}</div>`
                  : ''
              }
            </div>
          </div>
          ${
            d.stat_label
              ? `<p class="anim-up" style="margin-top:18px;font-size:28px;color:#e2e8f0;max-width:960px;">${esc(
                  d.stat_label
                )}</p>`
              : ''
          }
          ${
            d.subline
              ? `<p class="anim-up" style="margin-top:12px;font-size:22px;color:#94a3b8;max-width:960px;">${esc(
                  d.subline
                )}</p>`
              : ''
          }
        </div>`;
    }

    case 'bench_race': {
      const rows = Array.isArray(d.rows) ? d.rows : [];
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <h2 class="tp-display anim-in" style="font-size:${hSize};color:#fff;margin-bottom:14px;text-align:center;">${esc(
        d.headline
      )}</h2>
          ${
            d.subline
              ? `<p class="anim-in" style="font-size:24px;color:#94a3b8;margin-bottom:32px;text-align:center;">${esc(
                  d.subline
                )}</p>`
              : ''
          }
          <div class="tp-bevel-card anim-up" style="width:100%;max-width:${
            isVertical ? '920px' : '1480px'
          };padding:40px 44px;display:flex;flex-direction:column;gap:28px;">
            <div class="tp-specular"></div>
            ${rows
              .map((row) => {
                const pct = Math.max(0, Math.min(100, Math.round((row.value / Math.max(row.max_value || 100, 1)) * 100)));
                return `
                  <div>
                    <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:10px;">
                      <span style="font-size:${isVertical ? 26 : 24}px;font-weight:700;color:${
                  row.highlight ? '#fff' : '#cbd5e1'
                };">${esc(row.label)}${
                  row.note
                    ? ` <span class="tp-mono" style="font-size:16px;color:${
                        row.highlight ? accent.hex : '#64748b'
                      };margin-left:10px;">· ${esc(row.note)}</span>`
                    : ''
                }</span>
                      <span class="tp-mono" style="font-size:28px;font-weight:700;color:${
                        row.highlight ? accent.hex : '#e2e8f0'
                      };">${esc(row.value)} ${esc(row.unit)}</span>
                    </div>
                    <div style="height:22px;border-radius:999px;background:rgba(255,255,255,0.08);overflow:hidden;">
                      <div class="anim-bar" data-target="${pct}" style="height:100%;width:0%;border-radius:999px;background:${
                  row.highlight
                    ? `linear-gradient(90deg, ${accent.secondary}, ${accent.hex})`
                    : 'rgba(148,163,184,0.52)'
                };box-shadow:${row.highlight ? `0 0 24px ${accent.hex}66` : 'none'};"></div>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </div>`;
    }

    case 'headline_zoom':
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <article class="tp-bevel-card anim-zoom-tilt" style="width:100%;max-width:${
            isVertical ? '920px' : '1320px'
          };padding:${isVertical ? '48px' : '58px 68px'};background:linear-gradient(155deg,#f8fafc,#e2e8f0);color:#0f172a;border-color:#fff;">
            <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #0f172a22;padding-bottom:18px;margin-bottom:26px;">
              <span class="tp-mono" style="font-size:20px;font-weight:700;letter-spacing:0.08em;color:#0f172a;">${esc(
                d.publication || 'PRESS SOURCE'
              )}</span>
              <span class="tp-mono" style="font-size:18px;color:#475569;">${esc(d.article_date || '')}</span>
            </div>
            <h2 style="font-family:var(--font-sans);font-weight:800;font-size:${
              isVertical ? '52px' : '58px'
            };line-height:1.1;color:#020617;margin-bottom:24px;">${esc(d.headline)}</h2>
            <p style="font-size:${isVertical ? 30 : 28}px;line-height:1.48;color:#1e293b;">
              ${highlightSubstring(d.excerpt || '', d.highlight_phrase, accent.hex)}
            </p>
          </article>
        </div>`;

    case 'terminal_demo': {
      const lines = Array.isArray(d.terminal_lines) ? d.terminal_lines : [];
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <h2 class="tp-display anim-in" style="font-size:${
            isVertical ? '72px' : '82px'
          };color:#fff;margin-bottom:28px;text-align:center;">${esc(d.headline)}</h2>
          <div class="tp-bevel-card anim-up" style="width:100%;max-width:${
            isVertical ? '920px' : '1420px'
          };padding:0;background:rgba(4,7,14,0.96);border-color:${accent.hex}55;">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:18px 28px;border-bottom:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.03);">
              <span class="tp-mono" style="font-size:18px;color:#94a3b8;">techpulse@lab — zsh</span>
              ${
                d.output_badge
                  ? `<span class="tp-mono" style="font-size:18px;font-weight:700;color:${accent.hex};">${esc(
                      d.output_badge
                    )}</span>`
                  : ''
              }
            </div>
            <div class="tp-mono" style="padding:32px 34px;font-size:${isVertical ? 24 : 25}px;line-height:1.68;">
              <div style="color:${accent.hex};margin-bottom:14px;">$ ${esc(d.prompt_cmd || 'run bench')}</div>
              ${lines
                .map(
                  (line) =>
                    `<div class="anim-term-line" style="color:#e2e8f0;opacity:0;">${esc(line)}</div>`
                )
                .join('')}
            </div>
          </div>
          ${caveatBlock}
        </div>`;
    }

    case 'tweet_card':
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <div class="tp-bevel-card anim-up" style="width:100%;max-width:${
            isVertical ? '920px' : '1280px'
          };padding:${isVertical ? '46px' : '54px 62px'};">
            <div class="tp-specular"></div>
            <div style="display:flex;align-items:center;gap:20px;margin-bottom:28px;">
              <div style="width:68px;height:68px;border-radius:999px;background:linear-gradient(135deg,${accent.secondary},${accent.hex});display:flex;align-items:center;justify-content:center;font-weight:800;font-size:28px;color:#04060b;">
                ${esc((d.display_name || 'T').slice(0, 1))}
              </div>
              <div>
                <div style="font-size:28px;font-weight:700;color:#fff;">${esc(d.display_name || 'Analyst')}</div>
                <div class="tp-mono" style="font-size:19px;color:#94a3b8;">${esc(d.handle || '@analyst')} · ${esc(
        d.post_date || ''
      )}</div>
              </div>
            </div>
            <p style="font-size:${isVertical ? 36 : 38}px;line-height:1.38;color:#f1f5f9;font-weight:500;">
              “${highlightSubstring(d.quote || d.headline, d.highlight_words, accent.hex)}”
            </p>
          </div>
        </div>`;

    case 'evidence_pan': {
      const imgUrl = safeUrl(d.image_url);
      const cx = Math.max(10, Math.min(90, Number(d.callout_x ?? 65)));
      const cy = Math.max(10, Math.min(90, Number(d.callout_y ?? 45)));
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <h2 class="tp-display anim-in" style="font-size:${
            isVertical ? '72px' : '78px'
          };color:#fff;margin-bottom:26px;text-align:center;">${esc(d.headline)}</h2>
          <div class="tp-bevel-card anim-up" style="position:relative;width:100%;max-width:${
            isVertical ? '920px' : '1380px'
          };height:${isVertical ? '660px' : '540px'};background:#070d18;">
            <div class="anim-pan" style="position:relative;width:100%;height:100%;transform-origin:${cx}% ${cy}%;">
              ${
                imgUrl
                  ? `<img src="${imgUrl}" alt="${esc(d.image_caption || d.headline)}" style="width:100%;height:100%;object-fit:cover;" />`
                  : `<svg viewBox="0 0 1200 540" style="width:100%;height:100%;display:block;background:linear-gradient(180deg,#08101f,#04070e);">
                      <g stroke="rgba(255,255,255,0.08)" stroke-width="1">
                        <line x1="80" y1="90" x2="1120" y2="90"/><line x1="80" y1="180" x2="1120" y2="180"/>
                        <line x1="80" y1="270" x2="1120" y2="270"/><line x1="80" y1="360" x2="1120" y2="360"/>
                        <line x1="80" y1="450" x2="1120" y2="450"/>
                      </g>
                      <polyline fill="none" stroke="${accent.hex}" stroke-width="6" points="90,410 260,360 440,320 620,250 810,220 970,130 1110,110"/>
                      <polyline fill="none" stroke="rgba(148,163,184,0.6)" stroke-width="4" stroke-dasharray="10 8" points="90,390 260,340 440,305 620,295 810,335 970,390 1110,418"/>
                    </svg>`
              }
              <div style="position:absolute;left:${cx}%;top:${cy}%;width:110px;height:110px;margin-left:-55px;margin-top:-55px;border-radius:999px;border:4px solid ${accent.hex};box-shadow:0 0 36px ${accent.hex};"></div>
              <div class="tp-mono" style="position:absolute;left:${cx}%;top:calc(${cy}% - 96px);transform:translateX(-50%);background:#04060be6;border:1px solid ${accent.hex};padding:6px 14px;border-radius:6px;font-size:17px;color:${accent.hex};white-space:nowrap;">${esc(
        d.callout_label || 'KEY REGION'
      )}</div>
            </div>
          </div>
          ${
            d.image_caption
              ? `<p style="margin-top:16px;font-size:20px;color:#94a3b8;text-align:center;">${esc(
                  d.image_caption
                )}</p>`
              : ''
          }
        </div>`;
    }

    case 'timeline_node': {
      const steps = Array.isArray(d.steps) ? d.steps : [];
      return `
        <div style="width:100%;padding:0 ${padX};display:flex;flex-direction:column;align-items:center;">
          ${eyebrow}
          <h2 class="tp-display anim-in" style="font-size:${hSize};color:#fff;margin-bottom:38px;text-align:center;">${esc(
        d.headline
      )}</h2>
          <div style="width:100%;max-width:${isVertical ? '920px' : '1500px'};display:flex;flex-direction:${
        isVertical ? 'column' : 'row'
      };gap:26px;align-items:stretch;">
            ${steps
              .map(
                (st, idx) => `
                <div class="tp-bevel-card anim-step" style="flex:1;padding:32px;border-color:${
                  st.active ? accent.hex : 'rgba(255,255,255,0.14)'
                };">
                  <div class="tp-mono" style="font-size:18px;color:${
                    st.active ? accent.hex : '#94a3b8'
                  };margin-bottom:10px;">0${idx + 1} · ${esc(st.date)}</div>
                  <div style="font-size:28px;font-weight:700;color:#fff;margin-bottom:10px;">${esc(st.title)}</div>
                  <div style="font-size:21px;color:#94a3b8;line-height:1.4;">${esc(st.detail)}</div>
                </div>`
              )
              .join('')}
          </div>
        </div>`;
    }

    case 'chapter_bumper':
      return `
        <div style="width:100%;padding:0 ${padX};text-align:center;display:flex;flex-direction:column;align-items:center;">
          <div class="tp-mono anim-in" style="font-size:30px;letter-spacing:0.28em;color:${accent.hex};margin-bottom:14px;">CHAPTER ${esc(
        d.chapter_number || '02'
      )}</div>
          <h2 class="tp-display anim-slam" style="font-size:${
            isVertical ? '110px' : '148px'
          };color:#fff;text-shadow:0 0 42px ${accent.hex}55;">${esc(d.headline)}</h2>
          ${
            d.subline
              ? `<p class="anim-up" style="margin-top:22px;font-size:28px;color:#cbd5e1;">${esc(d.subline)}</p>`
              : ''
          }
        </div>`;

    default:
      return `<h2 class="tp-display" style="font-size:84px;color:#fff;">${esc(d.headline)}</h2>`;
  }
}

function main() {
  const args = parseArgs(process.argv);
  if (!args.episode || args.scene === undefined || !args.out) {
    console.error(
      'Usage: node pipeline/04_build_scene.mjs <episode.json> --scene <id|index> --aspect <16:9|9:16> --out <dir> [--timings timings.json]'
    );
    process.exit(1);
  }

  const episode = JSON.parse(fs.readFileSync(path.resolve(args.episode), 'utf-8'));
  const timings =
    args.timings && fs.existsSync(path.resolve(args.timings))
      ? JSON.parse(fs.readFileSync(path.resolve(args.timings), 'utf-8'))
      : null;

  const sceneIdx = episode.scenes.findIndex(
    (s, idx) => s.id === args.scene || String(idx) === String(args.scene)
  );
  if (sceneIdx === -1) {
    console.error(`Scene "${args.scene}" not found in episode.`);
    process.exit(1);
  }

  const scene = episode.scenes[sceneIdx];
  const timingEntry = timings?.scenes?.find((t) => t.id === scene.id) || null;
  const duration = Number(timingEntry?.duration || scene.duration_sec || 5.0);
  const aspect = args.aspect === '9:16' ? '9:16' : '16:9';
  const isVertical = aspect === '9:16';
  const width = isVertical ? 1080 : 1920;
  const height = isVertical ? 1920 : 1080;
  const accent = ACCENTS[episode.accent] || ACCENTS.cyan;

  const sourcesById = Object.fromEntries((episode.sources || []).map((s) => [s.id, s]));
  const sourceLabel = (scene.source_ids || [])
    .map((id) => sourcesById[id]?.publisher || id)
    .join(' · ');

  const words = (scene.narration || '').trim().split(/\s+/).filter(Boolean);
  const wordSpans = words
    .map((w, i) => `<span class="tp-word" data-w="${i}">${esc(w)}</span>`)
    .join(' ');

  const heroMediaHtml = scene.hero_media?.url && safeUrl(scene.hero_media.url)
    ? scene.hero_media.kind === 'video'
      ? `<video class="tp-hero-media ${scene.hero_media.blend === 'screen' ? 'blend-screen' : ''}" src="${safeUrl(
          scene.hero_media.url
        )}" muted loop autoplay playsinline></video>`
      : `<img class="tp-hero-media ${scene.hero_media.blend === 'screen' ? 'blend-screen' : ''}" src="${safeUrl(
          scene.hero_media.url
        )}" alt="${esc(scene.hero_media.alt || scene.data?.headline)}" />`
    : '';

  const shortHookHtml =
    isVertical && scene.export_short && scene.short_hook
      ? `<div class="clip tp-short-hook" data-start="0" data-duration="${Math.min(2.4, duration).toFixed(
          3
        )}" data-track-index="4" style="position:absolute;left:7%;right:7%;top:10.5%;z-index:22;text-align:center;pointer-events:none;">
          <div class="tp-bevel-card anim-short-hook" style="display:inline-block;padding:16px 28px;border-color:${
            accent.hex
          };background:rgba(4,6,11,0.92);font-family:var(--font-sans);font-size:32px;font-weight:800;color:#fff;box-shadow:0 0 34px ${
          accent.hex
        }55;">
            ${esc(scene.short_hook)}
          </div>
        </div>`
      : '';

  const compId = `${episode.id}-${scene.id}-${isVertical ? 'v' : 'h'}`;
  const outDir = path.resolve(args.out);
  fs.mkdirSync(outDir, { recursive: true });

  const coreSrc = path.resolve(process.cwd(), 'templates/_core');
  fs.copyFileSync(path.join(coreSrc, 'studio.css'), path.join(outDir, 'studio.css'));
  fs.copyFileSync(path.join(coreSrc, 'stage3d.js'), path.join(outDir, 'stage3d.js'));

  // Mobile safe zones: keep captions & source bar above Shorts bottom ~20% UI overlay
  const captionsBottom = isVertical ? '21%' : '6%';
  const sourceTop = isVertical ? '5%' : '4%';
  const stagePadBottom = isVertical ? '23%' : '12%';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(episode.id)} — ${esc(scene.id)} (${aspect})</title>
  <link rel="stylesheet" href="./studio.css" />
  <style>
    :root {
      --accent: ${accent.hex};
      --accent-rgb: ${accent.rgb};
      --accent-2: ${accent.secondary};
    }
    .tp-camera { padding-bottom: ${stagePadBottom}; padding-top: ${isVertical ? '10%' : '5%'}; }
    .tp-source-bar { top: ${sourceTop}; }
    .tp-captions { bottom: ${captionsBottom}; font-size: ${isVertical ? '42px' : '36px'}; }
  </style>
  <script src="https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js"></script>
  <script src="./stage3d.js"></script>
</head>
<body>
  <div id="root" data-composition-id="${esc(compId)}" data-start="0" data-duration="${duration.toFixed(
    3
  )}" data-width="${width}" data-height="${height}">
    <canvas id="stage3d" width="${width}" height="${height}"></canvas>
    ${heroMediaHtml}
    <div class="tp-vignette"></div>
    <div class="tp-grain"></div>
    <div class="tp-chroma-left"></div>
    <div class="tp-chroma-right"></div>
    <div class="tp-flash"></div>

    <div class="clip" data-start="0" data-duration="${duration.toFixed(3)}" data-track-index="1" style="position:absolute;inset:0;">
      <div class="tp-camera" id="camera">
        ${renderSceneInner(scene, accent, isVertical)}
      </div>
    </div>

    <div class="clip tp-source-bar" data-start="0" data-duration="${duration.toFixed(3)}" data-track-index="2">
      <span>TECHPULSE STUDIO${scene.chapter ? ` · ${esc(scene.chapter.toUpperCase())}` : ''}</span>
      <span>${sourceLabel ? `SOURCE: ${esc(sourceLabel)}` : 'CHAPTER TRANSITION'}</span>
    </div>

    <div class="clip tp-captions" data-start="0" data-duration="${duration.toFixed(3)}" data-track-index="3">
      ${wordSpans}
    </div>
    ${shortHookHtml}

    <div class="tp-progress-track">
      <div class="tp-progress-fill" id="progressFill"></div>
    </div>
  </div>

  <script>
    (function () {
      const compId = ${JSON.stringify(compId)};
      const duration = ${duration.toFixed(3)};
      const accentHex = ${JSON.stringify(accent.hex)};
      const wordCount = ${words.length};
      const canvas = document.getElementById('stage3d');
      const stage = window.TechPulseStage3D.create(canvas, { seed: ${20261231 + sceneIdx * 97} });
      const wordEls = Array.from(document.querySelectorAll('.tp-word'));
      const progressFill = document.getElementById('progressFill');

      function updateDeterministic(t) {
        const clamped = Math.max(0, Math.min(duration, t));
        const impact = clamped < 0.45 ? 1 - clamped / 0.45 : 0;
        stage.render(clamped, duration, accentHex, impact);
        if (progressFill) {
          progressFill.style.width = ((clamped / duration) * 100).toFixed(2) + '%';
        }
        if (wordCount > 0) {
          const activeIdx = Math.min(wordCount - 1, Math.floor((clamped / Math.max(duration * 0.92, 0.2)) * wordCount));
          for (let i = 0; i < wordEls.length; i++) {
            wordEls[i].classList.toggle('is-active', i === activeIdx);
            wordEls[i].classList.toggle('is-past', i < activeIdx);
          }
        }
      }

      // Single paused GSAP timeline registered for HyperFrames frame-seeking
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({
        paused: true,
        onUpdate: function () { updateDeterministic(tl.time()); }
      });

      // Continuous subtle camera dolly push-in
      tl.fromTo('#camera', { scale: 1.0 }, { scale: 1.045, duration: duration, ease: 'none' }, 0);

      // Opening impact flash & chromatic split (starts visible at frame 0 — never blank black)
      tl.fromTo('.tp-flash', { opacity: 0.42 }, { opacity: 0, duration: 0.34, ease: 'expo.out' }, 0);
      tl.fromTo('.tp-chroma-left', { opacity: 0.7 }, { opacity: 0, duration: 0.28, ease: 'power3.out' }, 0);
      tl.fromTo('.tp-chroma-right', { opacity: 0.7 }, { opacity: 0, duration: 0.28, ease: 'power3.out' }, 0);

      // Micro camera shake
      tl.fromTo('#camera', { x: -8, y: 5 }, { x: 0, y: 0, duration: 0.22, ease: 'elastic.out(1.2, 0.35)' }, 0);

      // Specular light sweeps
      document.querySelectorAll('.tp-specular').forEach((el, idx) => {
        tl.fromTo(el, { x: '-110%' }, { x: '115%', duration: Math.min(1.6, duration * 0.55), ease: 'power2.inOut' }, 0.35 + idx * 0.18);
      });

      // Headline slams & entrances (frame 0 stays readable for thumbnails)
      tl.fromTo('.anim-slam', { scale: 1.08, opacity: 0.92 }, { scale: 1.0, opacity: 1, duration: 0.55, ease: 'back.out(1.4)' }, 0);
      tl.fromTo('.anim-in', { y: 18, opacity: 0.72 }, { y: 0, opacity: 1, duration: 0.45, ease: 'expo.out', stagger: 0.06 }, 0);
      tl.fromTo('.anim-up', { y: 36, opacity: 0.25 }, { y: 0, opacity: 1, duration: 0.65, ease: 'expo.out', stagger: 0.08 }, 0.08);
      tl.fromTo('.anim-tilt-l', { rotateY: 22, x: -70, opacity: 0.35 }, { rotateY: 4, x: 0, opacity: 1, duration: 0.75, ease: 'expo.out' }, 0.05);
      tl.fromTo('.anim-tilt-r', { rotateY: -22, x: 70, opacity: 0.35 }, { rotateY: -4, x: 0, opacity: 1, duration: 0.75, ease: 'expo.out' }, 0.05);
      tl.fromTo('.anim-zoom-tilt', { scale: 0.95, rotateZ: -1.4 }, { scale: 1.03, rotateZ: 0.6, duration: duration, ease: 'none' }, 0);
      tl.fromTo('.anim-pan', { scale: 1.0 }, { scale: 1.24, duration: duration, ease: 'power1.inOut' }, 0);
      tl.fromTo('.anim-step', { y: 32, opacity: 0.2 }, { y: 0, opacity: 1, duration: 0.6, ease: 'back.out(1.2)', stagger: 0.35 }, 0.12);
      tl.fromTo('.anim-short-hook', { y: -18, opacity: 0.95 }, { y: 0, opacity: 1, duration: 0.28, ease: 'back.out(1.4)' }, 0);
      tl.fromTo('.anim-short-hook', { opacity: 1 }, { opacity: 0, duration: 0.35, ease: 'power2.in' }, Math.min(2.0, duration * 0.7));

      // Animated benchmark bars
      document.querySelectorAll('.anim-bar').forEach((bar, i) => {
        const target = bar.getAttribute('data-target') || '0';
        tl.fromTo(bar, { width: '0%' }, { width: target + '%', duration: 1.1, ease: 'expo.out' }, 0.18 + i * 0.14);
      });

      // Rotating orbital ring stat gauge
      document.querySelectorAll('.anim-ring').forEach((ring) => {
        const dashTotal = ring.getAttribute('stroke-dasharray');
        const dashTarget = ring.getAttribute('data-target-offset');
        tl.fromTo(ring, { strokeDashoffset: dashTotal }, { strokeDashoffset: dashTarget, duration: 1.35, ease: 'expo.out' }, 0.1);
      });

      // Counting hero number
      document.querySelectorAll('.anim-counter').forEach((el) => {
        const target = parseFloat(el.getAttribute('data-target') || '0');
        const dec = parseInt(el.getAttribute('data-decimals') || '0', 10);
        const pre = el.getAttribute('data-prefix') || '';
        const suf = el.getAttribute('data-suffix') || '';
        const proxy = { val: 0 };
        tl.fromTo(proxy, { val: 0 }, {
          val: target,
          duration: 1.2,
          ease: 'expo.out',
          onUpdate: function () { el.textContent = pre + proxy.val.toFixed(dec) + suf; }
        }, 0.08);
      });

      // Terminal lines reveal
      document.querySelectorAll('.anim-term-line').forEach((line, idx) => {
        tl.fromTo(line, { opacity: 0, x: -12 }, { opacity: 1, x: 0, duration: 0.28, ease: 'power2.out' }, 0.55 + idx * 0.55);
      });

      // Render deterministic frame 0 immediately
      updateDeterministic(0);
      window.__timelines[compId] = tl;
    })();
  </script>
</body>
</html>
`;

  const htmlPath = path.join(outDir, 'index.html');
  fs.writeFileSync(htmlPath, html, 'utf-8');
  console.log(`[build_scene] Compiled ${compId} -> ${htmlPath} (${width}x${height}, ${duration.toFixed(2)}s)`);
}

main();
