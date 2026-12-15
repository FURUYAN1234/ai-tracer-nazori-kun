"""Write a clip document from the local Nazori-kun export payload."""
import gzip
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import __version__ as pillow_version
from packaging.version import Version

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / "vendor" / "clipvec")]
from clip_strokes import split_ink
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


def write_clip(source, destination):
    with gzip.open(source, "rb") as stream:
        width, height, records = read_payload(stream)
    _, ink = records[0]
    lines, residual = split_ink(ink[:, :, 3])
    document = ClipDocument.new(width, height)
    original_vector = document.vector_layers()[0]
    document.set_layer_props(original_vector.layer_id, name="ペン線（ベクター）")
    brush = document.default_brush_id()
    strokes = []
    for line in lines:
        # The weak AA brush loses more coverage on hairlines. Interpolate
        # radial compensation measured on 1–12 px strokes saved by CSP.
        radii = line[:, 2] + np.interp(line[:, 2], [.5, 1, 1.5, 2, 3.5, 6],
                                       [.59, .63, .57, .55, .51, .46])
        radius = float(max(radii))
        points = [Point(float(x), float(y), width=float(r / radius), opacity=float(opacity))
                  for (x, y, _, opacity), r in zip(line, radii)]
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
