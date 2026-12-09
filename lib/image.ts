"use client";

// Photo helpers that run in the browser, so full-size photos never leave the phone.

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't process image"))), type, quality));
}

/** Square-crop and shrink a photo to a small JPEG. */
export async function squarePhoto(file: File, size = 640) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const side = Math.min(img.width, img.height);
    const c = document.createElement("canvas");
    c.width = c.height = size;
    c.getContext("2d")!.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
    return toBlob(c, "image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Separable box blur on a single-channel float image. */
function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -r; x <= r; x++) acc += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc / k;
      acc += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -r; y <= r; y++) acc += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / k;
      acc += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

/**
 * "Doodle of me": turns the actual photo into a black ink line drawing on white
 * (a pencil-sketch effect), so it really looks like the person. Runs entirely in
 * the browser and returns a PNG, so the original photo stays private.
 */
export async function doodleFromPhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const N = 640;
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    const side = Math.min(img.width, img.height);
    x.fillStyle = "#fff";
    x.fillRect(0, 0, N, N);
    x.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, N, N);
    const frame = x.getImageData(0, 0, N, N);
    const d = frame.data;
    const gray = new Float32Array(N * N);
    for (let i = 0; i < gray.length; i++) gray[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
    const fine = boxBlur(boxBlur(gray, N, N, 2), N, N, 2);
    const wide = boxBlur(boxBlur(boxBlur(gray, N, N, 6), N, N, 6), N, N, 6);
    for (let i = 0; i < gray.length; i++) {
      // Colour-dodge sketch: bright where flat, dark where there is detail.
      const dodge = Math.min(255, (gray[i] * 255) / Math.max(1, 255 - wide[i]));
      const edge = Math.max(0, fine[i] - gray[i] + (wide[i] - fine[i]) * 0.15);
      let v = dodge - edge * 3;
      v = (v - 150) * 2.4 + 150; // clean white paper, solid ink
      v = Math.max(0, Math.min(255, v));
      const o = i * 4;
      d[o] = d[o + 1] = d[o + 2] = v < 110 ? 26 : v > 215 ? 255 : v;
      d[o + 3] = 255;
    }
    x.putImageData(frame, 0, 0);
    return toBlob(c, "image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}
