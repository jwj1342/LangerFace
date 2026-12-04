export interface ForeheadFixtureMask {
  width: number;
  height: number;
  blocked: Uint8Array;
}

const searchWindows = [[0.19, 0.37], [0.62, 0.82]] as const;
const photoMasks = new WeakMap<CanvasImageSource, ForeheadFixtureMask | null>();

/** Find the bright, neutral, rounded supports that enter a standard portrait from the top edge. */
export function buildForeheadFixtureMask(
  { data, width, height }: ImageData,
  photoHeight: number,
): ForeheadFixtureMask | null {
  const margin = Math.max(3, Math.round(width * 0.0033));
  const blocked = new Uint8Array(width * height);
  let lastRow = 0;
  for (const [leftFraction, rightFraction] of searchWindows) {
    const left = Math.round(leftFraction * width);
    const right = Math.round(rightFraction * width);
    const columns = right - left;
    const remaining = new Uint8Array(columns * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < columns; x++) {
        const i = (y * width + left + x) * 4;
        const min = Math.min(data[i], data[i + 1], data[i + 2]);
        const max = Math.max(data[i], data[i + 1], data[i + 2]);
        if (min >= 110 && max - min <= 45) remaining[y * columns + x] = min >= 160 ? 2 : 1;
      }
    }

    const queue = new Int32Array(remaining.length);
    for (let seed = 0; seed < columns; seed++) {
      if (!remaining[seed]) continue;
      const rowLeft = new Int32Array(height).fill(columns);
      const rowRight = new Int32Array(height).fill(-1);
      let size = 0;
      let bright = 0;
      let minX = columns;
      let maxX = -1;
      let bottom = 0;
      const add = (index: number) => {
        const color = remaining[index];
        if (!color) return;
        bright += Number(color === 2);
        remaining[index] = 0;
        queue[size++] = index;
      };
      add(seed);
      for (let i = 0; i < size; i++) {
        const index = queue[i];
        const y = Math.floor(index / columns);
        const x = index % columns;
        rowLeft[y] = Math.min(rowLeft[y], x);
        rowRight[y] = Math.max(rowRight[y], x);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        bottom = Math.max(bottom, y);
        if (x > 0) add(index - 1);
        if (x + 1 < columns) add(index + 1);
        if (y > 0) add(index - columns);
        if (y + 1 < height) add(index + columns);
      }
      const span = maxX - minX + 1;
      if (minX === 0 || maxX === columns - 1 || bottom + margin >= height
        || span < width * 0.055 || span > width * 0.13
        || bottom < photoHeight * 0.014 || bottom > photoHeight * 0.045
        || bright < size * 0.35 || rowRight[bottom] - rowLeft[bottom] + 1 > span / 2) continue;

      // Fill the observed silhouette row by row and leave room for antialiasing and stroke width.
      for (let y = 0; y <= bottom; y++) {
        for (let nearY = Math.max(0, y - margin); nearY <= y + margin; nearY++) {
          const offset = nearY * width + left;
          blocked.fill(1, offset + rowLeft[y] - margin, offset + rowRight[y] + margin + 1);
        }
      }
      lastRow = Math.max(lastRow, bottom + margin + 1);
    }
  }
  return lastRow ? { width, height: lastRow, blocked: blocked.subarray(0, width * lastRow) } : null;
}

export function foreheadFixturesForPhoto(
  source: CanvasImageSource,
  width: number,
  height: number,
): ForeheadFixtureMask | null {
  const cached = photoMasks.get(source);
  if (cached !== undefined) return cached;
  let mask: ForeheadFixtureMask | null = null;
  // Look only in the top band of a portrait with the standard capture proportions.
  if (width / height >= 0.68 && width / height <= 0.82) {
    const band = document.createElement("canvas");
    band.width = width;
    band.height = Math.ceil(height * 0.055);
    const context = band.getContext("2d");
    if (context) {
      context.drawImage(source, 0, 0, width, band.height, 0, 0, width, band.height);
      mask = buildForeheadFixtureMask(context.getImageData(0, 0, width, band.height), height);
    }
  }
  photoMasks.set(source, mask);
  return mask;
}
