import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { BRAND_FILES, coachAsset, coachSrcSet, demoKeyForName, exerciseDemo, figureAsset, figurePoseForName, normalizeExerciseName, sceneAsset } from "../src/lib/brand-assets.ts";

test("normalization lowers case, folds ё and strips punctuation", () => {
  assert.equal(normalizeExerciseName("  Жим ЛЁЖА (штанга)! "), "жим лежа штанга");
  assert.equal(normalizeExerciseName("Push-Up"), "push up");
});

test("demo key matches names by synonyms, case and ё insensitive", () => {
  assert.equal(demoKeyForName("Приседания со штангой"), "squat");
  assert.equal(demoKeyForName("ПРИСЕД"), "squat");
  assert.equal(demoKeyForName("Отжимания от пола"), "pushup");
  assert.equal(demoKeyForName("Push-up"), "pushup");
  assert.equal(demoKeyForName("Планка"), "plank");
  assert.equal(demoKeyForName("Скручивания"), "crunch");
  assert.equal(demoKeyForName("Велосипед"), "bicycle");
  assert.equal(demoKeyForName("Выпады с гантелями"), "lunge");
  assert.equal(demoKeyForName("Ягодичный мост"), "glute-bridge");
  assert.equal(demoKeyForName("Hip thrust"), "glute-bridge");
  assert.equal(demoKeyForName("Подтягивания"), "pullup");
  assert.equal(demoKeyForName("Жим лёжа"), "bench-press");
  assert.equal(demoKeyForName("Жим штанги лёжа"), "bench-press");
  assert.equal(demoKeyForName("Тяга штанги в наклоне"), "bent-row");
  assert.equal(demoKeyForName("Армейский жим"), "overhead-press");
  assert.equal(demoKeyForName("Жим стоя"), "overhead-press");
  assert.equal(demoKeyForName("Берпи"), "burpee");
});

test("demo key does not match inside other words and unknown names give nothing", () => {
  assert.equal(demoKeyForName("Arrow"), undefined, "row must match a word start, not a substring");
  assert.equal(demoKeyForName("Разгибания ног"), undefined);
  assert.equal(demoKeyForName(""), undefined);
  assert.notEqual(demoKeyForName("Отжимания на брусьях"), "bench-press", "«жим» внутри «отжимания» is not a press");
});

test("without files every asset is undefined, so components draw placeholders and make no requests", () => {
  assert.equal(coachAsset("flex", 180, []), undefined);
  assert.equal(coachSrcSet("flex", []), undefined);
  assert.equal(figureAsset("rest", []), undefined);
  assert.equal(sceneAsset(false, []), undefined);
  assert.equal(exerciseDemo("Присед", []), undefined);
});

test("BRAND_FILES matches public/brand/manifest.json and the files on disk exactly", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../public/brand/manifest.json", import.meta.url), "utf8")) as { files: Record<string, { path: string; bytes: number }[]> };
  const listed = Object.values(manifest.files).flat();
  assert.deepEqual([...BRAND_FILES].sort(), listed.map((file) => file.path).sort());
  assert.equal(new Set(BRAND_FILES).size, BRAND_FILES.length, "no duplicates");
  for (const file of listed) {
    const stat = fs.statSync(new URL(`../public${file.path}`, import.meta.url));
    assert.equal(stat.size, file.bytes, file.path);
  }
});

test("real files: srcset for Kachary, video only for three demos, posters for the rest", () => {
  assert.equal(coachSrcSet("flex"), "/brand/coach/coach-flex@512.webp 512w, /brand/coach/coach-flex@1024.webp 1024w");
  assert.deepEqual(exerciseDemo("Приседания"), { key: "squat", webm: "/brand/demos/squat.webm", mp4: "/brand/demos/squat.mp4", poster: "/brand/demos/squat.webp" });
  assert.deepEqual(exerciseDemo("Планка"), { key: "plank", webm: undefined, mp4: undefined, poster: "/brand/demos/plank.webp" });
  assert.equal(sceneAsset(true), "/brand/scene/gym-wide.webp");
});

test("assets resolve once the file is listed in the map", () => {
  const files = ["/brand/coach/coach-flex@512.webp", "/brand/figure/figure-rest.webp", "/brand/scene/gym.webp", "/brand/demos/squat.mp4", "/brand/demos/squat.webp"];
  assert.equal(coachAsset("flex", 120, files), "/brand/coach/coach-flex@512.webp");
  assert.equal(coachAsset("flex", 400, files), "/brand/coach/coach-flex@512.webp", "falls back to the other size");
  assert.equal(coachAsset("wave", 120, files), undefined);
  assert.equal(figureAsset("rest", files), "/brand/figure/figure-rest.webp");
  assert.equal(sceneAsset(true, files), "/brand/scene/gym.webp", "wide falls back to portrait");
  assert.deepEqual(exerciseDemo("Приседания", files), { key: "squat", webm: undefined, mp4: "/brand/demos/squat.mp4", poster: "/brand/demos/squat.webp" });
  assert.deepEqual(exerciseDemo("Планка", ["/brand/demos/plank.webp"]), { key: "plank", webm: undefined, mp4: undefined, poster: "/brand/demos/plank.webp" }, "without video the poster is shown");
});

test("figure pose follows the exercise when a matching pose exists", () => {
  assert.equal(figurePoseForName("Приседания"), "squat");
  assert.equal(figurePoseForName("Отжимания"), "pushup");
  assert.equal(figurePoseForName("Скручивания"), "crunch");
  assert.equal(figurePoseForName("Жим лёжа"), undefined);
});
