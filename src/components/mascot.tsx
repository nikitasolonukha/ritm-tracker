"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { coachAsset, coachSrcSet, exerciseDemo, figureAsset, figurePoseForName, type CoachPose, type FigurePose } from "@/lib/brand-assets";

/** `priority` — главное изображение первого экрана: без lazy и с высоким приоритетом. Остальные грузятся лениво. */
const loadingProps = (priority?: boolean) => priority
  ? { loading: "eager" as const, fetchPriority: "high" as const }
  : { loading: "lazy" as const };

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener?.("change", sync);
    return () => query.removeEventListener?.("change", sync);
  }, []);
  return reduced;
}

/**
 * Персонажи kacharium. Качарий — жёлтый тренер (бренд, рекорды, продажи), Палыч — серый человечек (упражнения).
 * Файлы рендеров берутся только из карты `brand-assets.ts`; без файла рисуется SVG-плейсхолдер фиксированного размера,
 * поэтому нет ни запросов, ни сдвига вёрстки. Декоративные по умолчанию: `alt=""` и `aria-hidden`.
 */

type MascotProps = { size?: number; label?: string; className?: string; priority?: boolean };

const a11y = (label?: string) => (label ? { role: "img" as const, "aria-label": label } : { "aria-hidden": true as const });

function Frame({ size, label, className, kind, pose, children }: MascotProps & { size: number; kind: "coach" | "figure"; pose: string; children: ReactNode }) {
  return <span className={`mascot mascot-${kind} pose-${pose}${className ? ` ${className}` : ""}`} style={{ width: size, height: size }} {...a11y(label)}>{children}</span>;
}

const COACH_ARMS: Record<CoachPose, ReactNode> = {
  flex: <><path d="M38 70 L22 62 L20 44" /><path d="M82 70 L96 80" /></>,
  point: <><path d="M38 70 L24 82" /><path d="M82 70 L100 62" /></>,
  record: <><path d="M38 68 L24 48 L26 32" /><path d="M82 68 L96 48 L94 32" /></>,
  crossed: <><path d="M38 72 L70 84" /><path d="M82 72 L50 84" /></>,
  wave: <><path d="M38 70 L24 82" /><path d="M82 68 L98 50 L102 34" /></>,
  thumbs: <><path d="M38 70 L24 82" /><path d="M82 72 L98 70 L98 58" /></>,
};

/** Качарий: жёлтый лысый качок с сердитыми бровями. Плейсхолдер до рендеров. */
export function Coach({ pose, size = 180, label, className, priority }: MascotProps & { pose: CoachPose }) {
  const src = coachAsset(pose, size);
  const srcSet = coachSrcSet(pose);
  return <Frame kind="coach" pose={pose} size={size} label={label} className={className}>
    {src
      // eslint-disable-next-line @next/next/no-img-element -- ассет фиксированного размера, без оптимизатора
      ? <img src={src} srcSet={srcSet} sizes={`${size}px`} width={size} height={size} alt="" decoding="async" {...loadingProps(priority)} />
      : <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" focusable="false">
        {pose === "record" ? <g className="coachPop" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round"><path d="M14 22 L8 16" /><path d="M106 22 L112 16" /><path d="M60 6 L60 0" /></g> : null}
        <path d="M36 64 Q60 54 84 64 L80 104 Q60 112 40 104 Z" fill="var(--accent)" />
        <g fill="none" stroke="var(--accent)" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">{COACH_ARMS[pose]}</g>
        <circle cx="60" cy="38" r="22" fill="var(--accent)" />
        <path d="M48 32 L56 35 M72 32 L64 35" stroke="var(--on-accent)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="53" cy="40" r="2.4" fill="var(--on-accent)" /><circle cx="67" cy="40" r="2.4" fill="var(--on-accent)" />
        <path d={pose === "record" || pose === "wave" || pose === "thumbs" ? "M53 48 Q60 53 67 48" : "M54 50 L66 50"} stroke="var(--on-accent)" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      </svg>}
  </Frame>;
}

/** Палыч: голова-круг и трубчатые руки-ноги, лицо ^^. Координаты в поле 120×120. */
const FIGURE: Record<FigurePose, { head: [number, number]; limbs: string }> = {
  squat: { head: [60, 26], limbs: "M60 40 L56 66 M58 50 L80 54 M58 50 L84 50 M56 66 L76 76 L70 100 M56 66 L40 80 L46 100" },
  pushup: { head: [24, 56], limbs: "M36 62 L96 72 M42 64 L40 88 M50 66 L52 88 M96 72 L104 88 M96 72 L98 88" },
  crunch: { head: [30, 60], limbs: "M40 66 L70 82 M34 52 L22 46 M38 52 L44 42 M70 82 L84 62 L100 82 M70 82 L88 66 L104 84" },
  rest: { head: [46, 34], limbs: "M48 48 L56 80 M52 58 L70 52 L72 42 M52 60 L36 70 M56 80 L90 82 L96 100 M56 80 L80 90 L88 104" },
  skip: { head: [22, 86], limbs: "M36 88 L80 90 M44 88 L56 98 M50 88 L64 80 M80 90 L104 92 M80 90 L102 100" },
  empty: { head: [60, 24], limbs: "M60 38 L60 72 M60 46 L42 52 L34 42 M60 46 L78 52 L86 42 M60 72 L50 102 M60 72 L70 102" },
  cheer: { head: [60, 28], limbs: "M60 42 L60 74 M60 48 L42 30 L40 16 M60 48 L78 30 L80 16 M60 74 L48 102 M60 74 L72 102" },
};

export function Figure({ pose, size = 120, label, className, priority }: MascotProps & { pose: FigurePose }) {
  const src = figureAsset(pose);
  const { head: [hx, hy], limbs } = FIGURE[pose];
  const stroke = Math.max(4, Math.round(8 * (120 / Math.max(size, 60))));
  return <Frame kind="figure" pose={pose} size={size} label={label} className={className}>
    {src
      // eslint-disable-next-line @next/next/no-img-element -- ассет фиксированного размера, без оптимизатора
      ? <img src={src} width={size} height={size} alt="" decoding="async" {...loadingProps(priority)} />
      : <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" focusable="false">
        <path d={limbs} fill="none" stroke="var(--figure)" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
        {pose === "rest" ? <rect x="66" y="30" width="9" height="16" rx="3" fill="var(--figure-shade)" /> : null}
        <circle cx={hx} cy={hy} r="13" fill="var(--figure)" />
        <path d={`M${hx - 7} ${hy + 1} q3 -4 6 0 M${hx + 1} ${hy + 1} q3 -4 6 0`} fill="none" stroke="var(--figure-shade)" strokeWidth="2" strokeLinecap="round" />
      </svg>}
  </Frame>;
}

/**
 * Демо упражнения: петля из карты ассетов → поза Палыча по названию → `fallback` (например, фото тренажёра) → ничего.
 * Видео без звука, грузится только в зоне видимости; при «уменьшить движение» остаётся постер.
 */
export function ExerciseDemo({ name, size = 160, fallback, priority }: { name: string; size?: number; fallback?: ReactNode; priority?: boolean }) {
  const demo = exerciseDemo(name);
  const reduced = useReducedMotion();
  const playable = Boolean(demo && (demo.webm || demo.mp4) && !reduced);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  // Картинка не загрузилась (например, без сети и не в кеше) — рисуем фигуру, а не битую иконку.
  const [broken, setBroken] = useState(false);
  // Видео начинает грузиться только в зоне видимости (preload="none" + play по IntersectionObserver).
  useEffect(() => {
    const element = video.current;
    if (!playable || !element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) void element.play().catch(() => undefined); else element.pause(); });
    observer.observe(element);
    return () => observer.disconnect();
  }, [playable, demo?.key]);
  if (demo && playable && !broken) {
    // Постер лежит картинкой под видео: виден, даже если браузер не умеет ни webm, ни mp4.
    return <span className="exerciseDemo hasVideo" style={{ width: size, height: size }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- постер фиксированного размера */}
      {demo.poster && !playing ? <img src={demo.poster} width={size} height={size} alt="" decoding="async" onError={() => setBroken(true)} {...loadingProps(priority)} /> : null}
      <video ref={video} width={size} height={size} muted playsInline loop preload="none" poster={demo.poster} data-demo={demo.key} onPlaying={() => setPlaying(true)}>
        {demo.webm ? <source src={demo.webm} type="video/webm" /> : null}
        {demo.mp4 ? <source src={demo.mp4} type="video/mp4" /> : null}
      </video>
    </span>;
  }
  // Нет видео или «уменьшить движение»: только постер.
  if (demo?.poster && !broken) {
    return <span className="exerciseDemo" style={{ width: size, height: size }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- постер фиксированного размера */}
      <img src={demo.poster} width={size} height={size} alt="" decoding="async" data-demo={demo.key} onError={() => setBroken(true)} {...loadingProps(priority)} />
    </span>;
  }
  const pose = figurePoseForName(name);
  if (pose) return <Figure pose={pose} size={size} className="exerciseDemo" />;
  return fallback ? <>{fallback}</> : null;
}
