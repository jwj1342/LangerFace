import type { IncisionOverlayPayload } from "./dataSource.ts";

export const workflowPhotoCameraEnabled =
  import.meta.env?.VITE_WORKFLOW_PHOTO_CAMERA_EXPERIMENT === "true";

export const workflowCameraPhotoRequired = "请先上传一张清晰的单人照片，等待人脸定位完成。";

const overlayPhotos = new WeakMap<IncisionOverlayPayload, object>();

export function rememberWorkflowOverlayPhoto(overlay: IncisionOverlayPayload, photo: object): void {
  overlayPhotos.set(overlay, photo);
}

export function workflowOverlayMatchesPhoto(overlay: IncisionOverlayPayload | null, photo: unknown): boolean {
  return overlay !== null && overlayPhotos.get(overlay) === photo;
}

// A camera handoff temporarily has no media source while the old track closes.
// Only retain an overlay already tied to its reference photo, for this operation.
const cameraTransitions = new WeakMap<IncisionOverlayPayload, number>();
export function beginWorkflowCameraTransition(overlay: IncisionOverlayPayload | null): () => void {
  if (!overlay || !overlayPhotos.has(overlay)) return () => {};
  cameraTransitions.set(overlay, (cameraTransitions.get(overlay) || 0) + 1);
  return () => {
    const count = (cameraTransitions.get(overlay) || 1) - 1;
    if (count) cameraTransitions.set(overlay, count);
    else cameraTransitions.delete(overlay);
  };
}
export function workflowCameraTransitionRetainsOverlay(overlay: IncisionOverlayPayload | null): boolean {
  return overlay !== null && cameraTransitions.has(overlay);
}
