---
name: nazori-kun
description: Use AI Tracer Nazori-kun (AIトレーサー なぞり君) to trace an existing illustration, recover flat colors, preview the inking and coloring replay, choose a PNG, PSD, SVG or JSON export, or process a local PNG with the app's MCP server.
---

# AI Tracer Nazori-kun

Use the [web app](https://furuyan1234.github.io/ai-tracer-nazori-kun/) for interactive tracing, palettes, and replay. Use the [official source and manual](https://github.com/FURUYAN1234/ai-tracer-nazori-kun) for local installation and MCP setup. Choose Japanese or English from the header. The tracing engine processes supplied pixels locally and needs no inference API or API key.

## Choose the output

- Choose PNG to share the finished pixels, SVG (outlines) to edit traced shapes, or SVG (variable width) to bend fitted strokes and adjust their widths in Inkscape. The variable-width export places vector lines above a hidden original raster. Palette A or B also includes vector fills between them. Name the layers in the order the editor will show them. Lettering and balloons stay in the illustration.
- Verify width editing on an isolated stroke in Inkscape. Intersections and broad ink shapes use outline nodes. A flattened source supplies an estimate of the visible width.

- Use the browser for PNG, JPEG, or WebP input, pen and palette editing, playback, layered PSDs, and original-size processing. Trace the image and compare the result with the original before exporting.
- In **Image preview / 画像プレビュー**, choose **PSD (raster ink) / PSD（ラスターのペン線）** for separate pixel layers or **PSD (vector ink) / PSD（ベクターのペン線）** to edit ink contours in Photoshop. A raster PSD of the line art starts on white paper. Show the Color fills folder to reveal recovered colors. For touch-ups, save the chosen palette and add a new layer below the ink in your editor.
- Use SVG for editable paths, coordinate JSON for geometry and replay order, project JSON to reopen the whole project, and WebM for playback in a supported browser. Coordinate JSON cannot reopen a project.
- The browser preview has a maximum 1,600 px long edge. For larger artwork, select **Original size / 元寸** when offered. If the original exceeds the 16 million pixel limit or the contour or color complexity limit, use **Preview size / プレビュー寸法** and state the dimensions delivered.

Choose PNG for final pixels, **SVG (outlines)** to edit the silhouette, and **SVG (variable width)** to move, bend or change the local width of a fitted stroke in Inkscape. All three are local exports. Color and line layers in the variable-width file can be edited separately.

## Use local MCP for a PNG

For a pressure-like variable-width SVG, set `includeLayeredSvg: true`. Check the additional `trace-layers.svg` alongside the existing `trace.svg`.

1. Confirm the requested source file and the designated workspace. Use an existing authorized session if available. For a new local stdio session, configure the MCP client to run `node mcp.cjs --workspace "<absolute workspace path>"` from the extracted app. The Windows launcher also shows an authenticated loopback HTTP endpoint and the connection file. Keep its bearer token local.
2. Inspect the exposed tool schema, then call `nazori_trace_png` with a workspace-relative `input` path. Use an 8-bit non-interlaced PNG with each side at most 1,600 px. The pen values are `g`, `fine`, `brush`, and `original`. Defaults are `g`, strength `100`, and threshold `180`. Adjust the threshold based on visible lines in a monochrome source.
3. Resolve the returned paths inside the workspace and verify the PNG, PSD, SVG, and coordinate JSON files. Check that the preview dimensions and expected line and color content match the request. Interactive palette variants, recording, and the visual save menu use the browser. Confirm the actual output before reporting success.

## Check the result

Compare line continuity and color grouping against the source. Light lines and similar colors may merge or disappear. If the input exceeds MCP limits, use the browser or discuss an acceptable resize before creating a derivative. Preserve the source file and keep results local unless the user directs you to publish or transfer them.
