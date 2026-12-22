import { analyzeVoice, type Analysis } from "./analyze";

export type AnalysisRequest = { samples: Float32Array; sampleRate: number; passage: string };
export type AnalysisReply = { analysis: Analysis | null } | { error: string };

self.onmessage = ({ data }: MessageEvent<AnalysisRequest>) => {
  let reply: AnalysisReply;
  try {
    reply = { analysis: analyzeVoice(data.samples, data.sampleRate, data.passage) };
  } catch (error) {
    reply = { error: String(error) };
  }
  self.postMessage(reply);
};
