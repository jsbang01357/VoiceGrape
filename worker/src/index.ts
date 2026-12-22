/**
 * VoiceGrape Worker: accounts, records and favourites on D1. Static assets are
 * served without reaching this code. Audio is analysed in the browser and there
 * is deliberately no endpoint that accepts it.
 */
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";

import { MAX_PASSAGE, METRIC_KEYS, METRICS } from "../../src/metrics";
import type { AppContext } from "./env";
import { DUMMY_HASH, hashPassword, verifyPassword } from "./lib/password";
import {
  PUBLIC_USER,
  currentUser,
  endSession,
  now,
  recordAttempt,
  requireAdmin,
  requireUser,
  startSession,
  tooManyAttempts,
} from "./lib/session";

const MAX_RECORDS = 5000;
const MAX_FAVORITES = 100;
const RECORD_COLUMNS = `id, created_at, ${METRIC_KEYS.join(", ")}, passage`;

const app = new Hono<AppContext>().basePath("/api");

app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "서버 오류가 발생했습니다. 잠시 후 다시 시도해 주세요." }, 500);
});
app.notFound((c) => c.json({ error: "없는 주소입니다." }, 404));

app.use(bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: "요청이 너무 큽니다." }, 413) }));
app.use(async (c, next) => {
  c.header("Cache-Control", "no-store");
  // Browsers always send Origin on these methods, so a mismatch is another site.
  if (!["GET", "HEAD"].includes(c.req.method)) {
    const origin = c.req.header("origin");
    if (origin && origin !== new URL(c.req.url).origin) return c.json({ error: "허용되지 않은 요청입니다." }, 403);
  }
  await next();
});

type Body = Record<string, unknown>;
async function readBody(c: Context<AppContext>): Promise<Body> {
  const data = await c.req.json().catch(() => null);
  return data && typeof data === "object" ? (data as Body) : {};
}
const text = (value: unknown) => (typeof value === "string" ? value : "");
const idParam = (c: Context<AppContext>) => Number(c.req.param("id")) || 0;

function passwordProblem(password: string): string | null {
  if (password.length < 8) return "비밀번호는 8자 이상이어야 합니다.";
  if (password.length > 128) return "비밀번호가 너무 깁니다.";
  return null;
}

const TOO_MANY = "시도가 너무 많습니다. 10분 뒤에 다시 시도해 주세요.";

// --- account ------------------------------------------------------------------

app.get("/me", async (c) => c.json({ user: await currentUser(c) }));

app.post("/signup", async (c) => {
  if (await tooManyAttempts(c)) return c.json({ error: TOO_MANY }, 429);
  const body = await readBody(c);
  const name = text(body.name).normalize("NFC").trim();
  const password = text(body.password);
  if (!name) return c.json({ error: "이름을 입력해 주세요." }, 400);
  if (name.length > 30 || /\p{Cc}/u.test(name)) return c.json({ error: "이름은 30자까지 쓸 수 있습니다." }, 400);
  const problem = passwordProblem(password);
  if (problem) return c.json({ error: problem }, 400);

  await recordAttempt(c);
  const created = await c.env.DB.prepare(
    "INSERT INTO users (name, password_hash, created_at) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING RETURNING id",
  )
    .bind(name, await hashPassword(password), now())
    .first<{ id: number }>();
  if (!created) return c.json({ error: "이미 있는 이름입니다." }, 409);
  await startSession(c, created.id);
  return c.json({ user: await userById(c, created.id) }, 201);
});

app.post("/login", async (c) => {
  if (await tooManyAttempts(c)) return c.json({ error: TOO_MANY }, 429);
  const body = await readBody(c);
  const row = await c.env.DB.prepare("SELECT id, password_hash FROM users WHERE name = ?")
    .bind(text(body.name).normalize("NFC").trim())
    .first<{ id: number; password_hash: string }>();
  const ok = await verifyPassword(text(body.password).slice(0, 128), row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) {
    await recordAttempt(c);
    return c.json({ error: "이름 또는 비밀번호가 맞지 않습니다." }, 401);
  }
  await startSession(c, row.id);
  return c.json({ user: await userById(c, row.id) });
});

app.post("/logout", async (c) => {
  await endSession(c);
  return c.json({ ok: true });
});

function userById(c: Context<AppContext>, id: number) {
  return c.env.DB.prepare(`SELECT ${PUBLIC_USER} FROM users WHERE id = ?`).bind(id).first();
}

/** Re-checks the password of the logged-in user, under the same limit as login. */
async function confirmPassword(c: Context<AppContext>, password: string): Promise<Response | null> {
  if (await tooManyAttempts(c)) return c.json({ error: TOO_MANY }, 429);
  const row = await c.env.DB.prepare("SELECT password_hash FROM users WHERE id = ?")
    .bind(c.get("user").id)
    .first<{ password_hash: string }>();
  if (row && (await verifyPassword(password.slice(0, 128), row.password_hash))) return null;
  await recordAttempt(c);
  return c.json({ error: "현재 비밀번호가 맞지 않습니다." }, 403);
}

app.use("/me/*", requireUser);

app.post("/me/password", async (c) => {
  const body = await readBody(c);
  const next = text(body.next);
  const problem = passwordProblem(next);
  if (problem) return c.json({ error: problem }, 400);
  const denied = await confirmPassword(c, text(body.current));
  if (denied) return denied;
  await setPassword(c, c.get("user").id, next);
  await startSession(c, c.get("user").id);
  return c.json({ ok: true });
});

app.post("/me/delete", async (c) => {
  const denied = await confirmPassword(c, text((await readBody(c)).password));
  if (denied) return denied;
  await endSession(c);
  await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(c.get("user").id).run();
  return c.json({ ok: true });
});

/** Also ends every session of that user. */
async function setPassword(c: Context<AppContext>, userId: number, password: string) {
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(await hashPassword(password), userId),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
  ]);
}

// --- records ------------------------------------------------------------------

app.use("/records/*", requireUser);
app.use("/favorites/*", requireUser);

const listRecords = (c: Context<AppContext>, userId: number) =>
  c.env.DB.prepare(`SELECT ${RECORD_COLUMNS} FROM records WHERE user_id = ? ORDER BY created_at, id`)
    .bind(userId)
    .all()
    .then(({ results }) => results);

app.get("/records", async (c) => c.json({ records: await listRecords(c, c.get("user").id) }));

app.post("/records", async (c) => {
  const body = await readBody(c);
  const values: number[] = [];
  for (const key of METRIC_KEYS) {
    const value = body[key];
    const [low, high] = METRICS[key].range;
    if (typeof value !== "number" || !Number.isFinite(value) || value < low || value > high) {
      return c.json({ error: `분석 값이 올바르지 않습니다: ${METRICS[key].label}` }, 400);
    }
    values.push(value);
  }
  const user = c.get("user");
  const inserted = await c.env.DB.prepare(
    `INSERT INTO records (user_id, created_at, ${METRIC_KEYS.join(", ")}, passage)
     SELECT ?, ?, ${METRIC_KEYS.map(() => "?").join(", ")}, ?
     WHERE (SELECT COUNT(*) FROM records WHERE user_id = ?) < ${MAX_RECORDS}
     RETURNING id`,
  )
    .bind(user.id, now(), ...values, text(body.passage).slice(0, MAX_PASSAGE), user.id)
    .first<{ id: number }>();
  if (!inserted) return c.json({ error: `기록은 ${MAX_RECORDS}개까지 저장할 수 있습니다.` }, 409);
  const count = await c.env.DB.prepare(
    "UPDATE users SET analysis_count = analysis_count + 1 WHERE id = ? RETURNING analysis_count",
  )
    .bind(user.id)
    .first<{ analysis_count: number }>();
  return c.json({ id: inserted.id, analysis_count: count!.analysis_count }, 201);
});

app.delete("/records/:id", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM records WHERE id = ? AND user_id = ?")
    .bind(idParam(c), c.get("user").id)
    .run();
  return meta.changes ? c.json({ ok: true }) : c.json({ error: "없는 기록입니다." }, 404);
});

// --- favourites -----------------------------------------------------------------

app.get("/favorites", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, text FROM favorites WHERE user_id = ? ORDER BY id")
    .bind(c.get("user").id)
    .all();
  return c.json({ favorites: results });
});

app.post("/favorites", async (c) => {
  const value = text((await readBody(c)).text).trim();
  if (!value) return c.json({ error: "저장할 문구가 없습니다." }, 400);
  if (value.length > MAX_PASSAGE) return c.json({ error: "문구가 너무 깁니다." }, 400);
  const userId = c.get("user").id;
  const row = await c.env.DB.prepare(
    `INSERT INTO favorites (user_id, text) SELECT ?, ?
     WHERE (SELECT COUNT(*) FROM favorites WHERE user_id = ?) < ${MAX_FAVORITES}
     ON CONFLICT (user_id, text) DO UPDATE SET text = excluded.text RETURNING id, text`,
  )
    .bind(userId, value, userId)
    .first();
  return row ? c.json({ favorite: row }, 201) : c.json({ error: `즐겨찾기는 ${MAX_FAVORITES}개까지입니다.` }, 409);
});

app.delete("/favorites/:id", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM favorites WHERE id = ? AND user_id = ?")
    .bind(idParam(c), c.get("user").id)
    .run();
  return meta.changes ? c.json({ ok: true }) : c.json({ error: "없는 문구입니다." }, 404);
});

// --- admin ----------------------------------------------------------------------

app.use("/admin/*", requireUser, requireAdmin);

app.get("/admin/users", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${PUBLIC_USER}, COUNT(records.id) AS record_count, AVG(records.mean_pitch) AS mean_pitch
     FROM users LEFT JOIN records ON records.user_id = users.id GROUP BY users.id ORDER BY users.name`,
  ).all();
  return c.json({ users: results });
});

app.get("/admin/users/:id/records", async (c) => c.json({ records: await listRecords(c, idParam(c)) }));

app.post("/admin/users/:id/password", async (c) => {
  const password = text((await readBody(c)).password);
  const problem = passwordProblem(password);
  if (problem) return c.json({ error: problem }, 400);
  if (!(await userById(c, idParam(c)))) return c.json({ error: "없는 사용자입니다." }, 404);
  await setPassword(c, idParam(c), password);
  return c.json({ ok: true });
});

app.post("/admin/users/:id/count", async (c) => {
  const count = (await readBody(c)).count;
  if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > 1_000_000) {
    return c.json({ error: "분석 횟수가 올바르지 않습니다." }, 400);
  }
  const { meta } = await c.env.DB.prepare("UPDATE users SET analysis_count = ? WHERE id = ?")
    .bind(count, idParam(c))
    .run();
  return meta.changes ? c.json({ ok: true }) : c.json({ error: "없는 사용자입니다." }, 404);
});

app.post("/admin/users/:id/reset", async (c) => {
  const id = idParam(c);
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM records WHERE user_id = ?").bind(id),
    c.env.DB.prepare("DELETE FROM favorites WHERE user_id = ?").bind(id),
    c.env.DB.prepare("UPDATE users SET analysis_count = 0 WHERE id = ?").bind(id),
  ]);
  return c.json({ ok: true });
});

app.delete("/admin/records/:id", async (c) => {
  const { meta } = await c.env.DB.prepare("DELETE FROM records WHERE id = ?").bind(idParam(c)).run();
  return meta.changes ? c.json({ ok: true }) : c.json({ error: "없는 기록입니다." }, 404);
});

export default app;
