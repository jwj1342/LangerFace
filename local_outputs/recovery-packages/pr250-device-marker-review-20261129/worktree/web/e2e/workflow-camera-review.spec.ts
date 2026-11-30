import { PHONE_UA } from "./support/deviceIdentity";
import { expect, test, type Page } from "@playwright/test";
import { installGeneratedCamera, uploadGeneratedPhoto, uploadGeneratedPhotoWithControlledMarkers } from "./support/incisionPhoto";

test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, userAgent: PHONE_UA, isMobile: true });

async function nextCamera(page: Page) {
  await installGeneratedCamera(page);
  await page.evaluate(() => {
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async (constraints: MediaStreamConstraints) => {
      await new Promise(resolve => setTimeout(resolve, 350));
      return get(constraints);
    } });
  });
}
function incisionPixels() {
  const canvas = document.querySelector<HTMLCanvasElement>("#canvas")!;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i+1] > 145 && pixels[i+1] > pixels[i]+45 && pixels[i+2] > 55 && pixels[i] < 130) count++;
  return count;
}

test("reviewed incision survives camera flips, mirroring, failed switch and returning to the same photo", async ({ page }) => {
  test.setTimeout(180000);
  await page.addInitScript(() => {
    window.addEventListener("langerface:incision-state", event => {
      const state = (event as CustomEvent).detail;
      Reflect.set(window, "cameraReviewState", state);
      if (Reflect.get(window, "watchCameraReview") && state.review?.status !== "approved_for_discussion")
        Reflect.get(window, "lostReviews").push({ reason: state.reason, status: state.review?.status });
    });
    window.addEventListener("langerface:live-state", event => Reflect.set(window, "cameraLiveState", (event as CustomEvent).detail));
  });
  await page.addInitScript(() => Object.defineProperty(screen.orientation, "type", {
    configurable: true, get: () => innerWidth > innerHeight ? "landscape-primary" : "portrait-primary",
  }));
  await page.goto("/app/workflow");
  await expect(page.locator(".mobile-upload-action")).toBeEnabled();
  await uploadGeneratedPhotoWithControlledMarkers(page, [{ xRatio: 0.72, yRatio: 0.75, radiusRatio: 0.02, filled: true }], "#fileInput");
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "cameraReviewState")?.workflowTools?.photoReady), { timeout: 45000 }).toBe(true);
  await page.getByRole("button", { name: "切口设计", exact: true }).click();
  await page.locator(".workflow-marker-toggle").click();
  const canvas = page.locator("#canvas");
  await expect(canvas).toHaveAttribute("width", "768");
  await expect.poll(async () => {
    const box = await canvas.boundingBox();
    return page.locator(".main-wrap").evaluate((el, b) => el.clientHeight >= b!.height - 1, box);
  }).toBe(true);
  const box = await canvas.boundingBox();
  await canvas.tap({ position: { x: box!.width * 0.72, y: box!.height * 0.75 } });
  await page.getByRole("button", { name: "识别已放置圆圈内的肿物" }).click();
  await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", /^M /, { timeout: 45000 });
  await page.locator(".workflow-marker-toggle").click();
  await page.locator("#reviewerName").fill("测试医生");
  await page.locator("#saveReviewBtn").click();
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  await page.evaluate(() => { Reflect.set(window, "watchCameraReview", true); Reflect.set(window, "lostReviews", []); });
  const confirmedPath = await page.locator("[data-workflow-candidate]").getAttribute("d");
  await page.setViewportSize({width:852,height:393});
  await expect(page.getByRole("alert")).toContainText("请将手机转为竖屏使用");
  await expect(page.locator(".workflow-workbench")).toHaveAttribute("inert", "");
  await page.setViewportSize({width:393,height:852});
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", confirmedPath!);
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  await expect(page.locator("#reviewerName")).toHaveValue("测试医生");
  expect(await page.evaluate(() => Reflect.get(window,"lostReviews"))).toEqual([]);

  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(page.locator("#saveReviewBtn")).toHaveText("Confirmed");
  await expect(page.locator("#reviewerName")).toHaveValue("测试医生");
  await page.setViewportSize({width:852,height:393});
  await expect(page.getByRole("alert")).toContainText("Please hold your phone in portrait orientation");
  await page.setViewportSize({width:393,height:852});
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("#saveReviewBtn")).toHaveText("Confirmed");
  expect(await page.locator("[data-workflow-candidate]").getAttribute("d")).toBe(confirmedPath);
  expect(await page.evaluate(() => Reflect.get(window, "lostReviews"))).toEqual([]);
  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  await page.getByRole("button", { name: "收起操作面板" }).click();
  await page.getByRole("button", { name: "照片视频导出" }).click();
  await page.getByRole("button", { name: "导出图片", exact: true }).click();
  const saveDialog = page.getByRole("dialog", {name:"保存导出文件"});
  await expect(saveDialog).toBeVisible();
  const download = page.waitForEvent("download");
  await saveDialog.getByRole("link", {name:"浏览器下载"}).click();
  expect((await download).suggestedFilename()).toMatch(/\.png$/);
  await saveDialog.getByRole("button", {name:"关闭",exact:true}).click();
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  expect(await page.evaluate(() => Reflect.get(window, "lostReviews"))).toEqual([]);
  // Hide other line layers so actual green incision pixels can be attributed to the approved candidate.
  const layers = page.locator(".mobile-canvas-layer-controls .mobile-layer-grid");
  await layers.getByRole("button", { name: "皮纹线", exact: true }).click();
  await layers.getByRole("button", { name: "皱纹", exact: true }).click();
  await nextCamera(page);
  await page.locator(".mobile-camera-action").click();
  const assertProjected = async () => {
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "cameraLiveState")?.source?.kind), { timeout: 45000 }).toBe("camera");
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "cameraLiveState")?.incisionOverlay?.loaded)).toBe(true);
    await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
    await expect.poll(() => page.evaluate(incisionPixels), { timeout: 30000 }).toBeGreaterThan(8);
    expect(await page.evaluate(() => Reflect.get(window, "lostReviews"))).toEqual([]);
  };
  await assertProjected();
  for (const facing of ["user", "environment"]) {
    await nextCamera(page);
    await page.getByRole("button", { name: "翻转摄像头", exact: true }).click();
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "cameraLiveState")?.source?.cameraFacing)).toBe(facing);
    await assertProjected();
    await page.getByRole("button", { name: "水平镜像", exact: true }).click();
    await expect(page.getByRole("button", { name: "水平镜像", exact: true })).toHaveAttribute("aria-pressed", "true");
    await assertProjected();
  }
  await page.screenshot({ path: test.info().outputPath("phone-camera-confirmed.png") });
  await page.locator(".mobile-camera-action").click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "cameraLiveState")?.source?.kind)).toBe("image");
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  await expect(page.getByRole("button", { name: "水平镜像", exact: true })).toHaveCount(0);
  await nextCamera(page);
  await page.locator(".mobile-camera-action").click();
  await assertProjected();
  await page.evaluate(() => Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true,
    value: async () => { await new Promise(resolve => setTimeout(resolve, 350)); throw new DOMException("test missing camera", "NotFoundError"); } }));
  await page.getByRole("button", { name: "翻转摄像头", exact: true }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "cameraLiveState")?.source?.kind)).toBe("image");
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  expect(await page.evaluate(() => Reflect.get(window, "lostReviews"))).toEqual([]);
  await page.evaluate(() => Reflect.set(window, "watchCameraReview", false));
  await uploadGeneratedPhoto(page, "single", "#fileInput");
  await expect(page.locator("#saveReviewBtn")).toHaveText("确认");
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "cameraLiveState")?.incisionOverlay?.loaded)).toBe(false);
});
