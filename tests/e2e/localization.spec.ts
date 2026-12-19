import { test, expect, openEditor, pick, width, getState } from "./fixtures";
import { mkdir } from "node:fs/promises";

test.describe("English UI and live language switching", () => {
  test.use({ uiLanguage: "en" });
  test("English editor, saved counts, validation and popup labels", async ({
    page,
    context,
    extension,
  }) => {
    await page.goto("http://127.0.0.1:4173/news");
    await openEditor(page, extension.worker, "Layout editor");
    await pick(page, "#news-sidebar");
    await expect(
      page.getByRole("combobox", { name: "Scope of this change" }),
    ).toBeVisible();
    await page
      .getByRole("spinbutton", { name: "Width", exact: true })
      .fill("320");
    await page
      .getByRole("button", { name: "Apply Width", exact: true })
      .click();
    await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
    await expect(
      page.getByRole("button", {
        name: "Drag to resize width and height",
        exact: true,
      }),
    ).toBeVisible();
    await mkdir("artifacts", { recursive: true });
    await page.screenshot({ path: "artifacts/editor-resize-en.png" });
    await page
      .getByRole("spinbutton", { name: "Width", exact: true })
      .fill("20");
    await page
      .getByRole("button", { name: "Apply Width", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      "Enter a size between 24 and 20,000 px.",
    );
    await page
      .getByRole("button", { name: "Saved changes", exact: true })
      .click();
    await expect(page.locator(".rule")).toContainText("Applied");
    await mkdir("artifacts", { recursive: true });
    await page.screenshot({ path: "artifacts/editor-en.png" });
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
    await expect(popup.locator("html")).toHaveAttribute("lang", "en");
    await expect(
      popup.getByRole("button", { name: "Edit layout", exact: true }),
    ).toBeEnabled();
    await expect(popup.getByRole("status")).toHaveText("Saved: 1");
    await expect(
      popup.getByRole("combobox", { name: "Language", exact: true }),
    ).toHaveValue("en");
    await popup.setViewportSize({ width: 344, height: 650 });
    await popup.screenshot({ path: "artifacts/popup-en.png" });
    await popup
      .getByRole("combobox", { name: "Language", exact: true })
      .selectOption("ja");
    await expect(popup.locator("html")).toHaveAttribute("lang", "ja");
    await expect(
      popup.getByRole("button", { name: "レイアウトを編集", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("toolbar", { name: "レイアウト編集" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "幅と高さをドラッグ", exact: true }),
    ).toBeVisible();
    expect((await getState(extension.worker)).rules).toHaveLength(1);
    await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  });
  test("language changes synchronize across options, editor and reloads without changing layout rules", async ({
    page,
    context,
    extension,
  }) => {
    await page.goto("http://127.0.0.1:4173/news");
    await openEditor(page, extension.worker, "Layout editor");
    await pick(page, "#news-sidebar");
    await page
      .getByRole("spinbutton", { name: "Width", exact: true })
      .fill("320");
    await page
      .getByRole("button", { name: "Apply Width", exact: true })
      .click();
    await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    const before = await getState(extension.worker);
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extension.id}/options.html`);
    await expect(options).toHaveTitle("Saved changes · WebRetune");
    await expect(
      options.getByRole("button", { name: "Pause this site", exact: true }),
    ).toBeVisible();
    await expect(
      options.getByRole("combobox", {
        name: "Scope for #news-sidebar",
        exact: true,
      }),
    ).toBeVisible();
    const error = await options.evaluate(
      async () =>
        await chrome.runtime.sendMessage({
          type: "SET_SITE",
          origin: "invalid",
          baseRevision: 0,
          enabled: true,
        }),
    );
    expect(error.error).toBe("The site address is invalid.");
    expect(error.errorKey).toBe("invalidSite");
    await options.screenshot({ path: "artifacts/options-en.png" });
    await options
      .getByRole("combobox", { name: "Language", exact: true })
      .selectOption("ja");
    await expect(options).toHaveTitle("保存した変更 · WebRetune");
    await expect(
      page.getByRole("toolbar", { name: "レイアウト編集" }),
    ).toBeVisible();
    await expect(
      page.getByRole("spinbutton", { name: "横幅", exact: true }),
    ).toHaveValue("320");
    await expect
      .poll(async () => await getState(extension.worker))
      .toEqual(before);
    await options.reload();
    await expect(
      options.getByRole("combobox", { name: "言語", exact: true }),
    ).toHaveValue("ja");
    await options
      .getByRole("combobox", { name: "言語", exact: true })
      .selectOption("en");
    await expect(
      page.getByRole("toolbar", { name: "Layout editor" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Undo", exact: true }),
    ).toBeEnabled();
    await page.bringToFront();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect.poll(() => width(page, "#news-sidebar")).toBe(240);
    await page.getByRole("button", { name: "Redo", exact: true }).click();
    await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await page.reload();
    await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
    await openEditor(page, extension.worker, "Layout editor");
  });
});

test.describe("automatic language", () => {
  test.use({ uiLanguage: "auto" });
  test("uses the Chrome UI language and ships native English and Japanese messages", async ({
    context,
    extension,
  }) => {
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extension.id}/options.html`);
    const pageUiLanguage = await options.evaluate(() =>
      chrome.i18n.getUILanguage(),
    );
    const expected = /^ja(?:[-_]|$)/i.test(pageUiLanguage) ? "ja" : "en";
    await expect(options.locator("html")).toHaveAttribute("lang", expected);
    await expect(options.locator("#language")).toHaveValue("auto");
    const native = await extension.worker.evaluate(() => ({
      manifest: chrome.runtime.getManifest(),
      name: chrome.i18n.getMessage("extensionName"),
      description: chrome.i18n.getMessage("extensionDescription"),
    }));
    expect(native.manifest.default_locale).toBe("en");
    expect(native.name).toBe("WebRetune");
    expect(native.description.length).toBeGreaterThan(20);
    // Service workers and emulated pages can expose different browser locales.
    // The UI must translate a structured worker error in its own locale.
    await extension.worker.evaluate(async () => {
      await chrome.storage.local.set({
        layoutState: { schemaVersion: 99, revision: 0, rules: [], sites: {} },
      });
    });
    await expect(options.getByRole("status")).toContainText(
      expected === "ja"
        ? "保存形式に対応していません"
        : "This saved data format is not supported",
    );
  });
});

test.describe("English by default", () => {
  test.use({ browserLocale: "ja-JP" });
  test("starts in English without a preference and resets open screens to English", async ({
    page,
    context,
    extension,
  }) => {
    await extension.worker.evaluate(async () => {
      await chrome.storage.local.remove("uiLanguage");
    });
    await page.goto("http://127.0.0.1:4173/news");
    await openEditor(page, extension.worker, "Layout editor");
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extension.id}/options.html`);
    expect(await options.evaluate(() => chrome.i18n.getUILanguage())).toMatch(
      /^ja/i,
    );
    await expect(options.locator("html")).toHaveAttribute("lang", "en");
    await expect(options).toHaveTitle("Saved changes · WebRetune");
    await expect(
      options.getByRole("combobox", { name: "Language", exact: true }),
    ).toHaveValue("en");
    await options
      .getByRole("combobox", { name: "Language", exact: true })
      .selectOption("ja");
    await expect(
      page.getByRole("toolbar", { name: "レイアウト編集" }),
    ).toBeVisible();
    await extension.worker.evaluate(async () => {
      await chrome.storage.local.remove("uiLanguage");
    });
    await expect(options.locator("html")).toHaveAttribute("lang", "en");
    await expect(
      page.getByRole("toolbar", { name: "Layout editor" }),
    ).toBeVisible();
    await options.reload();
    await expect(
      options.getByRole("combobox", { name: "Language", exact: true }),
    ).toHaveValue("en");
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
    expect(await popup.evaluate(() => chrome.i18n.getUILanguage())).toMatch(
      /^ja/i,
    );
    await expect(
      popup.getByRole("button", { name: "Edit layout", exact: true }),
    ).toBeEnabled();
    await expect(
      popup.getByRole("combobox", { name: "Language", exact: true }),
    ).toHaveValue("en");
  });
});
