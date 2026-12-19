import { t, LocalizedError, initI18n, watchLanguage } from "./i18n";
import {
  emptyState,
  validateState,
  transact,
  supportedUrl,
  hostPattern,
  type RootState,
} from "./core/model";
import type { Message } from "./core/rpc";
const localeReady = initI18n();
watchLanguage(() => {});
let writes: Promise<unknown> = Promise.resolve();
let registrations: Promise<unknown> = Promise.resolve();
async function load(): Promise<RootState> {
  const { layoutState } = await chrome.storage.local.get("layoutState");
  const state = layoutState ?? emptyState();
  validateState(state);
  return state;
}
async function syncPermissions() {
  const origins =
    (await chrome.permissions.getAll()).origins?.filter((p) =>
      /^https?:\/\//.test(p),
    ) ?? [];
  const current = await chrome.scripting.getRegisteredContentScripts();
  const desired = origins.map((pattern, i) => ({
    id: `fl-auto-${i}`,
    matches: [pattern],
    js: ["content.js"],
    runAt: "document_start" as const,
    persistAcrossSessions: true,
    allFrames: false,
  }));
  if (
    JSON.stringify(current.map((s) => ({ id: s.id, matches: s.matches }))) ===
    JSON.stringify(desired.map((s) => ({ id: s.id, matches: s.matches })))
  )
    return;
  if (current.length)
    await chrome.scripting.unregisterContentScripts({
      ids: current.map((s) => s.id),
    });
  if (desired.length) await chrome.scripting.registerContentScripts(desired);
}
function reconcile() {
  registrations = registrations.catch(() => {}).then(syncPermissions);
  return registrations;
}
async function handle(message: Message, sender: chrome.runtime.MessageSender) {
  await localeReady;
  const ownPage = !!sender.url?.startsWith(chrome.runtime.getURL(""));
  const content =
    !!sender.tab &&
    sender.frameId === 0 &&
    !!sender.url &&
    supportedUrl(sender.url);
  if (sender.id !== chrome.runtime.id || (!ownPage && !content))
    throw new LocalizedError("unauthorized");
  const origin = content ? new URL(sender.url!).origin : undefined;
  switch (message.type) {
    case "CHECK_AUTO_ACCESS":
      return (
        content &&
        (await chrome.permissions.contains({
          origins: [hostPattern(sender.url!)],
        }))
      );
    case "GET_STATE": {
      const s = await load();
      return origin
        ? {
            ...s,
            rules: s.rules.filter((r) => r.scope.origin === origin),
            sites: { [origin]: s.sites[origin] ?? { enabled: true } },
          }
        : s;
    }
    case "START_EDIT": {
      if (!ownPage || !Number.isInteger(message.tabId))
        throw new LocalizedError("usePopup");
      const tab = await chrome.tabs.get(message.tabId);
      if (!supportedUrl(tab.url ?? ""))
        throw new LocalizedError("unsupportedEdit");
      await chrome.scripting.executeScript({
        target: { tabId: message.tabId },
        files: ["content.js"],
      });
      return chrome.tabs.sendMessage(
        message.tabId,
        { type: "EDIT" },
        { frameId: 0 },
      );
    }
    case "SYNC_PERMISSIONS":
      if (!ownPage) throw new LocalizedError("actionUnavailable");
      await reconcile();
      return true;
    case "COMMIT": {
      const next = transact(
        await load(),
        message.baseRevision,
        message.change,
        origin,
      );
      await chrome.storage.local.set({ layoutState: next });
      return origin
        ? {
            ...next,
            rules: next.rules.filter((r) => r.scope.origin === origin),
            sites: { [origin]: next.sites[origin] ?? { enabled: true } },
          }
        : next;
    }
    case "SET_SITE": {
      if (
        !supportedUrl(message.origin) ||
        new URL(message.origin).origin !== message.origin ||
        (origin && message.origin !== origin) ||
        typeof message.enabled !== "boolean"
      )
        throw new LocalizedError("invalidSite");
      const s = await load();
      if (s.revision !== message.baseRevision)
        throw new LocalizedError("siteConflict");
      s.revision++;
      s.sites[message.origin] = { enabled: message.enabled };
      await chrome.storage.local.set({ layoutState: s });
      return origin
        ? {
            ...s,
            rules: s.rules.filter((r) => r.scope.origin === origin),
            sites: { [origin]: s.sites[origin] },
          }
        : s;
    }
    default:
      throw new LocalizedError("unknownAction");
  }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!message || typeof message.type !== "string") return false;
  // Only writes belong in the queue. START_EDIT calls the content script,
  // which reads GET_STATE before responding; queuing both would deadlock.
  const mutating = message.type === "COMMIT" || message.type === "SET_SITE";
  const job = mutating
    ? writes.catch(() => {}).then(() => handle(message, sender))
    : handle(message, sender);
  if (mutating) writes = job;
  job
    .then((value) => respond({ ok: true, value }))
    .catch((e) =>
      respond({
        ok: false,
        error: e instanceof Error ? e.message : t("operationFailed"),
        ...(e instanceof LocalizedError
          ? { errorKey: e.messageKey, substitutions: e.substitutions }
          : {}),
      }),
    );
  return true;
});
chrome.permissions.onAdded.addListener(() => {
  void reconcile().catch(console.error);
});
chrome.permissions.onRemoved.addListener((permissions) => {
  void reconcile().catch(console.error);
  void chrome.tabs
    .query({})
    .then((tabs) =>
      Promise.allSettled(
        tabs
          .filter((t) => t.id)
          .map((t) =>
            chrome.tabs.sendMessage(
              t.id!,
              { type: "ACCESS_REMOVED", origins: permissions.origins ?? [] },
              { frameId: 0 },
            ),
          ),
      ),
    );
});
chrome.runtime.onInstalled.addListener(() => {
  void reconcile().catch(console.error);
});
chrome.runtime.onStartup.addListener(() => {
  void reconcile().catch(console.error);
});
void reconcile().catch(console.error);
