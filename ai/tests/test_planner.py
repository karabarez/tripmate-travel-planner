from datetime import time

from fastapi.testclient import TestClient

from app.geo import haversine_km, order_route, route_length_km
from app.main import app, INTERNAL_KEY
from app.models import Stop
from app.planner import cluster_into_days, replan, schedule

# Two neighbourhoods of Jaipur ~8 km apart
OLD_CITY = [
    Stop(id="hawa", name="Hawa Mahal", lat=26.9239, lng=75.8267),
    Stop(id="city", name="City Palace", lat=26.9258, lng=75.8237, indoor=True),
    Stop(id="jantar", name="Jantar Mantar", lat=26.9248, lng=75.8246),
]
AMER = [
    Stop(id="amer", name="Amer Fort", lat=26.9855, lng=75.8513),
    Stop(id="jal", name="Jal Mahal", lat=26.9535, lng=75.8462),
    Stop(id="panna", name="Panna Meena Stepwell", lat=26.9868, lng=75.8556),
]


def test_haversine_known_distance():
    # Delhi -> Mumbai is ~1150 km great-circle
    assert 1130 < haversine_km((28.6139, 77.2090), (19.0760, 72.8777)) < 1170


def test_order_route_never_worse_than_input():
    pts = [(0, 0), (0, 3), (0, 1), (0, 2)]
    order = order_route(pts)
    assert route_length_km([pts[i] for i in order]) <= route_length_km(pts)
    assert sorted(order) == [0, 1, 2, 3]


def test_cluster_separates_neighbourhoods_and_balances():
    days = cluster_into_days(OLD_CITY + AMER, days=2)
    ids = [{s.id for s in d} for d in days]
    assert {s.id for s in OLD_CITY} in ids
    assert {s.id for s in AMER} in ids


def test_cluster_balances_lopsided_input():
    stops = [Stop(id=f"s{i}", name=str(i), lat=26.92 + i * 1e-4, lng=75.82) for i in range(9)]
    stops.append(Stop(id="far", name="far", lat=27.5, lng=76.5))
    days = cluster_into_days(stops, days=2)
    assert sorted(len(d) for d in days) == [5, 5]


def test_schedule_waits_for_opening_and_drops_overflow():
    s = [
        Stop(id="a", name="A", lat=26.92, lng=75.82, duration_min=60, opens_at=time(10, 0)),
        Stop(id="b", name="B", lat=26.92, lng=75.82, duration_min=600),
    ]
    out, dropped = schedule(s, time(9, 0), time(18, 0))
    assert out[0].start_time == time(10, 0)
    assert "waits" in out[0].warnings[0]
    assert [d.id for d in dropped] == ["b"]


def test_rain_swaps_outdoor_for_nearest_indoor():
    alts = [
        Stop(id="museum", name="Albert Hall Museum", lat=26.9116, lng=75.8195, indoor=True),
        Stop(id="mall", name="World Trade Park", lat=26.8535, lng=75.8047, indoor=True),
    ]
    stops, changes = replan("rain", OLD_CITY, time(10, 0), time(21, 0), alternatives=alts)
    assert all(s.indoor for s in stops)
    assert {s.id for s in stops} == {"city", "museum", "mall"}
    assert sum(c.type == "swapped" for c in changes) == 2


def test_delay_drops_lowest_priority_first():
    stops = [
        Stop(id="hi", name="Must see", lat=26.92, lng=75.82, duration_min=120, priority=5),
        Stop(id="lo", name="Optional", lat=26.92, lng=75.82, duration_min=120, priority=0),
    ]
    out, changes = replan("delay", stops, time(15, 0), time(19, 0), delay_min=60)
    assert [s.id for s in out] == ["hi"]
    assert out[0].start_time == time(16, 0)
    assert any(c.type == "dropped" and c.stop_id == "lo" for c in changes)


def test_tired_keeps_top_priorities_and_shortens():
    stops = [Stop(id=str(i), name=str(i), lat=26.92, lng=75.82, duration_min=100, priority=i) for i in range(5)]
    out, _ = replan("tired", stops, time(10, 0), time(21, 0))
    assert [s.id for s in out] == ["2", "3", "4"]
    assert all(s.duration_min == 70 for s in out)


def test_api_requires_internal_key():
    c = TestClient(app)
    assert c.post("/packing", json={}).status_code == 401
    r = c.post(
        "/packing",
        headers={"x-internal-key": INTERNAL_KEY},
        json={"days": 3, "min_temp_c": 2, "max_temp_c": 10, "rain_expected": True,
              "activities": ["temple"], "members": ["u1", "u2"]},
    )
    assert r.status_code == 200
    items = r.json()["items"]
    labels = {i["label"] for i in items}
    assert "Warm jacket" in labels and "Compact umbrella / rain jacket" in labels
    assert {i["assigned_to"] for i in items if i["shared"]} == {"u1", "u2"}
