import assert from "node:assert/strict";
import test from "node:test";
import { BRAND_FILES, coachAsset, demoKeyForName, exerciseDemo, figureAsset, figurePoseForName, normalizeExerciseName, sceneAsset } from "../src/lib/brand-assets.ts";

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
  assert.deepEqual(BRAND_FILES, []);
  assert.equal(coachAsset("flex"), undefined);
  assert.equal(figureAsset("rest"), undefined);
  assert.equal(sceneAsset(), undefined);
  assert.equal(exerciseDemo("Присед"), undefined);
});

test("assets resolve once the file is listed in the map", () => {
  const files = ["/brand/coach/coach-flex@512.webp", "/brand/figure/figure-rest.webp", "/brand/scene/gym.webp", "/brand/demos/squat.mp4", "/brand/demos/squat.webp"];
  assert.equal(coachAsset("flex", 120, files), "/brand/coach/coach-flex@512.webp");
  assert.equal(coachAsset("flex", 400, files), "/brand/coach/coach-flex@512.webp", "falls back to the other size");
  assert.equal(coachAsset("wave", 120, files), undefined);
  assert.equal(figureAsset("rest", files), "/brand/figure/figure-rest.webp");
  assert.equal(sceneAsset(true, files), "/brand/scene/gym.webp", "wide falls back to portrait");
  assert.deepEqual(exerciseDemo("Приседания", files), { key: "squat", webm: undefined, mp4: "/brand/demos/squat.mp4", poster: "/brand/demos/squat.webp" });
  assert.equal(exerciseDemo("Планка", ["/brand/demos/plank.webp"]), undefined, "a poster alone is not a demo");
});

test("figure pose follows the exercise when a matching pose exists", () => {
  assert.equal(figurePoseForName("Приседания"), "squat");
  assert.equal(figurePoseForName("Отжимания"), "pushup");
  assert.equal(figurePoseForName("Скручивания"), "crunch");
  assert.equal(figurePoseForName("Жим лёжа"), undefined);
});
