"""Organize Nazori-kun CLIP layers into material folders and optional panel folders.

Use one pixel owner per point in original document coordinates.
Vector strokes stay unbroken: strokes whose full ink footprint (centerline +
brush radius + anti-alias margin) lies inside one panel belong to that panel,
while strokes touching boundaries or margins belong to the top-level ページ共通 folder.
"""
import math
import struct
import zlib
import numpy as np
from clipvec import raster as clip_raster
from clipvec.document import _csp_uuid, new_external_id
from clipvec.vector import Point, Stroke

MAX_PANELS = 12
MAX_TOTAL_LAYERS = 400
MAX_ORGANIZED_RASTER_PIXELS = 80_000_000
MAX_NONEMPTY_TILES = 2000
STROKE_AA_MARGIN = 1.5
COMMON_NAME = "ページ共通"
MATERIAL_ORDER_TOP_TO_BOTTOM = ("lines", "tones", "fills", "guides")
SEPARATION_GROUP = {
    "Ink": "lines",
    "Color line": "lines",
    "Solid": "tones",
    "Dots": "tones",
    "Hatching": "tones",
    "Wash": "tones",
    "Detail": "tones",
    "Base": "fills",
    "Shadow 1": "fills",
    "Shadow 2": "fills",
    "Light": "fills",
    "Shadow guide": "guides",
}
SEPARATION_TOP_ORDER = {
    "Ink": 0,
    "Color line": 1,
    "Solid": 0,
    "Dots": 1,
    "Hatching": 2,
    "Wash": 3,
    "Detail": 4,
    "Light": 0,
    "Shadow 2": 1,
    "Shadow 1": 2,
    "Base": 3,
    "Shadow guide": 0,
}

_EMPTY_TILE_PREFIX = struct.pack(">II", 104, 19) + clip_raster.BEGIN
_EMPTY_TILE_SUFFIX = struct.pack(">II", 0, 17) + clip_raster.END
_NONEMPTY_TILE_PREFIX = struct.pack(">I", 19) + clip_raster.BEGIN
_NONEMPTY_TILE_SUFFIX = struct.pack(">I", 17) + clip_raster.END
_VECTOR_ONLY_COLS = (
    "DrawToRenderOffscreenType",
    "VectorNormalStrokeIndex",
    "VectorNormalFillIndex",
    "VectorNormalBalloonIndex",
    "VectorNormalType",
    "MixSubColorForEveryPlot",
)


def panel_name(panel_id):
    return COMMON_NAME if panel_id == 0 else f"{panel_id:02d}コマ目"


def material_label(key, separate):
    if key == "lines":
        return "線画"
    if key == "tones":
        return "ベタ・トーン"
    if key == "fills":
        return "塗り・影" if separate else "塗り（色別）"
    return "ガイド"


def validate_organization(organization, width, height):
    if organization is None:
        return None
    if not isinstance(organization, dict):
        raise ValueError("invalid-panel-map")
    mode = organization.get("mode")
    if mode == "legacy":
        return None
    if mode == "materials":
        return {"mode": "materials"}
    if mode != "panels":
        raise ValueError("invalid-panel-map")
    panels = organization.get("panels")
    if not isinstance(panels, list) or not 1 <= len(panels) <= MAX_PANELS:
        raise ValueError("invalid-panel-map")
    normalized = []
    for rect in panels:
        if not isinstance(rect, dict):
            raise ValueError("invalid-panel-map")
        coords = [rect.get(k) for k in ("x", "y", "width", "height")]
        if any(type(v) is not int for v in coords):
            raise ValueError("invalid-panel-map")
        x, y, w, h = coords
        if x < 0 or y < 0 or w < 1 or h < 1 or x + w > width or y + h > height:
            raise ValueError("invalid-panel-map")
        normalized.append({"x": x, "y": y, "width": w, "height": h})
    return {"mode": "panels", "panels": normalized}


def build_panel_map(panels, width, height):
    panel_map = np.zeros((height, width), dtype=np.uint8)
    # Fill larger rectangles first so an inset panel retains ownership of its area.
    items = sorted(
        enumerate(panels, 1),
        key=lambda item: (-item[1]["width"] * item[1]["height"], item[0]),
    )
    for pid, rect in items:
        x, y, w, h = rect["x"], rect["y"], rect["width"], rect["height"]
        panel_map[y:y + h, x:x + w] = pid
    present = np.bincount(panel_map.ravel(), minlength=len(panels) + 1)
    if np.any(present[1:] == 0):
        raise ValueError("invalid-panel-map")
    return panel_map


def stroke_owner(panel_map, line, aa_margin=STROKE_AA_MARGIN):
    """Return single owning panel ID (1..N) or 0 (ページ共通) if outside or touching a boundary.

    Checks the full rendered footprint (centerline + per-point radius + aa_margin)
    against pixel centers so strokes whose ink edge extends into another panel or margin
    are placed in the top-level ページ共通 folder.
    """
    pts = np.asarray(line, dtype=np.float64)
    if pts.ndim != 2 or len(pts) == 0 or pts.shape[1] < 2:
        return 0
    h, w = panel_map.shape
    margin = float(aa_margin) if aa_margin is not None and aa_margin >= 0 else STROKE_AA_MARGIN
    xs = pts[:, 0]
    ys = pts[:, 1]
    rs = np.maximum(0.0, pts[:, 2]) if pts.shape[1] >= 3 else np.zeros(len(pts), dtype=np.float64)

    # Fast-path: if the entire padded bounding box belongs to one owner, no boundary is touched.
    max_reach = float(rs.max()) + margin
    bx0 = max(0, int(math.floor(float(xs.min()) - max_reach)))
    bx1 = min(w - 1, int(math.floor(float(xs.max()) + max_reach)))
    by0 = max(0, int(math.floor(float(ys.min()) - max_reach)))
    by1 = min(h - 1, int(math.floor(float(ys.max()) + max_reach)))
    if bx0 > bx1 or by0 > by1:
        return 0
    bbox_slice = panel_map[by0:by1 + 1, bx0:bx1 + 1]
    first = int(bbox_slice[0, 0])
    if bool(np.all(bbox_slice == first)):
        return first

    owner = -1

    def check_segment(ax, ay, ar, bx, by, br):
        nonlocal owner
        dx = bx - ax
        dy = by - ay
        dist = math.hypot(dx, dy)
        chunks = max(1, int(math.ceil(dist / 8.0)))
        for c in range(chunks):
            t0 = c / chunks
            t1 = (c + 1) / chunks
            sx0 = ax + dx * t0
            sy0 = ay + dy * t0
            sr0 = ar + (br - ar) * t0
            sx1 = ax + dx * t1
            sy1 = ay + dy * t1
            sr1 = ar + (br - ar) * t1
            mr = max(sr0, sr1) + margin
            x0 = max(0, int(math.floor(min(sx0, sx1) - mr)))
            x1 = min(w - 1, int(math.floor(max(sx0, sx1) + mr)))
            y0 = max(0, int(math.floor(min(sy0, sy1) - mr)))
            y1 = min(h - 1, int(math.floor(max(sy0, sy1) + mr)))
            if x0 > x1 or y0 > y1:
                continue
            chunk_map = panel_map[y0:y1 + 1, x0:x1 + 1]
            if owner != -1 and bool(np.all(chunk_map == owner)):
                continue
            yy, xx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
            px = xx + 0.5
            py = yy + 0.5
            sdx = sx1 - sx0
            sdy = sy1 - sy0
            len2 = sdx * sdx + sdy * sdy
            if len2 > 0.0:
                t = np.clip(((px - sx0) * sdx + (py - sy0) * sdy) / len2, 0.0, 1.0)
            else:
                t = 0.0
            reach = sr0 + (sr1 - sr0) * t + margin
            inside = (px - (sx0 + t * sdx)) ** 2 + (py - (sy0 + t * sdy)) ** 2 <= reach * reach
            touched = chunk_map[inside]
            if touched.size == 0:
                continue
            if owner == -1:
                owner = int(touched[0])
            if owner == 0 or bool(np.any(touched != owner)):
                owner = 0
                return True
        return owner == 0

    if len(pts) == 1:
        check_segment(float(xs[0]), float(ys[0]), float(rs[0]), float(xs[0]), float(ys[0]), float(rs[0]))
        return 0 if owner == -1 else owner
    for i in range(1, len(pts)):
        if check_segment(
            float(xs[i - 1]), float(ys[i - 1]), float(rs[i - 1]),
            float(xs[i]), float(ys[i]), float(rs[i]),
        ):
            return 0
    return 0 if owner == -1 else owner


def _to_strokes(lines, brush):
    strokes = []
    for line in lines:
        radius = float(max(line[:, 2]))
        points = [
            Point(float(x), float(y), width=float(r / radius), opacity=float(opacity))
            for x, y, r, opacity in line
        ]
        strokes.append(Stroke(points, color=(0, 0, 0), radius=radius, brush_id=brush))
    return strokes


def _material_key(layer, separate):
    if separate:
        return SEPARATION_GROUP.get(layer.get("separation"), "tones")
    return "fills"


def _tile_count_for_box(left, top, cw, ch):
    if cw <= 0 or ch <= 0:
        return 0
    bx0, bx1 = left // 256, (left + cw - 1) // 256
    by0, by1 = top // 256, (top + ch - 1) // 256
    return (bx1 - bx0 + 1) * (by1 - by0 + 1)


def _encode_offscreen_cropped(w, h, left, top, crop):
    """Encode an RGBA crop at (left, top) on a (w, h) canvas without full-canvas allocation."""
    gw = (w + 255) // 256
    gh = (h + 255) // 256
    ch, cw = crop.shape[:2] if crop.size else (0, 0)
    has_pixels = cw > 0 and ch > 0
    if has_pixels:
        bx_min = left // 256
        bx_max = (left + cw - 1) // 256
        by_min = top // 256
        by_max = (top + ch - 1) // 256
    else:
        bx_min = by_min = 1
        bx_max = by_max = -1

    # Fast-path: uniform opaque full-canvas fill (e.g. white Paper layer) reuses compressed interior tile.
    uniform_full = None
    if has_pixels and left == 0 and top == 0 and cw == w and ch == h and int(crop[0, 0, 3]) == 255:
        first_px = crop[0, 0]
        if bool(np.all(crop == first_px)):
            tile_u = np.empty((256, 256, 4), dtype=np.uint8)
            tile_u[:, :] = first_px
            alpha_u = tile_u[..., 3].tobytes()
            bgrx_u = np.empty((256, 256, 4), dtype=np.uint8)
            bgrx_u[..., 0] = first_px[2]
            bgrx_u[..., 1] = first_px[1]
            bgrx_u[..., 2] = first_px[0]
            bgrx_u[..., 3] = 0
            z_u = zlib.compress(alpha_u + bgrx_u.tobytes(), 1)
            inner_u = len(z_u)
            csum_u = zlib.adler32(struct.pack("<I", inner_u) + z_u) & 0xFFFFFFFF
            uniform_full = (z_u, inner_u, csum_u)

    tile = np.zeros((256, 256, 4), dtype=np.uint8)
    bgrx = np.zeros((256, 256, 4), dtype=np.uint8)
    records = []
    checksums = []

    for by in range(gh):
        ty0 = by * 256
        ty1 = min(h, ty0 + 256)
        row_active = by_min <= by <= by_max
        for bx in range(gw):
            idx = by * gw + bx
            head = struct.pack(">IHHII", idx, 5, 0, 256, 256)
            if not (row_active and bx_min <= bx <= bx_max):
                records.append(_EMPTY_TILE_PREFIX + head + _EMPTY_TILE_SUFFIX)
                checksums.append(0)
                continue
            tx0 = bx * 256
            tx1 = min(w, tx0 + 256)
            if uniform_full is not None and (tx1 - tx0) == 256 and (ty1 - ty0) == 256:
                z, inner, csum = uniform_full
                records.append(
                    struct.pack(">I", 112 + inner)
                    + _NONEMPTY_TILE_PREFIX + head
                    + struct.pack(">II", 1, inner + 4)
                    + struct.pack("<I", inner) + z
                    + _NONEMPTY_TILE_SUFFIX
                )
                checksums.append(csum)
                continue
            ix0 = max(tx0, left)
            iy0 = max(ty0, top)
            ix1 = min(tx1, left + cw)
            iy1 = min(ty1, top + ch)
            src = crop[iy0 - top:iy1 - top, ix0 - left:ix1 - left]
            if not src.any():
                records.append(_EMPTY_TILE_PREFIX + head + _EMPTY_TILE_SUFFIX)
                checksums.append(0)
                continue
            full_tile = (ix0 == tx0 and iy0 == ty0 and (ix1 - ix0) == 256 and (iy1 - iy0) == 256)
            if not full_tile:
                tile.fill(0)
            tile[iy0 - ty0:iy1 - ty0, ix0 - tx0:ix1 - tx0] = src
            alpha = tile[..., 3].tobytes()
            bgrx[..., 0] = tile[..., 2]
            bgrx[..., 1] = tile[..., 1]
            bgrx[..., 2] = tile[..., 0]
            z = zlib.compress(alpha + bgrx.tobytes(), 1)
            inner = len(z)
            records.append(
                struct.pack(">I", 112 + inner)
                + _NONEMPTY_TILE_PREFIX + head
                + struct.pack(">II", 1, inner + 4)
                + struct.pack("<I", inner) + z
                + _NONEMPTY_TILE_SUFFIX
            )
            checksums.append(zlib.adler32(struct.pack("<I", inner) + z) & 0xFFFFFFFF)

    n = gw * gh
    status = (
        struct.pack(">I", 11) + clip_raster.STATUS
        + struct.pack(">3I", 12, n, 4) + struct.pack(f">{n}I", *([1] * n))
    )
    csum_table = (
        struct.pack(">I", 13) + clip_raster.CHECKSUM
        + struct.pack(">3I", 12, n, 4) + struct.pack(f">{n}I", *checksums)
    )
    body = b"".join(records) + status + csum_table
    return clip_raster.make_attribute(w, h, [len(r) for r in records]), body


def _halve_cropped(w, h, left, top, crop):
    """2x premultiplied box-downscale of a cropped region in low-memory strips."""
    nw = (w + 1) // 2
    nh = (h + 1) // 2
    if crop.size == 0:
        return nw, nh, 0, 0, np.zeros((0, 0, 4), dtype=np.uint8)
    ch, cw = crop.shape[:2]
    # Fast-path for constant opaque full-canvas layers (e.g. Paper).
    if left == 0 and top == 0 and cw == w and ch == h and int(crop[0, 0, 3]) == 255:
        first_px = crop[0, 0]
        if bool(np.all(crop == first_px)):
            out = np.empty((nh, nw, 4), dtype=np.uint8)
            out[:, :] = first_px
            return nw, nh, 0, 0, out

    ax0 = left & ~1
    ay0 = top & ~1
    ax1 = min(w, (left + cw + 1) & ~1)
    ay1 = min(h, (top + ch + 1) & ~1)
    new_left = ax0 // 2
    new_top = ay0 // 2
    new_w = (ax1 - ax0 + 1) // 2
    new_h = (ay1 - ay0 + 1) // 2
    valid_w = ax1 - ax0
    sw_even = new_w * 2
    out = np.zeros((new_h, new_w, 4), dtype=np.uint8)

    strip_rows = 256
    for sy0 in range(ay0, ay1, strip_rows):
        sy1 = min(ay1, sy0 + strip_rows)
        valid_h = sy1 - sy0
        out_sh = (valid_h + 1) // 2
        sh_even = out_sh * 2
        strip = np.zeros((sh_even, sw_even, 4), dtype=np.uint8)

        iy0 = max(sy0, top)
        iy1 = min(sy1, top + ch)
        ix0 = max(ax0, left)
        ix1 = min(ax1, left + cw)
        if iy1 > iy0 and ix1 > ix0:
            strip[iy0 - sy0:iy1 - sy0, ix0 - ax0:ix1 - ax0] = crop[iy0 - top:iy1 - top, ix0 - left:ix1 - left]

        cnt = np.zeros((sh_even, sw_even), dtype=np.uint32)
        cnt[:valid_h, :valid_w] = 1
        cnts = cnt.reshape(out_sh, 2, new_w, 2).sum(axis=(1, 3))

        a = strip[..., 3].astype(np.uint32)
        asum = a.reshape(out_sh, 2, new_w, 2).sum(axis=(1, 3))
        alpha = np.rint(asum.astype(np.float32) / cnts).astype(np.uint8)

        rgb_sum = (strip[..., :3].astype(np.uint32) * a[..., None]).reshape(out_sh, 2, new_w, 2, 3).sum(axis=(1, 3))
        safe_asum = np.maximum(asum[..., None], 1).astype(np.float32)
        rgb = np.where(asum[..., None] > 0, np.rint(rgb_sum.astype(np.float32) / safe_asum), 0).astype(np.uint8)

        oy0 = (sy0 - ay0) // 2
        out[oy0:oy0 + out_sh, :, :3] = rgb
        out[oy0:oy0 + out_sh, :, 3] = alpha

    return nw, nh, new_left, new_top, out


def _capture_template(document, template_id):
    con = document.con
    off_cols = document._cols("Offscreen")
    mi_cols = document._cols("MipmapInfo")
    mm_cols = document._cols("Mipmap")
    th_cols = document._cols("LayerThumbnail")
    layer_cols = document._cols("Layer")

    off_rows = [
        dict(zip(off_cols, r))
        for r in con.execute("SELECT * FROM Offscreen WHERE LayerId=? ORDER BY MainId", (template_id,)).fetchall()
    ]
    mi_rows = [
        dict(zip(mi_cols, r))
        for r in con.execute("SELECT * FROM MipmapInfo WHERE LayerId=? ORDER BY MainId", (template_id,)).fetchall()
    ]
    mm_rows = [
        dict(zip(mm_cols, r))
        for r in con.execute("SELECT * FROM Mipmap WHERE LayerId=?", (template_id,)).fetchall()
    ]
    th_rows = [
        dict(zip(th_cols, r))
        for r in con.execute("SELECT * FROM LayerThumbnail WHERE LayerId=?", (template_id,)).fetchall()
    ]
    layer_row = dict(zip(layer_cols, con.execute("SELECT * FROM Layer WHERE MainId=?", (template_id,)).fetchone()))

    # Follow mipmap scale chain order (100, 50, 25, 12.5).
    base_mi = mm_rows[0]["BaseMipmapInfo"]
    mi_by_id = {d["MainId"]: d for d in mi_rows}
    scales = []
    cur = base_mi
    while cur:
        scales.append(mi_by_id[cur]["ThisScale"])
        cur = mi_by_id[cur]["NextIndex"]

    return {
        "canvas_id": layer_row["CanvasId"],
        "off_rows": off_rows,
        "mi_rows": mi_rows,
        "mm_rows": mm_rows,
        "th_rows": th_rows,
        "layer_row": layer_row,
        "scales": scales,
    }


def _add_folder_fast(document, tpl, name, visible=True):
    """Create a CSP folder layer by cloning empty offscreen metadata without bitmap encoding."""
    new_layer = document._alloc("Layer")
    off_map = {}
    for src in tpl["off_rows"]:
        d = dict(src)
        nid = document._alloc("Offscreen")
        off_map[d["MainId"]] = nid
        d.update(MainId=nid, LayerId=new_layer, BlockData=new_external_id())
        document._insert("Offscreen", d)

    mi_map = {d["MainId"]: document._alloc("MipmapInfo") for d in tpl["mi_rows"]}
    for src in tpl["mi_rows"]:
        d = dict(src)
        d.update(
            MainId=mi_map[d["MainId"]],
            LayerId=new_layer,
            Offscreen=off_map.get(d["Offscreen"], 0),
            NextIndex=mi_map.get(d["NextIndex"], 0),
        )
        document._insert("MipmapInfo", d)

    mm_map = {}
    for src in tpl["mm_rows"]:
        d = dict(src)
        nid = document._alloc("Mipmap")
        mm_map[d["MainId"]] = nid
        d.update(MainId=nid, LayerId=new_layer, BaseMipmapInfo=mi_map.get(d["BaseMipmapInfo"], 0))
        document._insert("Mipmap", d)

    th_map = {}
    for src in tpl["th_rows"]:
        d = dict(src)
        nid = document._alloc("LayerThumbnail")
        th_map[d["MainId"]] = nid
        d.update(MainId=nid, LayerId=new_layer, ThumbnailOffscreen=off_map.get(d["ThumbnailOffscreen"], 0))
        document._insert("LayerThumbnail", d)

    d = dict(tpl["layer_row"])
    d.update(
        MainId=new_layer,
        LayerName=name,
        LayerFolder=1,
        LayerType=0,
        LayerVisibility=1 if visible else 0,
        LayerSelect=0,
        LayerUuid=_csp_uuid(),
        LayerFirstChildIndex=0,
        LayerNextIndex=0,
        LayerRenderMipmap=mm_map.get(d.get("LayerRenderMipmap"), 0),
        LayerRenderThumbnail=th_map.get(d.get("LayerRenderThumbnail"), 0),
        LayerLayerMaskMipmap=0,
        LayerLayerMaskThumbnail=0,
    )
    for col in _VECTOR_ONLY_COLS:
        if col in d:
            d[col] = None
    document._insert("Layer", d)
    return new_layer


def _add_raster_cropped(document, tpl, width, height, name, left, top, rgba_crop, visible=True):
    """Create a raster layer from a cropped RGBA buffer, releasing each mipmap immediately."""
    new_layer = document._alloc("Layer")
    canvas_id = tpl["canvas_id"]

    def add_offscreen(w, h, lx, ty, buf):
        attr, body = _encode_offscreen_cropped(w, h, lx, ty, buf)
        ext = new_external_id()
        document._add_external(ext, body)
        nid = document._alloc("Offscreen")
        document._insert("Offscreen", {
            "MainId": nid,
            "CanvasId": canvas_id,
            "LayerId": new_layer,
            "Attribute": attr,
            "BlockData": ext,
        })
        return nid

    off_by_scale = {}
    cur_w, cur_h = width, height
    cur_l, cur_t = left, top
    cur_buf = rgba_crop
    thumb_state = None
    scales = tpl["scales"]

    for i, s in enumerate(scales):
        if i:
            next_state = _halve_cropped(cur_w, cur_h, cur_l, cur_t, cur_buf)
            # Release previous intermediate mipmap (keep caller's i==0 buffer intact, release ours).
            if i > 1 and (thumb_state is None or thumb_state[4] is not cur_buf):
                del cur_buf
            cur_w, cur_h, cur_l, cur_t, cur_buf = next_state
        expected_h = max(1, math.ceil(height * s / 100))
        expected_w = max(1, math.ceil(width * s / 100))
        if (cur_h, cur_w) != (expected_h, expected_w):
            raise ValueError(f"mipmap size mismatch at scale {s}")
        off_by_scale[s] = add_offscreen(cur_w, cur_h, cur_l, cur_t, cur_buf)
        if thumb_state is None and max(cur_w, cur_h) <= 512:
            thumb_state = (cur_w, cur_h, cur_l, cur_t, cur_buf)

    # Reuse the smallest computed mipmap for thumbnail instead of re-halving from 100%.
    if thumb_state is None:
        tw, th, tl, tt, tbuf = cur_w, cur_h, cur_l, cur_t, cur_buf
        while max(tw, th) > 512:
            next_t = _halve_cropped(tw, th, tl, tt, tbuf)
            if tbuf is not rgba_crop:
                del tbuf
            tw, th, tl, tt, tbuf = next_t
    else:
        tw, th, tl, tt, tbuf = thumb_state

    y0 = (512 - th) // 2
    x0 = (512 - tw) // 2
    thumb_off = add_offscreen(512, 512, x0 + tl, y0 + tt, tbuf)
    if tbuf is not rgba_crop:
        del tbuf
    if cur_buf is not rgba_crop:
        del cur_buf

    mi_map = {d["MainId"]: document._alloc("MipmapInfo") for d in tpl["mi_rows"]}
    for src in tpl["mi_rows"]:
        d = dict(src)
        d.update(
            MainId=mi_map[d["MainId"]],
            LayerId=new_layer,
            Offscreen=off_by_scale.get(d["ThisScale"], 0),
            NextIndex=mi_map.get(d["NextIndex"], 0),
        )
        document._insert("MipmapInfo", d)

    mm_new = 0
    for src in tpl["mm_rows"]:
        d = dict(src)
        mm_new = document._alloc("Mipmap")
        d.update(MainId=mm_new, LayerId=new_layer, BaseMipmapInfo=mi_map.get(d["BaseMipmapInfo"], 0))
        document._insert("Mipmap", d)

    th_new = 0
    for src in tpl["th_rows"]:
        d = dict(src)
        th_new = document._alloc("LayerThumbnail")
        d.update(MainId=th_new, LayerId=new_layer, ThumbnailOffscreen=thumb_off)
        if "ThumbnailCanvasWidth" in d:
            d["ThumbnailCanvasWidth"] = width
        if "ThumbnailCanvasHeight" in d:
            d["ThumbnailCanvasHeight"] = height
        document._insert("LayerThumbnail", d)

    d = dict(tpl["layer_row"])
    d.update(
        MainId=new_layer,
        LayerName=name,
        LayerFolder=0,
        LayerType=1,
        LayerVisibility=1 if visible else 0,
        LayerSelect=0,
        LayerUuid=_csp_uuid(),
        LayerFirstChildIndex=0,
        LayerNextIndex=0,
        LayerRenderMipmap=mm_new,
        LayerRenderThumbnail=th_new,
        LayerLayerMaskMipmap=0,
        LayerLayerMaskThumbnail=0,
    )
    for col in _VECTOR_ONLY_COLS:
        if col in d:
            d[col] = None
    document._insert("Layer", d)
    return new_layer


def _mask_bbox(mask):
    rows = mask.any(axis=1)
    if not rows.any():
        return None
    cols = mask.any(axis=0)
    y0 = int(np.argmax(rows))
    y1 = len(rows) - int(np.argmax(rows[::-1]))
    x0 = int(np.argmax(cols))
    x1 = len(cols) - int(np.argmax(cols[::-1]))
    return x0, y0, x1, y1


def organize_clip_document(document, width, height, records, lines, residual, organization, hide_colors=False):
    """Build organized material/panel folder hierarchy in an open ClipDocument.

    Streams raster layers one by one without retaining full-canvas copies per panel,
    uses lightweight folder creation, and enforces layer/pixel budgets before encoding.
    Returns a proof dict for post-save readback verification.
    """
    separate = records[0][0].get("separation") == "Ink"
    ink_meta, ink_pixels = records[0]
    ink_visible = not ink_meta["hidden"]
    middle_records = records[1:-2]
    source_meta, source_pixels = records[-2]
    paper_meta, paper_pixels = records[-1]

    brush = document.default_brush_id()
    original_vector = document.vector_layers()[0]
    root = document.con.execute("SELECT CanvasRootFolder FROM Canvas").fetchone()[0]
    tpl = _capture_template(document, original_vector.layer_id)

    # Pre-plan structure and validate layer count & raster capacity BEFORE encoding any tiles.
    if organization["mode"] == "materials":
        res_bbox = _mask_bbox(residual > 0) if residual.any() else None
        mat_groups = {"lines": [], "tones": [], "fills": [], "guides": []}
        for idx, (layer, pixels) in enumerate(middle_records):
            if pixels[:, :, 3].any():
                mat_groups[_material_key(layer, separate)].append(idx)
        projected_layers = 2  # paper + source
        projected_pixels = 2 * width * height
        projected_tiles = 2 * _tile_count_for_box(0, 0, width, height)
        for key in MATERIAL_ORDER_TOP_TO_BOTTOM:
            count_in_group = len(mat_groups[key])
            for idx in mat_groups[key]:
                layer, pixels = middle_records[idx]
                lh, lw = pixels.shape[:2]
                projected_pixels += lw * lh
                projected_tiles += _tile_count_for_box(layer["left"], layer["top"], lw, lh)
            if key == "lines":
                if res_bbox is not None:
                    rx0, ry0, rx1, ry1 = res_bbox
                    count_in_group += 1
                    projected_pixels += (rx1 - rx0) * (ry1 - ry0)
                    projected_tiles += _tile_count_for_box(rx0, ry0, rx1 - rx0, ry1 - ry0)
                if lines or count_in_group == 0:
                    count_in_group += 1
            if count_in_group > 0:
                projected_layers += 1 + count_in_group  # folder + children
        if projected_layers > MAX_TOTAL_LAYERS:
            raise ValueError("too-many-layers")
        if projected_pixels > MAX_ORGANIZED_RASTER_PIXELS or projected_tiles > MAX_NONEMPTY_TILES:
            raise ValueError("clip-capacity")
    else:
        panel_map = build_panel_map(organization["panels"], width, height)
        panel_count = len(organization["panels"])
        lines_by_panel = {pid: [] for pid in range(panel_count + 1)}
        for line in lines:
            lines_by_panel[stroke_owner(panel_map, line)].append(line)

        # Record lightweight (layer_idx, local_x0, local_y0, local_x1, local_y1) specs only.
        panel_rects = organization["panels"]
        others_specs = {pid: [] for pid in range(panel_count + 1)}
        running_pixels = 2 * width * height
        running_tiles = 2 * _tile_count_for_box(0, 0, width, height)
        for idx, (layer, pixels) in enumerate(middle_records):
            alpha_mask = pixels[:, :, 3] > 0
            if not alpha_mask.any():
                continue
            lx, ly = layer["left"], layer["top"]
            lh, lw = pixels.shape[:2]
            pm_box = panel_map[ly:ly + lh, lx:lx + lw]
            # Check each panel within its own rectangle intersection first (avoids full-canvas rescans).
            for pid, rect in enumerate(panel_rects, 1):
                ix0 = max(lx, rect["x"])
                iy0 = max(ly, rect["y"])
                ix1 = min(lx + lw, rect["x"] + rect["width"])
                iy1 = min(ly + lh, rect["y"] + rect["height"])
                if ix0 >= ix1 or iy0 >= iy1:
                    continue
                sub_take = (
                    alpha_mask[iy0 - ly:iy1 - ly, ix0 - lx:ix1 - lx]
                    & (panel_map[iy0:iy1, ix0:ix1] == pid)
                )
                sub_box = _mask_bbox(sub_take)
                if sub_box is not None:
                    bx0 = (ix0 - lx) + sub_box[0]
                    by0 = (iy0 - ly) + sub_box[1]
                    bx1 = (ix0 - lx) + sub_box[2]
                    by1 = (iy0 - ly) + sub_box[3]
                    others_specs[pid].append((idx, (bx0, by0, bx1, by1)))
                    cw, ch = bx1 - bx0, by1 - by0
                    running_pixels += cw * ch
                    running_tiles += _tile_count_for_box(lx + bx0, ly + by0, cw, ch)
                    if running_pixels > MAX_ORGANIZED_RASTER_PIXELS or running_tiles > MAX_NONEMPTY_TILES:
                        raise ValueError("clip-capacity")
            # Margin pixels (owner == 0)
            zero_box = _mask_bbox(alpha_mask & (pm_box == 0))
            if zero_box is not None:
                others_specs[0].append((idx, zero_box))
                cw, ch = zero_box[2] - zero_box[0], zero_box[3] - zero_box[1]
                running_pixels += cw * ch
                running_tiles += _tile_count_for_box(lx + zero_box[0], ly + zero_box[1], cw, ch)
                if running_pixels > MAX_ORGANIZED_RASTER_PIXELS or running_tiles > MAX_NONEMPTY_TILES:
                    raise ValueError("clip-capacity")

        residual_boxes = {}
        if residual.any():
            res_mask = residual > 0
            for pid, rect in enumerate(panel_rects, 1):
                rx, ry, rw, rh = rect["x"], rect["y"], rect["width"], rect["height"]
                sub_box = _mask_bbox(res_mask[ry:ry + rh, rx:rx + rw] & (panel_map[ry:ry + rh, rx:rx + rw] == pid))
                if sub_box is not None:
                    residual_boxes[pid] = (rx + sub_box[0], ry + sub_box[1], rx + sub_box[2], ry + sub_box[3])
            zero_res = _mask_bbox(res_mask & (panel_map == 0))
            if zero_res is not None:
                residual_boxes[0] = zero_res

        has_common = (
            bool(lines_by_panel[0])
            or 0 in residual_boxes
            or bool(others_specs[0])
        )
        panel_order_b2t = list(range(panel_count, 0, -1)) + ([0] if has_common else [])

        projected_layers = 2  # paper + source
        projected_pixels = 2 * width * height
        projected_tiles = 2 * _tile_count_for_box(0, 0, width, height)
        for pid in panel_order_b2t:
            p_lines = lines_by_panel[pid]
            rbox = residual_boxes.get(pid)
            p_specs = others_specs[pid]
            empty_panel = pid > 0 and not p_lines and rbox is None and not p_specs
            group_counts = {k: 0 for k in MATERIAL_ORDER_TOP_TO_BOTTOM}
            for idx, (bx0, by0, bx1, by1) in p_specs:
                layer, _ = middle_records[idx]
                group_counts[_material_key(layer, separate)] += 1
                cw, ch = bx1 - bx0, by1 - by0
                projected_pixels += cw * ch
                projected_tiles += _tile_count_for_box(layer["left"] + bx0, layer["top"] + by0, cw, ch)
            if rbox is not None:
                rx0, ry0, rx1, ry1 = rbox
                group_counts["lines"] += 1
                projected_pixels += (rx1 - rx0) * (ry1 - ry0)
                projected_tiles += _tile_count_for_box(rx0, ry0, rx1 - rx0, ry1 - ry0)
            if p_lines or (empty_panel and group_counts["lines"] == 0):
                group_counts["lines"] += 1
            nonempty_groups = sum(1 for c in group_counts.values() if c > 0)
            if nonempty_groups:
                projected_layers += 1 + nonempty_groups + sum(group_counts.values())
        if projected_layers > MAX_TOTAL_LAYERS:
            raise ValueError("too-many-layers")
        if projected_pixels > MAX_ORGANIZED_RASTER_PIXELS or projected_tiles > MAX_NONEMPTY_TILES:
            raise ValueError("clip-capacity")

    hide_fills = bool(hide_colors or organization.get("hideColors", False))
    created_count = 0
    reused_template = False
    expected_strokes = {}
    folder_children = {}
    folder_visibility = {}

    def check_budget():
        nonlocal created_count
        created_count += 1
        if created_count > MAX_TOTAL_LAYERS:
            raise ValueError("too-many-layers")

    def make_vector(name, stroke_lines, visible=True):
        nonlocal reused_template
        check_budget()
        strokes = _to_strokes(stroke_lines, brush)
        if not reused_template:
            reused_template = True
            lid = original_vector.layer_id
            document.set_layer_props(lid, name=name, visible=visible)
        else:
            lid = document.add_vector_layer(name, template_layer_id=original_vector.layer_id)
            document.set_layer_props(lid, visible=visible)
        document.set_strokes(lid, strokes)
        expected_strokes[lid] = len(strokes)
        return lid

    def make_raster_cropped(name, left, top, rgba_crop, visible=True):
        check_budget()
        return _add_raster_cropped(document, tpl, width, height, name, left, top, rgba_crop, visible=visible)

    def make_folder(name, children_bottom_to_top, visible=True):
        check_budget()
        fid = _add_folder_fast(document, tpl, name, visible=visible)
        folder_children[fid] = list(children_bottom_to_top)
        folder_visibility[fid] = visible
        return fid, visible

    def build_material_folders(p_lines, rbox, p_items, pid_filter=None, allow_empty_line=False):
        """Return bottom-to-top list of (folder_id, visible) tuples.

        Each raster crop is materialized right before encoding and released immediately.
        """
        buckets = {k: [] for k in MATERIAL_ORDER_TOP_TO_BOTTOM}
        for item in p_items:
            idx = item[0]
            layer = middle_records[idx][0]
            buckets[_material_key(layer, separate)].append(item)

        if separate:
            for key in ("tones", "fills", "guides"):
                buckets[key].sort(
                    key=lambda item: SEPARATION_TOP_ORDER.get(middle_records[item[0]][0].get("separation"), 99)
                )

        def emit_middle_layer(item):
            idx, box = item
            layer, pixels = middle_records[idx]
            if pid_filter is None:
                return make_raster_cropped(
                    layer["name"], layer["left"], layer["top"], pixels, visible=not layer["hidden"]
                )
            bx0, by0, bx1, by1 = box
            lx, ly = layer["left"], layer["top"]
            sub_px = pixels[by0:by1, bx0:bx1]
            pm_sub = panel_map[ly + by0:ly + by1, lx + bx0:lx + bx1]
            piece = np.zeros_like(sub_px)
            take = (sub_px[:, :, 3] > 0) & (pm_sub == pid_filter)
            piece[take] = sub_px[take]
            try:
                return make_raster_cropped(
                    layer["name"], lx + bx0, ly + by0, piece, visible=not layer["hidden"]
                )
            finally:
                del piece, take

        created_folders = []
        for key in reversed(MATERIAL_ORDER_TOP_TO_BOTTOM):
            children_b2t = []
            if key == "lines":
                for item in reversed(buckets["lines"]):
                    children_b2t.append(emit_middle_layer(item))
                if rbox is not None:
                    rx0, ry0, rx1, ry1 = rbox
                    rem = np.zeros((ry1 - ry0, rx1 - rx0, 4), dtype=np.uint8)
                    res_slice = residual[ry0:ry1, rx0:rx1]
                    if pid_filter is None:
                        take = res_slice > 0
                    else:
                        take = (res_slice > 0) & (panel_map[ry0:ry1, rx0:rx1] == pid_filter)
                    rem[:, :, :3][take] = ink_pixels[ry0:ry1, rx0:rx1, :3][take]
                    rem[:, :, 3][take] = res_slice[take]
                    try:
                        children_b2t.append(
                            make_raster_cropped("残りの線・ベタ（ラスター）", rx0, ry0, rem, visible=ink_visible)
                        )
                    finally:
                        del rem, take
                if p_lines or (allow_empty_line and not children_b2t):
                    children_b2t.append(make_vector("ペン線（ベクター）", p_lines, visible=ink_visible))
            else:
                for item in reversed(buckets[key]):
                    children_b2t.append(emit_middle_layer(item))
            if not children_b2t:
                continue
            folder_vis = not (key == "fills" and not separate and hide_fills)
            fid, fvis = make_folder(material_label(key, separate), children_b2t, visible=folder_vis)
            created_folders.append((fid, fvis))
        return created_folders

    paper_id = make_raster_cropped(
        paper_meta["name"], paper_meta["left"], paper_meta["top"], paper_pixels, visible=not paper_meta["hidden"]
    )
    paper_pixels = None
    source_id = make_raster_cropped(
        source_meta["name"], source_meta["left"], source_meta["top"], source_pixels, visible=not source_meta["hidden"]
    )
    source_pixels = None

    top_nodes = [paper_id, source_id]

    if organization["mode"] == "materials":
        items = [(idx, None) for idx in range(len(middle_records)) if middle_records[idx][1][:, :, 3].any()]
        mat_folders = build_material_folders(lines, res_bbox, items, pid_filter=None, allow_empty_line=True)
        for fid, _ in mat_folders:
            top_nodes.append(fid)
    else:
        for pid in panel_order_b2t:
            p_lines = lines_by_panel[pid]
            rbox = residual_boxes.get(pid)
            p_specs = others_specs[pid]
            empty_panel = pid > 0 and not p_lines and rbox is None and not p_specs
            mat_folders = build_material_folders(
                p_lines, rbox, p_specs, pid_filter=pid, allow_empty_line=empty_panel
            )
            mat_ids = [fid for fid, _ in mat_folders]
            if not mat_ids:
                continue
            pfid, _ = make_folder(panel_name(pid), mat_ids, visible=True)
            top_nodes.append(pfid)

    if not reused_template:
        document.remove_layer(original_vector.layer_id)

    document.con.execute("update BrushStyle set AntiAlias=?", (1,))

    def chain(ids):
        for lid, nxt in zip(ids, ids[1:] + [0]):
            document.con.execute("UPDATE Layer SET LayerNextIndex=? WHERE MainId=?", (nxt, lid))

    for fid, child_ids in folder_children.items():
        chain(child_ids)
        vis = 1 if folder_visibility.get(fid, True) else 0
        document.con.execute(
            "UPDATE Layer SET LayerFolder=1, LayerType=0, LayerVisibility=?, LayerFirstChildIndex=? WHERE MainId=?",
            (vis, child_ids[0], fid),
        )

    chain(top_nodes)
    document.con.execute("UPDATE Layer SET LayerFirstChildIndex=? WHERE MainId=?", (top_nodes[0], root))
    document._invalidate_render_cache(root)

    # Select top-most editable leaf layer (preferring a vector pen layer).
    if expected_strokes:
        current = list(expected_strokes)[-1]
    else:
        current = next(
            (r["MainId"] for _, r, _ in reversed(list(document.layer_tree())) if not r["LayerFolder"]),
            paper_id,
        )
    document.con.execute("UPDATE Canvas SET CanvasCurrentLayer=?", (current,))
    document.con.execute("UPDATE Layer SET LayerSelect=(MainId=?)", (current,))

    expected_total = len(top_nodes) + sum(len(ids) for ids in folder_children.values())
    if len(list(document.layer_tree())) != expected_total:
        raise ValueError("clip-folder-chain")

    return {
        "root": root,
        "top_nodes": top_nodes,
        "folder_children": folder_children,
        "folder_visibility": folder_visibility,
        "expected_strokes": expected_strokes,
        "expected_total": expected_total,
    }


def verify_clip_tree(doc, width, height, proof):
    """Read back a saved CLIP file and verify canvas, folder tree, and vector strokes."""
    if (int(doc.canvas["width"]), int(doc.canvas["height"])) != (width, height):
        raise ValueError("readback-failed")
    rows = list(doc.layer_tree())
    if len(rows) != proof["expected_total"]:
        raise ValueError("readback-failed")
    if [r["MainId"] for _, r, parent in rows if parent == proof["root"]] != proof["top_nodes"]:
        raise ValueError("readback-failed")
    by_id = {r["MainId"]: r for _, r, _ in rows}
    for fid, child_ids in proof["folder_children"].items():
        if [r["MainId"] for _, r, parent in rows if parent == fid] != child_ids:
            raise ValueError("readback-failed")
    for fid, vis in proof.get("folder_visibility", {}).items():
        if bool(by_id[fid]["LayerVisibility"]) != bool(vis):
            raise ValueError("readback-failed")
    for vid, count in proof["expected_strokes"].items():
        if len(doc.vector_layer(vid).strokes) != count:
            raise ValueError("readback-failed")
