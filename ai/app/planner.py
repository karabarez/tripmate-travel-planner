"""Day clustering, scheduling, and disruption re-planning."""
from __future__ import annotations

import math
from datetime import time

from .geo import haversine_km, order_route, route_length_km, travel_minutes
from .models import Change, ScheduledStop, Stop


def _mins(t: time) -> int:
    return t.hour * 60 + t.minute


def _time(m: int) -> time:
    m = max(0, min(m, 24 * 60 - 1))
    return time(m // 60, m % 60)


def _pt(s: Stop) -> tuple[float, float]:
    return (s.lat, s.lng)


# ---------------------------------------------------------------- clustering

def cluster_into_days(stops: list[Stop], days: int, max_iter: int = 50) -> list[list[Stop]]:
    """Capacity-balanced k-means: groups nearby stops into `days` groups of near-equal size,
    then orders each group into a short walking/transit path.

    Balancing matters: plain k-means happily puts 9 stops on one day and 1 on another.
    """
    if not stops:
        return [[] for _ in range(days)]
    k = min(days, len(stops))
    cap = math.ceil(len(stops) / k)
    pts = [_pt(s) for s in stops]

    # farthest-point initialisation: deterministic and spreads centres out
    centres = [pts[0]]
    while len(centres) < k:
        centres.append(max(pts, key=lambda p: min(haversine_km(p, c) for c in centres)))

    assign: list[int] = [-1] * len(stops)
    for _ in range(max_iter):
        # greedy capacity-constrained assignment: most "decided" points pick first
        order = sorted(
            range(len(pts)),
            key=lambda i: _regret(pts[i], centres),
            reverse=True,
        )
        load = [0] * k
        new_assign = [-1] * len(pts)
        for i in order:
            for c in sorted(range(k), key=lambda c: haversine_km(pts[i], centres[c])):
                if load[c] < cap:
                    new_assign[i] = c
                    load[c] += 1
                    break
        if new_assign == assign:
            break
        assign = new_assign
        for c in range(k):
            members = [pts[i] for i in range(len(pts)) if assign[i] == c]
            if members:
                centres[c] = (
                    sum(p[0] for p in members) / len(members),
                    sum(p[1] for p in members) / len(members),
                )

    groups: list[list[Stop]] = [[] for _ in range(days)]
    for i, c in enumerate(assign):
        groups[c].append(stops[i])
    return [[g[i] for i in order_route([_pt(s) for s in g])] if g else [] for g in groups]


def _regret(p: tuple[float, float], centres: list[tuple[float, float]]) -> float:
    d = sorted(haversine_km(p, c) for c in centres)
    return d[1] - d[0] if len(d) > 1 else 0.0


def total_km(days: list[list[Stop]]) -> float:
    return round(sum(route_length_km([_pt(s) for s in d]) for d in days), 2)


# ---------------------------------------------------------------- scheduling

def schedule(stops: list[Stop], day_start: time, day_end: time) -> tuple[list[ScheduledStop], list[Stop]]:
    """Assign start times in the given order, respecting opening hours.

    A stop that would end after closing time or after `day_end` is dropped (returned separately)
    rather than silently scheduled into an impossible slot.
    """
    out: list[ScheduledStop] = []
    dropped: list[Stop] = []
    clock = _mins(day_start)
    end = _mins(day_end)
    prev: Stop | None = None
    for s in stops:
        travel = travel_minutes(_pt(prev), _pt(s)) if prev else 0
        arrive = clock + travel
        warnings: list[str] = []
        start = arrive
        if s.opens_at and arrive < _mins(s.opens_at):
            start = _mins(s.opens_at)
            warnings.append(f"waits {start - arrive} min for opening")
        finish = start + s.duration_min
        closes = _mins(s.closes_at) if s.closes_at else end
        if finish > min(closes, end):
            dropped.append(s)
            continue
        out.append(
            ScheduledStop(
                **s.model_dump(exclude={"start_time"}),
                start_time=_time(start),
                end_time=_time(finish),
                travel_min_from_prev=travel,
                warnings=warnings,
            )
        )
        clock = finish
        prev = s
    return out, dropped


# ---------------------------------------------------------------- disruption mode

def replan(
    kind: str,
    stops: list[Stop],
    now: time,
    day_end: time,
    delay_min: int = 0,
    alternatives: list[Stop] | None = None,
) -> tuple[list[ScheduledStop], list[Change]]:
    """Self-healing re-plan for the rest of today.

    delay  – start later; if things no longer fit, drop the lowest-priority stops first.
    rain   – swap outdoor stops for the nearest unused indoor alternative; drop if none.
    tired  – shorten every visit by 30% and cut to the highest-priority stops, slower pace.
    """
    alternatives = alternatives or []
    changes: list[Change] = []
    plan = [s.model_copy() for s in stops]
    start = now

    if kind == "delay":
        start = _time(_mins(now) + delay_min)
        changes.append(Change(type="shifted", stop_id="*", detail=f"day resumes at {start.strftime('%H:%M')}"))

    elif kind == "rain":
        used = {s.id for s in plan}
        for i, s in enumerate(plan):
            if s.indoor:
                continue
            pool = [a for a in alternatives if a.indoor and a.id not in used]
            if not pool:
                continue  # dropped later if still outdoor
            best = min(pool, key=lambda a: haversine_km(_pt(s), _pt(a)))
            used.add(best.id)
            plan[i] = best.model_copy(update={"priority": s.priority})
            changes.append(Change(type="swapped", stop_id=s.id, detail=f"{s.name} -> {best.name} (indoor)"))
        for s in [s for s in plan if not s.indoor]:
            plan.remove(s)
            changes.append(Change(type="dropped", stop_id=s.id, detail=f"{s.name}: outdoor, no indoor alternative"))
        plan = [plan[i] for i in order_route([_pt(s) for s in plan])] if plan else []

    elif kind == "tired":
        for s in plan:
            shorter = max(20, round(s.duration_min * 0.7))
            if shorter < s.duration_min:
                changes.append(Change(type="shortened", stop_id=s.id, detail=f"{s.name}: {s.duration_min} -> {shorter} min"))
                s.duration_min = shorter
        keep = max(1, math.ceil(len(plan) * 0.6))
        ranked = sorted(plan, key=lambda s: s.priority, reverse=True)
        cut = {s.id for s in ranked[keep:]}
        for s in plan:
            if s.id in cut:
                changes.append(Change(type="dropped", stop_id=s.id, detail=f"{s.name}: lower priority, saving energy"))
        plan = [s for s in plan if s.id not in cut]

    else:
        raise ValueError(f"unknown disruption kind: {kind}")

    # Fit to remaining time: repeatedly drop the lowest-priority stop until nothing overflows.
    while True:
        scheduled, overflow = schedule(plan, start, day_end)
        if not overflow:
            break
        victim = min(plan, key=lambda s: (s.priority, -s.duration_min))
        plan.remove(victim)
        changes.append(Change(type="dropped", stop_id=victim.id, detail=f"{victim.name}: no longer fits today"))
    return scheduled, changes
