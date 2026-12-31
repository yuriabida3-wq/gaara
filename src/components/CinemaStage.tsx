import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import {
  ACCENT_PALETTES,
  SCENE_TYPE_LABELS,
  type AccentTheme,
  type AspectRatio,
  type Episode,
} from '../types/episode.ts';
import { createDeterministicStage, type StageRenderer } from '../lib/stageEngine.ts';
import { buildCaptionChunks, getActiveCaptionState } from '../lib/captions.ts';
import { formatTimestamp, sanitizeUrl } from '../lib/validate.ts';
import { SceneRenderer } from './SceneRenderer.tsx';

interface CinemaStageProps {
  episode: Episode;
  aspect: AspectRatio;
  accent: AccentTheme;
  onAspectChange: (a: AspectRatio) => void;
  onAccentChange: (a: AccentTheme) => void;
  initialSceneIndex?: number;
  compact?: boolean;
}

export const CinemaStage: React.FC<CinemaStageProps> = ({
  episode,
  aspect,
  accent,
  onAspectChange,
  onAccentChange,
  initialSceneIndex = 0,
  compact = false,
}) => {
  const isVertical = aspect === '9:16';
  const virtualW = isVertical ? 1080 : 1920;
  const virtualH = isVertical ? 1920 : 1080;

  const schedule = useMemo(() => {
    let cursor = 0;
    return episode.scenes.map((scene, index) => {
      const start = cursor;
      const dur = Math.max(1.5, Number(scene.duration_sec) || 4);
      cursor += dur;
      return { scene, index, start, end: cursor, duration: dur };
    });
  }, [episode.scenes]);

  const totalDuration = schedule[schedule.length - 1]?.end || 5;

  const [currentTime, setCurrentTime] = useState<number>(() => {
    const slot = schedule[initialSceneIndex];
    return slot ? slot.start : 0;
  });
  const [playing, setPlaying] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(isVertical);
  const [scale, setScale] = useState(0.5);

  const frameWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<StageRenderer | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTickRef = useRef<number>(0);

  const activeSlot = useMemo(() => {
    for (let i = 0; i < schedule.length; i++) {
      if (currentTime < schedule[i].end || i === schedule.length - 1) {
        return schedule[i];
      }
    }
    return schedule[0];
  }, [schedule, currentTime]);

  const localTime = Math.max(0, Math.min(activeSlot?.duration || 1, currentTime - (activeSlot?.start || 0)));

  const captionChunks = useMemo(() => {
    if (!activeSlot) return [];
    return buildCaptionChunks(activeSlot.scene.narration, activeSlot.duration, isVertical);
  }, [activeSlot, isVertical]);

  const captionState = useMemo(
    () => getActiveCaptionState(captionChunks, localTime),
    [captionChunks, localTime]
  );

  useEffect(() => {
    if (!frameWrapRef.current) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || !rect.width || !rect.height) return;
      setScale(Math.min(rect.width / virtualW, rect.height / virtualH));
    });
    ro.observe(frameWrapRef.current);
    return () => ro.disconnect();
  }, [virtualW, virtualH]);

  useEffect(() => {
    if (!canvasRef.current) return;
    stageRef.current = createDeterministicStage(
      canvasRef.current,
      20261231 + (activeSlot?.index || 0) * 97
    );
  }, [activeSlot?.index, virtualW, virtualH]);

  useEffect(() => {
    if (!stageRef.current) return;
    const impact = localTime < 0.45 ? 1 - localTime / 0.45 : 0;
    stageRef.current.render(
      localTime,
      activeSlot?.duration || 5,
      ACCENT_PALETTES[accent].hex,
      impact
    );
  }, [localTime, activeSlot?.duration, accent, virtualW, virtualH]);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      return;
    }
    lastTickRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= totalDuration) {
          setPlaying(false);
          return 0;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, totalDuration]);

  useEffect(() => {
    if (currentTime > totalDuration) setCurrentTime(0);
  }, [totalDuration, currentTime]);

  useEffect(() => {
    setShowSafeZone(aspect === '9:16');
  }, [aspect]);

  const sourcesById = useMemo(
    () => Object.fromEntries(episode.sources.map((s) => [s.id, s])),
    [episode.sources]
  );

  const activeSources = (activeSlot?.scene.source_ids || [])
    .map((id) => sourcesById[id]?.publisher || id)
    .join(' · ');

  const flashOpacity = localTime < 0.34 ? (1 - localTime / 0.34) * 0.34 : 0;
  // Slightly tighter dolly push-in clipped inside the dedicated grid stage cell
  const cameraScale = 1 + (localTime / Math.max(activeSlot?.duration || 1, 0.2)) * 0.032;
  const shakeX = localTime < 0.18 ? Math.sin(localTime * 80) * (1 - localTime / 0.18) * 6 : 0;
  const pal = ACCENT_PALETTES[accent];
  const heroUrl = sanitizeUrl(activeSlot?.scene.hero_media?.url);

  const jumpScene = (idx: number) => {
    const target = schedule[Math.max(0, Math.min(schedule.length - 1, idx))];
    if (target) setCurrentTime(target.start);
  };

  return (
    <div className="flex flex-col gap-4 w-full" data-accent={accent}>
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0d1322] border border-white/10">
          {(['16:9', '9:16'] as AspectRatio[]).map((a) => (
            <button
              key={a}
              onClick={() => onAspectChange(a)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                aspect === a ? 'bg-white text-[#04060b]' : 'text-slate-300 hover:text-white'
              }`}
            >
              {a === '16:9' ? '16:9 Long-Form' : '9:16 Shorts'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {(['cyan', 'red', 'amber', 'violet'] as AccentTheme[]).map((key) => (
            <button
              key={key}
              onClick={() => onAccentChange(key)}
              title={`Switch theme accent to ${key}`}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                accent === key
                  ? 'border-white/50 text-white bg-white/10'
                  : 'border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <span
                className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle"
                style={{ backgroundColor: ACCENT_PALETTES[key].hex }}
              />
              {key.charAt(0).toUpperCase() + key.slice(1)}
            </button>
          ))}

          {isVertical && (
            <button
              onClick={() => setShowSafeZone((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                showSafeZone
                  ? 'border-white/30 bg-white/10 text-white'
                  : 'border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Safe Zone
            </button>
          )}
        </div>
      </div>

      {/* Responsive Stage Frame */}
      <div
        ref={frameWrapRef}
        className={`relative w-full rounded-xl overflow-hidden bg-[#020408] border border-white/12 flex items-center justify-center ${
          isVertical
            ? compact
              ? 'h-[480px]'
              : 'h-[560px] md:h-[640px]'
            : compact
            ? 'aspect-video'
            : 'aspect-video max-h-[600px]'
        }`}
      >
        <div
          style={{
            width: virtualW,
            height: virtualH,
            transform: `scale(${scale})`,
            transformOrigin: 'center center',
            position: 'relative',
            overflow: 'hidden',
            flexShrink: 0,
            backgroundColor: '#04060b',
          }}
        >
          {/* Deterministic 3D Canvas */}
          <canvas
            ref={canvasRef}
            width={virtualW}
            height={virtualH}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
          />

          {/* Optional Blender / screenshot hero media slot */}
          {heroUrl && activeSlot?.scene.hero_media?.kind === 'video' && (
            <video
              src={heroUrl}
              muted
              loop
              autoPlay
              playsInline
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                opacity: activeSlot.scene.hero_media.blend === 'screen' ? 0.34 : 0.24,
                mixBlendMode: activeSlot.scene.hero_media.blend === 'screen' ? 'screen' : 'normal',
                pointerEvents: 'none',
              }}
            />
          )}
          {heroUrl && activeSlot?.scene.hero_media?.kind === 'image' && (
            <img
              src={heroUrl}
              alt={activeSlot.scene.hero_media.alt || activeSlot.scene.data.headline}
              referrerPolicy="no-referrer"
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                opacity: activeSlot.scene.hero_media.blend === 'screen' ? 0.34 : 0.24,
                mixBlendMode: activeSlot.scene.hero_media.blend === 'screen' ? 'screen' : 'normal',
                pointerEvents: 'none',
              }}
            />
          )}

          {/* Atmospheric overlays */}
          <div className="tp-stage-vignette" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
          <div className="tp-film-grain" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />

          {/* Impact chromatic split & transition flash */}
          {flashOpacity > 0.01 && (
            <>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  opacity: flashOpacity,
                  background: `radial-gradient(circle at 50% 50%, rgba(255,255,255,0.9), ${pal.hex}66 55%, transparent 85%)`,
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  opacity: flashOpacity * 1.35,
                  background: 'linear-gradient(90deg, rgba(244,63,94,0.28), transparent 22%)',
                }}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  pointerEvents: 'none',
                  opacity: flashOpacity * 1.35,
                  background: 'linear-gradient(270deg, rgba(34,211,238,0.28), transparent 22%)',
                }}
              />
            </>
          )}

          {/* RIGID NON-OVERLAPPING BROADCAST GRID */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              gridTemplateRows: isVertical
                ? '132px 124px minmax(0, 1fr) 256px 380px'
                : '86px minmax(0, 1fr) 172px 46px',
            }}
          >
            {/* Row 1: Header & Source Attribution */}
            <div
              className="font-mono-num"
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0 5%',
                fontSize: isVertical ? 20 : 17,
                color: 'rgba(232,238,247,0.74)',
                letterSpacing: '0.05em',
                overflow: 'hidden',
                whiteSpace: 'nowrap',
              }}
            >
              <span>
                TECHPULSE STUDIO
                {activeSlot?.scene.chapter ? ` · ${activeSlot.scene.chapter.toUpperCase()}` : ''}
              </span>
              <span>{activeSources ? `SOURCE: ${activeSources}` : 'CHAPTER BREAK'}</span>
            </div>

            {/* Row 2 (9:16 only): Dedicated Short Hook lane */}
            {isVertical && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 6%',
                  overflow: 'hidden',
                }}
              >
                {activeSlot?.scene.export_short && activeSlot.scene.short_hook && localTime < 2.6 && (
                  <div
                    className="tp-stage-card"
                    style={{
                      display: 'inline-block',
                      padding: '14px 28px',
                      borderRadius: 14,
                      borderColor: pal.hex,
                      background: 'rgba(4,6,11,0.92)',
                      fontSize: 28,
                      fontWeight: 800,
                      color: '#ffffff',
                      boxShadow: `0 0 30px ${pal.hex}55`,
                      opacity: localTime > 2.2 ? (2.6 - localTime) / 0.4 : 1,
                    }}
                  >
                    {activeSlot.scene.short_hook}
                  </div>
                )}
              </div>
            )}

            {/* Main Visual Stage Slot — strictly clipped so cards NEVER cross into captions */}
            <div
              style={{
                position: 'relative',
                overflow: 'hidden',
                minHeight: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderBottom:
                  isVertical && showSafeZone ? '1px dashed rgba(34,211,238,0.35)' : undefined,
              }}
            >
              {activeSlot && (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: `translateX(${shakeX}px) scale(${cameraScale})`,
                    transformOrigin: 'center center',
                  }}
                >
                  <SceneRenderer
                    scene={activeSlot.scene}
                    localTime={localTime}
                    duration={activeSlot.duration}
                    accent={accent}
                    isVertical={isVertical}
                  />
                </div>
              )}
            </div>

            {/* Dedicated Chunked Broadcast Captions Row (4 words 9:16 / 7 words 16:9) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 6%',
                overflow: 'hidden',
              }}
            >
              {captionState.chunk && (
                <div
                  style={{
                    maxWidth: '96%',
                    padding: isVertical ? '16px 30px' : '12px 28px',
                    borderRadius: 18,
                    background: 'rgba(4,7,14,0.84)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    boxShadow: '0 16px 40px rgba(0,0,0,0.68)',
                    textAlign: 'center',
                    fontSize: isVertical ? 46 : 38,
                    fontWeight: 800,
                    lineHeight: 1.18,
                  }}
                >
                  {captionState.chunk.words.map((w) => {
                    const isAct = w.index === captionState.activeWordIndex;
                    const isPast = w.index < captionState.activeWordIndex;
                    return (
                      <span
                        key={w.index}
                        style={{
                          display: 'inline-block',
                          margin: '0 0.16em',
                          color: isAct
                            ? '#ffffff'
                            : isPast
                            ? 'rgba(238,243,251,0.96)'
                            : 'rgba(238,243,251,0.58)',
                          transform: isAct ? 'scale(1.08)' : 'scale(1)',
                          textShadow: isAct ? `0 0 22px ${pal.hex}` : undefined,
                          boxShadow: isAct ? `inset 0 -4px 0 ${pal.hex}` : undefined,
                          paddingBottom: 2,
                        }}
                      >
                        {w.word}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Safe Zone Row */}
            <div
              className="font-mono-num"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: isVertical && showSafeZone ? 'rgba(245,158,11,0.08)' : 'transparent',
                borderTop:
                  isVertical && showSafeZone ? '2px dashed rgba(245,158,11,0.65)' : 'none',
                fontSize: 22,
                color: '#fcd34d',
              }}
            >
              {isVertical && showSafeZone
                ? 'SHORTS UI SAFE ZONE — ZERO OVERLAP LOCKED'
                : null}
            </div>
          </div>

          {/* Animated bottom progress bar */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 6,
              background: 'rgba(255,255,255,0.1)',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${(currentTime / totalDuration) * 100}%`,
                background: `linear-gradient(90deg, ${pal.secondary}, ${pal.hex})`,
                boxShadow: `0 0 16px ${pal.hex}`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Transport & Timeline Scrubber */}
      <div className="flex flex-col gap-3 rounded-xl bg-[#0a101d] border border-white/10 p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => jumpScene((activeSlot?.index || 0) - 1)}
              className="w-9 h-9 rounded-lg border border-white/10 flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
              aria-label="Previous scene"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              onClick={() => setPlaying((p) => !p)}
              className="px-4 h-9 rounded-lg font-medium text-xs flex items-center gap-1.5 text-[#04060b] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
              style={{ backgroundColor: pal.hex }}
            >
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? 'Pause' : 'Play'}
            </button>
            <button
              onClick={() => jumpScene((activeSlot?.index || 0) + 1)}
              className="w-9 h-9 rounded-lg border border-white/10 flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
              aria-label="Next scene"
            >
              <SkipForward className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                setPlaying(false);
                setCurrentTime(0);
              }}
              className="w-9 h-9 rounded-lg border border-white/10 flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
              aria-label="Restart episode"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          </div>

          <input
            type="range"
            min={0}
            max={totalDuration}
            step={0.05}
            value={currentTime}
            onChange={(e) => {
              setPlaying(false);
              setCurrentTime(parseFloat(e.target.value));
            }}
            className="tp-scrubber flex-1 min-w-[140px]"
            aria-label="Timeline scrubber"
          />

          <div className="font-mono-num text-xs text-slate-300 whitespace-nowrap shrink-0">
            {formatTimestamp(currentTime)} / {formatTimestamp(totalDuration)}
            <span className="text-slate-500 mx-2">·</span>
            Scene {(activeSlot?.index || 0) + 1}/{episode.scenes.length}
          </div>
        </div>

        {/* Scene Jump Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {schedule.map((slot) => {
            const isCurrent = slot.index === activeSlot?.index;
            return (
              <button
                key={slot.scene.id}
                onClick={() => {
                  setPlaying(false);
                  setCurrentTime(slot.start);
                }}
                className={`px-3 py-1.5 rounded-md border text-left transition-colors whitespace-nowrap shrink-0 text-xs ${
                  isCurrent
                    ? 'bg-white/10 border-white/40 text-white'
                    : 'bg-[#060a12] border-white/10 text-slate-400 hover:text-slate-200 hover:border-white/25'
                }`}
              >
                <span className="font-mono-num text-slate-400 mr-1.5">
                  {String(slot.index + 1).padStart(2, '0')}
                </span>
                {SCENE_TYPE_LABELS[slot.scene.type]}
                {slot.scene.export_short && (
                  <span className="font-mono-num ml-1.5 text-[10px]" style={{ color: pal.hex }}>
                    9:16
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
