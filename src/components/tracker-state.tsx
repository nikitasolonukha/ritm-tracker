"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { backupSyncConflict, clearSyncWriteIntent, getStorageKey, migrateState, readLegacyOffer, readOutboxAcks, readStateSafely, readSyncCheckpoint, readSyncWriteIntent, shouldShowLegacyOffer, writeLegacyOffer, writeSyncCheckpoint, writeSyncWriteIntent, writeOutboxAck, writeState, type TrackerState } from "@/lib/storage";
import { OFFLINE_SAVED_TEXT, acknowledgeSavedHabits, canSkipPoll, confirmedSyncWrite, syncErrorText, decideLostPutResponse, decideSyncDirection, prepareSyncPayload, syncFingerprint, type SyncWriteIntent } from "@/lib/sync";
import { mergeBackup, previewBackup } from "@/lib/backup";
import { setServiceWorkerAccount } from "@/lib/pwa";
import { isOfflineFallbackShown, readLastAccount, resolveAccountId, writeLastAccount } from "@/lib/offline-account";
import Link from "next/link";
import { usePathname } from "next/navigation";

type SyncConflict = { local: TrackerState; remote: TrackerState; remoteRevision: number };
export type SyncStatus = "idle" | "loading" | "dirty" | "syncing" | "offline" | "conflict" | "error";
type TrackerStore = { state: TrackerState | null; update: (mutator: (state: TrackerState) => TrackerState) => boolean; importLegacy: () => boolean; dismissLegacy: () => void; resolveSyncConflict: (choice: "local" | "remote") => boolean; retrySync: () => void; syncConflict?: SyncConflict; legacyState?: TrackerState; userId?: string; storageError?: string; syncStatus: SyncStatus };
const TrackerContext = createContext<TrackerStore | null>(null);

/** The server refused the content itself, so repeating the same request cannot help. */
class SyncRejected extends Error {}

async function request(input: string, init: RequestInit = {}) {
  const response = await fetch(input, { ...init, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (response.status === 401) {
    setServiceWorkerAccount();
    window.location.assign("/login?reason=expired");
    throw new Error("Войдите снова. Локальные записи сохранены.");
  }
  return response;
}

/** Просит сервис-воркер прислать «sync-now», когда вернётся сеть (где Background Sync есть). */
function requestBackgroundSync() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  void navigator.serviceWorker.ready.then((registration) => (registration as ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }).sync?.register("ritm-sync")).catch(() => undefined);
}

function useTrackerStateInternal(demoMode: boolean): TrackerStore {
  const pathname = usePathname();
  const [state, setState] = useState<TrackerState | null>(null);
  const [userId, setUserId] = useState<string>();
  const [storageError, setStorageError] = useState<string>();
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("loading");
  const [legacyState, setLegacyState] = useState<TrackerState>();
  const [syncConflict, setSyncConflict] = useState<SyncConflict>();
  const current = useRef<TrackerState | null>(null);
  const account = useRef<string | undefined>(undefined);
  const base = useRef<string | undefined>(undefined);
  const writeIntent = useRef<SyncWriteIntent | undefined>(undefined);
  const ready = useRef(false);
  const empty = useRef(false);
  const running = useRef(false);
  const again = useRef(false);
  const blocked = useRef(false);
  const alive = useRef(true);
  const debounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const acks = useRef(new Set<string>());
  const legacyAllowed = useRef(false);
  const rejected = useRef(false);
  /** Последняя неудачная сверка была из-за связи: пропущенная сверка должна снять «нет связи». */
  const offlineNotice = useRef(false);
  /** На этой странице уже была полная сверка с сервером (версия и предложение старых записей проверены). */
  const remoteSeen = useRef(false);
  const lastRaw = useRef<string | null>(null);
  useEffect(() => { if (userId) setServiceWorkerAccount(userId); }, [pathname, userId]);

  function persist(next: TrackerState) {
    const result = writeState(next, account.current);
    if (!result.ok) { setStorageError("Не удалось сохранить на устройстве. Освободите место или экспортируйте данные."); return false; }
    current.current = next;
    try { lastRaw.current = window.localStorage.getItem(getStorageKey(account.current)); } catch { /* the in-memory copy stays authoritative */ }
    setState(next);
    return true;
  }
  /** Another tab or the installed app may have written newer data: adopt it before changing anything. */
  function refreshFromStorage() {
    const id = account.current;
    if (!id || !ready.current) return;
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(getStorageKey(id)); } catch { return; }
    if (raw === null || raw === lastRaw.current) return;
    const loaded = readStateSafely(id);
    if (loaded.status !== "loaded") return;
    lastRaw.current = raw;
    current.current = loaded.state;
    setState(loaded.state);
  }
  function checkpoint(snapshot: TrackerState, revision: number) {
    const fingerprint = syncFingerprint(snapshot);
    if (account.current && !writeSyncCheckpoint(account.current, revision, fingerprint)) throw new Error("Не удалось сохранить подтверждение синхронизации.");
    base.current = fingerprint;
  }
  function conflict(remote: TrackerState, revision: number) {
    blocked.current = true;
    if (current.current) setSyncConflict({ local: current.current, remote, remoteRevision: revision });
    setSyncStatus("conflict");
    setStorageError("На двух устройствах есть изменения. Выберите копию; обе будут сохранены в резерве.");
  }
  async function deliverCommands(snapshot: TrackerState, syncAccount: string) {
    const types = ["workout.set.completed", "timer.rescheduled", "timer.cancelled"];
    for (const item of snapshot.outbox.filter((item) => types.includes(item.type) && ["pending", "failed", "sending"].includes(item.status))) {
      if (!alive.current || account.current !== syncAccount) return;
      if (!acks.current.has(item.id)) {
        const details = item.payload as { dueAt?: string; expiresAt?: string; message?: string } | undefined;
        const timer = item.type !== "workout.set.completed";
        const response = await request(timer ? "/api/workout/timer" : "/api/workout/command", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ commandKey: item.id, sourceEntityId: item.entityId, payload: { ...details, itemId: item.id }, sourceVersion: item.version ?? 1, ...(timer ? { action: item.type === "timer.cancelled" ? "cancel" : "reschedule" } : {}), dueAt: details?.dueAt, expiresAt: details?.expiresAt, message: details?.message ?? "Ритм: отдых завершён." }) });
        if (!alive.current || account.current !== syncAccount) return;
        if (!response.ok) throw new Error("Подход сохранён на устройстве, но сервер ещё не подтвердил уведомление. Повторите синхронизацию.");
        const saved = writeOutboxAck(item.id, syncAccount);
        if (!saved.ok) throw new Error("Не удалось сохранить подтверждение команды.");
        acks.current.add(item.id);
      }
      if (current.current && !persist({ ...current.current, outbox: current.current.outbox.map((entry) => entry.id === item.id ? { ...entry, status: "accepted" } : entry) })) throw new Error("Не удалось сохранить очередь.");
    }
  }
  async function sync() {
    if (!ready.current || !account.current || demoMode || !isSupabaseConfigured || !current.current || blocked.current) return;
    if (running.current) { again.current = true; return; }
    if (!navigator.onLine) { setSyncStatus("offline"); setStorageError(OFFLINE_SAVED_TEXT); requestBackgroundSync(); return; }
    running.current = true;
    const syncAccount = account.current;
    setSyncStatus("syncing");
    try {
      // На 409 при быстром сохранении — повтор полной сверкой (как было всегда).
      let fullCheck = false;
      do {
        again.current = false;
        // Быстрое сохранение: на устройстве подтверждённая сервером версия (сверка уже была на этой странице), отправка
        // не висит, есть свои изменения — сохраняем сразу, без запроса текущей версии. Сервер сверяет номер версии сам:
        // если на нём уже другая, ответит 409, и тогда делаем полную сверку с решением, как раньше.
        const known = account.current ? readSyncCheckpoint(syncAccount) : undefined;
        const fast = !fullCheck && remoteSeen.current && !writeIntent.current && !empty.current && known !== undefined && base.current === known.fingerprint && syncFingerprint(current.current!) !== known.fingerprint;
        let snapshot: TrackerState;
        let revision: number;
        if (fast) { snapshot = current.current!; revision = known!.revision; }
        else {
          const response = await request("/api/sync");
          if (!response.ok) throw new Error("Сервер временно недоступен. Данные сохранены на устройстве.");
          const remote = await response.json() as { payload?: TrackerState | null; version?: number; legacyImportAllowed?: boolean };
          if (!alive.current || account.current !== syncAccount) return;
          remoteSeen.current = true;
          legacyAllowed.current = remote.legacyImportAllowed === true;
          if (legacyAllowed.current) {
            const legacy = readStateSafely();
            const fingerprint = legacy.status === "loaded" ? syncFingerprint(legacy.state) : "";
            if (shouldShowLegacyOffer(legacy.status === "loaded", fingerprint, readLegacyOffer(syncAccount))) setLegacyState(legacy.state);
            else setLegacyState(undefined);
          } else setLegacyState(undefined);
          snapshot = current.current!;
          revision = remote.version ?? 0;
          // The previous page may have committed its PUT without receiving the response.
          if (confirmedSyncWrite(writeIntent.current, remote)) {
            checkpoint(remote.payload!, revision);
            if (!clearSyncWriteIntent(syncAccount, writeIntent.current!)) throw new Error("Не удалось сохранить подтверждение отправки.");
            writeIntent.current = undefined;
          }
          const direction = decideSyncDirection(snapshot, remote.payload, base.current, empty.current);
          if (direction === "conflict") { conflict(remote.payload!, revision); return; }
          if (direction === "download") {
            if (!persist(migrateState(remote.payload!))) throw new Error("Не удалось сохранить серверную копию на устройстве.");
            checkpoint(remote.payload!, revision);
            empty.current = false;
            if (alive.current && account.current === syncAccount && !again.current) setSyncStatus("idle");
            await deliverCommands(current.current!, syncAccount);
            if (!alive.current || account.current !== syncAccount) return;
            continue;
          }
          if (direction === "same") {
            checkpoint(remote.payload!, revision);
            empty.current = false;
            if (alive.current && account.current === syncAccount && !again.current) setSyncStatus("idle");
            await deliverCommands(snapshot, syncAccount);
            if (!alive.current || account.current !== syncAccount) return;
            if (current.current) {
              const prepared: TrackerState = acknowledgeSavedHabits(current.current, snapshot);
              if (prepared !== current.current && !persist(prepared)) throw new Error("Не удалось обновить очередь.");
            }
            continue;
          }
        }
        const payload = prepareSyncPayload(snapshot);
        const intent = { expectedRevision: revision, fingerprint: syncFingerprint(payload) };
        if (!writeSyncWriteIntent(syncAccount, intent)) throw new Error("Не удалось сохранить намерение отправки. Данные остались на устройстве.");
        writeIntent.current = intent;
        let savedRevision = revision;
        let put: Response | undefined;
        try {
          put = await request("/api/sync", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ payload, expectedRevision: revision }) });
        } catch {
          if (!alive.current || account.current !== syncAccount) return;
          const recovery = await request("/api/sync");
          if (!recovery.ok) throw new Error("Сервер не подтвердил сохранение. Локальная копия сохранена.");
          const checked = await recovery.json() as { payload?: TrackerState | null; version?: number };
          if (!alive.current || account.current !== syncAccount) return;
          const decision = decideLostPutResponse(payload, revision, checked);
          if (decision.action !== "accepted") {
            if (decision.action === "conflict" && checked.payload) { conflict(checked.payload, decision.revision); return; }
            throw new Error("Нет подтверждения сервера. Повторите синхронизацию.");
          }
          savedRevision = decision.revision;
        }
        if (!alive.current || account.current !== syncAccount) return;
        if (put?.status === 409 && fast) {
          // На сервере уже другая версия: отменяем намерение и повторяем полной сверкой.
          if (!clearSyncWriteIntent(syncAccount, intent)) throw new Error("Не удалось сохранить подтверждение отправки.");
          writeIntent.current = undefined;
          fullCheck = true;
          again.current = true;
          continue;
        }
        if (put?.status === 409) {
          const other = await put.json();
          if (!alive.current || account.current !== syncAccount) return;
          if (other.remote) conflict(other.remote, other.revision);
          else throw new Error("Данные изменились на другом устройстве. Повторите синхронизацию.");
          return;
        }
        if (put) {
          if (put.status === 400 || put.status === 422) throw new SyncRejected("Сервер не принял эти данные. Всё сохранено на устройстве: скачайте копию в Профиле, раздел «Данные», пока причину не устранят.");
          if (!put.ok) throw new Error("Сохранение на сервере не подтверждено. Локальная копия сохранена.");
          savedRevision = (await put.json()).revision;
        }
        if (!alive.current || account.current !== syncAccount) return;
        checkpoint(payload, savedRevision);
        if (!clearSyncWriteIntent(syncAccount, intent)) throw new Error("Не удалось сохранить подтверждение отправки.");
        writeIntent.current = undefined;
        empty.current = false;
        // Сервер подтвердил запись: статус «отправляем» гаснет сразу — и не ждёт ни доставки команд таймера, ни второй отправки
        // (её сбой покажет свою ошибку).
        if (alive.current && account.current === syncAccount) setSyncStatus("idle");
        // A recovered PUT still needs to deliver its durable commands.
        await deliverCommands(snapshot, syncAccount);
        if (!alive.current || account.current !== syncAccount) return;
        if (current.current) {
          const prepared: TrackerState = acknowledgeSavedHabits(current.current, payload);
          if (prepared !== current.current && !persist(prepared)) throw new Error("Не удалось обновить очередь.");
        }
      } while (again.current && !blocked.current && alive.current);
      offlineNotice.current = false;
      if (alive.current && account.current === syncAccount) { setSyncStatus("idle"); setStorageError(undefined); }
    } catch (error) {
      if (error instanceof SyncRejected) rejected.current = true;
      offlineNotice.current = !(error instanceof SyncRejected);
      if (alive.current && account.current === syncAccount) { setSyncStatus(error instanceof SyncRejected ? "error" : "offline"); setStorageError(error instanceof SyncRejected ? error.message : syncErrorText(error, navigator.onLine));
        // Без сети просим браузер разбудить нас, когда связь вернётся (Background Sync); online и visibilitychange тоже досылают очередь.
        if (!(error instanceof SyncRejected)) requestBackgroundSync(); }
    } finally { running.current = false; }
  }
  /** Фоновая сверка: сначала спрашиваем у сервера только номер версии и качаем всё, лишь если что-то изменилось. */
  async function pollSync() {
    if (!ready.current || !account.current || demoMode || !isSupabaseConfigured || !current.current || blocked.current || running.current) { void sync(); return; }
    try {
      const response = await request("/api/sync?probe=1");
      if (response.ok) {
        const probe = await response.json() as { version?: number };
        if (current.current && account.current && !running.current && canSkipPoll({ local: current.current, checkpoint: readSyncCheckpoint(account.current), writeIntent: writeIntent.current, remoteVersion: probe.version })) {
          if (offlineNotice.current) { offlineNotice.current = false; setSyncStatus("idle"); setStorageError(undefined); }
          return;
        }
      }
    } catch { /* нет связи или таймаут: полная сверка сама покажет статус */ }
    await sync();
  }
  function queueSync() {
    if (blocked.current) return;
    clearTimeout(debounce.current);
    // Короткая пауза склеивает изменения одного нажатия (подход + таймер); остальные склеит again, пока идёт отправка.
    debounce.current = setTimeout(() => { void sync(); }, 50);
  }

  useEffect(() => {
    alive.current = true;
    if (["/login", "/register", "/update-password"].includes(window.location.pathname) || /^\/(join|legal)\//.test(window.location.pathname)) return;
    async function initialize() {
      let id: string | undefined;
      if (demoMode) id = "demo";
      else {
        const client = createClient();
        // Без сети (или при сбое связи) не разлогиниваем: открываем локальную сессию и данные этого устройства.
        const resolved = await resolveAccountId({
          online: navigator.onLine,
          getUser: async () => { const { data, error } = await client.auth.getUser(); return { user: data.user, error }; },
          getSession: async () => ({ user: (await client.auth.getSession()).data.session?.user }),
          lastAccount: readLastAccount,
        });
        if (!alive.current) return;
        id = resolved.id;
        if (resolved.verified) writeLastAccount(id);
        if (!id) { setStorageError("Войдите, чтобы открыть свои данные."); setSyncStatus("error"); return; }
      }
      if (!alive.current) return;
      account.current = id;
      setUserId(id);
      setServiceWorkerAccount(id);
      acks.current = readOutboxAcks(id);
      base.current = readSyncCheckpoint(id!)?.fingerprint;
      writeIntent.current = readSyncWriteIntent(id!);
      const local = readStateSafely(id);
      empty.current = local.status === "empty";
      if (local.status === "corrupt" || local.status === "unsupported" || local.status === "unavailable") { setStorageError(local.error ?? "Локальная история повреждена. Исходная копия сохранена."); setSyncStatus("error"); blocked.current = true; return; }
      if (empty.current && !demoMode) {
        local.state = { ...local.state, habits: [], workoutTemplates: [] };
      }
      current.current = local.state;
      try { lastRaw.current = window.localStorage.getItem(getStorageKey(id)); } catch { /* ignore */ }
      setState(local.state);
      ready.current = true;
      setSyncStatus(demoMode ? "idle" : navigator.onLine ? "loading" : "offline");
      if (!demoMode) await sync();
    }
    void initialize().catch(() => { if (alive.current) { setSyncStatus("error"); setStorageError("Не удалось открыть аккаунт. Проверьте соединение."); } });
    const recover = () => { if (document.visibilityState === "visible" && navigator.onLine && !rejected.current) void pollSync(); };
    const onStorage = (event: StorageEvent) => { if (account.current && event.key === getStorageKey(account.current)) refreshFromStorage(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("online", recover);
    document.addEventListener("visibilitychange", recover);
    const onWorker = (event: MessageEvent) => { if (event.data?.type === "sync-now") recover(); };
    navigator.serviceWorker?.addEventListener("message", onWorker);
    const poll = setInterval(recover, 30_000);
    let subscription: { unsubscribe: () => void } | undefined;
    if (!demoMode && isSupabaseConfigured) subscription = createClient().auth.onAuthStateChange((event, session) => {
      if (account.current && (event === "SIGNED_OUT" || (session?.user.id && session.user.id !== account.current))) {
        writeLastAccount(undefined);
        ready.current = false; current.current = null; account.current = undefined; setState(null); setServiceWorkerAccount();
        window.location.assign("/login");
      }
    }).data.subscription;
    return () => { alive.current = false; ready.current = false; subscription?.unsubscribe(); clearInterval(poll); clearTimeout(debounce.current); window.removeEventListener("online", recover); navigator.serviceWorker?.removeEventListener("message", onWorker); window.removeEventListener("storage", onStorage); document.removeEventListener("visibilitychange", recover); };
  // The worker reads refs so rapid actions and recovery use the latest account snapshot.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoMode]);

  function update(mutator: (state: TrackerState) => TrackerState) {
    if (!ready.current || !current.current) return false;
    refreshFromStorage();
    const next=mutator(current.current);
    if (next===current.current) return true;
    if (!persist(next)) return false;
    empty.current = false;
    rejected.current = false;
    if (!demoMode) { setSyncStatus(blocked.current ? "conflict" : "dirty"); queueSync(); }
    return true;
  }
  function rememberLegacy(snapshot: TrackerState) {
    if (!account.current) return false;
    const remembered = writeLegacyOffer(account.current, syncFingerprint(snapshot));
    if (remembered) setLegacyState(undefined);
    return remembered;
  }
  function dismissLegacy() {
    if (legacyState) rememberLegacy(legacyState);
  }
  function importLegacy() {
    if (!legacyState || !account.current || !legacyAllowed.current) return false;
    const snapshot = legacyState;
    const preview = previewBackup(current.current!, { state: snapshot }, account.current);
    if (preview.unavailablePhotos) { setStorageError("В старой копии есть фото без файлов. Сначала сохраните её вместе с изображениями."); return false; }
    const saved = backupSyncConflict(account.current, 0, current.current!, snapshot);
    if (!saved.ok) { setStorageError("Не удалось создать резервную копию."); return false; }
    let imported = false;
    try { imported = update((previous) => mergeBackup(previous, { state: snapshot }, account.current!, { skipUnfinishedWorkouts: true })); }
    catch (error) { setStorageError(error instanceof Error ? error.message : "Не удалось объединить историю. Исходные данные сохранены."); }
    if (imported && !rememberLegacy(snapshot)) setLegacyState(undefined);
    return imported;
  }
  function resolveSyncConflict(choice: "local" | "remote") {
    if (!syncConflict || !account.current) return false;
    const saved = backupSyncConflict(account.current, syncConflict.remoteRevision, current.current!, syncConflict.remote);
    if (!saved.ok) { setStorageError("Не удалось сохранить резервные копии."); return false; }
    if (choice === "remote" && !persist(syncConflict.remote)) return false;
    checkpoint(syncConflict.remote, syncConflict.remoteRevision);
    blocked.current = false; setSyncConflict(undefined); setStorageError(undefined);
    setSyncStatus(choice === "remote" ? "idle" : "dirty");
    queueSync();
    return true;
  }
  return { state, update, importLegacy, dismissLegacy, resolveSyncConflict, retrySync: () => { rejected.current = false; if (!blocked.current) void sync(); }, syncConflict, legacyState, userId, storageError, syncStatus };
}

export function TrackerProvider({ children, demoMode = false }: { children: React.ReactNode; demoMode?: boolean }) {
  const store = useTrackerStateInternal(demoMode);
  return <TrackerContext.Provider value={store}>{!store.state && store.storageError && !isOfflineFallbackShown() ? <main className="shell"><h1>Не удалось открыть Ритм</h1><p role="alert">{store.storageError}</p><button className="secondary" onClick={() => window.location.reload()}>Повторить</button><Link className="primary" href="/login">Войти</Link></main> : children}</TrackerContext.Provider>;
}
export function useTrackerState() {
  const store = useContext(TrackerContext);
  if (!store) throw new Error("useTrackerState must be used inside TrackerProvider");
  return store;
}
