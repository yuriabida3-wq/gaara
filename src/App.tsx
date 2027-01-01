import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { SAMPLE_EPISODE } from './data/sampleEpisode.ts';
import { HELIUM_VS_OPUS_EPISODE } from './data/heliumVsOpusEpisode.ts';
import { STARSHIP_EPISODE } from './data/starshipEpisode.ts';
import { CLAUDE_FABLE_EPISODE } from './data/claudeFableEpisode.ts';
import { OPTIMUS_EPISODE } from './data/optimusEpisode.ts';
import { OPTIMUS_HYBRID_STRESS_EPISODE } from './data/hybridStressEpisode.ts';
import { validateEpisode } from './lib/validate.ts';
import type { AccentTheme, AspectRatio, BgmStyle, Episode, StyleCatalogEntry } from './types/episode.ts';
import { StudioTab } from './components/StudioTab.tsx';
import { CinemaStage } from './components/CinemaStage.tsx';
import { RemotionHybridStage } from './components/RemotionHybridStage.tsx';
import { StyleGalleryTab } from './components/StyleGalleryTab.tsx';
import { EditorTab } from './components/EditorTab.tsx';
import { ExportTab } from './components/ExportTab.tsx';
import { parseApiResponse } from './lib/apiClient.ts';

type TabKey = 'studio' | 'styles' | 'preview' | 'editor' | 'export';

const VALID_TABS: TabKey[] = ['studio', 'styles', 'preview', 'editor', 'export'];

function readInitialTab(): TabKey {
  try {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && VALID_TABS.includes(t as TabKey)) return t as TabKey;
  } catch {
    // Ignore URL parsing errors
  }
  return 'studio';
}

const STORAGE_KEY = 'techpulse_studio_episode_v4';

function loadInitialEpisode(): Episode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
        return parsed as Episode;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return OPTIMUS_HYBRID_STRESS_EPISODE;
}

const VALID_BGMS = new Set<BgmStyle>([
  'none',
  'techpulse_bed',
  'editorial_pulse',
  'minimal_pad',
  'cyber_grid',
  'docu_drone',
  'bento_warm',
  'finance_drive',
]);

export default function App() {
  const [tab, setTabState] = useState<TabKey>(readInitialTab);
  const setTab = (next: TabKey) => {
    setTabState(next);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', next);
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history errors
    }
  };
  const [episode, setEpisode] = useState<Episode>(loadInitialEpisode);
  const [aspect, setAspect] = useState<AspectRatio>(() =>
    loadInitialEpisode().format === 'short' ? '9:16' : '16:9'
  );
  const [previewMode, setPreviewMode] = useState<'hybrid' | 'classic'>('hybrid');
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);

  const accent: AccentTheme = episode.accent || 'cyan';

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(episode));
    } catch {
      // Ignore quota errors on large embedded screenshots
    }
  }, [episode]);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => parseApiResponse<{ geminiConfigured?: boolean }>(r))
      .then((p) => setGeminiConfigured(p.ok ? Boolean(p.data?.geminiConfigured) : null))
      .catch(() => setGeminiConfigured(null));
  }, []);

  const validation = useMemo(() => validateEpisode(episode), [episode]);

  const handleAccentChange = (next: AccentTheme) => {
    setEpisode((prev) => ({ ...prev, accent: next }));
  };

  const handleApplyStyleToScene = (sceneId: string, style: StyleCatalogEntry) => {
    setEpisode((prev) => ({
      ...prev,
      render_engine: 'hybrid',
      scenes: prev.scenes.map((sc) =>
        sc.id === sceneId
          ? { ...sc, engine: 'explainer_stage', style_id: style.id }
          : sc
      ),
    }));
  };

  const handleCreateStyleExplainer = (style: StyleCatalogEntry) => {
    const bgm: BgmStyle = VALID_BGMS.has(style.bgm as BgmStyle)
      ? (style.bgm as BgmStyle)
      : 'editorial_pulse';
    const next: Episode = {
      id: `style-${style.id}`.slice(0, 62),
      slug: `style-${style.id}`.slice(0, 62),
      title: `${style.title} Explainer`,
      topic: style.stationTitle,
      format: 'short',
      accent,
      backdrop_theme: 'auto',
      style_blueprint: 'deep_explainer',
      voice_mode: 'synthetic_disclosed',
      render_engine: 'hybrid',
      bgm_style: bgm,
      is_demo: false,
      sources: [
        {
          id: 'src1',
          label: `Procedural explainer style: ${style.id}`,
          publisher: 'TechPulse Studio',
          url: 'https://github.com/doorlessai/explainer-video',
          published_at: new Date().toISOString().slice(0, 10),
        },
      ],
      packaging: {
        title_options: [
          `${style.title} Explained`,
          `Inside ${style.title}`,
          `${style.title}: Quick Breakdown`,
        ],
        thumbnail_text: style.title.split(/\s+/).slice(0, 3).join(' ').toUpperCase(),
        description: style.tagline,
        tags: [style.id, style.station, 'explainer'],
        ai_disclosure_note: 'Procedural code-generated visuals using ExplainerStage.',
      },
      scenes: [
        {
          id: 's01-hook',
          type: 'hook_slam',
          duration_sec: 4.0,
          chapter: 'Cold Open',
          export_short: true,
          short_hook: style.title,
          voice_style: 'Crisp analytical opener',
          sfx: 'impact',
          engine: 'remotion',
          sfx_events: [{ t: 0.05, sfx: 'stamp', gain: 0.8 }],
          source_ids: ['src1'],
          narration: style.tagline || `Here's a closer look at ${style.title}.`,
          data: { eyebrow: style.stationTitle, headline: style.title, subline: style.tagline },
        },
        {
          id: 's02-showcase',
          type: 'evidence_pan',
          duration_sec: 12.0,
          chapter: 'Visual Breakdown',
          export_short: true,
          voice_style: 'Steady documentary pacing',
          sfx: 'whoosh',
          engine: 'explainer_stage',
          style_id: style.id,
          sfx_events: [
            { t: 0.1, sfx: 'whoosh', gain: 0.7 },
            { t: 4.0, sfx: 'data_tick', gain: 0.55 },
            { t: 8.0, sfx: 'chime', gain: 0.6 },
          ],
          source_ids: ['src1'],
          narration: `Every frame of ${style.title} renders deterministically in code with dual 16:9 and 9:16 layout support.`,
          data: { eyebrow: 'ExplainerStage', headline: style.title, subline: style.tagline },
        },
        {
          id: 's03-takeaway',
          type: 'tweet_card',
          duration_sec: 5.0,
          chapter: 'Takeaway',
          export_short: false,
          voice_style: 'Balanced engineering close',
          sfx: 'ping',
          engine: 'remotion',
          sfx_events: [{ t: 0.1, sfx: 'paper_flip', gain: 0.65 }],
          source_ids: ['src1'],
          narration: `Zero AI video API costs, reproducible framing, and ready for cloud rendering.`,
          data: {
            eyebrow: 'Honest Take',
            headline: 'Code-Driven Production',
            quote: style.tagline,
            caveat: 'Tune scene narration length and Readcheck bounds before final cloud export.',
          },
        },
      ],
    };
    setEpisode(next);
    setAspect('9:16');
    setPreviewMode('hybrid');
    setTab('preview');
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(episode, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${episode.id || 'episode'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const navItems: Array<{ key: TabKey; label: string }> = [
    { key: 'studio', label: 'Script Studio' },
    { key: 'styles', label: 'Styles' },
    { key: 'preview', label: 'Stage Preview' },
    { key: 'editor', label: 'Editor' },
    { key: 'export', label: 'Export' },
  ];

  return (
    <div className="min-h-screen bg-[#04060b] text-[#e8eef7]" data-accent={accent}>
      {/* Strict 3-zone single-row top navigation bar */}
      <header className="sticky top-0 z-40 bg-[#04060b]/90 backdrop-blur-md border-b border-white/10">
        <div className="max-w-[1440px] mx-auto px-4 md:px-6 h-14 flex items-center justify-between gap-4 md:gap-8">
          <button
            onClick={() => setTab('studio')}
            className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            TechPulse Studio
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.key}
                onClick={() => setTab(item.key)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  tab === item.key
                    ? 'text-white border-[var(--accent-hex)]'
                    : 'text-slate-400 border-transparent hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            onClick={handleDownloadJson}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-white text-[#04060b] hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
        </div>

        {/* Mobile compact tab bar */}
        <nav className="md:hidden flex items-center gap-1 px-3 pb-2 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                tab === item.key
                  ? 'bg-white/12 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      {/* Main Workspace */}
      <main className="max-w-[1440px] mx-auto px-4 md:px-6 py-6 md:py-8">
        {tab === 'studio' && (
          <StudioTab
            episode={episode}
            validation={validation}
            aspect={aspect}
            accent={accent}
            geminiConfigured={geminiConfigured}
            onAspectChange={setAspect}
            onAccentChange={handleAccentChange}
            onEpisodeGenerated={(ep) => {
              setEpisode(ep);
              setAspect(ep.format === 'short' ? '9:16' : '16:9');
            }}
            onResetSample={() => {
              setEpisode(SAMPLE_EPISODE);
              setAspect('16:9');
            }}
            onLoadHelium={() => {
              setEpisode(HELIUM_VS_OPUS_EPISODE);
              setAspect('9:16');
            }}
            onLoadStarship={() => {
              setEpisode(STARSHIP_EPISODE);
              setAspect('9:16');
            }}
            onLoadFable={() => {
              setEpisode(CLAUDE_FABLE_EPISODE);
              setAspect('16:9');
            }}
            onLoadOptimus={() => {
              setEpisode(OPTIMUS_EPISODE);
              setAspect('16:9');
            }}
            onLoadHybridStress={() => {
              setEpisode(OPTIMUS_HYBRID_STRESS_EPISODE);
              setAspect('16:9');
              setPreviewMode('hybrid');
            }}
            onOpenPreview={() => setTab('preview')}
          />
        )}

        {tab === 'styles' && (
          <StyleGalleryTab
            episode={episode}
            aspect={aspect}
            accent={accent}
            onApplyStyleToScene={handleApplyStyleToScene}
            onCreateStyleExplainer={handleCreateStyleExplainer}
          />
        )}

        {tab === 'preview' && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h1 className="text-xl font-semibold text-white tracking-tight">
                  {previewMode === 'hybrid'
                    ? 'Hybrid Remotion & ExplainerStage Preview'
                    : 'Classic Cinema Stage Preview'}
                </h1>
                <div className="text-xs text-slate-400 mt-1">
                  <span>{episode.title}</span>
                  <span className="mx-2" aria-hidden="true">·</span>
                  <span>
                    {previewMode === 'hybrid'
                      ? 'Deterministic frame clock mixing React scenes and 133 code-rendered styles'
                      : 'Legacy TechPulse deterministic 3D stage'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0a101d] border border-white/10">
                <button
                  type="button"
                  onClick={() => setPreviewMode('hybrid')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    previewMode === 'hybrid'
                      ? 'bg-white text-[#04060b]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Remotion Hybrid
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('classic')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    previewMode === 'classic'
                      ? 'bg-white text-[#04060b]'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Classic Stage
                </button>
              </div>
            </div>

            {previewMode === 'hybrid' ? (
              <RemotionHybridStage
                episode={episode}
                aspect={aspect}
                accent={accent}
                onAspectChange={setAspect}
                onAccentChange={handleAccentChange}
                onOpenStyles={() => setTab('styles')}
              />
            ) : (
              <CinemaStage
                episode={episode}
                aspect={aspect}
                accent={accent}
                onAspectChange={setAspect}
                onAccentChange={handleAccentChange}
              />
            )}
          </div>
        )}

        {tab === 'editor' && (
          <EditorTab episode={episode} onChange={(next) => setEpisode(next)} />
        )}

        {tab === 'export' && <ExportTab episode={episode} accent={accent} />}
      </main>
    </div>
  );
}

