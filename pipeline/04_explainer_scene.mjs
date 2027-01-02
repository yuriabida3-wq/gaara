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

const LEGACY_AI_METAPHORS = new Set([
  'neural_cube',
  'domino_crash',
  'vault_vs_file',
  'gap_collapse',
  'exploded_layers',
  'infra_network',
  'orbital_ecosystem',
]);

const NEW_EXPLAINER_METAPHORS = new Set([
  'vs_showdown',
  'benchmark_bars',
  'timeline_track',
  'looped_neural',
  'distillation_flow',
  'money_web',
  'evidence_split',
]);

const VALID_METAPHORS = new Set([
  ...LEGACY_AI_METAPHORS,
  ...NEW_EXPLAINER_METAPHORS,
  'aircraft_hover',
  'four_forces',
  'jet_thrust',
  'airfoil_lift',
  'stall_vortex',
  'cruise_balance',
  'flight_climb',
  'rocket_launch',
  'balance_scale',
  'wave_field',
]);

const AVIATION_RE =
  /\b(aeroplanes?|airplanes?|aircraft|airfoils?|aerodynamics?|aviation|wingspan|jet\s+engines?|stalls?|four\s+forces|4\s+forces|thrust\s+(?:and|vs|beats)\s+drag|lift\s+and\s+drag|stays?\s+(?:in\s+the\s+sky|up)|wings?\s+(?:do|make|lift)|planes?\s+(?:fly|cruise|fall))\b/i;
const ROCKET_RE = /\b(starship|rocket|booster|raptor|liftoff|re-?entry|propellant)\b/i;

function inferMetaphor(scene, ep) {
  const explicit = String(scene.visual_metaphor || scene.data?.visual_metaphor || '').trim();
  const domainText = `${ep?.topic || ''} ${ep?.title || ''} ${scene.id || ''} ${scene.chapter || ''} ${scene.data?.headline || ''} ${scene.data?.subline || ''} ${scene.visual_cue || ''} ${scene.narration || ''}`.toLowerCase();

  if (explicit && VALID_METAPHORS.has(explicit) && !LEGACY_AI_METAPHORS.has(explicit)) {
    return explicit;
  }

  if (AVIATION_RE.test(domainText)) {
    const beat = `${scene.id || ''} ${scene.chapter || ''} ${scene.data?.headline || ''} ${scene.data?.subline || ''} ${scene.visual_cue || ''} ${scene.narration || ''}`.toLowerCase();
    if (/\b(stall|steep|steeply|critical angle|breaks?\s+away|vortex)\b/.test(beat)) return 'stall_vortex';
    if (/\b(wings?|airfoil|camber|bend\s+air|pressure\s+underneath|wings\s+make\s+lift)\b/.test(beat)) return 'airfoil_lift';
    if (/\b(balance|balanced|cruis(?:e|ing|es)|steady\s+flight|smoothly)\b/.test(beat)) return 'cruise_balance';
    if (/\b(four\s+forces|4\s+forces|fighting)\b/.test(beat)) return 'four_forces';
    if (/\b(outro|your\s+turn|did\s+you\s+know|did\s+you\s+think|climb)\b/.test(beat)) return 'flight_climb';
    if (/\b(thrust|engines?\s+push|turbofan|propel|jet)\b/.test(beat)) return 'jet_thrust';
    return 'aircraft_hover';
  }

  if (ROCKET_RE.test(domainText) && !/\b(grok|claude|anthropic|distill|tainted)\b/.test(domainText) && (!explicit || LEGACY_AI_METAPHORS.has(explicit))) {
    return 'rocket_launch';
  }

  if (explicit && VALID_METAPHORS.has(explicit)) return explicit;

  if (Array.isArray(scene.data?.rows) && scene.data.rows.length >= 2) return 'benchmark_bars';
  if (Array.isArray(scene.data?.steps) && scene.data.steps.length >= 2) return 'timeline_track';
  if (scene.data?.left && scene.data?.right) return 'vs_showdown';

  const key = `${scene.id || ''} ${scene.type || ''} ${scene.data?.headline || ''} ${scene.visual_cue || ''} ${scene.narration || ''}`.toLowerCase();
  if (/distill|tos|terms|bypass|grok\s*bot|scrape|pipeline/.test(key)) return 'distillation_flow';
  if (/loop(?:ed)?\s*transformer|trillion\s*param|iterative|layers?\s*reused/.test(key)) return 'looped_neural';
  if (/billion|contract|cloud|rent|compute\s*deal|revenue|paradox|interdepend/.test(key)) return 'money_web';
  if (/proven|reported|honest\s*take|counterargument|evidence|claim/.test(key)) return 'evidence_split';
  if (/wipeout|crash|500b|drop|domino|lost/.test(key)) return 'domino_crash';
  if (/api|file|vs|battle|rivalry|showdown/.test(key)) return 'vs_showdown';
  if (/benchmark|index|score|chart|race|percent/.test(key)) return 'benchmark_bars';
  if (/timeline|chronology|days\s*later|days\s*before|december|january/.test(key)) return 'timeline_track';
  if (/catch|weight|source|layer|audit|hidden|tainted/.test(key)) return 'exploded_layers';
  if (/infra|linux|network|chip|node|hardware|gpu/.test(key)) return 'infra_network';
  if (/ecosystem|globe|world|closing|verdict|orbit|comments/.test(key)) return 'orbital_ecosystem';
  if (/scale|balance|compare|versus|tradeoff/.test(key)) return 'balance_scale';
  if (/wave|frequency|signal|sound|resonance|energy/.test(key)) return 'wave_field';
  return 'neural_cube';
}

function resolveCoolBgHex(scene, ep, metaphor) {
  const theme = String(scene.backdrop_theme || ep.backdrop_theme || '').toLowerCase();
  if (['vs_showdown', 'distillation_flow', 'evidence_split'].includes(metaphor)) return '#191522';
  if (['benchmark_bars', 'looped_neural', 'timeline_track', 'gap_collapse'].includes(metaphor) || theme === 'ai') return '#131926';
  if (metaphor === 'money_web' || theme === 'finance') return '#141D1B';
  if (metaphor === 'rocket_launch' || theme === 'space') return '#111623';
  if (metaphor.startsWith('aircraft_') || metaphor.includes('airfoil') || metaphor.includes('stall') || metaphor.includes('flight') || metaphor.includes('cruise') || metaphor.includes('four_') || metaphor.includes('jet_')) return '#141B26';
  return '#161923';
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
const metaphor = inferMetaphor(scene, ep);
const bgHex = resolveCoolBgHex(scene, ep, metaphor);

const payload = {
  id: scene.id,
  type: scene.type,
  topic: ep.topic || '',
  title: ep.title || '',
  backdrop_theme: scene.backdrop_theme || ep.backdrop_theme || 'auto',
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
  bg: bgHex,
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
