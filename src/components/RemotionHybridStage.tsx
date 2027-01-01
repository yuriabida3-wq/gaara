import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  AbsoluteFill,
  Series,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Subtitles,
} from 'lucide-react';
import {
  ACCENT_PALETTES,
  SCENE_TYPE_LABELS,
  type AccentTheme,
  type AspectRatio,
  type Episode,
  type EpisodeScene,
} from '../types/episode.ts';
import { SceneRenderer } from './SceneRenderer.tsx';
import { buildCaptionChunks, getActiveCaptionState } from '../lib/captions.ts';
import { formatTimestamp } from '../lib/validate.ts';
import styleCatalogRaw from '../data/styleCatalog.json';

const STYLE_TITLE_MAP = new Map<string, string>(
  (styleCatalogRaw as Array<{ id: string; title: string }>).map((s) => [s.id, s.title])
);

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

const ExplainerStageFrame: React.FC<{
  scene: EpisodeScene;
  aspect: AspectRatio;
  localSec: number;
}> = ({ scene, aspect, localSec }) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const demoSrc = useMemo(() => {
    const id = encodeURIComponent(scene.style_id || 'vox-halftone');
    const encodedPayload =
      typeof scene.style_payload?.encoded === 'string' && scene.style_payload.encoded
        ? `&payload=${encodeURIComponent(scene.style_payload.encoded)}`
        : '';
    return `/explainer/styles/${id}/demo/index.html?aspect=${encodeURIComponent(aspect)}&capture=1&fit=1${encodedPayload}`;
  }, [scene.style_id, scene.style_payload, aspect]);

  useEffect(() => {
    let settled = false;
    setReady(false);
    setFailed(false);
    const failTimer = window.setTimeout(() => {
      if (!settled) setFailed(true);
    }, 9000);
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
      const dur = Number(win.DUR) || scene.duration_sec || 10;
      win.seekTo(Math.min(dur - 0.05, Math.max(0, localSec)));
    } catch {
      // Ignore cross-frame timing errors during unmount
    }
  }, [localSec, ready, scene.duration_sec]);

  return (
    <div className="relative w-full h-full bg-[#050811] overflow-hidden">
      <iframe
        ref={iframeRef}
        src={demoSrc}
        title={`ExplainerStage: ${scene.style_id}`}
        className="w-full h-full border-0 block"
        sandbox="allow-scripts allow-same-origin"
      />
      {!ready && (
        <div className="absolute inset-0 bg-[#050811]/92 flex flex-col items-center justify-center gap-2 text-center p-6 pointer-events-none">
          <p className="text-sm font-medium text-white">
            {failed ? 'Style preview could not load' : `Loading ${STYLE_TITLE_MAP.get(scene.style_id || '') || scene.style_id}`}
          </p>
          <p className="text-xs text-slate-400 max-w-sm">
            {failed
              ? 'Verify that the Express server mounts /explainer and WebGL is enabled in this browser.'
              : 'Preparing deterministic ExplainerStage canvas and shader scene'}
          </p>
        </div>
      )}
    </div>
  );
};

const HybridSceneView: React.FC<{
  scene: EpisodeScene;
  aspect: AspectRatio;
  accent: AccentTheme;
  showCaptions: boolean;
  showSafeZone: boolean;
}> = ({ scene, aspect, accent, showCaptions, showSafeZone }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const isVertical = aspect === '9:16';
  const pal = ACCENT_PALETTES[accent];
  const localSec = frame / fps;
  const durSec = Math.max(1.5, Number(scene.duration_sec) || 5);

  const enterSpring = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 120, mass: 0.9 },
  });
  const fadeOut = interpolate(localSec, [Math.max(0, durSec - 0.35), durSec], [1, 0.85], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const isExplainer = scene.engine === 'explainer_stage' && Boolean(scene.style_id);

  const chunks = useMemo(
    () => buildCaptionChunks(scene.narration || '', durSec, isVertical),
    [scene.narration, durSec, isVertical]
  );
  const captionState = useMemo(() => getActiveCaptionState(chunks, localSec), [chunks, localSec]);

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#04060b',
        color: '#e8eef7',
        opacity: fadeOut,
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Background radial atmosphere */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(circle at 50% 20%, rgba(${pal.rgb}, 0.16), transparent 62%), linear-gradient(180deg, #060a14 0%, #03050a 100%)`,
        }}
      />

      {/* Rigid non-overlapping vertical layout */}
      <div
        style={{
          position: 'relative',
          display: 'grid',
          gridTemplateRows: isVertical
            ? scene.short_hook
              ? 'auto auto 1fr auto 190px'
              : 'auto 1fr auto 190px'
            : 'auto 1fr auto',
          width: '100%',
          height: '100%',
          padding: isVertical ? '52px 52px 0' : '40px 64px 36px',
          gap: isVertical ? '24px' : '18px',
          boxSizing: 'border-box',
        }}
      >
        {/* Row 1: Subtle header metadata */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: isVertical ? '24px' : '18px',
            color: '#93a1b7',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
            paddingBottom: '14px',
          }}
        >
          <span style={{ color: '#e8eef7', fontWeight: 600 }}>
            {scene.chapter || SCENE_TYPE_LABELS[scene.type] || scene.type}
          </span>
          <span style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}>
            {isExplainer ? `ExplainerStage · ${scene.style_id}` : `Remotion · ${scene.type}`}
          </span>
        </div>

        {/* Optional 9:16 Short Hook Row */}
        {isVertical && scene.short_hook && (
          <div
            style={{
              textAlign: 'center',
              fontFamily: 'var(--font-display)',
              fontSize: '46px',
              lineHeight: 1.05,
              color: pal.hex,
              transform: `translateY(${(1 - enterSpring) * -18}px)`,
              opacity: localSec <= 2.8 ? 1 : 0.7,
            }}
          >
            {scene.short_hook}
          </div>
        )}

        {/* Row 2/3: Clipped Visual Stage */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            minHeight: 0,
            minWidth: 0,
            overflow: 'hidden',
            borderRadius: '18px',
            border: '1px solid rgba(255,255,255,0.1)',
            transform: isExplainer ? 'none' : `scale(${0.97 + enterSpring * 0.03})`,
          }}
        >
          {isExplainer ? (
            <ExplainerStageFrame scene={scene} aspect={aspect} localSec={localSec} />
          ) : (
            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: isVertical ? '24px' : '28px' }}>
              <SceneRenderer
                scene={scene}
                localTime={localSec}
                duration={durSec}
                accent={accent}
                isVertical={isVertical}
              />
            </div>
          )}
        </div>

        {/* Caption Row */}
        {showCaptions && (
          <div
            style={{
              minHeight: isVertical ? '120px' : '76px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              padding: isVertical ? '10px 18px' : '8px 40px',
            }}
          >
            {captionState.chunk && captionState.chunk.words.length > 0 && (
              <p
                style={{
                  margin: 0,
                  fontSize: isVertical ? '44px' : '32px',
                  fontWeight: 700,
                  lineHeight: 1.22,
                  color: '#f8fafc',
                  textShadow: '0 2px 14px rgba(0,0,0,0.85)',
                }}
              >
                {captionState.chunk.words.map((tw) => (
                  <span
                    key={`${tw.index}-${tw.word}`}
                    style={{
                      color: tw.index === captionState.activeWordIndex ? pal.hex : '#f1f5f9',
                      marginRight: '0.24em',
                    }}
                  >
                    {tw.word}
                  </span>
                ))}
              </p>
            )}
          </div>
        )}

        {/* Shorts Safe Zone Reservation */}
        {isVertical && (
          <div
            style={{
              position: 'relative',
              borderTop: showSafeZone ? '1px dashed rgba(255,255,255,0.28)' : 'none',
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              paddingTop: '14px',
              fontSize: '18px',
              color: showSafeZone ? 'rgba(255,255,255,0.5)' : 'transparent',
            }}
          >
            <span>Shorts UI Safe Zone</span>
            <span style={{ fontFamily: 'var(--font-mono)' }}>1080×1920</span>
          </div>
        )}
      </div>
    </AbsoluteFill>
  );
};

interface HybridCompProps {
  episode: Episode;
  aspect: AspectRatio;
  accent: AccentTheme;
  showCaptions: boolean;
  showSafeZone: boolean;
}

const HybridEpisodeComposition: React.FC<HybridCompProps> = ({
  episode,
  aspect,
  accent,
  showCaptions,
  showSafeZone,
}) => {
  return (
    <Series>
      {episode.scenes.map((scene) => {
        const frames = Math.max(15, Math.round((Number(scene.duration_sec) || 5) * FPS));
        return (
          <Series.Sequence key={scene.id} durationInFrames={frames}>
            <HybridSceneView
              scene={scene}
              aspect={aspect}
              accent={accent}
              showCaptions={showCaptions}
              showSafeZone={showSafeZone}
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
  const pal = ACCENT_PALETTES[accent];

  const schedule = useMemo(() => {
    let cursorFrames = 0;
    let cursorSec = 0;
    return episode.scenes.map((scene, index) => {
      const dur = Math.max(1.5, Number(scene.duration_sec) || 5);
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

  const totalFrames = Math.max(30, schedule[schedule.length - 1]?.endFrame || 150);
  const totalSec = schedule[schedule.length - 1]
    ? schedule[schedule.length - 1].startSec + schedule[schedule.length - 1].durationSec
    : 5;

  const [currentFrame, setCurrentFrame] = useState(
    schedule[initialSceneIndex]?.startFrame || 0
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [showCaptions, setShowCaptions] = useState(true);
  const [showSafeZone, setShowSafeZone] = useState(isVertical);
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

  const explainerCount = episode.scenes.filter((s) => s.engine === 'explainer_stage').length;
  const remotionCount = episode.scenes.length - explainerCount;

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
      {/* Unobstructed Player Viewport */}
      <div className="relative rounded-xl bg-[#050811] border border-white/10 overflow-hidden flex flex-col items-center justify-center p-3 md:p-5">
        <div
          className={`w-full mx-auto ${
            isVertical ? 'max-w-[400px]' : 'max-w-[1040px]'
          }`}
        >
          <Player
            ref={playerRef}
            component={HybridEpisodeComposition}
            inputProps={{ episode, aspect, accent, showCaptions, showSafeZone }}
            durationInFrames={totalFrames}
            fps={FPS}
            compositionWidth={isVertical ? 1080 : 1920}
            compositionHeight={isVertical ? 1920 : 1080}
            style={{ width: '100%', borderRadius: '10px', overflow: 'hidden' }}
            controls={false}
            clickToPlay
            acknowledgeRemotionLicense
          />
        </div>

        {/* Collapsible Bottom Control Dock (no backdrop-blur over WebGL) */}
        <div className="w-full max-w-[940px] mx-auto mt-3 flex flex-col items-center">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="px-3 py-1 text-xs text-slate-400 hover:text-white flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            {dockOpen ? 'Hide Controls' : 'Show Controls'}
          </button>

          {dockOpen && (
            <div className="w-full mt-1 rounded-xl bg-[#0b101b] border border-white/12 p-3 flex flex-col gap-3">
              {/* Scrubber */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => seekFrame(0)}
                  aria-label="Restart"
                  className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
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
                  className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <SkipBack className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-[#04060b] flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  style={{ backgroundColor: pal.hex }}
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
                  className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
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

                <span className="text-xs font-mono-num text-slate-300 whitespace-nowrap shrink-0">
                  {formatTimestamp(currentFrame / FPS)} / {formatTimestamp(totalSec)}
                </span>
              </div>

              {/* Control row */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span>
                    Scene {(activeSlot?.index || 0) + 1}/{episode.scenes.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-200">{remotionCount} Remotion</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-200">{explainerCount} ExplainerStage</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#050811] border border-white/10">
                    {(['16:9', '9:16'] as AspectRatio[]).map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => onAspectChange(a)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                          aspect === a ? 'bg-white text-[#04060b]' : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {a}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#050811] border border-white/10">
                    {(['cyan', 'red', 'amber', 'violet'] as AccentTheme[]).map((k) => (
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
                          style={{ backgroundColor: ACCENT_PALETTES[k].hex }}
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
                        : 'border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    Captions
                  </button>

                  {isVertical && (
                    <button
                      type="button"
                      onClick={() => setShowSafeZone((v) => !v)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border flex items-center gap-1.5 whitespace-nowrap ${
                        showSafeZone
                          ? 'border-white/25 bg-white/10 text-white'
                          : 'border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Safe Zone
                    </button>
                  )}

                  {onOpenStyles && (
                    <button
                      type="button"
                      onClick={onOpenStyles}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-white/12 text-slate-200 hover:bg-white/10 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Browse Styles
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
          const isExp = slot.scene.engine === 'explainer_stage';
          return (
            <button
              key={slot.scene.id}
              type="button"
              onClick={() => seekFrame(slot.startFrame)}
              className={`px-3 py-2 rounded-lg border text-left shrink-0 min-w-[156px] max-w-[200px] transition-colors ${
                active
                  ? 'bg-[#10182a] border-white/30 text-white'
                  : 'bg-[#0a101d] border-white/10 text-slate-400 hover:text-white hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num">
                <span>{String(slot.index + 1).padStart(2, '0')} · {slot.durationSec.toFixed(1)}s</span>
                <span style={{ color: isExp ? pal.hex : '#93a1b7' }}>
                  {isExp ? '3D' : 'RM'}
                </span>
              </div>
              <div className="text-xs font-medium truncate mt-0.5 text-slate-200">
                {slot.scene.data?.headline || slot.scene.id}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
