import { useState, type FormEvent } from "react";
import { api, formatTime, messageOf, type User } from "../api";
import { leagueOf } from "../league";

type Fields = Record<string, string>;

/** Collects the form's fields, runs the action and shows its error or success message. */
function Form({ fields, submit, danger, action }: {
  fields: { name: string; label: string; type?: string; autoComplete: string; minLength?: number; maxLength?: number }[];
  submit: string;
  danger?: boolean;
  action: (values: Fields) => Promise<string | void>;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setStatus(null);
    try {
      const message = await action(Object.fromEntries(new FormData(form)) as Fields);
      if (message) {
        setStatus({ ok: true, text: message });
        form.reset();
      }
    } catch (e) {
      setStatus({ ok: false, text: messageOf(e) });
    }
    setBusy(false);
  }
  return (
    <form className="form" onSubmit={onSubmit}>
      {fields.map(({ label, type = "password", ...field }) => (
        <label key={field.name} className="field">{label}<input className="text" required type={type} {...field} /></label>
      ))}
      <button className={`button${danger ? " danger" : ""}`} disabled={busy}>{submit}</button>
      <div aria-live="polite">{status && <p className={`status ${status.ok ? "ok" : "error"}`}>{status.text}</p>}</div>
    </form>
  );
}

const newPassword = { autoComplete: "new-password", minLength: 8, maxLength: 128 };
function mustMatch(a: string, b: string) {
  if (a !== b) throw new Error("비밀번호가 서로 다릅니다.");
}

export default function AccountPage({ user, onUser, hasResult }: { user: User | null; onUser: (user: User | null) => void; hasResult: boolean }) {
  const [signup, setSignup] = useState(false);

  async function enter(path: "/login" | "/signup", { name, password }: Fields) {
    const data = await api<{ user: User }>("POST", path, { name, password });
    onUser(data.user);
    if (hasResult) window.location.hash = "#/analyze";
  }

  if (!user) {
    const nameField = { name: "name", label: "이름", type: "text", autoComplete: "username", maxLength: 30 };
    return (
      <div className="stack">
        <div className="page-heading"><h1>{signup ? "회원가입" : "로그인"}</h1></div>
        <p className="page-lead">
          {hasResult ? "로그인하면 방금 분석한 결과를 저장할 수 있습니다." : "분석은 로그인 없이도 쓸 수 있습니다. 로그인하면 기록이 저장됩니다."}
        </p>
        <section className="panel panel-pad">
          {signup ? (
            <Form
              key="signup" submit="계정 만들기"
              fields={[nameField, { name: "password", label: "비밀번호 (8자 이상)", ...newPassword }, { name: "confirm", label: "비밀번호 확인", ...newPassword }]}
              action={async (v) => { mustMatch(v.password, v.confirm); await enter("/signup", v); }}
            />
          ) : (
            <Form
              key="login" submit="로그인"
              fields={[nameField, { name: "password", label: "비밀번호", autoComplete: "current-password" }]}
              action={(v) => enter("/login", v)}
            />
          )}
          <p style={{ marginTop: "1rem" }}>
            <button type="button" className="link" onClick={() => setSignup(!signup)}>{signup ? "이미 계정이 있습니다" : "회원가입"}</button>
          </p>
          <p className="status" style={{ marginTop: ".6rem" }}>
            이름은 로그인에만 쓰입니다. 비밀번호를 잊으면 <a href="mailto:jsbang01357@gmail.com">관리자</a>에게 재설정을 요청해 주세요.
          </p>
        </section>
      </div>
    );
  }

  const league = leagueOf(user.analysis_count);
  return (
    <div className="stack">
      <div className="section-head">
        <div className="page-heading"><h1>{user.name}</h1></div>
        <button type="button" className="button secondary" onClick={() => api("POST", "/logout").then(() => onUser(null), (e) => window.alert(messageOf(e)))}>로그아웃</button>
      </div>
      <section className="panel panel-pad league">
        <div className="meter-head"><span>{league.name} 등급</span><span>분석 {user.analysis_count}회</span></div>
        <div className="bar"><i style={{ width: `${league.progress * 100}%` }} /></div>
        <p className="status">{league.next ? `${league.next}까지 ${league.remaining}회` : "최고 등급입니다."} · 가입 {formatTime(user.created_at)}</p>
      </section>
      <section className="panel panel-pad">
        <div className="section-head"><h2>비밀번호 변경</h2></div>
        <Form
          submit="변경"
          fields={[
            { name: "current", label: "현재 비밀번호", autoComplete: "current-password" },
            { name: "next", label: "새 비밀번호 (8자 이상)", ...newPassword },
            { name: "confirm", label: "새 비밀번호 확인", ...newPassword },
          ]}
          action={async (v) => {
            mustMatch(v.next, v.confirm);
            await api("POST", "/me/password", { current: v.current, next: v.next });
            return "비밀번호를 바꿨습니다. 다른 기기에서는 로그아웃됩니다.";
          }}
        />
      </section>
      <details className="block">
        <summary>계정 삭제</summary>
        <div className="block-body pad stack">
          <p>모든 분석 기록과 즐겨찾기가 함께 삭제되며 되돌릴 수 없습니다.</p>
          <Form
            submit="계정과 기록 모두 삭제" danger
            fields={[{ name: "password", label: "비밀번호", autoComplete: "current-password" }]}
            action={async (v) => {
              if (!window.confirm("정말 계정을 삭제할까요? 되돌릴 수 없습니다.")) return;
              await api("POST", "/me/delete", { password: v.password });
              onUser(null);
            }}
          />
        </div>
      </details>
    </div>
  );
}
