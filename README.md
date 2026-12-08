# Stamp layer kit

Upload an image, choose how many layers you want, and download a kit of
single-colour layer images for multi-colour stamps (stamp rally).

Next.js (App Router) serves the UI and the API. Tailwind CSS v4 styles it.

## Run

```bash
npm install
npm run dev      # http://localhost:3000
npm run build && npm start   # production
```

## How it works

- `app/page.js`: upload, settings, layer previews (client component).
- `app/api/layers/route.js`: splits the image into layers, returns previews as PNG data URLs.
- `app/api/kit/route.js`: builds the ZIP (layer PNGs, stacked preview, README).
- `lib/segment.js`: colour splitting. Lab k-means (seeded, so results are repeatable),
  majority-filter smoothing, small-blob removal. Layers are numbered lightest to darkest.
- `lib/params.js`: validates and clamps every option from the client.

## Notes

- Accepts PNG, JPG, WebP, GIF, AVIF, TIFF up to 15 MB. SVG is rejected on purpose.
- Images are processed in memory and never stored.
- No auth or rate limiting: run it on an internal network, or add both before wider exposure.
- `npm audit` reports a postcss advisory inside Next 15 (build-time only). The fix needs Next 16.
