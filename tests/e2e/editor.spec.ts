import { mkdir, writeFile } from "node:fs/promises";
import {
  launchExtension,
  test,
  expect,
  openEditor,
  pick,
  width,
  resize,
  approve,
  getState,
  readyHandle,
} from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/news");
});

test("AC-01/02/04: measured sizes, explicit own/ancestor constraints, responsive width", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#centered");
  await resize(page, 1200);
  await expect.poll(() => width(page, "#centered")).toBe(768);
  await expect(
    page.getByText("max-width: 768px → 1200px", { exact: true }),
  ).toBeVisible();
  await approve(page);
  await expect.poll(() => width(page, "#centered")).toBe(1200);
  const centered = await page.locator("#centered").boundingBox();
  expect(centered!.x).toBeCloseTo((1600 - 1200) / 2, 0);
  await pick(page, "#nested");
  await resize(page, 900);
  await expect.poll(() => width(page, "#ancestor")).toBe(600);
  await approve(page);
  await expect.poll(() => width(page, "#nested")).toBe(900);
  for (const selector of ["#content-box", "#border-box"]) {
    await pick(page, selector);
    await resize(page, 400);
    await expect.poll(() => width(page, selector)).toBe(400);
  }
  await page.getByRole("button", { name: "完了", exact: true }).click();
  await page.setViewportSize({ width: 700, height: 1000 });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.querySelector("#centered")!.getBoundingClientRect().width,
      ),
    )
    .toBeLessThanOrEqual(620);
  // Some deliberately unsupported fixture boxes overflow on narrow screens; the edited central box remains contained.
});

test("AC-03/08/09: flex resize, pointer cancellation and transaction history", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  await resize(page, 320);
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  const main = await page.locator("#news-main").boundingBox(),
    side = await page.locator("#news-sidebar").boundingBox();
  expect(main!.x).toBeGreaterThanOrEqual(side!.x + side!.width);
  const before = (await getState(extension.worker)).revision;
  const handle = await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
  await page.mouse.move(handle!.x + 5, handle!.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle!.x + 65, handle!.y + 5, { steps: 6 });
  await expect.poll(() => width(page, "#news-sidebar")).toBe(380);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  expect((await getState(extension.worker)).revision).toBe(before);
  await resize(page, 340);
  await expect.poll(() => width(page, "#news-sidebar")).toBe(340);
  await resize(page, 360);
  await expect.poll(() => width(page, "#news-sidebar")).toBe(360);
  for (const expected of [340, 320, 240]) {
    await page.getByRole("button", { name: "元に戻す", exact: true }).click();
    await expect.poll(() => width(page, "#news-sidebar")).toBe(expected);
  }
  for (const expected of [320, 340, 360]) {
    await page.getByRole("button", { name: "やり直す", exact: true }).click();
    await expect.poll(() => width(page, "#news-sidebar")).toBe(expected);
  }
});

test("corner resize saves both dimensions as one undoable change and restores on reload", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  const before = await getState(extension.worker);
  let h = await readyHandle(page, "幅と高さをドラッグ", "#news-sidebar");
  await page.mouse.click(h!.x + 12, h!.y + 12);
  await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  expect((await getState(extension.worker)).revision).toBe(before.revision);
  h = await readyHandle(page, "幅と高さをドラッグ", "#news-sidebar");
  await page.mouse.move(h!.x + 12, h!.y + 12);
  await page.mouse.down();
  await page.mouse.move(h!.x + 92, h!.y + 92, { steps: 8 });
  await expect
    .poll(() =>
      page
        .locator("#news-sidebar")
        .evaluate((el) => [
          el.getBoundingClientRect().width,
          el.getBoundingClientRect().height,
        ]),
    )
    .toEqual([320, 540]);
  await page.mouse.up();
  await expect
    .poll(async () => (await getState(extension.worker)).revision)
    .toBe(before.revision + 1);
  const saved = await getState(extension.worker);
  expect(saved.rules).toHaveLength(1);
  expect(saved.rules[0].declarations).toEqual(
    expect.arrayContaining([
      { property: "flex-basis", value: "320px" },
      { property: "height", value: "540px" },
    ]),
  );
  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await expect
    .poll(() =>
      page
        .locator("#news-sidebar")
        .evaluate((el) => [
          el.getBoundingClientRect().width,
          el.getBoundingClientRect().height,
        ]),
    )
    .toEqual([240, 460]);
  await page.getByRole("button", { name: "やり直す", exact: true }).click();
  await expect
    .poll(() =>
      page
        .locator("#news-sidebar")
        .evaluate((el) => [
          el.getBoundingClientRect().width,
          el.getBoundingClientRect().height,
        ]),
    )
    .toEqual([320, 540]);
  await page.reload();
  await openEditor(page, extension.worker);
  await expect
    .poll(() =>
      page
        .locator("#news-sidebar")
        .evaluate((el) => [
          el.getBoundingClientRect().width,
          el.getBoundingClientRect().height,
        ]),
    )
    .toEqual([320, 540]);
});

test("corner resize cancels both axes and rejects a partial CSS result", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  const revision = (await getState(extension.worker)).revision;
  for (const cancel of ["Escape", "pointercancel", "return"] as const) {
    const h = await readyHandle(page, "幅と高さをドラッグ", "#news-sidebar");
    await page.mouse.move(h!.x + 12, h!.y + 12);
    await page.mouse.down();
    await page.mouse.move(h!.x + 72, h!.y + 72, { steps: 6 });
    await expect.poll(() => width(page, "#news-sidebar")).toBe(300);
    if (cancel === "Escape") await page.keyboard.press("Escape");
    else if (cancel === "pointercancel")
      await page
        .getByRole("button", { name: "幅と高さをドラッグ", exact: true })
        .dispatchEvent("pointercancel");
    else await page.mouse.move(h!.x + 12, h!.y + 12, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(() =>
        page
          .locator("#news-sidebar")
          .evaluate((el) => [
            el.getBoundingClientRect().width,
            el.getBoundingClientRect().height,
          ]),
      )
      .toEqual([240, 460]);
    expect((await getState(extension.worker)).revision).toBe(revision);
  }
  await page
    .locator("#news-sidebar")
    .evaluate((el) =>
      (el as HTMLElement).style.setProperty("height", "460px", "important"),
    );
  const h = await readyHandle(page, "幅と高さをドラッグ", "#news-sidebar");
  await page.mouse.move(h!.x + 12, h!.y + 12);
  await page.mouse.down();
  await page.mouse.move(h!.x + 72, h!.y + 72, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByRole("status")).toContainText(
    "指定した寸法になりませんでした",
  );
  await expect.poll(() => width(page, "#news-sidebar")).toBe(240);
  expect((await getState(extension.worker)).revision).toBe(revision);
});

test("corner resize requires approval for both axis constraints", async ({
  page,
  extension,
}) => {
  await page.locator("#news-sidebar").evaluate((el) => {
    (el as HTMLElement).style.maxWidth = "240px";
    (el as HTMLElement).style.maxHeight = "460px";
  });
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  const revision = (await getState(extension.worker)).revision;
  for (const confirm of [false, true]) {
    const h = await readyHandle(page, "幅と高さをドラッグ", "#news-sidebar");
    await page.mouse.move(h!.x + 12, h!.y + 12);
    await page.mouse.down();
    await page.mouse.move(h!.x + 92, h!.y + 92, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByRole("checkbox")).toHaveCount(2);
    await expect
      .poll(() =>
        page
          .locator("#news-sidebar")
          .evaluate((el) => [
            el.getBoundingClientRect().width,
            el.getBoundingClientRect().height,
          ]),
      )
      .toEqual([240, 460]);
    expect((await getState(extension.worker)).revision).toBe(revision);
    if (!confirm)
      await page
        .getByRole("button", { name: "キャンセル", exact: true })
        .click();
    else await approve(page);
  }
  await expect
    .poll(() =>
      page
        .locator("#news-sidebar")
        .evaluate((el) => [
          el.getBoundingClientRect().width,
          el.getBoundingClientRect().height,
        ]),
    )
    .toEqual([320, 540]);
  expect((await getState(extension.worker)).revision).toBe(revision + 1);
  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await expect
    .poll(() =>
      page
        .locator("#news-sidebar")
        .evaluate((el) => [
          el.getBoundingClientRect().width,
          el.getBoundingClientRect().height,
        ]),
    )
    .toEqual([240, 460]);
});

test("AC-05/06/07/21: spacing, flex order and restoring the latest site styles", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#story-one");
  await page.getByText("余白を調整", { exact: true }).click();
  await page
    .getByRole("spinbutton", { name: "内側の余白・上", exact: true })
    .fill("12");
  await page
    .getByRole("spinbutton", { name: "内側の余白・上", exact: true })
    .press("Tab");
  await expect(page.locator("#story-one")).toHaveCSS("padding-top", "12px");
  await pick(page, "#tile-a");
  await page.getByRole("button", { name: "後ろへ →", exact: true }).click();
  await expect(page.locator("#tile-a")).toHaveCSS("order", "1");
  await expect(page.locator("#tile-b")).toHaveCSS("order", "0");
  expect(
    await page
      .locator("#reorder")
      .evaluate((el) => Array.from(el.children).map((n) => n.id)),
  ).toEqual(["tile-a", "tile-b", "tile-c"]);
  await page.evaluate(() => {
    const node = document.createElement("section");
    node.id = "tile-d";
    node.textContent = "D";
    document.querySelector("#reorder")!.append(node);
  });
  await expect(page.locator("#tile-a")).toHaveCSS("order", "0");
  await pick(page, "#promo");
  await page.getByRole("button", { name: "非表示にする", exact: true }).click();
  await expect(page.locator("#promo")).toBeHidden();
  await page.evaluate(() => {
    document.querySelector<HTMLElement>("#promo")!.style.backgroundColor =
      "rgb(1, 2, 3)";
  });
  await page.getByRole("button", { name: "保存済み", exact: true }).click();
  const card = page
    .locator(".rule")
    .filter({ has: page.getByText("#promo", { exact: true }) });
  await card.getByRole("button", { name: "解除", exact: true }).click();
  await expect(page.locator("#promo")).toBeVisible();
  await expect(page.locator("#promo")).toHaveCSS(
    "background-color",
    "rgb(1, 2, 3)",
  );
});

test("AC-10/11/14/15/16/18: reload, DOM regeneration, ambiguity, SPA scopes and pause", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  await resize(page, 320);
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await page.getByRole("button", { name: "完了", exact: true }).click();
  await page.reload();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await page
    .getByRole("button", { name: "サイドバーを再生成", exact: true })
    .click();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await page
    .getByRole("button", { name: "SPA: /other に切り替え", exact: true })
    .click();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(240);
  await page
    .getByRole("button", { name: "SPA: /news に戻す", exact: true })
    .click();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await openEditor(page, extension.worker);
  await page.getByRole("button", { name: "一時停止", exact: true }).click();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(240);
  expect((await getState(extension.worker)).rules.length).toBe(1);
  await page.getByRole("button", { name: "再開", exact: true }).click();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await page.getByRole("button", { name: "完了", exact: true }).click();
  await page
    .getByRole("button", { name: "元サイトの幅を270pxに更新", exact: true })
    .click();
  await page
    .getByRole("button", { name: "サイドバーを複製", exact: true })
    .click();
  await expect
    .poll(() =>
      page
        .locator("#news-sidebar")
        .evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect().width),
        ),
    )
    .toEqual([270, 270]);
  await openEditor(page, extension.worker);
  await page.getByRole("button", { name: "保存済み", exact: true }).click();
  await expect(page.getByText(/候補複数/)).toBeVisible();
});

test("AC-17/20/23/25: block selection events, unsupported layouts, disappearing drag target", async ({
  page,
  extension,
  context,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#test-link");
  await expect(page).toHaveURL(/\/news$/);
  await pick(page, "#submit-button");
  expect(await page.locator("body").getAttribute("data-submitted")).toBeNull();
  for (const selector of ["#grid-one", "#canvas", "#iframe"]) {
    await pick(page, selector);
    await expect(
      page.getByRole("button", { name: "横幅を適用", exact: true }),
    ).toBeDisabled();
  }
  await pick(page, "#news-sidebar");
  const h = await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
  await page.mouse.move(h!.x + 5, h!.y + 5);
  await page.mouse.down();
  await page.mouse.move(h!.x + 40, h!.y + 5);
  await page.evaluate(() => document.querySelector("#news-sidebar")!.remove());
  await page.mouse.up();
  await expect(
    page.getByText("変えたい場所をクリック", { exact: true }),
  ).toBeVisible();
  expect((await getState(extension.worker)).rules).toHaveLength(0);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extension.id}/popup.html`);
  await expect(
    popup.getByRole("button", { name: "レイアウトを編集" }),
  ).toBeDisabled();
  await expect(
    popup.getByText("このページでは編集できません", { exact: true }),
  ).toBeVisible();
});

test("AC-19/22/24: optional host boundaries, serialized conflicts and local-only data", async ({
  page,
  extension,
  context,
}) => {
  await expect
    .poll(() =>
      extension.worker.evaluate(() =>
        chrome.scripting.getRegisteredContentScripts(),
      ),
    )
    .not.toHaveLength(0);
  await page.reload();
  const manifest = await extension.worker.evaluate(() =>
    chrome.runtime.getManifest(),
  );
  expect(manifest.optional_host_permissions).toEqual([
    "https://*/*",
    "http://*/*",
  ]);
  expect(manifest.permissions).toEqual(["activeTab", "scripting", "storage"]);
  const other = await context.newPage();
  await other.goto("http://localhost:4173/news");
  await expect(other.locator("flexible-layout-editor")).toHaveCount(0);
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extension.id}/options.html`);
  const result = await options.evaluate(async () => {
    const read = await chrome.runtime.sendMessage({ type: "GET_STATE" });
    const state = read.value;
    const rule = {
      id: "conflict-test",
      scope: {
        kind: "page",
        origin: "http://127.0.0.1:4173",
        pathname: "/news",
      },
      locator: {
        selectors: ["#promo"],
        tagName: "div",
        parentTagName: "aside",
        parentLayout: "block",
      },
      declarations: [{ property: "display", value: "none" }],
      revision: 0,
      enabled: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    return await Promise.all([
      chrome.runtime.sendMessage({
        type: "COMMIT",
        baseRevision: state.revision,
        change: { before: [], after: [rule] },
      }),
      chrome.runtime.sendMessage({
        type: "COMMIT",
        baseRevision: state.revision,
        change: { before: [], after: [{ ...rule, id: "other-conflict-test" }] },
      }),
    ]);
  });
  expect(result.filter((r) => r.ok)).toHaveLength(1);
  expect(result.find((r) => !r.ok).error).toContain("別のタブ");
  const state = await getState(extension.worker);
  expect(state.rules).toHaveLength(1);
  expect(JSON.stringify(state)).not.toContain("入力値は保存しない");
  await expect(page.locator("#promo")).toBeHidden();
});

test("drag commit, pointercancel and failed CSS/storage rollback", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  let h = await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
  await page.mouse.move(h!.x + 5, h!.y + 5);
  await page.mouse.down();
  await page.mouse.move(h!.x + 85, h!.y + 5, { steps: 10 });
  await page.mouse.up();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await expect
    .poll(async () => (await getState(extension.worker)).rules.length)
    .toBe(1);
  h = await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
  await page.mouse.move(h!.x + 5, h!.y + 5);
  await page.mouse.down();
  await page.mouse.move(h!.x + 55, h!.y + 5, { steps: 5 });
  await page
    .getByRole("button", { name: "横幅をドラッグ", exact: true })
    .dispatchEvent("pointercancel");
  await page.mouse.up();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await pick(page, "#inline-important");
  await resize(page, 400);
  await expect.poll(() => width(page, "#inline-important")).toBe(300);
  await expect(page.getByRole("status")).toContainText(
    "指定した寸法になりませんでした",
  );
  await page.locator("#tall-content").click({ position: { x: 5, y: 5 } });
  await resize(page, 30, "高さ");
  await expect(page.getByRole("status")).toContainText("内容がはみ出す");
  expect((await getState(extension.worker)).rules.length).toBe(1);
  await extension.worker.evaluate(() => {
    const w = globalThis as typeof globalThis & {
      originalSet?: typeof chrome.storage.local.set;
    };
    w.originalSet = chrome.storage.local.set;
    chrome.storage.local.set = async () => {
      throw new Error("保存容量テスト: quota exceeded");
    };
  });
  await pick(page, "#news-sidebar");
  await resize(page, 350);
  await expect(page.getByRole("status")).toContainText("quota exceeded");
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  expect((await getState(extension.worker)).rules.length).toBe(1);
  await extension.worker.evaluate(() => {
    const w = globalThis as typeof globalThis & {
      originalSet?: typeof chrome.storage.local.set;
    };
    chrome.storage.local.set = w.originalSet!;
  });
  await resize(page, 340);
  await expect.poll(() => width(page, "#news-sidebar")).toBe(340);
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/editor.png" });
});

test("drag reorder, scoped precedence, rule rebind, reset and options management", async ({
  page,
  extension,
  context,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#tile-a");
  const handle = await readyHandle(page, "並び替えをドラッグ", "#tile-a");
  const target = await page.locator("#tile-c").boundingBox();
  await page.mouse.move(handle!.x + 10, handle!.y + 10);
  await page.mouse.down();
  await page.mouse.move(target!.x + target!.width - 15, target!.y + 20, {
    steps: 10,
  });
  await page.mouse.up();
  await expect(page.locator("#tile-a")).toHaveCSS("order", "2");
  await pick(page, "#news-sidebar");
  await page
    .getByRole("combobox", { name: "変更の保存範囲" })
    .selectOption("origin");
  await resize(page, 300);
  await expect.poll(() => width(page, "#news-sidebar")).toBe(300);
  await page
    .getByRole("combobox", { name: "変更の保存範囲" })
    .selectOption("page");
  await resize(page, 330);
  await expect.poll(() => width(page, "#news-sidebar")).toBe(330);
  await page.getByRole("button", { name: "保存済み", exact: true }).click();
  const pageRule = page
    .locator(".rule")
    .filter({ hasText: "#news-sidebar" })
    .filter({ hasText: "ページ ·" });
  await pageRule.getByRole("button", { name: "解除", exact: true }).click();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(300);
  await page.evaluate(() => {
    document.querySelector("#news-sidebar")!.id = "replacement-sidebar";
  });
  const siteRule = page.locator(".rule").filter({ hasText: "#news-sidebar" });
  await siteRule.getByRole("button", { name: "再選択", exact: true }).click();
  await pick(page, "#replacement-sidebar");
  await page
    .getByRole("button", { name: "この対象に結び直す", exact: true })
    .click();
  await expect.poll(() => width(page, "#replacement-sidebar")).toBe(300);
  await page.getByRole("button", { name: "完了", exact: true }).click();
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extension.id}/options.html`);
  await expect(
    options.getByText("#replacement-sidebar", { exact: true }),
  ).toBeVisible();
  const scopeControl = options.getByRole("combobox", {
    name: "#replacement-sidebar の保存範囲",
    exact: true,
  });
  await scopeControl.selectOption("page");
  await options.getByRole("textbox", { name: "適用するパス" }).fill("/news");
  await options
    .getByRole("button", { name: "ページに変更する", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await getState(extension.worker)).rules.find(
          (r) => r.locator.selectors[0] === "#replacement-sidebar",
        )?.scope.kind,
    )
    .toBe("page");
  await scopeControl.selectOption("path-prefix");
  await options
    .getByRole("button", { name: "パス配下に変更する", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await getState(extension.worker)).rules.find(
          (r) => r.locator.selectors[0] === "#replacement-sidebar",
        )?.scope.kind,
    )
    .toBe("path-prefix");
  await options
    .getByRole("button", { name: "このサイトを一時停止", exact: true })
    .click();
  await expect(
    options.getByRole("button", { name: "このサイトを再開", exact: true }),
  ).toBeVisible();
  await options.screenshot({ path: "artifacts/options.png" });
  await page.bringToFront();
  await openEditor(page, extension.worker);
  await page.getByRole("button", { name: "保存済み", exact: true }).click();
  await page
    .getByRole("button", { name: "このページの変更をリセット", exact: true })
    .click();
  await page.getByRole("button", { name: /件を削除する/ }).click();
  await expect
    .poll(async () => (await getState(extension.worker)).rules.length)
    .toBe(0);
});

test("AC-10: restore after browser restart, local performance and no outbound requests", async ({
  page,
  extension,
  context,
}) => {
  const requests: string[] = [];
  context.on("request", (r) => {
    if (
      !r.url().startsWith("http://127.0.0.1:4173/") &&
      !r.url().startsWith("chrome-extension://")
    )
      requests.push(r.url());
  });
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  await resize(page, 320);
  await expect
    .poll(async () => (await getState(extension.worker)).rules.length)
    .toBe(1);
  await context.close();
  const restarted = await launchExtension(extension.profile, extension.path);
  try {
    const w =
      restarted.serviceWorkers()[0] ??
      (await restarted.waitForEvent("serviceworker"));
    await expect
      .poll(() =>
        w.evaluate(() => chrome.scripting.getRegisteredContentScripts()),
      )
      .not.toHaveLength(0);
    const p = await restarted.newPage();
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      await p.goto("http://127.0.0.1:4173/news");
      await expect.poll(() => width(p, "#news-sidebar")).toBe(320);
      times.push(Math.round(performance.now() - start));
    }
    await mkdir("artifacts", { recursive: true });
    await writeFile(
      "artifacts/performance.json",
      JSON.stringify(
        {
          measuredAt: new Date().toISOString(),
          browser: restarted.browser()?.version(),
          fixture: "http://127.0.0.1:4173/news",
          scope:
            "local fixture navigation through restored 320px; includes Playwright round trips, not drag FPS or internet latency",
          coldRestartRestoreMs: times[0],
          repeatNavigationRestoreMs: times.slice(1),
          externalRequestsBeforeRestart: requests,
        },
        null,
        2,
      ),
    );
    expect(requests).toEqual([]);
  } finally {
    await restarted.close();
  }
});

test("popup UI starts the editor through the real service worker", async ({
  page,
  context,
  extension,
}) => {
  const tab = await extension.worker.evaluate(async () =>
    (await chrome.tabs.query({ url: "http://127.0.0.1/*" })).at(-1)!,
  );
  const popup = await context.newPage();
  await popup.addInitScript(
    ({ id, url }) => {
      Object.defineProperty(chrome.tabs, "query", {
        value: async () => [{ id, url }],
      });
    },
    { id: tab.id!, url: tab.url! },
  );
  await popup.goto(`chrome-extension://${extension.id}/popup.html`);
  await expect(
    popup.getByRole("button", { name: "レイアウトを編集" }),
  ).toBeEnabled();
  await expect(
    popup.getByRole("button", { name: "自動適用は許可済み" }),
  ).toBeDisabled();
  await popup.setViewportSize({ width: 344, height: 580 });
  await popup.screenshot({ path: "artifacts/popup.png" });
  await popup.getByRole("button", { name: "レイアウトを編集" }).click();
  await page.bringToFront();
  await expect(
    page.getByRole("toolbar", { name: "レイアウト編集" }),
  ).toBeVisible();
});
