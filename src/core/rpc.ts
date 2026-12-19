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
  if (!result?.ok)
    throw new Error(
      result?.error ||
        "拡張機能と通信できません。ページを再読み込みしてください。",
    );
  return result.value as T;
}
