import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import { AbsoluteFill, Series, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Subtitles,
} from 'lucide-react';
import {
  ACCENT_PALETTES,
  type AccentTheme,
  type AspectRatio,
  type Episode,
  type EpisodeScene,
} from '../types/episode.ts';
import { formatTimestamp } from '../lib/validate.ts';

interface RemotionHybridStageProps {
  episode: Episode;
  aspect: AspectRatio;
  accent: AccentTheme;
  onAspectChange: (a: AspectRatio) => void;
  onAccentChange: (a: AccentTheme) => void;
  onOpenStyles?: () => void;
  initialSceneIndex?: number;
}

const FPS = 30;

const STAGE_ACCENT_HEX: Record<AccentTheme, string> = {
  amber: '#F59E0B',
  red: '#E11D48',
  violet: '#A855F7',
  cyan: '#F59E0B', // Neutralize legacy blue theme to warm editorial amber
};

function encodeBase64UrlJson(obj: unknown): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const ExplainerStageFrame: React.FC<{
  scene: EpisodeScene;
  episodeTopic: string;
  episodeTitle: string;
  episodeBackdropTheme?: string;
  aspect: AspectRatio;
  accent: AccentTheme;
  localSec: number;
  showCaptions: boolean;
}> = ({ scene, episodeTopic, episodeTitle, episodeBackdropTheme, aspect, accent, localSec, showCaptions }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const styleId = scene.style_id || 'cinematic-explainer-film';
  const isCinematic = styleId === 'cinematic-explainer-film';
  const durSec = Math.max(1.5, Number(scene.duration_sec) || 6);
  const metaphor = scene.visual_metaphor || scene.data?.visual_metaphor || '';
  const theme = (scene.backdrop_theme || episodeBackdropTheme || 'auto').toLowerCase();
  const coolBg =
    ['vs_showdown', 'distillation_flow', 'evidence_split'].includes(metaphor) ? '#191522' :
    ['benchmark_bars', 'looped_neural', 'timeline_track', 'gap_collapse'].includes(metaphor) || theme === 'ai' ? '#131926' :
    metaphor === 'money_web' || theme === 'finance' ? '#141D1B' :
    metaphor === 'rocket_launch' || theme === 'space' ? '#111623' :
    metaphor.startsWith('aircraft_') || metaphor.includes('airfoil') || metaphor.includes('stall') || metaphor.includes('flight') || metaphor.includes('cruise') || metaphor.includes('four_') || metaphor.includes('jet_') ? '#141B26' :
    '#161923';

  const demoSrc = useMemo(() => {
    const id = encodeURIComponent(styleId);
    const scenePayload = {
      id: scene.id,
      type: scene.type,
      topic: episodeTopic,
      title: episodeTitle,
      backdrop_theme: theme,
      style_id: styleId,
      visual_metaphor: metaphor,
      chapter: scene.chapter || '',
      eyebrow: scene.data?.eyebrow || scene.chapter || '',
      headline: scene.data?.headline || scene.short_hook || '',
      subline: scene.data?.subline || '',
      visual_cue: scene.visual_cue || scene.data?.headline || '',
      anchor_word: scene.anchor_word || '',
      narration: scene.narration || '',
      duration: durSec,
      accentHex: STAGE_ACCENT_HEX[accent] || '#F59E0B',
      secondaryHex: '#FB7185',
      bg: coolBg,
      overlay: true,
      showHeadline: !isCinematic,
      showCaptions,
      data: scene.data || {},
    };
    const encodedScene = encodeBase64UrlJson(scenePayload);
    const encodedPayload =
      typeof scene.style_payload?.encoded === 'string' && scene.style_payload.encoded
        ? `&payload=${encodeURIComponent(scene.style_payload.encoded)}`
        : '';
    return `/explainer/styles/${id}/demo/index.html?aspect=${encodeURIComponent(aspect)}&capture=1&fit=1${encodedPayload}&scene=${encodeURIComponent(encodedScene)}`;
  }, [styleId, scene, episodeTopic, episodeTitle, theme, metaphor, coolBg, aspect, accent, durSec, isCinematic, showCaptions]);

  useEffect(() => {
    let settled = false;
    setReady(false);
    setFailed(false);
    const failTimer = window.setTimeout(() => {
      if (!settled) setFailed(true);
    }, 15000);
    const timer = window.setInterval(() => {
      const win = iframeRef.current?.contentWindow as
        | (Window & { READY?: boolean; seekTo?: (t: number) => void; DUR?: number })
        | null;
      if (win && win.READY === true) {
        settled = true;
        setReady(true);
        window.clearInterval(timer);
        window.clearTimeout(failTimer);
      }
    }, 120);
    return () => {
      settled = true;
      window.clearInterval(timer);
      window.clearTimeout(failTimer);
    };
  }, [demoSrc]);

  useEffect(() => {
    const win = iframeRef.current?.contentWindow as
      | (Window & { READY?: boolean; seekTo?: (t: number) => void; DUR?: number })
      | null;
    if (!win || !win.READY || typeof win.seekTo !== 'function') return;
    try {
      const dur = Number(win.DUR) || durSec;
      win.seekTo(Math.min(dur - 0.05, Math.max(0, localSec)));
    } catch {
      // Ignore cross-frame timing errors during unmount
    }
  }, [localSec, ready, durSec]);

  return (
    <div className="relative w-full h-full overflow-hidden" style={{ backgroundColor: coolBg }}>
      <iframe
        ref={iframeRef}
        src={demoSrc}
        title={`ExplainerStage: ${styleId}`}
        className="w-full h-full border-0 block"
        sandbox="allow-scripts allow-same-origin"
      />
      {!ready && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center p-6 pointer-events-none"
          style={{ backgroundColor: coolBg }}
        >
          <p className="text-sm font-medium text-stone-100">
            {failed ? 'Scene could not load' : `Loading ${styleId}`}
          </p>
          <p className="text-xs text-stone-400 max-w-sm">
            {failed
              ? 'Verify that /explainer is mounted and WebGL is enabled in this browser.'
              : 'Preparing upgraded ExplainerStage Three.js and motion canvas'}
          </p>
        </div>
      )}
    </div>
  );
};

const ExplainerSceneView: React.FC<{
  scene: EpisodeScene;
  episodeTopic: string;
  episodeTitle: string;
  episodeBackdropTheme?: string;
  aspect: AspectRatio;
  accent: AccentTheme;
  showCaptions: boolean;
}> = ({ scene, episodeTopic, episodeTitle, episodeBackdropTheme, aspect, accent, showCaptions }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <AbsoluteFill style={{ backgroundColor: '#161923' }}>
      <ExplainerStageFrame
        scene={scene}
        episodeTopic={episodeTopic}
        episodeTitle={episodeTitle}
        episodeBackdropTheme={episodeBackdropTheme}
        aspect={aspect}
        accent={accent}
        localSec={frame / fps}
        showCaptions={showCaptions}
      />
    </AbsoluteFill>
  );
};

interface StageCompProps {
  episode: Episode;
  aspect: AspectRatio;
  accent: AccentTheme;
  showCaptions: boolean;
}

const UpgradedStageComposition: React.FC<StageCompProps> = ({
  episode,
  aspect,
  accent,
  showCaptions,
}) => {
  return (
    <Series>
      {episode.scenes.map((scene) => {
        const frames = Math.max(15, Math.round((Number(scene.duration_sec) || 6) * FPS));
        return (
          <Series.Sequence key={scene.id} durationInFrames={frames}>
            <ExplainerSceneView
              scene={scene}
              episodeTopic={episode.topic || ''}
              episodeTitle={episode.title || ''}
              episodeBackdropTheme={episode.backdrop_theme || 'auto'}
              aspect={aspect}
              accent={accent}
              showCaptions={showCaptions}
            />
          </Series.Sequence>
        );
      })}
    </Series>
  );
};

export const RemotionHybridStage: React.FC<RemotionHybridStageProps> = ({
  episode,
  aspect,
  accent,
  onAspectChange,
  onAccentChange,
  onOpenStyles,
  initialSceneIndex = 0,
}) => {
  const playerRef = useRef<PlayerRef | null>(null);
  const isVertical = aspect === '9:16';
  const accentHex = STAGE_ACCENT_HEX[accent] || '#F59E0B';

  const schedule = useMemo(() => {
    let cursorFrames = 0;
    let cursorSec = 0;
    return episode.scenes.map((scene, index) => {
      const dur = Math.max(1.5, Number(scene.duration_sec) || 6);
      const frames = Math.max(15, Math.round(dur * FPS));
      const slot = {
        scene,
        index,
        startFrame: cursorFrames,
        endFrame: cursorFrames + frames,
        frames,
        startSec: cursorSec,
        durationSec: dur,
      };
      cursorFrames += frames;
      cursorSec += dur;
      return slot;
    });
  }, [episode.scenes]);

  const totalFrames = Math.max(30, schedule[schedule.length - 1]?.endFrame || 180);
  const totalSec = schedule[schedule.length - 1]
    ? schedule[schedule.length - 1].startSec + schedule[schedule.length - 1].durationSec
    : 6;

  const [currentFrame, setCurrentFrame] = useState(
    schedule[initialSceneIndex]?.startFrame || 0
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);

  useEffect(() => {
    const p = playerRef.current;
    if (!p) return;
    const onFrame = (e: { detail: { frame: number } }) => setCurrentFrame(e.detail.frame);
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    p.addEventListener('frameupdate', onFrame);
    p.addEventListener('play', onPlay);
    p.addEventListener('pause', onPause);
    return () => {
      p.removeEventListener('frameupdate', onFrame);
      p.removeEventListener('play', onPlay);
      p.removeEventListener('pause', onPause);
    };
  }, []);

  const activeSlot = useMemo(() => {
    for (let i = 0; i < schedule.length; i++) {
      if (currentFrame < schedule[i].endFrame || i === schedule.length - 1) {
        return schedule[i];
      }
    }
    return schedule[0];
  }, [schedule, currentFrame]);

  const seekFrame = (f: number) => {
    const clamped = Math.max(0, Math.min(totalFrames - 1, Math.round(f)));
    playerRef.current?.seekTo(clamped);
    setCurrentFrame(clamped);
  };

  const togglePlay = () => {
    if (!playerRef.current) return;
    if (isPlaying) playerRef.current.pause();
    else playerRef.current.play();
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Edge-to-edge Upgraded ExplainerStage Viewport (no blue theme, no card wrapper) */}
      <div className="relative rounded-xl bg-[#0b0b0c] border border-white/10 overflow-hidden flex flex-col items-center justify-center p-2 md:p-4">
        <div
          className={`w-full mx-auto ${
            isVertical ? 'max-w-[400px]' : 'max-w-[1080px]'
          }`}
        >
          <Player
            ref={playerRef}
            component={UpgradedStageComposition}
            inputProps={{ episode, aspect, accent, showCaptions }}
            durationInFrames={totalFrames}
            fps={FPS}
            compositionWidth={isVertical ? 1080 : 1920}
            compositionHeight={isVertical ? 1920 : 1080}
            style={{ width: '100%', borderRadius: '8px', overflow: 'hidden', backgroundColor: '#0b0b0c' }}
            controls={false}
            clickToPlay
            acknowledgeRemotionLicense
          />
        </div>

        {/* Collapsible neutral matte bottom control dock */}
        <div className="w-full max-w-[960px] mx-auto mt-3 flex flex-col items-center">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="px-3 py-1 text-xs text-stone-400 hover:text-stone-100 flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            {dockOpen ? 'Hide Controls' : 'Show Controls'}
          </button>

          {dockOpen && (
            <div className="w-full mt-1 rounded-xl bg-[#141416] border border-white/10 p-3 flex flex-col gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => seekFrame(0)}
                  aria-label="Restart"
                  className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const prev = schedule[Math.max(0, (activeSlot?.index || 0) - 1)];
                    if (prev) seekFrame(prev.startFrame);
                  }}
                  aria-label="Previous Scene"
                  className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-[#0b0b0c] flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  style={{ backgroundColor: accentHex }}
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isPlaying ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = schedule[Math.min(schedule.length - 1, (activeSlot?.index || 0) + 1)];
                    if (next) seekFrame(next.startFrame);
                  }}
                  aria-label="Next Scene"
                  className="p-2 rounded-lg text-stone-300 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <SkipForward className="w-4 h-4" />
                </button>

                <input
                  type="range"
                  min={0}
                  max={Math.max(1, totalFrames - 1)}
                  value={currentFrame}
                  onChange={(e) => seekFrame(Number(e.target.value))}
                  aria-label="Timeline scrubber"
                  className="tp-scrubber flex-1 min-w-0"
                />

                <span className="text-xs font-mono-num text-stone-300 whitespace-nowrap shrink-0">
                  {formatTimestamp(currentFrame / FPS)} / {formatTimestamp(totalSec)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                <div className="flex items-center gap-2 text-xs text-stone-400">
                  <span>
                    Scene {(activeSlot?.index || 0) + 1}/{episode.scenes.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-stone-200 font-mono-num">
                    {activeSlot?.scene.style_id || 'cinematic-explainer-film'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0b0b0c] border border-white/10">
                    {(['16:9', '9:16'] as AspectRatio[]).map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => onAspectChange(a)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                          aspect === a ? 'bg-stone-100 text-[#0b0b0c]' : 'text-stone-400 hover:text-white'
                        }`}
                      >
                        {a}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0b0b0c] border border-white/10">
                    {(['amber', 'red', 'violet'] as AccentTheme[]).map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => onAccentChange(k)}
                        title={ACCENT_PALETTES[k].label}
                        className={`w-6 h-6 rounded-md flex items-center justify-center ${
                          accent === k ? 'bg-white/15 ring-1 ring-white/40' : 'hover:bg-white/5'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: STAGE_ACCENT_HEX[k] }}
                        />
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowCaptions((v) => !v)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-1.5 whitespace-nowrap ${
                      showCaptions
                        ? 'border-white/25 bg-white/10 text-white'
                        : 'border-white/10 text-stone-400 hover:text-white'
                    }`}
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    Captions
                  </button>

                  {onOpenStyles && (
                    <button
                      type="button"
                      onClick={onOpenStyles}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-white/12 text-stone-200 hover:bg-white/10 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      134 Styles
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Horizontal Scene Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {schedule.map((slot) => {
          const active = slot.index === activeSlot?.index;
          const sid = slot.scene.style_id || 'cinematic-explainer-film';
          const metaphorTag = slot.scene.visual_metaphor || slot.scene.data?.visual_metaphor;
          return (
            <button
              key={slot.scene.id}
              type="button"
              onClick={() => seekFrame(slot.startFrame)}
              className={`px-3 py-2 rounded-lg border text-left shrink-0 min-w-[164px] max-w-[216px] transition-colors ${
                active
                  ? 'bg-[#1a1917] border-white/30 text-white'
                  : 'bg-[#111113] border-white/10 text-stone-400 hover:text-white hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num">
                <span>{String(slot.index + 1).padStart(2, '0')} · {slot.durationSec.toFixed(1)}s</span>
                <span style={{ color: accentHex }}>
                  {metaphorTag ? '3D' : sid === 'cinematic-explainer-film' ? '3D' : 'FX'}
                </span>
              </div>
              <div className="text-xs font-medium truncate mt-0.5 text-stone-200">
                {slot.scene.data?.headline || slot.scene.id}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
