import type { RootState } from "../../src/core/model";
import {
  test as base,
  expect,
  chromium,
  type BrowserContext,
  type Worker,
  type Page,
} from "@playwright/test";
import { mkdtemp, cp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
const locations = new WeakMap<
  BrowserContext,
  { path: string; profile: string }
>();
export async function launchExtension(
  profile: string,
  ext: string,
  browserLocale = "en-US",
) {
  return chromium.launchPersistentContext(profile, {
    channel: "chromium",
    headless: process.env.HEADLESS === "1",
    viewport: { width: 1600, height: 1100 },
    locale: browserLocale,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
}
export const test = base.extend<{
  extension: { worker: Worker; id: string; path: string; profile: string };
  context: BrowserContext;
  uiLanguage: "ja" | "en" | "auto";
  browserLocale: string;
}>({
  uiLanguage: ["ja", { option: true }],
  browserLocale: ["en-US", { option: true }],
  context: async ({ uiLanguage, browserLocale }, use, testInfo) => {
    const dir = await mkdtemp(path.join(tmpdir(), "flexible-layout-e2e-"));
    const ext = path.join(dir, "extension");
    await cp(path.resolve("dist"), ext, { recursive: true });
    // Local test installation only: production dist keeps all host access optional.
    const manifest = JSON.parse(
      await readFile(path.join(ext, "manifest.json"), "utf8"),
    );
    manifest.host_permissions = ["http://127.0.0.1/*"];
    await writeFile(path.join(ext, "manifest.json"), JSON.stringify(manifest));
    const profile = path.join(dir, "profile");
    const context = await launchExtension(profile, ext, browserLocale);
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    await worker.evaluate(async (language) => {
      await chrome.storage.local.set({ uiLanguage: language });
    }, uiLanguage);
    locations.set(context, { path: ext, profile });
    await use(context);
    await context.close();
    await rm(dir, { recursive: true, force: true });
  },
  extension: async ({ context }, use) => {
    const worker =
      context.serviceWorkers()[0] ??
      (await context.waitForEvent("serviceworker"));
    const id = worker.url().split("/")[2];
    await use({ worker, id, ...locations.get(context)! });
  },
});
export { expect };
export async function openEditor(
  page: Page,
  worker: Worker,
  toolbarName = "レイアウト編集",
) {
  await page.bringToFront();
  const result = await worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = tabs[0]!;
    await chrome.scripting.executeScript({
      target: { tabId: tab.id! },
      files: ["content.js"],
    });
    return await chrome.tabs.sendMessage(tab.id!, { type: "EDIT" });
  });
  expect(result.editing).toBe(true);
  await expect(page.getByRole("toolbar", { name: toolbarName })).toBeVisible();
}
export async function pick(page: Page, selector: string) {
  await page.locator(selector).click({ position: { x: 10, y: 10 } });
}
export async function width(page: Page, selector: string) {
  return page
    .locator(selector)
    .evaluate((el) => el.getBoundingClientRect().width);
}
export async function resize(page: Page, value: number, axis = "横幅") {
  await page
    .getByRole("spinbutton", { name: axis, exact: true })
    .fill(String(value));
  await page
    .getByRole("button", { name: `${axis}を適用`, exact: true })
    .click();
  await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
    "aria-busy",
    "false",
  );
}
export async function approve(page: Page) {
  for (const input of await page.getByRole("checkbox").all())
    await input.check();
  await page.getByRole("button", { name: "承認した変更を適用" }).click();
  await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
    "aria-busy",
    "false",
  );
}
export async function getState(worker: Worker) {
  return worker.evaluate(
    async () =>
      ((await chrome.storage.local.get("layoutState")).layoutState as
        RootState | undefined) ?? {
        revision: 0,
        rules: [],
        sites: {},
        schemaVersion: 1,
      },
  );
}

export async function readyHandle(page: Page, name: string, selector: string) {
  const handle = page.getByRole("button", { name, exact: true });
  await expect(handle).toBeVisible();
  // Selection and scrolling update the overlay on the next animation frame.
  // Wait for its actual geometry before using coordinates for a native drag.
  await expect
    .poll(async () => {
      const [target, outline] = await Promise.all([
        page.locator(selector).boundingBox(),
        page
          .locator("flexible-layout-editor .outline:not(.hover)")
          .boundingBox(),
      ]);
      return (
        !!target &&
        !!outline &&
        ["x", "y", "width", "height"].every(
          (key) =>
            Math.abs(
              target[key as keyof typeof target] -
                outline[key as keyof typeof outline],
            ) < 1,
        )
      );
    })
    .toBe(true);
  return (await handle.boundingBox())!;
}
