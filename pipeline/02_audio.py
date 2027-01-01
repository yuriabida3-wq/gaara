#!/usr/bin/env python3
"""
TechPulse Studio — Pipeline 02: Resilient Human-Cadence Audio Master + Procedural SFX

Primary TTS (Gemini TTS, uniform studio voice across all scenes):
  Tries candidate models in order (remembering the first working model and skipping
  permanently broken 404/403 models across scenes to stay fast):
    1. --model / GEMINI_TTS_MODEL (default: gemini-3.8-flash-tts)
    2. gemini-3.8-flash-lite-tts   (v1beta Interactions API, SDK + pure REST)
    3. gemini-2.5-flash-preview-tts (v1beta generateContent, SDK + pure REST)
    4. gemini-2.5-pro-preview-tts   (v1beta generateContent, SDK + pure REST)
  - Handles HTTP 429 / RESOURCE_EXHAUSTED with Retry-After + exponential backoff
    AND still tries remaining Gemini models (each model has its own quota bucket).
  - Strips <breath> / speech_metadata annotations automatically on HTTP 400 retry.
  - Validates every returned clip is real audio (RIFF WAV or PCM) > 1024 bytes.

Uniform Fallback Chain (never crashes CI on empty/0-byte edge-tts MP3s):
  1. edge-tts (multi-voice cascade, WordBoundary -> plain text -> CLI fallback)
  2. gTTS (Google Translate TTS over HTTPS; reliable on GitHub Actions Azure IPs)
  3. Kokoro-82M (kokoro-onnx if KOKORO_MODEL_PATH + KOKORO_VOICES_PATH exist)
  4. espeak-ng / espeak (offline Linux synth if installed)
  5. Deterministic silence track (last-resort safeguard unless --strict-tts is passed)

All cache writes are atomic (.tmp -> os.replace) and ffprobe-validated.
"""
import argparse
import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import wave
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

AUDIO_PIPELINE_REV = "v6-nohang-tts"
GEMINI_HTTP_TIMEOUT = 24
GEMINI_CALL_HARD_TIMEOUT = 32.0
EDGE_CALL_TIMEOUT_SEC = 14.0
EDGE_TOTAL_BUDGET_SEC = 28.0
GTTS_CALL_TIMEOUT_SEC = 18.0
SUBPROCESS_TIMEOUT_SEC = 45.0
GEMINI_INTER_SCENE_PAUSE_SEC = 0.75

HUMAN_BASE_STYLE = (
    "Natural human creator speaking calmly and thoughtfully close to a studio microphone — "
    "warm chest resonance, subtle conversational pauses, relaxed emphasis on key numbers, "
    "zero radio-announcer stiffness or robotic cadence"
)

EDGE_VOICES = (
    "en-US-AndrewMultilingualNeural",
    "en-US-AndrewNeural",
    "en-US-GuyNeural",
    "en-US-ChristopherNeural",
    "en-US-AriaNeural",
)


def _log(msg: str, stderr: bool = False) -> None:
    print(msg, file=sys.stderr if stderr else sys.stdout, flush=True)


def _run_with_timeout(fn, timeout_sec: float, label: str):
    """Run a blocking callable in a daemon thread so stalled sockets/SDKs can never hang CI."""
    box: dict = {"done": False, "value": None, "error": None}

    def _target():
        try:
            box["value"] = fn()
        except BaseException as exc:
            box["error"] = exc
        finally:
            box["done"] = True

    t = threading.Thread(target=_target, daemon=True)
    t.start()
    t.join(timeout=timeout_sec)
    if not box["done"]:
        raise TimeoutError(f"{label} timed out after {timeout_sec:.0f}s")
    if box["error"] is not None:
        raise box["error"]
    return box["value"]


def run(cmd, check=True, timeout: float = SUBPROCESS_TIMEOUT_SEC):
    if cmd and os.path.basename(str(cmd[0])) == "ffmpeg" and "-nostdin" not in cmd:
        cmd = [cmd[0], "-nostdin", *cmd[1:]]
    return subprocess.run(
        cmd,
        check=check,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        timeout=timeout,
    )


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
        stdin=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=15.0,
    ).strip()
    return float(out)


def is_valid_audio_file(path: Path, min_bytes: int = 1024, min_dur: float = 0.12) -> bool:
    if not path.exists():
        return False
    try:
        if path.stat().st_size < min_bytes:
            return False
        return ffprobe_duration(path) >= min_dur
    except Exception:
        return False


def write_pcm_or_wav_atomic(raw_audio: bytes, dest_wav: Path, sample_rate: int = 24000) -> bool:
    """Writes RIFF WAV or raw signed 16-bit mono PCM atomically to dest_wav."""
    if not raw_audio or len(raw_audio) < 512:
        return False
    tmp = dest_wav.with_suffix(".tmp.wav")
    try:
        if raw_audio[:4] == b"RIFF":
            tmp.write_bytes(raw_audio)
        else:
            with wave.open(str(tmp), "wb") as wf:
                wf.setnchannels(1)
                wf.setsampwidth(2)
                wf.setframerate(sample_rate)
                wf.writeframes(raw_audio)
        if not tmp.exists() or tmp.stat().st_size < 1024:
            tmp.unlink(missing_ok=True)
            return False
        os.replace(str(tmp), str(dest_wav))
        return True
    except Exception as exc:
        print(f"[audio] Failed writing WAV {dest_wav.name}: {exc}", file=sys.stderr)
        tmp.unlink(missing_ok=True)
        return False


def clean_for_spoken_words(raw: str) -> str:
    """Normalize shorthand units, ranges, and punctuation so any TTS speaks naturally."""
    t = " ".join((raw or "").split())
    if not t:
        return ""
    t = re.sub(r"(\d+)\s*-\s*DoF\b", r"\1 degree-of-freedom", t, flags=re.IGNORECASE)
    t = re.sub(r"\bDoF\b", "degrees of freedom", t)
    t = re.sub(
        r"\$(\d+(?:\.\d+)?)K\s*[–-]\s*\$?(\d+(?:\.\d+)?)K\b",
        r"\1 to \2 thousand dollars",
        t,
        flags=re.IGNORECASE,
    )
    t = re.sub(r"\$(\d+(?:\.\d+)?)K\b", r"\1 thousand dollars", t, flags=re.IGNORECASE)
    t = re.sub(r"\bkWh\b", "kilowatt-hour", t)
    t = re.sub(r"\bkW\b", "kilowatt", t)
    t = re.sub(r"\bkg\b", "kilograms", t)
    t = re.sub(r"\bcm\b", "centimeters", t)
    t = re.sub(r"\bfps\b", "frames per second", t, flags=re.IGNORECASE)
    t = re.sub(r"~(\d+)", r"roughly \1", t)
    t = re.sub(r"\s+[—–-]{1,2}\s+", "... ", t)
    return t


def inject_natural_breaths(spoken: str) -> str:
    """Insert at most 1 subtle <breath> cue on multi-sentence blocks for gemini-3.8-flash-tts."""
    words = spoken.split()
    if len(words) < 12 or "<breath>" in spoken:
        return spoken
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z])", spoken, maxsplit=2)
    if len(parts) >= 2 and len(parts[0].split()) >= 4:
        return f"{parts[0]} <breath> {' '.join(parts[1:])}"
    return spoken


def build_voice_style(scene_style: str) -> str:
    extra = (scene_style or "").strip()
    if not extra:
        return HUMAN_BASE_STYLE
    return f"{HUMAN_BASE_STYLE}. Beat direction: {extra}"


def _redact_gemini_key(value: str) -> str:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    return value.replace(api_key, "[redacted]") if api_key else value


def _extract_audio_bytes_from_body(body: dict) -> bytes | None:
    b64 = (body.get("output_audio") or {}).get("data")
    if not b64:
        for step in body.get("steps") or []:
            if step.get("type") == "model_output":
                for item in step.get("content") or []:
                    if item.get("type") == "audio" and item.get("data"):
                        b64 = item["data"]
                        break
    if not b64:
        for cand in body.get("candidates") or []:
            for part in (cand.get("content") or {}).get("parts") or []:
                inline = part.get("inlineData") or part.get("inline_data") or {}
                if inline.get("data"):
                    b64 = inline["data"]
                    break
    if not b64:
        return None
    if isinstance(b64, (bytes, bytearray)):
        return bytes(b64)
    return base64.b64decode(b64)


def _post_v1beta_interaction(api_key: str, payload: dict) -> bytes | None:
    req = Request(
        "https://generativelanguage.googleapis.com/v1beta/interactions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
            "User-Agent": "aistudio-build",
        },
        method="POST",
    )
    with urlopen(req, timeout=GEMINI_HTTP_TIMEOUT) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    return _extract_audio_bytes_from_body(body)


def _post_v1beta_generate_content(api_key: str, model_name: str, prompt: str, voice: str) -> bytes | None:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {
                "voiceConfig": {
                    "prebuiltVoiceConfig": {"voiceName": voice}
                }
            },
        },
    }
    req = Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
            "User-Agent": "aistudio-build",
        },
        method="POST",
    )
    with urlopen(req, timeout=GEMINI_HTTP_TIMEOUT) as resp:
        body = json.loads(resp.read().decode("utf-8"))
    return _extract_audio_bytes_from_body(body)


def _parse_retry_after(err: Exception, default_sec: float) -> float:
    if isinstance(err, HTTPError) and err.headers:
        ra = err.headers.get("Retry-After")
        if ra:
            try:
                return max(1.0, min(20.0, float(ra)))
            except ValueError:
                pass
    m = re.search(r"retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*s", str(err), re.IGNORECASE)
    if m:
        return max(1.0, min(20.0, float(m.group(1))))
    return default_sec


def _is_permanent_model_error(code: int | None, err_text: str) -> bool:
    low = err_text.lower()
    if code in (403, 404):
        return True
    return any(tok in low for tok in ("not_found", "not found", "api_key_invalid", "permission_denied", "is not supported"))


def _is_rate_limit(code: int | None, err_text: str) -> bool:
    if code in (429, 503):
        return True
    return any(tok in err_text for tok in ("429", "RESOURCE_EXHAUSTED", "quota", "UNAVAILABLE", "503"))


def _is_daily_quota_exhausted(err_text: str) -> bool:
    low = err_text.lower()
    if any(tok in low for tok in ("per day", "per-day", "daily", "rpd", "requests_per_day")):
        return True
    # Match "retry in 12h..." or "retry in 45m..." where waiting in CI is futile
    if re.search(r"retry\s+(?:in|after)\s+\d+\s*[hm]", low):
        return True
    return False


def _synth_gemini_attempts(
    text: str,
    style: str,
    out_wav: Path,
    model_name: str,
    voice: str,
    *,
    preferred_model: str | None = None,
    dead_models: set[str] | None = None,
    max_retries_per_model: int = 2,
) -> tuple[str | None, str | None]:
    """
    Synthesizes speech via Gemini TTS across candidate models.
    Returns (model_used, None) on success or (None, last_error) on failure.
    Preserves exact backward-compatible signature for unit tests.
    """
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None, "GEMINI_API_KEY is not set"

    spoken = clean_for_spoken_words(text)
    if not spoken:
        return None, "scene has no spoken text"

    try:
        from google import genai
        from google.genai import types
    except ImportError:
        genai = None
        types = None

    voice_style = build_voice_style(style)
    raw_order = (
        preferred_model,
        model_name,
        "gemini-3.8-flash-tts",
        "gemini-3.8-flash-lite-tts",
        "gemini-2.5-flash-preview-tts",
        "gemini-2.5-pro-preview-tts",
    )
    candidates = []
    for m in raw_order:
        if m and m not in candidates and (dead_models is None or m not in dead_models):
            candidates.append(m)

    if not candidates:
        return None, "all Gemini TTS models were marked unavailable on earlier scenes"

    v1beta_client = None
    default_client = None
    if genai is not None and types is not None:
        http_retry_cls = getattr(types, "HttpRetryOptions", None)
        retry_opts = http_retry_cls(attempts=1) if http_retry_cls is not None else None
        http_opts_cls = getattr(types, "HttpOptions", None)
        if http_opts_cls is not None:
            try:
                v1beta_kwargs = {
                    "api_version": "v1beta",
                    "headers": {"User-Agent": "aistudio-build"},
                    "timeout": int(GEMINI_HTTP_TIMEOUT * 1000),
                }
                if retry_opts is not None:
                    v1beta_kwargs["retry_options"] = retry_opts
                v1beta_client = genai.Client(
                    api_key=api_key,
                    http_options=http_opts_cls(**v1beta_kwargs),
                )
            except Exception:
                v1beta_client = None
            try:
                def_kwargs = {"timeout": int(GEMINI_HTTP_TIMEOUT * 1000)}
                if retry_opts is not None:
                    def_kwargs["retry_options"] = retry_opts
                default_client = genai.Client(
                    api_key=api_key,
                    http_options=http_opts_cls(**def_kwargs),
                )
            except Exception:
                default_client = None
        if default_client is None:
            try:
                default_client = genai.Client(api_key=api_key)
            except Exception:
                default_client = None

    last_error = "all Gemini models failed"

    for cand_model in candidates:
        is_38 = cand_model.startswith("gemini-3.8-")
        # Build text/payload variants: rich (<breath> + speech_metadata) then clean plain text if HTTP 400
        variants = []
        if is_38:
            rich_text = inject_natural_breaths(spoken) if cand_model == "gemini-3.8-flash-tts" else spoken
            variants.append((rich_text, True))
            if rich_text != spoken:
                variants.append((spoken, True))
            variants.append((spoken, False))
        else:
            variants.append((spoken, True))

        variant_idx = 0
        rate_retries = 0
        while variant_idx < len(variants):
            cand_text, use_style_meta = variants[variant_idx]
            try:
                raw_audio: bytes | None = None
                if is_38:
                    block = {"type": "text", "text": cand_text}
                    if use_style_meta:
                        block["annotations"] = [{"type": "speech_metadata", "style": voice_style}]
                    payload = {
                        "model": cand_model,
                        "input": [block],
                        "response_format": {"type": "audio"},
                        "generation_config": {"speech_config": [{"language": "en-US", "voice": voice}]},
                        "store": False,
                    }
                    # Call v1beta REST directly for gemini-3.8-* TTS (zero SDK retry/hang risk, strict socket timeout)
                    raw_audio = _run_with_timeout(
                        lambda: _post_v1beta_interaction(api_key, payload),
                        GEMINI_CALL_HARD_TIMEOUT,
                        f"REST interactions ({cand_model})",
                    )
                else:
                    prompt = (
                        f"Read aloud naturally in this voice — {voice_style}:\n\n{cand_text}"
                        if use_style_meta
                        else cand_text
                    )
                    if default_client is not None and types is not None:
                        try:
                            resp = _run_with_timeout(
                                lambda: default_client.models.generate_content(
                                    model=cand_model,
                                    contents=prompt,
                                    config=types.GenerateContentConfig(
                                        response_modalities=["AUDIO"],
                                        speech_config=types.SpeechConfig(
                                            voice_config=types.VoiceConfig(
                                                prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice)
                                            )
                                        ),
                                    ),
                                ),
                                GEMINI_CALL_HARD_TIMEOUT,
                                f"SDK generate_content ({cand_model})",
                            )
                            parts = resp.candidates[0].content.parts
                            for p in parts:
                                inline = getattr(p, "inline_data", None)
                                if inline and inline.data:
                                    raw_audio = (
                                        bytes(inline.data)
                                        if isinstance(inline.data, (bytes, bytearray))
                                        else base64.b64decode(inline.data)
                                    )
                                    break
                        except Exception as sdk_exc:
                            if isinstance(sdk_exc, TimeoutError) or _is_rate_limit(None, str(sdk_exc)) or _is_permanent_model_error(None, str(sdk_exc)):
                                raise
                            _log(f"[audio] SDK generate_content fallback to REST ({cand_model}): {_redact_gemini_key(str(sdk_exc))[:160]}", stderr=True)
                            raw_audio = _run_with_timeout(
                                lambda: _post_v1beta_generate_content(api_key, cand_model, prompt, voice),
                                GEMINI_CALL_HARD_TIMEOUT,
                                f"REST generateContent ({cand_model})",
                            )
                    else:
                        raw_audio = _run_with_timeout(
                            lambda: _post_v1beta_generate_content(api_key, cand_model, prompt, voice),
                            GEMINI_CALL_HARD_TIMEOUT,
                            f"REST generateContent ({cand_model})",
                        )

                if raw_audio and write_pcm_or_wav_atomic(raw_audio, out_wav, sample_rate=24000):
                    return cand_model, None

                last_error = f"Gemini {cand_model} returned empty/short audio"
                _log(f"[audio] {last_error} (variant {variant_idx + 1})", stderr=True)
                variant_idx += 1

            except HTTPError as http_err:
                body = ""
                try:
                    body = http_err.read().decode("utf-8", errors="ignore")
                except Exception:
                    pass
                safe_body = _redact_gemini_key(body[:220]).replace("\n", " ")
                print(f"[audio] Gemini HTTP {http_err.code} ({cand_model}): {safe_body}", file=sys.stderr)
                last_error = f"Gemini {cand_model} returned HTTP {http_err.code}"
                if http_err.code == 400 and variant_idx + 1 < len(variants):
                    variant_idx += 1
                    continue
                if _is_permanent_model_error(http_err.code, safe_body):
                    if dead_models is not None:
                        dead_models.add(cand_model)
                    if "API_KEY_INVALID" in safe_body or http_err.code == 403:
                        # Invalid API key won't succeed on any other model either
                        if dead_models is not None:
                            dead_models.update(candidates)
                        return None, f"{last_error}: check GEMINI_API_KEY secret"
                    break
                if _is_rate_limit(http_err.code, safe_body):
                    if _is_daily_quota_exhausted(safe_body):
                        print(f"[audio] Daily quota exhausted on {cand_model}; skipping it for remaining scenes.", file=sys.stderr)
                        if dead_models is not None:
                            dead_models.add(cand_model)
                        break
                    if rate_retries < max_retries_per_model:
                        delay = _parse_retry_after(http_err, 2.5 * (rate_retries + 1))
                        rate_retries += 1
                        print(f"[audio] Rate limit on {cand_model}, retrying in {delay:.1f}s ({rate_retries}/{max_retries_per_model})", file=sys.stderr)
                        time.sleep(delay)
                        continue
                # Move on to next candidate model (independent quota bucket!)
                break

            except (URLError, TimeoutError, Exception) as exc:
                safe_err = _redact_gemini_key(str(exc))[:220].replace("\n", " ")
                last_error = f"Gemini {cand_model} failed: {safe_err}"
                _log(f"[audio] Gemini TTS error ({cand_model}): {safe_err}", stderr=True)
                if isinstance(exc, TimeoutError):
                    if dead_models is not None:
                        dead_models.add(cand_model)
                    break
                if _is_permanent_model_error(None, safe_err):
                    if dead_models is not None:
                        dead_models.add(cand_model)
                    if "api_key_invalid" in safe_err.lower() or "permission_denied" in safe_err.lower():
                        if dead_models is not None:
                            dead_models.update(candidates)
                        return None, last_error
                    break
                if _is_rate_limit(None, safe_err):
                    if _is_daily_quota_exhausted(safe_err):
                        print(f"[audio] Daily quota exhausted on {cand_model}; skipping it for remaining scenes.", file=sys.stderr)
                        if dead_models is not None:
                            dead_models.add(cand_model)
                        break
                    if rate_retries < max_retries_per_model:
                        delay = _parse_retry_after(exc, 2.5 * (rate_retries + 1))
                        rate_retries += 1
                        print(f"[audio] Transient/429 on {cand_model}, retrying in {delay:.1f}s ({rate_retries}/{max_retries_per_model})", file=sys.stderr)
                        time.sleep(delay)
                        continue
                if "400" in safe_err and variant_idx + 1 < len(variants):
                    variant_idx += 1
                    continue
                break

    return None, last_error


def synth_gemini(
    text: str,
    style: str,
    out_wav: Path,
    model_name: str,
    voice: str,
    preferred_model: str | None = None,
    dead_models: set[str] | None = None,
) -> tuple[str | None, str | None]:
    return _synth_gemini_attempts(
        text,
        style,
        out_wav,
        model_name,
        voice,
        preferred_model=preferred_model,
        dead_models=dead_models,
    )


def synth_edge_tts(
    text: str,
    out_wav: Path,
    voice: str = "en-US-AndrewMultilingualNeural",
) -> tuple[bool, list[dict]]:
    """Resilient edge-tts: multi-voice cascade + WordBoundary->plain retry + CLI fallback."""
    spoken = clean_for_spoken_words(text)
    if not spoken:
        return False, []

    tmp_mp3 = out_wav.with_suffix(".edge.mp3")
    tmp_wav = out_wav.with_suffix(".edge.tmp.wav")
    voices = []
    for v in (voice, *EDGE_VOICES):
        if v and v not in voices:
            voices.append(v)

    try:
        import asyncio
        import edge_tts
    except ImportError:
        edge_tts = None
        asyncio = None

    last_err = ""
    deadline = time.monotonic() + EDGE_TOTAL_BUDGET_SEC
    if edge_tts is not None and asyncio is not None:
        async def _run_edge(selected_voice: str, use_prosody: bool, use_boundary: bool):
            kwargs = {}
            if use_prosody:
                kwargs["rate"] = "-3%"
            if use_boundary:
                kwargs["boundary"] = "WordBoundary"
            comm = edge_tts.Communicate(spoken, selected_voice, **kwargs)
            audio_buf = bytearray()
            local_words: list[dict] = []
            async for chunk in comm.stream():
                ctype = chunk.get("type")
                if ctype == "audio":
                    audio_buf.extend(chunk["data"])
                elif ctype == "WordBoundary":
                    w_start = float(chunk.get("offset", 0)) / 10_000_000.0
                    w_dur = float(chunk.get("duration", 0)) / 10_000_000.0
                    w_txt = str(chunk.get("text") or "").strip()
                    if w_txt:
                        local_words.append({
                            "word": w_txt,
                            "start": round(w_start, 3),
                            "end": round(w_start + max(0.04, w_dur), 3),
                        })
            return bytes(audio_buf), local_words

        for edge_voice in voices:
            if time.monotonic() >= deadline:
                last_err = f"edge-tts exceeded {EDGE_TOTAL_BUDGET_SEC:.0f}s budget"
                break
            for (use_prosody, use_boundary) in ((True, True), (False, False)):
                remaining = deadline - time.monotonic()
                if remaining <= 0.5:
                    last_err = f"edge-tts exceeded {EDGE_TOTAL_BUDGET_SEC:.0f}s budget"
                    break
                call_timeout = min(EDGE_CALL_TIMEOUT_SEC, remaining)
                try:
                    data, local_words = _run_with_timeout(
                        lambda: asyncio.run(asyncio.wait_for(_run_edge(edge_voice, use_prosody, use_boundary), timeout=call_timeout)),
                        call_timeout + 2.0,
                        f"edge-tts ({edge_voice})",
                    )
                    if len(data) >= 1500:
                        tmp_mp3.write_bytes(data)
                        run(["ffmpeg", "-y", "-i", str(tmp_mp3), "-ar", "48000", "-ac", "2", str(tmp_wav)])
                        tmp_mp3.unlink(missing_ok=True)
                        if is_valid_audio_file(tmp_wav):
                            os.replace(str(tmp_wav), str(out_wav))
                            return True, local_words
                    last_err = f"{edge_voice} returned {len(data)} bytes"
                except TimeoutError as exc:
                    last_err = str(exc)
                    _log(f"[audio] edge-tts timeout ({edge_voice}, prosody={use_prosody}): {last_err}", stderr=True)
                    # If the WebSocket endpoint is silently dropping packets, abort immediately to gTTS/espeak
                    tmp_mp3.unlink(missing_ok=True)
                    tmp_wav.unlink(missing_ok=True)
                    return False, []
                except TypeError as exc:
                    last_err = str(exc)
                    # Older edge-tts without boundary kwarg: retry plain immediately
                    if use_boundary:
                        continue
                except Exception as exc:
                    last_err = f"{type(exc).__name__}: {exc}"
                    if "403" in last_err:
                        _log(f"[audio] edge-tts HTTP 403 ({edge_voice}): {last_err[:160]}", stderr=True)
                        tmp_mp3.unlink(missing_ok=True)
                        tmp_wav.unlink(missing_ok=True)
                        return False, []
                    _log(f"[audio] edge-tts retry ({edge_voice}, prosody={use_prosody}): {last_err[:140]}", stderr=True)
            time.sleep(0.35)

    # CLI fallback (handles edge-tts binary differences)
    edge_bin = shutil.which("edge-tts")
    if edge_bin and time.monotonic() < deadline:
        for edge_voice in voices[:2]:
            try:
                tmp_mp3.unlink(missing_ok=True)
                run(
                    [edge_bin, "--voice", edge_voice, "--text", spoken, "--write-media", str(tmp_mp3)],
                    timeout=18.0,
                )
                if tmp_mp3.exists() and tmp_mp3.stat().st_size >= 1500:
                    run(["ffmpeg", "-y", "-i", str(tmp_mp3), "-ar", "48000", "-ac", "2", str(tmp_wav)])
                    tmp_mp3.unlink(missing_ok=True)
                    if is_valid_audio_file(tmp_wav):
                        os.replace(str(tmp_wav), str(out_wav))
                        return True, []
            except Exception as exc:
                last_err = f"edge-tts CLI ({edge_voice}): {exc}"

    tmp_mp3.unlink(missing_ok=True)
    tmp_wav.unlink(missing_ok=True)
    _log(f"[audio] edge-tts exhausted all voices ({last_err or 'empty response'})", stderr=True)
    return False, []


def synth_gtts(text: str, out_wav: Path, lang: str = "en") -> bool:
    """Reliable HTTPS fallback via gTTS when both Gemini and Microsoft edge-tts fail on CI."""
    spoken = clean_for_spoken_words(text)
    if not spoken:
        return False
    try:
        from gtts import gTTS
    except ImportError:
        return False
    tmp_mp3 = out_wav.with_suffix(".gtts.mp3")
    tmp_wav = out_wav.with_suffix(".gtts.tmp.wav")
    try:
        _run_with_timeout(
            lambda: gTTS(text=spoken, lang=lang, slow=False).save(str(tmp_mp3)),
            GTTS_CALL_TIMEOUT_SEC,
            "gTTS",
        )
        if not tmp_mp3.exists() or tmp_mp3.stat().st_size < 1000:
            tmp_mp3.unlink(missing_ok=True)
            return False
        run(["ffmpeg", "-y", "-i", str(tmp_mp3), "-ar", "48000", "-ac", "2", str(tmp_wav)])
        tmp_mp3.unlink(missing_ok=True)
        if is_valid_audio_file(tmp_wav):
            os.replace(str(tmp_wav), str(out_wav))
            return True
    except Exception as exc:
        _log(f"[audio] gTTS fallback error: {exc}", stderr=True)
    finally:
        tmp_mp3.unlink(missing_ok=True)
        tmp_wav.unlink(missing_ok=True)
    return False


def synth_kokoro(text: str, out_wav: Path) -> bool:
    model_path = os.environ.get("KOKORO_MODEL_PATH", "")
    voices_path = os.environ.get("KOKORO_VOICES_PATH", "")
    if not (model_path and voices_path and Path(model_path).exists() and Path(voices_path).exists()):
        return False
    tmp_wav = out_wav.with_suffix(".kokoro.tmp.wav")
    try:
        import soundfile as sf
        from kokoro_onnx import Kokoro

        kokoro = Kokoro(model_path, voices_path)
        samples, sr = kokoro.create(clean_for_spoken_words(text), voice="am_fenrir", speed=0.98, lang="en-us")
        sf.write(str(tmp_wav), samples, sr)
        if is_valid_audio_file(tmp_wav):
            os.replace(str(tmp_wav), str(out_wav))
            return True
    except Exception as exc:
        print(f"[audio] Kokoro-82M fallback error: {exc}", file=sys.stderr)
    finally:
        tmp_wav.unlink(missing_ok=True)
    return False


def synth_espeak(text: str, out_wav: Path) -> bool:
    """Offline Linux fallback (espeak-ng / espeak) — guarantees real speech even with zero network."""
    spoken = clean_for_spoken_words(text)
    if not spoken:
        return False
    bin_path = shutil.which("espeak-ng") or shutil.which("espeak")
    if not bin_path:
        return False
    raw_wav = out_wav.with_suffix(".espeak.raw.wav")
    tmp_wav = out_wav.with_suffix(".espeak.tmp.wav")
    try:
        run([bin_path, "-v", "en-us", "-s", "158", "-w", str(raw_wav), spoken])
        if raw_wav.exists() and raw_wav.stat().st_size > 1000:
            run(["ffmpeg", "-y", "-i", str(raw_wav), "-ar", "48000", "-ac", "2", str(tmp_wav)])
            raw_wav.unlink(missing_ok=True)
            if is_valid_audio_file(tmp_wav):
                os.replace(str(tmp_wav), str(out_wav))
                return True
    except Exception as exc:
        print(f"[audio] espeak fallback error: {exc}", file=sys.stderr)
    finally:
        raw_wav.unlink(missing_ok=True)
        tmp_wav.unlink(missing_ok=True)
    return False


def synth_fallback_with_provider(provider_name: str, text: str, out_wav: Path) -> tuple[bool, list[dict]]:
    if provider_name == "edge-tts":
        return synth_edge_tts(text, out_wav)
    if provider_name == "gtts":
        return synth_gtts(text, out_wav), []
    if provider_name == "kokoro":
        return synth_kokoro(text, out_wav), []
    if provider_name == "espeak":
        return synth_espeak(text, out_wav), []
    return False, []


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


def align_whisper(wav_path: Path, scene_start: float, model_size: str = "base.en") -> list[dict]:
    """Optional exact word-level timestamp alignment using faster-whisper on CPU."""
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        return []
    try:
        global _WHISPER_CACHE
        if "_WHISPER_CACHE" not in globals():
            _WHISPER_CACHE = WhisperModel(model_size, device="cpu", compute_type="int8")
        segments, _ = _WHISPER_CACHE.transcribe(
            str(wav_path),
            word_timestamps=True,
            vad_filter=True,
            beam_size=1,
        )
        words = []
        for seg in segments:
            for w in (seg.words or []):
                wt = (w.word or "").strip()
                if wt:
                    words.append({
                        "word": wt,
                        "start": round(scene_start + float(w.start), 3),
                        "end": round(scene_start + float(w.end), 3),
                    })
        return words
    except Exception as exc:
        print(f"[audio] whisper alignment skipped: {exc}", file=sys.stderr)
        return []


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


def master_chunk(src_wav: Path, dest_wav: Path, raw_dur: float, final_dur: float, is_silence: bool):
    if is_silence:
        run([
            "ffmpeg", "-y", "-i", str(src_wav),
            "-af", f"apad=whole_dur={final_dur:.3f}",
            "-t", f"{final_dur:.3f}",
            "-ar", "48000", "-ac", "2",
            str(dest_wav),
        ])
        return

    fade_out_st = max(0.05, raw_dur - 0.04)
    af = (
        "highpass=f=72,"
        "equalizer=f=180:t=q:w=1.2:g=2.0,"
        "equalizer=f=2800:t=q:w=1.4:g=1.2,"
        "equalizer=f=6800:t=q:w=1.8:g=-1.5,"
        "acompressor=threshold=-20dB:ratio=2.2:attack=15:release=160:makeup=1.4,"
        f"afade=t=in:ss=0:d=0.015,afade=t=out:st={fade_out_st:.3f}:d=0.04,"
        f"apad=whole_dur={final_dur:.3f}"
    )
    run([
        "ffmpeg", "-y", "-i", str(src_wav),
        "-af", af,
        "-t", f"{final_dur:.3f}",
        "-ar", "48000", "-ac", "2",
        str(dest_wav),
    ])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("episode_json")
    parser.add_argument("--out", required=True)
    parser.add_argument("--cache", default=".cache/tts")
    parser.add_argument("--voice", default=os.environ.get("GEMINI_TTS_VOICE", "Charon"))
    parser.add_argument("--model", default=os.environ.get("GEMINI_TTS_MODEL", "gemini-3.8-flash-tts"))
    parser.add_argument("--edge-fallback", action="store_true", default=True)
    parser.add_argument("--strict-tts", action="store_true", default=False)
    parser.add_argument("--whisper", action="store_true", default=os.environ.get("ENABLE_WHISPER", "0") == "1")
    parser.add_argument("--whisper-model", default=os.environ.get("WHISPER_MODEL", "base.en"))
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

    has_gemini_key = bool(os.environ.get("GEMINI_API_KEY", "").strip())
    print(
        f"[audio] Starting TTS ({AUDIO_PIPELINE_REV}): {len(episode['scenes'])} scenes | "
        f"model={args.model} | voice={args.voice} | GEMINI_API_KEY={'set' if has_gemini_key else 'MISSING'}"
    )

    audio_jobs = []
    preferred_gemini_model: str | None = None
    dead_gemini_models: set[str] = set()
    need_uniform_fallback = False
    fallback_reason = ""
    gemini_calls = 0

    for scene in episode["scenes"]:
        text = (scene.get("narration") or "").strip()
        style = (scene.get("voice_style") or "").strip()
        cache_key = hashlib.sha256(
            f"{AUDIO_PIPELINE_REV}|{args.model}|{args.voice}|{style}|{text}".encode("utf-8")
        ).hexdigest()[:20]
        cached_wav = cache_dir / f"{cache_key}.wav"
        cached_words_file = cache_dir / f"{cache_key}.words.json"
        engine_file = cache_dir / f"{cache_key}.engine.json"
        provider = ""
        scene_fallback_reason = ""

        if is_valid_audio_file(cached_wav) and engine_file.exists():
            try:
                cached_engine = json.loads(engine_file.read_text(encoding="utf-8"))
                if isinstance(cached_engine, dict):
                    p = cached_engine.get("provider", "")
                    r = cached_engine.get("fallback_reason", "")
                    # Never let stale non-Gemini cache suppress Gemini when key is configured
                    if isinstance(p, str) and (p.startswith("gemini:") or not has_gemini_key):
                        provider = p
                        scene_fallback_reason = r if isinstance(r, str) else ""
            except (OSError, json.JSONDecodeError):
                provider = ""

        if not text:
            provider = "silence"
        elif not provider and not need_uniform_fallback and has_gemini_key:
            if gemini_calls > 0:
                time.sleep(GEMINI_INTER_SCENE_PAUSE_SEC)
            gemini_calls += 1
            used_gemini, reason = synth_gemini(
                text,
                style,
                cached_wav,
                args.model,
                args.voice,
                preferred_model=preferred_gemini_model,
                dead_models=dead_gemini_models,
            )
            if used_gemini:
                provider = f"gemini:{used_gemini}"
                preferred_gemini_model = used_gemini
            else:
                need_uniform_fallback = True
                fallback_reason = reason or "Gemini TTS unavailable"
                scene_fallback_reason = fallback_reason
                print(
                    f"[audio] WARN: Gemini TTS failed on {scene['id']} ({fallback_reason}). "
                    "Switching episode to uniform fallback voice chain.",
                    file=sys.stderr,
                )
        elif not provider and not has_gemini_key:
            need_uniform_fallback = True
            fallback_reason = "GEMINI_API_KEY is not set"
            scene_fallback_reason = fallback_reason

        audio_jobs.append({
            "id": scene["id"],
            "text": text,
            "style": style,
            "cached_wav": cached_wav,
            "cached_words_file": cached_words_file,
            "engine_file": engine_file,
            "provider": provider,
            "fallback_reason": scene_fallback_reason,
        })

    # If Gemini failed on any scene, synthesize ALL spoken scenes using ONE uniform fallback provider
    # Cascade: edge-tts -> gtts -> kokoro -> espeak -> silence (unless --strict-tts)
    if need_uniform_fallback:
        fallback_order_allowed = ["edge-tts", "gtts", "kokoro", "espeak"]
        chosen_provider = None

        # Pick the first fallback provider that successfully synthesizes scene 0 (the first spoken scene)
        spoken_indices = [i for i, j in enumerate(audio_jobs) if j["text"]]
        for candidate in fallback_order_allowed:
            if not spoken_indices:
                chosen_provider = "silence"
                break
            probe_idx = spoken_indices[0]
            probe_job = audio_jobs[probe_idx]
            print(f"[audio] Probing uniform fallback voice provider: {candidate} ...")
            ok, probe_words = synth_fallback_with_provider(candidate, probe_job["text"], probe_job["cached_wav"])
            if ok:
                chosen_provider = candidate
                probe_job["provider"] = candidate
                probe_job["fallback_reason"] = fallback_reason
                probe_job["cached_words_file"].unlink(missing_ok=True)
                if probe_words:
                    probe_job["cached_words_file"].write_text(json.dumps(probe_words), encoding="utf-8")
                probe_job["engine_file"].write_text(
                    json.dumps({"provider": candidate, "fallback_reason": fallback_reason}),
                    encoding="utf-8",
                )
                break

        if chosen_provider and chosen_provider != "silence":
            for idx, job in enumerate(audio_jobs):
                if idx == spoken_indices[0]:
                    continue
                if not job["text"]:
                    job["provider"] = "silence"
                    continue
                ok, rel_words = synth_fallback_with_provider(chosen_provider, job["text"], job["cached_wav"])
                if not ok:
                    # Per-scene rescue across remaining fallbacks so one quirky line never breaks CI
                    for rescue in fallback_order_allowed:
                        if rescue == chosen_provider:
                            continue
                        ok, rel_words = synth_fallback_with_provider(rescue, job["text"], job["cached_wav"])
                        if ok:
                            job["provider"] = rescue
                            break
                else:
                    job["provider"] = chosen_provider

                if not ok:
                    if args.strict_tts:
                        raise RuntimeError(
                            f"All TTS providers failed for scene {job['id']} ({fallback_reason})"
                        )
                    print(
                        f"[audio] WARN: All TTS providers failed on {job['id']}; using silence track so render completes.",
                        file=sys.stderr,
                    )
                    job["provider"] = "silence"
                job["fallback_reason"] = fallback_reason
                job["cached_words_file"].unlink(missing_ok=True)
                if rel_words:
                    job["cached_words_file"].write_text(json.dumps(rel_words), encoding="utf-8")
                job["engine_file"].write_text(
                    json.dumps({"provider": job["provider"], "fallback_reason": fallback_reason}),
                    encoding="utf-8",
                )
        else:
            if args.strict_tts:
                raise RuntimeError(
                    f"All TTS providers (Gemini + edge-tts + gTTS + Kokoro + espeak) failed ({fallback_reason})"
                )
            print(
                f"[audio] WARN: All TTS providers unavailable ({fallback_reason}). Generating deterministic silence tracks.",
                file=sys.stderr,
            )
            for job in audio_jobs:
                job["provider"] = "silence"
                job["fallback_reason"] = fallback_reason
                job["cached_words_file"].unlink(missing_ok=True)
                job["engine_file"].unlink(missing_ok=True)
    else:
        for job in audio_jobs:
            if not job["provider"]:
                job["provider"] = "silence"
            job["engine_file"].write_text(
                json.dumps({
                    "provider": job["provider"],
                    "fallback_reason": job["fallback_reason"],
                }),
                encoding="utf-8",
            )

    # Guarantee every silence job has a valid WAV
    for idx, job in enumerate(audio_jobs):
        if job["provider"] == "silence":
            min_dur = float(episode["scenes"][idx].get("duration_sec") or 4.0)
            tmp_sil = job["cached_wav"].with_suffix(".sil.tmp.wav")
            run([
                "ffmpeg", "-y", "-f", "lavfi",
                "-i", f"anullsrc=r=48000:cl=stereo:d={min_dur:.3f}",
                str(tmp_sil),
            ])
            os.replace(str(tmp_sil), str(job["cached_wav"]))

    concat_list = []
    timings = []
    cursor = 0.0

    for idx, scene in enumerate(episode["scenes"]):
        sid = scene["id"]
        text = (scene.get("narration") or "").strip()
        min_dur = float(scene.get("duration_sec") or 4.0)

        job = audio_jobs[idx]
        cached_wav = job["cached_wav"]
        cached_words_file = job["cached_words_file"]
        provider = job["provider"]
        rel_words: list[dict] = []

        if cached_words_file.exists():
            try:
                rel_words = json.loads(cached_words_file.read_text(encoding="utf-8"))
            except Exception:
                rel_words = []

        raw_dur = ffprobe_duration(cached_wav)
        breath_pad = 0.14 if scene.get("type") == "chapter_bumper" else 0.26
        final_dur = max(min_dur, raw_dur + breath_pad)

        norm_wav = chunks_dir / f"{idx:03d}_{sid}.wav"
        master_chunk(cached_wav, norm_wav, raw_dur, final_dur, is_silence=(provider == "silence"))

        timing_source = "weighted-estimate"
        words: list[dict] = []
        if rel_words:
            words = [
                {
                    "word": w["word"],
                    "start": round(cursor + float(w["start"]), 3),
                    "end": round(cursor + float(w["end"]), 3),
                }
                for w in rel_words
            ]
            timing_source = "edge-word-boundary"
        elif args.whisper and text and provider != "silence":
            whisper_words = align_whisper(cached_wav, cursor, args.whisper_model)
            if whisper_words:
                words = whisper_words
                timing_source = f"whisper:{args.whisper_model}"
                rel_save = [
                    {
                        "word": w["word"],
                        "start": round(max(0.0, w["start"] - cursor), 3),
                        "end": round(max(0.0, w["end"] - cursor), 3),
                    }
                    for w in whisper_words
                ]
                cached_words_file.write_text(json.dumps(rel_save), encoding="utf-8")

        if not words:
            words = build_word_timings(text, cursor, min(raw_dur, final_dur))

        concat_list.append(norm_wav)
        timings.append({
            "index": idx,
            "id": sid,
            "type": scene["type"],
            "chapter": scene.get("chapter", ""),
            "sfx": scene.get("sfx", "whoosh"),
            "export_short": bool(scene.get("export_short", False)),
            "provider": provider,
            "timing_source": timing_source,
            "start": round(cursor, 3),
            "duration": round(final_dur, 3),
            "speech_duration": round(min(raw_dur, final_dur), 3),
            "words": words,
        })
        cursor += final_dur
        voice_log = f"voice_engine={provider}"
        if job["fallback_reason"]:
            voice_log += f", fallback_reason={job['fallback_reason']}"
        print(
            f"[audio] {idx+1:02d}/{len(episode['scenes'])} {sid}: "
            f"{final_dur:.2f}s ({provider}, {timing_source}; {voice_log})"
        )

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

    providers_used = sorted({t["provider"] for t in timings})
    meta = {
        "episode_id": episode["id"],
        "total_duration": round(cursor, 3),
        "voice": args.voice,
        "model": args.model,
        "providers_used": providers_used,
        "fallback_reason": fallback_reason,
        "scenes": timings,
    }
    (out_dir / "timings.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"[audio] Master complete: {voice_master} ({cursor:.2f}s total, providers={providers_used})")


if __name__ == "__main__":
    main()
