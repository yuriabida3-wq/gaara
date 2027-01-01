#!/usr/bin/env node
/**
 * pipeline/04_explainer_scene.mjs
 * Builds a dynamic ExplainerStage payload JSON for ANY episode scene
 * with scene-local word-level timings (words[]) for exact voice <-> animation sync.
 * Defaults to the upgraded continuous Three.js engine: cinematic-explainer-film.
 */
import fs from 'node:fs';
import path from 'node:path';

const ACCENT_HEX = {
  amber: '#F59E0B',
  red: '#E11D48',
  violet: '#A855F7',
  cyan: '#F59E0B', // Neutralize legacy blue/cyan theme to warm editorial amber
};

const VALID_METAPHORS = new Set([
  'neural_cube',
  'domino_crash',
  'vault_vs_file',
  'gap_collapse',
  'exploded_layers',
  'infra_network',
  'orbital_ecosystem',
]);

function inferMetaphor(scene) {
  const explicit = scene.visual_metaphor || scene.data?.visual_metaphor;
  if (explicit && VALID_METAPHORS.has(explicit)) return explicit;
  const key = `${scene.id || ''} ${scene.type || ''} ${scene.data?.headline || ''} ${scene.visual_cue || ''}`.toLowerCase();
  if (/wipeout|crash|500b|drop|domino|lost/.test(key)) return 'domino_crash';
  if (/api|file|vs|battle|closed|open/.test(key)) return 'vault_vs_file';
  if (/gap|collapse|chart|race|1\.7|percent|8%/.test(key)) return 'gap_collapse';
  if (/catch|weight|source|layer|audit|hidden/.test(key)) return 'exploded_layers';
  if (/infra|linux|network|chip|node|hardware/.test(key)) return 'infra_network';
  if (/ecosystem|globe|world|closing|verdict|orbit/.test(key)) return 'orbital_ecosystem';
  return 'neural_cube';
}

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
let localWords = [];
if (args.timings && fs.existsSync(args.timings)) {
  try {
    const t = JSON.parse(fs.readFileSync(args.timings, 'utf8'));
    const entry = t.scenes?.[idx] || (Array.isArray(t.scenes) ? t.scenes.find((x) => x.id === scene.id) : null);
    if (entry && Number(entry.duration) > 0.5) duration = Number(entry.duration);
    if (entry && Array.isArray(entry.words) && entry.words.length > 0) {
      // timings.json stores absolute episode timestamps — normalize to scene-local seconds
      const sceneStart = Number.isFinite(Number(entry.start))
        ? Number(entry.start)
        : Number(entry.words[0]?.start || 0);
      localWords = entry.words
        .map((w) => ({
          word: String(w.word ?? w.text ?? '').trim(),
          start: Number(Math.max(0, Number(w.start || 0) - sceneStart).toFixed(3)),
          end: Number(Math.max(0.05, Number(w.end || 0) - sceneStart).toFixed(3)),
        }))
        .filter((w) => w.word.length > 0 && w.end >= w.start);
    }
  } catch {
    // Fallback to scene.duration_sec with estimated word cadence inside stage.js
  }
}

const DEFAULT_STYLE = 'cinematic-explainer-film';
const requestedStyle = scene.style_id || DEFAULT_STYLE;
const styleExists = fs.existsSync(path.join('vendor', 'explainer-video', 'styles', requestedStyle, 'demo', 'index.html'));
const resolvedStyle = styleExists ? requestedStyle : DEFAULT_STYLE;
const isCinematic = resolvedStyle === DEFAULT_STYLE;
const metaphor = inferMetaphor(scene);

const payload = {
  id: scene.id,
  type: scene.type,
  style_id: resolvedStyle,
  visual_metaphor: metaphor,
  chapter: scene.chapter || '',
  eyebrow: scene.data?.eyebrow || scene.chapter || '',
  headline: scene.data?.headline || scene.short_hook || ep.title,
  subline: scene.data?.subline || '',
  visual_cue: scene.visual_cue || scene.data?.headline || '',
  anchor_word: scene.anchor_word || '',
  narration: scene.narration || '',
  words: localWords,
  duration: Number(Math.max(1.5, duration).toFixed(3)),
  accentHex: ACCENT_HEX[ep.accent] || (typeof ep.accent === 'string' && ep.accent.startsWith('#') ? ep.accent : '#F59E0B'),
  secondaryHex: '#FB7185',
  bg: '#09090B',
  overlay: true,
  showHeadline: !isCinematic,
  showCaptions: true,
  data: scene.data || {},
};

fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
fs.writeFileSync(args.out, JSON.stringify(payload, null, 2) + '\n', 'utf8');
console.log(
  JSON.stringify({
    ok: true,
    scene_id: scene.id,
    style_id: resolvedStyle,
    visual_metaphor: metaphor,
    duration: payload.duration,
    synced_words: localWords.length,
    out: args.out,
  })
);
