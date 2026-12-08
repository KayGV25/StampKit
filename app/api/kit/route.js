import { zipSync, strToU8 } from "fflate";
import { errorResponse } from "@/lib/errors";
import { processRequest, renderComposite, renderLayer } from "@/lib/pipeline";

export const runtime = "nodejs";

const pad = (n) => String(n).padStart(2, "0");

export async function POST(req) {
  try {
    const { seg, opts, layers, name } = await processRequest(req);

    const files = {};
    const lines = [];
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i];
      if (!l.enabled) continue;
      const file = `${name}_layer${pad(i + 1)}_${l.hex.slice(1)}.png`;
      files[file] = [new Uint8Array(await renderLayer(seg, i, opts, l.rgb)), { level: 0 }];
      lines.push(
        `${i + 1}. ${file}  ink ${l.hex}  covers ${(l.coverage * 100).toFixed(1)}% of the image`,
      );
    }

    files[`${name}_preview.png`] = [
      new Uint8Array(
        await renderComposite(
          seg,
          layers.map((l) => l.rgb),
          layers.map((l) => l.enabled),
        ),
      ),
      { level: 0 },
    ];

    files["README.txt"] = strToU8(
      [
        "Stamp layer kit",
        "",
        "Stamp the layers in this order (lightest colour first):",
        ...lines,
        "",
        `Layer images: ${opts.style}${opts.mirror ? ", mirrored" : ""}${opts.marks ? ", with registration marks" : ""}.`,
        "Line the registration marks up on every layer so the colours stay aligned.",
      ].join("\n"),
    );

    const zip = zipSync(files);
    return new Response(zip, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${name}_stamp-kit.zip"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}
