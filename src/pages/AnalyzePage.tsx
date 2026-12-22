import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { encodeWav } from "../analysis/wav";
import type { Session } from "../App";
import { api, messageOf, type Favorite, type User } from "../api";
import { MAX_SECONDS, analyze, decodeFile, startRecording, type Clip, type Recording } from "../audio";
import { Icon } from "../components/Icon";
import longPassages from "../data/long_passages.json";
import shortPassages from "../data/short_passages.json";
import { leagueOf } from "../league";
import { MAX_PASSAGE, METRIC_KEYS } from "../metrics";
import Results from "./Results";

type Mode = "short" | "long" | "custom";
const MODES: [Mode, string][] = [["short", "짧은 문구"], ["long", "긴 문구"], ["custom", "직접 입력"]];

function pick(list: string[], except?: string): string {
  const rest = list.filter((text) => text !== except);
  return rest[Math.floor(Math.random() * rest.length)];
}

type Props = {
  user: User | null;
  session: Session | null;
  setSession: Dispatch<SetStateAction<Session | null>>;
  setUser: Dispatch<SetStateAction<User | null>>;
};

export default function AnalyzePage({ user, session, setSession, setUser }: Props) {
  const [mode, setMode] = useState<Mode>("short");
  const [passages, setPassages] = useState(() => ({
    short: pick(shortPassages),
    long: pick(longPassages),
    custom: "안녕하세요, 목소리 분석을 시작합니다.",
  }));
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [phase, setPhase] = useState<"idle" | "starting" | "recording" | "analyzing">("idle");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const recording = useRef<Recording | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  const passage = passages[mode];
  const favorite = favorites.find((f) => f.text === passage.trim());

  useEffect(() => {
    setFavorites([]);
    if (!user) return;
    api<{ favorites: Favorite[] }>("GET", "/favorites").then((d) => setFavorites(d.favorites), () => {});
  }, [user?.id]);

  useEffect(() => {
    if (phase !== "recording") return;
    const started = Date.now();
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_SECONDS) void finish();
    }, 250);
    return () => clearInterval(timer);
  }, [phase]);

  useEffect(() => () => recording.current?.cancel(), []);
  useEffect(() => {
    if (session) resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [session?.time]);

  async function start() {
    setError("");
    setNotice("");
    setSeconds(0);
    setPhase("starting");
    try {
      recording.current = await startRecording();
      setPhase("recording");
    } catch (e) {
      setError(messageOf(e));
      setPhase("idle");
    }
  }

  async function finish() {
    const active = recording.current;
    if (!active) return;
    recording.current = null;
    await run(() => active.stop());
  }

  async function run(source: () => Promise<Clip>) {
    setError("");
    setNotice("");
    setPhase("analyzing");
    try {
      const clip = await source();
      const analysis = await analyze(clip, passage);
      if (!analysis) {
        setError("목소리가 명확하게 감지되지 않았습니다. 마이크를 확인하거나 조금 더 크게 말씀해 주세요.");
        return;
      }
      const next: Session = { analysis, passage, wav: encodeWav(clip.samples, clip.sampleRate), time: Date.now(), saved: "no" };
      setSession(next);
      setPassages((p) => ({ ...p, short: pick(shortPassages, p.short), long: pick(longPassages, p.long) }));
      if (user) await save(next, user);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setPhase("idle");
    }
  }

  async function save(target: Session, owner: User) {
    const mark = (saved: Session["saved"]) => setSession((s) => (s?.time === target.time ? { ...s, saved } : s));
    mark("saving");
    try {
      const metrics = Object.fromEntries(METRIC_KEYS.map((key) => [key, target.analysis[key]]));
      const { analysis_count } = await api<{ analysis_count: number }>("POST", "/records", { ...metrics, passage: target.passage });
      mark("yes");
      setUser((u) => (u?.id === owner.id ? { ...u, analysis_count } : u));
      const league = leagueOf(analysis_count).name;
      if (league !== leagueOf(analysis_count - 1).name) setNotice(`축하합니다! ${league} 등급으로 승급하셨습니다.`);
    } catch (e) {
      mark("no");
      setError(`결과를 저장하지 못했습니다. ${messageOf(e)}`);
    }
  }

  async function toggleFavorite() {
    setError("");
    try {
      if (favorite) {
        await api("DELETE", `/favorites/${favorite.id}`);
        setFavorites((list) => list.filter((f) => f.id !== favorite.id));
      } else {
        const added = await api<{ favorite: Favorite }>("POST", "/favorites", { text: passage });
        setFavorites((list) => [...list, added.favorite]);
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const busy = phase !== "idle";
  return (
    <div className="stack">
      <div className="no-print">
        <div className="page-heading"><h1>목소리 분석</h1></div>
        <p className="page-lead">문장을 소리 내어 읽으면 피치, 포먼트, 떨림을 분석해 목소리의 특징을 보여드립니다.</p>
      </div>

      <section className="panel panel-pad no-print" aria-label="녹음">
        <div className="samples" role="radiogroup" aria-label="문구 선택 방식">
          {MODES.map(([id, label]) => (
            <label key={id} className="toggle">
              <input type="radio" name="mode" checked={mode === id} disabled={busy} onChange={() => setMode(id)} />
              {label}
            </label>
          ))}
        </div>

        {mode === "custom" ? (
          <div className="stack">
            {favorites.length > 0 && (
              <label className="field">
                즐겨찾기
                <select className="text" disabled={busy} value={favorite?.id ?? ""} onChange={(e) => {
                  const chosen = favorites.find((f) => f.id === Number(e.target.value));
                  if (chosen) setPassages((p) => ({ ...p, custom: chosen.text }));
                }}>
                  <option value="">불러올 문구 선택</option>
                  {favorites.map((f) => <option key={f.id} value={f.id}>{f.text.slice(0, 60)}</option>)}
                </select>
              </label>
            )}
            <label className="field">
              읽을 문구 (길이로 말하기 속도를 계산합니다)
              <textarea className="text" maxLength={MAX_PASSAGE} disabled={busy} value={passage} onChange={(e) => setPassages((p) => ({ ...p, custom: e.target.value }))} />
            </label>
          </div>
        ) : (
          <p className="passage">{passage.replaceAll(". ", ".\n")}</p>
        )}

        <div className="actions">
          {mode === "custom"
            ? user && <button type="button" className="button ghost" disabled={busy || !passage.trim()} onClick={toggleFavorite}>{favorite ? "즐겨찾기에서 삭제" : "즐겨찾기에 저장"}</button>
            : <button type="button" className="button ghost" disabled={busy} onClick={() => setPassages((p) => ({ ...p, [mode]: pick(mode === "short" ? shortPassages : longPassages, passage) }))}>다른 문구</button>}
        </div>

        <div className="actions record">
          {phase === "recording" ? (
            <button type="button" className="button recording" onClick={finish}><Icon name="stop" />녹음 중지</button>
          ) : (
            <button type="button" className="button" disabled={busy || !passage.trim()} onClick={start}>
              <Icon name="mic" />{phase === "analyzing" ? "분석하는 중…" : phase === "starting" ? "마이크 여는 중…" : "녹음 시작"}
            </button>
          )}
          {phase === "recording" && <span className="timer" role="timer">{seconds}초</span>}
          {!busy && (
            <label className="button secondary file-input">
              오디오 파일 분석
              <input type="file" accept="audio/*" onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void run(() => decodeFile(file));
              }} />
            </label>
          )}
        </div>
        <div aria-live="polite">
          {error && <p className="alert">{error}</p>}
          {notice && <p className="status ok">{notice}</p>}
        </div>
      </section>

      <div ref={resultsRef}>
        {session && <Results session={session} user={user} onSave={() => user && void save(session, user)} />}
      </div>
    </div>
  );
}
