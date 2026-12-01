"use client";

import Link from "next/link";
import { Download, Plus, Save, Trash2, Trophy } from "lucide-react";
import { useEffect, useState, type ChangeEvent } from "react";
import { AppNav } from "@/components/app-nav";
import { AppSelect } from "@/components/app-select";
import { BarChart, LineChart } from "@/components/charts";
import { Button, IconButton, ProgressTabs, Segmented } from "@/components/ds";
import { PrivatePhoto } from "@/components/private-photo";
import { useTrackerState } from "@/components/tracker-state";
import { EmptyState, HeaderAction, Notice, PageHeader, StatTile, useConfirm } from "@/components/ui";
import { XRay } from "@/components/xray";
import { muscleGroupIndex, xrayWeek } from "@/lib/xray";
import { calculateWorkoutTotals, formatLocalDate, getLocalDate, normalizeDecimalInput, russianWord } from "@/lib/tracker";
import { sleepFromEvents } from "@/lib/habits";
import { observationSeries, weeklyVolume, type ObservationMetric } from "@/lib/stats";
import { recentRecords } from "@/lib/exercises";
import { createClient } from "@/lib/supabase/client";

async function blobDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as string); reader.onerror = () => reject(new Error("Не удалось прочитать фото")); reader.readAsDataURL(blob); });
}

export default function ProgressPage() {
  const { state, update, storageError, userId } = useTrackerState();
  const today = getLocalDate();
  const [date, setDate] = useState(today);
  const [energy, setEnergy] = useState("");
  const [sleep, setSleep] = useState("");
  const [weight, setWeight] = useState("");
  const [skin, setSkin] = useState<"better" | "same" | "worse" | "unknown">("unknown");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { confirm, dialog } = useConfirm();
  const [metric, setMetric] = useState<ObservationMetric>("weightKg");
  const [allHistory, setAllHistory] = useState(false);
  const observation = state?.observations.find((item) => item.date === date);
  const observationKey = JSON.stringify(observation ?? null);
  const computedSleep = state ? sleepFromEvents(state.habits,state.completions,date) : undefined;
  useEffect(() => {
    setEnergy(observation ? String(observation.energy) : "");
    setSleep(observation ? String(observation.sleep) : computedSleep == null ? "" : String(computedSleep));
    setWeight(observation?.weightKg == null ? "" : String(observation.weightKg));
    setSkin(observation?.skin ?? "unknown"); setNote(observation?.note ?? "");
  // Reload the form only when the stored mark really changed, not when sync hands over an equal copy.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [observationKey, computedSleep]);
  if (!state) return <main className="shell"><p>Загружаю показатели…</p></main>;
  const sessions = state as import("@/lib/workout-session").SessionTrackerState;
  const blocked = new Set((sessions.workoutSessions ?? []).filter((s) => s.status === "active" || s.status === "cancelled").map((s) => s.workoutId));
  const workouts = state.workouts.filter((w) => !blocked.has(w.id) && calculateWorkoutTotals(w).completedSets > 0);
  const volume = workouts.reduce((sum,w) => sum + calculateWorkoutTotals(w).volumeKg,0);
  const metrics: Array<[ObservationMetric, string, string]> = [["weightKg", "Масса", "кг"], ["sleep", "Сон", "ч"], ["energy", "Энергия", "из 10"]];
  const [, metricLabel, metricUnit] = metrics.find(([id]) => id === metric)!;
  const volumeBars = weeklyVolume(workouts, today, 8);
  const records = recentRecords(sessions);
  const xrayRows = xrayWeek(workouts, today, muscleGroupIndex([...(sessions.workoutTemplates ?? []), ...state.workouts].flatMap((w) => w.exercises)));
  function save() {
    const e = normalizeDecimalInput(energy); const s = normalizeDecimalInput(sleep); const w = weight.trim() ? normalizeDecimalInput(weight) : undefined;
    if (e == null || e > 10 || s == null || s > 24 || (w !== undefined && (w == null || w <= 0 || w > 500)) || !date || date > today) { setMessage("Энергия: 0–10, сон: 0–24 ч, масса: больше 0 и до 500 кг. Укажите дату не позднее сегодня."); return; }
    if (update((previous) => ({ ...previous, observations: [...previous.observations.filter((o) => o.date !== date), { id: observation?.id ?? `observation-${date}`,date,energy:e,sleep:s,skin,note:note.trim(),...(w == null ? {} : { weightKg:w }) }] }))) setMessage("Отметка сохранена на устройстве.");
  }
  async function exportState() {
    setBusy(true); setMessage("");
    try {
      const photos = await Promise.all((state!.photos ?? []).map(async (photo) => {
        if (!photo.storagePath) return photo;
        const { data,error } = await createClient().storage.from("progress-photos").download(photo.storagePath);
        if (error || !data) throw new Error("Не удалось загрузить фото для полного экспорта. Проверьте соединение.");
        return { ...photo,dataUrl:await blobDataUrl(data) };
      }));
      const url = URL.createObjectURL(new Blob([JSON.stringify({ ...state,photos },null,2)],{ type:"application/json" }));
      const link = document.createElement("a"); link.href=url; link.download=`ritm-export-${today}.json`; link.click(); setTimeout(() => URL.revokeObjectURL(url),1000);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Экспорт не удался."); }
    finally { setBusy(false); }
  }
  async function addPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file=event.target.files?.[0]; event.target.value="";
    if (!file) return;
    if (file.size>5*1024*1024 || !["image/jpeg","image/png","image/webp"].includes(file.type)) { setMessage("Выберите JPG, PNG или WebP до 5 МБ."); return; }
    if (!navigator.onLine || !userId || userId === "demo") { setMessage("Для загрузки приватного фото нужен вход и интернет."); return; }
    setBusy(true); setMessage("");
    try {
      const path=`${userId}/${crypto.randomUUID()}.${file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"}`;
      const { error } = await createClient().storage.from("progress-photos").upload(path,file,{ contentType:file.type,upsert:false });
      if (error) throw new Error("Фото не загружено. Проверьте соединение и попробуйте снова.");
      if (!update((previous) => ({ ...previous,photos:[...(previous.photos ?? []),{ id:`photo-${crypto.randomUUID()}`,date,name:file.name,storagePath:path,dataUrl:"" }] }))) throw new Error("Фото загружено, но ссылка не сохранилась на устройстве. Освободите место.");
      setMessage("Фото загружено в приватное хранилище.");
    } catch (e) { setMessage(e instanceof Error ? e.message : "Фото не загружено."); }
    finally { setBusy(false); }
  }
  async function removePhoto(photo: { id: string; name: string; storagePath?: string }) {
    const remote = Boolean(photo.storagePath && userId && userId !== "demo");
    const message = remote
      ? `Убрать фото «${photo.name}» из журнала и удалить файл из хранилища? Вернуть его будет нельзя.`
      : `Убрать фото «${photo.name}» из журнала? Отдельного файла в хранилище нет.`;
    if (!(await confirm(message, { danger: true, confirmLabel: "Убрать" }))) return;
    if (remote && photo.storagePath) {
      const { error } = await createClient().storage.from("progress-photos").remove([photo.storagePath]);
      if (error) { setMessage("Файл в хранилище не удалился. Фото осталось в журнале. Проверьте соединение и повторите."); return; }
    }
    if (update((previous) => ({ ...previous, photos: previous.photos?.filter((item) => item.id !== photo.id) }))) setMessage(remote ? "Фото убрано из журнала, файл удалён из хранилища." : "Фото убрано из журнала.");
  }
  return <main className="shell appPage"><PageHeader eyebrow="Показатели" title="Прогресс" actions={<HeaderAction onClick={exportState} icon={Download} label="Экспорт" ariaLabel="Экспорт данных и фото" />} />
    <ProgressTabs active="overview" />
    {storageError && <Notice tone="warning">{storageError}</Notice>}{message && <Notice tone={/не |Не |нужен|Выберите|Энергия:/.test(message) ? "warning" : "success"}>{message}</Notice>}
    <section className="actionSection">{xrayRows.length ? <XRay rows={xrayRows} /> : <EmptyState figure="empty" title="Запиши первую *тренировку*">Здесь появится «Рентген»: объём и подходы по группам мышц за неделю.</EmptyState>}</section>
    <div className="summaryMetrics"><StatTile value={workouts.length} label={russianWord(workouts.length, "тренировка", "тренировки", "тренировок")} /><StatTile value={volume.toLocaleString("ru-RU")} label="кг объёма" /><StatTile value={state.completions.filter((c) => c.outcome !== "skipped").length} label={russianWord(state.completions.filter((c) => c.outcome !== "skipped").length, "отметка", "отметки", "отметок")} /></div>
    <section className="actionSection">
      <div className="sectionHeading"><h2>Объём по неделям</h2><span className="muted">кг</span></div>
      <BarChart title="Объём по неделям" unit="кг" bars={volumeBars} emptyText="Объём появится после первой записанной тренировки." />
    </section>
    {records.length > 0 && <section className="actionSection">
      <div className="sectionHeading"><h2>Рекорды</h2><Link className="muted sectionLink" href="/exercises">Все упражнения</Link></div>
      <div className="recordList">{records.map((record) => <Link className="recordRow" href={`/exercises/${encodeURIComponent(record.key)}`} key={record.key}>
        <Trophy size={18} className="accentIcon" />
        <span><strong>{record.name}</strong><small>{formatLocalDate(record.date)}</small></span>
        <b>{String(record.weightKg).replace(".", ",")} кг × {record.reps}</b>
      </Link>)}</div>
    </section>}
    <section className="actionSection">
      <div className="sectionHeading"><h2>Динамика</h2></div>
      <div className="metricPicker"><Segmented<ObservationMetric> label="Показатель" value={metric} onChange={setMetric} options={metrics.map(([id, label]) => ({ value: id, label }))} /></div>
      <LineChart title={metricLabel} unit={metricUnit} points={observationSeries(state.observations, metric)} emptyText={`Отметьте «${metricLabel.toLowerCase()}» хотя бы в два разных дня, чтобы увидеть график.`} />
    </section>
    <section className="formCard observationEditor"><h2>Отметка дня</h2><div className="formGrid"><label className="wide">Дата<input name="observation-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label><label>Энергия, 0–10<input name="observation-energy" inputMode="decimal" value={energy} onChange={(e) => setEnergy(e.target.value)} /></label><label>Сон, часов<input name="observation-sleep" inputMode="decimal" value={sleep} onChange={(e) => setSleep(e.target.value)} /></label><label>Масса, кг<input name="observation-weight" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} /></label><label className="wide">Самочувствие<AppSelect value={skin} onChange={(value) => setSkin(value as typeof skin)}><option value="unknown">Не указано</option><option value="better">Лучше</option><option value="same">Без изменений</option><option value="worse">Хуже</option></AppSelect></label></div><label>Заметка<textarea name="observation-note" value={note} maxLength={4000} onChange={(e) => setNote(e.target.value)} rows={3} /></label><Button variant="primary" size="lg" block icon={Save} onClick={save}>Сохранить отметку</Button></section>
    <section className="formCard photoEditor"><div className="sectionHeading"><h2>Фото прогресса</h2><label className="btn btn-secondary btn-sm photoUpload"><Plus size={18} />{busy ? "Загрузка…" : "Добавить фото"}<input name="progress-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={addPhoto} /></label></div><div className="photoGrid">{state.photos?.map((photo) => <figure key={photo.id}><PrivatePhoto path={photo.storagePath} dataUrl={photo.dataUrl} name={photo.name} /><figcaption><span>{formatLocalDate(photo.date)}</span><button className="secondary dangerButton" aria-label={`Убрать фото ${photo.name}`} title="Убрать фото из журнала" onClick={() => void removePhoto(photo)}><Trash2 size={17} />Убрать</button></figcaption></figure>)}</div></section>
    {state.observations.length > 0 && <section className="actionSection">
      <div className="sectionHeading"><h2>История отметок</h2><span className="muted">{state.observations.length}</span></div>
      <div className="obsList">{[...state.observations].sort((a, b) => b.date.localeCompare(a.date)).slice(0, allHistory ? undefined : 5).map((o) => <article className="obsCard" key={o.id}>
        <button type="button" className="obsMain" aria-label={`Открыть отметку за ${formatLocalDate(o.date)}`} onClick={() => { setDate(o.date); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
          <strong>{formatLocalDate(o.date)}</strong>
          <span>Энергия {o.energy}/10 · Сон {o.sleep} ч{o.weightKg == null ? "" : ` · ${o.weightKg} кг`}</span>
          {o.note && <small>{o.note}</small>}
        </button>
        <IconButton plain label={`Удалить отметку за ${formatLocalDate(o.date)}`} icon={Trash2} size={20} onClick={async () => { if (await confirm(`Удалить отметку за ${formatLocalDate(o.date)}?`, { danger: true })) update((previous) => ({ ...previous, observations: previous.observations.filter((item) => item.id !== o.id) })); }} />
      </article>)}</div>
      {state.observations.length > 5 && <Button block onClick={() => setAllHistory((value) => !value)}>{allHistory ? "Свернуть" : `Показать все (${state.observations.length})`}</Button>}
    </section>}
    <AppNav active="progress" />{dialog}</main>;
}
