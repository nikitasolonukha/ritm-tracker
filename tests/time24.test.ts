import assert from "node:assert/strict";
import test from "node:test";
import { maskTime } from "../src/lib/time24.ts";

test("time mask keeps 24-hour HH:MM whatever the browser locale", () => {
  assert.deepEqual(maskTime("1930"), { text: "19:30", value: "19:30" });
  assert.deepEqual(maskTime("08:30"), { text: "08:30", value: "08:30" });
  assert.deepEqual(maskTime("9:05"), { text: "09:05", value: "09:05" });
  assert.deepEqual(maskTime("19"), { text: "19", value: null });
  assert.deepEqual(maskTime("193"), { text: "19:3", value: null });
  assert.deepEqual(maskTime("2460"), { text: "24:60", value: null });
  assert.deepEqual(maskTime("7:30 PM"), { text: "07:30", value: "07:30" });
  assert.deepEqual(maskTime("23:59:59"), { text: "23:59", value: "23:59" });
});
