import { stableStringify } from "./tracker.ts";

export type SyncRecoveryRemote<T> = { payload?: T | null; version?: number };

export const OFFLINE_SAVED_TEXT = "Нет сети, сохранено на устройстве, отправим позже";

/**
 * Текст ошибки синхронизации для человека. Сетевые сбои браузера («Failed to fetch», «Load failed», «NetworkError…»),
 * таймаут и офлайн превращаются в одну русскую фразу; остальные сообщения уже написаны по-русски и проходят как есть.
 */
export function syncErrorText(error: unknown, online: boolean): string {
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
  const message = error instanceof Error ? error.message : "";
  const network = !online || name === "AbortError" || name === "TimeoutError" || /failed to fetch|load failed|networkerror|network request failed/i.test(message);
  if (network) return OFFLINE_SAVED_TEXT;
  return message || "Нет связи. Локальные данные сохранены.";
}
export type SyncWriteIntent = { expectedRevision: number; fingerprint: string };

export function syncFingerprint(state: { outbox?: Array<{ status: string }> }): string {
  return stableStringify({ ...state, outbox: state.outbox?.map((item) => ({ ...item, status: "transport" })) });
}

export function confirmedSyncWrite<T extends { outbox?: Array<{ status: string }> }>(intent: SyncWriteIntent | undefined, remote: SyncRecoveryRemote<T>): string | undefined {
  if (intent && remote.payload && (remote.version ?? 0) > intent.expectedRevision && syncFingerprint(remote.payload) === intent.fingerprint) return intent.fingerprint;
  return undefined;
}

export function decideSyncDirection(local: { outbox?: Array<{ status: string }> }, remote: typeof local | null | undefined, base?: string, localEmpty = false) {
  if (!remote) return "upload" as const;
  const localKey = syncFingerprint(local);
  const remoteKey = syncFingerprint(remote);
  if (localKey === remoteKey) return "same" as const;
  if (localEmpty || (base && base === localKey)) return "download" as const;
  if (base && base === remoteKey) return "upload" as const;
  return "conflict" as const;
}

/**
 * Можно ли пропустить фоновую сверку: на сервере та же версия, что мы уже подтвердили, на устройстве нет ни изменений
 * (отпечаток равен подтверждённому), ни неотправленных действий, ни незавершённой отправки. Иначе нужна полная сверка.
 */
export function canSkipPoll(input: { local: { outbox?: Array<{ status: string }>; [key: string]: unknown }; checkpoint?: { revision: number; fingerprint: string }; writeIntent?: unknown; remoteVersion?: number }): boolean {
  const { local, checkpoint, writeIntent, remoteVersion } = input;
  if (!checkpoint || writeIntent || typeof remoteVersion !== "number" || remoteVersion !== checkpoint.revision) return false;
  if (local.outbox?.some((item) => ["pending", "sending", "failed"].includes(item.status))) return false;
  return syncFingerprint(local) === checkpoint.fingerprint;
}

const syncOnlyOutboxTypes = new Set(["habit.completed", "habit.cancelled"]);

export function prepareSyncPayload<T extends { outbox?: Array<{ type: string; status: string }> }>(state: T): T {
  if (!state.outbox?.some((item) => syncOnlyOutboxTypes.has(item.type) && ["pending", "sending", "failed"].includes(item.status))) return state;
  return {
    ...state,
    outbox: state.outbox.map((item) => syncOnlyOutboxTypes.has(item.type) && ["pending", "sending", "failed"].includes(item.status)
      ? { ...item, status: "accepted" }
      : item),
  } as T;
}

export function acknowledgeSavedHabits<T extends { outbox?: Array<{ id: string; type: string; status: string }> }>(current: T, saved: T): T {
  const ids = new Set(saved.outbox?.filter((item) => syncOnlyOutboxTypes.has(item.type)).map((item) => item.id));
  if (!current.outbox?.some((item) => ids.has(item.id) && item.status !== "accepted")) return current;
  return { ...current, outbox: current.outbox.map((item) => ids.has(item.id) ? { ...item, status: "accepted" } : item) } as T;
}

export function decideLostPutResponse<T>(sentPayload: T, expectedRevision: number, remote: SyncRecoveryRemote<T>) {
  const remoteRevision = remote.version ?? 0;
  if (remote.payload && stableStringify(remote.payload) === stableStringify(sentPayload) && remoteRevision > expectedRevision) {
    return { action: "accepted" as const, revision: remoteRevision };
  }
  if (remoteRevision === expectedRevision) return { action: "retry" as const, revision: expectedRevision };
  return { action: "conflict" as const, revision: remoteRevision };
}
