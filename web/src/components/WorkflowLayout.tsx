import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";

import { WorkbenchFrame } from "./WorkbenchLayout";
import { narrowTouchWorkflowViewportActive, tabletWorkflowViewportActive, subscribeWorkflowViewport } from "../services/workflowViewport";
import { useIncisionStore } from "../stores/incisionStore";
import { WorkflowMobilePanelContext, type WorkflowMobilePanel } from "./WorkflowMobilePanels";

interface WorkflowLayoutProps {
  liveRail: ReactNode;
  mobileOperations?: ReactNode;
  stage: ReactNode;
  incisionRail: ReactNode;
}

export function WorkflowLayout({ liveRail, mobileOperations, stage, incisionRail }: WorkflowLayoutProps) {
  const [mobileViewport, setMobileViewport] = useState(narrowTouchWorkflowViewportActive);
  const [tabletViewport, setTabletViewport] = useState(tabletWorkflowViewportActive);
  const markerActive = useIncisionStore(state => Boolean(state.snapshot?.workflowTools?.controlledMarkerMode));
  const paneRef = useRef<HTMLDivElement>(null);
  const incisionSlotRef = useRef<HTMLDivElement>(null);
  const [selected, select] = useState<WorkflowMobilePanel | null>(null);
  const [slots] = useState(() => Object.fromEntries(
    (["texture", "incision", "refine"] as const).map((name) => {
      const node = document.createElement("div");
      node.className = `workflow-mobile-panel-content workflow-mobile-${name}-content`;
      return [name, node];
    }),
  ) as Record<WorkflowMobilePanel, HTMLDivElement>);
  const [rails] = useState(() => {
    const rail = (label: string, className: string) => {
      const host = document.createElement("aside");
      host.className = `sidebar ${className}`;
      host.setAttribute("aria-label", label);
      return host;
    };
    return {
      live: rail("实时皮纹线操作台", "workflow-live-rail live-workbench"),
      incision: rail("切口规划操作台", "workflow-incision-rail incision-workbench"),
    };
  });

  useEffect(() => {
    const syncViewport = () => {
      setMobileViewport(narrowTouchWorkflowViewportActive());
      setTabletViewport(tabletWorkflowViewportActive());
    };
    syncViewport();
    return subscribeWorkflowViewport(syncViewport);
  }, []);

  useLayoutEffect(() => {
    if (mobileViewport && markerActive) select("incision");
  }, [mobileViewport, markerActive]);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    const root = pane?.parentElement;
    const canvas = root?.querySelector<HTMLCanvasElement>("#canvas");
    const wrap = canvas?.closest<HTMLElement>(".main-wrap");
    if (!mobileViewport || !pane || !root || !canvas || !wrap) return;
    const properties = ["--phone-photo-top", "--phone-photo-left", "--phone-photo-right", "--phone-photo-bottom-gap", "--phone-photo-panel-height"];
    let frame = 0;
    const update = () => {
      frame = 0;
      const bounds = wrap.getBoundingClientRect();
      const photo = canvas.getBoundingClientRect();
      const loaded = canvas.classList.contains("image-source") || canvas.classList.contains("refine-image-source");
      // Anchor chrome to the visible photo, not the letterboxed stage. This
      // never changes the canvas fit, zoom or pan, including while tools open.
      const top = loaded ? Math.max(bounds.top, photo.top) : bounds.top;
      const bottom = loaded ? Math.min(bounds.bottom, photo.bottom) : bounds.bottom;
      const left = loaded ? Math.max(bounds.left, photo.left) : bounds.left;
      const right = loaded ? Math.min(bounds.right, photo.right) : bounds.right;
      const values = [top - bounds.top, left - bounds.left, bounds.right - right,
        Math.max(0, pane.getBoundingClientRect().top - bottom), Math.max(80, (bottom - top) * 0.48)];
      properties.forEach((name, index) => root.style.setProperty(name, `${Math.round(values[index])}px`));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    const size = new ResizeObserver(schedule);
    size.observe(wrap);
    size.observe(canvas);
    const changes = new MutationObserver(schedule);
    changes.observe(canvas, { attributes: true, attributeFilter: ["class", "style", "width", "height"] });
    update();
    return () => {
      cancelAnimationFrame(frame);
      size.disconnect();
      changes.disconnect();
      properties.forEach(name => root.style.removeProperty(name));
    };
  }, [mobileViewport]);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    const root = pane?.parentElement;
    const stageNode = root?.querySelector(":scope > .stage");
    if (!pane || !root || !stageNode) throw new Error("工作流布局缺少画布或操作台容器");
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const preserveFocus = focused && (rails.live.contains(focused) || rails.incision.contains(focused));
    // Portal targets remain identical. Moving only these owned containers keeps
    // controller bindings, photo state and desktop keyboard order intact.
    if (mobileViewport) {
      if (rails.live.parentElement !== pane) pane.append(rails.live);
      incisionSlotRef.current?.append(rails.incision);
    } else if (tabletViewport) {
      if (rails.live.parentElement !== pane) pane.append(rails.live);
      if (rails.incision.parentElement !== pane) pane.append(rails.incision);
    } else {
      if (rails.live.parentElement !== root) root.insertBefore(rails.live, stageNode);
      if (rails.incision.parentElement !== root) root.append(rails.incision);
    }
    if (preserveFocus && focused !== document.activeElement) focused.focus({ preventScroll: true });
  }, [mobileViewport, tabletViewport, rails]);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    for (const name of ["texture", "incision", "refine"] as const) {
      pane.querySelector(`[data-mobile-panel-slot="${name}"]`)?.prepend(slots[name]);
    }
  }, [slots]);

  useLayoutEffect(() => () => {
    rails.live.remove();
    rails.incision.remove();
  }, [rails]);

  return (
    <WorkflowMobilePanelContext.Provider value={{ mobile: mobileViewport, selected, select, slots, markerActive }}>
    <WorkbenchFrame workspace="workflow" data-workflow-layout={mobileViewport ? "mobile" : tabletViewport ? "tablet" : "desktop"} data-workflow-mobile={String(mobileViewport)} data-mobile-marker-active={String(mobileViewport && markerActive)} data-mobile-panel={mobileViewport ? selected || "closed" : undefined}>
      {stage}
      <div ref={paneRef} className="workflow-mobile-operation-pane" aria-label={tabletViewport ? "平板操作台" : "移动端操作台"}>
        <div className="workflow-mobile-recovery-slot" />
        <section className="workflow-mobile-sheet" hidden={!mobileViewport || !selected} aria-label={selected === "texture" ? "皱纹检测" : selected === "incision" ? "切口设计" : "皮纹线调整"}>
          <header className="workflow-mobile-sheet-heading">
            <strong>{selected === "texture" ? "皱纹检测" : selected === "incision" ? "切口设计" : "皮纹线调整"}</strong>
            <button type="button" onClick={() => select(null)} aria-label="收起操作面板"><ChevronDown size={18} aria-hidden="true" /></button>
          </header>
          <div className="workflow-mobile-sheet-scroll">
            <div data-mobile-panel-slot="texture" hidden={selected !== "texture"} />
            <div data-mobile-panel-slot="incision" ref={incisionSlotRef} hidden={selected !== "incision"} />
            <div data-mobile-panel-slot="refine" hidden={selected !== "refine"} />
          </div>
        </section>
        {mobileViewport ? mobileOperations : null}
      </div>
      {createPortal(liveRail, rails.live, "workflow-live")}
      {createPortal(incisionRail, rails.incision, "workflow-incision")}
    </WorkbenchFrame>
    </WorkflowMobilePanelContext.Provider>
  );
}
