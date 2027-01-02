# TechPulse Studio — Architecture & Decisions Guide

This document records the technical architecture, audio/TTS engineering, render pipeline, budget math, and policy decisions for **TechPulse Studio**.

## Channel Focus
- AI model experiments, open-weight breakthroughs, and real-world benchmarks
- Elon Musk, Tesla, and SpaceX engineering updates
- Daily breaking tech news with honest caveats and verified primary sources

---

## 1. Architecture Overview
- **Local / Studio Web App (`server.ts` + Vite React SPA):** Script authoring, Gemini Visual Director (`POST /api/direct-explainer`), GitHub Repo Ingestion (`POST /api/repo-ingest`), interactive 133-style **ExplainerStage** gallery, live 16:9 / 9:16 3D preview (`RemotionHybridStage`), JSON editor, and `Charon` / `Fenrir` voice auditioning (`POST /api/tts-audition`).
- **Cloud Render Pipeline (`.github/workflows/render-episode.yml`):**
  - Runs across parallel Ubuntu GitHub Actions runners (`max-parallel: 10`) using Playwright Chromium + Three.js (`vendor/explainer-video/core/render/render-video.mjs`) + FFmpeg + GitHub Releases.
  - Strict timeout guards prevent hung jobs (`prepare: 20m`, audio generation step: `10m` / `480s` hard `timeout`, `render_scenes: 25m`, `stitch_and_release: 20m`). Also cleanly handles legacy empty B-roll directories when `footage_mode: auto`.

---

## 2. Upgraded ExplainerStage & Continuous 3D Engine (v5)
- **Zero Static Card Slop & Cool Solid Architectural Backdrop:** Replaced legacy flat-card templates with **`cinematic-explainer-film`**, a continuous Three.js PBR WebGL stage rendered over domain-tuned opaque solid matte studio backdrops (`#191522` rivalry/debate, `#131926` AI/benchmark, `#141D1B` finance, `#141B26` aviation, `#161923` default) with a brushed dark studio plinth, animated calibration rings, and subtle architectural vertical backdrop light bars (`preserveDrawingBuffer: true`, `SRGBColorSpace`, ACES Filmic tone mapping).
- **24 Topic-Matched Voice-Synced 3D Visual Metaphors:**
  - **Rivalry, News, Debates, Timelines & Benchmarks (7):** `vs_showdown`, `benchmark_bars`, `timeline_track`, `looped_neural`, `distillation_flow`, `money_web`, `evidence_split`
  - **Aviation & Aerodynamics (7):** `aircraft_hover`, `four_forces`, `jet_thrust`, `airfoil_lift`, `stall_vortex`, `cruise_balance`, `flight_climb`
  - **Space & Physics (3):** `rocket_launch`, `balance_scale`, `wave_field`
  - **AI, Software & Markets (7):** `neural_cube`, `domino_crash`, `vault_vs_file`, `gap_collapse`, `exploded_layers`, `infra_network`, `orbital_ecosystem`
- **Topic-Aware Routing & Word-Level Anchor Sync (`pipeline/04_explainer_scene.mjs`):** Routes debates, benchmarks (`rows[]`), timelines (`steps[]`), AI, aviation, and physics to domain-appropriate 3D metaphors, projects dynamic 3D callout labels into crisp floating HUD tags, normalizes timestamps from `out/audio/timings.json` into scene-local `words[]`, and fires each 3D metaphor's climax burst cleanly on `scene.anchor_word`.

---

## 3. Compute Budget & Storage Rules
- **GitHub Free (private repo):** **2,000 Linux runner minutes/month** (no credit card required); public repos get unlimited free standard Linux runners.
- **GitHub Actions Artifacts (500 MB cap):** Temporary `assets-*`, `footage-*`, `audio-*`, and `chunk-*` artifacts use `retention-days: 1`.
- **GitHub Releases (2 GiB/file limit):** Final QA-passed `16:9` MP4s, `9:16` Shorts (`export_short: true`), and `youtube_meta.txt` are published to Releases. Re-running deletes and recreates the matching `ep-<id>-<run_number>` release cleanly.
- **GitHub Pages (`deploy-studio.yml`):** Auto-deploys the static studio preview dashboard on pushes to `src/`, `index.html`, `package.json`, or `vite.config.ts`.

---

## 4. YouTube Monetization & Originality Compliance
- **Validator Gate (`pipeline/01_validate.mjs`):** Enforces zero fluff intros, valid `sources[]` citations on every non-bumper scene, non-repeating scene `type` transitions, `data.caveat` honesty checks, and computes a 7-point **Originality Score** (`episodes/open-source-ai-40s/episode.json` scores `100/100`).
- **Dual-Format Output:** One `episode.json` renders both `16:9` (`1920x1080`) long-form video and standalone `9:16` (`1080x1920`) Shorts for scenes tagged `export_short: true`.

---

## 5. Audio, TTS Resilience & Procedural Foley Stack (`v6-nohang-tts`)
- **Primary Gemini TTS Cascade (`pipeline/02_audio.py`):**
  1. `GEMINI_TTS_MODEL` / `--model` (default `gemini-3.8-flash-tts`, voice `Charon`)
  2. `gemini-3.8-flash-lite-tts` — called directly via `v1beta/interactions` REST with strict socket (`24s`) and daemon-thread (`32s`) timeouts to avoid SDK hangs/hidden retries
  3. `gemini-2.5-flash-preview-tts` — `v1beta` `generateContent` (SDK + direct REST fallback)
  4. `gemini-2.5-pro-preview-tts` — `v1beta` `generateContent` (SDK + direct REST fallback)
- **Failure Hardening:**
  - Tracks `dead_models` across scenes so `404`/timed-out/daily-quota-exhausted models are skipped immediately on subsequent scenes.
  - Aborts immediately on `403` / `API_KEY_INVALID`; retries transient `429`/`503` using `Retry-After`; strips `<breath>` and `speech_metadata` annotations automatically on `400`.
  - Never lets cached fallback WAVs suppress Gemini TTS when `GEMINI_API_KEY` is configured.
  - Uses atomic `.tmp -> os.replace` writes validated by `ffprobe`.
- **5-Tier Uniform Fallback Chain (zero voice mismatches across scenes):**
  1. `edge-tts>=7.4.3` (multi-voice cascade, strict `14s` stream timeout / `28s` budget, aborts cleanly on HTTP `403` or `0`-byte responses)
  2. `gTTS` (Google Translate HTTPS TTS, `18s` timeout)
  3. `Kokoro-82M` (`kokoro-onnx` when `KOKORO_MODEL_PATH` + `KOKORO_VOICES_PATH` are present)
  4. `espeak-ng` / `espeak` (offline Linux synthesizer installed in CI)
  5. Deterministic `ffmpeg` silence track (last-resort safeguard unless `--strict-tts` is passed)
- **Mastering & Foley (`pipeline/02d_mix_foley_bgm.py`):**
  - Concatenates scene audio into one `-14 LUFS` `voice_master.wav`, then mixes procedural foley (`sfx_events[]`) and ducked editorial BGM (`sidechaincompress` with explicit `fltp` 48kHz stereo format negotiation) extended to `max(episode_duration, voice_duration)` so narration is never clipped.
  - Logs `[audio-summary]` in CI (`duration`, `providers`, `fallback_reason`) and records exact engine provenance in `out/audio/timings.json`.

---

## 6. Visual Determinism & Security Boundaries
- **Determinism:** Every frame rendered by `ExplainerStage` (`vendor/explainer-video/core/runtime/stage.js`) is a pure function of timeline time `t` (`seek(t)`) using seeded PRNGs—safe for headless frame stepping and parallel matrix rendering.
- **Security:** `GEMINI_API_KEY`, `PIXABAY_API_KEY`, `PEXELS_API_KEY`, and `YT_COOKIES` live strictly in server `.env` or GitHub Actions Secrets—never bundled into client code or committed files.
