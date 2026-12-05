"use client";

import { Notice } from "./ui";
import { TimeInput } from "./time-input";
import { useTrackerState } from "./tracker-state";
import { DEFAULT_MORNING_TIME, deviceTimeZone } from "@/lib/morning-plan";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink, RefreshCw, Send, Unplug } from "lucide-react";

type Status = "loading" | "connected" | "pending" | "expired" | "disconnected" | "error" | "unavailable";
const labels: Record<Status, string> = { loading: "Проверяем подключение", connected: "Подключён", pending: "Ожидаем запуск бота", expired: "Срок ссылки истёк", disconnected: "Не подключён", error: "Ошибка доставки", unavailable: "Нет связи с сервером" };

/** Утреннее «План на сегодня» в Telegram: по умолчанию выключено, время — по часовому поясу устройства. */
function MorningPlanSetting({ connected }: { connected: boolean }) {
  const { state, update } = useTrackerState();
  if (!state) return null;
  const morning = state.telegramMorning;
  const enabled = morning?.enabled === true;
  const time = morning?.time ?? DEFAULT_MORNING_TIME;
  const zone = morning?.timeZone ?? deviceTimeZone();
  const save = (patch: Partial<{ enabled: boolean; time: string }>) => update((previous) => ({ ...previous, telegramMorning: { enabled: previous.telegramMorning?.enabled ?? false, time: previous.telegramMorning?.time ?? DEFAULT_MORNING_TIME, ...patch, timeZone: deviceTimeZone() } }));
  return <ul className="reminderList">
    <li className={enabled ? "ready open" : "ready"}>
      <div className="reminderTop">
        <label className="reminderToggle">
          <input name="telegram-morning" type="checkbox" aria-label="План на сегодня в Telegram" checked={enabled} onChange={(event) => save({ enabled: event.target.checked })} />
          <span><strong>План на сегодня</strong><small>{enabled ? `каждое утро в ${time}: тренировка по программе и привычки` : "выключено"}</small></span>
        </label>
      </div>
      {enabled && !connected && <p className="fieldHint muted">Придёт, когда Telegram будет подключён.</p>}
      {enabled && <div className="reminderBody">
        <label className="fieldLabel">Время ({zone === "Europe/Moscow" ? "по Москве" : zone})<TimeInput className="reminderTime" name="telegram-morning-time" aria-label="Время плана на сегодня" value={time} onChange={(value) => save({ time: value })} /></label>
      </div>}
    </li>
  </ul>;
}

export function TelegramSettings() {
  const [status, setStatus] = useState<Status>("loading");
  const [link, setLink] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    setStatus((current) => current === "connected" || current === "pending" ? current : "loading");
    setFailed(false);
    // Не ждём дольше 3 с: без ответа — «Нет связи с сервером» и «Повторить».
    const controller = new AbortController();
    let timer = 0;
    const timeout = new Promise<never>((_, reject) => { timer = window.setTimeout(() => { reject(new Error("timeout")); controller.abort(); }, 3000); });
    try {
      const response = await Promise.race([fetch("/api/telegram/link", { cache: "no-store", signal: controller.signal }), timeout]);
      const body = await response.json();
      if (!response.ok || !(body.status in labels)) throw new Error();
      setStatus(body.status);
      if (body.status === "connected") { setLink(""); setMessage("Telegram подключён к этому аккаунту."); }
    } catch {
      setFailed(true);
      // Таймаут — это тоже «нет связи», а не «не подключён»: подключение могло быть, просто сервер не ответил.
      setStatus("unavailable");
    } finally { window.clearTimeout(timer); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (!link) return;
    const interval = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 5000);
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", onFocus); };
  }, [link, refresh]);
  async function request(action: "connect" | "disconnect" | "test") {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(action === "test" ? "/api/telegram/test-job" : "/api/telegram/link", { method: action === "disconnect" ? "DELETE" : "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error === "telegram_not_linked" ? "Сначала подключите Telegram." : body.error === "telegram_unavailable" ? "Telegram временно недоступен. Попробуйте позже." : "Не удалось выполнить запрос. Повторите попытку.");
      if (action === "connect") {
        if (!body.link) throw new Error("Сервер не вернул ссылку. Повторите попытку.");
        setLink(body.link); setStatus("pending");
      } else if (action === "disconnect") { setLink(""); setStatus("disconnected"); }
      else setMessage("Тестовое сообщение отправлено — оно придёт в Telegram в течение минуты.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Нет связи с сервером."); }
    finally { setBusy(false); }
  }
  return <section className="settingsSection" aria-labelledby="telegram-heading">
    <header className="sectionHeading"><h2 id="telegram-heading">Telegram</h2><span className="connectionStatus" role="status">{labels[status]}</span></header>
    {link ? <div className="telegramConnect"><a className="primary" href={link} target="_blank" rel="noreferrer"><ExternalLink size={19} /> Открыть бота</a><p className="muted">Нажмите «Старт» в Telegram. Подтверждение появится здесь автоматически.</p></div>
      : <button className={status === "connected" ? "secondary" : "primary"} disabled={busy} onClick={() => request("connect")}><Send size={18} />{busy ? "Подождите…" : status === "connected" ? "Переподключить Telegram" : "Подключить Telegram"}</button>}
    <div className="settingsActions"><button className="secondary" disabled={busy} onClick={refresh}><RefreshCw size={17} /> {failed || status === "disconnected" ? "Повторить" : "Проверить подключение"}</button>
      {link && <button className="secondary" disabled={busy} onClick={() => request("connect")}>Создать новую ссылку</button>}
      {status === "connected" && <><button className="secondary" disabled={busy} onClick={() => request("test")}><Send size={17} /> Тестовое сообщение</button><button className="secondary dangerButton" disabled={busy} onClick={() => request("disconnect")}><Unplug size={17} /> Отключить</button></>}
    </div>
    {message && <Notice tone="info">{message}</Notice>}
    <MorningPlanSetting connected={status === "connected" || status === "error"} />
  </section>;
}
