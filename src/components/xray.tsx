"use client";

import { useId, useRef, useState } from "react";
import { Caption, Segmented } from "@/components/ds";
import { BODY_MAP, BODY_VIEWBOX, groupsOnSide, type BodySide } from "@/lib/body-map";
import { roundedPath } from "@/lib/body-shape";
import { XRAY_PHRASES, type MuscleGroup, type XrayGroup } from "@/lib/xray";

/**
 * «Рентген» в стиле инфографики канала: анатомическая карта спереди и сзади (react-body-highlighter, MIT — см. body-map.ts).
 * Неактивные мышцы приглушённо-серые, с нагрузкой — жёлтые (насыщенность по доле объёма), резкий рост — красные.
 * Рядом всегда текстовый список групп: для скринридера, для тех, кто не различает цвета, и как крупные зоны нажатия.
 */

const FRONT = groupsOnSide("front");
const BACK = groupsOnSide("back");
const sideHint = (group: MuscleGroup) => FRONT.has(group) && BACK.has(group) ? "спереди и сзади" : FRONT.has(group) ? "спереди" : BACK.has(group) ? "сзади" : "";

function Body({ side, rows, selected, onSelect, titleId }: { side: BodySide; rows: Map<MuscleGroup, XrayGroup>; selected?: MuscleGroup; onSelect?: (group: MuscleGroup) => void; titleId: string }) {
  return <svg className="xrayBody" viewBox={BODY_VIEWBOX} role="img" aria-labelledby={titleId} preserveAspectRatio="xMidYMid meet">
    <title id={titleId}>{side === "front" ? "Силуэт спереди" : "Силуэт сзади"}: группы с нагрузкой за неделю залиты жёлтым, резкий рост — красным</title>
    {BODY_MAP[side].map((shape, index) => {
      const row = shape.group ? rows.get(shape.group) : undefined;
      const active = Boolean(row && row.sets > 0);
      const tappable = Boolean(onSelect && shape.group && row);
      const className = `xrayPart${active ? " active" : ""}${row?.spike ? " spike" : ""}${shape.group && selected === shape.group ? " selected" : ""}${shape.group ? "" : " body"}`;
      return <g key={`${side}-${index}`} data-group={shape.group ?? undefined} onClick={tappable ? () => onSelect!(shape.group!) : undefined} className={tappable ? "xrayTap" : undefined}>
        {/* Невидимая широкая обводка расширяет зону нажатия маленьких мышц. */}
        {tappable ? <polygon points={shape.points} className="xrayHit" /> : null}
        {/* Скруглённые углы: одна и та же карта в Прогрессе, итоге и на странице упражнения. */}
        <path d={roundedPath(shape.points)} className={className} style={active ? { fillOpacity: 0.45 + 0.55 * (row?.intensity ?? 0) } : undefined} />
      </g>;
    })}
  </svg>;
}

/** `period` — подпись под строкой вместо «N дн. с прошлой нагрузки», когда строки посчитаны не за неделю. */
export function XRay({ rows, compact, title = XRAY_PHRASES.title, period }: { rows: XrayGroup[]; compact?: boolean; title?: string; period?: string }) {
  const [side, setSide] = useState<BodySide>("front");
  const [selected, setSelected] = useState<MuscleGroup | undefined>();
  const titleId = useId();
  const list = useRef<HTMLUListElement>(null);
  const byGroup = new Map(rows.map((row) => [row.group, row]));
  const spike = rows.some((row) => row.sets > 0 && row.spike);
  const open = selected ? byGroup.get(selected) : undefined;
  // Полный вид: список по выбранной стороне (плюс «Другое»); мини-вид показывает обе стороны и помечает сторону.
  const visible = compact ? rows : rows.filter((row) => row.group === "other" || (side === "front" ? FRONT : BACK).has(row.group));
  const select = (group: MuscleGroup) => {
    setSelected((value) => value === group ? undefined : group);
    window.requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-group="${group}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  };
  const changeSide = (next: BodySide) => {
    setSide(next);
    if (selected && !(next === "front" ? FRONT : BACK).has(selected)) setSelected(undefined);
  };
  return <section className={`xray${compact ? " compact" : ""}`} aria-label="Рентген нагрузки">
    <div className="xrayHead">
      <Caption as="h2" size={compact ? "sm" : "md"} text={title} />
      {spike ? <Caption size="sm" className="xraySpike" text={XRAY_PHRASES.spike} /> : null}
    </div>
    {compact ? null : <Segmented<BodySide> label="Сторона силуэта" value={side} onChange={changeSide} options={[{ value: "front", label: "Спереди" }, { value: "back", label: "Сзади" }]} />}
    <div className="xrayStage">
      {compact
        ? <><Body side="front" rows={byGroup} titleId={`${titleId}-f`} /><Body side="back" rows={byGroup} titleId={`${titleId}-b`} /></>
        : <Body side={side} rows={byGroup} selected={selected} onSelect={select} titleId={titleId} />}
    </div>
    <ul className="xrayList" ref={list}>
      {visible.map((row) => <li key={row.group} data-group={row.group} className={`${row.spike ? "spike" : ""}${selected === row.group ? " selected" : ""}`.trim() || undefined}>
        <button type="button" className="xrayRow" aria-expanded={!compact ? selected === row.group : undefined} disabled={compact} onClick={() => select(row.group)}>
          <span className="xrayName">{row.label}{compact && sideHint(row.group) ? <small className="xraySide">{"\u00a0· "}{sideHint(row.group)}</small> : null}</span>
          <span className="xrayMeta">{row.sets > 0 ? `${XRAY_PHRASES.sets(row.sets)} · ${XRAY_PHRASES.amount(row.volumeKg, row.reps)}` : "за неделю нет"}</span>
          {row.daysSince != null ? <span className="xrayStat days"><span className="xrayStatLabel">{period ?? XRAY_PHRASES.days(row.daysSince)}</span><span className="xrayTrack"><i style={{ width: `${Math.max(6, 100 - Math.min(100, row.daysSince * 100 / 14))}%` }} /></span></span> : null}
          {!compact && row.percentOfAverage != null ? <span className={`xrayStat load${row.spike ? " spike" : ""}`}><span className="xrayStatLabel">{XRAY_PHRASES.load(row.percentOfAverage)}</span><span className="xrayTrack"><i style={{ width: `${Math.min(100, row.percentOfAverage / 2)}%` }} /></span></span> : null}
        </button>
      </li>)}
    </ul>
    {open && !compact ? <div className="xrayDetail" role="region" aria-label={`Упражнения: ${open.label}`}>
      <Caption size="sm">{open.label}</Caption>
      {open.exercises.length ? <ul>{open.exercises.map((item) => <li key={item.name}><span>{item.name}</span><span>{XRAY_PHRASES.sets(item.sets)} · {XRAY_PHRASES.amount(item.volumeKg, item.reps)}</span></li>)}</ul> : <p className="muted">За неделю подходов нет.</p>}
    </div> : null}
  </section>;
}
