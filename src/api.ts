import type { Metrics } from "./analysis/analyze";

export type User = {
  id: number;
  name: string;
  is_admin: number;
  analysis_count: number;
  created_at: number;
  last_login_at: number | null;
};
export type VoiceRecord = Metrics & { id: number; created_at: number; passage: string };
export type Favorite = { id: number; text: string };
export type AdminUser = User & { record_count: number; mean_pitch: number | null };

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api<T = unknown>(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("서버에 연결할 수 없습니다.", 0);
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new ApiError(data.error ?? `요청에 실패했습니다 (${response.status}).`, response.status);
  return data as T;
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "알 수 없는 오류입니다.");

export const formatTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString("ko-KR", { dateStyle: "medium", timeStyle: "short" });
