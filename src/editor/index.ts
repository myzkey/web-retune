import { t, currentLocale } from "../i18n";
import {
  type RootState,
  type Scope,
  type Transaction,
  type LayoutRule,
  type Declaration,
  makeScope,
  matches,
} from "../core/model";
import {
  StyleEngine,
  type Patch,
  type ResizePlan,
  locate,
  unsupported,
  resizePlan,
  validateResize,
  round,
  canHide,
  reorderGroup,
  px,
} from "../core/dom";
import { editorCss } from "./styles";
export interface EditorServices {
  state: () => RootState;
  engine: StyleEngine;
  preview: (patches: Patch[]) => void;
  clear: () => void;
  commit: (patches: Patch[], scope: Scope, groupId?: string) => Promise<void>;
  write: (change: Transaction) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  history: () => { undo: number; redo: number };
  setSite: (enabled: boolean) => Promise<void>;
  finish: () => void;
}
const text = (tag: string, value = "", className = "") => {
  const el = document.createElement(tag);
  el.textContent = value;
  el.className = className;
  return el;
};
const button = (
  label: string,
  callback: () => void | Promise<void>,
  className = "",
) => {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = label;
  el.className = className;
  el.addEventListener("click", () => void callback());
  return el;
};
export class Editor {
  readonly host = document.createElement("flexible-layout-editor");
  private root = this.host.attachShadow({ mode: "open" });
  private selected: HTMLElement | null = null;
  private hover: HTMLElement | null = null;
  private resizeObserver = new ResizeObserver(() => this.scheduleFrame());
  private abort = new AbortController();
  private raf = 0;
  private toastTimer = 0;
  private pointerFrame = 0;
  private lastPointer: { x: number; y: number } | null = null;
  private rulesVisible = false;
  private compact = false;
  private scopeKind: Scope["kind"] = "page";
  private pendingPlans: ResizePlan[] | null = null;
  private rebind: LayoutRule | null = null;
  private dragging: {
    axes: ("width" | "height")[];
    start: { x: number; y: number };
    size: { width: number; height: number };
    plans: ResizePlan[];
    pointerId: number;
    handle: HTMLElement;
    scroll: number;
    url: string;
    revision: number;
  } | null = null;
  private moving: {
    group: HTMLElement[];
    target: number;
    revision: number;
    url: string;
    pointerId: number;
    handle: HTMLElement;
  } | null = null;
  private busy = false;
  private suppressClick = false;
  private panel: HTMLElement;
  private body: HTMLElement;
  private outline: HTMLElement;
  private hoverOutline: HTMLElement;
  private measure: HTMLElement;
  private toast: HTMLElement;
  private insertion: HTMLElement;
  constructor(private api: EditorServices) {
    this.host.setAttribute("aria-busy", "false");
    this.host.lang = currentLocale();
    const style = document.createElement("style");
    style.textContent = editorCss;
    this.root.append(style);
    const bar = document.createElement("div");
    bar.className = "bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", t("editorToolbar"));
    const brand = text("div", "", "brand");
    brand.append(text("span", "↔", "logo"), text("span", t("extensionName")));
    bar.append(brand);
    const b = (name: string, run: () => void | Promise<void>, cls = "") =>
      button(name, () => this.run(run), cls);
    bar.append(
      b(t("select"), () => {
        this.select(null);
        this.rulesVisible = false;
        this.render();
      }),
      text("span", "", "separator"),
      b("↶", () => this.api.undo()),
      b("↷", () => this.api.redo()),
      b(t("saved"), () => {
        this.rulesVisible = !this.rulesVisible;
        this.render();
      }),
      b(t("pause"), () =>
        this.api.setSite(
          this.api.state().sites[location.origin]?.enabled === false,
        ),
      ),
      b(t("done"), () => this.api.finish(), "primary"),
    );
    (bar.children[3] as HTMLElement).setAttribute("aria-label", t("undo"));
    (bar.children[3] as HTMLElement).dataset.action = "undo";
    (bar.children[4] as HTMLElement).setAttribute("aria-label", t("redo"));
    (bar.children[4] as HTMLElement).dataset.action = "redo";
    this.panel = document.createElement("section");
    this.panel.className = "panel";
    this.panel.setAttribute("aria-label", t("editorPanel"));
    const head = text("div", "", "panel-head");
    const title = text("div");
    title.append(
      text("div", t("layoutInspector"), "eyebrow"),
      text("strong", t("editorHeading")),
    );
    const tools = text("div");
    tools.append(
      b(
        "⇄",
        () => {
          this.panel.classList.toggle("left");
        },
        "tiny",
      ),
      b(
        "−",
        () => {
          this.compact = !this.compact;
          this.panel.classList.toggle("compact", this.compact);
        },
        "tiny",
      ),
    );
    (tools.children[0] as HTMLElement).setAttribute(
      "aria-label",
      t("movePanel"),
    );
    (tools.children[1] as HTMLElement).setAttribute(
      "aria-label",
      t("collapsePanel"),
    );
    head.append(title, tools);
    this.body = text("div", "", "panel-body");
    this.panel.append(head, this.body);
    this.outline = text("div", "", "outline");
    this.measure = text("div", "", "measure");
    this.outline.append(this.measure);
    this.hoverOutline = text("div", "", "outline hover");
    this.toast = text("div", "", "toast");
    this.toast.hidden = true;
    this.toast.setAttribute("role", "status");
    this.toast.setAttribute("aria-live", "polite");
    this.insertion = text("div", "", "insert");
    for (const axis of ["width", "height", "both"] as const) {
      const h = button("", () => {});
      h.className = "handle";
      h.dataset.axis = axis;
      h.setAttribute(
        "aria-label",
        axis === "both"
          ? t("dragBoth")
          : axis === "width"
            ? t("dragWidth")
            : t("dragHeight"),
      );
      h.title = h.getAttribute("aria-label")!;
      h.addEventListener("pointerdown", (e) => this.beginResize(e, axis, h));
      this.outline.append(h);
    }
    const move = button("⠿", () => {});
    move.className = "handle move";
    move.setAttribute("aria-label", t("dragReorder"));
    move.addEventListener("pointerdown", (e) => this.beginMove(e, move));
    this.outline.append(move);
    this.root.append(
      bar,
      this.panel,
      this.hoverOutline,
      this.outline,
      this.insertion,
      this.toast,
    );
    // Keep overlay out of body flex/grid and page selectors such as body > :last-child.
    document.documentElement.append(this.host);
    const signal = this.abort.signal;
    document.addEventListener(
      "pointerover",
      (e) => {
        if (!this.isUI(e) && !this.dragging && !this.moving) {
          this.hover = e.target instanceof HTMLElement ? e.target : null;
          this.scheduleFrame();
        }
      },
      { capture: true, signal },
    );
    document.addEventListener(
      "pointerdown",
      (e) => {
        if (!this.dragging && !this.moving) this.suppressClick = false;
        if (!this.isUI(e)) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      { capture: true, signal },
    );
    for (const kind of [
      "click",
      "dblclick",
      "auxclick",
      "contextmenu",
    ] as const)
      document.addEventListener(
        kind,
        (e) => {
          if (kind === "click" && this.suppressClick) {
            this.suppressClick = false;
            e.preventDefault();
            e.stopImmediatePropagation();
            return;
          }
          if (!this.isUI(e)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (kind === "click" && !this.dragging && !this.moving)
              this.select(e.target instanceof HTMLElement ? e.target : null);
          }
        },
        { capture: true, signal },
      );
    document.addEventListener("keydown", (e) => this.key(e), {
      capture: true,
      signal,
    });
    window.addEventListener("scroll", () => this.scheduleFrame(), {
      capture: true,
      passive: true,
      signal,
    });
    window.addEventListener("resize", () => this.scheduleFrame(), { signal });
    document.addEventListener("pointermove", (e) => this.onPointerMove(e), {
      capture: true,
      signal,
    });
    document.addEventListener("pointerup", () => void this.endDrag(), {
      capture: true,
      signal,
    });
    document.addEventListener("pointercancel", () => this.cancel(), {
      capture: true,
      signal,
    });
    window.addEventListener("blur", () => this.cancel(), { signal });
    this.outline.addEventListener(
      "lostpointercapture",
      () => {
        if (this.dragging || this.moving) this.cancel();
      },
      { signal },
    );
    this.render();
  }
  private isUI(e: Event) {
    return e.composedPath().includes(this.host);
  }
  private async run(action: () => void | Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.host.setAttribute("aria-busy", "true");
    const controls = Array.from(
      this.root.querySelectorAll<
        HTMLButtonElement | HTMLInputElement | HTMLSelectElement
      >("button,input,select"),
      (element) => ({ element, disabled: element.disabled }),
    );
    for (const { element } of controls) element.disabled = true;
    try {
      await action();
    } catch (e) {
      this.notify(e instanceof Error ? e.message : t("editorOperationFailed"));
    } finally {
      this.busy = false;
      this.host.setAttribute("aria-busy", "false");
      for (const { element, disabled } of controls) element.disabled = disabled;
      this.render();
      this.scheduleFrame();
    }
  }
  updateLanguage() {
    this.cancel(false);
    this.host.lang = currentLocale();
    const bar = this.root.querySelector(".bar")!;
    bar.setAttribute("aria-label", t("editorToolbar"));
    (bar.children[1] as HTMLElement).textContent = t("select");
    (bar.children[3] as HTMLElement).setAttribute("aria-label", t("undo"));
    (bar.children[4] as HTMLElement).setAttribute("aria-label", t("redo"));
    (bar.children[5] as HTMLElement).textContent = t("saved");
    (bar.children[7] as HTMLElement).textContent = t("done");
    this.panel.setAttribute("aria-label", t("editorPanel"));
    this.panel.querySelector(".eyebrow")!.textContent = t("layoutInspector");
    this.panel.querySelector(".panel-head strong")!.textContent =
      t("editorHeading");
    const tools = this.panel.querySelectorAll(".panel-head button");
    tools[0].setAttribute("aria-label", t("movePanel"));
    tools[1].setAttribute("aria-label", t("collapsePanel"));
    this.outline
      .querySelector('[data-axis="width"]')!
      .setAttribute("aria-label", t("dragWidth"));
    this.outline
      .querySelector('[data-axis="height"]')!
      .setAttribute("aria-label", t("dragHeight"));
    this.outline
      .querySelector('[data-axis="both"]')!
      .setAttribute("aria-label", t("dragBoth"));
    this.outline.querySelectorAll<HTMLElement>("[data-axis]").forEach((h) => {
      h.title = h.getAttribute("aria-label")!;
    });
    this.outline
      .querySelector(".move")!
      .setAttribute("aria-label", t("dragReorder"));
    this.render();
    this.notify(t("languageChanged"));
  }
  notify(message: string) {
    this.toast.textContent = message;
    this.toast.hidden = false;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast.hidden = true;
    }, 7000);
  }
  domChanged() {
    this.scheduleFrame();
  }
  refresh() {
    if (!this.dragging && !this.moving) this.render();
    this.scheduleFrame();
  }
  routeChanged() {
    this.cancel();
    this.select(null);
    this.rebind = null;
    this.notify(t("routeChanged"));
  }
  private select(el: HTMLElement | null) {
    if (
      el === this.host ||
      el === document.body ||
      el === document.documentElement
    )
      el = null;
    this.cancel(false);
    this.selected = el;
    this.hover = null;
    this.pendingPlans = null;
    this.rulesVisible = false;
    this.resizeObserver.disconnect();
    if (el) this.resizeObserver.observe(el);
    this.render();
    this.scheduleFrame();
  }
  private scheduleFrame() {
    if (!this.raf)
      this.raf = requestAnimationFrame(() => {
        this.raf = 0;
        this.updateFrame();
      });
  }
  private position(box: HTMLElement, el: HTMLElement | null) {
    if (!el?.isConnected) {
      box.style.display = "none";
      return;
    }
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) {
      box.style.display = "none";
      return;
    }
    box.style.cssText = `display:block;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`;
  }
  private updateFrame() {
    if (this.selected && !this.selected.isConnected) {
      this.cancel();
      this.selected = null;
      this.render();
      this.notify(t("selectedRemoved"));
    }
    this.position(this.outline, this.selected);
    this.position(
      this.hoverOutline,
      this.hover === this.selected ? null : this.hover,
    );
    if (this.selected) {
      const r = this.selected.getBoundingClientRect();
      this.measure.textContent = `${round(r.width)} × ${round(r.height)} px`;
      const widthReason = unsupported(this.selected, "width");
      const heightReason = unsupported(this.selected, "height");
      this.outline
        .querySelectorAll<HTMLElement>(".handle[data-axis]")
        .forEach(
          (h) =>
            (h.hidden =
              this.paused ||
              !!(h.dataset.axis === "both"
                ? widthReason || heightReason
                : h.dataset.axis === "width"
                  ? widthReason
                  : heightReason)),
        );
      this.outline.querySelector<HTMLElement>(".move")!.hidden =
        !!this.reorderReason() || this.paused;
    }
  }
  private get paused() {
    return this.api.state().sites[location.origin]?.enabled === false;
  }
  private reorderReason() {
    try {
      if (!this.selected) return t("noSelection");
      reorderGroup(this.selected);
      return "";
    } catch (e) {
      return (e as Error).message;
    }
  }
  private render() {
    if (this.busy) return;
    this.body.replaceChildren();
    const state = this.api.state();
    const h = this.api.history();
    this.root.querySelector<HTMLButtonElement>(
      '[data-action="undo"]',
    )!.disabled = !h.undo || this.busy;
    this.root.querySelector<HTMLButtonElement>(
      '[data-action="redo"]',
    )!.disabled = !h.redo || this.busy;
    const pause = this.root.querySelector(".bar")!
      .children[6] as HTMLButtonElement;
    pause.textContent = this.paused ? t("resume") : t("pause");
    if (this.rulesVisible) {
      this.renderRules();
      return;
    }
    if (this.paused) {
      this.body.append(
        text("div", t("sitePaused"), "notice"),
        button(
          t("resumeChanges"),
          () => this.run(() => this.api.setSite(true)),
          "primary",
        ),
      );
      return;
    }
    if (!this.selected) {
      const empty = text("div", "", "empty");
      empty.append(
        text("div", "⌖", "icon"),
        text("strong", this.rebind ? t("pickReplacement") : t("pickElement")),
        text("p", this.rebind ? t("rebindHelp") : t("pickHelp"), "hint"),
      );
      this.body.append(empty, text("div", t("keyboardHelp"), "meta"));
      return;
    }
    const el = this.selected,
      s = getComputedStyle(el),
      r = el.getBoundingClientRect();
    let label = el.tagName.toLowerCase();
    try {
      label = locate(el).selectors[0];
    } catch {}
    this.body.append(
      text("code", label, "selector"),
      text(
        "div",
        t(
          "elementDimensions",
          round(r.width),
          round(r.height),
          getComputedStyle(el.parentElement!).display,
        ),
        "meta",
      ),
    );
    const ancestors = text("div", "", "actions");
    ancestors.append(
      button(t("selectParent"), () => this.select(el.parentElement)),
      button(t("selectChild"), () =>
        this.select(
          Array.from(el.children).find(
            (n): n is HTMLElement =>
              n instanceof HTMLElement && !!n.getBoundingClientRect().width,
          ) ?? null,
        ),
      ),
    );
    this.body.append(ancestors);
    if (this.rebind) {
      this.body.append(
        button(
          t("rebindTarget"),
          () =>
            this.run(async () => {
              const old = this.rebind!;
              if (locate(el).parentLayout !== old.locator.parentLayout)
                throw new Error(t("rebindLayoutMismatch"));
              await this.api.write({
                before: [old],
                after: [{ ...old, locator: locate(el) }],
              });
              this.rebind = null;
              this.notify(t("targetUpdated"));
            }),
          "primary",
        ),
      );
    }
    const scope = document.createElement("select");
    scope.setAttribute("aria-label", t("saveScopeLabel"));
    for (const [value, name] of [
      ["page", t("scopePageOnly")],
      ["path-prefix", t("scopeThisPath")],
      ["origin", t("scopeThisSite")],
    ]) {
      const o = new Option(name, value);
      scope.append(o);
    }
    scope.value = this.scopeKind;
    scope.addEventListener("change", () => {
      this.scopeKind = scope.value as Scope["kind"];
    });
    this.body.append(
      text("h3", t("saveScopeHeading")),
      scope,
      text("p", t("queryHashHelp"), "hint"),
    );
    const widthReason = unsupported(el, "width");
    const heightReason = unsupported(el, "height");
    const reason = widthReason && heightReason;
    if (reason) this.body.append(text("div", reason, "notice"));
    for (const [axis, name] of [
      ["width", t("width")],
      ["height", t("height")],
    ] as const) {
      const row = text("div", "", "row");
      const id = `fl-${axis}`;
      const lab = text("label", name);
      lab.setAttribute("for", id);
      const input = document.createElement("input");
      input.type = "number";
      input.min = "24";
      input.max = "20000";
      input.step = "1";
      input.id = id;
      input.value = String(Math.round(r[axis]));
      input.setAttribute("aria-label", name);
      input.disabled = !!(axis === "width" ? widthReason : heightReason);
      const apply = button(t("apply"), () =>
        this.run(async () => {
          input.blur();
          await this.resize(el, axis, Number(input.value));
        }),
      );
      apply.disabled = input.disabled;
      apply.setAttribute("aria-label", t("applyDimension", name));
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          apply.click();
        }
      });
      row.append(lab, input, apply);
      this.body.append(row);
    }
    this.body.append(
      text("div", `min-width ${s.minWidth} / max-width ${s.maxWidth}`, "meta"),
      ...(!reason
        ? [
            text(
              "p",
              t(heightReason ? "resizeWidthHelp" : "resizeHelp"),
              "hint",
            ),
          ]
        : []),
    );
    if (this.pendingPlans) {
      this.renderPlan();
      return;
    }
    const spacing = document.createElement("details");
    spacing.append(text("summary", t("adjustSpacing")));
    for (const [kind, name] of [
      ["padding", t("padding")],
      ["margin", t("margin")],
    ] as const)
      for (const [side, jp] of [
        ["top", t("top")],
        ["right", t("right")],
        ["bottom", t("bottom")],
        ["left", t("left")],
      ] as const) {
        const property = `${kind}-${side}` as Declaration["property"];
        const row = text("div", "", "row");
        const lab = text("label", t("spacingLabel", name, jp));
        const id = `fl-${property}`;
        lab.setAttribute("for", id);
        const input = document.createElement("input");
        input.type = "number";
        input.id = id;
        input.min = kind === "padding" ? "0" : "-200";
        input.max = "1000";
        input.value = String(px(s.getPropertyValue(property)));
        input.setAttribute("aria-label", t("spacingInputLabel", name, jp));
        const slider = document.createElement("input");
        slider.type = "range";
        slider.min = kind === "padding" ? "0" : "-100";
        slider.max = "150";
        slider.value = input.value;
        slider.setAttribute("aria-label", t("spacingSliderLabel", name, jp));
        slider.addEventListener("input", () => {
          input.value = slider.value;
        });
        slider.addEventListener(
          "change",
          () =>
            void this.run(() =>
              this.spacing(el, property, Number(slider.value)),
            ),
        );
        input.addEventListener("change", () => {
          const n = Number(input.value);
          input.blur();
          void this.run(() => this.spacing(el, property, n));
        });
        row.append(lab, slider, input);
        spacing.append(row);
      }
    spacing.append(text("p", t("autoMarginHelp"), "hint"));
    this.body.append(spacing);
    const actions = text("div", "", "actions");
    const hide = button(
      t("hide"),
      () =>
        this.run(async () => {
          if (!canHide(el)) throw new Error(t("cannotHide"));
          await this.api.commit(
            [
              {
                element: el,
                declarations: [{ property: "display", value: "none" }],
              },
            ],
            this.scope(),
          );
          this.select(null);
          this.notify(t("hiddenNotice"));
        }),
      "danger",
    );
    hide.disabled = !canHide(el);
    actions.append(hide);
    this.body.append(actions);
    const reorder = text("div", "", "actions");
    const disabled = !!this.reorderReason();
    for (const [offset, label] of [
      [-1, t("moveEarlier")],
      [1, t("moveLater")],
    ] as const) {
      const b = button(label, () => this.run(() => this.reorder(el, offset)));
      b.disabled = disabled;
      reorder.append(b);
    }
    this.body.append(
      reorder,
      text(
        "p",
        disabled ? this.reorderReason() : t("reorderWarning"),
        "order-note",
      ),
      text("div", t("localSaveHelp"), "foot"),
    );
  }
  private scope() {
    return makeScope(location.href, this.scopeKind);
  }
  private async resize(
    el: HTMLElement,
    axis: "width" | "height",
    desired: number,
  ) {
    this.api.clear();
    const plan = resizePlan(el, axis, desired);
    if (plan.candidates.length) {
      this.pendingPlans = [plan];
      this.render();
      return;
    }
    await this.applyPlans([plan]);
  }
  private renderPlan() {
    const plans = this.pendingPlans!;
    const selected = this.selected!;
    this.body.append(text("div", t("constraintHelp"), "notice"));
    const choices: {
      input: HTMLInputElement;
      candidate: ResizePlan["candidates"][number];
    }[] = [];
    for (const candidate of plans.flatMap((plan) => plan.candidates)) {
      const row = text("div", "", "candidate");
      const label = text("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute(
        "aria-label",
        t(
          "approveConstraint",
          candidate.element === selected ? t("target") : t("parentElement"),
        ),
      );
      const info = text("div");
      let selector = candidate.element.tagName.toLowerCase();
      try {
        selector = locate(candidate.element).selectors[0];
      } catch {}
      info.append(
        text("code", selector),
        text("div", `${candidate.current} → ${candidate.value}`),
        button(t("showTarget"), () => {
          this.hover = candidate.element;
          this.scheduleFrame();
        }),
      );
      label.append(input, info);
      row.append(label);
      this.body.append(row);
      choices.push({ input, candidate });
    }
    const actions = text("div", "", "actions");
    actions.append(
      button(
        t("applyApproved"),
        () =>
          this.run(async () => {
            if (choices.some((c) => !c.input.checked))
              throw new Error(t("approveAllHelp"));
            const all = [
              ...plans.flatMap((plan) => plan.patches),
              ...choices.map((c) => ({
                element: c.candidate.element,
                declarations: c.candidate.declarations,
              })),
            ];
            const oldScroll = document.documentElement.scrollWidth;
            this.api.preview(all);
            const error = plans
              .map((plan) =>
                validateResize(
                  selected,
                  {
                    ...plan,
                    expected: resizePlan(selected, plan.axis, plan.requested)
                      .expected,
                  },
                  oldScroll,
                ),
              )
              .find(Boolean);
            this.api.clear();
            if (error) throw new Error(error);
            await this.api.commit(all, this.scope(), crypto.randomUUID());
            this.pendingPlans = null;
            this.notify(t("constraintsSaved"));
          }),
        "primary",
      ),
      button(t("cancel"), () => {
        this.pendingPlans = null;
        this.api.clear();
        this.render();
      }),
    );
    this.body.append(actions);
  }
  private async applyPlans(plans: ResizePlan[]) {
    const scroll = document.documentElement.scrollWidth;
    const patches = plans.flatMap((plan) => plan.patches);
    this.api.preview(patches);
    const error = plans
      .map((plan) => validateResize(plan.patches[0].element, plan, scroll))
      .find(Boolean);
    this.api.clear();
    if (error) throw new Error(error);
    await this.api.commit(
      patches,
      this.scope(),
      plans.some((plan) => plan.sidebar) ? crypto.randomUUID() : undefined,
    );
    this.pendingPlans = null;
    this.notify(t("changeSaved"));
  }
  private async spacing(
    el: HTMLElement,
    property: Declaration["property"],
    value: number,
  ) {
    if (
      !Number.isFinite(value) ||
      value > 1000 ||
      value < (property.startsWith("padding") ? 0 : -200)
    )
      throw new Error(t("invalidSpacing"));
    const patch = {
      element: el,
      declarations: [{ property, value: `${round(value)}px` }],
    };
    const scroll = document.documentElement.scrollWidth;
    this.api.preview([patch]);
    const s = getComputedStyle(el);
    const failed =
      document.documentElement.scrollWidth >
        Math.max(document.documentElement.clientWidth, scroll) + 2 ||
      Math.abs(px(s.getPropertyValue(property)) - value) > 2;
    this.api.clear();
    if (failed) throw new Error(t("unsafeSpacing"));
    await this.api.commit([patch], this.scope());
    this.notify(t("spacingSaved"));
  }
  private async reorder(el: HTMLElement, offset: number) {
    const group = reorderGroup(el),
      index = group.indexOf(el),
      to = index + offset;
    if (to < 0 || to >= group.length) return;
    group.splice(index, 1);
    group.splice(to, 0, el);
    await this.saveOrder(group);
  }
  private async saveOrder(group: HTMLElement[]) {
    if (
      !group.every(
        (el) => el.isConnected && el.parentElement === group[0].parentElement,
      )
    )
      throw new Error(t("reorderGroupChanged"));
    await this.api.commit(
      group.map((element, index) => ({
        element,
        declarations: [{ property: "order", value: String(index) }],
      })),
      this.scope(),
      crypto.randomUUID(),
    );
    this.notify(t("orderSaved"));
  }
  private beginResize(
    e: PointerEvent,
    axis: "width" | "height" | "both",
    handle: HTMLElement,
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (e.button !== 0 || !this.selected || this.busy || this.paused) return;
    this.cancel(false);
    this.suppressClick = true;
    const rect = this.selected.getBoundingClientRect();
    const size = { width: rect.width, height: rect.height };
    const axes: ("width" | "height")[] =
      axis === "both" ? ["width", "height"] : [axis];
    try {
      const plans = axes.map((a) => resizePlan(this.selected!, a, size[a]));
      this.dragging = {
        axes,
        start: { x: e.clientX, y: e.clientY },
        size,
        plans,
        pointerId: e.pointerId,
        handle,
        scroll: document.documentElement.scrollWidth,
        url: location.href,
        revision: this.api.state().revision,
      };
      handle.setPointerCapture(e.pointerId);
      this.host.dataset.resizing = axis;
    } catch (error) {
      this.notify((error as Error).message);
    }
  }
  private onPointerMove(e: PointerEvent) {
    if (!this.dragging && !this.moving) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.lastPointer = { x: e.clientX, y: e.clientY };
    if (!this.pointerFrame)
      this.pointerFrame = requestAnimationFrame(() => {
        this.pointerFrame = 0;
        this.flushPointer();
      });
  }
  private flushPointer() {
    const point = this.lastPointer;
    if (!point) return;
    this.lastPointer = null;
    this.movePointer(point.x, point.y);
  }
  private movePointer(clientX: number, clientY: number) {
    if (this.dragging) {
      const d = this.dragging;
      if (!this.selected?.isConnected) {
        this.cancel();
        return;
      }
      try {
        d.plans = d.axes.map((axis) =>
          resizePlan(
            this.selected!,
            axis,
            Math.max(
              24,
              Math.min(
                20000,
                d.size[axis] +
                  (axis === "width"
                    ? clientX - d.start.x
                    : clientY - d.start.y),
              ),
            ),
          ),
        );
        if (!d.plans.some((plan) => plan.candidates.length)) {
          this.api.preview(d.plans.flatMap((plan) => plan.patches));
          this.scheduleFrame();
        } else {
          this.api.clear();
          this.measure.textContent = t(
            "constraintPending",
            d.plans.map((plan) => Math.round(plan.requested)).join(" × "),
          );
        }
      } catch (error) {
        this.cancel();
        this.notify((error as Error).message);
      }
    } else if (this.moving) {
      const m = this.moving;
      if (!this.selected?.isConnected) {
        this.cancel();
        return;
      }
      const others = m.group.filter((el) => el !== this.selected);
      m.target = others.findIndex(
        (el) =>
          clientX <
          el.getBoundingClientRect().left +
            el.getBoundingClientRect().width / 2,
      );
      if (m.target < 0) m.target = others.length;
      const reference =
        others[Math.min(m.target, others.length - 1)].getBoundingClientRect();
      this.insertion.style.cssText = `display:block;left:${m.target === others.length ? reference.right : reference.left}px;top:${reference.top}px;height:${reference.height}px`;
    }
  }
  private async endDrag() {
    this.flushPointer();
    cancelAnimationFrame(this.pointerFrame);
    this.pointerFrame = 0;
    if (this.dragging) {
      const d = this.dragging;
      this.dragging = null;
      delete this.host.dataset.resizing;
      try {
        d.handle.releasePointerCapture(d.pointerId);
      } catch {}
      this.api.clear();
      if (d.url !== location.href || d.revision !== this.api.state().revision) {
        this.notify(t("contextChanged"));
        return;
      }
      if (
        d.plans.every(
          (plan) => Math.abs(plan.requested - d.size[plan.axis]) < 0.5,
        )
      ) {
        this.scheduleFrame();
        return;
      }
      await this.run(async () => {
        if (!this.selected?.isConnected) return;
        if (d.plans.some((plan) => plan.candidates.length)) {
          this.pendingPlans = d.plans;
          this.render();
          return;
        }
        await this.applyPlans(d.plans);
      });
    } else if (this.moving) {
      const m = this.moving;
      this.moving = null;
      this.insertion.style.display = "none";
      try {
        m.handle.releasePointerCapture(m.pointerId);
      } catch {}
      await this.run(async () => {
        if (
          m.url !== location.href ||
          m.revision !== this.api.state().revision ||
          !this.selected
        )
          throw new Error(t("contextChanged"));
        const current = reorderGroup(this.selected);
        if (
          current.length !== m.group.length ||
          current.some((el, i) => el !== m.group[i])
        )
          throw new Error(t("groupChangedCancel"));
        const group = m.group.filter((el) => el !== this.selected);
        group.splice(m.target, 0, this.selected);
        await this.saveOrder(group);
      });
    }
  }
  private beginMove(e: PointerEvent, handle: HTMLElement) {
    e.preventDefault();
    e.stopPropagation();
    if (!this.selected || this.busy || this.paused) return;
    try {
      this.suppressClick = true;
      const group = reorderGroup(this.selected);
      this.moving = {
        group,
        target: group.indexOf(this.selected),
        url: location.href,
        revision: this.api.state().revision,
        pointerId: e.pointerId,
        handle,
      };
      handle.setPointerCapture(e.pointerId);
      this.notify(t("dragOrderWarning"));
    } catch (error) {
      this.notify((error as Error).message);
    }
  }
  cancel(show = true) {
    cancelAnimationFrame(this.pointerFrame);
    this.pointerFrame = 0;
    this.lastPointer = null;
    const dragging = !!this.dragging || !!this.moving;
    delete this.host.dataset.resizing;
    for (const d of [this.dragging, this.moving])
      if (d)
        try {
          d.handle.releasePointerCapture(d.pointerId);
        } catch {}
    this.dragging = null;
    this.moving = null;
    this.pendingPlans = null;
    this.api.clear();
    this.insertion.style.display = "none";
    if (show && dragging) this.notify(t("operationCanceled"));
    this.scheduleFrame();
  }
  private key(e: KeyboardEvent) {
    if (this.isUI(e)) {
      if (e.key === "Escape") {
        e.preventDefault();
        this.cancel();
        this.root.activeElement instanceof HTMLElement &&
          (this.root.activeElement as HTMLElement).blur();
        this.render();
      }
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (this.dragging || this.moving || this.pendingPlans) {
        this.cancel();
        this.render();
      } else if (this.selected) this.select(null);
      else this.api.finish();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      e.stopImmediatePropagation();
      void this.run(() => (e.shiftKey ? this.api.redo() : this.api.undo()));
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.body.querySelector<HTMLButtonElement>(".danger")?.click();
    }
  }
  private renderRules() {
    this.body.append(text("h3", t("pageChanges")));
    const rules = this.api
      .state()
      .rules.filter((r) => matches(r.scope, location.href));
    if (!rules.length) this.body.append(text("p", t("noPageChanges"), "hint"));
    for (const rule of rules) {
      const card = text("div", "", "rule");
      const status = rule.enabled
        ? this.paused
          ? t("sitePausedStatus")
          : t(this.api.engine.statuses.get(rule.id) ?? "pendingStatus")
        : t("disabledStatus");
      card.append(
        text("code", rule.locator.selectors[0]),
        text(
          "div",
          `${rule.scope.kind === "page" ? t("scopePage") : rule.scope.kind === "origin" ? t("scopeSite") : t("scopePath")} · ${status}`,
          "meta",
        ),
        text(
          "div",
          rule.declarations.map((d) => `${d.property}: ${d.value}`).join(" / "),
          "meta",
        ),
      );
      const actions = text("div", "", "actions");
      actions.append(
        button(rule.enabled ? t("disable") : t("enable"), () =>
          this.run(() => {
            const group = rule.groupId
              ? this.api.state().rules.filter((r) => r.groupId === rule.groupId)
              : [rule];
            return this.api.write({
              before: group,
              after: group.map((r) => ({ ...r, enabled: !rule.enabled })),
            });
          }),
        ),
        button(t("reselect"), () => {
          this.rebind = rule;
          this.rulesVisible = false;
          this.select(null);
        }),
        button(
          rule.groupId ? t("removeGroupShort") : t("remove"),
          () =>
            this.run(async () => {
              const before = rule.groupId
                ? this.api
                    .state()
                    .rules.filter((r) => r.groupId === rule.groupId)
                : [rule];
              await this.api.write({ before, after: [] });
              this.notify(t("changeRemoved"));
            }),
          "danger",
        ),
      );
      card.append(actions);
      this.body.append(card);
    }
    if (rules.length)
      this.body.append(
        button(t("resetPage"), () => {
          this.body.replaceChildren(
            text("h3", t("resetConfirmHeading")),
            text("p", t("resetScopeWarning"), "notice"),
          );
          for (const rule of rules)
            this.body.append(
              text(
                "div",
                `${rule.locator.selectors[0]} · ${rule.scope.kind === "page" ? t("scopePage") : rule.scope.kind === "origin" ? t("scopeSite") : t("scopePath")}`,
                "rule",
              ),
            );
          this.body.append(
            button(
              t("deleteCount", rules.length),
              () =>
                this.run(async () => {
                  await this.api.write({ before: rules, after: [] });
                  this.notify(t("changesReset"));
                }),
              "danger",
            ),
            button(t("back"), () => this.render()),
          );
        }),
      );
  }
  destroy() {
    this.abort.abort();
    this.resizeObserver.disconnect();
    this.api.clear();
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.pointerFrame);
    clearTimeout(this.toastTimer);
    this.host.remove();
  }
}
