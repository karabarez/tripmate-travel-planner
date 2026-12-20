"""Geographic primitives: distance, travel time, and route ordering."""
from __future__ import annotations

import math
from typing import Sequence

EARTH_RADIUS_KM = 6371.0088
WALK_KMH = 4.5
TRANSIT_KMH = 18.0
WALK_LIMIT_KM = 1.2
TRANSIT_OVERHEAD_MIN = 8  # waiting / getting a cab


def haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1 = map(math.radians, a)
    lat2, lng2 = map(math.radians, b)
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(h))


def travel_minutes(a: tuple[float, float], b: tuple[float, float]) -> int:
    km = haversine_km(a, b)
    if km <= WALK_LIMIT_KM:
        return max(1, round(km / WALK_KMH * 60))
    return round(km / TRANSIT_KMH * 60) + TRANSIT_OVERHEAD_MIN


def route_length_km(points: Sequence[tuple[float, float]]) -> float:
    return sum(haversine_km(points[i], points[i + 1]) for i in range(len(points) - 1))


def order_route(points: Sequence[tuple[float, float]], start: int = 0) -> list[int]:
    """Open-path ordering: nearest-neighbour seed, then 2-opt improvement.

    Returns indices into `points`. Good enough for <=15 stops/day (2-opt is O(n^2) per pass).
    """
    n = len(points)
    if n <= 2:
        return list(range(n))
    unvisited = set(range(n)) - {start}
    path = [start]
    while unvisited:
        last = points[path[-1]]
        nxt = min(unvisited, key=lambda i: haversine_km(last, points[i]))
        path.append(nxt)
        unvisited.remove(nxt)

    improved = True
    while improved:
        improved = False
        for i in range(1, n - 1):
            for j in range(i + 1, n):
                a, b = points[path[i - 1]], points[path[i]]
                c = points[path[j]]
                d = points[path[j + 1]] if j + 1 < n else None
                before = haversine_km(a, b) + (haversine_km(c, d) if d else 0)
                after = haversine_km(a, c) + (haversine_km(b, d) if d else 0)
                if after < before - 1e-9:
                    path[i : j + 1] = reversed(path[i : j + 1])
                    improved = True
    return path
