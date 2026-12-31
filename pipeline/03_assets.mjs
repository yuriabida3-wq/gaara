#!/usr/bin/env node
/**
 * TechPulse Studio — Pipeline 03: Free, Legal Tech & Space Media Helper (v3)
 * Collects supporting photos, looping videos, and license metadata in licenses.json:
 *   1. Local screenshots & clips inside episodes/<id>/assets/* (zero key)
 *   2. NASA Image and Video Library API (zero key, public domain)
 *   3. Wikimedia Commons API (zero key, author + license URL)
 *   4. Openverse API (zero key anonymous tier, Creative Commons images)
 *   5. Pixabay API — photos & HD videos (optional free PIXABAY_API_KEY, 5,000 req/hr)
 *   6. Pexels API — photos & HD videos (optional free PEXELS_API_KEY, 200 req/hr, 20k/mo)
 *
 * Usage:
 *   node pipeline/03_assets.mjs episodes/<id>/episode.json --out out/assets [--query "AI chips"] [--limit 3]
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

async function fetchJson(url, extraHeaders = {}) {
  const resp = await fetch(url, {
    headers: {
      'User-Agent': 'TechPulseStudio/3.0 (media license helper)',
      ...extraHeaders,
    },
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
  return items
    .slice(0, limit)
    .map((item) => {
      const meta = item.data?.[0] || {};
      const link = item.links?.find((l) => l.rel === 'preview') || item.links?.[0];
      return {
        source: 'NASA Image & Video Library',
        media_type: 'image',
        title: meta.title || query,
        url: link?.href || '',
        author: meta.center || 'NASA',
        license: 'Public Domain (NASA Media Usage Guidelines)',
        license_url: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
        nasa_id: meta.nasa_id || '',
      };
    })
    .filter((x) => Boolean(x.url));
}

async function searchWikimedia(query, limit) {
  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*` +
    `&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(query)}` +
    `&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1600`;
  const data = await fetchJson(url);
  const pages = Object.values(data?.query?.pages || {});
  return pages
    .slice(0, limit)
    .map((p) => {
      const info = p.imageinfo?.[0] || {};
      const ext = info.extmetadata || {};
      const stripTags = (s) => String(s || '').replace(/<[^>]+>/g, '').trim();
      return {
        source: 'Wikimedia Commons',
        media_type: 'image',
        title: p.title || query,
        url: info.thumburl || info.url || '',
        author: stripTags(ext.Artist?.value) || 'Wikimedia Contributor',
        license: stripTags(ext.LicenseShortName?.value) || 'See license URL',
        license_url: stripTags(ext.LicenseUrl?.value) || info.descriptionurl || '',
      };
    })
    .filter((x) => Boolean(x.url));
}

async function searchOpenverse(query, limit) {
  // Reliable no-key Creative Commons search (anonymous tier works out of the box)
  const url =
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}` +
    `&page_size=${Math.max(1, Math.min(20, limit))}&license_type=commercial`;
  const data = await fetchJson(url);
  const results = data?.results || [];
  return results
    .slice(0, limit)
    .map((r) => ({
      source: 'Openverse (Creative Commons)',
      media_type: 'image',
      title: r.title || query,
      url: r.url || r.thumbnail || '',
      author: r.creator || 'Creative Commons Contributor',
      license: `${String(r.license || 'CC').toUpperCase()} ${r.license_version || ''}`.trim(),
      license_url: r.license_url || r.foreign_landing_url || '',
    }))
    .filter((x) => Boolean(x.url));
}

async function searchPixabay(query, limit) {
  const key = process.env.PIXABAY_API_KEY?.trim();
  if (!key) return [];
  const perPage = Math.max(3, limit);
  const photoUrl =
    `https://pixabay.com/api/?key=${encodeURIComponent(key)}` +
    `&q=${encodeURIComponent(query)}&image_type=photo&safesearch=true&per_page=${perPage}`;
  const videoUrl =
    `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}` +
    `&q=${encodeURIComponent(query)}&safesearch=true&per_page=${perPage}`;

  const [photosRes, videosRes] = await Promise.allSettled([
    fetchJson(photoUrl),
    fetchJson(videoUrl),
  ]);

  const out = [];
  if (photosRes.status === 'fulfilled') {
    for (const h of (photosRes.value?.hits || []).slice(0, limit)) {
      if (h.largeImageURL || h.webformatURL) {
        out.push({
          source: 'Pixabay',
          media_type: 'image',
          title: h.tags || query,
          url: h.largeImageURL || h.webformatURL,
          author: h.user || 'Pixabay Contributor',
          license: 'Pixabay Content License',
          license_url: 'https://pixabay.com/service/license-summary/',
        });
      }
    }
  }
  if (videosRes.status === 'fulfilled') {
    for (const v of (videosRes.value?.hits || []).slice(0, Math.min(2, limit))) {
      const mp4 = v.videos?.medium?.url || v.videos?.large?.url || v.videos?.small?.url || '';
      if (mp4) {
        out.push({
          source: 'Pixabay Video',
          media_type: 'video',
          title: v.tags || query,
          url: mp4,
          duration_sec: v.duration || 0,
          author: v.user || 'Pixabay Contributor',
          license: 'Pixabay Content License',
          license_url: 'https://pixabay.com/service/license-summary/',
        });
      }
    }
  }
  return out;
}

async function searchPexels(query, limit) {
  const key = process.env.PEXELS_API_KEY?.trim();
  if (!key) return [];
  const headers = { Authorization: key };
  const photoUrl = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=${limit}`;
  const videoUrl = `https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&per_page=${Math.min(3, limit)}`;

  const [photosRes, videosRes] = await Promise.allSettled([
    fetchJson(photoUrl, headers),
    fetchJson(videoUrl, headers),
  ]);

  const out = [];
  if (photosRes.status === 'fulfilled') {
    for (const p of (photosRes.value?.photos || []).slice(0, limit)) {
      const u = p.src?.large2x || p.src?.large || p.src?.original || '';
      if (u) {
        out.push({
          source: 'Pexels',
          media_type: 'image',
          title: p.alt || query,
          url: u,
          author: p.photographer || 'Pexels Contributor',
          license: 'Pexels License (Free commercial use, attribution appreciated)',
          license_url: 'https://www.pexels.com/license/',
        });
      }
    }
  }
  if (videosRes.status === 'fulfilled') {
    for (const v of (videosRes.value?.videos || []).slice(0, Math.min(2, limit))) {
      const best =
        (v.video_files || []).find((f) => f.quality === 'hd' && f.width >= 1080) ||
        (v.video_files || []).find((f) => f.file_type === 'video/mp4') ||
        null;
      if (best?.link) {
        out.push({
          source: 'Pexels Video',
          media_type: 'video',
          title: v.url || query,
          url: best.link,
          duration_sec: v.duration || 0,
          author: v.user?.name || 'Pexels Contributor',
          license: 'Pexels License (Free commercial use, attribution appreciated)',
          license_url: 'https://www.pexels.com/license/',
        });
      }
    }
  }
  return out;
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
    if (!['.png', '.jpg', '.jpeg', '.webp', '.webm', '.mp4'].includes(ext)) continue;
    const src = path.join(localAssetsDir, entry.name);
    const dst = path.join(outDir, entry.name);
    fs.copyFileSync(src, dst);
    copied.push({
      source: 'Local Episode Screenshot / Clip',
      media_type: ext === '.webm' || ext === '.mp4' ? 'video' : 'image',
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
    console.error('Usage: node pipeline/03_assets.mjs <episode.json> --out <dir> [--query "AI chips"] [--limit 3]');
    process.exit(1);
  }

  const episode = JSON.parse(fs.readFileSync(path.resolve(args.episode), 'utf-8'));
  const outDir = path.resolve(args.out);
  const limit = Math.max(1, Math.min(8, Number(args.limit || 3)));
  const query = String(args.query || episode.topic || episode.title || 'technology').trim();
  fs.mkdirSync(outDir, { recursive: true });

  const localAssets = collectLocalAssets(args.episode, outDir);
  const records = [...localAssets];

  const [nasa, wiki, openverse, pixabay, pexels] = await Promise.allSettled([
    searchNasa(query, limit),
    searchWikimedia(query, limit),
    searchOpenverse(query, limit),
    searchPixabay(query, limit),
    searchPexels(query, limit),
  ]);

  const providers = [
    ['NASA', nasa],
    ['Wikimedia', wiki],
    ['Openverse', openverse],
    ['Pixabay', pixabay],
    ['Pexels', pexels],
  ];
  for (const [name, res] of providers) {
    if (res.status === 'fulfilled') records.push(...res.value);
    else console.warn(`[assets] ${name} lookup skipped: ${res.reason?.message || res.reason}`);
  }

  const licenseLog = {
    episode_id: episode.id,
    query,
    total_assets: records.length,
    local_assets_copied: localAssets.length,
    openverse_enabled: true,
    pixabay_enabled: Boolean(process.env.PIXABAY_API_KEY?.trim()),
    pexels_enabled: Boolean(process.env.PEXELS_API_KEY?.trim()),
    assets: records,
  };

  const outPath = path.join(outDir, 'licenses.json');
  fs.writeFileSync(outPath, JSON.stringify(licenseLog, null, 2), 'utf-8');
  console.log(
    `[assets] Saved ${records.length} asset record(s) (${localAssets.length} local, Openverse ON, Pixabay=${licenseLog.pixabay_enabled}, Pexels=${licenseLog.pexels_enabled}) -> ${outPath}`
  );
}

main().catch((err) => {
  console.error(`[assets] Failed: ${err.message}`);
  process.exit(1);
});
