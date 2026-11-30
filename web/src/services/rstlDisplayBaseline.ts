import type { MappedAtlasLine } from "./geometryAtlas.ts";
import type { Vec3 } from "./softBody.ts";
import { smoothProfileRstlLines } from "./profileRstlVisibility.ts";

const RSTL_0119_NAMES = new Set([
  "standard_field_0119_left",
  "standard_field_0119_right",
]);
const RSTL_0118_NAMES = new Set([
  "standard_field_0118_left",
  "standard_field_0118_right",
]);
type DisplayMappedLine = MappedAtlasLine & {
  hidden?: boolean;
  hiddenPointRuns?: Array<[number, number]>;
};

/**
 * The 0119 cheek fan seeds have an endpoint zig-zag after surface projection.
 * Smooth only a short window at both ends for display; the atlas and mapped
 * middle section remain unchanged. Z is preserved so occlusion/depth ordering
 * continues to use the original surface depth.
 */
export function smooth0119EndpointDisplayLines(lines: readonly DisplayMappedLine[], height: number): DisplayMappedLine[] {
  return lines.map((line) => {
    const is0119 = RSTL_0119_NAMES.has(line.name);
    const is0118 = RSTL_0118_NAMES.has(line.name);
    if ((!is0119 && !is0118) || line.pts.length < 12) return line;
    let points = line.pts.map((point) => [...point] as Vec3);
    // Keep the correction local. A wider/stronger pass can move a cheek line
    // into the face-hull edge or its neighbour and make it appear missing.
    const passes = 6;
    const window = Math.min(is0118 ? 24 : 12, Math.floor(points.length / 4));
    // Include the join sample in the 0118 smoothing pass. Otherwise the
    // original direction jump can simply move to the first untouched point.
    const startWindow = is0118 ? window + 1 : window;
    for (let pass = 0; pass < passes; pass += 1) {
      const next = [...points];
      for (let index = 1; index < startWindow; index += 1) {
        next[index] = [...points[index]] as Vec3;
        next[index][0] = 0.25 * points[index - 1][0] + 0.5 * points[index][0] + 0.25 * points[index + 1][0];
        next[index][1] = 0.25 * points[index - 1][1] + 0.5 * points[index][1] + 0.25 * points[index + 1][1];
      }
      for (let index = is0118 ? points.length : points.length - window + 1;
        index < points.length - 1; index += 1) {
        next[index] = [...points[index]] as Vec3;
        next[index][0] = 0.25 * points[index - 1][0] + 0.5 * points[index][0] + 0.25 * points[index + 1][0];
        next[index][1] = 0.25 * points[index - 1][1] + 0.5 * points[index][1] + 0.25 * points[index + 1][1];
      }
      points = next;
    }
    // The nose-side endpoint is the first sample for the 0119 cheek fan.
    // Rebuild only that short cap with a cubic Hermite segment so its tangent
    // joins the untouched middle smoothly instead of flattening into a bump.
    const startCount = startWindow - 1;
    const start0 = [...points[0]] as Vec3;
    const startN = [...points[startCount]] as Vec3;
    const tangentSpan = Math.min(4, startCount);
    const startTangent = [
      (points[tangentSpan][0] - start0[0]) * (startCount / tangentSpan),
      (points[tangentSpan][1] - start0[1]) * (startCount / tangentSpan),
    ];
    const outsideSpan = Math.min(tangentSpan, points.length - 1 - startCount);
    const endTangent = [
      (points[startCount + outsideSpan][0] - startN[0]) * (startCount / outsideSpan),
      (points[startCount + outsideSpan][1] - startN[1]) * (startCount / outsideSpan),
    ];
    for (let index = 1; index < startCount; index += 1) {
      const t = index / startCount;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      points[index][0] = h00 * start0[0] + h10 * startTangent[0]
        + h01 * startN[0] + h11 * endTangent[0];
      points[index][1] = h00 * start0[1] + h10 * startTangent[1]
        + h01 * startN[1] + h11 * endTangent[1];
    }
    if (is0118) return { ...line, pts: points };
    // Lower only the outer endpoint tail. The displacement ramps from zero
    // at the join to a few pixels at the endpoint, so the middle and tangent
    // remain unchanged.
    const tailStart = points.length - window;
    const maxDown = Math.max(1, Math.min(7, height * 0.0044));
    for (let index = tailStart; index < points.length; index += 1) {
      const t = (index - tailStart) / Math.max(1, points.length - 1 - tailStart);
      points[index][1] += maxDown * t;
    }
    // Remove the residual end-cap rebound. Rebuild only the tail's vertical
    // travel with a monotone smoothstep, so it cannot rise again at the last
    // samples after the downward offset is applied.
    const tailStartY = points[tailStart][1];
    const tailEndY = Math.max(points.at(-1)![1], tailStartY + 1);
    for (let index = tailStart; index < points.length; index += 1) {
      const t = (index - tailStart) / Math.max(1, points.length - 1 - tailStart);
      const eased = t * t * (3 - 2 * t);
      points[index][1] = tailStartY + (tailEndY - tailStartY) * eased;
    }
    return { ...line, pts: points };
  });
}

export function standardDisplayBaseline(mapped: readonly DisplayMappedLine[], landmarks: Vec3[], height: number, photo: boolean) {
  const endpointLines = smooth0119EndpointDisplayLines(mapped, height);
  return photo ? smoothProfileRstlLines(endpointLines, landmarks) : endpointLines;
}
