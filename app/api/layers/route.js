import { errorResponse } from "@/lib/errors";
import { processRequest, renderComposite, renderLayer } from "@/lib/pipeline";

export const runtime = "nodejs";

const dataUrl = (png) => `data:image/png;base64,${png.toString("base64")}`;

export async function POST(req) {
  try {
    const { seg, opts, layers } = await processRequest(req);

    const images = await Promise.all(layers.map((l, i) => renderLayer(seg, i, opts, l.rgb)));
    const preview = await renderComposite(
      seg,
      layers.map((l) => l.rgb),
      layers.map((l) => l.enabled),
    );

    return Response.json({
      width: seg.w,
      height: seg.h,
      preview: dataUrl(preview),
      layers: layers.map((l, i) => ({
        hex: l.hex,
        coverage: l.coverage,
        enabled: l.enabled,
        image: dataUrl(images[i]),
      })),
    });
  } catch (err) {
    return errorResponse(err);
  }
}
