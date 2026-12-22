import { useEffect, useState } from "react";
import { summarize, tipsFor } from "../analysis/analyze";
import type { Session } from "../App";
import type { User } from "../api";
import { download } from "../audio";
import { CompareStrip, FormantChart, PitchChart } from "../components/charts";
import { Icon } from "../components/Icon";

function Meter({ label, value, score, note }: { label: string; value: string; score: number; note: string }) {
  return (
    <div className="meter">
      <div className="meter-head"><span>{label}</span><span>{value}</span></div>
      <div className="bar"><i style={{ width: `${score}%` }} /></div>
      <small>{note}</small>
    </div>
  );
}

const Help = () => <a className="no-print" href="#/faq">지표 설명</a>;

export default function Results({ session, user, onSave }: { session: Session; user: User | null; onSave: () => void }) {
  const { analysis: a, wav, saved } = session;
  const name = user?.name ?? "게스트";
  const time = new Date(session.time);
  const [audioUrl, setAudioUrl] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
    setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [wav]);
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${time.getFullYear()}${p(time.getMonth() + 1)}${p(time.getDate())}_${p(time.getHours())}${p(time.getMinutes())}`;
  const fileName = `${name.replace(/[\\/:*?"<>|]/g, "_")}_${stamp}`;

  function print() {
    const title = document.title;
    document.title = `VoiceGrape_${fileName}`; // PDF로 저장할 때 기본 파일 이름이 된다.
    window.addEventListener("afterprint", () => { document.title = title; }, { once: true });
    window.print();
  }

  return (
    <div className="stack">
      <header className="print-only">
        <h1>VoiceGrape 목소리 분석 리포트</h1>
        <p>{name} · {time.toLocaleString("ko-KR")}</p>
        <p>읽은 문구: {session.passage}</p>
      </header>

      <section className="panel panel-pad">
        <div className="section-head"><h2>오늘의 목소리 컨디션</h2><Help /></div>
        <div className="score">
          <div className="score-value">{a.condition_score.toFixed(1)}<small>점 · {a.condition_label}</small></div>
          <p>{summarize(name, a)}</p>
        </div>
        <ul className="tips">{tipsFor(a).map((tip) => <li key={tip}>{tip}</li>)}</ul>
        {audioUrl && <audio className="no-print" controls src={audioUrl} style={{ width: "100%", marginTop: "1rem" }} />}
      </section>

      <div className="grid-2">
        <section className="panel panel-pad">
          <div className="section-head"><h2>피치 (Hz)</h2><p>평균 {a.mean_pitch.toFixed(1)} Hz</p></div>
          <PitchChart analysis={a} />
        </section>
        <section className="panel panel-pad">
          <div className="section-head"><h2>모음 공간 (F1, Hz)</h2><p>평균 F1 {a.mean_f1.toFixed(0)} · F2 {a.mean_f2.toFixed(0)} Hz</p></div>
          <FormantChart analysis={a} />
          <p className="status">점선 원은 한국어 표준 모음의 위치입니다.</p>
        </section>
      </div>

      <div className="grid-2">
        <section className="panel panel-pad">
          <div className="section-head"><h2>톤과 성별 범주</h2><Help /></div>
          <Meter label="여성 범주" value={`${a.female_ratio.toFixed(1)}%`} score={a.female_ratio} note={`남성 범주 ${a.male_ratio.toFixed(1)}%. 피치와 포먼트가 평균 목소리와 얼마나 가까운지 본 값입니다.`} />
          <dl className="stats" style={{ marginTop: "1rem" }}>
            <div><dt>톤</dt><dd>{a.tone}</dd></div>
            <div><dt>예상 목소리 나이</dt><dd>만 {a.estimated_age}세</dd></div>
          </dl>
          <p style={{ marginTop: ".9rem" }}><strong>추천 노래방 키</strong><br />{a.karaoke}</p>
        </section>
        <section className="panel panel-pad">
          <div className="section-head"><h2>평균 목소리와 비교</h2></div>
          <CompareStrip label="피치" value={a.mean_pitch} male={120} female={210} />
          <CompareStrip label="F1" value={a.mean_f1} male={500} female={650} />
          <CompareStrip label="F2" value={a.mean_f2} male={1350} female={1800} />
        </section>
      </div>

      <section className="panel panel-pad">
        <div className="section-head"><h2>상세 지수</h2><Help /></div>
        <div className="grid-2">
          <div>
            <Meter label="선명도" value={a.clarity_label} score={a.clarity_score} note={`${a.clarity_score.toFixed(1)}점 · HNR ${a.mean_hnr.toFixed(2)} dB`} />
            <Meter label="발음 명료도" value={`${a.articulation_score.toFixed(1)}점`} score={a.articulation_score} note="모음의 포먼트가 퍼진 정도로 계산합니다." />
          </div>
          <div>
            <Meter label="지터 (떨림)" value={`${a.jitter.toFixed(3)}%`} score={a.jitter_score} note={`${a.jitter_score.toFixed(1)}점 · 기준 1.04% 이하`} />
            <Meter label="시머 (불안정성)" value={`${a.shimmer.toFixed(3)}%`} score={a.shimmer_score} note={`${a.shimmer_score.toFixed(1)}점 · 기준 3.81% 이하`} />
          </div>
        </div>
        <dl className="stats" style={{ marginTop: "1.1rem" }}>
          <div><dt>말하기 속도</dt><dd>{a.speech_rate.toFixed(2)} <small>음절/초 · {a.speed_label}</small></dd></div>
          <div><dt>녹음 길이</dt><dd>{a.duration.toFixed(1)} <small>초 · {a.sample_rate.toLocaleString()} Hz</small></dd></div>
        </dl>
      </section>

      <section className="panel panel-pad no-print">
        <div className="section-head">
          <h2>저장</h2>
          <p role="status">{saved === "yes" ? "과거 기록에 저장했습니다." : saved === "saving" ? "저장하는 중…" : ""}</p>
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          {saved === "no" && (user
            ? <button type="button" className="button" onClick={onSave}>과거 기록에 저장</button>
            : <a className="button" style={{ textDecoration: "none", color: "#fff" }} href="#/account">로그인하고 저장</a>)}
          <button type="button" className="button secondary" onClick={print}><Icon name="print" />PDF 리포트</button>
          <button type="button" className="button secondary" onClick={() => download(wav, "audio/wav", `${fileName}.wav`)}><Icon name="download" />녹음 파일 (WAV)</button>
        </div>
      </section>
    </div>
  );
}
