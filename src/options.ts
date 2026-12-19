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
  filter.replaceChildren(new Option("すべてのサイト", ""));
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
    list.append(
      text(
        "div",
        "まだ保存した変更はありません。ページで拡張アイコンを開いて、編集を始めましょう。",
        "card empty",
      ),
    );
    return;
  }
  for (const origin of new Set(rules.map((r) => r.scope.origin))) {
    const head = text("div", "", "row");
    head.append(
      text("h2", origin),
      btn(
        state.sites[origin]?.enabled === false
          ? "このサイトを再開"
          : "このサイトを一時停止",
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
          `${rule.scope.kind === "origin" ? "サイト全体" : rule.scope.kind === "page" ? "このページだけ" : "パス配下"} · ${rule.scope.kind === "origin" ? origin : origin + rule.scope.pathname}`,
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
        btn(rule.enabled ? "無効化" : "有効化", async () => {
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
        `${rule.locator.selectors[0]} の保存範囲`,
      );
      for (const [kind, name] of [
        ["page", "ページ"],
        ["path-prefix", "パス配下"],
        ["origin", "サイト全体"],
      ])
        scope.append(new Option(name, kind));
      scope.value = rule.scope.kind;
      scope.addEventListener("change", () => {
        const target = scope.value as Scope["kind"];
        scope.value = rule.scope.kind;
        status.hidden = false;
        status.classList.remove("error");
        status.replaceChildren(
          text("span", "適用範囲の変更は他のページにも影響します。"),
        );
        const pathname = document.createElement("input");
        pathname.type = "text";
        pathname.setAttribute("aria-label", "適用するパス");
        pathname.value =
          rule.scope.kind === "origin" ? "/" : rule.scope.pathname;
        if (target !== "origin") {
          status.append(text("p", "適用するパス（例: /news）"), pathname);
        }
        status.append(
          btn(
            `${target === "origin" ? "サイト全体" : target === "page" ? "ページ" : "パス配下"}に変更する`,
            async () => {
              if (
                !pathname.value.startsWith("/") ||
                pathname.value.startsWith("//") ||
                /[?#]/.test(pathname.value)
              )
                throw new Error(
                  "パスは / から始め、? や # は含めないでください。",
                );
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
          rule.groupId ? "グループを解除" : "解除",
          () => {
            const group = rule.groupId
              ? state.rules.filter((r) => r.groupId === rule.groupId)
              : [rule];
            card.append(
              text(
                "p",
                `${group.length}件の変更を解除します。ほかの変更は保持されます。`,
                "notice",
              ),
              btn(
                "解除を確定",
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
chrome.storage.onChanged.addListener(() => void refresh());
void refresh().catch((e) => {
  status.hidden = false;
  status.textContent = (e as Error).message;
});
