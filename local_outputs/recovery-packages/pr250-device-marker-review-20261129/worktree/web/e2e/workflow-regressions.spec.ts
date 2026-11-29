import { PHONE_UA , DESKTOP_UA } from "./support/deviceIdentity";
import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { installGeneratedCamera, uploadGeneratedPhoto, uploadGeneratedPhotoWithControlledMarkers } from "./support/incisionPhoto";

async function captureReviewState(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener("langerface:live-state", event => {
      Reflect.set(window, "__pr226Live", (event as CustomEvent).detail);
    });
    window.addEventListener("langerface:incision-state", event => {
      Reflect.set(window, "__pr226Incision", (event as CustomEvent).detail);
    });
    window.addEventListener("langerface:marker-run-diagnostic", event => {
      Reflect.set(window, "__generatedPhotoDiagnostic", (event as CustomEvent).detail);
    });
  });
}

test("photo risk policy preserves red opening violations and normal non-opening warnings", () => {
  // Keep both sides of the display contract in CI: updating a photo fixture's
  // expected colour must never remove the sensitive-opening fail-closed checks.
  execFileSync(process.execPath, [fileURLToPath(new URL("../../tools/test_workflow_risk_candidate_display.ts", import.meta.url))],
    { encoding: "utf8", timeout: 30_000 });
});

async function expectActiveOverlay(page: Page, loaded: boolean) {
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Live")?.incisionOverlay?.loaded)).toBe(loaded);
}

test.beforeEach(async ({ page }, info) => {
  if (!process.env.PR226_B_RUN) return;
  const run = JSON.parse(fs.readFileSync(path.join(process.env.PR226_B_RUN, "identity.json"), "utf8"));
  const v035 = info.title.includes("PR226 v035");
  const expected = v035 ? run.v035 : run.ci;
  const baseURL = v035 ? run.v035URL : run.ciURL;
  const identityPath = v035 ? "/__runtime-identity" : "/pr226-identity.html";
  await page.goto(baseURL + identityPath);
  await expect.poll(() => page.evaluate(() => Boolean(Reflect.get(window, "__markerRuntimeProof")))).toBe(true);
  const proof = await page.evaluate(() => Reflect.get(window, "__markerRuntimeProof"));
  expect(proof.identity).toMatchObject(expected);
  expect(proof.browser).toEqual({ profile: expected.profile, implementationVersion: expected.implementationVersion });
  await info.attach("runtime-identity", { body: Buffer.from(JSON.stringify(proof, null, 2)), contentType: "application/json" });
  await captureReviewState(page);
  await page.route(/wrinkle.*\.onnx|\/api\/wrinkle-v10/, route => route.abort("blockedbyclient"));
});

test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus && (info.title.includes("reviewed photo geometry")
    || info.title.includes("warning priority"))) {
    const state = await page.evaluate(() => ({
      incision: Reflect.get(window, "__pr226Incision"),
      diagnostic: Reflect.get(window, "__generatedPhotoDiagnostic"),
      paths: Array.from(document.querySelectorAll("[data-workflow-candidate], [data-workflow-diagnostic-candidate]"),
        element => ({ tag: element.getAttribute("data-workflow-candidate") ? "normal" : "diagnostic", d: element.getAttribute("d") })),
    })).catch(() => ({ unavailable: true }));
    await info.attach("generated-photo-failure-state", { body: Buffer.from(JSON.stringify(state, null, 2)), contentType: "application/json" });
  }
  if (!process.env.PR226_B_RUN) return;
  const state = await page.evaluate(() => ({ live: Reflect.get(window, "__pr226Live"), incision: Reflect.get(window, "__pr226Incision"),
    paths: Array.from(document.querySelectorAll("[data-workflow-candidate], [data-workflow-boundary]"), element => element.getAttribute("d")) })).catch(() => ({ unavailable: true }));
  await info.attach("final-state-and-coordinates", { body: Buffer.from(JSON.stringify(state, null, 2)), contentType: "application/json" });
});

async function approveWorkflowCandidate(page: Page) {
  await page.locator("#reviewerName").fill("E2E research reviewer");
  await page.locator("#saveReviewBtn").click();
  await expectActiveOverlay(page, true);
}

async function preparePr226PhotoCandidate(page: Page) {
  const marker = { xRatio: 0.72, yRatio: 0.50, radiusRatio: 0.035 };
  await uploadGeneratedPhotoWithControlledMarkers(page, [marker], "#fileInput");
  await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.workflowTools?.photoReady),
    { timeout: 45_000 }).toBe(true);
  const canvas = page.locator("#canvas");
  await expect(canvas).toHaveAttribute("width", "768");
  await expect(canvas).toHaveAttribute("height", "768");
  await expect(canvas).not.toHaveClass(/mirror/);
  // Photo decoding changes both aspect ratio and layout; measure only after readiness.
  await canvas.click({ trial: true });
  const box = await canvas.boundingBox();
  if (!box) throw new Error("ready workflow photo has no layout box");
  const point = { x: box.width * 0.72, y: box.height * 0.50 };
  await test.info().attach("photo-click-input", { body: Buffer.from(JSON.stringify({
    source: "single-face.jpg", sourceSize: { width: 768, height: 768 }, box, point,
  }, null, 2)), contentType: "application/json" });
  if (await page.locator('[data-workflow-mobile="true"]').count() > 0
    && !await page.locator('[data-mobile-panel-slot="incision"]').isVisible()) {
    await page.getByRole("button", { name: "切口设计", exact: true }).click();
  }
  const markerButton = page.getByTitle("点击照片中的受控黑色标记并识别边界");
  await markerButton.click();
  await expect(markerButton).toHaveAttribute("aria-pressed", "true");
  const mobile = await page.locator('[data-workflow-mobile="true"]').count() > 0;
  if (mobile) await page.getByRole("button", { name: "收起操作面板" }).click();
  if (mobile) await canvas.tap({ position: point });
  else await canvas.click({ position: point });
  if (mobile) {
    await page.getByRole("button", { name: "切口设计", exact: true }).click();
    await page.getByRole("button", { name: "识别已放置圆圈内的肿物" }).click();
  }
  await expect(page.locator("#workflowStageStatus")).toContainText("候选已生成并等待审阅", { timeout: 45_000 });
  if (mobile) await markerButton.click();
}

async function prepareControlledMarkerCandidateAt(
  page: Page,
  point: { xRatio: number; yRatio: number },
  kind: "cutaneous" | "subcutaneous" = "cutaneous",
) {
  await uploadGeneratedPhotoWithControlledMarkers(page, [{ ...point, radiusRatio: 0.035 }], "#fileInput");
  await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.workflowTools?.photoReady),
    { timeout: 45_000 }).toBe(true);
  await page.locator("#tumorKind").selectOption(kind);
  if (await page.locator('[data-workflow-mobile="true"]').count() > 0
    && !await page.locator('[data-mobile-panel-slot="incision"]').isVisible()) {
    await page.getByRole("button", { name: "切口设计", exact: true }).click();
  }
  const markerButton = page.getByTitle("点击照片中的受控黑色标记并识别边界");
  await markerButton.click();
  await expect(markerButton).toHaveAttribute("aria-pressed", "true");
  await clickWorkflowCanvasRatio(page, point.xRatio, point.yRatio);
  await expect(page.locator("#workflowStageStatus")).toContainText("候选已生成并等待审阅", { timeout: 45_000 });
}

test("simplified workflow keeps one confirmed current record and removes candidate-library actions", async ({ page }) => {
  test.setTimeout(120_000);
  await captureReviewState(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await preparePr226PhotoCandidate(page);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType), { timeout: 45_000 }).toContain("梭形");
  await approveWorkflowCandidate(page);
  await expectActiveOverlay(page, true);
  await expect(page.locator("#saveReviewBtn")).toBeDisabled();
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  await expect(page.locator("#candidateList, #savedCount, #clearSavedBtn, [data-candidate-review-toggle]")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.savedCount)).toBe(1);
});

for (const mobile of [false, true]) {
  test.describe(`simplified workflow ${mobile ? "mobile" : "desktop"}`, () => {
    test.use({ viewport: mobile ? { width: 390, height: 844 } : { width: 1600, height: 1000 }, hasTouch: mobile, userAgent: mobile ? PHONE_UA : DESKTOP_UA, isMobile: mobile });
    test("does not save or restore drafts and omits retired controls", async ({ page }) => {
      test.setTimeout(150_000);
      await captureReviewState(page);
      await page.goto("/app/workflow");
      await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
      const draftBefore = await page.evaluate(() => sessionStorage.getItem("langerface:workflow-draft:v1"));
      await preparePr226PhotoCandidate(page);
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType), { timeout: 45_000 }).toContain("梭形");
      await expect.poll(() => page.evaluate(() => {
        const candidate = Reflect.get(window, "__pr226Incision")?.candidate;
        return candidate?.lengthMm / candidate?.widthMm;
      })).toBeCloseTo(3, 8);
      await expect(page.locator("[data-workflow-center]")).toBeVisible();
      await expect(page.locator("[data-workflow-incision-center]")).toBeVisible();
      await approveWorkflowCandidate(page);
      // Wait past the retired 300ms save debounce; no image or incision draft is written.
      await page.waitForTimeout(500);
      expect(await page.evaluate(() => sessionStorage.getItem("langerface:workflow-draft:v1"))).toBe(draftBefore);
      await page.reload();
      await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
      await expect(page.getByRole("button", { name: /恢复草稿|清除草稿/ })).toHaveCount(0);
      await expect(page.locator("#tumorAuthor, #marginMm, #ellipseRatio, #candidateType, #candidateLength")).toHaveCount(0);
      await expectActiveOverlay(page, false);
      await expect(page.locator("#savedCount, #candidateList")).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.candidate ?? null)).toBeNull();
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.workflowTools?.photoReady)).toBe(false);
    });
  });
}

test("PR226 v035 reviewed original generates and activates a fresh incision", async ({ page }, info) => {
  test.skip(!process.env.PR226_B_RUN, "The original-photo chain runs only in the explicitly authorized B batch.");
  test.setTimeout(150_000);
  const run = JSON.parse(fs.readFileSync(path.join(process.env.PR226_B_RUN!, "identity.json"), "utf8"));
  const sample = run.originalSample ?? JSON.parse(fs.readFileSync(
    new URL("../../tools/fixtures/controlled_marker_browser_samples.local.json", import.meta.url), "utf8",
  )).find((value: any) => value.id === "15-dark-skin-holdout-chin");
  const original = path.join(run.sampleDirectory, sample.fileName);
  expect(createHash("sha256").update(fs.readFileSync(original)).digest("hex").toUpperCase()).toBe(sample.sourceHash);
  const diagnostics: any[] = [];
  page.on("console", message => {
    const prefix = "[LangerFace] controlled marker profile result ";
    if (message.text().startsWith(prefix)) diagnostics.push(JSON.parse(message.text().slice(prefix.length)));
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(run.v035URL + "/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await page.locator("#fileInput").setInputFiles(original);
  await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.workflowTools?.photoReady),
    { timeout: 45_000 }).toBe(true);
  await expect(page.locator("#canvas")).not.toHaveClass(/mirror/);
  await page.getByTitle("点击照片中的受控黑色标记并识别边界").click();
  await page.locator("#canvas").click({ trial: true });
  const point = await page.locator("#canvas").evaluate((canvas: HTMLCanvasElement, input: any) => {
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(canvas.width, canvas.height) / input.sourceSize;
    return { x: ((canvas.width - input.sourceSize * scale) / 2 + input.seed.x * scale) / canvas.width * rect.width,
      y: ((canvas.height - input.sourceSize * scale) / 2 + input.seed.y * scale) / canvas.height * rect.height };
  }, sample);
  await page.locator("#canvas").click({ position: point });
  await expect.poll(() => diagnostics.at(-1), { timeout: 60_000 }).toMatchObject({
    profile: "small-lesion-boundary-candidate", version: run.v035.implementationVersion, result: { ok: true },
  });
  await info.attach("original-detection", { body: Buffer.from(JSON.stringify({ sample, point, diagnostics }, null, 2)), contentType: "application/json" });
  expect(Math.hypot(diagnostics.at(-1).seed.x - sample.seed.x, diagnostics.at(-1).seed.y - sample.seed.y)).toBeLessThanOrEqual(1);
  await expect(page.locator("#workflowStageStatus")).toContainText("候选已生成并等待审阅", { timeout: 60_000 });
  expect(diagnostics.some(value => value.profile === "small-lesion-boundary-candidate" && value.version === run.v035.implementationVersion)).toBe(true);
  const metrics = await page.locator("[data-workflow-boundary]").evaluate((element: SVGGeometryElement, input: any) => {
    const canvas = document.querySelector<HTMLCanvasElement>("#canvas")!;
    const rect = canvas.getBoundingClientRect();
    const scale = Math.min(canvas.width, canvas.height) / input.sourceSize;
    const left = (canvas.width - input.sourceSize * scale) / 2;
    const top = (canvas.height - input.sourceSize * scale) / 2;
    const ctm = element.getScreenCTM();
    if (!ctm) throw new Error("boundary transform unavailable");
    const inverse = ctm.inverse();
    const toSource = (point: DOMPoint) => ({
      x: ((point.x - rect.left) / rect.width * canvas.width - left) / scale,
      y: ((point.y - rect.top) / rect.height * canvas.height - top) / scale,
    });
    const box = element.getBBox();
    const corners = [[box.x, box.y], [box.x + box.width, box.y], [box.x, box.y + box.height], [box.x + box.width, box.y + box.height]]
      .map(([x, y]) => toSource(new DOMPoint(x, y).matrixTransform(ctm)));
    const polygon: { x: number; y: number }[] | undefined = input.truthBoundary;
    const truth = input.truth;
    const cosine = Math.cos(truth?.rotationRad ?? 0), sine = Math.sin(truth?.rotationRad ?? 0);
    const extentX = truth ? Math.hypot(truth.radiusX * cosine, truth.radiusY * sine) : 0;
    const extentY = truth ? Math.hypot(truth.radiusX * sine, truth.radiusY * cosine) : 0;
    const truthBounds = polygon ? {
      left: Math.min(...polygon.map(p => p.x)), right: Math.max(...polygon.map(p => p.x)),
      top: Math.min(...polygon.map(p => p.y)), bottom: Math.max(...polygon.map(p => p.y)),
    } : { left: truth.centerX - extentX, right: truth.centerX + extentX,
      top: truth.centerY - extentY, bottom: truth.centerY + extentY };
    function polygonContains(poly: { x: number; y: number }[], x: number, y: number) {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const a = poly[i], b = poly[j];
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
      }
      return inside;
    }
    const bounds = {
      left: Math.max(0, Math.floor(Math.min(truthBounds.left, ...corners.map(p => p.x), ...(input.baselineBoundary ?? []).map((p: any) => p.x)) - 4)),
      right: Math.min(input.sourceSize - 1, Math.ceil(Math.max(truthBounds.right, ...corners.map(p => p.x), ...(input.baselineBoundary ?? []).map((p: any) => p.x)) + 4)),
      top: Math.max(0, Math.floor(Math.min(truthBounds.top, ...corners.map(p => p.y), ...(input.baselineBoundary ?? []).map((p: any) => p.y)) - 4)),
      bottom: Math.min(input.sourceSize - 1, Math.ceil(Math.max(truthBounds.bottom, ...corners.map(p => p.y), ...(input.baselineBoundary ?? []).map((p: any) => p.y)) + 4)),
    };
    let intersection = 0, union = 0, prediction = 0, expected = 0;
    let upperExpected = 0, upperHit = 0, baselinePrediction = 0, baselineHit = 0;
    for (let y = bounds.top; y <= bounds.bottom; y += 1) for (let x = bounds.left; x <= bounds.right; x += 1) {
      const point = new DOMPoint(rect.left + (left + (x + 0.5) * scale) / canvas.width * rect.width,
        rect.top + (top + (y + 0.5) * scale) / canvas.height * rect.height).matrixTransform(inverse);
      const predicted = element.isPointInFill(point);
      const dx = x + 0.5 - (truth?.centerX ?? 0), dy = y + 0.5 - (truth?.centerY ?? 0);
      const actual = polygon ? polygonContains(polygon, x + 0.5, y + 0.5)
        : ((dx * cosine + dy * sine) / truth.radiusX) ** 2 + ((-dx * sine + dy * cosine) / truth.radiusY) ** 2 <= 1;
      if (predicted) prediction += 1;
      if (actual) expected += 1;
      if (predicted && actual) intersection += 1;
      if (predicted || actual) union += 1;
      if (actual && input.upperLeftRegion && x + 0.5 < input.upperLeftRegion.xLessThan && y + 0.5 < input.upperLeftRegion.yLessThan) {
        upperExpected += 1;
        if (predicted) upperHit += 1;
      }
      if (input.baselineBoundary && polygonContains(input.baselineBoundary, x + 0.5, y + 0.5)) {
        baselinePrediction += 1;
        if (actual) baselineHit += 1;
      }
    }
    const center = toSource(new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(ctm));
    return { bounds, centerErrorPx: Math.hypot(center.x - (truthBounds.left + truthBounds.right) / 2,
      center.y - (truthBounds.top + truthBounds.bottom) / 2),
      upperLeftCoverage: upperHit / Math.max(1, upperExpected), baselinePrecision: baselineHit / Math.max(1, baselinePrediction),
      iou: intersection / Math.max(1, union), coverage: intersection / Math.max(1, expected), precision: intersection / Math.max(1, prediction) };
  }, sample);
  await info.attach("original-boundary-metrics", { body: Buffer.from(JSON.stringify(metrics, null, 2)), contentType: "application/json" });
  // Keep the existing reviewed-original thresholds; this is engineering truth.
  expect(metrics.centerErrorPx).toBeLessThanOrEqual(5);
  expect(metrics.iou).toBeGreaterThanOrEqual(0.8);
  expect(metrics.coverage).toBeGreaterThanOrEqual(0.84);
  expect(metrics.precision).toBeGreaterThanOrEqual(0.84);
  if (sample.truthBoundary) {
    expect(metrics.upperLeftCoverage).toBeGreaterThanOrEqual(0.90);
    expect(metrics.precision).toBeGreaterThanOrEqual(metrics.baselinePrecision);
  }
  const candidate = page.locator("[data-workflow-candidate]");
  const before = await candidate.getAttribute("d");
  expect(before).toMatch(/^M /);
  await approveWorkflowCandidate(page);
  await expect(candidate).toHaveAttribute("d", before!);
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  await page.screenshot({ path: info.outputPath("original-approved-overlay.png"), fullPage: true });
  await info.attach("original-source-and-diagnostics", { body: Buffer.from(JSON.stringify({ sourceHash: sample.sourceHash,
    seed: sample.seed, click: point, diagnostics, metrics, candidate: before }, null, 2)), contentType: "application/json" });
});

test("PR226 v035 simplified workflow keeps an approved incision active in the camera stream", async ({ page }) => {
  test.setTimeout(120_000);
  await captureReviewState(page);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await preparePr226PhotoCandidate(page);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType),
    { timeout: 45_000 }).toContain("梭形");
  await approveWorkflowCandidate(page);
  await installGeneratedCamera(page);
  await page.locator("#camBtn").click();
  await expect(page.locator("#livePill")).toContainText("实时摄像头", { timeout: 60_000 });
  await expectActiveOverlay(page, true);
  await expect.poll(() => page.locator("#video").evaluate((video: HTMLVideoElement) => ({
    hasStream: video.srcObject instanceof MediaStream,
    liveTracks: video.srcObject instanceof MediaStream
      ? video.srcObject.getVideoTracks().filter((track) => track.readyState === "live").length
      : 0,
    currentTime: video.currentTime,
  })), { timeout: 60_000 }).toMatchObject({ hasStream: true, liveTracks: 1 });
});

async function clickWorkflowCanvasRatio(page: Page, xRatio: number, yRatio: number) {
  const canvas = page.locator("#canvas");
  const box = await canvas.boundingBox();
  if (!box) throw new Error("workflow canvas has no layout box");
  await canvas.click({ position: { x: box.width * xRatio, y: box.height * yRatio } });
}

async function workflowBoundaryBox(page: Page) {
  return page.locator("[data-workflow-boundary]").evaluate((path: SVGGraphicsElement) => {
    const box = path.getBBox();
    return { width: box.width, height: box.height };
  });
}

async function setWorkflowDiameter(page: Page, value: number) {
  await page.locator("#diameterMm").evaluate((input: HTMLInputElement, nextValue: number) => {
    input.value = String(nextValue);
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: String(nextValue) }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    input.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  }, value);
}

function reportWorkflowStage(stage: string) {
  console.log(`[workflow-regression-stage] ${stage}`);
}

test("workflow prefetches wrinkle weights before photo upload without starting inference", async ({ page }) => {
  test.setTimeout(120_000);
  const yoloModelRequests: string[] = [];
  const wrinkleWorkers: string[] = [];
  page.on("worker", (worker) => {
    if (worker.url().includes("liveWrinklePipeline")) wrinkleWorkers.push(worker.url());
  });
  await page.route(/wrinkle-yolov8s-seg-640\.onnx\.part0[0-3]$/, async (route) => {
    yoloModelRequests.push(new URL(route.request().url()).pathname.split("/").pop()!);
    await route.fulfill({ body: Buffer.from([1, 2, 3]), contentType: "application/octet-stream" });
  });

  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await expect.poll(() => page.evaluate(async () => {
    const name = (await caches.keys()).find((key) => key.startsWith("langerface-yolo-wrinkle-"));
    return name ? (await (await caches.open(name)).keys()).length : 0;
  })).toBe(4);
  const expectedParts = [0, 1, 2, 3].map((index) => `wrinkle-yolov8s-seg-640.onnx.part0${index}`);
  expect([...yoloModelRequests].sort()).toEqual(expectedParts);

  for (let uploadIndex = 0; uploadIndex < 3; uploadIndex += 1) {
    await uploadGeneratedPhoto(page, "single", "#fileInput");
    await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
    await expect(page.locator("#wrinkleStatus")).toHaveText("等待手动检测", { timeout: 45_000 });
    await expect(page.locator("#wrinkleDetectBtn")).toBeEnabled();
    await expect(page.locator("#wrinkleSummary")).toHaveText("");
    await expect(page.locator("#wrinkleSummary")).toBeHidden();
  }

  // This exceeds the removed delay + idle timeout, proving that an old photo
  // cannot revive a hidden YOLO job after the third replacement.
  await page.waitForTimeout(6_000);
  await expect(page.locator("#wrinkleStatus")).toHaveText("等待手动检测");
  await expect(page.locator("#workflowStageStatus")).toBeHidden();
  expect([...yoloModelRequests].sort()).toEqual(expectedParts);
  expect(wrinkleWorkers).toEqual([]);
});

test("workflow keeps reviewed photo geometry stable and reprojects read-only focus views", async ({ page }) => {
  await captureReviewState(page);
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await prepareControlledMarkerCandidateAt(page, { xRatio: 0.72, yRatio: 0.50 });
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType), { timeout: 45_000 }).toContain("梭形");
  const boundary = page.locator("[data-workflow-boundary]");
  const candidate = page.locator("[data-workflow-candidate]");
  const lesionCenter = page.locator("[data-workflow-center]");
  const incisionCenter = page.locator("[data-workflow-incision-center]");
  await expect.poll(() => boundary.getAttribute("d")).toMatch(/^M /);
  await expect.poll(() => candidate.getAttribute("d")).toMatch(/^M /);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.candidate?.guardrailsPassed)).toBe(false);
  await expect(page.locator("[data-workflow-diagnostic-candidate]")).toHaveAttribute("d", "");
  await expect(lesionCenter).toBeVisible();
  await expect(incisionCenter).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const current = Reflect.get(window, "__pr226Incision")?.candidate;
    return current?.lengthMm / current?.widthMm;
  })).toBeCloseTo(3, 8);
  // The captured fixture warns about a free margin, not an eye/mouth/nostril
  // opening intersection. A warning remains visible without becoming a red gate.
  await expect(candidate).toHaveCSS("stroke", "rgb(103, 232, 249)");
  await expect(candidate).toHaveCSS("stroke-dasharray", "none");
  const readPhotoPaint = () => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#canvas")!;
    const viewport = canvas.closest(".main-wrap")!.getBoundingClientRect();
    const zoom = Number(getComputedStyle(canvas).getPropertyValue("--img-zoom")) || 1;
    const photoWidth = Math.round(Math.min(viewport.width / canvas.width, viewport.height / canvas.height) * canvas.width) * zoom;
    const boundary = document.querySelector<SVGPathElement>("[data-workflow-boundary]")!.getBBox();
    const width = parseFloat(getComputedStyle(document.querySelector("[data-workflow-candidate]")!).strokeWidth);
    return { photoWidth, width, expectedWidth: 0.95,
      sizeLimit: 0.06 * Math.min(boundary.width, boundary.height) };
  });
  const expectPhotoPaint = async () => {
    // Photo outlines use the reviewed screen-space width, independent of zoom.
    // Read the rendered CSS rather than importing the production paint helper.
    await expect.poll(async () => {
      const paint = await readPhotoPaint();
      return Math.abs(paint.width - paint.expectedWidth);
    }).toBeLessThan(0.0001);
    const paint = await readPhotoPaint();
    expect(paint.width).toBeGreaterThan(0);
    expect(paint.sizeLimit).toBeGreaterThan(paint.expectedWidth);
    return paint;
  };
  const initialPaint = await expectPhotoPaint();
  const boundaryBeforeReview = await boundary.getAttribute("d");
  const candidateBeforeReview = await candidate.getAttribute("d");

  await page.locator("#saveReviewBtn").click();
  await expect.poll(() => boundary.getAttribute("d")).toBe(boundaryBeforeReview);
  await expect.poll(() => candidate.getAttribute("d")).toBe(candidateBeforeReview);

  await page.locator("#reviewerName").fill("E2E clinician");
  await page.locator("#saveReviewBtn").click();
  await expect(page.locator("#workflowStageStatus")).toContainText("候选已确认并显示在当前画布上", { timeout: 45_000 });
  await expect.poll(() => boundary.getAttribute("d")).toBe(boundaryBeforeReview);
  await expect.poll(() => candidate.getAttribute("d")).toBe(candidateBeforeReview);
  expect((await expectPhotoPaint()).width).toBeCloseTo(initialPaint.width, 4);

  const canvas = page.locator("#canvas");
  await canvas.hover();
  await page.mouse.wheel(0, -120);
  await expect.poll(async () => (await readPhotoPaint()).photoWidth).toBeGreaterThan(initialPaint.photoWidth);
  const zoomedPaint = await expectPhotoPaint();
  expect(zoomedPaint.width).toBeCloseTo(initialPaint.width, 4);
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await readPhotoPaint()).photoWidth).toBeCloseTo(initialPaint.photoWidth, 4);
  expect((await expectPhotoPaint()).width).toBeCloseTo(initialPaint.width, 4);
  await expect.poll(() => boundary.getAttribute("d")).toBe(boundaryBeforeReview);
  await expect.poll(() => candidate.getAttribute("d")).toBe(candidateBeforeReview);

  await expect(page.locator("#exportTumorBtn, #importTumorBtn")).toHaveCount(0);
  await expect(page.locator("#tumorImportFile")).toBeHidden();

  const legend = page.getByLabel("切口标注图例");
  await expect(legend).toBeVisible();
  await expect(legend).toContainText("切口中心");
  await expect(legend).toContainText("病灶中心");
  await expect(legend).toContainText("肿物范围");

  await page.getByRole("button", { name: "进入左眼周局部微调" }).click();
  await expect.poll(() => candidate.getAttribute("d")).not.toBe(candidateBeforeReview);
  await clickWorkflowCanvasRatio(page, 0.50, 0.50);
  await expect(page.locator("#workflowStageStatus")).toContainText("局部放大图仅用于核对同一面部位置");
  await page.getByRole("button", { name: "返回全脸视图" }).click();
  await expect.poll(() => boundary.getAttribute("d")).toBe(boundaryBeforeReview);
  await expect.poll(() => candidate.getAttribute("d")).toBe(candidateBeforeReview);
  expect((await expectPhotoPaint()).width).toBeCloseTo(initialPaint.width, 4);
});

test("disabled workflow hints use a two-second mouse, touch, and keyboard release window", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await expect(page.locator("#privacyState, #privacyAudit")).toHaveCount(0);

  const boundaryMode = page.getByLabel("肿物边界");
  await boundaryMode.selectOption("freehand");
  await expect(boundaryMode).toHaveValue("freehand");

  await expect(page.locator("#diameterMm")).toBeHidden();

  const markerMessage = "当前肿物边界由“手动描绘边界”的曲线决定，受控标记暂不参与候选生成；请切换为“椭圆近似”模式后使用。";
  const markerButton = page.getByRole("button", { name: "受控标记", exact: true });
  const markerTooltip = page.getByRole("tooltip", { name: markerMessage });
  await expect(markerButton).toHaveAttribute("aria-disabled", "true");
  await markerButton.hover();
  await markerButton.click({ force: true });
  await page.waitForTimeout(1_500);
  await expect(markerTooltip).toBeVisible();
  await expect(markerTooltip).toBeHidden({ timeout: 2_000 });
  await markerButton.dispatchEvent("pointerdown", {
    bubbles: true, pointerId: 18, pointerType: "touch", isPrimary: true,
  });
  await markerButton.dispatchEvent("pointerup", {
    bubbles: true, pointerId: 18, pointerType: "touch", isPrimary: true,
  });
  await markerButton.dispatchEvent("click", { bubbles: true, detail: 1 });
  await page.waitForTimeout(1_500);
  await expect(markerTooltip).toBeVisible();
  await expect(markerTooltip).toBeHidden({ timeout: 2_000 });

  await markerButton.evaluate((button: HTMLButtonElement) => button.blur());
  await markerButton.focus();
  await expect(markerTooltip).toBeVisible();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(1_500);
  await expect(markerTooltip).toBeVisible();
  await expect(markerTooltip).toBeHidden({ timeout: 2_000 });
  await markerButton.evaluate((button: HTMLButtonElement) => button.blur());
  await markerButton.focus();
  await expect(markerTooltip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(markerTooltip).toBeHidden();
  await expect(markerButton).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#workflowStageStatus")).toHaveText(markerMessage);
});

test("merged workflow preserves incision geometry, warning priority, and RSTL refresh ownership", async ({ page }) => {
  await captureReviewState(page);
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });

  await uploadGeneratedPhotoWithControlledMarkers(page, [
    { xRatio: 0.72, yRatio: 0.50, radiusRatio: 0.035, interiorRetrace: true },
    { xRatio: 0.50, yRatio: 0.30, radiusRatio: 0.035, interiorRetrace: true },
    { xRatio: 0.10, yRatio: 0.55, radiusRatio: 0.035 },
  ], "#fileInput");
  await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
  await expect(page.locator("#workflowStageStatus")).not.toContainText("请先上传", { timeout: 45_000 });
  await expect(page.locator("#privacyState, #privacyAudit")).toHaveCount(0);
  reportWorkflowStage("photo-ready");

  const initialMarkerButton = page.getByTitle("点击照片中的受控黑色标记并识别边界");
  await initialMarkerButton.click();
  await clickWorkflowCanvasRatio(page, 0.72, 0.50);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType), { timeout: 45_000 }).toContain("梭形");
  const initialCandidateLength = await page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateLength);
  expect(initialCandidateLength).toMatch(/mm/);
  await expect.poll(() => page.locator("[data-workflow-boundary]").getAttribute("d"))
    .toMatch(/^M /);
  const cheekBoundary = await workflowBoundaryBox(page);

  await expect(page.locator("#saveReviewBtn")).toBeEnabled();
  await page.locator("#saveReviewBtn").click();
  await expect(page.locator("#reviewSaveFeedback")).toContainText("请填写审阅人后确认");
  await expect(page.locator("#reviewerName")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#reviewerName").fill("E2E clinician");
  await expect(page.locator("#saveReviewBtn")).toBeEnabled();

  await setWorkflowDiameter(page, 2);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateLength), { timeout: 45_000 }).toBe(initialCandidateLength);
  reportWorkflowStage("reviewer-cue-and-retired-diameter-isolation-pass");

  await clickWorkflowCanvasRatio(page, 0.50, 0.30);
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType), { timeout: 45_000 }).toContain("梭形");
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateLength), { timeout: 45_000 }).toMatch(/mm/);
  const foreheadBoundary = await workflowBoundaryBox(page);
  expect(cheekBoundary.width).toBeGreaterThan(0);
  expect(cheekBoundary.height / cheekBoundary.width).toBeGreaterThan(0.25);
  expect(cheekBoundary.height / cheekBoundary.width).toBeLessThan(4);
  expect(foreheadBoundary.width).toBeGreaterThan(0);
  expect(foreheadBoundary.height / foreheadBoundary.width).toBeGreaterThan(0.25);
  expect(foreheadBoundary.height / foreheadBoundary.width).toBeLessThan(4);
  reportWorkflowStage("forehead-geometry-pass");

  // The source-photo left edge remains on the left in anatomical orientation.
  // This fixture has non-opening warnings; its usable path stays normal.
  // Risk styling must not change the existing visibility review/save policy.
  await clickWorkflowCanvasRatio(page, 0.10, 0.55);
  await expect(page.locator("#workflowStageStatus")).toHaveText(
    "已识别肿物边界，当前为视野受限参考，仅显示照片可见部分；请医生复核，确认且系统门禁通过后可进入实时叠加",
    { timeout: 45_000 },
  );
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.candidate?.guardrailsPassed)).toBe(false);
  await expect.poll(() => page.locator("[data-workflow-candidate]").getAttribute("d")).toMatch(/^M /);
  await expect(page.locator("[data-workflow-diagnostic-candidate]")).toHaveAttribute("d", "");
  await expect(page.locator("[data-workflow-candidate]")).toHaveCSS("stroke", "rgb(103, 232, 249)");
  await expect(page.locator("[data-workflow-candidate]")).toHaveCSS("stroke-dasharray", "none");

  await page.locator("#saveReviewBtn").click();
  await expectActiveOverlay(page, true);
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  reportWorkflowStage("limited-visibility-direct-confirm-pass");

  await page.evaluate(() => {
    const auditWindow = window as Window & { __workflowSourceReasons?: string[] };
    auditWindow.__workflowSourceReasons = [];
    window.addEventListener("langerface:incision-state", (event) => {
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason;
      if (reason) auditWindow.__workflowSourceReasons?.push(reason);
    });
  });
  await uploadGeneratedPhotoWithControlledMarkers(page, [{ xRatio: 0.32, yRatio: 0.52, radiusRatio: 0.035 }], "#fileInput");
  await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType), { timeout: 45_000 }).toBe("视野受限参考");
  await expectActiveOverlay(page, true);
  await expect(page.locator("#saveReviewBtn")).toHaveText("已确认");
  await expect.poll(() => page.locator("[data-workflow-candidate]").getAttribute("d")).toMatch(/^M /);
  await expect(page.locator("[data-workflow-diagnostic-candidate]")).toHaveAttribute("d", "");
  await expect(page.locator("#reviewDecision, #reviewNotes")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => (
    window as Window & { __workflowSourceReasons?: string[] }
  ).__workflowSourceReasons || [])).toContain("workflow_source_changed");
  reportWorkflowStage("photo-replacement-keeps-confirmed-candidate-pass");

  await expect.poll(async () => page.locator("#wrinkleStatus").textContent(), { timeout: 45_000 })
    .not.toMatch(/检测中|正在/);
  await page.evaluate(() => {
    const auditWindow = window as Window & { __workflowLiveEvents?: unknown[] };
    auditWindow.__workflowLiveEvents = [];
    window.addEventListener("langerface:live-state", (event) => {
      auditWindow.__workflowLiveEvents?.push((event as CustomEvent).detail);
    });
  });
  await page.locator("#diameterMm").evaluate((input: HTMLInputElement) => {
    for (const value of ["13", "14", "15", "16"]) {
      input.value = value;
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
    }
  });
  await expect.poll(() => page.evaluate(() => (
    window as Window & { __workflowLiveEvents?: unknown[] }
  ).__workflowLiveEvents?.length || 0)).toBe(0);
  reportWorkflowStage("incision-parameter-isolation-pass");

  await uploadGeneratedPhotoWithControlledMarkers(page, [{
    xRatio: 0.32,
    yRatio: 0.52,
    interiorRetrace: true,
    strokeOpacity: 0.3,
  }], "#fileInput");
  await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
  await setWorkflowDiameter(page, 8);

  await page.evaluate(() => {
    const auditWindow = window as Window & { __workflowMarkerReasons?: string[] };
    auditWindow.__workflowMarkerReasons = [];
    window.addEventListener("langerface:incision-state", (event) => {
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason;
      if (reason) auditWindow.__workflowMarkerReasons?.push(reason);
    });
  });

  const boundaryMode = page.getByLabel("肿物边界");
  await boundaryMode.selectOption("freehand");
  await expect(boundaryMode).toHaveValue("freehand");
  await expect(page.locator("#diameterMm")).toBeHidden();
  if (process.env.WORKFLOW_DISABLED_EVIDENCE_PATH) {
    await page.screenshot({ path: process.env.WORKFLOW_DISABLED_EVIDENCE_PATH, fullPage: true });
  }

  const unavailableMarkerButton = page.getByRole("button", { name: "受控标记", exact: true });
  const freehandMarkerMessage = "当前肿物边界由“手动描绘边界”的曲线决定，受控标记暂不参与候选生成；请切换为“椭圆近似”模式后使用。";
  const markerTooltip = page.getByRole("tooltip", { name: freehandMarkerMessage });
  await expect(unavailableMarkerButton).toHaveAttribute("aria-disabled", "true");
  await expect(unavailableMarkerButton).not.toHaveAttribute("title", freehandMarkerMessage);
  await expect(unavailableMarkerButton).not.toHaveAttribute("disabled", "");
  await unavailableMarkerButton.hover();
  await expect(markerTooltip).toBeVisible();
  // Playwright intentionally treats aria-disabled as non-actionable, while a
  // real browser still dispatches click/tap without the native disabled flag.
  await unavailableMarkerButton.click({ force: true });
  await expect(markerTooltip).toBeVisible();
  await expect(page.locator("#workflowStageStatus")).toHaveText(freehandMarkerMessage);
  await expect(unavailableMarkerButton).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => page.evaluate(() => (
    window as Window & { __workflowMarkerReasons?: string[] }
  ).__workflowMarkerReasons || [])).toContain("controlled_marker_freehand_blocked");
  await expect(markerTooltip).toBeHidden({ timeout: 3_500 });
  await boundaryMode.selectOption("ellipse");
  await expect(boundaryMode).toHaveValue("ellipse");
  await expect(markerTooltip).toBeHidden();
  reportWorkflowStage("freehand-controlled-marker-block-pass");

  if (await page.locator('[data-workflow-mobile="true"]').count() > 0
    && !await page.locator('[data-mobile-panel-slot="incision"]').isVisible()) {
    await page.getByRole("button", { name: "切口设计", exact: true }).click();
  }
  const markerButton = page.getByTitle("点击照片中的受控黑色标记并识别边界");
  await expect(markerButton).toContainText("受控标记");
  await markerButton.click();
  await expect(markerButton).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-workflow-marker-scan-circle]")).toHaveCSS("stroke-dasharray", "none");
  await clickWorkflowCanvasRatio(page, 0.32, 0.52);
  await expect.poll(() => page.evaluate(() => (
    window as Window & { __workflowMarkerReasons?: string[] }
  ).__workflowMarkerReasons || []), { timeout: 45_000 }).toContain("controlled_marker_failed");
  // This unchanged 30%-opacity, internally divided ring used to report a
  // 103px² fragment as success, rather than its complete enclosed region.
  // The current evidence gate rejects it: verify the actual reason and stale
  // geometry cleanup, not just an empty path or any generic failure event.
  await expect.poll(() => page.evaluate(() =>
    Reflect.get(window, "__generatedPhotoDiagnostic")?.run?.raw_result?.failure_code))
    .toBe("unstable_enclosure");
  const rejected = await page.evaluate(() =>
    Reflect.get(window, "__generatedPhotoDiagnostic")?.run?.raw_result);
  expect(rejected.ok).toBe(false);
  expect(rejected.rejected_reasons).toEqual(expect.arrayContaining([
    "outside_supported_scale", "insufficient_color_evidence",
  ]));
  await expect(page.locator("[data-workflow-boundary]")).toHaveAttribute("d", "");
  await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", "");
  await expect(page.locator("[data-workflow-diagnostic-candidate]")).toHaveAttribute("d", "");
  await expect(boundaryMode).toHaveValue("ellipse");
  if (process.env.WORKFLOW_DETECTION_EVIDENCE_PATH) {
    await page.screenshot({ path: process.env.WORKFLOW_DETECTION_EVIDENCE_PATH, fullPage: true });
  }
  reportWorkflowStage("low-contrast-fragment-rejected-and-stale-geometry-cleared-pass");
  await expect(markerButton).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => {
    const auditWindow = window as Window & { __workflowIncisionReasons?: string[] };
    auditWindow.__workflowIncisionReasons = [];
    window.addEventListener("langerface:incision-state", (event) => {
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason;
      if (reason) auditWindow.__workflowIncisionReasons?.push(reason);
    });
  });
  await clickWorkflowCanvasRatio(page, 0.50, 0.64);
  await expect(page.locator("#workflowStageStatus")).toContainText(
    /识别范围进入眼裂、口裂或鼻孔等非皮肤开口|当前区域有多个可能的肿物范围|检测到候选边界，但被识别门禁否决|肿物边界识别触碰门禁/,
    { timeout: 45_000 },
  );
  await expect.poll(() => page.evaluate(() => (
    (window as Window & { __workflowIncisionReasons?: string[] }).__workflowIncisionReasons || []
  ).some((reason) => reason === "controlled_marker_opening_rejected" || reason === "controlled_marker_failed")))
    .toBe(true);
  await expect(page.locator("[data-workflow-boundary]")).toHaveAttribute("d", "");
  await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", "");
  reportWorkflowStage("mouth-opening-gate-pass");

  await page.evaluate(() => {
    (window as Window & { __workflowIncisionReasons?: string[] }).__workflowIncisionReasons = [];
  });
  await clickWorkflowCanvasRatio(page, 0.66, 0.37);
  await expect(page.locator("#workflowStageStatus")).toContainText(
    /识别范围进入眼裂、口裂或鼻孔等非皮肤开口|当前区域有多个可能的肿物范围|检测到候选边界，但被识别门禁否决|肿物边界识别触碰门禁/,
    { timeout: 45_000 },
  );
  await expect.poll(() => page.evaluate(() => (
    (window as Window & { __workflowIncisionReasons?: string[] }).__workflowIncisionReasons || []
  ).some((reason) => reason === "controlled_marker_opening_rejected" || reason === "controlled_marker_failed")))
    .toBe(true);
  await expect(page.locator("[data-workflow-boundary]")).toHaveAttribute("d", "");
  await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", "");
  reportWorkflowStage("eye-opening-gate-pass");
});

test("subcutaneous overlay stays centered and controlled scan keeps its fixed range", async ({ page }) => {
  await captureReviewState(page);
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/app/workflow");
  await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
  await prepareControlledMarkerCandidateAt(page, { xRatio: 0.50, yRatio: 0.30 }, "subcutaneous");
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "__pr226Incision")?.resultView?.candidateType), { timeout: 45_000 }).toContain("线性");
  await expect.poll(() => page.locator("[data-workflow-candidate]").getAttribute("d")).toMatch(/^M /);
  const centerDistance = await page.evaluate(() => {
    const path = document.querySelector<SVGPathElement>("[data-workflow-candidate]");
    const center = document.querySelector<SVGCircleElement>("[data-workflow-center]");
    const cx = Number(center?.getAttribute("cx"));
    const cy = Number(center?.getAttribute("cy"));
    if (!path || !Number.isFinite(cx) || !Number.isFinite(cy)) return Number.POSITIVE_INFINITY;
    const totalLength = path.getTotalLength();
    const midpoint = path.getPointAtLength(totalLength / 2);
    return {
      distance: Math.hypot(midpoint.x - cx, midpoint.y - cy),
      totalLength,
    };
  });
  expect(centerDistance.distance / centerDistance.totalLength).toBeLessThan(0.12);

  await page.locator("#tumorKind").selectOption("cutaneous");
  await expect(page.locator("#workflowStageStatus")).toContainText("肿物缺少真实边界");
  const markerButton = page.getByRole("button", { name: /受控标记|退出标记/ });
  if (await markerButton.getAttribute("aria-pressed") !== "true") await markerButton.click();
  await expect(markerButton).toHaveAttribute("aria-pressed", "true");
  const scan = page.locator(".workflow-marker-scan input[type=range]");
  await expect(scan).toHaveAttribute("min", "5");
  await expect(scan).toHaveAttribute("max", "60");
  await expect(scan).toHaveAttribute("step", "5");
  // 最小可选 5mm 与检测覆盖分开核验，不因肿物直径或模式切换抬高滑条最小值。
  await expect.poll(async () => Number(await scan.inputValue())).toBeGreaterThanOrEqual(5);
  await scan.focus();
  await scan.press("Home");
  await expect(scan).toHaveValue("5");
  await scan.press("ArrowRight");
  await expect(scan).toHaveValue("10");
  await scan.press("End");
  await expect(scan).toHaveValue("60");
  await scan.press("Home");
  await expect(scan).toHaveValue("5");
  await page.evaluate(() => {
    const auditWindow = window as Window & { __scanCoverageReasons?: string[] };
    auditWindow.__scanCoverageReasons = [];
    window.addEventListener("langerface:incision-state", (event) => {
      const reason = (event as CustomEvent<{ reason?: string }>).detail?.reason;
      if (reason) auditWindow.__scanCoverageReasons?.push(reason);
    });
  });
  await clickWorkflowCanvasRatio(page, 0.50, 0.30);
  await expect.poll(() => page.evaluate(() => (
    window as Window & { __scanCoverageReasons?: string[] }
  ).__scanCoverageReasons || []), { timeout: 45_000 }).toContain("controlled_marker_failed");
  await expect(page.locator("[data-workflow-boundary]")).toHaveAttribute("d", "");
  await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", "");
});
