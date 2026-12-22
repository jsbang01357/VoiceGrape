import { useState, type PointerEvent, type ReactNode } from "react";
import type { Analysis } from "../analysis/analyze";

const W = 420;
const H = 270;
const M = { top: 14, right: 14, bottom: 40, left: 42 };
const plotW = W - M.left - M.right;
const plotH = H - M.top - M.bottom;

type Axis = { low: number; high: number; ticks: number[]; label: string };
type Hover = { x: number; y: number; text: string } | null;

const px = (a: Axis, v: number) => M.left + ((v - a.low) / (a.high - a.low)) * plotW;
const py = (a: Axis, v: number) => M.top + plotH - ((v - a.low) / (a.high - a.low)) * plotH;

function ticks(low: number, high: number, count = 5): number[] {
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high + step * 1e-6; v += step) out.push(Number(v.toPrecision(10)));
  return out;
}

/** Frame, axes and a tooltip that follows the nearest mark to the pointer. */
function Plot(props: { x: Axis; y: Axis; label: string; marks: { x: number; y: number; text: string }[]; by?: "x" | "xy"; under?: ReactNode; children?: ReactNode }) {
  const { x, y, marks, by = "xy" } = props;
  const [hover, setHover] = useState<Hover>(null);
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const cx = ((event.clientX - box.left) / box.width) * W;
    const cy = ((event.clientY - box.top) / box.height) * H;
    let best: Hover = null;
    let distance = by === "x" ? Infinity : 24;
    for (const mark of marks) {
      const d = by === "x" ? Math.abs(mark.x - cx) : Math.hypot(mark.x - cx, mark.y - cy);
      if (d < distance) {
        distance = d;
        best = mark;
      }
    }
    setHover(best);
  };
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={props.label} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        {props.under}
        {y.ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={M.left} x2={W - M.right} y1={py(y, t)} y2={py(y, t)} />
            <text className="tick" x={M.left - 8} y={py(y, t) + 4} textAnchor="end">{t.toLocaleString()}</text>
          </g>
        ))}
        {x.ticks.map((t) => (
          <text key={t} className="tick" x={px(x, t)} y={H - M.bottom + 17} textAnchor="middle">{t.toLocaleString()}</text>
        ))}
        <line className="axis" x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} />
        <text className="tick" x={M.left + plotW / 2} y={H - 5} textAnchor="middle">{x.label}</text>
        {props.children}
        {hover && <circle className="hover-mark" cx={hover.x} cy={hover.y} r={6} />}
      </svg>
      {hover && (
        <div className="tooltip" style={{ left: `${Math.min(85, Math.max(15, (hover.x / W) * 100))}%`, top: `${(hover.y / H) * 100}%` }}>
          {hover.text}
        </div>
      )}
    </div>
  );
}

export function PitchChart({ analysis }: { analysis: Analysis }) {
  const x: Axis = { low: 0, high: analysis.duration, ticks: ticks(0, analysis.duration), label: "시간 (초)" };
  const y: Axis = { low: 50, high: 500, ticks: [100, 200, 300, 400, 500], label: "" };
  const marks = analysis.pitch.flatMap(({ t, f }) =>
    f !== null && f >= y.low && f <= y.high ? [{ x: px(x, t), y: py(y, f), text: `${t.toFixed(2)}초 · ${f.toFixed(1)} Hz` }] : [],
  );
  const zones = [
    { name: "저음", from: 50, to: 130 },
    { name: "중음", from: 130, to: 190 },
    { name: "고음", from: 190, to: 500 },
  ];
  return (
    <Plot
      x={x} y={y} marks={marks} by="x"
      label={`시간에 따른 피치. 평균 ${analysis.mean_pitch.toFixed(0)} Hz`}
      under={zones.map((z, i) => (
        <rect key={z.name} className={i === 1 ? "zone alt" : "zone"} x={M.left} width={plotW} y={py(y, z.to)} height={py(y, z.from) - py(y, z.to)} />
      ))}
    >
      {marks.map((m, i) => <circle key={i} className="dot" cx={m.x} cy={m.y} r={2} />)}
      {zones.map((z) => (
        <text key={z.name} className="zone-label" x={W - M.right - 4} y={py(y, z.to) + 15} textAnchor="end">{z.name}</text>
      ))}
    </Plot>
  );
}

const VOWELS = {
  female: [["이", 350, 2300], ["에", 550, 2000], ["아", 850, 1400], ["오", 500, 900], ["우", 400, 800]],
  male: [["이", 280, 2100], ["에", 450, 1800], ["아", 750, 1200], ["오", 400, 700], ["우", 300, 600]],
} as const;

export function FormantChart({ analysis }: { analysis: Analysis }) {
  // Both axes run backwards, as vowel charts do: front vowels left, close vowels on top.
  const x: Axis = { low: 3200, high: 400, ticks: [3000, 2500, 2000, 1500, 1000, 500], label: "F2 (Hz) · 혀의 앞뒤" };
  const y: Axis = { low: 1200, high: 150, ticks: [200, 400, 600, 800, 1000, 1200], label: "" };
  const marks = analysis.formants
    .filter((p) => p.f2 <= x.low && p.f2 >= x.high && p.f1 <= y.low && p.f1 >= y.high)
    .map((p) => ({ x: px(x, p.f2), y: py(y, p.f1), text: `F1 ${p.f1.toFixed(0)} · F2 ${p.f2.toFixed(0)} Hz` }));
  return (
    <Plot x={x} y={y} marks={marks} label={`모음 공간. 평균 F1 ${analysis.mean_f1.toFixed(0)}, F2 ${analysis.mean_f2.toFixed(0)} Hz`}>
      {marks.map((m, i) => <circle key={i} className="dot faint" cx={m.x} cy={m.y} r={2.6} />)}
      {VOWELS[analysis.female_ratio >= 50 ? "female" : "male"].map(([vowel, f1, f2]) => (
        <g key={vowel}>
          <ellipse className="vowel" cx={px(x, f2)} cy={py(y, f1)} rx={plotW / 28} ry={plotH / 10.5} />
          <text className="vowel-label" x={px(x, f2)} y={py(y, f1) + 5} textAnchor="middle">{vowel}</text>
        </g>
      ))}
    </Plot>
  );
}

export function TrendChart({ points, unit, digits, label }: { points: { time: string; value: number }[]; unit: string; digits: number; label: string }) {
  const values = points.map((p) => p.value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low) * 0.15 || Math.max(1, Math.abs(high) * 0.1);
  const y: Axis = { low: Math.max(0, low - pad), high: high + pad, ticks: [], label: "" };
  y.ticks = ticks(y.low, y.high, 4);
  const x: Axis = { low: 0, high: Math.max(1, points.length - 1), ticks: [], label: points.length > 1 ? `${points[0].time} → ${points[points.length - 1].time}` : points[0].time };
  const at = (i: number) => (points.length === 1 ? M.left + plotW / 2 : px(x, i));
  const marks = points.map((p, i) => ({ x: at(i), y: py(y, p.value), text: `${p.time} · ${p.value.toFixed(digits)} ${unit}` }));
  return (
    <Plot x={x} y={y} marks={marks} by="x" label={`${label} 변화`}>
      <polyline className="line" points={marks.map((m) => `${m.x},${m.y}`).join(" ")} />
      {marks.length <= 40 && marks.map((m, i) => <circle key={i} className="point" cx={m.x} cy={m.y} r={4} />)}
    </Plot>
  );
}

/** One metric on its own scale, with the average male and female voice marked. */
export function CompareStrip({ label, value, male, female }: { label: string; value: number; male: number; female: number }) {
  const pad = (female - male) * 0.9;
  const low = Math.min(male - pad, value);
  const high = Math.max(female + pad, value);
  const at = (v: number) => `${4 + ((v - low) / (high - low)) * 92}%`;
  return (
    <div className="strip">
      <div className="strip-head"><span>{label}</span><strong>{value.toFixed(0)} Hz</strong></div>
      <div className="strip-track">
        <i className="strip-ref" style={{ left: at(male) }} />
        <i className="strip-ref" style={{ left: at(female) }} />
        <i className="strip-me" style={{ left: at(value) }} />
      </div>
      <div className="strip-labels">
        <span style={{ left: at(male) }}>남성 평균 {male}</span>
        <span style={{ left: at(female) }}>여성 평균 {female}</span>
      </div>
    </div>
  );
}
