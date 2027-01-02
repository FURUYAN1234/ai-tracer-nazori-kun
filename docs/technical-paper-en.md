# AI Tracer Nazori-kun v1.3.2 Technical Report

FURU · v1.3.2 edition dated January 2, 2027

## v1.3.2 · Clearer layer-organization UI, visual guides, and export fixes

This update refines the v1.3.1 material and panel folder organization UI, documentation, and edge-case export handling while keeping existing formats and internal mode keys (`materials`, `panels`, `legacy`) compatible.

- **PNG entry hints, concrete labels, and accurate previews**: The initial PNG save screen now shows a pathway-accurate hint explaining how to reveal **Layer organization** (select PSD, variable-width SVG, or Windows CLIP from traced results; enable **Separate source layers** first when opened from **Original**). Replaced vague "legacy" wording with **Material folders (default)**, **Panels + material folders (manga)**, and **No folders (flat layer list)**. Live previews accurately reflect that normal-trace raster PSD omits the hidden original and that normal-trace color PSDs retain the **Color fills** folder in flat mode.
- **Persistent panel undo, safe drag reset, and single-worker separation preview**: `Undo last` restores per-artwork panel snapshots across add, reorder (`↑`/`↓`), single delete (`×`), and clear-all actions and persists across closing and reopening Image preview. Pressing `Esc` cancels an active drag, and replacing the preview canvas when separation finishes clears any active drag so no dashed rectangle can stick. Rapidly toggling **Separate source layers** during analysis reuses the single in-flight worker and aborts cleanly on preview exit.
- **Folder-level fill hiding in organized line-art CLIP**: When exporting color artwork from **Line art** to `.clip` in `materials` or `panels` mode, `clipPayload` preserves each individual fill layer's `hidden` flag and sends `hideColors: true` so `clip_folders.py` creates the **Color fills** (`塗り（色別）`) folder hidden (`LayerVisibility=0`), matching raster PSD. Flat (`legacy`) CLIP behavior is preserved.
- **Consistent faint residual ink fallback, lossless border trimming, and context-aware limit messages (240 MiB cap preserved)**: In Windows local `vector-ink.js`, standalone faint residual pixels (`0 < alpha < 64`, not 8-adjacent to `alpha >= 64`) are partitioned cleanly onto a disjoint raster fallback layer (`線の淡い部分（ラスター）`) and shape-layer transparent borders are trimmed losslessly across flat, material-folder, and panel-folder layouts, with identical composited values at the faint-ink sample points in Node and headless Edge for both mixed-ink and faint-only panels. Stroke rendering can differ slightly near panel edges. When the 240 MiB cap or another export limit is reached, error guidance suggests **Preview size** only when that option is selectable and otherwise lists valid in-screen alternatives (Material folders, No folders, raster PSD, or widening panel boxes to reduce margins) in both Japanese and English.
- **Bundled artwork verification**: Verified on the bundled kite-maker (`1122 × 1402 px`) and harbor-courier (`1254 × 1254 px`) artworks across both normal-trace exports (raster PSD, variable-width SVG, 2-panel and material vector PSD, organized line-art CLIP) and source-separated exports (material-folder `.clip`: 19 layers / 2,265 vector strokes; 2-panel `.clip`: 56 layers / 2,265 vector strokes; plus matching PSD and variable-width SVG outputs).

![Material folders UI in Image preview](assets/layer-organize-materials.png)

![Panels + material folders UI in Image preview](assets/layer-organize-panels.png)

![Saved layer trees and layer-toggle outputs for Material folders and Panel folders](assets/layer-organize-output.png)

## v1.3.1 · Layers by material or panel

In the image preview choose a layered format, select the panel layout and drag over the image in reading order. This works for PSD, variable-width SVG and Windows CLIP. For outline SVG, enable original-image separation first.

Saved layers can be organized into folders **by material** or **by comic panel**. The previous layout remains available. Organization runs on your device; artwork is not uploaded.

- **By material**: line art, solids and screentones, fills and shadows, and guides. Colors of a normal trace go to a color-fill folder. Folders with nothing in them are omitted.
- **By panel**: mark 1 to 12 rectangles. Each numbered panel folder is further organized by material. Raster and outline lines are cut at panel edges, while a fitted pen stroke that crosses panels stays whole. Such strokes, and content outside every rectangle, go to the page-common folder (「ページ共通」).
- Raster layers are cut at rectangle edges. Where rectangles overlap, the smaller one takes the area. A rectangle left with no area of its own is rejected.
- The original artwork and paper stay whole.
- Panels are not detected automatically. Material classification includes estimates, so check the layers after saving.

Each pixel carries one panel number, or zero outside all rectangles. Numbers are written from the largest rectangle to the smallest, so an inset panel owns the overlap. A pen stroke belongs to a panel if the full stroke, including its width and antialiased edge, fits within that panel. Strokes touching a boundary stay in the page-common folder so neighboring fills cannot cover their edges. PSD vector-mask coordinates of cropped layers remain relative to the whole document. Limits are 32 million pixels for panel splitting, 600 PSD layers, 400 CLIP layers and 240 MiB of layer pixel data. Windows CLIP export accepts images of up to 16 million pixels. Organized raster regions are limited to 80 million pixels and 2,000 tiles in total. If the export exceeds capacity or times out, use preview size or reduce the number of panels or colors.

The measurements below are records from earlier versions and do not evaluate the v1.3.1 layouts.

## v1.3.0 · Shared stroke fitting / SVG・PSDとCLIPの線を揃える

Start the Windows app and choose SVG (variable width), SVG (outlines) or PSD (vector ink) in Image preview. When CLIP export is available, all three use its stroke fitter. Use Palette A, Palette B, Line art or Separate source layers. Separation also finds fine lines in tone layers and removes transferred ink from those layers. No API key or cloud upload is needed.

Edit the center and width in Inkscape or move the edges of outlined SVG paths. In Photoshop use Direct Selection on a vector ink shape grouped by opacity. Unsupported fragments stay editable as residual contours. PSD stores width in the outline and has no CLIP pen-pressure controls. Raster PSD remains available. The static web app corrects contours from local coverage and finds supported width paths in JavaScript without running the Windows CLIP fitter.

We separated the bundled kite maker and watchmaker at 1122 × 1402. For each pixel we took the largest absolute RGB channel error against the source and averaged across the page (0–255, lower is closer). From v1.2.0 to v1.3.0 the variable-width SVG errors in Inkscape 1.2.2 changed from 1.90 to 1.46 and 11.11 to 5.87. Vector PSD errors in Photoshop 26.11.1 changed from 1.84 to 1.46 and 11.20 to 5.86. Width paths rose from 421 to 2,265 and 949 to 9,703 respectively. On the latter SVG, pixels above eight levels of error increased from 191,397 to 227,503 while those above 64 fell from 112,838 to 16,771. These measurements cover two images and cannot establish original pen order or accuracy on other pages.

## v1.2.0 · From a hairline to an editable stroke

Open the bundled [clockmaker drawing](../examples/detailed-mono.png) in the Windows app, select **Separate source layers**, then save an original-size CLIP. In CLIP STUDIO PAINT, hide the original and select a strand with the Object tool. The vector layer contains **9,703 strokes and 88,591 control points**. Both counts survived two saves and a reopen.

![Ink overlap and hairline recall / 線の重なりと極細線保持率](assets/clip-ink-120.png)

At 100% zoom in CLIP STUDIO PAINT EX 4.1.4, we counted pixels at luminance ≤180 on white paper. The 1,122 × 1,402 px original has 172,130 ink pixels. IoU = matched ÷ (matched + missing + extra). Recall uses original ink as its denominator, precision uses output ink.

| Visible layers / 表示する層 | Matched / 一致 | Missing / 欠け | Extra / はみ出し | IoU |
| --- | ---: | ---: | ---: | ---: |
| Vectors on paper / ペン線と用紙 | 168,080 | 4,050 | 2,659 | **96.162%** |
| Composite, source hidden / 元絵を除く全層 | 170,544 | 1,586 | 4,075 | **96.787%** |

For hairlines we sampled the skeleton within one pixel of the background, with at most four ink pixels in its 3 × 3 neighborhood. Vectors covered 79,139 of 80,386 samples and the composite covered 79,915. The mean absolute error in luminance was 7.747 and 5.226 on a 0–255 scale.

![IoU at five luminance cutoffs / 輝度の上限とIoU](assets/clip-threshold-120.png)

The same output scores differently when pale ink is included. At 220, the composite retains more faint detail. This drawing informed tuning.

### How the brush is fitted

The exporter follows the skeleton, checks tangent continuity at junctions and models how brush footprints overlap. On pale, narrow contours it jointly adjusts subpixel positions, width and opacity. Aligned repair samples form a single stroke. Screen dots stay on a separate raster layer.

| Test region / 試験図の部位 | Vector IoU / 単独 | Composite IoU / 合成 |
| --- | ---: | ---: |
| Curves / 曲線 | 90.213% | 90.475% |
| Intersections / 交差 | 88.922% | 90.698% |
| Screen-tone region / 網点を含む部分 | 88.030% | 96.704% |
| Spirals and rays / 渦巻きと放射線 | 89.538% | 89.726% |

On the clockmaker drawing the median for stroke reconstruction alone was **7.887 s** across five runs on one Windows PC. Startup, decoding, writing and opening the file are excluded.

For scripted opening on Windows, [open-clip-windows.ps1](../tools/open-clip-windows.ps1) accepts an absolute path to a local .clip file and normalizes separators before starting PAINT in its default installation folder.

## Development addendum · December 15, 2026 · Recovering strokes for CLIP STUDIO PAINT

After thinning the ink, the exporter scans across each stroke to the first background pixel on each side. It projects the span onto the local normal and uses the midpoint and half-width to refine the stroke. Where a junction obscures one edge, the distance transform provides a fallback. The exporter rasterizes candidate curves to check spill and compensates for how the CLIP STUDIO PAINT brush renders different widths. Solid fills and regions with weak evidence for a stroke remain on raster layers.

The original illustration *The pilot and the clockwork swallow* in the README measures 1,122 × 1,402 pixels. We separated it at threshold 180 and supplied the same pen layer to v1.0.0 and the development build. The mask contained 245,368 pixels with alpha ≥ 64. Predicted vector strokes covered 130,346 of these pixels in v1.0.0 and 187,092 in the development build. Spill fell from 3,568 to 2,665 pixels. The new intersection over union is 187,092 ÷ (245,368 + 2,665) ≈ 75.43%, up from 52.36%. This measures stroke geometry before brush rendering. The saved composite also contains raster layers.

The control point count rose from 16,534 to 49,396. We moved a single strand of hair one pixel to the right in CLIP STUDIO PAINT EX 4.1.4, saved the file and compared the coordinates of all 5,997 strokes. Only the 81 points on the selected stroke moved. Results and editing workload depend on line density, resolution and solid fills.

### Adaptive stroke fitting

We used the development build above as the baseline. The new fit looks for sustained gray ridges on white paper with a contrast of at least 18 levels on both sides. When separation splits a thin stroke across layers, the exporter checks that at least 90% of the connected component lies on narrow ridges and that evidence extends beyond halftone dots. Only pixels covered by accepted strokes move out of their original detail layers. Color and overlaps are excluded. The temporary boost used to detect faint ink does not set the exported opacity.

At crossings, the exporter measures the direction and width of four arms outside the junction and checks for ink along each proposed connection. We combined seven width pairs, seven crossing angles and three rotations. The number of cases with exactly two long strokes spanning opposite ends rose from 93 to 147 out of 147. This synthetic test cannot establish the artist’s original pen movements.

The fraction of centerline samples below opacity level 155 and each stroke’s median radius set tolerances for position and width. Bends and tone changes retain points. The exporter tests sparser curves by rendering them. The pilot in this test had 5,991 strokes and 48,430 points. Before brush rendering, 186,854 pixels overlap the original pen mask and 3,133 lie outside it, giving 75.19% IoU. This metric counts recovered detail outside the pen mask as spill.

We compared full-size vector-only previews saved by CLIP STUDIO PAINT over white against the complete source, thresholding both at luminance 180. IoU changed from 78.31% to 93.47% on the bundled line drawing, 66.92% to 70.22% on the detailed drawing and 44.89% to 44.02% on the pilot. Excess pixels on the line drawing fell from 16,706 to 1,235, while recall fell from 96.93% to 95.12%. Recall on the detailed drawing rose from 72.08% to 73.79%, while mean absolute luminance error grew from 10.95 to 11.53. The source includes fills and shadows retained on separate layers, so these scores also reflect the amount of ink left on raster layers.

The pilot saved in the adaptive fitting test includes the raster layers with the original hidden. Moving one strand one pixel to the right changed 79 points. Composite IoU was 95.74%. On the test machine CLIP STUDIO PAINT sometimes stopped responding after writing the file. We verified the saved data before restarting the test instance.

## Recovering short fragments after layer separation

On white paper the exporter considers opaque Hatching and Detail pixels together with the pen line if their luminance is at most 180 and their RGB channels differ by at most four levels. Overlapping pixels are excluded. An opaque 5 × 5 patch protects its entire eight-connected opaque component, keeping tapered shadow tips attached. Only fitted fragments move to the vector layer. Black ink with variable opacity can lose a slight tint.

In the pilot test with fragment recovery, only 79 points on one strand moved out of 48,672 points across 5,496 strokes. Before brush rendering, 189,343 pixels overlapped the pen mask and 11,726 fell outside it, giving 73.65% IoU. Comparing the saved vectors alone with the full source gave 95.25% IoU for the monochrome drawing, 81.99% for the detailed drawing and 46.24% for the pilot. On the detailed drawing, missed pixels fell from 45,111 to 23,063 while excess pixels rose from 8,748 to 9,686. The edited pilot composite went from 95.74% to 95.46% IoU and from 5.98 to 6.24 mean absolute luminance error.

## Local correction from the rendered stroke

The exporter probes both sides along the local normal, shifts the center and radius toward missed ink and renders the entire stroke again. Endpoints stay fixed. The correction must improve the score without increasing spill below either ink level 32 or 64. The simulated brush and the actual CLIP STUDIO PAINT brush can differ.

For remaining components of 4 to 64 pixels, the exporter fits a segment along the principal axis, then tries the centers of successive cross sections if the segment fails. The prediction must cover at least 85% of the component and stay inside it. Checks for diagonal dot chains and evenly spaced screen cells protect tone. Cross-layer joins have additional length, tone and branching checks. Above 25,000 candidates or 350,000 candidate pixels the extra pass is skipped. It adds at most 12,000 strokes and leaves unclaimed pixels on the raster layers.

In CLIP STUDIO PAINT 4.1.4 the vector-only IoU was 95.50% for monochrome, 83.81% for detailed monochrome and 46.64% for the pilot. Missed pixels on the detailed drawing fell from 23,063 to 19,634 and excess pixels rose from 9,686 to 9,818. The pilot in the local correction test retained 5,525 strokes and 48,692 points. Moving 79 points on one strand one pixel right gave 95.37% composite IoU and a mean absolute luminance error of 6.33.

## Development build · Brush rendering over visible raster layers

This correction applies to separated CLIP exports with visible white paper and a hidden source. We estimate tangent and bend along the arc of a narrow stroke and test a cubic connection at native and half resolution. We reject competing endpoints and marks attached to broad shadows. Only accepted center pixels change layers. The detailed drawing yielded 86 joins.

We measured 600 horizontal strokes in CLIP STUDIO PAINT EX 4.1.4 at antialias level 1 and tabulated ink density against radius, opacity and distance from the center. On 80 held-out lines, the mean absolute error across 270 near-stroke samples was 5.82 on a 0–255 scale. This test does not establish accuracy at corners or with other brushes. For an isolated cross-section, we estimate the fractional displacement and compare rendering errors and excess darkness over the visible raster stack. We limit the center shift to 0.22 pixels and the radius change to −0.08 through +0.11 pixels.

At luminance ≤180 in full-size saved previews, vector-only IoU reached 95.85% on monochrome, 84.53% on detailed monochrome and 46.76% on the pilot. Compared with local correction, monochrome had 463 fewer excess pixels and 192 more missed pixels. Detailed monochrome had 2,075 fewer excess pixels and 448 more missed pixels. All 18 straight and curved lines at nine tones remained visible across all 430 measured columns per line.

The pilot in the brush correction test kept 5,520 strokes and 48,700 points. Only the 79 points of one hair strand moved one pixel right. Composite IoU reached 95.54% with mean absolute luminance error 6.15. Excess pixels fell from 19,621 to 18,684 and misses rose from 1,482 to 1,600. Some vector and raster marks still overlap.

## Development build · Recovering faint lines across separated layers

When exporting separated layers to CLIP with white paper and a hidden source, the exporter checks for thin marks left in screen tones, washes and detail layers. It can bridge one or two faint pixels if there is ink in the gap and a continuous line on both sides. The extra pass accepts narrow regions connected along pixel edges with a single peak across the stroke. It filters out periodic screen patterns, shadow tips and fringes along existing vectors. It transfers only pixels that the predicted brush footprint covers. We compared 12 brush settings in CLIP STUDIO PAINT and scaled the corrected radius by 0.7 and opacity by 0.9 for these additional strokes. These measurements use the calibration drawings and may differ on other styles.

We compared full-size saved previews at luminance 180 or lower in CLIP STUDIO PAINT 4.1.4. The detailed drawing went from 4,885 to 5,076 strokes and from 66,407 to 68,506 control points. Vector-only IoU rose from 84.53% to 85.12%. Missed pixels fell from 20,082 to 18,835 and excess pixels rose from 7,743 to 7,963. Monochrome IoU stayed at 95.85%. The pilot in the faint stroke test retained 5,529 strokes and 48,777 points. We moved the 79 points of one strand of hair one pixel to the right. Vector-only IoU rose from 46.762% to 46.771%. The edited composite went from 95.537% to 95.530%, with 24 more excess pixels and 7 more missed pixels.

## Development build · Local control points and iterative brush correction

With separated layers on white paper, the exporter examines faint marks remaining in pen, screen, wash, hatching and detail layers. It looks for consecutive dark samples and a single peak across each section. It guards against overlapping or coloured marks, regular screens, shadow tips and fragments near existing stroke ends. A simulated stroke that enters another region is rejected. Classification can still be wrong.

The exporter adds points at tone changes along a faint stroke, away from sharp bends and end caps. Starting from the current stroke, it compares small changes of position, radius and opacity using measured brush profiles. It scores tone and edge errors on white and over the raster layers. The search halves the step size over three passes. It applies 35% of the estimated adjustment to limit the effect on neighbouring points and reduces thin midtone radii by at most 3%. The brush model is approximate.

We saved crops from three drawings in CLIP STUDIO PAINT 4.1.4 after 0, 1, 2, 3, 5 and 7 passes. On the detailed crop the prototype differed by less than 0.001 percentage points of IoU between 5 and 7 passes. The monochrome crop got worse after the first pass, while the pilot crop peaked at 7. We also compared nine settings for width, position and tone. These trials informed the conservative correction and do not establish an optimum for other styles.

At full size and luminance 180 or lower, the detailed drawing rose from 5,076 to 5,523 strokes and from 68,506 to 79,465 points. Vector-only IoU rose from 85.120% to 86.503%, with 16,775 missed and 7,464 excess pixels. The monochrome drawing reached 95.877% with 10 more missed and 32 fewer excess pixels. The pilot in the adaptive correction test retained 5,638 strokes and 52,276 points. Only the selected strand’s 86 points moved one pixel to the right. Vector-only IoU reached 46.862%, and edited composite IoU went from 95.530% to 95.595%.

## Development build · Fitting contours and neighboring strokes together

With separated layers on white paper and the original hidden, the exporter checks residual ink at darkness levels 48, 36 and 68, in that order. It samples both sides of each ridge along the dominant normal axis to estimate a subpixel center. It excludes overlapping ownership, broad shadows and regular patterns of matching cells. Only pixels covered by accepted strokes change layers.

The renderer uses a brush profile measured with test lines. It selects one representative sample per stroke and pixel and multiplies transmittances across strokes. It scores both the vector contour and the composite against two correction strengths and the unchanged estimate. The fraction of nearly opaque points determines whether to run up to one or three passes. Endpoints and nearly uniform faint strokes stay fixed. Work limits, including a ceiling of 400,000 points, can skip this joint step.

At full size and luminance 180 or below, previews saved by CLIP STUDIO PAINT EX 4.1.4 reached 96.916% IoU on the monochrome drawing and 88.810% on the detailed drawing. The latter retained 6,126 strokes and 85,137 points, with 2,393 fewer missed and 1,969 fewer excess pixels than the adaptive correction build. The pilot scored 47.261% with vectors alone and 96.573% after moving a strand one pixel right with the raster layers visible. Composite misses rose from 1,759 to 2,386, while excess pixels fell from 18,243 to 12,996.

All 18 pencil strokes at nine tones covered all 430 sampled columns. Applying the correction indiscriminately reduced pencil IoU to 66.500%. Protecting uniform faint strokes brought it to 86.033%. On two color composites the mean absolute error across RGB channels dropped from 1.178 to 1.136 and from 1.000 to 0.962. These results depend on the artwork and the evaluation threshold.

## Development build · Learning brush response and reconnecting strokes

A 13×13 local mean sets the last contrast threshold for residual lines. This pass excludes screen dots and candidates next to existing ink. The exporter links chains with compatible tangents, curvature and intervening ink. Ambiguous endpoints and cycles stay separate. Stroke order remains an estimate.

We saved the earlier pilot export in CLIP STUDIO PAINT EX 4.1.4 with only black vectors visible. After excluding the neighborhood of wide marks, 162,342 pixels supplied the residuals for five iterations of robust ridge regression. The features include radius, opacity, distance, angle and control point spacing. To reproduce the fit, pass the CLIP document with its full-size preview to tools/fit_clip_response.py. For eligible pixels on the held-out monochrome, detailed and pencil drawings, mean absolute tone error changed from 15.36 to 11.64, 15.43 to 11.37 and 11.00 to 9.07. Pencil threshold errors rose from 56 to 112 pixels. Nearly uniform pale lines are protected from geometric correction.

We render the unchanged, strong, weak and locally combined candidates and compare both vectors and the composite. The native score is supplemented by 2×2 ink sums and up to 120,000 isolated edge probes at double scale. Doubling the coordinates and radii in CLIP STUDIO PAINT gave crop IoU changes of 90.94% → 90.64%, 70.82% → 71.18%, 73.74% → 72.36% for monochrome, detailed and pilot respectively. The reference is a bilinear enlargement of the source. An independent high-resolution master was unavailable.

At full size, vector-only IoU was 96.901%, 89.291% and 46.731% in the same order. The edited pilot composite reached 96.719%, with 2,131 missed and 12,579 excess pixels. RGB mean absolute errors on two color composites changed as follows, 1.136 → 1.147, 0.962 → 0.969. Results depend on the artwork, brush and software version.

## v1.1.0 · Fine linework and calibration on multiple drawings

For midtone lines on white paper with little underlying paint, the exporter fits center position, radius and opacity over six iterations. It measures tone error as well as the distance to a contrast margin on either side of the contour. Endpoint positions stay fixed. A local displacement limit keeps adjacent knots from reversing order. The extra recovery pass excludes screen dots and broad washes. The previous fit remains available for documents beyond the processing budget.

We calibrated on 159,125 pilot, 83,137 monochrome and 4,683 pencil samples saved by CLIP STUDIO PAINT EX 4.1.4. Only the black vector layer was visible, with consistent brush and antialiasing settings. Each document contributes up to 160,000 contacts. Pass the three CLIP files in this order to tools/fit_clip_response.py to reproduce the 87 coefficients. The app ships the coefficients and requires no training at export time. Holding each drawing out in turn and fitting the remaining two reduced mean absolute tone error from the uncalibrated 15.09, 15.43 and 11.80 to 13.09, 11.54 and 10.38 respectively.

The detailed drawing supplied no training coefficients. Three crops informed the choice of correction strength, so this is a development benchmark. Across 245,209 eligible contacts, predicted tone error fell from 11.44 to 10.83 compared with the previous fit. In a 1,122 × 1,402 full-size preview over white at luminance ≤180, vector-only IoU rose from 89.291% to 92.756%. The composite including retained lines and tones measured 90.704%. All 6,203 strokes and 85,734 points survived the edit. Moving one strand of hair one pixel right changed only its 29 points.

Open the bundled [detailed monochrome drawing](../examples/detailed-mono.png) at **1,122 × 1,402 px**. Set the reading threshold to **180** and follow the steps above. In CLIP STUDIO PAINT EX 4.1.4, moving one strand of hair one pixel right moved its 29 control points. The other 85,705 points stayed in place. All 6,203 strokes and 85,734 points survived saving. This checks one edit. It does not measure the time needed to retouch a page.

We compared the original and the saved full-size previews on white. At luminance ≤180, the original contains 172,130 ink pixels. Recall divides matching pixels by the original ink count. Precision divides them by the output ink count. Intersection over union (IoU) divides them by all positions marked in either image. These percentages count pixels, not complete brush strokes.

Restoring raster details recovered 5,199 more original pixels and added 9,702 extra pixels outside the original mask. The mean absolute luminance error across all pixels fell from 7.398 to 4.572 on a scale of 0–255. Pale shading can look closer in tone while crossing the cutoff around the edges.

We changed only the scoring cutoff. At 220, pale marks count and the composite reaches 94.42% IoU versus 77.52% for vectors. At 140 both fall below 50%. This drawing helped tune the correction strength. Results depend on the paper, screen tones, brush and drawing style.

## v1.0.0 · Separate source layers

Open the original in **Image library**, then enable **Separate source layers**. You can start before tracing. This mode uses the source and reading threshold. Turn it off to export your pen and palette edits.

1. Inspect **Preview layer**. Ink, solid black, repeated dots, hatching, grayscale washes and uncertain details appear when detected. The process keeps small isolated marks.
2. For color art, inspect base colors, two shadow levels, highlights and colored lines. Nearby hues, area and luminance supply estimates. Backlighting, gradients and dark materials can confuse the grouping. Blue shadow guides and the original start hidden.
3. Check the composite. The reported difference counts white-backed pixels with an absolute error over eight levels in any RGB channel after raster recomposition. It measures neither semantic accuracy nor the final rendering in another editor.
4. Save all layers, even when previewing one. SVG offers outlines or variable-width paths with embedded PNGs for multicolor and textured planes. PSD offers raster ink or a vector mask. Windows CLIP offers editable strokes and residual raster ink. Original size recalculates the masks at source resolution.

Tracing and separation run locally. Windows CLIP export uses fixed coefficients calibrated from saved brush strokes. No training on your artwork or external API is required.

Directional run lengths and repetition separate wide areas from fine ink. Neighborhood hue, saturation, area and brightness votes are consolidated across connected swatches. A local color pass returns discolored samples to an independent layer.

CLIP estimates widths from ink ridges and tests paired junctions against the ink between four branches. A rejected fit can be retried once with locally reduced radii. SVG tests four-tip pairings against the component silhouette and retains outlines for ambiguous crossings.

Four bundled illustrations were saved in three formats each. After a one-pixel move of the kite maker ink in CLIP STUDIO PAINT and Photoshop, the copies retained 1,089 strokes and 11,331 mask paths respectively. Inkscape 1.2.2 moved one path from x=1074 to 1077. This checks editability. There was no comparative AI benchmark.

## Implementation and worked examples

### Which pixels look like strokes?

At each ink pixel, count the run through it horizontally, vertically and along both diagonals, up to 32 neighbors per side. Convert diagonal runs to pixel distances by multiplying by √2 and rounding. Write s and l for the shortest and longest lengths. Long, thin runs vote for the typical width w.

~~~math
H(k)=\#\{p:s_p=k,\ l_p\geq\max(7,3k)\},\quad w=\underset{1\leq k\leq64}{\arg\max}\ \frac{H(k)}{\sqrt{k}}
~~~

For example, if the only votes are 90 at 2 px and 120 at 4 px, their scores are 63.6 and 60. The 2 px width wins. This reduces the advantage of thick strokes covering more pixels. Ties favor the smaller width. No votes gives 2 px. A broad fill candidate needs s ≥ max(6, ⌈2.3w⌉) and l < 3s. Repetition and color supply additional clues for dots, hatching and colored ink.

### Is the dark patch a second shadow?

Count related palette colors in a 3 × 3 neighborhood of 48 px tiles. The central tile votes three times. Among eligible colors, the winner b defines a local reference. Use RGB values on a 0–255 scale.

~~~math
V(c)=3n_0(c)+\sum_{i=1}^{8}n_i(c),\quad Y(c)=\frac{54R+183G+19B}{256},\quad \Delta=Y(c)-Y(b)
~~~

Above +22 is a highlight, −15 through +22 is base color, and below −15 is shadow. To assign the darker shadow, require an intermediate candidate d satisfying both inequalities.

~~~math
Y(c)+13 \lt Y(d) \lt Y(b)-13,\qquad V(d) \gt 0.08\,V(b)
~~~

For example, let Y(b) = 180, Y(c) = 110 and V(b) = 1,000. An eligible tone at 145 with 90 votes supports a second shadow. With only 80 votes it fails the strict test. Connected areas of the same palette color then vote on a shared label. Inspect dark designs and gradients in isolation.

### Which two strokes cross?

For a four-way CLIP junction, use outward unit tangents t and local radii r. Score the three pairings (12,34), (13,24) and (14,23) by the sum of their two costs.

~~~math
c_{ij}=1+\mathbf t_i\cdot\mathbf t_j+0.15\,\frac{|r_i-r_j|}{\max(r_i,r_j)}
~~~

With opposite directions and radii 3 and 4, the cost is 0.0375. A right angle with equal radii costs 1. Use the lowest sum only if both costs are below 0.18. Otherwise use the general junction rules in README §6. SVG separately tests four endpoints against the actual ink. It rejects a crossing fit if missing and excess coverage together exceed 23% of the ink area. The fallback is an outline.

Synthetic crossings at 10°, 15°, 20°, 25°, 30°, 45°, 60° and 90° each yielded two editable strokes in CLIP and two variable-width paths in SVG. These eight cases test continuity. They do not establish the pen order in a drawing.

### What does a zero difference mean?

Back the original I and the corrected raster composite J with white. Count pixels whose worst RGB channel differs by more than eight levels.

~~~math
N_8=\sum_p \mathbf{1}\!\left[\max_{k\in\{R,G,B\}}|I_k(p)-J_k(p)|>8\right]
~~~

A difference of (8,0,0) contributes zero. (9,9,0) contributes one pixel. The four built-in preview examples returned zero. Moving an opaque patch between two otherwise empty layers can leave the composite unchanged. Inspect the isolated shadows before editing. Repeat at export resolution if the source is larger.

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
