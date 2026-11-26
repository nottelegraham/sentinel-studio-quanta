"""Firmware update entity, driven by the controller's own update server (Settings › Firmware)."""
from __future__ import annotations

import asyncio

from homeassistant.components.update import UpdateDeviceClass, UpdateEntity, UpdateEntityFeature
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .api import QuantaError
from .const import DOMAIN
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    add([Firmware(c)])


class Firmware(QuantaEntity, UpdateEntity):
    _attr_device_class = UpdateDeviceClass.FIRMWARE
    _attr_supported_features = UpdateEntityFeature.INSTALL | UpdateEntityFeature.PROGRESS | UpdateEntityFeature.RELEASE_NOTES
    _attr_title = "Quanta Controller firmware"

    def __init__(self, c) -> None:
        super().__init__(c, "firmware", "Firmware")

    @property
    def _ota(self) -> dict:
        return self.coordinator.state.get("ota") or {}

    @property
    def installed_version(self):
        return self._ota.get("running") or self.coordinator.state.get("fw")

    @property
    def latest_version(self):
        o = self._ota
        if o.get("result") == "available" and o.get("latest"):
            return o["latest"]
        return self.installed_version  # unknown until checked, or up to date

    @property
    def in_progress(self):
        return bool(self._ota.get("busy"))

    @property
    def update_percentage(self):
        o = self._ota
        return int(o.get("percent") or 0) if o.get("busy") else None

    @property
    def release_summary(self):
        o = self._ota
        return (o.get("notes") or o.get("message") or None) if o.get("result") == "available" else None

    async def async_release_notes(self):
        o = self._ota
        return o.get("notes") or o.get("message") or None

    async def async_install(self, version, backup, **kwargs) -> None:
        c = self.coordinator
        try:
            await c.async_ota({"url": self._ota.get("url", ""), "action": "install"})
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err
        # the controller restarts when done; keep polling until it reports not busy
        for _ in range(120):
            await asyncio.sleep(5)
            if not (c.state.get("ota") or {}).get("busy") and c.last_update_success:
                break
