import type { Analysis } from "./analysis/analyze";
import type { AnalysisReply } from "./analysis/worker";

export type Clip = { samples: Float32Array; sampleRate: number };
export const MAX_SECONDS = 120;

export type Recording = { stop: () => Promise<Clip>; cancel: () => void };

export async function startRecording(): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("이 브라우저에서는 녹음할 수 없습니다.");
  const context = new AudioContext();
  let stream: MediaStream | undefined;
  try {
    // 잡음 제거와 반향 제거는 파형을 고쳐 지터·시머를 왜곡하므로 끈다.
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, channelCount: 1 },
    });
    await context.audioWorklet.addModule("/recorder-worklet.js");
    await context.resume();
  } catch (error) {
    stream?.getTracks().forEach((track) => track.stop());
    void context.close();
    const name = error instanceof DOMException ? error.name : "";
    throw new Error(
      name === "NotAllowedError"
        ? "마이크 사용이 허용되지 않았습니다. 브라우저의 사이트 설정에서 마이크를 허용해 주세요."
        : name === "NotFoundError"
          ? "마이크를 찾을 수 없습니다."
          : "녹음을 시작하지 못했습니다.",
    );
  }
  const chunks: Float32Array[] = [];
  const node = new AudioWorkletNode(context, "recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
  node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => chunks.push(data);
  context.createMediaStreamSource(stream).connect(node);

  const cancel = () => {
    stream.getTracks().forEach((track) => track.stop());
    if (context.state !== "closed") void context.close();
  };
  return {
    cancel,
    async stop() {
      const { sampleRate } = context;
      cancel();
      const samples = new Float32Array(chunks.reduce((n, chunk) => n + chunk.length, 0));
      let offset = 0;
      for (const chunk of chunks) {
        samples.set(chunk, offset);
        offset += chunk.length;
      }
      return { samples, sampleRate };
    },
  };
}

export async function decodeFile(file: File): Promise<Clip> {
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    if (buffer.duration > MAX_SECONDS) throw new RangeError(`${MAX_SECONDS}초보다 긴 파일은 분석할 수 없습니다.`);
    const samples = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c += 1) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < samples.length; i += 1) samples[i] += channel[i] / buffer.numberOfChannels;
    }
    return { samples, sampleRate: buffer.sampleRate };
  } catch (error) {
    throw error instanceof RangeError ? error : new Error("읽을 수 없는 오디오 파일입니다.");
  } finally {
    void context.close();
  }
}

/** Runs in a Web Worker so the page stays responsive. */
export function analyze(clip: Clip, passage: string): Promise<Analysis | null> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./analysis/worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = ({ data }: MessageEvent<AnalysisReply>) => {
      worker.terminate();
      if ("error" in data) reject(new Error("분석하지 못했습니다. 조금 더 길게 녹음해 주세요."));
      else resolve(data.analysis);
    };
    worker.onerror = () => {
      worker.terminate();
      reject(new Error("분석을 시작하지 못했습니다."));
    };
    worker.postMessage({ samples: clip.samples, sampleRate: clip.sampleRate, passage });
  });
}

export function download(data: BlobPart, type: string, filename: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
