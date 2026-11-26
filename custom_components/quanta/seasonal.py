"""Seasonal lighting for a Quanta Controller, run by Home Assistant.

The longest-day schedule is kept in Home Assistant's storage, per group (by name). Each day at 12:05 AM
Home Assistant works out today's brightness and duration from the table, squeezes every point toward
midday and scales its level, and saves the curves to the controller only if they changed.
Edits made anywhere else (this card, the controller's own page, an action) are noticed on the next read
and kept as longest-day values.
"""
from __future__ import annotations

import copy
import logging
from typing import TYPE_CHECKING, Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.event import async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .api import QuantaError
from .seasonal_math import DEFAULT_TABLE, MODES, factors, inverse, minutes, transform

if TYPE_CHECKING:
    from .coordinator import QuantaCoordinator

_LOGGER = logging.getLogger(__name__)
DEFAULTS: dict[str, Any] = {"enabled": False, "table": DEFAULT_TABLE, "midday": "15:50", "modes": {},
                            "base": None, "base_saved": None, "applied": None, "last": None}


def _pts(points: Any) -> list[list[int]]:
    return [[int(p[0]), int(p[1])] for p in (points or [])]


class Seasonal:
    def __init__(self, hass: HomeAssistant, coordinator: QuantaCoordinator, entry_id: str) -> None:
        self.hass, self.c = hass, coordinator
        self.store = Store(hass, 1, f"quanta_seasonal_{entry_id}")
        self.cfg: dict[str, Any] = copy.deepcopy(DEFAULTS)
        self._unsub = None
        self._busy = False

    async def async_load(self) -> None:
        data = await self.store.async_load()
        if data:
            self.cfg.update(data)
        self._unsub = async_track_time_change(self.hass, self._daily, hour=0, minute=5, second=0)

    def unload(self) -> None:
        if self._unsub:
            self._unsub()

    async def _save(self) -> None:
        await self.store.async_save(self.cfg)

    @property
    def enabled(self) -> bool:
        return bool(self.cfg["enabled"] and self.cfg["base"])

    def today(self) -> tuple[float, float]:
        return factors(self.cfg["table"], dt_util.now().date())

    def mode(self, name: str) -> str:
        return self.cfg["modes"].get(name, "both")

    def targets(self) -> dict[str, list[list[int]]]:
        b, d = self.today()
        mid = minutes(self.cfg["midday"])
        return {g["name"]: transform(_pts(g["points"]), self.mode(g["name"]), mid, b, d) for g in self.cfg["base"] or []}

    def view(self) -> dict:
        b, d = self.today()
        return {**self.cfg, "today": {"date": dt_util.now().date().isoformat(), "brightness": round(b, 1),
                                      "duration": round(d, 1)},
                "preview": self.targets() if self.cfg["base"] else None}

    async def capture_base(self) -> None:
        """The controller's schedule right now becomes the longest, brightest day."""
        self.cfg["base"] = [{"name": g.get("name", f"Group {i + 1}"), "points": _pts(g.get("points"))}
                            for i, g in enumerate(self.c.groups)]
        old = self.cfg.get("modes") or {}
        self.cfg["modes"] = {g["name"]: old.get(g["name"], "both") for g in self.cfg["base"]}
        self.cfg["base_saved"] = dt_util.now().isoformat()
        self.cfg["applied"] = None
        await self._save()

    async def configure(self, enabled: bool | None = None, table: list | None = None,
                        midday: str | None = None, modes: dict | None = None) -> None:
        if table is not None:
            if len(table) < 2:
                raise ValueError("The seasonal table needs at least two rows")
            self.cfg["table"] = [[str(r[0]), float(r[1]), float(r[2])] for r in table]
        if midday is not None:
            minutes(midday)
            self.cfg["midday"] = midday
        if modes is not None:
            for v in modes.values():
                if v not in MODES:
                    raise ValueError(f"Unknown seasonal mode {v}")
            self.cfg["modes"].update({str(k): v for k, v in modes.items()})
        if enabled is not None:
            self.cfg["enabled"] = enabled
            if enabled and not self.cfg["base"]:
                await self.capture_base()
            if not enabled:
                self.cfg["applied"] = None
        await self._save()
        if self.enabled:
            await self.apply()

    async def apply(self) -> int:
        """Send today's seasonal curves to the controller if they differ. Returns groups changed."""
        if not self.enabled:
            return 0
        b, d = self.today()
        target = self.targets()
        changed: list[str] = []

        def put(cfg: dict) -> None:
            for g in cfg.get("groups") or []:
                t = target.get(g.get("name"))
                if t is not None and _pts(g.get("points")) != t:
                    g["points"] = t
                    changed.append(g["name"])

        self._busy = True
        try:
            self.cfg["applied"] = target
            await self.c.async_patch_config(put)
        finally:
            self._busy = False
        self.cfg["last"] = {"date": dt_util.now().date().isoformat(), "at": dt_util.now().isoformat(),
                            "brightness": round(b, 1), "duration": round(d, 1), "changed": len(changed)}
        await self._save()
        return len(changed)

    async def startup(self) -> None:
        last = self.cfg.get("last") or {}
        if self.enabled and last.get("date") != dt_util.now().date().isoformat():
            await self._daily(None)

    async def _daily(self, _now) -> None:
        try:
            n = await self.apply()
            if n:
                _LOGGER.info("Seasonal: updated %s groups on %s", n, self.c.api.host)
        except (QuantaError, ValueError) as err:
            _LOGGER.warning("Seasonal update failed: %s", err)

    async def on_config(self, cfg: dict) -> None:
        """Called with every fresh read of the controller's settings. Curves that differ from what seasonal
        last sent were edited by someone: keep them as longest-day values. New groups join, removed ones leave."""
        if not self.enabled or self._busy or self.cfg.get("applied") is None:
            return
        b, d = self.today()
        mid = minutes(self.cfg["midday"])
        base = {g["name"]: g for g in self.cfg["base"]}
        applied = self.cfg["applied"]
        new_base, new_applied, dirty = [], {}, False
        for g in cfg.get("groups") or []:
            name, pts = g.get("name"), _pts(g.get("points"))
            if name in base and applied.get(name) == pts:
                new_base.append(base[name])
                new_applied[name] = pts
                continue
            dirty = True
            new_base.append({"name": name, "points": inverse(pts, self.mode(name), mid, b, d)})
            new_applied[name] = pts
            self.cfg["modes"].setdefault(name, "both")
        if len(new_base) != len(base):
            dirty = True
        if dirty:
            self.cfg["base"], self.cfg["applied"] = new_base, new_applied
            await self._save()
            _LOGGER.info("Seasonal: kept schedule edits on %s as longest-day values", self.c.api.host)
