import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, PlaySquare } from 'lucide-react';
import {
  ACCENT_PALETTES,
  STYLE_BLUEPRINT_LABELS,
  VOICE_MODE_LABELS,
  type AccentTheme,
  type AspectRatio,
  type Episode,
  type EpisodeFormat,
  type StyleBlueprint,
  type ValidationReport,
  type VoiceMode,
} from '../types/episode.ts';
import { formatTimestamp } from '../lib/validate.ts';
import { parseApiResponse } from '../lib/apiClient.ts';
import { RemotionHybridStage } from './RemotionHybridStage.tsx';

interface StudioTabProps {
  episode: Episode;
  validation: ValidationReport;
  aspect: AspectRatio;
  accent: AccentTheme;
  geminiConfigured: boolean | null;
  onAspectChange: (a: AspectRatio) => void;
  onAccentChange: (a: AccentTheme) => void;
  onEpisodeGenerated: (ep: Episode) => void;
  onResetSample: () => void;
  onLoadOpenSource40s?: () => void;
  onLoadGrok5Claude?: () => void;
  onLoadHelium: () => void;
  onLoadStarship: () => void;
  onLoadFable: () => void;
  onLoadOptimus: () => void;
  onLoadHybridStress?: () => void;
  onOpenPreview: () => void;
}

const STARTER_NOTES = `Topic: Replace with any topic (AI model review, space, finance, product test, explainer)
- What actually happened (verified facts, dates, metrics):
- Real-world cost / unit-economics test (your signature angle):
- The honest catch / trade-off (what vendors downplay):
- Your real take / stance for "My Honest Take":
- Primary screenshot or receipt you plan to show:
Source URLs:
https://`;

export const StudioTab: React.FC<StudioTabProps> = ({
  episode,
  validation,
  aspect,
  accent,
  geminiConfigured,
  onAspectChange,
  onAccentChange,
  onEpisodeGenerated,
  onResetSample,
  onLoadOpenSource40s,
  onLoadGrok5Claude,
  onLoadHelium,
  onLoadStarship,
  onLoadFable,
  onLoadOptimus,
  onLoadHybridStress,
  onOpenPreview,
}) => {
  const [inputMode, setInputMode] = useState<'notes' | 'repo'>('notes');
  const [repoInput, setRepoInput] = useState('doorlessai/explainer-video');
  const [directorDuration, setDirectorDuration] = useState<number>(40);
  const [notes, setNotes] = useState(STARTER_NOTES);
  const [topic, setTopic] = useState('');
  const [format, setFormat] = useState<EpisodeFormat>(episode.format);
  const [styleBlueprint, setStyleBlueprint] = useState<StyleBlueprint>(
    episode.style_blueprint || 'ai_grid_farzad'
  );
  const [voiceMode, setVoiceMode] = useState<VoiceMode>(
    episode.voice_mode || 'hybrid_intro_outro'
  );
  const [signatureTest, setSignatureTest] = useState<string>(
    episode.signature_test || 'The Dollar-Per-Solved-Task Test'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleRepoIngest = async () => {
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/repo-ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: repoInput.trim() }),
      });
      const parsed = await parseApiResponse<{ episode?: Episode }>(resp);
      if (!parsed.ok || !parsed.data?.episode) {
        setError(parsed.error || 'Could not ingest GitHub repository.');
        return;
      }
      onEpisodeGenerated(parsed.data.episode);
      setStatusMsg(
        `Ingested "${parsed.data.episode.repo_meta?.fullName || repoInput}" into ${parsed.data.episode.scenes.length} hybrid scenes.`
      );
    } catch (err) {
      setError((err as Error).message || 'Network error while ingesting repo.');
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inputMode === 'repo') {
      await handleRepoIngest();
      return;
    }
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/generate-episode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          notes,
          format,
          accent,
          topic,
          styleBlueprint,
          voiceMode,
          signatureTest,
        }),
      });
      const parsed = await parseApiResponse<{ episode?: Episode }>(resp);
      if (parsed.isStaticHtml) {
        setError(
          'Script generation runs on GitHub Actions when using the static GitHub Pages dashboard — open Actions -> Create New Episode (No AI Studio Needed) to generate & save an episode directly to your repo.'
        );
        return;
      }
      if (!parsed.ok) {
        setError(parsed.error || 'Generation failed.');
        return;
      }
      if (parsed.data?.episode) {
        onEpisodeGenerated(parsed.data.episode);
        setStatusMsg(`Generated "${parsed.data.episode.title}" with ${parsed.data.episode.scenes?.length || 0} scenes.`);
      }
    } catch (err) {
      setError((err as Error).message || 'Network error while contacting server.');
    } finally {
      setLoading(false);
    }
  };

  const handleDirectExplainer = async () => {
    setError(null);
    setStatusMsg(null);
    setLoading(true);
    try {
      const resp = await fetch('/api/direct-explainer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim() || 'Open-source AI and the future of AI',
          notes: notes === STARTER_NOTES ? '' : notes.trim(),
          targetDurationSec: directorDuration,
          accent: accent === 'cyan' ? 'amber' : accent,
        }),
      });
      const parsed = await parseApiResponse<{ episode?: Episode }>(resp);
      if (!parsed.ok || !parsed.data?.episode) {
        setError(parsed.error || 'Gemini Visual Director failed.');
        return;
      }
      onEpisodeGenerated(parsed.data.episode);
      setStatusMsg(
        `Gemini directed "${parsed.data.episode.title}" (${parsed.data.episode.scenes.length} animated 3D scenes, synced to anchor words).`
      );
    } catch (err) {
      setError((err as Error).message || 'Network error while contacting Gemini Visual Director.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Brief -> Script Form */}
      <section className="xl:col-span-5 rounded-xl bg-[#111113] border border-white/10 p-5 md:p-6 flex flex-col gap-5">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl font-semibold text-white tracking-tight">
              Cinematic 3D Explainer Director
            </h1>
            <p className="text-sm text-stone-400 mt-1.5 leading-relaxed">
              {inputMode === 'repo'
                ? 'Paste any GitHub owner/repo or URL to generate an animated 3D ExplainerStage launch episode.'
                : 'Use Gemini to choreograph a 40s continuous 3D animated explainer synced word-for-word to narration — zero static card templates.'}
            </p>
          </div>
        </div>

        {/* Input Mode Switcher */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#050811] border border-white/10">
          <button
            type="button"
            onClick={() => setInputMode('notes')}
            className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              inputMode === 'notes' ? 'bg-white text-[#04060b]' : 'text-slate-400 hover:text-white'
            }`}
          >
            Research Notes
          </button>
          <button
            type="button"
            onClick={() => setInputMode('repo')}
            className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              inputMode === 'repo' ? 'bg-white text-[#04060b]' : 'text-slate-400 hover:text-white'
            }`}
          >
            GitHub Repo URL
          </button>
        </div>

        <form onSubmit={handleGenerate} className="flex flex-col gap-4">
          {inputMode === 'repo' && (
            <div>
              <label htmlFor="repo-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                GitHub repository slug or HTTPS URL
              </label>
              <input
                id="repo-input"
                type="text"
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                placeholder="doorlessai/explainer-video or https://github.com/owner/repo"
                className="w-full rounded-lg bg-[#050811] border border-white/12 px-3.5 py-2.5 text-sm font-mono-num text-white placeholder:text-slate-500 focus:outline-none focus:border-white/35"
              />
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Format
              </label>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-[#050811] border border-white/10">
                {(['short', 'long'] as EpisodeFormat[]).map((f) => (
                  <button
                    type="button"
                    key={f}
                    onClick={() => setFormat(f)}
                    className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      format === f
                        ? 'bg-white text-[#04060b]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {f === 'short' ? 'Short (9:16)' : 'Long + Shorts'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Stage Accent
              </label>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#050811] border border-white/10">
                {(['cyan', 'red', 'amber', 'violet'] as AccentTheme[]).map((key) => (
                  <button
                    type="button"
                    key={key}
                    onClick={() => onAccentChange(key)}
                    title={ACCENT_PALETTES[key].label}
                    className={`h-8 rounded-md flex items-center justify-center transition-colors ${
                      accent === key ? 'bg-white/15 ring-1 ring-white/40' : 'hover:bg-white/5'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: ACCENT_PALETTES[key].hex }}
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="blueprint-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Channel Blueprint (Swap-Test Variety)
              </label>
              <select
                id="blueprint-select"
                value={styleBlueprint}
                onChange={(e) => setStyleBlueprint(e.target.value as StyleBlueprint)}
                className="w-full rounded-lg bg-[#050811] border border-white/12 px-3 py-2 text-xs text-white focus:outline-none focus:border-white/35"
              >
                {(Object.keys(STYLE_BLUEPRINT_LABELS) as StyleBlueprint[]).map((key) => (
                  <option key={key} value={key}>
                    {STYLE_BLUEPRINT_LABELS[key].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="voice-mode-select" className="block text-xs font-medium text-slate-300 mb-1.5">
                Voice Strategy
              </label>
              <select
                id="voice-mode-select"
                value={voiceMode}
                onChange={(e) => setVoiceMode(e.target.value as VoiceMode)}
                className="w-full rounded-lg bg-[#050811] border border-white/12 px-3 py-2 text-xs text-white focus:outline-none focus:border-white/35"
              >
                {(Object.keys(VOICE_MODE_LABELS) as VoiceMode[]).map((key) => (
                  <option key={key} value={key}>
                    {VOICE_MODE_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="signature-test-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                Signature recurring test
              </label>
              <input
                id="signature-test-input"
                type="text"
                value={signatureTest}
                onChange={(e) => setSignatureTest(e.target.value)}
                placeholder="e.g. The Dollar-Per-Solved-Task Test"
                className="w-full rounded-lg bg-[#050811] border border-white/12 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-white/35"
              />
            </div>

            <div>
              <label htmlFor="topic-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                Topic focus (optional)
              </label>
              <input
                id="topic-input"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. AI Model Review, Space, Finance"
                className="w-full rounded-lg bg-[#050811] border border-white/12 px-3.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-white/35"
              />
            </div>
          </div>

          {inputMode === 'notes' && (
            <div>
              <label htmlFor="notes-input" className="block text-xs font-medium text-slate-300 mb-1.5">
                Verified research notes & source URLs
              </label>
              <textarea
                id="notes-input"
                rows={8}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-lg bg-[#050811] border border-white/12 px-3.5 py-3 text-sm text-slate-100 leading-relaxed font-mono-num focus:outline-none focus:border-white/35 resize-y"
                placeholder="Paste verified stats, press quotes, dates, and URLs..."
              />
            </div>
          )}

          {geminiConfigured === false && (
            <p className="text-xs text-amber-300/90 leading-relaxed">
              Server AI script generation activates once <span className="font-mono-num">GEMINI_API_KEY</span> is set in Secrets. You can still preview, edit, and export the loaded sample episode right now.
            </p>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {statusMsg && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{statusMsg}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            {inputMode === 'notes' && (
              <>
                <select
                  aria-label="Director length"
                  value={directorDuration}
                  onChange={(e) => setDirectorDuration(Number(e.target.value))}
                  className="rounded-lg bg-[#050811] border border-white/15 px-3 py-2.5 text-xs font-medium text-amber-200 focus:outline-none focus:border-amber-400/50"
                >
                  <option value={40}>40s Explainer</option>
                  <option value={90}>90s Deep Dive</option>
                  <option value={150}>150s (2m30s) Story</option>
                </select>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleDirectExplainer}
                  className="px-5 py-2.5 rounded-lg text-sm font-semibold text-[#09090b] flex items-center justify-center gap-2 transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap bg-amber-400"
                >
                  {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                  Direct {directorDuration}s Animated Explainer (Gemini)
                </button>
              </>
            )}
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2.5 rounded-lg text-sm font-medium text-stone-100 border border-white/20 bg-white/10 flex items-center justify-center gap-2 transition-colors hover:bg-white/15 disabled:opacity-60 whitespace-nowrap"
            >
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              {loading
                ? inputMode === 'repo' ? 'Ingesting...' : 'Generating...'
                : inputMode === 'repo' ? 'Build Repo Explainer' : 'Full Episode JSON'}
            </button>
            {onLoadGrok5Claude && (
              <button
                type="button"
                onClick={onLoadGrok5Claude}
                className="px-4 py-2.5 rounded-lg text-sm font-medium text-rose-200 border border-rose-400/50 bg-rose-500/15 hover:bg-rose-500/25 transition-colors whitespace-nowrap"
              >
                Grok 5 vs Claude (2m30s)
              </button>
            )}
            {onLoadOpenSource40s && (
              <button
                type="button"
                onClick={onLoadOpenSource40s}
                className="px-4 py-2.5 rounded-lg text-sm font-medium text-amber-200 border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 transition-colors whitespace-nowrap"
              >
                Open-Source AI (40s 3D)
              </button>
            )}
            {onLoadHybridStress && (
              <button
                type="button"
                onClick={onLoadHybridStress}
                className="px-4 py-2.5 rounded-lg text-sm font-medium text-stone-200 border border-white/15 hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                Optimus 3D
              </button>
            )}
            <button
              type="button"
              onClick={onLoadOptimus}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-stone-300 border border-white/12 hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              Optimus Review
            </button>
            <button
              type="button"
              onClick={onLoadFable}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-stone-300 border border-white/12 hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              Fable 5.2
            </button>
            <button
              type="button"
              onClick={onLoadStarship}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-stone-300 border border-white/12 hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              Starship 3D
            </button>
            <button
              type="button"
              onClick={onLoadHelium}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-stone-300 border border-white/12 hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              Helium vs Opus
            </button>
            <button
              type="button"
              onClick={onResetSample}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-stone-400 border border-white/10 hover:text-white hover:bg-white/5 transition-colors whitespace-nowrap"
            >
              Sample
            </button>
          </div>
        </form>

        {/* Real Validation & Retention Diagnostics */}
        <div className="border-t border-white/10 pt-5 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Retention & Source Check</h2>
            <span
              className={`text-xs font-mono-num ${
                validation.valid ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {validation.valid
                ? `Valid · ${validation.warnings.length} warn`
                : `${validation.errors.length} error(s)`}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-xs">
            <div>
              <div className="text-slate-400">Runtime</div>
              <div className="font-mono-num text-sm text-white mt-0.5">
                {formatTimestamp(validation.stats.total_duration_sec)}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Scene Variety</div>
              <div className="font-mono-num text-sm text-white mt-0.5">
                {validation.stats.unique_scene_types} / 10 types
              </div>
            </div>
            <div>
              <div className="text-slate-400">Hook Length</div>
              <div className="font-mono-num text-sm text-white mt-0.5">
                {validation.stats.hook_duration_sec.toFixed(1)}s
              </div>
            </div>
            <div>
              <div className="text-slate-400">Tagged Shorts</div>
              <div className="font-mono-num text-sm text-white mt-0.5">
                {validation.stats.short_tagged_count} clips
              </div>
            </div>
            <div>
              <div className="text-slate-400">Cited Sources</div>
              <div className="font-mono-num text-sm text-white mt-0.5">
                {validation.stats.source_count} sources
              </div>
            </div>
            <div>
              <div className="text-slate-400">Originality</div>
              <div
                className={`font-mono-num text-sm mt-0.5 ${
                  validation.stats.originality_score >= 85
                    ? 'text-emerald-300'
                    : validation.stats.originality_score >= 55
                    ? 'text-amber-300'
                    : 'text-rose-300'
                }`}
              >
                {validation.stats.originality_score} / 100
              </div>
            </div>
          </div>

          {validation.originality_checks.length > 0 && (
            <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5">
              {validation.originality_checks.map((chk) => (
                <div key={chk.id} className="flex items-start gap-1.5 text-[11px] leading-snug" title={chk.hint}>
                  {chk.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-3.5 h-3.5 text-amber-400/90 shrink-0 mt-0.5" />
                  )}
                  <span className={chk.passed ? 'text-slate-200' : 'text-slate-400'}>
                    {chk.label}
                  </span>
                </div>
              ))}
            </div>
          )}

          {(validation.errors.length > 0 || validation.warnings.length > 0) && (
            <ul className="flex flex-col gap-1.5 pt-2 border-t border-white/10 text-xs">
              {validation.errors.map((err, i) => (
                <li key={`e-${i}`} className="text-rose-300 leading-relaxed">
                  Error · {err.message}
                </li>
              ))}
              {validation.warnings.map((w, i) => (
                <li key={`w-${i}`} className="text-amber-300/90 leading-relaxed">
                  Notice · {w.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Right: Live Stage Preview Anchor */}
      <section className="xl:col-span-7 flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-white">{episode.title}</h2>
            <div className="text-xs text-slate-400 mt-0.5">
              <span>{episode.topic}</span>
              <span className="mx-2" aria-hidden="true">·</span>
              <span>{episode.scenes.length} scenes</span>
              {episode.is_demo && (
                <>
                  <span className="mx-2" aria-hidden="true">·</span>
                  <span className="text-amber-300">Illustrative sample data</span>
                </>
              )}
            </div>
          </div>
          <button
            onClick={onOpenPreview}
            className="text-xs font-medium text-slate-300 hover:text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <PlaySquare className="w-4 h-4" />
            Open Full Stage
          </button>
        </div>

        <RemotionHybridStage
          episode={episode}
          aspect={aspect}
          accent={accent}
          onAspectChange={onAspectChange}
          onAccentChange={onAccentChange}
        />
      </section>
    </div>
  );
};
