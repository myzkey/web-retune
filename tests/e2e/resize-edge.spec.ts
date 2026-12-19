import {
  test,
  expect,
  openEditor,
  pick,
  width,
  getState,
  readyHandle,
  approve,
} from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/news");
});

test("green right and bottom borders resize from points away from the central grips", async ({
  page,
  extension,
}) => {
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  for (const [offset, delta, expected] of [
    [60, 40, 280],
    [380, 30, 310],
  ]) {
    await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
    const box = (await page.locator("#news-sidebar").boundingBox())!;
    await page.mouse.move(box.x + box.width - 1, box.y + offset);
    await expect(page.locator('.handle[data-axis="width"]:hover')).toHaveCount(
      1,
    );
    await expect(page.locator('.handle[data-axis="width"]')).toHaveCSS(
      "cursor",
      "ew-resize",
    );
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 1 + delta, box.y + offset, {
      steps: 6,
    });
    await expect.poll(() => width(page, "#news-sidebar")).toBe(expected);
    await page.mouse.up();
    await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
      "aria-busy",
      "false",
    );
  }
  await readyHandle(page, "高さをドラッグ", "#news-sidebar");
  const box = (await page.locator("#news-sidebar").boundingBox())!;
  await page.mouse.move(box.x + 50, box.y + box.height - 1);
  await expect(page.locator('.handle[data-axis="height"]:hover')).toHaveCount(
    1,
  );
  await expect(page.locator('.handle[data-axis="height"]')).toHaveCSS(
    "cursor",
    "ns-resize",
  );
  await page.mouse.down();
  await page.mouse.move(box.x + 50, box.y + box.height + 59, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator("#news-sidebar")).toHaveCSS("height", "520px");
  await expect
    .poll(async () => (await getState(extension.worker)).revision)
    .toBe(3);
  await page.getByRole("button", { name: "元に戻す", exact: true }).click();
  await expect(page.locator("#news-sidebar")).toHaveCSS("height", "460px");
  await expect.poll(() => width(page, "#news-sidebar")).toBe(310);
});

test("a visible border can resize a tall element whose central grip is offscreen", async ({
  page,
  extension,
}) => {
  await page
    .locator("#news-sidebar")
    .evaluate((el) => ((el as HTMLElement).style.height = "2500px"));
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
  const box = (await page.locator("#news-sidebar").boundingBox())!;
  expect(box.y + box.height / 2).toBeGreaterThan(page.viewportSize()!.height);
  const y = Math.max(100, box.y + 80);
  await page.mouse.move(box.x + box.width - 1, y);
  await expect(page.locator('.handle[data-axis="width"]:hover')).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 79, y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  await expect
    .poll(async () => (await getState(extension.worker)).rules.length)
    .toBe(1);
  await expect(page.locator("#news-sidebar")).toHaveCSS("height", "2500px");
  await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
  const resized = (await page.locator("#news-sidebar").boundingBox())!;
  await page.mouse.move(resized.x + resized.width - 1, y);
  await page.mouse.down();
  await page.mouse.move(resized.x + resized.width + 39, y, { steps: 4 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(320);
  expect((await getState(extension.worker)).revision).toBe(1);
  await page.screenshot({ path: "artifacts/editor-border-tall.png" });
});

for (const position of ["absolute", "fixed"] as const) {
  test(`${position} sidebar width can be resized across a full-height border with identity transforms`, async ({
    page,
    extension,
  }) => {
    await page.locator("#news-layout").evaluate((el, position) => {
      el.innerHTML = `<div id="drawer" style="position:fixed;left:24px;top:100px;width:240px;height:1500px;display:flex;flex-direction:column;transform:translateX(0)"><div id="fixed-sidebar" style="position:${position};left:${position === "fixed" ? "24px" : "0"};top:${position === "fixed" ? "100px" : "0"};width:240px;height:1500px;background:#e9ede2"></div></div>`;
    }, position);
    await openEditor(page, extension.worker);
    await pick(page, "#fixed-sidebar");
    await expect(
      page.getByRole("spinbutton", { name: "横幅", exact: true }),
    ).toBeEnabled();
    await expect(
      page.getByRole("spinbutton", { name: "高さ", exact: true }),
    ).toBeDisabled();
    await expect(page.locator('.handle[data-axis="height"]')).toBeHidden();
    await expect(page.locator('.handle[data-axis="both"]')).toBeHidden();
    for (const constraints of [false, true]) {
      if (constraints)
        await page
          .locator("#fixed-sidebar")
          .evaluate((el) => ((el as HTMLElement).style.maxWidth = "240px"));
      await readyHandle(page, "横幅をドラッグ", "#fixed-sidebar");
      const box = (await page.locator("#fixed-sidebar").boundingBox())!;
      await page.mouse.move(box.x + box.width - 1, 200);
      await expect(
        page.locator('.handle[data-axis="width"]:hover'),
      ).toHaveCount(1);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width + 79, 200, { steps: 8 });
      await page.mouse.up();
      if (constraints) {
        await expect.poll(() => width(page, "#fixed-sidebar")).toBe(240);
        await approve(page);
      }
      await expect.poll(() => width(page, "#fixed-sidebar")).toBe(320);
      await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
        "aria-busy",
        "false",
      );
      const state = await getState(extension.worker);
      expect(state.rules[0].declarations).toContainEqual({
        property: "width",
        value: "320px",
      });
      expect(
        state.rules[0].declarations.some((d) => d.property === "flex-basis"),
      ).toBe(false);
      await page.getByRole("button", { name: "元に戻す", exact: true }).click();
      await expect.poll(() => width(page, "#fixed-sidebar")).toBe(240);
    }
    await page.locator("#fixed-sidebar").evaluate((el) => {
      (el as HTMLElement).style.maxWidth = "none";
      (el as HTMLElement).style.left = "1400px";
    });
    await readyHandle(page, "横幅をドラッグ", "#fixed-sidebar");
    const revision = (await getState(extension.worker)).revision;
    await page
      .getByRole("spinbutton", { name: "横幅", exact: true })
      .fill("800");
    await page.getByRole("button", { name: "横幅を適用", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("横スクロール");
    await expect.poll(() => width(page, "#fixed-sidebar")).toBe(240);
    expect((await getState(extension.worker)).revision).toBe(revision);
  });
}

test("column flex width uses width and transformed or grid targets remain disabled", async ({
  page,
  extension,
}) => {
  await page.locator("#news-layout").evaluate((el) => {
    (el as HTMLElement).style.flexDirection = "column";
    (el.querySelector("#news-sidebar") as HTMLElement).style.width = "240px";
  });
  await openEditor(page, extension.worker);
  await pick(page, "#news-sidebar");
  await readyHandle(page, "横幅をドラッグ", "#news-sidebar");
  const box = (await page.locator("#news-sidebar").boundingBox())!;
  await page.mouse.move(box.x + box.width - 1, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width + 39, box.y + 60, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => width(page, "#news-sidebar")).toBe(280);
  await expect(page.locator("flexible-layout-editor")).toHaveAttribute(
    "aria-busy",
    "false",
  );
  expect(
    (await getState(extension.worker)).rules[0].declarations[0].property,
  ).toBe("width");
  await page
    .locator("#news-sidebar")
    .evaluate((el) => ((el as HTMLElement).style.transform = "scale(1.1)"));
  await expect(page.locator('.handle[data-axis="width"]')).toBeHidden();
  await pick(page, "#grid-one");
  await expect(page.locator('.handle[data-axis="width"]')).toBeHidden();
});
