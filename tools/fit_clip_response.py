"""Reproduce the optional CLIP brush error fit from a vector-only preview.

Run with the local CLIP Python runtime and a full-size document saved by
CLIP STUDIO PAINT EX 4.1.4 with the black vector layer alone visible.
The shipped fit used the original pilot example exported at 180 with
source separation, revision 775c5c8. Do not train on evaluation drawings.
No document or model is written by this script.
"""
import argparse
import io
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import clip_export  # Sets the bundled clipvec path.
import clip_refine as cr
from clipvec.document import ClipDocument


def contacts(path):
    doc = ClipDocument.load(str(path))
    vector, = doc.vector_layers()
    from clipvec.raster import layer_render
    strokes = vector.strokes
    if (not vector.visible or vector.opacity != 1 or not strokes
            or any(s.color != (0, 0, 0) for s in strokes)):
        raise ValueError("Require a visible black vector layer at full opacity")
    for depth, row, _ in doc.layer_tree():
        if row["MainId"] == vector.layer_id:
            if depth:
                raise ValueError("Require a top-level vector layer")
        elif row["LayerVisibility"]:
            # A blank layer may have been added to trigger a fresh render.
            # Names are editable and cannot establish that a layer is empty.
            pixels = layer_render(doc.clip, doc.db, row["MainId"])
            if pixels is None or pixels[:, :, 3].any():
                raise ValueError("Hide all artwork except the vector layer")
    styles = dict(doc.con.execute("select MainId, AntiAlias from BrushStyle"))
    if any(len(s.points) < 2 or styles.get(s.brush_id) != 1 for s in strokes):
        raise ValueError("Expected at least two points per stroke and AntiAlias=1")
    data = doc.con.execute('select ImageData from CanvasPreview').fetchone()[0]
    im = Image.open(io.BytesIO(data)).convert("RGBA")
    target = (1.-np.asarray(im.convert("L"))/255.)*(np.asarray(im)[:, :, 3]/255.)
    if not target.any():
        raise ValueError("Empty preview")
    points = np.array([(p.x, p.y, p.width*s.radius, p.opacity)
                       for s in strokes for p in s.points])
    ends = np.cumsum([len(s.points) for s in strokes])
    if target.shape != (doc.canvas["height"], doc.canvas["width"]):
        raise ValueError("Full-size preview required")
    samples = cr._brush_contacts(points, ends, target.shape)
    if samples is None:
        raise ValueError("No contacts or document exceeds the fitting budget")
    pixels, i, u, x, y = samples
    ref = points[i]+u[:, None]*(points[i+1]-points[i])
    r, opacity = ref[:, 2:].T
    distance = np.hypot(x, y)
    base = cr._spline_depth(r, opacity, distance)
    _, indexes, counts = np.unique(pixels, return_inverse=True, return_counts=True)
    single = counts[indexes.ravel()] == 1
    # The runtime omits broad stamps from the contact list. Exclude
    # training pixels near them, even when they sit under a thin stroke.
    from clip_strokes import paint_path
    broad = np.zeros(target.shape, bool)
    for line in np.split(points, ends[:-1]):
        if line[:, 2].max() > 3.2:
            footprint = line.copy()
            footprint[:, 2] += 1.
            area, covered = paint_path(footprint, target.shape)
            broad[area] |= covered
    single &= ~broad.ravel()[pixels]
    mask = single & (r >= .8) & (r <= 3.1) & (opacity >= .29) & (base > .01)
    delta = points[i+1, :2]-points[i, :2]
    length = np.hypot(delta[:, 0], delta[:, 1])
    angle = abs(2*delta[:, 0]*delta[:, 1])/np.maximum(length**2, 1e-8)
    spacing = np.clip((length-1.)/3., -.3, 1.)
    features = cr._response_features(r[mask], opacity[mask], distance[mask],
                                     base[mask], angle[mask], spacing[mask])
    return np.column_stack(list(features)), target.ravel()[pixels[mask]]-base[mask]


def fit(features, residual):
    # Robust ridge regression. Cap influence of outliers at about 15/255.
    weights = np.ones(len(residual))
    for _ in range(5):
        wx = features.T*weights
        beta = np.linalg.solve(wx@features + np.eye(features.shape[1])*2., wx@residual)
        weights = .06/np.maximum(.06, abs(features@beta-residual))
    return np.round(beta, 7)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("document", type=Path)
    features, residual = contacts(parser.parse_args().document)
    if len(residual) < 1000:
        parser.error("Not enough eligible contacts")
    print(len(residual), fit(features, residual).tolist())
