"""Write a clip document from the local Nazori-kun export payload."""
import gzip
import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy import ndimage as ndi
from PIL import Image, __version__ as pillow_version
from packaging.version import Version

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "vendor" / "clipvec")]
from clip_strokes import FAINT_INK, fine_ridges, split_ink
from clipvec.document import ClipDocument
from clipvec.vector import Point, Stroke


def read_payload(stream):
    size = struct.unpack("<I", stream.read(4))[0]
    if not 0 < size <= 96_000:
        raise ValueError("invalid-metadata")
    metadata = json.loads(stream.read(size))
    width, height = metadata["width"], metadata["height"]
    if not all(type(value) is int and 0 < value <= 8192 for value in (width, height)) or width * height > 16_000_000:
        raise ValueError("invalid-canvas")
    layers = metadata["layers"]
    if not 3 <= len(layers) <= 303 or [layers[i]["kind"] for i in (0, -2, -1)] != ["ink", "source", "paper"]:
        raise ValueError("invalid-layers")
    records = []
    pixel_bytes = 0
    for index, layer in enumerate(layers):
        x, y, w, h = (layer[key] for key in ("left", "top", "width", "height"))
        name = layer["name"]
        if (any(type(value) is not int for value in (x, y, w, h))
                or x < 0 or y < 0 or w < 1 or h < 1 or x + w > width or y + h > height
                or type(layer["hidden"]) is not bool or not isinstance(name, str) or not 0 < len(name) <= 160
                or any(ord(c) < 32 or 0xD800 <= ord(c) <= 0xDFFF for c in name)):
            raise ValueError("invalid-layer")
        if index in (0, len(layers)-2, len(layers)-1):
            if (x, y, w, h) != (0, 0, width, height):
                raise ValueError("invalid-layer-size")
        elif layer["kind"] != "fill":
            raise ValueError("invalid-layer-kind")
        size = 4 * w * h
        pixel_bytes += size
        if pixel_bytes > 256 * 1024 * 1024:
            raise ValueError('invalid-pixel-budget')
        pixels = np.frombuffer(stream.read(size), dtype=np.uint8).reshape(h, w, 4)
        records.append((layer, pixels))
    if stream.read(1):
        raise ValueError("trailing-data")
    return width, height, records


def recover_line_fragments(records, occupied, candidates, details):
    """Reunite short near-gray fragments with the pen before fitting.

    Separation can put even three pixels from one stroke on another
    layer. Do not require a complete ridge on that layer alone. The
    combined stroke must still pass the normal fit and ownership tests.
    """
    existing = {index: take for index, _, take in details}
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        if layer["hidden"] or layer.get("separation") not in ("Hatching", "Detail"):
            continue
        x, y = layer["left"], layer["top"]
        h, w = pixels.shape[:2]
        box = np.s_[y:y+h, x:x+w]
        eligible = (pixels[:, :, 3] == 255) & (occupied[box] == 1)
        eligible &= candidates[box] == 0
        if not eligible.any():
            continue
        # The local separation already composites these pixels over white.
        # Use their luminance, not a single channel or the hidden original.
        gray = np.asarray(Image.fromarray(pixels).convert("L"))
        eligible &= gray <= 180
        rgb = pixels[:, :, :3]
        eligible[eligible] = np.ptp(rgb[eligible], axis=1) <= 4
        if eligible.any():
            candidates[box][eligible] = 255-gray[eligible]
            if index in existing:
                existing[index] |= eligible
            else:
                details.append((index, box, eligible))


def detail_ink(records):
    """Propose neutral line detail for fitting without moving unfit pixels."""
    meta, pen = records[0]
    alpha = pen[:, :, 3]
    if (meta.get("separation") != "Ink" or meta.get("hidden")
            or records[-1][0].get("hidden") or not np.all(records[-1][1] == 255)):
        return alpha, []
    candidates = alpha.copy()
    details = []
    # Only a single exposed gray mark over white paper can be replaced
    # by translucent black without revealing lower-layer content.
    occupied = (alpha > 0).astype(np.uint16)
    for layer, pixels in records[1:-2]:
        x, y = layer["left"], layer["top"]
        h, w = pixels.shape[:2]
        occupied_box = occupied[y:y+h, x:x+w]
        opacity = pixels[:, :, 3]
        occupied_box += opacity > 0
        if not layer["hidden"] and layer.get("separation") in ("Hatching", "Detail"):
            # Protect the entire connected shape, including tapered tips
            # that a fixed-size opening alone would separate from a fill.
            core = ndi.minimum_filter(opacity, size=5, mode="constant") == 255
            if core.any():
                occupied_box += ndi.binary_propagation(
                    core, mask=opacity == 255, structure=np.ones((3, 3)))
    for index, (layer, pixels) in enumerate(records[1:-2], 1):
        role = layer.get("separation")
        if layer["hidden"] or role not in ("Detail", "Hatching", "Wash", "Dots"):
            continue
        x, y = layer["left"], layer["top"]
        box = np.s_[y:y+layer["height"], x:x+layer["width"]]
        gray = pixels[:, :, 0]
        neutral = ((pixels[:, :, 3] == 255) & (gray == pixels[:, :, 1])
                   & (gray == pixels[:, :, 2]) & (gray <= 255-FAINT_INK))
        take = neutral & (occupied[box] == 1)
        if not take.any():
            continue
        candidates[box][take] = 255-gray[take]
        details.append((index, box, take))
    if not details:
        recover_line_fragments(records, occupied, candidates, details)
        return candidates, details
    # A long pencil stroke may have been split among several layers.
    # Accept complete narrow components, never a rim of a broad wash.
    # Halftone alone does not count as evidence of a continuous line.
    labels, n = ndi.label(candidates >= FAINT_INK, structure=np.ones((3, 3)))
    ridges = fine_ridges(candidates)
    size = np.bincount(labels.ravel(), minlength=n+1)
    narrow = np.bincount(labels[ridges], minlength=n+1) >= .90*size
    evidence = alpha >= FAINT_INK
    for index, box, take in details:
        if records[index][0]["separation"] != "Dots":
            evidence[box] |= take
    supported = np.bincount(labels[evidence], minlength=n+1) >= 6
    whole = (narrow & supported & (size >= 12))[labels]
    for index, box, take in details:
        layer, pixels = records[index]
        if layer["separation"] in ("Dots", "Wash"):
            take &= whole[box] & ridges[box]
        else:
            own = fine_ridges(np.where(take, 255-pixels[:, :, 0], 0))
            take &= own | (whole[box] & ridges[box])
        remove = (alpha[box] == 0) & (pixels[:, :, 3] > 0) & ~take
        candidates[box][remove] = 0
    recover_line_fragments(records, occupied, candidates, details)
    return candidates, details


def brush_radii(line):
    radius, opacity = line[:, 2], line[:, 3]
    compensation = np.interp(radius, [.5, 1, 1.5, 2, 3.5, 6],
                             [.59, .63, .57, .55, .51, .46])
    # A dark hairline reaches the visible edge sooner than a pale stroke.
    # Fade out the correction on broad strokes and retain the fine tips.
    thin = np.interp(radius, [.5, 1, 1.5, 2.5], [.68, 1., .9, 0.])
    correction = np.interp(opacity, [.25, .42, .62, .85, 1.],
                           [-.045, -.015, .13, .225, .25])
    calibrated = radius+compensation-thin*correction
    return calibrated-.11*np.clip(3-calibrated, 0., 1.)


def brush_opacity(line, radii):
    # Compensate for weak antialiasing on narrow marks only. Fade the
    # gain out below the ink threshold to keep faint pencil work faint.
    tone = line[:, 3]
    gain = .26*np.clip(3-radii, 0., 1.)*np.clip((tone-.20)/.20, 0., 1.)
    return np.minimum(1., tone*(1+gain))


def write_clip(source, destination):
    with gzip.open(source, "rb") as stream:
        width, height, records = read_payload(stream)
    _, ink = records[0]
    alpha, details = detail_ink(records)
    lines, residual = split_ink(alpha, pen=ink[:, :, 3])
    # Commit only pixels actually claimed by an accepted stroke. The
    # original ink mask remains the denominator of the coverage header.
    for index, box, take in details:
        take &= residual[box] == 0
        if take.any():
            layer, pixels = records[index]
            pixels = pixels.copy()
            pixels[:, :, 3][take] = 0
            records[index] = (layer, pixels)
    residual[ink[:, :, 3] == 0] = 0
    document = ClipDocument.new(width, height)
    original_vector = document.vector_layers()[0]
    document.set_layer_props(original_vector.layer_id, name="ペン線（ベクター）")
    brush = document.default_brush_id()
    strokes = []
    for line in lines:
        radii = brush_radii(line)
        radius = float(max(radii))
        points = [Point(float(x), float(y), width=float(r / radius), opacity=float(opacity))
                  for (x, y, _, _), r, opacity in zip(line, radii, brush_opacity(line, radii))]
        strokes.append(Stroke(points, color=(0, 0, 0), radius=radius, brush_id=brush))
    document.set_strokes(original_vector.layer_id, strokes)
    document.con.execute("update BrushStyle set AntiAlias=?", (1,))

    ink_record = dict(records[0][0], name="残りの線・ベタ（ラスター）")
    remaining_ink = ink.copy()
    remaining_ink[:, :, 3] = residual
    below = original_vector.layer_id
    for layer, pixels in [(ink_record, remaining_ink), *records[1:]]:
        x, y = layer["left"], layer["top"]
        h, w = pixels.shape[:2]
        if (h, w) == (height, width):
            canvas = pixels
        else:
            canvas = np.zeros((height, width, 4), dtype=np.uint8)
            canvas[y:y+h, x:x+w] = pixels
        below = document.add_raster_layer(layer["name"], canvas, below=below)
        document.set_layer_props(below, visible=not layer["hidden"])

    document.save(str(destination))
    mask = ink[:, :, 3] >= 64
    converted = np.count_nonzero(mask & (residual == 0))
    total = np.count_nonzero(mask)
    return {"strokes": len(strokes), "coverage": round(100 * converted / total, 1) if total else 0}


if __name__ == "__main__":
    if sys.argv[1:] == ["--probe"]:
        if Version(pillow_version) < Version("12.3.0"):
            raise SystemExit("CLIP export requires Pillow 12.3.0 or newer.")
        print("ready")
    else:
        try:
            print(json.dumps(write_clip(Path(sys.argv[1]), Path(sys.argv[2]))))
        except (ValueError, KeyError, TypeError, IndexError, struct.error, gzip.BadGzipFile, EOFError) as error:
            print("ink-too-complex" if str(error) == "ink-too-complex" else "invalid-image", file=sys.stderr)
            sys.exit(2)
