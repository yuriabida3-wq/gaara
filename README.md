# TechPulse Studio

Turn verified notes, benchmarks, or any GitHub repository into a **40-second (or full-length) 3D animated explainer video** synced word-for-word to voice narration—previewable in your browser and rendered to **16:9 + 9:16 MP4s** for free on **GitHub Actions**.

Read [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full technical design, audio resilience architecture, and YouTube monetization rules.

---

## What's Inside

- **Live Web Director (`npm run dev` on port 3000):**
  - **Director Tab:** Paste research notes, pick **40s Explainer / 90s Deep Dive / 150s (2m30s) Story**, and click **Direct Animated Explainer (Gemini)** (`POST /api/direct-explainer`), or switch to **GitHub Repo URL** to turn any repo into an animated showcase.
  - **Styles Tab:** Browse **133 ExplainerStage presets** (`cinematic-explainer-film` is the flagship continuous Three.js architectural studio engine with 24 voice-synced 3D visual metaphors, dynamic timelines/bar charts/VS showdowns, and domain-tuned cool solid studio backdrops).
  - **Preview Tab (`ExplainerStage Preview`):** Scrub/play exact `16:9` and `9:16` renders frame-by-frame—pixel-matched to the cloud MP4 output with word-level caption highlighting and `anchor_word` 3D bursts.
  - **Editor & Export Tabs:** Edit narration, `visual_metaphor`, `visual_cue`, `anchor_word`, `sfx_events`, `sources[]`, save directly to `episodes/<id>/episode.json`, audition Gemini TTS (`Charon`, `Fenrir`, etc.), or export `episode.json` / `youtube_meta.txt`.
- **Resilient Cloud MP4 Render Farm (GitHub Actions):**
  - Renders every scene in parallel with **Playwright + Three.js**, generates continuous `-14 LUFS` **Gemini TTS + 5-tier fallback** audio + procedural foley/BGM, verifies A/V sync (`06_qa_gate.mjs`), and publishes downloadable MP4s to **GitHub Releases**.

---

## Quick Start: Testing With Another AI (ChatGPT, Claude, Gemini, etc.)

You can use **any external AI** to write new animated explainer episodes and drop them straight into this studio.

### Step 1: Give the AI the prompt & contract
Copy and paste the prompt below into your AI chat (along with your topic notes or source links), or upload/attach these 3 files from this repo:
1. [`prompts/SCRIPT_TO_JSON.md`](prompts/SCRIPT_TO_JSON.md) *(the rules + 24 3D metaphors guide)*
2. [`schemas/episode.schema.json`](schemas/episode.schema.json) *(strict JSON schema)*
3. [`episodes/open-source-ai-40s/episode.json`](episodes/open-source-ai-40s/episode.json) *(40s tech explainer)*, [`episodes/how-aeroplanes-fly-40s/episode.json`](episodes/how-aeroplanes-fly-40s/episode.json) *(40s physics)*, or [`episodes/grok5-vs-claude-150s/episode.json`](episodes/grok5-vs-claude-150s/episode.json) *(2m30s deep story)*

**Copy-paste prompt for another AI:**
> Create a validated TechPulse Studio `episode.json` following `prompts/SCRIPT_TO_JSON.md` and `schemas/episode.schema.json`.
> - Output ONLY valid JSON (no markdown commentary).
> - Pace tightly at `5.0–7.5s` per scene (`6–7` scenes for 40s, or `20–24` scenes for a 2m30s story).
> - Root settings: `"accent": "amber"`, `"render_engine": "explainer_stage"`, `"bgm_style": "editorial_pulse"`.
> - Every scene must use `"engine": "explainer_stage"`, `"style_id": "cinematic-explainer-film"`, a topic-matched `"visual_metaphor"` (Debates/Charts/Timelines: `vs_showdown | benchmark_bars | timeline_track | looped_neural | distillation_flow | money_web | evidence_split`; Aviation: `aircraft_hover | four_forces | jet_thrust | airfoil_lift | stall_vortex | cruise_balance | flight_climb`; Physics/Space: `rocket_launch | balance_scale | wave_field`; AI/Markets: `neural_cube | domino_crash | vault_vs_file | gap_collapse | exploded_layers | infra_network | orbital_ecosystem`), a 1–3 word `"visual_cue"`, and an `"anchor_word"` that appears verbatim inside that scene's `"narration"`.
> - Never repeat the same scene `"type"` or `"visual_metaphor"` twice in a row, include at least one `"data.caveat"`, and cite real `"sources[]"` IDs in every non-bumper scene's `"source_ids"`.
> - Topic & verified notes: `[PASTE YOUR TOPIC / FACTS / LINKS HERE]`

### Step 2: Validate the AI's JSON
Save the generated JSON to `episodes/<your-episode-id>/episode.json`, then run:

```bash
node pipeline/01_validate.mjs episodes/<your-episode-id>/episode.json
```

If it prints `PASSED (0 error(s))`, you're ready to preview and render!

### Step 3: Preview Locally in the Studio App
```bash
npm install
npm run dev
```
Open `http://localhost:3000`, switch to the **Export** / **Editor** or **Preview** tab (or paste/load your JSON in `episodes/<your-episode-id>/episode.json`), and scrub through all scenes in `16:9` and `9:16`.

*(You can also run a quick headless scene QA check or local audio smoke test before pushing:)*
```bash
# Check scene payloads & static layout rules
node pipeline/08_readcheck.mjs episodes/<your-episode-id>/episode.json --aspect both --out out/qa_readcheck.json

# Run unit tests (covers TTS cascades, hang guards, and footage slicing)
python3 -m unittest -v tests/test_pipeline_manual.py
```

---

## Rendering MP4s on GitHub Actions (Recommended)

### One-Time Repository Setup
1. Push this repo to GitHub.
2. Open **Settings → Secrets and variables → Actions** and add:
   - **`GEMINI_API_KEY`** *(Required for Gemini TTS narration & script generation; if omitted or out of quota, `02_audio.py` falls back cleanly through `edge-tts` → `gTTS` → `Kokoro` → `espeak-ng` → silence).*
   - Optional secrets: `PIXABAY_API_KEY`, `PEXELS_API_KEY`, `YT_COOKIES`.
   - Optional variables: `GEMINI_TTS_MODEL` (default `gemini-3.8-flash-tts`), `GEMINI_TTS_VOICE` (default `Charon`).

### Option A: Run from the GitHub Website
1. Open the **Actions** tab → **Render TechPulse Episode** → **Run workflow**.
2. Pick your options:
   - **`episode_id`**: e.g. `open-source-ai-40s` (or your new `episodes/<id>` folder name)
   - **`mode`**: `render` (30fps full 1080p) or `preview` (24fps fast draft)
   - **`aspect`**: `both` (exports `16:9` + `9:16`), `16:9`, or `9:16`
   - **`enable_whisper`**: `false` (default fast weighted/edge timing) or `true` (CPU `faster-whisper` exact Gemini word alignment)
   - **`footage_mode`**: `off` (pure 3D animated explainer like `open-source-ai-40s`), `auto`, or `manual_only`
   - **`transition_mode`**: `hard` (fastest lossless concat) or `xfade` (smooth 0.22s dissolves)
3. When finished, open **Releases** in your GitHub repo (`ep-<episode_id>-<run_number>`) to download your final `.mp4` files and `youtube_meta.txt`.

> **Checking Audio Logs:** After audio synthesis finishes, the `prepare` job prints `[audio-summary] {'duration': ..., 'providers': [...], 'fallback_reason': ...}` so you can immediately see which Gemini TTS model or fallback engine voiced the episode.

### Option B: Run from Terminal / Android Termux (`bin/studio`)
```bash
./bin/studio list
./bin/studio preview open-source-ai-40s both
./bin/studio render open-source-ai-40s both
./bin/studio status
./bin/studio pull open-source-ai-40s
```

### Option C: Generate an Episode Directly on GitHub (No Local Tools)
Open **Actions → Create New Episode (No AI Studio Needed)**, enter an `episode_id`, `topic`, `source_urls`, and `notes`. It runs `pipeline/00_create_episode.py`, validates with `01_validate.mjs`, and commits `episodes/<id>/episode.json` straight to `main`.

---

## Pipeline Reference

| File | Purpose |
| --- | --- |
| `schemas/episode.schema.json` | Canonical Episode JSON schema (scenes, sources, 3D visual metaphors, anchor sync, packaging) |
| `prompts/SCRIPT_TO_JSON.md` | Prompt & field contract for generating compatible episodes with Gemini or any external AI |
| `pipeline/00_create_episode.py` | Standalone Gemini episode generator used by `new-episode.yml` |
| `pipeline/01_validate.mjs` | Enforces schema, source citations, layout variety, caveat rule, and 100-point originality score |
| `pipeline/02_audio.py` | Resilient `v6-nohang-tts` engine: Gemini TTS cascade (`3.8-flash` → `3.8-flash-lite` → `2.5-flash` → `2.5-pro`) with hard timeouts + 5-tier uniform fallback (`edge-tts>=7.4.3` → `gTTS` → `Kokoro` → `espeak-ng` → silence) |
| `pipeline/02b_ingest_broll.py` | Slices local or fetched real-footage clips (`auto` / `manual_only` / `off`) |
| `pipeline/02c_fetch_urls.py` | Downloads optional external clip URLs into `assets/sources/` |
| `pipeline/02d_mix_foley_bgm.py` | Mixes procedural foley SFX cues and sidechain-ducked BGM at `-14 LUFS` without clipping voice duration |
| `pipeline/03_assets.mjs` | Fetches public-domain/CC visual B-roll (NASA, Wikimedia, Openverse, optional Pixabay/Pexels) |
| `pipeline/04_explainer_scene.mjs` | Builds per-scene payloads for `cinematic-explainer-film` with normalized scene-local `words[]` sync |
| `pipeline/05_stitch_mix.mjs` | Stitches rendered chunks, muxes audio master, extracts tagged `9:16` Shorts, writes `youtube_meta.txt` |
| `pipeline/06_qa_gate.mjs` | Verifies final MP4 resolution, A/V sync drift, black frames, and audio integrity |
| `pipeline/07_repo_to_episode.mjs` | Converts any GitHub `owner/repo` into an animated ExplainerStage launch episode |
| `pipeline/08_readcheck.mjs` | Pre-flight schema/layout check across all scenes before launching parallel Playwright renders |
