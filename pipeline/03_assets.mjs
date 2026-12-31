#!/usr/bin/env node
/**
 * TechPulse Studio — Pipeline 03: Free, Legal Tech & Space Media Helper
 * Collects supporting assets and writes a clear licenses.json log from:
 *   1. Local screenshots inside episodes/<id>/assets/*
 *   2. NASA Image and Video Library API (public domain — great for SpaceX/Starship/Mars/tech)
 *   3. Wikimedia Commons API (records author + license URL)
 *   4. Optional Pixabay API if PIXABAY_API_KEY is set in the environment
 * Note: Pexels API is intentionally not used because new Pexels API keys are paused.
 *
 * Usage:
 *   node pipeline/03_assets.mjs episodes/<id>/episode.json --out out/assets [--query "Starship launch"] [--limit 4]
 */
import fs from 'fs';
import path from 'path';

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      out[a.slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    } else if (!out.episode) {
      out.episode = a;
    }
  }
  return out;
}

async function fetchJson(url) {
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'TechPulseStudio/1.0 (local media helper)' },
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} for ${url}`);
  }
  return resp.json();
}

async function searchNasa(query, limit) {
  const url = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=${limit}`;
  const data = await fetchJson(url);
  const items = data?.collection?.items || [];
  return items.slice(0, limit).map((item) => {
    const meta = item.data?.[0] || {};
    const link = item.links?.find((l) => l.rel === 'preview') || item.links?.[0];
    return {
      source: 'NASA Image & Video Library',
      title: meta.title || query,
      url: link?.href || '',
      author: meta.center || 'NASA',
      license: 'Public Domain (NASA Media Usage Guidelines)',
      license_url: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
      nasa_id: meta.nasa_id || '',
    };
  }).filter((x) => Boolean(x.url));
}

async function searchWikimedia(query, limit) {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*` +
    `&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(query)}` +
    `&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1600`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages || {});
  return pages.slice(0, limit).map((p) => {
    const info = p.imageinfo?.[0] || {};
    const ext = info.extmetadata || {};
    const stripTags = (s) => String(s || '').replace(/<[^>]+>/g, '').trim();
    return {
      source: 'Wikimedia Commons',
      title: p.title || query,
      url: info.thumburl || info.url || '',
      author: stripTags(ext.Artist?.value) || 'Wikimedia Contributor',
      license: stripTags(ext.LicenseShortName?.value) || 'See license URL',
      license_url: stripTags(ext.LicenseUrl?.value) || info.descriptionurl || '',
    };
  }).filter((x) => Boolean(x.url));
}

async function searchPixabay(query, limit) {
  const key = process.env.PIXABAY_API_KEY?.trim();
  if (!key) return [];
  const url =
    `https://pixabay.com/api/?key=${encodeURIComponent(key)}` +
    `&q=${encodeURIComponent(query)}&image_type=photo&safesearch=true&per_page=${Math.max(3, limit)}`;
  const data = await fetchJson(url);
  const hits = data?.hits || [];
  return hits.slice(0, limit).map((h) => ({
    source: 'Pixabay',
    title: h.tags || query,
    url: h.largeImageURL || h.webformatURL || '',
    author: h.user || 'Pixabay Contributor',
    license: 'Pixabay Content License',
    license_url: 'https://pixabay.com/service/license-summary/',
  })).filter((x) => Boolean(x.url));
}

function collectLocalAssets(episodeFile, outDir) {
  const epDir = path.dirname(path.resolve(episodeFile));
  const localAssetsDir = path.join(epDir, 'assets');
  if (!fs.existsSync(localAssetsDir)) return [];

  const entries = fs.readdirSync(localAssetsDir, { withFileTypes: true });
  const copied = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!['.png', '.jpg', '.jpeg', '.webp', '.webm'].includes(ext)) continue;
    const src = path.join(localAssetsDir, entry.name);
    const dst = path.join(outDir, entry.name);
    fs.copyFileSync(src, dst);
    copied.push({
      source: 'Local Episode Screenshot / Clip',
      title: entry.name,
      local_path: path.relative(process.cwd(), dst),
      author: 'User-supplied',
      license: 'User-owned / fair-use evidence screenshot',
      license_url: '',
    });
  }
  return copied;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.episode || !args.out) {
    console.error('Usage: node pipeline/03_assets.mjs <episode.json> --out <dir> [--query "Starship"] [--limit 3]');
    process.exit(1);
  }

  const episode = JSON.parse(fs.readFileSync(path.resolve(args.episode), 'utf-8'));
  const outDir = path.resolve(args.out);
  const limit = Math.max(1, Math.min(8, Number(args.limit || 3)));
  const query = String(args.query || episode.topic || episode.title || 'technology').trim();
  fs.mkdirSync(outDir, { recursive: true });

  const localAssets = collectLocalAssets(args.episode, outDir);
  const records = [...localAssets];

  const [nasa, wiki, pixabay] = await Promise.allSettled([
    searchNasa(query, limit),
    searchWikimedia(query, limit),
    searchPixabay(query, limit),
  ]);

  if (nasa.status === 'fulfilled') records.push(...nasa.value);
  else console.warn(`[assets] NASA lookup skipped: ${nasa.reason?.message || nasa.reason}`);

  if (wiki.status === 'fulfilled') records.push(...wiki.value);
  else console.warn(`[assets] Wikimedia lookup skipped: ${wiki.reason?.message || wiki.reason}`);

  if (pixabay.status === 'fulfilled') records.push(...pixabay.value);
  else console.warn(`[assets] Pixabay lookup skipped: ${pixabay.reason?.message || pixabay.reason}`);

  const licenseLog = {
    episode_id: episode.id,
    query,
    total_assets: records.length,
    local_assets_copied: localAssets.length,
    pixabay_enabled: Boolean(process.env.PIXABAY_API_KEY?.trim()),
    assets: records,
  };

  const outPath = path.join(outDir, 'licenses.json');
  fs.writeFileSync(outPath, JSON.stringify(licenseLog, null, 2), 'utf-8');
  console.log(`[assets] Saved ${records.length} asset record(s) (${localAssets.length} local) -> ${outPath}`);
}

main().catch((err) => {
  console.error(`[assets] Failed: ${err.message}`);
  process.exit(1);
});
