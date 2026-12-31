#!/usr/bin/env python3
"""
TechPulse Studio — Pipeline 02: Continuous Audio Master + Procedural SFX
Primary TTS:  Gemini TTS (Fenrir voice) via google-genai, SHA-256 cached, exponential backoff.
              Model configurable via GEMINI_TTS_MODEL (default: gemini-2.5-flash-preview-tts;
              also supports gemini-3.8-flash-lite-tts / gemini-3.8-flash-tts).
Fallback 1:   edge-tts >= 7.4.3 (CRITICAL: <=7.2.8 fails with HTTP 403 Sec-MS-GEC v2!)
              Includes strict 0-byte / tiny MP3 guard.
Fallback 2:   Optional local Kokoro-82M (kokoro-onnx) if KOKORO_MODEL_PATH + KOKORO_VOICES_PATH exist.
Fallback 3:   Deterministic silence track (so CI smoke tests never crash if no TTS keys are set).

Outputs in <out_dir>:
  - voice_master.wav (48kHz stereo, loudnorm -14 LUFS)
  - sfx/{impact,whoosh,riser,ping}.wav (procedural FFmpeg studio micro-SFX)
  - timings.json (exact per-scene start/duration + proportional word timings)
"""
import argparse
import base64
import hashlib
import json
import os
import subprocess
import sys
import time
import wave
from pathlib import Path


def run(cmd):
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def ffprobe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def generate_sfx(sfx_dir: Path):
    sfx_dir.mkdir(parents=True, exist_ok=True)
    specs = {
        "impact": [
            "ffmpeg", "-y", "-f", "lavfi",
            "-i", "sine=frequency=52:duration=0.45",
            "-f", "lavfi", "-i", "anoisesrc=color=pink:duration=0.22:amplitude=0.4",
            "-filter_complex",
            "[0:a]afade=t=in:ss=0:d=0.01,afade=t=out:st=0.08:d=0.37,volume=0.85[sub];"
            "[1:a]lowpass=f=420,afade=t=out:st=0.04:d=0.18,volume=0.45[hit];"
            "[sub][hit]amix=inputs=2:duration=longest,aformat=sample_rates=48000:channel_layouts=stereo",
            str(sfx_dir / "impact.wav"),
        ],
        "whoosh": [
            "ffmpeg", "-y", "-f", "lavfi",
            "-i", "anoisesrc=color=white:duration=0.38:amplitude=0.32",
            "-af",
            "bandpass=f=900:width_type=h:w=1100,afade=t=in:ss=0:d=0.14,afade=t=out:st=0.16:d=0.22,"
            "volume=0.6,aformat=sample_rates=48000:channel_layouts=stereo",
            str(sfx_dir / "whoosh.wav"),
        ],
        "riser": [
            "ffmpeg", "-y", "-f", "lavfi",
            "-i", "aevalsrc=0.25*sin(2*PI*(180+620*t*t)*t):s=48000:d=0.75",
            "-af",
            "afade=t=in:ss=0:d=0.55,afade=t=out:st=0.68:d=0.07,"
            "lowpass=f=2200,aformat=sample_rates=48000:channel_layouts=stereo",
            str(sfx_dir / "riser.wav"),
        ],
        "ping": [
            "ffmpeg", "-y", "-f", "lavfi",
            "-i", "sine=frequency=1320:duration=0.22",
            "-af",
            "afade=t=in:ss=0:d=0.004,afade=t=out:st=0.03:d=0.19,"
            "volume=0.35,aformat=sample_rates=48000:channel_layouts=stereo",
            str(sfx_dir / "ping.wav"),
        ],
    }
    for name, cmd in specs.items():
        target = sfx_dir / f"{name}.wav"
        custom = Path("assets/sfx") / f"{name}.wav"
        if custom.exists():
            run(["ffmpeg", "-y", "-i", str(custom), "-ar", "48000", "-ac", "2", str(target)])
        elif not target.exists():
            run(cmd)


def synth_gemini(text: str, style: str, out_wav: Path, model_name: str, voice: str) -> bool:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return False
    try:
        from google import genai
        from google.genai import types
    except ImportError:
        print("[audio] google-genai not installed, skipping Gemini TTS", file=sys.stderr)
        return False

    client = genai.Client(api_key=api_key)
    prompt = f"[Voice direction: {style}]\n{text}" if style else text

    for attempt in range(4):
        try:
            # Support modern Interactions API for gemini-3.8-* models
            if model_name.startswith("gemini-3.8-") and hasattr(client, "interactions"):
                inter = client.interactions.create(
                    model=model_name,
                    input=[
                        {
                            "type": "text",
                            "text": text,
                            "annotations": [{"type": "speech_metadata", "style": style or "Crisp documentary host"}],
                        }
                    ],
                    response_format={"type": "audio"},
                    generation_config={"speech_config": [{"language": "en-US", "voice": voice}]},
                    store=False,
                )
                audio = getattr(inter, "output_audio", None)
                if audio and getattr(audio, "data", None):
                    raw = base64.b64decode(audio.data)
                    out_wav.write_bytes(raw)
                    return out_wav.stat().st_size > 1024

            # Standard models.generate_content path for gemini-2.5-flash-preview-tts
            resp = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_modalities=["AUDIO"],
                    speech_config=types.SpeechConfig(
                        voice_config=types.VoiceConfig(
                            prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice)
                        )
                    ),
                ),
            )
            parts = resp.candidates[0].content.parts
            for p in parts:
                inline = getattr(p, "inline_data", None)
                if inline and inline.data:
                    pcm = inline.data if isinstance(inline.data, (bytes, bytearray)) else base64.b64decode(inline.data)
                    # Check if already RIFF WAV
                    if pcm[:4] == b"RIFF":
                        out_wav.write_bytes(pcm)
                    else:
                        with wave.open(str(out_wav), "wb") as wf:
                            wf.setnchannels(1)
                            wf.setsampwidth(2)
                            wf.setframerate(24000)
                            wf.writeframes(pcm)
                    return out_wav.stat().st_size > 1024
        except Exception as exc:
            err_s = str(exc)
            if "429" in err_s or "RESOURCE_EXHAUSTED" in err_s:
                wait = 2 ** (attempt + 1)
                print(f"[audio] Gemini 429 rate limit, retrying in {wait}s...", file=sys.stderr)
                time.sleep(wait)
                continue
            print(f"[audio] Gemini TTS error ({model_name}): {exc}", file=sys.stderr)
            break
    return False


def synth_edge_tts(text: str, out_wav: Path, voice: str = "en-US-AndrewNeural") -> bool:
    tmp_mp3 = out_wav.with_suffix(".edge.mp3")
    try:
        # Enforce installed edge-tts version check (>=7.4.3)
        import importlib.metadata
        ver = importlib.metadata.version("edge-tts")
        parts = tuple(int(x) for x in ver.split(".")[:3] if x.isdigit())
        if parts < (7, 4, 3):
            print(
                f"[audio] WARNING: edge-tts {ver} < 7.4.3 (broken HTTP 403 Sec-MS-GEC v2). Upgrade!",
                file=sys.stderr,
            )
            return False
    except Exception:
        return False

    try:
        run(["edge-tts", "--voice", voice, "--text", text, "--write-media", str(tmp_mp3)])
        # CRITICAL 0-byte / tiny MP3 guard
        if not tmp_mp3.exists() or tmp_mp3.stat().st_size < 1500:
            print(f"[audio] edge-tts produced empty/tiny MP3 ({tmp_mp3.stat().st_size if tmp_mp3.exists() else 0} bytes)", file=sys.stderr)
            return False
        run(["ffmpeg", "-y", "-i", str(tmp_mp3), "-ar", "48000", "-ac", "2", str(out_wav)])
        tmp_mp3.unlink(missing_ok=True)
        return out_wav.exists() and out_wav.stat().st_size > 2048
    except Exception as exc:
        print(f"[audio] edge-tts fallback error: {exc}", file=sys.stderr)
        tmp_mp3.unlink(missing_ok=True)
        return False


def synth_kokoro(text: str, out_wav: Path) -> bool:
    model_path = os.environ.get("KOKORO_MODEL_PATH", "")
    voices_path = os.environ.get("KOKORO_VOICES_PATH", "")
    if not (model_path and voices_path and Path(model_path).exists() and Path(voices_path).exists()):
        return False
    try:
        import soundfile as sf
        from kokoro_onnx import Kokoro

        kokoro = Kokoro(model_path, voices_path)
        samples, sr = kokoro.create(text, voice="am_fenrir", speed=1.02, lang="en-us")
        sf.write(str(out_wav), samples, sr)
        return out_wav.exists() and out_wav.stat().st_size > 2048
    except Exception as exc:
        print(f"[audio] Kokoro-82M fallback error: {exc}", file=sys.stderr)
        return False


def build_word_timings(text: str, start: float, duration: float):
    words = [w for w in text.strip().split() if w]
    if not words:
        return []
    weights = [max(2, len(w) + (2 if w[-1] in ",.;:!?" else 0)) for w in words]
    total_w = sum(weights)
    cursor = start
    out = []
    for w, wt in zip(words, weights):
        wd = (wt / total_w) * duration
        out.append({"word": w, "start": round(cursor, 3), "end": round(cursor + wd, 3)})
        cursor += wd
    return out


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("episode_json")
    parser.add_argument("--out", required=True)
    parser.add_argument("--cache", default=".cache/tts")
    parser.add_argument("--voice", default=os.environ.get("GEMINI_TTS_VOICE", "Fenrir"))
    parser.add_argument("--model", default=os.environ.get("GEMINI_TTS_MODEL", "gemini-2.5-flash-preview-tts"))
    parser.add_argument("--edge-fallback", action="store_true", default=True)
    args = parser.parse_args()

    episode = json.loads(Path(args.episode_json).read_text(encoding="utf-8"))
    out_dir = Path(args.out)
    cache_dir = Path(args.cache)
    chunks_dir = out_dir / "chunks"
    sfx_dir = out_dir / "sfx"
    out_dir.mkdir(parents=True, exist_ok=True)
    cache_dir.mkdir(parents=True, exist_ok=True)
    chunks_dir.mkdir(parents=True, exist_ok=True)

    generate_sfx(sfx_dir)

    concat_list = []
    timings = []
    cursor = 0.0

    for idx, scene in enumerate(episode["scenes"]):
        sid = scene["id"]
        text = (scene.get("narration") or "").strip()
        style = (scene.get("voice_style") or "").strip()
        min_dur = float(scene.get("duration_sec") or 4.0)

        cache_key = hashlib.sha256(f"{args.model}|{args.voice}|{style}|{text}".encode("utf-8")).hexdigest()[:20]
        cached_wav = cache_dir / f"{cache_key}.wav"
        provider = "cache"

        if not cached_wav.exists() or cached_wav.stat().st_size < 2048:
            if text and synth_gemini(text, style, cached_wav, args.model, args.voice):
                provider = f"gemini:{args.model}"
            elif text and args.edge_fallback and synth_edge_tts(text, cached_wav):
                provider = "edge-tts"
            elif text and synth_kokoro(text, cached_wav):
                provider = "kokoro-82m"
            else:
                provider = "silence"
                run([
                    "ffmpeg", "-y", "-f", "lavfi",
                    "-i", f"anullsrc=r=48000:cl=stereo:d={min_dur:.3f}",
                    str(cached_wav),
                ])

        raw_dur = ffprobe_duration(cached_wav)
        final_dur = max(min_dur, raw_dur + 0.18)

        norm_wav = chunks_dir / f"{idx:03d}_{sid}.wav"
        run([
            "ffmpeg", "-y", "-i", str(cached_wav),
            "-af", f"apad=whole_dur={final_dur:.3f}",
            "-t", f"{final_dur:.3f}",
            "-ar", "48000", "-ac", "2",
            str(norm_wav),
        ])

        concat_list.append(norm_wav)
        timings.append({
            "index": idx,
            "id": sid,
            "type": scene["type"],
            "chapter": scene.get("chapter", ""),
            "sfx": scene.get("sfx", "whoosh"),
            "export_short": bool(scene.get("export_short", False)),
            "provider": provider,
            "start": round(cursor, 3),
            "duration": round(final_dur, 3),
            "speech_duration": round(min(raw_dur, final_dur), 3),
            "words": build_word_timings(text, cursor, min(raw_dur, final_dur)),
        })
        cursor += final_dur
        print(f"[audio] {idx+1:02d}/{len(episode['scenes'])} {sid}: {final_dur:.2f}s ({provider})")

    list_file = out_dir / "concat_audio.txt"
    list_file.write_text(
        "\n".join(f"file '{p.resolve()}'" for p in concat_list) + "\n",
        encoding="utf-8",
    )

    raw_master = out_dir / "voice_raw.wav"
    voice_master = out_dir / "voice_master.wav"
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(list_file), "-c", "copy", str(raw_master)])
    run([
        "ffmpeg", "-y", "-i", str(raw_master),
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
        "-ar", "48000", "-ac", "2",
        str(voice_master),
    ])
    raw_master.unlink(missing_ok=True)

    meta = {
        "episode_id": episode["id"],
        "total_duration": round(cursor, 3),
        "voice": args.voice,
        "model": args.model,
        "scenes": timings,
    }
    (out_dir / "timings.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[audio] Master complete: {voice_master} ({cursor:.2f}s total)")


if __name__ == "__main__":
    main()
