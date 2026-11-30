import { expect, test } from "@playwright/test";

test("tablet touch layouts combine controls in one scroller and retain nodes across rotation and automatic resizing", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 820, height: 1180 }, hasTouch: true });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => localStorage.setItem("langerface.workflow-layout", "desktop"));
    await page.goto("/app/workflow");
    const root = page.locator(".workflow-workbench");
    const pane = page.getByLabel("平板操作台", { exact: true });
    await expect(root).toHaveAttribute("data-workflow-layout", "tablet");
    await expect(page.getByRole("combobox", { name: "设备界面" })).toHaveCount(0);
    await expect(pane.locator(":scope > .sidebar")).toHaveCount(2);
    await page.locator("#reviewerName").fill("布局验收");
    await page.locator("#canvas").evaluate(node => node.setAttribute("data-layout-retained", "true"));
    for (const viewport of [{ width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 1024, height: 600 }]) {
      await page.setViewportSize(viewport);
      await expect(root).toHaveAttribute("data-workflow-layout", "tablet");
      expect(await pane.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
      await pane.evaluate(el => { el.scrollTop = 0; });
      const stage = page.locator(".workflow-workbench > .stage");
      const before = await stage.boundingBox();
      const sidebar = await pane.boundingBox();
      expect(before!.x).toBeGreaterThanOrEqual(sidebar!.x + sidebar!.width - 1);
      expect(before!.height).toBeLessThanOrEqual(viewport.height);
      await page.locator("#saveReviewBtn").scrollIntoViewIfNeeded();
      await expect(page.locator("#saveReviewBtn")).toBeInViewport();
      expect(await stage.boundingBox()).toEqual(before);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(await page.locator(".main-wrap").evaluate(el => el.clientHeight > 150 && el.clientWidth > 200)).toBe(true);
      await page.screenshot({ path: test.info().outputPath(`tablet-${viewport.width}x${viewport.height}.png`) });
    }
    await page.setViewportSize({ width: 1920, height: 900 });
    await expect(root).toHaveAttribute("data-workflow-layout", "desktop");
    await expect(root.locator(":scope > .sidebar")).toHaveCount(2);
    await expect(page.locator("#reviewerName")).toHaveValue("布局验收");
    await expect(page.locator("#canvas")).toHaveAttribute("data-layout-retained", "true");
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(root).toHaveAttribute("data-workflow-layout", "tablet");
    await expect(page.locator("#reviewerName")).toHaveValue("布局验收");
    await expect(page.locator("#canvas")).toHaveCount(1);
    await page.reload();
    await expect(root).toHaveAttribute("data-workflow-layout", "tablet");
    await expect(page.getByRole("combobox", { name: "设备界面" })).toHaveCount(0);
  } finally { await context.close(); }
});

test("desktop and phone detect automatically and ignore obsolete saved overrides", async ({ browser, baseURL }) => {
  for (const phone of [false, true]) {
    const context = await browser.newContext({ baseURL, viewport: phone ? { width: 390, height: 844 } : { width: 1920, height: 900 }, hasTouch: phone });
    const page = await context.newPage();
    try {
      await page.addInitScript(() => localStorage.setItem("langerface.workflow-layout", "tablet"));
      await page.goto("/app/workflow");
      const root = page.locator(".workflow-workbench");
      await expect(root).toHaveAttribute("data-workflow-layout", phone ? "mobile" : "desktop");
      await expect(page.getByRole("combobox", { name: "设备界面" })).toHaveCount(0);
      if (phone) {
        await page.getByRole("button", { name: "皱纹检测", exact: true }).click();
        await expect(page.getByRole("combobox", { name: "设备界面" })).toHaveCount(0);
        await page.setViewportSize({ width: 820, height: 1180 });
        await expect(root).toHaveAttribute("data-workflow-layout", "tablet");
        await expect(page.getByLabel("平板操作台", { exact: true }).locator(":scope > .sidebar")).toHaveCount(2);
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(root).toHaveAttribute("data-workflow-layout", "mobile");
        await expect(page.locator(".mobile-upload-action")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      await expect(page.locator("#reviewerName")).toHaveCount(1);
      await expect(page.locator("#fileInput")).toHaveCount(1);
    } finally { await context.close(); }
  }
});
