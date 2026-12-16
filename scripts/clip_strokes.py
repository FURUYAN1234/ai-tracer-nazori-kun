"""Extract editable centerlines from ink, retaining unmatched areas as raster."""
from itertools import combinations
from math import hypot

import numpy as np
from scipy import ndimage as ndi
from skimage.morphology import skeletonize


STRAIGHT_ENOUGH = -0.45
FAINT_INK = 18
NEIGHBORS = ((-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1))


def skeleton_graph(skeleton):
    nodes = {(int(y), int(x)) for y, x in np.argwhere(skeleton)}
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
            if any(max(abs(a[0]-b[0]), abs(a[1]-b[1])) > 1 for a,b in zip(neck, neck[1:])):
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


def join_crossing_clusters(graph, distance):
    """Resolve multi-pixel junctions using evidence outside the shared ink."""
    seen = set()
    clusters = {}
    for root in list(graph):
        if root in seen or len(graph[root]) < 3:
            continue
        pending, core, exits = [root], set(), []
        while pending:
            node = pending.pop()
            if node in seen:
                continue
            seen.add(node)
            core.add(node)
            for first in graph[node]:
                ray = [node, first]
                while len(ray) <= 64 and len(graph[ray[-1]]) == 2:
                    a, b = graph[ray[-1]]
                    ray.append(b if a == ray[-2] else a)
                if len(ray) <= 8 and len(graph[ray[-1]]) >= 3:
                    core.update(ray[1:-1])
                    pending.append(ray[-1])
                else:
                    exits.append(ray)
        if len(core) <= 48 and len(exits) in (3, 4):
            for node in core:
                if len(graph[node]) >= 3:
                    clusters[node] = (core, exits)

    def try_join(core, rays):
        if len(rays) != 4 or min(map(len, rays)) < 9:
            return False
        if any(r[-1] in core for r in rays):
            return False
        arms = [r[1:16] for r in rays]
        if len({p for arm in arms for p in arm} | core) != len(core)+sum(map(len, arms)):
            return False
        # Only the three points used in the splice must still be live.
        # A neighbouring junction can already own the far tip.
        if any(len(graph.get(p, ())) != 2 for arm in arms for p in arm[:3]):
            return False
        # Measure each outgoing direction over several pixels. A good pair
        # points along the same chord from both ends, at comparable thickness.
        tips = np.array([arm[-1] for arm in arms], float)
        origins = np.array([arm[2] for arm in arms], float)
        vec = tips-origins
        size = np.linalg.norm(vec, axis=1)
        if min(size) < 4:
            return False
        vec /= size[:, None]
        radii = [distance[arm[-1]] for arm in arms]

        def cost(i, j):
            axis = tips[i]-tips[j]
            axis /= np.linalg.norm(axis)
            ratio = min(radii[i], radii[j])/max(radii[i], radii[j])
            return 1-min(vec[i] @ axis, -vec[j] @ axis)+.06*(1-ratio)

        choices = (((0,1),(2,3)), ((0,2),(1,3)), ((0,3),(1,2)))
        best = min(choices, key=lambda pairs: sum(cost(i,j) for i,j in pairs))
        if max(cost(i,j) for i,j in best) > .065:
            return False
        (i,j),(k,l) = best
        axes = np.column_stack((tips[i]-tips[j], tips[l]-tips[k]))
        if abs(np.linalg.det(axes)) < .12*np.prod(np.linalg.norm(axes, axis=0)):
            return False
        at = np.linalg.solve(axes, tips[l]-tips[j])
        if min(at) < .22 or max(at) > .78:
            return False
        for i,j in best:
            length = int(np.linalg.norm(origins[i]-origins[j]))+2
            # A subpixel diagonal can fall between two adjacent pixels.
            # Check the covered fraction along the actual chord as well.
            path = np.linspace(origins[i], origins[j], length)
            support = ndi.map_coordinates(distance, path.T, order=1)
            if np.any(support < .12) or np.mean(support) < .60:
                return False
        # Bypass the ambiguous pixels. Unclaimed ink stays on the raster.
        for node in core:
            del graph[node]
        for i,j in best:
            for a,b in ((i,j),(j,i)):
                arm = arms[a]
                del graph[arm[0]], graph[arm[1]]
                graph[arm[2]].remove(arm[1])
                graph[arm[2]].append(arms[b][2])
        return True

    for node, (core, rays) in clusters.items():
        if node != min(p for p in core if p in clusters) or not all(p in graph for p in core):
            continue
        if len(rays) == 4:
            try_join(core, rays)
            continue
        for neck in sorted(rays, key=len):
            end = neck[-1]
            if end not in clusters or end in core or len(neck) > 56:
                continue
            other, outer = clusters[end]
            if len(outer) != 3 or not all(p in graph for p in other):
                continue
            joined = core | other | set(neck)
            arms = [r for r in rays+outer if r[1] not in joined]
            if all(p in graph for p in joined) and try_join(joined, arms):
                break


def trim_flat_caps(graph, distance):
    """Two tiny terminal prongs on one thick cap are not separate strokes."""
    for node in list(graph):
        if node not in graph or len(graph[node]) != 3 or distance[node] < 2:
            continue
        reach = min(5, int(distance[node]*1.6))
        ends = []
        for first in graph[node]:
            ray = [node, first]
            while len(ray) <= reach and len(graph[ray[-1]]) == 2:
                a, b = graph[ray[-1]]
                ray.append(b if a == ray[-2] else a)
            if len(ray)-1 <= reach and len(graph[ray[-1]]) == 1:
                ends.append(ray)
            elif len(graph[ray[-1]]) != 2:
                break
        else:
            if len(ends) == 2:
                for ray in ends:
                    graph[node].remove(ray[1])
                    for tip in ray[1:]:
                        del graph[tip]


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
    # Bound the displacement at the ends of a reconstructed crossing.
    delta = np.diff(xy, axis=0)
    delta /= np.maximum(1., np.linalg.norm(delta, axis=1)[:, None]/1.5)
    xy[1:-1] += blend * np.diff(delta, axis=0)
    points = np.column_stack((xy, radius))
    points = points[np.r_[True, np.any(np.diff(points, axis=0) != 0, axis=1)]]
    length = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1))]
    if length[-1] < 2.8 or length[-1] < 2.5 * np.median(radius):
        return None

    return points


def _arc_lengths(points):
    return np.r_[0., np.cumsum(np.linalg.norm(np.diff(points[:, :2], axis=0), axis=1))]


def simplify(points, pos_tol, width_tol, tone=None, *, arc=None):
    length = _arc_lengths(points) if arc is None else arc
    # The many tiny terminal spans are cheaper to evaluate as scalar
    # samples. Keep the vector path for long sections of a stroke.
    samples = points.tolist() if len(points) <= 8192 else None
    distances = length.tolist() if samples is not None else length
    levels = None if tone is None or samples is None else np.asarray(tone).tolist()
    keep = [0, len(points) - 1]
    pending = [(keep[0], keep[-1])]
    while pending:
        a, b = pending.pop()
        span = distances[b] - distances[a]
        if b - a <= 1 or not span:
            continue
        if samples is not None and b-a <= 18 and span <= 80:
            x, y, width = samples[a][:3]
            dx, dy, dw = samples[b][0]-x, samples[b][1]-y, samples[b][2]-width
            maximum = 1.
            pivot = None
            for j in range(a+1, b):
                f = (distances[j]-distances[a])/span
                px, py, w = samples[j][:3]
                err = max(hypot(px-(x+f*dx), py-(y+f*dy))/pos_tol,
                          abs(w-(width+f*dw))/width_tol)
                if levels is not None:
                    err = max(err, abs(levels[j]-(levels[a]+f*(levels[b]-levels[a])))/.16)
                if err > maximum:
                    maximum, pivot = err, j
            if pivot is not None:
                keep.append(pivot)
                if pivot-a > 1:
                    pending.append((a, pivot))
                if b-pivot > 1:
                    pending.append((pivot, b))
            continue
        t = (length[a + 1:b] - length[a]) / span
        error = points[a + 1:b] - (points[a] + t[:, None] * (points[b] - points[a]))
        error = np.maximum(np.linalg.norm(error[:, :2], axis=1) / pos_tol, abs(error[:, 2]) / width_tol)
        if tone is not None:
            expected = tone[a]+t*(tone[b]-tone[a])
            error = np.maximum(error, abs(tone[a+1:b]-expected)/.16)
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
    if np.any((corrections > 0) & (points[:, 2] > .5)):
        adjusted = points.copy()
        adjusted[:, 2] = np.maximum(.5, points[:, 2]-np.minimum(.48, corrections))
        new_region, new_mask = paint_path(adjusted, alpha.shape)
        improved = score(new_region, new_mask)
        if improved > quality:
            return improved, adjusted, new_region, new_mask
    return quality, points, region, mask


def refit_edges(fit, alpha):
    """Project missed edge pixels onto the local normal and verify the edit."""
    score, points, region, painted = fit
    if len(points) < 3:
        return fit
    # Leave caps, tight reversals and junction endpoints anchored. Probe
    # both edges independently so one-sided loss shifts the center too.
    mid = points[1:-1]
    tangent = points[2:, :2]-points[:-2, :2]
    length = np.linalg.norm(tangent, axis=1)
    normal = tangent[:, ::-1]*[-1, 1]/np.maximum(length[:, None], 1.)
    offsets = (mid[:, 2]+.26)[:, None]*normal
    probe = np.stack((mid[:, :2]-offsets, mid[:, :2]+offsets))
    x, y = np.floor(probe).astype(int).transpose(2, 0, 1)
    rows, cols = region
    inside = (x >= cols.start) & (x < cols.stop) & (y >= rows.start) & (y < rows.stop)
    x = x.clip(cols.start, cols.stop-1)
    y = y.clip(rows.start, rows.stop-1)
    missing = inside & ~painted[y-rows.start, x-cols.start] & (alpha[y, x] >= 64)
    missing &= (length >= 1.) & (mid[:, 2] <= 4.)
    if not missing.any():
        return fit
    distance = abs((x+.5-mid[:, 0])*normal[:, 0]+(y+.5-mid[:, 1])*normal[:, 1])
    delta = np.where(missing, np.clip(distance-mid[:, 2]+.04, 0., .32), 0.)
    if not delta.any():
        return fit
    trial = points.copy()
    trial[1:-1, :2] += normal*((delta[1]-delta[0])*.5)[:, None]
    trial[1:-1, 2] += delta.mean(axis=0)
    area, mask = paint_path(trial, alpha.shape)
    # A longer spline can overshoot far from a changed control point.
    # Accept only on a strict gain without extra paint on paper.
    spill = np.count_nonzero(mask & (alpha[area] < 32))
    gain = np.count_nonzero(mask & (alpha[area] >= 64))-6*spill
    if (gain > score and spill <= np.count_nonzero(painted & (alpha[region] < 32))
            and np.count_nonzero(mask & (alpha[area] < 64))
            <= np.count_nonzero(painted & (alpha[region] < 64))):
        return gain, trial, area, mask
    return fit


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


def fine_ridges(alpha, minimum=FAINT_INK):
    """Find narrow contrast ridges, excluding wash interiors and isolated dots."""
    weak = alpha >= minimum
    if not weak.any():
        return weak
    ridge = np.zeros_like(weak)
    padded = np.pad(alpha, 2, mode='edge')
    cutoff = np.maximum(alpha, FAINT_INK) - FAINT_INK
    h, w = alpha.shape
    for y, x in ((0, 2), (2, 0), (2, 2), (2, -2)):
        left = padded[2-y:2-y+h, 2-x:2-x+w]
        right = padded[2+y:2+y+h, 2+x:2+x+w]
        ridge |= np.maximum(left, right) <= cutoff
    labels, n = ndi.label(ridge & weak, structure=np.ones((3, 3)))
    long = np.bincount(labels.ravel(), minlength=n+1) >= 6
    # Keep small halftone islands out even when they have six pixels.
    # Widely separated support within a component implies a line or arc.
    # Compact the labels first so a page of dots cannot allocate one
    # Python bounding box per speck.
    long[0] = False
    compact = np.cumsum(long, dtype=np.int32)
    compact[~long] = 0
    labels = compact[labels]
    keep = np.ones(int(compact.max())+1, dtype=bool)
    keep[0] = False
    for i, box in enumerate(ndi.find_objects(labels), 1):
        keep[i] = max(s.stop-s.start for s in box) >= 6
    return keep[labels]


def fitting_ink(alpha):
    """Include supported faint strokes, but not the fringe of a dark line."""
    faint = (alpha >= FAINT_INK) & (alpha < 64)
    if not faint.any():
        return alpha
    near = ndi.maximum_filter(alpha, size=3)
    weak = faint & (near <= alpha.astype(np.int16)+24) & fine_ridges(alpha)
    if not weak.any():
        return alpha
    support = alpha.copy()
    support[weak] = 64
    return support


def adaptive_fit(samples, alpha, detail, tone):
    """Spend points on fine curves and tonal transitions, less on flat runs."""
    radius = np.median(samples[:, 2])
    fine = np.clip(1.5-radius, 0., 1.)
    scale = 1.32-.38*fine-.22*detail
    arc = _arc_lengths(samples)
    full = simplify(samples, .20*scale, .24*scale, tone, arc=arc)
    fitted = evaluate_path(full, alpha)
    if len(full) < 4:
        return fitted
    sparse = simplify(samples, .46*scale, .42*scale, tone, arc=arc)
    saved = len(full)-len(sparse)
    if saved <= .15*len(full):
        return fitted
    alternative = evaluate_path(sparse, alpha)
    # A faint line can vanish with a subpixel drift. Be conservative on
    # fine pages, but still compress perfectly straight runs.
    budget = min((.022-.014*detail)*fitted[0], .45*saved)
    return alternative if alternative[0] >= fitted[0]-budget else fitted


def center_tone(original, points):
    coords = (points[:, 1]-.5, points[:, 0]-.5)
    levels = ndi.map_coordinates(original, coords, order=1, mode='nearest')
    nearest = ndi.map_coordinates(original, coords, order=0, mode='nearest')
    # Avoid diluting a one-pixel ridge with the paper beside it.
    return np.where(points[:, 2] <= .75, np.maximum(levels, nearest), levels)/255.


def split_ink(alpha, *, pen=None):
    """Return stroke (x, y, radius, opacity) arrays and the residual alpha."""
    original = alpha
    alpha = fitting_ink(original)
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
    narrow = ink & ~broad
    skeleton = skeletonize(narrow)
    # Iterative thinning occasionally erases a long diagonal back to the
    # junction. Retry only components missing an entire stretch of ink.
    missing = narrow & ~ndi.maximum_filter(skeleton, size=2*limit+5)
    if missing.any():
        labels, count = ndi.label(narrow, structure=np.ones((3, 3)))
        lost = np.bincount(labels[missing], minlength=count+1)
        retry = (lost >= 8)[labels]
        if retry.any():
            skeleton[retry] = skeletonize(narrow & retry, method="lee")[retry]
    # Preserve the original limit for previews and allow larger native pages.
    # Bound the graph before allocating junctions and edges.
    max_skeleton_pixels = max(350_000, min(1_000_000, alpha.size // 10))
    if np.count_nonzero(skeleton) > max_skeleton_pixels:
        raise ValueError("ink-too-complex")

    graph = skeleton_graph(skeleton)
    # Use the distribution on the ridges, never the amount of blank paper.
    ink_levels = original[skeleton[1:-1, 1:-1]]
    detail = float(np.mean(ink_levels < 155)) if ink_levels.size else 0.
    trim_flat_caps(graph, distance)
    join_crossing_clusters(graph, distance)
    resolve_crossings(graph, distance)
    continuation = pair_edges(graph, distance)
    residual = original.copy()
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
        levels = center_tone(original, samples)
        tone = ndi.median_filter(levels, size=3, mode='nearest')
        fit = adaptive_fit(samples, alpha, detail, tone)
        _, points, region, predicted = refit_edges(fit, alpha)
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
        center_alpha = center_tone(original, points)
        opacity = np.clip(center_alpha, FAINT_INK/255, 1)
        residual[region][owned] = 0
        strokes.append(np.column_stack((points, opacity)))
    # Move the faint antialiasing fringe with the editable ink. Require
    # two supporting pixels and protect any neighbour of retained ink.
    faint = (alpha > 0) & (alpha < 64)
    if pen is not None:
        faint &= pen > 0
    if strokes and faint.any():
        moved = (alpha >= 64) & (residual == 0)
        support = ndi.convolve(moved.astype(np.uint8), np.ones((3, 3), np.uint8), mode="constant")
        independent = (residual >= FAINT_INK) & (support == 0)
        retained = ndi.maximum_filter((residual >= 64) | independent, size=3, mode="constant")
        residual[faint & (support >= 2) & ~retained] = 0
    return strokes, residual
