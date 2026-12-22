/** Metrics stored per record, shared by the browser and the Worker, with the range the Worker accepts. */
export const METRICS = {
  condition_score: { label: "컨디션", unit: "점", digits: 1, range: [0, 100] },
  mean_pitch: { label: "평균 피치", unit: "Hz", digits: 1, range: [0, 1000] },
  mean_f1: { label: "F1", unit: "Hz", digits: 0, range: [0, 6000] },
  mean_f2: { label: "F2", unit: "Hz", digits: 0, range: [0, 6000] },
  female_ratio: { label: "여성 범주", unit: "%", digits: 1, range: [0, 100] },
  male_ratio: { label: "남성 범주", unit: "%", digits: 1, range: [0, 100] },
  estimated_age: { label: "예상 나이", unit: "세", digits: 0, range: [0, 120] },
  mean_hnr: { label: "선명도 (HNR)", unit: "dB", digits: 1, range: [0, 200] },
  jitter: { label: "지터", unit: "%", digits: 2, range: [0, 100] },
  shimmer: { label: "시머", unit: "%", digits: 2, range: [0, 100] },
  speech_rate: { label: "말하기 속도", unit: "음절/초", digits: 2, range: [0, 10000] },
  articulation_score: { label: "발음 명료도", unit: "점", digits: 1, range: [0, 100] },
} as const;

export type MetricKey = keyof typeof METRICS;
export const METRIC_KEYS = Object.keys(METRICS) as MetricKey[];
export const MAX_PASSAGE = 2000;
