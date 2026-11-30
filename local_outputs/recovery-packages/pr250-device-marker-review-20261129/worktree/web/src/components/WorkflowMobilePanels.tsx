import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export type WorkflowMobilePanel = "texture" | "incision" | "refine";

export interface WorkflowMobilePanelLayout {
  mobile: boolean;
  selected: WorkflowMobilePanel | null;
  select: (panel: WorkflowMobilePanel | null) => void;
  slots: Record<WorkflowMobilePanel, HTMLDivElement>;
  markerActive: boolean;
  markerSlot: HTMLDivElement;
}

export const WorkflowMobilePanelContext = createContext<WorkflowMobilePanelLayout | null>(null);

export function useWorkflowMobilePanels() {
  return useContext(WorkflowMobilePanelContext);
}

/** Planning and candidate adjustment are always expanded, including on phones. */
export function WorkflowMobileDisclosure({ title, children }: { title: string; children: ReactNode }) {
  return <section className="workflow-mobile-disclosure" aria-label={title}>
    <h3 className="workflow-mobile-section-title">{title}</h3>{children}
  </section>;
}

/** Move a stable portal host, keeping the original controls and bindings alive. */
export function WorkflowMobileSection({ panel, children }: { panel: WorkflowMobilePanel; children: ReactNode }) {
  const layout = useWorkflowMobilePanels();
  if (!layout) return children;
  return <PlacedSection panel={panel} layout={layout}>{children}</PlacedSection>;
}

function PlacedSection({ panel, children, layout }: {
  panel: WorkflowMobilePanel;
  children: ReactNode;
  layout: WorkflowMobilePanelLayout;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.className = "workflow-mobile-section-host";
    return node;
  });
  const { mobile, slots, markerActive, markerSlot } = layout;
  useLayoutEffect(() => {
    const target = mobile ? panel === "incision" && markerActive ? markerSlot : slots[panel] : anchor.current;
    target?.append(host);
  }, [host, mobile, panel, slots, markerActive, markerSlot]);
  useLayoutEffect(() => () => host.remove(), [host]);
  return <><div ref={anchor} className="workflow-mobile-section-anchor" />{createPortal(children, host)}</>;
}
