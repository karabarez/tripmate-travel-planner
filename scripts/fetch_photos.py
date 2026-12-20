"""Download one openly licensed landscape photo per destination from Wikimedia Commons.

Writes client/public/img/<slug>.jpg and client/src/data/photo-credits.json (attribution is
required by CC BY / CC BY-SA). Re-run safely: existing photos are skipped.
Usage: python scripts/fetch_photos.py
"""
import json
import pathlib
import re
import time
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
IMG = ROOT / "client" / "public" / "img"
CREDITS = ROOT / "client" / "src" / "data" / "photo-credits.json"
UA = {"User-Agent": "TripMateDev/0.1 (student portfolio project)"}
OK_LICENSES = re.compile(r"^(CC BY(-SA)? [0-9.]+|CC0|Public domain)", re.I)

QUERIES = {
    "hero": ["Spiti valley landscape", "Himalayas mountain landscape India", "Key Monastery Spiti"],
    "jaipur": ["Hawa Mahal Jaipur", "Amer Fort Jaipur"],
    "goa": ["Goa beach", "Agonda beach", "Baga beach Goa", "Cola beach Goa"],
    "kerala": ["Kerala backwaters houseboat", "Alleppey backwaters"],
    "ladakh": ["Pangong Tso", "Leh Ladakh landscape"],
    "udaipur": ["Lake Pichola", "Udaipur lake palace", "Udaipur City Palace"],
    "andaman": ["Radhanagar beach Havelock", "Havelock Island beach"],
    "rishikesh": ["Ram Jhula Rishikesh", "Rishikesh Ganges"],
    "manali": ["Solang valley", "Manali Himachal mountains"],
    "varanasi": ["Varanasi ghats", "Dashashwamedh Ghat"],
    "dubai": ["Burj Khalifa Dubai skyline", "Dubai Marina skyline"],
    "singapore": ["Marina Bay Singapore skyline", "Gardens by the Bay Supertree"],
    "bali": ["Tegallalang rice terraces", "Bali rice terrace", "Pura Ulun Danu Bratan"],
}


def get_json(url, tries=5):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.load(r)
        except Exception as e:  # rate limited or flaky: back off
            wait = 5 * (i + 1)
            print(f"   retry in {wait}s ({e})")
            time.sleep(wait)
    raise RuntimeError(f"gave up on {url}")


def search(q):
    params = {
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": "6",
        "gsrsearch": f"{q} filetype:bitmap", "gsrlimit": "10",
        "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": "1600",
    }
    d = get_json("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(params))
    pages = sorted(d.get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
    for p in pages:
        ii = p["imageinfo"][0]
        meta = ii.get("extmetadata", {})
        lic = meta.get("LicenseShortName", {}).get("value", "")
        if not OK_LICENSES.match(lic):
            continue
        w, h = ii["width"], ii["height"]
        if not (1.25 <= w / h <= 2.2) or w < 1280:
            continue
        if not p["title"].lower().endswith((".jpg", ".jpeg")):
            continue
        artist = re.sub(r"<[^>]+>", "", meta.get("Artist", {}).get("value", "Unknown")).strip()
        return {
            "url": ii["thumburl"], "title": p["title"].removeprefix("File:"),
            "page": ii["descriptionurl"], "license": lic, "artist": artist[:80],
        }
    return None


def main():
    IMG.mkdir(parents=True, exist_ok=True)
    CREDITS.parent.mkdir(parents=True, exist_ok=True)
    credits = json.loads(CREDITS.read_text("utf-8")) if CREDITS.exists() else {}
    for slug, queries in QUERIES.items():
        out = IMG / f"{slug}.jpg"
        if out.exists() and slug in credits:
            print(f"{slug}: have it")
            continue
        for q in queries:
            print(f"{slug}: searching '{q}'")
            hit = search(q)
            time.sleep(2)
            if hit:
                req = urllib.request.Request(hit["url"], headers=UA)
                with urllib.request.urlopen(req, timeout=60) as r:
                    out.write_bytes(r.read())
                credits[slug] = {k: hit[k] for k in ("title", "page", "license", "artist")}
                CREDITS.write_text(json.dumps(credits, indent=2, ensure_ascii=False), "utf-8")
                print(f"   saved ({out.stat().st_size // 1024} KB) {hit['license']} by {hit['artist']}")
                time.sleep(2)
                break
        else:
            print(f"   NO PHOTO FOUND for {slug}")


if __name__ == "__main__":
    main()
