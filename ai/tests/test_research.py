"""Offline tests for the web-research parsing and selection logic (no network)."""
from app import research, sources

WIKITEXT = """
==See==
* {{see
| name=Miradouro de Santa Luzia | alt= | url=
| address=Largo Portas do Sol | lat= | long= | directions={{rint|heritagetram}}{{station|X|city=lisbon|12e}}
| price=Free
| wikidata=Q6837314
| content=#4. Good viewpoint in [[Alfama]] uphill from the cathedral. <!-- note -->
}}
* {{see | name=[[Paris/7th#Q243|Eiffel Tower]] | lat=48.8584 | long=2.2945 | content=No other monument ''better'' symbolizes Paris. }}
* {{sleep | name=Hotel Kalyan | lat=26.9 | long=75.8 | price=₹850-950 for non-air-con double; ₹1,200-2,595 air-con | url=http://x.example }}
"""


def test_listing_parser_handles_nested_templates_and_links():
    items = [(k, sources._fields(b)) for k, b in sources._iter_listings(WIKITEXT)]
    assert [k for k, _ in items] == ["see", "see", "sleep"]
    first = items[0][1]
    assert first["wikidata"] == "Q6837314"          # fields after a nested template survive
    assert "rint" in first["directions"]
    assert sources._clean(first["content"]) == "Good viewpoint in Alfama uphill from the cathedral."
    assert sources._clean(items[1][1]["name"]) == "Eiffel Tower"


def test_price_parsing_takes_cheapest_in_first_currency():
    assert research.parse_price("₹850-950 for non-air-con double; ₹1,200-2,595 air-con") == {"amount": 850.0, "currency": "INR"}
    assert research.parse_price("Doubles from €43") == {"amount": 43.0, "currency": "EUR"}
    assert research.parse_price("Free") is None


def test_classify_uses_name_first():
    assert research.classify({"name": "Albert Hall Museum", "kind": "see", "content": "garden around"})[:2] == ("museum", True)
    assert research.classify({"name": "Amber Fort", "kind": "see", "content": "palace inside"})[:2] == ("fort", False)
    assert research.classify({"name": "Kanda Shrine", "kind": "see", "content": ""})[:2] == ("worship", True)


def test_pick_prefers_variety():
    cands = [{"name": f"Temple {i}", "category": "worship", "score": 10 - i * 0.1} for i in range(5)]
    cands.append({"name": "Museum", "category": "museum", "score": 8})
    picked = [c["name"] for c in research._pick(cands, 3)]
    assert "Museum" in picked


def test_norm_strips_accents():
    assert research._norm("Kerälä") == research._norm("Kerala")
