import type { WrinkleWorkingFrameTransform } from "./liveWrinkleMath.ts";

// Match Pillow's separable 8-bit BILINEAR resampling: widen the triangle
// filter when reducing an image, quantize weights to 22 bits, and round each
// pass to bytes. Reference: Pillow src/libImaging/Resample.c and Convert.c.
const COEFFICIENT_SCALE = 1 << 22;
const ROUNDING_OFFSET = 1 << 21;

interface FilterWeights {
  start: number;
  coefficients: Int32Array;
}

function bilinearWeights(inputSize: number, outputSize: number): FilterWeights[] {
  const scale = inputSize / outputSize;
  const support = Math.max(1, scale);
  const inverseSupport = 1 / support;
  return Array.from({ length: outputSize }, (_, index) => {
    const center = (index + 0.5) * scale;
    const start = Math.max(0, Math.trunc(center - support + 0.5));
    const end = Math.min(inputSize, Math.trunc(center + support + 0.5));
    const weights = new Float64Array(end - start);
    let total = 0;
    for (let sample = 0; sample < weights.length; sample += 1) {
      const weight = Math.max(0, 1 - Math.abs((sample + start - center + 0.5) * inverseSupport));
      weights[sample] = weight;
      total += weight;
    }
    return {
      start,
      coefficients: Int32Array.from(weights, weight => Math.trunc(weight / total * COEFFICIENT_SCALE + 0.5)),
    };
  });
}

function horizontalPass(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  outputWidth: number,
): Uint8ClampedArray<ArrayBuffer> {
  const filters = bilinearWeights(width, outputWidth);
  const output = new Uint8ClampedArray(outputWidth * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < outputWidth; x += 1) {
      const { start, coefficients } = filters[x];
      let red = ROUNDING_OFFSET;
      let green = ROUNDING_OFFSET;
      let blue = ROUNDING_OFFSET;
      let alpha = ROUNDING_OFFSET;
      let source = (y * width + start) * 4;
      for (const coefficient of coefficients) {
        red += input[source] * coefficient;
        green += input[source + 1] * coefficient;
        blue += input[source + 2] * coefficient;
        alpha += input[source + 3] * coefficient;
        source += 4;
      }
      const target = (y * outputWidth + x) * 4;
      output[target] = red >> 22;
      output[target + 1] = green >> 22;
      output[target + 2] = blue >> 22;
      output[target + 3] = alpha >> 22;
    }
  }
  return output;
}

function verticalPass(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  outputHeight: number,
): Uint8ClampedArray<ArrayBuffer> {
  const filters = bilinearWeights(height, outputHeight);
  const output = new Uint8ClampedArray(width * outputHeight * 4);
  const stride = width * 4;
  for (let y = 0; y < outputHeight; y += 1) {
    const { start, coefficients } = filters[y];
    for (let x = 0; x < width; x += 1) {
      let red = ROUNDING_OFFSET;
      let green = ROUNDING_OFFSET;
      let blue = ROUNDING_OFFSET;
      let alpha = ROUNDING_OFFSET;
      let source = start * stride + x * 4;
      for (const coefficient of coefficients) {
        red += input[source] * coefficient;
        green += input[source + 1] * coefficient;
        blue += input[source + 2] * coefficient;
        alpha += input[source + 3] * coefficient;
        source += stride;
      }
      const target = y * stride + x * 4;
      output[target] = red >> 22;
      output[target + 1] = green >> 22;
      output[target + 2] = blue >> 22;
      output[target + 3] = alpha >> 22;
    }
  }
  return output;
}

export function resizePillowBilinearRgba(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  outputWidth: number,
  outputHeight: number,
): Uint8ClampedArray<ArrayBuffer> {
  if (input.length !== width * height * 4
    || ![width, height, outputWidth, outputHeight].every(value => Number.isInteger(value) && value > 0)) {
    throw new Error("Pillow 重采样需要有效的 RGBA 图像尺寸");
  }
  if (width === outputWidth && height === outputHeight) return input.slice();

  // Pillow resizes RGBA in premultiplied-alpha mode, then removes it again.
  let pixels = input.slice();
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const alpha = pixels[offset + 3];
    if (alpha === 255) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      const product = pixels[offset + channel] * alpha + 128;
      pixels[offset + channel] = ((product >> 8) + product) >> 8;
    }
  }
  if (width !== outputWidth) pixels = horizontalPass(pixels, width, height, outputWidth);
  if (height !== outputHeight) pixels = verticalPass(pixels, outputWidth, height, outputHeight);
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const alpha = pixels[offset + 3];
    if (alpha === 0 || alpha === 255) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      pixels[offset + channel] = Math.min(255, Math.trunc(255 * pixels[offset + channel] / alpha));
    }
  }
  return pixels;
}

function roundHalfEven(value: number): number {
  const lower = Math.floor(value);
  return value - lower === 0.5 ? lower + lower % 2 : Math.round(value);
}

export function pillowWrinkleWorkingTransform(
  width: number,
  height: number,
  size: number,
): WrinkleWorkingFrameTransform & { scaleX: number; scaleY: number } {
  const scale = size / Math.max(width, height);
  const targetWidth = Math.max(1, Math.min(size, roundHalfEven(width * scale)));
  const targetHeight = Math.max(1, Math.min(size, roundHalfEven(height * scale)));
  return {
    size, scale, targetWidth, targetHeight,
    scaleX: targetWidth / width,
    scaleY: targetHeight / height,
    offsetX: Math.floor((size - targetWidth) / 2),
    offsetY: Math.floor((size - targetHeight) / 2),
  };
}

export function buildPillowWrinklePixels(
  input: Uint8ClampedArray,
  width: number,
  height: number,
  size: number,
) {
  const transform = pillowWrinkleWorkingTransform(width, height, size);
  const resized = resizePillowBilinearRgba(input, width, height, transform.targetWidth, transform.targetHeight);
  const pixels = new Uint8ClampedArray(size * size * 4);
  pixels.fill(114);
  for (let offset = 3; offset < pixels.length; offset += 4) pixels[offset] = 255;
  const stride = transform.targetWidth * 4;
  for (let row = 0; row < transform.targetHeight; row += 1) {
    pixels.set(resized.subarray(row * stride, (row + 1) * stride),
      ((row + transform.offsetY) * size + transform.offsetX) * 4);
  }
  return { pixels, transform };
}
