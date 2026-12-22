import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { AppContext, Env, User } from "../env";

const COOKIE = "voicegrape_session";
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const ATTEMPT_WINDOW = 600;
const MAX_ATTEMPTS = 10;

export const now = () => Math.floor(Date.now() / 1000);

export const PUBLIC_USER = "users.id, users.name, users.is_admin, users.analysis_count, users.created_at, users.last_login_at";

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function currentUser(c: Context<AppContext>): Promise<User | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  return c.env.DB.prepare(
    `SELECT ${PUBLIC_USER} FROM sessions JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
  )
    .bind(await hashToken(token), now())
    .first<User>();
}

export async function startSession(c: Context<AppContext>, userId: number) {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
  const time = now();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(time),
    c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(
      await hashToken(token),
      userId,
      time + SESSION_SECONDS,
    ),
    c.env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(time, userId),
  ]);
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_SECONDS,
  });
}

export async function endSession(c: Context<AppContext>) {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await hashToken(token)).run();
  deleteCookie(c, COOKIE, { path: "/" });
}

export const requireUser: MiddlewareHandler<AppContext> = async (c, next) => {
  const user = await currentUser(c);
  if (!user) return c.json({ error: "로그인이 필요합니다." }, 401);
  c.set("user", user);
  await next();
};

export const requireAdmin: MiddlewareHandler<AppContext> = async (c, next) => {
  if (!c.get("user").is_admin) return c.json({ error: "관리자 권한이 없습니다." }, 403);
  await next();
};

// CF-Connecting-IP is set by Cloudflare's edge and cannot be forged by the client.
const clientIp = (c: Context<AppContext>) => c.req.header("cf-connecting-ip") ?? "unknown";

export async function tooManyAttempts(c: Context<AppContext>): Promise<boolean> {
  const row = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?")
    .bind(clientIp(c), now() - ATTEMPT_WINDOW)
    .first<{ n: number }>();
  return (row?.n ?? 0) >= MAX_ATTEMPTS;
}

export async function recordAttempt(c: Context<AppContext>) {
  const time = now();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM attempts WHERE at <= ?").bind(time - ATTEMPT_WINDOW),
    c.env.DB.prepare("INSERT INTO attempts (ip, at) VALUES (?, ?)").bind(clientIp(c), time),
  ]);
}
