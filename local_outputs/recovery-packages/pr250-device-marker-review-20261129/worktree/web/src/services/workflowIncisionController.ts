import * as Comlink from "comlink";
import { narrowTouchWorkflowViewportActive } from "./workflowViewport";
import { MarkerRunDiagnostics, auditMarkerDiagnosticExport, diagnosticReplayMismatches, type RunInput, type DiagnosticRun, type WorkflowDiagnosticSnapshot } from "./controlledMarkerRunDiagnostics";

import {
  INCISION_CONTROLLER_STATE_EVENT,
  INCISION_EDIT_REACT_COMMAND_EVENT,
  INCISION_LIBRARY_REACT_COMMAND_EVENT,
  INCISION_REVIEW_REACT_COMMAND_EVENT,
  INCISION_SECONDARY_CUE_REACT_COMMAND_EVENT,
  INCISION_TUMOR_REACT_COMMAND_EVENT,
  LIVE_CONTROLLER_STATE_EVENT,
  WORKFLOW_INCISION_TOOL_REACT_COMMAND_EVENT,
} from "../lib/controllerEvents";
import {
  WORKFLOW_INCISION_TOOL_COMMANDS,
  MARKER_DIAGNOSTIC_COMMANDS,
  bindWindowControllerEvents,
  dispatchControllerEvent,
  readControllerCommandDetail,
} from "../lib/controllerCommand";
import {
  readIncisionEditCommand,
  readIncisionLibraryCommand,
  readIncisionReviewCommand,
  readIncisionSecondaryCueCommand,
  readIncisionTumorCommand,
} from "./incisionCommandSchemas";
import {
  cloneIncisionEdit,
  incisionEditIsActive,
  neutralIncisionEdit,
  type IncisionEdit,
} from "./incisionEditHistory";
import {
  CONTROLLED_MARKER_DETECTOR_VERSION,
  CONTROLLED_MARKER_DETECTOR_PROFILE,
  detectControlledMarker as detectControlledMarkerBaseline,
  detectControlledMarkerAsync as detectControlledMarker,
  type ControlledMarkerDetection,
} from "./controlledMarkerDetectionProfile";
import { dataSource } from "./dataSource";
import { auditExportPayload } from "./exportPrivacy";
import { FREEHAND_MARKER_DISABLED_MESSAGE, controlledMarkerFailureMessage, diagnosticCandidateBlockMessage, engineeringBlockMessage, guardrailLabel, reasonLabel, regionLabel, reviewStatusLabel, subunitLabel } from "./incisionClinicalCopy";
import { buildLocalIncisionPrivacyAudit, normalizeSecondaryCuePayload } from "./incisionAuxiliaryEvidence";
import {
  buildReviewExportPayload,
  buildTumorExportPayload,
  downloadCanvasWithSvgOverlayPng,
  downloadText,
} from "./incisionExport";
import { compileIncisionOverlay, pointToSurfaceRef, type SurfaceRef } from "./incisionOverlay";
import { incisionOverlayScreenStyle } from "./incisionOverlayStyle";
import {
  buildForeheadSurfaceLandmarks,
  buildIncisionPhotoGeometry,
  candidateEndpointSurfaceRefs,
  incisionPhotoLayerContract,
  incisionPhotoStatusPresentation,
  incisionPhotoSkinVisibility,
  pointsToSurfaceRefs,
  queryIncisionPhotoRstlDirection,
  recoverPhotoFaceEdgeSurfaceRef,
  surfaceRefToModelPoint,
  type IncisionPhotoGeometry,
  type ProjectedRstlLineInput,
} from "./incisionPhotoPlanning";
import { stablePhotoPixelsPerMm } from "./incisionPhotoRuntime";
import { buildIncisionResultPresentation } from "./incisionPresenter";
import {
  assessDiagnosticReviewAcknowledgement,
  assessReviewReadiness,
  buildReviewGate,
  reviewForCandidateRecord,
} from "./incisionReviewPolicy";
import {
  buildCandidateEditSession,
  buildIncisionReviewRecord,
  buildIncisionReviewReport,
  findSensitiveStructureInspection,
  transitionIncisionReviewRecord,
} from "./incisionReviewRecords";
import {
  buildIncisionAssetLoadingSnapshot,
  buildIncisionCandidateSnapshot,
  buildIncisionControllerSnapshot,
  buildIncisionEditSnapshot,
  buildIncisionHeadAssetSnapshot,
  buildIncisionPrivacyAuditSnapshot,
  buildIncisionReviewSnapshot,
  buildIncisionSavedCandidateSummaries,
  buildIncisionSecondaryCueSnapshot,
  type IncisionHeadAssetState,
  type IncisionResultViewState,
} from "./incisionSnapshots";
import { resolveIncisionAtlas } from "./incisionAtlasSource";
import { requestFrame } from "./pipeline";
import {
  sourcePointToSurfaceRef,
  surfaceRefToSourcePoint,
  type PhotoPlanningFrameState,
} from "./photoPlanningController";
import { add3, scale3, tangentFrame } from "./incisionSceneGeometry";
import {
  classifyRegion,
  compareCandidateRecords,
  summarizeTumorBoundary,
  summarizeTumorInputQuality,
  unitsPerMmFromVertices,
  workflowTraceGate,
} from "./incisionTools";
import { applyCandidateEdit } from "./incisionWorkflowTools";
import {
  inspectTumorEngineeringExclusions,
  tumorPointEngineeringExclusionMessage,
} from "./incisionToolCore";
import {
  buildTumorInput,
  importedTumorFormState,
  withControlledMarkerProvenance,
} from "./tumorInput";
import { finishRefine2d } from "./liveRefine2d";
import { modelState, renderState, sourceState, type EditableRefineLine } from "./liveState";
import { rememberWorkflowOverlayPhoto, workflowOverlayMatchesPhoto, workflowCameraTransitionRetainsOverlay } from "./workflowPhotoCamera.ts";
import { resetImageView } from "./liveCanvasFit";
import type { LiveControllerSnapshot } from "./liveSnapshots";
import type { VisibilityPredicate } from "./foreheadVisibility";
import type { Triangle, Vec3 } from "./softBody";
import { vertexNormals } from "./three3d";
import {
  beginWorkflowPointerIntent,
  completesWorkflowCanvasClick,
  updateWorkflowPointerIntent,
  workflowFusiformSvgPath,
  workflowCandidateDisplayAllowed,
  workflowPhotoCandidatePresentation,
  workflowDiagnosticCandidateVisible,
  workflowDiagnosticCandidateOutline,
  workflowDiagnosticFusiformSvgPath,
  workflowEquivalentAreaEllipseRadii,
  workflowProjectionStatusMayOverride,
  workflowPhotoSurfaceReferenceRecoveryEligible,
  workflowVisibilityLimitedReferenceDisplayActive,
  workflowUpperForeheadSurfaceRecoveryActive,
  workflowBoundaryCentroid,
  workflowBoundaryModeTransition,
  workflowClosedBoundarySvgPath,
  workflowFreehandContinuationAllowed,
  workflowFreehandToggleAction,
  workflowFocusViewportPoint,
  workflowFusiformEditBase,
  workflowFusiformPlaneNormal,
  workflowInvalidationNeedsLiveFrame,
  workflowLiveOverlayChanged,
  workflowMarkerRequestStillCurrent,
  workflowCenteredLinearPath,
  workflowPhotoBoundaryEnclosingDiameterMm,
  workflowPhotoEllipseBoundary,
  workflowPhotoOpeningIntersection,
  workflowPhotoTumorOpeningIntersection,
  workflowPhotoTumorOutline,
  workflowPlanningClientPoint,
  workflowPhotoDetectionFeedback,
  workflowScanCircleGeometry,
  recoverWorkflowFreehandBoundary,
  type SvgPoint,
  type WorkflowMarkerRequestSnapshot,
  type WorkflowPointerIntent,
} from "./workflowControllerUtils";
import { planIncisionWithWorkflowFallback } from "./workflowPlanner";
import {
  createWorkflowWorkerClient,
  withWorkflowTimeout,
  WORKFLOW_WORKER_TIMEOUT_MS,
  type WorkflowWorkerClient,
} from "./workflowWorkerClient";
import {
  CONTROLLED_MARKER_MAX_SCAN_DIAMETER_MM,
  CONTROLLED_MARKER_MIN_SCAN_DIAMETER_MM,
} from "./controlledMarkerUiConfig";

type DynamicRecord = Record<string, any>;
function mobileWorkflowViewportActive(): boolean {
  return narrowTouchWorkflowViewportActive();
}

function isMobileWorkflowTouch(event: PointerEvent): boolean {
  return event.pointerType === "touch" && mobileWorkflowViewportActive();
}
type Cleanup = () => void;

interface RepairStroke {
  points: Array<{ x: number; y: number }>;
  widthPx: number;
}

interface RejectedMarkerPreview {
  boundary: SvgPoint[];
  sourceRevision: number;
  requestId: number;
  parameters: WorkflowMarkerRequestSnapshot;
  reasons: string[];
}

interface WorkflowIncisionState {
  mounted: boolean;
  root: HTMLElement;
  verts: Vec3[];
  tris: Triangle[];
  atlas: DynamicRecord | null;
  headAsset: IncisionHeadAssetState | null;
  normals: Vec3[];
  unitsPerMm: number;
  centerRef: SurfaceRef | null;
  boundaryRefs: SurfaceRef[];
  boundaryPhotoPoints: SvgPoint[];
  boundaryPhotoRevision: number | null;
  boundaryDrawingPointerId: number | null;
  boundaryDrawingStartIndex: number | null;
  boundaryClosed: boolean;
  controlledBoundary: boolean;
  controlledBoundaryPhotoDiameterMm: number | null;
  boundaryActive: boolean;
  kind: "cutaneous" | "subcutaneous";
  diameterMm: number;
  depthMm: number;
  marginMm: 0;
  author: string;
  boundaryMode: "ellipse" | "freehand";
  ellipseRatio: 100;
  baseResult: DynamicRecord | null;
  edit: IncisionEdit;
  result: DynamicRecord | null;
  saved: DynamicRecord[];
  activeReviewRecordId: string | null;
  candidateSourceRevision: number | null;
  secondaryCues: DynamicRecord | null;
  review: { status: string; reviewer: string; notes: string };
  reviewAttention: "reviewer" | "decision" | "notes" | null;
  generationCount: number;
  stageStatus: string;
  stageStatusTone: "normal" | "warning";
  loading: boolean;
  workflowBusy: boolean;
  selectionMode: boolean;
  markerMode: boolean;
  markerBusy: boolean;
  markerRequestId: number;
  repairAvailable: boolean;
  repairMode: boolean;
  repairStrokes: RepairStroke[];
  repairDrawing: RepairStroke | null;
  markerSeed: { x: number; y: number } | null;
  markerPendingSeed: { x: number; y: number } | null;
  markerPointerSource: { x: number; y: number } | null;
  mobileMarkerTouchIntent: WorkflowPointerIntent | null;
  mobileTouchPointers: Set<number>;
  mobileTouchGestureActive: boolean;
  markerPreviewSuppressed: boolean;
  markerSourceRevision: number | null;
  rejectedMarkerPreview: RejectedMarkerPreview | null;
  controlledMarkerScale: { sourceRevision: number; pixelsPerMm: number } | null;
  scanDiameterMm: number;
  worker: WorkflowWorkerClient | null;
  workerFailed: boolean;
  workflowRequestId: number;
  candidateRecomputeTimer: number | null;
  mobileEditPreviewFrame: number | null;
  pendingClick: WorkflowPointerIntent | null;
  photoFrameRevision: number | null;
  photoFrameLandmarks: readonly Vec3[] | null;
  photoSurfaceLandmarks: Vec3[];
  photoSkinVisible: VisibilityPredicate | null;
  geometryRevision: number;
  cachedGeometryRevision: number;
  cachedGeometryFrameRevision: number | null;
  cachedPhotoGeometry: IncisionPhotoGeometry | null;
  photoEllipseBoundaryCache: { key: string; refs: SurfaceRef[] } | null;
  cleanup: Cleanup | null;
  liveSnapshot: LiveControllerSnapshot | null;
  lastPublishedPhotoReady: boolean;
  lastPublishedPhotoDetectionKey: string | null;
  lastSourceRevision: number | null;
  lastProjectedRstlFingerprint: string | null;
  candidateRstlFingerprint: string | null;
  pendingRstlFingerprint: string | null;
}

const EMPTY_RESULT_VIEW: IncisionResultViewState = {
  candidateType: "—",
  candidateLength: "—",
  candidateWidth: "—",
  candidateTipAngle: "—",
  rstlDeviation: "—",
  directionConfidence: "—",
  directionTitle: "",
  region: "—",
  regionTitle: "",
  guardrailLabel: "—",
  guardrailWarn: false,
  workflowSummary: "尚未生成。",
  directionSource: "方向依据：尚未生成。",
  directionSourceWarn: false,
  workflowGate: "工作流工具门控：尚未生成。",
  workflowGateWarn: false,
  workflowGateTitle: "",
  workflowComparison: "工作流候选比较：尚未生成。",
  workflowComparisonWarn: false,
  workflowComparisonTitle: "",
  nextStep: "请先上传照片并在中央画布选择肿物。",
  guardrailDetails: "保护规则尚未运行。",
  guardrailDetailsWarn: false,
  guardrailDetailsDanger: false,
};

let activeState: WorkflowIncisionState | null = null;

function createState(root: HTMLElement): WorkflowIncisionState {
  return {
    mounted: true,
    root,
    verts: [],
    tris: [],
    atlas: null,
    headAsset: null,
    normals: [],
    unitsPerMm: 1,
    centerRef: null,
    boundaryRefs: [],
    boundaryPhotoPoints: [],
    boundaryPhotoRevision: null,
    boundaryDrawingPointerId: null,
    boundaryDrawingStartIndex: null,
    boundaryClosed: false,
    controlledBoundary: false,
    controlledBoundaryPhotoDiameterMm: null,
    boundaryActive: false,
    kind: "cutaneous",
    diameterMm: 8,
    depthMm: 6,
    marginMm: 0,
    author: "clinician",
    boundaryMode: "ellipse",
    ellipseRatio: 100,
    baseResult: null,
    edit: neutralIncisionEdit(),
    result: null,
    saved: [],
    activeReviewRecordId: null,
    candidateSourceRevision: null,
    secondaryCues: null,
    review: { status: "pending_clinician_confirmation", reviewer: "", notes: "" },
    reviewAttention: null,
    generationCount: 0,
    stageStatus: "加载切口规划资产",
    stageStatusTone: "normal",
    loading: true,
    workflowBusy: false,
    selectionMode: false,
    markerMode: false,
    markerBusy: false,
    markerRequestId: 0,
    repairAvailable: false,
    repairMode: false,
    repairStrokes: [],
    repairDrawing: null,
    markerSeed: null,
    markerPendingSeed: null,
    markerPointerSource: null,
    mobileMarkerTouchIntent: null,
    mobileTouchPointers: new Set<number>(),
    mobileTouchGestureActive: false,
    markerPreviewSuppressed: false,
    markerSourceRevision: null,
    rejectedMarkerPreview: null,
    controlledMarkerScale: null,
    scanDiameterMm: 20,
    worker: null,
    workerFailed: false,
    workflowRequestId: 0,
    candidateRecomputeTimer: null,
    mobileEditPreviewFrame: null,
    pendingClick: null,
    photoFrameRevision: null,
    photoFrameLandmarks: null,
    photoSurfaceLandmarks: [],
    photoSkinVisible: null,
    geometryRevision: 0,
    cachedGeometryRevision: -1,
    cachedGeometryFrameRevision: null,
    cachedPhotoGeometry: null,
    photoEllipseBoundaryCache: null,
    cleanup: null,
    liveSnapshot: null,
    lastPublishedPhotoReady: false,
    lastPublishedPhotoDetectionKey: null,
    lastSourceRevision: sourceState.planning2d?.getFrameState().revision ?? null,
    lastProjectedRstlFingerprint: null,
    candidateRstlFingerprint: null,
    pendingRstlFingerprint: null,
  };
}

function resetFreehandPhotoBoundary(state: WorkflowIncisionState, clearRefs = false) {
  state.boundaryPhotoPoints = [];
  state.boundaryPhotoRevision = null;
  state.boundaryDrawingPointerId = null;
  state.boundaryDrawingStartIndex = null;
  state.boundaryClosed = false;
  if (clearRefs) {
    state.boundaryRefs = [];
    state.controlledBoundaryPhotoDiameterMm = null;
  }
}

function clearTumorBoundaryForCenterSelection(state: WorkflowIncisionState) {
  resetFreehandPhotoBoundary(state, true);
  state.controlledBoundary = false;
  state.controlledBoundaryPhotoDiameterMm = null;
}

function fallbackHeadAsset(): IncisionHeadAssetState {
  return {
    id: "pending",
    label: "皮纹线资产加载中",
    topologyId: "unknown",
    topologyVersion: "unknown",
    vertexCount: 0,
    triangleCount: 0,
    atlasTopologyId: null,
    atlasLineCount: 0,
    mode: "unknown",
    atlasProvenance: null,
    atlasContract: null,
    statusLabel: "资产加载中",
    warnings: [],
  };
}

function rootInput(state: WorkflowIncisionState, id: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  return state.root.querySelector(`#${CSS.escape(id)}`);
}

function setStatus(state: WorkflowIncisionState, message: string, tone: "normal" | "warning" = "normal") {
  state.stageStatus = message;
  state.stageStatusTone = tone;
}

function currentReview(state: WorkflowIncisionState) {
  const statusControl = rootInput(state, "reviewDecision");
  const reviewerControl = rootInput(state, "reviewerName");
  const notesControl = rootInput(state, "reviewNotes");
  const status = String(statusControl ? statusControl.value : state.review.status);
  const reviewer = String(reviewerControl ? reviewerControl.value : state.review.reviewer).trim();
  const notes = String(notesControl ? notesControl.value : state.review.notes).trim();
  state.review = { status, reviewer, notes };
  return state.review;
}

function privacyAudit(state: WorkflowIncisionState) {
  return buildLocalIncisionPrivacyAudit(Boolean(state.secondaryCues));
}

function secondaryCueSummary(state: WorkflowIncisionState) {
  if (!state.secondaryCues) return { present: false, manual_confirmed: false, used_for_geometry: false };
  const confirmed = (rootInput(state, "secondaryCueConfirmed") as HTMLInputElement | null)?.checked === true;
  return { present: true, ...state.secondaryCues, manual_confirmed: confirmed };
}

function modelPoint(state: WorkflowIncisionState, ref: SurfaceRef | null): Vec3 | null {
  return ref ? surfaceRefToModelPoint(ref, state.verts, state.tris) : null;
}

function nearestVertex(state: WorkflowIncisionState, point: Vec3): number {
  let best = 0;
  let distance = Number.POSITIVE_INFINITY;
  state.verts.forEach((candidate, index) => {
    const next = Math.hypot(candidate[0] - point[0], candidate[1] - point[1], candidate[2] - point[2]);
    if (next < distance) {
      distance = next;
      best = index;
    }
  });
  return best;
}

function photoPixelsPerMmAt(
  state: WorkflowIncisionState,
  point: { x: number; y: number },
  photoLandmarks: readonly Vec3[],
): number | null {
  if (!(state.unitsPerMm > 0)) return null;
  const ref = sourcePointToSurfaceRef(point, photoLandmarks, state.tris);
  const triangle = ref ? state.tris[ref.tri] : null;
  if (!triangle) return null;
  const ratios: number[] = [];
  for (const [firstIndex, secondIndex] of [[0, 1], [1, 2], [2, 0]] as const) {
    const firstPhoto = photoLandmarks[triangle[firstIndex]];
    const secondPhoto = photoLandmarks[triangle[secondIndex]];
    const firstModel = state.verts[triangle[firstIndex]];
    const secondModel = state.verts[triangle[secondIndex]];
    if (!firstPhoto || !secondPhoto || !firstModel || !secondModel) continue;
    const photoLength = Math.hypot(firstPhoto[0] - secondPhoto[0], firstPhoto[1] - secondPhoto[1]);
    const modelLengthMm = Math.hypot(
      firstModel[0] - secondModel[0],
      firstModel[1] - secondModel[1],
      firstModel[2] - secondModel[2],
    ) / state.unitsPerMm;
    if (photoLength > 0 && modelLengthMm > 1e-6) ratios.push(photoLength / modelLengthMm);
  }
  ratios.sort((first, second) => first - second);
  return ratios.length ? ratios[Math.floor(ratios.length / 2)] : null;
}

function controlledMarkerPixelsPerMm(
  state: WorkflowIncisionState,
  frame: PhotoPlanningFrameState,
  point: { x: number; y: number },
  photoLandmarks: readonly Vec3[],
): number | null {
  if (state.controlledMarkerScale?.sourceRevision === frame.revision) {
    return state.controlledMarkerScale.pixelsPerMm;
  }
  const pixelsPerMm = stablePhotoPixelsPerMm(
    photoLandmarks,
    frame.triangles,
    state.verts,
    state.unitsPerMm,
  );
  if (pixelsPerMm && pixelsPerMm > 0) {
    state.controlledMarkerScale = { sourceRevision: frame.revision, pixelsPerMm };
    return pixelsPerMm;
  }
  return photoPixelsPerMmAt(state, point, photoLandmarks);
}

function workflowPhotoProjection(
  state: WorkflowIncisionState,
  frame: PhotoPlanningFrameState,
): { surfaceLandmarks: Vec3[]; skinVisible: VisibilityPredicate | null } | null {
  if (frame.kind !== "image" || !frame.landmarks?.length) return null;
  if (state.photoFrameRevision === frame.revision && state.photoFrameLandmarks === frame.landmarks) {
    return { surfaceLandmarks: state.photoSurfaceLandmarks, skinVisible: state.photoSkinVisible };
  }
  state.controlledMarkerScale = null;
  state.photoFrameRevision = frame.revision;
  state.photoFrameLandmarks = frame.landmarks;
  state.photoSurfaceLandmarks = buildForeheadSurfaceLandmarks(frame.landmarks);
  state.photoSkinVisible = null;
  if (frame.source && frame.width > 0 && frame.height > 0) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = frame.width;
      canvas.height = frame.height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (context) {
        context.drawImage(frame.source as CanvasImageSource, 0, 0, frame.width, frame.height);
        state.photoSkinVisible = incisionPhotoSkinVisibility(
          context,
          frame.width,
          frame.height,
          [...frame.landmarks],
        );
      }
    } catch {
      state.photoSkinVisible = null;
    }
  }
  state.cachedPhotoGeometry = null;
  state.cachedGeometryFrameRevision = null;
  state.photoEllipseBoundaryCache = null;
  return { surfaceLandmarks: state.photoSurfaceLandmarks, skinVisible: state.photoSkinVisible };
}

function workflowSurfaceRefAtSource(
  state: WorkflowIncisionState,
  frame: PhotoPlanningFrameState,
  point: { x: number; y: number },
  trustProjectedSurface = false,
): SurfaceRef | null {
  const projection = workflowPhotoProjection(state, frame);
  if (!projection || !frame.landmarks?.length) return null;
  const ref = sourcePointToSurfaceRef(point, projection.surfaceLandmarks, state.tris);
  if (ref) {
    const rawRef = sourcePointToSurfaceRef(point, frame.landmarks, state.tris);
    if (!rawRef && !trustProjectedSurface
      && projection.skinVisible && !projection.skinVisible([point.x, point.y, 0])) return null;
    return ref;
  }
  if (projection.skinVisible && !projection.skinVisible([point.x, point.y, 0])) return null;
  return recoverPhotoFaceEdgeSurfaceRef(point, projection.surfaceLandmarks, state.tris)?.ref || null;
}

function workflowPhotoGeometry(
  state: WorkflowIncisionState,
  frame: PhotoPlanningFrameState,
): IncisionPhotoGeometry | null {
  if (
    state.cachedGeometryRevision === state.geometryRevision
    && state.cachedGeometryFrameRevision === frame.revision
  ) return state.cachedPhotoGeometry;
  state.cachedGeometryRevision = state.geometryRevision;
  state.cachedGeometryFrameRevision = frame.revision;
  state.cachedPhotoGeometry = null;
  const projection = workflowPhotoProjection(state, frame);
  const candidate = state.result?.candidate;
  if (!projection || !frame.landmarks?.length || !candidate?.polyline?.length) return null;
  const candidatePath = candidate.type === "linear"
    ? workflowCenteredLinearPath(candidate.polyline, candidate.center || state.result?.tumor?.center)
    : candidate.polyline;
  const candidateRefs = pointsToSurfaceRefs(candidatePath, state.verts, state.tris);
  const endpointRefs = candidateEndpointSurfaceRefs(
    candidatePath,
    candidateRefs,
    candidate.endpoints || [],
    state.verts,
    state.tris,
  );
  const boundaryRefs = state.boundaryRefs.length >= 3
    ? state.boundaryRefs
    : state.kind === "cutaneous"
      ? ellipseBoundaryRefs(state)
      : [];
  const layerContract = incisionPhotoLayerContract(state.kind, candidate.type);
  const needsPhotoScale = layerContract.showDiameterEstimate
    || (state.kind === "cutaneous" && candidate.type === "fusiform");
  const photoPixelsPerMm = needsPhotoScale
    ? stablePhotoPixelsPerMm(
      projection.surfaceLandmarks,
      frame.triangles,
      state.verts,
      state.unitsPerMm,
    )
    : null;
  const centerSource = state.centerRef
    ? surfaceRefToSourcePoint(state.centerRef, projection.surfaceLandmarks, state.tris)
    : null;
  const currentPhotoBoundary = state.boundaryClosed
    && state.boundaryPhotoRevision === frame.revision
    && state.boundaryPhotoPoints.length >= 3
    ? state.boundaryPhotoPoints.map((point) => [point.x, point.y, 0] as Vec3)
    : undefined;
  const photoBoundary = currentPhotoBoundary || (state.kind === "cutaneous"
    && !state.controlledBoundary
    && state.boundaryMode === "ellipse"
    && centerSource
    && photoPixelsPerMm
    ? workflowPhotoEllipseBoundary({
      center: centerSource,
      diameterMm: state.diameterMm,
      ellipseRatio: state.ellipseRatio,
      pixelsPerMm: photoPixelsPerMm,
    }).map((point) => [point.x, point.y, 0] as Vec3)
    : undefined);
  state.cachedPhotoGeometry = buildIncisionPhotoGeometry({
    landmarks: [...frame.landmarks],
    surfaceLandmarks: projection.surfaceLandmarks,
    triangles: state.tris,
    atlasLines: activeAtlas(state)?.lines || [],
    projectedRstlLines: activeProjectedRstlLines(),
    centerRef: state.centerRef,
    diameterEstimateRefs: [],
    photoDiameterEstimateMm: undefined,
    photoPixelsPerMm: photoPixelsPerMm || undefined,
    candidateLengthMm: Number(candidate.length_mm),
    candidateBoundaryFitScale: candidate.type === "fusiform"
      ? Math.max(1, Number(state.edit.length_scale || 1), Number(state.edit.width_scale || 1)) : undefined,
    candidateMarginMm: state.marginMm,
    boundaryRefs,
    photoBoundary,
    candidateRefs,
    endpointRefs,
    candidateType: candidate.type,
    candidateAspectRatio: candidate.type === "fusiform"
      ? Number(candidate.length_mm) / Math.max(1e-9, Number(candidate.width_mm))
      : undefined,
    candidateAxisCoverageRatio: candidate.type === "fusiform"
      ? Number(candidate.metrics?.axis_coverage_required_mm || 0) / Math.max(1e-9, Number(candidate.length_mm))
      : undefined,
    candidateTipAngleDeg: candidate.type === "fusiform" ? Number(candidate.tip_angle_deg) : undefined,
    candidateDirectionEdited: candidate.type === "fusiform"
      && Math.abs(Number(state.edit.angle_offset_deg)) > 1e-9,
    candidateSkinVisible: projection.skinVisible || undefined,
  });
  return state.cachedPhotoGeometry;
}

function upperForeheadSurfaceRecoveryActive(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry | null,
): boolean {
  const diagnostics = geometry?.candidateProjection.smoothingDiagnostics;
  return Boolean(geometry && workflowUpperForeheadSurfaceRecoveryActive({
    canonicalSurfaceOnly: workflowPhotoSurfaceReferenceRecoveryEligible(state.result),
    projectionValid: geometry.candidateProjection.valid,
    smoothingMode: geometry.candidateProjection.smoothingMode,
    meshOutsideCount: diagnostics?.photoSurfaceMeshOutsideCount,
    surfaceOutsideCount: diagnostics?.photoSurfaceOutsideCount,
    rstlSupportedMeshOutsideCount: diagnostics?.photoRstlSupportedMeshOutsideCount,
    upperForeheadPointCount: diagnostics?.photoRstlSupportedUpperForeheadPointCount,
    pointCount: diagnostics?.photoSurfacePointCount,
  }));
}

function visibilityLimitedReferenceGeometry(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry | null,
): boolean {
  return Boolean(geometry && workflowVisibilityLimitedReferenceDisplayActive({
    canonicalSurfaceOnly: true,
    projectionValid: geometry.candidateProjection.valid,
    smoothingMode: geometry.candidateProjection.smoothingMode,
    visibilityLimited: geometry.candidateProjection.visibilityLimited,
    hiddenPointCount: geometry.candidateProjection.hiddenPointCount,
    visibleFraction: geometry.candidateProjection.visibleFraction,
    openingIntersection: visibilityLimitedPhotoOpeningIntersection(state, geometry),
  }));
}

function visibilityLimitedReferenceRecoveryActive(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry | null,
): boolean {
  return Boolean(geometry && workflowVisibilityLimitedReferenceDisplayActive({
    canonicalSurfaceOnly: workflowPhotoSurfaceReferenceRecoveryEligible(state.result),
    projectionValid: geometry.candidateProjection.valid,
    smoothingMode: geometry.candidateProjection.smoothingMode,
    visibilityLimited: geometry.candidateProjection.visibilityLimited,
    hiddenPointCount: geometry.candidateProjection.hiddenPointCount,
    visibleFraction: geometry.candidateProjection.visibleFraction,
    openingIntersection: visibilityLimitedPhotoOpeningIntersection(state, geometry),
  }));
}

function visibilityLimitedPhotoOpeningIntersection(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry | null,
): string | null {
  if (geometry?.candidateProjection.smoothingMode !== "limitedVisibility") return null;
  const landmarks = sourceState.planning2d?.getFrameState().landmarks;
  const outline = geometry.fusiformRendering?.outline;
  if (!landmarks || landmarks.length < 468 || !outline || outline.length < 4) {
    return "photo-opening-check-unavailable";
  }
  return workflowPhotoOpeningIntersection(
    outline.slice(0, -1).map((point) => ({ x: point[0], y: point[1] })),
    landmarks,
    { vertices: state.verts, triangles: state.tris },
  );
}

function photoDiagnosticOpeningIntersection(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry | null,
): string | null {
  const landmarks = sourceState.planning2d?.getFrameState().landmarks;
  const outline = geometry?.fusiformRendering?.outline
    || geometry?.diagnosticFusiformRendering?.outline
    || geometry?.candidate;
  if (!landmarks || landmarks.length < 468 || !outline || outline.length < 4) return null;
  return workflowPhotoOpeningIntersection(
    outline.slice(0, -1).map((point) => ({ x: point[0], y: point[1] })),
    landmarks,
    { vertices: state.verts, triangles: state.tris },
  );
}

function photoDisplayRecoveryActive(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry | null,
): boolean {
  return upperForeheadSurfaceRecoveryActive(state, geometry)
    || visibilityLimitedReferenceRecoveryActive(state, geometry);
}

function diagnosticCandidateVisibleForGeometry(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry | null,
  openingIntersection = photoDiagnosticOpeningIntersection(state, geometry),
): boolean {
  if (!state.result || !geometry) return false;
  const candidateDisplayBlocked = (state.result.candidate_display_blocked === true
    && !photoDisplayRecoveryActive(state, geometry))
    || Boolean(openingIntersection);
  const outline = workflowDiagnosticCandidateOutline(state.result.candidate?.type, geometry);
  return workflowDiagnosticCandidateVisible(
    { ...state.result, candidate_display_blocked: candidateDisplayBlocked },
    geometry.candidateProjection.valid,
    outline,
    openingIntersection,
  );
}

function currentDiagnosticCandidateVisible(state: WorkflowIncisionState): boolean {
  const frame = sourceState.planning2d?.getFrameState();
  const geometry = frame?.kind === "image" ? workflowPhotoGeometry(state, frame) : null;
  return diagnosticCandidateVisibleForGeometry(state, geometry);
}

function recordPhotoProjectionMetrics(
  state: WorkflowIncisionState,
  geometry: IncisionPhotoGeometry,
  upperForeheadRecovery: boolean,
  visibilityLimitedReference: boolean,
): void {
  const metrics = state.result?.candidate?.metrics;
  if (!metrics) return;
  const diagnostics = geometry.candidateProjection.smoothingDiagnostics;
  metrics.photo_surface_mesh_outside_count = diagnostics?.photoSurfaceMeshOutsideCount ?? null;
  metrics.photo_rstl_supported_mesh_outside_count = diagnostics?.photoRstlSupportedMeshOutsideCount ?? null;
  metrics.photo_upper_forehead_rstl_recovery = upperForeheadRecovery;
  metrics.photo_visibility_limited_candidate = visibilityLimitedReference;
  metrics.photo_visible_fraction = geometry.candidateProjection.visibleFraction ?? null;
  metrics.photo_hidden_point_count = geometry.candidateProjection.hiddenPointCount ?? 0;
  metrics.photo_reference_candidate = geometry.candidateProjection.smoothingMode === "constrainedReference";
  metrics.photo_reference_aspect_ratio = geometry.candidateProjection.referenceAspectRatio ?? null;
}

function ellipseBoundaryPoints(state: WorkflowIncisionState, samples = 32): Vec3[] {
  const center = modelPoint(state, state.centerRef);
  if (!center) return [];
  const normal = state.normals[nearestVertex(state, center)] || [0, 0, 1];
  const { u, v } = tangentFrame(normal, [0, 1, 0]);
  const radiiMm = workflowEquivalentAreaEllipseRadii(state.diameterMm, state.ellipseRatio);
  if (!radiiMm) return [];
  const radiusX = radiiMm.radiusX * state.unitsPerMm;
  const radiusY = radiiMm.radiusY * state.unitsPerMm;
  return Array.from({ length: samples }, (_, index) => {
    const angle = index / samples * Math.PI * 2;
    return add3(add3(center, scale3(u, Math.cos(angle) * radiusX)), scale3(v, Math.sin(angle) * radiusY));
  });
}

function ellipseBoundaryRefs(state: WorkflowIncisionState): SurfaceRef[] {
  const frame = sourceState.planning2d?.getFrameState();
  const projection = frame?.kind === "image" ? workflowPhotoProjection(state, frame) : null;
  const centerSource = state.centerRef && projection
    ? surfaceRefToSourcePoint(state.centerRef, projection.surfaceLandmarks, state.tris)
    : null;
  const pixelsPerMm = projection && frame
    ? stablePhotoPixelsPerMm(projection.surfaceLandmarks, frame.triangles, state.verts, state.unitsPerMm)
    : null;
  if (frame && projection && centerSource && pixelsPerMm && pixelsPerMm > 0) {
    const key = [
      frame.revision,
      state.centerRef?.tri,
      state.centerRef?.u,
      state.centerRef?.v,
      state.centerRef?.w,
      state.diameterMm,
      state.ellipseRatio,
      pixelsPerMm,
    ].join(":");
    if (state.photoEllipseBoundaryCache?.key === key) return state.photoEllipseBoundaryCache.refs;
    const sourceBoundary = workflowPhotoEllipseBoundary({
      center: centerSource,
      diameterMm: state.diameterMm,
      ellipseRatio: state.ellipseRatio,
      pixelsPerMm,
    });
    const refs = sourceBoundary.map((point) => sourcePointToSurfaceRef(point, projection.surfaceLandmarks, state.tris));
    if (sourceBoundary.length > 0 && refs.every((ref): ref is SurfaceRef => Boolean(ref))) {
      state.photoEllipseBoundaryCache = { key, refs };
      return refs;
    }
  }
  return pointsToSurfaceRefs(ellipseBoundaryPoints(state), state.verts, state.tris);
}

function boundaryPoints(state: WorkflowIncisionState): Vec3[] {
  if (state.controlledBoundary || state.boundaryMode === "freehand") {
    return state.boundaryClosed && state.boundaryRefs.length >= 3
      ? state.boundaryRefs.map((ref) => modelPoint(state, ref)).filter((point): point is Vec3 => Boolean(point))
      : [];
  }
  return [];
}

function currentTumor(state: WorkflowIncisionState) {
  const center = modelPoint(state, state.centerRef);
  if (!center) return null;
  const boundary = boundaryPoints(state);
  const normal = state.normals[nearestVertex(state, center)] || [0, 0, 1];
  const { u: boundaryAxis } = tangentFrame(normal, [0, 1, 0]);
  const summary = boundary.length >= 3
    ? summarizeTumorBoundary({
      kind: state.kind,
      center,
      diameter_mm: state.controlledBoundaryPhotoDiameterMm || state.diameterMm,
      boundary,
    }, boundaryAxis, normal, state.unitsPerMm)
    : null;
  const equivalentDiameterMm = summary && Number(summary.area_mm2) > 0
    ? 2 * Math.sqrt(Number(summary.area_mm2) / Math.PI)
    : state.controlledBoundaryPhotoDiameterMm || state.diameterMm;
  const tumor = withControlledMarkerProvenance(buildTumorInput({
    kind: state.kind,
    center,
    diameterMm: equivalentDiameterMm,
    depthMm: state.depthMm,
    marginMm: state.marginMm,
    boundary,
    boundaryMode: state.controlledBoundary ? "freehand" : state.boundaryMode,
    author: state.author,
  }), state.controlledBoundary);
  return summary && summary.boundary_used
    ? {
      ...tumor,
      boundary_equivalent_diameter_mm: equivalentDiameterMm,
      boundary_major_axis_mm: Math.max(Number(summary.axis_diameter_mm), Number(summary.perp_diameter_mm)),
      boundary_minor_axis_mm: Math.min(Number(summary.axis_diameter_mm), Number(summary.perp_diameter_mm)),
      photo_boundary_enclosing_diameter_mm: state.controlledBoundaryPhotoDiameterMm,
      ...(state.controlledBoundary ? {
        marker_detection_profile: CONTROLLED_MARKER_DETECTOR_PROFILE,
        marker_implementation_version: CONTROLLED_MARKER_DETECTOR_VERSION,
      } : {}),
    }
    : tumor;
}

function tumorPresentation(state: WorkflowIncisionState) {
  const tumor = currentTumor(state);
  if (state.boundaryActive && state.boundaryPhotoPoints.length > 0 && !state.boundaryClosed) {
    const drawing = state.boundaryDrawingPointerId !== null;
    return {
      boundaryStatus: drawing
        ? "正在描画自由轮廓；可连续补充轨迹。"
        : "轮廓轨迹已记录；请点击“结束描绘”后再识别并生成候选。",
      boundaryStatusWarn: false,
      pickState: `已绘制 ${state.boundaryPhotoPoints.length} 个轨迹点；系统尚未识别，结束描绘后才会处理。`,
      anatomyPreview: tumor ? "当前点位分区：等待轮廓闭合" : "当前点位分区：待选择",
      anatomyPreviewWarn: false,
    };
  }
  if (!tumor) {
    return {
      boundaryStatus: "皮表边界：等待选择肿物",
      boundaryStatusWarn: false,
      pickState: "当前点位：未选择。请在中央照片上选择肿物。",
      anatomyPreview: "当前点位分区：待选择",
      anatomyPreviewWarn: false,
    };
  }
  const center = tumor.center as Vec3;
  const anatomy = classifyRegion(center, state.verts);
  const normal = state.normals[nearestVertex(state, center)] || [0, 0, 1];
  const axis = state.result?.candidate?.axis || [1, 0, 0];
  const summary = summarizeTumorBoundary(tumor, axis, normal, state.unitsPerMm);
  const warnings = summary.warnings || [];
  const boundaryStatus = summary.boundary_used
      ? state.controlledBoundary && state.controlledBoundaryPhotoDiameterMm
        ? `${tumor.kind === "cutaneous" ? "皮表" : "皮下"}边界：${summary.point_count} 点 · 照片估算最大直径 ${state.controlledBoundaryPhotoDiameterMm.toFixed(1)} mm${warnings.length ? ` · ${warnings.map((item: DynamicRecord) => guardrailLabel(item.code)).join("；")}` : ""}`
        : `${tumor.kind === "cutaneous" ? "皮表" : "皮下"}边界：${summary.point_count} 点 · 横向 ${Number(summary.perp_diameter_mm || 0).toFixed(1)} mm${warnings.length ? ` · ${warnings.map((item: DynamicRecord) => guardrailLabel(item.code)).join("；")}` : ""}`
      : `${tumor.kind === "cutaneous" ? "皮表" : "皮下"}边界：需重新识别或描边`;
  const reasons = anatomy.confidence_reasons || [];
  return {
    boundaryStatus,
    boundaryStatusWarn: warnings.length > 0,
    pickState: state.controlledBoundary ? "当前点位：受控标记已确认" : "当前点位：已在共享照片画布选择",
    anatomyPreview: `当前点位分区：${regionLabel(anatomy.region)} / ${subunitLabel(anatomy.subunit)} · 置信 ${Math.round((anatomy.confidence || 0) * 100)}%${reasons.length ? ` · ${reasons.map(reasonLabel).join("；")}` : ""}`,
    anatomyPreviewWarn: (anatomy.confidence || 0) < 0.55 || reasons.includes("near_sensitive_free_margin"),
  };
}

function resultView(state: WorkflowIncisionState): IncisionResultViewState {
  if (!state.result) return EMPTY_RESULT_VIEW;
  const tumorQuality = state.result.tumor_quality || summarizeTumorInputQuality(state.result.tumor);
  const presentation = buildIncisionResultPresentation({
    result: state.result,
    workflowGate: workflowTraceGate(state.result),
    tumorQuality,
    secondaryCuesPresent: Boolean(state.secondaryCues),
    generationCount: state.generationCount,
    headStatusLabel: state.headAsset?.statusLabel,
    allowReferenceCandidates: true,
    privacyAudit: privacyAudit(state),
  });
  return {
    candidateType: presentation.candidateType,
    candidateLength: presentation.candidateLength,
    candidateWidth: presentation.candidateWidth,
    candidateTipAngle: presentation.candidateTipAngle,
    rstlDeviation: presentation.candidateRstlDeviation,
    directionConfidence: presentation.directionConfidence.text,
    directionTitle: presentation.directionConfidence.title || "",
    region: presentation.region.text,
    regionTitle: presentation.region.title || "",
    guardrailLabel: presentation.guardrailValue.text,
    guardrailWarn: Boolean(presentation.guardrailValue.color),
    workflowSummary: presentation.workflowSummary,
    directionSource: presentation.directionSource.text,
    directionSourceWarn: Boolean(presentation.directionSource.classNames?.includes("warn")),
    workflowGate: presentation.workflowGate.text,
    workflowGateWarn: Boolean(presentation.workflowGate.classNames?.includes("warn")),
    workflowGateTitle: presentation.workflowGate.title || "",
    workflowComparison: presentation.workflowComparison.text,
    workflowComparisonWarn: Boolean(presentation.workflowComparison.classNames?.includes("warn")),
    workflowComparisonTitle: presentation.workflowComparison.title || "",
    nextStep: presentation.nextStep,
    guardrailDetails: presentation.guardrailDetails.text,
    guardrailDetailsWarn: Boolean(presentation.guardrailDetails.classNames?.includes("warn")),
    guardrailDetailsDanger: Boolean(presentation.guardrailDetails.classNames?.includes("danger")),
  };
}

function syncWorkflowPointerMode(state: WorkflowIncisionState) {
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  if (!wrap) return;
  const mode = state.boundaryActive && state.boundaryMode === "freehand"
    ? "freehand"
    : state.repairMode
      ? "repair"
      : state.markerMode
        ? "marker"
        : "";
  if (mode) wrap.dataset.workflowPointerMode = mode;
  else delete wrap.dataset.workflowPointerMode;
}

const CONTROLLED_MARKER_REASON_LABELS: Record<string, string> = {
  candidate_too_elongated: "候选轮廓过于细长",
  candidate_color_ring_incomplete: "候选轮廓颜色支持不完整",
  candidate_not_compact: "候选轮廓不够紧凑",
  candidate_geometry_degenerate: "候选轮廓几何退化",
  candidate_below_minimum_enclosed_size: "闭合区域小于识别尺寸",
  not_supported_boundary: "边界支持证据不足",
  diffuse_or_inconsistent_boundary: "边界颜色或强度不一致",
  gradual_shading_edge: "边界更像渐变阴影",
  not_enclosed_within_scan: "边界没有完整落在扫描范围内",
  seed_only_touches_candidate_edge: "点击位置靠近候选边缘",
  boundary_unmapped: "面部区域置信度不足，边界无法映射到可用皮肤表面",
  engineering_exclusion: "边界触及眼裂、口裂或鼻孔等非皮肤开口",
  low_confidence_boundary: "低置信度，边界证据不足",
};

function rejectedReasonLabelForStatus(code: string): string {
  return CONTROLLED_MARKER_REASON_LABELS[code] || "边界证据不足";
}

function workflowDeveloperDetails(state: WorkflowIncisionState): string[] {
  const details: string[] = [];
  const photoDetection = workflowPhotoDetectionFeedback(sourceState.planning2d?.getSnapshot());
  if (photoDetection?.failed) details.push(photoDetection.message);
  const rejected = state.rejectedMarkerPreview;
  if (rejected?.reasons?.length) {
    details.push(`肿物边界：${[...new Set(rejected.reasons.map(rejectedReasonLabelForStatus))].join("；")}`);
  }
  const result = state.result;
  const guardrails = result?.guardrails;
  const violations = Array.isArray(guardrails?.hard_violations) ? guardrails.hard_violations : [];
  const warnings = Array.isArray(guardrails?.warnings) ? guardrails.warnings : [];
  for (const item of [...violations.map((item: DynamicRecord) => ({ ...item, severity: "high" })), ...warnings]) {
    const code = String(item?.code || "");
    if (!code) continue;
    const label = code === "near_sensitive_free_margin" || code === "candidate_near_sensitive_free_margin"
      ? "靠近眼睑、鼻翼或口唇边缘"
      : code === "low_region_confidence" ? "面部位置判断不确定"
        : guardrailLabel(code);
    details.push(`切口生成：${label.startsWith("未映射项") ? "存在尚未解释的限制，暂不能确认" : label}`);
  }
  if (result?.candidate_display_blocked === true && !details.some(detail => detail.startsWith("切口生成：")))
    details.push("切口生成：当前没有可显示的切口方案");
  return [...new Set(details)].slice(0, 12);
}

function publish(
  state: WorkflowIncisionState,
  reason = "state_update",
  diagnosticLink: { actionId?: string | null; runId?: number | null } = {},
) {
  if (!state.mounted) return;
  const photoDetection = workflowPhotoDetectionFeedback(sourceState.planning2d?.getSnapshot());
  // Observe terminal source state once; render frames must not flood the local log.
  if (photoDetection && photoDetection.key !== state.lastPublishedPhotoDetectionKey) {
    try {
      markerDiagnostics.get(state)?.recordAction({
        domain: "photo_detection",
        action: "image_face_detection",
        stage: photoDetection.failed ? "failed" : "completed",
        reason: photoDetection.reason,
        details: {
          status: photoDetection.status,
          reason: photoDetection.reason,
          source_revision: photoDetection.sourceRevision,
          width: photoDetection.width,
          height: photoDetection.height,
          attempts: photoDetection.attempts,
          accepted_landmark_count: photoDetection.landmarkCount,
          blocked_actions: photoDetection.failed ? ["zoom_regions", "controlled_marker"] : [],
          message: photoDetection.message,
        },
      });
      observeWorkflowDiagnostic(state, {
        event_type: "source_state",
        stage: photoDetection.failed ? "failed" : "completed",
        reason: photoDetection.reason,
      });
    } catch { /* Diagnostic failures must not change photo acceptance or rendering. */ }
  }
  state.lastPublishedPhotoDetectionKey = photoDetection?.key ?? null;
  try {
    markerDiagnostics.get(state)?.observeController({
      reason, request_id: state.markerRequestId,
      action_id: diagnosticLink.actionId ?? null,
      diagnostic_run_id: diagnosticLink.runId ?? null,
      source_revision: sourceState.planning2d?.getFrameState()?.revision ?? null,
      seed: state.markerPendingSeed || state.markerSeed || null,
      scan_diameter_mm: state.scanDiameterMm, kind: state.kind,
      marker_busy: state.markerBusy, boundary_points: state.boundaryRefs.length,
      boundary_mode: state.boundaryMode,
      boundary_closed: state.boundaryClosed,
      freehand_drawing: state.boundaryDrawingPointerId !== null,
      freehand_point_count: state.boundaryPhotoPoints.length,
      candidate_display_blocked: typeof state.result?.candidate_display_blocked === "boolean" ? state.result.candidate_display_blocked : null,
      candidate_selection_reason: typeof state.result?.candidate_selection_reason === "string"
        && /^[a-z0-9_:-]{1,160}$/.test(state.result.candidate_selection_reason) ? state.result.candidate_selection_reason : null,
      candidate_guardrails_passed: typeof state.result?.guardrails?.passed === "boolean" ? state.result.guardrails.passed : null,
      rejected_boundary_points: state.rejectedMarkerPreview?.boundary.length || null,
      rejected_reasons: state.rejectedMarkerPreview?.reasons?.length ? [...state.rejectedMarkerPreview.reasons] : null,
    });
  } catch { /* Diagnostic collection must not change product state or gates. */ }
  state.root.dataset.workflowMarkerBusy = String(state.markerBusy);
  state.root.dataset.workflowMarkerMode = String(state.markerMode);
  syncWorkflowPointerMode(state);
  state.geometryRevision += 1;
  const frame = sourceState.planning2d?.getFrameState();
  let diagnosticCandidateVisible = false;
  if (state.result && frame?.kind === "image") {
    const geometry = workflowPhotoGeometry(state, frame);
    const upperForeheadRecovery = upperForeheadSurfaceRecoveryActive(state, geometry);
    const visibilityLimitedReference = visibilityLimitedReferenceGeometry(state, geometry);
    const visibilityLimitedRecovery = visibilityLimitedReferenceRecoveryActive(state, geometry);
    const photoOpeningIntersection = photoDiagnosticOpeningIntersection(state, geometry);
    const displayRecoveryActive = (upperForeheadRecovery || visibilityLimitedRecovery)
      && !photoOpeningIntersection;
    const candidateDisplayBlocked = (state.result.candidate_display_blocked === true && !displayRecoveryActive)
      || Boolean(photoOpeningIntersection);
    if (geometry) {
      recordPhotoProjectionMetrics(state, geometry, upperForeheadRecovery, visibilityLimitedReference);
      sourceState.planning2d?.setOverlaySummary({
        candidatePointCount: candidateDisplayBlocked || !geometry.candidateProjection.valid
          ? 0
          : geometry.candidate.length,
      });
      diagnosticCandidateVisible = diagnosticCandidateVisibleForGeometry(
        state,
        geometry,
        photoOpeningIntersection,
      );
      const photoStatus = incisionPhotoStatusPresentation({
        rstlLineCount: geometry.rstl.length,
        candidateDisplayBlocked,
        engineeringBlockMessage: engineeringBlockMessage(state.result),
        candidateProjectionValid: geometry.candidateProjection.valid,
        candidatePointCount: geometry.candidate.length,
        candidateSmoothingMode: geometry.candidateProjection.smoothingMode,
        candidateReferenceAspectRatio: geometry.candidateProjection.referenceAspectRatio,
        projectedRstlDeviationDeg: geometry.projectedRstlDeviationDeg,
        allowReferenceCandidates: true,
      });
      const projectionStatusMayOverride = workflowProjectionStatusMayOverride(reason, state.stageStatus);
      if (projectionStatusMayOverride && diagnosticCandidateVisible) {
        setStatus(
          state,
          diagnosticCandidateBlockMessage(state.result, geometry.candidateProjection.valid ? [] : geometry.candidateProjection.reasonCodes, photoOpeningIntersection),
          "warning",
        );
      } else if (projectionStatusMayOverride && (displayRecoveryActive || visibilityLimitedReference)) {
        setStatus(state, photoStatus.message, photoStatus.tone === "warning" ? "warning" : "normal");
      } else if (projectionStatusMayOverride
        && geometry.candidateProjection.reasonCodes.includes("candidate_boundary_not_enclosed")) {
        setStatus(
          state,
          "当前候选无法完整覆盖肿物边界，因此不显示容易误解的红色轮廓；请调整肿物范围后重新计算。",
          "warning",
        );
      } else if (projectionStatusMayOverride
        && (candidateDisplayBlocked || !geometry.candidateProjection.valid)) {
        setStatus(state, photoStatus.message, photoStatus.tone === "warning" ? "warning" : "normal");
      }
    } else if (candidateDisplayBlocked && workflowProjectionStatusMayOverride(reason, state.stageStatus)) {
      setStatus(state, engineeringBlockMessage(state.result), "warning");
    }
  }
  const photoReady = workflowPhotoReady(state);
  state.lastPublishedPhotoReady = photoReady;
  const tumorUi = tumorPresentation(state);
  dispatchControllerEvent(INCISION_CONTROLLER_STATE_EVENT, buildIncisionControllerSnapshot({
    reason,
    stageStatus: photoDetection?.failed ? photoDetection.message : state.stageStatus,
    stageStatusTone: photoDetection?.failed ? "warning" : state.stageStatusTone,
    stageBusy: state.loading || state.workflowBusy || state.markerBusy,
    developerDetails: workflowDeveloperDetails(state),
    assetLoading: buildIncisionAssetLoadingSnapshot({
      visible: state.loading,
      text: state.loading ? "正在加载人脸定位与切口规划资源。" : "切口规划资源已加载。",
    }),
    headAsset: state.headAsset || fallbackHeadAsset(),
    tumor: {
      kind: state.kind,
      author: state.author,
      diameterMm: state.diameterMm,
      depthMm: state.kind === "subcutaneous" ? state.depthMm : null,
      marginMm: state.kind === "cutaneous" ? state.marginMm : 0,
      ellipseRatio: state.kind === "cutaneous" ? state.ellipseRatio : null,
      boundaryMode: state.boundaryMode,
      boundaryActive: state.boundaryActive,
      boundaryPointCount: state.boundaryPhotoPoints.length || state.boundaryRefs.length,
      ...tumorUi,
    },
    secondaryCue: buildIncisionSecondaryCueSnapshot({
      present: Boolean(state.secondaryCues),
      stateLabel: state.secondaryCues ? "低置信度 · 需医生确认" : "未导入",
      summary: state.secondaryCues
        ? `来源：${state.secondaryCues.source} · ${state.secondaryCues.source_tool}；只读展示，不参与几何生成。`
        : undefined,
      manualConfirmed: secondaryCueSummary(state).manual_confirmed,
    }),
    privacyAudit: buildIncisionPrivacyAuditSnapshot({
      stateLabel: import.meta.env?.VITE_SERVER_COMPUTE === "true"
        ? "浏览器 + 服务器 GPU"
        : "设备本地",
      message: import.meta.env?.VITE_SERVER_COMPUTE === "true"
        ? `照片会发送至服务器 GPU 检测；视频会整段上传并临时保存在服务器，切换媒体时请求删除，服务进程退出时也会清理。删除请求失败时可能继续暂存；候选记录仅保留 ${privacyAudit(state).local_workflow_fields.length} 类必要参数。`
        : `原始照片仅在当前设备中处理，不随候选记录上传；记录仅保留 ${privacyAudit(state).local_workflow_fields.length} 类必要参数。`,
    }),
    review: buildIncisionReviewSnapshot({
      status: state.review.status,
      reviewer: state.review.reviewer,
      notesPresent: Boolean(state.review.notes),
      reviewerAttentionRequired: state.reviewAttention === "reviewer",
      decisionAttentionRequired: state.reviewAttention === "decision",
      notesAttentionRequired: state.reviewAttention === "notes",
    }),
    edit: buildIncisionEditSnapshot({
      edit: state.edit,
      statusLabel: incisionEditIsActive(state.edit) ? "已调整" : "工具建议",
      statusActive: incisionEditIsActive(state.edit),
      editActive: incisionEditIsActive(state.edit),
      widthScaleVisible: Boolean(workflowFusiformEditBase(state.result, state.baseResult)),
      undoDisabled: true,
      redoDisabled: true,
    }),
    candidate: diagnosticCandidateVisible ? null : buildIncisionCandidateSnapshot(state.result),
    resultView: resultView(state),
    savedCandidates: buildIncisionSavedCandidateSummaries({
      records: state.saved as any,
      comparisons: compareCandidateRecords(state.saved),
      reviewStatusLabel,
      allowReferenceCandidates: true,
    }),
    workflowRuntime: state.result?.workflow_runtime || null,
    savedCount: state.saved.length,
    workflowTools: {
      photoReady,
      selectionMode: state.selectionMode,
      controlledMarkerMode: state.markerMode,
      markerBusy: state.markerBusy,
      mobileMarkerPlacementReady: Boolean(state.markerPendingSeed),
      repairAvailable: state.repairAvailable,
      repairMode: state.repairMode,
      repairCount: state.repairStrokes.length,
      scanDiameterMm: state.scanDiameterMm,
      minimumScanDiameterMm: 10,
    },
  }));
  scheduleOverlayDraw(state);
}

function publishLiveOverlayState(
  state: WorkflowIncisionState,
  loaded: boolean,
  qaLabel: string | null,
  reason: string,
) {
  if (!loaded) state.activeReviewRecordId = null;
  if (!state.liveSnapshot) return;
  if (!workflowLiveOverlayChanged(state.liveSnapshot.incisionOverlay, loaded, qaLabel)) return;
  state.liveSnapshot = {
    ...state.liveSnapshot,
    reason,
    incisionOverlay: { loaded, qaLabel },
    updatedAt: new Date().toISOString(),
  };
  dispatchControllerEvent(LIVE_CONTROLLER_STATE_EVENT, state.liveSnapshot);
}

function cancelCandidateRecompute(state: WorkflowIncisionState) {
  if (state.candidateRecomputeTimer === null) return;
  window.clearTimeout(state.candidateRecomputeTimer);
  state.candidateRecomputeTimer = null;
}

function cancelMobileEditPreview(state: WorkflowIncisionState) {
  if (state.mobileEditPreviewFrame === null) return;
  window.cancelAnimationFrame(state.mobileEditPreviewFrame);
  state.mobileEditPreviewFrame = null;
}

function markCandidatePendingReview(state: WorkflowIncisionState, reason: string) {
  const hadActiveOverlay = Boolean(renderState.incisionOverlay) || state.liveSnapshot?.incisionOverlay?.loaded === true;
  state.review.status = "pending_clinician_confirmation";
  state.reviewAttention = null;
  renderState.incisionOverlay = null;
  publishLiveOverlayState(state, false, null, reason);
  if (workflowInvalidationNeedsLiveFrame(hadActiveOverlay)) requestFrame();
}

function invalidateCandidate(state: WorkflowIncisionState, message?: string) {
  const hadActiveOverlay = Boolean(renderState.incisionOverlay) || state.liveSnapshot?.incisionOverlay?.loaded === true;
  cancelCandidateRecompute(state);
  cancelMobileEditPreview(state);
  diagnosticEditPending.delete(state);
  mobileEditPreviewTransactions.delete(state);
  state.workflowRequestId += 1;
  state.workflowBusy = false;
  state.baseResult = null;
  state.edit = neutralIncisionEdit();
  state.result = null;
  state.candidateRstlFingerprint = null;
  state.candidateSourceRevision = null;
  state.pendingRstlFingerprint = null;
  state.review.status = "pending_clinician_confirmation";
  state.reviewAttention = null;
  renderState.incisionOverlay = null;
  publishLiveOverlayState(state, false, null, "workflow_incision_invalidated");
  if (message) setStatus(state, message, "warning");
  sourceState.planning2d?.setOverlaySummary({ candidatePointCount: 0 });
  if (workflowInvalidationNeedsLiveFrame(hadActiveOverlay)) requestFrame();
}

function revokeActiveRecord(state: WorkflowIncisionState) {
  cancelCandidateRecompute(state);
  cancelMobileEditPreview(state);
  state.workflowRequestId += 1;
  state.workflowBusy = false;
  state.pendingRstlFingerprint = null;
  markCandidatePendingReview(state, "workflow_incision_record_revoked");
}

function invalidateSavedSources(state: WorkflowIncisionState) {
  state.saved = state.saved.map(record => ({ ...record, workflow_source_invalidated: true }));
}

function savedCandidateUsable(state: WorkflowIncisionState, record: DynamicRecord): boolean {
  const frame = sourceState.planning2d?.getFrameState();
  const source = record.workflow_source;
  const sourceChanged = frame?.kind === "image" && source?.photo_revision === frame.revision
    && source.rstl_fingerprint !== projectedRstlFingerprint(activeProjectedRstlLines());
  if (!record.workflow_source_invalidated && !sourceChanged) return true;
  record.workflow_source_invalidated = true;
  if (state.activeReviewRecordId === record.id) invalidateCandidate(state);
  setStatus(state, "该历史候选来源已失效，仅供审计；请重新生成并审阅。", "warning");
  publish(state, "candidate_source_invalidated");
  return false;
}

function resetMarkerRepair(state: WorkflowIncisionState) {
  state.markerRequestId += 1;
  state.markerBusy = false;
  state.repairAvailable = false;
  state.repairMode = false;
  state.repairStrokes = [];
  state.repairDrawing = null;
  state.markerSeed = null;
  state.markerPendingSeed = null;
  state.mobileMarkerTouchIntent = null;
  state.mobileTouchPointers.clear();
  state.mobileTouchGestureActive = false;
  state.markerSourceRevision = null;
  state.rejectedMarkerPreview = null;
  drawRepairStrokes(state);
}

function diagnosticNumber(value: unknown): number | null {
  const number = Number(value);
  return Number.isFinite(number) ? Number(number.toFixed(6)) : null;
}

function diagnosticPointsFingerprint(points: unknown): string {
  if (!Array.isArray(points)) return "none";
  let hash = 0x811c9dc5;
  for (const point of points) {
    if (!Array.isArray(point)) continue;
    for (const value of point.slice(0, 3)) {
      const text = String(diagnosticNumber(value));
      for (let i = 0; i < text.length; i += 1) { hash ^= text.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
    }
  }
  return `fnv1a32-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function diagnosticMinimumBoundaryDistance(boundary: readonly Vec3[], candidate: readonly Vec3[]): number | null {
  if (!boundary.length || candidate.length < 2) return null;
  let minimum = Infinity;
  for (const point of boundary) {
    for (let index = 0; index < candidate.length; index += 1) {
      const start = candidate[index];
      const end = candidate[(index + 1) % candidate.length];
      const dx = end[0] - start[0];
      const dy = end[1] - start[1];
      const denominator = dx * dx + dy * dy;
      const t = denominator <= 1e-12 ? 0 : Math.max(0, Math.min(1,
        ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / denominator,
      ));
      minimum = Math.min(minimum, Math.hypot(
        point[0] - (start[0] + dx * t),
        point[1] - (start[1] + dy * t),
      ));
    }
  }
  return diagnosticNumber(minimum);
}

function workflowDiagnosticSnapshot(state: WorkflowIncisionState): WorkflowDiagnosticSnapshot {
  const frame = sourceState.planning2d?.getFrameState();
  const candidate = state.result?.candidate;
  const geometry = frame?.kind === "image"
    && state.cachedGeometryRevision === state.geometryRevision
    && state.cachedGeometryFrameRevision === frame.revision ? state.cachedPhotoGeometry : null;
  return {
    geometry_revision: state.geometryRevision,
    workflow_request_id: state.workflowRequestId,
    source_revision: frame?.revision ?? null,
    candidate: candidate ? {
      type: String(candidate.type || "unknown"),
      center: Array.isArray(candidate.center) ? candidate.center.slice(0, 3).map((value: unknown) => diagnosticNumber(value)).filter((v: number | null): v is number => v !== null) : null,
      length_mm: diagnosticNumber(candidate.length_mm), width_mm: diagnosticNumber(candidate.width_mm),
      angle_offset_deg: Number(state.edit.angle_offset_deg), length_scale: Number(state.edit.length_scale),
      width_scale: Number(state.edit.width_scale), point_count: Array.isArray(candidate.polyline) ? candidate.polyline.length : 0,
      geometry_fingerprint: diagnosticPointsFingerprint(candidate.polyline),
    } : null,
    display: geometry ? {
      candidate_point_count: geometry.candidate.length,
      geometry_fingerprint: diagnosticPointsFingerprint(geometry.candidate),
      fit_mode: geometry.candidateProjection.smoothingMode || null,
      fit_scale: diagnosticNumber(geometry.candidateProjection.smoothingDiagnostics?.photoCanonicalScale),
      boundary_outside_count: diagnosticNumber(
        geometry.candidateProjection.smoothingDiagnostics?.photoBoundaryOutsideCount,
      ),
      minimum_boundary_distance_px: diagnosticMinimumBoundaryDistance(geometry.boundary, geometry.candidate),
    } : null,
  };
}

function observeWorkflowDiagnostic(state: WorkflowIncisionState, event: Parameters<MarkerRunDiagnostics["observeWorkflow"]>[0]) {
  try { markerDiagnostics.get(state)?.observeWorkflow(event); }
  catch { /* Diagnostics must never change workflow behavior. */ }
}

function prepareControlledMarkerAttempt(state: WorkflowIncisionState) {
  state.rejectedMarkerPreview = null;
  state.centerRef = null;
  state.boundaryRefs = [];
  resetFreehandPhotoBoundary(state, true);
  state.controlledBoundary = false;
  state.controlledBoundaryPhotoDiameterMm = null;
  invalidateCandidate(state);
  syncSelection(state);
}

function resetWorkflowForSourceChange(state: WorkflowIncisionState, _revision: number | null) {
  const preserveActiveCandidate = activatedCandidateShouldSurviveSourceChange(state);
  if (preserveActiveCandidate) {
    rollbackMobileCandidateEditPreview(state, "mobile_edit_preview_source_changed");
  }
  if (preserveActiveCandidate) resetFreehandPhotoBoundary(state);
  else {
    state.centerRef = null;
    state.boundaryRefs = [];
    resetFreehandPhotoBoundary(state, true);
    state.controlledBoundary = false;
  }
  state.boundaryActive = false;
  state.selectionMode = false;
  state.pendingClick = null;
  resetMarkerRepair(state);
  state.markerMode = false;
  state.markerPointerSource = null;
  state.markerPreviewSuppressed = false;
  state.controlledMarkerScale = null;
  state.photoFrameRevision = null;
  state.photoFrameLandmarks = null;
  state.photoSurfaceLandmarks = [];
  state.photoSkinVisible = null;
  state.cachedGeometryRevision = -1;
  state.cachedGeometryFrameRevision = null;
  state.cachedPhotoGeometry = null;
  state.photoEllipseBoundaryCache = null;
  state.lastProjectedRstlFingerprint = null;
  if (!preserveActiveCandidate) invalidateCandidate(state);
  clearWorkflowDraftOverlay(state);
  if (preserveActiveCandidate) {
    syncSelection(state);
    publishLiveOverlayState(state, true, "已自动激活", "workflow_incision_overlay_preserved_for_source");
    setStatus(state, "媒体已变化；已载入候选和肿物曲面位置保持激活，正在映射到当前面部。");
    requestFrame();
  } else {
    setStatus(state, "媒体已变化，旧肿物与切口已清除；请在新照片上重新选择。");
    sourceState.planning2d?.setSelection({ centerRef: null, boundaryRefs: [] });
    sourceState.planning2d?.setOverlaySummary({ tumorVisible: false, candidatePointCount: 0 });
  }
  publish(state, "workflow_source_changed");
}

function activatedCandidateShouldSurviveSourceChange(state: WorkflowIncisionState): boolean {
  if (!state.activeReviewRecordId || !state.result?.candidate) return false;
  if (!sourceState.workflowPhotoCamera) return true;
  const frame = sourceState.planning2d?.getFrameState();
  return frame?.kind === "camera"
    || (frame?.kind !== "image" && workflowCameraTransitionRetainsOverlay(renderState.incisionOverlay))
    || (frame?.kind === "image" && workflowOverlayMatchesPhoto(renderState.incisionOverlay, frame.source));
}

function cameraIncisionActionsDisabled(state: WorkflowIncisionState): boolean {
  return state.liveSnapshot?.source?.kind === "camera" || sourceState.sourceKind === "camera";
}

function blockCameraIncisionAction(state: WorkflowIncisionState, reason: string): void {
  setStatus(state, "摄像头模式仅用于查看已确认切口叠加；请切回照片后再操作。", "warning");
  publish(state, reason);
}

function workflowPhotoReady(state: WorkflowIncisionState) {
  const frame = sourceState.planning2d?.getFrameState();
  return !state.loading
    && state.tris.length > 0
    && frame?.kind === "image"
    && Boolean(frame.source)
    && Boolean(frame.landmarks?.length);
}

const markerDiagnostics = new WeakMap<WorkflowIncisionState, MarkerRunDiagnostics>();
const diagnosticEditPending = new WeakMap<WorkflowIncisionState, {
  controlId: string | null; requestedValue: number | null; before: WorkflowDiagnosticSnapshot;
}>();
const mobileEditPreviewTransactions = new WeakMap<WorkflowIncisionState, {
  controlId: string | null; committedEdit: IncisionEdit;
}>();

function markerRequestSnapshot(state: WorkflowIncisionState): WorkflowMarkerRequestSnapshot {
  return {
    kind: state.kind,
    diameterMm: state.diameterMm,
    depthMm: state.depthMm,
    marginMm: state.marginMm,
    scanDiameterMm: state.scanDiameterMm,
    author: state.author,
  };
}

function syncSelection(state: WorkflowIncisionState) {
  const planning = sourceState.planning2d;
  if (!planning) return;
  const refs = state.boundaryRefs.length >= 3 ? state.boundaryRefs : [];
  planning.setSelection({ centerRef: state.centerRef, boundaryRefs: refs });
  planning.setOverlaySummary({
    tumorVisible: Boolean(state.centerRef),
    candidatePointCount: state.result?.candidate_display_blocked === true
      ? 0
      : state.result?.candidate?.polyline?.length || 0,
  });
}

function activeAtlas(state: WorkflowIncisionState) {
  const lines = modelState.atlases[renderState.system];
  if (lines?.length && state.headAsset) {
    const personalized = lines !== modelState.officialAtlases[renderState.system];
    state.headAsset = {
      ...state.headAsset,
      atlasLineCount: lines.length,
      mode: personalized ? "mediapipe_personalized" : "mediapipe_standard",
      atlasProvenance: personalized ? "current_live_runtime" : state.headAsset.atlasProvenance,
      atlasContract: modelState.atlasContracts[renderState.system] || state.headAsset.atlasContract,
      statusLabel: personalized ? "当前 Live 个性化皮纹线" : "当前 Live 标准皮纹线",
    };
  }
  return lines?.length ? { ...(state.atlas || {}), system: renderState.system, lines } : state.atlas;
}

function activeProjectedRstlLines(): readonly EditableRefineLine[] | null {
  const frozenPhotoSource = sourceState.sourceKind === "image" || sourceState.paused;
  return frozenPhotoSource && renderState.refine2d.lines?.length
    ? renderState.refine2d.lines
    : null;
}

function projectedRstlFingerprint(lines: readonly ProjectedRstlLineInput[] | null): string | null {
  if (!lines?.length) return null;
  let hash = 2166136261;
  const write = (value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
  };
  lines.forEach((line, lineIndex) => {
    write(`${lineIndex}|${line.name || ""}|${line.region || ""}|${line.hidden ? 1 : 0}|`);
    for (const [start, length] of line.hiddenPointRuns || []) write(`${start}:${length};`);
    for (const point of line.pts) {
      write(`${Number(point[0]).toFixed(2)},${Number(point[1]).toFixed(2)},${Number(point[2]).toFixed(3)};`);
    }
  });
  return `photo-rstl-v1:${lines.length}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function reconcileProjectedRstlSnapshot(state: WorkflowIncisionState): boolean {
  const frame = sourceState.planning2d?.getFrameState();
  // Photo-source invalidation must not revoke normal cross-media projection.
  if (frame?.kind !== "image") return false;
  const currentFingerprint = projectedRstlFingerprint(activeProjectedRstlLines());
  state.lastProjectedRstlFingerprint = currentFingerprint;
  for (const record of state.saved) {
    if (record.workflow_source?.photo_revision === frame.revision
      && record.workflow_source.rstl_fingerprint !== currentFingerprint) record.workflow_source_invalidated = true;
  }
  if (state.candidateSourceRevision !== null && state.candidateSourceRevision !== frame.revision) return false;
  const consumedFingerprint = state.workflowBusy
    ? state.pendingRstlFingerprint
    : state.candidateRstlFingerprint;
  if (!(state.workflowBusy || state.result) || consumedFingerprint === currentFingerprint) return false;
  invalidateSavedSources(state);
  invalidateCandidate(
    state,
    "最终皮纹线已更新，旧候选已失效；请重新选择肿物或调整任一参数生成新候选。",
  );
  publish(state, "workflow_rstl_snapshot_changed");
  return true;
}

function ensureWorker(state: WorkflowIncisionState) {
  if (state.worker || state.workerFailed) return state.worker;
  try {
    state.worker = createWorkflowWorkerClient();
  } catch {
    state.workerFailed = true;
  }
  return state.worker;
}

type WorkflowOutcome = { status: "success" | "failure" | "stale" | "not-ready"; requestId: number };

async function runWorkflow(state: WorkflowIncisionState, explicit = false, preserveVisibleCandidate = false): Promise<WorkflowOutcome> {
  const diagnosticBefore = workflowDiagnosticSnapshot(state);
  if (cameraIncisionActionsDisabled(state)) {
    blockCameraIncisionAction(state, "camera_incision_generation_blocked");
    return { status: "not-ready", requestId: state.workflowRequestId };
  }
  const tumor = currentTumor(state);
  if (!tumor || !state.verts.length || !state.tris.length || !state.atlas) {
    setStatus(state, state.loading ? "切口规划功能仍在加载，请稍候。" : "请先在照片上选择肿物位置。", "warning");
    publish(state, "workflow_not_ready");
    return { status: "not-ready", requestId: state.workflowRequestId };
  }
  if (tumor.boundary.length < 3) {
    invalidateCandidate(state, "肿物缺少真实边界，请重新识别或使用自由轮廓描边。");
    publish(state, "workflow_boundary_required");
    return { status: "not-ready", requestId: state.workflowRequestId };
  }
  cancelCandidateRecompute(state);
  const retainedCandidate = preserveVisibleCandidate && Boolean(state.result);
  if (retainedCandidate) {
    markCandidatePendingReview(state, "workflow_candidate_recalculating");
  } else {
    invalidateCandidate(state);
  }
  const requestId = ++state.workflowRequestId;
  state.workflowBusy = true;
  setStatus(state, retainedCandidate ? "正在更新候选切口；当前示意会保留到新结果生成。" : "正在生成候选切口…");
  publish(state, "workflow_running");
  observeWorkflowDiagnostic(state, { event_type: "candidate_generation", stage: "started", reason: "workflow_running",
    before: diagnosticBefore, after: workflowDiagnosticSnapshot(state) });
  const frame = sourceState.planning2d?.getFrameState();
  const sourceRevision = frame?.kind === "image" ? frame.revision : null;
  state.candidateSourceRevision = sourceRevision;
  const photoProjection = frame ? workflowPhotoProjection(state, frame) : null;
  const atlas = activeAtlas(state);
  const projectedRstlLines = activeProjectedRstlLines();
  const rstlFingerprint = projectedRstlFingerprint(projectedRstlLines);
  state.pendingRstlFingerprint = rstlFingerprint;
  state.lastProjectedRstlFingerprint = rstlFingerprint;
  const queriedDirection = frame?.source && frame.landmarks?.length && state.centerRef
    ? queryIncisionPhotoRstlDirection({
      centerRef: state.centerRef,
      vertices: state.verts,
      landmarks: frame.landmarks,
      surfaceLandmarks: photoProjection?.surfaceLandmarks || frame.surfaceLandmarks,
      triangles: state.tris,
      atlasLines: atlas?.lines || [],
      projectedRstlLines,
    })
    : null;
  const directionOverride: (NonNullable<typeof queriedDirection> & Record<string, unknown>) | null = queriedDirection
    ? {
      ...queriedDirection,
      rstl_snapshot_fingerprint: rstlFingerprint,
      rstl_snapshot_source: projectedRstlLines?.length ? "final_photo_refine2d" : "atlas_projection",
      direction_query_center: "lesion_center",
    }
    : null;
  const center = tumor.center as Vec3;
  const normal = state.normals[nearestVertex(state, center)] || [0, 0, 1];
  try {
    const client = ensureWorker(state);
    const execution = await planIncisionWithWorkflowFallback({
      client,
      request: { tumor, verts: state.verts, tris: state.tris, atlas, normal, directionOverride },
    });
    if (execution.workerFailed && state.worker === client) {
      state.worker = null;
      state.workerFailed = true;
    }
    // Envelope fitting may move the incision center. Its direction remains
    // anchored to the lesion, not to whichever RSTL is nearest that new center.
    if (!state.mounted || requestId !== state.workflowRequestId) return { status: "stale", requestId };
    if (sourceRevision !== null && sourceState.planning2d?.getFrameState().revision !== sourceRevision) {
      invalidateCandidate(state, "照片在候选生成期间已变化，旧结果已丢弃；请在新照片上重新选择肿物。");
      publish(state, "workflow_stale_source");
      return { status: "stale", requestId };
    }
    const currentRstlFingerprint = projectedRstlFingerprint(activeProjectedRstlLines());
    if (currentRstlFingerprint !== rstlFingerprint) {
      invalidateCandidate(state, "皮纹线在候选生成期间已更新，旧结果已丢弃；请重新生成候选。");
      state.lastProjectedRstlFingerprint = currentRstlFingerprint;
      publish(state, "workflow_stale_rstl");
      return { status: "stale", requestId };
    }
    if (!execution.result?.candidate) throw new Error("生成器未返回切口候选。");
    execution.result.candidate.metrics = {
      ...(execution.result.candidate.metrics || {}),
      final_center_direction_iterations: 0,
      direction_query_center: "lesion_center",
    };
    state.baseResult = {
      ...execution.result,
      original_candidate: execution.result?.candidate,
    };
    const retainedEdit = retainedCandidate ? cloneIncisionEdit(state.edit) : neutralIncisionEdit();
    state.edit = state.baseResult.candidate?.type === "fusiform" ? retainedEdit : neutralIncisionEdit();
    state.result = incisionEditIsActive(state.edit)
      ? applyCandidateEdit(
        state.baseResult,
        state.edit,
        workflowFusiformPlaneNormal(state.baseResult.candidate, normal),
        state.unitsPerMm,
        state.verts,
      )
      : state.baseResult;
    state.candidateRstlFingerprint = rstlFingerprint;
    state.pendingRstlFingerprint = null;
    state.workflowBusy = false;
    if (explicit) state.generationCount += 1;
    state.review.status = "pending_clinician_confirmation";
    setStatus(
      state,
      execution.statusMessage || "候选已生成；请填写审阅人并保存审阅状态。符合显示条件的候选会自动显示在画布上。",
      execution.workerFailed || !state.result?.guardrails?.passed ? "warning" : "normal",
    );
    syncSelection(state);
    publish(state, "candidate_result");
    observeWorkflowDiagnostic(state, { event_type: "candidate_generation", stage: "completed", reason: "candidate_result",
      before: diagnosticBefore, after: workflowDiagnosticSnapshot(state) });
    return { status: "success", requestId };
  } catch (error) {
    if (!state.mounted || requestId !== state.workflowRequestId) return { status: "stale", requestId };
    if ((sourceRevision !== null && sourceState.planning2d?.getFrameState().revision !== sourceRevision)
      || projectedRstlFingerprint(activeProjectedRstlLines()) !== rstlFingerprint) {
      invalidateCandidate(state, "候选来源在生成期间已变化，请重新生成。");
      publish(state, "workflow_stale_failure");
      return { status: "stale", requestId };
    }
    state.pendingRstlFingerprint = null;
    state.workflowBusy = false;
    setStatus(
      state,
      `候选生成失败：${error instanceof Error ? error.message : String(error)}${retainedCandidate ? "；已保留调整前的候选示意。" : ""}`,
      "warning",
    );
    publish(state, "workflow_failed");
    observeWorkflowDiagnostic(state, { event_type: "candidate_generation", stage: "failed", reason: "workflow_failed",
      before: diagnosticBefore, after: workflowDiagnosticSnapshot(state) });
    return { status: "failure", requestId };
  }
}

function resultWithCenteredLinearPath(result: DynamicRecord): DynamicRecord {
  const candidate = result?.candidate;
  if (candidate?.type !== "linear" || !Array.isArray(candidate.polyline)) return result;
  const center = candidate.center || result?.tumor?.center;
  return {
    ...result,
    candidate: {
      ...candidate,
      polyline: workflowCenteredLinearPath(candidate.polyline, center),
    },
  };
}

function boundarySummary(state: WorkflowIncisionState, result: DynamicRecord) {
  const tumor = result.tumor || currentTumor(state);
  if (!tumor) return {};
  const center = tumor.center as Vec3;
  const normal = state.normals[nearestVertex(state, center)] || [0, 0, 1];
  return summarizeTumorBoundary(tumor, result.candidate?.axis || [1, 0, 0], normal, state.unitsPerMm);
}

function buildRecord(state: WorkflowIncisionState, result = state.result, label = "候选", forceDraft = false): DynamicRecord | null {
  if (!result) return null;
  const recordResult = resultWithCenteredLinearPath(result);
  const createdAt = new Date().toISOString();
  const rawReview = { ...currentReview(state), reviewed_at: createdAt };
  if (!rawReview.reviewer) return null;
  const normalized = reviewForCandidateRecord({
    review: rawReview,
    result: recordResult,
    forceDraft,
    allowReferenceCandidates: true,
    requireHighRiskNotes: false,
  });
  const review = { ...normalized.review, label: reviewStatusLabel(normalized.review.status) };
  const gate = buildReviewGate({
    review,
    result: recordResult,
    topologyId: state.headAsset?.topologyId,
    topologyVersion: state.headAsset?.topologyVersion,
    allowReferenceCandidates: true,
    requireHighRiskNotes: false,
  });
  const record = buildIncisionReviewRecord({
    result: recordResult,
    label,
    createdAt,
    review,
    reviewGate: gate,
    tumorQuality: recordResult.tumor_quality || summarizeTumorInputQuality(recordResult.tumor),
    tumorBoundarySummary: boundarySummary(state, recordResult),
    headAsset: state.headAsset,
    secondaryCues: secondaryCueSummary(state),
    candidateEditSession: buildCandidateEditSession(recordResult, { undoAvailable: false, redoAvailable: false }),
    sensitiveStructureInspection: findSensitiveStructureInspection(recordResult),
    privacyAudit: privacyAudit(state),
  });
  return { ...record, workflow_source: {
    photo_revision: state.candidateSourceRevision,
    rstl_fingerprint: state.candidateRstlFingerprint,
  } };
}

function activateRecord(state: WorkflowIncisionState, record: DynamicRecord) {
  if (!savedCandidateUsable(state, record)) return false;
  const overlay = compileIncisionOverlay(record, state.verts, state.tris);
  if (!overlay) {
    const reviewStatus = record.review?.status || record.review_status;
    const pendingConfirmation = reviewStatus === "pending_clinician_confirmation";
    renderState.incisionOverlay = null;
    publishLiveOverlayState(
      state,
      false,
      pendingConfirmation ? "未叠加 · 待医生确认" : "未叠加 · 显示检查未通过",
      "workflow_incision_overlay_blocked",
    );
    setStatus(
      state,
      pendingConfirmation
        ? "已载入待医生确认草案；照片中可继续核对，但实时摄像头不会显示该候选。请完成审阅后再启用叠加。"
        : "候选未通过显示检查，已保留审阅记录，暂不显示在实时画面中。",
      "warning",
    );
    requestFrame();
    return false;
  }
  renderState.incisionOverlay = overlay;
  const frame = sourceState.planning2d?.getFrameState();
  if (frame?.kind === "image" && frame.source && typeof frame.source === "object"
    && record.workflow_source?.photo_revision === frame.revision) {
    rememberWorkflowOverlayPhoto(overlay, frame.source);
  }
  state.activeReviewRecordId = record.id;
  publishLiveOverlayState(state, true, "已自动激活", "workflow_incision_overlay_activated");
  setStatus(state, "候选已确认并显示在当前画布上；切换同一人的视频或摄像头后，系统会按面部位置重新显示。");
  requestFrame();
  return true;
}

function acknowledgeDiagnosticReview(
  state: WorkflowIncisionState,
  review: { status: string; reviewer: string; notes: string },
): boolean {
  if (!currentDiagnosticCandidateVisible(state)) return false;
  const acknowledgement = assessDiagnosticReviewAcknowledgement(review);
  state.review.status = "pending_clinician_confirmation";
  state.reviewAttention = acknowledgement.attention;
  renderState.incisionOverlay = null;
  publishLiveOverlayState(state, false, null, "workflow_incision_diagnostic_review");
  if (!acknowledgement.ok) {
    setStatus(state, acknowledgement.message, "warning");
    requestFrame();
    publish(state, "diagnostic_review_blocked");
    return true;
  }
  setStatus(
    state,
    "未保存审阅记录：已记录本次规则阻断的备注，但红色虚线仅作阻断参考，不能加入候选库。",
    "warning",
  );
  requestFrame();
  publish(state, "diagnostic_review_acknowledged");
  return true;
}

function saveReview(state: WorkflowIncisionState) {
  const review = currentReview(state);
  state.reviewAttention = null;
  if (acknowledgeDiagnosticReview(state, review)) return;
  const readiness = assessReviewReadiness({
    ...review,
    result: state.result,
    allowReferenceCandidates: true,
    requireHighRiskNotes: false,
  });
  if (!readiness.ok) {
    state.reviewAttention = readiness.attention;
    state.review.status = "pending_clinician_confirmation";
    renderState.incisionOverlay = null;
    publishLiveOverlayState(state, false, null, "workflow_incision_review_blocked");
    setStatus(state, readiness.message, "warning");
    requestFrame();
    publish(state, "review_blocked");
    return;
  }
  const record = buildRecord(state, state.result, "当前候选");
  if (!record) {
    setStatus(state, "没有可保存的候选", "warning");
    publish(state, "review_missing_candidate");
    return;
  }
  state.saved = [record];
  state.reviewAttention = null;
  if (review.status === "approved_for_discussion") loadAndActivateRecord(state, record);
  else {
    renderState.incisionOverlay = null;
    publishLiveOverlayState(state, false, null, "workflow_incision_review_changed");
    setStatus(state, `已保存${reviewStatusLabel(review.status)}；活动候选已撤销。`, review.status === "pending_clinician_confirmation" ? "normal" : "warning");
    requestFrame();
  }
  publish(state, "review_saved");
}

function saveCurrent(state: WorkflowIncisionState, label = `候选 ${state.saved.length + 1}`, forceDraft = false) {
  const review = currentReview(state);
  if (acknowledgeDiagnosticReview(state, review)) return;
  if (!review.reviewer) {
    state.reviewAttention = "reviewer";
    setStatus(state, "保存候选记录前请填写审阅人。", "warning");
    publish(state, "candidate_save_missing_reviewer");
    return;
  }
  const record = buildRecord(state, state.result, label, forceDraft);
  if (!record) {
    setStatus(state, "没有可保存的候选", "warning");
    publish(state, "candidate_save_missing");
    return;
  }
  state.saved.push(record);
  state.reviewAttention = null;
  setStatus(state, `已保存${label}`);
  publish(state, "candidate_saved");
}

function exportAllowed(state: WorkflowIncisionState, payload: unknown, label: string) {
  const report = auditExportPayload(payload);
  if (report.passed) return true;
  setStatus(state, `${label}已阻断：隐私预检发现 ${report.violation_count} 个问题。`, "warning");
  publish(state, "privacy_preflight_failed");
  return false;
}

function exportReview(state: WorkflowIncisionState) {
  const current = currentDiagnosticCandidateVisible(state)
    ? null
    : buildRecord(state, state.result, "当前候选");
  const payload = buildReviewExportPayload({ current, saved: state.saved, secondaryCues: secondaryCueSummary(state) });
  if (!exportAllowed(state, payload, "审阅 JSON 导出")) return;
  downloadText(`incision_review_${Date.now()}.json`, JSON.stringify(payload, null, 2));
}

function exportTumor(state: WorkflowIncisionState) {
  const tumor = currentTumor(state);
  if (!tumor) {
    setStatus(state, "无法导出肿物：请先在中央照片上选择肿物位置。", "warning");
    publish(state, "tumor_export_missing");
    return;
  }
  const payload = buildTumorExportPayload({
    tumor,
    tumorQuality: summarizeTumorInputQuality(tumor),
    boundarySummary: boundarySummary(state, { tumor, candidate: state.result?.candidate || {} }),
  });
  if (!exportAllowed(state, payload, "肿物输入 JSON 导出")) return;
  try {
    downloadText(`tumor_input_${Date.now()}.json`, JSON.stringify(payload, null, 2));
    setStatus(state, "已触发肿物输入 JSON 下载。文件不包含原始照片。", "normal");
    publish(state, "tumor_exported");
  } catch (error) {
    setStatus(state, `肿物导出失败：${error instanceof Error ? error.message : String(error)}`, "warning");
    publish(state, "tumor_export_failed");
  }
}

function requestFile(state: WorkflowIncisionState, id: string) {
  (rootInput(state, id) as HTMLInputElement | null)?.click();
}

async function importTumor(state: WorkflowIncisionState, file: File) {
  try {
    const imported = importedTumorFormState(JSON.parse(await file.text()), {
      diameterMin: 2,
      diameterMax: 40,
      depthMin: 0,
      depthMax: 35,
      depthFallback: state.depthMm,
      marginMin: 0,
      marginMax: 10,
      authorFallback: state.author,
    });
    resetMarkerRepair(state);
    state.markerMode = false;
    state.markerPointerSource = null;
    state.markerPreviewSuppressed = false;
    state.kind = imported.kind === "subcutaneous" ? "subcutaneous" : "cutaneous";
    state.diameterMm = Number(imported.diameterValue);
    state.depthMm = Number(imported.depthValue);
    // The simplified workflow always starts new planning at zero margin.
    state.marginMm = 0;
    state.ellipseRatio = 100;
    state.author = imported.author;
    state.boundaryMode = imported.boundaryMode;
    state.centerRef = pointToSurfaceRef(imported.tumor.center as Vec3, state.verts, state.tris);
    state.boundaryRefs = pointsToSurfaceRefs(imported.boundaryPoints, state.verts, state.tris);
    resetFreehandPhotoBoundary(state);
    state.boundaryClosed = state.boundaryRefs.length >= 3;
    state.boundaryActive = false;
    state.controlledBoundary = imported.tumor.source === "detector_confirmed";
    state.controlledBoundaryPhotoDiameterMm = state.controlledBoundary
      ? Number(imported.tumor.photo_boundary_enclosing_diameter_mm) || null
      : null;
    syncSelection(state);
    const outcome = await runWorkflow(state);
    if (outcome.status === "success" && outcome.requestId === state.workflowRequestId && state.mounted) {
      setStatus(state, "已导入肿物输入并重新生成候选");
      publish(state, "tumor_imported");
    }
  } catch (error) {
    setStatus(state, `导入肿物失败：${error instanceof Error ? error.message : String(error)}`, "warning");
    publish(state, "tumor_import_failed");
  }
}

async function importSecondaryCue(state: WorkflowIncisionState, file: File) {
  try {
    state.secondaryCues = normalizeSecondaryCuePayload(JSON.parse(await file.text()));
    setStatus(state, "已导入低置信辅助线索；候选几何未改变。");
    publish(state, "secondary_cue_imported");
  } catch (error) {
    setStatus(state, `导入辅助线索失败：${error instanceof Error ? error.message : String(error)}`, "warning");
    publish(state, "secondary_cue_import_failed");
  }
}

function controlledMarkerRepairable(detection: ControlledMarkerDetection) {
  if (["scan_range_too_small", "edge_discontinuous", "unstable_enclosure"].includes(String(detection.failure_code))) return true;
  const stage = String(detection.diagnostics?.failure_stage || "");
  return detection.failure_code === "seed_not_enclosed" && [
    "seed_region_leaks_to_roi_border",
    "boundary_support_low",
    "boundary_support_missing",
    "radial_boundary_incomplete",
    "radial_boundary_requires_endpoint_confirmation",
  ].includes(stage);
}

function controlledMarkerLowConfidenceRejection(detection: ControlledMarkerDetection): ControlledMarkerDetection {
  const weakBoundary = detection.ok
    && detection.boundary.length >= 3
    && (detection.warnings.includes("low_contrast_near_circular_recovered")
      || detection.diagnostics?.method === "low_contrast_near_circular");
  if (!weakBoundary) return detection;
  return {
    ...detection,
    ok: false,
    failure_code: "low_contrast",
    center: null,
    boundary: [],
    area_px: 0,
    bbox: null,
    geometry_mode: null,
    seed_relation: null,
    marker_area_px: 0,
    marker_bbox: null,
    confidence: 0,
    rejected_boundary: detection.boundary.map((point) => ({ ...point })),
    rejected_geometry_mode: detection.geometry_mode,
    rejected_reasons: [...new Set([
      ...(detection.rejected_reasons || []),
      "low_confidence_boundary",
    ])],
    warnings: [...new Set([
      ...detection.warnings,
      "low_confidence_boundary",
    ])],
  };
}

function drawRepairsToContext(state: WorkflowIncisionState, context: CanvasRenderingContext2D) {
  for (const stroke of state.repairStrokes) {
    if (!stroke.points.length) continue;
    context.beginPath();
    context.moveTo(stroke.points[0].x, stroke.points[0].y);
    stroke.points.slice(1).forEach((point) => context.lineTo(point.x, point.y));
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = stroke.widthPx;
    context.strokeStyle = "rgb(16, 18, 20)";
    context.stroke();
  }
}

function completeControlledMarkerAttempt(
  state: WorkflowIncisionState,
  mobileRetrySeed: { x: number; y: number } | null,
) {
  state.markerBusy = false;
  if (!mobileRetrySeed || !state.markerMode) return;
  state.markerSeed = { ...mobileRetrySeed };
  state.markerPendingSeed = { ...mobileRetrySeed };
  state.markerPointerSource = { ...mobileRetrySeed };
}

function retainRejectedMarkerPreview(
  state: WorkflowIncisionState,
  frame: PhotoPlanningFrameState,
  requestId: number,
  parameters: WorkflowMarkerRequestSnapshot,
  boundary: readonly { x: number; y: number }[],
  reasons: readonly string[],
) {
  state.rejectedMarkerPreview = boundary.length >= 3 ? {
    boundary: boundary.map((point) => ({ x: point.x, y: point.y })),
    sourceRevision: frame.revision,
    requestId,
    parameters,
    reasons: [...new Set(reasons)],
  } : null;
}

/**
 * Keep a visible, diagnostic-only cue when the detector rejects a low-contrast
 * area before it can produce a closed polygon. This is intentionally a small
 * photo-space ellipse: it is never converted to surface refs or a tumor input.
 */
export function diagnosticRejectedBoundaryFromDetection(
  image: { width: number; height: number },
  seed: { x: number; y: number },
  options: { roiRadius?: number; analysisRoiRadius?: number },
  detection: ControlledMarkerDetection,
): SvgPoint[] {
  if (!Number.isFinite(seed.x) || !Number.isFinite(seed.y)
    || image.width <= 0 || image.height <= 0
    || detection.failure_code === "invalid_image"
    || detection.failure_code === "seed_outside_image") return [];
  const scanRadius = Number.isFinite(Number(detection.scan?.radius_px))
    ? Number(detection.scan?.radius_px)
    : Number(options.roiRadius || options.analysisRoiRadius || 36);
  if (!(scanRadius > 2)) return [];
  const diagnostics = detection.diagnostics || {};
  const candidateDiameter = [
    diagnostics.detected_diameter_px,
    diagnostics.expected_diameter_px,
    detection.scan?.expected_diameter_px,
  ].map(Number).find((value) => Number.isFinite(value) && value >= 8) || null;
  // With no detector geometry, keep the cue clearly inside the blue scan
  // circle while making it large enough to surround the low-contrast patch.
  const radius = Math.min(
    scanRadius * 0.72,
    Math.max(8, candidateDiameter ? candidateDiameter / 2 : scanRadius * 0.42),
  );
  const center = detection.center && Number.isFinite(detection.center.x)
    && Number.isFinite(detection.center.y)
    ? detection.center
    : detection.bbox && Number.isFinite(detection.bbox.x)
      && Number.isFinite(detection.bbox.y)
      && Number.isFinite(detection.bbox.width)
      && Number.isFinite(detection.bbox.height)
      ? {
        x: detection.bbox.x + detection.bbox.width / 2,
        y: detection.bbox.y + detection.bbox.height / 2,
      }
      : seed;
  const rx = Math.min(radius, Math.max(3, image.width / 2 - 1));
  const ry = Math.min(radius * 0.82, Math.max(3, image.height / 2 - 1));
  const cx = Math.max(rx + 1, Math.min(image.width - rx - 1, center.x));
  const cy = Math.max(ry + 1, Math.min(image.height - ry - 1, center.y));
  return Array.from({ length: 48 }, (_, index) => {
    const angle = (index * Math.PI * 2) / 48;
    return { x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry };
  });
}

function markerDiagnosticInput(state: WorkflowIncisionState, frame: PhotoPlanningFrameState, seed: { x: number; y: number }, pixelsPerMm: number): RunInput {
  const { author: _author, ...parameters } = markerRequestSnapshot(state);
  return {
    revision: frame.revision, width: frame.width, height: frame.height, seed: { ...seed }, parameters,
    options: {
      roiRadius: Math.max(8, Math.round(parameters.scanDiameterMm * pixelsPerMm / 2)),
      analysisRoiRadius: 36,
      scanDiameterMm: parameters.scanDiameterMm,
    },
    repairs: state.repairStrokes.map((stroke) => ({ ...stroke, points: stroke.points.map((point) => ({ ...point })) })),
    mirror: renderState.mirror, pixelsPerMm, profile: CONTROLLED_MARKER_DETECTOR_PROFILE, implementationVersion: CONTROLLED_MARKER_DETECTOR_VERSION,
  };
}

async function replayMarkerDiagnostic(state: WorkflowIncisionState) {
  const diagnostics = markerDiagnostics.get(state);
  const saved = diagnostics?.imported;
  if (!diagnostics || !saved) { diagnostics?.message("请先导入诊断文件"); return; }
  try {
    const frame = sourceState.planning2d?.getFrameState();
    const seed = saved.input.seed;
    if (!frame?.source || frame.kind !== "image" || state.markerBusy || state.boundaryMode === "freehand"
      || !Number.isFinite(seed.x) || !Number.isFinite(seed.y) || seed.x < 0 || seed.y < 0 || seed.x >= frame.width || seed.y >= frame.height) throw new Error("当前图片或识别状态不满足复放条件");
    const projection = workflowPhotoProjection(state, frame);
    const ppm = projection && controlledMarkerPixelsPerMm(state, frame, seed, projection.surfaceLandmarks);
    if (!ppm || ppm <= 0) throw new Error("无法核对毫米尺度");
    const input = markerDiagnosticInput(state, frame, seed, ppm);
    const canvas = document.createElement("canvas"); canvas.width = frame.width; canvas.height = frame.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("无法核对照片像素");
    context.drawImage(frame.source as CanvasImageSource, 0, 0, frame.width, frame.height);
    const before = context.getImageData(0, 0, frame.width, frame.height).data;
    drawRepairsToContext(state, context);
    const check = diagnostics.begin(input, state.markerRequestId, "preflight", before, context.getImageData(0, 0, frame.width, frame.height).data, false);
    await check.evidence;
    if (!state.mounted || sourceState.planning2d?.getFrameState().revision !== frame.revision || state.markerBusy
      || JSON.stringify(input) !== JSON.stringify(markerDiagnosticInput(state, frame, seed, ppm))) throw new Error("核对期间输入已变化，请重试");
    const mismatches = diagnosticReplayMismatches(saved, check.run);
    if (mismatches.length) throw new Error(mismatches.join("；"));
    const worker = ensureWorker(state);
    if (saved.channel !== (worker ? "web_worker" : "main_thread_fallback")) throw new Error("实际执行通道不同，未运行识别");
    diagnostics.message("已知条件匹配，开始受控复放；客户端源码身份仍待确认");
    await runControlledMarker(state, seed, { worker, reference: saved });
  } catch (error) { diagnostics.message(error instanceof Error ? error.message : "复放核对失败，未回填导入结果"); }
}

async function runControlledMarker(state: WorkflowIncisionState, seed: { x: number; y: number }, replay?: { worker: WorkflowWorkerClient | null; reference: DiagnosticRun }) {
  const mobileRetrySeed = mobileWorkflowViewportActive() && state.markerPendingSeed
    ? { ...state.markerPendingSeed }
    : null;
  const frame = sourceState.planning2d?.getFrameState();
  if (state.boundaryMode === "freehand") {
    setStatus(state, FREEHAND_MARKER_DISABLED_MESSAGE, "warning");
    publish(state, "controlled_marker_freehand_blocked");
    return;
  }
  if (!frame?.source || frame.kind !== "image" || !frame.landmarks?.length) {
    setStatus(state, "请先上传并完成照片人脸检测，再使用受控标记。", "warning");
    publish(state, "controlled_marker_no_photo");
    return;
  }
  if (state.markerBusy) return;
  const started = markerRequestSnapshot(state);
  const photoProjection = workflowPhotoProjection(state, frame);
  if (!photoProjection) {
    setStatus(state, "当前照片无法建立切口投影表面，请重新上传正面照片。", "warning");
    publish(state, "controlled_marker_no_surface");
    return;
  }
  const pixelsPerMm = controlledMarkerPixelsPerMm(state, frame, seed, photoProjection.surfaceLandmarks);
  if (!(pixelsPerMm && pixelsPerMm > 0)) {
    setStatus(state, "当前照片无法建立毫米扫描尺度，请重新上传正面照片。", "warning");
    publish(state, "controlled_marker_no_scale");
    return;
  }
  // Match the standalone workflow: a retry starts from an empty shared
  // selection so a failed attempt cannot look like a newly detected lesion.
  sourceState.planning2d?.setSelection({ centerRef: null, boundaryRefs: [] });
  state.markerPreviewSuppressed = true;
  requestFrame();
  const options = {
    roiRadius: Math.max(8, Math.round(started.scanDiameterMm * pixelsPerMm / 2)),
    analysisRoiRadius: 36,
    scanDiameterMm: started.scanDiameterMm,
  };
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) {
    setStatus(state, "浏览器无法读取当前照片像素，受控标记未运行。", "warning");
    publish(state, "controlled_marker_no_context");
    return;
  }
  prepareControlledMarkerAttempt(state);
  context.drawImage(frame.source as CanvasImageSource, 0, 0, frame.width, frame.height);
  const diagnostics = markerDiagnostics.get(state);
  let diagnosticBefore = diagnostics ? context.getImageData(0, 0, frame.width, frame.height).data : null;
  drawRepairsToContext(state, context);
  const image = context.getImageData(0, 0, frame.width, frame.height);
  const requestId = ++state.markerRequestId;
  if (mobileRetrySeed) state.markerPendingSeed = null;
  state.markerBusy = true;
  state.markerSeed = { ...seed };
  state.markerSourceRevision = frame.revision;
  setStatus(state, state.repairStrokes.length ? "正在使用人工补线重新识别肿物边界…" : "正在识别肿物边界…");
  const diagnosticActionId = diagnostics?.recordAction({
    domain: "controlled_marker", action: "recognition", stage: "started",
    reason: "controlled_marker_started", request_id: requestId,
    details: { source_revision: frame.revision, scan_diameter_mm: started.scanDiameterMm },
  }) || null;
  publish(state, "controlled_marker_running", { actionId: diagnosticActionId });
  const worker = replay ? replay.worker : ensureWorker(state);
  let diagnosticRun: ReturnType<MarkerRunDiagnostics["begin"]> | undefined;
  if (diagnostics && diagnosticBefore) {
    try { diagnosticRun = diagnostics.begin(markerDiagnosticInput(state, frame, seed, pixelsPerMm), requestId, worker ? "web_worker" : "main_thread_fallback", diagnosticBefore, image.data, true, replay?.reference, diagnosticActionId); }
    catch { diagnostics.message("诊断采集失败；识别仍按原流程运行"); }
    finally { diagnosticBefore = null; }
  }
  let detectionPromise: Promise<ControlledMarkerDetection>;
  const detectOnMainThread = () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const operation = new Promise<ControlledMarkerDetection>((resolve, reject) => {
      // Yield once so the status update paints before the CPU fallback starts.
      window.setTimeout(() => {
        try { resolve(detectControlledMarker(image, seed, options)); }
        catch (error) { reject(error); }
      }, 0);
    });
    const timeout = new Promise<ControlledMarkerDetection>((_, reject) => {
      timer = setTimeout(() => reject(new Error("切口识别计算超时；请检查照片范围后重试。")), 12_000);
    });
    return Promise.race([operation, timeout]).finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    });
  };
  const detectBaselineOnMainThread = () => new Promise<ControlledMarkerDetection>((resolve, reject) => {
    window.setTimeout(() => {
      try { resolve(detectControlledMarkerBaseline(image, seed, options)); }
      catch (error) { reject(error); }
    }, 0);
  });
  try {
    detectionPromise = worker
      ? withWorkflowTimeout(
        worker.ready.then(() => {
          // Keep the original pixels for synchronous fallback and rejected-boundary recovery.
          const data = image.data.slice();
          return worker.api.detectControlledMarker(
            Comlink.transfer({ width: image.width, height: image.height, data }, [data.buffer]),
            seed,
            options,
          );
        }),
        WORKFLOW_WORKER_TIMEOUT_MS,
        "切口识别线程启动或计算超时；请检查照片范围后重试。",
      ).catch((error) => {
        if (state.worker === worker) {
          worker.dispose();
          state.worker = null;
          state.workerFailed = true;
        }
        setStatus(state, "切口识别线程不可用，已切换到本地回退计算…", "warning");
        return detectOnMainThread().catch(() => detectBaselineOnMainThread());
      })
      : detectOnMainThread();
  } catch (error) { diagnosticRun?.finish(null, true); throw error; }
  try {
    const rawDetection = await detectionPromise;
    // Refinement may correctly reject a candidate after the synchronous
    // detector found a drawable outline. Keep that outline diagnostic-only so
    // a rejected result remains visible without becoming an incision.
    const resolvedDetection = (() => {
      const baselineRecovered = (() => {
        if (rawDetection.ok || (rawDetection.rejected_boundary?.length || 0) >= 3) return rawDetection;
        try {
          const baseline = detectControlledMarkerBaseline(image, seed, options);
          if (baseline.boundary.length < 3) return rawDetection;
          return {
            ...rawDetection,
            rejected_boundary: baseline.boundary.map((point) => ({ ...point })),
            rejected_geometry_mode: rawDetection.rejected_geometry_mode || baseline.geometry_mode,
            rejected_reasons: [...new Set([
              ...(rawDetection.rejected_reasons || []),
              "refined_candidate_rejected",
            ])],
          };
        } catch {
          return rawDetection;
        }
      })();
      const lowConfidenceRejected = controlledMarkerLowConfidenceRejection(baselineRecovered);
      if (lowConfidenceRejected !== baselineRecovered) return lowConfidenceRejected;
      if (baselineRecovered.ok || (baselineRecovered.rejected_boundary?.length || 0) >= 3) return baselineRecovered;
      const fallback = diagnosticRejectedBoundaryFromDetection(image, seed, options, baselineRecovered);
      return fallback.length >= 3 ? {
        ...baselineRecovered,
        rejected_boundary: fallback,
        rejected_reasons: [...new Set([
          ...(baselineRecovered.rejected_reasons || []),
          "low_confidence_boundary",
        ])],
      } : baselineRecovered;
    })();
    // A detector can return an otherwise usable result that is still rejected
    // by the workflow gate (for example, missing center or unsupported
    // geometry). Preserve a diagnostic cue for that path as well, so the
    // operator can see what was rejected without creating a candidate.
    const detection = (() => {
      const acceptedGeometry = resolvedDetection.ok
        && Boolean(resolvedDetection.center)
        && ["enclosed_region", "dark_component"].includes(resolvedDetection.geometry_mode || "");
      if (acceptedGeometry || (resolvedDetection.rejected_boundary?.length || 0) >= 3) return resolvedDetection;
      const fallback = diagnosticRejectedBoundaryFromDetection(image, seed, options, resolvedDetection);
      return fallback.length >= 3 ? {
        ...resolvedDetection,
        rejected_boundary: fallback,
        rejected_reasons: [...new Set([
          ...(resolvedDetection.rejected_reasons || []),
          "low_confidence_boundary",
        ])],
      } : resolvedDetection;
    })();
    diagnosticRun?.finish(detection, false, !state.mounted || requestId !== state.markerRequestId ? "discarded_request"
      : sourceState.planning2d?.getFrameState().revision !== frame.revision ? "discarded_source"
        : !workflowMarkerRequestStillCurrent(started, markerRequestSnapshot(state)) ? "discarded_parameters" : "recorded");
    if (!state.mounted || requestId !== state.markerRequestId) return;
    if (sourceState.planning2d?.getFrameState().revision !== frame.revision) {
      state.markerBusy = false;
      resetMarkerRepair(state);
      setStatus(state, "照片在识别期间已变化，旧识别结果已丢弃。", "warning");
      publish(state, "controlled_marker_stale_source", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    if (!workflowMarkerRequestStillCurrent(started, markerRequestSnapshot(state))) {
      resetMarkerRepair(state);
      state.markerPreviewSuppressed = state.markerMode;
      setStatus(state, "识别期间肿物类型、参数、扫描范围或记录者发生变化；为避免套用旧结果，请重新点击标记。", "warning");
      publish(state, "controlled_marker_stale_parameters", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    if (!mobileRetrySeed) state.markerBusy = false;
    if (!detection.ok || !detection.center || !["enclosed_region", "dark_component"].includes(detection.geometry_mode || "")) {
      completeControlledMarkerAttempt(state, mobileRetrySeed);
      const rejectedBoundary = detection.rejected_boundary || [];
      state.rejectedMarkerPreview = rejectedBoundary.length >= 3 ? {
        boundary: rejectedBoundary.map((point) => ({ x: point.x, y: point.y })),
        sourceRevision: frame.revision,
        requestId,
        parameters: started,
        reasons: [...(detection.rejected_reasons || [])],
      } : null;
      // The rejected outline is independent of accepted candidate visibility;
      // make it paint immediately after the async detector settles.
      state.markerPreviewSuppressed = false;
      requestFrame();
      state.repairAvailable = controlledMarkerRepairable(detection) || state.repairStrokes.length > 0;
      const rejectedReasonCopy = (detection.rejected_reasons || [])
        .map((code) => rejectedReasonLabelForStatus(code))
        .filter(Boolean);
      const status = state.rejectedMarkerPreview
        ? `肿物边界识别触碰门禁：${rejectedReasonCopy.join("；") || "边界证据不足"}`
        : `肿物边界识别失败：${controlledMarkerFailureMessage(detection)}`;
      setStatus(state, status, "warning");
      publish(state, "controlled_marker_failed", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    // Accepted photo-space geometry is independent of whether a surgical
    // candidate can be mapped safely onto the face surface.
    state.boundaryPhotoPoints = detection.boundary.map((point) => ({ x: point.x, y: point.y }));
    state.boundaryPhotoRevision = frame.revision;
    state.boundaryClosed = true;
    state.controlledBoundary = true;
    state.markerPreviewSuppressed = false;
    let centerRef = workflowSurfaceRefAtSource(state, frame, detection.center);
    let boundaryRefs = detection.boundary
      .map((point) => workflowSurfaceRefAtSource(state, frame, point))
      .filter((ref): ref is SurfaceRef => Boolean(ref));
    // Controlled detection has already produced a closed, gated photo-space
    // boundary. If almost all boundary points pass the strict skin predicate,
    // permit a projected-surface-only retry for this result. This recovers a
    // local colour-predicate false negative without weakening the shared skin
    // predicate or the downstream 3D opening exclusion.
    if ((!centerRef || boundaryRefs.length < 3)
      && detection.boundary.length >= 8
      && boundaryRefs.length >= Math.max(3, Math.ceil(detection.boundary.length * 0.8))) {
      const projectedCenterRef = workflowSurfaceRefAtSource(state, frame, detection.center, true);
      const projectedBoundaryRefs = detection.boundary
        .map((point) => workflowSurfaceRefAtSource(state, frame, point, true))
        .filter((ref): ref is SurfaceRef => Boolean(ref));
      if (projectedCenterRef && projectedBoundaryRefs.length === detection.boundary.length) {
        centerRef = projectedCenterRef;
        boundaryRefs = projectedBoundaryRefs;
      }
    }
    if (!centerRef || boundaryRefs.length < 3) {
      completeControlledMarkerAttempt(state, mobileRetrySeed);
      retainRejectedMarkerPreview(
        state,
        frame,
        requestId,
        started,
        detection.boundary,
        ["boundary_unmapped"],
      );
      state.repairAvailable = true;
      setStatus(state, "黄色识别边界已保留；无法映射到可用面部表面，暂不能生成切口。可换位置重试或补齐可见缺口。", "warning");
      publish(state, "controlled_marker_unmapped", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    const detectedCenter = surfaceRefToModelPoint(centerRef, state.verts, state.tris);
    const detectedBoundary = boundaryRefs
      .map((ref) => surfaceRefToModelPoint(ref, state.verts, state.tris))
      .filter((point): point is Vec3 => Boolean(point));
    const detectedTumor = detectedCenter
      ? withControlledMarkerProvenance(buildTumorInput({
        kind: started.kind,
        center: detectedCenter,
        diameterMm: started.diameterMm,
        depthMm: started.depthMm,
        marginMm: started.marginMm,
        boundary: detectedBoundary,
        boundaryMode: "freehand",
        author: started.author,
      }), true)
      : null;
    if (!detectedTumor || !inspectTumorEngineeringExclusions(detectedTumor, state.verts).passed) {
      completeControlledMarkerAttempt(state, mobileRetrySeed);
      retainRejectedMarkerPreview(
        state,
        frame,
        requestId,
        started,
        detection.boundary,
        ["engineering_exclusion"],
      );
      state.repairAvailable = true;
      setStatus(state, "黄色识别边界已保留；识别范围进入眼裂、口裂或鼻孔等非皮肤开口，暂不能生成切口。", "warning");
      publish(state, "controlled_marker_opening_rejected", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    state.centerRef = centerRef;
    state.rejectedMarkerPreview = null;
    state.boundaryRefs = boundaryRefs;
    state.boundaryPhotoPoints = detection.boundary.map((point) => ({ x: point.x, y: point.y }));
    state.boundaryPhotoRevision = frame.revision;
    state.boundaryDrawingPointerId = null;
    state.boundaryDrawingStartIndex = null;
    state.boundaryClosed = true;
    state.boundaryActive = false;
    state.controlledBoundary = true;
    state.controlledBoundaryPhotoDiameterMm = workflowPhotoBoundaryEnclosingDiameterMm(
      detection.center,
      detection.boundary,
      pixelsPerMm,
    );
    state.selectionMode = false;
    state.repairMode = false;
    state.repairAvailable = state.repairStrokes.length > 0;
    state.markerPreviewSuppressed = false;
    syncSelection(state);
    const outcome = await runWorkflow(state);
    if (!state.mounted || requestId !== state.markerRequestId) return;
    // A public static host can finish an asynchronous photo/RSTL update while
    // candidate generation is running. That makes this request stale after
    // the detector already produced a valid boundary. Clear the mobile
    // confirmation lock before returning, otherwise every later tap is
    // swallowed by blockMarkerBusyPointer and the control appears to reject
    // all subsequent lesions.
    if (sourceState.planning2d?.getFrameState().revision !== frame.revision) {
      completeControlledMarkerAttempt(state, mobileRetrySeed);
      setStatus(state, "照片在候选生成期间已变化，旧识别结果已丢弃；请重新点击肿物位置。", "warning");
      publish(state, "controlled_marker_candidate_stale_source", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    completeControlledMarkerAttempt(state, mobileRetrySeed);
    if (outcome.status === "stale" || outcome.requestId !== state.workflowRequestId) {
      publish(state, "controlled_marker_candidate_stale", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    if (outcome.status !== "success") {
      setStatus(state, `受控标记边界已识别；${state.stageStatus}`, "warning");
      publish(state, "controlled_marker_candidate_failed", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
      return;
    }
    setStatus(
      state,
      `已识别受控标记边界（小肿物边界候选算法 / ${CONTROLLED_MARKER_DETECTOR_VERSION}），候选已生成并等待审阅。`,
      state.result?.guardrails?.passed ? "normal" : "warning",
    );
    publish(state, "controlled_marker_applied", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
  } catch (error) {
    diagnosticRun?.finish(null, true);
    if (!state.mounted || requestId !== state.markerRequestId) return;
    if (worker && state.worker === worker) {
      worker.dispose();
      state.worker = null;
      state.workerFailed = false;
    }
    completeControlledMarkerAttempt(state, mobileRetrySeed);
    setStatus(state, `受控标记识别失败：${error instanceof Error ? error.message : String(error)}`, "warning");
    publish(state, "controlled_marker_error", { actionId: diagnosticActionId, runId: diagnosticRun?.run.run_id });
  }
}

function pathData(points: Array<{ x: number; y: number }>, close = false) {
  if (!points.length) return "";
  return `M ${points.map((point) => `${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(" L ")}${close ? " Z" : ""}`;
}

function clientPoints(state: WorkflowIncisionState, refs: SurfaceRef[]) {
  const planning = sourceState.planning2d;
  if (!planning) return [];
  const frame = planning.getFrameState();
  const projection = workflowPhotoProjection(state, frame);
  if (!projection) return [];
  return refs.map((ref) => surfaceRefToSourcePoint(ref, projection.surfaceLandmarks, state.tris))
    .map((point) => point ? sourceClientPoint(state, [point.x, point.y, 0]) : null)
    .filter((point): point is { x: number; y: number } => Boolean(point));
}

function sourceClientPoint(state: WorkflowIncisionState, point: Vec3) {
  const planning = sourceState.planning2d;
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  if (!planning || !wrap) return null;
  const frame = planning.getFrameState();
  const crop = renderState.focusCrop;
  const viewportPoint = workflowFocusViewportPoint(
    { x: point[0], y: point[1] },
    { width: frame.width, height: frame.height },
    crop,
  );
  const mapped = planning.sourceToClient(viewportPoint);
  if (!mapped) return null;
  const rect = wrap.getBoundingClientRect();
  const viewportLeft = frame.transform?.viewportLeft ?? rect.left;
  const viewportTop = frame.transform?.viewportTop ?? rect.top;
  return { x: mapped.x - viewportLeft, y: mapped.y - viewportTop };
}

// Diagnostic only: keep the full rejected outline, including off-image points.
// Normal candidate, lesion boundary and picking retain their existing mapping.
function diagnosticSourceClientPoint(state: WorkflowIncisionState, point: Vec3) {
  if (!point.every(Number.isFinite)) return null;
  const planning = sourceState.planning2d;
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  if (!planning || !wrap) return null;
  const frame = planning.getFrameState();
  const transform = frame.transform;
  // Static hosts can publish a valid image frame before the canvas transform
  // object is populated. The regular source mapping already handles that
  // state, so keep the diagnostic-only boundary visible instead of dropping
  // every point until a later resize event.
  const transformReady = [
    transform?.sourceWidth,
    transform?.sourceHeight,
    transform?.displayLeft,
    transform?.displayTop,
    transform?.displayWidth,
    transform?.displayHeight,
    transform?.viewportLeft,
    transform?.viewportTop,
  ].every((value) => Number.isFinite(value))
    && Number(transform?.sourceWidth) > 0
    && Number(transform?.sourceHeight) > 0
    && Number(transform?.displayWidth) > 0
    && Number(transform?.displayHeight) > 0;
  if (!transform || !transformReady) return sourceClientPoint(state, point);
  const viewportPoint = workflowFocusViewportPoint(
    { x: point[0], y: point[1] },
    { width: frame.width, height: frame.height },
    renderState.focusCrop,
  );
  let x = viewportPoint.x / transform.sourceWidth;
  if (transform.mirror) x = 1 - x;
  return {
    x: transform.displayLeft + x * transform.displayWidth - transform.viewportLeft,
    y: transform.displayTop + viewportPoint.y / transform.sourceHeight * transform.displayHeight - transform.viewportTop,
  };
}

function sourcePointAtClient(
  state: WorkflowIncisionState,
  point: { x: number; y: number },
) {
  const planning = sourceState.planning2d;
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  if (!planning || !wrap) return null;
  const frame = planning.getFrameState();
  const rect = wrap.getBoundingClientRect();
  return planning.clientToSource(workflowPlanningClientPoint(
    point,
    { left: rect.left, top: rect.top },
    frame.transform,
  ));
}

function clearWorkflowDraftOverlay(state: WorkflowIncisionState) {
  const svg = state.root.querySelector<SVGSVGElement>("#workflowIncisionOverlay");
  if (!svg) return;
  for (const selector of [
    "[data-workflow-boundary-halo]",
    "[data-workflow-boundary]",
    "[data-workflow-candidate-halo]",
    "[data-workflow-candidate]",
    "[data-workflow-diagnostic-candidate]",
    "[data-workflow-rejected-marker]",
  ]) {
    svg.querySelector<SVGPathElement>(selector)?.setAttribute("d", "");
  }
  const center = svg.querySelector<SVGCircleElement>("[data-workflow-center]");
  if (center) center.style.display = "none";
  const incisionCenter = svg.querySelector<SVGGElement>("[data-workflow-incision-center]");
  if (incisionCenter) incisionCenter.style.display = "none";
}

function drawDraftOverlay(state: WorkflowIncisionState) {
  const svg = state.root.querySelector<SVGSVGElement>("#workflowIncisionOverlay");
  if (!svg) return;
  const frame = sourceState.planning2d?.getFrameState();
  const visible = frame?.kind === "image" && Boolean(frame.landmarks?.length);
  svg.style.display = visible ? "" : "none";
  if (!visible || !frame) {
    clearWorkflowDraftOverlay(state);
    return;
  }
  const geometry = workflowPhotoGeometry(state, frame);
  const planningVisible = !state.markerPreviewSuppressed;
  const center = planningVisible && state.centerRef ? clientPoints(state, [state.centerRef])[0] : null;
  const boundaryVisible = planningVisible
    && (state.controlledBoundary || state.boundaryMode === "freehand");
  const tumorOutline = boundaryVisible && geometry ? workflowPhotoTumorOutline(state.kind, geometry) : [];
  const photoBoundary = boundaryVisible
    && state.boundaryPhotoRevision === frame.revision
    && state.boundaryPhotoPoints.length > 0
    ? state.boundaryPhotoPoints
      .map((point) => sourceClientPoint(state, [point.x, point.y, 0]))
      .filter((point): point is { x: number; y: number } => Boolean(point))
    : [];
  const boundary = photoBoundary.length
    ? photoBoundary
    : geometry
    ? planningVisible
      ? tumorOutline.map((point) => sourceClientPoint(state, point)).filter((point): point is { x: number; y: number } => Boolean(point))
      : []
    : [];
  const boundaryPath = svg.querySelector<SVGPathElement>("[data-workflow-boundary]");
  const boundaryHaloPath = svg.querySelector<SVGPathElement>("[data-workflow-boundary-halo]");
  const candidatePath = svg.querySelector<SVGPathElement>("[data-workflow-candidate]");
  const candidateHaloPath = svg.querySelector<SVGPathElement>("[data-workflow-candidate-halo]");
  const diagnosticCandidatePath = svg.querySelector<SVGPathElement>("[data-workflow-diagnostic-candidate]");
  const rejectedMarkerPath = svg.querySelector<SVGPathElement>("[data-workflow-rejected-marker]");
  const centerCircle = svg.querySelector<SVGCircleElement>("[data-workflow-center]");
  const incisionCenterGroup = svg.querySelector<SVGGElement>("[data-workflow-incision-center]");
  const boundaryPathData = photoBoundary.length && !state.boundaryClosed
    ? pathData(boundary)
    : workflowClosedBoundarySvgPath(boundary);
  boundaryPath?.setAttribute("d", boundaryPathData);
  boundaryHaloPath?.setAttribute("d", boundaryPathData);
  const photoOpeningIntersection = photoDiagnosticOpeningIntersection(state, geometry);
  const effectiveCandidateDisplayBlocked = (state.result?.candidate_display_blocked === true
    && !photoDisplayRecoveryActive(state, geometry))
    || Boolean(photoOpeningIntersection);
  const renderedCandidatePathData = geometry
    ? state.result?.candidate?.type === "fusiform"
      ? workflowFusiformSvgPath(geometry.fusiformRendering, (point) => sourceClientPoint(state, point))
        || pathData(geometry.candidate.map((point) => sourceClientPoint(state, point)).filter((point): point is { x: number; y: number } => Boolean(point)), true)
      : pathData(geometry.candidate.map((point) => sourceClientPoint(state, point)).filter((point): point is { x: number; y: number } => Boolean(point)))
    : "";
  const diagnosticCandidate = workflowDiagnosticCandidateOutline(state.result?.candidate?.type, geometry);
  const diagnosticCandidatePathData = geometry
    ? state.result?.candidate?.type === "fusiform"
      ? workflowDiagnosticFusiformSvgPath(diagnosticCandidate, (point) => diagnosticSourceClientPoint(state, point))
      : pathData(diagnosticCandidate.map((point) => sourceClientPoint(state, point)).filter((point): point is { x: number; y: number } => Boolean(point)))
    : "";
  const candidatePresentation = workflowPhotoCandidatePresentation(
    { ...state.result, candidate_display_blocked: effectiveCandidateDisplayBlocked },
    Boolean(geometry?.candidateProjection.valid),
    diagnosticCandidate,
    photoOpeningIntersection,
  );
  // Risk changes colour only: preserve the original clipped/cubic photo path.
  const displayedDiagnosticPathData = workflowCandidateDisplayAllowed(
    { candidate_display_blocked: effectiveCandidateDisplayBlocked },
    Boolean(geometry?.candidateProjection.valid),
  ) ? renderedCandidatePathData : diagnosticCandidatePathData;
  candidatePath?.setAttribute("d", planningVisible && candidatePresentation.normalVisible ? renderedCandidatePathData : "");
  candidateHaloPath?.setAttribute("d", planningVisible && candidatePresentation.normalVisible ? renderedCandidatePathData : "");
  diagnosticCandidatePath?.setAttribute("d", planningVisible && candidatePresentation.diagnosticVisible ? displayedDiagnosticPathData : "");
  // A rejected detector outline is diagnostic-only. It is painted only while
  // the same photo, request, and marker parameters are still active; it can
  // never become the accepted yellow boundary or a confirmable incision.
  const rejectedPreview = state.rejectedMarkerPreview;
  const rejectedFresh = Boolean(
    rejectedPreview
      && !state.markerBusy
      && frame
      && rejectedPreview.sourceRevision === frame.revision
      && rejectedPreview.requestId === state.markerRequestId
      && workflowMarkerRequestStillCurrent(rejectedPreview.parameters, markerRequestSnapshot(state)),
  );
  const rejectedPoints = rejectedFresh && rejectedPreview
    // A rejected outline is diagnostic photo geometry. It may sit on hair,
    // the face edge, or outside the usable surface, so surface-aware mapping
    // would erase exactly the cases this purple line is meant to expose.
    ? rejectedPreview.boundary.map((point) => diagnosticSourceClientPoint(state, [point.x, point.y, 0]))
    : [];
  const rejectedMapped = rejectedFresh && rejectedPoints.length === rejectedPreview?.boundary.length
    && rejectedPoints.every((point): point is { x: number; y: number } => point !== null
      && Number.isFinite(point.x) && Number.isFinite(point.y))
    ? rejectedPoints as Array<{ x: number; y: number }>
    : [];
  rejectedMarkerPath?.setAttribute("d", rejectedMapped.length >= 3 ? pathData(rejectedMapped, true) : "");
  const styleBoundary = boundary.length ? boundary : geometry
    ? workflowPhotoTumorOutline(state.kind, geometry)
      .map((point) => sourceClientPoint(state, point))
      .filter((point): point is { x: number; y: number } => Boolean(point))
    : [];
  const styleBounds = styleBoundary.reduce((bounds, point) => ({
    left: Math.min(bounds.left, point.x), right: Math.max(bounds.right, point.x),
    top: Math.min(bounds.top, point.y), bottom: Math.max(bounds.bottom, point.y),
  }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
  const lesionExtentCss = styleBoundary.length >= 3
    ? Math.min(styleBounds.right - styleBounds.left, styleBounds.bottom - styleBounds.top)
    : undefined;
  const photoWidthCss = frame.transform
    ? frame.transform.displayWidth * frame.width / Math.max(1, renderState.focusCrop?.sw ?? frame.width)
    : undefined;
  const overlayStyle = incisionOverlayScreenStyle(state.result?.candidate?.type, {
    compact: mobileWorkflowViewportActive(),
    viewScale: frame.transform?.zoom,
    photoWidthCss,
    lesionExtentCss,
  });
  if (boundaryPath) {
    boundaryPath.style.stroke = overlayStyle.boundary.color;
    boundaryPath.style.strokeWidth = String(overlayStyle.boundary.lineWidth);
  }
  if (boundaryHaloPath) {
    boundaryHaloPath.style.stroke = overlayStyle.boundary.haloColor;
    boundaryHaloPath.style.strokeWidth = String(overlayStyle.boundary.haloWidth);
  }
  if (candidatePath) {
    candidatePath.style.stroke = overlayStyle.candidate.color;
    candidatePath.style.strokeWidth = String(overlayStyle.candidate.lineWidth);
  }
  if (candidateHaloPath) {
    candidateHaloPath.style.stroke = overlayStyle.candidate.haloColor;
    candidateHaloPath.style.strokeWidth = String(overlayStyle.candidate.haloWidth);
  }
  if (diagnosticCandidatePath) {
    diagnosticCandidatePath.style.strokeWidth = String(overlayStyle.candidate.lineWidth);
    const scale = (photoWidthCss ?? 650) / 650;
    diagnosticCandidatePath.style.strokeDasharray = `${7 * scale} ${5 * scale}`;
  }
  if (rejectedMarkerPath) {
    rejectedMarkerPath.style.strokeWidth = String(overlayStyle.boundary.lineWidth);
    const scale = (photoWidthCss ?? 650) / 650;
    rejectedMarkerPath.style.strokeDasharray = `${6 * scale} ${4 * scale}`;
  }
  if (center && centerCircle) {
    centerCircle.style.display = "";
    centerCircle.setAttribute("r", String(overlayStyle.center.radiusCss));
    centerCircle.style.fill = overlayStyle.center.color;
    centerCircle.style.stroke = overlayStyle.center.strokeColor;
    centerCircle.style.strokeWidth = String(overlayStyle.center.strokeWidthCss);
    centerCircle.setAttribute("cx", String(center.x));
    centerCircle.setAttribute("cy", String(center.y));
  } else if (centerCircle) {
    centerCircle.style.display = "none";
  }
  const incisionCenter = planningVisible && geometry?.planningCenter
    ? sourceClientPoint(state, geometry.planningCenter)
    : null;
  if (incisionCenter && incisionCenterGroup && state.result?.candidate?.type === "fusiform") {
    incisionCenterGroup.style.display = "";
    incisionCenterGroup.setAttribute("transform", `translate(${incisionCenter.x} ${incisionCenter.y})`);
    const dot = incisionCenterGroup.querySelector("circle");
    if (dot) {
      dot.setAttribute("r", String(overlayStyle.incisionCenter.radiusCss));
      dot.style.fill = overlayStyle.incisionCenter.color;
      dot.style.stroke = overlayStyle.incisionCenter.strokeColor;
      dot.style.strokeWidth = String(overlayStyle.incisionCenter.strokeWidthCss);
    }
  } else if (incisionCenterGroup) {
    incisionCenterGroup.style.display = "none";
  }
  drawRepairStrokes(state);
  drawControlledMarkerScan(state);
}

function drawControlledMarkerScan(state: WorkflowIncisionState) {
  const group = state.root.querySelector<SVGGElement>("[data-workflow-marker-scan]");
  const circle = group?.querySelector<SVGCircleElement>("[data-workflow-marker-scan-circle]");
  const label = group?.querySelector<SVGTextElement>("[data-workflow-marker-scan-label]");
  const planning = sourceState.planning2d;
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  const frame = planning?.getFrameState();
  const sourcePoint = state.markerPointerSource;
  if (
    !group || !circle || !label || !planning || !wrap || !sourcePoint
    || !state.markerMode || state.repairMode
    || Boolean(renderState.focusRegion)
    || frame?.kind !== "image" || !frame.landmarks?.length
  ) {
    if (group) group.style.display = "none";
    return;
  }
  const projection = workflowPhotoProjection(state, frame);
  const pixelsPerMm = projection?.surfaceLandmarks.length && frame
    ? controlledMarkerPixelsPerMm(state, frame, sourcePoint, projection.surfaceLandmarks)
    : null;
  const geometry = pixelsPerMm ? workflowScanCircleGeometry({
    sourcePoint,
    scanDiameterMm: state.scanDiameterMm,
    pixelsPerMm,
    project: (point) => sourceClientPoint(state, [point.x, point.y, 0]),
  }) : null;
  if (!geometry) {
    group.style.display = "none";
    return;
  }
  circle.setAttribute("cx", String(geometry.center.x));
  circle.setAttribute("cy", String(geometry.center.y));
  circle.setAttribute("r", String(geometry.radius));
  label.setAttribute("x", String(geometry.center.x));
  label.setAttribute("y", String(geometry.center.y - geometry.radius - 7));
  label.textContent = `扫描 ${state.scanDiameterMm} mm`;
  group.style.display = "";
}

let overlayFrame = 0;
function scheduleOverlayDraw(state: WorkflowIncisionState) {
  if (overlayFrame || !state.mounted) return;
  overlayFrame = requestAnimationFrame(() => {
    overlayFrame = 0;
    if (state.mounted) drawDraftOverlay(state);
  });
}

function observeWorkflowOverlayResize(state: WorkflowIncisionState) {
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  const canvas = state.root.querySelector<HTMLCanvasElement>("#canvas");
  if (!wrap || typeof ResizeObserver !== "function") return () => {};
  let frame = 0;
  let disposed = false;
  const observer = new ResizeObserver(() => {
    if (disposed || !state.mounted) return;
    if (frame) cancelAnimationFrame(frame);
    // Live fits the image in its own animation-frame callback. Wait until the
    // following frame so SVG projection consumes that fit, regardless of the
    // order in which the two resize observers were notified. Only redraw SVG;
    // do not update the shared view, lesion coordinates or candidate state.
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!disposed && state.mounted) drawDraftOverlay(state);
      });
    });
  });
  observer.observe(wrap);
  if (canvas) observer.observe(canvas);
  return () => {
    disposed = true;
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
}

function drawRepairStrokes(state: WorkflowIncisionState) {
  const group = state.root.querySelector<SVGGElement>("[data-workflow-repairs]");
  const planning = sourceState.planning2d;
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  if (!group || !planning || !wrap) return;
  group.replaceChildren();
  for (const stroke of [...state.repairStrokes, ...(state.repairDrawing ? [state.repairDrawing] : [])]) {
    const points = stroke.points
      .map((point) => sourceClientPoint(state, [point.x, point.y, 0]))
      .filter((point): point is { x: number; y: number } => Boolean(point));
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathData(points));
    path.setAttribute("class", "workflow-repair-stroke");
    group.append(path);
  }
}

function freehandDisplaySamples(state: WorkflowIncisionState) {
  const planning = sourceState.planning2d;
  if (!planning) return [];
  return state.boundaryPhotoPoints
    .map((source) => {
      const display = planning.sourceToClient(source);
      return display ? { source, display } : null;
    })
    .filter((sample): sample is { source: SvgPoint; display: SvgPoint } => Boolean(sample));
}

function freehandDisplayPoints(state: WorkflowIncisionState): SvgPoint[] {
  return freehandDisplaySamples(state).map(({ display }) => display);
}

function claimWorkflowPointer(event: Event) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
}

function claimFreehandPointer(event: PointerEvent) {
  event.preventDefault();
  if (isMobileWorkflowTouch(event)) return;
  event.stopPropagation();
  event.stopImmediatePropagation();
}

function cancelFreehandStrokeForTouchGesture(state: WorkflowIncisionState) {
  if (state.boundaryDrawingStartIndex !== null) {
    state.boundaryPhotoPoints.splice(state.boundaryDrawingStartIndex);
  }
  state.boundaryDrawingPointerId = null;
  state.boundaryDrawingStartIndex = null;
  state.boundaryClosed = false;
  setStatus(state, "已进入双指缩放/平移；本次尚未提交的单指笔画已取消。", "normal");
  publish(state, "freehand_touch_gesture_started");
}

function markerBusyToolbarPointer(state: WorkflowIncisionState, event: Event): boolean {
  const target = event.target;
  // Stage controls must never place a lesion or repair stroke on the photo.
  if (target instanceof Element && target.closest(".mobile-workflow-export, .mobile-workflow-mirror, .mobile-canvas-layer-controls")) return true;
  return state.markerBusy
    && target instanceof Element
    && Boolean(target.closest(".workflow-canvas-tools"));
}

function blockMarkerBusyPointer(state: WorkflowIncisionState, event: PointerEvent): boolean {
  if (!state.markerBusy) return false;
  state.pendingClick = null;
  state.mobileMarkerTouchIntent = null;
  state.mobileTouchPointers.clear();
  state.mobileTouchGestureActive = false;
  claimWorkflowPointer(event);
  return true;
}

function handleFreehandPointerDown(
  state: WorkflowIncisionState,
  event: PointerEvent,
  frame: PhotoPlanningFrameState,
): boolean {
  if (event.button !== 0 || state.boundaryMode !== "freehand") return false;
  const planning = sourceState.planning2d;
  const sourcePoint = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
  if (!planning) return false;
  if (!sourcePoint) {
    claimFreehandPointer(event);
    setStatus(state, "当前位置不在照片显示区域，请在面部图像内继续描画。", "warning");
    publish(state, "freehand_boundary_unmapped_start");
    return true;
  }
  if (state.boundaryPhotoRevision !== frame.revision) resetFreehandPhotoBoundary(state, true);
  const displayPoints = freehandDisplayPoints(state);
  if (!workflowFreehandContinuationAllowed(displayPoints, { x: event.clientX, y: event.clientY })) {
    setStatus(state, "请从上一段轮廓的末端附近继续描画；如需重画，请先清空轮廓。", "warning");
    publish(state, "freehand_boundary_continuation_rejected");
    claimFreehandPointer(event);
    return true;
  }
  if (!state.boundaryPhotoPoints.length) {
    invalidateCandidate(state, "肿物边界正在重新描画，旧活动候选已撤销。完成闭合后请重新审阅。");
    state.centerRef = null;
    state.boundaryRefs = [];
    state.boundaryClosed = false;
  }
  state.boundaryDrawingStartIndex = state.boundaryPhotoPoints.length;
  const previous = state.boundaryPhotoPoints.at(-1);
  if (!previous || Math.hypot(sourcePoint.x - previous.x, sourcePoint.y - previous.y) >= 1) {
    state.boundaryPhotoPoints.push(sourcePoint);
  }
  state.boundaryPhotoRevision = frame.revision;
  state.boundaryDrawingPointerId = event.pointerId;
  state.controlledBoundary = false;
  state.controlledBoundaryPhotoDiameterMm = null;
  (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
  setStatus(state, `正在描画${state.kind === "cutaneous" ? "皮表" : "皮下"}肿物边界；完成闭环后请松开鼠标，再点击“结束描绘”进行识别。`, "normal");
  syncSelection(state);
  publish(state, "freehand_boundary_started");
  claimFreehandPointer(event);
  return true;
}

function handleFreehandPointerMove(state: WorkflowIncisionState, event: PointerEvent): boolean {
  if (state.boundaryDrawingPointerId !== event.pointerId) return false;
  claimFreehandPointer(event);
  const point = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
  if (!point) return true;
  const previous = state.boundaryPhotoPoints.at(-1);
  if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) >= 1) {
    state.boundaryPhotoPoints.push(point);
    scheduleOverlayDraw(state);
  }
  return true;
}

async function finalizeWorkflowFreehandBoundary(state: WorkflowIncisionState): Promise<void> {
  if (state.boundaryDrawingPointerId !== null) {
    setStatus(state, "正在描画中，请先松开鼠标或结束触屏笔迹，再点击“结束描绘”。", "warning");
    publish(state, "freehand_boundary_finish_while_drawing");
    return;
  }
  const planning = sourceState.planning2d;
  const frame = planning?.getFrameState();
  const recovered = recoverWorkflowFreehandBoundary(freehandDisplaySamples(state));
  if (recovered.length < 8) {
    state.boundaryClosed = false;
    setStatus(state, "轮廓尚未闭合；请从线条末端继续描画，回到起点附近或与已画线相交，再点击“结束描绘”。", "warning");
    publish(state, "freehand_boundary_finish_open");
    return;
  }
  if (frame?.kind !== "image" || !frame.landmarks?.length) {
    setStatus(state, "照片状态已变化，当前轮廓未提交；请重新上传照片后再描画。", "warning");
    publish(state, "freehand_boundary_stale_photo");
    return;
  }
  if (workflowPhotoOpeningIntersection(recovered, frame.landmarks, { vertices: state.verts, triangles: state.tris })) {
    state.boundaryClosed = false;
    setStatus(state, "轮廓进入眼裂、口裂或鼻孔等非皮肤开口；请清空后在可见皮肤内重新描画。", "warning");
    publish(state, "freehand_boundary_opening_rejected");
    return;
  }
  const centerSource = workflowBoundaryCentroid(recovered);
  // The operator-defined boundary is the evidence for the lesion interior.
  // A dark lesion center must not be mistaken for hair/background by the
  // upper-forehead pixel gate after the closed boundary already passed.
  const centerRef = centerSource ? workflowSurfaceRefAtSource(state, frame, centerSource, true) : null;
  if (!centerRef) {
    state.boundaryClosed = false;
    setStatus(state, "绘制范围的中心不在可见面部皮肤内；请清空后重新描画。", "warning");
    publish(state, "freehand_boundary_center_rejected");
    return;
  }
  const refs = recovered
    .map((point) => workflowSurfaceRefAtSource(state, frame, point, true))
    .filter((ref): ref is SurfaceRef => Boolean(ref));
  if (refs.length !== recovered.length) {
    state.boundaryClosed = false;
    setStatus(state, "轮廓有一部分超出可见面部皮肤范围；请清空后重新描画。", "warning");
    publish(state, "freehand_boundary_surface_rejected");
    return;
  }
  state.centerRef = centerRef;
  state.boundaryPhotoPoints = recovered;
  state.boundaryPhotoRevision = frame.revision;
  state.boundaryRefs = refs;
  state.boundaryClosed = true;
  state.boundaryActive = false;
  state.controlledBoundary = false;
  state.controlledBoundaryPhotoDiameterMm = null;
  syncSelection(state);
  setStatus(state, "已结束描绘，正在识别并整理肿物边界。", "normal");
  publish(state, "freehand_boundary_submitted");
  await runWorkflow(state);
}

function handleFreehandPointerUp(state: WorkflowIncisionState, event: PointerEvent): boolean {
  if (state.boundaryDrawingPointerId !== event.pointerId) return false;
  const planning = sourceState.planning2d;
  const finalPoint = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
  const previous = state.boundaryPhotoPoints.at(-1);
  if (finalPoint && (!previous || Math.hypot(finalPoint.x - previous.x, finalPoint.y - previous.y) >= 1)) {
    state.boundaryPhotoPoints.push(finalPoint);
  }
  state.boundaryDrawingPointerId = null;
  state.boundaryDrawingStartIndex = null;
  state.boundaryClosed = false;
  (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
  claimFreehandPointer(event);
  setStatus(state, "本段轮廓已记录；可从末端继续描画，完成后请点击“结束描绘”进行识别。", "normal");
  publish(state, "freehand_boundary_stroke_paused");
  return true;
}

function manualRefineOwnsCanvasPointer(event: PointerEvent): boolean {
  const currentTarget = event.currentTarget;
  return currentTarget instanceof HTMLElement && currentTarget.classList.contains("refining");
}

function handleCanvasPointerDown(state: WorkflowIncisionState, event: PointerEvent) {
  if (manualRefineOwnsCanvasPointer(event)) return;
  if (markerBusyToolbarPointer(state, event)) return;
  const planning = sourceState.planning2d;
  const frame = planning?.getFrameState();
  if (!planning || frame?.kind !== "image") return;
  if (blockMarkerBusyPointer(state, event)) return;
  if (renderState.focusRegion) {
    const target = event.target;
    if (target instanceof Element && target.closest(".workflow-canvas-tools")) return;
    claimWorkflowPointer(event);
    state.markerPointerSource = null;
    setStatus(state, "局部放大图仅用于核对同一面部位置；请切换回“全脸”后创建或编辑肿物与切口。", "warning");
    publish(state, "focused_photo_edit_blocked");
    return;
  }
  const mobileMarkerTouch = state.markerMode && !state.repairMode && isMobileWorkflowTouch(event);
  const mobileFreehandTouch = state.boundaryActive
    && state.boundaryMode === "freehand"
    && isMobileWorkflowTouch(event);
  if (mobileFreehandTouch) {
    state.mobileTouchPointers.add(event.pointerId);
    if (state.mobileTouchPointers.size > 1) {
      state.mobileTouchGestureActive = true;
      cancelFreehandStrokeForTouchGesture(state);
      event.preventDefault();
      return;
    }
  }
  if (mobileMarkerTouch) {
    state.mobileTouchPointers.add(event.pointerId);
    if (state.mobileTouchPointers.size > 1) {
      state.mobileTouchGestureActive = true;
      state.mobileMarkerTouchIntent = null;
    } else if (!state.mobileTouchGestureActive) {
      state.mobileMarkerTouchIntent = beginWorkflowPointerIntent(
        event.pointerId,
        event.button,
        event.clientX,
        event.clientY,
      );
    }
  }
  if (mobileMarkerTouch) {
    event.preventDefault();
    return;
  }
  if (state.repairMode) {
    const point = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    const photoProjection = workflowPhotoProjection(state, frame);
    const pixelsPerMm = photoProjection?.surfaceLandmarks.length
      ? photoPixelsPerMmAt(state, point, photoProjection.surfaceLandmarks)
      : null;
    state.repairDrawing = { points: [point], widthPx: Math.max(2, Number(pixelsPerMm || 2) * 0.8) };
    (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    scheduleOverlayDraw(state);
    return;
  }
  if (state.boundaryActive && handleFreehandPointerDown(state, event, frame)) return;
  if (state.boundaryMode === "freehand" && !state.boundaryActive && !state.markerMode) {
    claimWorkflowPointer(event);
    state.pendingClick = null;
    state.selectionMode = false;
    setStatus(state, "当前已有自由轮廓肿物边界。如需重画，请再次点击“开始描绘”；如需自动识别，请切换为“受控标记识别”。", "warning");
    publish(state, "freehand_inactive_canvas_click_blocked");
    return;
  }
  if (!state.selectionMode && !state.markerMode && !state.boundaryActive) {
    const target = event.target;
    if (target instanceof Element && target.closest(".workflow-canvas-tools")) return;
    state.pendingClick = beginWorkflowPointerIntent(event.pointerId, event.button, event.clientX, event.clientY);
    return;
  }
  const sourcePoint = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
  if (!sourcePoint) {
    setStatus(state, "该点击无法映射到照片，请直接在面部区域重试。", "warning");
    publish(state, "photo_click_unmapped");
    return;
  }
  if (state.markerMode) {
    event.preventDefault();
    event.stopPropagation();
    void runControlledMarker(state, sourcePoint);
    return;
  }
  const photoProjection = workflowPhotoProjection(state, frame);
  const photoLandmarks = frame.landmarks || [];
  const pixelsPerMm = photoProjection
    ? stablePhotoPixelsPerMm(photoProjection.surfaceLandmarks, frame.triangles, state.verts, state.unitsPerMm)
    : null;
  const photoOpening = pixelsPerMm
      ? workflowPhotoTumorOpeningIntersection({
        center: sourcePoint,
        kind: state.kind,
        diameterMm: state.diameterMm,
        ellipseRatio: state.ellipseRatio,
        pixelsPerMm,
        photoLandmarks,
        reference: { vertices: state.verts, triangles: state.tris },
      })
      : null;
  if (photoOpening) {
    setStatus(state, "识别范围进入眼裂、口裂或鼻孔等非皮肤开口；请在可见皮肤上重新选择。", "warning");
    publish(state, "tumor_opening_photo_rejected");
    return;
  }
  const ref = workflowSurfaceRefAtSource(state, frame, sourcePoint);
  if (!ref) {
    setStatus(state, "该位置不在可见人脸皮肤表面，请避开头发和背景后重试。", "warning");
    publish(state, "photo_surface_pick_rejected");
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  const openingMessage = tumorPointEngineeringExclusionMessage(modelPoint(state, ref) || [], state.verts);
  if (openingMessage) {
    setStatus(state, openingMessage, "warning");
    publish(state, "tumor_opening_pick_rejected");
    return;
  }
  invalidateCandidate(state, "肿物位置或边界已变化，旧活动候选已撤销。请重新审阅。 ");
  state.centerRef = ref;
  state.selectionMode = false;
  clearTumorBoundaryForCenterSelection(state);
  syncSelection(state);
  void runWorkflow(state);
}

function handleCanvasPointerMove(state: WorkflowIncisionState, event: PointerEvent) {
  if (manualRefineOwnsCanvasPointer(event)) return;
  if (markerBusyToolbarPointer(state, event)) return;
  if (blockMarkerBusyPointer(state, event)) return;
  if (isMobileWorkflowTouch(event) && state.mobileTouchGestureActive
    && state.mobileTouchPointers.has(event.pointerId)) {
    event.preventDefault();
    return;
  }
  if (handleFreehandPointerMove(state, event)) return;
  if (state.markerMode && !state.repairMode && isMobileWorkflowTouch(event)
    && state.mobileTouchPointers.has(event.pointerId)) {
    updateWorkflowPointerIntent(
      state.mobileMarkerTouchIntent,
      event.pointerId,
      event.clientX,
      event.clientY,
    );
    event.preventDefault();
    return;
  }
  updateWorkflowPointerIntent(state.pendingClick, event.pointerId, event.clientX, event.clientY);
  if (state.markerMode && !state.repairMode) {
    state.markerPointerSource = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
  }
  if (!state.repairDrawing) {
    scheduleOverlayDraw(state);
    return;
  }
  const point = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
  if (!point) return;
  event.preventDefault();
  event.stopPropagation();
  const previous = state.repairDrawing.points.at(-1);
  if (!previous || Math.hypot(point.x - previous.x, point.y - previous.y) >= 1) {
    state.repairDrawing.points.push(point);
    scheduleOverlayDraw(state);
  }
}

function handleCanvasPointerUp(state: WorkflowIncisionState, event: PointerEvent) {
  if (manualRefineOwnsCanvasPointer(event)) return;
  if (markerBusyToolbarPointer(state, event)) return;
  if (blockMarkerBusyPointer(state, event)) return;
  const mobileFreehandTouch = isMobileWorkflowTouch(event)
    && state.boundaryMode === "freehand"
    && state.mobileTouchPointers.has(event.pointerId);
  if (mobileFreehandTouch) {
    const wasGesture = state.mobileTouchGestureActive;
    state.mobileTouchPointers.delete(event.pointerId);
    if (state.mobileTouchPointers.size === 0) state.mobileTouchGestureActive = false;
    if (wasGesture) {
      event.preventDefault();
      return;
    }
  }
  if (handleFreehandPointerUp(state, event)) return;
  if (isMobileWorkflowTouch(event) && state.mobileTouchPointers.has(event.pointerId)) {
    const wasGesture = state.mobileTouchGestureActive;
    const placementReady = state.markerMode
      && !state.repairMode
      && !wasGesture
      && completesWorkflowCanvasClick(state.mobileMarkerTouchIntent, event.pointerId);
    state.mobileTouchPointers.delete(event.pointerId);
    if (state.mobileTouchPointers.size === 0) state.mobileTouchGestureActive = false;
    state.mobileMarkerTouchIntent = null;
    if (placementReady) {
      const sourcePoint = sourcePointAtClient(state, { x: event.clientX, y: event.clientY });
      if (sourcePoint) {
        state.markerPendingSeed = { ...sourcePoint };
        state.markerPointerSource = { ...sourcePoint };
        setStatus(state, "扫描圆圈已放置。请确认圆圈覆盖完整肿物边界，再点击“识别此处”；可再次轻触照片调整位置。", "normal");
        publish(state, "mobile_marker_placement_ready");
      } else {
        setStatus(state, "该位置不在照片显示区域，请重新轻触肿物附近。", "warning");
        publish(state, "mobile_marker_placement_unmapped");
      }
    }
    event.preventDefault();
    return;
  }
  if (!state.repairDrawing) {
    const directSelection = completesWorkflowCanvasClick(state.pendingClick, event.pointerId);
    state.pendingClick = null;
    if (!directSelection) return;
    const planning = sourceState.planning2d;
    const frame = planning?.getFrameState();
    const sourcePoint = frame?.kind === "image"
      ? sourcePointAtClient(state, { x: event.clientX, y: event.clientY })
      : null;
    const photoProjection = frame && sourcePoint ? workflowPhotoProjection(state, frame) : null;
    const photoLandmarks = frame?.landmarks || [];
    const pixelsPerMm = frame && photoProjection
      ? stablePhotoPixelsPerMm(photoProjection.surfaceLandmarks, frame.triangles, state.verts, state.unitsPerMm)
      : null;
    const photoOpening = frame && sourcePoint && pixelsPerMm
      ? workflowPhotoTumorOpeningIntersection({
        center: sourcePoint,
        kind: state.kind,
        diameterMm: state.diameterMm,
        ellipseRatio: state.ellipseRatio,
        pixelsPerMm,
        photoLandmarks,
        reference: { vertices: state.verts, triangles: state.tris },
      })
      : null;
    if (photoOpening) {
      setStatus(state, "识别范围进入眼裂、口裂或鼻孔等非皮肤开口；请在可见皮肤上重新选择。", "warning");
      publish(state, "direct_tumor_opening_photo_rejected");
      return;
    }
    const ref = frame && sourcePoint ? workflowSurfaceRefAtSource(state, frame, sourcePoint) : null;
    if (!ref) {
      setStatus(state, "该位置不在可见人脸皮肤表面，请避开头发和背景后重试。", "warning");
      publish(state, "direct_surface_pick_rejected");
      return;
    }
    const openingMessage = tumorPointEngineeringExclusionMessage(modelPoint(state, ref) || [], state.verts);
    if (openingMessage) {
      setStatus(state, openingMessage, "warning");
      publish(state, "tumor_opening_pick_rejected");
      return;
    }
    event.preventDefault();
    invalidateCandidate(state, "肿物位置或边界已变化，旧活动候选已撤销。请重新审阅。 ");
    state.centerRef = ref;
    clearTumorBoundaryForCenterSelection(state);
    syncSelection(state);
    void runWorkflow(state);
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  state.repairStrokes.push(state.repairDrawing);
  state.repairDrawing = null;
  (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
  state.repairMode = false;
  drawRepairStrokes(state);
  if (state.markerSeed) void runControlledMarker(state, state.markerSeed);
  publish(state, "marker_repair_committed");
}

function handleCanvasPointerCancel(state: WorkflowIncisionState, event: PointerEvent) {
  if (manualRefineOwnsCanvasPointer(event)) return;
  if (markerBusyToolbarPointer(state, event)) return;
  if (blockMarkerBusyPointer(state, event)) return;
  state.pendingClick = null;
  if (isMobileWorkflowTouch(event)) {
    state.mobileTouchPointers.delete(event.pointerId);
    if (state.mobileTouchPointers.size === 0) state.mobileTouchGestureActive = false;
    if (state.mobileMarkerTouchIntent?.pointerId === event.pointerId) state.mobileMarkerTouchIntent = null;
  }
  if (state.boundaryDrawingPointerId === event.pointerId) {
    state.boundaryDrawingPointerId = null;
    state.boundaryDrawingStartIndex = null;
    (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
    setStatus(state, "轮廓描画已中断；请从线条末端附近继续，并让线条首尾相接。", "warning");
    publish(state, "freehand_boundary_cancelled");
    return;
  }
  if (!state.repairDrawing) return;
  state.repairDrawing = null;
  (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
  drawRepairStrokes(state);
  publish(state, "marker_repair_cancelled");
}

function handleCanvasPointerLeave(state: WorkflowIncisionState) {
  if (state.markerBusy) return;
  state.markerPointerSource = state.markerPendingSeed ? { ...state.markerPendingSeed } : null;
  scheduleOverlayDraw(state);
}

function cancelControlledMarker(state: WorkflowIncisionState): boolean {
  if (!state.markerBusy) return false;
  const seed = state.markerSeed || state.markerPointerSource;
  state.markerRequestId += 1;
  if (state.workflowBusy) {
    state.workflowRequestId += 1;
    state.workflowBusy = false;
  }
  state.markerBusy = false;
  if (state.worker) {
    state.worker.dispose();
    state.worker = null;
    state.workerFailed = false;
  }
  state.repairMode = false;
  state.mobileMarkerTouchIntent = null;
  state.mobileTouchPointers.clear();
  state.mobileTouchGestureActive = false;
  if (seed) {
    state.markerSeed = { ...seed };
    state.markerPointerSource = { ...seed };
    state.markerPendingSeed = state.markerMode ? { ...seed } : null;
  }
  state.markerPreviewSuppressed = true;
  setStatus(
    state,
    mobileWorkflowViewportActive()
      ? "识别已取消；扫描圆圈和照片位置已保留，可核对后再次点击“识别此处”。"
      : "识别已取消；扫描位置和照片视图已保留，可在照片上重新点击识别。",
  );
  scheduleOverlayDraw(state);
  return true;
}

function applyTumorCommand(state: WorkflowIncisionState, event: Event) {
  const diagnosticDetail = readControllerCommandDetail(event as CustomEvent, MARKER_DIAGNOSTIC_COMMANDS);
  if (diagnosticDetail) {
    const diagnostics = markerDiagnostics.get(state);
    if (!diagnostics) return;
    try {
      if (diagnosticDetail.command === "export_marker_diagnostic") {
        const text = diagnostics.exportSession();
        if (!auditMarkerDiagnosticExport(JSON.parse(text)).passed) throw new Error("诊断导出未通过隐私检查");
        downloadText(`marker_diagnostic_${Date.now()}.json`, text);
      } else if (diagnosticDetail.command === "import_marker_diagnostic") {
        if (typeof diagnosticDetail.value !== "string") throw new Error("诊断文件不可读");
        diagnostics.import(diagnosticDetail.value);
      } else { void replayMarkerDiagnostic(state); }
    } catch (error) { diagnostics.message(error instanceof Error ? error.message : "诊断操作失败"); }
    return;
  }
  const detail = readIncisionTumorCommand(event);
  if (!detail) return;
  const value = detail.value;
  if (cameraIncisionActionsDisabled(state)
    && ["kind_changed", "boundary_mode_changed"].includes(detail.command)) {
    blockCameraIncisionAction(state, "camera_tumor_input_change_blocked");
    return;
  }
  // Retired controls must not change hidden values or invalidate the current candidate.
  if (["author_changed", "margin_input", "margin_changed", "ellipse_ratio_input", "ellipse_ratio_changed"].includes(detail.command)) {
    publish(state, "retired_tumor_parameter_ignored");
    return;
  }
  const liveParameterCommands = ["depth_input", "margin_input", "ellipse_ratio_input"];
  const committedParameterCommands = ["depth_changed", "margin_changed", "ellipse_ratio_changed"];
  const geometryChange = !["author_changed", "export_tumor", "import_tumor", "run_workflow"].includes(detail.command);
  const parameterChange = liveParameterCommands.includes(detail.command) || committedParameterCommands.includes(detail.command);
  if (geometryChange && !parameterChange) {
    invalidateCandidate(state, "肿物参数已变化，旧活动候选已撤销。请重新审阅。");
  }
  if (geometryChange && state.markerBusy) {
    resetMarkerRepair(state);
    state.markerPreviewSuppressed = state.markerMode;
  }
  switch (detail.command) {
    case "kind_changed":
      state.kind = value === "subcutaneous" ? "subcutaneous" : "cutaneous";
      state.boundaryActive = false;
      state.controlledBoundary = false;
      state.controlledBoundaryPhotoDiameterMm = null;
      resetFreehandPhotoBoundary(state, true);
      resetMarkerRepair(state);
      state.scanDiameterMm = Math.max(CONTROLLED_MARKER_MIN_SCAN_DIAMETER_MM, state.scanDiameterMm);
      break;
    case "depth_input":
    case "depth_changed": state.depthMm = Number(value); break;
    case "boundary_mode_changed":
      state.boundaryMode = value === "freehand" ? "freehand" : "ellipse";
      {
        const transition = workflowBoundaryModeTransition(state.boundaryMode, "select");
        state.boundaryActive = transition.boundaryActive;
        if (transition.clearCenter) state.centerRef = null;
        if (transition.exitControlledMarker) {
          resetMarkerRepair(state);
          state.markerMode = false;
          state.markerPointerSource = null;
          state.markerPreviewSuppressed = false;
        }
      }
      state.controlledBoundary = false;
      state.controlledBoundaryPhotoDiameterMm = null;
      resetFreehandPhotoBoundary(state, true);
      if (state.boundaryActive) {
        state.selectionMode = false;
        state.markerMode = false;
        setStatus(state, "手动描绘边界已开启：按住鼠标左键沿肿物边界描画，并让线条首尾相接。", "normal");
      }
      break;
    case "toggle_boundary":
      {
        const action = workflowFreehandToggleAction(state.boundaryActive, state.boundaryPhotoPoints.length);
        if (action === "cancel_empty") {
          state.boundaryActive = false;
          resetFreehandPhotoBoundary(state, true);
          state.centerRef = null;
          setStatus(state, "已退出自由轮廓描绘；本次没有保存边界。", "normal");
          break;
        }
        if (action === "finalize") {
          state.selectionMode = false;
          state.markerMode = false;
          void finalizeWorkflowFreehandBoundary(state);
          return;
        }
        state.boundaryActive = true;
        state.selectionMode = false;
        state.markerMode = false;
        resetFreehandPhotoBoundary(state, true);
        state.centerRef = null;
        setStatus(state, "按住鼠标左键沿肿物边界连续描画；完成后点击“结束描绘”进行识别。", "normal");
        break;
      }
    case "clear_boundary":
      resetFreehandPhotoBoundary(state, true);
      {
        const transition = workflowBoundaryModeTransition(state.boundaryMode, "clear");
        state.boundaryActive = transition.boundaryActive;
        if (transition.clearCenter) state.centerRef = null;
      }
      state.controlledBoundary = false;
      state.controlledBoundaryPhotoDiameterMm = null;
      setStatus(state, state.boundaryMode === "freehand"
        ? "自由轮廓已清空；请按住鼠标左键重新描画完整边界。"
        : "肿物边界已清空。", "normal");
      break;
    case "export_tumor": exportTumor(state); return;
    case "import_tumor": requestFile(state, "tumorImportFile"); return;
    case "run_workflow": void runWorkflow(state, true, Boolean(state.result)); return;
  }
  syncSelection(state);
  const boundaryTransition = detail.command === "boundary_mode_changed"
    ? workflowBoundaryModeTransition(state.boundaryMode, "select")
    : null;
  if (liveParameterCommands.includes(detail.command) && state.centerRef) {
    cancelCandidateRecompute(state);
    state.candidateRecomputeTimer = window.setTimeout(() => {
      state.candidateRecomputeTimer = null;
      void runWorkflow(state, false, true);
    }, 80);
    publish(state, detail.command);
  } else if (committedParameterCommands.includes(detail.command) && state.centerRef) {
    cancelCandidateRecompute(state);
    void runWorkflow(state, false, true);
  } else if (["kind_changed", "boundary_mode_changed"].includes(detail.command)
    && state.centerRef
    && boundaryTransition?.mayGenerateCandidate !== false) {
    void runWorkflow(state);
  } else {
    publish(state, detail.command);
  }
}

function handleSecondaryCueCommand(state: WorkflowIncisionState, event: Event) {
  const detail = readIncisionSecondaryCueCommand(event);
  if (!detail) return;
  if (detail.command === "import_secondary_cue") requestFile(state, "secondaryCueImportFile");
  if (detail.command === "clear_secondary_cue") {
    state.secondaryCues = null;
    setStatus(state, "已清空辅助线索；候选几何未改变。");
  }
  publish(state, detail.command);
}

function clearActiveCandidateAfterMobileEdit(state: WorkflowIncisionState) {
  markCandidatePendingReview(state, "workflow_mobile_candidate_edited");
}

function applyMobileCandidateEdit(state: WorkflowIncisionState, reason: string) {
  const baseResult = workflowFusiformEditBase(state.result, state.baseResult);
  if (!baseResult) {
    setStatus(state, "请先生成梭形候选，再进行移动端微调。", "warning");
    publish(state, "mobile_edit_unavailable");
    return;
  }
  state.baseResult = baseResult;
  const center = (baseResult.candidate?.center || baseResult.tumor?.center) as Vec3 | undefined;
  const fallbackNormal: Vec3 = center ? state.normals[nearestVertex(state, center)] || [0, 0, 1] : [0, 0, 1];
  const normal = workflowFusiformPlaneNormal(baseResult.candidate, fallbackNormal);
  state.result = applyCandidateEdit(baseResult, state.edit, normal, state.unitsPerMm, state.verts);
  clearActiveCandidateAfterMobileEdit(state);
  setStatus(
    state,
    incisionEditIsActive(state.edit)
      ? "移动端候选已调整；中心点保持不变，请重新审阅确认。"
      : "已恢复工具建议；请重新审阅确认。",
  );
  publish(state, reason);
}

function scheduleMobileCandidateEdit(state: WorkflowIncisionState) {
  if (state.mobileEditPreviewFrame !== null) return;
  state.mobileEditPreviewFrame = window.requestAnimationFrame(() => {
    state.mobileEditPreviewFrame = null;
    if (state.mounted) applyMobileCandidateEdit(state, "mobile_edit_previewed");
  });
}

function rollbackMobileCandidateEditPreview(
  state: WorkflowIncisionState,
  reason: string,
  controlId?: string,
): boolean {
  const transaction = mobileEditPreviewTransactions.get(state);
  const diagnosticPending = diagnosticEditPending.get(state);
  if (!transaction || (controlId && transaction.controlId !== controlId)) return false;
  const preview = workflowDiagnosticSnapshot(state);
  cancelMobileEditPreview(state);
  state.edit = cloneIncisionEdit(transaction.committedEdit);
  mobileEditPreviewTransactions.delete(state);
  diagnosticEditPending.delete(state);
  applyMobileCandidateEdit(state, reason);
  observeWorkflowDiagnostic(state, {
    event_type: "candidate_edit",
    stage: "discarded",
    reason,
    control_id: transaction.controlId,
    requested_value: diagnosticPending?.requestedValue ?? null,
    before: preview,
    after: workflowDiagnosticSnapshot(state),
  });
  return true;
}

function handleMobileEditCommand(state: WorkflowIncisionState, event: Event) {
  // The same candidate controls are mounted on desktop and mobile.
  const detail = readIncisionEditCommand(event);
  if (!detail) return;
  if (detail.command === "cancel_edit") {
    rollbackMobileCandidateEditPreview(state, "mobile_edit_preview_cancelled", detail.controlId);
    return;
  }
  if (cameraIncisionActionsDisabled(state)) {
    blockCameraIncisionAction(state, "camera_candidate_edit_blocked");
    return;
  }
  if (detail.command === "reset_edit") {
    const diagnosticBefore = workflowDiagnosticSnapshot(state);
    cancelMobileEditPreview(state);
    state.edit = neutralIncisionEdit();
    applyMobileCandidateEdit(state, "mobile_edit_reset");
    mobileEditPreviewTransactions.delete(state);
    diagnosticEditPending.delete(state);
    observeWorkflowDiagnostic(state, { event_type: "candidate_edit", stage: "committed", reason: "mobile_edit_reset",
      control_id: "reset", requested_value: null, before: diagnosticBefore, after: workflowDiagnosticSnapshot(state) });
    return;
  }
  if (detail.command !== "preview_edit" && detail.command !== "commit_edit") return;
  const priorPending = diagnosticEditPending.get(state);
  if (priorPending && priorPending.controlId !== detail.controlId) {
    rollbackMobileCandidateEditPreview(state, "mobile_edit_preview_superseded");
  }
  const value = Number(detail.value);
  if (!Number.isFinite(value)) return;
  const committedEditBefore = cloneIncisionEdit(state.edit);
  const editBefore = workflowDiagnosticSnapshot(state);
  const before = `${state.edit.angle_offset_deg}|${state.edit.length_scale}|${state.edit.width_scale}`;
  switch (detail.controlId) {
    case "angleOffsetDeg":
      state.edit.angle_offset_deg = Math.max(-35, Math.min(35, value));
      break;
    case "uniformScale": {
      // Mobile UI reports added percentage: 0% means the confirmed baseline.
      const scale = Math.max(1, Math.min(1.5, 1 + value / 100));
      state.edit.length_scale = scale;
      state.edit.width_scale = scale;
      break;
    }
    case "lengthScale":
      state.edit.length_scale = Math.max(1, Math.min(1.5, value / 100));
      break;
    case "widthScale":
      state.edit.width_scale = Math.max(1, Math.min(1.5, value / 100));
      break;
    default:
      return;
  }
  const changed = before !== `${state.edit.angle_offset_deg}|${state.edit.length_scale}|${state.edit.width_scale}`;
  if (detail.command === "preview_edit") {
    if (changed) {
      if (!mobileEditPreviewTransactions.has(state)) mobileEditPreviewTransactions.set(state, {
        controlId: detail.controlId || null,
        committedEdit: committedEditBefore,
      });
      if (!diagnosticEditPending.has(state)) diagnosticEditPending.set(state, {
        controlId: detail.controlId || null, requestedValue: value, before: editBefore,
      });
      scheduleMobileCandidateEdit(state);
      observeWorkflowDiagnostic(state, { event_type: "candidate_edit", stage: "preview", reason: "mobile_edit_previewed",
        control_id: detail.controlId || null, requested_value: value, before: editBefore,
        after: workflowDiagnosticSnapshot(state) });
    }
    return;
  }
  const previewPending = state.mobileEditPreviewFrame !== null;
  const diagnosticPending = diagnosticEditPending.get(state);
  cancelMobileEditPreview(state);
  if (changed || previewPending) {
    applyMobileCandidateEdit(state, "mobile_edit_committed");
    observeWorkflowDiagnostic(state, { event_type: "candidate_edit", stage: "committed", reason: "mobile_edit_committed",
      control_id: detail.controlId || diagnosticPending?.controlId || null, requested_value: value,
      before: diagnosticPending?.before || editBefore, after: workflowDiagnosticSnapshot(state) });
  } else if (diagnosticPending) {
    // The preview RAF already applied this exact value. Preserve the semantic commit
    // without repeating the expensive geometry fit, so exported diagnostics contain
    // a final state for every completed slider gesture.
    observeWorkflowDiagnostic(state, { event_type: "candidate_edit", stage: "committed", reason: "mobile_edit_committed",
      control_id: detail.controlId || diagnosticPending.controlId || null, requested_value: value,
      before: diagnosticPending.before, after: workflowDiagnosticSnapshot(state) });
  }
  mobileEditPreviewTransactions.delete(state);
  diagnosticEditPending.delete(state);
}

function handleReviewCommand(state: WorkflowIncisionState, event: Event) {
  const detail = readIncisionReviewCommand(event);
  if (!detail) return;
  if (cameraIncisionActionsDisabled(state)) {
    blockCameraIncisionAction(state, "camera_review_blocked");
    return;
  }
  currentReview(state);
  if (state.reviewAttention === "reviewer" && state.review.reviewer) state.reviewAttention = null;
  if (state.reviewAttention === "decision" && state.review.status !== "approved_for_discussion") {
    state.reviewAttention = null;
  }
  if (state.reviewAttention === "notes" && state.review.notes) state.reviewAttention = null;
  if (detail.command === "review_state_changed" && state.review.status !== "approved_for_discussion") {
    renderState.incisionOverlay = null;
    publishLiveOverlayState(state, false, null, "workflow_incision_review_changed");
    setStatus(state, "审阅状态已变化，活动候选已撤销。", "warning");
    requestFrame();
    publish(state, "review_state_changed");
    return;
  }
  if (detail.command === "save_review") {
    if (!rootInput(state, "reviewDecision")) state.review.status = "approved_for_discussion";
    saveReview(state);
  }
}

function loadSavedCandidateState(state: WorkflowIncisionState, record: DynamicRecord) {
  if (!savedCandidateUsable(state, record)) return;
  state.workflowRequestId += 1;
  state.workflowBusy = false;
  state.pendingRstlFingerprint = null;
  state.candidateSourceRevision = record.workflow_source?.photo_revision ?? null;
  state.candidateRstlFingerprint = record.workflow_source?.rstl_fingerprint ?? null;
  resetMarkerRepair(state);
  state.markerMode = false;
  state.markerPointerSource = null;
  state.markerPreviewSuppressed = false;
  state.baseResult = {
    ...record,
    original_candidate: record.original_candidate || record.candidate,
    review_status: record.review_status,
  };
  state.edit = neutralIncisionEdit();
  state.result = state.baseResult;
  state.kind = record.tumor?.kind === "subcutaneous" ? "subcutaneous" : "cutaneous";
  state.diameterMm = Number(record.tumor?.diameter_mm || state.diameterMm);
  state.depthMm = Number(record.tumor?.depth_mm || state.depthMm);
  state.marginMm = 0;
  state.ellipseRatio = 100;
  state.author = String(record.tumor?.author || state.author);
  state.centerRef = pointToSurfaceRef(record.tumor?.center, state.verts, state.tris);
  state.boundaryRefs = pointsToSurfaceRefs(record.tumor?.boundary || [], state.verts, state.tris);
  resetFreehandPhotoBoundary(state);
  state.boundaryClosed = state.boundaryRefs.length >= 3;
  state.boundaryActive = false;
  state.controlledBoundary = record.tumor?.source === "detector_confirmed";
  state.controlledBoundaryPhotoDiameterMm = state.controlledBoundary
    ? Number(record.tumor?.photo_boundary_enclosing_diameter_mm) || null
    : null;
  state.boundaryMode = record.tumor?.boundary_mode === "freehand" ? "freehand" : "ellipse";
  state.review = {
    status: record.review?.status || record.review_status,
    reviewer: record.review?.reviewer || "",
    notes: record.review?.notes || "",
  };
  state.reviewAttention = null;
  const reviewer = rootInput(state, "reviewerName");
  const notes = rootInput(state, "reviewNotes");
  const decision = rootInput(state, "reviewDecision");
  if (reviewer) reviewer.value = state.review.reviewer;
  if (notes) notes.value = state.review.notes;
  if (decision) decision.value = state.review.status;
  syncSelection(state);
}

function loadAndActivateRecord(state: WorkflowIncisionState, record: DynamicRecord): boolean {
  loadSavedCandidateState(state, record);
  return activateRecord(state, record);
}

function toggleSavedCandidateReviewStatus(state: WorkflowIncisionState, id: string) {
  const recordIndex = state.saved.findIndex((item) => item.id === id);
  if (recordIndex < 0) return;
  const record = state.saved[recordIndex];
  if (!savedCandidateUsable(state, record)) return;
  const currentStatus = String(record.review?.status || record.review_status || "pending_clinician_confirmation");
  if (currentStatus !== "pending_clinician_confirmation" && currentStatus !== "approved_for_discussion") {
    setStatus(state, "当前候选状态不能使用待确认/已确认切换按钮。", "warning");
    publish(state, "candidate_review_transition_unsupported");
    return;
  }

  const wasCurrentCandidate = state.activeReviewRecordId === record.id || state.result?.id === record.id;
  const reviewContext = wasCurrentCandidate
    ? currentReview(state)
    : record.review;
  const targetStatus = currentStatus === "pending_clinician_confirmation"
    ? "approved_for_discussion"
    : "pending_clinician_confirmation";
  const transition = transitionIncisionReviewRecord({
    record,
    targetStatus,
    reviewContext,
    allowReferenceCandidates: true,
    requireHighRiskNotes: false,
  });

  if (!transition.ok) {
    loadSavedCandidateState(state, record);
    state.reviewAttention = transition.attention;
    renderState.incisionOverlay = null;
    publishLiveOverlayState(state, false, "未叠加 · 待医生确认", "workflow_incision_review_transition_blocked");
    setStatus(state, `无法转为已确认：${transition.message}`, "warning");
    requestFrame();
    publish(state, "candidate_review_transition_blocked");
    return;
  }

  state.saved = state.saved.map((item, index) => index === recordIndex ? transition.record : item);
  if (targetStatus === "approved_for_discussion") {
    loadSavedCandidateState(state, transition.record);
    if (activateRecord(state, transition.record)) {
      setStatus(state, "已转为已确认研究候选；审阅门禁已通过，候选已进入实时叠加。", "normal");
    }
  } else if (wasCurrentCandidate) {
    loadSavedCandidateState(state, transition.record);
    renderState.incisionOverlay = null;
    publishLiveOverlayState(state, false, "未叠加 · 待医生确认", "workflow_incision_review_transitioned_to_pending");
    setStatus(state, "已转为待医生确认；实时叠加已关闭，候选几何和审阅历史已保留。", "warning");
    requestFrame();
  } else {
    setStatus(state, "已转为待医生确认；候选几何和审阅历史已保留。", "normal");
  }
  publish(state, "candidate_review_status_transitioned");
}

function handleLibraryCommand(state: WorkflowIncisionState, event: Event) {
  const detail = readIncisionLibraryCommand(event);
  if (!detail) return;
  switch (detail.command) {
    case "save_current": saveCurrent(state); return;
    case "make_variants": {
      const review = currentReview(state);
      if (acknowledgeDiagnosticReview(state, review)) return;
      if (!review.reviewer) {
        state.reviewAttention = "reviewer";
        setStatus(state, "保存候选记录前请填写审阅人。", "warning");
        publish(state, "variant_save_missing_reviewer");
        return;
      }
      const alternatives = state.result?.candidate_alternatives || [];
      let savedCount = 0;
      for (const alternative of alternatives) {
        const result = {
          ...state.result,
          candidate: alternative.candidate,
          original_candidate: alternative.candidate,
          guardrails: alternative.guardrails || state.result?.guardrails,
          anatomy: alternative.anatomy || state.result?.anatomy,
          sensitive_structure_inspection: alternative.sensitive_structure_inspection || state.result?.sensitive_structure_inspection,
        };
        const record = buildRecord(state, result, alternative.label || `方向备选 ${state.saved.length + 1}`, true);
        if (record) {
          state.saved.push(record);
          savedCount += 1;
        }
      }
      setStatus(state, savedCount ? `已保存 ${savedCount} 个方向备选` : "当前结果没有可保存的方向备选", savedCount ? "normal" : "warning");
      publish(state, "variants_saved");
      return;
    }
    case "clear_saved":
      revokeActiveRecord(state);
      state.saved = [];
      setStatus(state, "已清空候选库");
      publish(state, "saved_cleared");
      return;
      case "load_candidate": {
        const record = state.saved.find((item) => item.id === detail.id);
        if (!record) return;
        if (!savedCandidateUsable(state, record)) return;
        loadAndActivateRecord(state, record);
        publish(state, "candidate_loaded");
      return;
    }
    case "toggle_candidate_review_status": toggleSavedCandidateReviewStatus(state, detail.id as string); return;
    case "remove_candidate":
      if (state.activeReviewRecordId === detail.id) revokeActiveRecord(state);
      state.saved = state.saved.filter((item) => item.id !== detail.id);
      publish(state, "candidate_removed");
      return;
    case "export_json": exportReview(state); return;
    case "export_report": {
      const current = currentDiagnosticCandidateVisible(state)
        ? null
        : buildRecord(state, state.result, "当前候选");
      const artifact = buildIncisionReviewReport(state.saved.length ? state.saved : current ? [current] : []);
      downloadText(artifact.filename, artifact.text, artifact.mimeType);
      return;
    }
    case "export_png": {
      const canvas = state.root.querySelector<HTMLCanvasElement>("#canvas");
      const overlay = state.root.querySelector<SVGSVGElement>("#workflowIncisionOverlay");
      if (canvas && overlay) void downloadCanvasWithSvgOverlayPng(canvas, overlay, `incision_candidate_${Date.now()}.png`);
      return;
    }
    case "stage_live_overlay":
      setStatus(state, "无需手动添加叠加；候选完成审阅并通过显示检查后会自动显示。", "warning");
      publish(state, "legacy_stage_ignored");
  }
}

function handleToolCommand(state: WorkflowIncisionState, event: Event) {
  const detail = readControllerCommandDetail(event as CustomEvent, WORKFLOW_INCISION_TOOL_COMMANDS);
  if (!detail) return;
  if (detail.command !== "reset_view" && cameraIncisionActionsDisabled(state)) {
    blockCameraIncisionAction(state, "camera_tumor_recognition_blocked");
    return;
  }
  let rerunAfterCommand = false;
  switch (detail.command) {
    case "select_lesion":
      state.selectionMode = !state.selectionMode;
      state.markerMode = false;
      state.repairMode = false;
      state.markerPendingSeed = null;
      state.mobileMarkerTouchIntent = null;
      state.mobileTouchPointers.clear();
      state.mobileTouchGestureActive = false;
      setStatus(state, state.selectionMode ? "请在当前照片的人脸区域点击肿物中心。" : "已退出肿物选择。");
      break;
    case "controlled_marker":
      if (!state.markerMode && state.boundaryMode === "freehand") {
        setStatus(state, FREEHAND_MARKER_DISABLED_MESSAGE, "warning");
        publish(state, "controlled_marker_freehand_blocked");
        return;
      }
      if (!state.markerMode && !workflowPhotoReady(state)) {
        setStatus(state, "请先上传并完成照片人脸检测，再使用受控标记。", "warning");
        publish(state, "controlled_marker_no_photo");
        return;
      }
      if (!state.markerMode) finishRefine2d();
      state.pendingClick = null;
      state.markerMode = !state.markerMode;
      if (state.markerMode) {
        state.scanDiameterMm = Math.max(CONTROLLED_MARKER_MIN_SCAN_DIAMETER_MM, state.scanDiameterMm);
      }
      state.selectionMode = false;
      state.repairMode = false;
      if (!state.markerMode) resetMarkerRepair(state);
      state.markerPendingSeed = null;
      state.mobileMarkerTouchIntent = null;
      state.mobileTouchPointers.clear();
      state.mobileTouchGestureActive = false;
      state.markerPointerSource = null;
      state.markerPreviewSuppressed = state.markerMode;
      state.markerSourceRevision = state.markerMode
        ? sourceState.planning2d?.getFrameState().revision ?? null
        : null;
      if (!state.markerMode && state.controlledBoundary) {
        invalidateCandidate(state, "已退出受控标记；已识别边界保留，可重新进入识别或改用自由轮廓描边。");
        state.boundaryActive = false;
        rerunAfterCommand = Boolean(state.centerRef);
      }
      setStatus(
        state,
        state.markerMode
          ? mobileWorkflowViewportActive()
            ? `受控标记已开启：可双指缩放或平移照片；轻触肿物放置 ${state.scanDiameterMm} mm 扫描圆圈，确认位置后点击“识别此处”。`
            : `受控标记已开启：鼠标圆形扫描面当前为 ${state.scanDiameterMm} mm。请让扫描面覆盖完整肿物边界后点击。`
          : "已退出受控标记识别。",
      );
      break;
    case "confirm_controlled_marker": {
      if (!mobileWorkflowViewportActive()) break;
      if (state.markerBusy) {
        setStatus(state, "正在识别肿物边界，请稍候。", "warning");
        break;
      }
      if (!state.markerMode || !state.markerPendingSeed) {
        setStatus(state, "请先轻触照片中的肿物，放置扫描圆圈后再确认识别。", "warning");
        break;
      }
      const seed = { ...state.markerPendingSeed };
      state.markerPointerSource = { ...seed };
      void runControlledMarker(state, seed);
      break;
    }
    case "cancel_controlled_marker":
      cancelControlledMarker(state);
      break;
    case "repair_marker":
      if (state.markerBusy) {
        setStatus(state, "正在识别肿物边界，请稍候。", "warning");
        break;
      }
      state.repairMode = state.repairAvailable ? !state.repairMode : false;
      setStatus(state, state.repairMode ? "请按住鼠标沿照片中确实可见的边界缺口补线；抬笔后自动重检。" : "已退出补线。", state.repairMode ? "warning" : "normal");
      break;
    case "undo_repair":
      state.repairStrokes.pop();
      drawRepairStrokes(state);
      if (state.markerSeed) void runControlledMarker(state, state.markerSeed);
      break;
    case "clear_repair":
      if (state.markerBusy) {
        setStatus(state, "正在识别肿物边界，请稍候。", "warning");
        break;
      }
      state.repairStrokes = [];
      state.repairMode = false;
      drawRepairStrokes(state);
      if (state.markerSeed) void runControlledMarker(state, state.markerSeed);
      break;
    case "scan_diameter_changed": {
      state.markerRequestId += 1;
      state.markerBusy = false;
      state.rejectedMarkerPreview = null;
      // 手动范围为 5–60mm；开始检测时另核覆盖，不静默把滑条推回更大最小值。
      const requestedScan = Number(detail.value);
      state.scanDiameterMm = Number.isFinite(requestedScan)
        ? Math.max(CONTROLLED_MARKER_MIN_SCAN_DIAMETER_MM, Math.min(CONTROLLED_MARKER_MAX_SCAN_DIAMETER_MM, Math.round(requestedScan / 5) * 5))
        : CONTROLLED_MARKER_MIN_SCAN_DIAMETER_MM;
      if (state.markerMode) {
        setStatus(
          state,
          state.markerPendingSeed && mobileWorkflowViewportActive()
            ? `扫描圆圈已调整为 ${state.scanDiameterMm} mm，当前识别结果未更新。请核对覆盖范围，再点击“识别此处”。`
            : mobileWorkflowViewportActive()
              ? `轻触肿物放置 ${state.scanDiameterMm} mm 扫描圆圈，确认位置后点击“识别此处”。`
              : `扫描面已调整为 ${state.scanDiameterMm} mm，当前识别结果未更新。请让扫描面覆盖完整肿物边界后重新点击照片识别。`,
        );
      }
      scheduleOverlayDraw(state);
      break;
    }
    case "reset_view":
      resetImageView();
      scheduleOverlayDraw(state);
      break;
  }
  publish(state, detail.command);
  if (rerunAfterCommand) void runWorkflow(state);
}

function bindDom(state: WorkflowIncisionState) {
  const abort = new AbortController();
  const cleanupOverlayResize = observeWorkflowOverlayResize(state);
  const wrap = state.root.querySelector<HTMLElement>(".main-wrap");
  wrap?.addEventListener("pointerdown", (event) => handleCanvasPointerDown(state, event), { signal: abort.signal, capture: true });
  wrap?.addEventListener("pointermove", (event) => handleCanvasPointerMove(state, event), { signal: abort.signal, capture: true });
  wrap?.addEventListener("pointerup", (event) => handleCanvasPointerUp(state, event), { signal: abort.signal, capture: true });
  wrap?.addEventListener("pointercancel", (event) => handleCanvasPointerCancel(state, event), { signal: abort.signal, capture: true });
  wrap?.addEventListener("pointerleave", () => handleCanvasPointerLeave(state), { signal: abort.signal });
  wrap?.addEventListener("wheel", () => scheduleOverlayDraw(state), { signal: abort.signal });
  window.addEventListener("resize", () => scheduleOverlayDraw(state), { signal: abort.signal });
  window.addEventListener("langerface:image-view-changed", () => scheduleOverlayDraw(state), { signal: abort.signal });
  window.addEventListener("langerface:focus-crop-changed", () => scheduleOverlayDraw(state), { signal: abort.signal });
  window.addEventListener("langerface:source-frame-ready", () => {
    const detectionKey = workflowPhotoDetectionFeedback(sourceState.planning2d?.getSnapshot())?.key ?? null;
    if (workflowPhotoReady(state) !== state.lastPublishedPhotoReady
      || detectionKey !== state.lastPublishedPhotoDetectionKey) {
      publish(state, "workflow_photo_readiness_changed");
    } else {
      scheduleOverlayDraw(state);
    }
  }, { signal: abort.signal });
  const tumorFile = rootInput(state, "tumorImportFile") as HTMLInputElement | null;
  const cueFile = rootInput(state, "secondaryCueImportFile") as HTMLInputElement | null;
  tumorFile?.addEventListener("change", () => {
    if (tumorFile.files?.[0]) void importTumor(state, tumorFile.files[0]);
    tumorFile.value = "";
  }, { signal: abort.signal });
  cueFile?.addEventListener("change", () => {
    if (cueFile.files?.[0]) void importSecondaryCue(state, cueFile.files[0]);
    cueFile.value = "";
  }, { signal: abort.signal });
  window.addEventListener("langerface:refine2d-state", () => {
    if (!reconcileProjectedRstlSnapshot(state)) scheduleOverlayDraw(state);
  }, { signal: abort.signal });
  const commandCleanup = bindWindowControllerEvents([
    [INCISION_TUMOR_REACT_COMMAND_EVENT, (event) => applyTumorCommand(state, event)],
    [INCISION_EDIT_REACT_COMMAND_EVENT, (event) => handleMobileEditCommand(state, event)],
    [INCISION_SECONDARY_CUE_REACT_COMMAND_EVENT, (event) => handleSecondaryCueCommand(state, event)],
    [INCISION_REVIEW_REACT_COMMAND_EVENT, (event) => handleReviewCommand(state, event)],
    [INCISION_LIBRARY_REACT_COMMAND_EVENT, (event) => handleLibraryCommand(state, event)],
    [WORKFLOW_INCISION_TOOL_REACT_COMMAND_EVENT, (event) => handleToolCommand(state, event)],
    [LIVE_CONTROLLER_STATE_EVENT, (event) => {
      const snapshot = (event as CustomEvent<LiveControllerSnapshot>).detail;
      if (snapshot?.schema_version) state.liveSnapshot = snapshot;
      const revision = sourceState.planning2d?.getFrameState().revision ?? null;
      if (revision !== state.lastSourceRevision) {
        state.lastSourceRevision = revision;
        resetWorkflowForSourceChange(state, revision);
      } else if (state.markerSourceRevision !== null && revision !== state.markerSourceRevision) {
        resetMarkerRepair(state);
        state.markerMode = false;
        state.markerPointerSource = null;
        state.markerPreviewSuppressed = false;
        setStatus(state, "媒体已变化，旧受控标记补线状态已清除。");
        publish(state, "marker_source_changed");
      } else if (reconcileProjectedRstlSnapshot(state)) {
        // The old candidate is intentionally invalidated instead of following
        // RSTL continuously. The next explicit generation consumes this snapshot.
      } else if (workflowPhotoReady(state) !== state.lastPublishedPhotoReady) {
        publish(state, "workflow_photo_readiness_changed");
      } else {
        scheduleOverlayDraw(state);
      }
    }],
  ]);
  state.cleanup = () => {
    cleanupOverlayResize();
    abort.abort();
    delete state.root.dataset.workflowMarkerBusy;
    delete state.root.dataset.workflowMarkerMode;
    commandCleanup();
    if (wrap) delete wrap.dataset.workflowPointerMode;
  };
}

async function loadAssets(state: WorkflowIncisionState) {
  try {
    const [head, standardAtlas] = await Promise.all([
      dataSource.getHeadMesh("mediapipe-468"),
      dataSource.loadAtlas("rstl"),
    ]);
    if (!state.mounted) return;
    const resolved = resolveIncisionAtlas({ personalizedAtlas: null, standardAtlas, triangleCount: head.triangles.length });
    state.verts = head.vertices as Vec3[];
    state.tris = head.triangles as Triangle[];
    state.atlas = resolved.atlas as DynamicRecord;
    state.normals = vertexNormals(state.verts, state.tris);
    state.unitsPerMm = unitsPerMmFromVertices(state.verts);
    state.headAsset = buildIncisionHeadAssetSnapshot({ head, atlas: resolved.atlas as DynamicRecord, resolved });
    state.loading = false;
    setStatus(state, "切口规划资产已就绪；上传照片后在中央画布选择或识别肿物。");
    publish(state, "assets_ready");
  } catch (error) {
    if (!state.mounted) return;
    state.loading = false;
    setStatus(state, `切口规划资产加载失败：${error instanceof Error ? error.message : String(error)}`, "warning");
    publish(state, "assets_failed");
  }
}

export function disposeWorkflowIncisionController() {
  const state = activeState;
  if (!state) return;
  markerDiagnostics.get(state)?.dispose();
  markerDiagnostics.delete(state);
  diagnosticEditPending.delete(state);
  mobileEditPreviewTransactions.delete(state);
  state.mounted = false;
  state.markerRequestId += 1;
  state.workflowRequestId += 1;
  cancelCandidateRecompute(state);
  cancelMobileEditPreview(state);
  state.cleanup?.();
  state.worker?.dispose();
  state.worker = null;
  renderState.workflowPhotoOverlay = false;
  renderState.incisionOverlay = null;
  publishLiveOverlayState(state, false, null, "workflow_incision_unmounted");
  sourceState.planning2d?.setSelection({ centerRef: null, boundaryRefs: [] });
  sourceState.planning2d?.setOverlaySummary({ tumorVisible: false, candidatePointCount: 0 });
  requestFrame();
  activeState = null;
}

export function mountWorkflowIncisionController(root: HTMLElement) {
  disposeWorkflowIncisionController();
  const state = createState(root);
  activeState = state;
  // Collection is always local and bounded. `developer=1` only reveals export UI.
  const diagnostics = new MarkerRunDiagnostics(() => sourceState.planning2d?.getFrameState());
  markerDiagnostics.set(state, diagnostics);
  void diagnostics.captureClientModule("workflow_incision_controller", import.meta.url);
  renderState.workflowPhotoOverlay = true;
  bindDom(state);
  publish(state, "mounted");
  void loadAssets(state);
  return disposeWorkflowIncisionController;
}
