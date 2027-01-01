import json
import importlib.util
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load_module(name, relative_path):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


audio = load_module("audio_pipeline", "pipeline/02_audio.py")
footage = load_module("footage_pipeline", "pipeline/02b_ingest_broll.py")


class GeminiAudioSuccessTests(unittest.TestCase):
    def test_generate_content_success_returns_model_and_no_error(self):
        pcm = b"\x00\x01" * 2048
        inline_data = types.SimpleNamespace(data=pcm)
        response = types.SimpleNamespace(
            candidates=[
                types.SimpleNamespace(
                    content=types.SimpleNamespace(
                        parts=[types.SimpleNamespace(inline_data=inline_data)]
                    )
                )
            ]
        )
        client = types.SimpleNamespace(
            models=types.SimpleNamespace(
                generate_content=lambda **_kwargs: response
            )
        )

        class FakeConfig:
            def __init__(self, **_kwargs):
                pass

        fake_genai = types.ModuleType("google.genai")
        fake_genai.Client = lambda **_kwargs: client
        fake_types = types.ModuleType("google.genai.types")
        fake_types.GenerateContentConfig = FakeConfig
        fake_types.SpeechConfig = FakeConfig
        fake_types.VoiceConfig = FakeConfig
        fake_types.PrebuiltVoiceConfig = FakeConfig
        fake_google = types.ModuleType("google")
        fake_google.genai = fake_genai
        fake_google.genai.types = fake_types

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "speech.wav"
            with (
                patch.dict(
                    sys.modules,
                    {
                        "google": fake_google,
                        "google.genai": fake_genai,
                        "google.genai.types": fake_types,
                    },
                ),
                patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}),
            ):
                result = audio._synth_gemini_attempts(
                    "A short spoken sentence.",
                    "",
                    output,
                    "gemini-2.5-flash-preview-tts",
                    "Charon",
                )
                self.assertTrue(output.exists())

        self.assertEqual(result, ("gemini-2.5-flash-preview-tts", None))


class ManualFootageTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.root = Path(self.temp_dir.name)
        self.episode_dir = self.root / "episode"
        self.source_dir = self.episode_dir / "assets" / "sources"
        self.source_dir.mkdir(parents=True)
        (self.source_dir / "videoplayback.mp4").write_bytes(b"test source")
        self.episode_path = self.episode_dir / "episode.json"
        self.episode_path.write_text(
            json.dumps(
                {
                    "id": "test-episode",
                    "scenes": [
                        {
                            "id": f"scene-{index}",
                            "footage_clip": {
                                "source_file": "videoplayback.mp4",
                                "start_sec": index * 4,
                                "end_sec": index * 4 + 3.5,
                            },
                        }
                        for index in range(5)
                    ],
                }
            ),
            encoding="utf-8",
        )

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_manual_only_slices_explicit_clips_without_gemini_for_both_aspects(self):
        def fake_slice(_src, dest, start, end, aspect, muted, crop_focus):
            dest.write_bytes(b"mocked sliced video")
            return {
                "local_file": dest.name,
                "start_sec": start,
                "end_sec": end,
                "duration": end - start,
                "muted": muted,
                "crop_focus": crop_focus,
            }

        for aspect in ("16:9", "9:16"):
            output = self.root / aspect.replace(":", "x")
            cache = self.root / f"cache-{output.name}"
            with (
                patch(
                    "sys.argv",
                    [
                        "02b_ingest_broll.py",
                        str(self.episode_path),
                        "--out",
                        str(output),
                        "--aspect",
                        aspect,
                        "--mode",
                        "manual_only",
                        "--cache",
                        str(cache),
                    ],
                ),
                patch.object(footage, "slice_clip", side_effect=fake_slice),
                patch.object(footage, "generate_gemini_edl") as gemini,
            ):
                footage.main()

            gemini.assert_not_called()
            manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
            self.assertEqual(len(manifest["scenes"]), 5)

    def test_manual_only_with_no_valid_clips_fails_clearly(self):
        episode = json.loads(self.episode_path.read_text(encoding="utf-8"))
        episode["scenes"] = [{"id": "without-clip"}]
        self.episode_path.write_text(json.dumps(episode), encoding="utf-8")
        output = self.root / "empty"

        with (
            patch(
                "sys.argv",
                [
                    "02b_ingest_broll.py",
                    str(self.episode_path),
                    "--out",
                    str(output),
                    "--mode",
                    "manual_only",
                    "--cache",
                    str(self.root / "cache"),
                ],
            ),
            patch.object(footage, "generate_gemini_edl") as gemini,
            self.assertRaisesRegex(SystemExit, "No footage clips were made"),
        ):
            footage.main()

        gemini.assert_not_called()


class ResilientTTSFallbackTests(unittest.TestCase):
    def _fake_pcm(self, samples: int = 2400) -> bytes:
        return b"\x00\x01" * samples

    def test_http_429_on_primary_cascades_to_next_gemini_model(self):
        from urllib.error import HTTPError
        import io

        calls = []

        def fake_interaction(_api_key, payload):
            calls.append(("interaction", payload["model"]))
            raise HTTPError(
                url="https://example.com/v1beta/interactions",
                code=429,
                msg="Too Many Requests",
                hdrs={"Retry-After": "1"},
                fp=io.BytesIO(b'{"error":{"message":"RESOURCE_EXHAUSTED"}}'),
            )

        def fake_gen_content(_api_key, model_name, _prompt, _voice):
            calls.append(("generateContent", model_name))
            return self._fake_pcm()

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "speech.wav"
            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}),
                patch.dict(sys.modules, {"google": None, "google.genai": None, "google.genai.types": None}),
                patch.object(audio, "_post_v1beta_interaction", side_effect=fake_interaction),
                patch.object(audio, "_post_v1beta_generate_content", side_effect=fake_gen_content),
                patch.object(audio.time, "sleep") as sleep_mock,
            ):
                model_used, err = audio._synth_gemini_attempts(
                    "Open weights are reshaping AI faster than anyone expected.",
                    "curious",
                    output,
                    "gemini-3.8-flash-tts",
                    "Charon",
                    max_retries_per_model=1,
                )
            self.assertTrue(output.exists())
            self.assertGreater(output.stat().st_size, 1024)
            sleep_mock.assert_called()

        self.assertEqual(model_used, "gemini-2.5-flash-preview-tts")
        self.assertIsNone(err)
        self.assertIn(("generateContent", "gemini-2.5-flash-preview-tts"), calls)

    def test_daily_quota_429_skips_immediately_without_sleeping(self):
        from urllib.error import HTTPError
        import io

        dead = set()

        def fake_interaction(_api_key, payload):
            raise HTTPError(
                url="https://example.com/v1beta/interactions",
                code=429,
                msg="Too Many Requests",
                hdrs={},
                fp=io.BytesIO(
                    b'{"error":{"message":"Rate limit exceeded (limit: 10 requests per day on Free Tier). Please retry in 12h52m."}}'
                ),
            )

        def fake_gen_content(_api_key, model_name, _prompt, _voice):
            return self._fake_pcm()

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "speech.wav"
            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}),
                patch.dict(sys.modules, {"google": None, "google.genai": None, "google.genai.types": None}),
                patch.object(audio, "_post_v1beta_interaction", side_effect=fake_interaction),
                patch.object(audio, "_post_v1beta_generate_content", side_effect=fake_gen_content),
                patch.object(audio.time, "sleep") as sleep_mock,
            ):
                model_used, err = audio._synth_gemini_attempts(
                    "Daily quota test.",
                    "",
                    output,
                    "gemini-3.8-flash-tts",
                    "Charon",
                    dead_models=dead,
                )
            sleep_mock.assert_not_called()

        self.assertEqual(model_used, "gemini-2.5-flash-preview-tts")
        self.assertIsNone(err)
        self.assertIn("gemini-3.8-flash-tts", dead)
        self.assertIn("gemini-3.8-flash-lite-tts", dead)

    def test_dead_models_skipped_on_404(self):
        from urllib.error import HTTPError
        import io

        dead = set()
        seen = []

        def fake_interaction(_api_key, payload):
            seen.append(payload["model"])
            raise HTTPError(
                url="https://example.com/v1beta/interactions",
                code=404,
                msg="Not Found",
                hdrs={},
                fp=io.BytesIO(b'{"error":{"message":"model not found"}}'),
            )

        def fake_gen_content(_api_key, model_name, _prompt, _voice):
            seen.append(model_name)
            return self._fake_pcm()

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "speech.wav"
            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}),
                patch.dict(sys.modules, {"google": None, "google.genai": None, "google.genai.types": None}),
                patch.object(audio, "_post_v1beta_interaction", side_effect=fake_interaction),
                patch.object(audio, "_post_v1beta_generate_content", side_effect=fake_gen_content),
            ):
                m1, _ = audio._synth_gemini_attempts(
                    "First scene line.", "", output, "gemini-3.8-flash-tts", "Charon", dead_models=dead
                )
                first_count = len(seen)
                seen.clear()
                m2, _ = audio._synth_gemini_attempts(
                    "Second scene line.", "", output, "gemini-3.8-flash-tts", "Charon", dead_models=dead
                )

        self.assertEqual(m1, "gemini-2.5-flash-preview-tts")
        self.assertEqual(m2, "gemini-2.5-flash-preview-tts")
        self.assertIn("gemini-3.8-flash-tts", dead)
        self.assertIn("gemini-3.8-flash-lite-tts", dead)
        self.assertGreaterEqual(first_count, 3)
        self.assertEqual(seen, ["gemini-2.5-flash-preview-tts"])

    def test_http_400_strips_breath_and_annotations_and_succeeds(self):
        from urllib.error import HTTPError
        import io

        payloads = []

        def fake_interaction(_api_key, payload):
            payloads.append(payload)
            block = payload["input"][0]
            if "<breath>" in block["text"] or "annotations" in block:
                raise HTTPError(
                    url="https://example.com/v1beta/interactions",
                    code=400,
                    msg="Bad Request",
                    hdrs={},
                    fp=io.BytesIO(b'{"error":{"message":"unsupported annotation"}}'),
                )
            return self._fake_pcm()

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "speech.wav"
            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}),
                patch.dict(sys.modules, {"google": None, "google.genai": None, "google.genai.types": None}),
                patch.object(audio, "_post_v1beta_interaction", side_effect=fake_interaction),
            ):
                model_used, err = audio._synth_gemini_attempts(
                    "First sentence is long enough here. Second sentence follows cleanly right after.",
                    "warm",
                    output,
                    "gemini-3.8-flash-tts",
                    "Charon",
                )
            self.assertTrue(output.exists())

        self.assertEqual(model_used, "gemini-3.8-flash-tts")
        self.assertIsNone(err)
        self.assertEqual(len(payloads), 3)
        self.assertNotIn("annotations", payloads[-1]["input"][0])
        self.assertNotIn("<breath>", payloads[-1]["input"][0]["text"])

    def test_http_403_invalid_key_aborts_remaining_models_immediately(self):
        from urllib.error import HTTPError
        import io

        dead = set()
        seen = []

        def fake_interaction(_api_key, payload):
            seen.append(payload["model"])
            raise HTTPError(
                url="https://example.com/v1beta/interactions",
                code=403,
                msg="Forbidden",
                hdrs={},
                fp=io.BytesIO(b'{"error":{"message":"API_KEY_INVALID"}}'),
            )

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "speech.wav"
            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "bad-key"}),
                patch.dict(sys.modules, {"google": None, "google.genai": None, "google.genai.types": None}),
                patch.object(audio, "_post_v1beta_interaction", side_effect=fake_interaction),
            ):
                model_used, err = audio._synth_gemini_attempts(
                    "Test line.", "", output, "gemini-3.8-flash-tts", "Charon", dead_models=dead
                )

        self.assertIsNone(model_used)
        self.assertIn("403", err)
        self.assertEqual(len(seen), 1)
        self.assertIn("gemini-2.5-flash-preview-tts", dead)

    def test_edge_tts_empty_response_returns_false_cleanly(self):
        class EmptyCommunicate:
            def __init__(self, *_args, **_kwargs):
                pass

            async def stream(self):
                if False:
                    yield {}

        fake_edge = types.ModuleType("edge_tts")
        fake_edge.Communicate = EmptyCommunicate

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "edge.wav"
            with (
                patch.dict(sys.modules, {"edge_tts": fake_edge}),
                patch.object(audio.shutil, "which", return_value=None),
                patch.object(audio.time, "sleep"),
            ):
                ok, words = audio.synth_edge_tts("Hello world.", output)
            self.assertFalse(output.exists())

        self.assertFalse(ok)
        self.assertEqual(words, [])

    def test_main_survives_gemini_and_edge_failure_with_uniform_fallback(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            ep_path = root / "episode.json"
            out_dir = root / "out"
            cache_dir = root / "cache"
            ep_path.write_text(
                json.dumps(
                    {
                        "id": "fallback-smoke",
                        "scenes": [
                            {
                                "id": "s01-hook",
                                "type": "kinetic_explainer",
                                "duration_sec": 1.2,
                                "narration": "First scene narration line.",
                            },
                            {
                                "id": "s02-wipeout",
                                "type": "kinetic_explainer",
                                "duration_sec": 1.2,
                                "narration": "Second scene narration line.",
                            },
                        ],
                    }
                ),
                encoding="utf-8",
            )

            def fake_fallback(provider_name, _text, out_wav):
                if provider_name == "edge-tts":
                    return False, []
                if provider_name == "gtts":
                    return False, []
                if provider_name == "kokoro":
                    return False, []
                if provider_name == "espeak":
                    # Write a valid 1-second silent WAV simulating offline fallback audio
                    audio.run([
                        "ffmpeg", "-y", "-f", "lavfi",
                        "-i", "anullsrc=r=48000:cl=stereo:d=0.6",
                        str(out_wav),
                    ])
                    return True, []
                return False, []

            def fake_gemini(_text, _style, out_wav, *_args, **kwargs):
                # Scene 1 succeeds, Scene 2 fails -> MUST flip entire episode to uniform fallback
                if _text.startswith("First"):
                    audio.run([
                        "ffmpeg", "-y", "-f", "lavfi",
                        "-i", "anullsrc=r=48000:cl=stereo:d=0.6",
                        str(out_wav),
                    ])
                    return "gemini-3.8-flash-tts", None
                return None, "Gemini 429 quota exceeded"

            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}),
                patch.object(
                    sys,
                    "argv",
                    ["02_audio.py", str(ep_path), "--out", str(out_dir), "--cache", str(cache_dir)],
                ),
                patch.object(audio, "synth_gemini", side_effect=fake_gemini),
                patch.object(audio, "synth_fallback_with_provider", side_effect=fake_fallback),
                patch.object(audio.time, "sleep"),
            ):
                audio.main()

            timings = json.loads((out_dir / "timings.json").read_text(encoding="utf-8"))
            self.assertEqual(timings["providers_used"], ["espeak"])
            self.assertEqual(timings["fallback_reason"], "Gemini 429 quota exceeded")
            self.assertEqual(len(timings["scenes"]), 2)
            self.assertTrue((out_dir / "voice_master.wav").exists())
            for scene in timings["scenes"]:
                self.assertEqual(scene["provider"], "espeak")
                self.assertTrue(len(scene["words"]) >= 4)

    def test_main_falls_back_to_silence_when_every_provider_fails(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            ep_path = root / "episode.json"
            out_dir = root / "out"
            cache_dir = root / "cache"
            ep_path.write_text(
                json.dumps(
                    {
                        "id": "silence-smoke",
                        "scenes": [
                            {
                                "id": "s01-only",
                                "type": "kinetic_explainer",
                                "duration_sec": 1.0,
                                "narration": "No provider available here.",
                            }
                        ],
                    }
                ),
                encoding="utf-8",
            )

            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": ""}),
                patch.object(
                    sys,
                    "argv",
                    ["02_audio.py", str(ep_path), "--out", str(out_dir), "--cache", str(cache_dir)],
                ),
                patch.object(audio, "synth_fallback_with_provider", return_value=(False, [])),
            ):
                audio.main()

            timings = json.loads((out_dir / "timings.json").read_text(encoding="utf-8"))
            self.assertEqual(timings["providers_used"], ["silence"])
            self.assertEqual(timings["fallback_reason"], "GEMINI_API_KEY is not set")
            self.assertTrue((out_dir / "voice_master.wav").exists())
            self.assertTrue(len(timings["scenes"][0]["words"]) >= 4)

    def test_hung_gemini_call_times_out_and_cascades(self):
        dead = set()

        def hang_forever(_api_key, _payload):
            import time as _t
            _t.sleep(5.0)
            return self._fake_pcm()

        def fast_gen_content(_api_key, _model, _prompt, _voice):
            return self._fake_pcm()

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "speech.wav"
            with (
                patch.dict("os.environ", {"GEMINI_API_KEY": "test-key"}),
                patch.dict(sys.modules, {"google": None, "google.genai": None, "google.genai.types": None}),
                patch.object(audio, "GEMINI_CALL_HARD_TIMEOUT", 0.15),
                patch.object(audio, "_post_v1beta_interaction", side_effect=hang_forever),
                patch.object(audio, "_post_v1beta_generate_content", side_effect=fast_gen_content),
            ):
                model_used, err = audio._synth_gemini_attempts(
                    "Timeout test.",
                    "",
                    output,
                    "gemini-3.8-flash-tts",
                    "Charon",
                    dead_models=dead,
                )

        self.assertEqual(model_used, "gemini-2.5-flash-preview-tts")
        self.assertIsNone(err)
        self.assertIn("gemini-3.8-flash-tts", dead)
        self.assertIn("gemini-3.8-flash-lite-tts", dead)

    def test_hung_edge_tts_stream_aborts_quickly(self):
        import asyncio as _asyncio

        class HangingCommunicate:
            def __init__(self, *_args, **_kwargs):
                pass

            async def stream(self):
                await _asyncio.sleep(5.0)
                if False:
                    yield {}

        fake_edge = types.ModuleType("edge_tts")
        fake_edge.Communicate = HangingCommunicate

        with tempfile.TemporaryDirectory() as temp_dir:
            output = Path(temp_dir) / "edge.wav"
            with (
                patch.dict(sys.modules, {"edge_tts": fake_edge}),
                patch.object(audio, "EDGE_CALL_TIMEOUT_SEC", 0.15),
                patch.object(audio, "EDGE_TOTAL_BUDGET_SEC", 2.0),
                patch.object(audio.shutil, "which", return_value=None),
            ):
                ok, words = audio.synth_edge_tts("Hello world.", output)
            self.assertFalse(output.exists())

        self.assertFalse(ok)
        self.assertEqual(words, [])


if __name__ == "__main__":
    unittest.main()
