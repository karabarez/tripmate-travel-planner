"""Distances, travel times and route ordering (app/geo.py)."""
import itertools

import pytest

from app.geo import (TRANSIT_OVERHEAD_MIN, WALK_LIMIT_KM, haversine_km, order_route,
                     route_length_km, travel_minutes)

DELHI = (28.6139, 77.2090)
MUMBAI = (19.0760, 72.8777)
JAIPUR_HAWA_MAHAL = (26.9239, 75.8267)


def test_haversine_known_distance_and_symmetry():
    d = haversine_km(DELHI, MUMBAI)
    assert 1140 < d < 1160                               # about 1,150 km as the crow flies
    assert haversine_km(MUMBAI, DELHI) == pytest.approx(d)
    assert haversine_km(DELHI, DELHI) == 0


def test_haversine_across_the_date_line():
    # 179.9°E to 179.9°W is a short hop, not most of the way round the world.
    assert haversine_km((0, 179.9), (0, -179.9)) < 25


def test_short_hops_are_walked_and_long_ones_use_transport():
    near = (JAIPUR_HAWA_MAHAL[0] + 0.005, JAIPUR_HAWA_MAHAL[1])    # ~0.55 km north
    walk = travel_minutes(JAIPUR_HAWA_MAHAL, near)
    assert haversine_km(JAIPUR_HAWA_MAHAL, near) < WALK_LIMIT_KM
    assert 5 <= walk <= 10                                          # walking pace
    far = (JAIPUR_HAWA_MAHAL[0] + 0.09, JAIPUR_HAWA_MAHAL[1])      # ~10 km north
    assert travel_minutes(JAIPUR_HAWA_MAHAL, far) >= TRANSIT_OVERHEAD_MIN + 30
    assert travel_minutes(JAIPUR_HAWA_MAHAL, JAIPUR_HAWA_MAHAL) == 1   # never zero minutes


def test_route_length_sums_each_leg():
    pts = [(0, 0), (0, 1), (1, 1)]
    assert route_length_km(pts) == pytest.approx(haversine_km(pts[0], pts[1]) + haversine_km(pts[1], pts[2]))
    assert route_length_km(pts[:1]) == 0 and route_length_km([]) == 0


@pytest.mark.parametrize("n", [0, 1, 2])
def test_tiny_routes_are_kept_as_given(n):
    assert order_route([(i, i) for i in range(n)]) == list(range(n))


def test_route_visits_every_stop_once_from_the_start():
    pts = [(26.92, 75.82), (26.98, 75.85), (26.85, 75.80), (26.90, 75.78), (26.95, 75.70), (26.88, 75.83)]
    for start in range(len(pts)):
        path = order_route(pts, start=start)
        assert path[0] == start and sorted(path) == list(range(len(pts)))


def test_route_untangles_a_zigzag():
    # Stops along a line, given out of order: the best route is simply left to right.
    xs = [0.0, 0.4, 0.1, 0.3, 0.2, 0.5]
    pts = [(0.0, x) for x in xs]
    path = order_route(pts, start=0)
    assert [xs[i] for i in path] == sorted(xs)


def test_route_is_as_short_as_the_best_possible_on_small_inputs():
    pts = [(26.92, 75.82), (26.98, 75.85), (26.85, 75.80), (26.90, 75.78), (26.95, 75.70), (26.88, 75.90), (26.93, 75.76)]
    got = route_length_km([pts[i] for i in order_route(pts, start=0)])
    best = min(route_length_km([pts[0]] + [pts[i] for i in perm])
               for perm in itertools.permutations(range(1, len(pts))))
    assert got <= best * 1.05          # 2-opt should land within 5% of the true optimum here
