"""Local refinement of separated black strokes on white paper."""
import numpy as np
from scipy import ndimage as ndi
from scipy.spatial import cKDTree

from clip_strokes import paint_path


# CLIP STUDIO PAINT EX 4.1.4, antialias level 1. Mean profiles of
# horizontal test lines at different pixel phases. Columns run inward
# from the nominal edge in quarter-pixel steps. The three rows per
# radius describe 18%, 45% and full opacity. No artwork is used here.
_RADII = (.8, 1., 1.2, 1.6, 2., 3.)
_RESPONSE = np.array([
    [[4,18,29,35,35,35,35,35,35,35], [10,44,70,82,83,83,83,83,83,83],
     [23,93,141,162,163,163,163,163,163,163]],
    [[0,8,26,39,44,44,44,44,44,44], [0,22,62,91,102,102,102,102,102,102],
     [0,47,127,175,192,192,192,192,192,192]],
    [[0,9,25,38,48,50,50,50,50,50], [0,23,60,90,110,116,116,116,116,116],
     [0,50,123,174,203,211,211,211,211,211]],
    [[0,9,23,36,47,59,66,67,67,67], [1,23,56,85,110,133,146,147,147,147],
     [1,51,115,166,203,228,238,240,240,240]],
    [[0,10,25,40,60,77,90,100,103,103], [0,26,60,95,133,162,182,195,199,199],
     [0,57,122,179,223,244,253,255,255,255]],
    [[0,12,31,55,77,97,117,130,138,145], [0,30,74,122,160,189,212,223,229,234],
     [0,65,144,208,240,252,255,255,255,255]],
], dtype=np.float32)/255


def brush_depth(radius, opacity, distance):
    """Predict ink on white for one locally straight part of a stroke."""
    r, o, d = np.broadcast_arrays(radius, opacity, distance)
    ir = np.interp(r, _RADII, np.arange(len(_RADII)))
    io = np.interp(o, (.18, .45, 1.), (0., 1., 2.))
    coverage = ndi.map_coordinates(_RESPONSE, (ir, io, 4*(r-d)), order=1, mode="nearest")
    return coverage*np.minimum(o/.18, 1.)*np.clip(1+5*(r-d), 0., 1.)


def _profile_step(points, tangents, ink, lower):
    # Sample an actual row/column of pixels. Project the distances onto
    # the normal instead of resampling an already antialiased original.
    length = np.linalg.norm(tangents, axis=1)
    normals = tangents[:, ::-1]*[-1., 1.]/np.maximum(length[:, None], 1.)
    axis = np.argmax(abs(normals), axis=1)
    x, y, radius, opacity = points.T
    offsets = np.arange(-4, 5)
    xx = np.floor(x).astype(int)[:, None]+(1-axis[:, None])*offsets
    yy = np.floor(y).astype(int)[:, None]+axis[:, None]*offsets
    h, w = ink.shape
    inside = (xx >= 0) & (xx < w) & (yy >= 0) & (yy < h)
    xx, yy = xx.clip(0, w-1), yy.clip(0, h-1)
    distance = (xx+.5-x[:, None])*normals[:, 0:1]+(yy+.5-y[:, None])*normals[:, 1:2]
    target = ink[yy, xx]/255.
    below = lower[yy, xx]/255.
    # A single contiguous ridge is identifiable. Leave forks, adjacent
    # hatching and solid interiors to the original geometric fit.
    active = (target >= .15) & inside
    starts = active & ~np.pad(active[:, :-1], ((0, 0), (1, 0)))
    valid = ((starts.sum(1) == 1) & active[:, 4] & (length > 1.)
             & ~active[:, 0] & ~active[:, -1] & inside.all(1))
    # First moment of the visible cross-section gives a fractional center.
    shift = (distance*target).sum(1)/np.maximum(target.sum(1), .01)
    shift = np.clip(shift*.65, -.22, .22)
    full = below+(1-below)*target
    def loss(dx, dr):
        pred = brush_depth((radius+dr)[:, None], opacity[:, None], abs(distance-dx[:, None]))
        composite = below+(1-below)*pred
        error = abs(composite-full)
        # Thin transparent paint on top of a light wash can read as
        # a second edge. Penalize that overlap in the composited image.
        overlap = np.maximum(composite-full, 0.)*np.minimum(below*4., 1.)
        band = np.clip((composite-.29)*6., -.5, .5)
        target_band = np.clip((full-.29)*6., -.5, .5)
        # A marginal ridge on paper is vulnerable to small differences
        # between the brush model and the saved, quantized preview.
        weak_edge = (target >= .29) & (target < .68)
        lost = np.maximum(np.minimum(target+.03, .36)-pred, 0.)*weak_edge
        return (error+.38*abs(band-target_band)+overlap+1.5*lost).sum(1)
    zero = np.zeros_like(shift)
    best = loss(zero, 0.)
    dx, dr = zero.copy(), zero.copy()
    for move, grow in ((shift, 0.), (zero, -.08), (zero, .11), (shift, -.08), (shift, .11)):
        cost = loss(move, grow)+.035+.16*(abs(move)+abs(grow))
        take = valid & (cost < best) & (radius+grow >= .8) & (radius+grow <= 3.)
        best[take], dx[take], dr[take] = cost[take], move[take], grow
    return np.column_stack((normals*dx[:, None], dr))


def fit_profiles(lines, ink, lower):
    """Correct brush-space centers and radii without changing caps or point count."""
    if not lines:
        return []
    ends = np.cumsum([len(line) for line in lines])
    points = np.concatenate(lines)
    steps = np.diff(points[:, :2], axis=0)
    p, q = steps[:-1], steps[1:]
    smooth = (p*q).sum(1) > .7*np.linalg.norm(p, axis=1)*np.linalg.norm(q, axis=1)
    use = np.zeros(len(points), bool)
    use[1:-1] = smooth
    use[ends-1] = False
    use[ends[:-1]] = False
    use &= (points[:, 2] <= 2.3) & (points[:, 3] >= .25)
    indices = np.flatnonzero(use)
    for start in range(0, len(indices), 4096):
        i = indices[start:start+4096]
        tangent = points[i+1, :2]-points[i-1, :2]
        points[i, :3] += _profile_step(points[i], tangent, ink, lower)
    return [points[stop-len(line):stop] for line, stop in zip(lines, ends)]


def _insert_samples(lines, ink):
    """Spend extra knots on under-sampled transitions, never uniform spans."""
    counts = np.array([len(s) for s in lines])
    ends = np.cumsum(counts)
    p = np.concatenate(lines)
    delta = np.diff(p[:, :2], axis=0)
    length = np.linalg.norm(delta, axis=1)
    valid = (length >= 1.85) & (length <= 12)
    valid[ends[:-1]-1] = False
    # Guard both sides of a corner. Subdivision on its chord would
    # change the incoming and outgoing tangents of the original spline.
    aligned = (delta[1:]*delta[:-1]).sum(1) >= .93*length[1:]*length[:-1]
    valid[1:] &= aligned
    valid[:-1] &= aligned
    valid[np.r_[0, ends[:-1]]] = False
    valid[ends-2] = False
    valid &= (p[:-1, 2] <= 3.) & (p[1:, 2] <= 3.) & (p[:-1, 3] >= .31)
    idx = np.flatnonzero(valid)
    if not len(idx):
        return p, ends
    # Subdivide at pixel spacing. Only insert points where the source
    # or the shape changes along the chord.
    parts = np.ceil(length[idx]/1.24).astype(int)
    if parts.sum() > 450000:
        return p, ends
    j = np.repeat(idx, parts-1)
    starts = np.cumsum(parts-1)-(parts-1)
    frac = (np.arange(len(j))+1-np.repeat(starts, parts-1))/np.repeat(parts, parts-1)
    sample = p[j]+frac[:, None]*(p[j+1]-p[j])
    normal = delta[j, ::-1]*[-1., 1.]/length[j, None]
    def section(xy):
        xy = xy[:, None, :]+normal[:, None, :]*np.arange(-3, 4)[None, :, None]
        x, y = np.floor(xy).astype(int).T
        return ink[y.clip(0, len(ink)-1), x.clip(0, ink.shape[1]-1)].T
    values = section(sample[:, :2])
    left = section(p[j, :2])
    right = section(p[j+1, :2])
    variation = np.maximum(abs(values.astype(int)-left), abs(values.astype(int)-right))
    # A change caused only by crossing a pixel boundary on a dark,
    # uniform edge does not justify another control point.
    change = np.maximum(abs(values[:, 3].astype(int)-left[:, 3]),
                        abs(values[:, 3].astype(int)-right[:, 3]))
    keep = ((values[:, 3] >= 55) & (variation.max(1) >= 32) & (sample[:, 3] < .9)
            & ((change >= 22) | (abs(p[j, 3]-p[j+1, 3]) >= .12))
            & (np.count_nonzero(values >= 55, axis=1) <= 5))
    j = j[keep]
    if not len(j):
        return p, ends
    pos = j+1+np.arange(len(j))
    result = np.empty((len(p)+len(pos), 4))
    inserted = np.zeros(len(result), bool)
    inserted[pos] = True
    result[inserted] = sample[keep]
    result[~inserted] = p
    return result, ends+np.searchsorted(j, ends)


def _optimize_sections(points, tangent, ink, lower, rounds):
    """Bounded search over center, radius and brush opacity on measured profiles."""
    length = np.linalg.norm(tangent, axis=1)
    unit = tangent[:, ::-1]*[-1., 1.]/np.maximum(length[:, None], 1.e-6)
    axis = np.argmax(abs(unit), axis=1)
    x, y, radius, opacity = points.T
    span = np.arange(-4, 5)
    xx = np.floor(x).astype(int)[:, None]+(1-axis[:, None])*span
    yy = np.floor(y).astype(int)[:, None]+axis[:, None]*span
    h, w = ink.shape
    valid = (xx.min(1) >= 0) & (xx.max(1) < w) & (yy.min(1) >= 0) & (yy.max(1) < h)
    xx, yy = xx.clip(0, w-1), yy.clip(0, h-1)
    dist = (xx+.5-x[:, None])*unit[:, 0:1]+(yy+.5-y[:, None])*unit[:, 1:2]
    target = ink[yy, xx]/255.
    under = lower[yy, xx]/255.
    active = target >= .15
    valid &= active[:, 4] & ~active[:, 0] & ~active[:, -1]
    valid &= (active[:, 1:] != active[:, :-1]).sum(1) == 2
    valid &= (target.max(1) >= .295) & (length > .9)
    result = np.zeros_like(points)
    if not valid.any():
        return result
    dist, target, under = dist[valid], target[valid], under[valid]
    radius, opacity = radius[valid], opacity[valid]
    composite = under+(1-under)*target
    def band(v):
        return np.clip((v-.292)*10., -.5, .5)
    ref = band(target)
    full = band(composite)
    def score(adjustment):
        shift, dr, gain = adjustment.T
        depth = brush_depth((radius+dr)[:, None], (opacity+gain)[:, None],
                            abs(dist-shift[:, None]))
        rendered = under+(1-under)*depth
        # Balance threshold crossings with continuous error and double
        # exposure. Moving a point costs more than a small change of tone.
        error = abs(rendered-composite)+.52*abs(band(rendered)-full)
        error += .46*abs(band(depth)-ref)+.25*abs(depth-target)
        error += .65*np.maximum(rendered-composite, 0)*np.minimum(under*5, 1.)
        return error.sum(1)+abs(shift)*.28+abs(dr)*.26+abs(gain)*.34
    best = np.zeros((len(radius), 3))
    cost = score(best)
    for iteration in range(rounds):
        center = best.copy()
        scale = .5**iteration
        for delta in ((.15,0,0),(-.15,0,0),(0,.1,0),(0,-.1,0),
                      (0,0,.085),(0,0,-.085),(0,-.1,.085),(0,.1,-.085)):
            cand = center+np.multiply(delta, scale)
            r, o = radius+cand[:, 1], opacity+cand[:, 2]
            accept = (r >= .79) & (r <= 3.) & (o <= 1.) & (o >= .25)
            value = score(cand)
            take = accept & (value+.008*scale < cost)
            best[take], cost[take] = cand[take], value[take]
    # A spline affects neighbouring cross-sections too. Limit the step
    # of a single knot when the local model favours a different brush.
    result[valid] = np.column_stack((best[:, :1]*unit[valid], best[:, 1:]))*.35
    return result


def optimize_profiles(lines, ink, lower, rounds=3):
    if not lines or rounds <= 0:
        return lines
    points, ends = _insert_samples(lines, ink)
    v = np.diff(points[:, :2], axis=0)
    length = np.linalg.norm(v, axis=1)
    ok = np.zeros(len(points), bool)
    ok[1:-1] = (v[:-1]*v[1:]).sum(1) > .78*length[:-1]*length[1:]
    ok[ends-1] = False
    ok[ends[:-1]] = False
    ok &= (points[:, 2] <= 2.8) & (points[:, 3] >= .29) & (points[:, 3] < .9)
    use = np.flatnonzero(ok)
    result = points.copy()
    for start in range(0, len(use), 4096):
        i = use[start:start+4096]
        tangent = points[i+1, :2]-points[i-1, :2]
        result[i] += _optimize_sections(points[i], tangent, ink, lower, rounds)
    # The measured brush expands midtones on thin, shaded runs. Fade
    # this correction out on both light pencil and opaque ink.
    weight = np.interp(points[:, 3], [.30, .46, .82, .9], [0., 1., 1., 0.])
    weight *= np.clip(3.-points[:, 2], 0., 1.)
    weight[ends-1] = 0.
    weight[np.r_[0, ends[:-1]]] = 0.
    result[:, 2] *= 1.-.03*weight
    return [result[i:j] for i, j in zip(np.r_[0, ends[:-1]], ends)]


def _endpoint(line):
    """Outward tangent, change in direction and local bend over two chords."""
    if line[0, 2] > 1.35 or np.linalg.norm(line[0, :2]-line[-1, :2]) < 2.5:
        return None
    if len(line) == 2:
        diff = line[0, :2]-line[1, :2]
        return diff/np.linalg.norm(diff), np.zeros(2)
    arc = np.cumsum(np.linalg.norm(np.diff(line[:, :2], axis=0), axis=1))
    if arc[0] > 6:
        # Inserting anchors into a long curved span would change its
        # opposite tangent. Only subdivide genuine two-point lines.
        return None
    reach = min(7., arc[-1])
    sample = np.array([.43*reach, reach])
    i = np.searchsorted(arc, sample)
    gap = arc[i]-np.where(i > 0, arc[i-1], 0.)
    weight = (arc[i]-sample)/np.maximum(gap, 1e-6)
    delta = line[0, :2]-line[i+1, :2]+weight[:, None]*(line[i+1, :2]-line[i, :2])
    distances = np.linalg.norm(delta, axis=1)
    if np.any(distances < .9*sample):
        return None
    u, v = delta/distances[:, None]
    if u@v < .91:
        return None
    turn = u-v
    tangent = u+.5*turn
    return tangent/np.linalg.norm(tangent), turn


def _anchor(line):
    # Keep the end of a simplified straight run from pulling on the
    # short bridge. Gradually increase the spacing away from the join.
    length = np.linalg.norm(line[1, :2]-line[0, :2])
    if length <= 6:
        return line
    steps = int(np.ceil(np.log2(1+length/3.)))
    fractions = (2.**np.arange(1, steps)-1)/(2.**steps-1)
    extra = line[0]+fractions[:, None]*(line[1]-line[0])
    return np.vstack((line[0], extra, line[1:]))


def _bridge(a, b, ta, tb, moved, source, coarse):
    """Use the two tangents to test a short cubic across supported pixels."""
    start, stop = a[0, :2], b[0, :2]
    chord = stop-start
    length = np.linalg.norm(chord)
    if not 1.9 <= length <= 5.5 or abs(a[0, 2]-b[0, 2]) > .5:
        return None
    u, du = ta
    v, dv = tb
    direction = chord/length
    if (u@direction < .8 or v@direction > -.8 or u@v > -.75
            or np.linalg.norm(du-dv) > .38 or abs(a[0, 3]-b[0, 3]) > .42):
        return None
    # Nearly parallel tips on separate tracks would need a sudden S bend.
    if np.linalg.norm(u-v-2*direction)*length > 1.8:
        return None
    t = np.linspace(0., 1., int(np.ceil(length*2))+1)[1:-1, None]
    xy = start+t*t*((3-2*t)*chord+(1-t)*length*v)+t*(1-t)**2*length*u
    x, y = np.floor(xy).astype(int).T
    h, w = source.shape
    if x.min() < 5 or y.min() < 5 or x.max() >= w-5 or y.max() >= h-5:
        return None
    tone = source[y, x]
    known = moved[y, x] > 0
    if tone.min() < 36 or known.all():
        return None
    missing = np.flatnonzero(~known)
    if known[missing[0]:missing[-1]+1].any():
        return None
    normal = direction[::-1]*[-1, 1]
    # Compare ridge contrast at native and half resolution. A flat wash
    # or a transverse branch must not bridge two ends.
    for scale, image in ((1, source), (2, coarse)):
        rows, cols = (np.floor(xy/scale).astype(int).T)[::-1]
        across = np.rint(normal*2).astype(int)
        sides = np.maximum(image[rows+across[1], cols+across[0]],
                           image[rows-across[1], cols-across[0]])
        contrast = image[rows, cols].astype(float)-sides
        if (scale == 1 and np.min(contrast) < 12) or (scale == 2 and np.mean(contrast) < 8):
            return None
    # Retain the measured dip. Do not invent opaque ink between the ends.
    knots = np.arange(1, len(xy)-1, 2)
    center = np.column_stack((xy[knots], np.full(len(knots), .5), tone[knots]/255.))
    strip = np.vstack((a[1::-1], center, b[:2]))
    area, mask = paint_path(strip, source.shape)
    if np.any(mask & (source[area] < 32)):
        return None
    # Transfer only sampled center pixels covered by the new brush,
    # never bystanders under the sides of the two old caps.
    rows, cols = y[missing], x[missing]
    if not mask[rows-area[0].start, cols-area[1].start].all():
        return None
    return center, rows, cols


def reconnect(lines, moved, source):
    """Join unambiguous fragments once. A crowded endpoint is left alone."""
    claimed = np.zeros_like(source, bool)
    if not 2 <= len(lines) <= 50000:
        return lines, claimed
    ends = {}
    for i, line in enumerate(lines):
        for side, part in enumerate((line, line[::-1])):
            tangent = _endpoint(part)
            if tangent is not None:
                ends[2*i+side] = (part, tangent)
    if len(ends) < 2 or len(ends) > 50000:
        return lines, claimed
    keys = list(ends)
    xy = [ends[k][0][0, :2] for k in keys]
    tree = cKDTree(xy)
    # Bounded nearest-neighbor lists avoid all-pairs growth at crossings.
    distance, neighbors = tree.query(xy, k=6, distance_upper_bound=5.51)
    h, w = source.shape
    padded = np.pad(source, ((0, h%2), (0, w%2)))
    coarse = padded.reshape((h+1)//2, 2, (w+1)//2, 2).mean(axis=(1, 3), dtype=np.float32)
    candidates = []
    degree = {}
    for i, row in enumerate(neighbors):
        if np.isfinite(distance[i, -1]):
            continue
        for j in row:
            if j <= i or j >= len(keys) or np.isfinite(distance[j, -1]):
                continue
            a, b = keys[i], keys[j]
            if a//2 == b//2:
                continue
            result = _bridge(_anchor(ends[a][0]), _anchor(ends[b][0]),
                             ends[a][1], ends[b][1], moved, source, coarse)
            if result is not None:
                degree[a] = degree.get(a, 0)+1
                degree[b] = degree.get(b, 0)+1
                candidates.append((a, b, result))
    out = list(lines)
    used = set()
    for a, b, (knots, y, x) in candidates:
        if degree[a] > 1 or degree[b] > 1 or a//2 in used or b//2 in used or claimed[y, x].any():
            continue
        out[a//2] = np.vstack((_anchor(ends[a][0])[::-1], knots, _anchor(ends[b][0])))
        out[b//2] = None
        claimed[y, x] = True
        used.update((a//2, b//2))
    return [line for line in out if line is not None], claimed
