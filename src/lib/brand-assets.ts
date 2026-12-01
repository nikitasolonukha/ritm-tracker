/**
 * Единая карта ассетов бренда kacharium (`public/brand/`).
 *
 * Чтобы добавить рендер: положить файл с именем из `public/brand/README.md`, вписать его в `public/brand/manifest.json`
 * и добавить путь в `BRAND_FILES` (тест сверяет список с манифестом и диском).
 * Пока пути нет в списке, функции возвращают `undefined`, а компоненты рисуют SVG-плейсхолдер —
 * без запросов к серверу, без 404 и битых картинок.
 */

export type CoachPose = "flex" | "point" | "record" | "crossed" | "wave" | "thumbs";
export type FigurePose = "squat" | "pushup" | "crunch" | "rest" | "skip" | "empty" | "cheer";
export type DemoKey = "squat" | "pushup" | "plank" | "crunch" | "bicycle" | "lunge" | "glute-bridge" | "pullup" | "bench-press" | "bent-row" | "overhead-press" | "burpee";

export const COACH_POSES: readonly CoachPose[] = ["flex", "point", "record", "crossed", "wave", "thumbs"];
export const FIGURE_POSES: readonly FigurePose[] = ["squat", "pushup", "crunch", "rest", "skip", "empty", "cheer"];

/** Положенные файлы — строго как в `public/brand/manifest.json`. Видео есть только у squat, pushup, crunch. */
export const BRAND_FILES: readonly string[] = [
  ...(["crossed", "flex", "point", "record", "thumbs", "wave"] as const).flatMap((pose) => [`/brand/coach/coach-${pose}@512.webp`, `/brand/coach/coach-${pose}@1024.webp`]),
  ...(["squat", "pushup", "crunch", "rest", "skip", "empty", "cheer"] as const).map((pose) => `/brand/figure/figure-${pose}.webp`),
  ...(["squat", "pushup", "plank", "crunch", "bicycle", "lunge", "glute-bridge", "pullup", "bench-press", "bent-row", "overhead-press", "burpee"] as const).map((key) => `/brand/demos/${key}.webp`),
  ...(["squat", "pushup", "crunch"] as const).flatMap((key) => [`/brand/demos/${key}.webm`, `/brand/demos/${key}.mp4`]),
  "/brand/scene/gym.webp",
  "/brand/scene/gym-wide.webp",
];

const has = (path: string, files: readonly string[]) => files.includes(path);

/** Качарий: 512 для размеров до 256 px, 1024 — крупнее. */
export function coachAsset(pose: CoachPose, size = 240, files: readonly string[] = BRAND_FILES): string | undefined {
  const scale = size > 256 ? 1024 : 512;
  const exact = `/brand/coach/coach-${pose}@${scale}.webp`;
  if (has(exact, files)) return exact;
  const other = `/brand/coach/coach-${pose}@${scale === 512 ? 1024 : 512}.webp`;
  return has(other, files) ? other : undefined;
}

export function figureAsset(pose: FigurePose, files: readonly string[] = BRAND_FILES): string | undefined {
  const path = `/brand/figure/figure-${pose}.webp`;
  return has(path, files) ? path : undefined;
}

export function sceneAsset(wide = false, files: readonly string[] = BRAND_FILES): string | undefined {
  const path = wide ? "/brand/scene/gym-wide.webp" : "/brand/scene/gym.webp";
  if (has(path, files)) return path;
  return wide && has("/brand/scene/gym.webp", files) ? "/brand/scene/gym.webp" : undefined;
}

/** Синонимы названий упражнений (из `public/brand/README.md`). */
export const DEMO_SYNONYMS: Readonly<Record<DemoKey, readonly string[]>> = {
  squat: ["присед", "приседания", "squat"],
  pushup: ["отжимания", "отжимание", "push up", "pushup"],
  plank: ["планка", "plank"],
  crunch: ["скручивания", "скручивание", "пресс", "crunch"],
  bicycle: ["велосипед", "bicycle"],
  lunge: ["выпады", "выпад", "lunge"],
  "glute-bridge": ["ягодичный мост", "мостик", "hip thrust", "glute bridge"],
  pullup: ["подтягивания", "подтягивание", "pull up", "pullup"],
  "bench-press": ["жим лежа", "жим штанги лежа", "жим гантелей лежа", "bench"],
  "bent-row": ["тяга в наклоне", "тяга штанги", "тяга гантели в наклоне", "row"],
  "overhead-press": ["жим стоя", "армейский жим", "жим над головой", "overhead press"],
  burpee: ["берпи", "burpee"],
};

/** Нижний регистр, ё → е, дефисы и знаки → пробел. */
export function normalizeExerciseName(name: string): string {
  return name.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();
}

const tokens = (text: string) => normalizeExerciseName(text).split(" ").filter(Boolean);

/** Все слова синонима идут подряд в названии; каждое слово названия начинается со слова синонима («присед» → «приседания»). */
function matches(nameTokens: string[], synonym: string) {
  const want = tokens(synonym);
  for (let start = 0; start + want.length <= nameTokens.length; start += 1) {
    if (want.every((word, offset) => nameTokens[start + offset].startsWith(word))) return true;
  }
  return false;
}

const RANKED = (Object.entries(DEMO_SYNONYMS) as Array<[DemoKey, readonly string[]]>)
  .flatMap(([key, list]) => list.map((synonym) => ({ key, synonym, size: tokens(synonym).length })))
  .sort((a, b) => b.size - a.size);

/** Ключ демо по названию упражнения. Длинные синонимы проверяются первыми («жим стоя» раньше «жим»). */
export function demoKeyForName(name: string): DemoKey | undefined {
  const nameTokens = tokens(name);
  if (!nameTokens.length) return undefined;
  return RANKED.find((item) => matches(nameTokens, item.synonym))?.key;
}

export type ExerciseDemoAsset = { key: DemoKey; webm?: string; mp4?: string; poster?: string };

/** Файлы демо упражнения. Без видео остаётся постер-картинка. `undefined`, если ключа нет или ни одного файла не положено. */
export function exerciseDemo(name: string, files: readonly string[] = BRAND_FILES): ExerciseDemoAsset | undefined {
  const key = demoKeyForName(name);
  if (!key) return undefined;
  const pick = (ext: string) => (has(`/brand/demos/${key}.${ext}`, files) ? `/brand/demos/${key}.${ext}` : undefined);
  const asset = { key, webm: pick("webm"), mp4: pick("mp4"), poster: pick("webp") };
  return asset.webm || asset.mp4 || asset.poster ? asset : undefined;
}

/** `srcset` Качария по положенным файлам: «@512 512w, @1024 1024w». */
export function coachSrcSet(pose: CoachPose, files: readonly string[] = BRAND_FILES): string | undefined {
  const list = ([512, 1024] as const).filter((scale) => has(`/brand/coach/coach-${pose}@${scale}.webp`, files)).map((scale) => `/brand/coach/coach-${pose}@${scale}.webp ${scale}w`);
  return list.length ? list.join(", ") : undefined;
}

const FIGURE_BY_DEMO: Partial<Record<DemoKey, FigurePose>> = {
  squat: "squat", lunge: "squat", "glute-bridge": "crunch",
  pushup: "pushup", plank: "pushup", burpee: "pushup",
  crunch: "crunch", bicycle: "crunch",
};

/** Поза Палыча по названию упражнения, если подходящая есть. */
export function figurePoseForName(name: string): FigurePose | undefined {
  const key = demoKeyForName(name);
  return key ? FIGURE_BY_DEMO[key] : undefined;
}
