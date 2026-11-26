"""Sentinel Studio for Quanta: local control of a Quanta Lights controller plus the Sentinel Studio card."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import voluptuous as vol

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST, Platform
from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.util import dt as dt_util

from . import websocket as quanta_ws
from .api import QuantaApi, QuantaError
from .const import (CARD_FILE, CARD_VERSION, DOMAIN, FIXTURES, FULL, MAX_GROUPS, MAX_PHOTOS, MAX_POINTS, OUTPUTS,
                    STATIC_URL)
from .coordinator import QuantaCoordinator
from .lovelace_resource import async_register_resource
from .seasonal import Seasonal
from .seasonal_math import MODES as SEASON_MODES
from .schedule import set_jack_name
from .switch import set_acclimation

PLATFORMS = [Platform.BINARY_SENSOR, Platform.BUTTON, Platform.EVENT, Platform.LIGHT, Platform.NUMBER,
             Platform.SELECT, Platform.SENSOR, Platform.SWITCH, Platform.UPDATE]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

PCT = vol.All(vol.Coerce(float), vol.Range(0, 100))
HHMM = vol.Match(r"^([01]?\d|2[0-3]):[0-5]\d$")
REF = vol.Any(vol.All(vol.Coerce(int), vol.Range(1, 16)), cv.string)  # 1-based number or name
LEVELS = vol.Any([vol.Any(None, PCT)], {cv.string: PCT})
ENTRY = {vol.Optional("entry_id"): cv.string}
HOLD = vol.All(vol.Coerce(int), vol.In([30, 60]))

SCHEMAS = {
    "set_levels": vol.Schema({**ENTRY, vol.Required("levels"): LEVELS, vol.Optional("minutes"): HOLD}),
    "picture_mode": vol.Schema({**ENTRY, vol.Required("picture"): REF}),
    "resume_schedule": vol.Schema(ENTRY),
    "identify": vol.Schema({**ENTRY, vol.Required("output"): vol.All(vol.Coerce(int), vol.Range(1, OUTPUTS))}),
    "sync_clock": vol.Schema(ENTRY),
    "set_schedule": vol.Schema({**ENTRY, vol.Required("group"): REF,
                                vol.Required("points"): vol.All([{vol.Required("time"): HHMM, vol.Required("level"): PCT}],
                                                                vol.Length(min=1, max=MAX_POINTS))}),
    "set_acclimation": vol.Schema({**ENTRY, vol.Optional("enabled"): cv.boolean,
                                   vol.Optional("start_percent"): vol.All(vol.Coerce(int), vol.Range(10, 100)),
                                   vol.Optional("days"): vol.All(vol.Coerce(int), vol.Range(1, 120)),
                                   vol.Optional("start"): cv.datetime, vol.Optional("restart", default=False): cv.boolean}),
    "save_picture": vol.Schema({**ENTRY, vol.Optional("picture"): REF, vol.Optional("name"): vol.All(cv.string, vol.Length(max=24)),
                                vol.Optional("minutes"): HOLD, vol.Optional("levels"): LEVELS}),
    "delete_picture": vol.Schema({**ENTRY, vol.Required("picture"): REF}),
    "set_group": vol.Schema({**ENTRY, vol.Required("group"): REF, vol.Optional("name"): vol.All(cv.string, vol.Length(min=1, max=32)),
                             vol.Optional("color"): vol.All(vol.Coerce(int), vol.Range(0, 11))}),
    "set_output": vol.Schema({**ENTRY, vol.Required("output"): vol.All(vol.Coerce(int), vol.Range(1, OUTPUTS)),
                              vol.Optional("name"): vol.All(cv.string, vol.Length(max=32)),
                              vol.Optional("product"): vol.In(list(FIXTURES)),
                              vol.Optional("lights"): vol.All(vol.Coerce(int), vol.Range(1, 8)),
                              vol.Optional("helix_length"): vol.All(vol.Coerce(int), vol.Range(0, 4)),
                              vol.Optional("tip_group"): vol.Any(None, REF), vol.Optional("ring_group"): vol.Any(None, REF),
                              vol.Optional("tip_max"): PCT, vol.Optional("ring_max"): PCT,
                              vol.Optional("tip_calibration"): vol.All(vol.Coerce(int), vol.Range(80, 120)),
                              vol.Optional("ring_calibration"): vol.All(vol.Coerce(int), vol.Range(80, 120)),
                              vol.Optional("tip_watts"): vol.All(vol.Coerce(int), vol.Range(0, 1000)),
                              vol.Optional("ring_watts"): vol.All(vol.Coerce(int), vol.Range(0, 1000))}),
    "save_config": vol.Schema({**ENTRY, vol.Required("config"): dict, vol.Optional("base_gen"): vol.Coerce(int)}),
    "firmware": vol.Schema({**ENTRY, vol.Optional("action"): vol.In(["check", "install"]),
                            vol.Optional("server_url"): cv.string, vol.Optional("auto"): cv.boolean}),
    "set_wifi": vol.Schema({**ENTRY, vol.Required("ssid"): vol.All(cv.string, vol.Length(min=1, max=32)),
                            vol.Required("password"): vol.All(cv.string, vol.Length(max=64))}),
    "factory_reset": vol.Schema({**ENTRY, vol.Required("confirm"): vol.All(cv.boolean, True)}),
    "seasonal_configure": vol.Schema({**ENTRY, vol.Optional("enabled"): cv.boolean,
                                      vol.Optional("table"): vol.All([vol.ExactSequence([
                                          vol.Match(r"^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$"),
                                          vol.All(vol.Coerce(float), vol.Range(1, 100)),
                                          vol.All(vol.Coerce(float), vol.Range(10, 100))])], vol.Length(min=2, max=48)),
                                      vol.Optional("midday"): HHMM,
                                      vol.Optional("modes"): {cv.string: vol.In(list(SEASON_MODES))}}),
    "seasonal_capture_base": vol.Schema(ENTRY),
    "seasonal_apply": vol.Schema(ENTRY),
    "backup": vol.Schema(ENTRY),
    "restore": vol.Schema({**ENTRY, vol.Required("file"): cv.string}),
}
RESPONSE = {"backup": SupportsResponse.OPTIONAL, "save_config": SupportsResponse.OPTIONAL}


def get_coordinator(hass: HomeAssistant, entry_id: str | None) -> QuantaCoordinator:
    coords: dict[str, QuantaCoordinator] = hass.data.get(DOMAIN, {})
    if entry_id:
        if entry_id not in coords:
            raise ServiceValidationError(f"No Quanta Controller with entry_id {entry_id}")
        return coords[entry_id]
    if len(coords) == 1:
        return next(iter(coords.values()))
    if not coords:
        raise ServiceValidationError("No Quanta Controller is set up")
    raise ServiceValidationError("More than one Quanta Controller is set up; pass entry_id")


def _find(items: list[dict], ref: Any, what: str) -> int:
    if isinstance(ref, int) or (isinstance(ref, str) and ref.isdigit()):
        i = int(ref) - 1
        if 0 <= i < len(items):
            return i
        raise ValueError(f"There is no {what} {ref}; the controller has {len(items)}")
    want = str(ref).strip().lower()
    for i, it in enumerate(items):
        if str(it.get("name", "")).strip().lower() == want:
            return i
    names = ", ".join(f'"{it.get("name")}"' for it in items)
    raise ValueError(f'No {what} named "{ref}". The controller has: {names}')


def _levels(c: QuantaCoordinator, given: Any, base: list[int | None]) -> list[int | None]:
    out = list(base)
    if isinstance(given, dict):
        for k, v in given.items():
            out[_find(c.groups, k, "group")] = round(float(v) * 10)
    else:
        for i, v in enumerate(given[:len(out)]):
            if v is not None:
                out[i] = round(float(v) * 10)
    return out


def _minutes(t: str) -> int:
    h, m = t.split(":")
    return int(h) * 60 + int(m)


def check_config(cfg: dict) -> None:
    """Refuse a settings set the controller couldn't run, before it goes out."""
    if not isinstance(cfg.get("groups"), list) or not isinstance(cfg.get("jacks"), list):
        raise ValueError("Settings must contain groups and jacks (outputs)")
    if len(cfg["groups"]) > MAX_GROUPS:
        raise ValueError(f"At most {MAX_GROUPS} groups")
    if len(cfg["jacks"]) != OUTPUTS:
        raise ValueError(f"The controller has {OUTPUTS} outputs")
    for g in cfg["groups"]:
        pts = g.get("points")
        if not isinstance(pts, list) or len(pts) > MAX_POINTS:
            raise ValueError(f"Group {g.get('name')!r}: up to {MAX_POINTS} points")
        last = -1
        for p in pts:
            if not (isinstance(p, list) and len(p) == 2 and 0 <= int(p[0]) < 1440 and 0 <= int(p[1]) <= FULL):
                raise ValueError(f"Group {g.get('name')!r}: bad point {p!r}")
            if int(p[0]) <= last:
                raise ValueError(f"Group {g.get('name')!r}: points must be in time order, one per minute")
            last = int(p[0])
    if len(cfg.get("photos") or []) > MAX_PHOTOS:
        raise ValueError(f"At most {MAX_PHOTOS} pictures")
    for j in cfg["jacks"]:
        if j.get("fixture") not in FIXTURES:
            raise ValueError(f"Unknown product {j.get('fixture')!r}")
        for k in j.get("ch") or []:
            if not (-1 <= int(k.get("group", -1)) < len(cfg["groups"])):
                raise ValueError(f"Connector light {j.get('name')!r} uses a schedule that doesn't exist")


def _backup_dir(hass: HomeAssistant) -> Path:
    return Path(hass.config.path(DOMAIN, "backups"))


async def _handle(hass: HomeAssistant, call: ServiceCall) -> ServiceResponse:
    c = get_coordinator(hass, call.data.get("entry_id"))
    d, s = call.data, call.service
    if s == "set_levels":
        await c.async_set_levels(_levels(c, d["levels"], [None] * len(c.groups)), d.get("minutes"))
    elif s == "picture_mode":
        await c.async_control({"mode": "photo", "index": _find(c.cfg.get("photos") or [], d["picture"], "picture")})
    elif s == "resume_schedule":
        await c.async_control({"mode": "auto"})
    elif s == "identify":
        await c.async_control({"identify": d["output"] - 1})
    elif s == "sync_clock":
        await c.async_sync_clock()
    elif s == "set_schedule":
        gi = _find(c.groups, d["group"], "group")
        pts = sorted([_minutes(p["time"]), round(p["level"] * 10)] for p in d["points"])
        if len({p[0] for p in pts}) != len(pts):
            raise ValueError("Two points have the same time")

        def put(cfg):
            cfg["groups"][gi]["points"] = pts
            check_config(cfg)
        await c.async_patch_config(put)
    elif s == "set_acclimation":
        start = int(dt_util.as_utc(d["start"]).timestamp()) if d.get("start") else None
        await c.async_patch_config(lambda cfg: set_acclimation(cfg, d.get("enabled"), d.get("start_percent"),
                                                               d.get("days"), d["restart"], start))
    elif s == "save_picture":
        def put(cfg):
            photos = cfg.setdefault("photos", [])
            if "picture" in d:
                try:
                    i = _find(photos, d["picture"], "picture")
                except ValueError:
                    if isinstance(d["picture"], int) or str(d["picture"]).isdigit():
                        raise
                    i = None  # a new name: add it
            else:
                i = None
            if i is None:
                if len(photos) >= MAX_PHOTOS:
                    raise ValueError(f"The controller holds at most {MAX_PHOTOS} pictures")
                name = d.get("name") or (d["picture"] if isinstance(d.get("picture"), str) else f"Picture {len(photos) + 1}")
                photos.append({"name": name, "minutes": 30, "aq": 0, "lvl": [0] * len(cfg["groups"])})
                i = len(photos) - 1
            p = photos[i]
            if "name" in d:
                p["name"] = d["name"]
            if "minutes" in d:
                p["minutes"] = d["minutes"]
            if "levels" in d:
                cur = list(p.get("lvl") or [])
                cur += [0] * (len(cfg["groups"]) - len(cur))
                p["lvl"] = [x if x is not None else cur[k] for k, x in enumerate(_levels(c, d["levels"], cur))]
        await c.async_patch_config(put)
    elif s == "delete_picture":
        def put(cfg):
            del cfg["photos"][_find(cfg.get("photos") or [], d["picture"], "picture")]
        await c.async_patch_config(put)
    elif s == "set_group":
        def put(cfg):
            g = cfg["groups"][_find(cfg["groups"], d["group"], "group")]
            if "name" in d:
                g["name"] = d["name"]
            if "color" in d:
                g["color"] = d["color"]
        await c.async_patch_config(put)
    elif s == "set_output":
        def put(cfg):
            j = cfg["jacks"][d["output"] - 1]
            if "product" in d and d["product"] != j.get("fixture"):
                j["fixture"] = d["product"]
                if d["product"] == "none":
                    for k in j["ch"]:
                        k["group"] = -1
                elif FIXTURES[d["product"]].get("sides") == 1:
                    j["ch"][1]["group"] = -1
            for key, field in (("name", "name"), ("lights", "count"), ("helix_length", "len")):
                if key in d:
                    j[field] = d[key]
            if "name" in d:
                set_jack_name(cfg, d["output"] - 1, d["name"])
            for side, pre in ((0, "tip"), (1, "ring")):
                k = j["ch"][side]
                if f"{pre}_group" in d:
                    ref = d[f"{pre}_group"]
                    k["group"] = -1 if ref in (None, "", 0, "0", "none") else _find(cfg["groups"], ref, "group")
                if f"{pre}_max" in d:
                    k["trim"] = round(d[f"{pre}_max"])
                if f"{pre}_calibration" in d:
                    k["cal"] = d[f"{pre}_calibration"]
                if f"{pre}_watts" in d:
                    w = list(j.get("watts") or [0, 0])
                    w[side] = d[f"{pre}_watts"]
                    j["watts"] = w
            check_config(cfg)
        await c.async_patch_config(put)
    elif s == "save_config":
        cfg = dict(d["config"])
        check_config(cfg)
        saved = await c.async_save_full(cfg, d.get("base_gen"))
        return {"config": saved} if call.return_response else None
    elif s == "firmware":
        ota = c.state.get("ota") or {}
        if "server_url" in d:
            await c.async_ota({"url": d["server_url"]})
        if "auto" in d:
            await c.async_ota({"auto": d["auto"]})
        if d.get("action"):
            await c.async_ota({"url": d.get("server_url", ota.get("url", "")), "action": d["action"]})
    elif s == "set_wifi":
        await c.api.wifi(d["ssid"], d["password"])
    elif s == "factory_reset":
        await c.api.factory_reset()
        await c.async_request_refresh()
    elif s == "seasonal_configure":
        await c.seasonal.configure(d.get("enabled"), d.get("table"), d.get("midday"), d.get("modes"))
        await c.async_request_refresh()
    elif s == "seasonal_capture_base":
        await c.seasonal.capture_base()
        if c.seasonal.cfg["enabled"]:
            await c.seasonal.apply()
        await c.async_request_refresh()
    elif s == "seasonal_apply":
        await c.seasonal.apply()
        await c.async_request_refresh()
    elif s == "backup":
        cfg = await c.api.config()
        folder = _backup_dir(hass)
        slug = re.sub(r"[^a-z0-9]+", "-", c.config_entry.title.lower()).strip("-") or "quanta"
        path = folder / f"{slug}-{dt_util.now().strftime('%Y%m%d-%H%M%S')}.json"

        def write():
            folder.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(cfg, indent=1))
        await hass.async_add_executor_job(write)
        return {"file": str(path), "config": cfg} if call.return_response else None
    elif s == "restore":
        p = Path(d["file"])
        if not p.is_absolute():
            p = _backup_dir(hass) / p
        if not hass.config.is_allowed_path(str(p)) and _backup_dir(hass) not in p.parents:
            raise ValueError(f"{p} is not in an allowed folder")
        cfg = json.loads(await hass.async_add_executor_job(p.read_text))
        check_config(cfg)
        await c.async_save_full(cfg, None)
    return None


async def async_setup(hass: HomeAssistant, config: dict) -> bool:
    hass.data.setdefault(DOMAIN, {})
    await hass.http.async_register_static_paths(
        [StaticPathConfig(STATIC_URL, str(Path(__file__).parent / "www"), False)])
    card = f"{STATIC_URL}/{CARD_FILE}?v={CARD_VERSION}"
    add_extra_js_url(hass, card)
    # Phone apps cache the start page; dashboard resources are always fetched fresh.
    async_register_resource(hass, f"{STATIC_URL}/{CARD_FILE}", card)
    quanta_ws.async_register(hass)

    async def handle(call: ServiceCall) -> ServiceResponse:
        try:
            return await _handle(hass, call)
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err
        except (ValueError, KeyError, IndexError, OSError) as err:
            raise ServiceValidationError(str(err)) from err

    for name, schema in SCHEMAS.items():
        hass.services.async_register(DOMAIN, name, handle, schema=schema,
                                     supports_response=RESPONSE.get(name, SupportsResponse.NONE))
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    api = QuantaApi(async_get_clientsession(hass), entry.data[CONF_HOST])
    coordinator = QuantaCoordinator(hass, api, entry)
    coordinator.seasonal = Seasonal(hass, coordinator, entry.entry_id)
    await coordinator.seasonal.async_load()
    await coordinator.async_config_entry_first_refresh()
    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = coordinator
    entry.async_create_background_task(hass, coordinator.seasonal.startup(), "quanta_seasonal_startup")
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    ok = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if ok:
        c = hass.data[DOMAIN].pop(entry.entry_id, None)
        if c and c.seasonal:
            c.seasonal.unload()
    return ok
