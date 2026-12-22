/**
 * VoiceGrape's scoring, ported from legacy/streamlit/analysis.py.
 *
 * Runs entirely in the browser: the recording never leaves the device. Every
 * threshold and weight matches the Python version so scores stay comparable.
 */

import { clip, interp2, mean, percentile } from "./numeric";
import {
  averageIntensity,
  createSound,
  formantAtTime,
  jitterLocal,
  shimmerLocal,
  toFormants,
  toHarmonicity,
  toPitch,
  toPointProcess,
} from "./praat";

export type Metrics = {
  mean_pitch: number;
  mean_f1: number;
  mean_f2: number;
  female_ratio: number;
  male_ratio: number;
  estimated_age: number;
  mean_hnr: number;
  jitter: number;
  shimmer: number;
  speech_rate: number;
  condition_score: number;
  articulation_score: number;
};

export type Analysis = Metrics & {
  clarity_score: number;
  jitter_score: number;
  shimmer_score: number;
  tone: string;
  karaoke: string;
  clarity_label: string;
  speed_label: string;
  condition_label: string;
  /** Pitch contour; unvoiced frames are null. */
  pitch: { t: number; f: number | null }[];
  formants: { f1: number; f2: number }[];
  duration: number;
  sample_rate: number;
};

export type RandomInt = (low: number, high: number) => number;

const randomInt: RandomInt = (low, high) => low + Math.floor(Math.random() * (high - low + 1));

/** Shorter recordings cannot hold Praat's analysis windows, let alone a phrase. */
export const MIN_DURATION = 0.3;

/** Returns null when no voice was detected. */
export function analyzeVoice(
  samples: ArrayLike<number>,
  sampleRate: number,
  passage: string,
  random: RandomInt = randomInt,
): Analysis | null {
  const sound = createSound(samples, sampleRate);
  if (sound.xmax < MIN_DURATION) return null;

  const pitch = toPitch(sound);
  const contour = Array.from(pitch.frequency, (f, i) => ({ t: pitch.x1 + i * pitch.dx, f: f > 0 ? f : null }));
  const voiced = contour.flatMap(({ f }) => (f === null ? [] : [f]));
  if (voiced.length === 0) return null;
  const meanPitch = mean(voiced);

  const track = toFormants(sound);
  const formants = contour.flatMap(({ t }) => {
    const f1 = formantAtTime(track, 1, t);
    const f2 = formantAtTime(track, 2, t);
    return Number.isNaN(f1) || Number.isNaN(f2) ? [] : [{ f1, f2 }];
  });
  const f1s = formants.map((p) => p.f1);
  const f2s = formants.map((p) => p.f2);
  const meanF1 = f1s.length ? mean(f1s) : 0;
  const meanF2 = f2s.length ? mean(f2s) : 0;
  const spread = (values: number[]) => (values.length ? percentile(values, 95) - percentile(values, 5) : 0);
  const articulation = clip(((spread(f1s) / 400 + spread(f2s) / 1000) / 2) * 100, 0, 100);

  const pitchScore = clip((meanPitch - 120) / 90, 0, 1);
  const f1Score = meanF1 ? clip((meanF1 - 500) / 150, 0, 1) : 0.5;
  const f2Score = meanF2 ? clip((meanF2 - 1350) / 450, 0, 1) : 0.5;
  const female = (pitchScore * 0.6 + f1Score * 0.2 + f2Score * 0.2) * 100;

  const [tone, karaoke] =
    meanPitch < 130
      ? ["저음", "남성 표준 키 (추천 최고음: 2옥타브 도~레)"]
      : meanPitch < 190
        ? ["중음", "남성 높은 키 / 여성 낮은 키 (추천 최고음: 2옥타브 파~솔)"]
        : ["고음", "여성 표준 키 (추천 최고음: 2옥타브 시 ~ 3옥타브 도)"];

  const hnr = Array.from(toHarmonicity(sound).z).filter((v) => v > 0);
  const meanHnr = hnr.length ? mean(hnr) : 0;
  const clarity = clip(((meanHnr - 3) / 15) * 100, 0, 100);

  let jitter = 0;
  let shimmer = 0;
  const pulses = toPointProcess(sound, pitch);
  if (averageIntensity(sound) > 45 && pulses.length > 5) {
    jitter = jitterLocal(pulses) * 100 || 0;
    shimmer = shimmerLocal(sound, pulses) * 100 || 0;
  }
  const jitterScore = clip(((6 - jitter) / 6) * 100, 0, 100);
  const shimmerScore = clip(((25 - shimmer) / 25) * 100, 0, 100);

  const speechRate = passage.replaceAll(" ", "").length / sound.xmax;
  const condition = jitterScore * 0.35 + shimmerScore * 0.35 + clarity * 0.3;

  return {
    mean_pitch: meanPitch,
    mean_f1: meanF1,
    mean_f2: meanF2,
    female_ratio: female,
    male_ratio: 100 - female,
    estimated_age: estimateAge(meanPitch, meanF1, meanF2, female, random),
    mean_hnr: meanHnr,
    jitter,
    shimmer,
    speech_rate: speechRate,
    condition_score: condition,
    articulation_score: articulation,
    clarity_score: clarity,
    jitter_score: jitterScore,
    shimmer_score: shimmerScore,
    tone,
    karaoke,
    clarity_label: meanHnr > 17 ? "매우 맑음" : meanHnr > 11 ? "보통 (안정적)" : "허스키 (매력적)",
    speed_label:
      speechRate < 3.5 ? "여유로운 (느린)" : speechRate < 5.5 ? "적당한 (보통)" : "속도감 있는 (빠른)",
    condition_label:
      condition >= 90
        ? "최상"
        : condition >= 80
          ? "좋음"
          : condition >= 70
            ? "보통"
            : condition >= 50
              ? "나쁨"
              : "휴식 필요",
    pitch: contour,
    formants,
    duration: sound.xmax,
    sample_rate: sampleRate,
  };
}

function estimateAge(pitch: number, f1: number, f2: number, female: number, random: RandomInt): number {
  if (pitch > 250) return random(10, 15);
  const isFemale = female > 50;
  const byPitch = interp2(pitch, isFemale ? [160, 240] : [90, 150], [50, 19]);
  const index = f1 && f2 ? (isFemale ? f1 / 650 + f2 / 1800 : f1 / 500 + f2 / 1350) / 2 : 1;
  const byFormants = interp2(index, [0.85, 1.15], [50, 19]);
  return Math.trunc(byPitch * 0.7 + byFormants * 0.3) + random(-3, 1);
}

export function summarize(name: string, a: Analysis): string {
  const gender = a.female_ratio > 66 ? "여성스러운" : a.male_ratio > 66 ? "남성스러운" : "중성적인";
  const stability = a.jitter < 1.5 && a.shimmer < 5 ? "매우 안정적이고" : "개성 있는 떨림이 있는";
  return `${name}님은 ${gender} 느낌의 ${a.estimated_age}세 정도인, ${stability} ${a.speed_label} ${a.clarity_label} 목소리를 가지고 계시네요!`;
}

export function tipsFor(a: Analysis): string[] {
  const tips: string[] = [];
  if (a.condition_score < 70) tips.push("컨디션이 다소 저조해요. 충분한 수분 섭취와 휴식이 필요합니다.");
  if (a.clarity_score < 60) tips.push("목소리에 거친 느낌이 있어요. 따뜻한 물을 마시고 성대를 촉촉하게 해주세요.");
  if (a.jitter_score < 80 || a.shimmer_score < 80)
    tips.push("목소리의 떨림이 감지됩니다. 복식 호흡을 통해 호흡을 안정시켜 보세요.");
  if (a.articulation_score < 60)
    tips.push("발음 명료도가 낮습니다. 입을 조금 더 크게 벌리고 또박또박 읽는 연습을 해보세요.");
  if (a.speech_rate > 6) tips.push("말이 다소 빠릅니다. 문장 사이에서 충분히 숨을 쉬며 여유를 가져보세요.");
  else if (a.speech_rate < 3) tips.push("말이 다소 느립니다. 리듬감을 살려 조금 더 경쾌하게 말해보는 건 어떨까요?");
  return tips.length ? tips : ["아주 훌륭한 목소리입니다! 지금의 좋은 습관을 유지하세요."];
}
