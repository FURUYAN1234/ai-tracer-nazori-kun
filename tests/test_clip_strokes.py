import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from clip_strokes import paint_path, split_ink
from skimage.draw import line


class ClipStrokesTests(unittest.TestCase):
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
