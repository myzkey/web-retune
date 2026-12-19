import { t, isMessageKey } from "../i18n";
import type { RootState, Transaction } from "./model";
export type Message =
  | { type: "GET_STATE" }
  | { type: "CHECK_AUTO_ACCESS" }
  | { type: "COMMIT"; baseRevision: number; change: Transaction }
  | { type: "SET_SITE"; baseRevision: number; origin: string; enabled: boolean }
  | { type: "START_EDIT"; tabId: number }
  | { type: "SYNC_PERMISSIONS" };
export async function rpc<T = RootState>(
  message: Message = { type: "GET_STATE" },
): Promise<T> {
  const result = await chrome.runtime.sendMessage(message);
  if (!result?.ok) {
    const substitutions: (string | number)[] = Array.isArray(
      result?.substitutions,
    )
      ? result.substitutions.filter(
          (value: unknown) =>
            typeof value === "string" || typeof value === "number",
        )
      : [];
    throw new Error(
      isMessageKey(result?.errorKey)
        ? t(result.errorKey, ...substitutions)
        : result?.error || t("rpcUnavailable"),
    );
  }
  return result.value as T;
}
