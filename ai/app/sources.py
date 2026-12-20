"""Fetchers for open travel data, with an in-memory TTL cache and polite retries.

Sources (all free, no key, and their terms allow this use with attribution):
  - Open-Meteo geocoding + forecast + archive     https://open-meteo.com  (CC BY 4.0)
  - Wikivoyage listings (see/do/eat/sleep)         https://en.wikivoyage.org (CC BY-SA)
  - Wikidata sitelink counts (popularity signal)   https://www.wikidata.org (CC0)
  - Wikipedia page summaries                       https://en.wikipedia.org (CC BY-SA)
"""
from __future__ import annotations

import html
import re
import threading
from concurrent.futures import ThreadPoolExecutor
import time
from datetime import date, timedelta
from typing import Any

import httpx

UA = {"User-Agent": "TripMate/0.1 (student portfolio project; itinerary research)"}
_client = httpx.Client(headers=UA, timeout=25, follow_redirects=True)
_cache: dict[str, tuple[float, Any]] = {}
_lock = threading.Lock()
DAY = 86400


def _cached(key: str, ttl: int, fn):
    now = time.time()
    with _lock:
        hit = _cache.get(key)
        if hit and hit[0] > now:
            return hit[1]
    value = fn()
    if value is None or value == {}:
        return value  # never cache a failure: the next request should try again
    with _lock:
        _cache[key] = (now + ttl, value)
        if len(_cache) > 2000:  # crude bound
            for k in sorted(_cache, key=lambda k: _cache[k][0])[:500]:
                _cache.pop(k, None)
    return value


def _get(url: str, params: dict, tries: int = 4) -> Any:
    for i in range(tries):
        wait = 1.5 * (i + 1)
        try:
            r = _client.get(url, params=params)
            if r.status_code in (429, 502, 503, 504):
                ra = r.headers.get("retry-after", "")
                wait = min(float(ra), 10) if ra.isdigit() else wait * 2
                raise httpx.HTTPStatusError("busy", request=r.request, response=r)
            r.raise_for_status()
            return r.json()
        except (httpx.HTTPError, ValueError):
            if i == tries - 1:
                raise
            time.sleep(wait)


# ---------------------------------------------------------------- geocoding

def geocode(name: str, count: int = 6) -> list[dict]:
    def run():
        d = _get("https://geocoding-api.open-meteo.com/v1/search", {"name": name, "count": count, "language": "en"})
        return [
            {
                "name": r["name"], "region": r.get("admin1"), "country": r.get("country"),
                "country_code": r.get("country_code"), "lat": r["latitude"], "lng": r["longitude"],
                "population": r.get("population") or 0, "timezone": r.get("timezone"),
            }
            for r in d.get("results", [])
        ]
    return _cached(f"geo:{name.lower()}:{count}", 7 * DAY, run)


# ---------------------------------------------------------------- weather

def weather(lat: float, lng: float, start: date, end: date) -> dict:
    """Daily forecast when the dates are within 15 days; otherwise the same dates last year
    from the archive, labelled as 'typical' so the UI doesn't present it as a forecast."""
    today = date.today()
    forecast = start >= today and end <= today + timedelta(days=15)
    if forecast:
        url, s, e = "https://api.open-meteo.com/v1/forecast", start, end
    else:
        shift = 1
        while start.replace(year=start.year - shift) >= today - timedelta(days=5):
            shift += 1
        s, e = _minus_years(start, shift), _minus_years(end, shift)
        url = "https://archive-api.open-meteo.com/v1/archive"

    def run():
        d = _get(url, {
            "latitude": round(lat, 3), "longitude": round(lng, 3), "timezone": "auto",
            "start_date": s.isoformat(), "end_date": e.isoformat(),
            "daily": "temperature_2m_max,temperature_2m_min,precipitation_sum",
        })["daily"]
        days = [
            {"tmax": d["temperature_2m_max"][i], "tmin": d["temperature_2m_min"][i], "rain_mm": d["precipitation_sum"][i] or 0}
            for i in range(len(d["time"]))
        ]
        return {"kind": "forecast" if forecast else "typical", "days": days}
    return _cached(f"wx:{lat:.2f}:{lng:.2f}:{s}:{e}", 3600 if forecast else 30 * DAY, run)


def _minus_years(d: date, n: int) -> date:
    try:
        return d.replace(year=d.year - n)
    except ValueError:  # 29 Feb
        return d.replace(year=d.year - n, day=28)


# ---------------------------------------------------------------- wikivoyage

_LISTING_START = re.compile(r"\{\{\s*(see|do|eat|drink|sleep|buy|listing|marker)\s*\|", re.I)


def _iter_listings(text: str):
    """Yield (kind, body) for each listing template, matching nested {{...}} correctly."""
    for m in _LISTING_START.finditer(text):
        depth, i = 1, m.end()
        while i < len(text) - 1 and depth:
            pair = text[i:i + 2]
            if pair == "{{":
                depth += 1; i += 2
            elif pair == "}}":
                depth -= 1; i += 2
            else:
                i += 1
        if depth == 0:
            yield m.group(1), text[m.end():i - 2]
_FIELD_SPLIT = re.compile(r"\n?\s*\|\s*(?=[a-z_\-]+\s*=)", re.I)


def _clean(text: str) -> str:
    text = re.sub(r"<!--.*?-->", "", text, flags=re.S)
    text = re.sub(r"<ref.*?(</ref>|/>)", "", text, flags=re.S)
    text = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]+)\]\]", r"\1", text)      # [[a|b]] -> b
    text = re.sub(r"\[https?://\S+\s+([^\]]+)\]", r"\1", text)          # [url label] -> label
    text = re.sub(r"\{\{[^{}]*\}\}", "", text)                           # leftover templates
    text = re.sub(r"'{2,}", "", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"^\s*#\d+\.?\s*", "", text)
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def _fields(body: str) -> dict[str, str]:
    # Hide nested {{...}} and [[...]] so their pipes don't split fields.
    hidden: list[str] = []
    def stash(m):
        hidden.append(m.group(0)); return f"\x00{len(hidden) - 1}\x00"
    prev = None
    while prev != body:
        prev = body
        body = re.sub(r"\{\{[^{}]*\}\}|\[\[[^\[\]]*\]\]", stash, body)
    def unstash(v):
        while "\x00" in v:
            v = re.sub(r"\x00(\d+)\x00", lambda m: hidden[int(m.group(1))], v)
        return v
    out = {}
    for part in _FIELD_SPLIT.split(body):
        if "=" in part:
            k, v = part.split("=", 1)
            out[k.strip().lower()] = unstash(v.strip())
    return out


def _wikitext(page: str) -> tuple[str, str] | None:
    def run():
        try:
            d = _get("https://en.wikivoyage.org/w/api.php", {
                "action": "parse", "page": page, "prop": "wikitext", "format": "json", "redirects": 1,
            })
        except httpx.HTTPError:
            return None
        if "parse" not in d:
            return None
        return d["parse"]["title"], d["parse"]["wikitext"]["*"]
    return _cached(f"wv:{page}", 3 * DAY, run)


def _float(v: str | None) -> float | None:
    try:
        return float(v) if v not in (None, "") else None
    except ValueError:
        return None


def wikivoyage(page: str, max_districts: int = 6) -> dict:
    """All listings for a destination, crawling district sub-pages for big cities."""
    main = _wikitext(page)
    if not main:
        return {"title": None, "listings": [], "pages": [], "cities": []}
    title, text = main
    pages = [(title, text)]
    districts = list(dict.fromkeys(re.findall(r"\[\[(%s/[^\]|#]+)" % re.escape(title), text)))
    if districts:
        with ThreadPoolExecutor(max_workers=3) as pool:
            for got in pool.map(lambda sub: _wikitext(sub.replace("_", " ")), districts[:max_districts]):
                if got:
                    pages.append(got)

    listings, seen = [], set()
    for ptitle, ptext in pages:
        for kind, body in _iter_listings(ptext):
            f = _fields(body)
            kind = (f.get("type") or kind).lower() if kind.lower() in ("listing", "marker") else kind.lower()
            name = _clean(f.get("name", ""))
            if not name or kind not in ("see", "do", "eat", "drink", "sleep", "buy"):
                continue
            key = (kind, name.lower())
            if key in seen:
                continue
            seen.add(key)
            wikidata = f.get("wikidata") or (re.search(r"#(Q\d+)\|", f.get("name", "")) or [None, None])[1]
            listings.append({
                "kind": kind, "name": name, "alt": _clean(f.get("alt", "")),
                "lat": _float(f.get("lat")), "lng": _float(f.get("long") or f.get("lng")),
                "content": _clean(f.get("content") or f.get("description") or "")[:400],
                "url": f.get("url") or None, "price": _clean(f.get("price", ""))[:160],
                "hours": _clean(f.get("hours", ""))[:120], "wikidata": wikidata,
                "wikipedia": f.get("wikipedia") or None,
                "source": f"https://en.wikivoyage.org/wiki/{ptitle.replace(' ', '_')}",
            })
    return {"title": title, "listings": listings, "pages": [p for p, _ in pages], "cities": _cities(text)}


def _cities(text: str) -> list[str]:
    """For region articles: city names from the 'Cities' section (plain links or city markers)."""
    m = re.search(r"==\s*Cities\s*==(.*?)(\n==[^=]|$)", text, re.S)
    if not m:
        return []
    names = re.findall(r"\[\[([^\]|#]+)(?:\|[^\]]*)?\]\]", m.group(1))
    return list(dict.fromkeys(n.strip() for n in names if ":" not in n))[:9]


# ---------------------------------------------------------------- wikidata / wikipedia

def wikidata_info(qids: list[str]) -> dict[str, dict]:
    """Per item: number of Wikipedia language editions (a strong, free 'how famous' signal)
    and coordinates (P625), which fill in listings the guide left without a map pin."""
    qids = sorted({q for q in qids if q and re.fullmatch(r"Q\d+", q)})
    out: dict[str, dict] = {}

    def one(chunk):
        def run():
            try:
                d = _get("https://www.wikidata.org/w/api.php", {
                    "action": "wbgetentities", "ids": "|".join(chunk), "props": "sitelinks|claims", "format": "json",
                })
            except httpx.HTTPError:
                return {}
            res = {}
            for q, e in d.get("entities", {}).items():
                lat = lng = None
                try:
                    v = e["claims"]["P625"][0]["mainsnak"]["datavalue"]["value"]
                    lat, lng = v["latitude"], v["longitude"]
                except (KeyError, IndexError, TypeError):
                    pass
                res[q] = {"fame": len(e.get("sitelinks", {})), "lat": lat, "lng": lng}
            return res
        return _cached("wd:" + "|".join(chunk), 7 * DAY, run) or {}

    with ThreadPoolExecutor(max_workers=3) as pool:
        for part in pool.map(one, [qids[i:i + 50] for i in range(0, len(qids), 50)]):
            out.update(part)
    return out


def wikipedia_summary(title: str) -> dict | None:
    def run():
        try:
            r = _client.get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{title.replace(' ', '_')}")
            if r.status_code != 200:
                return None
            d = r.json()
            return {
                "extract": d.get("extract", "")[:700],
                "image": (d.get("originalimage") or d.get("thumbnail") or {}).get("source"),
                "url": d.get("content_urls", {}).get("desktop", {}).get("page"),
            }
        except httpx.HTTPError:
            return None
    return _cached(f"wp:{title}", 7 * DAY, run)
