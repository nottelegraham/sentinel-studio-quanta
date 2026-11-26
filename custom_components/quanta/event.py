"""The controller's event log as an event entity (power cuts, restarts, shorts, saves...)."""
from __future__ import annotations

from datetime import datetime, timezone

from homeassistant.components.event import EventEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN, EVENT_TYPES, event_text
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    add([ControllerLog(c)])


class ControllerLog(QuantaEntity, EventEntity):
    _attr_icon = "mdi:format-list-bulleted"
    _attr_event_types = sorted(set(EVENT_TYPES.values()) | {"other"})

    def __init__(self, c: QuantaCoordinator) -> None:
        super().__init__(c, "log", "Controller log")

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.coordinator.event_listeners.append(self._on_events)
        self.async_on_remove(lambda: self.coordinator.event_listeners.remove(self._on_events))

    @callback
    def _on_events(self, events: list[dict]) -> None:
        for e in events:
            etype = EVENT_TYPES.get(e.get("code"), "other")
            data = {"text": event_text(e), "code": e.get("code"), "a": e.get("a"), "b": e.get("b"),
                    "at": datetime.fromtimestamp(int(e.get("t", 0)), timezone.utc).isoformat()}
            self._trigger_event(etype, data)
            self.hass.bus.async_fire(f"{DOMAIN}_event", {"device": self.coordinator.config_entry.title,
                                                         "type": etype, **data})
        self.async_write_ha_state()
