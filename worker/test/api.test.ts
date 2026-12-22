import { SELF, env } from "cloudflare:test";
import { describe, expect, it } from "vitest";

const ORIGIN = "https://voicegrape.jisong.dev";
let counter = 0;

function client() {
  counter += 1;
  const ip = `203.0.113.${counter}`;
  let cookie = "";
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await SELF.fetch(`${ORIGIN}/api${path}`, {
      method,
      headers: { "Content-Type": "application/json", Cookie: cookie, "CF-Connecting-IP": ip, Origin: ORIGIN, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: response.status, data: (await response.json()) as any, set };
  };
}

async function signedUp() {
  const call = client();
  const name = `사용자${counter}`;
  const { status, data } = await call("POST", "/signup", { name, password: "password-1" });
  expect(status).toBe(201);
  return { call, name, id: data.user.id as number };
}

const record = {
  condition_score: 82.5, mean_pitch: 180, mean_f1: 600, mean_f2: 1600, female_ratio: 60, male_ratio: 40,
  estimated_age: 30, mean_hnr: 14, jitter: 1.1, shimmer: 5, speech_rate: 4.2, articulation_score: 70, passage: "안녕하세요",
};

describe("accounts", () => {
  it("signs up, logs out and logs in", async () => {
    const { call, name } = await signedUp();
    const me = await call("GET", "/me");
    expect(me.data.user.name).toBe(name);
    expect(me.data.user).not.toHaveProperty("password_hash");
    await call("POST", "/logout");
    expect((await call("GET", "/me")).data.user).toBeNull();
    const login = await call("POST", "/login", { name: ` ${name} `, password: "password-1" });
    expect(login.status).toBe(200);
    expect(login.set).toMatch(/HttpOnly.*Secure.*SameSite=Lax/i);
  });

  it("rejects taken names, short passwords and wrong passwords", async () => {
    const { name } = await signedUp();
    const other = client();
    expect((await other("POST", "/signup", { name, password: "password-2" })).status).toBe(409);
    expect((await other("POST", "/signup", { name: "새이름", password: "short" })).status).toBe(400);
    expect((await other("POST", "/signup", { name: "  ", password: "password-2" })).status).toBe(400);
    expect((await other("POST", "/login", { name, password: "nope" })).status).toBe(401);
    expect((await other("POST", "/login", { name: "없는사람", password: "nope" })).status).toBe(401);
    expect((await other("POST", "/login", {})).status).toBe(401);
  });

  it("stores neither the password nor the session token", async () => {
    const { id, call } = await signedUp();
    const { set } = await call("POST", "/me/password", { current: "password-1", next: "password-2" });
    const token = set!.split(";")[0].split("=")[1];
    const user = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?").bind(id).first<any>();
    expect(user.password_hash).toMatch(/^pbkdf2\$sha256\$100000\$/);
    const sessions = await env.DB.prepare("SELECT token_hash FROM sessions WHERE user_id = ?").bind(id).all<any>();
    expect(sessions.results.length).toBe(1);
    expect(sessions.results[0].token_hash).not.toBe(token);
  });

  it("limits attempts per IP", async () => {
    const { name } = await signedUp();
    const attacker = client();
    for (let i = 0; i < 10; i += 1) await attacker("POST", "/login", { name, password: `x${i}` });
    expect((await attacker("POST", "/login", { name, password: "password-1" })).status).toBe(429);
    expect((await client()("POST", "/login", { name, password: "password-1" })).status).toBe(200);
  });

  it("changing the password ends other sessions but keeps this one", async () => {
    const { call, name } = await signedUp();
    const second = client();
    await second("POST", "/login", { name, password: "password-1" });
    expect((await call("POST", "/me/password", { current: "wrong", next: "password-2" })).status).toBe(403);
    expect((await call("POST", "/me/password", { current: "password-1", next: "password-2" })).status).toBe(200);
    expect((await call("GET", "/me")).data.user.name).toBe(name);
    expect((await second("GET", "/me")).data.user).toBeNull();
  });

  it("deletes an account with everything in it, only with the password", async () => {
    const { call, id } = await signedUp();
    await call("POST", "/records", record);
    expect((await call("POST", "/me/delete", { password: "wrong" })).status).toBe(403);
    expect((await call("POST", "/me/delete", { password: "password-1" })).status).toBe(200);
    for (const table of ["records", "sessions"]) {
      const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`).bind(id).first<any>();
      expect(row.n).toBe(0);
    }
  });

  it("refuses writes from another origin", async () => {
    const { call } = await signedUp();
    expect((await call("POST", "/records", record, { Origin: "https://evil.example" })).status).toBe(403);
  });
});

describe("records and favourites", () => {
  it("need a login", async () => {
    const guest = client();
    for (const path of ["/records", "/favorites", "/admin/users"]) expect((await guest("GET", path)).status).toBe(401);
    expect((await guest("POST", "/records", record)).status).toBe(401);
  });

  it("saves and lists records and counts them", async () => {
    const { call } = await signedUp();
    expect((await call("POST", "/records", record)).data.analysis_count).toBe(1);
    const second = await call("POST", "/records", record);
    expect(second.data.analysis_count).toBe(2);
    expect((await call("GET", "/records")).data.records[0]).toMatchObject(record);
    await call("DELETE", `/records/${second.data.id}`);
    expect((await call("GET", "/records")).data.records).toHaveLength(1);
    // The league does not drop when a record is deleted.
    expect((await call("GET", "/me")).data.user.analysis_count).toBe(2);
  });

  it("rejects bad metrics", async () => {
    const { call } = await signedUp();
    expect((await call("POST", "/records", { ...record, jitter: "1" })).status).toBe(400);
    expect((await call("POST", "/records", { ...record, condition_score: 101 })).status).toBe(400);
    expect((await call("POST", "/records", {})).status).toBe(400);
  });

  it("keeps users apart", async () => {
    const a = await signedUp();
    const b = await signedUp();
    const { data } = await a.call("POST", "/records", record);
    const favorite = await a.call("POST", "/favorites", { text: "내 문구" });
    expect((await b.call("GET", "/records")).data.records).toEqual([]);
    expect((await b.call("DELETE", `/records/${data.id}`)).status).toBe(404);
    expect((await b.call("DELETE", `/favorites/${favorite.data.favorite.id}`)).status).toBe(404);
  });

  it("stores a favourite once", async () => {
    const { call } = await signedUp();
    await call("POST", "/favorites", { text: "문구" });
    await call("POST", "/favorites", { text: " 문구 " });
    expect((await call("GET", "/favorites")).data.favorites).toHaveLength(1);
    expect((await call("POST", "/favorites", { text: " " })).status).toBe(400);
  });
});

describe("admin", () => {
  it("is closed to ordinary users", async () => {
    const { call, id } = await signedUp();
    expect((await call("GET", "/admin/users")).status).toBe(403);
    expect((await call("POST", `/admin/users/${id}/count`, { count: 100 })).status).toBe(403);
    expect((await call("POST", `/admin/users/${id}/reset`)).status).toBe(403);
  });

  it("lists users, resets passwords, sets the league and clears data", async () => {
    const admin = await signedUp();
    await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(admin.id).run();
    const user = await signedUp();
    const saved = await user.call("POST", "/records", record);

    const listed = (await admin.call("GET", "/admin/users")).data.users.find((u: any) => u.id === user.id);
    expect(listed).toMatchObject({ record_count: 1, mean_pitch: 180 });
    expect(listed).not.toHaveProperty("password_hash");

    await admin.call("POST", `/admin/users/${user.id}/count`, { count: 50 });
    expect((await user.call("GET", "/me")).data.user.analysis_count).toBe(50);

    expect((await admin.call("POST", `/admin/users/${user.id}/password`, { password: "password-9" })).status).toBe(200);
    expect((await user.call("GET", "/me")).data.user).toBeNull();
    expect((await user.call("POST", "/login", { name: user.name, password: "password-9" })).status).toBe(200);

    expect((await admin.call("DELETE", `/admin/records/${saved.data.id}`)).status).toBe(200);
    await user.call("POST", "/records", record);
    await admin.call("POST", `/admin/users/${user.id}/reset`);
    expect((await admin.call("GET", `/admin/users/${user.id}/records`)).data.records).toEqual([]);
    expect((await user.call("GET", "/me")).data.user.analysis_count).toBe(0);
  });
});
