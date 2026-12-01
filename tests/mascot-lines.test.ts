import assert from "node:assert/strict";
import test from "node:test";
import { MASCOT_LINES, mascotLine, splitAccent } from "../src/lib/mascot-lines.ts";

test("the line of the day is deterministic for a date and context", () => {
  assert.equal(mascotLine("today", "2026-12-01"), mascotLine("today", "2026-12-01"));
  assert.ok(MASCOT_LINES.today.includes(mascotLine("today", "2026-12-01")));
  const days = Array.from({ length: 30 }, (_, index) => mascotLine("today", `2026-11-${String(index + 1).padStart(2, "0")}`));
  assert.ok(new Set(days).size > 1, "different days give different lines");
});

test("variables are substituted and unknown placeholders stay visible", () => {
  const line = mascotLine("streak", "2026-12-01", { n: 7 });
  assert.match(line, /7/);
  assert.doesNotMatch(line, /\{n\}/);
  assert.match(mascotLine("streak", "2026-12-01"), /\{n\}/);
});

test("accent markup splits into plain and highlighted parts", () => {
  assert.deepEqual(splitAccent("НУ ЧТО, *СТРОГО*?"), [{ text: "НУ ЧТО, ", accent: false }, { text: "СТРОГО", accent: true }, { text: "?", accent: false }]);
  assert.deepEqual(splitAccent("*7* ПОДРЯД"), [{ text: "7", accent: true }, { text: " ПОДРЯД", accent: false }]);
  assert.deepEqual(splitAccent("БЕЗ АКЦЕНТА"), [{ text: "БЕЗ АКЦЕНТА", accent: false }]);
  assert.deepEqual(splitAccent("ОДНА * ЗВЁЗДОЧКА"), [{ text: "ОДНА * ЗВЁЗДОЧКА", accent: false }]);
});

test("lines contain no medical or body-weight wording", () => {
  const all = Object.values(MASCOT_LINES).flat().join(" ").toLowerCase();
  for (const word of ["травм", "здоров", "похуд", "вес тела", "диет", "лечен"]) assert.ok(!all.includes(word), word);
});
