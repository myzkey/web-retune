import { t, initI18n, watchLanguage } from "./i18n";
import {
  emptyState,
  type RootState,
  type LayoutRule,
  type Scope,
  type Transaction,
  copy,
  canonical,
} from "./core/model";
import { rpc } from "./core/rpc";
import { StyleEngine, locate, type Patch } from "./core/dom";
import { Editor } from "./editor";
const localeReady = initI18n();
const runtime = globalThis as typeof globalThis & { __flexibleLayout?: App };
class App {
  private stopLanguage: () => void = () => {};
  private state: RootState = emptyState();
  private engine = new StyleEngine();
  private editor: Editor | null = null;
  private undoStack: Transaction[] = [];
  private redoStack: Transaction[] = [];
  private writing = false;
  private destroyed = false;
  private previewPatches: Patch[] = [];
  private observer: MutationObserver;
  private mutationTimer = 0;
  private routeTimer = 0;
  private url = location.href;
  private refreshSequence = 0;
  private abort = new AbortController();
  constructor() {
    this.stopLanguage = watchLanguage(() => {
      this.previewPatches = [];
      this.apply();
      this.editor?.updateLanguage();
    });
    this.observer = new MutationObserver((records) => {
      if (
        !records.some(
          (r) =>
            !(
              r.target instanceof Element &&
              (r.target === this.editor?.host ||
                this.editor?.host.contains(r.target) ||
                r.attributeName === this.engine.attribute)
            ),
        )
      )
        return;
      if (!this.mutationTimer)
        this.mutationTimer = window.setTimeout(() => {
          this.mutationTimer = 0;
          this.checkRoute();
          if (this.state.rules.length || this.previewPatches.length)
            this.apply();
          this.editor?.domChanged();
        }, 60);
    });
    this.observer.observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "id",
        "class",
        "style",
        "hidden",
        this.engine.attribute,
      ],
    });
    const signal = this.abort.signal;
    window.addEventListener("popstate", () => this.checkRoute(), { signal });
    window.addEventListener("hashchange", () => this.checkRoute(), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.visibilityState === "visible") {
          this.checkRoute();
          void this.refresh();
        }
      },
      { signal },
    );
    this.routeTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") this.checkRoute();
    }, 800);
    chrome.runtime.onMessage.addListener(this.onMessage);
    chrome.storage.onChanged.addListener(this.onStorage);
    void this.refresh().catch(() => this.destroy());
  }
  private onMessage = (
    message: { type: string; origins?: string[] },
    sender: chrome.runtime.MessageSender,
    respond: (v: unknown) => void,
  ) => {
    if (sender.id !== chrome.runtime.id) return false;
    if (message.type === "EDIT") {
      void this.refresh()
        .then(() => {
          if (!this.editor) this.start();
          respond({ editing: true });
        })
        .catch((e) => respond({ error: (e as Error).message }));
      return true;
    }
    if (message.type === "STATUS") {
      respond({
        issues: [...this.engine.statuses.values()].filter(
          (s) => s !== "applied",
        ).length,
        editing: !!this.editor,
      });
      return false;
    }
    if (message.type === "ACCESS_REMOVED") {
      const affected = (message.origins ?? []).some((pattern) => {
        if (pattern === "<all_urls>") return true;
        const [scheme, rest] = pattern.split("://");
        const hostname = rest?.split("/")[0];
        return (
          (scheme === "*" || scheme + ":" === location.protocol) &&
          (hostname === "*" ||
            hostname === location.hostname ||
            (hostname?.startsWith("*.") &&
              (location.hostname === hostname.slice(2) ||
                location.hostname.endsWith(hostname.slice(1)))))
        );
      });
      if (affected)
        void rpc<boolean>({ type: "CHECK_AUTO_ACCESS" })
          .then((allowed) => {
            if (!allowed) this.destroy();
          })
          .catch(() => this.destroy());
      respond(true);
    }
    return false;
  };
  private onStorage = (
    changes: { [key: string]: chrome.storage.StorageChange },
    area: string,
  ) => {
    if (area === "local" && changes.layoutState && !this.writing)
      void this.refresh(true).catch(() => this.destroy());
  };
  private async refresh(external = false) {
    await localeReady;
    const sequence = ++this.refreshSequence;
    const state = await rpc();
    if (this.destroyed || sequence !== this.refreshSequence) return;
    if (external && state.revision !== this.state.revision) {
      this.undoStack = [];
      this.redoStack = [];
      this.previewPatches = [];
      this.editor?.notify(t("externalUpdate"));
    }
    this.state = state;
    this.apply();
    this.editor?.refresh();
  }
  private apply() {
    if (!this.destroyed)
      this.engine.apply(this.state, location.href, this.previewPatches);
  }
  private clear = () => {
    this.previewPatches = [];
    this.apply();
  };
  private checkRoute() {
    if (this.url === location.href) return;
    this.url = location.href;
    this.previewPatches = [];
    this.editor?.routeChanged();
    this.undoStack = [];
    this.redoStack = [];
    this.apply();
  }
  private start() {
    this.undoStack = [];
    this.redoStack = [];
    this.editor = new Editor({
      state: () => this.state,
      engine: this.engine,
      preview: (patches) => {
        this.previewPatches = patches;
        this.apply();
      },
      clear: this.clear,
      commit: (patches, scope, group) => this.commit(patches, scope, group),
      write: (change) => this.write(change),
      undo: () => this.travel(false),
      redo: () => this.travel(true),
      history: () => ({
        undo: this.undoStack.length,
        redo: this.redoStack.length,
      }),
      setSite: (enabled) => this.setSite(enabled),
      finish: () => {
        this.editor?.destroy();
        this.editor = null;
        this.undoStack = [];
        this.redoStack = [];
      },
    });
  }
  private async write(change: Transaction, record = true) {
    if (this.writing) throw new Error(t("savingWait"));
    this.writing = true;
    const before = copy(change.before);
    const revision = this.state.revision;
    try {
      const state = await rpc({
        type: "COMMIT",
        baseRevision: revision,
        change,
      });
      this.state = state;
      if (record) {
        const after = state.rules.filter((r) =>
          change.after.some((a) => a.id === r.id),
        );
        this.undoStack.push({ before, after: copy(after) });
        if (this.undoStack.length > 50) this.undoStack.shift();
        this.redoStack = [];
      }
      this.clear();
    } catch (error) {
      this.previewPatches = [];
      this.undoStack = [];
      this.redoStack = [];
      await this.refresh();
      throw error;
    } finally {
      this.writing = false;
      const newest = await rpc();
      if (newest.revision !== this.state.revision) {
        this.state = newest;
        this.undoStack = [];
        this.redoStack = [];
        this.apply();
      }
      this.editor?.refresh();
    }
  }
  private async commit(patches: Patch[], scope: Scope, groupId?: string) {
    if (this.state.sites[location.origin]?.enabled === false)
      throw new Error(t("resumeFirst"));
    const before: LayoutRule[] = [],
      after: LayoutRule[] = [];
    for (const patch of patches) {
      if (!patch.element.isConnected) throw new Error(t("targetRemoved"));
      const locator = locate(patch.element);
      if (patch.declarations.some((d) => d.property === "order"))
        locator.siblingSelectors = Array.from(
          patch.element.parentElement!.children,
        ).map((child) => locate(child as HTMLElement).selectors[0]);
      const existing = this.state.rules.find(
        (r) =>
          canonical(r.scope) === canonical(scope) &&
          r.locator.selectors[0] === locator.selectors[0],
      );
      const already = after.find(
        (r) => r.locator.selectors[0] === locator.selectors[0],
      );
      const base = already ?? existing;
      const merged = new Map(
        base?.declarations.map((d) => [d.property, d]) ?? [],
      );
      patch.declarations.forEach((d) => merged.set(d.property, d));
      const now = new Date().toISOString();
      const rule: LayoutRule = {
        id: base?.id ?? crypto.randomUUID(),
        scope,
        locator,
        declarations: [...merged.values()],
        enabled: true,
        revision: base?.revision ?? 0,
        createdAt: base?.createdAt ?? now,
        updatedAt: now,
        ...(groupId || base?.groupId
          ? { groupId: groupId ?? base?.groupId }
          : {}),
      };
      if (already) after.splice(after.indexOf(already), 1, rule);
      else {
        if (existing) before.push(existing);
        after.push(rule);
      }
    }
    await this.write({ before, after });
  }
  private async travel(redo: boolean) {
    const from = redo ? this.redoStack : this.undoStack;
    const to = redo ? this.undoStack : this.redoStack;
    const tx = from.at(-1);
    if (!tx) return;
    const ids = new Set([...tx.before, ...tx.after].map((r) => r.id));
    const before = this.state.rules.filter((r) => ids.has(r.id));
    const desired = copy(redo ? tx.after : tx.before);
    await this.write({ before, after: desired }, false);
    if (from.at(-1) !== tx) return;
    from.pop();
    to.push(tx);
    this.editor?.notify(redo ? t("redone") : t("undone"));
  }
  private async setSite(enabled: boolean) {
    this.writing = true;
    try {
      await rpc({
        type: "SET_SITE",
        baseRevision: this.state.revision,
        origin: location.origin,
        enabled,
      });
      await this.refresh();
      this.undoStack = [];
      this.redoStack = [];
      this.editor?.notify(enabled ? t("siteResumed") : t("sitePausedNotice"));
    } finally {
      this.writing = false;
    }
  }
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopLanguage();
    this.observer.disconnect();
    clearTimeout(this.mutationTimer);
    clearInterval(this.routeTimer);
    this.abort.abort();
    this.editor?.destroy();
    this.engine.destroy();
    chrome.runtime.onMessage.removeListener(this.onMessage);
    chrome.storage.onChanged.removeListener(this.onStorage);
    delete runtime.__flexibleLayout;
  }
}
if (!runtime.__flexibleLayout) runtime.__flexibleLayout = new App();
