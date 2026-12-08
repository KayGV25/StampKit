"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULTS = {
  layers: 4,
  smooth: 1,
  minBlob: 30,
  paper: true,
  paperThreshold: 235,
  size: 900,
  style: "mask",
  mirror: false,
  marks: true,
};

// Changing these re-splits the colours, so manual colour edits no longer apply.
const RESPLIT_KEYS = ["layers", "paper", "paperThreshold", "size"];

function buildForm(file, opts, colors, enabled) {
  const fd = new FormData();
  fd.append("image", file);
  for (const [k, v] of Object.entries(opts)) fd.append(k, String(v));
  fd.append("colors", JSON.stringify(colors));
  fd.append("enabled", JSON.stringify(enabled));
  return fd;
}

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function makeSample() {
  return new Promise((resolve) => {
    const c = document.createElement("canvas");
    c.width = 720;
    c.height = 540;
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, 720, 540);
    g.save();
    g.beginPath();
    g.arc(360, 270, 240, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = "#8fd0f0";
    g.fillRect(0, 0, 720, 540);
    g.fillStyle = "#ffc933";
    g.beginPath();
    g.arc(520, 170, 55, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#4aa563";
    g.beginPath();
    g.ellipse(250, 470, 330, 140, 0, Math.PI, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(560, 480, 260, 110, 0, Math.PI, Math.PI * 2);
    g.fillStyle = "#2f7d4a";
    g.fill();
    g.restore();
    g.fillStyle = "#b5753a";
    g.fillRect(270, 270, 160, 120);
    g.fillStyle = "#d8453a";
    g.beginPath();
    g.moveTo(250, 275);
    g.lineTo(350, 190);
    g.lineTo(450, 275);
    g.closePath();
    g.fill();
    g.fillStyle = "#5a3a1c";
    g.fillRect(335, 320, 32, 70);
    g.fillStyle = "#fff";
    g.fillRect(385, 295, 30, 30);
    g.strokeStyle = "#1c2340";
    g.lineWidth = 7;
    g.lineJoin = "round";
    g.strokeRect(270, 275, 160, 115);
    g.strokeRect(335, 320, 32, 70);
    g.strokeRect(385, 295, 30, 30);
    g.beginPath();
    g.moveTo(250, 275);
    g.lineTo(350, 190);
    g.lineTo(450, 275);
    g.closePath();
    g.stroke();
    g.beginPath();
    g.arc(360, 270, 240, 0, Math.PI * 2);
    g.stroke();
    c.toBlob((b) => resolve(new File([b], "sample.png", { type: "image/png" })), "image/png");
  });
}

function Field({ label, value, children, hint }) {
  return (
    <label className="block">
      <span className="flex items-baseline justify-between text-sm font-medium text-stone-700">
        {label}
        {value !== undefined && <span className="font-mono text-xs text-stone-500">{value}</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
    </label>
  );
}

function Check({ label, hint, checked, onChange }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-stone-900"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>
        <span className="font-medium text-stone-700">{label}</span>
        {hint && <span className="block text-xs text-stone-500">{hint}</span>}
      </span>
    </label>
  );
}

export default function Page() {
  const [file, setFile] = useState(null);
  const [originalUrl, setOriginalUrl] = useState(null);
  const [opts, setOpts] = useState(DEFAULTS);
  const [colors, setColors] = useState([]);
  const [enabled, setEnabled] = useState([]);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [error, setError] = useState(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);

  const baseName = file ? file.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_") : "stamp";

  const chooseFile = useCallback((f) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setError("Please choose an image file.");
      return;
    }
    setError(null);
    setColors([]);
    setEnabled([]);
    setResult(null);
    setFile(f);
  }, []);

  const setOpt = (key, value) => {
    setOpts((o) => ({ ...o, [key]: value }));
    if (RESPLIT_KEYS.includes(key)) {
      setColors([]);
      setEnabled([]);
    }
  };

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setOriginalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Re-run the backend whenever the image or any setting changes (debounced).
  useEffect(() => {
    if (!file) return;
    const ac = new AbortController();
    const timer = setTimeout(async () => {
      setBusy(true);
      setError(null);
      try {
        const res = await fetch("/api/layers", {
          method: "POST",
          body: buildForm(file, opts, colors, enabled),
          signal: ac.signal,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Something went wrong.");
        setResult(data);
      } catch (e) {
        if (e.name !== "AbortError") setError(e.message);
      } finally {
        if (!ac.signal.aborted) setBusy(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      ac.abort();
    };
  }, [file, opts, colors, enabled]);

  async function downloadKit() {
    setZipping(true);
    setError(null);
    try {
      const res = await fetch("/api/kit", {
        method: "POST",
        body: buildForm(file, opts, colors, enabled),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Could not build the kit.");
      }
      saveBlob(await res.blob(), `${baseName}_stamp-kit.zip`);
    } catch (e) {
      setError(e.message);
    } finally {
      setZipping(false);
    }
  }

  const setColorAt = (i, hex) =>
    setColors((c) => {
      const next = [...c];
      next[i] = hex;
      return next;
    });
  const setEnabledAt = (i, on) =>
    setEnabled((e) => {
      const next = [...e];
      next[i] = on;
      return next;
    });

  const layerCount = result?.layers.length ?? 0;
  const activeCount = result?.layers.filter((l) => l.enabled).length ?? 0;

  return (
    <div
      className="mx-auto max-w-7xl px-4 py-8 sm:px-6"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        chooseFile(e.dataTransfer.files?.[0]);
      }}
    >
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">Stamp layer kit</h1>
        <p className="mt-1 max-w-2xl text-stone-600">
          Drop in an image and it is split into single-colour layers, one per stamp. Choose how
          many layers you want, then download the kit.
        </p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[320px_1fr]">
        {/* Controls */}
        <aside className="space-y-5 lg:sticky lg:top-6 lg:self-start">
          <div
            className={`rounded-xl border-2 border-dashed p-5 text-center transition ${
              dragging ? "border-stone-900 bg-stone-100" : "border-stone-300 bg-white"
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/tiff"
              className="hidden"
              onChange={(e) => {
                chooseFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <p className="text-sm text-stone-600">
              {file ? file.name : "Drag an image here"}
            </p>
            <div className="mt-3 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="rounded-lg bg-stone-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-stone-700"
              >
                {file ? "Change image" : "Choose image"}
              </button>
              <button
                type="button"
                onClick={async () => chooseFile(await makeSample())}
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-100"
              >
                Try a sample
              </button>
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-stone-200 bg-white p-5">
            <Field label="Number of layers" value={opts.layers}>
              <input
                type="range"
                min={1}
                max={12}
                value={opts.layers}
                onChange={(e) => setOpt("layers", +e.target.value)}
                className="mt-1 w-full accent-stone-900"
              />
            </Field>
            <Field
              label="Smooth edges"
              value={opts.smooth}
              hint="Rounds jagged edges so shapes are easier to carve."
            >
              <input
                type="range"
                min={0}
                max={6}
                value={opts.smooth}
                onChange={(e) => setOpt("smooth", +e.target.value)}
                className="mt-1 w-full accent-stone-900"
              />
            </Field>
            <Field
              label="Remove specks"
              value={`${opts.minBlob}px`}
              hint="Blobs smaller than this are merged into their neighbour."
            >
              <input
                type="range"
                min={0}
                max={300}
                step={5}
                value={opts.minBlob}
                onChange={(e) => setOpt("minBlob", +e.target.value)}
                className="mt-1 w-full accent-stone-900"
              />
            </Field>
            <Check
              label="Near-white is blank paper"
              hint="No ink is used there. Transparent areas are always blank."
              checked={opts.paper}
              onChange={(v) => setOpt("paper", v)}
            />
            <Field label="Paper threshold" value={opts.paperThreshold}>
              <input
                type="range"
                min={150}
                max={255}
                disabled={!opts.paper}
                value={opts.paperThreshold}
                onChange={(e) => setOpt("paperThreshold", +e.target.value)}
                className="mt-1 w-full accent-stone-900 disabled:opacity-40"
              />
            </Field>
          </div>

          <div className="space-y-4 rounded-xl border border-stone-200 bg-white p-5">
            <Field label="Layer image style">
              <select
                value={opts.style}
                onChange={(e) => setOpt("style", e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm"
              >
                <option value="mask">Black on white (carving template)</option>
                <option value="color">Layer colour on transparent</option>
                <option value="black-alpha">Black on transparent</option>
              </select>
            </Field>
            <Field label="Resolution (longest side)">
              <select
                value={opts.size}
                onChange={(e) => setOpt("size", +e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm"
              >
                {[600, 900, 1200, 1800, 2400].map((s) => (
                  <option key={s} value={s}>
                    {s}px
                  </option>
                ))}
              </select>
            </Field>
            <Check
              label="Registration marks"
              hint="Corner marks on every layer so the colours line up."
              checked={opts.marks}
              onChange={(v) => setOpt("marks", v)}
            />
            <Check
              label="Mirror layers"
              hint="Flip left to right, for carving the shape exactly as shown."
              checked={opts.mirror}
              onChange={(v) => setOpt("mirror", v)}
            />
          </div>

          <button
            type="button"
            disabled={!result || zipping || activeCount === 0}
            onClick={downloadKit}
            className="w-full rounded-xl bg-stone-900 px-4 py-3 text-sm font-semibold text-white hover:bg-stone-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {zipping ? "Building kit…" : `Download kit (${activeCount} layers, ZIP)`}
          </button>
        </aside>

        {/* Results */}
        <section className="min-w-0 space-y-6">
          {error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {error}
            </p>
          )}

          {!file && (
            <div className="grid min-h-80 place-items-center rounded-xl border border-stone-200 bg-white p-8 text-center text-stone-500">
              <p>Your layers will appear here.</p>
            </div>
          )}

          {file && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <figure className="rounded-xl border border-stone-200 bg-white p-3">
                  <figcaption className="mb-2 text-xs font-medium uppercase tracking-wide text-stone-500">
                    Original
                  </figcaption>
                  {originalUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={originalUrl} alt="Original" className="mx-auto max-h-96 w-auto" />
                  )}
                </figure>
                <figure
                  className={`rounded-xl border border-stone-200 bg-white p-3 transition-opacity ${
                    busy ? "opacity-50" : ""
                  }`}
                >
                  <figcaption className="mb-2 flex items-center justify-between text-xs font-medium uppercase tracking-wide text-stone-500">
                    Stamped result
                    {busy && <span className="normal-case tracking-normal">Working…</span>}
                  </figcaption>
                  {result ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={result.preview} alt="Stacked layers" className="mx-auto max-h-96 w-auto" />
                  ) : (
                    <div className="grid h-48 place-items-center text-sm text-stone-400">
                      Splitting colours…
                    </div>
                  )}
                </figure>
              </div>

              {result && layerCount === 0 && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  No ink found. Lower the paper threshold or turn off “Near-white is blank paper”.
                </p>
              )}

              {result && layerCount > 0 && (
                <div>
                  <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-lg font-semibold">Layers</h2>
                    <p className="text-sm text-stone-500">
                      Stamp in this order, lightest first.
                      {layerCount < opts.layers &&
                        ` Only ${layerCount} distinct colours were found.`}
                    </p>
                  </div>
                  <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {result.layers.map((layer, i) => (
                      <li
                        key={i}
                        className={`rounded-xl border border-stone-200 bg-white p-3 ${
                          layer.enabled ? "" : "opacity-50"
                        }`}
                      >
                        <div className="flex h-56 items-center justify-center rounded-lg bg-stone-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={layer.image}
                            alt={`Layer ${i + 1}`}
                            className="checker max-h-full max-w-full"
                          />
                        </div>
                        <div className="mt-3 flex items-center gap-2">
                          <input
                            type="color"
                            aria-label={`Colour of layer ${i + 1}`}
                            value={layer.hex}
                            onChange={(e) => setColorAt(i, e.target.value)}
                            className="size-8 cursor-pointer rounded border border-stone-300 bg-transparent p-0"
                          />
                          <div className="min-w-0 flex-1 text-sm">
                            <p className="font-medium">Layer {i + 1}</p>
                            <p className="font-mono text-xs text-stone-500">
                              {layer.hex} · {(layer.coverage * 100).toFixed(1)}%
                            </p>
                          </div>
                          <label className="flex items-center gap-1 text-xs text-stone-600">
                            <input
                              type="checkbox"
                              className="size-4 accent-stone-900"
                              checked={layer.enabled}
                              onChange={(e) => setEnabledAt(i, e.target.checked)}
                            />
                            Include
                          </label>
                          <a
                            href={layer.image}
                            download={`${baseName}_layer${String(i + 1).padStart(2, "0")}_${layer.hex.slice(1)}.png`}
                            className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium hover:bg-stone-100"
                          >
                            PNG
                          </a>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
