"""Polls the controller and holds its live state, settings and event log."""
from __future__ import annotations

import asyncio
import copy
import logging
import time
from collections.abc import Callable
from datetime import timedelta
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import QuantaApi, QuantaError
from .const import CHANNELS, FULL, MAX_GROUPS, OUTPUTS, TIMEZONES, event_text
from .schedule import accl_factor, channel_in_use, channel_label, channel_watts, day_stats, energy_per_day, scheduled_group

_LOGGER = logging.getLogger(__name__)
CFG_MAX_AGE = 300
EVENTS_MAX_AGE = 60


class QuantaCoordinator(DataUpdateCoordinator[dict]):
    def __init__(self, hass: HomeAssistant, api: QuantaApi, entry: ConfigEntry) -> None:
        super().__init__(hass, _LOGGER, name=f"Quanta {entry.title}",
                         update_interval=timedelta(seconds=5), config_entry=entry)
        self.api = api
        self.cfg: dict = {}
        self.events: list[dict] = []
        self._cfg_gen: int | None = None
        self._cfg_at = 0.0
        self._ev_at = 0.0
        self._boots: int | None = None
        self.write_lock = asyncio.Lock()
        self.manual_minutes = 60  # Manual hold select
        self.event_listeners: list[Callable[[list[dict]], None]] = []
        self._last_event_t: int | None = None
        self._layout: tuple | None = None
        self.seasonal = None

    # ---------- polling ----------
    async def _async_update_data(self) -> dict:
        try:
            state = await self.api.state()
            gen = state.get("cfgGen")
            boots = (state.get("sys") or {}).get("boots")
            if not self.cfg or gen != self._cfg_gen or time.monotonic() - self._cfg_at > CFG_MAX_AGE:
                await self._fetch_cfg(gen)
            if (not self._ev_at or boots != self._boots or gen != self._cfg_gen
                    or time.monotonic() - self._ev_at > EVENTS_MAX_AGE):
                await self._fetch_events()
            self._boots = boots
        except QuantaError as err:
            raise UpdateFailed(str(err)) from err
        self._check_layout()
        return state

    async def _fetch_cfg(self, gen: int | None = None) -> None:
        self.cfg = await self.api.config()
        self._cfg_gen = gen
        self._cfg_at = time.monotonic()
        if self.seasonal:
            try:
                await self.seasonal.on_config(self.cfg)
            except Exception:  # never let seasonal bookkeeping stop polling
                _LOGGER.exception("Seasonal check of new settings failed")

    async def _fetch_events(self) -> None:
        try:
            evs = await self.api.events()
        except QuantaError as err:
            _LOGGER.debug("Event log not read: %s", err)
            return
        self._ev_at = time.monotonic()
        evs = [e for e in evs if isinstance(e, dict)]
        newest = max((int(e.get("t", 0)) for e in evs), default=0)
        if self._last_event_t is not None:
            fresh = sorted((e for e in evs if int(e.get("t", 0)) > self._last_event_t), key=lambda e: e.get("t", 0))
            if fresh:
                for cb in list(self.event_listeners):
                    cb(fresh)
        self._last_event_t = max(newest, self._last_event_t or 0)
        self.events = evs

    def _check_layout(self) -> None:
        """Reload the entry when groups or outputs in use change, so entities follow the controller."""
        jacks = self.cfg.get("jacks") or []
        layout = (len(self.groups),
                  tuple(channel_in_use(self.cfg, c) for c in range(CHANNELS)) if len(jacks) == OUTPUTS else (),
                  tuple(j.get("fixture") for j in jacks))
        if self._layout is not None and layout != self._layout:
            _LOGGER.info("Groups or outputs changed on the controller; reloading %s", self.config_entry.title)
            self.hass.config_entries.async_schedule_reload(self.config_entry.entry_id)
        self._layout = layout

    # ---------- views ----------
    @property
    def state(self) -> dict:
        return self.data or {}

    @property
    def sys(self) -> dict:
        return self.state.get("sys") or {}

    @property
    def groups(self) -> list[dict]:
        return list(self.cfg.get("groups") or [])[:MAX_GROUPS]

    @property
    def jacks(self) -> list[dict]:
        return list(self.cfg.get("jacks") or [])[:OUTPUTS]

    def group_level(self, gi: int) -> int | None:
        g = self.state.get("groups") or []
        return int(g[gi]) if gi < len(g) else None

    def channel(self, ch: int) -> dict:
        chs = self.state.get("ch") or []
        return chs[ch] if ch < len(chs) else {}

    def epoch(self) -> int:
        return int((self.state.get("time") or {}).get("epoch") or time.time())

    def scheduled(self, gi: int) -> int:
        sec = int((self.state.get("time") or {}).get("sec") or 0)
        return scheduled_group(self.cfg, gi, sec, self.epoch())

    def accl_pct(self) -> float:
        a = self.state.get("accl")
        return round((a if isinstance(a, (int, float)) else accl_factor(self.cfg, self.epoch())) / 10, 1)

    def watts(self) -> float:
        if not self.cfg.get("jacks"):
            return 0.0
        return round(sum(channel_watts(self.cfg, c, int(self.channel(c).get("lvl", 0))) for c in range(CHANNELS)), 1)

    def rated_watts(self) -> float:
        if not self.cfg.get("jacks"):
            return 0.0
        return round(sum(channel_watts(self.cfg, c, FULL) for c in range(CHANNELS)), 1)

    def energy_per_day_kwh(self) -> float:
        """The controller's own daily energy figure: schedule × rated watts, at today's acclimation."""
        if not self.cfg.get("jacks"):
            return 0.0
        a = self.state.get("accl")
        return round(energy_per_day(self.cfg, int(a) if isinstance(a, (int, float)) else 1000) / 1000, 2)

    def mode_key(self) -> str:
        return {"auto": "schedule", "manual": "manual", "photo": "picture"}.get(self.state.get("mode"), "schedule")

    def picture_name(self) -> str | None:
        i = self.state.get("photo", -1)
        photos = self.cfg.get("photos") or []
        return photos[i].get("name") if isinstance(i, int) and 0 <= i < len(photos) else None

    def channel_name(self, ch: int) -> str:
        return channel_label(self.cfg, ch) if self.cfg.get("jacks") else f"Connector {(ch >> 1) + 1}"

    def structured(self) -> dict:
        """Everything the card needs in one reply."""
        stats = [day_stats(g.get("points", [])) for g in self.groups]
        return {
            "host": self.api.host,
            "state": self.state,
            "config": self.cfg,
            "events": [{**e, "text": event_text(e)} for e in self.events[:60]],
            "day": stats,
            "watts": self.watts(),
            "rated_watts": self.rated_watts(),
            "kwh_day": self.energy_per_day_kwh(),
            "manual_minutes": self.manual_minutes,
            "timezones": TIMEZONES,
            "ha_tz": self.hass.config.time_zone,
            "server_epoch": int(time.time()),
            "seasonal": self.seasonal.view() if self.seasonal else None,
        }

    # ---------- writes ----------
    async def async_control(self, body: dict) -> None:
        async with self.write_lock:
            st = await self.api.control(body)
        if isinstance(st, dict) and "groups" in st:
            self.async_set_updated_data(st)
        await self.async_request_refresh()

    async def async_set_levels(self, levels: list[int | None], minutes: int | None = None) -> None:
        """Manual mode: levels 0-1000 per group, None keeps a group where it is now."""
        live = list(self.state.get("groups") or [])
        n = len(self.groups)
        lvl = []
        for i in range(n):
            v = levels[i] if i < len(levels) else None
            lvl.append(int(max(0, min(FULL, v))) if v is not None else int(live[i] if i < len(live) else 0))
        mins = 60 if (minutes or self.manual_minutes) > 30 else 30
        await self.async_control({"mode": "manual", "lvl": lvl, "minutes": mins})

    async def async_patch_config(self, mutate: Callable[[dict], Any]) -> dict:
        """Read the controller's settings fresh, change them, send the whole set back (as its own Save does)."""
        async with self.write_lock:
            cfg = await self.api.config()
            new = copy.deepcopy(cfg)
            mutate(new)
            if new == cfg:
                return cfg
            saved = await self.api.save_config(new)
        self.cfg = saved if isinstance(saved, dict) and saved.get("groups") is not None else new
        self._cfg_gen = None  # pick up the new generation on the next poll
        await self.async_request_refresh()
        return self.cfg

    async def async_save_full(self, cfg: dict, base_gen: int | None) -> dict:
        """Save a whole settings set from the card, refusing if the controller changed since it was read."""
        async with self.write_lock:
            if base_gen is not None:
                st = await self.api.state()
                if st.get("cfgGen") != base_gen:
                    raise ValueError("The controller's settings changed since you opened them "
                                     "(another app or the controller's own page saved). Reload, then make your change again.")
            saved = await self.api.save_config(cfg)
        self.cfg = saved if isinstance(saved, dict) and saved.get("groups") is not None else cfg
        self._cfg_gen = None
        await self.async_request_refresh()
        return self.cfg

    async def async_sync_clock(self) -> None:
        await self.async_control({"time": int(time.time())})

    async def async_ota(self, body: dict) -> None:
        async with self.write_lock:
            await self.api.ota(body)
        await self.async_request_refresh()
