import { useCallback, useEffect, useRef, useState } from "react";
import type { Analysis } from "./analysis/analyze";
import { api, type User } from "./api";
import { Icon, type IconName } from "./components/Icon";
import AccountPage from "./pages/AccountPage";
import AdminPage from "./pages/AdminPage";
import AnalyzePage from "./pages/AnalyzePage";
import FaqPage from "./pages/FaqPage";
import HistoryPage from "./pages/HistoryPage";

type Route = "analyze" | "history" | "faq" | "account" | "admin";
const ROUTES: { id: Route; label: string; icon: IconName }[] = [
  { id: "analyze", label: "음성 분석", icon: "mic" },
  { id: "history", label: "과거 기록", icon: "history" },
  { id: "faq", label: "지표 설명", icon: "book" },
  { id: "account", label: "계정", icon: "user" },
  { id: "admin", label: "관리자", icon: "gear" },
];

/** The latest analysis. Lives here so it survives moving between pages and logging in. */
export type Session = {
  analysis: Analysis;
  passage: string;
  wav: Uint8Array<ArrayBuffer>;
  time: number;
  saved: "no" | "saving" | "yes";
};

declare global {
  interface Window {
    voicegrapeSetScheme?: (mode: string) => void;
    voicegrapeScheme?: () => string;
  }
}

const readRoute = (): Route => ROUTES.find((r) => r.id === window.location.hash.replace(/^#\/?/, ""))?.id ?? "analyze";

function ThemeSelect({ className }: { className: string }) {
  const [mode, setMode] = useState(() => window.voicegrapeScheme?.() ?? "auto");
  return (
    <select
      className={className}
      aria-label="화면 테마"
      value={mode}
      onChange={(e) => {
        setMode(e.target.value);
        window.voicegrapeSetScheme?.(e.target.value);
      }}
    >
      <option value="auto">시스템</option>
      <option value="light">라이트</option>
      <option value="dark">다크</option>
    </select>
  );
}

export default function App() {
  const [route, setRoute] = useState<Route>(readRoute);
  const [menuOpen, setMenuOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const first = useRef(true);

  const refreshUser = useCallback(async () => {
    try {
      setUser((await api<{ user: User | null }>("GET", "/me")).user);
    } catch {
      setUser(null); // 서버에 닿지 않아도 분석은 게스트로 쓸 수 있다.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    void refreshUser();
    const onHash = () => {
      setRoute(readRoute());
      setMenuOpen(false);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [refreshUser]);

  const visible = ROUTES.filter((r) => r.id !== "admin" || user?.is_admin);
  const current = visible.find((r) => r.id === route) ?? visible[0];

  useEffect(() => {
    document.title = `${current.label} · VoiceGrape`;
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    mainRef.current?.focus({ preventScroll: true });
  }, [current.id]);

  const onUser = (next: User | null) => {
    setUser(next);
    // 다른 사람이 이어서 쓸 수 있으니 로그아웃하면 결과도 지운다.
    if (!next) setSession(null);
  };

  return (
    <>
      <a className="skip" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus(); }}>
        본문 바로가기
      </a>
      <div className="site-layout">
        <aside className={`sidebar${menuOpen ? " is-open" : ""}`}>
          <a className="brand" href="#/analyze">
            <img src="/icon.png" alt="" />
            <span>
              <span className="wordmark">VoiceGrape</span>
              <span className="wordmark-note">음성 포도</span>
            </span>
          </a>
          <ThemeSelect className="control mobile" />
          <button type="button" className="control menu-button" aria-label="메뉴" aria-expanded={menuOpen} aria-controls="navigation" onClick={() => setMenuOpen((v) => !v)}>
            <Icon name={menuOpen ? "close" : "menu"} />
          </button>
          <nav id="navigation" className="site-nav" aria-label="페이지 메뉴">
            {visible.map((r) => (
              <a key={r.id} href={`#/${r.id}`} aria-current={r.id === current.id ? "page" : undefined}>
                <Icon name={r.icon} />
                <span>{r.id === "account" ? (user ? user.name : "로그인") : r.label}</span>
              </a>
            ))}
          </nav>
          <div className="sidebar-note">
            <strong><Icon name="shield" size={17} />녹음은 기기 안에만</strong>
            음성은 브라우저에서 분석하고 서버로 보내지 않습니다. 로그인하면 분석 수치와 읽은 문구만 저장합니다.
          </div>
          <div className="sidebar-foot">
            <span>VoiceGrape v2.0</span>
            <a href="https://jisong.dev/">jisong.dev</a>
          </div>
        </aside>
        <div>
          <header className="topbar">
            <p className="path">
              <a href="https://jisong.dev/">jisong.dev</a>
              <span aria-hidden="true">/</span>
              <span>VoiceGrape</span>
              <span aria-hidden="true">/</span>
              <strong>{current.label}</strong>
            </p>
            <div className="topbar-actions">
              <ThemeSelect className="control" />
              <a href="https://github.com/jsbang01357/Voicegrape">GitHub<Icon name="open" size={16} /></a>
            </div>
          </header>
          <main id="main" ref={mainRef} className="content" tabIndex={-1}>
            {/* 녹음 중에 메뉴를 오가도 끊기지 않도록 늘 마운트해 둔다 */}
            <div hidden={current.id !== "analyze"}>
              <AnalyzePage user={user} session={session} setSession={setSession} setUser={setUser} />
            </div>
            {current.id === "history" && ready && <HistoryPage user={user} />}
            {current.id === "faq" && <FaqPage />}
            {current.id === "account" && ready && <AccountPage key={user?.id ?? 0} user={user} onUser={onUser} hasResult={session?.saved === "no"} />}
            {current.id === "admin" && user && <AdminPage self={user} />}
          </main>
        </div>
      </div>
    </>
  );
}
