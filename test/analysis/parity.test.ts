/**
 * The TypeScript analysis against Parselmouth 0.4.7 (Praat 6.1.38), through the
 * original legacy/streamlit/analysis.py. Regenerate with scripts/gen_fixtures.py.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { analyzeVoice, type Analysis } from "../../src/analysis/analyze";
import { encodeWav } from "../../src/analysis/wav";
import expected from "../fixtures/expected.json";

function readWav(name: string) {
  const file = readFileSync(new URL(`../fixtures/${name}.wav`, import.meta.url));
  const samples = new Float32Array((file.length - 44) / 2);
  for (let i = 0; i < samples.length; i += 1) samples[i] = file.readInt16LE(44 + i * 2) / 32768;
  return { file, samples, rate: file.readUInt32LE(24) };
}

const NUMBERS = [
  "mean_pitch", "mean_f1", "mean_f2", "female_ratio", "male_ratio", "estimated_age", "mean_hnr",
  "articulation_score", "clarity_score", "jitter", "shimmer", "jitter_score", "shimmer_score",
  "speech_rate", "condition_score",
] as const satisfies readonly (keyof Analysis)[];
const LABELS = ["tone", "karaoke", "clarity_label", "speed_label", "condition_label"] as const;

describe.each(Object.entries(expected.cases))("%s", (name, want) => {
  const { samples, rate, file } = readWav(name);
  const got = analyzeVoice(samples, rate, expected.passage, (_low, high) => high)!;

  it.each(NUMBERS)("%s", (key) => {
    expect(Math.abs(got[key] - want[key])).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(want[key])));
  });

  it.each(LABELS)("%s", (key) => expect(got[key]).toBe(want[key]));

  it("the whole pitch contour", () => {
    expect(got.pitch.map((p) => p.f === null)).toEqual(want.pitch.map((f) => f === null));
    got.pitch.forEach((p, i) => {
      if (p.f !== null) expect(Math.abs(p.f / want.pitch[i]! - 1)).toBeLessThan(1e-6);
    });
    expect(got.formants.length).toBe(want.formant_count);
  });

  it("round-trips through the WAV encoder", () => {
    expect(Buffer.from(encodeWav(samples, rate)).equals(file)).toBe(true);
  });
});

describe("without a voice", () => {
  it("returns null for silence, noise-free DC and very short clips", () => {
    expect(analyzeVoice(new Float32Array(16000), 16000, "")).toBeNull();
    expect(analyzeVoice(new Float32Array(16000).fill(0.1), 16000, "")).toBeNull();
    expect(analyzeVoice(new Float32Array(100), 16000, "")).toBeNull();
  });
});
