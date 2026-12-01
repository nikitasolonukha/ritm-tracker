import assert from "node:assert/strict";
import test from "node:test";
import { BODY_MAP, groupsOnSide } from "../src/lib/body-map.ts";
import { MUSCLE_GROUPS } from "../src/lib/xray.ts";

const points = (side: "front" | "back") => BODY_MAP[side].flatMap((shape) => shape.points.split(" ").map((pair) => pair.split(",").map(Number) as [number, number]));

test("both views share the 100×200 viewBox and have the same height", () => {
  for (const side of ["front", "back"] as const) {
    const all = points(side);
    assert.ok(all.every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 200), side);
    const ys = all.map(([, y]) => y);
    assert.ok(Math.abs(Math.min(...ys) - 5) < 0.2 && Math.abs(Math.max(...ys) - 195) < 0.2, `${side} height`);
    const xs = all.map(([x]) => x);
    assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - 50) < 0.2, `${side} centred`);
  }
});

test("muscles sit on the side where they are: quads in front, hamstrings and glutes behind", () => {
  const front = groupsOnSide("front");
  const back = groupsOnSide("back");
  assert.ok(front.has("quads") && !back.has("quads"));
  assert.ok(back.has("hamstrings") && back.has("glutes") && !front.has("glutes"));
  assert.ok(front.has("chest") && front.has("abs") && front.has("biceps"));
  assert.ok(back.has("back") && back.has("triceps"));
  for (const group of MUSCLE_GROUPS.filter((item) => item !== "other")) assert.ok(front.has(group) || back.has(group), group);
});

test("left and right sides come in pairs", () => {
  for (const side of ["front", "back"] as const) {
    const counts = new Map<string, number>();
    for (const shape of BODY_MAP[side]) if (shape.group && shape.part !== "left-soleus" && shape.part !== "right-soleus") counts.set(shape.part, (counts.get(shape.part) ?? 0) + 1);
    for (const [part, count] of counts) assert.equal(count % 2, 0, `${side} ${part}`);
  }
});

test("muscle outlines are drawn with rounded corners that stay inside the source polygon", async () => {
  const { roundedPath } = await import("../src/lib/body-shape.ts");
  const d = roundedPath("0,0 10,0 10,10 0,10");
  assert.match(d, /^M/);
  assert.equal((d.match(/Q/g) ?? []).length, 4);
  assert.match(d, /Z$/);
  const numbers = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  assert.ok(numbers.every((value) => value >= 0 && value <= 10));
  for (const shape of BODY_MAP.front) assert.ok(roundedPath(shape.points).length > 0, shape.part);
});
