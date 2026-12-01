import assert from "node:assert/strict";
import test from "node:test";
import { BRAND, buildMilestoneStoryModel, SHARE_CARD_SIZE, SHARE_STORY_SIZE, storyFileName } from "../src/lib/share-card.ts";

test("story is 9:16 next to the existing 4:5 card", () => {
  assert.deepEqual(SHARE_STORY_SIZE, { width: 1080, height: 1920 });
  assert.deepEqual(SHARE_CARD_SIZE, { width: 1080, height: 1350 });
});

test("milestone story model uses only the recorded streak and Russian plural forms", () => {
  assert.deepEqual(buildMilestoneStoryModel(7, 12, "2026-12-01"), { days: 7, dayWord: "дней", dateText: buildMilestoneStoryModel(7, 12, "2026-12-01").dateText, best: 12 });
  assert.equal(buildMilestoneStoryModel(3, 0, "2026-12-01").dayWord, "дня");
  assert.equal(buildMilestoneStoryModel(100, 40, "2026-12-01").best, 100, "the best streak is never below the current one");
  assert.equal(buildMilestoneStoryModel(21, 21, "2026-12-01").dayWord, "день");
});

test("story files are named by kind and date", () => {
  assert.equal(storyFileName("workout", "2026-12-01"), "ritm-story-2026-12-01.png");
  assert.equal(storyFileName("streak", "2026-12-01"), "ritm-streak-2026-12-01.png");
});

test("canvas colours are the kacharium palette, no orange", () => {
  assert.equal(BRAND.accent, "#ffc72c");
  assert.equal(BRAND.bg, "#0e1118");
  assert.ok(!Object.values(BRAND).some((value) => /ff6b2c|255, ?107, ?44/i.test(value)));
});
