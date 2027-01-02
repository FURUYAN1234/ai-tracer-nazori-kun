import gzip
import json
import struct
import sys
import tempfile
import time
import unittest
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "vendor" / "clipvec")]

from clip_export import write_clip
from clip_folders import (
    MAX_PANELS,
    MAX_TOTAL_LAYERS,
    _add_folder_fast,
    _capture_template,
    _halve_cropped,
    build_panel_map,
    organize_clip_document,
    stroke_owner,
    validate_organization,
)
from clipvec.document import ClipDocument
from clipvec.raster import layer_render


def write_payload(path, width, height, records, organization=None, hide_colors=False):
    meta = [
        dict(
            kind=kind,
            name=name,
            **({"separation": sep} if sep is not None else {}),
            left=x,
            top=y,
            width=pixels.shape[1],
            height=pixels.shape[0],
            hidden=hidden,
        )
        for kind, name, sep, x, y, pixels, hidden in records
    ]
    descriptor = {"width": width, "height": height, "layers": meta}
    if organization is not None:
        descriptor["organization"] = organization
    if hide_colors:
        descriptor["hideColors"] = True
    header = json.dumps(descriptor).encode("utf-8")
    with gzip.open(path, "wb") as stream:
        stream.write(struct.pack("<I", len(header)) + header)
        for *_, pixels, _ in records:
            stream.write(np.ascontiguousarray(pixels, dtype=np.uint8).tobytes())


def tree_structure(doc):
    """Return nested top-to-bottom list matching CSP layer panel order."""
    rows = list(doc.layer_tree())
    root = doc.con.execute("SELECT CanvasRootFolder FROM Canvas").fetchone()[0]
    by_parent = {}
    for _, row, parent in rows:
        by_parent.setdefault(parent, []).append(row)

    def build(parent_id):
        nodes = []
        # layer_tree() yields bottom-to-top; CSP panel shows top-to-bottom.
        for row in reversed(by_parent.get(parent_id, [])):
            node = {
                "id": row["MainId"],
                "name": row["LayerName"],
                "folder": bool(row["LayerFolder"]),
                "visible": bool(row["LayerVisibility"]),
            }
            if node["folder"]:
                node["children"] = build(row["MainId"])
            nodes.append(node)
        return nodes

    return build(root)


class ClipFoldersTests(unittest.TestCase):
    def test_cropped_tiles_and_mipmaps_match_full_canvas(self):
        from clipvec.raster import decode_offscreen, halve
        from clip_folders import _encode_offscreen_cropped, _halve_cropped
        opaque = np.full((2, 2, 4), [80, 128, 245, 255], dtype=np.uint8)
        np.testing.assert_array_equal(halve(opaque), opaque[:1, :1])
        transparent = np.zeros((2, 2, 4), dtype=np.uint8)
        transparent[0, 0] = [180, 50, 20, 128]
        np.testing.assert_array_equal(halve(transparent)[0, 0], [180, 50, 20, 32])
        rng = np.random.default_rng(42)
        for w, h, x, y, cw, ch in [(865, 523, 251, 251, 614, 272), (815, 561, 513, 257, 275, 41)]:
            crop = rng.integers(0, 256, (ch, cw, 4), dtype=np.uint8)
            full = np.zeros((h, w, 4), dtype=np.uint8)
            full[y:y+ch, x:x+cw] = crop
            for _ in range(4):
                decoded = decode_offscreen(*_encode_offscreen_cropped(w, h, x, y, crop))
                np.testing.assert_array_equal(decoded, full)
                w, h, x, y, crop = _halve_cropped(w, h, x, y, crop)
                full = halve(full)

    def _sample_separation_records(self):
        w, h = 128, 128
        pen = np.zeros((h, w, 4), np.uint8)
        # Stroke fully inside panel 1 (8..56, 8..56)
        pen[24:27, 14:50, 3] = 255
        # Stroke fully inside panel 2 (68..120, 68..120)
        pen[76:112, 92:95, 3] = 255
        # Crossing stroke spanning panel 1 -> margin -> panel 2 (diagonal/horizontal at y=45..80? horizontal at y=60 in margin + crossing)
        pen[60:62, 6:122, 3] = 255

        solid = np.zeros((h, w, 4), np.uint8)
        solid[34:46, 16:30] = [0, 0, 0, 255]  # in panel 1

        base = np.zeros((h, w, 4), np.uint8)
        base[12:50, 12:50] = [210, 100, 90, 255]   # panel 1
        base[72:114, 72:114] = [80, 140, 210, 255]  # panel 2

        shadow = np.zeros((h, w, 4), np.uint8)
        shadow[38:50, 38:50] = [140, 60, 55, 255]  # panel 1

        guide = np.zeros((h, w, 4), np.uint8)
        guide[38, 38:50] = [62, 110, 245, 255]  # panel 1, hidden

        paper = np.full((h, w, 4), 255, np.uint8)
        records = [
            ("ink", "主線", "Ink", 0, 0, pen, False),
            ("fill", "黒ベタ", "Solid", 0, 0, solid, False),
            ("fill", "基本色", "Base", 0, 0, base, False),
            ("fill", "1影", "Shadow 1", 0, 0, shadow, False),
            ("fill", "影の境界線", "Shadow guide", 0, 0, guide, True),
            ("source", "元絵", None, 0, 0, paper, True),
            ("paper", "用紙", "Paper", 0, 0, paper, False),
        ]
        return w, h, records, base, solid

    def test_materials_mode_groups_separation_layers_and_preserves_strokes(self):
        w, h, records, _, _ = self._sample_separation_records()
        with tempfile.TemporaryDirectory() as tmp:
            src_legacy = Path(tmp) / "legacy.gz"
            dst_legacy = Path(tmp) / "legacy.clip"
            src_mat = Path(tmp) / "mat.gz"
            dst_mat = Path(tmp) / "mat.clip"
            write_payload(src_legacy, w, h, records, None)
            write_payload(src_mat, w, h, records, {"mode": "materials"})
            legacy_info = write_clip(src_legacy, dst_legacy)
            mat_info = write_clip(src_mat, dst_mat)
            self.assertEqual(mat_info["strokes"], legacy_info["strokes"])
            self.assertGreaterEqual(mat_info["strokes"], 3)

            doc = ClipDocument.load(str(dst_mat))
            try:
                tree = tree_structure(doc)
                self.assertEqual(
                    [n["name"] for n in tree],
                    ["線画", "ベタ・トーン", "塗り・影", "ガイド", "元絵", "用紙"],
                )
                self.assertTrue(all(n["folder"] for n in tree[:4]))
                self.assertFalse(tree[4]["visible"])  # 元絵 hidden
                line_names = [c["name"] for c in tree[0]["children"]]
                self.assertEqual(line_names[0], "ペン線（ベクター）")
                self.assertTrue(set(line_names).issubset({"ペン線（ベクター）", "残りの線・ベタ（ラスター）"}))
                self.assertEqual([c["name"] for c in tree[1]["children"]], ["黒ベタ"])
                self.assertEqual([c["name"] for c in tree[2]["children"]], ["1影", "基本色"])
                self.assertEqual([c["name"] for c in tree[3]["children"]], ["影の境界線"])
                self.assertFalse(tree[3]["children"][0]["visible"])
                self.assertEqual(len(doc.vector_layers()), 1)
                self.assertEqual(len(doc.vector_layers()[0].strokes), legacy_info["strokes"])
            finally:
                doc.db.close()

    def test_panels_mode_splits_materials_and_keeps_crossing_strokes_unbroken_in_common(self):
        w, h, records, base, solid = self._sample_separation_records()
        panels = [
            {"x": 8, "y": 8, "width": 48, "height": 48},
            {"x": 68, "y": 68, "width": 52, "height": 52},
            {"x": 72, "y": 8, "width": 44, "height": 44},  # Empty panel
        ]
        with tempfile.TemporaryDirectory() as tmp:
            src_legacy = Path(tmp) / "legacy.gz"
            dst_legacy = Path(tmp) / "legacy.clip"
            src_pan = Path(tmp) / "panels.gz"
            dst_pan = Path(tmp) / "panels.clip"
            write_payload(src_legacy, w, h, records, None)
            write_payload(src_pan, w, h, records, {"mode": "panels", "panels": panels})
            legacy_info = write_clip(src_legacy, dst_legacy)
            pan_info = write_clip(src_pan, dst_pan)
            self.assertEqual(pan_info["strokes"], legacy_info["strokes"])

            doc = ClipDocument.load(str(dst_pan))
            try:
                tree = tree_structure(doc)
                self.assertEqual(
                    [n["name"] for n in tree],
                    ["ページ共通", "01コマ目", "02コマ目", "03コマ目", "元絵", "用紙"],
                )
                common, p1, p2, p3 = tree[:4]
                self.assertEqual([c["name"] for c in common["children"]], ["線画"])
                self.assertEqual([c["name"] for c in p1["children"]], ["線画", "ベタ・トーン", "塗り・影", "ガイド"])
                self.assertEqual([c["name"] for c in p2["children"]], ["線画", "塗り・影"])
                # Empty panel 03 still has editable vector layer inside 線画
                self.assertEqual([c["name"] for c in p3["children"]], ["線画"])
                self.assertEqual([c["name"] for c in p3["children"][0]["children"]], ["ペン線（ベクター）"])

                # Total vector strokes across all panel vector layers equals legacy count
                v_by_id = {vl.layer_id: vl for vl in doc.vector_layers()}
                total_strokes = sum(len(vl.strokes) for vl in v_by_id.values())
                self.assertEqual(total_strokes, legacy_info["strokes"])
                # Common, panel 1, panel 2 each hold their own strokes; empty panel 3 has 0
                common_vid = common["children"][0]["children"][0]["id"]
                p1_vid = p1["children"][0]["children"][0]["id"]
                p2_vid = p2["children"][0]["children"][0]["id"]
                p3_vid = p3["children"][0]["children"][0]["id"]
                self.assertGreaterEqual(len(v_by_id[common_vid].strokes), 1)
                self.assertGreaterEqual(len(v_by_id[p1_vid].strokes), 1)
                self.assertGreaterEqual(len(v_by_id[p2_vid].strokes), 1)
                self.assertEqual(len(v_by_id[p3_vid].strokes), 0)

                # Reconstructed 基本色 across panels equals original 基本色 pixel-for-pixel with zero overlap
                p1_base_id = [c for c in p1["children"][2]["children"] if c["name"] == "基本色"][0]["id"]
                p2_base_id = [c for c in p2["children"][1]["children"] if c["name"] == "基本色"][0]["id"]
                r1 = layer_render(doc.clip, doc.db, p1_base_id)
                r2 = layer_render(doc.clip, doc.db, p2_base_id)
                self.assertFalse(((r1[:, :, 3] > 0) & (r2[:, :, 3] > 0)).any())
                combined = np.where(r1[:, :, 3:4] > 0, r1, r2)
                np.testing.assert_array_equal(combined, base)

                # Solid layer in panel 1 matches original solid pixel-for-pixel
                p1_solid_id = p1["children"][1]["children"][0]["id"]
                np.testing.assert_array_equal(layer_render(doc.clip, doc.db, p1_solid_id), solid)
            finally:
                doc.db.close()

    def test_normal_trace_materials_mode_creates_line_and_color_folders(self):
        w, h = 64, 64
        pen = np.zeros((h, w, 4), np.uint8)
        pen[20:23, 8:56, 3] = 255
        color = np.zeros((h, w, 4), np.uint8)
        color[30:50, 10:50] = [240, 120, 100, 255]
        paper = np.full((h, w, 4), 255, np.uint8)
        records = [
            ("ink", "ペン", None, 0, 0, pen, False),
            ("fill", "原稿色 #f07864", None, 0, 0, color, False),
            ("source", "元絵", None, 0, 0, paper, True),
            ("paper", "用紙", None, 0, 0, paper, False),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "normal.gz"
            dst = Path(tmp) / "normal.clip"
            write_payload(src, w, h, records, {"mode": "materials"})
            write_clip(src, dst)
            doc = ClipDocument.load(str(dst))
            try:
                tree = tree_structure(doc)
                self.assertEqual([n["name"] for n in tree], ["線画", "塗り（色別）", "元絵", "用紙"])
                self.assertEqual([c["name"] for c in tree[1]["children"]], ["原稿色 #f07864"])
            finally:
                doc.db.close()

    def test_validation_and_inset_stroke_ownership(self):
        pm = build_panel_map(
            [{"x": 0, "y": 0, "width": 80, "height": 80}, {"x": 30, "y": 30, "width": 20, "height": 20}],
            100, 100,
        )
        self.assertEqual(stroke_owner(pm, np.array([[5.0, 5.0, 1.0, 1.0], [70.0, 5.0, 1.0, 1.0]])), 1)
        self.assertEqual(stroke_owner(pm, np.array([[35.0, 35.0, 1.0, 1.0], [45.0, 45.0, 1.0, 1.0]])), 2)
        self.assertEqual(stroke_owner(pm, np.array([[10.0, 40.0, 1.0, 1.0], [70.0, 40.0, 1.0, 1.0]])), 0)

        with self.assertRaisesRegex(ValueError, "invalid-panel-map"):
            build_panel_map(
                [{"x": 0, "y": 0, "width": 20, "height": 20}, {"x": 0, "y": 0, "width": 20, "height": 20}],
                100, 100,
            )
        with self.assertRaisesRegex(ValueError, "invalid-panel-map"):
            validate_organization(
                {"mode": "panels", "panels": [{"x": i, "y": 0, "width": 1, "height": 1} for i in range(MAX_PANELS + 1)]},
                100, 100,
            )

    def test_boundary_footprint_stroke_ownership_prevents_upper_panel_occlusion(self):
        w, h = 120, 120
        panels = [
            {"x": 60, "y": 10, "width": 50, "height": 100},  # 01 = RIGHT (top)
            {"x": 10, "y": 10, "width": 50, "height": 100},  # 02 = LEFT (below)
        ]
        pm = build_panel_map(panels, w, h)
        # Thick stroke with centerline in panel 2 (x=58.5) whose radius=3 spills into panel 1 (x>=60) -> 0
        self.assertEqual(stroke_owner(pm, np.array([[58.5, 20.0, 3.0, 1.0], [58.5, 100.0, 3.0, 1.0]])), 0)
        # Thin stroke within AA margin of boundary (x=59.2, r=0.5, boundary=60) -> 0
        self.assertEqual(stroke_owner(pm, np.array([[59.2, 20.0, 0.5, 1.0], [59.2, 100.0, 0.5, 1.0]])), 0)
        # Stroke touching top margin (y=11.5, r=2.5, margin y<10) -> 0
        self.assertEqual(stroke_owner(pm, np.array([[20.0, 11.5, 2.5, 1.0], [50.0, 11.5, 2.5, 1.0]])), 0)
        # Interior stroke safely inside panel 2 -> stays 2
        self.assertEqual(stroke_owner(pm, np.array([[30.0, 25.0, 2.0, 1.0], [30.0, 95.0, 2.0, 1.0]])), 2)

        # End-to-end CLIP export with blue margin + thick vertical stroke on boundary + right panel = 01
        pen = np.zeros((h, w, 4), np.uint8)
        pen[15:105, 56:62, 3] = 255  # thick stroke with center ~59.0 (in panel 2), edge spilling to x=62 (panel 1)
        pen[30:90, 28:31, 3] = 255   # interior thin stroke safely in panel 2
        blue = np.zeros((h, w, 4), np.uint8)
        blue[:, :] = [90, 160, 230, 255]
        paper = np.full((h, w, 4), 255, np.uint8)
        records = [
            ("ink", "ペン", None, 0, 0, pen, False),
            ("fill", "青", None, 0, 0, blue, False),
            ("source", "元絵", None, 0, 0, paper, True),
            ("paper", "用紙", None, 0, 0, paper, False),
        ]
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "boundary.gz"
            dst = Path(tmp) / "boundary.clip"
            write_payload(src, w, h, records, {"mode": "panels", "panels": panels})
            write_clip(src, dst)
            doc = ClipDocument.load(str(dst))
            try:
                tree = tree_structure(doc)
                self.assertEqual(tree[0]["name"], "ページ共通")
                v_by_id = {vl.layer_id: vl for vl in doc.vector_layers()}
                common_vid = [c for c in tree[0]["children"] if c["name"] == "線画"][0]["children"][0]["id"]
                p2 = [n for n in tree if n["name"] == "02コマ目"][0]
                p2_vid = [c for c in p2["children"] if c["name"] == "線画"][0]["children"][0]["id"]
                # Thick boundary stroke (x~59, r>=2.5) must be in ページ共通, never buried inside 02コマ目!
                self.assertTrue(
                    any(st.radius >= 2.0 and any(55.0 <= pt.x <= 63.0 for pt in st.points) for st in v_by_id[common_vid].strokes),
                    "thick boundary stroke must be placed in ページ共通",
                )
                self.assertFalse(
                    any(any(55.0 <= pt.x <= 63.0 for pt in st.points) for st in v_by_id[p2_vid].strokes),
                    "boundary stroke must not remain in lower 02コマ目",
                )
                self.assertTrue(
                    any(any(25.0 <= pt.x <= 35.0 for pt in st.points) for st in v_by_id[p2_vid].strokes),
                    "interior stroke must stay in 02コマ目",
                )
            finally:
                doc.db.close()

    def test_clip_preserves_residual_solids_without_loss_across_materials_and_panels(self):
        """Detect any disappearance or cropping loss of 残りの線・ベタ（ラスター）."""
        w, h = 128, 128
        pen = np.zeros((h, w, 4), np.uint8)
        # Thin strokes (vectorized)
        pen[14:17, 14:48, 3] = 255
        pen[74:110, 96:99, 3] = 255
        # Large thick black solids on the ink layer (must stay in 残りの線・ベタ（ラスター）)
        pen[26:50, 18:42, 3] = 255   # inside panel 1 (8..56)
        pen[76:104, 70:92, 3] = 255  # inside panel 2 (64..120)
        pen[2:8, 2:50, 3] = 255      # inside margin -> ページ共通
        paper = np.full((h, w, 4), 255, np.uint8)
        records = [
            ("ink", "主線", "Ink", 0, 0, pen, False),
            ("source", "元絵", None, 0, 0, paper, True),
            ("paper", "用紙", "Paper", 0, 0, paper, False),
        ]
        panels = [
            {"x": 8, "y": 8, "width": 48, "height": 48},
            {"x": 64, "y": 64, "width": 56, "height": 56},
        ]
        with tempfile.TemporaryDirectory() as tmp:
            paths = {}
            for name, org in [("legacy", None), ("materials", {"mode": "materials"}), ("panels", {"mode": "panels", "panels": panels})]:
                src = Path(tmp) / f"{name}.gz"
                dst = Path(tmp) / f"{name}.clip"
                write_payload(src, w, h, records, org)
                write_clip(src, dst)
                paths[name] = dst

            leg_doc = ClipDocument.load(str(paths["legacy"]))
            mat_doc = ClipDocument.load(str(paths["materials"]))
            pan_doc = ClipDocument.load(str(paths["panels"]))
            try:
                leg_tree = tree_structure(leg_doc)
                leg_rem_id = [n["id"] for n in leg_tree if n["name"] == "残りの線・ベタ（ラスター）"][0]
                leg_rem = layer_render(leg_doc.clip, leg_doc.db, leg_rem_id)
                self.assertGreater(int((leg_rem[:, :, 3] > 0).sum()), 1000, "test fixture must produce non-empty residual solid")

                # Materials mode: 残りの線・ベタ（ラスター） must exist inside 線画 and match legacy pixel-for-pixel
                mat_tree = tree_structure(mat_doc)
                mat_lines = [n for n in mat_tree if n["name"] == "線画"][0]["children"]
                mat_rem_nodes = [c for c in mat_lines if c["name"] == "残りの線・ベタ（ラスター）"]
                self.assertEqual(len(mat_rem_nodes), 1, "materials mode must retain 残りの線・ベタ（ラスター）")
                mat_rem = layer_render(mat_doc.clip, mat_doc.db, mat_rem_nodes[0]["id"])
                np.testing.assert_array_equal(mat_rem, leg_rem)

                # Panels mode: each panel + ページ共通 with residual ink keeps its slice with zero overlap and exact union
                pan_tree = tree_structure(pan_doc)
                combined = np.zeros_like(leg_rem)
                seen_alpha = np.zeros((h, w), dtype=bool)
                found_panels = []
                for pnode in pan_tree:
                    if not pnode["folder"]:
                        continue
                    line_folder = next((c for c in pnode["children"] if c["name"] == "線画"), None)
                    if not line_folder:
                        continue
                    rem_node = next((c for c in line_folder["children"] if c["name"] == "残りの線・ベタ（ラスター）"), None)
                    if rem_node is None:
                        continue
                    found_panels.append(pnode["name"])
                    rendered = layer_render(pan_doc.clip, pan_doc.db, rem_node["id"])
                    mask = rendered[:, :, 3] > 0
                    self.assertFalse((seen_alpha & mask).any(), f"overlapping residual pixels in {pnode['name']}")
                    seen_alpha |= mask
                    combined[mask] = rendered[mask]
                self.assertEqual(found_panels, ["ページ共通", "01コマ目", "02コマ目"])
                np.testing.assert_array_equal(combined, leg_rem)
            finally:
                leg_doc.db.close()
                mat_doc.db.close()
                pan_doc.db.close()

    def test_fast_folder_and_preflight_capacity_limits(self):
        # 1) Fast folder creation at 1200x1200 avoids full-canvas bitmap encoding
        doc = ClipDocument.new(1200, 1200)
        try:
            tpl = _capture_template(doc, doc.vector_layers()[0].layer_id)
            t0 = time.perf_counter()
            fid = _add_folder_fast(doc, tpl, "空フォルダー")
            dt = time.perf_counter() - t0
            self.assertLess(dt, 0.1, f"fast folder took too long: {dt:.3f}s")
            # Folder offscreens must not allocate external tile chunks
            for (ext,) in doc.con.execute("SELECT BlockData FROM Offscreen WHERE LayerId=?", (fid,)).fetchall():
                self.assertIsNone(doc.clip.external_body(ext))
        finally:
            doc.db.close()

        # 2) Cropped halving matches exact premultiplied downscale on odd dimensions
        rng = np.random.default_rng(7)
        crop = rng.integers(0, 256, size=(37, 41, 4), dtype=np.uint8)
        nw, nh, nl, nt, out = _halve_cropped(65, 63, 13, 15, crop)
        self.assertEqual((nw, nh), (33, 32))
        self.assertEqual((nl, nt), (6, 7))
        self.assertEqual(out.shape, (19, 21, 4))

        # 3) Pre-flight rejects too-many-layers (> MAX_TOTAL_LAYERS) before encoding
        w, h = 64, 64
        ink = np.zeros((h, w, 4), np.uint8)
        paper = np.full((h, w, 4), 255, np.uint8)
        fill = np.full((h, w, 4), [200, 100, 100, 255], np.uint8)
        panels12 = [{"x": i * 5, "y": 0, "width": 5, "height": 64} for i in range(12)]
        many_records = [
            ({"kind": "ink", "name": "ペン", "left": 0, "top": 0, "width": w, "height": h, "hidden": False}, ink),
            *[({"kind": "fill", "name": f"色{i}", "left": 0, "top": 0, "width": w, "height": h, "hidden": False}, fill) for i in range(34)],
            ({"kind": "source", "name": "元絵", "left": 0, "top": 0, "width": w, "height": h, "hidden": True}, paper),
            ({"kind": "paper", "name": "用紙", "left": 0, "top": 0, "width": w, "height": h, "hidden": False}, paper),
        ]
        doc2 = ClipDocument.new(w, h)
        try:
            with self.assertRaisesRegex(ValueError, "too-many-layers"):
                organize_clip_document(doc2, w, h, many_records, [], np.zeros((h, w), np.uint8), {"mode": "panels", "panels": panels12})
        finally:
            doc2.db.close()

        # 4) Pre-flight rejects impossible raster capacity (> MAX_ORGANIZED_RASTER_PIXELS) fast
        big_w, big_h = 2000, 2000
        big_zero = np.zeros((big_h, big_w, 4), np.uint8)
        big_fill = np.full((big_h, big_w, 4), [180, 120, 90, 255], np.uint8)
        big_records = [
            ({"kind": "ink", "name": "ペン", "left": 0, "top": 0, "width": big_w, "height": big_h, "hidden": False}, big_zero),
            *[({"kind": "fill", "name": f"色{i}", "left": 0, "top": 0, "width": big_w, "height": big_h, "hidden": False}, big_fill) for i in range(20)],
            ({"kind": "source", "name": "元絵", "left": 0, "top": 0, "width": big_w, "height": big_h, "hidden": True}, big_zero),
            ({"kind": "paper", "name": "用紙", "left": 0, "top": 0, "width": big_w, "height": big_h, "hidden": False}, big_zero),
        ]
        doc3 = ClipDocument.new(big_w, big_h)
        try:
            with self.assertRaisesRegex(ValueError, "clip-capacity"):
                organize_clip_document(doc3, big_w, big_h, big_records, [], np.zeros((big_h, big_w), np.uint8), {"mode": "materials"})
        finally:
            doc3.db.close()

    def test_line_art_hide_colors_hides_folder_and_preserves_child_visibility(self):
        w, h = 80, 80
        ink = np.zeros((h, w, 4), np.uint8)
        ink[16:20, 12:34] = [0, 0, 0, 255]
        ink[16:20, 46:68] = [0, 0, 0, 255]
        fill_a = np.zeros((h, w, 4), np.uint8)
        fill_a[24:60, 10:36] = [220, 80, 80, 255]
        fill_a[24:60, 44:70] = [220, 80, 80, 255]
        fill_b = np.zeros((h, w, 4), np.uint8)
        fill_b[28:52, 14:32] = [80, 120, 220, 255]
        fill_b[28:52, 48:66] = [80, 120, 220, 255]
        paper = np.full((h, w, 4), 255, np.uint8)
        records = [
            ("ink", "ペン", None, 0, 0, ink, False),
            ("fill", "原稿色 #dc5050", None, 0, 0, fill_a, False),
            ("fill", "原稿色 #5078dc", None, 0, 0, fill_b, True),
            ("source", "元絵", None, 0, 0, paper, True),
            ("paper", "用紙", None, 0, 0, paper, False),
        ]
        panels = [
            {"x": 4, "y": 4, "width": 36, "height": 72},
            {"x": 40, "y": 4, "width": 36, "height": 72},
        ]
        with tempfile.TemporaryDirectory() as tmp:
            for name, org in [
                ("materials", {"mode": "materials"}),
                ("panels", {"mode": "panels", "panels": panels}),
            ]:
                src = Path(tmp) / f"{name}.gz"
                dst = Path(tmp) / f"{name}.clip"
                write_payload(src, w, h, records, org, hide_colors=True)
                write_clip(src, dst)
                doc = ClipDocument.load(str(dst))
                try:
                    tree = tree_structure(doc)
                    fill_folders = []

                    def walk(nodes):
                        for node in nodes:
                            if node["folder"] and node["name"] == "塗り（色別）":
                                fill_folders.append(node)
                            walk(node.get("children", []))

                    walk(tree)
                    self.assertTrue(fill_folders, f"{name}: must contain 塗り（色別） folder")
                    for folder in fill_folders:
                        self.assertFalse(folder["visible"], f"{name}: 塗り（色別） folder must be hidden")
                        by_name = {c["name"]: c["visible"] for c in folder["children"]}
                        self.assertEqual(by_name.get("原稿色 #dc5050"), True)
                        self.assertEqual(by_name.get("原稿色 #5078dc"), False)
                finally:
                    doc.db.close()

    def test_read_payload_rejects_13_panels_and_invalid_hide_colors_or_org_types(self):
        from clip_export import read_payload

        w, h = 64, 64
        ink = np.zeros((h, w, 4), np.uint8)
        paper = np.full((h, w, 4), 255, np.uint8)
        records = [
            ("ink", "ペン", None, 0, 0, ink, False),
            ("source", "元絵", None, 0, 0, paper, True),
            ("paper", "用紙", None, 0, 0, paper, False),
        ]

        def make_stream(extra_descriptor):
            meta = [
                dict(kind=k, name=n, left=x, top=y, width=px.shape[1], height=px.shape[0], hidden=hid)
                for k, n, _sep, x, y, px, hid in records
            ]
            desc = {"width": w, "height": h, "layers": meta, **extra_descriptor}
            header = json.dumps(desc).encode("utf-8")
            raw = struct.pack("<I", len(header)) + header + b"".join(px.tobytes() for *_, px, _ in records)
            import io
            return io.BytesIO(raw)

        # 13 panels rejected
        panels13 = [{"x": i * 4, "y": 0, "width": 4, "height": 64} for i in range(13)]
        with self.assertRaisesRegex(ValueError, "invalid-panel-map"):
            read_payload(make_stream({"organization": {"mode": "panels", "panels": panels13}}))
        # Non-boolean hideColors rejected
        for bad_hide in ("yes", 1, [], {}):
            with self.assertRaisesRegex(ValueError, "invalid-metadata"):
                read_payload(make_stream({"organization": {"mode": "materials"}, "hideColors": bad_hide}))
        # Invalid organization types rejected
        for bad_org in ("materials", [], 123, {"mode": "panels", "panels": "bad"}):
            with self.assertRaisesRegex(ValueError, "invalid-panel-map"):
                read_payload(make_stream({"organization": bad_org}))


if __name__ == "__main__":
    unittest.main()
