"""One light entity per group (schedule curve). Changing it puts the controller in manual mode."""
from __future__ import annotations

from homeassistant.components.light import ATTR_BRIGHTNESS, ColorMode, LightEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .api import QuantaError
from .const import DOMAIN, FULL
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    add([GroupLight(c, gi) for gi in range(len(c.groups))])


class GroupLight(QuantaEntity, LightEntity):
    """Live level of a group. Turning it on, off or dimming holds that level for the Manual hold time,
    then the controller goes back to its schedule by itself."""
    _attr_color_mode = ColorMode.BRIGHTNESS
    _attr_supported_color_modes = {ColorMode.BRIGHTNESS}
    _attr_icon = "mdi:led-strip-variant"

    def __init__(self, c: QuantaCoordinator, gi: int) -> None:
        super().__init__(c, f"group{gi}")
        self._gi = gi

    @property
    def name(self):
        g = self.coordinator.groups
        return g[self._gi].get("name") if self._gi < len(g) else f"Group {self._gi + 1}"

    @property
    def is_on(self):
        v = self.coordinator.group_level(self._gi)
        return None if v is None else v > 0

    @property
    def brightness(self):
        v = self.coordinator.group_level(self._gi)
        return None if v is None else round(v / FULL * 255)

    @property
    def extra_state_attributes(self):
        c = self.coordinator
        return {"mode": c.mode_key(), "scheduled_percent": round(c.scheduled(self._gi) / 10, 1),
                "manual_hold_minutes": c.manual_minutes}

    async def _set(self, level: int) -> None:
        levels: list[int | None] = [None] * len(self.coordinator.groups)
        levels[self._gi] = level
        try:
            await self.coordinator.async_set_levels(levels)
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err

    async def async_turn_on(self, **kwargs) -> None:
        if ATTR_BRIGHTNESS in kwargs:
            level = round(kwargs[ATTR_BRIGHTNESS] / 255 * FULL)
        else:
            cur = self.coordinator.group_level(self._gi) or 0
            level = cur if cur > 0 else (self.coordinator.scheduled(self._gi) or FULL)
        await self._set(level)

    async def async_turn_off(self, **kwargs) -> None:
        await self._set(0)
