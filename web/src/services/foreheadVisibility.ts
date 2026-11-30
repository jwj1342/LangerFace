// 额头可见性裁剪：v8.1.96 的 forehead_bridge_arc_v15 会把弧线主动外推到面部网格之外
// （见 METHODS §5.1），所以显示期必须再裁一次，否则线会画到头发、背景或脸外。
//
// 这是 React live 的唯一生产实现；阈值与分段边界由
// tools/test_forehead_visibility_parity.ts 的固定行为样例守住。
import type { Vec3 } from "./softBody.ts";

export type Rgb = [number, number, number];
export type Lab = [number, number, number];
export type VisibilityPredicate = (point: Vec3 | undefined) => boolean;

export const EXTENDED_FOREHEAD_REGIONS = new Set([
  "forehead_lower_long_arc_v13",
  "forehead_bridge_arc_v15",
  // Medial upper endpoints are generated above the original seed arcs and
  // must use the forehead skin/head-envelope gate instead of the generic
  // photo hair clip, which otherwise removes the newly added points.
  "supraorbital_medial_short_arc_v69",
  "orbital_brow_upturn_v11",
]);

export const WRINKLE_PHOTO_SHA256 =
  "1c6a677ea8aa2ebccd871ea39a7507ae64d9f64e83b03c389f6b18854fae5458";

export function buildWrinklePhotoForeheadVisibility(
  width: number,
  height: number,
): VisibilityPredicate {
  const scaleX = width / 1254;
  const scaleY = height / 1254;
  const boundary = [
    [270, 480], [300, 455], [315, 430], [330, 370], [340, 300], [350, 250],
    [375, 210], [400, 180],
    [425, 165], [450, 150], [500, 135], [550, 125], [600, 118], [650, 122],
    [700, 130], [750, 145], [800, 165], [825, 185], [850, 210], [875, 250],
    [900, 310], [925, 375], [940, 430], [955, 455], [985, 480],
  ].map(([x, y]) => [x * scaleX, y * scaleY]);
  return (point) => {
    if (!point || point[0] < boundary[0][0] || point[0] > boundary.at(-1)![0]) return false;
    let right = 1;
    while (right < boundary.length && boundary[right][0] < point[0]) right += 1;
    const left = boundary[right - 1];
    const next = boundary[Math.min(right, boundary.length - 1)];
    const ratio = (point[0] - left[0]) / Math.max(1e-6, next[0] - left[0]);
    const hairlineY = left[1] + (next[1] - left[1]) * ratio;
    return point[1] >= hairlineY;
  };
}

/** 以 (x, y) 为中心、边长 2*radius+1 的方块内的平均 RGB；越界像素跳过。 */
export function meanPatch(
  image: ImageData | null,
  width: number,
  height: number,
  x: number,
  y: number,
  radius = 3,
): Rgb | null {
  if (!image) return null;
  const cx = Math.round(x), cy = Math.round(y);
  let r = 0, g = 0, b = 0, n = 0;
  for (let yy = cy - radius; yy <= cy + radius; yy++) {
    if (yy < 0 || yy >= height) continue;
    for (let xx = cx - radius; xx <= cx + radius; xx++) {
      if (xx < 0 || xx >= width) continue;
      const offset = (yy * width + xx) * 4;
      r += image.data[offset];
      g += image.data[offset + 1];
      b += image.data[offset + 2];
      n++;
    }
  }
  return n ? [r / n, g / n, b / n] : null;
}

function srgbToLinear(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function rgbToLab(rgb: Rgb): Lab {
  const r = srgbToLinear(rgb[0]);
  const g = srgbToLinear(rgb[1]);
  const b = srgbToLinear(rgb[2]);
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.0721750 * b;
  const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
  const f = (value: number) => value > 216 / 24389 ? Math.cbrt(value) : (24389 / 27 * value + 16) / 116;
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labDistance(a: Lab, b: Lab): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function median(values: readonly number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * 采样颜色是否属于「脸上可见皮肤」。参考色取自可信的中面部关键点。
 * 三个拒绝条件：与所有参考色都远、明显偏暗（头发阴影）、色度过低（灰白发）。
 */
export function skinColorMatchesReferences(
  rgb: Rgb | null,
  referenceRgbs: Rgb[] | null | undefined,
  allowStaticShadowSkin = false,
): boolean {
  if (!rgb || !referenceRgbs?.length) return true;
  const sample = rgbToLab(rgb);
  const references = referenceRgbs.map(rgbToLab);
  const distance = Math.min(...references.map((reference) => labDistance(sample, reference)));
  const referenceChroma = median(references.map((reference) => Math.hypot(
    reference[1], reference[2],
  )));
  const sampleChroma = Math.hypot(sample[1], sample[2]);
  const referenceLightness = median(references.map((reference) => reference[0]));
  // Dark, chromatic skin can be much darker than the central reference on a
  // side-lit face. Keep the camera path strict, while allowing this static
  // photo case without admitting grey hair or background pixels.
  const darkChromaticSkin = allowStaticShadowSkin &&
    sampleChroma >= Math.max(12, referenceChroma * 0.45) &&
    sample[0] >= referenceLightness * 0.20;
  const tooDark = sample[0] < referenceLightness * (darkChromaticSkin ? 0.20 : 0.52) && distance > 10;
  const achromaticHair = sampleChroma < Math.max(5, referenceChroma * (allowStaticShadowSkin ? 0.45 : 0.70)) && distance > 10;
  const maxDistance = darkChromaticSkin ? 100 : 26;
  return !tooDark && !achromaticHair && distance <= maxDistance;
}

/** 头部椭圆包络：外推的额头线必须落在这个椭圆内，否则会画到脸外。 */
export function buildHeadVisibility(landmarks: Vec3[] | null | undefined): VisibilityPredicate {
  if (!landmarks?.length || !landmarks[10]) return () => true;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const point of landmarks) {
    if (!point) continue;
    x0 = Math.min(x0, point[0]); y0 = Math.min(y0, point[1]);
    x1 = Math.max(x1, point[0]); y1 = Math.max(y1, point[1]);
  }
  const faceWidth = x1 - x0, faceHeight = y1 - y0;
  const cx = 0.5 * (x0 + x1), cy = landmarks[10][1] + 0.10 * faceHeight;
  const rx = Math.max(1, 0.54 * faceWidth), ry = Math.max(1, 0.46 * faceHeight);
  return (point) => {
    if (!point) return false;
    const dx = (point[0] - cx) / rx, dy = (point[1] - cy) / ry;
    return dx * dx + dy * dy <= 1;
  };
}

/** Strict facial silhouette used to stop atlas lines at the actual jaw/face edge. */
export function buildFaceHullVisibility(landmarks: Vec3[] | null | undefined, insetPx = 0): VisibilityPredicate {
  const points = (landmarks || []).filter((point): point is Vec3 => Boolean(point)
    && Number.isFinite(point[0]) && Number.isFinite(point[1]));
  if (points.length < 3) return () => false;
  const sorted = points.map((point) => [point[0], point[1]] as [number, number])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]): number =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower.at(-1)!, point) <= 0) lower.pop();
    lower.push(point);
  }
  const upper: [number, number][] = [];
  for (let index = sorted.length - 1; index >= 0; index--) {
    const point = sorted[index];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper.at(-1)!, point) <= 0) upper.pop();
    upper.push(point);
  }
  const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
  return (point) => {
    if (!point || hull.length < 3) return false;
    for (let index = 0; index < hull.length; index++) {
      const next = hull[(index + 1) % hull.length];
      const edgeLength = Math.hypot(next[0] - hull[index][0], next[1] - hull[index][1]);
      if (cross(hull[index], next, [point[0], point[1]]) / Math.max(1, edgeLength) < insetPx) return false;
    }
    return true;
  };
}

/** Use MediaPipe's ordered face oval for a pose-stable facial silhouette. */
export function buildFaceOvalVisibility(landmarks: Vec3[] | null | undefined, insetPx = 0): VisibilityPredicate {
  const ovalIndices = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288,
    397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132,
    93, 234, 127, 162, 21, 54, 103, 67, 109];
  const polygon: Vec3[] = ovalIndices.flatMap((index) => {
    const point = landmarks?.[index];
    return point && Number.isFinite(point[0]) && Number.isFinite(point[1]) ? [point] : [];
  });
  if (polygon.length < ovalIndices.length) return buildFaceHullVisibility(landmarks, insetPx);
  const pointInPolygon = (x: number, y: number): boolean => {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[i], b = polygon[j];
      if ((a[1] > y) !== (b[1] > y)
          && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  };
  return (point) => {
    if (!point || !pointInPolygon(point[0], point[1])) return false;
    if (!(insetPx > 0)) return true;
    let nearest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i], b = polygon[(i + 1) % polygon.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared > 0
        ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / lengthSquared))
        : 0;
      nearest = Math.min(nearest, Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy)));
    }
    return nearest >= insetPx;
  };
}

/** Compare the lower chin to skin on the same person's central chin. */
export function buildChinAppearanceVisibility(
  image: ImageData | null,
  landmarks: Vec3[] | null | undefined,
  pixelScale = 1,
): VisibilityPredicate {
  const lip = landmarks?.[17];
  const chin = landmarks?.[152];
  if (!image || !lip || !chin) return () => false;
  const chinHeight = chin[1] - lip[1];
  if (!(chinHeight > 0)) return () => false;
  const sample = (x: number, y: number): Lab | null => {
    const rgb = meanPatch(image, image.width, image.height, x * pixelScale, y * pixelScale, 2);
    return rgb ? rgbToLab(rgb) : null;
  };
  // Sample only the upper/middle chin, before the lower contour can reach a
  // support object in an oblique photo.
  const reference = [0.15, 0.25, 0.35]
    .map((fraction) => sample(
      lip[0] + (chin[0] - lip[0]) * fraction,
      lip[1] + chinHeight * fraction,
    ))
    .filter((value): value is Lab => Boolean(value));
  if (!reference.length) return () => false;
  // Use skin halfway between each lip corner and its jaw landmark. In an
  // oblique photo this captures the lit cheek even when the centre is shaded.
  const lateral = [[61, 176], [291, 400]].flatMap(([mouthIndex, jawIndex]) => {
    const mouth = landmarks?.[mouthIndex], jaw = landmarks?.[jawIndex];
    if (!mouth || !jaw) return [];
    const x = (mouth[0] + jaw[0]) / 2;
    const color = sample(x, (mouth[1] + jaw[1]) / 2);
    return color ? [{ x, color }] : [];
  });
  return (point) => {
    if (!point) return false;
    // Apply the appearance gate through the entire lower-face band. This keeps
    // support objects from being accepted simply because they are laterally
    // outside the central chin reference.
    if (point[1] < lip[1] + chinHeight * 0.25) return true;
    const color = sample(point[0], point[1]);
    if (!color) return false;
    if (reference.some(value => labDistance(color, value) <= 30)) return true;
    // Only extend coverage toward a same-side reference with matching skin
    // chroma. This keeps pale, neutral support surfaces outside the new rule.
    return lateral.some(ref => (ref.x - chin[0]) * (point[0] - chin[0]) > 0
      && color[1] > 0 && color[2] > 0
      && Math.hypot(color[1], color[2]) > 10
      && Math.hypot(color[1] - ref.color[1], color[2] - ref.color[2]) <= 12
      && labDistance(color, ref.color) <= 30);
  };
}

/**
 * 基于画面像素的额头皮肤判定。眉线以下一律放行（那里本来就是脸），
 * 眉线以上才做肤色比对，用来挡住头发和背景。
 */
export function buildForeheadSkinVisibility(
  image: ImageData | null,
  width: number,
  height: number,
  landmarks: Vec3[] | null | undefined,
  pixelScale = 1,
  failClosed = false,
): VisibilityPredicate {
  if (!image || !landmarks?.length || width <= 0 || height <= 0) return () => !failClosed;
  const samplePatch = (x: number, y: number): Rgb | null => meanPatch(
    image,
    image.width,
    image.height,
    x * pixelScale,
    y * pixelScale,
    Math.max(1, Math.round(3 * pixelScale)),
  );
  const centralReferences = [1, 4, 5, 195, 197]
    .map((index) => landmarks[index])
    .filter(Boolean)
    .map((point) => samplePatch(point[0], point[1]))
    .filter((color): color is Rgb => Boolean(color));
  if (!centralReferences.length) return () => !failClosed;

  const xs = landmarks.filter(Boolean).map((point) => point[0]);
  const faceWidth = xs.length ? Math.max(...xs) - Math.min(...xs) : width * 0.5;
  const axisCandidates = [10, 151, 9, 8, 168, 6, 1, 4]
    .map((index) => landmarks[index]?.[0])
    .filter(Number.isFinite) as number[];
  const axisX = axisCandidates.length ? median(axisCandidates) : width * 0.5;
  const sampleFaceReferences = (indices: readonly number[]): Rgb[] => indices
    .map((index) => landmarks[index])
    .filter(Boolean)
    .map((point) => samplePatch(point[0], point[1]))
    .filter((color): color is Rgb => Boolean(color));
  // Forehead boundary landmarks can land directly on bangs. Only face-side
  // cheek samples may extend the central reference under uneven lighting.
  const leftReferences = centralReferences.concat(sampleFaceReferences([205]));
  const rightReferences = centralReferences.concat(sampleFaceReferences([425]));
  const browY = [9, 8, 107, 336].map((index) => landmarks[index]?.[1]).filter(Number.isFinite) as number[];
  const browLine = browY.length ? browY.reduce((a, b) => a + b, 0) / browY.length : height * 0.38;
  const foreheadFloor = browLine + Math.max(8, height * 0.018);
  const centerBlendHalfWidth = Math.max(4, faceWidth * 0.06);

  return (point) => {
    if (!point) return false;
    if (point[1] > foreheadFloor) return true;
    const references = point[0] < axisX - centerBlendHalfWidth
      ? leftReferences
      : point[0] > axisX + centerBlendHalfWidth
        ? rightReferences
        : leftReferences.concat(rightReferences);
    const color = samplePatch(point[0], point[1]);
    return color ? skinColorMatchesReferences(color, references, !failClosed) : !failClosed;
  };
}

/**
 * 逐点掩膜的稳定化：补小空洞、删过短可见段；剩余可见总量达标时保留全部合格段。
 * 没有这一步，肤色判定的逐帧噪声会让额头线闪烁成虚线。
 */
export function stabilizeForeheadMask(mask: ArrayLike<unknown>): boolean[] {
  const stable = Array.from(mask, Boolean);
  const maxGap = Math.max(2, Math.round(stable.length * 0.015));
  const minRun = Math.max(3, Math.round(stable.length * 0.025));
  const minVisibleSpan = Math.max(minRun, Math.round(stable.length * 0.22));

  for (let start = 0; start < stable.length;) {
    if (stable[start]) { start++; continue; }
    let end = start;
    while (end < stable.length && !stable[end]) end++;
    if (start > 0 && end < stable.length && end - start <= maxGap) {
      for (let i = start; i < end; i++) stable[i] = true;
    }
    start = end;
  }

  for (let start = 0; start < stable.length;) {
    if (!stable[start]) { start++; continue; }
    let end = start;
    while (end < stable.length && stable[end]) end++;
    if (end - start < minRun) {
      for (let i = start; i < end; i++) stable[i] = false;
    }
    start = end;
  }
  const visibleCount = stable.reduce((count, visible) => count + (visible ? 1 : 0), 0);
  if (visibleCount < minVisibleSpan) {
    stable.fill(false);
  }
  return stable;
}
