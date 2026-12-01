"use client";

import { useId, useState } from "react";
import { commitDraftValue } from "@/lib/tracker";

/** `live` — текстовое поле сохраняется на каждый ввод, а не только при уходе из поля. */
export function SettingsInput({ value, onCommit, numeric, placeholder, min = 0, max, list, live, id, name }: {
  value: string | number | null | undefined;
  onCommit: (value: string) => void;
  numeric?: "weight" | "reps";
  placeholder?: string;
  min?: number;
  max?: number;
  list?: string;
  live?: boolean;
  id?: string;
  name?: string;
}) {
  const autoId = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);
  function commit() {
    if (draft === null) return;
    const parsed = numeric ? commitDraftValue(draft, numeric) : null;
    if (parsed?.status === "invalid" || (parsed?.status === "valid" && (parsed.value < min || parsed.value > (max ?? (numeric === "weight" ? 5000 : 1000))))) { setError(true); return; }
    onCommit(parsed?.status === "valid" ? String(parsed.value) : draft);
    setDraft(null);
    setError(false);
  }
  return <><input id={id ?? autoId} name={name ?? autoId} value={draft ?? value ?? ""} placeholder={placeholder} list={list} inputMode={numeric === "weight" ? "decimal" : numeric === "reps" ? "numeric" : "text"} aria-invalid={error || undefined}
    onChange={(event) => { setError(false); if (live && !numeric) { onCommit(event.target.value); setDraft(null); } else setDraft(event.target.value); }} onBlur={commit}
    onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
    {error && <small className="fieldError" role="alert">{numeric === "weight" ? "Введите вес, например 12,5" : "Введите целое число повторений"}</small>}</>;
}
