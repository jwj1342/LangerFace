import { readRstlVisibilitySample } from "../web/src/services/profileRstlVisibility.ts";
import { buildChinAppearanceVisibility } from "../web/src/services/foreheadVisibility.ts";
import assert from "node:assert/strict";

import {
  buildRstlRenderPlan,
  standardRstlStrokeWidth,
} from "../web/src/services/rstlRenderPlan.ts";
import type { MappedAtlasLine } from "../web/src/services/geometryAtlas.ts";
import type { Triangle, Vec3 } from "../web/src/services/softBody.ts";

assert.equal(standardRstlStrokeWidth(650), 2);
assert.equal(standardRstlStrokeWidth(2600), 2);
assert.equal(standardRstlStrokeWidth(3900), 3);

const landmarks = Array.from({ length: 478 }, () => [50, 50, 0] as Vec3);
landmarks[1] = [0, 100, 0];
landmarks[2] = [100, 100, 0];
landmarks[10] = [50, 10, 0];
landmarks[20] = [20, 20, 0];
landmarks[21] = [40, 20, 0];
landmarks[22] = [20, 40, 0];
landmarks[78] = [35, 55, 0];
landmarks[80] = [50, 55, 0];
landmarks[88] = [42, 65, 0];

const triangles: Triangle[] = [
  [20, 21, 22],
  [78, 80, 88],
];
const lines: MappedAtlasLine[] = [
  {
    name: "cheek",
    region: "cheek",
    pts: [[20, 20, 0], [30, 25, 0], [20, 40, 0]],
    tris: [0, 0, 0],
  },
  {
    name: "mouth-opening",
    region: "mouth",
    pts: [[35, 55, 0], [45, 58, 0], [42, 65, 0]],
    tris: [1, 1, 1],
  },
  {
    name: "extended-forehead",
    region: "forehead_bridge_arc_v15",
    pts: [[50, -40, 0], [50, 10, 0], [50, 20, 0], [50, 30, 0], [50, 40, 0]],
    tris: [0, 0, 0, 0, 0],
  },
];

const plan = buildRstlRenderPlan({
  lines,
  landmarks,
  triangles,
  clip: true,
  densityFraction: 1,
  skinVisible: (point) => Boolean(point && point[1] >= 20),
});
assert.equal(plan.length, 3, "density-selected lines retain stable counting semantics");
assert.deepEqual(plan[0].runs, [lines[0].pts]);
assert.deepEqual(plan[1].runs, [], "mouth-opening triangles are always excluded from drawing");
assert.deepEqual(plan[2].runs, [[[50, 20, 0], [50, 30, 0], [50, 40, 0]]]);

const handOccluded = buildRstlRenderPlan({
  lines: [lines[0]],
  landmarks,
  triangles,
  clip: false,
  handMasks: [{
    palm: [[15, 15], [35, 15], [35, 45], [15, 45]],
    bones: [],
    r: 0,
  }],
});
assert.deepEqual(handOccluded[0].runs, [], "a hand mask can split away the complete short line");

const densityPlan = buildRstlRenderPlan({
  lines: Array.from({ length: 4 }, (_, index) => ({
    name: `line-${index}`,
    region: "cheek",
    pts: [[20, 20 + index, 0], [40, 20 + index, 0]],
    tris: [0, 0],
  })),
  landmarks,
  triangles,
  clip: false,
  densityFraction: 0.5,
});
assert.equal(densityPlan.length, 2, "density selection is part of the shared render plan");

console.log("test_rstl_render_plan: shared RSTL visibility and width contract passed");

const photoFace = structuredClone(landmarks);
photoFace[234] = [0, 50, 0];
photoFace[454] = [100, 50, 0];
const lip = [61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146];
lip.forEach((id, i) => {
  const angle = i * Math.PI / 10;
  photoFace[id] = [30 - 10 * Math.cos(angle), 30 - 4 * Math.sin(angle), 0];
});
const insideLip: MappedAtlasLine = {name: "inside_left", region: "perioral_commissure_swirl_v49",
  pts: [[30,29,0],[30,30,0],[30,31,0]], tris: [0,0,0]};
const otherLine: MappedAtlasLine = {name: "visible", region: "cheek",
  pts: [[21,21,0],[25,21,0]], tris: [0,0]};
const {queryIncisionPhotoRstlDirection} = await import("../web/src/services/incisionPhotoPlanning.ts");
const query = {centerRef: {tri: 0, u: 0, v: 0.5, w: 0.5}, vertices: photoFace,
  landmarks: photoFace, triangles, atlasLines: []};
const clipped = buildRstlRenderPlan({lines: [insideLip, otherLine], landmarks: photoFace, triangles});
assert.deepEqual(clipped[0].runs, []);
assert.deepEqual(clipped[1].runs, [otherLine.pts]);
assert.equal(queryIncisionPhotoRstlDirection({...query, projectedRstlLines: [insideLip] }), null);
assert.equal(queryIncisionPhotoRstlDirection({...query, projectedRstlLines: [insideLip,otherLine] })?.line_id, "visible");
photoFace[454][2] = 40;
const crossing = [
  {name: "a_left", region: "cheek_long_arc", pts: [[10,10,0],[20,20,0],[30,30,0]] as Vec3[], tris: [0,0,0]},
  {name: "b_left", region: "cheek_long_arc", pts: [[10,22,0],[20,12,0],[30,2,0]] as Vec3[], tris: [0,0,0]},
];
const trimmed = buildRstlRenderPlan({lines: crossing, landmarks: photoFace, triangles});
assert.ok(trimmed.some(entry => entry.runs.flat().length < entry.line.pts.length));
const snapshot = trimmed.map(entry => ({...entry.line, visiblePhotoRuns: entry.runs}));
assert.deepEqual(queryIncisionPhotoRstlDirection({...query, projectedRstlLines: crossing}),
  queryIncisionPhotoRstlDirection({...query, projectedRstlLines: snapshot}));

// The hair mask enables lower-face skin clipping even when only wrinkles are painted.
const pixels = new Uint8ClampedArray(100 * 100 * 4);
for (let i = 0; i < pixels.length; i += 4) pixels.set([170, 125, 95, 255], i);
const skin = {width: 100, height: 100, data: pixels} as ImageData;
photoFace[152] = [30, 70, 0];
const snapshots = ["both", "rstl", "wrinkles"].map(mode => {
  const sample = readRstlVisibilitySample(true, mode !== "wrinkles", () => skin);
  const visible = buildChinAppearanceVisibility(sample, photoFace);
  const entries = buildRstlRenderPlan({lines: [otherLine], landmarks: photoFace, triangles,
    pointVisible: visible});
  const lines = entries.map(entry => ({...entry.line, visiblePhotoRuns: entry.runs}));
  const direction = queryIncisionPhotoRstlDirection({...query, projectedRstlLines: lines});
  assert.equal(direction?.line_id, otherLine.name, mode);
  return {lines, direction};
});
assert.deepEqual(snapshots[1], snapshots[0]);
assert.deepEqual(snapshots[2], snapshots[0]);
