const TOUCH_POINTER_QUERY = "(any-pointer: coarse)";
const NARROW_VIEWPORT_QUERY = "(max-width: 560px)";
const TABLET_VIEWPORT_QUERY = "(min-width: 561px) and (max-width: 1400px)";
export type WorkflowLayoutMode = "desktop" | "tablet" | "mobile";

// Use only browser-exposed device families; do not request model identifiers or
// high-entropy fingerprinting hints. Resizing is not a change of device.
export function workflowLayoutMode(): WorkflowLayoutMode {
  if (typeof window === "undefined" || typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  const platform = navigator.platform || "";
  const hints = (navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean };
  }).userAgentData;
  const touchPoints = navigator.maxTouchPoints || 0;

  if (/iPhone|iPod|Windows Phone/i.test(ua)) return "mobile";
  if (/iPad/i.test(`${ua} ${platform}`) || (/Macintosh|MacIntel/i.test(`${ua} ${platform}`) && touchPoints > 1)) return "tablet";
  if (/Android/i.test(`${ua} ${hints?.platform || ""}`)) {
    return /Mobile/i.test(ua) || hints?.mobile === true ? "mobile" : "tablet";
  }
  if (/Tablet|PlayBook|Silk/i.test(ua)) return "tablet";
  if (hints?.mobile === true || /Mobile|HarmonyOS.*Phone/i.test(ua)) return "mobile";
  // Touchscreens and narrow windows do not turn desktop OSes into tablets.
  if (/Windows|Win32|Win64|macOS|Macintosh|MacIntel|Chrome OS|CrOS|Linux|X11/i.test(`${ua} ${platform} ${hints?.platform || ""}`)) return "desktop";

  // Preserve the previous touch/viewport rule only for unknown device families.
  const touch = touchPoints > 0 || window.matchMedia?.(TOUCH_POINTER_QUERY).matches;
  if (touch && window.matchMedia?.(NARROW_VIEWPORT_QUERY).matches) return "mobile";
  if (touch && window.matchMedia?.(TABLET_VIEWPORT_QUERY).matches) return "tablet";
  return "desktop";
}

export function tabletWorkflowViewportActive(): boolean {
  return workflowLayoutMode() === "tablet";
}

// Historical export retained for callers: mobile now means phone device family,
// including landscape and wide windows, rather than a narrow touch viewport.
export function narrowTouchWorkflowViewportActive(): boolean {
  return workflowLayoutMode() === "mobile";
}

export function phoneLandscapeActive(): boolean {
  if (typeof window === "undefined") return false;
  const orientation = window.screen?.orientation?.type;
  if (orientation?.startsWith("landscape")) return true;
  if (orientation?.startsWith("portrait")) return false;
  // Safari exposes a physical orientation angle. Do not infer rotation from a
  // viewport shortened by the on-screen keyboard.
  const angle = (window as Window & { orientation?: number }).orientation;
  if (typeof angle === "number") return Math.abs(angle) === 90;
  return Boolean(window.screen && window.screen.width > window.screen.height);
}

export function subscribeWorkflowViewport(listener: () => void): () => void {
  const touchMedia = window.matchMedia?.(TOUCH_POINTER_QUERY);
  touchMedia?.addEventListener?.("change", listener);
  window.addEventListener("resize", listener);
  window.addEventListener("orientationchange", listener);
  window.screen?.orientation?.addEventListener?.("change", listener);
  return () => {
    touchMedia?.removeEventListener?.("change", listener);
    window.removeEventListener("resize", listener);
    window.removeEventListener("orientationchange", listener);
    window.screen?.orientation?.removeEventListener?.("change", listener);
  };
}
