# AI Tracer Nazori-kun v0.4.2 Technical Report

December 6, 2026 · FURU

## Windows runtime setup in v0.4.2

On Windows, the batch reuses a compatible Node.js installation. It checks existing Python environments for CLIP export, including the one prepared by Super FURU AI 4-koma System. If required components are missing, setup prepares an isolated CPython runtime with pinned dependencies, including NumPy, SciPy, and scikit-image. It verifies downloaded files against SHA-256 values. The app opens after the CLIP export check. The runtime provisioned by Nazori-kun is stored under `%LOCALAPPDATA%\NazoriKun` and can be reused offline.

## Windows CLIP export in v0.4.0

The exporter separates narrow ink from broad solids and builds a graph on the thinned lines. It pairs branches at junctions by comparing tangents and widths several pixels away. When continuations score similarly, the branches remain separate. An ink area stays raster when repainting the candidate stroke would put too much ink outside its original shape. Accepted strokes retain local width and opacity.

The document stores editable vector strokes, remaining raster ink, separate color fills, a hidden original, and paper. Both preview and original-size exports retain palette assignments and visibility. The Windows loopback server writes the document on the same computer.

Across two bundled color examples and two monochrome examples, 58.1–80.0% of traced ink pixels moved to editable strokes. Reading those CLIP files back and rebuilding the binary ink with equivalent interpolation put 97.85–99.87% of the reconstructed ink pixels inside the reference ink. The figures describe the reconstructed masks generated from the saved files. Native CLIP STUDIO PAINT canvas rendering is a separate check.

## Curve fitting and verification

The exporter follows each closed boundary, preserving the winding of counters and holes. It resamples by arc length, preserves significant corners and fits curves to the remaining contour. Opaque adjacent fills overlap slightly to avoid rendering seams. The centreline and its radii are simplified together so width handles remain available where the mark changes.

The bundled kite-maker example was exported through the app and rendered at matching artwork coordinates in Chromium and Inkscape at 800%. Hair, the flag line and the goggles illustrate both smooth contours and surviving texture in small color patches. [Actual export comparison](assets/svg-contours-800.png)

## Editable SVG layers and stroke width

PNG saves pixels. Outline SVG preserves the silhouette of each stroke. Variable-width SVG additionally exposes fitted centrelines and widths for editing. All three run locally.

Palette export stacks the original raster, vector fills and vector lines from bottom to top. The line-art view includes the original and the lines. The original is initially hidden. Width estimates come from the traced pixels. No pen input history is required.

The exporter thins connected ink components and checks endpoints and junctions. For a simple open stroke it samples the width perpendicular to the fitted centreline and checks the area against the traced silhouette. The SVG stores both the standard outline and an Inkscape PowerStroke with editable widths. Rings, branches and broad shapes retain the traced outer and inner contours.

The built-in 1122 × 1402 color example was saved from the in-app browser and reopened in Inkscape 1.2.2. The outline and variable-width SVG exports rendered with identical pixels. The palette file had 34 fill paths and 129 width-editable strokes. Recoloring a fill and changing a width control each changed the expected part of the rendered image. For an editable centreline in CLIP STUDIO PAINT, export the visible ink alone as a transparent original-size PNG, then use Convert Layer to create a vector layer.

## Abstract

Nazori-kun reads a raster illustration as an underdrawing and replays inking and coloring in a browser. The result can be exported as a composite image, closed paths, or separate editable color layers. The browser processes the source locally and requires no API key.

AI assisted with implementation. The main tracing and original-color recovery use image-processing algorithms.

## Method

1. **Ink detection.** For monochrome sources, the detector uses luminance over white. For color sources, it combines darkness, chroma, and contrast on either side of a candidate line. This helps separate thin dark lines from broad dark fills.
2. **Ink reconstruction.** The program follows closed perimeters, including holes. Scanline intersections reconstruct the ink mask. A G-pen preset varies ink strength near exposed tips and thicker segments according to local ink coverage. Fine pen, brush pen, and an unstyled outline are also available.
3. **Timing and cursor.** The simulated pen follows the perimeter. Ink appears near the cursor as it passes and progresses toward the interior of broader shapes. The program builds a traversal from the visible raster geometry. The creator's historical pen path is unknown.
4. **Coloring.** For colored sources, representative colors and ink boundaries determine the color regions. The virtual brush reveals color in passes restricted to a color mask. Tracing monochrome input produces line art. A color original receives its own color layers, which can be adjusted individually.

## Exports and integration

The header switches between Japanese and English. The browser stores this preference, and switching preserves the loaded artwork, palette, replay position, and export selections. One PDF contains both manuals and links to the start of each language section. The standalone Nazori-kun skill covers export choices and local MCP.

The workspace and WebM replay use a preview with a long edge of at most 1,600 pixels and a common scale on both axes. For original-size export, a web worker decodes the original file and rebuilds geometry from its pixels. The preview palette and color edits are preserved by projecting markers and separators into the original coordinate space. Import accepts up to 32 million pixels. Original-size export accepts up to 16 million pixels, subject to contour and layer complexity limits.

The monitor uses the same contour vertices and brush-tip coordinates as the replay. It estimates ink width by counting contiguous ink pixels perpendicular to the current contour segment. During coloring it reports the active color, the total target pixels in its regions, and replay progress for both the active color and the painting phase.

PNG provides a composite. PSD contains transparent ink, separate layers for assigned colors, and paper. SVG stores editable pen perimeters and color shapes. Coordinate JSON uses source pixels with a top-left origin. WebM records the replay. Project JSON retains originals, pen settings, color assignments, boundary edits, and speed settings.

The local MCP server supports standard input and output and authenticated Streamable HTTP through the Windows launcher. It accepts PNGs from a designated workspace and writes PNG, PSD, SVG, and coordinate JSON to a new directory under that workspace. The Windows batch launcher checks the official GitHub release and verifies files against the commit referenced by its tag before installing them. If the update fails, it uses a working version. The HTTP listener binds to 127.0.0.1 and requires a token generated at launch for MCP requests.

### Raster PSD from Image preview

In v0.3.1, Image preview offers raster and vector ink PSDs. A raster PSD from Palette A or B places separate color fills between ink and paper and preserves the selected palette and each fill's visibility. A raster PSD from the line-art view opens as ink on white paper. For color artwork, the Color fills folder is present with its visibility disabled. Monochrome exports omit the empty folder.

Original-size and preview-size exports share the folder builder. Export visibility is recorded in the PSD while the project retains its source, palette, and history. Users can add painting layers in the editor. Through v0.3.0, two dedicated buttons added a transparent working layer automatically.

Browser export and binary readback of the built-in Kite maker found 34 color layers retained in the hidden folder and a grayscale line-art composite. A 1361×1700 test input exported at original size with Palette B and retained the hidden state of one individual fill.

### Vector ink and grouped fills in PSD

The v0.3.0 PSD with separate color fills and vector ink stores closed cubic paths derived from the ink at the selected output size as a Photoshop shape. Users can move the nodes of that silhouette. The named Color fills folder contains separate raster layers for Palette A or B and retains per-layer visibility. The matching original raster is hidden for comparison, with paper at the bottom. Monochrome tracing omits the color fills.

In variable-width SVG, named colour paths sit in the Fills (vector) group and can be selected independently. For centreline and width control, use the separate variable-width SVG. The MCP option `includeVectorPsd: true` adds `trace-vector-pen.psd`. Tracing, contour fitting, and layer construction run locally.

## Verification and limitations

The Chromium app was exercised at G-pen strength 100 with a detailed fine-line clock restorer and a full-color kite maker. The kite maker opens by default; the clock restorer is second in the image list. A live transition from inking to coloring was checked on two color examples. Color and monochrome PSDs displayed correctly in Photoshop 2026 with paper beneath the artwork. The tested color PSD contained one pen layer, 34 color layers, and one paper layer. The app was exercised for single-color edits, undo and redo, and saving and reopening a detailed project.

Photographs and continuous gradients are approximated. Low-contrast boundaries and overlapping dark colors may need adjustment.

The normal interface exported Kite maker at 1122 × 1402 pixels. Binary readback found a shape with vector contours and 34 raster colour layers. The hidden source matched the output-sized original RGBA. In Photoshop 27.0.0, the pen could be moved independently of the fills, the fill folder could be hidden, and the edited PSD reopened. [Opened PSD and layer stack](assets/vector-psd-layers.png) · [View with the ink moved](assets/vector-psd-ink-moved.png)

## References

A public demonstration on X and a separate public repository were concept references. The internal implementation of the X demonstration remains unverified. The program, UI, and examples in this application were developed for Nazori-kun.

- [Public demonstration](https://x.com/masamune_sakaki/status/2125131744991199307)
- [line-trace-strokes](https://github.com/nekomimianko/line-trace-strokes)
- [Adobe Photoshop File Formats Specification](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/)
- [Model Context Protocol](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)

Version 0.1.2 updates the user documentation. The tracing, coloring, and export pipelines match v0.1.1. The application header opens the PDF covering operation and API settings.

Version 0.1.3 adapts the header controls to the available width. Image import, project actions, and the manual retain their own controls.
