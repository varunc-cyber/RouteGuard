from bisect import bisect_right
from math import radians, sin, cos, asin, sqrt, exp
import polyline


def miles(a, b):
    x, y, u, v = map(radians, (*a, *b))
    return 7917.52 * asin(
        sqrt(sin((v - y) / 2) ** 2 + cos(y) * cos(v) * sin((u - x) / 2) ** 2)
    )


def sample(leg, step):
    line = polyline.decode(leg["shape"], precision=6, geojson=True)
    distances, times = [0], [0] * len(line)
    for a, b in zip(line, line[1:]):
        distances.append(distances[-1] + miles(a, b))
    elapsed = 0
    for m in leg["maneuvers"]:
        start, end = m["begin_shape_index"], m["end_shape_index"]
        length = distances[end] - distances[start]
        if length:
            for i in range(start, end):
                times[i] = (
                    elapsed + m["time"] * (distances[i] - distances[start]) / length
                )
        elapsed += m["time"]
        times[end] = elapsed
    total = distances[-1]
    if total < 0.05 or total > 4000:
        raise ValueError("Choose a route between 0.05 and 4,000 miles.")
    points = []
    for d in [*range(0, int(total) + 1, step), total]:
        if points and d == points[-1]["mi"]:
            continue
        i = bisect_right(distances, d) - 1
        if i == len(line) - 1:
            xy, eta = line[i], elapsed
        else:
            f = (d - distances[i]) / (distances[i + 1] - distances[i])
            xy = [a + (b - a) * f for a, b in zip(line[i], line[i + 1])]
            eta = times[i] + f * (times[i + 1] - times[i])
        points.append(dict(mi=d, xy=xy, seconds=round(eta), index=i))
    return dict(line=line, points=points, seconds=round(elapsed), mi=total)


def risk(weather, load):
    if weather is None:
        return -1, "Forecast unavailable"
    w, r, s = weather
    wind = bisect_right([25, 35, 45, 55], w)
    reason = "Wind speed"
    if 45 <= w < 55 and load > 30000:
        wind, reason = 4, "Wind ≥45 mph with cargo over 30,000 lb"
    elif 35 <= w < 45 and load > 40000:
        wind, reason = 3, "Wind ≥35 mph with cargo over 40,000 lb"
    rain = 4 if r > 1 else bisect_right([0.1, 0.25, 0.5], r)
    snow = 4 if s > 3 else bisect_right([0.5, 1, 2], s)
    level = max(wind, rain, snow)
    return level, (
        "All readings below moderate thresholds"
        if not level
        else reason if level == wind else "Rainfall" if level == rain else "Snowfall"
    )


def score(routes, load):
    eligible = []
    for i, route in enumerate(routes):
        pts = route["points"]
        exposure = [0.0] * 5
        for p in pts:
            p["level"], p["reason"] = risk(p["weather"], load)
        for a, b in zip(pts, pts[1:]):
            level = max(a["level"], b["level"])
            if level >= 0 and min(a["level"], b["level"]) >= 0:
                exposure[level] += b["mi"] - a["mi"]
        complete = all(p["level"] >= 0 for p in pts)
        avg = (
            sum(j * x for j, x in enumerate(exposure)) / route["mi"]
            if complete
            else None
        )
        route.update(exposure=exposure, avg=avg, peak=max(p["level"] for p in pts))
        if complete and not exposure[4]:
            eligible.append((exposure[3], exposure[2], avg, route["seconds"], i))
    return min(eligible)[-1] if eligible else None


def simulated(xy, h):
    x, y = xy

    def storm(a, b):
        return exp(-((x - a - h * 0.065) ** 2 + (y - b) ** 2) * 1.7)

    north, south, center = storm(-93, 41.6), storm(-90.7, 38.9), storm(-90.5, 40.4)
    return [
        round(11 + 5 * sin(x + h * 0.3) + 30 * north + 42 * south + 14 * center, 1),
        round(0.38 * north + 0.65 * south + 0.16 * center, 2),
        round(1.4 * north, 2),
    ]
