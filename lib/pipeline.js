import { HttpError } from "./errors";
import { hexToRgb, parseOptions, rgbToHex, safeName } from "./params";
import { decodeImage, renderComposite, renderLayer, segment } from "./segment";

const MAX_BYTES = 15 * 1024 * 1024;

/** Shared by both API routes: parse the upload, split it into layers, apply colour overrides. */
export async function processRequest(req) {
  const fd = await req.formData();
  const file = fd.get("image");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
    throw new HttpError(400, "Choose an image first.");
  }
  if (file.size > MAX_BYTES) throw new HttpError(413, "Image is too large (max 15 MB).");

  const opts = parseOptions(fd);
  const img = await decodeImage(Buffer.from(await file.arrayBuffer()), opts.size);
  const seg = segment(img, opts);

  const layers = seg.palette.map((p, i) => {
    const rgb = opts.colors[i] ? hexToRgb(opts.colors[i]) : p.rgb;
    return {
      rgb,
      hex: rgbToHex(rgb),
      coverage: seg.coverage[i],
      enabled: opts.enabled[i] !== false,
    };
  });

  return { seg, opts, layers, name: safeName(file.name) };
}

export { renderComposite, renderLayer };
