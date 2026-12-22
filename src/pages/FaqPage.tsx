const ITEMS: { title: string; lead: string; points: string[] }[] = [
  { title: "피치 (Pitch, F0)", lead: "목소리의 높낮이를 결정하는 기본 주파수입니다.", points: ["성대가 1초에 몇 번 진동하는지를 Hz로 나타냅니다.", "일반적으로 성인 남성은 80~160Hz, 성인 여성은 150~250Hz입니다."] },
  { title: "포먼트 (F1, F2)", lead: "목소리의 음색과 발음을 결정하는 공명 주파수입니다.", points: ["F1은 입을 벌린 정도와 관련이 있어, 크게 벌릴수록 높아집니다.", "F2는 혀의 앞뒤 위치와 관련이 있어, 혀가 앞으로 올수록 높아집니다.", "두 값의 조합으로 아, 이, 우, 에, 오 같은 모음을 구분해 듣습니다."] },
  { title: "지터 (Jitter)", lead: "목소리의 떨림, 곧 주파수가 흔들리는 정도입니다.", points: ["성대 진동이 얼마나 규칙적인지 측정합니다.", "낮을수록 안정적이며 1.04% 이하를 정상 범위로 봅니다.", "피로하거나 성대 질환이 있으면 높아질 수 있습니다."] },
  { title: "시머 (Shimmer)", lead: "목소리의 불안정성, 곧 진폭이 흔들리는 정도입니다.", points: ["목소리 크기가 매 순간 얼마나 일정한지 측정합니다.", "높으면 거칠거나 쉰 소리로 들릴 수 있으며 3.81% 이하를 정상 범위로 봅니다."] },
  { title: "선명도 (HNR)", lead: "목소리의 배음과 잡음의 비율입니다.", points: ["높을수록 잡음이 적고 맑은 목소리입니다.", "보통 12dB 이상이면 건강한 상태로 봅니다."] },
  { title: "발음 명료도", lead: "모음 발음이 얼마나 뚜렷한지 나타내는 점수입니다.", points: ["발음한 모음들의 포먼트가 얼마나 넓게 퍼졌는지로 계산합니다.", "입을 크게 벌리고 혀를 정확한 위치에 둘수록 높아집니다."] },
  { title: "내 목소리는 어디에 저장되나요?", lead: "녹음은 서버로 보내지 않습니다.", points: ["분석은 모두 브라우저 안에서 하고, 페이지를 닫으면 녹음은 사라집니다.", "로그인한 경우에만 분석 수치와 읽은 문구를 저장합니다.", "계정 메뉴에서 언제든 모든 기록과 함께 계정을 삭제할 수 있습니다."] },
];

export default function FaqPage() {
  return (
    <div className="prose" style={{ maxWidth: "48em" }}>
      <div className="page-heading"><h1>지표 설명</h1></div>
      <p className="page-lead">결과는 참고용이며 의학적 진단이 아닙니다. 쉰 목소리가 2주 넘게 이어지면 이비인후과 진료를 받아 보세요.</p>
      {ITEMS.map((item, i) => (
        <details key={item.title} className="block" open={i === 0}>
          <summary>{item.title}</summary>
          <div className="block-body pad">
            <p><strong>{item.lead}</strong></p>
            <ul>{item.points.map((point) => <li key={point}>{point}</li>)}</ul>
          </div>
        </details>
      ))}
    </div>
  );
}
