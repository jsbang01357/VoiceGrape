export const LEAGUES = [
  { name: "새싹", from: 0 },
  { name: "브론즈", from: 5 },
  { name: "실버", from: 20 },
  { name: "골드", from: 50 },
  { name: "다이아몬드", from: 100 },
] as const;

export function leagueOf(count: number) {
  const index = LEAGUES.findLastIndex((l) => count >= l.from);
  const current = LEAGUES[Math.max(0, index)];
  const next = LEAGUES[index + 1];
  return {
    name: current.name,
    next: next?.name ?? null,
    remaining: next ? next.from - count : 0,
    progress: next ? (count - current.from) / (next.from - current.from) : 1,
  };
}
