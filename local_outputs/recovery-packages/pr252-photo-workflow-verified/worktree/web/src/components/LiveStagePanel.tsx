import {
  StageCanvas,
  StageActions,
  StageMeta,
  StageOverlayMessage,
  StageShell,
  StageStatus,
  StageViewport,
  StageZoomStrip,
} from "./StageShell";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button } from "./ui/button";
import { presentCanvasFile } from "../services/canvasRecording";
import { captureCanvasWithSvgOverlay } from "../services/incisionExport";

type PhotoSavePicker = (options: {
  suggestedName: string;
  types: { accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

async function capturePhotoPng(canvas: HTMLCanvasElement): Promise<Blob> {
  const incision = canvas.parentElement?.querySelector<SVGSVGElement>("#workflowIncisionOverlay") ?? null;
  const image = await captureCanvasWithSvgOverlay(canvas, incision);
  return new Promise((resolve, reject) => {
    image.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG encoding failed"));
    }, "image/png");
  });
}

interface LiveStagePanelProps {
  compactWorkflowChrome?: boolean;
  workflowActions?: ReactNode;
  workflowOverlay?: ReactNode;
  workflowStatus?: ReactNode;
}

export function LiveStagePanel({
  compactWorkflowChrome = false,
  workflowActions,
  workflowOverlay,
  workflowStatus,
}: LiveStagePanelProps = {}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const copyMenuRef = useRef<HTMLDivElement>(null);
  const [photoActionError, setPhotoActionError] = useState("");

  useEffect(() => {
    const menu = copyMenuRef.current;
    if (!menu) return;
    const dismissOnOutsideClick = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.contains(event.target)) menu.hidePopover();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") menu.hidePopover();
    };
    document.addEventListener("pointerdown", dismissOnOutsideClick, true);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOnOutsideClick, true);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, []);

  function showPhotoMenu(event: MouseEvent<HTMLCanvasElement>) {
    const menu = copyMenuRef.current;
    if (!menu || !event.currentTarget.classList.contains("image-source")) return;
    event.preventDefault();
    setPhotoActionError("");
    menu.showPopover();
    const { clientWidth, clientHeight } = document.documentElement;
    menu.style.left = `${Math.max(0, Math.min(event.clientX, clientWidth - menu.offsetWidth))}px`;
    menu.style.top = `${Math.max(0, Math.min(event.clientY, clientHeight - menu.offsetHeight))}px`;
    menu.querySelector("button")?.focus({ preventScroll: true });
  }

  async function copyCurrentPhoto() {
    const canvas = canvasRef.current;
    if (!canvas?.classList.contains("image-source")) {
      copyMenuRef.current?.hidePopover();
      return;
    }
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
        throw new Error("Image clipboard unavailable");
      }
      // Request clipboard access during the click while the PNG is being prepared.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": capturePhotoPng(canvas) })]);
      copyMenuRef.current?.hidePopover();
    } catch {
      setPhotoActionError("无法复制图片，请使用「导出图片」保存当前画面。");
    }
  }

  async function saveCurrentPhoto() {
    const canvas = canvasRef.current;
    if (!canvas?.classList.contains("image-source")) {
      copyMenuRef.current?.hidePopover();
      return;
    }

    setPhotoActionError("");
    const filename = `rstl_${Date.now()}.png`;
    const picker = (window as Window & { showSaveFilePicker?: PhotoSavePicker }).showSaveFilePicker;
    try {
      // Open the picker during the click and snapshot the displayed image before awaiting it.
      const destination = picker?.call(window, {
        suggestedName: filename,
        types: [{ accept: { "image/png": [".png"] } }],
      }).catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "SecurityError") return null;
        throw error;
      });
      const [file, png] = await Promise.all([destination, capturePhotoPng(canvas)]);
      if (file) {
        const writable = await file.createWritable();
        await png.stream().pipeTo(writable);
      } else {
        presentCanvasFile(png, filename);
      }
      copyMenuRef.current?.hidePopover();
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        copyMenuRef.current?.hidePopover();
        return;
      }
      setPhotoActionError("无法保存图片，请重试。");
    }
  }

  return (
    <StageShell
      top={(
        <>
          <StageStatus id="livePill" hidden={compactWorkflowChrome} aria-hidden={compactWorkflowChrome}>待机</StageStatus>
          {workflowStatus}
          {workflowActions ? <StageActions className="workflow-stage-actions">{workflowActions}</StageActions> : null}
          <StageMeta id="fps" hidden={compactWorkflowChrome} aria-hidden={compactWorkflowChrome}>— fps</StageMeta>
        </>
      )}
    >
      <StageViewport>
        <video id="video" playsInline autoPlay muted />
        <StageCanvas id="canvas" mirror ref={canvasRef} width="1280" height="720"
          onContextMenu={workflowOverlay ? showPhotoMenu : undefined} />
        {workflowOverlay ? <svg id="workflowPhotoVectors" aria-hidden="true"
          preserveAspectRatio="none" style={{ display: "none" }} /> : null}
        {workflowOverlay}
        <StageOverlayMessage id="overlayMsg" hidden={compactWorkflowChrome} aria-hidden={compactWorkflowChrome}>
          点击「摄像头」或「上传照片」开始
        </StageOverlayMessage>
      </StageViewport>
      {workflowOverlay ? (
        <div ref={copyMenuRef} popover="manual" className="fixed inset-auto m-0 max-w-52 rounded-[4px] border-0 bg-transparent p-0">
          <div className="flex flex-col gap-1">
            <Button type="button" onClick={copyCurrentPhoto}>复制图片</Button>
            <Button type="button" onClick={saveCurrentPhoto}>图片另存为…</Button>
          </div>
          {photoActionError ? (
            <p role="status" className="m-0 rounded-[4px] border border-[#3e4b59] bg-[#151b23] p-2 text-xs text-[#e5eaf0]">
              {photoActionError}
            </p>
          ) : null}
        </div>
      ) : null}
      <StageZoomStrip id="zoomStrip" />
    </StageShell>
  );
}
