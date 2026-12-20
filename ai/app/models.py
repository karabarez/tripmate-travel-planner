from __future__ import annotations

from datetime import time
from typing import Literal, Optional

from pydantic import BaseModel, Field


class Stop(BaseModel):
    id: str
    name: str
    lat: float
    lng: float
    category: str = "sight"
    indoor: bool = False
    duration_min: int = Field(60, ge=5, le=600)
    opens_at: Optional[time] = None
    closes_at: Optional[time] = None
    priority: int = Field(1, ge=0, le=5)  # higher = more important (e.g. vote score)
    start_time: Optional[time] = None


class ScheduledStop(Stop):
    start_time: time
    end_time: time
    travel_min_from_prev: int
    warnings: list[str] = []


class ClusterRequest(BaseModel):
    stops: list[Stop]
    days: int = Field(..., ge=1, le=60)


class ClusterResponse(BaseModel):
    days: list[list[Stop]]
    total_km: float


class ScheduleRequest(BaseModel):
    stops: list[Stop]
    day_start: time = time(9, 0)
    day_end: time = time(21, 0)


class ScheduleResponse(BaseModel):
    stops: list[ScheduledStop]
    dropped: list[Stop]


DisruptionKind = Literal["delay", "rain", "tired"]


class ReplanRequest(BaseModel):
    kind: DisruptionKind
    stops: list[Stop]                      # remaining stops for today, in planned order
    now: time                              # current local time
    delay_min: int = 0                     # for kind == "delay"
    alternatives: list[Stop] = []          # candidate pool for swaps (e.g. nearby indoor POIs)
    day_end: time = time(21, 0)


class Change(BaseModel):
    type: Literal["swapped", "dropped", "shifted", "shortened"]
    stop_id: str
    detail: str


class ReplanResponse(BaseModel):
    stops: list[ScheduledStop]
    changes: list[Change]


class PackingRequest(BaseModel):
    days: int = Field(..., ge=1, le=60)
    min_temp_c: float
    max_temp_c: float
    rain_expected: bool = False
    activities: list[str] = []
    members: list[str] = []                # user ids for shared-item assignment


class PackingItem(BaseModel):
    label: str
    category: str
    shared: bool = False
    assigned_to: Optional[str] = None


class PackingResponse(BaseModel):
    items: list[PackingItem]
