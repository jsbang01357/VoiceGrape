import { useEffect, useState } from "react";
import { api, formatTime, messageOf, type User, type VoiceRecord } from "../api";
import { download } from "../audio";
import { TrendChart } from "../components/charts";
import { Icon } from "../components/Icon";
import RecordTable from "../components/RecordTable";
import { METRICS, METRIC_KEYS, type MetricKey } from "../metrics";

const PERIODS = [["전체", 0], ["최근 1주일", 7], ["최근 1개월", 30]] as const;

/** Excel reads a leading =, +, - or @ as a formula. */
const cell = (value: string | number) => {
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value);
  return `"${text.replaceAll('"', '""')}"`;
};

export default function HistoryPage({ user }: { user: User | null }) {
  const [records, setRecords] = useState<VoiceRecord[] | null>(null);
  const [error, setError] = useState("");
  const [days, setDays] = useState(0);
  const [metric, setMetric] = useState<MetricKey>("condition_score");

  useEffect(() => {
    setRecords(null);
    if (!user) return;
    api<{ records: VoiceRecord[] }>("GET", "/records").then((d) => setRecords(d.records), (e) => setError(messageOf(e)));
  }, [user?.id]);

  const heading = <div className="page-heading"><h1>과거 기록</h1></div>;
  if (!user) return <>{heading}<p className="page-lead"><a href="#/account">로그인</a>하면 분석 기록이 저장되고 변화 추이를 볼 수 있습니다.</p></>;
  if (error && !records) return <>{heading}<p className="alert">{error}</p></>;
  if (!records) return <>{heading}<p className="page-lead" role="status">불러오는 중…</p></>;
  if (!records.length) return <>{heading}<p className="page-lead">아직 저장된 기록이 없습니다. <a href="#/analyze">첫 분석을 시작해 보세요.</a></p></>;

  const shown = days ? records.filter((r) => r.created_at >= Date.now() / 1000 - days * 86400) : records;
  const info = METRICS[metric];

  async function remove(record: VoiceRecord) {
    if (!window.confirm(`${formatTime(record.created_at)} 기록을 삭제할까요? 되돌릴 수 없습니다.`)) return;
    try {
      await api("DELETE", `/records/${record.id}`);
      setRecords((list) => list!.filter((r) => r.id !== record.id));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function exportCsv() {
    const rows = [
      ["일시", ...METRIC_KEYS.map((key) => `${METRICS[key].label} (${METRICS[key].unit})`), "문구"],
      ...shown.map((r) => [formatTime(r.created_at), ...METRIC_KEYS.map((key) => r[key]), r.passage]),
    ];
    // BOM이 있어야 엑셀이 한글을 제대로 읽는다.
    download(`\uFEFF${rows.map((row) => row.map(cell).join(",")).join("\r\n")}`, "text/csv;charset=utf-8", "voicegrape_history.csv");
  }

  return (
    <div className="stack">
      {heading}
      {error && <p className="alert">{error}</p>}
      <div className="samples">
        <select className="control" aria-label="지표" value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)}>
          {METRIC_KEYS.map((key) => <option key={key} value={key}>{METRICS[key].label}</option>)}
        </select>
        <select className="control" aria-label="조회 기간" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {PERIODS.map(([label, value]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      {shown.length === 0 ? <p>이 기간에는 기록이 없습니다.</p> : (
        <>
          <section className="panel panel-pad">
            <div className="section-head"><h2>{info.label} ({info.unit})</h2><p>기록 {shown.length}개</p></div>
            <TrendChart label={info.label} unit={info.unit} digits={info.digits} points={shown.map((r) => ({ time: formatTime(r.created_at), value: r[metric] }))} />
          </section>
          <section className="panel panel-pad">
            <div className="section-head">
              <h2>상세 기록</h2>
              <button type="button" className="button secondary" onClick={exportCsv}><Icon name="download" />엑셀용 CSV</button>
            </div>
            <RecordTable records={shown} onDelete={remove} />
          </section>
        </>
      )}
    </div>
  );
}
