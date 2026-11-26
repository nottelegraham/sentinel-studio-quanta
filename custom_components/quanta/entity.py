"""Shared entity base."""
from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import QuantaCoordinator


def device_uid(c: QuantaCoordinator) -> str:
    return c.config_entry.unique_id or c.config_entry.entry_id


class QuantaEntity(CoordinatorEntity[QuantaCoordinator]):
    _attr_has_entity_name = True

    def __init__(self, c: QuantaCoordinator, key: str, name: str | None = None) -> None:
        super().__init__(c)
        uid = device_uid(c)
        self._attr_unique_id = f"{uid}_{key}"
        if name is not None:
            self._attr_name = name
        sys = c.sys
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, uid)}, name=c.config_entry.title, manufacturer="Quanta Lights",
            model="Quanta Controller", sw_version=c.state.get("fw"),
            configuration_url=f"http://{c.api.host}/",
            serial_number=sys.get("apName") or None)
