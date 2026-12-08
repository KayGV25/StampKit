import sharp from "sharp";
import { HttpError } from "./errors";

const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp", "gif", "avif", "tiff"]);
const MAX_INPUT_PIXELS = 50_000_000;

/* ---------- decoding ---------- */

export async function decodeImage(buffer, size) {
  let meta;
  try {
    meta = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  } catch {
    throw new HttpError(400, "That file is not an image we can read.");
  }
  // SVG is rejected on purpose: it can reference external resources.
  if (!ALLOWED_FORMATS.has(meta.format)) {
    throw new HttpError(415, "Use a PNG, JPG, WebP, GIF, AVIF or TIFF image.");
  }
  const { data, info } = await sharp(buffer, { limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { rgba: data, width: info.width, height: info.height };
}

/* ---------- colour space ---------- */

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

function toLab(rgba, px) {
  const lab = new Float32Array(px * 3);
  for (let i = 0; i < px; i++) {
    const r = LIN[rgba[i * 4]];
    const g = LIN[rgba[i * 4 + 1]];
    const b = LIN[rgba[i * 4 + 2]];
    const fx = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
    const fy = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
    const fz = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
    lab[i * 3] = 116 * fy - 16;
    lab[i * 3 + 1] = 500 * (fx - fy);
    lab[i * 3 + 2] = 200 * (fy - fz);
  }
  return lab;
}

/* ---------- k-means (seeded, so the same image always gives the same layers) ---------- */

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nearest(P, i, C, k) {
  const a = P[i * 3];
  const b = P[i * 3 + 1];
  const c = P[i * 3 + 2];
  let best = 0;
  let bd = Infinity;
  for (let j = 0; j < k; j++) {
    const dx = a - C[j * 3];
    const dy = b - C[j * 3 + 1];
    const dz = c - C[j * 3 + 2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bd) {
      bd = d;
      best = j;
    }
  }
  return best;
}

function kmeans(P, n, kWanted, iters) {
  const rnd = mulberry32(7);
  let C = new Float32Array(kWanted * 3);
  let k = kWanted;
  const first = Math.floor(rnd() * n);
  C.set(P.subarray(first * 3, first * 3 + 3), 0);
  const d2 = new Float32Array(n).fill(Infinity);

  for (let c = 1; c < kWanted; c++) {
    const o = (c - 1) * 3;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const dx = P[i * 3] - C[o];
      const dy = P[i * 3 + 1] - C[o + 1];
      const dz = P[i * 3 + 2] - C[o + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < d2[i]) d2[i] = d;
      sum += d2[i];
    }
    if (sum === 0) {
      // Fewer distinct colours than requested layers.
      k = c;
      C = C.slice(0, k * 3);
      break;
    }
    let r = rnd() * sum;
    let idx = n - 1;
    for (let i = 0; i < n; i++) {
      r -= d2[i];
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    C.set(P.subarray(idx * 3, idx * 3 + 3), c * 3);
  }

  const sums = new Float64Array(k * 3);
  const cn = new Uint32Array(k);
  for (let it = 0; it < iters; it++) {
    sums.fill(0);
    cn.fill(0);
    for (let i = 0; i < n; i++) {
      const b = nearest(P, i, C, k);
      cn[b]++;
      sums[b * 3] += P[i * 3];
      sums[b * 3 + 1] += P[i * 3 + 1];
      sums[b * 3 + 2] += P[i * 3 + 2];
    }
    let moved = 0;
    for (let c = 0; c < k; c++) {
      if (!cn[c]) continue;
      for (let j = 0; j < 3; j++) {
        const v = sums[c * 3 + j] / cn[c];
        moved += Math.abs(v - C[c * 3 + j]);
        C[c * 3 + j] = v;
      }
    }
    if (moved < 0.01) break;
  }
  return { C, k };
}

/* ---------- clean-up filters ---------- */

function majority(src, w, h, K) {
  const dst = new Uint8Array(src.length);
  const cnt = new Uint16Array(K);
  const nb = new Uint8Array(9);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(w - 1, x + 1);
      let n = 0;
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const l = src[yy * w + xx];
          nb[n++] = l;
          cnt[l]++;
        }
      }
      const cur = src[y * w + x];
      let best = cur;
      let bc = cnt[cur];
      for (let i = 0; i < n; i++) {
        const l = nb[i];
        if (cnt[l] > bc) {
          bc = cnt[l];
          best = l;
        }
      }
      for (let i = 0; i < n; i++) cnt[nb[i]] = 0;
      dst[y * w + x] = best;
    }
  }
  return dst;
}

/** Merges connected blobs smaller than minArea into their most common neighbour. */
function removeSpecks(L, w, h, minArea, K) {
  if (minArea <= 1) return;
  const n = w * h;
  const seen = new Uint8Array(n);
  const q = new Int32Array(n);
  const cnt = new Uint32Array(K);
  let base = 0;

  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    const lab = L[s];
    let head = base;
    let tail = base;
    q[tail++] = s;
    seen[s] = 1;
    cnt.fill(0);

    while (head < tail) {
      const p = q[head++];
      const x = p % w;
      const y = (p - x) / w;
      let r;
      if (x > 0) {
        r = p - 1;
        if (L[r] === lab) {
          if (!seen[r]) { seen[r] = 1; q[tail++] = r; }
        } else cnt[L[r]]++;
      }
      if (x < w - 1) {
        r = p + 1;
        if (L[r] === lab) {
          if (!seen[r]) { seen[r] = 1; q[tail++] = r; }
        } else cnt[L[r]]++;
      }
      if (y > 0) {
        r = p - w;
        if (L[r] === lab) {
          if (!seen[r]) { seen[r] = 1; q[tail++] = r; }
        } else cnt[L[r]]++;
      }
      if (y < h - 1) {
        r = p + w;
        if (L[r] === lab) {
          if (!seen[r]) { seen[r] = 1; q[tail++] = r; }
        } else cnt[L[r]]++;
      }
    }

    if (tail - base < minArea) {
      let best = -1;
      let bc = 0;
      for (let l = 0; l < K; l++) {
        if (cnt[l] > bc) {
          bc = cnt[l];
          best = l;
        }
      }
      if (best >= 0) for (let i = base; i < tail; i++) L[q[i]] = best;
    }
    base = tail;
  }
}

/* ---------- main entry ---------- */

/**
 * Splits an image into up to `layers` single-colour layers.
 * labels: 0 = paper (no ink), 1..N = layer number, lightest colour first.
 */
export function segment({ rgba, width: w, height: h }, o) {
  const px = w * h;
  const thr = o.paper ? o.paperThreshold : 256;
  const ink = new Uint8Array(px);
  let inkCount = 0;
  for (let i = 0; i < px; i++) {
    if (rgba[i * 4 + 3] < 128) continue;
    if (rgba[i * 4] >= thr && rgba[i * 4 + 1] >= thr && rgba[i * 4 + 2] >= thr) continue;
    ink[i] = 1;
    inkCount++;
  }

  let labels = new Uint8Array(px);
  if (!inkCount) return { labels, w, h, palette: [], coverage: [] };

  const lab = toLab(rgba, px);
  const step = Math.max(1, Math.floor(inkCount / 30000));
  const sample = new Float32Array(Math.ceil(inkCount / step) * 3);
  let n = 0;
  let seenInk = 0;
  for (let i = 0; i < px; i++) {
    if (!ink[i]) continue;
    if (seenInk++ % step === 0) {
      sample[n * 3] = lab[i * 3];
      sample[n * 3 + 1] = lab[i * 3 + 1];
      sample[n * 3 + 2] = lab[i * 3 + 2];
      n++;
    }
  }

  const { C, k } = kmeans(sample, n, Math.min(o.layers, n), 12);

  const raw = new Uint8Array(px);
  const sums = new Float64Array(k * 3);
  const cn = new Uint32Array(k);
  for (let i = 0; i < px; i++) {
    if (!ink[i]) continue;
    const b = nearest(lab, i, C, k);
    raw[i] = b + 1;
    cn[b]++;
    sums[b * 3] += rgba[i * 4];
    sums[b * 3 + 1] += rgba[i * 4 + 1];
    sums[b * 3 + 2] += rgba[i * 4 + 2];
  }

  // Drop empty clusters, then order lightest -> darkest (print light colours first).
  const kept = [];
  for (let c = 0; c < k; c++) {
    if (!cn[c]) continue;
    const rgb = [0, 1, 2].map((j) => Math.round(sums[c * 3 + j] / cn[c]));
    kept.push({ c, rgb, luma: 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2] });
  }
  kept.sort((a, b) => b.luma - a.luma);
  const remap = new Uint8Array(k + 1);
  kept.forEach((e, idx) => {
    remap[e.c + 1] = idx + 1;
  });
  for (let i = 0; i < px; i++) if (raw[i]) labels[i] = remap[raw[i]];

  const K = kept.length + 1;
  for (let p = 0; p < o.smooth; p++) labels = majority(labels, w, h, K);
  removeSpecks(labels, w, h, o.minBlob, K);

  const counts = new Uint32Array(K);
  for (let i = 0; i < px; i++) counts[labels[i]]++;

  return {
    labels,
    w,
    h,
    palette: kept.map((e) => ({ rgb: e.rgb })),
    coverage: kept.map((_, i) => counts[i + 1] / px),
  };
}

/* ---------- rendering ---------- */

function marksSvg(W, H, m, color) {
  const r = m * 0.22;
  const L = m * 0.4;
  const sw = Math.max(1, m * 0.035);
  const pts = [
    [m / 2, m / 2],
    [W - m / 2, m / 2],
    [m / 2, H - m / 2],
    [W - m / 2, H - m / 2],
  ];
  const body = pts
    .map(
      ([x, y]) =>
        `<circle cx="${x}" cy="${y}" r="${r}"/><path d="M${x - L} ${y}H${x + L}M${x} ${y - L}V${y + L}"/>`,
    )
    .join("");
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      `<g stroke="${color}" stroke-width="${sw}" fill="none">${body}</g></svg>`,
  );
}

/** One layer as a PNG. Every layer gets identical margins and registration marks. */
export async function renderLayer(seg, index, o, rgb) {
  const { labels, w, h } = seg;
  const id = index + 1;
  const ink = o.style === "color" ? rgb : [0, 0, 0];
  const bg = o.style === "mask" ? [255, 255, 255, 255] : [0, 0, 0, 0];

  const buf = Buffer.alloc(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    const o4 = p * 4;
    if (labels[p] === id) {
      buf[o4] = ink[0];
      buf[o4 + 1] = ink[1];
      buf[o4 + 2] = ink[2];
      buf[o4 + 3] = 255;
    } else {
      buf[o4] = bg[0];
      buf[o4 + 1] = bg[1];
      buf[o4 + 2] = bg[2];
      buf[o4 + 3] = bg[3];
    }
  }

  let out = await sharp(buf, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();

  if (o.marks) {
    const m = Math.round(Math.max(w, h) * 0.05);
    const W = w + 2 * m;
    const H = h + 2 * m;
    const hex = "#" + ink.map((v) => v.toString(16).padStart(2, "0")).join("");
    out = await sharp(out)
      .extend({
        top: m,
        bottom: m,
        left: m,
        right: m,
        background: { r: bg[0], g: bg[1], b: bg[2], alpha: bg[3] / 255 },
      })
      .png()
      .toBuffer();
    out = await sharp(out)
      .composite([{ input: marksSvg(W, H, m, hex) }])
      .png()
      .toBuffer();
  }

  let img = sharp(out);
  if (o.mirror) img = img.flop();
  return img.png({ palette: true }).toBuffer();
}

/** What the stack of enabled layers looks like when printed on white paper. */
export async function renderComposite(seg, rgbs, enabled) {
  const { labels, w, h } = seg;
  const buf = Buffer.alloc(w * h * 3, 255);
  for (let p = 0; p < w * h; p++) {
    const id = labels[p];
    if (!id || enabled[id - 1] === false) continue;
    const c = rgbs[id - 1];
    buf[p * 3] = c[0];
    buf[p * 3 + 1] = c[1];
    buf[p * 3 + 2] = c[2];
  }
  return sharp(buf, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}
