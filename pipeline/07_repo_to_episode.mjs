#!/usr/bin/env node
/**
 * TechPulse Studio — Pipeline 07: GitHub Repo-to-Explainer Episode Generator
 * Uses vendored doorlessai/explainer-video `core/repo-ingest.mjs` to turn any
 * `owner/repo` slug or GitHub URL into a validated TechPulse Studio episode JSON
 * combining Remotion documentary scenes + ExplainerStage 3D launch styles.
 *
 * Usage:
 *   node pipeline/07_repo_to_episode.mjs <owner/repo|https://github.com/...> [--out episodes/<slug>/episode.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { resolveRepoOrUrlPayload, encodePayloadBase64Url, parseGitHubSlug } from '../vendor/explainer-video/core/repo-ingest.mjs';

function slugify(raw) {
  return String(raw || 'repo-explainer')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'repo-explainer';
}

export function buildEpisodeFromRepoMeta(meta) {
  const safeName = meta.name || meta.fullName || 'Open Source Repo';
  const fullName = meta.fullName || safeName;
  const slug = slugify(`${meta.owner || ''}-${safeName}`);
  const starsText = typeof meta.stars === 'number' && meta.stars > 0
    ? `${meta.stars.toLocaleString('en-US')} GitHub stars`
    : 'Open-source repository';
  const langText = meta.language || 'TypeScript';
  const licenseText = meta.license || 'MIT';
  const installCmd = meta.installCmd || `git clone https://github.com/${fullName}`;
  const repoUrl = meta.url || `https://github.com/${fullName}`;
  const tagline = (meta.description || `Explore how ${safeName} works under the hood.`).slice(0, 140);

  const payload = {
    name: safeName,
    repo: fullName,
    tagline,
    stars: typeof meta.stars === 'number' ? meta.stars : 0,
    language: langText,
    license: licenseText,
    install: installCmd,
    url: repoUrl,
  };
  const encodedPayload = encodePayloadBase64Url(payload);

  const episode = {
    id: `repo-${slug}`.slice(0, 62),
    title: `${safeName}: Architecture & Code Review`,
    slug: `repo-${slug}`.slice(0, 62),
    topic: `${langText} open-source engineering`,
    format: 'short',
    accent: 'amber',
    backdrop_theme: 'ai',
    style_blueprint: 'deep_explainer',
    voice_mode: 'synthetic_disclosed',
    render_engine: 'explainer_stage',
    bgm_style: 'cyber_grid',
    signature_test: 'The Clone-to-Value Test',
    creator_pov: `${safeName} stands out because it solves a concrete ${langText} workflow bottleneck with clean, auditable ${licenseText}-licensed code rather than locking you into a closed cloud API.`,
    community_prompt: `Would you run ${safeName} in production today, or what's still missing?`,
    is_demo: false,
    open_loop: `How does ${safeName} actually work under the hood — and where are the real trade-offs?`,
    payoff_scene_id: 's05-caveat',
    repo_meta: {
      fullName,
      name: safeName,
      owner: meta.owner || '',
      url: repoUrl,
      description: tagline,
      stars: typeof meta.stars === 'number' ? meta.stars : 0,
      language: langText,
      license: licenseText,
      installCmd,
    },
    sources: [
      {
        id: 'repo',
        label: `${fullName} GitHub repository & README`,
        publisher: 'GitHub',
        url: repoUrl,
        published_at: new Date().toISOString().slice(0, 10),
      },
    ],
    packaging: {
      title_options: [
        `${safeName} Explained in 45 Seconds`,
        `Inside ${fullName}: Worth the Hype?`,
        `How ${safeName} Works Under the Hood`,
      ],
      thumbnail_text: safeName.split(/[\s-_]+/).slice(0, 3).join(' ').toUpperCase(),
      description: `A fast, source-grounded engineering breakdown of ${fullName} (${starsText}, ${langText}, ${licenseText}).\n\nRepository: ${repoUrl}\nInstall: ${installCmd}`,
      tags: [safeName, langText, 'open source', 'github', 'software engineering', 'explainer'],
      ai_disclosure_note: 'Generated with procedural 3D/code visuals from repository metadata; synthetic narration disclosed.',
    },
    scenes: [
      {
        id: 's01-hook',
        type: 'hook_slam',
        duration_sec: 4.8,
        chapter: 'Cold Open',
        export_short: true,
        short_hook: `${safeName} explained fast`,
        voice_style: 'Crisp, curious developer tone with forward momentum',
        sfx: 'impact',
        engine: 'explainer_stage',
        style_id: 'cinematic-explainer-film',
        visual_metaphor: 'neural_cube',
        visual_cue: safeName.toUpperCase().slice(0, 18),
        anchor_word: 'hood',
        sfx_events: [
          { t: 0.05, sfx: 'stamp', gain: 0.85 },
          { t: 0.4, sfx: 'whoosh', gain: 0.6 },
        ],
        source_ids: ['repo'],
        narration: `Here's what ${safeName} actually does under the hood, and why developers are paying attention.`,
        data: {
          eyebrow: fullName,
          headline: `${safeName} Under the Hood`,
          subline: tagline,
          stakes: `${starsText} · ${langText} · ${licenseText}`,
          visual_metaphor: 'neural_cube',
        },
      },
      {
        id: 's02-launch-3d',
        type: 'evidence_pan',
        duration_sec: 6.5,
        chapter: 'System Launch',
        export_short: true,
        short_hook: 'See the architecture live',
        voice_style: 'Measured analytical walkthrough',
        sfx: 'whoosh',
        engine: 'explainer_stage',
        style_id: 'cinematic-explainer-film',
        visual_metaphor: 'infra_network',
        visual_cue: langText.toUpperCase(),
        anchor_word: 'code',
        style_payload: { ...payload, encoded: encodedPayload },
        sfx_events: [
          { t: 0.1, sfx: 'whoosh', gain: 0.7 },
          { t: 1.8, sfx: 'data_tick', gain: 0.55 },
          { t: 4.2, sfx: 'chime', gain: 0.6 },
        ],
        source_ids: ['repo'],
        narration: `Built primarily in ${langText}, ${safeName} packages its workflow so you can inspect every moving part directly in code.`,
        data: {
          eyebrow: '3D Architecture Walkthrough',
          headline: 'How the Pipeline Connects',
          subline: tagline,
          image_caption: `${fullName} · Live ExplainerStage scene`,
          visual_metaphor: 'infra_network',
        },
      },
      {
        id: 's03-install',
        type: 'terminal_demo',
        duration_sec: 6.0,
        chapter: 'Quickstart',
        export_short: false,
        voice_style: 'Clear hands-on tutorial pace',
        sfx: 'ping',
        engine: 'explainer_stage',
        style_id: 'cinematic-explainer-film',
        visual_metaphor: 'vault_vs_file',
        visual_cue: 'LOCAL RUN',
        anchor_word: 'freely',
        sfx_events: [
          { t: 0.15, sfx: 'data_tick', gain: 0.6 },
          { t: 0.45, sfx: 'data_tick', gain: 0.5 },
          { t: 2.2, sfx: 'chime', gain: 0.65 },
        ],
        source_ids: ['repo'],
        narration: `Getting started takes a single command in your terminal, with ${licenseText} licensing so you can audit or fork it freely.`,
        data: {
          eyebrow: 'Clone-to-Value Check',
          headline: 'One Command to Run',
          prompt_cmd: installCmd,
          terminal_lines: [
            `→ Repo: ${fullName}`,
            `→ Stack: ${langText} (${licenseText})`,
            `→ Traction: ${starsText}`,
          ],
          output_badge: 'READY',
          visual_metaphor: 'vault_vs_file',
        },
      },
      {
        id: 's04-traction',
        type: 'big_stat',
        duration_sec: 5.5,
        chapter: 'Community Signal',
        export_short: false,
        voice_style: 'Calm, grounded emphasis on numbers',
        sfx: 'riser',
        engine: 'explainer_stage',
        style_id: 'cinematic-explainer-film',
        visual_metaphor: 'orbital_ecosystem',
        visual_cue: typeof meta.stars === 'number' && meta.stars > 0 ? `${meta.stars.toLocaleString('en-US')} STARS` : 'OPEN SOURCE',
        anchor_word: typeof meta.stars === 'number' && meta.stars > 0 ? 'curiosity' : 'verify',
        sfx_events: [
          { t: 0.1, sfx: 'riser', gain: 0.6 },
          { t: 1.4, sfx: 'pop', gain: 0.7 },
        ],
        source_ids: ['repo'],
        narration: typeof meta.stars === 'number' && meta.stars > 0
          ? `It currently holds ${starsText}, showing strong developer curiosity around local-first tooling.`
          : `It ships openly on GitHub under ${licenseText}, letting engineers verify every dependency directly.`,
        data: {
          eyebrow: 'Repository Signal',
          headline: 'Community Footprint',
          stat_value: typeof meta.stars === 'number' && meta.stars > 0 ? meta.stars : 100,
          stat_suffix: typeof meta.stars === 'number' && meta.stars > 0 ? '★' : '%',
          stat_decimals: 0,
          stat_label: typeof meta.stars === 'number' && meta.stars > 0 ? 'GitHub Stars' : 'Open Source',
          delta: `${langText} · ${licenseText}`,
          ring_percent: 82,
          visual_metaphor: 'orbital_ecosystem',
        },
      },
      {
        id: 's05-caveat',
        type: 'tweet_card',
        duration_sec: 6.5,
        chapter: 'My Honest Take',
        export_short: true,
        short_hook: 'The real catch before adopting',
        voice_style: 'Candid, balanced senior engineer take',
        sfx: 'ping',
        engine: 'explainer_stage',
        style_id: 'cinematic-explainer-film',
        visual_metaphor: 'evidence_split',
        visual_cue: 'THE CATCH',
        anchor_word: 'production',
        sfx_events: [
          { t: 0.1, sfx: 'paper_flip', gain: 0.65 },
          { t: 3.0, sfx: 'radar_ping', gain: 0.5 },
        ],
        source_ids: ['repo'],
        narration: `Here's the catch: open-source repos give you full control, but check maintenance cadence and dependencies before wiring it into production.`,
        data: {
          eyebrow: 'Honest Caveat',
          headline: 'Trade-Offs Before You Adopt',
          handle: `@${meta.owner || 'github'}`,
          display_name: fullName,
          verified: false,
          post_date: new Date().toISOString().slice(0, 10),
          quote: tagline,
          caveat: 'Always inspect runtime dependencies, CI setup, and recent commit activity before production use.',
          verdict: `Solid ${licenseText} starting point for ${langText} builders.`,
          visual_metaphor: 'evidence_split',
        },
      },
    ],
  };

  return episode;
}

export async function generateRepoEpisode(target) {
  const slug = parseGitHubSlug(target);
  const res = await resolveRepoOrUrlPayload(target);
  const rawMeta = res?.payload || res || {};
  const merged = {
    fullName: rawMeta.repo || rawMeta.repoSlug || rawMeta.fullName || slug?.fullName || rawMeta.name || target,
    name: rawMeta.name || rawMeta.title || slug?.name || 'project',
    owner: slug?.owner || (String(rawMeta.repo || '').includes('/') ? String(rawMeta.repo).split('/')[0] : ''),
    url: rawMeta.url || rawMeta.homepage || (slug ? `https://github.com/${slug.fullName}` : ''),
    description: rawMeta.tagline || rawMeta.subtitle || rawMeta.description || '',
    stars: typeof rawMeta.stars === 'number' ? rawMeta.stars : Number(String(rawMeta.stars || '').replace(/[^\d]/g, '')) || 0,
    language: rawMeta.language || rawMeta.lang || 'JavaScript',
    license: rawMeta.license || 'MIT',
    installCmd: rawMeta.install || rawMeta.installCmd || (slug ? `git clone https://github.com/${slug.fullName}` : ''),
  };
  return buildEpisodeFromRepoMeta(merged);
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isCli) {
  const target = process.argv[2];
  const outIdx = process.argv.indexOf('--out');
  const outPath = outIdx !== -1 ? process.argv[outIdx + 1] : null;
  if (!target) {
    console.error('Usage: node pipeline/07_repo_to_episode.mjs <owner/repo|url> [--out episode.json]');
    process.exit(1);
  }
  generateRepoEpisode(target)
    .then((episode) => {
      if (outPath) {
        const dest = path.resolve(process.cwd(), outPath);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, JSON.stringify(episode, null, 2) + '\n', 'utf-8');
        console.log(`Saved repo explainer episode to ${dest}`);
      } else {
        console.log(JSON.stringify(episode, null, 2));
      }
    })
    .catch((err) => {
      console.error('Repo ingest failed:', err.message);
      process.exit(1);
    });
}
