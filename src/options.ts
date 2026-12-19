import {
  t,
  initI18n,
  localizeDocument,
  bindLanguagePicker,
  renderLanguagePicker,
  watchLanguage,
} from "./i18n";
import { rpc } from "./core/rpc";
import { type RootState, makeScope, type Scope } from "./core/model";
let state: RootState;
const list = document.getElementById("rules")!,
  status = document.getElementById("status")!,
  filter = document.getElementById("filter") as HTMLSelectElement;
const text = (tag: string, value: string, cls = "") => {
  const n = document.createElement(tag);
  n.textContent = value;
  n.className = cls;
  return n;
};
const btn = (label: string, action: () => Promise<void> | void, cls = "") => {
  const b = document.createElement("button");
  b.textContent = label;
  b.className = cls;
  b.addEventListener("click", () => {
    b.disabled = true;
    void Promise.resolve()
      .then(action)
      .catch((e) => {
        status.hidden = false;
        status.textContent = (e as Error).message;
        status.classList.add("error");
        void refresh();
      })
      .finally(() => {
        b.disabled = false;
      });
  });
  return b;
};
async function refresh() {
  state = await rpc();
  const selected = filter.value;
  filter.replaceChildren(new Option(t("allSites"), ""));
  for (const origin of new Set(state.rules.map((r) => r.scope.origin)))
    filter.append(new Option(origin, origin));
  filter.value = selected;
  render();
}
function render() {
  list.replaceChildren();
  const rules = state.rules.filter(
    (r) => !filter.value || r.scope.origin === filter.value,
  );
  if (!rules.length) {
    list.append(text("div", t("noSavedLayouts"), "card empty"));
    return;
  }
  for (const origin of new Set(rules.map((r) => r.scope.origin))) {
    const head = text("div", "", "row");
    head.append(
      text("h2", origin),
      btn(
        state.sites[origin]?.enabled === false
          ? t("resumeSite")
          : t("pauseSite"),
        async () => {
          await rpc({
            type: "SET_SITE",
            baseRevision: state.revision,
            origin,
            enabled: state.sites[origin]?.enabled === false,
          });
          await refresh();
        },
      ),
    );
    list.append(head);
    for (const rule of rules.filter((r) => r.scope.origin === origin)) {
      const card = text("div", "", "card rule");
      card.append(
        text("code", rule.locator.selectors[0]),
        text(
          "p",
          `${rule.scope.kind === "origin" ? t("scopeSite") : rule.scope.kind === "page" ? t("scopePageOnly") : t("scopePath")} · ${rule.scope.kind === "origin" ? origin : origin + rule.scope.pathname}`,
          "scope",
        ),
        text(
          "div",
          rule.declarations.map((d) => `${d.property}: ${d.value}`).join(" / "),
          "declarations",
        ),
      );
      const actions = text("div", "", "actions");
      actions.append(
        btn(rule.enabled ? t("disable") : t("enable"), async () => {
          const group = rule.groupId
            ? state.rules.filter((r) => r.groupId === rule.groupId)
            : [rule];
          await rpc({
            type: "COMMIT",
            baseRevision: state.revision,
            change: {
              before: group,
              after: group.map((r) => ({ ...r, enabled: !rule.enabled })),
            },
          });
          await refresh();
        }),
      );
      const scope = document.createElement("select");
      scope.setAttribute(
        "aria-label",
        t("scopeForTarget", rule.locator.selectors[0]),
      );
      for (const [kind, name] of [
        ["page", t("scopePage")],
        ["path-prefix", t("scopePath")],
        ["origin", t("scopeSite")],
      ])
        scope.append(new Option(name, kind));
      scope.value = rule.scope.kind;
      scope.addEventListener("change", () => {
        const target = scope.value as Scope["kind"];
        scope.value = rule.scope.kind;
        status.hidden = false;
        status.classList.remove("error");
        status.replaceChildren(text("span", t("scopeWarning")));
        const pathname = document.createElement("input");
        pathname.type = "text";
        pathname.setAttribute("aria-label", t("pathLabel"));
        pathname.value =
          rule.scope.kind === "origin" ? "/" : rule.scope.pathname;
        if (target !== "origin") {
          status.append(text("p", t("pathExample")), pathname);
        }
        status.append(
          btn(
            t(
              "changeScopeTo",
              target === "origin"
                ? t("scopeSite")
                : target === "page"
                  ? t("scopePage")
                  : t("scopePath"),
            ),
            async () => {
              if (
                !pathname.value.startsWith("/") ||
                pathname.value.startsWith("//") ||
                /[?#]/.test(pathname.value)
              )
                throw new Error(t("invalidPath"));
              const url = rule.scope.origin + pathname.value;
              const group = rule.groupId
                ? state.rules.filter((r) => r.groupId === rule.groupId)
                : [rule];
              await rpc({
                type: "COMMIT",
                baseRevision: state.revision,
                change: {
                  before: group,
                  after: group.map((r) => ({
                    ...r,
                    scope: makeScope(url, target),
                  })),
                },
              });
              status.hidden = true;
              await refresh();
            },
          ),
        );
      });
      actions.append(scope);
      actions.append(
        btn(
          rule.groupId ? t("removeGroup") : t("remove"),
          () => {
            const group = rule.groupId
              ? state.rules.filter((r) => r.groupId === rule.groupId)
              : [rule];
            card.append(
              text("p", t("removeChangesConfirm", group.length), "notice"),
              btn(
                t("confirmRemove"),
                async () => {
                  await rpc({
                    type: "COMMIT",
                    baseRevision: state.revision,
                    change: { before: group, after: [] },
                  });
                  await refresh();
                },
                "danger",
              ),
            );
          },
          "danger",
        ),
      );
      card.append(actions);
      list.append(card);
    }
  }
}
filter.addEventListener("change", render);
chrome.storage.onChanged.addListener((changes) => {
  if (changes.layoutState) void refresh().catch(showError);
});
function showError(e: unknown) {
  status.hidden = false;
  status.textContent = e instanceof Error ? e.message : t("operationFailed");
  status.classList.add("error");
}
async function start() {
  await initI18n();
  localizeDocument(document);
  const picker = document.getElementById("language") as HTMLSelectElement;
  bindLanguagePicker(picker, showError);
  watchLanguage(() => {
    status.hidden = true;
    status.replaceChildren();
    localizeDocument(document);
    renderLanguagePicker(picker);
    void refresh().catch(showError);
  });
  await refresh();
}
void start().catch(showError);
