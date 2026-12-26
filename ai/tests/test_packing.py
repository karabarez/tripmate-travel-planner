from app.packing import build_packing_list


def test_rain_adds_personal_and_shared_gear():
    dry = {i.label for i in build_packing_list(3, 15, 25, False, [], [])}
    wet = {i.label: i for i in build_packing_list(3, 15, 25, True, [], [])}
    assert wet.keys() - dry == {"Compact umbrella / rain jacket", "Waterproof pouch for phones"}
    assert wet["Waterproof pouch for phones"].shared
    assert wet["Waterproof pouch for phones"].assigned_to is None
    assert not wet["Compact umbrella / rain jacket"].shared


def test_temperature_thresholds():
    mild = {i.label for i in build_packing_list(2, 12, 28, False, [], [])}
    cold = {i.label for i in build_packing_list(2, 2, 10, False, [], [])}
    hot = {i.label for i in build_packing_list(2, 20, 29, False, [], [])}
    assert cold - mild == {"Warm jacket", "Beanie & scarf"}
    assert hot - mild == {"Sunglasses & cap", "Electrolyte sachets"}


def test_repeat_activities_and_shared_assignments():
    items = build_packing_list(4, 18, 26, False, ["Beach", "hiking", "beach"], ["Sam", "Jo"])
    labels = {i.label for i in items}
    assert {"Swimwear", "Hiking shoes", "Daypack"} <= labels
    assert len(labels) == len(items)
    assert {i.label: i.assigned_to for i in items if i.shared} == {
        "Power bank": "Sam",
        "First-aid kit": "Jo",
        "Universal travel adapter": "Sam",
    }
    assert all(i.assigned_to is None for i in items if not i.shared)
