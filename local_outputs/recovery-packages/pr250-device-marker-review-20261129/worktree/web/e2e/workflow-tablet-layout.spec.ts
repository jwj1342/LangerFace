import { PHONE_UA, TABLET_UA, DESKTOP_UA } from "./support/deviceIdentity";
import { expect, test } from "@playwright/test";

test("tablet touch layouts combine controls in one scroller and retain nodes across rotation and automatic resizing", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 820, height: 1180 }, hasTouch: true, userAgent: TABLET_UA });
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
    await expect(root).toHaveAttribute("data-workflow-layout", "tablet");
    await expect(pane.locator(":scope > .sidebar")).toHaveCount(2);
    await expect(page.locator("#reviewerName")).toHaveValue("布局验收");
    await expect(page.locator("#canvas")).toHaveAttribute("data-layout-retained", "true");
    await page.setViewportSize({ width: 430, height: 768 });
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
    const context = await browser.newContext({ baseURL, viewport: phone ? { width: 390, height: 844 } : { width: 1920, height: 900 }, hasTouch: true, userAgent: phone ? PHONE_UA : DESKTOP_UA });
    const page = await context.newPage();
    await page.addInitScript(() => Object.defineProperty(screen.orientation, "type", {
      configurable:true,get:()=>Reflect.get(window,"testPhysicalOrientation") || (innerWidth>innerHeight?"landscape-primary":"portrait-primary"),
    }));
    try {
      await page.addInitScript(() => localStorage.setItem("langerface.workflow-layout", "tablet"));
      await page.goto("/app/workflow");
      const root = page.locator(".workflow-workbench");
      await expect(root).toHaveAttribute("data-workflow-layout", phone ? "mobile" : "desktop");
      await expect(page.getByRole("combobox", { name: "设备界面" })).toHaveCount(0);
      if (phone) {
        await page.getByRole("button", { name: "皱纹检测", exact: true }).click();
        await expect(page.getByRole("combobox", { name: "设备界面" })).toHaveCount(0);
        for (const viewport of [{width:844,height:1100},{width:1180,height:1400}]) {
          await page.setViewportSize(viewport);
          await expect(root).toHaveAttribute("data-workflow-layout", "mobile");
          await expect(page.locator(".mobile-upload-action")).toBeVisible();
          const stage=await page.locator(".workflow-workbench > .stage").boundingBox();
          const dock=await page.locator(".mobile-workflow-dock").boundingBox();
          const sheet=await page.locator(".workflow-mobile-sheet").boundingBox();
          expect(stage!.x).toBe(0);
          expect(stage!.width).toBe(viewport.width);
          expect(stage!.y+stage!.height).toBeCloseTo(dock!.y,0);
          expect(dock!.y+dock!.height).toBeCloseTo(viewport.height,0);
          expect(sheet!.y+sheet!.height).toBeCloseTo(dock!.y,0);
          await page.screenshot({path:test.info().outputPath(`phone-device-${viewport.width}.png`)});
        }
        await page.getByRole("button", { name: "切口设计", exact: true }).click();
        await page.locator("#reviewerName").fill("Device rotation check");
        await page.locator("#canvas").evaluate(el=>el.setAttribute("data-device-retained","true"));
        await page.evaluate(() => Reflect.set(window,"testPhysicalOrientation","portrait-primary"));
        await page.setViewportSize({width:390,height:300});
        await expect(page.getByRole("alert")).toHaveCount(0);
        await expect(root).not.toHaveAttribute("inert", "");
        await page.evaluate(() => Reflect.deleteProperty(window,"testPhysicalOrientation"));
        await page.setViewportSize({width:844,height:390});
        await expect(page.getByRole("alert")).toContainText("请将手机转为竖屏使用");
        await expect(root).toHaveAttribute("inert", "");
        await expect(page.locator(".mobile-upload-action")).toBeHidden();
        await page.setViewportSize({ width: 390, height: 844 });
        await expect(page.getByRole("alert")).toHaveCount(0);
        await expect(root).not.toHaveAttribute("inert", "");
        await expect(page.locator("#reviewerName")).toHaveValue("Device rotation check");
        await expect(page.locator("#canvas")).toHaveAttribute("data-device-retained","true");
        await expect(root).toHaveAttribute("data-workflow-layout", "mobile");
        await expect(page.locator(".mobile-upload-action")).toBeVisible();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      }
      if (!phone) {
        for (const width of [430,820,1180]) {
          await page.setViewportSize({width,height:844});
          await expect(root).toHaveAttribute("data-workflow-layout","desktop");
          await expect(page.locator(".mobile-workflow-dock")).toHaveCount(0);
          await expect(root.locator(":scope > .sidebar")).toHaveCount(2);
        }
      }
      await expect(page.locator("#reviewerName")).toHaveCount(1);
      await expect(page.locator("#fileInput")).toHaveCount(1);
    } finally { await context.close(); }
  }
});
