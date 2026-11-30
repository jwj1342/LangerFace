import { PHONE_UA } from "./support/deviceIdentity";
import { expect, test } from "@playwright/test";
import { uploadGeneratedPhoto, uploadGeneratedPhotoWithControlledMarkers } from "./support/incisionPhoto";

test.describe("phone workflow layout", () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, userAgent: PHONE_UA, isMobile: true });

  test("compact tools remain independent and bound across panels and device layouts", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto("/app/workflow");
    await expect(page.locator(".mobile-upload-action")).toBeEnabled();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.locator(".mobile-upload-action").click()]);
    expect(await chooser.element().getAttribute("id")).toBe("fileInput");
    await page.evaluate(() => Reflect.set(window, "layoutNodes", ["canvas", "wrinkleDetectBtn", "refine2dBtn", "reviewerName"]
      .map(id => document.getElementById(id))));
    const layers = page.locator(".mobile-canvas-layer-controls .mobile-layer-grid");
    const legend = await page.locator(".canvas-legend").boundingBox();
    const layerBox = await layers.boundingBox();
    expect(legend!.x).toBeLessThan(12);
    expect(layerBox!.x).toBeLessThan(12);
    expect(layerBox!.y).toBeGreaterThanOrEqual(legend!.y + legend!.height);
    const selectedStyle = await layers.locator("button").first().evaluate(el => {
      const style = getComputedStyle(el); return {color:style.color,border:style.borderColor};
    });
    for (const name of ["皮纹线", "皱纹", "切口"]) {
      const button = layers.getByRole("button", { name, exact: true });
      await expect(button).toHaveAttribute("aria-pressed", "true");
      const selected = await button.evaluate(el => getComputedStyle(el).color);
      expect(await button.evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgba(64, 64, 64, 0.5)");
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "false");
      await expect.poll(() => button.evaluate(el => getComputedStyle(el).color)).not.toBe(selected);
      await button.click();
    }
    const originalStage = await page.locator(".stage").boundingBox();
    const originalCanvas = await page.locator("#canvas").boundingBox();
    for (const [name, id] of [["皮纹线调整", "refine2dBtn"], ["皱纹检测", "wrinkleDetectBtn"], ["切口设计", "tumorKind"]]) {
      const button = page.getByRole("button", { name, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator(`#${id}`)).toBeVisible();
      await expect(layers).toBeVisible();
      await expect(page.locator(".workflow-mobile-sheet .mobile-layer-grid")).toHaveCount(0);
      const stage = await page.locator(".stage").boundingBox();
      const sheet = await page.locator(".workflow-mobile-sheet").boundingBox();
      expect(stage).toEqual(originalStage);
      expect(await page.locator("#canvas").boundingBox()).toEqual(originalCanvas);
      expect(sheet!.y).toBeLessThan(stage!.y + stage!.height);
      expect(sheet!.height).toBeLessThanOrEqual(211);
      expect(await page.locator(".workflow-mobile-sheet").evaluate(el => getComputedStyle(el).backgroundColor)).toBe("rgba(64, 64, 64, 0.5)");
      await button.click();
      await expect(page.locator(".workflow-mobile-sheet")).toBeHidden();
    }
    await page.getByRole("button", { name: "切口设计", exact: true }).click();
    await expect(page.locator(".workflow-mobile-disclosure details, .workflow-mobile-disclosure summary")).toHaveCount(0);
    await expect(page.locator("#tumorKind")).toBeVisible();
    await expect(page.locator("#mobileFusiformScale")).toBeVisible();
    await page.locator("#reviewerName").fill("布局验收");
    await page.locator("#saveReviewBtn").scrollIntoViewIfNeeded();
    await expect(page.locator("#saveReviewBtn")).toBeInViewport();
    await page.getByRole("button", { name: "收起操作面板" }).click();
    await expect(page.getByRole("button", { name: "照片视频导出" })).toHaveText("导出");
    await expect(page.locator(".mobile-workflow-export > button svg")).toHaveCount(0);
    await page.getByRole("button", { name: "照片视频导出" }).click();
    await expect(page.getByRole("group", { name: "导出选项" })).toBeVisible();
    expect(await page.locator(".mobile-export-options .btn").first().evaluate(el => getComputedStyle(el).fontSize)).toBe("11px");
    await expect(page.getByRole("button", { name: "导出图片", exact: true })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("group", { name: "导出选项" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "更多", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "水平镜像", exact: true })).toHaveCount(0);
    for (const width of [320, 393, 560, 1440, 393]) {
      await page.setViewportSize({ width, height: width === 1440 ? 1700 : 852 });
      expect(await page.evaluate(() => Reflect.get(window, "layoutNodes").every((node: Element) => node === document.getElementById(node.id)))).toBe(true);
      {
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const upload = await page.locator(".mobile-upload-action").boundingBox();
        const camera = await page.locator(".mobile-camera-action").boundingBox();
        expect(upload!.x).toBeLessThan(camera!.x);
        expect(camera!.x + camera!.width / 2).toBeCloseTo(width / 2, 0);
        for (const ring of await page.locator(".mobile-action-ring").all()) {
          const box = await ring.boundingBox(); expect(box!.width).toEqual(box!.height);
        }
        await expect(page.locator(".workflow-workbench")).toHaveAttribute("data-workflow-layout", "mobile");
        expect(await layers.locator("button").first().evaluate(el => {
          const style=getComputedStyle(el);return {color:style.color,border:style.borderColor};
        })).toEqual(selectedStyle);
      }
    }

    await uploadGeneratedPhoto(page, "single", "#fileInput");
    await expect(page.locator("#refine2dBtn")).toBeEnabled({ timeout: 45000 });
    const photoBox = await page.locator("#canvas").boundingBox();
    const photoTransform = await page.locator("#canvas").evaluate(el => getComputedStyle(el).transform);
    for (const name of ["皮纹线调整", "皱纹检测", "切口设计"]) {
      await page.getByRole("button", { name, exact:true }).click();
      expect(await page.locator("#canvas").boundingBox()).toEqual(photoBox);
      expect(await page.locator("#canvas").evaluate(el => getComputedStyle(el).transform)).toEqual(photoTransform);
      const sheet = await page.locator(".workflow-mobile-sheet").boundingBox();
      const visibleLayers = await layers.boundingBox();
      const dock = await page.locator(".mobile-workflow-dock").boundingBox();
      expect(sheet!.y + sheet!.height).toBeCloseTo(dock!.y, 0);
      expect(visibleLayers).toEqual(layerBox);
      expect(await page.locator(".canvas-legend").boundingBox()).toEqual(legend);
      const exportBox = await page.locator(".mobile-workflow-export").boundingBox();
      expect(exportBox!.y).toBe(8);
      expect(exportBox!.x + exportBox!.width).toBe(385);
      await page.getByRole("button", {name:"收起操作面板"}).click();
    }
    await page.getByRole("button", { name: "皮纹线调整", exact: true }).click();
    await expect(page.locator("#refine2dBtn")).toBeEnabled({ timeout: 45000 });
    await page.locator("#refine2dBtn").click();
    await expect(page.locator("#refine2dBtn")).toHaveAttribute("aria-pressed", "true");
    await page.locator("#refinePointCount").scrollIntoViewIfNeeded();
    await expect(page.locator("#refinePointCount")).toBeInViewport();
    await page.screenshot({ path: test.info().outputPath("phone-refine.png") });
    await page.getByRole("button", { name: "皱纹检测", exact: true }).click();
    await expect(page.locator("#wrinkleDetectBtn")).toBeEnabled();
    await page.screenshot({ path: test.info().outputPath("phone-wrinkle.png") });
    await page.getByRole("button", { name: "收起操作面板" }).click();
    await page.screenshot({ path: test.info().outputPath("phone-main.png") });
    await page.evaluate(() => { history.pushState(null, "", "/app/live"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await expect(page.locator("#wrinkleDetectBtn")).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test("lower photo marker placement stays reachable and confirms recognition", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      window.addEventListener("langerface:incision-state", event => {
        Reflect.set(window, "repairTestState", (event as CustomEvent).detail);
      });
      Reflect.set(window, "repairTestImages", []);
      const OriginalWorker = window.Worker;
      Object.defineProperty(window, "Worker", { value: class extends OriginalWorker {
        postMessage(message: unknown, transfer: Transferable[] = []) {
          const call = message as { id: string; type?: string; path?: string[];
            argumentList: Array<{ value: unknown }> };
          // Keep the real successful detector path; inject only a repairable
          // result for the UI repair contract, without changing controller/store state.
          if (call.type === "APPLY" && call.path?.[0] === "detectControlledMarker"
            && Reflect.get(window, "repairTestResult")) {
            const { data } = call.argumentList[0].value as { data: Uint8ClampedArray };
            let hash = 2166136261;
            for (const byte of data) hash = Math.imul(hash ^ byte, 16777619);
            Reflect.get(window, "repairTestImages").push(hash >>> 0);
            const seed = call.argumentList[1].value as { x: number; y: number };
            setTimeout(() => this.dispatchEvent(new MessageEvent("message", { data: {
              id: call.id, type: "RAW", value: {
                ok: false, failure_code: "edge_discontinuous", center: null, boundary: [],
                area_px: 0, bbox: null, geometry_mode: null, seed_relation: null,
                marker_area_px: 0, marker_bbox: null, confidence: 0, candidate_count: 0, warnings: [],
                rejected_boundary: [{ x: seed.x - 8, y: seed.y }, { x: seed.x, y: seed.y - 8 },
                  { x: seed.x + 8, y: seed.y }], rejected_reasons: ["edge_discontinuous"],
              },
            } })));
            return;
          }
          super.postMessage(message, transfer);
        }
      } });
    });
    for (const width of [320, 393, 560]) {
      await page.setViewportSize({ width, height: 640 });
      await page.goto("/app/workflow");
      await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
      await uploadGeneratedPhotoWithControlledMarkers(page,
        [{ xRatio: 0.72, yRatio: 0.75, radiusRatio: 0.02, filled: true }], "#fileInput");
      await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
      await page.getByRole("button", { name: "皮纹线调整", exact: true }).tap();
      const refine = page.locator("#refine2dBtn");
      await refine.tap();
      await expect(refine).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: "切口设计", exact: true }).tap();
      const toggle = page.locator(".workflow-marker-toggle");
      const canvas = page.locator("#canvas");
      const before = await canvas.boundingBox();
      await toggle.tap();
      await expect(refine).toHaveAttribute("aria-pressed", "false");
      await expect(page.locator(".workflow-mobile-sheet")).toBeHidden();
      const tools = page.locator(".workflow-mobile-marker-tools");
      await expect(tools.locator(".workflow-marker-toggle")).toHaveText("退出标记");
      const confirm = tools.getByRole("button", { name: "识别已放置圆圈内的肿物" });
      await expect(confirm).toBeDisabled();
      await page.getByRole("button", { name: "照片视频导出" }).tap();
      await expect(page.getByRole("group", { name: "导出选项" })).toBeVisible();
      await expect(confirm).toBeDisabled();
      await page.getByRole("button", { name: "照片视频导出" }).tap();
      expect(await canvas.boundingBox()).toEqual(before);
      // No collapse/reopen step: entering marker mode must expose the lower photo.
      expect(await canvas.evaluate(el => {
        const box = el.getBoundingClientRect();
        return document.elementFromPoint(box.left + box.width * 0.5, box.top + box.height * 0.75) === el;
      })).toBe(true);
      const box = await canvas.boundingBox();
      await canvas.tap({ position: { x: box!.width * 0.5, y: box!.height * 0.75 } });
      // Also place on the actual cheek marker, at the same lower-photo height.
      await canvas.tap({ position: { x: box!.width * 0.72, y: box!.height * 0.75 } });
      await expect(page.locator("[data-workflow-marker-scan]")).toBeVisible();
      await expect(confirm).toBeEnabled();
      const toolBox = await tools.boundingBox();
      const stageBox = await page.locator(".workflow-workbench > .stage").boundingBox();
      expect(toolBox!.y).toBeGreaterThanOrEqual(stageBox!.y + stageBox!.height);
      expect(toolBox!.y + toolBox!.height).toBeLessThanOrEqual(640);
      await expect(confirm).toBeInViewport();
      await expect(toggle).toBeInViewport();
      await page.screenshot({ path: test.info().outputPath(`lower-photo-marker-ready-${width}.png`) });
      await confirm.tap();
      await expect(page.locator("[data-workflow-boundary]")).toHaveAttribute("d", /^M /, { timeout: 45_000 });
      await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", /^M /, { timeout: 45_000 });
      await page.screenshot({ path: test.info().outputPath("lower-photo-marker-recognized.png") });
      await page.evaluate(() => Reflect.set(window, "repairTestResult", true));
      await canvas.tap({ position: { x: box!.width * 0.72, y: box!.height * 0.75 } });
      await confirm.tap();
      const repair = tools.locator(".workflow-repair-toggle");
      const clear = tools.locator(".workflow-clear-repair");
      await expect(repair).toBeEnabled();
      await expect(clear).toBeDisabled();
      for (const language of ["English", "中文"]) {
        await page.getByRole("button", { name: language, exact: true }).tap();
        for (const button of [toggle, repair, clear, tools.locator(".workflow-mobile-marker-confirm")]) {
          await expect(button).toBeVisible();
          await expect(button).toBeInViewport();
          expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
        }
        await page.screenshot({ path: test.info().outputPath(`phone-repair-ready-${language}-${width}.png`) });
      }
      expect(await canvas.boundingBox()).toEqual(before);
      await repair.tap();
      await expect(repair).toHaveAttribute("aria-pressed", "true");
      const touch = await page.context().newCDPSession(page);
      try {
        // A finished finger stroke, not an inertial swipe: raw CDP touchMove/end
        // can leave Chromium consuming the next tap to stop the synthetic fling.
        // This still dispatches native touch/pointer events to the real controller.
        await touch.send("Input.synthesizeScrollGesture", {
          x: box!.x + box!.width * 0.5, y: box!.y + box!.height * 0.75,
          xDistance: -box!.width * 0.21, yDistance: 0,
          gestureSourceType: "touch", preventFling: true, speed: 150,
        });
      } finally { await touch.detach(); }
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "repairTestState")?.workflowTools?.repairCount)).toBe(1);
      await expect(page.locator("[data-workflow-repairs] .workflow-repair-stroke")).toHaveCount(1);
      await expect(clear).toBeEnabled();
      await page.screenshot({ path: test.info().outputPath(`phone-repair-stroke-${width}.png`) });
      await clear.tap();
      await expect.poll(() => page.evaluate(() => Reflect.get(window, "repairTestState")?.workflowTools?.repairCount)).toBe(0);
      await expect(page.locator("[data-workflow-repairs] .workflow-repair-stroke")).toHaveCount(0);
      await expect(clear).toBeDisabled();
      await expect(repair).toBeEnabled();
      const inputs = await page.evaluate(() => Reflect.get(window, "repairTestImages") as number[]);
      expect(inputs).toHaveLength(3);
      expect(inputs[1]).not.toBe(inputs[0]);
      expect(inputs[2]).toBe(inputs[0]);
      await page.screenshot({ path: test.info().outputPath(`phone-repair-cleared-${width}.png`) });
      await toggle.tap();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
      await expect(refine).toHaveAttribute("aria-pressed", "false");
      await expect(page.locator(".mobile-upload-action")).toBeVisible();
      await expect(page.locator('[data-mobile-panel-slot="incision"] .workflow-marker-toggle')).toBeVisible();
    }
  });


  test("small phone pending marker controls fit and cancellation preserves retry", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addInitScript(() => {
      Reflect.set(window, "holdMarkerRecognition", true);
      Reflect.set(window, "heldMarkerRequests", 0);
      const OriginalWorker = window.Worker;
      Object.defineProperty(window, "Worker", { value: class extends OriginalWorker {
        postMessage(message: unknown, transfer: Transferable[] = []) {
          const call = message as { type?: string; path?: string[] };
          // Hold only this real detector request; diagnostics and all other work run normally.
          if (call.type === "APPLY" && call.path?.[0] === "detectControlledMarker"
            && Reflect.get(window, "holdMarkerRecognition")) {
            Reflect.set(window, "heldMarkerRequests", Reflect.get(window, "heldMarkerRequests") + 1);
            return;
          }
          super.postMessage(message, transfer);
        }
      } });
    });
    await page.goto("/app/workflow");
    await expect(page.locator("#workflowStageStatus")).toContainText("切口规划资产已就绪", { timeout: 45_000 });
    await uploadGeneratedPhotoWithControlledMarkers(page,
      [{ xRatio: 0.72, yRatio: 0.50, radiusRatio: 0.02, filled: true }], "#fileInput");
    await expect(page.locator("#livePill")).toContainText("照片", { timeout: 45_000 });
    await page.getByRole("button", { name: "切口设计", exact: true }).tap();
    await page.locator(".workflow-marker-toggle").tap();
    const canvas = page.locator("#canvas");
    const box = await canvas.boundingBox();
    await canvas.tap({ position: { x: box!.width * 0.72, y: box!.height * 0.50 } });
    const tools = page.locator(".workflow-mobile-marker-tools");
    const confirm = tools.getByRole("button", { name: "识别已放置圆圈内的肿物" });
    await expect(confirm).toBeEnabled();
    await confirm.tap();
    await expect(tools.locator(".workflow-canvas-tools")).toHaveAttribute("data-marker-busy", "true");
    await expect.poll(() => page.evaluate(() => Reflect.get(window, "heldMarkerRequests"))).toBe(1);
    const slider = tools.locator(".workflow-marker-scan input");
    const cancel = tools.getByRole("button", { name: "取消当前肿物识别" });
    await expect(slider).toBeDisabled();
    await expect(confirm).toBeDisabled();
    for (const width of [320, 393, 560, 320]) {
      await page.setViewportSize({ width, height: 640 });
      const bounds = await tools.evaluate(el => {
        const rect = (selector: string) => {
          const box = el.querySelector(selector)!.getBoundingClientRect();
          return { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
        };
        return { scan: rect(".workflow-marker-scan"), slider: rect(".workflow-marker-scan input"),
          confirm: rect(".workflow-mobile-marker-confirm"), cancel: rect(".workflow-marker-cancel") };
      });
      for (const rect of Object.values(bounds)) {
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.right).toBeLessThanOrEqual(width);
        expect(rect.bottom).toBeLessThanOrEqual(640);
      }
      expect(bounds.confirm.right).toBeLessThanOrEqual(bounds.scan.left);
      expect(bounds.slider.right).toBeLessThanOrEqual(bounds.scan.right);
    }
    await page.screenshot({ path: test.info().outputPath("phone-320-pending-marker.png") });
    await expect(tools.locator(".workflow-repair-toggle")).toBeDisabled();
    await expect(tools.locator(".workflow-clear-repair")).toBeDisabled();
    await page.getByRole("button", { name: "English", exact: true }).tap();
    for (const selector of [".workflow-marker-toggle", ".workflow-repair-toggle", ".workflow-clear-repair",
      ".workflow-marker-cancel", ".workflow-mobile-marker-confirm"]) {
      const button = tools.locator(selector);
      await expect(button).toBeVisible();
      await expect(button).toBeInViewport();
      expect(await button.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    }
    await page.screenshot({ path: test.info().outputPath("phone-320-pending-marker-en.png") });
    await page.getByRole("button", { name: "中文", exact: true }).tap();
    await cancel.tap();
    await expect(tools.locator(".workflow-canvas-tools")).toHaveAttribute("data-marker-busy", "false");
    await expect(page.locator("[data-workflow-marker-scan]")).toBeVisible();
    await expect(confirm).toBeEnabled();
    await expect(slider).toBeEnabled();
    await page.evaluate(() => Reflect.set(window, "holdMarkerRecognition", false));
    await confirm.tap();
    await expect(page.locator("[data-workflow-boundary]")).toHaveAttribute("d", /^M /, { timeout: 45_000 });
    await expect(page.locator("[data-workflow-candidate]")).toHaveAttribute("d", /^M /, { timeout: 45_000 });
    await page.screenshot({ path: test.info().outputPath("phone-320-marker-retry.png") });
  });

  test("phone feedback wraps across full rows without hiding review or wrinkle messages", async ({ page }) => {
    await page.goto("/app/workflow");
    await expect(page.locator(".mobile-upload-action")).toBeEnabled();
    await uploadGeneratedPhoto(page, "single", "#fileInput");
    await page.getByRole("button", {name:"皮纹线调整",exact:true}).click();
    await expect(page.locator("#refine2dBtn")).toBeEnabled({timeout:45000});
    await page.locator("#refine2dBtn").click();
    // Presentation fixtures exercise the real status nodes with long messages;
    // they do not replace or claim to test detector/quality outcomes.
    const warning = "需要复核：检测到新增曲线交叉 2 处；邻线过密 3 处。请调整、撤销或在导出前由医生确认。";
    const messages = [
      "正在加载皱纹模型（28.4 / 47.4 MB），请稍候…",
      "正在检测皱纹并整理结果，请稍候。首次检测可能需要较长时间。",
      "已完成皱纹检测；未发现可用皱纹，请更换正面、清晰、光线均匀的照片后重试。",
      "Failed to load model chunk /compat/personalized/model/wrinkle-yolov8s-seg-640.onnx.part00: HTTP 404；请稍后重试。",
    ];
    const assertReadable = async (selector: string) => {
      const node = page.locator(selector);
      await node.scrollIntoViewIfNeeded();
      const metrics = await node.evaluate(el => {
        const box=el.getBoundingClientRect(), style=getComputedStyle(el);
        return {width:box.width, height:box.height, overflow:el.scrollWidth > el.clientWidth + 1,
          font:style.fontSize,whiteSpace:style.whiteSpace};
      });
      const sheet = await page.locator(".workflow-mobile-sheet-scroll").boundingBox();
      expect(metrics.width).toBeGreaterThan(sheet!.width * 0.85);
      expect(metrics.height).toBeLessThan(120);
      expect(metrics.overflow).toBe(false);
      expect(metrics.font).toBe("11px");
      expect(metrics.whiteSpace).toBe("normal");
      await expect(node).toBeInViewport();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    };
    for (const width of [320,393,560]) {
      await page.setViewportSize({width,height:740});
      await page.getByRole("button", {name:"皮纹线调整",exact:true}).click();
      if (!await page.locator(".workflow-mobile-sheet").isVisible()) {
        await page.getByRole("button", {name:"皮纹线调整",exact:true}).click();
      }
      await page.locator("#refine2dQuality").evaluate((el,text) => {
        el.textContent=text;el.classList.remove("hidden");(el as HTMLElement).dataset.state="warning";
      }, warning);
      await assertReadable("#refine2dQuality");
      await page.locator("#refine2dHint").evaluate(el => { el.textContent="照片结果已进入微调：单指拖动选中的采样点，双指缩放图片；修改后请查看质量提示并由医生复核。"; });
      await assertReadable("#refine2dHint");
      await page.locator("#refinePointCount").scrollIntoViewIfNeeded();
      await expect(page.locator("#refinePointCount")).toBeInViewport();
      await page.locator("#refine2dQuality").scrollIntoViewIfNeeded();
      await page.screenshot({path:test.info().outputPath(`phone-${width}-review-warning.png`)});
      await page.getByRole("button", {name:"皱纹检测",exact:true}).click();
      for (const message of messages) {
        await page.locator("#wrinkleStatus").evaluate((el,text) => {el.textContent=text;}, message);
        await assertReadable("#wrinkleStatus");
        await expect(page.locator("#wrinkleStatus")).toHaveText(message);
      }
      await page.locator("#wrinkleRestoreBtn").scrollIntoViewIfNeeded();
      await expect(page.locator("#wrinkleRestoreBtn")).toBeInViewport();
      await page.screenshot({path:test.info().outputPath(`phone-${width}-wrinkle-message.png`)});
    }
  });

  test("phone wrinkle guidance remains usable after restoring manual edits", async ({page}) => {
    test.setTimeout(120000);
    // Seed deterministic forehead evidence in the real worker. The face fixture
    // contains drawn lines, so YOLO detection is not an appropriate test oracle.
    // All controller state, drag/undo/restore and subsequent refinement are real.
    await page.addInitScript(() => {
      Reflect.set(window,"guidanceRequests",0);
      const OriginalWorker=window.Worker;
      window.Worker=class extends OriginalWorker {
        wrinkle: boolean;
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url,options);this.wrinkle=String(url).includes("liveWrinklePipeline");
        }
        postMessage(message: any, transfer: Transferable[] = []) {
          if(this.wrinkle && message.type==="APPLY" && message.path?.[0]==="detect") {
            const req=message.argumentList[0].value, lm=req.landmarks, size=req.size;
            const y=(lm[10][1]+lm[151][1])/2*size;
            const left=Math.min(lm[67][0],lm[297][0])*size, right=Math.max(lm[67][0],lm[297][0])*size;
            const lines=[0,1,2].map(i=>({id:`fixture-${i}`,sourceComponentId:`fixture-${i}`,class:"forehead",
              lengthPx:right-left,points:Array.from({length:21},(_,j)=>[left+(right-left)*j/20,y+i*size*0.012])}));
            super.postMessage({...message,path:["seedYoloEvidence"],argumentList:[{type:"RAW",value:{
              lines,summary:{},size,landmarks:lm,detectorVersion:"test-evidence",cacheForRefinement:true,
              timings:{modelLoadMs:0,yoloDetectionMs:0,baselineExtractionMs:0,fourRegionDetectionMs:0,evidenceBuildMs:0,totalMs:0}
            }}]});return;
          }
          if(this.wrinkle && message.type==="APPLY" && message.path?.[0]==="refine")
            Reflect.set(window,"guidanceRequests",Reflect.get(window,"guidanceRequests")+1);
          super.postMessage(message,transfer);
        }
      };
    });
    await page.goto("/app/workflow?wrinkleDebug=1");
    await expect(page.locator(".mobile-upload-action")).toBeEnabled();
    await uploadGeneratedPhoto(page,"single","#fileInput");
    await page.getByRole("button",{name:"皱纹检测",exact:true}).click();
    await expect(page.locator("#wrinkleDetectBtn")).toBeEnabled({timeout:45000});
    await page.locator("#wrinkleDetectBtn").click();
    await expect(page.locator("#wrinkleStatus")).toHaveText("皱纹检测完成",{timeout:45000});
    const guidance=page.locator("#wrinkleAutoRefineBtn");
    await expect(guidance).toBeEnabled();
    await page.getByRole("button",{name:"皮纹线调整",exact:true}).click();
    await page.locator("#refine2dBtn").click();
    const point=await page.locator("#workflowPhotoVectors").evaluate(svg=>{
      const box=document.querySelector("#canvas")!.getBoundingClientRect();
      for(const path of svg.querySelectorAll("path")) {
        if(path.getTotalLength()<20) continue;
        const p=path.getPointAtLength(path.getTotalLength()/2), matrix=path.getScreenCTM();
        if(!matrix) continue;
        const q=new DOMPoint(p.x,p.y).matrixTransform(matrix);
        if(q.x>90 && q.x<box.right-30 && q.y>box.top+20 && q.y<box.top+box.height*0.45) return {x:q.x,y:q.y};
      }
      throw new Error("No visible curve for real drag");
    });
    await page.mouse.move(point.x,point.y);await page.mouse.down();
    await page.mouse.move(point.x+9,point.y+5,{steps:5});await page.mouse.up();
    await expect(page.locator("#refineUndoBtn")).toBeEnabled();
    await expect(guidance).toBeDisabled();
    await page.getByRole("button",{name:"皱纹检测",exact:true}).click();
    await expect(page.locator("#wrinkleSummary")).toBeVisible();
    await expect(page.locator("#wrinkleSummary")).toContainText("已有手动微调");
    await expect(page.locator("#wrinkleRestoreBtn")).toBeEnabled();
    await page.getByRole("button",{name:"皮纹线调整",exact:true}).click();
    await page.locator("#refineResetBtn").click();
    await expect(guidance).toBeEnabled();
    await page.locator("#refineUndoBtn").click();
    await expect(guidance).toBeDisabled(); // Undoing restore reinstates the doctor's edits.
    await page.locator("#refineUndoBtn").click();
    await expect(guidance).toBeEnabled(); // Undoing the drag returns to the clean baseline.
    await page.getByRole("button",{name:"皱纹检测",exact:true}).click();
    await guidance.click();
    await expect.poll(()=>page.evaluate(()=>Reflect.get(window,"guidanceRequests"))).toBe(1);
    await expect(page.locator("#wrinkleStatus")).toContainText("已应用皱纹引导",{timeout:45000});
    await page.screenshot({path:test.info().outputPath("phone-wrinkle-guidance-applied.png")});
  });

});
