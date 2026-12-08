export const MAX_LAYERS = 12;
export const STYLES = ["mask", "color", "black-alpha"];

const HEX = /^#[0-9a-f]{6}$/i;

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function parseJsonArray(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.slice(0, MAX_LAYERS) : [];
  } catch {
    return [];
  }
}

/** Reads and clamps every option from a multipart form; never trusts the client. */
export function parseOptions(fd) {
  const style = String(fd.get("style") || "mask");
  return {
    layers: clampInt(fd.get("layers"), 1, MAX_LAYERS, 4),
    smooth: clampInt(fd.get("smooth"), 0, 6, 1),
    minBlob: clampInt(fd.get("minBlob"), 0, 500, 30),
    paper: fd.get("paper") !== "false",
    paperThreshold: clampInt(fd.get("paperThreshold"), 150, 255, 235),
    size: clampInt(fd.get("size"), 300, 2400, 900),
    style: STYLES.includes(style) ? style : "mask",
    mirror: fd.get("mirror") === "true",
    marks: fd.get("marks") !== "false",
    colors: parseJsonArray(fd.get("colors")).map((c) =>
      typeof c === "string" && HEX.test(c) ? c.toLowerCase() : null,
    ),
    enabled: parseJsonArray(fd.get("enabled")).map((v) => v !== false),
  };
}

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

export function safeName(name) {
  const base = String(name || "stamp").replace(/\.[^.]+$/, "");
  return base.replace(/[^\w-]+/g, "_").slice(0, 60) || "stamp";
}
