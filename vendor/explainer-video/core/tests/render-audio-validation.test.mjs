import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { renderExplainer, validateAudioPath, verifyAudioStream } from "../render/render-video.mjs";

test("renderExplainer fails fast when outMp4 is requested with a missing audioPath", async () => {
  const missingAudio = path.join(os.tmpdir(), `explainer-missing-audio-${Date.now()}.mp3`);
  await assert.rejects(
    () =>
      renderExplainer({
        target: "wealth-scale-skyscraper",
        outMp4: path.join(os.tmpdir(), `explainer-unused-${Date.now()}.mp4`),
        audioPath: missingAudio,
      }),
    /Audio file not found:/
  );
});

test("validateAudioPath accepts existing files and ignores empty audioPath", () => {
  assert.equal(validateAudioPath(null), null);
  assert.equal(validateAudioPath(""), null);
  const tmpFile = path.join(os.tmpdir(), `explainer-audio-check-${Date.now()}.tmp`);
  fs.writeFileSync(tmpFile, "stub");
  try {
    assert.equal(validateAudioPath(tmpFile), path.resolve(tmpFile));
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test("verifyAudioStream rejects silent MP4 and accepts MP4 with an audio stream", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "explainer-audio-stream-"));
  const silentMp4 = path.join(dir, "silent.mp4");
  const voicedMp4 = path.join(dir, "voiced.mp4");
  try {
    execFileSync(
      "ffmpeg",
      ["-y", "-f", "lavfi", "-i", "color=c=black:s=64x64:d=0.1", "-c:v", "libx264", "-pix_fmt", "yuv420p", silentMp4],
      { stdio: "ignore" }
    );
    assert.throws(() => verifyAudioStream(silentMp4), /Muxed MP4 has no audio stream:/);

    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=64x64:d=0.1",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=r=44100:cl=mono",
        "-t",
        "0.1",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        voicedMp4,
      ],
      { stdio: "ignore" }
    );
    assert.doesNotThrow(() => verifyAudioStream(voicedMp4));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
