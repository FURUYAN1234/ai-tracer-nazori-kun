import gzip
import json
import struct
import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from clip_strokes import paint_path, split_ink
from clip_export import brush_opacity, brush_radii, detail_ink, write_clip
from clipvec.document import ClipDocument
from clipvec.raster import layer_render
from skimage.draw import line


class ClipStrokesTests(unittest.TestCase):
    def test_ridge_repairs_follow_tangents_and_join_adjacent_points(self):
        from clip_export import _ridge_gaps
        for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1)):
            target = np.zeros((11, 11), np.uint8)
            dots = np.zeros_like(target, bool)
            k = np.arange(-3, 4)
            target[5+dy*k, 5+dx*k] = 125
            pred = target.copy()
            pred[5+dy*k[2:5], 5+dx*k[2:5]] = [0, 34, 60]
            stroke, = _ridge_gaps(target, pred, dots, 10, 20)
            self.assertEqual(stroke.shape, (3, 4))
            np.testing.assert_allclose(stroke[1, :2], [5.5, 5.5])
            step = np.diff(stroke[:, :2], axis=0)
            np.testing.assert_allclose(step[:, 0]*dy, step[:, 1]*dx)
            self.assertTrue(np.all(step @ [dx, dy] > 0))
            self.assertTrue(np.all((stroke[:, 2:] > 0) & (stroke[:, 2:] <= 1)))
            self.assertTrue(np.all(np.diff(stroke[:, 3]) < 0))

    def test_ridge_repairs_skip_screens_noise_fills_and_full_coverage(self):
        from clip_export import _ridge_gaps
        target = np.zeros((18, 18), np.uint8)
        target[1, 2:10] = 110
        target[4, 2] = 150
        target[7:12, 9:14] = 190
        pred = target.copy()
        pred[1, 4] = pred[4, 2] = pred[9, 11] = 0
        dots = np.zeros_like(target, bool)
        dots[1, 4] = True
        self.assertEqual(_ridge_gaps(target, pred, dots, 10, 20), [])
        dots[:] = False
        self.assertEqual(len(_ridge_gaps(target, pred, dots, 1, 2)), 1)
        pred[1, 8] = 0
        for limits in ((0, 10), (1, 10), (2, 3)):
            self.assertEqual(_ridge_gaps(target, pred, dots, *limits), [])

    def test_pale_overlap_correction_leaves_unpainted_samples_intact(self):
        from clip_export import _transfer_fringe
        edge = np.full((1, 5), 65, np.uint8)
        residual = edge.copy()
        predicted = np.array([[0, 8, 20, 48, 255]], np.uint8)
        _transfer_fringe([], residual, edge, predicted, np.zeros_like(edge))
        self.assertEqual(residual[0, :2].tolist(), [65, 65])
        self.assertTrue(0 < residual[0, 2] < 30)
        self.assertEqual(residual[0, 3:].tolist(), [0, 0])

    def test_sparse_fine_response_matches_full_model_across_blocks(self):
        import clip_refine as cr
        rng = np.random.default_rng(42)
        size = 16384 + 27
        r = rng.uniform(.45, 3.2, size)
        alpha = rng.uniform(.08, 1., size)
        distance = rng.uniform(0., 4., size)
        angle = rng.uniform(0., 1., size)
        spacing = rng.uniform(-.3, 1., size)
        base = cr._spline_depth(r, alpha, distance)
        features = cr._fine_features(r, alpha, distance, base, angle, spacing)
        correction = sum(c*f for c, f in zip(cr._FINE_COEFS, features, strict=True))
        weight = np.clip((base-.01)*100., 0., 1.)
        weight *= np.clip((r-.77)/.03, 0., 1.)*np.clip((3.1-r)*5., 0., 1.)
        weight *= np.clip((alpha-.275)/.015, 0., 1.)
        expected = np.clip(base+weight*correction.clip(-.16, .16), 0., .999)
        actual = cr._fine_depth(r, alpha, distance, angle, spacing)
        np.testing.assert_allclose(actual, expected, rtol=0, atol=1.e-14)

    def test_batched_stamps_match_individual_masks_including_pen_lifts(self):
        import clip_strokes as cs
        rng = np.random.default_rng(70)
        alpha = rng.integers(0, 150, (96, 117), dtype=np.uint8)
        curves = []
        for n in (2, 3, 8, 11, 12, 30, 61, 86):
            xy = rng.uniform([0, 0], [117, 96], size=(n, 2))
            curves.append(np.column_stack((xy, rng.uniform(.5, 3., n))))
        curves.append(np.array([[.5, .5, .5], [.5, 32., 1.], [40., 32., .65]]))
        for (score, path, region, mask), q in zip(cs._evaluate_group(curves, alpha), curves, strict=True):
            individual = cs.evaluate_path(q, alpha)
            self.assertEqual(score, individual[0])
            np.testing.assert_allclose(path, individual[1], atol=1.e-10)
            self.assertEqual(region, individual[2])
            np.testing.assert_array_equal(mask, individual[3])

    def test_grouped_radius_windows_do_not_cross_path_boundaries(self):
        import clip_strokes as cs
        from scipy import ndimage as ndi
        ink = np.zeros((55, 62), bool)
        ink[3:12, 2:42] = True
        ink[40, 15:40] = True
        ink[52, 24:28] = True
        distance = ndi.distance_transform_edt(ink)
        paths = [[(7, x) for x in range(6, 39)], [(40, x) for x in range(15, 40)],
                 [(52, x) for x in range(24, 28)]]
        caps = [(True, False), (False, True), (True, True)]
        grouped = list(cs._path_samples(paths, distance, 6, caps))
        for path, flags, result in zip(paths, caps, grouped, strict=True):
            alone = cs.fit_path(path, distance, 6, flags)
            self.assertIsNotNone(alone)
            np.testing.assert_array_equal(result[0], alone)

    def test_periodic_dots_protected_before_pen_overlap_clips_shape(self):
        import clip_export as ce
        edge = np.zeros((36, 48), np.uint8)
        dots = np.zeros_like(edge, bool)
        for y, x in [(5, 4), (9, 11), (13, 18)]:
            edge[y, x:x+3] = [87, 123, 98]
            dots[y, x:x+3] = True
            edge[y+1, x:x+3] = 64
        pred = np.zeros_like(edge)
        pred[9, 11] = 99
        accepted = np.zeros_like(dots)
        lines = ce._pen_fragments(np.zeros_like(edge), edge, accepted, pred, 50, 100,
                                  dots=dots, blocked=np.zeros_like(dots))
        self.assertFalse(lines)
        self.assertFalse(accepted.any())

    def test_recovered_screen_tip_retains_uncovered_ink_and_neighbours(self):
        import clip_export as ce
        residual = np.zeros((12, 20), np.uint8)
        pixels = np.full((3, 8, 4), 75, np.uint8)
        pixels[:, :, 3] = 255
        records = [({}, None), (dict(left=4, top=2, hidden=False, separation="Dots"), pixels),
                   (dict(hidden=True), None), (dict(hidden=False), None)]
        tone = np.full_like(residual, 180)
        pred = np.full_like(tone, 55)
        recovered = np.zeros_like(tone, bool)
        recovered[3, 6] = True
        ce._transfer_fringe(records, residual, tone, pred, recovered=recovered)
        actual = records[1][1][:, :, 3]
        self.assertEqual(np.count_nonzero(actual < 255), 1)
        self.assertGreater(actual[1, 2], 0)
        self.assertTrue((pixels[:, :, 3] == 255).all())

    def test_graded_fragment_is_taken_once_without_duplicating_prior_accents(self):
        import clip_export as ce
        edge = np.zeros((19, 27), np.uint8)
        edge[6, 3:8] = edge[13, 6:11] = [40, 89, 111, 90, 41]
        blocked = np.zeros_like(edge, bool)
        blocked[6, 3:8] = True
        accepted = np.zeros_like(blocked)
        result = ce._pen_fragments(np.zeros_like(edge), edge, accepted, np.zeros_like(edge),
                                   10, 90, dots=np.zeros_like(blocked), blocked=blocked)
        self.assertEqual(len(result), 1)
        np.testing.assert_array_equal(accepted, (edge >= 75) & ~blocked)
        self.assertTrue((result[0][:, 1] == 13.5).all())

    def test_fine_knot_reduction_preserves_corners_taper_and_caps(self):
        import clip_refine as cr
        q = np.column_stack((np.arange(13.), np.zeros(13), np.ones(13), np.full(13, .5)))
        q[3, 1] = 1
        q[6, 2] = .65
        q[10, 3] = .24
        original = q.copy()
        pts, ends = cr._compact_fine(q, np.array([len(q)]))
        self.assertLess(len(pts), len(q))
        self.assertEqual(ends.tolist(), [len(pts)])
        for i in (0, 1, 3, 6, 10, 11, 12):
            self.assertTrue(np.any(np.all(pts == q[i], axis=1)))
        np.testing.assert_array_equal(q, original)

    def test_batched_paths_match_separate_fits_across_pen_lifts(self):
        import clip_strokes as cs
        rng = np.random.default_rng(185)
        source = rng.integers(0, 256, (120, 200), dtype=np.uint8)
        paths = []
        for n in [2, 4, 5, 100, 15, 22, 41, 9, 20, 39, 7, 3]*3:
            q = np.column_stack((np.arange(n)+.5, rng.uniform(20, 35, n),
                                 rng.uniform(.65, 2., n)))
            paths.append((n, q, cs._arc_lengths(q)))
        line = np.column_stack((np.arange(170)+.5, np.full(170, 15.), np.ones(170)))
        paths.append((170, line, cs._arc_lengths(line)))
        grouped = list(cs._candidate_groups(iter(paths), source, .8))
        self.assertEqual(len(grouped), len(paths))
        for (length, q, arc), (size, original, full, sparse) in zip(paths, grouped):
            tone = cs.ndi.median_filter(cs.center_tone(source, q), size=3, mode='nearest')
            expected = cs._candidates(q, .8, tone, arc)
            self.assertEqual(length, size)
            np.testing.assert_array_equal(original, q)
            np.testing.assert_array_equal(full, expected[0])
            np.testing.assert_array_equal(sparse, expected[1])

    def test_neighbors_match_scalar_order_on_borders_and_diagonals(self):
        import clip_strokes as cs
        rng = np.random.default_rng(1836)
        for shape in ((1, 1), (1, 8), (8, 1), (27, 43)):
            for mask in (np.zeros(shape, bool), np.ones(shape, bool),
                         rng.random(shape) < .53):
                nodes = set(zip(*np.nonzero(mask)))
                ref = {}
                for y, x in sorted(nodes):
                    ref[y, x] = [(y+dy, x+dx) for dy, dx in cs.NEIGHBORS
                                 if (y+dy, x+dx) in nodes
                                 and not (dy and dx and ((y+dy, x) in nodes or
                                                        (y, x+dx) in nodes))]
                self.assertEqual(list(cs.skeleton_graph(mask).items()), list(ref.items()))

    def test_free_tips_keep_shared_anchors_and_respect_short_chords(self):
        import clip_refine as cr
        pts = np.array([[0., 0.], [3., 2.], [1., 3.], [0., 0.],
                        [9., 4.], [12., 5.], [12.1, 5.], [13., 5.]])
        caps = np.array([0, 3, 4, 5, 6, 7])
        limit = np.full(len(pts), .5)
        limit[7] = .12
        allowed = cr._cap_reach(pts, caps, limit)
        np.testing.assert_array_equal(allowed[[0, 1, 3, 4]], 0.)
        self.assertTrue(0. < allowed[2] <= .34)
        self.assertTrue(0. < allowed[-1] <= .12)

    def test_fitted_free_tips_stay_bounded_and_do_not_move_protected_ink(self):
        import clip_refine as cr
        ink = np.zeros((130, 80), np.uint8)
        paths = []
        for k, y in enumerate(range(5, 125, 5)):
            ink[y, 5:64] = 98 if k % 2 else 151
            x = np.linspace(6.1, 63.1, 15)
            paths.append(np.column_stack((x, x*0+y+.5, np.ones(len(x)),
                                          x*0+ink[y, 15]/225.)))
        lower = np.zeros_like(ink)
        lower[5, 6] = 190
        before = np.array([q[[0, -1]] for q in paths])
        output, preview = cr.fit_light_lines(paths, ink, np.zeros_like(ink), lower,
                                             compact=True, fit_caps=True)
        after = np.array([q[[0, -1]] for q in output])
        np.testing.assert_array_equal(after[0, 0], before[0, 0])
        displacement = np.linalg.norm((after-before)[:, :, :2], axis=2)
        self.assertGreater(displacement.max(), .01)
        self.assertLessEqual(displacement.max(), .340001)
        self.assertEqual(preview.shape, ink.shape)

        reverse, _ = cr.fit_light_lines(paths[::-1], ink, np.zeros_like(ink), lower,
                                         compact=True, fit_caps=True)
        for direct, reordered in zip(output, reverse[::-1]):
            np.testing.assert_allclose(direct, reordered, atol=1.e-8)

    def test_noncompact_fit_preserves_excluded_faint_knots(self):
        import clip_refine as cr
        ink = np.zeros((130, 80), np.uint8)
        paths = []
        for k, y in enumerate(range(5, 125, 5)):
            ink[y, 5:64] = 98 if k % 2 else 151
            x = np.linspace(6.1, 63.1, 15)
            paths.append(np.column_stack((x, x*0+y+.5, np.ones(len(x)),
                                          x*0+ink[y, 15]/225.)))
        paths[0][4, 3] = 18./255.
        expected = paths[0][4].copy()
        output, _ = cr.fit_light_lines(paths, ink, np.zeros_like(ink))
        np.testing.assert_array_equal(output[0][4], expected)

    def test_fringe_compensation_preserves_uncovered_edges_without_overflow(self):
        import clip_export as ce
        levels = np.arange(256, dtype=np.uint8)
        tone = np.tile(levels, (256, 1))
        pred = tone.T.copy()
        residual = tone.copy()
        ce._transfer_fringe([], residual, tone, pred, ink=tone)
        np.testing.assert_array_equal(residual[:9], tone[:9])
        self.assertTrue((residual <= tone).all())
        self.assertGreater(residual[65, 85], 0)
        self.assertEqual(residual[255, 102], 0)

    def test_bend_is_local_even_with_short_adjacent_strokes(self):
        import clip_refine as cr
        q = np.array([[3., 4.], [2., 0.], [1., 3.], [400., 200.],
                      [450., 201.], [-2., 4.], [-1., 4.], [1., 5.]])
        bend = cr._knot_bend(q, np.array([0, 2, 3, 4, 5, 7]))
        np.testing.assert_array_equal(bend[[0, 2, 3, 4, 5, 7]], 0.)
        np.testing.assert_array_equal(bend[[1, 6]], [[0., 7.], [1., 1.]])

    def test_thin_fit_keeps_fixed_knots_and_outer_tangents(self):
        import clip_refine as cr
        q = np.column_stack((np.arange(10.), np.zeros(10), np.ones(10), np.full(10, .5)))
        q[0, 0] = -40.
        allow = np.ones(10, bool)
        allow[6] = False
        kept, ends, mask = cr._compact_fine(q, np.array([10]), eligible=allow)
        self.assertIn(2., kept[:, 0])
        for x in range(4, 9):
            self.assertIn(x, kept[:, 0])
        np.testing.assert_array_equal(kept[~mask], q[~allow])
        self.assertEqual(ends.tolist(), [len(kept)])

    def test_compact_solver_protects_lower_layer_and_ignores_pen_lifts(self):
        import clip_refine as cr
        ink = np.zeros((110, 66), np.uint8)
        lines = []
        for y in range(6, 106, 5):
            x = np.arange(5, 55)
            ink[y, x] = np.where(x < 30, 95, 150)
            lines.append(np.column_stack((x+.5, x*0+y+.5, np.ones(50), ink[y, x]/225.)))
        lower = np.zeros_like(ink)
        lower[6, 13] = 155
        lines[0][8, 2] = .7
        original = np.concatenate(lines)
        result, render = cr.fit_light_lines(lines, ink, np.zeros_like(ink), lower, compact=True)
        self.assertEqual(len(result), len(lines))
        self.assertLess(sum(map(len, result)), len(original))
        self.assertTrue(np.any(np.all(result[0] == lines[0][8], axis=1)))
        self.assertGreater(np.sum((render >= 75) & (ink >= 75)), 950)
        for raw, fitted in zip(lines, result):
            np.testing.assert_array_equal(raw[[0, -1], :2], fitted[[0, -1], :2])
        np.testing.assert_array_equal(original, np.concatenate(lines))

    def test_fine_stamp_reduction_keeps_best_and_first_tie(self):
        import clip_refine as cr
        keys = np.array([13, 4, 4, 17, 13, 4])
        score = np.array([.2, .1, .2, .3, .6, .2])
        np.testing.assert_array_equal(cr._best_stamps(keys, score), [2, 4, 3])
        self.assertEqual(len(cr._best_stamps(keys[:0], score[:0])), 0)

    def test_half_tone_spill_correction_is_bounded(self):
        import clip_export as ce
        edge = np.array([[70, 70, 70, 0, 118, 34]], np.uint8)
        pred = np.array([[6, 15, 42, 30, 75, 40]], np.uint8)
        adjusted = ce._fringe_depth(edge, pred)
        np.testing.assert_array_equal(adjusted[0, [0, 3, 4, 5]], [6, 30, 75, 40])
        self.assertGreater(adjusted[0, 2], 42)
        self.assertLessEqual(adjusted[0, 2], 50)
        self.assertEqual(pred[0, 2], 42)

    def test_faint_accents_require_supported_graded_run(self):
        import clip_export as ce
        ink = np.zeros((36, 40), np.uint8)
        edge = np.zeros_like(ink)
        edge[8, 5:12] = [48, 64, 70, 68, 71, 65, 47]
        edge[15, 8:10] = [53, 71]
        edge[21, 4:13] = 73
        edge[28, 5:12] = edge[8, 5:12]
        pred = np.zeros_like(ink)
        pred[28, 5:12] = 56
        line, = ce._light_accents(ink, edge, pred)
        self.assertTrue(np.all(line[:, 1] == 8.5))
        self.assertLessEqual(line[:, 3].max(), .40)

        self.assertEqual(ce._light_accents(ink, edge, pred, point_limit=3), [])
        self.assertEqual(ce._light_accents(ink, edge, pred, line_limit=0), [])

    def test_fine_compensation_protects_ineligible_points_and_dark_ink(self):
        import clip_refine as cr
        q = np.array([[.5, .5, 1., .4], [1.5, .5, 1., .4],
                      [2.5, .5, 1., .7], [3.5, .5, 1., .4]])
        mask = np.array([True, False, True, True])
        ink = np.array([[100, 100, 235, 20]], np.uint8)
        adjusted = cr._shape_fine(q, ink, mask)
        np.testing.assert_array_equal(adjusted[1:], q[1:])
        self.assertLess(adjusted[0, 2], q[0, 2])
        self.assertGreater(adjusted[0, 3], q[0, 3])
        np.testing.assert_array_equal(adjusted[:, :2], q[:, :2])

    def test_fringe_fades_continuously_across_ink_threshold(self):
        import clip_export as ce
        edge = np.arange(65, 87, dtype=np.uint8)
        paint = ce._fringe_depth(edge, np.full_like(edge, 42))
        self.assertLess(np.max(np.abs(np.diff(paint))), 1.)
        self.assertEqual(paint[-1], 42.)

    def test_short_span_solver_keeps_tone_peak_and_long_flat_span(self):
        import clip_strokes as cs
        q = np.column_stack((np.arange(9.), np.zeros(9), np.ones(9)))
        tone = np.zeros(9)
        tone[4] = 1.
        curve = cs.simplify(q, .2, .24, tone, arc=cs._arc_lengths(q))
        np.testing.assert_array_equal(curve[:, 0], [0, 3, 4, 5, 8])
        q[:, 0] *= 12
        np.testing.assert_array_equal(cs.simplify(q, .2, .24)[:, 0], [0, 48, 96])

    def test_embedded_database_roundtrip_without_filesystem_locks(self):
        import sqlite3
        from unittest.mock import patch
        from clipvec import container
        if not hasattr(sqlite3.Connection, "deserialize"):
            self.skipTest("This build only provides the file adapter")
        with patch.object(tempfile, "mkstemp", side_effect=OSError("no locks")):
            doc = ClipDocument.new(73, 61)
            doc.db.commit()
            self.assertEqual(tuple(doc.con.execute(
                "select CanvasWidth, CanvasHeight from Canvas").fetchone()), (73, 61))
            self.assertEqual(doc.con.execute("pragma integrity_check").fetchone()[0], "ok")
            doc.db.close()
        with patch.object(container, "_MEMORY_DB", False), tempfile.TemporaryDirectory() as folder:
            with patch.object(tempfile, "tempdir", folder):
                doc = ClipDocument.new(73, 61)
                doc.db.commit()
                self.assertEqual(doc.con.execute("pragma integrity_check").fetchone()[0], "ok")
                doc.db.close()
                self.assertEqual(list(Path(folder).iterdir()), [])

    def test_light_pen_fit_targets_graded_lines_and_falls_back_on_uniform_ink(self):
        import clip_refine as cr
        from unittest.mock import patch
        ink = np.zeros((95, 64), np.uint8)
        lines = []
        for y in range(6, 86, 4):
            x = np.arange(5, 55)
            ink[y, x] = np.where(x < 30, 95, 150)
            lines.append(np.column_stack((x+.5, x*0+y+.5, np.ones(50), ink[y, x]/225.)))
        edge = np.zeros_like(ink)
        before = np.concatenate(lines)
        fitted, pred = cr.fit_light_lines(lines, ink, edge)
        np.testing.assert_array_equal(np.concatenate(lines), before)
        self.assertEqual(list(map(len, lines)), list(map(len, fitted)))
        for old, new in zip(lines, fitted):
            np.testing.assert_array_equal(old[[0, -1], :2], new[[0, -1], :2])
        shade = np.full_like(ink, 100)
        self.assertIsNone(cr.fit_light_lines(lines, ink, edge, shade))
        self.assertGreater(np.sum((pred >= 75) & (ink >= 75)), 950)
        self.assertLess(np.sum((pred >= 75) & (ink == 0)), 30)
        self.assertTrue((np.abs(np.concatenate(fitted)-before) <= [.321, .321, .271, .211]).all())
        self.assertIsNone(cr.fit_light_lines(lines, np.where(ink, 255, 0).astype('uint8'), edge))
        with patch.object(cr, '_brush_contacts', return_value=None):
            self.assertIsNone(cr.fit_light_lines(lines, ink, edge))

    def test_short_fine_accents_skip_existing_ink_and_regular_screen_cells(self):
        import clip_export as ce
        ink = np.zeros((48, 60), np.uint8)
        edge = np.zeros_like(ink)
        for x in (5, 11, 17):
            edge[9, x:x+3] = [56, 100, 80]
        edge[23, 17:21] = [64, 95, 83, 80]
        edge[32, 25] = 165
        edge[40, 40:43] = [70, 96, 105]
        already = np.zeros_like(ink)
        already[40, 40:43] = 110
        line, = ce._light_accents(ink, edge, already)
        self.assertTrue(np.all(line[:, 1] == 23.5))
        self.assertTrue(np.all(line[:, 2] <= 1.))

    def test_light_contour_transfer_takes_only_predicted_coverage(self):
        import clip_export as ce
        residual = np.zeros((15, 20), np.uint8)
        residual[6, 4] = 115
        pixels = np.zeros((4, 7, 4), np.uint8)
        pixels[1, 2:5] = [140, 140, 140, 255]
        records = [({}, None), (dict(left=8, top=5, hidden=False, separation='Wash'), pixels),
                   (dict(hidden=True), None), (dict(hidden=False), None)]
        fringe = residual.copy()
        fringe[6, 10:12] = 115
        pred = np.zeros_like(residual)
        pred[6, 4:11] = 75
        pred[6, 11:13] = 190
        ce._transfer_fringe(records, residual, fringe, pred)
        self.assertEqual(residual[6, 4], 57)
        np.testing.assert_array_equal(records[1][1][1, 2:5, 3], [126, 0, 255])
        self.assertTrue((pixels[1, 2:5, 3] == 255).all())

    def test_screen_pixels_never_transfer_to_fitted_edges(self):
        import clip_export as ce
        residual = np.zeros((10, 12), np.uint8)
        pixels = np.zeros((3, 5, 4), np.uint8)
        pixels[0, 1:4] = [125, 125, 125, 255]
        records = [({}, None), (dict(left=0, top=0, hidden=False, separation='Dots'), pixels),
                   (dict(hidden=True), None), (dict(hidden=False), None)]
        tone = np.full_like(residual, 130)
        ce._transfer_fringe(records, residual, tone, tone)
        np.testing.assert_array_equal(records[1][1][0, 1:4, 3], 255)

    def test_multi_document_calibration_and_duplicate_input(self):
        from importlib.util import module_from_spec, spec_from_file_location
        from unittest.mock import patch
        import clip_refine as cr
        path = Path(__file__).resolve().parents[1] / "tools" / "fit_clip_response.py"
        spec = spec_from_file_location("fit_clip_response", path)
        trainer = module_from_spec(spec)
        spec.loader.exec_module(trainer)
        one, two = Path("first.clip"), Path("second.clip")
        with self.assertRaisesRegex(ValueError, "distinct"):
            trainer.fit_documents([one, one])
        x = np.ones((1100, 2))
        x[:, 1] = np.linspace(-1., 1., len(x))
        first, second = x@np.array([.05, .02]), x@np.array([.03, .04])
        params = np.column_stack((x[:, 0], .5*x[:, 0], x[:, 1]*.3+.5,
                                  x[:, 1]*.2+.3, .2*x[:, 0], .5*x[:, 0]))
        with patch.object(trainer, 'contacts', side_effect=[(params, first), (params, second)]):
            total, weights = trainer.fit_documents([one, two])
        self.assertEqual(total, 2200)
        expected = trainer.fit(trainer._matrix(np.vstack([params, params])), np.r_[first, second])
        np.testing.assert_allclose(weights, expected, atol=1e-7)
        z = np.linspace(0., 1., 65540)
        value = cr._fine_depth(.8+z, .3+z*.6, z*2., z, z)
        self.assertTrue(np.isfinite(value).all())
        self.assertTrue(((value >= 0.) & (value < 1.)).all())

    def test_training_requires_visible_black_vectors_and_empty_other_layers(self):
        from clipvec.vector import Point, Stroke
        from importlib.util import module_from_spec, spec_from_file_location
        path = Path(__file__).resolve().parents[1] / "tools" / "fit_clip_response.py"
        spec = spec_from_file_location("fit_clip_response", path)
        trainer = module_from_spec(spec)
        spec.loader.exec_module(trainer)
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "sample.clip"
            for visible, color, msg in [(False, (0, 0, 0), "visible black"),
                                        (True, (10, 20, 30), "visible black"),
                                        (True, (0, 0, 0), "Hide all artwork")]:
                with self.subTest(visible=visible, color=color):
                    doc = ClipDocument.new(36, 36)
                    layer = doc.vector_layers()[0].layer_id
                    doc.set_strokes(layer, [Stroke([Point(8., 8.), Point(22., 20.)],
                                                   color=color, radius=1., brush_id=doc.default_brush_id())])
                    doc.set_layer_props(layer, visible=visible)
                    doc.add_raster_layer("Layer 1", np.full((36, 36, 4), 255, np.uint8))
                    doc.save(str(file))
                    with self.assertRaisesRegex(ValueError, msg):
                        trainer.contacts(file)

    def test_multiple_gaps_restore_one_stroke_in_either_direction(self):
        import clip_refine as cr
        moved = np.zeros((35, 80), np.uint8)
        lines = []
        for x in [6, 20, 34, 48]:
            moved[14, x:x+11] = 150
            lines.append(np.array([[k+.5, 14.5, .5, .6] for k in (x, x+4, x+7, x+10)]))
        source = moved.copy()
        source[14, 6:59] = np.maximum(source[14, 6:59], 76)
        result, claimed = cr.reconnect([lines[1][::-1], lines[3], lines[2], lines[0]], moved, source)
        self.assertEqual(len(result), 1)
        np.testing.assert_array_equal(claimed, (source > 0) & (moved == 0))
        self.assertTrue((np.diff(result[0][:, 0]) > 0).all() or
                        (np.diff(result[0][:, 0]) < 0).all())
        source[14, 32] = 0
        result, claimed = cr.reconnect(lines, moved, source)
        self.assertEqual(len(result), 2)
        self.assertFalse(claimed[:, 31:34].any())

    def test_local_contrast_preserves_ambiguous_wash_and_screen(self):
        import clip_export as ce
        pen = np.zeros((50, 60, 4), np.uint8)
        for kind, shade, count in [('Wash', 0, 1), ('Wash', 48, 0), ('Dots', 0, 0)]:
            with self.subTest(kind=kind, shade=shade):
                layer = pen.copy()
                for x, level in enumerate([38, 52, 60, 65, 69, 71, 68, 62, 54, 40], 10):
                    layer[23, x] = [255-level]*3+[255]
                records = [({}, pen), (dict(left=0, top=0, hidden=False, separation=kind), layer),
                           ({"hidden": True}, pen), ({"hidden": False}, np.full_like(pen, 255))]
                moved = np.zeros(pen.shape[:2], np.uint8)
                lower = np.full_like(moved, shade)
                lower[23, 10:20] = 255-layer[23, 10:20, 0]
                paths, _ = ce.residual_ridges(records, moved.copy(), moved, moved > 0, lower)
                self.assertEqual(len(paths), count)
                self.assertEqual(np.count_nonzero(moved), 10*count)
                self.assertEqual(np.count_nonzero(records[1][1][:, :, 3]), 10*(1-count))

    def test_learned_brush_is_bounded_and_scale_probes_do_not_wrap_rows(self):
        import clip_refine as cr
        radius = np.linspace(.35, 3.5, 101)
        tone = np.linspace(.1, 1., 101)
        dist = radius*.7
        base = cr._spline_depth(radius, tone, dist)
        pred = cr._learned_depth(radius, tone, dist, tone, tone)
        self.assertTrue(np.isfinite(pred).all() and np.all((pred >= 0) & (pred < 1)))
        self.assertTrue(np.allclose(base[tone < .29], pred[tone < .29]))
        self.assertGreater(np.max(abs(pred-base)), .001)
        self.assertLessEqual(np.max(abs(pred-base)), .100001)
        ink = np.zeros((5, 5), np.uint8)
        ink[0, 0] = ink[1, 0] = ink[0, 2] = 180
        pos = np.array([1, 4, 6])
        ref = np.tile([0., 0., 1., .7], (3, 1))
        cells, probes, sx, sy, zoom = cr._scale_samples(
            pos, np.arange(3), np.array([.5, -.5, .5]), np.zeros(3), ref, ink)
        np.testing.assert_array_equal(cells, [0, 1, 0])
        np.testing.assert_array_equal(probes, [0, 2])
        np.testing.assert_allclose(zoom, 90/255)

    def test_joint_fit_keeps_caps_and_responds_to_shared_ink(self):
        import clip_refine as cr
        ink = np.zeros((26, 68), np.uint8)
        ink[9, 5:62] = 170
        ink[10, 5:62] = 52
        blank = np.zeros_like(ink)
        line = np.array([[x+.5, 10.17, 1.05, .7] for x in range(5, 62, 4)])
        saved = line.copy()
        one, = cr.balance_strokes([line], ink, blank, blank)
        first, second = cr.balance_strokes([line, line.copy()], ink, blank, blank)
        np.testing.assert_array_equal(line, saved)
        np.testing.assert_array_equal(first[[0, -1]], saved[[0, -1]])
        np.testing.assert_allclose(first, second)
        self.assertLess(one[2:-2, 1].mean(), 10.17)
        self.assertLess(first[:, 3].mean(), one[:, 3].mean())
        self.assertTrue((abs(first-saved) <= [.241, .241, .146, .106]).all())

    def test_joint_fit_limits_work_and_keeps_faint_pencil(self):
        import clip_refine as cr
        img = np.zeros((24, 24), np.uint8)
        line = np.array([[.5, 4., .8, .18], [8., 4., .8, .2], [19., 5., .8, .2]])
        result, = cr.balance_strokes([line], img, img, img)
        np.testing.assert_array_equal(result, line)
        far = line.copy()
        far[1, 0] = 300000.
        self.assertIsNone(cr._brush_contacts(far, np.array([3]), img.shape))
        outside = line.copy()
        outside[:, :2] += 100.
        self.assertIsNone(cr._brush_contacts(outside, np.array([3]), img.shape))

    def test_joint_fit_preserves_a_uniform_pencil_near_the_cutoff(self):
        import clip_refine as cr
        ink = np.zeros((40, 135), np.uint8)
        lines = []
        for y, depth, amplitude in [(9, 76, 0), (27, 83, 4)]:
            x = np.arange(5, 130)
            rows = y+np.rint(amplitude*np.sin(x/12.)).astype(int)
            ink[rows, x] = depth
            lines.append(np.column_stack((x+.5, rows+.5, x*0+.99, x*0+.34))[::4])
        blank = np.zeros_like(ink)
        fitted = cr.balance_strokes(lines, ink, blank, blank)
        for before, after in zip(lines, fitted):
            np.testing.assert_array_equal(before, after)

    def test_broad_crossings_and_retained_wash_do_not_widen_a_hairline(self):
        import clip_refine as cr
        ink = np.zeros((26, 68), np.uint8)
        ink[9, 4:62] = 130
        ink[:, 29:36] = 255
        wash = np.zeros_like(ink)
        wash[10, 4:62] = 100
        line = np.array([[x+.5, 9.5, 1., .8] for x in range(4, 62, 4)])
        wide = np.array([[32., 0., 4., 1.], [32., 25., 4., 1.]])
        fitted, fixed = cr.balance_strokes([line, wide], ink, wash, wash)
        np.testing.assert_array_equal(fixed, wide)
        np.testing.assert_array_equal(fitted[7], line[7])
        self.assertLessEqual(fitted[:, 2].max(), 1.)

    def test_graded_ridge_across_layers_transfers_only_once(self):
        import clip_export as ce
        pen = np.zeros((40, 40, 4), np.uint8)
        fragment = np.zeros((30, 28, 4), np.uint8)
        lower = fragment.copy()
        levels = [59, 88, 119, 148, 172, 155, 99, 78, 60]
        for i, v in enumerate(levels):
            (fragment if i < 5 else lower)[3+i, 6+i] = [255-v]*3+[255]
        meta = dict(left=4, top=2, hidden=False)
        rec = [(dict(meta, separation="Ink"), pen), (dict(meta, separation="Detail"), fragment),
               (dict(meta, separation="Wash"), lower), ({"hidden": True}, pen),
               ({"hidden": False}, np.full_like(pen, 255))]
        moved = np.zeros(pen.shape[:2], np.uint8)
        residual = moved.copy()
        protected = ce._shadow_support(rec)
        strokes, fringe = ce.residual_ridges(rec, residual, moved, protected)
        self.assertEqual(len(strokes), 1)
        np.testing.assert_array_equal(moved[moved > 0], levels)
        self.assertFalse(fringe.any())
        self.assertFalse(rec[1][1][:, :, 3].any() or rec[2][1][:, :, 3].any())
        self.assertEqual(len(ce.residual_ridges(rec, residual, moved, protected)[0]), 0)
        # The same corner-touching sequence on a screen layer is ambiguous.
        rec[1] = dict(meta, separation="Dots"), fragment
        rec[2] = dict(meta, separation="Dots"), lower
        moved.fill(0)
        self.assertEqual(len(ce.residual_ridges(rec, residual, moved, protected)[0]), 0)
        self.assertFalse(moved.any())

    def test_ridge_rejects_repetition_hidden_overlap_and_colored_edges(self):
        import clip_export as ce
        pen = np.zeros((84, 84, 4), np.uint8)
        raster, hidden = pen.copy(), pen.copy()
        for i in range(3):
            for j, v in enumerate([80, 91, 119, 135, 107, 90]):
                raster[8+i*10+j, 6+i*10+j] = [255-v]*3+[255]
        for y in [46, 56, 66, 76]:
            raster[y, 12:18] = np.array([171, 138, 116, 104, 129, 153])[:, None]
            raster[y, 12:18, 3] = 255
        hidden[46, 15, 3] = 255
        raster[56, 15, 1] = 200
        raster[66, 15, 3] = 120
        meta = dict(left=0, top=0, hidden=False)
        rec = [(dict(meta, separation="Ink"), pen), (dict(meta, separation="Detail"), raster),
               (dict(meta, separation="Base", hidden=True), hidden),
               ({"hidden": True}, pen), ({"hidden": False}, np.full_like(pen, 255))]
        moved = np.zeros(pen.shape[:2], np.uint8)
        protected = ce._shadow_support(rec)
        protected[76, 15] = True
        lines, _ = ce.residual_ridges(rec, moved.copy(), moved, protected)
        self.assertEqual(len(lines), 0)
        self.assertFalse(moved.any())
        np.testing.assert_array_equal(rec[1][1], raster)

    def test_soft_fragment_recovery_respects_ownership_and_screen_patterns(self):
        import clip_export as ce
        pen = np.zeros((70, 84, 4), np.uint8)
        dots = np.zeros((54, 60, 4), np.uint8)
        wash, hidden = dots.copy(), dots.copy()
        for y in (3, 9, 15, 21):
            wash[y, 4] = [202, 203, 202, 255]
            dots[y, 5:8] = [164, 165, 164, 255]
            wash[y, 8] = [201, 202, 201, 255]
        dots[48, 7:9] = [138, 139, 138, 255]
        wash[48, 6] = [202, 203, 202, 255]
        hidden[9, 5, 3] = 128
        dots[15, 6] = [156, 170, 140, 255]
        dots[21, 5, 3] = 220
        for y in (28, 32, 36):
            dots[y, 5:9] = np.array([184, 151, 151, 183])[:, None]
            dots[y, 5:9, 3] = 255
        dots[43, 5:23:2] = [138, 139, 138, 255]
        meta = dict(left=6, top=4, hidden=False, width=60, height=54)
        records = [(dict(meta, separation="Ink"), pen), (dict(meta, separation="Dots"), dots),
                   (dict(meta, separation="Wash"), wash),
                   (dict(meta, separation="Base", hidden=True), hidden),
                   ({"hidden": True}, pen), ({"hidden": False}, np.full_like(pen, 255))]
        moved = np.zeros(pen.shape[:2], np.uint8)
        strokes = ce.recover_soft_fragments(records, moved, moved.copy(), ce._shadow_support(records))
        self.assertEqual(len(strokes), 1)
        self.assertEqual(np.count_nonzero(moved), 5)
        np.testing.assert_allclose(strokes[0][:, 1], 7.5)
        for i, plane in [(1, dots), (2, wash), (3, hidden)]:
            np.testing.assert_array_equal(plane[4:], records[i][1][4:])

    def test_iterative_brush_search_and_local_density(self):
        import clip_refine as cr
        target = np.zeros((40, 100), np.uint8)
        target[10, 2:98] = 178
        target[25, 2:98] = 178
        target[25, 33:51] = 94
        target[26, 33:51] = 131
        flat = np.array([[x+.5, 10.5, 1., .75] for x in range(5, 96, 5)])
        curve = flat.copy()
        curve[:, 1] += 15
        lines = [flat, curve]
        before = curve.copy()
        results = [cr.optimize_profiles(lines, target, target*0, rounds=n) for n in (1, 3, 6)]
        for straight, result in results:
            self.assertEqual(len(straight), len(flat))
            self.assertGreater(len(result), len(curve))
            np.testing.assert_array_equal(result[[0, -1]], curve[[0, -1]])
            self.assertTrue(np.all(np.diff(result[:, 0]) > 0))
            self.assertTrue(np.all((result[:, 3] > 0) & (result[:, 3] <= 1)))
            self.assertTrue(np.all(result[:, 2] >= .79))
        self.assertGreater(np.max(abs(results[1][1]-results[0][1])), 0)
        np.testing.assert_array_equal(curve, before)

    def test_faint_runs_between_layers_keep_parallel_strands_separate(self):
        import clip_export as ce
        ink = np.zeros((50, 70, 4), np.uint8)
        mark = np.zeros((40, 50, 4), np.uint8)
        wash = np.zeros_like(mark)
        # The pale samples are genuine ink, not gaps to interpolate.
        for y in (4, 8):
            for x in range(5, 25):
                if x in (5, 6, 10, 11, 14, 15, 18, 19, 20, 23, 24):
                    wash[y, x] = [192, 193, 194, 255]
                else:
                    mark[y, x] = [165, 166, 164, 255]
        mark[18, 5:30:2] = [165, 166, 164, 255]
        wash[18, 6:30:2] = [192, 193, 194, 255]
        for y in (24, 28, 32):
            mark[y, 5:18] = [160, 161, 163, 255]
        layer = dict(left=3, top=2, hidden=False, width=50, height=40)
        records = [(dict(layer, separation="Ink"), ink),
                   (dict(layer, separation="Dots"), mark), (dict(layer, separation="Wash"), wash),
                   ({"hidden": True}, ink), ({"hidden": False}, np.full_like(ink, 255))]
        moved = np.zeros(ink.shape[:2], np.uint8)
        all_lines, rest = ce.prepare_brush_lines(list(records))
        self.assertEqual(len(all_lines), 2)
        self.assertFalse(rest.any())
        lines = ce.recover_faint_runs(records, moved, moved.copy())
        self.assertEqual(len(lines), 2)
        np.testing.assert_allclose(sorted(s[0, 1] for s in lines), [6.5, 10.5])
        for s in lines:
            self.assertGreaterEqual(np.ptp(s[:, 0]), 18)
            self.assertGreater(np.ptp(s[:, 3]), .06)
        for index in (1, 2):
            self.assertFalse(records[index][1][:12, :, 3].any())
            np.testing.assert_array_equal(records[index][1][12:], (mark, wash)[index-1][12:])
        self.assertEqual(np.count_nonzero(moved), 40)

        # Single dips already handled by the first pass must not split
        # the line into two when a longer dip sits between them.
        for x in range(5, 25):
            weak = x in (5, 6, 10, 14, 15, 18, 22)
            wash[[4, 8], x] = [192, 193, 194, 255] if weak else 0
            mark[[4, 8], x] = 0 if weak else [165, 166, 164, 255]
        records[1] = (records[1][0], mark)
        records[2] = (records[2][0], wash)
        lines, _ = ce.prepare_brush_lines(records)
        self.assertEqual(len(lines), 2)
        self.assertGreaterEqual(min(np.ptp(s[:, 0]) for s in lines), 16)

    def test_faint_runs_leave_color_overlays_and_shadow_tips_alone(self):
        import clip_export as ce
        ink = np.zeros((64, 72, 4), np.uint8)
        dots = ink.copy()
        block = ink.copy()
        dots[7, 4:26] = [155, 161, 165, 255]
        dots[12, 4:26] = [155, 156, 155, 245]
        dots[17, 4:26] = dots[22, 4:26] = [155, 156, 155, 255]
        block[17, 4:26, 3] = 180
        dots[20:42, 26:45] = [155, 156, 155, 255]
        # Fringe of an already claimed stroke, and a pair separated by
        # a light trough. Neither is an isolated new stroke.
        dots[47, 4:26] = dots[54:57, 4:26] = [155, 156, 155, 255]
        dots[55, 4:26] = [204, 205, 204, 255]
        layer = dict(left=0, top=0, hidden=False, width=72, height=64)
        records = [(dict(layer, separation="Ink"), ink),
                   (dict(layer, separation="Dots"), dots),
                   (dict(layer, separation="Base", hidden=True), block),
                   ({"hidden": True}, ink), ({"hidden": False}, np.full_like(ink, 255))]
        moved = np.zeros(ink.shape[:2], np.uint8)
        moved[48, 4:26] = 154
        before = moved.copy()
        self.assertFalse(ce.recover_faint_runs(records, moved, moved.copy()))
        np.testing.assert_array_equal(moved, before)
        np.testing.assert_array_equal(records[1][1], dots)

    def test_faint_recovery_rejects_screens_and_split_shadows(self):
        import clip_export as ce
        ink = np.zeros((60, 70, 4), np.uint8)
        dots, wash = ink.copy(), ink.copy()
        dots[2:4, 4:11] = dots[7:10, 4:11] = [122, 123, 122, 255]
        dots[14:23, 8:17][np.eye(9, dtype=bool)] = [122, 123, 122, 255]
        for x in range(4, 28, 3):
            dots[27, x:x+2] = [155, 156, 155, 255]
            wash[27, x+2] = [192, 193, 194, 255]
        dots[39, 6:24] = [130, 131, 132, 255]
        wash[36:43, 24:35] = [80, 81, 82, 255]
        meta = dict(left=0, top=0, hidden=False, width=70, height=60)
        records = [(dict(meta, separation="Ink"), ink), (dict(meta, separation="Dots"), dots),
                   (dict(meta, separation="Wash"), wash),
                   ({"hidden": True}, ink), ({"hidden": False}, np.full_like(ink, 255))]
        lines, rest = ce.prepare_brush_lines(records)
        self.assertFalse(lines)
        self.assertFalse(rest.any())
        np.testing.assert_array_equal(records[1][1], dots)
        np.testing.assert_array_equal(records[2][1], wash)

    def test_multiscale_join_requires_ink_and_consistent_curvature(self):
        import clip_refine as cr
        def line(xs, ys):
            return np.array([[x+.5, y+.5, .5, .65] for x, y in zip(xs, ys)])
        left = line([3, 6, 10, 14], [12, 12, 12, 12])
        right = line([18, 21, 25, 30], [12, 12, 12, 12])
        moved = np.zeros((32, 40), np.uint8)
        moved[12, 3:31] = 160
        moved[12, 15:18] = 0
        ink = moved.copy()
        ink[12, 15:18] = 84
        result, claimed = cr.reconnect([left, right], moved, ink)
        self.assertEqual(len(result), 1)
        self.assertEqual(claimed.sum(), 3)
        self.assertAlmostEqual(result[0][:, 3].min(), 84/255)
        for pattern in ('white', 'wash', 'corner', 'branch', 'parallel', 'crossed'):
            with self.subTest(pattern=pattern):
                source, next_line, existing = ink.copy(), right.copy(), moved.copy()
                if pattern == 'white':
                    source[12, 16] = 0
                if pattern == 'wash':
                    source[4:22, 8:24] = 110
                if pattern == 'corner':
                    next_line[:, 1] += [0, 0, 5, 12]
                if pattern == 'branch':
                    source[5:23, 16] = 150
                if pattern == 'parallel':
                    # Native two-pixel flanks are clear. At half resolution
                    # a second ridge competes with the proposed bridge.
                    source[16, 3:31] = 200
                if pattern == 'crossed':
                    existing[12, 16] = 140
                paths, mask = cr.reconnect([left, next_line], existing, source)
                self.assertEqual(len(paths), 2)
                self.assertFalse(mask.any())

    def test_brush_response_and_pixel_phase(self):
        import clip_refine as cr
        radius = np.array([1., 1., 1., 2.])
        opacity = np.array([1., 1., .45, 1.])
        distance = np.array([0., .5, 0., 1.])
        np.testing.assert_allclose(cr.brush_depth(radius, opacity, distance)*255,
                                   [192, 127, 102, 223], atol=3)

    def test_fitted_profile_moves_toward_subpixel_ink_and_respects_lower_tone(self):
        import clip_refine as cr
        ink = np.zeros((25, 80), np.uint8)
        ink[11:14, 5:75] = np.array([65, 240, 178])[:, None]
        lower = np.zeros_like(ink)
        path = np.array([[x+.5, 12.5, 1.58, .98] for x in range(7, 74, 4)])
        adjusted = cr.fit_profiles([path], ink, lower)[0]
        self.assertGreater(adjusted[3:-3, 1].mean(), 12.5)
        self.assertTrue(np.all(abs(adjusted[:, 1]-12.5) <= .26))
        lower[13] = 68
        ink[:] = 0
        ink[12] = 225
        path[:, 2:] = [1.05, .9]
        clean = cr.fit_profiles([path], ink, np.zeros_like(ink))[0]
        protected = cr.fit_profiles([path], ink, lower)[0]
        self.assertLess(np.mean(protected[:, 1]+protected[:, 2]),
                        np.mean(clean[:, 1]+clean[:, 2]))
        np.testing.assert_array_equal(protected[[0, -1]], path[[0, -1]])

    def test_bridge_only_claims_eligible_pixels_and_respects_cropped_layers(self):
        import clip_export as ce
        pen = np.zeros((32, 60, 4), np.uint8)
        pen[12, 5:45, 3] = 160
        pen[12, 15:18, 3] = 0
        layer = dict(left=9, top=9, width=20, height=12, hidden=False, separation='Wash')
        wash = np.zeros((12, 20, 4), np.uint8)
        wash[3, 6:9] = [170, 171, 172, 255]
        wash[7, 7:13] = [90, 120, 150, 177]
        block = np.zeros_like(wash)
        records = [({'separation': 'Ink', 'hidden': False}, pen), (layer, wash),
                   (dict(layer, hidden=True), block), ({'hidden': True}, pen),
                   ({'hidden': False}, np.full_like(pen, 255))]
        for hidden, overlap, expected in ((True, False, 2), (False, True, 2), (False, False, 1)):
            layer['hidden'] = hidden
            block[3, 7, 3] = 255 if overlap else 0
            current = list(records)
            lines, rest = ce.prepare_brush_lines(current)
            self.assertEqual(len(lines), expected)
            self.assertFalse(rest.any())
            self.assertEqual((current[1][1][3, 6:9, 3] == 0).sum(), 3 if expected == 1 else 0)
            np.testing.assert_array_equal(current[1][1][7], wash[7])
            under = ce._underpaint(current, rest)
            self.assertEqual(under[16, 16], 0 if hidden else 98)
            self.assertFalse(under[0].any())

        wash[3, 9:19] = [160, 161, 161, 255]
        wash[1:7, 14:20] = [160, 161, 161, 255]
        current = list(records)
        lines, _ = ce.prepare_brush_lines(current)
        self.assertEqual(len(lines), 2)
        self.assertTrue(current[1][1][3, 6:9, 3].all())

    def test_curved_tip_direction_uses_arc_distance_before_a_hairpin(self):
        import clip_refine as cr
        path = np.array([[x, y, .6, .6] for x, y in
                         [(12, 10), (10, 10), (7, 10), (3, 10), (3, 13), (12, 13), (22, 13)]])
        direction, _ = cr._endpoint(path)
        np.testing.assert_allclose(direction, [1., 0.])
        self.assertIsNone(cr._endpoint(np.vstack((path, path[:1]))))

    def test_screen_patterns_and_touching_layer_fragments_remain_raster(self):
        import clip_export as ce
        pen = np.zeros((48, 90, 4), np.uint8)
        marks, detail = pen.copy(), pen.copy()
        gray = [120, 122, 122, 255]
        marks[np.arange(4), np.arange(4)] = gray
        marks[9:11, 3:9] = marks[15, 3:7] = gray
        marks[19, 4:6] = detail[19, 6:8] = gray
        for y in range(25, 45, 5):
            marks[y, 8:16] = gray
        layer = dict(left=0, top=0, width=90, height=48, hidden=False)
        records = [({'separation': 'Ink'}, pen), (dict(layer, separation='Dots'), marks),
                   (dict(layer, separation='Detail'), detail), ({'hidden': True}, pen),
                   ({}, np.full_like(pen, 255))]
        alpha, details = ce.detail_ink(records)
        rest = alpha.copy()
        self.assertFalse(ce.residual_accents(records, alpha, rest, details))
        np.testing.assert_array_equal(rest, alpha)
        records[-2][0]['hidden'] = False
        self.assertFalse(ce.detail_ink(records)[0].any())

    def test_layer_transition_requires_direction_and_similar_tone(self):
        import clip_export as ce
        pen = np.zeros((36, 48, 4), np.uint8)
        dots, marks = pen.copy(), pen.copy()
        for y in (4, 12, 20):
            dots[y, 5:10] = [120, 121, 120, 255]
        marks[4, 10:15] = [125, 123, 124, 255]
        marks[12, 10:15] = [30, 31, 30, 255]
        marks[20:25, 10] = [120, 121, 120, 255]
        layer = dict(left=0, top=0, width=48, height=36, hidden=False)
        records = [({'separation': 'Ink'}, pen), (dict(layer, separation='Dots'), dots),
                   (dict(layer, separation='Detail'), marks), ({}, pen), ({}, np.full_like(pen, 255))]
        alpha, details = ce.detail_ink(records)
        rest = alpha.copy()
        strokes = ce.residual_accents(records, alpha, rest, details)
        self.assertEqual(len(strokes), 1)
        self.assertEqual(np.ptp(strokes[0][:, 0]), 9.)
        self.assertTrue(np.all(rest[4, 10:15] == 0))
        self.assertTrue(np.all(rest[12, 10:15] > 0))

    def test_refit_moves_off_center_stroke_without_widening_the_other_side(self):
        import clip_strokes as cs
        alpha = np.zeros((32, 100), np.uint8)
        alpha[14:17, 4:97] = 220
        points = np.array([[x, 15.84, 1.2] for x in range(6, 96, 5)])
        first = cs.evaluate_path(points, alpha)
        score, adjusted, _, _ = cs.refit_edges(first, alpha)
        self.assertGreater(score, first[0])
        self.assertLess(adjusted[2:-2, 1].mean(), 15.84)
        self.assertLessEqual(np.max(adjusted[:, 2]), 1.5)
        np.testing.assert_array_equal(adjusted[[0, -1]], points[[0, -1]])

    def test_residual_accents_require_shape_and_continuous_ink(self):
        import clip_export as ce
        pen = np.zeros((60, 106, 4), np.uint8)
        marks = np.zeros((50, 96, 4), np.uint8)
        marks[4, 7:19] = [130, 132, 131, 255]
        marks[10, 8:24:2] = [125, 125, 125, 255]
        marks[16:18, 7:9] = [120, 120, 120, 255]
        marks[22:25, 7:10] = [120, 120, 120, 255]
        marks[32, 7:19] = [120, 130, 120, 255]
        marks[38, 7:19] = [120, 120, 120, 255]
        marks[42, 7:19] = [120, 120, 120, 255]
        layer = dict(separation='Dots', left=3, top=1, width=96, height=50, hidden=False)
        block = np.zeros_like(marks)
        block[38, 7:19, 3] = 128
        records = [({'separation':'Ink'},pen), (layer,marks),
                   (dict(layer,separation='Base',hidden=True),block),
                   ({},pen), ({},np.full_like(pen,255))]
        alpha, details = ce.detail_ink(records)
        residual = alpha.copy()
        lines = ce.residual_accents(records, alpha, residual, details)
        self.assertEqual(len(lines), 2)
        self.assertTrue(all(np.ptp(s[:, 0]) >= 10 for s in lines))
        taken = np.zeros_like(marks[:, :, 3], bool)
        for i, _, take in details:
            self.assertEqual(i, 1)
            taken |= take & (residual[1:51, 3:99] == 0)
        self.assertEqual(taken.sum(), 24)
        self.assertTrue(taken[[4, 42], 7:19].all())
        layer['hidden'] = True
        self.assertFalse(ce.residual_accents(records, alpha, residual, []))

    def test_short_fragments_need_aligned_support_across_a_faint_gap(self):
        import clip_export as ce
        pen = np.zeros((36, 64, 4), np.uint8)
        dots, wash = pen.copy(), pen.copy()
        for y in (4, 12, 20, 28):
            dots[y, 12:15] = dots[y, 16:19] = [135, 136, 137, 255]
        wash[4, 15] = [193, 194, 195, 255]
        wash[12, 15] = [193, 199, 195, 255]
        wash[20, 15] = [243, 243, 243, 255]
        # A screen of isolated dots must not turn into long pencil strokes.
        dots[4, 30:60:2] = [100, 100, 100, 255]
        wash[4, 31:59:2] = [190, 190, 190, 255]
        layer = dict(left=0, top=0, width=64, height=36, hidden=False)
        records = [({'separation': 'Ink'}, pen), (dict(layer, separation='Dots'), dots),
                   (dict(layer, separation='Wash'), wash), ({}, pen), ({}, np.full_like(pen, 255))]
        alpha, details = ce.detail_ink(records)
        rest = alpha.copy()
        lines = ce.residual_accents(records, alpha, rest, details)
        self.assertEqual(len(lines), 1)
        self.assertAlmostEqual(np.ptp(lines[0][:, 0]), 6.)
        self.assertLess(lines[0][:, 3].min(), .28)
        self.assertTrue(any(i == 2 and take[4, 15] for i, _, take in details))

    def test_curved_accent_stays_inside_its_ink_and_leaves_round_dots(self):
        import clip_export as ce
        pen = np.zeros((30, 64, 4), np.uint8)
        marks = np.zeros_like(pen)
        x = np.arange(9, 26)
        y = 7+np.rint(.05*(x-17)**2).astype(int)
        marks[y, x] = [150, 152, 150, 255]
        marks[15:18, 20:23] = [140, 140, 140, 255]
        marks[21:23, 8:10] = marks[21:23, 12:14] = [160, 160, 160, 255]
        layer = dict(left=0, top=0, width=64, height=30, hidden=False, separation='Dots')
        records = [({'separation': 'Ink'}, pen), (layer, marks), ({}, pen), ({}, np.full_like(pen, 255))]
        alpha, details = ce.detail_ink(records)
        strokes = ce.residual_accents(records, alpha, alpha.copy(), details)
        self.assertEqual(len(strokes), 1)
        area, predicted = paint_path(strokes[0], alpha.shape)
        self.assertEqual(predicted.sum(), len(x))
        self.assertFalse(np.any(predicted & (marks[area][:, :, 3] == 0)))

    def test_hairline_calibration_preserves_tone_and_broad_radius(self):
        samples = np.array([[0, 0, .5, 1.], [1, 0, .5, .15], [2, 0, 6., .65]])
        radii = brush_radii(samples)
        self.assertTrue(.5 <= radii[0] < radii[1] < 1.09)
        self.assertAlmostEqual(radii[2], 6.46)
        np.testing.assert_allclose(brush_opacity(samples, radii), [1., .15, .65])

    def test_faint_pencil_and_halftone_have_different_ownership(self):
        ink = np.zeros((64, 150), np.uint8)
        ink[11, 6:135] = 24
        ink[20, 6:135] = 48
        ink[27:30, 70:73] = 40
        ink[35:58, 20:100] = 44
        strokes, rest = split_ink(ink)
        self.assertEqual(len(strokes), 2)
        self.assertFalse(rest[:24].any())
        np.testing.assert_array_equal(rest[24:], ink[24:])
        for stroke, level in zip(sorted(strokes, key=lambda s: s[0, 1]), (24, 48)):
            np.testing.assert_allclose(stroke[:, 3], level/255)

    def test_detail_is_cropped_visible_neutral_and_supported(self):
        pen = np.zeros((70, 100, 4), np.uint8)
        pixels = np.zeros((40, 60, 4), np.uint8)
        pixels[5, 4:54] = [209, 209, 209, 255]
        pixels[10, 4:54] = [175, 175, 171, 255]
        pixels[15, 4:54] = [175, 175, 170, 255]
        pixels[20:36, 8:40] = [199, 199, 199, 255]
        layer = dict(separation='Detail', left=9, top=6, width=60, height=40, hidden=False)
        records = [({'separation': 'Ink'}, pen), (layer, pixels), ({}, pen), ({}, np.full_like(pen, 255))]
        alpha, details = detail_ink(records)
        self.assertEqual(len(details), 1)
        np.testing.assert_array_equal(details[0][2], alpha[6:46, 9:69] > 0)
        self.assertEqual(np.count_nonzero(alpha), 100)
        self.assertTrue(np.all(alpha[11, 13:63] == 46))
        self.assertTrue(np.all(alpha[16, 13:63] == 80))
        self.assertFalse(alpha[21].any())
        for role in ('Dots', 'Shadow 1'):
            records[1] = (dict(layer, separation=role), pixels)
            self.assertFalse(detail_ink(records)[0].any())
        records[1] = (layer, pixels)
        blocked = records[:2]+[(dict(layer, separation='Base'), pixels)]+records[2:]
        self.assertFalse(detail_ink(blocked)[0].any())
        records[-1][1][:, :, 0] = 240
        self.assertFalse(detail_ink(records)[0].any())
        records[-1][1][:, :, 0] = 255
        layer['hidden'] = True
        self.assertFalse(detail_ink(records)[0].any())
        self.assertFalse(pen.any())

    def test_neutral_fragments_bridge_ink_but_respect_luminance_and_layer(self):
        pen = np.zeros((64, 100, 4), np.uint8)
        pen[9, 8:92, 3] = 75
        pen[9, 48:51, 3] = 0
        marks = np.zeros_like(pen)
        marks[9, 48:51] = [178, 181, 182, 255]  # luminance 180
        marks[18, 10:90] = [179, 182, 183, 255]  # luminance 181
        marks[24, 10:90] = [150, 154, 152, 254]
        marks[30, 10:90] = [110, 115, 112, 255]
        marks[38:56, 15:85] = [96, 97, 100, 255]
        layer = dict(left=0, top=0, width=100, height=64, hidden=False)
        for role in ('Detail', 'Hatching', 'Wash', 'Dots', 'Color line'):
            with self.subTest(role=role):
                records = [({'separation': 'Ink'}, pen), (dict(layer, separation=role), marks),
                           ({}, pen), ({}, np.full_like(pen, 255))]
                alpha, _ = detail_ink(records)
                if role in ('Detail', 'Hatching'):
                    np.testing.assert_array_equal(alpha[9, 8:92], 75)
                    strokes, _ = split_ink(alpha, pen=pen[:, :, 3])
                    self.assertEqual(len(strokes), 1)
                    self.assertGreater(np.ptp(strokes[0][:, 0]), 80)
                else:
                    np.testing.assert_array_equal(alpha, pen[:, :, 3])
                self.assertFalse(alpha[10:].any())

    def test_shadow_tip_is_not_detached_from_its_fill(self):
        pen = np.zeros((48, 128, 4), np.uint8)
        y, x = np.mgrid[:48, :128]
        wedge = (x >= 10) & (x < 110) & (abs(y-26) <= (x-10)//10)
        layer = dict(left=0, top=0, width=128, height=48, hidden=False, separation='Detail')
        for value in ([155, 155, 155, 255], [155, 152, 153, 255]):
            pixels = np.zeros_like(pen)
            pixels[wedge] = value
            pixels[5, 10:110] = value
            alpha, _ = detail_ink([({'separation': 'Ink'}, pen), (layer, pixels),
                                   ({}, pen), ({}, np.full_like(pen, 255))])
            self.assertFalse(alpha[wedge].any())
            self.assertTrue(alpha[5, 10:110].all())

    def test_saved_clip_moves_only_fitted_fragments_from_cropped_layers(self):
        pen = np.zeros((80, 128, 4), np.uint8)
        detail = np.zeros((35, 98, 4), np.uint8)
        hatch = np.zeros_like(detail)
        detail[2, 2:90] = [120, 124, 122, 255]
        detail[10, 4:7] = [110, 111, 114, 255]  # too short
        detail[17, 2:90] = [112, 117, 116, 255]  # chromatic
        detail[24, 2:90] = [123, 123, 123, 255]
        hatch[7, 2:90] = [161, 162, 164, 255]
        hatch[14, 2:90] = [135, 136, 139, 255]
        pen[50, 12:100, 3] = 180  # overlaps the second hatch
        paper = np.full_like(pen, 255)
        records = [('ink', 'Ink', 0, 0, pen), ('fill', 'Detail', 10, 5, detail),
                   ('fill', 'Hatching', 10, 36, hatch), ('source', 'Original', 0, 0, paper),
                   ('paper', 'Paper', 0, 0, paper)]
        meta = [dict(kind=k, name=name, separation=name, left=x, top=y,
                     width=p.shape[1], height=p.shape[0], hidden=(k == 'source'))
                for k, name, x, y, p in records]
        header = json.dumps(dict(width=128, height=80, layers=meta)).encode()
        with tempfile.TemporaryDirectory() as tmp:
            src, dst = Path(tmp)/'layers.gz', Path(tmp)/'result.clip'
            with gzip.open(src, 'wb') as stream:
                stream.write(struct.pack('<I', len(header))+header)
                for *_, pixels in records:
                    stream.write(pixels.tobytes())
            write_clip(src, dst)
            doc = ClipDocument.load(str(dst))
            ids = {row['LayerName']: row['MainId'] for row in doc.layer_rows()}
            saved = layer_render(doc.clip, doc.db, ids['Detail'])
            self.assertFalse(saved[7, 12:100, 3].any())
            self.assertFalse(saved[29, 12:100, 3].any())
            np.testing.assert_array_equal(saved[15, 14:17], detail[10, 4:7])
            np.testing.assert_array_equal(saved[22, 12:100], detail[17, 2:90])
            saved = layer_render(doc.clip, doc.db, ids['Hatching'])
            self.assertFalse(saved[43, 12:100, 3].any())
            np.testing.assert_array_equal(saved[50, 12:100], hatch[14, 2:90])
            self.assertEqual(len(doc.vector_layers()[0].strokes), 4)
            from clip_export import write_vectors
            packet = Path(tmp)/'strokes.bin'
            self.assertEqual(write_vectors(src, packet)["strokes"], 4)
            with gzip.open(packet, 'rb') as stream:
                info = json.loads(stream.read(struct.unpack('<I', stream.read(4))[0]))
                self.assertEqual(len(info["strokes"]), 4)
                self.assertIn(1, info["planes"])
                for level, points in info["strokes"]:
                    self.assertIn(level, (1, 2, 3, 4))
                    self.assertTrue(all(r > 0 for x, y, r in points))
                for index in info["planes"]:
                    layer = meta[index]
                    plane = np.frombuffer(stream.read(layer["height"]*layer["width"]), dtype=np.uint8)
                    if index == 1:
                        self.assertFalse(plane.reshape(detail.shape[:2])[7, 12:100].any())
                self.assertEqual(stream.read(), b'')
            meta[0]['hidden'] = True
            header = json.dumps(dict(width=128, height=80, layers=meta)).encode()
            with gzip.open(src, 'wb') as stream:
                stream.write(struct.pack('<I', len(header))+header)
                for *_, pixels in records:
                    stream.write(pixels.tobytes())
            write_clip(src, dst)
            result = ClipDocument.load(str(dst))
            vector = result.vector_layers()[0]
            self.assertTrue(all(not r['LayerVisibility'] for r in result.layer_rows()
                                if r['MainId'] == vector.layer_id))

    def test_pencil_crosses_layer_boundaries_without_absorbing_dots(self):
        pen = np.zeros((40, 120, 4), np.uint8)
        gray = pen.copy()
        dots = pen.copy()
        gray[10, 6:114] = [235, 235, 235, 255]
        gray[10, 59:62] = 0
        dots[10, 59:62] = [235, 235, 235, 255]
        dots[20:22, 59:61] = [60, 60, 60, 255]
        layer = dict(left=0, top=0, width=120, height=40, hidden=False)
        records = [({'separation': 'Ink'}, pen), (dict(layer, separation='Dots'), dots),
                   (dict(layer, separation='Wash'), gray), ({}, pen), ({}, np.full_like(pen, 255))]
        alpha, _ = detail_ink(records)
        lines, rest = split_ink(alpha, pen=pen[:, :, 3])
        self.assertEqual(len(lines), 1)
        self.assertGreater(np.ptp(lines[0][:, 0]), 105)
        self.assertFalse(rest.any())
        self.assertFalse(alpha[20:].any())

    def test_adjacent_crossings_use_their_own_arms(self):
        for gap in (9, 12, 15, 18):
            for width in (1, 3):
                mask = np.zeros((200, 200), np.uint8)
                mask[99:99+width, 10:190] = 255
                columns = range(30, 171, gap)
                for x in columns:
                    mask[20:180, x:x+width] = 255
                strokes, _ = split_ink(mask)
                self.assertEqual(len(strokes), len(columns)+1)
                self.assertEqual(sum(np.ptp(s[:, 0]) > 170 for s in strokes), 1)
                self.assertEqual(sum(np.ptp(s[:, 1]) > 150 for s in strokes), len(columns))

    def test_page_tone_changes_density_on_curves_but_not_flat_runs(self):
        x = np.arange(5, 150)
        def counts(tone):
            mask = np.zeros((210, 155), np.uint8)
            mask[(40+6*np.sin(x/8)).astype(int), x] = 255
            mask[60:200:7, 5:150] = tone
            strokes, _ = split_ink(mask)
            self.assertEqual(len(strokes), 21)
            return sorted(len(s) for s in strokes)
        light, dark = counts(45), counts(255)
        self.assertGreater(light[-1], dark[-1])
        self.assertEqual(light[:-1], dark[:-1])

    def test_rotated_crossings_keep_two_end_to_end_paths(self):
        y, x = np.mgrid[-72:73, -72:73]
        def line_mask(degrees, width):
            theta = np.deg2rad(degrees)
            shift = 0 if width % 2 else .45
            return abs(y*np.cos(theta)-x*np.sin(theta)+shift) < width/2
        for w1, w2 in [(1, 1), (1, 3), (1, 5), (2, 4), (3, 5), (3, 3), (5, 5)]:
            for angle in [15, 25, 35, 45, 60, 75, 90]:
                for base in [0, 17, 42]:
                    with self.subTest(widths=(w1, w2), base=base, angle=angle):
                        mask = line_mask(base, w1) | line_mask(base+angle, w2)
                        strokes, _ = split_ink((mask & (x*x+y*y <= 3600)).astype(np.uint8)*255)
                        self.assertEqual(len(strokes), 2)
                        for stroke in strokes:
                            a, b = stroke[[0, -1], :2]
                            self.assertGreater(np.linalg.norm(a-b), 105)
                            self.assertLess(np.linalg.norm(a+b-145), 9)

    def test_short_ink_accents_are_editable_and_dots_are_retained(self):
        alpha = np.zeros((32, 40), np.uint8)
        alpha[8, 5:11] = 255
        alpha[12:18, 23] = 255
        alpha[23:25, 6:8] = 255
        strokes, rest = split_ink(alpha)
        self.assertEqual(len(strokes), 2)
        np.testing.assert_array_equal(rest[23:25, 6:8], 255)
        np.testing.assert_array_equal(self.render(strokes, rest), alpha > 0)

    def test_mixed_width_parallel_lines_do_not_turn_into_fills(self):
        ink = np.zeros((370, 340), np.uint8)
        for width in range(1, 13):
            y = 30*width-20
            ink[y:y+width, 24:310] = 255
        ink[245:280, 3:19] = 255
        lines, rest = split_ink(ink)
        long = [s for s in lines if np.ptp(s[:, 0]) > 260]
        self.assertEqual(len(long), 12)
        self.assertFalse(rest[:, 55:285].any())
        np.testing.assert_array_equal(rest[249:274, 5:17], ink[249:274, 5:17])

    def test_translucent_fringe_moves_but_nearby_marks_survive(self):
        ink = np.zeros((40, 128), np.uint8)
        ink[15:19, 10:120] = 35
        ink[16:18, 10:120] = 255
        ink[13, 60] = 33
        ink[14, 80] = 170
        lines, rest = split_ink(ink)
        self.assertEqual(len(lines), 1)
        self.assertFalse(rest[15:19, 20:70].any())
        self.assertEqual(rest[13, 60], 33)
        self.assertEqual(rest[15, 80], 35)
        self.assertEqual(rest[14, 80], 170)

    def test_near_diagonal_hatching_does_not_switch_strands(self):
        y, x = np.mgrid[:240, :240]
        for slope in (.96, 1, 1.04):
            delta = y-20-x*slope
            mask = ((abs(delta) < 1.5) | (abs(delta-7) < 1.5)) & (x>10) & (x<190)
            lines, _ = split_ink(mask.astype(np.uint8)*255)
            self.assertEqual(len(lines), 2)
            for line in lines:
                self.assertLess(np.ptp(line[:, 1]-slope*line[:, 0]), 3)
                self.assertGreater(np.ptp(line[:, 0]), 170)

    def test_closed_flat_sided_loop_is_not_an_open_cap(self):
        ink = np.zeros((60, 110), np.uint8)
        ink[8:52, 10:100] = 255
        ink[12:48, 14:96] = 0
        lines, rest = split_ink(ink)
        self.assertEqual(len(lines), 1)
        np.testing.assert_allclose(lines[0][0, :2], lines[0][-1, :2])
        self.assertFalse(self.render(lines, rest)[14:46, 16:94].any())

    def test_even_widths_move_without_a_raster_rail(self):
        for width in (2, 4, 6, 8):
            ink = np.zeros((64, 200), np.uint8)
            ink[24:24+width, 10:190] = 255
            for source in (ink, ink.T):
                with self.subTest(width=width, shape=source.shape):
                    strokes, residual = split_ink(source)
                    self.assertEqual(len(strokes), 1)
                    center = 24 + width/2
                    axis = int(source.shape[0] == 64)
                    mid = strokes[0][1:-1]
                    np.testing.assert_allclose(mid[:, axis], center, atol=.15)
                    self.assertFalse((residual if axis else residual.T)[:, 20:-20].any())
                    self.assertFalse((self.render(strokes, residual) & (source == 0)).any())

    def test_curved_hair_keeps_its_edges_editable(self):
        y, x = np.mgrid[:160, :320]
        for width in (2, 3, 5):
            mask = abs(y-80-36*np.sin(x/43)) < width/2
            strokes, residual = split_ink(mask.astype(np.uint8)*255)
            self.assertEqual(len(strokes), 1)
            painted = self.render(strokes, np.zeros_like(residual))
            self.assertGreater(np.count_nonzero(painted & mask), .94*mask.sum())
            self.assertLess(np.count_nonzero(painted & ~mask), .035*mask.sum())

    def test_crossing_preserves_both_directions(self):
        y, x = np.mgrid[-100:101, -100:101]
        for degree in (10, 15, 20, 25, 30, 45, 60, 90):
            a = np.radians(degree)
            base = (abs(y) <= 1) & (abs(x) <= 80)
            slash = (abs(y*np.cos(a)-x*np.sin(a)) < 1.5) & (x*x+y*y <= 80**2)
            for flip in (False, True):
                ink = (base | slash).astype(np.uint8)*255
                if flip:
                    ink = ink.T
                with self.subTest(degree=degree, flip=flip):
                    strokes, residual = split_ink(ink)
                    self.assertEqual(len(strokes), 2)
                    for s in strokes:
                        self.assertGreater(np.linalg.norm(s[-1,:2]-s[0,:2]), 145)
                        self.assertLess(np.linalg.norm(s[-1,:2]+s[0,:2]-201), 6)
                    model = self.render(strokes, residual)
                    self.assertFalse(np.any((ink>0) & ~model))

    def test_padding_invariance(self):
        for w in (3, 7, 9, 11, 13):
            outputs = []
            for n in (201, 1081):
                ink = np.zeros((n,n), np.uint8)
                k = n//2
                ink[k-w//2:k+w//2+1,k-80:k+81] = 255
                strokes, rest = split_ink(ink)
                self.assertEqual(len(strokes), 1)
                self.assertLess(np.count_nonzero(rest), .04*np.count_nonzero(ink))
                outputs.append(strokes[0] - [k,k,0,0])
            np.testing.assert_allclose(*outputs)

    def test_closed_mouth_and_t_junction(self):
        y, x = np.mgrid[-48:49, -48:49]
        for r in (4,8,16):
            ring = (abs(np.hypot(x,y)-r)<1.5).astype(np.uint8)*255
            lines, rest = split_ink(ring)
            self.assertEqual(len(lines),1)
            self.assertFalse(self.render(lines,rest)[48,48])
            np.testing.assert_allclose(lines[0][0,:2],lines[0][-1,:2])
        ink = ((abs(y)<=1)|((abs(x)<=1)&(y<0))).astype(np.uint8)*255
        lines, rest = split_ink(ink)
        self.assertEqual(len(lines),2)
        self.assertTrue(any(np.ptp(line[:,0])>85 for line in lines))
        self.assertFalse(self.render(lines,rest)[60,48])

    def test_cross_retains_two_selectable_through_strokes(self):
        ink = np.zeros((72, 72), dtype=np.uint8)
        ink[34:39, 8:64] = 255
        ink[8:64, 34:39] = 255
        strokes, residual = split_ink(ink)
        self.assertEqual(len(strokes), 2)
        spans = sorted((round(np.ptp(s[:, 0])), round(np.ptp(s[:, 1]))) for s in strokes)
        self.assertGreater(spans[0][1], 45)
        self.assertGreater(spans[1][0], 45)
        self.assertLess(np.count_nonzero(residual), np.count_nonzero(ink) * 0.15)
        self.assertFalse(np.any(residual[ink == 0]))

    def test_line_attached_to_black_fill_can_be_edited_without_erasing_fill(self):
        ink = np.zeros((96, 110), dtype=np.uint8)
        ink[25:67, 54:90] = 255
        ink[44:49, 10:55] = 255
        ink[32:42, 65:78] = 0
        strokes, residual = split_ink(ink)
        self.assertTrue(any(np.ptp(stroke[:, 0]) > 30 for stroke in strokes))
        np.testing.assert_array_equal(residual[27:65, 58:87], ink[27:65, 58:87])
        self.assertLess(np.count_nonzero(residual[44:49, 13:49]), 20)

    def test_dense_parallel_hatching_stays_separate_and_preserves_silhouette(self):
        ink = np.zeros((80, 96), dtype=np.uint8)
        for y in range(10, 70, 5):
            ink[y:y + 2, 12:82] = 255
        strokes, residual = split_ink(ink)
        self.assertEqual(len(strokes), 12)
        model = self.render(strokes, residual)
        self.assertLess(np.count_nonzero(model & (ink == 0)), 0.02 * np.count_nonzero(ink))
        self.assertGreater(np.count_nonzero(model & (ink > 0)), 0.98 * np.count_nonzero(ink))

    def test_short_acute_branch_does_not_steal_the_straight_path(self):
        ink = np.zeros((80, 110), dtype=np.uint8)
        ink[39:42, 10:100] = 255
        for shift in (-1, 0, 1):
            y, x = line(40 + shift, 52, 24 + shift, 83)
            ink[y, x] = 255
        strokes, residual = split_ink(ink)
        straight = [s for s in strokes if np.ptp(s[:, 0]) > 80]
        self.assertEqual(len(straight), 1)
        self.assertLess(np.ptp(straight[0][:, 1]), 4)
        model = self.render(strokes, residual)
        self.assertLess(np.count_nonzero(model & (ink == 0)), 0.08 * np.count_nonzero(ink))

    def test_midgray_stroke_can_be_edited_without_darkening_to_black(self):
        ink = np.zeros((64, 80), dtype=np.uint8)
        ink[29:32, 12:71] = 170
        strokes, residual = split_ink(ink)
        self.assertEqual(len(strokes), 1)
        np.testing.assert_allclose(strokes[0][:, 3], 170 / 255, atol=0.05)
        self.assertLess(np.count_nonzero(residual), np.count_nonzero(ink) * 0.12)

    @staticmethod
    def render(strokes, residual):
        model = residual > 0
        for stroke in strokes:
            region, mask = paint_path(stroke, residual.shape)
            model[region] |= mask
        return model

    def test_blank_and_isolated_ink_dots_stay_intact(self):
        ink = np.zeros((64, 64), dtype=np.uint8)
        ink[30, 25] = 255
        ink[20:22, 40:42] = 180
        lines, residual = split_ink(ink)
        self.assertEqual(lines, [])
        np.testing.assert_array_equal(residual, ink)


if __name__ == "__main__":
    unittest.main()
