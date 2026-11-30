import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildPillowWrinklePixels, pillowWrinkleWorkingTransform, resizePillowBilinearRgba } from
  "../web/src/services/pillowBilinear.ts";
import { fromWrinkleWorkingPoint, toWrinkleWorkingPoint } from "../web/src/services/liveWrinkleMath.ts";

const fixtures = JSON.parse(readFileSync(new URL("./fixtures/pillow-bilinear.json", import.meta.url), "utf8"));
for (const sample of fixtures.resize) {
  const input = new Uint8ClampedArray(sample.input);
  const before = input.slice();
  const actual = resizePillowBilinearRgba(input, sample.width, sample.height, sample.outputWidth, sample.outputHeight);
  assert.deepEqual(Array.from(actual), sample.expected, sample.name);
  assert.deepEqual(input, before, `${sample.name}: source is preserved`);
}
for (const sample of fixtures.letterbox) {
  const { pixels, transform } = buildPillowWrinklePixels(
    new Uint8ClampedArray(sample.input), sample.width, sample.height, sample.size);
  assert.deepEqual(Array.from(pixels), sample.expected, `letterbox ${sample.width}x${sample.height}`);
  for (const field of ["targetWidth", "targetHeight", "offsetX", "offsetY"] as const) {
    assert.equal(transform[field], sample[field]);
  }
  for (const point of [[0, 0], [sample.width - 1, sample.height - 1], [sample.width / 3, sample.height / 7]]) {
    const restored = fromWrinkleWorkingPoint(toWrinkleWorkingPoint(point, transform), transform);
    assert.ok(Math.abs(restored[0] - point[0]) < 1e-10);
    assert.ok(Math.abs(restored[1] - point[1]) < 1e-10);
  }
}
const portrait = pillowWrinkleWorkingTransform(1199, 1600, 640);
assert.deepEqual([portrait.targetWidth, portrait.targetHeight, portrait.offsetX, portrait.offsetY], [480, 640, 80, 0]);
assert.equal(portrait.scaleX, 480 / 1199);
assert.equal(portrait.scaleY, 640 / 1600);
console.log(`Pillow ${fixtures.pillowVersion}: ${fixtures.resize.length} exact RGBA resize cases and ${fixtures.letterbox.length} exact letterbox/coordinate cases passed`);
