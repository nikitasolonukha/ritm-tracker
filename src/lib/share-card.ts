import { workoutResults } from "./exercises.ts";
import { coachAsset, figureAsset, sceneAsset } from "./brand-assets.ts";
import { calculateWorkoutTotals, formatLocalDate, russianWord, type Workout } from "./tracker.ts";
import type { SessionTrackerState, WorkoutSession } from "./workout-session.ts";

export const SHARE_CARD_SIZE = { width: 1080, height: 1350 } as const;
export const SHARE_CARD_MAX_ROWS = 7;

export type ShareCardModel = {
  title: string;
  dateText: string;
  durationText?: string;
  stats: Array<{ value: string; label: string }>;
  recordCount: number;
  rows: Array<{ name: string; sets: string; record: boolean }>;
  /** Сколько упражнений не поместилось в карточку. */
  more: number;
};

const durationText = (seconds: number) => {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 60 ? `${minutes} мин` : `${Math.floor(minutes / 60)} ч ${minutes % 60} мин`;
};

/** Данные карточки итога: только записанное, без оценок и советов. */
export function buildShareCardModel(state: SessionTrackerState, workout: Workout, session: Pick<WorkoutSession, "startedAt" | "finishedAt">): ShareCardModel {
  const totals = calculateWorkoutTotals(workout);
  const results = workoutResults(state, workout);
  const duration = session.finishedAt ? (Date.parse(session.finishedAt) - Date.parse(session.startedAt)) / 1000 : 0;
  return {
    title: workout.title,
    dateText: formatLocalDate(workout.date),
    ...(duration > 0 ? { durationText: durationText(duration) } : {}),
    stats: [
      { value: String(totals.completedLogicalSets), label: russianWord(totals.completedLogicalSets, "подход", "подхода", "подходов") },
      { value: String(totals.exercises), label: russianWord(totals.exercises, "упражнение", "упражнения", "упражнений") },
      { value: totals.volumeKg.toLocaleString("ru-RU"), label: "кг объёма" },
    ],
    recordCount: results.filter((item) => item.record).length,
    rows: results.slice(0, SHARE_CARD_MAX_ROWS).map(({ name, sets, record }) => ({ name, sets, record })),
    more: Math.max(0, results.length - SHARE_CARD_MAX_ROWS),
  };
}

export function shareFileName(workout: Pick<Workout, "date">) {
  return `ritm-${workout.date}.png`;
}

type Ctx = CanvasRenderingContext2D;

/** Обрезает строку многоточием, чтобы она поместилась в ширину. */
function fit(ctx: Ctx, text: string, maxWidth: number) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end).trimEnd()}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const FONT = '"Inter", -apple-system, "Segoe UI", Roboto, sans-serif';

/** Цвета бренда для canvas (CSS-переменные в canvas недоступны). */
export const BRAND = { bg: "#0e1118", surface: "#171b26", accent: "#ffc72c", text: "#f5f6f8", muted: "#8c97ab", sky: "#5a6b85", line: "rgba(255,255,255,0.08)" } as const;

/** Рисует карточку 1080×1350 (4:5) и отдаёт PNG. Только в браузере. */
export async function renderShareCard(model: ShareCardModel): Promise<Blob> {
  const { width, height } = SHARE_CARD_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Не удалось создать картинку на этом устройстве.");
  try { await document.fonts?.ready; } catch { /* системный шрифт подойдёт */ }

  ctx.fillStyle = BRAND.bg;
  ctx.fillRect(0, 0, width, height);
  const glow = ctx.createRadialGradient(width * 0.1, 0, 0, width * 0.1, 0, width * 0.95);
  glow.addColorStop(0, "rgba(255, 199, 44, 0.30)");
  glow.addColorStop(1, "rgba(255, 199, 44, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const pad = 80;
  const inner = width - pad * 2;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = BRAND.accent;
  ctx.font = `800 40px ${FONT}`;
  ctx.fillText("РИТМ", pad, 130);
  ctx.fillStyle = "#9aa0ac";
  ctx.font = `500 34px ${FONT}`;
  const meta = [model.dateText, model.durationText].filter(Boolean).join(" · ");
  ctx.textAlign = "right";
  ctx.fillText(meta, width - pad, 130);
  ctx.textAlign = "left";

  ctx.fillStyle = "#ffffff";
  const display = displayFont();
  try { await document.fonts?.load(`700 84px ${display}`); } catch { /* Inter подойдёт */ }
  ctx.font = `700 84px ${display}`;
  ctx.fillText(fit(ctx, model.title, inner), pad, 270);

  const tileGap = 24;
  const tileWidth = (inner - tileGap * 2) / 3;
  model.stats.forEach((stat, index) => {
    const x = pad + index * (tileWidth + tileGap);
    roundRect(ctx, x, 330, tileWidth, 190, 32);
    ctx.fillStyle = BRAND.surface;
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 68px ${FONT}`;
    ctx.fillText(fit(ctx, stat.value, tileWidth - 40), x + 28, 435);
    ctx.fillStyle = "#9aa0ac";
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(fit(ctx, stat.label, tileWidth - 40), x + 28, 485);
  });

  let y = 600;
  if (model.recordCount > 0) {
    roundRect(ctx, pad, y, inner, 84, 42);
    ctx.fillStyle = "rgba(255,199,44,0.16)";
    ctx.fill();
    ctx.fillStyle = BRAND.accent;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(model.recordCount === 1 ? "Новый рекорд по весу" : `Новых рекордов по весу: ${model.recordCount}`, pad + 36, y + 55);
    y += 124;
  }

  const rowHeight = 100;
  for (const row of model.rows) {
    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.fillRect(pad, y + rowHeight - 1, inner, 2);
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 38px ${FONT}`;
    const badge = row.record ? 150 : 0;
    ctx.fillText(fit(ctx, row.name, inner - badge), pad, y + 42);
    ctx.fillStyle = "#9aa0ac";
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(fit(ctx, row.sets, inner), pad, y + 82);
    if (row.record) {
      ctx.fillStyle = BRAND.accent;
      ctx.font = `700 28px ${FONT}`;
      ctx.textAlign = "right";
      ctx.fillText("РЕКОРД", width - pad, y + 42);
      ctx.textAlign = "left";
    }
    y += rowHeight;
  }
  if (model.more > 0) {
    ctx.fillStyle = "#9aa0ac";
    ctx.font = `500 32px ${FONT}`;
    ctx.fillText(`и ещё ${model.more} ${russianWord(model.more, "упражнение", "упражнения", "упражнений")}`, pad, y + 50);
  }

  ctx.fillStyle = "#5d6370";
  ctx.font = `500 28px ${FONT}`;
  ctx.fillText("ritm-tracker.vercel.app", pad, height - 70);

  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Не удалось сохранить картинку.")), "image/png"));
}

/** Сторис 9:16 для Instagram/Telegram. */
export const SHARE_STORY_SIZE = { width: 1080, height: 1920 } as const;

export type StoryOptions = { watermark: boolean };

export type MilestoneStoryModel = { days: number; dayWord: string; dateText: string; best: number };

/** Модель сторис вехи серии: только записанные дни, без оценок. */
export function buildMilestoneStoryModel(days: number, best: number, localDate: string): MilestoneStoryModel {
  return { days, dayWord: russianWord(days, "день", "дня", "дней"), dateText: formatLocalDate(localDate), best: Math.max(best, days) };
}

export function storyFileName(kind: "workout" | "streak", date: string) {
  return `ritm-${kind === "streak" ? "streak" : "story"}-${date}.png`;
}

/** Семейство Oswald, подключённое через next/font (имя хешируется), иначе Inter. */
function displayFont() {
  try {
    const family = getComputedStyle(document.body).getPropertyValue("--font-display").trim();
    return family ? `${family}, ${FONT}` : FONT;
  } catch { return FONT; }
}

async function loadImage(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

async function storyCanvas() {
  const { width, height } = SHARE_STORY_SIZE;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Не удалось создать картинку на этом устройстве.");
  const display = displayFont();
  try { await Promise.all([document.fonts?.load(`700 96px ${display}`), document.fonts?.ready]); } catch { /* системный шрифт подойдёт */ }
  const scene = await loadImage(sceneAsset());
  if (scene) {
    const scale = Math.max(width / scene.width, height / scene.height);
    ctx.drawImage(scene, (width - scene.width * scale) / 2, (height - scene.height * scale) / 2, scene.width * scale, scene.height * scale);
  } else {
    ctx.fillStyle = BRAND.bg;
    ctx.fillRect(0, 0, width, height);
    const sky = ctx.createRadialGradient(width / 2, 0, 0, width / 2, 0, height * 0.7);
    sky.addColorStop(0, "rgba(90,107,133,0.55)");
    sky.addColorStop(1, "rgba(90,107,133,0)");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    // «Окна зала»: сетка 6 колонок в верхней половине
    ctx.strokeStyle = "rgba(255,255,255,0.10)";
    ctx.lineWidth = 3;
    for (let column = 1; column < 6; column += 1) { ctx.beginPath(); ctx.moveTo((width / 6) * column, 0); ctx.lineTo((width / 6) * column, height * 0.5); ctx.stroke(); }
    for (let row = 1; row < 4; row += 1) { ctx.beginPath(); ctx.moveTo(0, (height * 0.5 / 4) * row); ctx.lineTo(width, (height * 0.5 / 4) * row); ctx.stroke(); }
  }
  const fade = ctx.createLinearGradient(0, 0, 0, height);
  fade.addColorStop(0, "rgba(14,17,24,0.30)");
  fade.addColorStop(0.5, "rgba(14,17,24,0.70)");
  fade.addColorStop(0.9, BRAND.bg);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, width, height);
  return { canvas, ctx, display, width, height };
}

/** Плашка-подпись: тёмный прямоугольник, прописные, часть жёлтым. Возвращает высоту. */
function plate(ctx: Ctx, parts: Array<{ text: string; accent?: boolean }>, x: number, y: number, size: number, font: string, maxWidth: number, align: "left" | "center" = "center") {
  ctx.font = `700 ${size}px ${font}`;
  const upper = parts.map((part) => ({ ...part, text: part.text.toUpperCase() }));
  const fitted = upper.map((part) => ({ ...part, text: fit(ctx, part.text, maxWidth - size) }));
  const total = fitted.reduce((sum, part) => sum + ctx.measureText(part.text).width, 0);
  const padX = size * 0.45;
  const boxW = Math.min(maxWidth, total + padX * 2);
  const boxH = size * 1.45;
  const left = align === "center" ? x - boxW / 2 : x;
  roundRect(ctx, left, y, boxW, boxH, size * 0.3);
  ctx.fillStyle = "rgba(31,36,49,0.92)";
  ctx.fill();
  let cursor = left + padX;
  ctx.textBaseline = "middle";
  for (const part of fitted) {
    ctx.fillStyle = part.accent ? BRAND.accent : BRAND.text;
    ctx.fillText(part.text, cursor, y + boxH / 2 + size * 0.04);
    cursor += ctx.measureText(part.text).width;
  }
  ctx.textBaseline = "alphabetic";
  return boxH;
}

/** Плейсхолдер Палыча на canvas (до рендеров): голова и руки вверх. */
function drawFigureCheer(ctx: Ctx, cx: number, top: number, size: number) {
  const s = size / 120;
  ctx.save();
  ctx.translate(cx - 60 * s, top);
  ctx.scale(s, s);
  ctx.strokeStyle = "#d3d7de";
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(60, 42); ctx.lineTo(60, 74);
  ctx.moveTo(60, 48); ctx.lineTo(42, 30); ctx.lineTo(40, 16);
  ctx.moveTo(60, 48); ctx.lineTo(78, 30); ctx.lineTo(80, 16);
  ctx.moveTo(60, 74); ctx.lineTo(48, 102);
  ctx.moveTo(60, 74); ctx.lineTo(72, 102);
  ctx.stroke();
  ctx.fillStyle = "#d3d7de";
  ctx.beginPath(); ctx.arc(60, 28, 13, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/** Плейсхолдер Качария на canvas: жёлтый круг-голова и торс с руками вверх. */
function drawCoachRecord(ctx: Ctx, cx: number, top: number, size: number) {
  const s = size / 120;
  ctx.save();
  ctx.translate(cx - 60 * s, top);
  ctx.scale(s, s);
  ctx.fillStyle = BRAND.accent;
  ctx.strokeStyle = BRAND.accent;
  ctx.lineCap = "round";
  ctx.lineWidth = 11;
  ctx.beginPath(); ctx.moveTo(38, 68); ctx.lineTo(24, 48); ctx.lineTo(26, 32); ctx.moveTo(82, 68); ctx.lineTo(96, 48); ctx.lineTo(94, 32); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(36, 64); ctx.quadraticCurveTo(60, 54, 84, 64); ctx.lineTo(80, 104); ctx.quadraticCurveTo(60, 112, 40, 104); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(60, 38, 22, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(14, 22); ctx.lineTo(8, 16); ctx.moveTo(106, 22); ctx.lineTo(112, 16); ctx.moveTo(60, 6); ctx.lineTo(60, 0); ctx.stroke();
  ctx.restore();
}

function footer(ctx: Ctx, width: number, height: number, font: string, watermark: boolean) {
  ctx.textAlign = "center";
  ctx.fillStyle = BRAND.muted;
  ctx.font = `600 34px ${font}`;
  ctx.fillText("ТГК KACHARIUM · РИТМ", width / 2, height - 120);
  if (watermark) {
    ctx.globalAlpha = 0.55;
    ctx.font = `500 26px ${FONT}`;
    ctx.fillText("Сделано в Ритме", width / 2, height - 76);
    ctx.globalAlpha = 1;
  }
  ctx.textAlign = "left";
}

const toPng = (canvas: HTMLCanvasElement) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Не удалось сохранить картинку.")), "image/png"));

/** Сторис тренировки 1080×1920: Палыч, название плашкой, три цифры, рекорды. Только записанное. */
export async function renderStoryCard(model: ShareCardModel, options: StoryOptions): Promise<Blob> {
  const { canvas, ctx, display, width, height } = await storyCanvas();
  const figure = await loadImage(figureAsset("cheer"));
  if (figure) ctx.drawImage(figure, width / 2 - 260, 260, 520, 520); else drawFigureCheer(ctx, width / 2, 300, 460);
  let y = 860;
  y += plate(ctx, [{ text: model.title }], width / 2, y, 64, display, width - 160) + 28;
  ctx.textAlign = "center";
  ctx.fillStyle = BRAND.muted;
  ctx.font = `500 34px ${FONT}`;
  ctx.fillText([model.dateText, model.durationText].filter(Boolean).join(" · "), width / 2, y + 30);
  ctx.textAlign = "left";
  y += 90;
  const gap = 24;
  const tile = (width - 160 - gap * 2) / 3;
  model.stats.forEach((stat, index) => {
    const x = 80 + index * (tile + gap);
    roundRect(ctx, x, y, tile, 210, 30);
    ctx.fillStyle = "rgba(31,36,49,0.92)";
    ctx.fill();
    ctx.fillStyle = BRAND.accent;
    ctx.font = `700 76px ${display}`;
    ctx.textAlign = "center";
    ctx.fillText(fit(ctx, stat.value, tile - 30), x + tile / 2, y + 112);
    ctx.fillStyle = BRAND.text;
    ctx.font = `500 30px ${FONT}`;
    ctx.fillText(fit(ctx, stat.label, tile - 30), x + tile / 2, y + 168);
    ctx.textAlign = "left";
  });
  y += 260;
  if (model.recordCount > 0) {
    plate(ctx, [{ text: model.recordCount === 1 ? "Новый " : "Рекордов: " }, { text: model.recordCount === 1 ? "рекорд" : String(model.recordCount), accent: true }], width / 2, y, 52, display, width - 160);
    y += 110;
  }
  ctx.font = `600 36px ${FONT}`;
  for (const row of model.rows.slice(0, 4)) {
    ctx.fillStyle = BRAND.text;
    ctx.textAlign = "center";
    ctx.fillText(fit(ctx, `${row.name} · ${row.sets}`, width - 200), width / 2, y + 40);
    ctx.textAlign = "left";
    y += 58;
  }
  footer(ctx, width, height, display, options.watermark);
  return toPng(canvas);
}

/** Сторис вехи серии: Качарий и «СЕРИЯ N ДНЕЙ». */
export async function renderMilestoneStory(model: MilestoneStoryModel, options: StoryOptions): Promise<Blob> {
  const { canvas, ctx, display, width, height } = await storyCanvas();
  const coach = await loadImage(coachAsset("record", 1024));
  if (coach) ctx.drawImage(coach, width / 2 - 320, 300, 640, 640); else drawCoachRecord(ctx, width / 2, 340, 560);
  let y = 1040;
  y += plate(ctx, [{ text: "Серия " }, { text: `${model.days} ${model.dayWord}`, accent: true }], width / 2, y, 92, display, width - 120) + 40;
  ctx.textAlign = "center";
  ctx.fillStyle = BRAND.muted;
  ctx.font = `500 38px ${FONT}`;
  ctx.fillText(`Закрытых дней подряд · ${model.dateText}`, width / 2, y + 30);
  ctx.fillText(`Лучшая серия: ${model.best}`, width / 2, y + 90);
  ctx.textAlign = "left";
  footer(ctx, width, height, display, options.watermark);
  return toPng(canvas);
}

/** Делится файлом через системное меню; если его нет, скачивает PNG. Возвращает, что произошло. */
export async function shareOrDownload(blob: Blob, fileName: string, title: string): Promise<"shared" | "downloaded" | "cancelled"> {
  const file = new File([blob], fileName, { type: "image/png" });
  const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
  if (typeof nav.share === "function" && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
      // системное меню недоступно: ниже скачаем файл
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
