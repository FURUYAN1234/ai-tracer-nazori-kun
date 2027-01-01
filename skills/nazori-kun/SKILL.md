---
name: nazori-kun
description: Use AI Tracer Nazori-kun (AIトレーサー なぞり君) to trace an illustration, recover flat colors, separate line, tone and shadow layers, preview replay, export PNG, PSD, SVG or JSON, save editable CLIP on Windows, or process a local PNG through MCP.
---

# AI Tracer Nazori-kun v1.3.1

Use the [web app](https://furuyan1234.github.io/ai-tracer-nazori-kun/) for interactive tracing, palettes, and replay. Use the [official source and manual](https://github.com/FURUYAN1234/ai-tracer-nazori-kun) for local installation and MCP setup. Choose Japanese or English from the header. The tracing engine processes supplied pixels locally and needs no inference API or API key.

## Choose the output

- Choose PNG to share the finished pixels, SVG (outlines) to edit traced shapes, or SVG (variable width) to bend fitted strokes and adjust their widths in Inkscape. The variable-width export places vector lines above a hidden original raster. Palette A or B also includes vector fills between them. Name the layers in the order the editor will show them. Lettering and balloons stay in the illustration.
- Verify width editing on an isolated stroke in Inkscape. Intersections and broad ink shapes use outline nodes. A flattened source supplies an estimate of the visible width.

- Use the browser for PNG, JPEG, or WebP input, pen and palette editing, playback, layered PSDs, and original-size processing. Trace the image and compare the result with the original before exporting.
- In **Image preview / 画像プレビュー**, choose **PSD (raster ink) / PSD（ラスターのペン線）** for separate pixel layers or **PSD (vector ink) / PSD（ベクターのペン線）** to edit ink contours in Photoshop. A raster PSD of the line art starts on white paper. Show the Color fills folder to reveal recovered colors. For touch-ups, save the chosen palette and add a new layer below the ink in your editor.
- Use SVG for editable paths, coordinate JSON for geometry and replay order, project JSON to reopen the whole project, and WebM for playback in a supported browser. Coordinate JSON cannot reopen a project.
- The browser preview has a maximum 1,600 px long edge. For larger artwork, select **Original size / 元寸** when offered. If the original exceeds the 16 million pixel limit or the contour or color complexity limit, use **Preview size / プレビュー寸法** and state the dimensions delivered.

Choose PNG for final pixels, **SVG (outlines)** to edit the silhouette, and **SVG (variable width)** to move, bend or change the local width of a fitted stroke in Inkscape. All three are local exports. Color and line layers in the variable-width file can be edited separately.

## Separate source layers in v1.0.0 and later

1. Open the original in **Image library / 画像一覧** and enable **Separate source layers / 元絵をレイヤー分解**. This works before tracing. It uses the source and reading threshold. Turn it off for custom pens and edited palettes.
2. Use **Preview layer / 表示する層** to inspect the estimated ink, solid black, dots, hatching, grayscale washes and uncertain details. For color art, check base colors, first and second shadows, highlights, colored lines and the blue shadow guide. Only detected groups appear. Shading and textures are estimates.
3. Check the composite against the original. The count over eight levels measures white-backed preview pixels that differ by more than eight in any RGB channel after raster recomposition. Zero does not establish correct classification, stroke continuity or an exact match after reopening a vector file. Original size recalculates at the source resolution.
4. Saving while viewing one layer still exports **all separated layers**. The source and shadow guide start hidden. SVG preserves editable outlines or supported width paths and embeds textured planes as PNG. PSD offers raster ink or a vector mask. Local Windows CLIP keeps editable pen strokes and residual raster ink. Reopen in the target editor, verify layer visibility and edit a copy.
5. For Windows CLIP export, hide the original and keep white paper visible in CLIP STUDIO PAINT. Inspect the vector ink alone for missing strokes and broken crossings. Restore the visible raster layers and check faded details and thickened edges at the same zoom. Move one line with the Object tool on a copy, save and reopen it to check that neighboring strokes stay in place.
5. This is a browser export option. The PNG MCP tool does not have a separation switch. Never report a normal palette export as a separated source.

## Organize layers by material or panel (v1.3.1)

In the image preview choose a layered format, select the panel layout and drag over the image in reading order. This works for PSD, variable-width SVG and Windows CLIP. For outline SVG, enable original-image separation first.

- Ask which layout the user wants: by material, by panel, or the previous layout.
- By material groups line art, solids and screentones, fills and shadows, and guides. Empty groups are omitted.
- By panel needs 1 to 12 rectangles for the panels. Use the panels the user specifies; there is no automatic panel detection. Content outside all rectangles goes to 「ページ共通」. Raster and outline lines are cut at panel edges; a fitted pen stroke crossing panels stays whole in 「ページ共通」. Where rectangles overlap, the smaller one takes the area.
- Open the saved file and check folder names, panel assignment and visibility before reporting success. Classification includes estimates.
- Do not assume the MCP tool offers these layouts; check the exposed tool schema.

## Save an editable CLIP document on Windows

1. Get the Windows source ZIP from the [official repository](https://github.com/FURUYAN1234/ai-tracer-nazori-kun) and extract the entire ZIP. Use v0.4.1 or later for automatic setup. Connect to the internet on the first launch and double-click `start_nazori.bat`. Wait for the launcher to open the local app at `http://127.0.0.1:8000/` by default. The launcher prepares missing Node.js and CLIP components under the current Windows user. From v0.4.2 it also checks installed Node.js and compatible CLIP runtimes prepared by Super FURU AI 4-koma System. Setup needs no separate installer, administrator access or setup command. Keep the launch window open while using the app. After setup, the installed components also work offline.
2. Trace the illustration in the local app. On **Palette A / 配色A**, **Palette B / 配色B**, or **Line art / 線画**, open **Save… / 保存…**. In **Image preview / 画像プレビュー**, select **CLIP STUDIO PAINT (.clip)** under **File format / 保存形式**, then select **Save / 保存**. Palette exports keep the selected fills visible. Line art opens on white paper with recovered color layers hidden. If the original-size export exceeds the processing limit, select **Preview size / プレビュー寸法** and report the delivered dimensions.
3. Verify the downloaded `.clip`. Look for **ペン線（ベクター）** (editable strokes), remaining raster ink, separate color fills when present, the hidden original, and paper. When CLIP STUDIO PAINT is available, open the file and use the Object tool to select a stroke or the Line Width tool to adjust it. Report the check actually performed.

Use the Windows local app's save menu for CLIP. If the option is absent, check that the browser is on the loopback address and that the current local version is running. If first setup was interrupted, reconnect and double-click the same batch again. Save any open project before replacing an earlier local session.

For scripted opening with the standard PAINT installation, use the source folder's `tools/open-clip-windows.ps1 -LiteralPath 'C:\Art\Drawing.clip'` with an existing copy on a local fixed drive. The helper normalizes Windows separators. Save the copy, reopen it, and confirm that the vector layer still allows selecting an individual stroke before continuing.

## Use local MCP for a PNG

For a pressure-like variable-width SVG, set `includeLayeredSvg: true`. Check the additional `trace-layers.svg` alongside the existing `trace.svg`.

1. Confirm the requested source file and the designated workspace. Use an existing authorized session if available. For a new local stdio session, configure the MCP client to run `node mcp.cjs --workspace "<absolute workspace path>"` from the extracted app. The Windows launcher also shows an authenticated loopback HTTP endpoint and the connection file. Keep its bearer token local.
2. Inspect the exposed tool schema, then call `nazori_trace_png` with a workspace-relative `input` path. Use an 8-bit non-interlaced PNG with each side at most 1,600 px. The pen values are `g`, `fine`, `brush`, and `original`. Defaults are `g`, strength `100`, and threshold `180`. Adjust the threshold based on visible lines in a monochrome source.
3. Resolve the returned paths inside the workspace and verify the PNG, PSD, SVG, and coordinate JSON files. Check that the preview dimensions and expected line and color content match the request. Interactive palette variants, recording, and the visual save menu use the browser. Confirm the actual output before reporting success.

## Check the result

Compare line continuity and color grouping against the source. Light lines and similar colors may merge or disappear. If the input exceeds MCP limits, use the browser or discuss an acceptable resize before creating a derivative. Preserve the source file and keep results local unless the user directs you to publish or transfer them.
