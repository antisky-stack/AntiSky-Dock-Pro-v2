export type DrawableBg = HTMLImageElement | HTMLCanvasElement;

/**
 * Computes a foreground cutout canvas by flood-filling sky/background regions from the top
 * and upper side edges, guarded by Sobel-like edge barriers and complexity/compactness checks.
 */
export function computeSkyForegroundCutout(
  bg: DrawableBg,
  tol: number
): HTMLCanvasElement | null {
  const bw = bg instanceof HTMLImageElement ? bg.naturalWidth || bg.width : bg.width;
  const bh = bg instanceof HTMLImageElement ? bg.naturalHeight || bg.height : bg.height;
  const w = 480;
  const h = Math.max(1, Math.round((w * bh) / Math.max(1, bw)));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.filter = "blur(1px)";
  x.drawImage(bg, 0, 0, w, h);

  const d = x.getImageData(0, 0, w, h).data;
  const sky = new Uint8Array(w * h);
  const fg = new Uint8Array(w * h);

  const flood = (seeds: number[], mark: Uint8Array, ok: (p: number, n: number) => boolean) => {
    const q = seeds;
    for (const p of q) mark[p] = 1;
    while (q.length) {
      const p = q.pop()!;
      const cx = p % w;
      const neighbors = [cx > 0 ? p - 1 : -1, cx < w - 1 ? p + 1 : -1, p - w, p + w];
      for (const n of neighbors) {
        if (n >= 0 && n < w * h && !mark[n] && ok(p, n)) {
          mark[n] = 1;
          q.push(n);
        }
      }
    }
  };

  const diff = (a: number, b: number) =>
    Math.abs(d[a * 4] - d[b * 4]) +
    Math.abs(d[a * 4 + 1] - d[b * 4 + 1]) +
    Math.abs(d[a * 4 + 2] - d[b * 4 + 2]);

  // Sobel-like edge barrier prevents background flood from bleeding across sharp character silhouettes
  const edgeBarrier = Math.max(22, tol * 2.2);
  const edgeStrength = (idx: number) => {
    const cx = idx % w;
    const cy = (idx - cx) / w;
    if (cx <= 0 || cx >= w - 1 || cy <= 0 || cy >= h - 1) return 0;
    return diff(idx - 1, idx + 1) + diff(idx - w, idx + w);
  };

  // Complexity guard: measure high-detail edge density in the upper 45% background/clock zone.
  // Busy game screenshots, dense anime scenes, or cluttered wallpapers cannot be cleanly flood-filled
  // and would shred the theme -> skip cleanly instead of forcing a broken cutout!
  const upperRows = Math.max(2, Math.floor(h * 0.45));
  let upperEdges = 0;
  let upperSamples = 0;
  for (let y = 1; y < upperRows - 1; y += 2) {
    for (let xPos = 1; xPos < w - 1; xPos += 2) {
      upperSamples++;
      if (edgeStrength(y * w + xPos) > 54) upperEdges++;
    }
  }
  if (upperSamples > 0 && upperEdges / upperSamples > 0.24) {
    return null;
  }

  // Seed from top edge + upper 55% of left/right edges for dark/neon anime & game wallpapers
  const bgSeeds: number[] = [];
  for (let i = 0; i < w; i++) bgSeeds.push(i);
  const sideMaxY = Math.floor(h * 0.55);
  for (let y = 1; y < sideMaxY; y++) {
    bgSeeds.push(y * w);
    bgSeeds.push(y * w + (w - 1));
  }

  flood(bgSeeds, sky, (p, n) => diff(p, n) < tol && edgeStrength(n) < edgeBarrier);
  flood(
    Array.from({ length: w }, (_, i) => (h - 1) * w + i).filter((p) => !sky[p]),
    fg,
    (_p, n) => !sky[n]
  );

  // Sanity & cleanliness guard: reject masks that are too large, cover the clock zone,
  // stick across the top border, or shatter into jagged fragments on detailed wallpapers.
  let fgCount = 0;
  let topFgCount = 0;
  let top5FgCount = 0;
  let perimeter = 0;
  const topLimit = Math.floor(h * 0.42) * w;
  const top5Limit = Math.max(1, Math.floor(h * 0.05)) * w;
  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let xPos = 0; xPos < w; xPos++) {
      const i = rowOff + xPos;
      if (fg[i]) {
        fgCount++;
        if (i < topLimit) topFgCount++;
        if (i < top5Limit) top5FgCount++;
        if (xPos + 1 < w && !fg[i + 1]) perimeter++;
        if (xPos > 0 && !fg[i - 1]) perimeter++;
        if (y + 1 < h && !fg[i + w]) perimeter++;
        if (y > 0 && !fg[i - w]) perimeter++;
      }
    }
  }
  const fgRatio = fgCount / (w * h);
  const topFgRatio = topFgCount / Math.max(1, topLimit);
  const top5FgRatio = top5FgCount / Math.max(1, top5Limit);
  const compactness = fgCount > 0 ? perimeter / Math.sqrt(fgCount) : 999;
  if (
    fgRatio < 0.04 ||
    fgRatio > 0.65 ||
    topFgRatio > 0.68 ||
    top5FgRatio > 0.3 ||
    compactness > 22
  ) {
    return null;
  }

  const mask = x.createImageData(w, h);
  for (let i = 0; i < w * h; i++) mask.data[i * 4 + 3] = fg[i] * 255;
  x.putImageData(mask, 0, 0);

  const out = document.createElement("canvas");
  out.width = Math.min(1920, bw);
  out.height = Math.max(1, Math.round((out.width * bh) / Math.max(1, bw)));
  const o = out.getContext("2d")!;
  o.drawImage(bg, 0, 0, out.width, out.height);
  o.globalCompositeOperation = "destination-in";
  o.filter = "blur(1.2px)";
  o.drawImage(c, 0, 0, out.width, out.height);
  return out;
}

/**
 * Edge-Aware Alpha Refinement: snaps soft/coarse 256×256 MediaPipe boundary pixels
 * onto the true high-contrast contour of the original image (0 MB extra download, ~120ms).
 */
export function refineCutoutEdges(
  bg: DrawableBg,
  cutout: HTMLCanvasElement,
  edgeBias = 0
): HTMLCanvasElement {
  const w = Math.min(1280, cutout.width);
  const h = Math.max(1, Math.round((w * cutout.height) / Math.max(1, cutout.width)));

  const srcC = document.createElement("canvas");
  srcC.width = w;
  srcC.height = h;
  const sg = srcC.getContext("2d", { willReadFrequently: true })!;
  sg.drawImage(bg, 0, 0, w, h);
  const srcD = sg.getImageData(0, 0, w, h).data;

  const outC = document.createElement("canvas");
  outC.width = w;
  outC.height = h;
  const og = outC.getContext("2d", { willReadFrequently: true })!;
  og.drawImage(cutout, 0, 0, w, h);
  const maskImg = og.getImageData(0, 0, w, h);
  const md = maskImg.data;
  const alphaIn = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    alphaIn[i] = md[i * 4 + 3];
  }

  // Snap uncertain transition band [18..238] toward nearest local solid foreground vs background color
  const rad = 5;
  const alphaOut = new Uint8Array(alphaIn);
  const biasShift = Math.max(-0.35, Math.min(0.35, edgeBias * 0.06));
  for (let y = rad; y < h - rad; y++) {
    const row = y * w;
    for (let x = rad; x < w - rad; x++) {
      const idx = row + x;
      const a0 = alphaIn[idx];
      if (a0 <= 16 || a0 >= 240) continue;

      let fgR = 0, fgG = 0, fgB = 0, fgN = 0;
      let bgR = 0, bgG = 0, bgB = 0, bgN = 0;
      for (let dy = -rad; dy <= rad; dy += 2) {
        const r2 = (y + dy) * w;
        for (let dx = -rad; dx <= rad; dx += 2) {
          const n = r2 + (x + dx);
          const na = alphaIn[n];
          const p4 = n * 4;
          if (na >= 225) {
            fgR += srcD[p4];
            fgG += srcD[p4 + 1];
            fgB += srcD[p4 + 2];
            fgN++;
          } else if (na <= 25) {
            bgR += srcD[p4];
            bgG += srcD[p4 + 1];
            bgB += srcD[p4 + 2];
            bgN++;
          }
        }
      }
      if (fgN >= 2 && bgN >= 2) {
        fgR /= fgN; fgG /= fgN; fgB /= fgN;
        bgR /= bgN; bgG /= bgN; bgB /= bgN;
        const p4 = idx * 4;
        const r = srcD[p4], g = srcD[p4 + 1], b = srcD[p4 + 2];
        const dFg = Math.abs(r - fgR) + Math.abs(g - fgG) + Math.abs(b - fgB);
        const dBg = Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB);
        const denom = dFg + dBg + 1;
        const colorScore = dBg / denom; // closer to 1 => closer to fg
        const prior = a0 / 255;
        const blended = colorScore * 0.72 + prior * 0.28 + biasShift;
        // S-curve contrast sharpen around 0.5
        const sharp = Math.max(0, Math.min(1, (blended - 0.5) * 3.4 + 0.5));
        alphaOut[idx] = Math.round(sharp * 255);
      }
    }
  }

  // Write crisp RGB from original image + refined alpha
  for (let i = 0; i < w * h; i++) {
    const p4 = i * 4;
    md[p4] = srcD[p4];
    md[p4 + 1] = srcD[p4 + 1];
    md[p4 + 2] = srcD[p4 + 2];
    md[p4 + 3] = alphaOut[i];
  }
  og.putImageData(maskImg, 0, 0);
  return outC;
}
