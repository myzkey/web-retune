import type { Patch } from "./dom";

export interface SidebarLink {
  patches: Patch[];
  // The native YouTube width variables resize the containing drawer as well.
  expandsParent?: boolean;
  follower?: { element: HTMLElement; gap: number };
}
const rectangle = (el: HTMLElement) => el.getBoundingClientRect();
const visible = (el: HTMLElement) => {
  const rect = rectangle(el);
  return (
    rect.width > 0 && rect.height > 0 && getComputedStyle(el).display !== "none"
  );
};
const pixels = (value: number) => `${Math.round(value * 100) / 100}px`;

export function sidebarLink(
  el: HTMLElement,
  desired: number,
): SidebarLink | undefined {
  const guide = el.closest<HTMLElement>("tp-yt-app-drawer#guide");
  const app = guide?.closest<HTMLElement>("ytd-app");
  if (
    guide &&
    app &&
    (el === guide ||
      [
        "contentContainer",
        "guide-wrapper",
        "guide-content",
        "guide-inner-content",
        "guide-renderer",
      ].includes(el.id))
  ) {
    const main = app.querySelector<HTMLElement>(
      "ytd-page-manager#page-manager",
    );
    const sideRect = rectangle(el);
    const guideRect = rectangle(guide);
    if (
      !main ||
      Math.abs(sideRect.left - guideRect.left) > 2 ||
      Math.abs(sideRect.width - guideRect.width) > 2
    )
      return;
    const nativeWidth =
      parseFloat(
        getComputedStyle(app).getPropertyValue("--ytd-persistent-guide-width"),
      ) || guideRect.width;
    const gap = rectangle(main).left - guideRect.left - nativeWidth;
    const containers = [
      guide,
      guide.querySelector<HTMLElement>(":scope > #contentContainer"),
    ].filter((node): node is HTMLElement => !!node && node !== el);
    return {
      expandsParent: true,
      patches: [
        {
          element: app,
          declarations: [
            { property: "--app-drawer-width", value: pixels(desired) },
            {
              property: "--ytd-persistent-guide-width",
              value: pixels(desired),
            },
          ],
        },
        // Keep previously saved independent drawer widths in sync, too.
        ...containers.map((element) => {
          const style = getComputedStyle(element);
          const rect = rectangle(element);
          const extra = rect.width - parseFloat(style.width);
          return {
            element,
            declarations: [
              {
                property: "width" as const,
                value: pixels(Math.max(0, desired - extra)),
              },
            ],
          };
        }),
      ],
      ...(visible(main) && app.hasAttribute("guide-persistent-and-visible")
        ? { follower: { element: main, gap } }
        : {}),
    };
  }

  // Only an already reserved, semantic main region is coupled. Normal flex
  // layouts reflow themselves; overlay drawers and unrelated cards stay alone.
  const sideRect = rectangle(el);
  for (
    let branch: HTMLElement | null = el, depth = 0;
    branch && branch !== document.body && depth < 5;
    branch = branch.parentElement, depth++
  ) {
    const style = getComputedStyle(branch);
    if (!["fixed", "absolute"].includes(style.position)) continue;
    const side = rectangle(branch);
    const parent = branch.parentElement;
    if (
      !parent ||
      side.height < 120 ||
      Math.abs(side.left - sideRect.left) > 2 ||
      Math.abs(side.width - sideRect.width) > 2 ||
      sideRect.height < side.height / 2
    )
      continue;
    if (
      getComputedStyle(parent).display.includes("flex") ||
      getComputedStyle(parent).display.includes("grid")
    )
      continue;
    const candidates = Array.from(parent.children)
      .filter(
        (node): node is HTMLElement =>
          node instanceof HTMLElement &&
          node !== branch &&
          node.matches('main,[role="main"],#main,#main-content') &&
          visible(node),
      )
      .filter((node) => {
        const s = getComputedStyle(node);
        const gap = rectangle(node).left - side.right;
        return (
          ["static", "relative"].includes(s.position) &&
          s.transform === "none" &&
          s.direction === "ltr" &&
          s.writingMode === "horizontal-tb" &&
          parseFloat(s.marginLeft) >= side.width - 2 &&
          gap >= -2 &&
          gap <= 96
        );
      });
    if (candidates.length !== 1) return;
    const main = candidates[0];
    const margin =
      parseFloat(getComputedStyle(main).marginLeft) + desired - sideRect.width;
    if (margin < 0 || margin > 20000) return;
    return {
      patches: [
        {
          element: main,
          declarations: [
            { property: "margin-left", value: pixels(margin) },
            { property: "width", value: "auto" },
          ],
        },
      ],
      follower: { element: main, gap: rectangle(main).left - sideRect.right },
    };
  }
}
