"""Switches: acclimation, automatic firmware updates, Expert interface."""
from __future__ import annotations

import time

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .api import QuantaError
from .const import DOMAIN
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    add([AcclSwitch(c), AutoUpdateSwitch(c), ExpertSwitch(c)])


def set_acclimation(cfg: dict, on: bool | None = None, start_pct: int | None = None, days: int | None = None,
                    restart: bool = False, start: int | None = None) -> None:
    a = cfg.setdefault("accl", {"on": False, "startPct": 75, "days": 30, "start": 0})
    if on is not None:
        if on and not a.get("on"):
            done = int(a.get("start") or 0) + int(a.get("days") or 0) * 86400
            if not a.get("start") or time.time() >= done:
                restart = True  # a new climb, starting now; an unfinished one carries on
        a["on"] = bool(on)
    if start_pct is not None:
        a["startPct"] = int(start_pct)
    if days is not None:
        a["days"] = int(days)
    if start is not None:
        a["start"] = int(start)
    elif restart:
        a["start"] = int(time.time())
    for aq in cfg.get("aqs") or []:
        if isinstance(aq.get("accl"), dict):
            aq["accl"].update(a)


class AcclSwitch(QuantaEntity, SwitchEntity):
    _attr_icon = "mdi:sprout"
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, c) -> None:
        super().__init__(c, "accl_switch", "Acclimation")

    @property
    def is_on(self):
        return bool((self.coordinator.cfg.get("accl") or {}).get("on"))

    async def _set(self, on: bool) -> None:
        try:
            await self.coordinator.async_patch_config(lambda cfg: set_acclimation(cfg, on=on))
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err

    async def async_turn_on(self, **kwargs) -> None:
        await self._set(True)

    async def async_turn_off(self, **kwargs) -> None:
        await self._set(False)


class AutoUpdateSwitch(QuantaEntity, SwitchEntity):
    _attr_icon = "mdi:update"
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, c) -> None:
        super().__init__(c, "ota_auto", "Install firmware updates automatically")

    @property
    def is_on(self):
        return bool((self.coordinator.state.get("ota") or {}).get("auto"))

    async def _set(self, on: bool) -> None:
        try:
            await self.coordinator.async_ota({"auto": on})
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err

    async def async_turn_on(self, **kwargs) -> None:
        await self._set(True)

    async def async_turn_off(self, **kwargs) -> None:
        await self._set(False)


class ExpertSwitch(QuantaEntity, SwitchEntity):
    """The controller page's Guided / Expert interface choice."""
    _attr_icon = "mdi:school-outline"
    _attr_entity_category = EntityCategory.CONFIG
    _attr_entity_registry_enabled_default = False

    def __init__(self, c) -> None:
        super().__init__(c, "expert", "Expert interface")

    @property
    def is_on(self):
        return bool(self.coordinator.cfg.get("expert"))

    async def _set(self, on: bool) -> None:
        try:
            await self.coordinator.async_patch_config(lambda cfg: cfg.__setitem__("expert", on))
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err

    async def async_turn_on(self, **kwargs) -> None:
        await self._set(True)

    async def async_turn_off(self, **kwargs) -> None:
        await self._set(False)
