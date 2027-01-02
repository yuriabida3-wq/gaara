#!/usr/bin/env python3
"""
TechPulse Studio — Pipeline 02d: Procedural Foley SFX + 6 BGM Beds Master Mixer
- Uses vendored doorlessai/explainer-video NumPy/SciPy DSP engine when available
  (full studio quality on GitHub Actions runners).
- Falls back cleanly to pure-stdlib Python stereo synthesis + FFmpeg sidechain
  ducking (-9 dB) & EBU R128 loudness normalization (-14 LUFS, -1.5 dBTP)
  when NumPy/SciPy are absent locally.

Usage:
  python3 pipeline/02d_mix_foley_bgm.py <episode.json> --out <master.wav> [--voice <voice.wav>] [--bgm <style>] [--report <report.json>]
"""
import argparse
import array
import json
import math
import os
import random
import re
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

SR = 48000
ROOT_DIR = Path(__file__).resolve().parent.parent
VENDOR_AUDIO_DIR = ROOT_DIR / "vendor" / "explainer-video" / "core" / "audio"

CHORD_PROGRESSIONS = {
    "editorial_pulse": [[220.0, 261.63, 329.63, 392.0], [174.61, 220.0, 261.63, 349.23], [196.0, 246.94, 293.66, 392.0], [164.81, 196.0, 246.94, 329.63]],
    "minimal_pad": [[196.0, 246.94, 293.66, 369.99], [164.81, 196.0, 246.94, 329.63], [130.81, 164.81, 196.0, 246.94], [146.83, 185.0, 220.0, 293.66]],
    "cyber_grid": [[110.0, 164.81, 220.0, 261.63], [87.31, 130.81, 174.61, 220.0], [98.0, 146.83, 196.0, 246.94], [82.41, 123.47, 164.81, 196.0]],
    "docu_drone": [[73.42, 110.0, 146.83, 174.61], [65.41, 98.0, 130.81, 164.81], [61.74, 92.5, 123.47, 146.83], [55.0, 82.41, 110.0, 130.81]],
    "bento_warm": [[261.63, 329.63, 392.0, 493.88], [220.0, 261.63, 329.63, 392.0], [174.61, 220.0, 261.63, 329.63], [196.0, 246.94, 293.66, 392.0]],
    "finance_drive": [[146.83, 220.0, 261.63, 329.63], [130.81, 196.0, 246.94, 293.66], [116.54, 174.61, 220.0, 261.63], [130.81, 196.0, 246.94, 329.63]],
    "techpulse_bed": [[110.0, 164.81, 220.0, 329.63], [98.0, 146.83, 196.0, 293.66], [87.31, 130.81, 174.61, 261.63], [82.41, 123.47, 164.81, 246.94]],
}

SFX_ALIAS = {
    "impact": "stamp",
    "ping": "radar_ping",
}


def collect_events(episode: dict) -> tuple[float, list[dict]]:
    cursor = 0.0
    events: list[dict] = []
    for scene in episode.get("scenes", []):
        dur = float(scene.get("duration_sec", 5.0))
        if isinstance(scene.get("sfx_events"), list) and len(scene["sfx_events"]) > 0:
            for ev in scene["sfx_events"]:
                cue = str(ev.get("sfx", "")).strip()
                if not cue or cue == "none":
                    continue
                t = max(0.0, cursor + float(ev.get("t", 0.0)))
                events.append({
                    "t": round(t, 3),
                    "sfx": SFX_ALIAS.get(cue, cue),
                    "gain": float(ev.get("gain", 0.85)),
                    "pan": float(ev.get("pan", 0.0)),
                })
        else:
            legacy = str(scene.get("sfx", "none")).strip()
            if legacy and legacy != "none":
                events.append({
                    "t": round(cursor + 0.08, 3),
                    "sfx": SFX_ALIAS.get(legacy, legacy),
                    "gain": 0.72,
                    "pan": 0.0,
                })
        cursor += dur
    return max(1.0, cursor), events


def try_vendor_dsp(duration: float, out_wav: Path, bgm_style: str, events: list[dict], voice_path: str | None) -> bool:
    try:
        import numpy  # noqa: F401
        import scipy  # noqa: F401
    except ImportError:
        return False
    if not VENDOR_AUDIO_DIR.exists():
        return False
    sys.path.insert(0, str(VENDOR_AUDIO_DIR))
    try:
        from mix_master import build_master_mix  # type: ignore
        mapped_bgm = "cyber_grid" if bgm_style == "techpulse_bed" else bgm_style
        build_master_mix(
            duration=duration,
            out_wav=str(out_wav),
            bgm_style=mapped_bgm,
            bgm_gain=0.24,
            events=events,
            voice_path=voice_path,
            voice_offset=0.15,
        )
        return True
    except Exception as exc:
        print(f"[warn] Vendor NumPy/SciPy mixer fallback triggered: {exc}", file=sys.stderr)
        return False


def clamp(v: float) -> float:
    return -1.0 if v < -1.0 else (1.0 if v > 1.0 else v)


def synth_sfx_stdlib(kind: str, pan: float = 0.0, seed: int = 11) -> list[tuple[float, float]]:
    rng = random.Random(seed)
    gl = math.cos((pan + 1.0) * math.pi / 4.0)
    gr = math.sin((pan + 1.0) * math.pi / 4.0)
    out: list[tuple[float, float]] = []

    if kind == "whoosh":
        n = int(0.32 * SR)
        prev = 0.0
        for i in range(n):
            t = i / n
            env = math.sin(math.pi * t) ** 1.4
            noise = rng.uniform(-1.0, 1.0)
            prev = prev * 0.72 + noise * 0.28
            s = prev * env * 0.42
            out.append((s * gl, s * gr))
    elif kind == "pop":
        n = int(0.11 * SR)
        phase = 0.0
        for i in range(n):
            t = i / SR
            f = 480.0 * math.exp(-t * 22.0) + 120.0
            phase += 2.0 * math.pi * f / SR
            s = math.sin(phase) * math.exp(-t * 28.0) * 0.45
            out.append((s * gl, s * gr))
    elif kind == "riser":
        n = int(0.65 * SR)
        phase = 0.0
        for i in range(n):
            t = i / n
            f = 160.0 + 740.0 * (t ** 2)
            phase += 2.0 * math.pi * f / SR
            env = (t ** 1.6) * (1.0 - max(0.0, (t - 0.92) / 0.08))
            s = math.sin(phase) * env * 0.28
            out.append((s * gl, s * gr))
    elif kind in ("chime", "radar_ping"):
        n = int(0.48 * SR)
        f0 = 880.0 if kind == "chime" else 1480.0
        for i in range(n):
            t = i / SR
            env = math.exp(-t * (6.0 if kind == "chime" else 7.8))
            s = (math.sin(2 * math.pi * f0 * t) * 0.65 + math.sin(2 * math.pi * f0 * 1.5 * t) * 0.35) * env * 0.30
            out.append((s * gl, s * gr))
    elif kind in ("paper_flip", "shutter"):
        n = int(0.15 * SR)
        for i in range(n):
            t = i / SR
            env = math.exp(-t * 42.0)
            s = rng.uniform(-1.0, 1.0) * env * 0.24
            out.append((s * gl, s * gr))
    elif kind == "data_tick":
        n = int(0.04 * SR)
        for i in range(n):
            t = i / SR
            s = math.sin(2 * math.pi * 2450.0 * t) * math.exp(-t * 170.0) * 0.24
            out.append((s * gl, s * gr))
    elif kind == "glitch":
        n = int(0.14 * SR)
        for i in range(n):
            t = i / SR
            freq = 320.0 + 900.0 * ((t * 37.0) % 1.0)
            sq = 1.0 if math.sin(2 * math.pi * freq * t) >= 0 else -1.0
            s = sq * math.exp(-t * 18.0) * 0.20
            out.append((s * gl, s * gr))
    else:  # stamp / impact
        n = int(0.28 * SR)
        phase = 0.0
        for i in range(n):
            t = i / SR
            f = 62.0 + 175.0 * math.exp(-t * 34.0)
            phase += 2.0 * math.pi * f / SR
            thud = math.sin(phase) * math.exp(-t * 14.0)
            snap = rng.uniform(-1.0, 1.0) * math.exp(-t * 90.0) * 0.35
            s = math.tanh((thud + snap) * 1.4) * 0.44
            out.append((s * gl, s * gr))
    return out


def render_stdlib_wavs(duration: float, bgm_style: str, events: list[dict], bgm_path: Path, sfx_path: Path) -> None:
    total_n = max(1, int(duration * SR))

    # 1. Procedural ambient BGM stem
    chords = CHORD_PROGRESSIONS.get(bgm_style, CHORD_PROGRESSIONS["editorial_pulse"])
    bar_sec = 4.0
    if bgm_style == "none":
        with wave.open(str(bgm_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(bytes(total_n * 4))
    else:
        buf = array.array("h", [0] * (total_n * 2))
        tempo_hz = 2.0 if bgm_style in ("cyber_grid", "finance_drive", "techpulse_bed") else 1.0
        for i in range(total_n):
            t = i / SR
            chord = chords[int(t / bar_sec) % len(chords)]
            local = (t % bar_sec) / bar_sec
            swell = 0.72 + 0.28 * math.sin(math.pi * local)
            pulse = 0.85 + 0.15 * math.sin(2.0 * math.pi * tempo_hz * t)
            left = 0.0
            right = 0.0
            for idx, f in enumerate(chord):
                det = 1.0 + (0.0025 if idx % 2 == 0 else -0.0025)
                amp = 0.06 if idx == 0 else 0.036
                left += math.sin(2.0 * math.pi * f * t) * amp
                right += math.sin(2.0 * math.pi * f * det * t + 0.25 * idx) * amp
            # Subtle bass heartbeat
            sub = math.sin(2.0 * math.pi * (chord[0] * 0.5) * t) * (0.055 if bgm_style != "minimal_pad" else 0.025)
            l_val = clamp((left + sub) * swell * pulse)
            r_val = clamp((right + sub) * swell * pulse)
            buf[i * 2] = int(l_val * 32767)
            buf[i * 2 + 1] = int(r_val * 32767)
        with wave.open(str(bgm_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(buf.tobytes())

    # 2. Frame-accurate Foley SFX stem
    sfx_l = array.array("f", [0.0] * total_n)
    sfx_r = array.array("f", [0.0] * total_n)
    for idx, ev in enumerate(events):
        start_i = int(float(ev["t"]) * SR)
        if start_i >= total_n:
            continue
        samples = synth_sfx_stdlib(str(ev["sfx"]), float(ev.get("pan", 0.0)), seed=100 + idx)
        gain = float(ev.get("gain", 0.85))
        for j, (sl, sr) in enumerate(samples):
            pos = start_i + j
            if pos >= total_n:
                break
            sfx_l[pos] += sl * gain
            sfx_r[pos] += sr * gain

    sfx_buf = array.array("h", [0] * (total_n * 2))
    for i in range(total_n):
        sfx_buf[i * 2] = int(clamp(sfx_l[i]) * 32767)
        sfx_buf[i * 2 + 1] = int(clamp(sfx_r[i]) * 32767)
    with wave.open(str(sfx_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(sfx_buf.tobytes())


def measure_loudness(wav_path: Path) -> dict:
    proc = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-i", str(wav_path),
            "-af", "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
            "-f", "null", "-",
        ],
        capture_output=True,
        text=True,
    )
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", proc.stderr, re.S)
    if m:
        try:
            data = json.loads(m.group(0))
            return {
                "integrated_lufs": float(data.get("input_i", 0.0)),
                "true_peak_dbtp": float(data.get("input_tp", 0.0)),
                "loudness_range_lu": float(data.get("input_lra", 0.0)),
            }
        except Exception:
            pass
    return {"integrated_lufs": None, "true_peak_dbtp": None, "loudness_range_lu": None}


def mix_with_ffmpeg(bgm_path: Path, sfx_path: Path, voice_path: str | None, out_wav: Path, duration: float) -> None:
    if voice_path and os.path.exists(voice_path):
        fc = (
            "[0:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=0.38[bgm];"
            "[2:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=1.0,asplit=2[v_sc][v_mix];"
            "[bgm][v_sc]sidechaincompress=threshold=0.02:ratio=6:attack=40:release=320:level_sc=1[bgm_duck];"
            "[1:a]aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,volume=0.85[sfx];"
            "[bgm_duck][sfx][v_mix]amix=inputs=3:duration=longest:normalize=0,"
            f"atrim=0:{duration:.3f},loudnorm=I=-14:TP=-1.5:LRA=11[out]"
        )
        cmd = [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(bgm_path), "-i", str(sfx_path), "-i", voice_path,
            "-filter_complex", fc, "-map", "[out]",
            "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
        ]
    else:
        fc = (
            "[0:a]volume=0.75[bgm];"
            "[1:a]volume=0.95[sfx];"
            "[bgm][sfx]amix=inputs=2:duration=longest:normalize=0,"
            f"atrim=0:{duration:.3f},loudnorm=I=-14:TP=-1.5:LRA=11[out]"
        )
        cmd = [
            "ffmpeg", "-nostdin", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(bgm_path), "-i", str(sfx_path),
            "-filter_complex", fc, "-map", "[out]",
            "-ar", str(SR), "-ac", "2", "-c:a", "pcm_s16le", str(out_wav),
        ]
    if "-nostdin" not in cmd:
        cmd = [cmd[0], "-nostdin", *cmd[1:]]
    subprocess.run(cmd, check=True, stdin=subprocess.DEVNULL, timeout=180.0)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("episode_json")
    ap.add_argument("--out", required=True)
    ap.add_argument("--voice", default=None)
    ap.add_argument("--bgm", default=None)
    ap.add_argument("--report", default=None)
    args = ap.parse_args()

    episode = json.loads(Path(args.episode_json).read_text(encoding="utf-8"))
    duration, events = collect_events(episode)
    if args.voice and os.path.exists(args.voice):
        try:
            vdur = float(
                subprocess.check_output(
                    [
                        "ffprobe", "-v", "error",
                        "-show_entries", "format=duration",
                        "-of", "default=noprint_wrappers=1:nokey=1",
                        args.voice,
                    ],
                    text=True,
                    stdin=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=15.0,
                ).strip()
            )
            if vdur > duration:
                duration = vdur
        except Exception:
            pass
    bgm_style = args.bgm or episode.get("bgm_style") or "editorial_pulse"
    out_wav = Path(args.out)
    out_wav.parent.mkdir(parents=True, exist_ok=True)

    engine_used = "vendor_numpy_scipy"
    if not try_vendor_dsp(duration, out_wav, bgm_style, events, args.voice):
        engine_used = "stdlib_python_ffmpeg"
        with tempfile.TemporaryDirectory(prefix="tp-foley-") as td:
            bgm_wav = Path(td) / "bgm.wav"
            sfx_wav = Path(td) / "sfx.wav"
            render_stdlib_wavs(duration, bgm_style, events, bgm_wav, sfx_wav)
            mix_with_ffmpeg(bgm_wav, sfx_wav, args.voice, out_wav, duration)

    metrics = measure_loudness(out_wav)
    report = {
        "episode_id": episode.get("id"),
        "engine": engine_used,
        "bgm_style": bgm_style,
        "duration_sec": round(duration, 2),
        "event_count": len(events),
        "events": events[:40],
        "loudness": metrics,
        "out_wav": str(out_wav),
    }
    if args.report:
        Path(args.report).parent.mkdir(parents=True, exist_ok=True)
        Path(args.report).write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
