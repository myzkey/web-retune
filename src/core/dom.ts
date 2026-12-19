import { t } from "../i18n";
import { sidebarLink, type SidebarLink } from "./sidebar";
import type { ElementLocator, LayoutRule, Declaration } from "./model";
import { activeRules, type RootState } from "./model";
export const layoutOf = (el: Element | null): string => {
  const d = el ? getComputedStyle(el).display : "";
  return d.includes("flex")
    ? "flex"
    : d.includes("grid")
      ? "grid"
      : ["block", "flow-root", "inline-block"].includes(d)
        ? "block"
        : "other";
};
const stable = (s: string) =>
  /^[a-zA-Z_][a-zA-Z0-9_-]{0,55}$/.test(s) &&
  !/\d{5}|[a-f0-9]{10}|token|session|secret/i.test(s);
const simple = (el: Element): string[] => {
  const result: string[] = [];
  const tag = el.tagName.toLowerCase();
  if (stable(el.id)) result.push(`#${el.id}`);
  const classes = Array.from(el.classList).filter(stable).slice(0, 3);
  if (classes.length) result.push(tag + classes.map((c) => `.${c}`).join(""));
  result.push(tag);
  return result;
};
export function locate(el: HTMLElement): ElementLocator {
  const selectors = simple(el);
  if (el.parentElement && el.parentElement !== document.body)
    for (const parent of simple(el.parentElement))
      for (const child of simple(el)) selectors.push(`${parent} > ${child}`);
  const selector = selectors.find((s) => {
    const all = document.querySelectorAll(s);
    return all.length === 1 && all[0] === el;
  });
  if (!selector) throw new Error(t("unsafeLocator"));
  return {
    selectors: [selector],
    tagName: el.tagName.toLowerCase(),
    parentTagName: el.parentElement?.tagName.toLowerCase() ?? "html",
    parentLayout: layoutOf(el.parentElement),
  };
}
export type ResolutionStatus =
  | "applied"
  | "invalidLocatorStatus"
  | "missingTargetStatus"
  | "ambiguousTargetStatus"
  | "changedStructureStatus"
  | "changedGroupStatus";
export interface Resolution {
  element?: HTMLElement;
  status: ResolutionStatus;
}
export function resolve(locator: ElementLocator): Resolution {
  let found: NodeListOf<Element>;
  try {
    found = document.querySelectorAll(locator.selectors[0]);
  } catch {
    return { status: "invalidLocatorStatus" };
  }
  if (!found.length) return { status: "missingTargetStatus" };
  if (found.length !== 1) return { status: "ambiguousTargetStatus" };
  const el = found[0];
  if (
    !(el instanceof HTMLElement) ||
    el.tagName.toLowerCase() !== locator.tagName ||
    el.parentElement?.tagName.toLowerCase() !== locator.parentTagName ||
    layoutOf(el.parentElement) !== locator.parentLayout
  )
    return { status: "changedStructureStatus" };
  if (locator.siblingSelectors) {
    const parent = el.parentElement;
    if (
      !parent ||
      parent.children.length !== locator.siblingSelectors.length ||
      locator.siblingSelectors.some((selector) => {
        const nodes = document.querySelectorAll(selector);
        return nodes.length !== 1 || nodes[0].parentElement !== parent;
      })
    )
      return { status: "changedGroupStatus" };
  }
  return { element: el, status: "applied" };
}
export class StyleEngine {
  private sheet = new CSSStyleSheet();
  readonly attribute = `data-flexible-layout-${crypto.randomUUID().slice(0, 8)}`;
  private markers = new Map<HTMLElement, string>();
  private text = "";
  readonly statuses = new Map<string, ResolutionStatus>();
  readonly resolved = new Map<string, HTMLElement>();
  constructor() {
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.sheet];
  }
  apply(
    state: RootState,
    url: string,
    preview: { element: HTMLElement; declarations: Declaration[] }[] = [],
  ) {
    this.statuses.clear();
    this.resolved.clear();
    const patches = new Map<HTMLElement, Map<string, string>>();
    const add = (element: HTMLElement, declarations: Declaration[]) => {
      const values = patches.get(element) ?? new Map<string, string>();
      declarations.forEach((d) => values.set(d.property, d.value));
      patches.set(element, values);
    };
    const rules = activeRules(state, url);
    const resolutions = new Map(
      rules.map((rule) => [rule.id, resolve(rule.locator)]),
    );
    const failedGroups = new Set(
      rules
        .filter((rule) => rule.groupId && !resolutions.get(rule.id)!.element)
        .map((rule) => rule.groupId!),
    );
    for (const rule of rules) {
      const r = resolutions.get(rule.id)!;
      const groupFailed = !!rule.groupId && failedGroups.has(rule.groupId);
      this.statuses.set(
        rule.id,
        r.element && groupFailed ? "changedGroupStatus" : r.status,
      );
      if (r.element && !groupFailed) {
        add(r.element, rule.declarations);
        this.resolved.set(rule.id, r.element);
      }
    }
    preview.forEach((p) => {
      if (p.element.isConnected) add(p.element, p.declarations);
    });
    for (const [el] of this.markers)
      if (!patches.has(el)) {
        el.removeAttribute(this.attribute);
        this.markers.delete(el);
      }
    let css = "";
    for (const [el, values] of patches) {
      let marker = this.markers.get(el);
      if (!marker) {
        marker = `e${this.markers.size}-${crypto.randomUUID().slice(0, 8)}`;
        this.markers.set(el, marker);
      }
      if (el.getAttribute(this.attribute) !== marker)
        el.setAttribute(this.attribute, marker);
      css += `[${this.attribute}="${marker}"]{${Array.from(values, ([k, v]) => `${k}:${v}!important;`).join("")}}\n`;
    }
    if (!document.adoptedStyleSheets.includes(this.sheet))
      document.adoptedStyleSheets = [
        ...document.adoptedStyleSheets,
        this.sheet,
      ];
    if (css !== this.text) {
      this.sheet.replaceSync(css);
      this.text = css;
    }
  }
  destroy() {
    this.markers.forEach((_, el) => el.removeAttribute(this.attribute));
    this.markers.clear();
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (s) => s !== this.sheet,
    );
  }
}
export const px = (v: string) => parseFloat(v) || 0;
export const round = (v: number) => Math.round(v * 100) / 100;
export function extraSize(el: HTMLElement, axis: "width" | "height"): number {
  const s = getComputedStyle(el);
  if (s.boxSizing === "border-box") return 0;
  return axis === "width"
    ? px(s.paddingLeft) +
        px(s.paddingRight) +
        px(s.borderLeftWidth) +
        px(s.borderRightWidth)
    : px(s.paddingTop) +
        px(s.paddingBottom) +
        px(s.borderTopWidth) +
        px(s.borderBottomWidth);
}
export function unsupported(
  el: HTMLElement,
  axis?: "width" | "height",
): string | undefined {
  if (
    el === document.body ||
    el === document.documentElement ||
    [
      "IFRAME",
      "CANVAS",
      "VIDEO",
      "SVG",
      "SCRIPT",
      "STYLE",
      "INPUT",
      "TEXTAREA",
      "SELECT",
      "OPTION",
    ].includes(el.tagName)
  )
    return t("unsupportedElement");
  const s = getComputedStyle(el),
    p = el.parentElement && getComputedStyle(el.parentElement);
  if (
    (["absolute", "fixed"].includes(s.position) && axis !== "width") ||
    ["inline", "contents", "none"].includes(s.display) ||
    s.display.startsWith("table") ||
    s.display.includes("grid") ||
    p?.display.includes("grid")
  )
    return t("unsupportedLayout");
  if (
    p?.display.includes("flex") &&
    (p.flexDirection !== "row" || p.flexWrap !== "nowrap") &&
    !(
      axis === "width" &&
      (["absolute", "fixed"].includes(s.position) ||
        (p.flexDirection === "column" && p.flexWrap === "nowrap"))
    )
  )
    return t("unsupportedFlex");
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const c = getComputedStyle(node);
    if (
      (c.transform !== "none" &&
        !new DOMMatrixReadOnly(c.transform).isIdentity) ||
      c.writingMode !== "horizontal-tb" ||
      c.direction !== "ltr" ||
      (c.zoom !== "normal" && c.zoom !== "1")
    )
      return t("unsupportedTransform");
  }
  return undefined;
}
export interface Patch {
  element: HTMLElement;
  declarations: Declaration[];
}
export interface ResizePlan {
  patches: Patch[];
  expected: number;
  requested: number;
  axis: "width" | "height";
  sidebar?: SidebarLink;
  candidates: {
    element: HTMLElement;
    current: string;
    value: string;
    declarations: Declaration[];
  }[];
}
export function resizePlan(
  el: HTMLElement,
  axis: "width" | "height",
  desired: number,
): ResizePlan {
  const reason = unsupported(el, axis);
  if (reason) throw new Error(reason);
  if (!Number.isFinite(desired) || desired < 24 || desired > 20000)
    throw new Error(t("invalidDimensions"));
  const s = getComputedStyle(el),
    parent = el.parentElement!,
    ps = getComputedStyle(parent);
  const extra = extraSize(el, axis),
    value = Math.max(0, round(desired - extra));
  const positioned = ["absolute", "fixed"].includes(s.position);
  const flex =
    !positioned &&
    ps.display.includes("flex") &&
    ps.flexDirection === "row" &&
    axis === "width";
  const decl: Declaration = {
    property: flex ? "flex-basis" : axis,
    value:
      flex || positioned || axis === "height"
        ? `${value}px`
        : `min(${value}px, calc(100% - ${extra}px))`,
  };
  const sidebar = axis === "width" ? sidebarLink(el, desired) : undefined;
  const candidates: ResizePlan["candidates"] = [];
  const maximum = axis === "width" ? s.maxWidth : s.maxHeight;
  if (maximum !== "none" && px(maximum) < value - 2)
    candidates.push({
      element: el,
      current: `max-${axis}: ${maximum}`,
      value: `${value}px`,
      declarations: [
        {
          property: axis === "width" ? "max-width" : "max-height",
          value: `${value}px`,
        },
      ],
    });
  const min = axis === "width" ? s.minWidth : s.minHeight;
  if (min !== "auto" && px(min) > value + 2)
    candidates.push({
      element: el,
      current: `min-${axis}: ${min}`,
      value: `${value}px`,
      declarations: [
        {
          property: axis === "width" ? "min-width" : "min-height",
          value: `${value}px`,
        },
      ],
    });
  if (axis === "width" && !positioned && !sidebar?.expandsParent) {
    let depth = 0,
      required = desired;
    for (
      let node: HTMLElement | null = parent;
      node && node !== document.body && depth++ < 12;
      node = node.parentElement
    ) {
      const c = getComputedStyle(node);
      required +=
        px(c.paddingLeft) +
        px(c.paddingRight) +
        px(c.borderLeftWidth) +
        px(c.borderRightWidth);
      if (
        c.maxWidth !== "none" &&
        px(c.maxWidth) + extraSize(node, "width") < required - 2
      ) {
        if (unsupported(node)) break;
        const target = round(required - extraSize(node, "width"));
        candidates.push({
          element: node,
          current: `max-width: ${c.maxWidth}`,
          value: `${target}px`,
          declarations: [
            { property: "max-width", value: `${target}px` },
            {
              property: "width",
              value: `min(${target}px, calc(100% - ${extraSize(node, "width")}px))`,
            },
          ],
        });
      }
    }
  }
  const available =
    parent.clientWidth -
    px(ps.paddingLeft) -
    px(ps.paddingRight) -
    px(s.marginLeft) -
    px(s.marginRight);
  return {
    patches: [
      { element: el, declarations: [decl] },
      ...(sidebar?.patches ?? []),
    ],
    ...(sidebar ? { sidebar } : {}),
    requested: desired,
    expected:
      axis === "width" && !positioned && !sidebar?.expandsParent
        ? Math.min(desired, Math.max(24, available))
        : desired,
    axis,
    candidates,
  };
}
export function validateResize(
  el: HTMLElement,
  plan: ResizePlan,
  initialScroll: number,
  approved = false,
): string | undefined {
  if (!el.isConnected) return t("removedCancel");
  const rect = el.getBoundingClientRect();
  const expected = approved
    ? Math.min(
        plan.patches[0].element === el ? plan.expected : rect[plan.axis],
        plan.axis === "width" ? innerWidth : 20000,
      )
    : plan.expected;
  if (Math.abs(rect[plan.axis] - expected) > 2)
    return t("resizeMismatch", round(expected), round(rect[plan.axis]));
  if (
    document.documentElement.scrollWidth >
    Math.max(document.documentElement.clientWidth, initialScroll) + 2
  )
    return t("scrollCancel");
  if (
    plan.axis === "width" &&
    ["absolute", "fixed"].includes(getComputedStyle(el).position) &&
    (rect.left < -2 || rect.right > document.documentElement.clientWidth + 2)
  )
    return t("scrollCancel");
  const follower = plan.sidebar?.follower;
  if (follower) {
    if (!follower.element.isConnected) return t("removedCancel");
    const main = follower.element.getBoundingClientRect();
    if (
      Math.abs(main.left - rect.right - follower.gap) > 2 ||
      main.width < 24 ||
      main.right > document.documentElement.clientWidth + 2
    )
      return t("sidebarFollowFailed");
  }
  if (plan.axis === "height" && el.scrollHeight > el.clientHeight + 2)
    return t("heightCancel");
  return undefined;
}
export function reorderGroup(el: HTMLElement): HTMLElement[] {
  const parent = el.parentElement;
  if (!parent || layoutOf(parent) !== "flex")
    throw new Error(t("reorderFlexOnly"));
  const ps = getComputedStyle(parent);
  const children = Array.from(parent.children).filter(
    (c): c is HTMLElement =>
      c instanceof HTMLElement && getComputedStyle(c).display !== "none",
  );
  if (
    ps.flexDirection !== "row" ||
    ps.flexWrap !== "nowrap" ||
    children.length < 2 ||
    children.length > 20 ||
    children.some((c) => unsupported(c)) ||
    children.some(
      (c) =>
        c.matches(
          'a,button,input,select,textarea,form,nav,[tabindex],[role="menu"],[role="navigation"]',
        ) || c.querySelector("a,button,input,select,textarea,form,[tabindex]"),
    ) ||
    parent.closest('form,nav,[role="menu"],[role="navigation"]')
  )
    throw new Error(t("reorderUnsupported"));
  const orders = children.map((c) => Number(getComputedStyle(c).order));
  if (
    orders.some((n) => !Number.isInteger(n) || Math.abs(n) > 1000) ||
    (orders.some((n) => n !== 0) && new Set(orders).size !== orders.length)
  )
    throw new Error(t("complexOrder"));
  return children.sort(
    (a, b) =>
      Number(getComputedStyle(a).order) - Number(getComputedStyle(b).order),
  );
}
export function canHide(el: HTMLElement): boolean {
  return (
    el !== document.body &&
    el !== document.documentElement &&
    !el.contains(document.querySelector("main")) &&
    !el.matches('main,[role="main"],#root,#__next,#app') &&
    !el.matches(
      'form,input,button,select,textarea,dialog,[role="dialog"],[role="alertdialog"]',
    ) &&
    !el.querySelector('form,input[type="password"],dialog,[role="dialog"]') &&
    !el.closest('form,dialog,[role="dialog"],[role="alertdialog"]')
  );
}
