"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Caption, Chip } from "@/components/ds";
import { Coach } from "@/components/mascot";
import { TelegramSettings } from "@/components/telegram-settings";
import { useTrackerState } from "@/components/tracker-state";
import { addBrandProgram, BRAND_PROGRAMS, ONBOARDING_GOALS, type OnboardingGoal } from "@/lib/brand-programs";
import { getLocalDate } from "@/lib/tracker";

// Как в привычках: 0 — воскресенье, 1 — понедельник.
const WEEKDAYS = [{ day: 1, label: "Пн" }, { day: 2, label: "Вт" }, { day: 3, label: "Ср" }, { day: 4, label: "Чт" }, { day: 5, label: "Пт" }, { day: 6, label: "Сб" }, { day: 0, label: "Вс" }];
const scheduleText = (days: number[], time: string) => `${WEEKDAYS.filter((item) => days.includes(item.day)).map((item) => item.label).join(", ")} · ${time}`;

/** Онбординг после первого входа. Любой шаг можно пропустить; в конце ставится `onboardedAt`. */
export default function OnboardingPage() {
  const router = useRouter();
  const { state, update } = useTrackerState();
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState<OnboardingGoal | undefined>(state?.goal);
  const [days, setDays] = useState<number[]>([1, 3, 5]);
  const [time, setTime] = useState("19:00");
  const [programs, setPrograms] = useState<string[]>([]);
  if (!state) return <main className="shell"><p>Загружаю…</p></main>;
  const finish = () => {
    const today = getLocalDate();
    update((previous) => {
      let next = { ...previous, onboardedAt: previous.onboardedAt ?? new Date().toISOString(), ...(goal ? { goal } : {}) };
      if (days.length) {
        const workout = next.habits.find((habit) => !habit.archived && habit.type === "workout");
        next = workout
          ? { ...next, habits: next.habits.map((habit) => habit.id === workout.id ? { ...habit, targetDays: days.length, daysOfWeek: days, time, schedule: scheduleText(days, time) } : habit) }
          : { ...next, habits: [...next.habits, { id: "gym", createdAt: today, title: "Тренировка", type: "workout", targetDays: days.length, daysOfWeek: days, time, schedule: scheduleText(days, time) }] };
      }
      for (const id of programs) next = addBrandProgram(next, id, today);
      return next;
    });
    router.push("/today");
  };
  const skip = () => { update((previous) => ({ ...previous, onboardedAt: previous.onboardedAt ?? new Date().toISOString() })); router.push("/today"); };
  const toggle = (list: number[], value: number) => list.includes(value) ? list.filter((item) => item !== value) : [...list, value].sort((a, b) => a - b);
  return <main className="shell appPage onboarding">
    <p className="muted onboardingStep" aria-live="polite">Шаг {step + 1} из 5</p>
    {step === 0 && <section className="onboardingCard">
      <Coach pose="wave" size={240} priority />
      <Caption as="h1" size="lg" text="Привет, это *Ритм*. Программы из тгк kacharium теперь с таймером" />
    </section>}
    {step === 1 && <section className="onboardingCard">
      <Caption as="h1" size="lg" text="Твоя *цель*" />
      <p className="muted">Просто подпись для тебя. План и подсказки от неё не меняются.</p>
      <div className="chipRow" role="group" aria-label="Цель">{ONBOARDING_GOALS.map((item) => <Chip key={item.id} pressed={goal === item.id} onClick={() => setGoal(item.id)}>{item.label}</Chip>)}</div>
    </section>}
    {step === 2 && <section className="onboardingCard">
      <Caption as="h1" size="lg" text="Дни *тренировок*" />
      <div className="chipRow" role="group" aria-label="Дни недели">{WEEKDAYS.map((item) => <Chip key={item.day} pressed={days.includes(item.day)} onClick={() => setDays(toggle(days, item.day))}>{item.label}</Chip>)}</div>
      <label className="fieldLabel">Время<input type="time" value={time} onChange={(event) => setTime(event.target.value || "19:00")} /></label>
      <p className="muted">Цель недели: {days.length} {days.length === 1 ? "тренировка" : days.length < 5 ? "тренировки" : "тренировок"}.</p>
    </section>}
    {step === 3 && <section className="onboardingCard">
      <Caption as="h1" size="lg" text="Программа из *тгк*" />
      <ul className="onboardingPrograms">{BRAND_PROGRAMS.map((program) => <li key={program.id}>
        <Chip pressed={programs.includes(program.id)} onClick={() => setPrograms(programs.includes(program.id) ? programs.filter((id) => id !== program.id) : [...programs, program.id])}>{program.title} <small>({program.note})</small></Chip>
        <small className="muted">{program.template.exercises.map((exercise) => exercise.name).join(" · ")}</small>
      </li>)}</ul>
    </section>}
    {step === 4 && <section className="onboardingCard">
      <Caption as="h1" size="lg" text="Подключи *Telegram*" />
      <p className="muted">Напоминания о привычках и конце отдыха. Можно пропустить и включить позже в настройках.</p>
      <TelegramSettings />
    </section>}
    <div className="onboardingActions">
      {step < 4 ? <Button variant="primary" size="lg" block onClick={() => setStep(step + 1)}>Дальше</Button> : <Button variant="primary" size="lg" block onClick={finish}>Готово</Button>}
      <Button variant="ghost" block onClick={step < 4 ? skip : finish}>{step < 4 ? "Пропустить" : "Позже"}</Button>
    </div>
    <p className="onboardingMoreRow"><Link className="onboardingMore" href="/pro">Промокод и Pro</Link></p>
  </main>;
}
