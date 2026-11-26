"""Diagnostics download: the controller's state, settings and log, with Wi-Fi details redacted."""
from __future__ import annotations

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN

REDACT = {"ssid", "ip", "host", "pass"}


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict:
    c = hass.data[DOMAIN][entry.entry_id]
    return async_redact_data({"host": c.api.host, "state": c.state, "config": c.cfg, "events": c.events}, REDACT)
