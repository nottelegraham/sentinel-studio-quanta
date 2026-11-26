from unittest.mock import patch

import pytest
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.quanta.const import DOMAIN
from custom_components.quanta.schedule import curve_at, day_stats
from .fake import FakeController


@pytest.fixture
def fake():
    return FakeController()


@pytest.fixture
async def setup(hass, fake):
    with patch("custom_components.quanta.QuantaApi", lambda s, h: fake):
        entry = MockConfigEntry(domain=DOMAIN, data={"host": "quanta3.local"}, unique_id="quanta-cc9e", title="quanta3")
        entry.add_to_hass(hass)
        assert await async_setup_component(hass, DOMAIN, {})
        await hass.async_block_till_done()
        yield entry


def test_schedule_math_matches_controller_stats():
    import json, pathlib
    cfg = json.loads((pathlib.Path(__file__).parent / "fixtures/config.json").read_text())
    blue, white = (day_stats(g["points"], 100) for g in cfg["groups"])
    # the controller's Stats page: Blue 23 h 55 min, peak 65 %, 11.1 full-power h; White 8 h 20 min, 2.7 h
    assert blue["on_minutes"] == 23 * 60 + 55 and blue["peak"] == 650 and blue["full_power_hours"] == 11.1
    assert white["on_minutes"] == 8 * 60 + 20 and white["full_power_hours"] == 2.7
    assert curve_at(cfg["groups"][0]["points"], 51426) == 650


async def test_entities(hass, setup):
    s = hass.states
    assert s.get("light.quanta3_my_reef_blue").attributes["brightness"] == round(616 / 1000 * 255)
    assert s.get("sensor.quanta3_my_reef_blue_level").state == "61.6"
    assert s.get("sensor.quanta3_power_rated_watts").state == "388.1"  # Stats page: 388 W
    assert s.get("sensor.quanta3_acclimation").state == "94.9"
    assert s.get("sensor.quanta3_outside_altairs_blue_status").state == "no_load"
    assert s.get("binary_sensor.quanta3_outside_altairs_blue_problem").state == "on"
    assert s.get("sensor.quanta3_output_3_status") is None  # output not in use
    assert s.get("select.quanta3_time_zone").state == "US Central"
    assert s.get("select.quanta3_lighting_mode").state == "Schedule"
    assert s.get("number.quanta3_master_dimmer").state == "100"
    assert s.get("number.quanta3_electricity_price").state == "0.15"
    assert s.get("switch.quanta3_acclimation").state == "on"
    assert s.get("update.quanta3_firmware").attributes["installed_version"] == "P-2.0.3"
    assert s.get("button.quanta3_flash_outside_altairs") and s.get("button.quanta3_flash_output_3") is None
    assert s.get("sensor.quanta3_energy_today").state == "0.6104"
    assert s.get("sensor.quanta3_scheduled_energy_per_day").state == "5.26"  # Stats page: 5.26 kWh/day
    assert s.get("sensor.quanta3_scheduled_energy_per_day").attributes["cost_per_month"] == 23.67


async def test_controls(hass, setup, fake):
    await hass.services.async_call("light", "turn_on", {"entity_id": "light.quanta3_my_reef_white", "brightness": 51},
                                   blocking=True)
    assert fake.posts[-1] == ("/api/control", {"mode": "manual", "lvl": [616, 200], "minutes": 60})
    await hass.services.async_call("select", "select_option", {"entity_id": "select.quanta3_manual_hold",
                                                               "option": "30 minutes"}, blocking=True)
    await hass.services.async_call(DOMAIN, "set_levels", {"levels": {"my reef: blue": 25}}, blocking=True)
    assert fake.posts[-1][1] == {"mode": "manual", "lvl": [250, 200], "minutes": 30}
    await hass.services.async_call("select", "select_option", {"entity_id": "select.quanta3_lighting_mode",
                                                               "option": "Picture: True Color"}, blocking=True)
    assert fake.posts[-1][1] == {"mode": "photo", "index": 1}
    await hass.async_block_till_done()
    assert hass.states.get("select.quanta3_lighting_mode").state == "Picture: True Color"
    await hass.services.async_call("button", "press", {"entity_id": "button.quanta3_resume_schedule"}, blocking=True)
    assert fake.posts[-1][1] == {"mode": "auto"}
    await hass.services.async_call(DOMAIN, "identify", {"output": 2}, blocking=True)
    assert fake.posts[-1][1] == {"identify": 1}


async def test_settings_writes_keep_everything_else(hass, setup, fake):
    before = await fake.config()
    await hass.services.async_call("number", "set_value", {"entity_id": "number.quanta3_master_dimmer", "value": 80},
                                   blocking=True)
    path, sent = fake.posts[-1]
    assert path == "/api/config" and sent["intensity"] == 80
    before["intensity"] = 80
    assert {k: v for k, v in sent.items() if k != "aqs"} == {k: v for k, v in before.items() if k != "aqs"}
    await hass.services.async_call("select", "select_option", {"entity_id": "select.quanta3_time_zone",
                                                               "option": "US Eastern"}, blocking=True)
    assert fake.cfg["tz"] == "EST5EDT,M3.2.0,M11.1.0"
    await hass.services.async_call(DOMAIN, "set_schedule", {"group": "My Reef: Blue", "points": [
        {"time": "21:00", "level": 0}, {"time": "07:00", "level": 0}, {"time": "10:00", "level": 65}]}, blocking=True)
    assert fake.cfg["groups"][0]["points"] == [[420, 0], [600, 650], [1260, 0]]
    await hass.services.async_call(DOMAIN, "save_picture", {"picture": "Night View", "levels": [10, 0]}, blocking=True)
    assert fake.cfg["photos"][-1] == {"name": "Night View", "minutes": 30, "aq": 0, "lvl": [100, 0]}
    await hass.services.async_call(DOMAIN, "set_output", {"output": 3, "product": "atlas", "name": "Sump",
                                                          "tip_group": 2}, blocking=True)
    assert fake.cfg["jacks"][2]["fixture"] == "atlas" and fake.cfg["jacks"][2]["ch"][0]["group"] == 1
    await hass.services.async_call(DOMAIN, "set_output", {"output": 1, "name": "Altair"}, blocking=True)
    assert fake.cfg["jacks"][0]["name"] == "Altair" and fake.cfg["aqs"][0]["outNames"][0] == "Altair"
    await hass.services.async_call(DOMAIN, "set_acclimation", {"enabled": False}, blocking=True)
    assert fake.cfg["accl"]["on"] is False and fake.cfg["aqs"][0]["accl"]["on"] is False


async def test_save_config_conflict_and_validation(hass, setup, fake):
    from homeassistant.exceptions import ServiceValidationError
    cfg = await fake.config()
    gen = fake.st["cfgGen"]
    cfg["floor"] = 5
    r = await hass.services.async_call(DOMAIN, "save_config", {"config": cfg, "base_gen": gen}, blocking=True,
                                       return_response=True)
    assert r["config"]["floor"] == 5
    with pytest.raises(ServiceValidationError, match="changed since"):
        await hass.services.async_call(DOMAIN, "save_config", {"config": cfg, "base_gen": gen}, blocking=True)
    bad = await fake.config()
    bad["groups"][0]["points"] = [[600, 500], [300, 0]]
    with pytest.raises(ServiceValidationError, match="time order"):
        await hass.services.async_call(DOMAIN, "save_config", {"config": bad}, blocking=True)


async def test_websocket_and_backup(hass, setup, fake, hass_ws_client, tmp_path):
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "quanta/data"})
    r = (await ws.receive_json())["result"]
    assert r["title"] == "quanta3" and r["config"]["groups"][0]["name"] == "My Reef: Blue"
    assert r["day"][0]["on_minutes"] == 1435 and r["events"][0]["text"] == "Clock set from the internet"
    out = await hass.services.async_call(DOMAIN, "backup", {}, blocking=True, return_response=True)
    assert out["file"].endswith(".json") and out["config"]["groups"]
    fake.cfg["floor"] = 33
    await hass.services.async_call(DOMAIN, "restore", {"file": out["file"].rsplit("/", 1)[-1]}, blocking=True)
    assert fake.cfg["floor"] == 10


async def test_unavailable(hass, setup, fake):
    from datetime import timedelta
    from homeassistant.util import dt as dt_util
    from pytest_homeassistant_custom_component.common import async_fire_time_changed
    fake.down = True
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=10))
    await hass.async_block_till_done()
    assert hass.states.get("light.quanta3_my_reef_blue").state == "unavailable"


async def test_seasonal(hass, setup, fake):
    from datetime import date
    from unittest.mock import patch as p2
    from custom_components.quanta.seasonal_math import factors, DEFAULT_TABLE
    c = hass.data[DOMAIN][setup.entry_id]
    full = [list(map(list, g["points"])) for g in fake.cfg["groups"]]
    with p2("custom_components.quanta.seasonal.dt_util.now") as now:
        import datetime as dt
        now.return_value = dt.datetime(2026, 12, 20, 0, 5, tzinfo=dt.timezone.utc)
        await hass.services.async_call(DOMAIN, "seasonal_configure", {"enabled": True, "midday": "15:50"}, blocking=True)
        b, d = factors(DEFAULT_TABLE, date(2026, 12, 20))
        assert (round(b), round(d)) == (66, 78)
        blue = fake.cfg["groups"][0]["points"]
        # 23:00 -> 15:50 + 430 * .78 = 21:25; peak 650 * .66 = 429
        assert blue[-1] == [1285, 0] and blue[2] == [round(950 + (809 - 950) * .78), 429]
        assert c.seasonal.cfg["base"][0]["points"] == full[0]
        # someone edits White on the controller: kept as a longest-day value
        fake.cfg["groups"][1]["points"] = [[600, 0], [700, 500], [1000, 500], [1100, 0]]
        fake.st["cfgGen"] += 1
        await c.async_refresh()
        wb = c.seasonal.cfg["base"][1]["points"]
        assert wb[1] == [round(950 + (700 - 950) / .78), round(500 / .66)]
        n = await c.seasonal.apply()
        assert n == 0  # the edited curve is already today's version of the new base
        await hass.services.async_call(DOMAIN, "seasonal_configure", {"enabled": False}, blocking=True)
        assert c.seasonal.cfg["enabled"] is False
