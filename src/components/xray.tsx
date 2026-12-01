"use client";

import { useId, useState } from "react";
import { Caption, Segmented } from "@/components/ds";
import { XRAY_PHRASES, type MuscleGroup, type XrayGroup } from "@/lib/xray";

/**
 * «Рентген» в стиле инфографики канала: силуэт контуром, группа залита жёлтым по доле объёма,
 * резкий рост — красный контур и плашка. Рядом всегда текстовый список групп (для скринридера и тех, кто не различает цвета).
 */

type Side = "front" | "back";

/** Области силуэта в поле 120×240. Одна группа может быть на обеих сторонах. */
const REGIONS: Record<Side, Array<{ group: MuscleGroup; d: string }>> = {
  front: [
    { group: "shoulders", d: "M30 52 q-8 2 -10 14 l10 2 q2 -10 8 -14 z M90 52 q8 2 10 14 l-10 2 q-2 -10 -8 -14 z" },
    { group: "chest", d: "M40 54 h19 v20 q-12 4 -21 -2 q-2 -10 2 -18 z M61 54 h19 q4 8 2 18 q-9 6 -21 2 z" },
    { group: "biceps", d: "M20 70 l10 2 l-2 26 l-10 -2 z M100 70 l-10 2 l2 26 l10 -2 z" },
    { group: "abs", d: "M44 78 h32 l-2 40 h-28 z" },
    { group: "quads", d: "M42 126 h17 l-2 52 h-12 z M61 126 h17 l-3 52 h-12 z" },
    { group: "calves", d: "M45 186 h11 l-1 38 h-8 z M64 186 h11 l-2 38 h-8 z" },
  ],
  back: [
    { group: "shoulders", d: "M30 52 q-8 2 -10 14 l10 2 q2 -10 8 -14 z M90 52 q8 2 10 14 l-10 2 q-2 -10 -8 -14 z" },
    { group: "back", d: "M40 54 h40 q4 24 -6 52 h-28 q-10 -28 -6 -52 z" },
    { group: "triceps", d: "M20 70 l10 2 l-2 26 l-10 -2 z M100 70 l-10 2 l2 26 l10 -2 z" },
    { group: "glutes", d: "M42 110 h17 v18 q-12 2 -18 -4 z M61 110 h17 l1 14 q-6 6 -18 4 z" },
    { group: "hamstrings", d: "M42 132 h17 l-2 46 h-12 z M61 132 h17 l-3 46 h-12 z" },
    { group: "calves", d: "M45 186 h11 l-1 38 h-8 z M64 186 h11 l-2 38 h-8 z" },
  ],
};

const OUTLINE = "M60 6 a16 16 0 1 1 -0.1 0 z M48 38 h24 l6 10 q14 2 20 14 l8 36 l-8 2 l-8 -30 l-2 22 l2 32 l-4 104 h-14 l-4 -86 l-4 86 h-14 l-4 -104 l2 -32 l-2 -22 l-8 30 l-8 -2 l8 -36 q6 -12 20 -14 z";

function Body({ side, rows, selected, onSelect, titleId }: { side: Side; rows: Map<MuscleGroup, XrayGroup>; selected?: MuscleGroup; onSelect?: (group: MuscleGroup) => void; titleId: string }) {
  return <svg className="xrayBody" viewBox="0 0 120 240" role="img" aria-labelledby={titleId} preserveAspectRatio="xMidYMid meet">
    <title id={titleId}>{side === "front" ? "Силуэт спереди" : "Силуэт сзади"}: группы с нагрузкой за неделю залиты жёлтым</title>
    <path d={OUTLINE} className="xrayOutline" />
    {REGIONS[side].map(({ group, d }) => {
      const row = rows.get(group);
      const intensity = row?.intensity ?? 0;
      return <path key={`${side}-${group}`} d={d} className={`xrayRegion${row?.spike ? " spike" : ""}${selected === group ? " selected" : ""}`} style={{ fillOpacity: intensity > 0 ? intensity : 0.06 }} onClick={onSelect && row ? () => onSelect(group) : undefined} />;
    })}
  </svg>;
}

export function XRay({ rows, compact, title = XRAY_PHRASES.title }: { rows: XrayGroup[]; compact?: boolean; title?: string }) {
  const [side, setSide] = useState<Side>("front");
  const [selected, setSelected] = useState<MuscleGroup | undefined>();
  const titleId = useId();
  const byGroup = new Map(rows.map((row) => [row.group, row]));
  const active = rows.filter((row) => row.sets > 0);
  const spike = active.some((row) => row.spike);
  const open = selected ? byGroup.get(selected) : undefined;
  return <section className={`xray${compact ? " compact" : ""}`} aria-label="Рентген нагрузки">
    <div className="xrayHead">
      <Caption as="h2" size={compact ? "sm" : "md"} text={title} />
      {spike ? <Caption size="sm" className="xraySpike" text={XRAY_PHRASES.spike} /> : null}
    </div>
    {compact ? null : <Segmented<Side> label="Сторона силуэта" value={side} onChange={setSide} options={[{ value: "front", label: "Спереди" }, { value: "back", label: "Сзади" }]} />}
    <div className="xrayStage">
      {compact
        ? <><Body side="front" rows={byGroup} titleId={`${titleId}-f`} /><Body side="back" rows={byGroup} titleId={`${titleId}-b`} /></>
        : <Body side={side} rows={byGroup} selected={selected} onSelect={(group) => setSelected((value) => value === group ? undefined : group)} titleId={titleId} />}
    </div>
    <ul className="xrayList">
      {rows.map((row) => <li key={row.group} className={row.spike ? "spike" : undefined}>
        <button type="button" className="xrayRow" aria-expanded={!compact ? selected === row.group : undefined} disabled={compact} onClick={() => setSelected((value) => value === row.group ? undefined : row.group)}>
          <span className="xrayName">{row.label}</span>
          <span className="xrayMeta">{row.sets > 0 ? `${XRAY_PHRASES.sets(row.sets)} · ${XRAY_PHRASES.volume(row.volumeKg)}` : "за неделю нет"}</span>
          {row.daysSince != null ? <span className="xrayBar days"><i style={{ width: `${Math.max(6, 100 - Math.min(100, row.daysSince * 100 / 14))}%` }} />{XRAY_PHRASES.days(row.daysSince)}</span> : null}
          {!compact && row.percentOfAverage != null ? <span className={`xrayBar load${row.spike ? " spike" : ""}`}><i style={{ width: `${Math.min(100, row.percentOfAverage / 2)}%` }} />{XRAY_PHRASES.load(row.percentOfAverage)}</span> : null}
        </button>
      </li>)}
    </ul>
    {open && !compact ? <div className="xrayDetail" role="region" aria-label={`Упражнения: ${open.label}`}>
      <Caption size="sm">{open.label}</Caption>
      {open.exercises.length ? <ul>{open.exercises.map((item) => <li key={item.name}><span>{item.name}</span><span>{XRAY_PHRASES.sets(item.sets)} · {XRAY_PHRASES.volume(item.volumeKg)}</span></li>)}</ul> : <p className="muted">За неделю подходов нет.</p>}
    </div> : null}
  </section>;
}
