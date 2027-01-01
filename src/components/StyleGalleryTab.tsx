import React, { useMemo, useState } from 'react';
import { ExternalLink, Layers, Play, Search, X } from 'lucide-react';
import styleCatalogRaw from '../data/styleCatalog.json';
import {
  ACCENT_PALETTES,
  type AccentTheme,
  type AspectRatio,
  type Episode,
  type StyleCatalogEntry,
} from '../types/episode.ts';

const CATALOG = styleCatalogRaw as StyleCatalogEntry[];

interface StyleGalleryTabProps {
  episode: Episode;
  aspect: AspectRatio;
  accent: AccentTheme;
  onApplyStyleToScene: (sceneId: string, style: StyleCatalogEntry) => void;
  onCreateStyleExplainer: (style: StyleCatalogEntry) => void;
}

type CapabilityFilter = 'all' | 'threejs' | 'glsl' | 'canvas2d';

export const StyleGalleryTab: React.FC<StyleGalleryTabProps> = ({
  episode,
  aspect,
  accent,
  onApplyStyleToScene,
  onCreateStyleExplainer,
}) => {
  const pal = ACCENT_PALETTES[accent];
  const [query, setQuery] = useState('');
  const [stationFilter, setStationFilter] = useState<string>('all');
  const [capability, setCapability] = useState<CapabilityFilter>('all');
  const [selectedStyle, setSelectedStyle] = useState<StyleCatalogEntry | null>(
    CATALOG.find((s) => s.id === 'vox-halftone') || CATALOG[0] || null
  );
  const [previewAspect, setPreviewAspect] = useState<AspectRatio>(aspect);
  const [targetSceneId, setTargetSceneId] = useState<string>(episode.scenes[0]?.id || '');
  const [feedback, setFeedback] = useState<string | null>(null);

  const stations = useMemo(() => {
    const map = new Map<string, { id: string; title: string; count: number }>();
    for (const s of CATALOG) {
      const existing = map.get(s.station);
      if (existing) existing.count++;
      else map.set(s.station, { id: s.station, title: s.stationTitle, count: 1 });
    }
    return Array.from(map.values()).sort((a, b) => a.id.localeCompare(b.id));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return CATALOG.filter((s) => {
      if (stationFilter !== 'all' && s.station !== stationFilter) return false;
      if (capability === 'threejs' && !s.hasThreeJs) return false;
      if (capability === 'glsl' && !s.hasGlsl) return false;
      if (capability === 'canvas2d' && s.hasThreeJs) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.tagline.toLowerCase().includes(q) ||
        s.stationTitle.toLowerCase().includes(q) ||
        s.bestFor.some((b) => b.toLowerCase().includes(q))
      );
    });
  }, [query, stationFilter, capability]);

  const threeCount = useMemo(() => CATALOG.filter((s) => s.hasThreeJs).length, []);
  const glslCount = useMemo(() => CATALOG.filter((s) => s.hasGlsl).length, []);

  const handleApply = () => {
    if (!selectedStyle) return;
    const chosenId = targetSceneId || episode.scenes[0]?.id;
    if (!chosenId) return;
    onApplyStyleToScene(chosenId, selectedStyle);
    setFeedback(`Applied "${selectedStyle.title}" to scene "${chosenId}". Open Stage Preview to watch it inside the episode.`);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Header & Summary */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div>
          <h1 className="text-xl md:text-2xl font-semibold text-white tracking-tight">
            Explainer Style Library
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            <span>{CATALOG.length} procedural styles</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>{threeCount} Three.js</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>{glslCount} GLSL shaders</span>
            <span className="mx-2" aria-hidden="true">·</span>
            <span>Zero AI video API cost</span>
          </p>
        </div>

        {/* Search */}
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search map, hardware, finance, shader..."
            className="w-full rounded-lg bg-[#0a101d] border border-white/12 pl-9 pr-8 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-white/35"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setStationFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              stationFilter === 'all' ? 'bg-white text-[#04060b]' : 'bg-[#0a101d] text-slate-400 hover:text-white border border-white/10'
            }`}
          >
            All Stations ({CATALOG.length})
          </button>
          {stations.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => setStationFilter(st.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                stationFilter === st.id
                  ? 'bg-white text-[#04060b]'
                  : 'bg-[#0a101d] text-slate-400 hover:text-white border border-white/10'
              }`}
            >
              {st.title} ({st.count})
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0a101d] border border-white/10">
            {(
              [
                ['all', 'All Engines'],
                ['threejs', 'Three.js 3D'],
                ['glsl', 'GLSL Shaders'],
                ['canvas2d', '2D Canvas'],
              ] as Array<[CapabilityFilter, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setCapability(k)}
                className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  capability === k ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-400 tabular-nums">
            Showing {filtered.length} of {CATALOG.length} styles
          </span>
        </div>
      </div>

      {/* Main Split: Grid + Live Preview Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Style Grid */}
        <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[780px] overflow-y-auto pr-1">
          {filtered.length === 0 ? (
            <div className="sm:col-span-2 rounded-xl bg-[#0a101d] border border-white/10 p-10 text-center">
              <p className="text-sm font-medium text-white">No styles match your filters</p>
              <p className="text-xs text-slate-400 mt-1">Try another station or clear your search query.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setStationFilter('all');
                  setCapability('all');
                }}
                className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-white text-[#04060b]"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            filtered.map((style) => {
              const active = selectedStyle?.id === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  onClick={() => {
                    setSelectedStyle(style);
                    setFeedback(null);
                  }}
                  className={`text-left rounded-xl p-4 border transition-colors flex flex-col gap-2.5 ${
                    active
                      ? 'bg-[#10182a] border-white/35'
                      : 'bg-[#0a101d] border-white/10 hover:border-white/25'
                  }`}
                >
                  {/* Palette strip */}
                  <div className="flex h-2 w-full rounded-sm overflow-hidden">
                    {style.palette.slice(0, 5).map((hex, i) => (
                      <span key={`${style.id}-${i}`} className="flex-1" style={{ backgroundColor: hex }} />
                    ))}
                  </div>

                  <div>
                    <div className="text-sm font-semibold text-white leading-snug">{style.title}</div>
                    <div className="text-xs text-slate-400 mt-0.5 line-clamp-2">{style.tagline}</div>
                  </div>

                  <div className="text-[11px] text-slate-400 mt-auto flex items-center gap-1.5 flex-wrap">
                    <span>{style.hasGlsl ? 'GLSL' : style.hasThreeJs ? 'Three.js' : 'Canvas'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{style.bgm.replace(/_/g, ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{style.id}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Sticky Live Style Previewer */}
        <aside className="xl:col-span-5 xl:sticky xl:top-20 rounded-xl bg-[#0a101d] border border-white/10 p-4 md:p-5 flex flex-col gap-4">
          {selectedStyle ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-400">{selectedStyle.stationTitle}</div>
                  <h2 className="text-lg font-semibold text-white mt-0.5">{selectedStyle.title}</h2>
                </div>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#050811] border border-white/10 shrink-0">
                  {(['16:9', '9:16'] as AspectRatio[]).map((a) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setPreviewAspect(a)}
                      className={`px-2 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                        previewAspect === a ? 'bg-white text-[#04060b]' : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live iframe preview */}
              <div
                className={`w-full rounded-lg overflow-hidden border border-white/10 bg-[#050811] mx-auto ${
                  previewAspect === '9:16' ? 'aspect-[9/16] max-w-[270px]' : 'aspect-video'
                }`}
              >
                <iframe
                  key={`${selectedStyle.id}-${previewAspect}`}
                  src={`${selectedStyle.demoUrl}?aspect=${encodeURIComponent(previewAspect)}`}
                  title={selectedStyle.title}
                  className="w-full h-full border-0 block"
                  sandbox="allow-scripts allow-same-origin"
                />
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">{selectedStyle.tagline}</p>

              {/* Palette & metadata */}
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs text-slate-400">
                <div className="flex items-center gap-1.5">
                  {selectedStyle.palette.slice(0, 6).map((hex, i) => (
                    <span
                      key={i}
                      title={hex}
                      className="w-4 h-4 rounded-sm border border-white/15"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <span className="font-mono-num">BGM: {selectedStyle.bgm}</span>
              </div>

              {selectedStyle.bestFor.length > 0 && (
                <div className="text-xs text-slate-400">
                  Best for: <span className="text-slate-200">{selectedStyle.bestFor.join(' · ')}</span>
                </div>
              )}

              {/* Apply to Scene Controls */}
              <div className="flex flex-col gap-2.5 pt-3 border-t border-white/10">
                <label htmlFor="target-scene-select" className="text-xs font-medium text-slate-300">
                  Apply to scene in current episode
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="target-scene-select"
                    value={targetSceneId}
                    onChange={(e) => setTargetSceneId(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg bg-[#050811] border border-white/12 px-3 py-2 text-xs text-white focus:outline-none focus:border-white/35"
                  >
                    {episode.scenes.map((sc, idx) => (
                      <option key={sc.id} value={sc.id}>
                        {idx + 1}. {sc.id} — {sc.data?.headline || sc.type}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleApply}
                    className="px-4 py-2 rounded-lg text-xs font-semibold text-[#04060b] whitespace-nowrap shrink-0 flex items-center gap-1.5 hover:opacity-90"
                    style={{ backgroundColor: pal.hex }}
                  >
                    <Layers className="w-3.5 h-3.5" />
                    Apply
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onCreateStyleExplainer(selectedStyle)}
                    className="flex-1 px-3 py-2 rounded-lg text-xs font-medium bg-white/10 text-white hover:bg-white/15 flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Use as New Short
                  </button>
                  <a
                    href={`${selectedStyle.demoUrl}?aspect=${encodeURIComponent(previewAspect)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-lg text-xs font-medium border border-white/12 text-slate-300 hover:text-white hover:bg-white/5 flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Full View
                  </a>
                </div>

                {feedback && (
                  <p className="text-xs text-emerald-400 leading-relaxed pt-1">{feedback}</p>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-400">Select a style card to preview it live.</p>
          )}
        </aside>
      </div>
    </div>
  );
};
