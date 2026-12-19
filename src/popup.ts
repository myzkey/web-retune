import {
  t,
  initI18n,
  localizeDocument,
  bindLanguagePicker,
  renderLanguagePicker,
  watchLanguage,
} from "./i18n";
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
  summary.textContent = e instanceof Error ? e.message : t("operationFailed");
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
  summary.textContent =
    t("summaryCount", count) + (issues ? t("summaryIssues", issues) : "");
  summary.classList.remove("error");
  const allowed = await chrome.permissions.contains({
    origins: [hostPattern(tab.url!)],
  });
  permission.textContent = allowed ? t("autoAllowed") : t("autoAllow");
  permission.disabled = allowed;
  edit.disabled = false;
  enabled.disabled = false;
}
async function init() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !supportedUrl(tab.url ?? "")) {
    $("site").textContent = t("pageUnsupported");
    summary.textContent = t("pageUnsupportedHelp");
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
        $("permission-note").textContent = t("autoGrantedHelp");
      } else {
        $("permission-note").textContent = t("autoDeniedHelp");
      }
    })
    .catch(error);
});
$("manage").addEventListener(
  "click",
  () => void chrome.runtime.openOptionsPage(),
);
async function start() {
  await initI18n();
  localizeDocument(document);
  const picker = $<HTMLSelectElement>("language");
  bindLanguagePicker(picker, error);
  watchLanguage(() => {
    localizeDocument(document);
    renderLanguagePicker(picker);
    void init().catch(error);
  });
  await init();
}
void start().catch(error);
