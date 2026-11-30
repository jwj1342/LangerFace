import { pointInPolygon2d, type Point2 } from "./incisionPathGeometry.ts";
import type { MappedAtlasLine } from "./geometryAtlas.ts";
import type { Vec3 } from "./softBody";

function orientation2d(a: Vec3, b: Vec3, c: Vec3): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Strict crossing test for projected RSTL segments. Endpoint touches are
 * deliberately excluded: neighbouring samples often share a pixel after a
 * side-pose projection and should not create artificial gaps. */
export function projectedSegmentsCross(a: [Vec3, Vec3], b: [Vec3, Vec3]): boolean {
  const ab = orientation2d(a[0], a[1], b[0]);
  const ac = orientation2d(a[0], a[1], b[1]);
  const ba = orientation2d(b[0], b[1], a[0]);
  const bb = orientation2d(b[0], b[1], a[1]);
  const scale = Math.max(
    Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]),
    Math.hypot(b[1][0] - b[0][0], b[1][1] - b[0][1]),
    1,
  );
  const eps = scale * 1e-5;
  return ((ab > eps && ac < -eps) || (ab < -eps && ac > eps))
    && ((ba > eps && bb < -eps) || (ba < -eps && bb > eps));
}

/** Photo planning needs skin pixels even when its RSTL overlay is hidden. */
export function readRstlVisibilitySample<T>(needsPhotoSnapshot: boolean, drawsRstl: boolean, read: () => T): T | null {
  return needsPhotoSnapshot || drawsRstl ? read() : null;
}

type Segment = { line: number; index: number };
type CrossingTest = (a: [Vec3, Vec3], b: [Vec3, Vec3]) => boolean;

// The atlas connects upper and lower commissure branches through a single
// curve. On a compressed profile that connector would lie across the lips.
function clipCommissureConnectors(lines: MappedAtlasLine[], masks: number[][],
  landmarks: Vec3[], suffix: string, nearSide = false): void {
  const corner = landmarks[suffix === "_left" ? 291 : 61];
  const opposite = landmarks[suffix === "_left" ? 61 : 291];
  const upper = landmarks[0], lower = landmarks[17];
  if (!corner || !opposite || !upper || !lower) return;
  const mouthWidth = Math.hypot(corner[0] - opposite[0], corner[1] - opposite[1]);
  if (!mouthWidth) return;
  const ux = (corner[0] - opposite[0]) / mouthWidth;
  const uy = (corner[1] - opposite[1]) / mouthWidth;
  const lipHeight = Math.abs((lower[1] - upper[1]) * ux - (lower[0] - upper[0]) * uy);
  // A small oval follows the mouth axis. Its curved edge staggers the tips of
  // adjacent strokes around the corner while keeping the lateral spokes.
  const radiusX = mouthWidth * 0.10;
  const radiusY = Math.min(lipHeight * 0.21, mouthWidth * 0.10);
  if (!radiusY) return;
  // The near lip is foreshortened less. Its connector follows the upper lip
  // toward the centre, so measure its inward span along the visible lip edge.
  const inwardSpan = Math.hypot(upper[0] - corner[0], upper[1] - corner[1]);
  const inwardX = inwardSpan ? (upper[0] - corner[0]) / inwardSpan : -ux;
  const inwardY = inwardSpan ? (upper[1] - corner[1]) / inwardSpan : -uy;
  lines.forEach((line, i) => {
    if (line.region !== "perioral_commissure_swirl_v49" || !line.name.endsWith(suffix)) return;
    masks[i].forEach((visible, j) => {
      if (!visible) return;
      const dx = line.pts[j][0] - corner[0], dy = line.pts[j][1] - corner[1];
      const along = dx * inwardX + dy * inwardY;
      const lateral = nearSide ? along / (along > 0 ? inwardSpan : radiusX)
        : (dx * ux + dy * uy) / radiusX;
      const vertical = nearSide ? (dy * inwardX - dx * inwardY) / radiusY
        : (dy * ux - dx * uy) / radiusY;
      if (lateral * lateral + vertical * vertical <= 1) masks[i][j] = 0;
    });
  });
}

// The vermilion border follows the outer lip landmarks, including the Cupid's bow.
const OUTER_LIP = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291,
  375, 321, 405, 314, 17, 84, 181, 91, 146] as const;

function stopAtLipBorder(lines: MappedAtlasLine[], masks: number[][], landmarks: Vec3[]): number[][] {
  const outline = OUTER_LIP.map(index => landmarks[index]);
  if (outline.some(point => !point)) return masks;
  const dx = landmarks[291][0] - landmarks[61][0];
  const dy = landmarks[291][1] - landmarks[61][1];
  // Allow for landmark placement just inside the visible lip. Taper the
  // clearance to zero at the commissures, where separate fan branches end.
  const border = outline.map(([x, y], i): Point2 => {
    const shift = -0.035 * Math.sin(i * Math.PI / 10);
    return [x - dy * shift, y + dx * shift];
  });
  return masks.map((mask, i) => {
    const line = lines[i];
    if (line.region !== "chin" && line.region !== "philtrum_nasal_base_v10"
        && !line.region.startsWith("perioral_")) return mask;
    return mask.map((visible, j) => visible && pointInPolygon2d(
      [line.pts[j][0], line.pts[j][1]], border) ? 0 : visible);
  });
}

/** Resolve conflicts on the compressed cheek and lip corner of a still photo. */
export function trimProfileRstlMasks(lines: MappedAtlasLine[], masks: number[][],
  landmarks: Vec3[], crosses: CrossingTest = projectedSegmentsCross): number[][] {
  const right = landmarks[234], left = landmarks[454];
  if (!left || !right) return masks;
  const width = Math.abs(left[0] - right[0]);
  const depth = left[2] - right[2];
  if (!width) return masks;
  if (Math.abs(depth) < width * 0.3) {
    const result = masks.map((mask, i) => lines[i].region === "perioral_commissure_swirl_v49"
      ? mask.slice() : mask);
    for (const side of ["_left", "_right"]) clipCommissureConnectors(lines, result, landmarks, side, true);
    return stopAtLipBorder(lines, result, landmarks);
  }
  const suffix = depth > 0 ? "_left" : "_right";
  const eligible = lines.map(line => line.name.endsWith(suffix)
    && (line.region.startsWith("cheek_") || line.region.startsWith("perioral_")));
  const result = masks.map((mask, i) => eligible[i] || lines[i].region === "perioral_commissure_swirl_v49" ? mask.slice() : mask);
  // Discard short detached tips, preserving the main run and substantial runs
  // on either side of an occlusion. Measure on screen, not by sample count.
  for (let i = 0; i < lines.length; i++) {
    if (!eligible[i]) continue;
    const mask = result[i], pts = lines[i].pts;
    const runs: { start: number; end: number; length: number }[] = [];
    for (let start = 0; start < mask.length;) {
      if (!mask[start]) { start++; continue; }
      let end = start + 1, length = 0;
      while (end < mask.length && mask[end]) {
        length += Math.hypot(pts[end][0] - pts[end-1][0], pts[end][1] - pts[end-1][1]);
        end++;
      }
      runs.push({ start, end, length });
      start = end;
    }
    const limit = Math.min(width * 0.03, Math.max(0, ...runs.map(r => r.length)) * 0.25);
    for (const run of runs) if (run.length < limit) mask.fill(0, run.start, run.end);
  }

  // Only inspect this side's segments. Remove the shorter visible tail at
  // a crossing instead of punching another hole in the middle of the line.
  const grid = new Map<string, Segment[]>();
  const cell = Math.max(4, width / 60);
  function tail(s: Segment) {
    const mask = result[s.line], pts = lines[s.line].pts;
    let lo = s.index, hi = lo + 1, before = 0, after = 0;
    while (lo > 0 && mask[lo-1]) {
      before += Math.hypot(pts[lo][0]-pts[lo-1][0], pts[lo][1]-pts[lo-1][1]);
      lo--;
    }
    while (hi + 1 < mask.length && mask[hi+1]) {
      after += Math.hypot(pts[hi][0]-pts[hi+1][0], pts[hi][1]-pts[hi+1][1]);
      hi++;
    }
    return before <= after ? { mask, start: lo, end: s.index+1, length: before }
      : { mask, start: s.index+1, end: hi+1, length: after };
  }
  for (let i = 0; i < lines.length; i++) {
    if (!eligible[i]) continue;
    const pts = lines[i].pts, mask = result[i];
    for (let j = 0; j + 1 < mask.length; j++) {
      if (!mask[j] || !mask[j+1]) continue;
      const a = pts[j], b = pts[j+1], current = { line: i, index: j };
      for (let u = Math.floor(Math.min(a[0], b[0])/cell); u <= Math.floor(Math.max(a[0], b[0])/cell); u++) {
        for (let v = Math.floor(Math.min(a[1], b[1])/cell); v <= Math.floor(Math.max(a[1], b[1])/cell); v++) {
          const key = u + "," + v;
          const bucket = grid.get(key) ?? [];
          for (const other of bucket) {
            if (!mask[j] || !mask[j+1]) break;
            const k = other.index, otherMask = result[other.line];
            if (!otherMask[k] || !otherMask[k+1] || (other.line === i && Math.abs(j-k) <= 1)) continue;
            const q = lines[other.line].pts;
            if (!crosses([a,b], [q[k],q[k+1]])) continue;
            const first = tail(current), second = tail(other);
            const cut = first.length < second.length ? first : second;
            cut.mask.fill(0, cut.start, cut.end);
          }
          bucket.push(current);
          grid.set(key, bucket);
        }
      }
    }
  }
  clipCommissureConnectors(lines, result, landmarks, suffix);
  clipCommissureConnectors(lines, result, landmarks, suffix === "_left" ? "_right" : "_left", true);
  return stopAtLipBorder(lines, result, landmarks);
}

// Average along projected arc length so densely sampled hooks do not pull the
// curve disproportionately. Endpoints can retreat within the smoothing window.
export function smoothProfileRstlLines<T extends MappedAtlasLine>(lines: T[], landmarks: Vec3[]): T[] {
  const right = landmarks[234], left = landmarks[454];
  if (!left || !right) return lines;
  const width = Math.abs(left[0] - right[0]);
  const depth = left[2] - right[2];
  if (!width) return lines;
  const profile = Math.abs(depth) >= width * 0.3;
  const suffix = depth > 0 ? "_left" : "_right";
  return lines.map(line => {
    if (line.region !== "perioral_commissure_swirl_v49" && (!profile || !line.name.endsWith(suffix)
        || !/^(cheek_long_arc|cheek_lower_divergent|cheek_alar_gap|perioral_)/.test(line.region))) return line;
    const pts = line.pts;
    if (pts.length < 3) return line;
    const arc = [0];
    for (let i = 1; i < pts.length; i++) {
      arc.push(arc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    const sigma = Math.min(width * 0.018, arc[arc.length - 1] / 6);
    if (sigma < 0.1) return line;
    let first = 0;
    const smoothed = pts.map((point, i): Vec3 => {
      while (arc[i] - arc[first] > 3 * sigma) first++;
      let sumX = 0, sumY = 0, total = 0;
      for (let j = first; j < arc.length && arc[j] - arc[i] <= 3 * sigma; j++) {
        const span = arc[Math.min(j + 1, arc.length - 1)] - arc[Math.max(0, j - 1)];
        const weight = span * Math.exp(-0.5 * ((arc[j] - arc[i]) / sigma) ** 2);
        sumX += pts[j][0] * weight;
        sumY += pts[j][1] * weight;
        total += weight;
      }
      return total ? [sumX / total, sumY / total, point[2]] : [...point];
    });
    if (line.region === "perioral_commissure_swirl_v49") {
      // Draw each branch toward the commissure, with the strongest adjustment
      // near the lip and a smooth transition into its original outer course.
      const corner = landmarks[line.name.endsWith("_left") ? 291 : 61];
      const opposite = landmarks[line.name.endsWith("_left") ? 61 : 291];
      if (corner && opposite) {
        const dx = opposite[0] - corner[0], dy = opposite[1] - corner[1];
        const mouthWidth = Math.hypot(dx, dy);
        if (mouthWidth > 0) {
          for (const pt of smoothed) {
            const height = ((pt[0] - corner[0]) * dy - (pt[1] - corner[1]) * dx) / mouthWidth;
            const attraction = 0.018 * Math.exp(-0.5 * (height / (0.115 * mouthWidth)) ** 2);
            pt[0] += dx * attraction;
            pt[1] += dy * attraction;
          }
        }
      }
    }
    return { ...line, pts: smoothed };
  });
}
