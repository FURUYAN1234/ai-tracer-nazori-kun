"""Reproduce the optional CLIP brush error fit from a vector-only preview.

Run with the local CLIP Python runtime and a full-size document saved by
CLIP STUDIO PAINT EX 4.1.4 with the black vector layer alone visible.
The fine-line fit uses three separate calibration drawings (pilot, mono,
pencil) exported by 3f35efa. Keep evaluation drawings out of the fit.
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


def contacts(path, *, compact=False):
    doc = ClipDocument.load(str(path))
    vector, = doc.vector_layers()
    from clipvec.raster import layer_render
    strokes = vector.strokes
    if (not vector.visible or vector.opacity != 1 or not strokes
            or any(s.color != (0, 0, 0) for s in strokes)):
        raise ValueError("Require a visible black vector layer at full opacity")
    for depth, row, _ in doc.layer_tree():
        if row["MainId"] == vector.layer_id:
            if depth or row["LayerComposite"] or row["LayerLayerMaskMipmap"] or row["LayerMasking"]:
                raise ValueError("Require an unmasked top-level vector layer with normal blending")
        elif row["LayerVisibility"]:
            # A blank layer may have been added to trigger a fresh render.
            # Names are editable and cannot establish that a layer is empty.
            pixels = layer_render(doc.clip, doc.db, row["MainId"])
            if pixels is None or pixels[:, :, 3].any():
                raise ValueError("Hide all artwork except the vector layer")
    styles = dict(doc.con.execute(
        "select MainId, AntiAlias from BrushStyle where Hardness=1 and IntervalBase=1 "
        "and TextureFlag=0 and UseWaterColor=0 and SprayFlag=0"))
    if any(len(s.points) < 2 or styles.get(s.brush_id) != 1 for s in strokes):
        raise ValueError("Require two or more points and the standard untextured black brush with AntiAlias=1")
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
    params = np.column_stack((r[mask], opacity[mask], distance[mask],
                              base[mask], angle[mask], spacing[mask]))
    residual = target.ravel()[pixels[mask]]-base[mask]
    return (params if compact else _matrix(params)), residual


def _matrix(params):
    return np.column_stack(list(cr._fine_features(*params.T)))


def _solve(blocks, count, columns, expand):
    """Accumulate the normal equations one block at a time on each pass."""
    beta = np.zeros(columns)
    for iteration in range(5):
        normal = np.eye(columns)*(count/125000.)
        rhs = np.zeros(columns)
        for params, residual in blocks:
            for start in range(0, len(residual), 16384):
                x = expand(params[start:start+16384])
                y = residual[start:start+16384]
                weights = .06/np.maximum(.06, abs(x@beta-y)) if iteration else np.ones(len(y))
                wx = x.T*weights
                normal += wx@x
                rhs += wx@y
        if not np.isfinite(normal).all() or not np.isfinite(rhs).all():
            raise ValueError("Non-finite brush samples")
        beta = np.linalg.solve(normal, rhs)
    return np.round(beta, 7)


def fit(features, residual):
    return _solve([(features, residual)], len(residual), features.shape[1], lambda x: x)


def fit_documents(paths):
    """Pool distinct drawings and cap each document's sample budget."""
    paths = list(paths)
    if not paths or len({p.resolve() for p in paths}) != len(paths):
        raise ValueError("Specify distinct calibration documents")
    blocks = []
    total = 0
    # Stratify by radius and opacity before systematic subsampling. The
    # entire cache stores six inputs per contact, not the expanded basis.
    limit = min(160000, 3000000//len(paths))
    if limit < 1000:
        raise ValueError("Too many documents for this training budget")
    for path in paths:
        x, y = contacts(path, compact=True)
        if len(y) < 1000:
            raise ValueError(f"Not enough eligible contacts in {path.name}")
        if len(y) > limit:
            order = np.lexsort((x[:, 1], x[:, 0]))
            keep = order[np.linspace(0, len(order)-1, limit, dtype=int)]
            x, y = x[keep], y[keep]
        total += len(y)
        blocks.append((x, y))
    return total, _solve(blocks, total, len(cr._FINE_COEFS), _matrix)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("document", type=Path, nargs="+")
    try:
        count, beta = fit_documents(parser.parse_args().document)
    except ValueError as e:
        parser.error(str(e))
    print(count, beta.tolist())
