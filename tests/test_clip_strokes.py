import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from clip_strokes import paint_path, split_ink
from skimage.draw import line


class ClipStrokesTests(unittest.TestCase):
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
