#!/usr/bin/env node
/**
 * pipeline/04_explainer_scene.mjs
 * Builds a dynamic ExplainerStage payload JSON for ANY episode scene
 * and resolves which upgraded explainer-video style to render.
 * Replaces the legacy HyperFrames blue-card HTML compiler.
 */
import fs from 'node:fs';
import path from 'node:path';

const ACCENT_HEX = {
  amber: '#F59E0B',
  red: '#E11D48',
  violet: '#A855F7',
  cyan: '#F59E0B', // Neutralize legacy blue/cyan theme to warm editorial amber
};

function parseArgs(argv) {
  const args = { episode: argv[0], scene: null, timings: null, out: null };
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--scene') args.scene = argv[++i];
    else if (argv[i] === '--timings') args.timings = argv[++i];
    else if (argv[i] === '--out') args.out = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.episode || !args.scene || !args.out) {
  console.error('Usage: node pipeline/04_explainer_scene.mjs <episode.json> --scene <id> [--timings timings.json] --out <payload.json>');
  process.exit(1);
}

const ep = JSON.parse(fs.readFileSync(args.episode, 'utf8'));
const idx = ep.scenes.findIndex((s) => s.id === args.scene);
if (idx < 0) {
  console.error(`Scene "${args.scene}" not found in ${args.episode}`);
  process.exit(1);
}
const scene = ep.scenes[idx];

let duration = Number(scene.duration_sec) || 6;
if (args.timings && fs.existsSync(args.timings)) {
  try {
    const t = JSON.parse(fs.readFileSync(args.timings, 'utf8'));
    const entry = t.scenes?.[idx] || (Array.isArray(t.scenes) ? t.scenes.find((x) => x.id === scene.id) : null);
    if (entry && Number(entry.duration) > 0.5) duration = Number(entry.duration);
  } catch {
    // Fallback to scene.duration_sec
  }
}

const styleId = scene.style_id || 'editorial-stage-pro';
const styleExists = fs.existsSync(path.join('vendor', 'explainer-video', 'styles', styleId, 'demo', 'index.html'));
const resolvedStyle = styleExists ? styleId : 'editorial-stage-pro';
const isDataStyle = resolvedStyle === 'editorial-stage-pro';

const payload = {
  id: scene.id,
  type: scene.type,
  style_id: resolvedStyle,
  chapter: scene.chapter || '',
  eyebrow: scene.data?.eyebrow || scene.chapter || '',
  headline: scene.data?.headline || scene.short_hook || ep.title,
  subline: scene.data?.subline || '',
  narration: scene.narration || '',
  duration: Number(Math.max(1.5, duration).toFixed(3)),
  accentHex: ACCENT_HEX[ep.accent] || '#F59E0B',
  bg: '#0B0B0C',
  overlay: true,
  showHeadline: !isDataStyle,
  showCaptions: true,
  data: scene.data || {},
};

fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
fs.writeFileSync(args.out, JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ ok: true, scene_id: scene.id, style_id: resolvedStyle, duration: payload.duration, out: args.out }));
