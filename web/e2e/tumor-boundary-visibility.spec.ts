import { expect, test, type Page } from "@playwright/test";

import { PHONE_UA } from "./support/deviceIdentity";
import { uploadGeneratedPhotoWithControlledMarkers } from "./support/incisionPhoto";

async function recognizeBoundary(page: Page) {
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await uploadGeneratedPhotoWithControlledMarkers(page,
    [{ xRatio: 0.72, yRatio: 0.50, radiusRatio: 0.035 }], "#fileInput");
  await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
  const phone = await page.locator('.workflow-workbench[data-workflow-mobile="true"]').count() > 0;
  if (phone) {
    await page.getByRole("button", { name: "切口设计", exact: true }).click();
  }
  const markerToggle = page.locator(".workflow-marker-toggle").first();
  await markerToggle.click();
  const canvas = page.locator("#canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("workflow canvas has no layout box");
  const position = { x: box.width * 0.72, y: box.height * 0.50 };
  if (phone) {
    await canvas.tap({ position });
    const confirm = page.getByRole("button", { name: "识别已放置圆圈内的肿物" });
    await expect(confirm).toBeEnabled();
    await confirm.tap();
  } else {
    await canvas.click({ position });
  }
  await expect(page.locator("[data-workflow-boundary]")).toHaveAttribute("d", /^M /, { timeout: 45_000 });
  await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", /^M /, { timeout: 45_000 });
}

async function verifyBoundaryToggle(page: Page, selector: string) {
  const toggle = page.locator(selector).getByRole("button", { name: "肿物边界" });
  const boundary = page.locator("[data-workflow-boundary]");
  const halo = page.locator("[data-workflow-boundary-halo]");
  const candidate = page.locator("[data-workflow-candidate]");
  const presentation = await boundary.evaluate((element) => {
    const style = getComputedStyle(element);
    return { stroke: style.stroke, strokeWidth: style.strokeWidth, fill: style.fill };
  });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(boundary).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(boundary).toBeHidden();
  await expect(halo).toBeHidden();
  await expect(candidate).toBeVisible();
  await expect(boundary).toHaveAttribute("d", /^M /);
  await expect(candidate).toHaveAttribute("d", /^M /);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(boundary).toBeVisible();
  await expect(boundary).toHaveAttribute("d", /^M /);
  expect(await boundary.evaluate((element) => {
    const style = getComputedStyle(element);
    return { stroke: style.stroke, strokeWidth: style.strokeWidth, fill: style.fill };
  })).toEqual(presentation);
}

test("desktop lesion boundary visibility preserves the candidate", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await recognizeBoundary(page);
  await verifyBoundaryToggle(page, ".desktop-layer-controls");
  await page.screenshot({ path: testInfo.outputPath("desktop-boundary-visible.png") });
});

test.describe("phone lesion boundary visibility", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, userAgent: PHONE_UA, isMobile: true });

  test("hides and restores the boundary without changing the candidate at 320px", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await recognizeBoundary(page);
    await page.setViewportSize({ width: 320, height: 640 });
    const controls = page.locator(".mobile-canvas-layer-controls");
    const bounds = await controls.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
    expect(bounds!.y + bounds!.height).toBeLessThan((await page.locator(".mobile-workflow-dock").boundingBox())!.y);
    await verifyBoundaryToggle(page, ".mobile-canvas-layer-controls");
    await page.screenshot({ path: testInfo.outputPath("phone-320-boundary-visible.png") });
  });
});
