import { rpc } from "./core/rpc";
import {
  supportedUrl,
  hostPattern,
  matches,
  type RootState,
} from "./core/model";
const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
let tab: chrome.tabs.Tab, state: RootState;
const summary = $("summary"),
  edit = $<HTMLButtonElement>("edit"),
  enabled = $<HTMLInputElement>("enabled"),
  permission = $<HTMLButtonElement>("permission");
function error(e: unknown) {
  summary.textContent = e instanceof Error ? e.message : "処理に失敗しました。";
  summary.classList.add("error");
}
async function refresh() {
  state = await rpc();
  const origin = new URL(tab.url!).origin;
  enabled.checked = state.sites[origin]?.enabled !== false;
  const count = state.rules.filter((r) => matches(r.scope, tab.url!)).length;
  let issues = 0;
  try {
    issues =
      (await chrome.tabs.sendMessage(tab.id!, { type: "STATUS" }))?.issues ?? 0;
  } catch {}
  summary.textContent = `保存済み ${count}件${issues ? ` · 対象の再選択が必要 ${issues}件` : ""}`;
  summary.classList.remove("error");
  const allowed = await chrome.permissions.contains({
    origins: [hostPattern(tab.url!)],
  });
  permission.textContent = allowed
    ? "自動適用は許可済み"
    : "再訪問時の自動適用を許可";
  permission.disabled = allowed;
  edit.disabled = false;
  enabled.disabled = false;
}
async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !supportedUrl(tab.url ?? "")) {
    $("site").textContent = "このページでは編集できません";
    summary.textContent =
      "通常のhttp(s)ページで開いてください。Chrome内部ページや別拡張の画面には対応していません。";
    return;
  }
  $("site").textContent = new URL(tab.url!).host;
  await refresh();
}
edit.addEventListener("click", async () => {
  edit.disabled = true;
  try {
    const result = await rpc<{ editing?: boolean; error?: string }>({
      type: "START_EDIT",
      tabId: tab.id!,
    });
    if (result?.error) throw new Error(result.error);
    window.close();
  } catch (e) {
    error(e);
    edit.disabled = false;
  }
});
enabled.addEventListener("change", async () => {
  enabled.disabled = true;
  try {
    await rpc({
      type: "SET_SITE",
      baseRevision: state.revision,
      origin: new URL(tab.url!).origin,
      enabled: enabled.checked,
    });
    await refresh();
  } catch (e) {
    await refresh();
    error(e);
  }
});
permission.addEventListener("click", () => {
  const request = chrome.permissions.request({
    origins: [hostPattern(tab.url!)],
  });
  void request
    .then(async (granted) => {
      if (granted) {
        await rpc({ type: "SYNC_PERMISSIONS" });
        await refresh();
        $("permission-note").textContent =
          "次回の再読み込み・再訪問から自動で復元します。Chromeのサイト権限は同じホストの別ポートにも及びます。変更ルールはoriginごとに区別します。";
      } else {
        $("permission-note").textContent =
          "許可されませんでした。変更は保存されています。編集ボタンから一時的に適用できます。";
      }
    })
    .catch(error);
});
$("manage").addEventListener(
  "click",
  () => void chrome.runtime.openOptionsPage(),
);
void init().catch(error);
