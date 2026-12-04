import { Camera, Download, SwitchCamera, FlipHorizontal2, ImagePlus, Pause, Play } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useIncisionControllerCommands, useLiveControllerCommands } from "../hooks/useControllerCommands";
import {
  setMobileIncisionCandidateVisible,
  setMobileRstlLayerVisible,
  setMobileTumorBoundaryVisible,
  setMobileWrinkleLayerVisible,
  subscribeWorkflowLayerVisibility,
  workflowLayerVisibilitySnapshot,
} from "../services/mobileWorkflowVisibility";
import { setWrinkleDisplayMode } from "../services/liveWrinkleAnalysis";
import type { CameraFacingSelection } from "../services/cameraSource";
import { workflowCameraPhotoRequired, workflowPhotoCameraEnabled } from "../services/workflowPhotoCamera";
import { useIncisionStore } from "../stores/incisionStore";
import { useLiveStore } from "../stores/liveStore";
import { Button } from "./ui/button";
import { FieldValue, Label } from "./ui/label";
import { RangeInput } from "./ui/slider";
import { useWorkflowMobilePanels, type WorkflowMobilePanel } from "./WorkflowMobilePanels";

type WrinkleDisplayMode = "rstl" | "wrinkles" | "both";

function displayModeFlags(mode: WrinkleDisplayMode) {
  return {
    rstl: mode === "rstl" || mode === "both",
    wrinkles: mode === "wrinkles" || mode === "both",
  };
}

function readWrinkleDisplayMode(): WrinkleDisplayMode {
  const value = document.querySelector<HTMLSelectElement>("#wrinkleDisplayMode")?.value;
  return value === "rstl" || value === "wrinkles" ? value : "both";
}

function writeWrinkleDisplayMode(mode: WrinkleDisplayMode) {
  const select = document.querySelector<HTMLSelectElement>("#wrinkleDisplayMode");
  if (!select) return;
  select.value = mode;
  // Keep the legacy control state in sync without dispatching a second redraw.
  setWrinkleDisplayMode(mode, { redraw: false });
}

export function MobileWorkflowControls() {
  const panels = useWorkflowMobilePanels();
  const togglePanel = (name: WorkflowMobilePanel) => panels?.select(panels.selected === name ? null : name);
  const liveCommands = useLiveControllerCommands();
  const liveSnapshot = useLiveStore((state) => state.snapshot);
  const sourceControlsReady = liveSnapshot !== null;
  const running = Boolean(liveSnapshot?.source.running);
  const cameraActive = running && liveSnapshot?.source.kind === "camera";
  const cameraPending = Boolean(liveSnapshot?.source.cameraPending);
  const [preferredFacing, setPreferredFacing] = useState<CameraFacingSelection>("environment");
  const activeFacing = liveSnapshot?.source.cameraFacing;
  const selectedFacing = cameraActive && activeFacing && activeFacing !== "unknown" ? activeFacing : preferredFacing;
  const photoReady = useIncisionStore((state) => state.snapshot?.workflowTools?.photoReady);
  const cameraBlocked = workflowPhotoCameraEnabled && !cameraActive && !(photoReady && liveSnapshot?.source.kind === "image");

  useEffect(() => {
    if (!cameraActive || workflowPhotoCameraEnabled) return;
    // Camera startup resets the wrinkle runtime. Re-apply the visible phone
    // controls afterwards so their pressed state and both render gates agree.
    setMobileRstlLayerVisible(true);
    setMobileWrinkleLayerVisible(true);
    writeWrinkleDisplayMode("both");
  }, [cameraActive]);

  return (
    <>
      <section className="mobile-workflow-dock" aria-label="移动端常用操作">
        <nav className="mobile-workflow-tabs" aria-label="工具分组">
          <button type="button" aria-expanded={panels?.selected === "refine"} onClick={() => togglePanel("refine")}>皮纹线调整</button>
          <button type="button" aria-expanded={panels?.selected === "texture"} onClick={() => togglePanel("texture")}>皱纹检测</button>
          <button type="button" aria-expanded={panels?.selected === "incision"} onClick={() => togglePanel("incision")}>切口设计</button>
        </nav>
        <div className="mobile-camera-actions">
          <Button variant="workbench" type="button" className="mobile-upload-action" disabled={!sourceControlsReady || cameraPending}
            title={sourceControlsReady ? undefined : "工作台正在初始化，请稍候"}
            onClick={() => liveCommands.source("upload_source")}>
            <span className="mobile-action-ring"><ImagePlus size={22} /></span><span>上传照片</span>
          </Button>
          <Button variant="workbenchPrimary" type="button" className="mobile-camera-action" aria-pressed={cameraActive}
            disabled={cameraBlocked || cameraPending}
            title={cameraBlocked ? workflowCameraPhotoRequired : undefined}
            onClick={() => liveCommands.source("camera_toggle",
              workflowPhotoCameraEnabled && !cameraActive ? { facing: selectedFacing } : undefined)}>
            <span className="mobile-action-ring"><Camera size={24} /></span>
            <span>{cameraPending ? "准备中…" : cameraActive ? "关闭摄像头" : "开启摄像头"}</span>
          </Button>
          <Button variant="workbench" type="button" className="mobile-flip-action"
            aria-label="翻转摄像头" title={selectedFacing === "environment" ? "切换到前置摄像头" : "切换到后置摄像头"}
            disabled={!sourceControlsReady || cameraPending || !workflowPhotoCameraEnabled}
            onClick={() => {
              const facing = selectedFacing === "environment" ? "user" : "environment";
              setPreferredFacing(facing);
              if (cameraActive) liveCommands.source("camera_toggle", { facing, switchCamera: true });
            }}>
            <span className="mobile-action-ring"><SwitchCamera size={22} /></span><span>翻转摄像头</span>
          </Button>
        </div>
        {liveSnapshot?.source.cameraError && <small className="mobile-camera-error" role="status">{liveSnapshot.source.cameraError}</small>}
      </section>
    </>
  );
}

/** Exports sit beside the canvas legend; camera-only mirroring stays on the image. */
export function MobileWorkflowExport() {
  const commands = useLiveControllerCommands();
  const snapshot = useLiveStore(state => state.snapshot);
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const hasSource = Boolean(snapshot?.source.kind);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (!host.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div ref={host} className="mobile-workflow-export">
    <button type="button" aria-label="照片视频导出" aria-expanded={open} onClick={() => setOpen(!open)}>导出</button>
    {open && <div className="mobile-export-options" role="group" aria-label="导出选项">
      <Button variant="workbench" disabled={!hasSource} onClick={() => { commands.source("image_export"); setOpen(false); }}><ImagePlus size={16} />导出图片</Button>
      <Button variant="workbench" disabled={!hasSource} aria-pressed={Boolean(snapshot?.recording)} onClick={() => { commands.source("recording_toggle"); setOpen(false); }}><Download size={16} />{snapshot?.recording ? "停止视频" : "导出视频"}</Button>
      <Button variant="workbench" disabled={!snapshot?.source.running || snapshot.source.kind === "image"} onClick={() => commands.source("pause_toggle")}>
        {snapshot?.source.paused ? <Play size={16} /> : <Pause size={16} />}{snapshot?.source.paused ? "继续" : "暂停"}
      </Button>
    </div>}
  </div>;
}

export function MobileWorkflowMirror() {
  const commands = useLiveControllerCommands();
  const snapshot = useLiveStore(state => state.snapshot);
  if (!snapshot?.source.running || snapshot.source.kind !== "camera") return null;
  return <button type="button" className="mobile-workflow-mirror" aria-label="水平镜像"
    aria-pressed={Boolean(snapshot.render.mirror)} disabled={snapshot.source.cameraPending || snapshot.source.paused}
    onClick={() => commands.render("mirror_toggle", !snapshot.render.mirror)}><FlipHorizontal2 size={18} />水平镜像</button>;
}

export function WorkflowLayerVisibilityButtons({ className = "", mobile = false, layers = ["rstl", "wrinkles", "tumorBoundary", "incision"] }: {
  className?: string;
  mobile?: boolean;
  layers?: readonly ("rstl" | "wrinkles" | "tumorBoundary" | "incision")[];
}) {
  const visibility = useSyncExternalStore(
    subscribeWorkflowLayerVisibility,
    workflowLayerVisibilitySnapshot,
    workflowLayerVisibilitySnapshot,
  );

  useEffect(() => {
    const select = document.querySelector<HTMLSelectElement>("#wrinkleDisplayMode");
    const sync = () => {
      const flags = displayModeFlags(readWrinkleDisplayMode());
      setMobileRstlLayerVisible(flags.rstl);
      setMobileWrinkleLayerVisible(flags.wrinkles);
    };
    select?.addEventListener("change", sync);
    return () => select?.removeEventListener("change", sync);
  }, []);

  const toggleWrinkleLayer = (layer: "rstl" | "wrinkles") => {
    const nextRstl = layer === "rstl" ? !visibility.rstl : visibility.rstl;
    const nextWrinkles = layer === "wrinkles" ? !visibility.wrinkles : visibility.wrinkles;
    setMobileRstlLayerVisible(nextRstl);
    setMobileWrinkleLayerVisible(nextWrinkles);
    if (nextRstl || nextWrinkles) {
      writeWrinkleDisplayMode(nextRstl && nextWrinkles ? "both" : nextRstl ? "rstl" : "wrinkles");
    }
  };

  return (
    <div className={`workflow-layer-grid ${className}`.trim()} role="group" aria-label="叠加图层显示开关">
      {layers.includes("rstl") && <Button variant="workbench" type="button" className={mobile ? "mobile-layer-toggle" : "workflow-layer-toggle"} aria-pressed={visibility.rstl} onClick={() => toggleWrinkleLayer("rstl")}>皮纹线</Button>}
      {layers.includes("wrinkles") && <Button variant="workbench" type="button" className={mobile ? "mobile-layer-toggle" : "workflow-layer-toggle"} aria-pressed={visibility.wrinkles} onClick={() => toggleWrinkleLayer("wrinkles")}>皱纹</Button>}
      {layers.includes("tumorBoundary") && <Button variant="workbench" type="button" className={mobile ? "mobile-layer-toggle" : "workflow-layer-toggle"} aria-pressed={visibility.tumorBoundary} onClick={() => setMobileTumorBoundaryVisible(!visibility.tumorBoundary)}>肿物边界</Button>}
      {layers.includes("incision") && <Button variant="workbench" type="button" className={mobile ? "mobile-layer-toggle" : "workflow-layer-toggle"} aria-pressed={visibility.incision} onClick={() => setMobileIncisionCandidateVisible(!visibility.incision)}>{mobile ? "切口" : "切口线"}</Button>}
    </div>
  );
}

export function MobileCandidateAdjustPanel() {
  const commands = useIncisionControllerCommands();
  const snapshot = useIncisionStore((state) => state.snapshot);
  const cameraMode = useLiveStore((state) => state.snapshot?.source.kind === "camera");
  const edit = snapshot?.edit;
  const candidateReady = Boolean(edit?.widthScaleVisible);
  const [scalePct, setScalePct] = useState("0");
  const [angleDeg, setAngleDeg] = useState("0");
  const cancelledGesture = useRef({ uniformScale: false, angleOffsetDeg: false });

  useEffect(() => {
    if (!edit) return;
    setScalePct(String(Math.max(0, Math.max(edit.lengthScalePct, edit.widthScalePct) - 100)));
    setAngleDeg(String(edit.angleOffsetDeg));
  }, [edit?.angleOffsetDeg, edit?.lengthScalePct, edit?.widthScalePct]);

  const previewUniformScale = (value: string) => {
    commands.edit("preview_edit", "uniformScale", value);
  };
  const commitUniformScale = (value: string) => {
    commands.edit("commit_edit", "uniformScale", value);
  };

  return (
    <section className="mobile-candidate-adjust" aria-label="移动端候选调整">
      <header>
        <div>
          <span>候选微调</span>
        </div>
      </header>
      <div className="mobile-adjust-field">
        <Label htmlFor="mobileFusiformScale">切口整体缩放 <FieldValue>{scalePct}%</FieldValue></Label>
        <RangeInput
          id="mobileFusiformScale"
          min="0"
          max="50"
          step="1"
          value={scalePct}
          disabled={cameraMode || !candidateReady}
          onPointerDown={() => { cancelledGesture.current.uniformScale = false; }}
          onInput={(event) => {
            const value = event.currentTarget.value;
            setScalePct(value);
            previewUniformScale(value);
          }}
          onPointerUp={(event) => {
            cancelledGesture.current.uniformScale = false;
            commitUniformScale(event.currentTarget.value);
          }}
          onPointerCancel={() => {
            cancelledGesture.current.uniformScale = true;
            commands.edit("cancel_edit", "uniformScale");
          }}
          onKeyUp={(event) => commitUniformScale(event.currentTarget.value)}
          onBlur={(event) => {
            if (cancelledGesture.current.uniformScale) {
              cancelledGesture.current.uniformScale = false;
              return;
            }
            commitUniformScale(event.currentTarget.value);
          }}
          onChange={(event) => setScalePct(event.currentTarget.value)}
        />
      </div>
      <div className="mobile-adjust-field">
        <Label htmlFor="mobileFusiformAngle">切口方向调整 <FieldValue>{Number(angleDeg) > 0 ? "+" : ""}{angleDeg}°</FieldValue></Label>
        <RangeInput
          id="mobileFusiformAngle"
          min="-35"
          max="35"
          step="1"
          value={angleDeg}
          disabled={cameraMode || !candidateReady}
          onPointerDown={() => { cancelledGesture.current.angleOffsetDeg = false; }}
          onInput={(event) => {
            const value = event.currentTarget.value;
            setAngleDeg(value);
            commands.edit("preview_edit", "angleOffsetDeg", value);
          }}
          onPointerUp={(event) => {
            cancelledGesture.current.angleOffsetDeg = false;
            commands.edit("commit_edit", "angleOffsetDeg", event.currentTarget.value);
          }}
          onPointerCancel={() => {
            cancelledGesture.current.angleOffsetDeg = true;
            commands.edit("cancel_edit", "angleOffsetDeg");
          }}
          onKeyUp={(event) => commands.edit("commit_edit", "angleOffsetDeg", event.currentTarget.value)}
          onBlur={(event) => {
            if (cancelledGesture.current.angleOffsetDeg) {
              cancelledGesture.current.angleOffsetDeg = false;
              return;
            }
            commands.edit("commit_edit", "angleOffsetDeg", event.currentTarget.value);
          }}
          onChange={(event) => setAngleDeg(event.currentTarget.value)}
        />
      </div>
    </section>
  );
}
