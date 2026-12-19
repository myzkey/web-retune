import {
  test,
  expect,
  openEditor,
  pick,
  width,
  resize,
  readyHandle,
  getState,
  approve,
} from "./fixtures";
import type { Page } from "@playwright/test";

const pageHtml = (
  youtube: boolean,
) => `<!doctype html><html lang="en"><meta charset="utf-8"><style>
*{box-sizing:border-box}body{margin:0;background:#f5f5ef;color:#26362b;font:16px/1.6 system-ui}header{height:56px;padding:12px 24px;background:#173c2b;color:white}main,ytd-page-manager{min-height:1600px;background:#fff;padding:32px}h1{margin-top:0}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:20px}.cards>div{padding:28px;background:#eef2e8;border-radius:12px}#sidebar,#guide{position:fixed;left:0;top:56px;width:240px;height:calc(100vh - 56px);background:#dce6d5}#sidebar{padding:24px}#main{margin-left:264px;width:calc(100% - 264px)}
ytd-app{display:block;--app-drawer-width:240px;--ytd-persistent-guide-width:240px}tp-yt-app-drawer#guide{width:var(--app-drawer-width)}#contentContainer{position:absolute;left:0;top:16px;width:var(--app-drawer-width);height:calc(100% - 16px);transform:translateX(0)}#guide-wrapper{display:flex;flex-direction:column;height:100%;pointer-events:none}ytd-guide-renderer{display:block;width:var(--ytd-persistent-guide-width);padding:24px}ytd-page-manager{display:block;margin-left:72px}ytd-app[guide-persistent-and-visible] ytd-page-manager{margin-left:var(--ytd-persistent-guide-width)}
</style><header>Sidebar layout playground</header>${youtube ? '<ytd-app guide-persistent-and-visible><tp-yt-app-drawer id="guide"><div id="contentContainer"><div id="guide-wrapper"><ytd-guide-renderer id="guide-renderer">Home<br>Collections<br>Bookmarks</ytd-guide-renderer></div></div></tp-yt-app-drawer><ytd-page-manager id="page-manager">' : '<div id="shell"><aside id="sidebar">Home<br>Collections<br>Bookmarks</aside><main id="main">'}<h1>Room for your content</h1><p>The sidebar and content keep their spacing as you resize.</p><div class="cards"><div>Reading list</div><div>Design notes</div><div>Recent stories</div></div>${youtube ? "</ytd-page-manager></ytd-app>" : "</main></div>"}</html>`;
async function fixture(page: Page, youtube = false) {
  await page.route("http://127.0.0.1:4173/sidebar", (route) =>
    route.fulfill({ contentType: "text/html", body: pageHtml(youtube) }),
  );
  await page.goto("http://127.0.0.1:4173/sidebar");
}
async function geometry(page: Page, side: string, main: string) {
  return page.evaluate(
    ({ side, main }) => {
      const s = document.querySelector(side)!.getBoundingClientRect();
      const m = document.querySelector(main)!.getBoundingClientRect();
      return { side: s.width, left: m.left, right: m.right, width: m.width };
    },
    { side, main },
  );
}
async function drag(page: Page, selector: string, delta: number) {
  await readyHandle(page, "横幅をドラッグ", selector);
  const box = (await page.locator(selector).boundingBox())!;
  const y = Math.max(100, box.y + 70);
  await page.mouse.move(box.x + box.width - 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + delta - 1, y, { steps: 8 });
}

test("fixed sidebar and reserved main space follow in preview and share save, history and reload", async ({
  page,
  extension,
}) => {
  await fixture(page);
  await openEditor(page, extension.worker);
  await pick(page, "#sidebar");
  await drag(page, "#sidebar", 80);
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 320, left: 344, right: 1600, width: 1256 });
  await page.mouse.up();
  await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  const state = await getState(extension.worker);
  expect(state.rules).toHaveLength(2);
  expect(state.rules[0].groupId).toBeTruthy();
  expect(state.rules[0].groupId).toBe(state.rules[1].groupId);
  expect(state.revision).toBe(1);
  await resize(page, 280);
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 280, left: 304, right: 1600, width: 1296 });
  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 320, left: 344, right: 1600, width: 1256 });
  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 240, left: 264, right: 1600, width: 1336 });
  await page.getByRole("button", { name: "やり直す", exact: true }).click();
  await page.reload();
  await openEditor(page, extension.worker);
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 320, left: 344, right: 1600, width: 1256 });
  await page.setViewportSize({ width: 1000, height: 1100 });
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 320, left: 344, right: 1000, width: 656 });
  await page.setViewportSize({ width: 1600, height: 1100 });
  await pick(page, "#sidebar");
  await page.screenshot({ path: "artifacts/sidebar-follow.png" });
});

test("cancel, constraints and failed follower CSS roll both elements back", async ({
  page,
  extension,
}) => {
  await fixture(page);
  await openEditor(page, extension.worker);
  await pick(page, "#sidebar");
  await drag(page, "#sidebar", 80);
  await expect.poll(() => width(page, "#sidebar")).toBe(320);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 240, left: 264, right: 1600, width: 1336 });
  expect((await getState(extension.worker)).revision).toBe(0);
  await page
    .locator("#sidebar")
    .evaluate((el) => ((el as HTMLElement).style.maxWidth = "240px"));
  await drag(page, "#sidebar", 80);
  await page.mouse.up();
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 240, left: 264, right: 1600, width: 1336 });
  await approve(page);
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 320, left: 344, right: 1600, width: 1256 });
  await page
    .locator("#main")
    .evaluate((el) =>
      (el as HTMLElement).style.setProperty(
        "margin-left",
        "344px",
        "important",
      ),
    );
  await resize(page, 280);
  await expect(page.getByRole("status")).toContainText(
    "本文をサイドバーに追従",
  );
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 320, left: 344, right: 1600, width: 1256 });
  expect((await getState(extension.worker)).revision).toBe(1);
});

test("removing or replacing a grouped follower never leaves half of a layout applied", async ({
  page,
  extension,
}) => {
  await fixture(page);
  await openEditor(page, extension.worker);
  await pick(page, "#sidebar");
  await resize(page, 320);
  await page.locator("#main").evaluate((el) => el.remove());
  await expect.poll(() => width(page, "#sidebar")).toBe(240);
  await page.locator("#shell").evaluate((el) => {
    const main = document.createElement("main");
    main.id = "main";
    main.textContent = "Replacement main";
    el.append(main);
  });
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 320, left: 344, right: 1600, width: 1256 });
  await page.getByRole("button", { name: "保存済み", exact: true }).click();
  const card = page
    .locator(".rule")
    .filter({ has: page.locator("code", { hasText: "#main" }) });
  await card.getByRole("button", { name: "無効化", exact: true }).click();
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 240, left: 264, right: 1600, width: 1336 });
  await card.getByRole("button", { name: "有効化", exact: true }).click();
  await expect.poll(() => width(page, "#sidebar")).toBe(320);
  await card.getByRole("button", { name: "グループ解除", exact: true }).click();
  await expect
    .poll(() => geometry(page, "#sidebar", "#main"))
    .toEqual({ side: 240, left: 264, right: 1600, width: 1336 });
  expect((await getState(extension.worker)).rules).toHaveLength(0);
});

test("YouTube shared widths move native content, resize inner drawers and retain collapsed behavior", async ({
  page,
  extension,
}) => {
  await fixture(page, true);
  await openEditor(page, extension.worker);
  await pick(page, "#guide");
  await drag(page, "#guide", 80);
  await expect
    .poll(() => geometry(page, "#guide", "#page-manager"))
    .toEqual({ side: 320, left: 320, right: 1600, width: 1280 });
  await page.mouse.up();
  await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  await expect.poll(() => width(page, "#guide #contentContainer")).toBe(320);
  await expect.poll(() => width(page, "#guide-renderer")).toBe(320);
  expect((await getState(extension.worker)).rules).toHaveLength(3);
  await page
    .locator("ytd-app")
    .evaluate((el) => el.removeAttribute("guide-persistent-and-visible"));
  await expect(page.locator("#page-manager")).toHaveCSS("margin-left", "72px");
  await page
    .locator("ytd-app")
    .evaluate((el) => el.setAttribute("guide-persistent-and-visible", ""));
  await expect(page.locator("#page-manager")).toHaveCSS("margin-left", "320px");
  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await expect
    .poll(() => geometry(page, "#guide", "#page-manager"))
    .toEqual({ side: 240, left: 240, right: 1600, width: 1360 });
  await pick(page, "#guide #contentContainer");
  await resize(page, 360);
  await expect
    .poll(() => geometry(page, "#guide", "#page-manager"))
    .toEqual({ side: 360, left: 360, right: 1600, width: 1240 });
  await pick(page, "#guide");
  await resize(page, 400);
  await expect.poll(() => width(page, "#guide #contentContainer")).toBe(400);
  await page.reload();
  await openEditor(page, extension.worker);
  await expect
    .poll(() => geometry(page, "#guide", "#page-manager"))
    .toEqual({ side: 400, left: 400, right: 1600, width: 1200 });
  await pick(page, "#guide");
  await page.screenshot({ path: "artifacts/sidebar-follow-youtube.png" });
});

test("a previously independent YouTube width joins the native content on the next resize", async ({
  page,
  extension,
}) => {
  await fixture(page, true);
  await page
    .locator("#guide")
    .evaluate((el) => ((el as HTMLElement).style.width = "320px"));
  await openEditor(page, extension.worker);
  await pick(page, "#guide");
  await resize(page, 360);
  await expect
    .poll(() => geometry(page, "#guide", "#page-manager"))
    .toEqual({ side: 360, left: 360, right: 1600, width: 1240 });
});

test("ordinary flex keeps native reflow and overlay drawers do not acquire a main offset", async ({
  page,
  extension,
}) => {
  await page.goto("http://127.0.0.1:4173/news");
  const before = (await page.locator("#news-main").boundingBox())!;
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  await resize(page, 320);
  const after = (await page.locator("#news-main").boundingBox())!;
  expect(after.x - before.x).toBe(80);
  expect(after.width).toBe(before.width - 80);
  expect((await getState(extension.worker)).rules).toHaveLength(1);
  await fixture(page);
  await page.locator("#main").evaluate((el) => {
    (el as HTMLElement).style.marginLeft = "0";
    (el as HTMLElement).style.width = "auto";
  });
  await openEditor(page, extension.worker);
  await pick(page, "#sidebar");
  await resize(page, 320);
  await expect(page.locator("#main")).toHaveCSS("margin-left", "0px");
});
