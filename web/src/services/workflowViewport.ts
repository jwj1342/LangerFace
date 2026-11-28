const NARROW_VIEWPORT_QUERY = "(max-width: 560px)";
const TOUCH_POINTER_QUERY = "(any-pointer: coarse)";
const TABLET_VIEWPORT_QUERY = "(min-width: 561px) and (max-width: 1400px)";
const PREFERENCE_KEY = "langerface.workflow-layout";
const PREFERENCE_EVENT = "langerface:workflow-layout-changed";

export type WorkflowLayoutPreference = "auto" | "desktop" | "tablet";
export type WorkflowLayoutMode = "desktop" | "tablet" | "mobile";
let memoryPreference: WorkflowLayoutPreference | undefined;

export function getWorkflowLayoutPreference(): WorkflowLayoutPreference {
  if (memoryPreference) return memoryPreference;
  try {
    const value = window.localStorage.getItem(PREFERENCE_KEY);
    return value === "desktop" || value === "tablet" ? value : "auto";
  } catch { return "auto"; }
}

export function setWorkflowLayoutPreference(value: WorkflowLayoutPreference): void {
  memoryPreference = value;
  try { window.localStorage.setItem(PREFERENCE_KEY, value); } catch { /* Session-only when storage is unavailable. */ }
  window.dispatchEvent(new Event(PREFERENCE_EVENT));
}

export function workflowLayoutMode(): WorkflowLayoutMode {
  const preference = getWorkflowLayoutPreference();
  if (preference !== "auto") return preference;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "desktop";
  const touch = navigator.maxTouchPoints > 0 || window.matchMedia(TOUCH_POINTER_QUERY).matches;
  if (!touch) return "desktop";
  if (window.matchMedia(NARROW_VIEWPORT_QUERY).matches) return "mobile";
  // Choose a layout for available touch space, not a claimed physical device model.
  return window.matchMedia(TABLET_VIEWPORT_QUERY).matches ? "tablet" : "desktop";
}

export function tabletWorkflowViewportActive(): boolean {
  return workflowLayoutMode() === "tablet";
}

// This selects a compact touch UI, not a physical phone model. Hover capability
// can coexist with real touch input and must not disable that UI.
export function narrowTouchWorkflowViewportActive(): boolean {
  return workflowLayoutMode() === "mobile";
}

export function subscribeWorkflowViewport(listener: () => void): () => void {
  const media = [NARROW_VIEWPORT_QUERY, TOUCH_POINTER_QUERY, TABLET_VIEWPORT_QUERY].map((query) => window.matchMedia(query));
  const storageChanged = (event: StorageEvent) => {
    if (event.key !== null && event.key !== PREFERENCE_KEY) return;
    memoryPreference = undefined;
    listener();
  };
  for (const item of media) item.addEventListener("change", listener);
  window.addEventListener("resize", listener);
  window.addEventListener(PREFERENCE_EVENT, listener);
  window.addEventListener("storage", storageChanged);
  return () => {
    for (const item of media) item.removeEventListener("change", listener);
    window.removeEventListener("resize", listener);
    window.removeEventListener(PREFERENCE_EVENT, listener);
    window.removeEventListener("storage", storageChanged);
  };
}
