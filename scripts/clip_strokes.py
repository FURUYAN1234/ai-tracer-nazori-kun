"""Extract editable centerlines from ink, retaining unmatched areas as raster."""
from itertools import combinations
from math import hypot

import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import skeletonize


STRAIGHT_ENOUGH = -0.45
NEIGHBORS = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))


def skeleton_graph(skeleton):
    nodes = set(map(tuple, np.argwhere(skeleton)))
    graph = {}
    for y, x in sorted(nodes):
        neighbors = []
        for dy, dx in NEIGHBORS:
            neighbor = y + dy, x + dx
            if neighbor not in nodes:
                continue
            if dy and dx and ((y + dy, x) in nodes or (y, x + dx) in nodes):
                continue
            neighbors.append(neighbor)
        graph[y, x] = neighbors
    return graph


def resolve_crossings(graph, distance):
    """Collapse a shared neck only if two independent through-lines explain it."""
    for start in list(graph):
        if len(graph.get(start, ())) != 3:
            continue
        for link in graph[start][:]:
            neck = [start, link]
            while len(neck) < 64 and len(graph[neck[-1]]) == 2:
                a, b = graph[neck[-1]]
                neck.append(b if a == neck[-2] else a)
            end = neck[-1]
            if end <= start or len(graph[end]) != 3:
                continue
            arms = []
            for node, inward in ((start, link), (end, neck[-2])):
                for first in graph[node]:
                    if first == inward:
                        continue
                    ray = [node, first]
                    while len(ray) < 15 and len(graph[ray[-1]]) == 2:
                        a, b = graph[ray[-1]]
                        ray.append(b if a == ray[-2] else a)
                    arms.append(ray)
            if min(map(len, arms)) < 9 or len({p for ray in arms for p in ray[1:]} | set(neck)) != sum(len(ray)-1 for ray in arms)+len(neck):
                continue
            center = neck[len(neck)//2]
            offsets = np.array([ray[-1] for ray in arms], float) - center
            unit = offsets / np.linalg.norm(offsets, axis=1)[:, None]
            radii = np.array([distance[ray[-1]] for ray in arms])
            if len(neck) > 32 * np.median(radii) or unit[0] @ unit[1] < -0.55 or unit[2] @ unit[3] < -0.55:
                continue
            # Check direction and ink support away from the ambiguous neck.
            valid = True
            for i, ray in enumerate(arms):
                delta = np.subtract(ray[-1], ray[3])
                if delta @ unit[i] < 0.94 * np.linalg.norm(delta):
                    valid = False
                    break
                yy, xx = np.rint(np.linspace(center, ray[4], len(neck)+8)).astype(int).T
                if np.min(distance[yy, xx]) < 1:
                    valid = False
                    break
            if not valid:
                continue
            pairs = min((((0,2),(1,3)), ((0,3),(1,2))),
                        key=lambda pairs: sum(unit[i] @ unit[j] for i,j in pairs))
            if any(unit[i] @ unit[j] > -0.97 or min(radii[i],radii[j]) < 0.55 * max(radii[i],radii[j])
                   for i,j in pairs):
                continue
            for point in neck:
                del graph[point]
            graph[center] = []
            for ray in arms:
                for point in ray[1:4]:
                    del graph[point]
                graph[ray[4]].remove(ray[3])
                graph[ray[4]].append(center)
                graph[center].append(ray[4])
            distance[center] = np.median(radii)
            break


def direction(graph, distance, joint, neighbor):
    previous, current = joint, neighbor
    for _ in range(4):
        if len(graph[current]) != 2:
            break
        a, b = graph[current]
        previous, current = current, b if a == previous else a
    y, x = current[0] - joint[0], current[1] - joint[1]
    length = hypot(x, y)
    tangent = (y / length, x / length) if length else (0, 0)
    return (*tangent, max(0.5, distance[current] - 0.5))


def pair_edges(graph, distance):
    continuation = {}
    for node, links in graph.items():
        if len(links) < 2:
            continue
        if len(links) == 2:
            a, b = links
            continuation[a, node], continuation[b, node] = b, a
            continue
        tangents = {link: direction(graph, distance, node, link) for link in links}
        if len(links) == 4:
            # Pair jointly. At a shallow X both individual alternatives look straight.
            def cost(pair):
                a, b = (tangents[k] for k in pair)
                return 1 + a[0]*b[0] + a[1]*b[1] + 0.15 * abs(a[2]-b[2])/max(a[2],b[2])
            a, b, c, d = links
            choices = (((a,b),(c,d)), ((a,c),(b,d)), ((a,d),(b,c)))
            best = min(choices, key=lambda pairs: sum(map(cost,pairs)))
            if max(map(cost,best)) < 0.18:
                for a, b in best:
                    continuation[a, node], continuation[b, node] = b, a
                continue
        candidates = []
        for a, b in combinations(links, 2):
            ay, ax, ar = tangents[a]
            by, bx, br = tangents[b]
            score = ay * by + ax * bx
            width_change = abs(ar - br) / max(ar, br)
            if score < STRAIGHT_ENOUGH and width_change < 0.55:
                candidates.append((score + 0.2 * width_change, a, b))
        for score, a, b in sorted(candidates):
            # Near-tied continuations at a fork provide weak evidence for a join.
            if any((left, right) != (a, b) and abs(other - score) < 0.10
                   and (a in (left, right) or b in (left, right)) for other, left, right in candidates):
                continue
            if (a, node) not in continuation and (b, node) not in continuation:
                continuation[a, node], continuation[b, node] = b, a
    return continuation


def trace_paths(graph, continuation):
    visited = set()

    def follow(start, next_node):
        points = [start]
        while next_node is not None:
            previous = points[-1]
            edge = tuple(sorted((previous, next_node)))
            if edge in visited:
                break
            visited.add(edge)
            points.append(next_node)
            next_node = continuation.get((previous, next_node))
        return points

    # Open paths first. A second pass follows any remaining loops.
    for node, links in graph.items():
        for link in links:
            if (link, node) not in continuation:
                yield follow(node, link)
    for node, links in graph.items():
        for link in links:
            if tuple(sorted((node, link))) not in visited:
                yield follow(node, link)


def edge_pairs(yx, distance, radius, limit, caps):
    """Fit ink chords on the pixel grid, then project onto the local normal.

    Use the more transverse grid axis. Stop at the first background pixel
    on each side, so the next line of a hatch cannot bias this measurement.
    """
    index = np.arange(len(yx))
    delta = yx[np.minimum(index + 4, len(yx)-1)] - yx[np.maximum(index - 4, 0)]
    length = np.maximum(1, np.linalg.norm(delta, axis=1))
    normal = np.column_stack((delta[:, 1], -delta[:, 0])) / length[:, None]
    axis = np.argmax(abs(normal), axis=1)
    projection = normal[index, axis]
    step = np.column_stack((1-axis, axis))
    # Work in bounded strips even for a single very long contour.
    reach = min(2*limit+2, int(np.ceil(1.6*radius.max()))+3)
    spans = np.empty((2, len(yx)), int)
    offsets = np.arange(1, reach+1)
    for first in range(0, len(yx), 4096):
        part = slice(first, first+4096)
        for side, sign in enumerate((-1, 1)):
            scan = yx[part, None, :] + sign*step[part, None, :]*offsets[None, :, None]
            hit = distance[scan[:, :, 0].clip(0, distance.shape[0]-1),
                           scan[:, :, 1].clip(0, distance.shape[1]-1)] == 0
            spans[side, part] = np.where(hit.any(axis=1), hit.argmax(axis=1), reach)
    left, right = spans
    shift = (right-left)*.5
    width = (left+right+1)*.5*abs(projection)
    # A branch or a bend can give an unbounded or asymmetric chord.
    valid = ((spans.max(axis=0) < reach) & (abs(shift) <= 1.1)
             & (abs(width-radius) <= 1.1) & (width < limit))
    # Thinning can hook sideways at the cap of an even-width stroke.
    # A stable flat side on several adjacent scanlines identifies that cap.
    center = yx + normal*(shift*projection)[:, None]
    for allowed, end in zip(caps, (index[:4], index[:-5:-1])):
        if not allowed:
            continue
        across = axis[end[0]]
        middle = yx[end, across] + shift[end]
        if (np.all(axis[end] == across) and np.ptp(middle) == 0
                and np.ptp((left+right)[end]) == 0 and np.all(spans[:, end] < reach)
                and np.all(abs(shift[end]) <= 1.5) and (left[end[0]]+right[end[0]]+1) <= 2*limit
                and abs(yx[end[-1], 1-across]-yx[end[0], 1-across]) == len(end)-1):
            valid[end] = True
            center[end] = yx[end]
            center[end, across] = middle
            width[end] = (left[end]+right[end]+1)*.5
            along = 1-across
            inward = np.sign(yx[end[-1], along] - yx[end[0], along])
            # Keep the round tip inside the last ink pixel. A discrete
            # skeleton can stop less than one radius from the flat end.
            tip = end[0]
            for offset in range(1, int(np.ceil(width[tip]))+1):
                probe = yx[tip].copy()
                probe[along] -= inward*offset
                if distance[tuple(probe)] == 0:
                    space = offset-.5 + inward*(yx[end, along]-yx[tip, along])
                    # Retreat the center instead of introducing a tiny
                    # segment next to a long one (spline reversal).
                    center[end, along] += inward*np.maximum(0, width[end]-space)
                    break
    return center[:, ::-1] - .5, np.maximum(.5, width), valid


def fit_path(path, distance, limit, caps=(True, True)):
    yx = np.asarray(path, dtype=float)
    xy = yx[:, ::-1] - 0.5  # padded pixel centers to canvas coordinates
    radius = np.clip(distance[tuple(yx.astype(int).T)] - 0.5, 0.5, limit - 0.5)
    # Suppress the localized radius spike where two narrow paths cross.
    radius = ndi.median_filter(radius, size=5, mode="nearest")
    closed = np.array_equal(yx[0], yx[-1])
    center, half, valid = edge_pairs(yx.astype(int), distance, radius, limit,
                                     (False, False) if closed else caps)
    valid[0] &= caps[0] and not closed
    valid[-1] &= caps[1] and not closed
    xy[valid] = center[valid]
    radius[valid] = half[valid]
    blend = .14
    xy[1:-1] += blend * (xy[:-2] - 2*xy[1:-1] + xy[2:])
    points = np.column_stack((xy, radius))
    points = points[np.r_[True, np.any(np.diff(points, axis=0) != 0, axis=1)]]
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1))]
    if length[-1] < 2.8 or length[-1] < 2.5 * np.median(radius):
        return None

    return points


def simplify(points, pos_tol, width_tol):
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1))]
    keep = [0, len(points) - 1]
    pending = [(keep[0], keep[-1])]
    while pending:
        a, b = pending.pop()
        span = length[b] - length[a]
        if b - a <= 1 or not span:
            continue
        t = (length[a + 1:b] - length[a]) / span
        error = points[a + 1:b] - (points[a] + t[:, None] * (points[b] - points[a]))
        error = np.maximum(np.linalg.norm(error[:, :2], axis=1) / pos_tol, abs(error[:, 2]) / width_tol)
        pivot = int(np.argmax(error))
        if error[pivot] > 1 or span > 80:
            if error[pivot] <= 1:
                pivot = int(np.argmin(abs(t - 0.5)))
            at = a + 1 + pivot
            keep.append(at)
            pending += [(a, at), (at, b)]
    return points[sorted(keep)]


def paint_path(points, shape, *, source=None, corrections=None):
    h, w = shape
    radius = int(np.ceil(points[:, 2].max())) + 6
    x0 = max(0, int(np.floor(points[:, 0].min())) - radius)
    x1 = min(w, int(np.ceil(points[:, 0].max())) + radius)
    y0 = max(0, int(np.floor(points[:, 1].min())) - radius)
    y1 = min(h, int(np.ceil(points[:, 1].max())) + radius)
    canvas = np.zeros((y1 - y0, x1 - x0), dtype=bool)
    # Batch the same round brush stamps in bounded tiles. Broadcasting a
    # complete page per sample would make native-size pages impractical.
    xy = points[:, :2]
    ends = np.vstack((2*xy[0]-xy[1], xy, 2*xy[-1]-xy[-2]))
    tangents = .5*(ends[2:]-ends[:-2])
    delta = np.diff(xy, axis=0)
    steps = np.maximum(1, np.ceil(np.linalg.norm(delta, axis=1)*1.6).astype(int))
    count = np.cumsum(steps+1)
    for offset in range(0, count[-1], 1024):
        samples = np.arange(offset, min(offset+1024, count[-1]))
        i = np.searchsorted(count, samples, side='right')
        t = (samples-count[i]+steps[i]+1) / steps[i]
        a, b = tangents[i], tangents[i+1]
        d = delta[i]
        u = t[:, None]
        centers = xy[i]+u*(a+u*(3*d-2*a-b+u*(a+b-2*d)))
        widths = points[i, 2]+t*(points[i+1, 2]-points[i, 2])
        side = int(np.ceil(widths.max()))
        span = np.arange(-side, side+1)
        batch = max(1, 300000 // len(span)**2)
        for first in range(0, len(i), batch):
            take = slice(first, first+batch)
            cx, cy = centers[take].T
            xx = np.floor(cx).astype(int)[:, None]+span
            yy = np.floor(cy).astype(int)[:, None]+span
            dx = (xx+.5-cx[:, None])**2
            dy = (yy+.5-cy[:, None])**2
            sample, row, col = np.nonzero(dy[:, :, None]+dx[:, None, :] <= widths[take, None, None]**2)
            x, y = xx[sample, col], yy[sample, row]
            inside = (x >= x0) & (x < x1) & (y >= y0) & (y < y1)
            canvas[y[inside]-y0, x[inside]-x0] = True
            if source is not None:
                # Back-project each unwanted mark to the two brush widths
                # that produced it. The displacement is in image pixels.
                visible = np.flatnonzero(inside)
                bad = visible[source[y[visible], x[visible]] < 32]
                if bad.size:
                    k = sample[bad]+first
                    excess = widths[k] - np.hypot(x[bad]+.5-centers[k, 0], y[bad]+.5-centers[k, 1])
                    weight = t[k]
                    correction = (excess+.005) / ((1-weight)**2+weight**2)
                    np.maximum.at(corrections, i[k], (1-weight)*correction)
                    np.maximum.at(corrections, i[k]+1, weight*correction)
    return (slice(y0, y1), slice(x0, x1)), canvas


def evaluate_path(points, alpha):
    """Reduce local overshoot, never rewarding paint on a white background."""
    corrections = np.zeros(len(points))
    region, mask = paint_path(points, alpha.shape, source=alpha, corrections=corrections)

    def score(area, painted):
        source = alpha[area]
        return (np.count_nonzero(painted & (source >= 64))
                - 6*np.count_nonzero(painted & (source < 32)))

    quality = score(region, mask)
    if corrections.any():
        adjusted = points.copy()
        adjusted[:, 2] = np.maximum(.5, points[:, 2]-np.minimum(.48, corrections))
        new_region, new_mask = paint_path(adjusted, alpha.shape)
        improved = score(new_region, new_mask)
        if improved > quality:
            return improved, adjusted, new_region, new_mask
    return quality, points, region, mask


def solid_cores(distance, limit):
    """Keep long pen marks editable even on pages dominated by fine ink."""
    core = distance > limit+1
    if not core.any():
        return core
    labels, count = ndi.label(core)
    boxes = ndi.find_objects(labels, max_label=count)
    for label, box in enumerate(boxes, 1):
        h, w = (s.stop-s.start for s in box)
        span = hypot(w, h)
        if span < 16*(limit+1):
            continue
        component = labels[box] == label
        peak = distance[box][component].max()
        # Long, narrow, nearly uniform ridges have a small remaining
        # cross-section after erosion. Keep large fills and blobs intact.
        if (peak <= 17 and span >= 16*peak
                and component.sum() <= span*(2*(peak-limit-1)+1)):
            core[box][component] = False
    return core


def split_ink(alpha):
    """Return stroke (x, y, radius) arrays and the residual alpha on the original grid."""
    ink = np.pad(alpha >= 64, 1)
    distance = ndi.distance_transform_edt(ink)
    # Only ink ridges vote. Adding a blank border cannot affect the radius.
    peaks = distance[(distance >= 1) & (distance == ndi.maximum_filter(distance, size=3))]
    typical = float(np.median(peaks)) if peaks.size else 1
    limit = max(4, min(18, round(1.25 * typical)))
    # Keep the boundary of a solid with internal white cuts intact.
    filled = ndi.binary_fill_holes(ink)
    if not np.array_equal(filled, ink) and typical >= 3:
        limit = max(4, min(limit, int(np.percentile(peaks, 15)) + 1))
    thick_core = solid_cores(distance, limit)
    if thick_core.any():
        core_distance = ndi.distance_transform_edt(~thick_core)
        holes, count = ndi.label(filled & ~ink)
        if count:
            # Estimate the silhouette of a solid with small enclosed cutouts.
            # The original cutout pixels are still excluded from the raster.
            area = np.bincount(holes.ravel(), minlength=count + 1)
            nearby = np.bincount(holes[core_distance <= 2 * limit + 1].ravel(), minlength=count + 1)
            near_core = (nearby >= 0.65 * area) & (area <= 12 * limit**2)
            near_core[0] = False
            if near_core.any():
                solid = ink | near_core[holes]
                thick_core = solid_cores(ndi.distance_transform_edt(solid), limit)
                core_distance = ndi.distance_transform_edt(~thick_core)
        broad = (core_distance <= limit + 1) & ink
    else:
        broad = thick_core
    skeleton = skeletonize(ink & ~broad)
    # Preserve the original limit for previews and allow larger native pages.
    # Bound the graph before allocating junctions and edges.
    max_skeleton_pixels = max(350_000, min(1_000_000, alpha.size // 10))
    if np.count_nonzero(skeleton) > max_skeleton_pixels:
        raise ValueError("ink-too-complex")

    graph = skeleton_graph(skeleton)
    resolve_crossings(graph, distance)
    continuation = pair_edges(graph, distance)
    residual = alpha.copy()
    strokes = []
    protect = broad[1:-1, 1:-1]
    for path in trace_paths(graph, continuation):
        if len(path) < 4:
            continue
        caps = (len(graph[path[0]]) == 1, len(graph[path[-1]]) == 1)
        # A local bound avoids clamping a recovered bold line to the
        # dominant fine pen, without widening fine lines at intersections.
        path_limit = limit
        if len(path) >= 12*limit:
            local = np.median(distance[tuple(np.asarray(path).T)])
            path_limit = max(limit, min(18, int(local)+1))
        samples = fit_path(path, distance, path_limit, caps)
        if samples is None:
            continue
        quality, points, region, predicted = evaluate_path(simplify(samples, .20, .24), alpha)
        # Compare rendered splines rather than choosing a page-wide tolerance.
        # A sparse fit must earn its reduced point count without losing detail.
        if len(points) >= 6:
            sparse = simplify(samples, .44, .42)
            if len(sparse) < .85*len(points):
                score, sparse, area, mask = evaluate_path(sparse, alpha)
                budget = min(.018*quality, .45*(len(points)-len(sparse)))
                if score >= quality-budget:
                    quality, points, region, predicted = score, sparse, area, mask
        count = np.count_nonzero(predicted)
        if not count:
            continue
        spill = np.count_nonzero(predicted & (alpha[region] < 32))
        if spill > max(3, 0.18 * count):
            # Retry only the rejected path, shrinking the radii at samples
            # whose neighbourhood cannot support the first reconstruction.
            refined = points.copy()
            for k, (x, y, radius) in enumerate(points):
                r = int(np.ceil(radius))
                patch = alpha[max(0,int(y)-r):int(y)+r+1, max(0,int(x)-r):int(x)+r+1]
                if patch.size and np.count_nonzero(patch < 32) > patch.size * .25:
                    refined[k, 2] = max(.5, radius - .35)
            if np.array_equal(refined, points):
                continue
            new_region, new_mask = paint_path(refined, alpha.shape)
            new_count = np.count_nonzero(new_mask)
            new_spill = np.count_nonzero(new_mask & (alpha[new_region] < 32))
            if (not new_count or new_spill >= spill or new_spill > max(3, .18 * new_count)
                    or new_count - new_spill < .85 * (count - spill)):
                continue
            points, region, predicted, count = refined, new_region, new_mask, new_count
        owned = predicted & ~protect[region] & (residual[region] > 0)
        # Short lashes and hatching must have independent ink support.
        if len(path) < 7 and (np.any(predicted & (alpha[region] < 32))
                              or np.count_nonzero(owned) < .8*count):
            continue
        if np.count_nonzero(owned) < 0.5 * count:
            continue
        # Use the source opacity along the visible center of each line. Nearby
        # solid ink is excluded from the statistics by the centerline sample.
        center_alpha = ndi.map_coordinates(alpha, (points[:, 1] - 0.5, points[:, 0] - 0.5),
                                           order=1, mode='nearest').astype(float) / 255
        opacity = np.clip(ndi.median_filter(center_alpha, size=3, mode='nearest'), 0.25, 1)
        residual[region][owned] = 0
        strokes.append(np.column_stack((points, opacity)))
    # Move the faint antialiasing fringe with the editable ink. Require
    # two supporting pixels and protect any neighbour of retained ink.
    faint = (alpha > 0) & (alpha < 64)
    if strokes and faint.any():
        moved = (alpha >= 64) & (residual == 0)
        support = ndi.convolve(moved.astype(np.uint8), np.ones((3, 3), np.uint8), mode="constant")
        retained = ndi.maximum_filter(residual >= 64, size=3, mode="constant")
        residual[faint & (support >= 2) & ~retained] = 0
    return strokes, residual
