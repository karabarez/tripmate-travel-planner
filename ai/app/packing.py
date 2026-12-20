"""Weather- and activity-aware packing list with shared-item assignment."""
from __future__ import annotations

from .models import PackingItem

BASE = [
    ("Passport / ID", "documents"),
    ("Tickets & bookings (offline copy)", "documents"),
    ("Phone charger", "electronics"),
    ("Toothbrush & toiletries", "toiletries"),
    ("Medicines", "health"),
    ("Reusable water bottle", "general"),
]

SHARED = [
    ("Power bank", "electronics"),
    ("First-aid kit", "health"),
    ("Universal travel adapter", "electronics"),
]

ACTIVITY = {
    "beach": [("Swimwear", "clothing"), ("Sunscreen SPF 50", "toiletries"), ("Flip-flops", "clothing")],
    "hiking": [("Hiking shoes", "clothing"), ("Daypack", "gear"), ("Energy bars", "food")],
    "temple": [("Clothing covering shoulders & knees", "clothing"), ("Socks (shoes off indoors)", "clothing")],
    "nightlife": [("Evening outfit", "clothing")],
    "business": [("Formal outfit", "clothing"), ("Laptop & charger", "electronics")],
    "snow": [("Thermal innerwear", "clothing"), ("Gloves", "clothing"), ("Lip balm", "toiletries")],
}


def build_packing_list(
    days: int,
    min_temp_c: float,
    max_temp_c: float,
    rain_expected: bool,
    activities: list[str],
    members: list[str],
) -> list[PackingItem]:
    items = [PackingItem(label=l, category=c) for l, c in BASE]

    outfits = min(days, 7)  # beyond a week, assume laundry
    items.append(PackingItem(label=f"{outfits} sets of day clothes", category="clothing"))
    items.append(PackingItem(label=f"{outfits} sets of underwear & socks", category="clothing"))

    if min_temp_c < 12:
        items.append(PackingItem(label="Warm jacket", category="clothing"))
    if min_temp_c < 3:
        items.append(PackingItem(label="Beanie & scarf", category="clothing"))
    if max_temp_c > 28:
        items += [PackingItem(label="Sunglasses & cap", category="clothing"),
                  PackingItem(label="Electrolyte sachets", category="health")]
    if rain_expected:
        items.append(PackingItem(label="Compact umbrella / rain jacket", category="clothing"))

    seen = {i.label for i in items}
    for a in activities:
        for label, cat in ACTIVITY.get(a.lower(), []):
            if label not in seen:
                items.append(PackingItem(label=label, category=cat))
                seen.add(label)

    shared = list(SHARED)
    if rain_expected:
        shared.append(("Waterproof pouch for phones", "gear"))
    for idx, (label, cat) in enumerate(shared):
        owner = members[idx % len(members)] if members else None
        items.append(PackingItem(label=label, category=cat, shared=True, assigned_to=owner))
    return items
