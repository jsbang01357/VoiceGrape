import { useCallback, useEffect, useState } from "react";
import { api, formatTime, messageOf, type AdminUser, type User, type VoiceRecord } from "../api";
import RecordTable from "../components/RecordTable";
import { LEAGUES, leagueOf } from "../league";

const SORTS = {
  name: { label: "이름순", compare: (a: AdminUser, b: AdminUser) => a.name.localeCompare(b.name, "ko") },
  created: { label: "최근 가입순", compare: (a: AdminUser, b: AdminUser) => b.created_at - a.created_at },
  login: { label: "최근 접속순", compare: (a: AdminUser, b: AdminUser) => (b.last_login_at ?? 0) - (a.last_login_at ?? 0) },
};

export default function AdminPage({ self }: { self: User }) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [sort, setSort] = useState<keyof typeof SORTS>("name");
  const [selectedId, setSelectedId] = useState(0);
  const [records, setRecords] = useState<VoiceRecord[]>([]);
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const selected = users.find((u) => u.id === selectedId);

  const load = useCallback(async () => {
    setUsers((await api<{ users: AdminUser[] }>("GET", "/admin/users")).users);
    if (selectedId) setRecords((await api<{ records: VoiceRecord[] }>("GET", `/admin/users/${selectedId}/records`)).records);
  }, [selectedId]);

  useEffect(() => {
    setRecords([]);
    setPassword("");
    load().catch((e) => setStatus({ ok: false, text: messageOf(e) }));
  }, [load]);

  async function act(done: string, action: () => Promise<unknown>) {
    setStatus(null);
    try {
      await action();
      await load();
      setStatus({ ok: true, text: done });
    } catch (e) {
      setStatus({ ok: false, text: messageOf(e) });
    }
  }

  return (
    <div className="stack">
      <div className="page-heading"><h1>관리자</h1></div>
      <div aria-live="polite">{status && <p className={`status ${status.ok ? "ok" : "error"}`}>{status.text}</p>}</div>
      <section className="panel panel-pad">
        <div className="section-head">
          <h2>사용자 {users.length}명</h2>
          <select className="control" aria-label="정렬" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}>
            {Object.entries(SORTS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
          </select>
        </div>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="사용자 표">
          <table>
            <thead><tr><th>이름</th><th>등급</th><th>분석 횟수</th><th>저장된 기록</th><th>평균 피치 (Hz)</th><th>가입</th><th>마지막 로그인</th></tr></thead>
            <tbody>
              {[...users].sort(SORTS[sort].compare).map((u) => (
                <tr key={u.id}>
                  <td><button type="button" className="link" aria-pressed={u.id === selectedId} onClick={() => setSelectedId(u.id)}>{u.name}</button></td>
                  <td>{leagueOf(u.analysis_count).name}</td>
                  <td>{u.analysis_count}</td>
                  <td>{u.record_count}</td>
                  <td>{u.mean_pitch?.toFixed(1) ?? "–"}</td>
                  <td>{formatTime(u.created_at)}</td>
                  <td>{u.last_login_at ? formatTime(u.last_login_at) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {selected && (
        <section className="panel panel-pad stack">
          <div className="section-head"><h2>{selected.name}</h2></div>
          <div className="actions">
            <select className="control" aria-label="등급 조정" value={leagueOf(selected.analysis_count).name} onChange={(e) => {
              const league = LEAGUES.find((l) => l.name === e.target.value)!;
              void act(`${league.name} 등급으로 조정했습니다.`, () => api("POST", `/admin/users/${selected.id}/count`, { count: league.from }));
            }}>
              {LEAGUES.map((l) => <option key={l.name} value={l.name}>{l.name} 등급 ({l.from}회~)</option>)}
            </select>
            {selected.id !== self.id && (
              <form className="actions" style={{ marginTop: 0 }} onSubmit={(e) => {
                e.preventDefault();
                void act("비밀번호를 재설정했습니다.", () => api("POST", `/admin/users/${selected.id}/password`, { password })).then(() => setPassword(""));
              }}>
                <input className="text" style={{ width: "14rem" }} type="password" autoComplete="new-password" aria-label="새 비밀번호" placeholder="새 비밀번호 (8자 이상)" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
                <button className="button secondary">비밀번호 재설정</button>
              </form>
            )}
            <button type="button" className="button danger" onClick={() => {
              if (window.confirm(`${selected.name}님의 기록과 즐겨찾기를 모두 삭제할까요? 되돌릴 수 없습니다.`))
                void act("데이터를 초기화했습니다.", () => api("POST", `/admin/users/${selected.id}/reset`));
            }}>데이터 초기화</button>
          </div>
          {records.length ? (
            <RecordTable records={records} onDelete={(r) => {
              if (window.confirm(`${formatTime(r.created_at)} 기록을 삭제할까요?`)) void act("기록을 삭제했습니다.", () => api("DELETE", `/admin/records/${r.id}`));
            }} />
          ) : <p className="muted">저장된 기록이 없습니다.</p>}
        </section>
      )}
    </div>
  );
}
