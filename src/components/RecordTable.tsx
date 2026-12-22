import { formatTime, type VoiceRecord } from "../api";
import { METRICS, METRIC_KEYS } from "../metrics";

export default function RecordTable({ records, onDelete }: { records: VoiceRecord[]; onDelete: (record: VoiceRecord) => void }) {
  return (
    <div className="table-wrap" tabIndex={0} role="region" aria-label="분석 기록 표">
      <table>
        <thead>
          <tr>
            <th>일시</th>
            {METRIC_KEYS.map((key) => <th key={key}>{METRICS[key].label} ({METRICS[key].unit})</th>)}
            <th>문구</th>
            <th><span className="sr-only">삭제</span></th>
          </tr>
        </thead>
        <tbody>
          {[...records].reverse().map((r) => (
            <tr key={r.id}>
              <td>{formatTime(r.created_at)}</td>
              {METRIC_KEYS.map((key) => <td key={key}>{r[key].toFixed(METRICS[key].digits)}</td>)}
              <td className="wide">{r.passage}</td>
              <td><button type="button" className="link" onClick={() => onDelete(r)}>삭제</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
