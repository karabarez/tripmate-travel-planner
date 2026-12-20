"""TripMate AI service: route clustering, scheduling, disruption re-planning, packing lists.

Internal service: only the Node API calls it, authenticated by a shared secret header.
"""
from __future__ import annotations

import os

from datetime import date, timedelta
from typing import Literal

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field

from . import planner
from .models import (
    ClusterRequest, ClusterResponse, PackingRequest, PackingResponse,
    ReplanRequest, ReplanResponse, ScheduleRequest, ScheduleResponse,
)
from .packing import build_packing_list
from . import docs, research, sources

INTERNAL_KEY = os.getenv("AI_INTERNAL_KEY", "dev-internal-key")


def require_internal(x_internal_key: str = Header(default="")) -> None:
    if x_internal_key != INTERNAL_KEY:
        raise HTTPException(status_code=401, detail="internal endpoint")


app = FastAPI(title="TripMate AI", version="0.1.0")


@app.on_event("startup")
def _warm_models() -> None:
    import threading
    threading.Thread(target=docs.warm_up, daemon=True).start()
api = Depends(require_internal)


@app.get("/health")
def health() -> dict:
    return {"ok": True}


@app.post("/cluster", response_model=ClusterResponse, dependencies=[api])
def cluster(req: ClusterRequest) -> ClusterResponse:
    days = planner.cluster_into_days(req.stops, req.days)
    return ClusterResponse(days=days, total_km=planner.total_km(days))


@app.post("/schedule", response_model=ScheduleResponse, dependencies=[api])
def schedule(req: ScheduleRequest) -> ScheduleResponse:
    stops, dropped = planner.schedule(req.stops, req.day_start, req.day_end)
    return ScheduleResponse(stops=stops, dropped=dropped)


@app.post("/replan", response_model=ReplanResponse, dependencies=[api])
def replan(req: ReplanRequest) -> ReplanResponse:
    stops, changes = planner.replan(
        req.kind, req.stops, req.now, req.day_end, req.delay_min, req.alternatives
    )
    return ReplanResponse(stops=stops, changes=changes)


@app.post("/packing", response_model=PackingResponse, dependencies=[api])
def packing(req: PackingRequest) -> PackingResponse:
    return PackingResponse(items=build_packing_list(**req.model_dump()))


# ---------------------------------------------------------------- web research

class ItineraryRequest(BaseModel):
    destination: str = Field(..., min_length=2, max_length=100)
    start_date: date
    end_date: date
    pace: Literal["relaxed", "balanced", "packed"] = "balanced"
    interests: list[str] = []
    notes: str = Field("", max_length=300)   # free text, only used when a language model plans the trip


class HotelsRequest(BaseModel):
    destination: str = Field(..., min_length=2, max_length=100)
    limit: int = Field(30, ge=1, le=60)


def _research_error(e: research.ResearchError) -> HTTPException:
    return HTTPException(status_code=422, detail={"message": str(e), "suggestions": e.suggestions})


@app.post("/research/itinerary", dependencies=[api])
async def research_itinerary(req: ItineraryRequest) -> dict:
    try:
        # network-bound and blocking: keep it off the event loop
        return await run_in_threadpool(
            research.build_itinerary, req.destination, req.start_date, req.end_date, req.pace, req.interests, req.notes)
    except research.ResearchError as e:
        raise _research_error(e)


@app.post("/research/hotels", dependencies=[api])
async def research_hotels(req: HotelsRequest) -> dict:
    def run():
        place, guide = research.resolve(req.destination)
        return {"destination": place, "hotels": research.hotels(place, guide, limit=req.limit),
                "source": f"https://en.wikivoyage.org/wiki/{(guide['title'] or '').replace(' ', '_')}" if guide["title"] else None}
    try:
        return await run_in_threadpool(run)
    except research.ResearchError as e:
        raise _research_error(e)


@app.get("/research/geocode", dependencies=[api])
async def research_geocode(q: str) -> dict:
    return {"results": await run_in_threadpool(sources.geocode, q)}


@app.post("/research/indoor", dependencies=[api])
async def research_indoor(req: HotelsRequest) -> dict:
    """Indoor places from the travel guide (museums, palaces, temples, markets...): the pool
    Disruption Mode swaps outdoor stops into when it rains and the group has no indoor ideas."""
    def run():
        place, guide = research.resolve(req.destination)
        # "Sound and light" shows are evening events, usually in an open-air courtyard.
        cands = [c for c in research._candidates(place, guide) if c["indoor"] and c["category"] != "show"]
        cands.sort(key=lambda c: -research._score(c, set()))
        return {"places": [{"name": c["name"], "lat": c["lat"], "lng": c["lng"], "category": c["category"],
                            "duration_min": c["duration_min"], "fame": c["fame"]} for c in cands[: req.limit]]}
    try:
        return await run_in_threadpool(run)
    except research.ResearchError as e:
        raise _research_error(e)


# ---------------------------------------------------------------- weather watch

class WeatherRequest(BaseModel):
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    start_date: date
    end_date: date


@app.post("/weather/days", dependencies=[api])
async def weather_days(req: WeatherRequest) -> dict:
    """Daily forecast (or last year's weather for dates beyond the 15-day forecast window)."""
    if req.end_date < req.start_date or (req.end_date - req.start_date).days > 31:
        raise HTTPException(status_code=400, detail="date range must be 1-31 days")
    wx = await run_in_threadpool(sources.weather, req.lat, req.lng, req.start_date, req.end_date)
    return {"kind": wx["kind"], "days": [
        {"date": (req.start_date + timedelta(days=i)).isoformat(), **d}
        for i, d in enumerate(wx["days"])]}


# ---------------------------------------------------------------- ticket Q&A

class IngestRequest(BaseModel):
    filename: str = Field(..., min_length=1, max_length=200)
    mime: str = Field("application/octet-stream", max_length=100)
    data_b64: str = Field(..., max_length=12_000_000)


class DocMeta(BaseModel):
    id: str
    filename: str
    kind: str = "other"
    fields: dict[str, list[str]] = {}


class DocChunk(BaseModel):
    document_id: str
    filename: str
    page: int = 1
    content: str
    embedding: list[float] | None = None


class AnswerRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=500)
    docs: list[DocMeta]
    chunks: list[DocChunk] = Field(default_factory=list, max_length=2000)
    question_embedding: list[float] | None = None


class EmbedRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)


@app.post("/docs/ingest", dependencies=[api])
async def docs_ingest(req: IngestRequest) -> dict:
    try:
        return await run_in_threadpool(docs.ingest, req.filename, req.mime, req.data_b64)
    except docs.DocError as e:
        raise HTTPException(status_code=422, detail={"message": str(e), "suggestions": []})


@app.post("/docs/embed-query", dependencies=[api])
async def docs_embed_query(req: EmbedRequest) -> dict:
    return {"embedding": await run_in_threadpool(docs.embed_query, req.text)}


@app.post("/docs/answer", dependencies=[api])
async def docs_answer(req: AnswerRequest) -> dict:
    return await run_in_threadpool(
        docs.answer, req.question, [d.model_dump() for d in req.docs],
        [c.model_dump() for c in req.chunks], req.question_embedding)


@app.get("/docs/status", dependencies=[api])
def docs_status() -> dict:
    return {"embeddings": os.getenv("TRIPMATE_EMBEDDINGS", "on") != "off", "model": docs.EMBED_MODEL, "llm": docs.llm_enabled(), "llm_name": docs.llm.label()}
