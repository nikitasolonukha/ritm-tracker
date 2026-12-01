"use client";

import Link from "next/link";
import { Minus, Plus } from "lucide-react";
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ComponentType, type ReactNode } from "react";
import { sceneAsset } from "@/lib/brand-assets";
import { splitAccent } from "@/lib/mascot-lines";

type IconType = ComponentType<{ size?: number }>;
type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const buttonClass = (variant: Variant, size: Size, block?: boolean, extra?: string) =>
  ["btn", `btn-${variant}`, size === "md" ? "" : `btn-${size}`, block ? "btn-block" : "", extra ?? ""].filter(Boolean).join(" ");

export function Button({ variant = "secondary", size = "md", icon: Icon, block, className, children, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: IconType; block?: boolean }) {
  return <button type={type} className={buttonClass(variant, size, block, className)} {...rest}>{Icon ? <Icon size={size === "lg" ? 22 : 20} /> : null}{children}</button>;
}

export function LinkButton({ href, variant = "secondary", size = "md", icon: Icon, block, children, ariaLabel }: { href: string; variant?: Variant; size?: Size; icon?: IconType; block?: boolean; children: ReactNode; ariaLabel?: string }) {
  return <Link href={href} className={buttonClass(variant, size, block)} aria-label={ariaLabel}>{Icon ? <Icon size={20} /> : null}{children}</Link>;
}

/** Иконка-кнопка. Подпись обязательна: она читается скринридером и показывается подсказкой. */
export function IconButton({ label, icon: Icon, href, plain, size = 22, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { label: string; icon: IconType; href?: string; plain?: boolean; size?: number }) {
  const className = `iconBtn${plain ? " iconBtn-plain" : ""}`;
  if (href) return <Link href={href} className={className} aria-label={label} title={label}><Icon size={size} /></Link>;
  return <button type="button" className={className} aria-label={label} title={label} {...rest}><Icon size={size} /></button>;
}

export function Card({ tone, pad, className, children }: { tone?: "raised" | "accent"; pad?: boolean; className?: string; children: ReactNode }) {
  return <div className={["card", tone ? `card-${tone}` : "", pad ? "card-pad" : "", className ?? ""].filter(Boolean).join(" ")}>{children}</div>;
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (value: T) => void; options: Array<{ value: T; label: string; disabled?: boolean }>; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{options.map((option) => <button type="button" key={option.value} aria-pressed={value === option.value} disabled={option.disabled} onClick={() => onChange(option.value)}>{option.label}</button>)}</div>;
}

const sectionTabs = [
  { id: "overview", href: "/progress", label: "Обзор" },
  { id: "journal", href: "/journal", label: "Журнал" },
  { id: "calendar", href: "/calendar", label: "Календарь" },
  { id: "exercises", href: "/exercises", label: "Упражнения" },
] as const;

/** Разделы «Прогресса»: одна полоса вкладок на все четыре экрана. */
export function ProgressTabs({ active }: { active: (typeof sectionTabs)[number]["id"] }) {
  const bar = useRef<HTMLElement>(null);
  // Если вкладки не помещаются, активная остаётся на виду.
  useEffect(() => { bar.current?.querySelector<HTMLElement>("[aria-current='page']")?.scrollIntoView({ inline: "center", block: "nearest" }); }, [active]);
  return <nav ref={bar} className="progressTabs" aria-label="Разделы прогресса">{sectionTabs.map((tab) => <Link key={tab.id} href={tab.href} aria-current={tab.id === active ? "page" : undefined}>{tab.label}</Link>)}</nav>;
}

export function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" className="chip" aria-pressed={pressed} onClick={onClick}>{children}</button>;
}

/** Круглые кнопки −/+ вокруг значения. Значение приходит готовым узлом, чтобы экран сам решал, что внутри. */
export function Stepper({ onMinus, onPlus, minusLabel, plusLabel, minusDisabled, plusDisabled, children, className }: { onMinus: () => void; onPlus: () => void; minusLabel: string; plusLabel: string; minusDisabled?: boolean; plusDisabled?: boolean; children: ReactNode; className?: string }) {
  return <div className={`stepper${className ? ` ${className}` : ""}`}>
    <button type="button" className="stepperBtn" aria-label={minusLabel} disabled={minusDisabled} onClick={onMinus}><Minus size={26} /></button>
    <div className="stepperValue">{children}</div>
    <button type="button" className="stepperBtn" aria-label={plusLabel} disabled={plusDisabled} onClick={onPlus}><Plus size={26} /></button>
  </div>;
}

/** Нижний лист поверх экрана: меню действий, подтверждения, короткие формы. */
export function Sheet({ open, onClose, title, children, label }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; label?: string }) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    window.setTimeout(() => panel.current?.querySelector<HTMLElement>("button, input, [tabindex]")?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onClose(); return; }
      if (event.key !== "Tab" || !panel.current) return;
      const items = Array.from(panel.current.querySelectorAll<HTMLElement>("button, input, select, textarea, a[href], [tabindex]:not([tabindex='-1'])")).filter((item) => !item.hasAttribute("disabled"));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return <div className="sheetBackdrop" onClick={onClose}>
    <div ref={panel} className="sheet" role="dialog" aria-modal="true" aria-labelledby={title ? titleId : undefined} aria-label={title ? undefined : label} onClick={(event) => event.stopPropagation()}>
      <div className="sheetHandle" aria-hidden="true" />
      {title ? <h2 id={titleId}>{title}</h2> : null}
      {children}
    </div>
  </div>;
}

export type RingMode = "work" | "rest" | "overload" | "habit";

/**
 * Кольцо прогресса. `habit` (по умолчанию) — как раньше: выполнено → жёлтое.
 * `work` / `rest` / `overload` — кольцо-таймер плеера; `glow` добавляет свечение (выключается при «уменьшить движение»).
 * `fluid` — размер задаёт CSS (кольцо плеера `min(72vw, 300px)`), `size` тогда только масштаб координат.
 */
export function Ring({ value, max, size = 72, stroke = 8, ok, label, sub, mode = "habit", glow, fluid, ariaLabel, className, children }: { value: number; max: number; size?: number; stroke?: number; ok?: boolean; label?: ReactNode; sub?: string; mode?: RingMode; glow?: boolean; fluid?: boolean; ariaLabel?: string; className?: string; children?: ReactNode }) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const classes = ["ring", mode === "habit" ? "" : `ring-${mode}`, glow ? "ring-glow" : "", fluid ? "ring-fluid" : "", className ?? ""].filter(Boolean).join(" ");
  return <div className={classes} style={fluid ? undefined : { width: size, height: size }} role="img" aria-label={ariaLabel ?? `${value} из ${max}`}>
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle className="ringTrack" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
      <circle className={`ringValue${ok ? " ok" : ""}`} cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - ratio)} />
    </svg>
    <div className="ringLabel">{label !== undefined || !children ? <strong>{label ?? value}</strong> : null}{sub ? <small>{sub}</small> : null}{children}</div>
  </div>;
}

/**
 * Подпись-плашка в стиле канала: тёмная плашка, прописные (через CSS), ключевые слова жёлтым через `<b>`.
 * Можно передать `text` со звёздочками: «НУ ЧТО, *СТРОГО*?».
 */
export function Caption({ size = "md", as: Tag = "span", text, className, id, children }: { size?: "sm" | "md" | "lg"; as?: "span" | "h1" | "h2" | "p"; text?: string; className?: string; id?: string; children?: ReactNode }) {
  const content = text ? splitAccent(text).map((part, index) => (part.accent ? <b key={index}>{part.text}</b> : <span key={index}>{part.text}</span>)) : children;
  return <Tag id={id} className={["caption", `caption-${size}`, className ?? ""].filter(Boolean).join(" ")}>{content}</Tag>;
}

/** Красный секундомер, как в рилсах канала. Декоративный; при `animate` стрелка делает оборот за 60 с. */
export function Stopwatch({ size = 28, animate, className }: { size?: 20 | 28 | 40; animate?: boolean; className?: string }) {
  return <svg className={["stopwatch", animate ? "stopwatch-run" : "", className ?? ""].filter(Boolean).join(" ")} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
    <rect x="16" y="1" width="8" height="5" rx="1.5" fill="var(--overload)" />
    <path d="M30 8 L33 5" stroke="var(--overload)" strokeWidth="3" strokeLinecap="round" />
    <circle cx="20" cy="23" r="14.5" fill="#ffffff" stroke="var(--overload)" strokeWidth="4" />
    <g className="stopwatchHand"><path d="M20 23 L20 13" stroke="#1a1d24" strokeWidth="2.6" strokeLinecap="round" /></g>
    <circle cx="20" cy="23" r="2" fill="#1a1d24" />
  </svg>;
}

/**
 * Фон-сцена зала под плеером и итогом. Без файла рендера — градиент «неба» и сетка окон на CSS.
 * Слой декоративный, не перехватывает нажатия и не задерживает таймер (картинка грузится лениво).
 */
export function GymScene() {
  const src = sceneAsset();
  const wide = sceneAsset(true);
  // Портрет для узких экранов, широкий кадр от 900 px. Поверх — градиент из CSS; без файла — окна из CSS.
  return <div className={`gymScene${src ? " hasImage" : ""}`} aria-hidden="true">
    {src ? <picture>
      {wide && wide !== src ? <source media="(min-width: 900px)" srcSet={wide} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element -- фон из карты ассетов, без оптимизатора */}
      <img src={src} alt="" decoding="async" fetchPriority="low" />
    </picture> : <span className="gymWindows" />}
  </div>;
}
