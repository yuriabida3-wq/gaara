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

const SYSTEM_PROMPT = `You are a Principal Motion-Graphics Engineer and YouTube Retention Director for TechPulse Studio (faceless Tech, AI, Tesla, SpaceX channel).
Transform the user's verified news notes into a strict JSON episode conforming to the schema.

HARD RULES:
1. ZERO fluff intros. Ban "Welcome back", "Hey guys", "In this video", "What's up everyone", "Before we get started", "Smash that like".
2. Scene 1 MUST be type "hook_slam" (2.0-5.5s) opening immediately with contradiction, shock, or measurable stakes, and define open_loop + payoff_scene_id.
3. Pattern interrupt every 5-10 seconds. Vary scene types across: hook_slam, vs_battle, big_stat, bench_race, headline_zoom, terminal_demo, tweet_card, evidence_pan, timeline_node, chapter_bumper. Never repeat the same scene type back-to-back.
4. Always include at least one honest caveat/trade-off in data.caveat ("Show the Catch").
5. ANTI-HALLUCINATION: Extract sources from the pasted notes into sources[] with short IDs ("s1", "s2"...). Every non-bumper scene MUST cite one or more valid IDs from sources[] in source_ids. Do NOT invent numbers, dates, or quotes not supported by the notes; if a note lacks a URL, use the source domain or publisher URL only when explicitly provided, otherwise https://example.com/needs-source-url and flag it inside label.
6. If format === "long", tag 3-5 self-contained climax scenes with export_short: true and include a punchy 2-second short_hook (<=90 chars) on each tagged scene.
7. Add crisp voice_style acting direction on every scene for Gemini TTS voice "Fenrir".
8. Include packaging with 3 punchy title_options, thumbnail_text (<=4 words), source-credited description, tags, and ai_disclosure_note.`;

const EPISODE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    slug: { type: 'string' },
    topic: { type: 'string' },
    format: { type: 'string', enum: ['short', 'long'] },
    accent: { type: 'string', enum: ['cyan', 'red', 'amber', 'violet'] },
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

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      ttsModel: process.env.GEMINI_TTS_MODEL || 'gemini-3.8-flash-lite-tts',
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
