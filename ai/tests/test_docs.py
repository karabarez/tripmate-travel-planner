"""Ticket Q&A: extraction, fields, chunking, retrieval and answers. Offline: no model, no API."""
import base64
import io
import os

os.environ["TRIPMATE_EMBEDDINGS"] = "off"
os.environ["TRIPMATE_LLM"] = "off"
os.environ["TRIPMATE_RERANK"] = "off"

import pytest  # noqa: E402

from app import docs  # noqa: E402

FLIGHT = """IndiGo  e-Ticket / Itinerary
Booking Reference: Q7XK2P   PNR: Q7XK2P
Passenger: ASHA MENON
Flight 6E 2134  Delhi (DEL) to Goa (GOX)
Departure: 06:15 hrs, 21 Dec 2026  Terminal 1
Arrival: 08:50 hrs, 21 Dec 2026
Seat: 14C   Check-in Baggage: 15 kg   Cabin baggage 7 kg
Boarding Time: 05:30 hrs  Gate closes 25 minutes before departure.
"""

TRAIN = """IRCTC Electronic Reservation Slip (ERS)
PNR No: 2456789012   Train No./Name: 12951 / MUMBAI RAJDHANI
Quota: GENERAL  Class: THIRD AC (3A)
From: NEW DELHI (NDLS)  To: MUMBAI CENTRAL (MMCT)
Departure* 16:55 21-Dec-2026  Arrival* 08:35 22-Dec-2026
Coach B4  Berth 32 / LB
"""

HOTEL = """Booking confirmation - Hotel Pearl Palace, Jaipur
Confirmation Number: 4471-2290-HP
Check-in: Mon 21 Dec 2026 from 14:00
Check-out: Thu 24 Dec 2026 until 11:00
Room type: Deluxe Double Room with balcony
Address: 51 Hari Kishan Somani Marg, Hathroi, Jaipur 302001
Phone: +91 141 237 3700
Wi-Fi password: pearl2026guest
Breakfast is included. Free cancellation until 18 Dec 2026.
"""


def _pdf(lines: list[str]) -> bytes:
    """A minimal one-page PDF with real text (what an e-ticket from an airline looks like to pypdf)."""
    body = "BT /F1 11 Tf 40 800 Td 14 TL " + " ".join(f"({l.replace('(', '').replace(')', '')}) '" for l in lines) + " ET"
    objs = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(body)} >>\nstream\n{body}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = "%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out.encode("latin-1")))
        out += f"{i} 0 obj\n{o}\nendobj\n"
    xref = len(out.encode("latin-1"))
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{o:010d} 00000 n \n" for o in offsets)
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
    return out.encode("latin-1")


def _ingest(name: str, text: str, mime: str = "text/plain") -> dict:
    return docs.ingest(name, mime, base64.b64encode(text.encode()).decode())


def test_kind_detection():
    assert docs.detect_kind(FLIGHT) == "flight"
    assert docs.detect_kind(TRAIN) == "train"
    assert docs.detect_kind(HOTEL) == "hotel"
    assert docs.detect_kind("Notes about packing sunscreen") == "other"


def test_flight_fields():
    f = docs.extract_fields(FLIGHT)
    assert f["pnr"] == ["Q7XK2P"]
    assert f["flight"] == ["6E 2134"]
    assert f["terminal"] == ["1"]
    assert f["seat"] == ["14C"]
    assert f["baggage"][0].replace(" ", "") == "15kg"
    assert f["boarding_time"][0].startswith("05:30")


def test_train_and_hotel_fields():
    t = docs.extract_fields(TRAIN)
    assert t["pnr"] == ["2456789012"]
    assert t["train"] == ["12951"]
    assert t["coach"] == ["B4"]
    assert t["berth"][0].replace(" ", "") == "32/LB"
    h = docs.extract_fields(HOTEL)
    assert h["booking_ref"] == ["4471-2290-HP"]
    assert "14:00" in h["check_in"][0]
    assert "11:00" in h["check_out"][0]
    assert h["wifi"] == ["pearl2026guest"]
    assert h["address"][0].startswith("51 Hari Kishan")


def test_pdf_extraction_and_errors():
    out = docs.ingest("ticket.pdf", "application/pdf", base64.b64encode(_pdf(FLIGHT.splitlines())).decode())
    assert out["kind"] == "flight" and out["page_count"] == 1
    assert out["fields"]["terminal"] == ["1"]
    assert out["embedder"] is None and out["chunks"][0]["embedding"] is None
    with pytest.raises(docs.DocError, match="couldn't be opened"):
        docs.ingest("ticket.jpg", "image/jpeg", base64.b64encode(b"\xff\xd8").decode())
    with pytest.raises(docs.DocError, match="HEIC"):
        docs.ingest("IMG_0001.HEIC", "image/heic", base64.b64encode(b"....").decode())
    with pytest.raises(docs.DocError, match="readable PDF"):
        docs.ingest("broken.pdf", "application/pdf", base64.b64encode(b"not a pdf").decode())


def test_chunking_keeps_pages_and_overlaps():
    long = "\n".join(f"Line {i}: the quick brown fox jumps over the lazy dog near the old fort" for i in range(60))
    chunks = docs.chunk_pages([long, "Second page text"])
    assert all(len(c["content"]) <= docs.CHUNK_CHARS + docs.CHUNK_OVERLAP + 80 for c in chunks)
    assert chunks[-1]["page"] == 2 and chunks[0]["page"] == 1
    assert [c["index"] for c in chunks] == list(range(len(chunks)))


def _trip():
    d = []
    chunks = []
    for i, (name, text) in enumerate([("indigo.txt", FLIGHT), ("irctc.txt", TRAIN), ("pearl-palace.txt", HOTEL)]):
        out = _ingest(name, text)
        d.append({"id": f"d{i}", "filename": name, "kind": out["kind"], "fields": out["fields"]})
        chunks += [{"document_id": f"d{i}", "filename": name, "page": c["page"], "content": c["content"]} for c in out["chunks"]]
    return d, chunks


@pytest.mark.parametrize("question,expect", [
    ("Which terminal is our flight?", "Terminal: 1"),
    ("What's the hotel check-in time?", "14:00"),
    ("wifi password at the hotel?", "pearl2026guest"),
    ("what coach are we in on the train", "B4"),
    ("PNR for the train", "2456789012"),
    ("When do we check out?", "11:00"),
])
def test_field_answers(question, expect):
    d, chunks = _trip()
    out = docs.answer(question, d, chunks)
    assert out["method"] == "field"
    assert expect in out["answer"]


def test_search_answers_and_misses():
    d, chunks = _trip()
    out = docs.answer("Is breakfast included at the hotel?", d, chunks)
    assert out["method"] == "search" and "Breakfast is included" in out["answer"]
    assert out["sources"][0]["filename"] == "pearl-palace.txt"
    miss = docs.answer("What is the capital of Peru?", d, chunks)
    assert miss["method"] == "none"
    assert docs.answer("anything", [], [])["method"] == "none"


def _photo(lines: list[str]) -> bytes:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
    img = Image.new("RGB", (900, 120 + 60 * len(lines)), (246, 243, 236))
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("arial.ttf", 30)
    except OSError:
        font = ImageFont.load_default(size=30)
    for i, line in enumerate(lines):
        d.text((40, 40 + i * 60), line, font=font, fill=(30, 30, 30))
    img = img.rotate(2, expand=True, fillcolor=(200, 200, 200)).filter(ImageFilter.GaussianBlur(0.6))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=75)
    return buf.getvalue()


def test_photo_of_a_boarding_pass_is_read():
    pytest.importorskip("rapidocr")
    pytest.importorskip("PIL")
    if docs.ocr_engine() is None:
        pytest.skip("OCR models unavailable")
    data = _photo(["BOARDING PASS", "Flight: 6E 2134      Seat: 14C", "Departure: 06:15      Terminal 1", "PNR: Q7XK2P"])
    out = docs.ingest("pass.jpg", "image/jpeg", base64.b64encode(data).decode())
    assert out["kind"] == "flight"
    assert out["fields"]["pnr"] == ["Q7XK2P"]
    assert out["fields"]["seat"] == ["14C"] and out["fields"]["terminal"] == ["1"]


def test_photo_without_text_is_kept():
    pytest.importorskip("PIL")
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (400, 300), (40, 120, 200)).save(buf, "PNG")
    out = docs.ingest("hotel-front.png", "image/png", base64.b64encode(buf.getvalue()).decode())
    assert out["chars"] == 0 and out["chunks"] == [] and out["kind"] == "other"


def test_passport_and_insurance_fields():
    p = _ingest("passport.txt", "REPUBLIC OF INDIA\nPassport No: K1234567\nNationality: INDIAN\nDate of Expiry: 14/03/2031")
    assert p["kind"] == "id" and p["fields"]["passport_no"] == ["K1234567"] and p["fields"]["valid_until"] == ["14/03/2031"]
    ins = _ingest("policy.txt", "Travel Insurance Certificate\nPolicy No: TRV/2026/889123\nSum Insured: USD 50,000\n24x7 Assistance: +91 22 6234 5678")
    assert ins["kind"] == "insurance" and ins["fields"]["policy_no"] == ["TRV/2026/889123"]
    assert ins["fields"]["helpline"] == ["+91 22 6234 5678"]
