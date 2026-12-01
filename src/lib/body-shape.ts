/**
 * Скруглённый контур мышцы для «Рентгена»: углы полигона заменяются квадратичными кривыми,
 * прямые участки остаются. Форма не выходит за исходный полигон, поэтому зазоры между мышцами сохраняются.
 * `ratio` — какая доля каждого ребра уходит на скругление с каждой стороны угла (0…0.5).
 */
const cache = new Map<string, string>();

export function roundedPath(points: string, ratio = 0.3): string {
  const key = `${ratio}|${points}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const pts = points.trim().split(/\s+/).map((pair) => pair.split(",").map(Number) as [number, number]);
  if (pts.length < 3) return "";
  const lerp = (a: [number, number], b: [number, number], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const f = (value: number) => Number(value.toFixed(2));
  const n = pts.length;
  const parts: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = pts[(i - 1 + n) % n];
    const point = pts[i];
    const next = pts[(i + 1) % n];
    const [ax, ay] = lerp(point, prev, ratio);
    const [bx, by] = lerp(point, next, ratio);
    parts.push(`${i === 0 ? "M" : "L"}${f(ax)} ${f(ay)}Q${f(point[0])} ${f(point[1])} ${f(bx)} ${f(by)}`);
  }
  const d = `${parts.join("")}Z`;
  cache.set(key, d);
  return d;
}
