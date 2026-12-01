"use client";

import { useEffect, useId, useState } from "react";
import { maskTime } from "@/lib/time24";

/**
 * Поле времени ЧЧ:ММ (24 часа) вместо нативного type=time, который в части браузеров показывает AM/PM.
 * Значение уходит наружу, только когда введено полностью; при уходе из поля с ошибкой возвращается прежнее.
 */
export function TimeInput({ value, onChange, className, "aria-label": ariaLabel, id, name = "time" }: { value: string; onChange: (value: string) => void; className?: string; "aria-label"?: string; id?: string; name?: string }) {
  const autoId = useId();
  const [text, setText] = useState(value);
  useEffect(() => { setText(value); }, [value]);
  return <input
    id={id ?? autoId}
    name={name}
    type="text"
    inputMode="numeric"
    autoComplete="off"
    placeholder="ЧЧ:ММ"
    maxLength={5}
    pattern="([01][0-9]|2[0-3]):[0-5][0-9]"
    className={`timeInput${className ? ` ${className}` : ""}`}
    aria-label={ariaLabel}
    value={text}
    onChange={(event) => {
      const next = maskTime(event.target.value);
      setText(next.text);
      if (next.value && next.value !== value) onChange(next.value);
    }}
    onBlur={() => { if (!maskTime(text).value) setText(value); }}
  />;
}
