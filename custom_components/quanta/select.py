"""Selects: mode (schedule / manual / a picture), time zone, manual hold time."""
from __future__ import annotations

from homeassistant.components.select import SelectEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.restore_state import RestoreEntity

from .api import QuantaError
from .const import DOMAIN, TIMEZONES
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity

SCHEDULE, MANUAL = "Schedule", "Manual"
HOLDS = {"30 minutes": 30, "1 hour": 60}


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    add([ModeSelect(c), TimeZoneSelect(c), HoldSelect(c)])


def _wrap(err: QuantaError) -> HomeAssistantError:
    return HomeAssistantError(str(err))


class ModeSelect(QuantaEntity, SelectEntity):
    _attr_icon = "mdi:play-circle-outline"

    def __init__(self, c) -> None:
        super().__init__(c, "mode_select", "Lighting mode")

    def _pictures(self) -> list[str]:
        return [f"Picture: {p.get('name') or f'#{i + 1}'}" for i, p in enumerate(self.coordinator.cfg.get("photos") or [])]

    @property
    def options(self) -> list[str]:
        return [SCHEDULE, MANUAL, *self._pictures()]

    @property
    def current_option(self):
        c = self.coordinator
        m = c.mode_key()
        if m == "picture":
            i = c.state.get("photo", -1)
            pics = self._pictures()
            return pics[i] if 0 <= i < len(pics) else None
        return MANUAL if m == "manual" else SCHEDULE

    async def async_select_option(self, option: str) -> None:
        c = self.coordinator
        try:
            if option == SCHEDULE:
                await c.async_control({"mode": "auto"})
            elif option == MANUAL:
                await c.async_set_levels([])  # hold every group where it is now
            else:
                await c.async_control({"mode": "photo", "index": self._pictures().index(option)})
        except QuantaError as err:
            raise _wrap(err) from err


class TimeZoneSelect(QuantaEntity, SelectEntity):
    _attr_icon = "mdi:map-clock-outline"
    _attr_entity_category = EntityCategory.CONFIG

    def __init__(self, c) -> None:
        super().__init__(c, "tz", "Time zone")

    @property
    def options(self) -> list[str]:
        opts = list(TIMEZONES.values())
        tz = self.coordinator.cfg.get("tz")
        if tz and tz not in TIMEZONES:
            opts.append(tz)  # a zone set some other way: show it rather than hide it
        return opts

    @property
    def current_option(self):
        tz = self.coordinator.cfg.get("tz")
        return TIMEZONES.get(tz, tz)

    async def async_select_option(self, option: str) -> None:
        posix = next((k for k, v in TIMEZONES.items() if v == option), option)
        try:
            await self.coordinator.async_patch_config(lambda cfg: cfg.__setitem__("tz", posix))
        except QuantaError as err:
            raise _wrap(err) from err


class HoldSelect(QuantaEntity, SelectEntity, RestoreEntity):
    """How long manual changes made from Home Assistant last. The controller allows 30 minutes or 1 hour."""
    _attr_icon = "mdi:timer-outline"
    _attr_entity_category = EntityCategory.CONFIG
    _attr_options = list(HOLDS)

    def __init__(self, c) -> None:
        super().__init__(c, "manual_hold", "Manual hold")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        last = await self.async_get_last_state()
        if last and last.state in HOLDS:
            self.coordinator.manual_minutes = HOLDS[last.state]

    @property
    def current_option(self):
        return "30 minutes" if self.coordinator.manual_minutes <= 30 else "1 hour"

    async def async_select_option(self, option: str) -> None:
        self.coordinator.manual_minutes = HOLDS[option]
        self.coordinator.async_update_listeners()
