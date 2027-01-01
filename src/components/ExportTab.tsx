import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Volume2,
} from 'lucide-react';
import {
  ACCENT_PALETTES,
  type AccentTheme,
  type Episode,
} from '../types/episode.ts';
import {
  generateBriefMarkdown,
  generateYouTubeMeta,
} from '../lib/validate.ts';

interface ExportTabProps {
  episode: Episode;
  accent: AccentTheme;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const ExportTab: React.FC<ExportTabProps> = ({ episode, accent }) => {
  const pal = ACCENT_PALETTES[accent];
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [auditionSceneId, setAuditionSceneId] = useState<string>(episode.scenes[0]?.id || '');
  const [auditionLoading, setAuditionLoading] = useState(false);
  const [auditionError, setAuditionError] = useState<string | null>(null);
  const [audioSrc, setAudioSrc] = useState<string | null>(null);

  const copyCmd = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard blocked in restricted frames
    }
  };

  const auditionScene =
    episode.scenes.find((s) => s.id === auditionSceneId) || episode.scenes[0];

  const handleAudition = async () => {
    if (!auditionScene) return;
    setAuditionError(null);
    setAuditionLoading(true);
    setAudioSrc(null);
    try {
      const resp = await fetch('/api/tts-audition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: auditionScene.narration,
          voiceStyle: auditionScene.voice_style,
          voice: 'Fenrir',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAuditionError(data?.error || 'Voice audition failed.');
        return;
      }
      if (data?.audioBase64) {
        setAudioSrc(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      }
    } catch (err) {
      setAuditionError((err as Error).message || 'Network error.');
    } finally {
      setAuditionLoading(false);
    }
  };

  const commands = [
    {
      key: 'validate',
      label: 'Validate locally',
      cmd: `node pipeline/01_validate.mjs episodes/${episode.id}/episode.json`,
    },
    {
      key: 'preview',
      label: 'Cloud draft preview (24fps)',
      cmd: `./bin/studio preview ${episode.id} both`,
    },
    {
      key: 'render',
      label: 'Full 1080p parallel render (16:9 + 9:16)',
      cmd: `./bin/studio render ${episode.id} both`,
    },
    {
      key: 'pull',
      label: 'Pull finished MP4s from GitHub Releases',
      cmd: `./bin/studio pull ${episode.id}`,
    },
  ];

  const ytMeta = generateYouTubeMeta(episode);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Downloads & Voice Audition */}
      <div className="lg:col-span-6 flex flex-col gap-5">
        <section className="rounded-xl bg-[#0a101d] border border-white/10 p-5 flex flex-col gap-4">
          <div>
            <h1 className="text-xl font-semibold text-white tracking-tight">
              Export Package
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Drop <span className="font-mono-num text-slate-200">episode.json</span> into{' '}
              <span className="font-mono-num text-slate-200">episodes/{episode.id}/</span> and push to GitHub to trigger parallel cloud rendering.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              onClick={() =>
                downloadTextFile(
                  'episode.json',
                  JSON.stringify(episode, null, 2),
                  'application/json'
                )
              }
              className="px-4 py-2.5 rounded-lg text-xs font-semibold text-[#04060b] flex items-center justify-center gap-1.5 hover:opacity-90 whitespace-nowrap"
              style={{ backgroundColor: pal.hex }}
            >
              <Download className="w-3.5 h-3.5" />
              episode.json
            </button>
            <button
              onClick={() => downloadTextFile('youtube_meta.txt', ytMeta, 'text/plain')}
              className="px-4 py-2.5 rounded-lg text-xs font-medium text-white border border-white/15 hover:bg-white/5 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              youtube_meta.txt
            </button>
            <button
              onClick={() =>
                downloadTextFile('brief.md', generateBriefMarkdown(episode), 'text/markdown')
              }
              className="px-4 py-2.5 rounded-lg text-xs font-medium text-white border border-white/15 hover:bg-white/5 flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              brief.md
            </button>
          </div>
        </section>

        {/* Server-side Gemini TTS Audition */}
        <section className="rounded-xl bg-[#0a101d] border border-white/10 p-5 flex flex-col gap-4">
          <div>
            <h2 className="text-base font-semibold text-white">Voice Audition (Fenrir)</h2>
            <p className="text-xs text-slate-400 mt-1">
              Synthesizes one scene server-side via Gemini TTS with your acting direction so you can tune pacing before rendering.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <select
              value={auditionSceneId}
              onChange={(e) => setAuditionSceneId(e.target.value)}
              className="flex-1 rounded-lg bg-[#050811] border border-white/12 px-3 py-2 text-xs text-white"
            >
              {episode.scenes.map((sc, i) => (
                <option key={sc.id} value={sc.id}>
                  {String(i + 1).padStart(2, '0')} · {sc.id} ({sc.type})
                </option>
              ))}
            </select>
            <button
              onClick={handleAudition}
              disabled={auditionLoading}
              className="px-4 py-2 rounded-lg text-xs font-medium text-white border border-white/20 hover:bg-white/10 flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-50"
            >
              {auditionLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
              {auditionLoading ? 'Synthesizing...' : 'Audition Scene'}
            </button>
          </div>

          {auditionScene && (
            <div className="text-xs text-slate-400 leading-relaxed">
              <span className="text-slate-200 font-medium">Style:</span>{' '}
              {auditionScene.voice_style || 'Default documentary narrator'}
              <br />
              <span className="text-slate-200 font-medium">Line:</span> “{auditionScene.narration}”
            </div>
          )}

          {auditionError && <p className="text-xs text-rose-300">{auditionError}</p>}

          {audioSrc && (
            <audio controls src={audioSrc} className="w-full h-10" />
          )}
        </section>

        {/* YouTube Packaging Preview */}
        <section className="rounded-xl bg-[#0a101d] border border-white/10 p-5 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">YouTube Packaging Preview</h2>
          <pre className="rounded-lg bg-[#050811] border border-white/10 p-3.5 text-xs font-mono-num text-slate-300 whitespace-pre-wrap max-h-64 overflow-y-auto leading-relaxed">
            {ytMeta}
          </pre>
        </section>
      </div>

      {/* Right: Termux Commands & GitHub Setup Checklist */}
      <div className="lg:col-span-6 flex flex-col gap-5">
        <section className="rounded-xl bg-[#0a101d] border border-white/10 p-5 flex flex-col gap-3.5">
          <div>
            <h2 className="text-base font-semibold text-white">Termux Cloud Render Commands</h2>
            <p className="text-xs text-slate-400 mt-1">
              Triggers <span className="font-mono-num">.github/workflows/render-episode.yml</span> (max-parallel: 10, defaults to <span className="font-mono-num">claude-fable-52-review</span>) and pulls final MP4s from GitHub Releases.
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            {commands.map((item) => (
              <div
                key={item.key}
                className="rounded-lg bg-[#050811] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 mb-0.5">{item.label}</div>
                  <code className="block text-xs font-mono-num text-slate-100 truncate">
                    {item.cmd}
                  </code>
                </div>
                <button
                  onClick={() => copyCmd(item.key, item.cmd)}
                  className="w-8 h-8 rounded-md border border-white/12 flex items-center justify-center text-slate-300 hover:text-white shrink-0"
                  aria-label={`Copy ${item.label}`}
                >
                  {copiedKey === item.key ? (
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl bg-[#0a101d] border border-white/10 p-5 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">GitHub Secrets & Storage Checklist</h2>
          <ol className="flex flex-col gap-2.5 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
            <li>
              Push this repo to a private GitHub repository (2,000 free Linux minutes/month on <span className="font-mono-num">ubuntu-latest</span>).
            </li>
            <li>
              Add <span className="font-mono-num">GEMINI_API_KEY</span> under <span className="text-white">Settings → Secrets and variables → Actions</span> for primary Fenrir narration. Without it, the pipeline falls back automatically to <span className="font-mono-num">edge-tts&gt;=7.4.3</span> with a 0-byte MP3 guard.
            </li>
            <li>
              Optional: set repo variable <span className="font-mono-num">GEMINI_TTS_MODEL</span> (defaults to <span className="font-mono-num">gemini-2.5-flash-preview-tts</span>).
            </li>
            <li>
              Temporary scene chunk artifacts expire after <span className="font-mono-num">1 day</span> to stay well under the 500 MB Actions Artifacts cap.
            </li>
            <li>
              Final QA-checked <span className="font-mono-num">16:9</span> MP4, <span className="font-mono-num">9:16</span> Shorts extracts, and <span className="font-mono-num">youtube_meta.txt</span> publish straight to <span className="text-white">GitHub Releases</span> (2 GiB/file limit).
            </li>
          </ol>
        </section>
        <section className="rounded-xl bg-[#0a101d] border border-white/10 p-5 flex flex-col gap-3">
          <h2 className="text-base font-semibold text-white">
            Hybrid Voice Script (Record Just Hook + Verdict)
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Want maximum trust and monetization safety? Record just these two lines in your own voice (~15 seconds total) and keep the rest automated.
          </p>
          <div className="flex flex-col gap-2.5 text-xs">
            <div className="rounded-lg bg-[#050811] border border-white/10 p-3">
              <div className="text-[11px] font-mono-num text-slate-400 mb-1">
                COLD OPEN · {episode.scenes[0]?.id}
              </div>
              <p className="text-slate-100 leading-relaxed">
                “{episode.scenes[0]?.narration || ''}”
              </p>
            </div>
            {episode.scenes.length > 1 && (
              <div className="rounded-lg bg-[#050811] border border-white/10 p-3">
                <div className="text-[11px] font-mono-num text-slate-400 mb-1">
                  MY HONEST TAKE · {episode.scenes[episode.scenes.length - 1]?.id}
                </div>
                <p className="text-slate-100 leading-relaxed">
                  “{episode.scenes[episode.scenes.length - 1]?.narration || ''}”
                </p>
              </div>
            )}
          </div>
          {episode.community_prompt && (
            <div className="text-xs text-slate-300 pt-1">
              <span className="text-slate-400">Pin this comment:</span> “{episode.community_prompt}”
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
