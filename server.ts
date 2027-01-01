import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const ROOT_DIR = process.cwd();
const EPISODES_DIR = path.resolve(ROOT_DIR, 'episodes');

// Shared Gemini client for structured episode script generation
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Dedicated v1beta Gemini client for TTS auditioning (Fenrir voice)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const SYSTEM_PROMPT = `You are a Principal Motion-Graphics Engineer and YouTube Retention Director for a universal faceless documentary & explainer video studio covering ANY category (tech, AI, space, finance, business, cooking, health, history, science, travel, sports, nature, and breaking news).
Transform the user's verified notes into a strict JSON episode conforming to the schema.

HARD RULES:
1. ZERO fluff intros. Ban "Welcome back", "Hey guys", "In this video", "What's up everyone", "Before we get started", "Smash that like".
2. Scene 1 MUST be type "hook_slam" (2.0-5.5s) opening immediately with contradiction, shock, or measurable stakes, and define open_loop + payoff_scene_id.
3. Pattern interrupt every 5-10 seconds. Vary scene types across: hook_slam, vs_battle, big_stat, bench_race, headline_zoom, terminal_demo, tweet_card, evidence_pan, timeline_node, chapter_bumper. Never repeat the same scene type back-to-back.
4. Always include at least one honest caveat/trade-off in data.caveat ("Show the Catch").
5. ANTI-HALLUCINATION: Extract sources from the pasted notes into sources[] with short IDs ("s1", "s2"...). Every non-bumper scene MUST cite one or more valid IDs from sources[] in source_ids. Do NOT invent numbers, dates, or quotes not supported by the notes; if a note lacks a URL, use the source domain or publisher URL only when explicitly provided, otherwise https://example.com/needs-source-url and flag it inside label.
6. DYNAMIC BACKDROPS & B-ROLL: Set episode backdrop_theme to "auto" (or best fit from "studio", "space", "ai", "finance", "nature"). On every non-bumper scene, provide a concrete 2-4 word filmable stock query in broll_query matching what that scene literally discusses (e.g. "solar panel sunrise", "stock market board", "espresso pour kitchen", "server rack blue light") — avoid abstract words like "concept" or "innovation". Optionally set scene.backdrop_theme if that specific scene shifts setting, and media_kind ("auto", "photo", or "video").
7. If format === "long", tag 3-5 self-contained climax scenes with export_short: true and include a punchy 2-second short_hook (<=90 chars) on each tagged scene.
8. VOICE DIRECTION: Add crisp voice_style acting direction on every scene for calm, measured documentary pacing (no frantic hype shouting) compatible with Gemini TTS "Fenrir" or hybrid human recording.
9. THE AI GRID × FARZAD BLUEPRINT & YOUTUBE MONETIZATION ("SWAP TEST"):
   - Populate style_blueprint ("ai_grid_farzad" | "head_to_head" | "deep_explainer" | "post_mortem") to keep structural variety across uploads.
   - Use calm, first-principles unit economics (cost-per-outcome, real bottlenecks) and hook-and-zoom-out framing (micro event → macro implications).
   - For "ai_grid_farzad": cold open + open loop → strip PR hype → repeating Setup→Tension→Payoff proof → decisive "My Honest Take".
   - Always populate signature_test (recurring trademark rubric, e.g. "The Dollar-Per-Solved-Task Test"), creator_pov (defensible human thesis, never bland "time will tell"), voice_mode, and community_prompt (pinned comment debate question).
   - Include at least one primary-receipt scene (evidence_pan, headline_zoom, or tweet_card) grounded in sources[].
10. Include packaging with 3 punchy title_options, thumbnail_text (<=4 words), source-credited description, tags, and honest ai_disclosure_note aligned with YouTube Altered/Synthetic Content disclosure.`;

const EPISODE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    slug: { type: 'string' },
    topic: { type: 'string' },
    format: { type: 'string', enum: ['short', 'long'] },
    accent: { type: 'string', enum: ['cyan', 'red', 'amber', 'violet'] },
    backdrop_theme: { type: 'string', enum: ['auto', 'studio', 'space', 'ai', 'finance', 'nature'] },
    style_blueprint: {
      type: 'string',
      enum: ['ai_grid_farzad', 'head_to_head', 'deep_explainer', 'post_mortem'],
    },
    voice_mode: {
      type: 'string',
      enum: ['human_only', 'hybrid_intro_outro', 'synthetic_disclosed'],
    },
    signature_test: { type: 'string' },
    creator_pov: { type: 'string' },
    community_prompt: { type: 'string' },
    target_audience: { type: 'string' },
    open_loop: { type: 'string' },
    payoff_scene_id: { type: 'string' },
    sources: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          label: { type: 'string' },
          publisher: { type: 'string' },
          url: { type: 'string' },
          published_at: { type: 'string' },
        },
        required: ['id', 'label', 'publisher', 'url', 'published_at'],
      },
    },
    packaging: {
      type: 'object',
      properties: {
        title_options: { type: 'array', items: { type: 'string' } },
        thumbnail_text: { type: 'string' },
        description: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        ai_disclosure_note: { type: 'string' },
      },
      required: ['title_options', 'thumbnail_text', 'description', 'tags', 'ai_disclosure_note'],
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          type: {
            type: 'string',
            enum: [
              'hook_slam',
              'vs_battle',
              'big_stat',
              'bench_race',
              'headline_zoom',
              'terminal_demo',
              'tweet_card',
              'evidence_pan',
              'timeline_node',
              'chapter_bumper',
            ],
          },
          duration_sec: { type: 'number' },
          chapter: { type: 'string' },
          export_short: { type: 'boolean' },
          short_hook: { type: 'string' },
          voice_style: { type: 'string' },
          sfx: { type: 'string', enum: ['none', 'impact', 'whoosh', 'riser', 'ping'] },
          backdrop_theme: { type: 'string', enum: ['auto', 'studio', 'space', 'ai', 'finance', 'nature'] },
          broll_query: { type: 'string' },
          media_kind: { type: 'string', enum: ['auto', 'photo', 'video'] },
          source_ids: { type: 'array', items: { type: 'string' } },
          narration: { type: 'string' },
          data: {
            type: 'object',
            properties: {
              eyebrow: { type: 'string' },
              headline: { type: 'string' },
              subline: { type: 'string' },
              stakes: { type: 'string' },
              verdict: { type: 'string' },
              caveat: { type: 'string' },
              stat_value: { type: 'number' },
              stat_prefix: { type: 'string' },
              stat_suffix: { type: 'string' },
              stat_decimals: { type: 'integer' },
              stat_label: { type: 'string' },
              delta: { type: 'string' },
              ring_percent: { type: 'number' },
              publication: { type: 'string' },
              article_date: { type: 'string' },
              highlight_phrase: { type: 'string' },
              excerpt: { type: 'string' },
              prompt_cmd: { type: 'string' },
              terminal_lines: { type: 'array', items: { type: 'string' } },
              output_badge: { type: 'string' },
              handle: { type: 'string' },
              display_name: { type: 'string' },
              verified: { type: 'boolean' },
              post_date: { type: 'string' },
              quote: { type: 'string' },
              highlight_words: { type: 'string' },
              image_url: { type: 'string' },
              image_caption: { type: 'string' },
              callout_x: { type: 'number' },
              callout_y: { type: 'number' },
              callout_label: { type: 'string' },
              chapter_number: { type: 'string' },
              left: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  subtitle: { type: 'string' },
                  metric_label: { type: 'string' },
                  value: { type: 'number' },
                  max_value: { type: 'number' },
                  unit: { type: 'string' },
                  winner: { type: 'boolean' },
                },
                required: ['name', 'subtitle', 'metric_label', 'value', 'max_value', 'unit'],
              },
              right: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  subtitle: { type: 'string' },
                  metric_label: { type: 'string' },
                  value: { type: 'number' },
                  max_value: { type: 'number' },
                  unit: { type: 'string' },
                  winner: { type: 'boolean' },
                },
                required: ['name', 'subtitle', 'metric_label', 'value', 'max_value', 'unit'],
              },
              rows: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    value: { type: 'number' },
                    max_value: { type: 'number' },
                    unit: { type: 'string' },
                    highlight: { type: 'boolean' },
                    note: { type: 'string' },
                  },
                  required: ['label', 'value', 'max_value', 'unit'],
                },
              },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    date: { type: 'string' },
                    title: { type: 'string' },
                    detail: { type: 'string' },
                    active: { type: 'boolean' },
                  },
                  required: ['date', 'title', 'detail'],
                },
              },
            },
            required: ['headline'],
          },
        },
        required: ['id', 'type', 'duration_sec', 'source_ids', 'narration', 'data'],
      },
    },
  },
  required: ['id', 'title', 'slug', 'topic', 'format', 'accent', 'sources', 'packaging', 'scenes'],
};

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

const BROLL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const BROLL_MAX_CACHE_ENTRIES = 200;
interface BrollCandidate {
  url: string;
  kind: 'image' | 'video';
  source: string;
  author: string;
  title: string;
  width: number;
  height: number;
  score: number;
}
const brollMemoryCache = new Map<string, { ts: number; items: BrollCandidate[] }>();

const BROLL_SPACE_RE =
  /\b(space|starship|spacex|rocket|orbit|orbital|mars|moon|lunar|nasa|booster|raptor|re-?entry|galaxy|planet|satellite|launch|astronaut|asteroid|comet|cosmos|telescope|mechazilla|spacecraft|nebula|heat\s?shield)\b/i;

const BROLL_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'over', 'after', 'before',
  'about', 'your', 'their', 'there', 'which', 'would', 'could', 'should', 'what', 'when',
  'where', 'while', 'have', 'been', 'will', 'just', 'like', 'more', 'most', 'very', 'than',
  'then', 'they', 'them', 'also', 'some', 'only', 'make', 'makes', 'made', 'even', 'here',
  'were', 'being', 'does', 'did', 'not', 'but', 'are', 'was', 'can', 'how', 'why', 'who',
  'our', 'its', 'out', 'all', 'any', 'new', 'now', 'one', 'two', 'three', 'first', 'second',
  'next', 'real', 'actually', 'true', 'really', 'video', 'short', 'episode', 'chapter',
]);

const BROLL_CATEGORY_RULES: Array<[string, RegExp]> = [
  ['computer', /\b(ai|llm|claude|gemini|opus|model|code|coding|software|developer|server|chip|gpu|nvidia|cyber|data|algorithm|computer|terminal|quantum|robot|tech)\b/i],
  ['science', /\b(space|rocket|starship|spacex|orbit|mars|moon|nasa|physics|chemistry|lab|research|quantum|atom|telescope|energy|plasma|thermal|science)\b/i],
  ['business', /\b(finance|stock|market|invest|crypto|bitcoin|bank|economy|inflation|price|cost|dollar|billion|million|revenue|profit|ipo|trading|wealth|tax|budget|office|startup|business)\b/i],
  ['health', /\b(health|medical|doctor|hospital|fitness|workout|sleep|brain|mental|medicine|vitamin|diet|nutrition|wellbeing|therapy)\b/i],
  ['food', /\b(food|cook|cooking|recipe|kitchen|meal|chef|coffee|tea|restaurant|baking|pasta|bread|fruit|vegetable)\b/i],
  ['nature', /\b(nature|forest|ocean|sea|river|mountain|wildlife|tree|flower|climate|weather|aurora|sunset|earth|eco|solar|wind|planet)\b/i],
  ['transportation', /\b(car|ev|tesla|truck|train|plane|airplane|aviation|ship|highway|traffic|autonomous|driving|vehicle|flight)\b/i],
  ['industry', /\b(factory|manufacturing|steel|welding|construction|engineering|turbine|industrial|machinery|warehouse)\b/i],
  ['buildings', /\b(city|architecture|skyscraper|bridge|downtown|home|house|apartment|real estate|urban|interior|building)\b/i],
  ['sports', /\b(sport|football|soccer|basketball|tennis|run|running|marathon|athlete|gym|olympic|race)\b/i],
  ['travel', /\b(travel|vacation|airport|beach|island|hotel|passport|tourism|europe|japan|cityscape|adventure)\b/i],
  ['education', /\b(learn|school|university|student|book|study|history|lesson|tutorial|course|library|education)\b/i],
  ['music', /\b(music|song|concert|guitar|piano|studio|audio|podcast|sound|headphone|vinyl)\b/i],
  ['people', /\b(people|team|meeting|crowd|family|portrait|worker|founder|ceo|interview|human)\b/i],
];

function extractBrollKeywords(text: string, maxWords = 4): string {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !BROLL_STOP_WORDS.has(w) && !/^\d+$/.test(w));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of tokens) {
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(t);
    if (out.length >= maxWords) break;
  }
  return out.join(' ');
}

function detectBrollCategory(text: string): string {
  for (const [cat, re] of BROLL_CATEGORY_RULES) {
    if (re.test(text)) return cat;
  }
  return '';
}

function isSafeHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchBrollJson(url: string, headers: Record<string, string> = {}) {
  const resp = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { 'User-Agent': 'TechPulseStudio/5.0 (preview b-roll)', ...headers },
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

async function queryBrollPool(
  query: string,
  preferVertical: boolean,
  preferVideo: boolean,
  allowNasa: boolean,
  category: string
): Promise<BrollCandidate[]> {
  const key = JSON.stringify({ q: query.toLowerCase(), preferVertical, preferVideo, allowNasa, category });
  const hit = brollMemoryCache.get(key);
  if (hit && Date.now() - hit.ts < BROLL_CACHE_TTL_MS) {
    return hit.items;
  }

  const pixabayKey = process.env.PIXABAY_API_KEY?.trim();
  const pexelsKey = process.env.PEXELS_API_KEY?.trim();
  const pixOrient = preferVertical ? 'vertical' : 'horizontal';
  const pexOrient = preferVertical ? 'portrait' : 'landscape';
  const catParam = category ? `&category=${encodeURIComponent(category)}` : '';

  const tasks: Array<Promise<BrollCandidate[]>> = [];

  if (pixabayKey) {
    tasks.push(
      fetchBrollJson(
        `https://pixabay.com/api/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(query)}` +
          `&image_type=photo&orientation=${pixOrient}${catParam}&safesearch=true&order=popular&min_width=800&per_page=8`
      ).then((d) =>
        ((d?.hits || []) as Array<Record<string, unknown>>)
          .map((h) => ({
            url: String(h.largeImageURL || h.webformatURL || ''),
            kind: 'image' as const,
            source: 'Pixabay',
            author: String(h.user || 'Pixabay'),
            title: String(h.tags || query),
            width: Number(h.imageWidth || h.webformatWidth || 0),
            height: Number(h.imageHeight || h.webformatHeight || 0),
            score: 85 + Math.min(25, Math.log10(Number(h.likes || 1) + 1) * 10),
          }))
          .filter((x) => isSafeHttpsUrl(x.url))
      )
    );
    if (preferVideo) {
      tasks.push(
        fetchBrollJson(
          `https://pixabay.com/api/videos/?key=${encodeURIComponent(pixabayKey)}&q=${encodeURIComponent(query)}` +
            `&video_type=film${catParam}&safesearch=true&order=popular&per_page=5`
        ).then((d) =>
          ((d?.hits || []) as Array<Record<string, unknown>>)
            .map((h) => {
              const vids = (h.videos || {}) as Record<string, { url?: string; width?: number; height?: number }>;
              const pick = vids.small?.url ? vids.small : vids.medium?.url ? vids.medium : vids.tiny;
              return {
                url: String(pick?.url || ''),
                kind: 'video' as const,
                source: 'Pixabay Video',
                author: String(h.user || 'Pixabay'),
                title: String(h.tags || query),
                width: Number(pick?.width || 0),
                height: Number(pick?.height || 0),
                score: 105 + Math.min(20, Math.log10(Number(h.likes || 1) + 1) * 8),
              };
            })
            .filter((x) => isSafeHttpsUrl(x.url))
        )
      );
    }
  }

  if (pexelsKey) {
    tasks.push(
      fetchBrollJson(
        `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=${pexOrient}&per_page=5`,
        { Authorization: pexelsKey }
      ).then((d) =>
        ((d?.photos || []) as Array<Record<string, unknown>>)
          .map((p) => {
            const src = (p.src || {}) as Record<string, string>;
            return {
              url: String(src.large2x || src.large || src.original || ''),
              kind: 'image' as const,
              source: 'Pexels',
              author: String(p.photographer || 'Pexels'),
              title: String(p.alt || query),
              width: Number(p.width || 0),
              height: Number(p.height || 0),
              score: 78,
            };
          })
          .filter((x) => isSafeHttpsUrl(x.url))
      )
    );
  }

  if (allowNasa) {
    tasks.push(
      fetchBrollJson(
        `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=image&page_size=5`
      ).then((d) => {
        const items = (d?.collection?.items || []) as Array<{
          data?: Array<{ title?: string; center?: string }>;
          links?: Array<{ rel?: string; href?: string }>;
        }>;
        return items
          .map((item) => {
            const meta = item.data?.[0] || {};
            const link = item.links?.find((l) => l.rel === 'preview') || item.links?.[0];
            return {
              url: String(link?.href || ''),
              kind: 'image' as const,
              source: 'NASA',
              author: String(meta.center || 'NASA'),
              title: String(meta.title || query),
              width: 1200,
              height: 900,
              score: 62,
            };
          })
          .filter((x) => isSafeHttpsUrl(x.url));
      })
    );
  }

  // Always include zero-key Wikimedia Commons + Openverse as universal fallbacks
  tasks.push(
    fetchBrollJson(
      `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=6` +
        `&gsrsearch=${encodeURIComponent(query)}&prop=imageinfo&iiprop=url|size&iiurlwidth=1280`
    ).then((d) => {
      const pages = Object.values((d?.query?.pages || {}) as Record<string, { title?: string; imageinfo?: Array<Record<string, unknown>> }>);
      return pages
        .map((p) => {
          const info = p.imageinfo?.[0] || {};
          return {
            url: String(info.thumburl || info.url || ''),
            kind: 'image' as const,
            source: 'Wikimedia',
            author: 'Wikimedia Commons',
            title: String(p.title || query),
            width: Number(info.thumbwidth || info.width || 0),
            height: Number(info.thumbheight || info.height || 0),
            score: 46,
          };
        })
        .filter(
          (x) =>
            isSafeHttpsUrl(x.url) &&
            /\.(jpe?g|png|webp)(\?|$)/i.test(x.url) &&
            !/\.(pdf|djvu|svg|tif|tiff)(\/|$|\?)/i.test(`${x.title} ${x.url}`)
        );
    })
  );

  tasks.push(
    fetchBrollJson(
      `https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=6&license_type=commercial`
    ).then((d) =>
      ((d?.results || []) as Array<Record<string, unknown>>)
        .map((r) => ({
          url: String(r.url || r.thumbnail || ''),
          kind: 'image' as const,
          source: 'Openverse',
          author: String(r.creator || 'CC Creator'),
          title: String(r.title || query),
          width: Number(r.width || 0),
          height: Number(r.height || 0),
          score: 40,
        }))
        .filter((x) => isSafeHttpsUrl(x.url))
    )
  );

  const settled = await Promise.allSettled(tasks);
  const pool: BrollCandidate[] = [];
  for (const r of settled) {
    if (r.status === 'fulfilled') pool.push(...r.value);
  }

  pool.forEach((c) => {
    if (c.width > 0 && c.height > 0) {
      const isPortrait = c.height >= c.width;
      if (preferVertical === isPortrait) c.score += 18;
    }
    if (preferVideo && c.kind === 'video') c.score += 18;
  });
  pool.sort((a, b) => b.score - a.score);

  if (pool.length > 0) {
    if (brollMemoryCache.size >= BROLL_MAX_CACHE_ENTRIES) {
      const oldestKey = brollMemoryCache.keys().next().value;
      if (oldestKey) brollMemoryCache.delete(oldestKey);
    }
    brollMemoryCache.set(key, { ts: Date.now(), items: pool });
  }

  return pool;
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      pixabayConfigured: Boolean(process.env.PIXABAY_API_KEY?.trim()),
      pexelsConfigured: Boolean(process.env.PEXELS_API_KEY?.trim()),
      ttsModel: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts',
    });
  });

  app.post('/api/broll-resolve', async (req, res) => {
    const ep = req.body?.episode;
    const aspect = req.body?.aspect === '16:9' ? '16:9' : '9:16';
    const preferVertical = aspect === '9:16';
    if (!ep || !Array.isArray(ep.scenes)) {
      return res.status(400).json({ error: 'Provide an episode object with scenes[].' });
    }
    const scenesInput = ep.scenes.slice(0, 30);
    const topicText = String(ep.topic || ep.title || '').slice(0, 200);
    const epCategory = detectBrollCategory(topicText);
    const usedUrls = new Set<string>();
    const results: Record<string, { url: string; kind: 'image' | 'video'; source: string; author: string; query: string; title: string }> = {};

    for (const raw of scenesInput) {
      if (!raw || typeof raw !== 'object') continue;
      const sceneId = String(raw.id || '').slice(0, 80);
      if (!sceneId || raw.type === 'chapter_bumper' || raw.hero_media?.url) continue;

      const sceneText = `${raw.broll_query || ''} ${raw.chapter || ''} ${raw.data?.headline || ''} ${raw.narration || ''}`.slice(0, 500);
      const primaryQuery = String(raw.broll_query || '').trim().slice(0, 120) || extractBrollKeywords(sceneText, 4) || extractBrollKeywords(topicText, 3) || 'abstract dark light';
      const fallbackQuery = extractBrollKeywords(`${raw.chapter || ''} ${topicText}`, 2) || epCategory || 'abstract';
      const category = detectBrollCategory(sceneText) || epCategory;
      const allowNasa = BROLL_SPACE_RE.test(sceneText) || BROLL_SPACE_RE.test(topicText);
      const preferVideo = raw.media_kind === 'video' || (raw.media_kind !== 'photo' && raw.type === 'hook_slam');

      let pool = await queryBrollPool(primaryQuery, preferVertical, preferVideo, allowNasa, category);
      if (pool.length === 0 && fallbackQuery && fallbackQuery !== primaryQuery) {
        pool = await queryBrollPool(fallbackQuery, preferVertical, preferVideo, allowNasa, category);
      }

      const chosen = pool.find((c) => !usedUrls.has(c.url)) || pool[0];
      if (chosen) {
        usedUrls.add(chosen.url);
        results[sceneId] = {
          url: chosen.url,
          kind: chosen.kind,
          source: chosen.source,
          author: chosen.author,
          query: primaryQuery,
          title: chosen.title,
        };
      }
    }

    return res.json({
      aspect,
      scenes: results,
      providers: {
        pixabay: Boolean(process.env.PIXABAY_API_KEY?.trim()),
        pexels: Boolean(process.env.PEXELS_API_KEY?.trim()),
      },
    });
  });

  app.get('/api/episodes', (_req, res) => {
    try {
      if (!fs.existsSync(EPISODES_DIR)) {
        return res.json({ episodes: [] });
      }
      const entries = fs.readdirSync(EPISODES_DIR, { withFileTypes: true });
      const list = entries
        .filter((d) => d.isDirectory())
        .map((d) => {
          const epPath = path.resolve(EPISODES_DIR, d.name, 'episode.json');
          if (!epPath.startsWith(EPISODES_DIR + path.sep) || !fs.existsSync(epPath)) return null;
          try {
            const parsed = JSON.parse(fs.readFileSync(epPath, 'utf-8'));
            return {
              id: parsed.id || d.name,
              title: parsed.title || d.name,
              format: parsed.format || 'long',
              accent: parsed.accent || 'cyan',
              sceneCount: Array.isArray(parsed.scenes) ? parsed.scenes.length : 0,
              is_demo: Boolean(parsed.is_demo),
            };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      return res.json({ episodes: list });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/episodes/:id', (req, res) => {
    const safeId = sanitizeId(req.params.id);
    if (!safeId || safeId !== req.params.id) {
      return res.status(400).json({ error: 'Invalid episode id.' });
    }
    const target = path.resolve(EPISODES_DIR, safeId, 'episode.json');
    if (!target.startsWith(EPISODES_DIR + path.sep) || !fs.existsSync(target)) {
      return res.status(404).json({ error: 'Episode not found.' });
    }
    try {
      const content = JSON.parse(fs.readFileSync(target, 'utf-8'));
      return res.json({ episode: content });
    } catch (err) {
      return res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/generate-episode', async (req, res) => {
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const format = req.body?.format === 'short' ? 'short' : 'long';
    const accent = ['cyan', 'red', 'amber', 'violet'].includes(req.body?.accent)
      ? req.body.accent
      : 'cyan';
    const topicHint = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
    const styleBlueprint = ['ai_grid_farzad', 'head_to_head', 'deep_explainer', 'post_mortem'].includes(
      req.body?.styleBlueprint
    )
      ? req.body.styleBlueprint
      : 'ai_grid_farzad';
    const voiceMode = ['human_only', 'hybrid_intro_outro', 'synthetic_disclosed'].includes(
      req.body?.voiceMode
    )
      ? req.body.voiceMode
      : 'hybrid_intro_outro';
    const signatureTest = typeof req.body?.signatureTest === 'string' ? req.body.signatureTest.trim().slice(0, 120) : '';

    if (notes.length < 30) {
      return res.status(400).json({
        error: 'Paste at least 30 characters of verified notes, facts, or source bullets.',
      });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured on the server yet. Add it in Settings > Secrets, or edit the loaded DEMO episode directly.',
      });
    }

    const sceneTarget = format === 'short' ? '6 to 8 punchy scenes (~45-60s total)' : '9 to 12 varied scenes (~50-75s vertical slice / starter chapter)';

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: SYSTEM_PROMPT,
        input: `Generate a TechPulse Studio episode JSON.
Target format: ${format}
Target length: ${sceneTarget}
Accent theme: ${accent}
Style blueprint: ${styleBlueprint}
Voice mode: ${voiceMode}
${signatureTest ? `Recurring signature segment/test: ${signatureTest}` : ''}
${topicHint ? `Topic focus: ${topicHint}` : ''}

VERIFIED RESEARCH NOTES:
${notes}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EPISODE_RESPONSE_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'Model returned an empty response.' });
      }
      const episode = JSON.parse(rawText);
      episode.format = format;
      episode.accent = accent;
      episode.style_blueprint = styleBlueprint;
      episode.voice_mode = voiceMode;
      if (signatureTest && !episode.signature_test) episode.signature_test = signatureTest;
      episode.is_demo = false;
      return res.json({ episode });
    } catch (err) {
      const msg = (err as Error)?.message || 'Failed to generate episode.';
      return res.status(502).json({ error: msg });
    }
  });

  app.post('/api/tts-audition', async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const voiceStyle =
      typeof req.body?.voiceStyle === 'string' && req.body.voiceStyle.trim()
        ? req.body.voiceStyle.trim()
        : 'Crisp, authoritative tech documentary narrator';
    const voice =
      typeof req.body?.voice === 'string' &&
      ['Fenrir', 'Charon', 'Kore', 'Puck', 'Zephyr'].includes(req.body.voice)
        ? req.body.voice
        : 'Fenrir';

    if (!text) {
      return res.status(400).json({ error: 'Provide narration text to audition.' });
    }
    if (text.length > 1400) {
      return res.status(400).json({ error: 'Audition text must be 1,400 characters or fewer.' });
    }
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to audition Fenrir.',
      });
    }

    const requestedModel = process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts';
    const sdkModel = requestedModel.startsWith('gemini-3.8-')
      ? requestedModel
      : 'gemini-3.8-flash-lite-tts';

    try {
      const interaction = await audioAi.interactions.create({
        model: sdkModel,
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: voiceStyle,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        return res.status(502).json({ error: 'TTS response contained no audio payload.' });
      }
      return res.json({
        audioBase64: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
        voice,
        model: sdkModel,
      });
    } catch (err) {
      const msg = (err as Error)?.message || 'TTS audition failed.';
      return res.status(502).json({ error: msg });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TechPulse Studio listening on http://localhost:${PORT}`);
  });
}

createApp().catch((err) => {
  console.error(err);
  process.exit(1);
});
