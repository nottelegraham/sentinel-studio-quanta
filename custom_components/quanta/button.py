"""Buttons: resume schedule, sync clock, restart acclimation, check firmware, flash an output."""
from __future__ import annotations

from homeassistant.components.button import ButtonDeviceClass, ButtonEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .api import QuantaError
from .const import DOMAIN, OUTPUTS
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity
from .schedule import jack_name
from .switch import set_acclimation


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    ents = [Btn(c, "resume", "Resume schedule", "mdi:calendar-clock", None, lambda c: c.async_control({"mode": "auto"})),
            Btn(c, "sync_clock", "Set clock from Home Assistant", "mdi:clock-check-outline", EntityCategory.CONFIG,
                lambda c: c.async_sync_clock()),
            Btn(c, "accl_restart", "Restart acclimation", "mdi:restart", EntityCategory.CONFIG,
                lambda c: c.async_patch_config(lambda cfg: set_acclimation(cfg, restart=True))),
            Btn(c, "ota_check", "Check for firmware update", "mdi:cloud-search-outline", EntityCategory.CONFIG,
                lambda c: c.async_ota({"url": (c.state.get("ota") or {}).get("url", ""), "action": "check"}))]
    for j in range(OUTPUTS):
        if j < len(c.jacks) and c.jacks[j].get("fixture", "none") != "none":
            ents.append(Btn(c, f"identify{j}", f"Flash {jack_name(c.jacks[j], j)}", "mdi:flash", None,
                            lambda c, j=j: c.async_control({"identify": j}), ButtonDeviceClass.IDENTIFY))
    add(ents)


class Btn(QuantaEntity, ButtonEntity):
    def __init__(self, c, key, name, icon, category, action, device_class=None) -> None:
        super().__init__(c, key, name)
        self._attr_icon = icon
        self._attr_entity_category = category
        self._attr_device_class = device_class
        self._action = action

    async def async_press(self) -> None:
        try:
            await self._action(self.coordinator)
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err
