"""Sensors: live levels, outputs, energy and controller health."""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from homeassistant.components.sensor import (SensorDeviceClass, SensorEntity, SensorEntityDescription,
                                             SensorStateClass)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import (PERCENTAGE, SIGNAL_STRENGTH_DECIBELS_MILLIWATT, EntityCategory, UnitOfElectricPotential,
                                 UnitOfEnergy, UnitOfInformation, UnitOfPower, UnitOfTemperature, UnitOfTime)
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import CHANNEL_STATUS, CHANNELS, DOMAIN, FIXTURES, FULL, TIMEZONES
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity
from .schedule import channel_in_use, day_stats


def _ts(v: Any) -> datetime | None:
    try:
        v = int(v)
    except (TypeError, ValueError):
        return None
    return datetime.fromtimestamp(v, timezone.utc) if v > 1_000_000_000 else None


@dataclass(frozen=True, kw_only=True)
class QDesc(SensorEntityDescription):
    value: Callable[[QuantaCoordinator], Any]
    attrs: Callable[[QuantaCoordinator], dict] | None = None


DIAG = EntityCategory.DIAGNOSTIC

SENSORS: tuple[QDesc, ...] = (
    QDesc(key="mode", name="Mode", device_class=SensorDeviceClass.ENUM, options=["schedule", "manual", "picture"],
          translation_key="mode", icon="mdi:timeline-clock-outline", value=lambda c: c.mode_key(),
          attrs=lambda c: {"picture": c.picture_name(), "minutes": c.state.get("mins") or None}),
    QDesc(key="override_ends", name="Override ends", device_class=SensorDeviceClass.TIMESTAMP,
          icon="mdi:timer-sand", value=lambda c: _ts(c.state.get("until")) if c.state.get("mode") != "auto" else None),
    QDesc(key="power", name="Power (rated watts)", device_class=SensorDeviceClass.POWER,
          state_class=SensorStateClass.MEASUREMENT, native_unit_of_measurement=UnitOfPower.WATT,
          suggested_display_precision=0, value=lambda c: c.watts(),
          attrs=lambda c: {"rated_max_w": c.rated_watts(),
                           "basis": "Level × rated watts of the product picked for each output, as the controller's Stats page"}),
    QDesc(key="energy_today", name="Energy today", device_class=SensorDeviceClass.ENERGY,
          state_class=SensorStateClass.TOTAL_INCREASING, native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR,
          suggested_display_precision=2, value=lambda c: round(float(c.sys.get("todayWh", 0)) / 1000, 4)),
    QDesc(key="energy_yesterday", name="Energy yesterday", device_class=SensorDeviceClass.ENERGY,
          native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR, suggested_display_precision=2,
          value=lambda c: round(float(c.sys.get("yesterdayWh", 0)) / 1000, 4)),
    QDesc(key="energy_per_day", name="Scheduled energy per day", icon="mdi:calendar-today",
          native_unit_of_measurement=UnitOfEnergy.KILO_WATT_HOUR, suggested_display_precision=2,
          value=lambda c: c.energy_per_day_kwh(),
          attrs=lambda c: {"cost_per_month": round(c.energy_per_day_kwh() * 30 * (c.cfg.get("costMils") or 0) / 1000, 2),
                           "price_per_kwh": (c.cfg.get("costMils") or 0) / 1000,
                           "basis": "Schedule × rated watts at today's acclimation, as the controller's Stats page"}),
    QDesc(key="acclimation", name="Acclimation", native_unit_of_measurement=PERCENTAGE,
          state_class=SensorStateClass.MEASUREMENT, icon="mdi:sprout", suggested_display_precision=1,
          value=lambda c: c.accl_pct(),
          attrs=lambda c: {"enabled": bool((c.cfg.get("accl") or {}).get("on")),
                           "start_percent": (c.cfg.get("accl") or {}).get("startPct"),
                           "days": (c.cfg.get("accl") or {}).get("days"),
                           "started": (_ts((c.cfg.get("accl") or {}).get("start")) or None)}),
    QDesc(key="temperature", name="Box temperature", device_class=SensorDeviceClass.TEMPERATURE,
          state_class=SensorStateClass.MEASUREMENT, native_unit_of_measurement=UnitOfTemperature.CELSIUS,
          suggested_display_precision=1, value=lambda c: c.sys.get("tempC")),
    QDesc(key="rssi", name="Wi-Fi signal", device_class=SensorDeviceClass.SIGNAL_STRENGTH, entity_category=DIAG,
          state_class=SensorStateClass.MEASUREMENT, native_unit_of_measurement=SIGNAL_STRENGTH_DECIBELS_MILLIWATT,
          value=lambda c: c.sys.get("rssi"), attrs=lambda c: {"ssid": c.sys.get("ssid"), "ip": c.sys.get("ip")}),
    QDesc(key="ip", name="IP address", entity_category=DIAG, icon="mdi:ip-network", value=lambda c: c.sys.get("ip")),
    QDesc(key="last_start", name="Last start", device_class=SensorDeviceClass.TIMESTAMP, entity_category=DIAG,
          value=lambda c: _ts(c.epoch() - int(c.sys.get("uptime", 0))) if c.sys.get("uptime") is not None else None,
          attrs=lambda c: {"reason": str(c.sys.get("reset", "")).replace("_", " "), "starts_total": c.sys.get("boots")}),
    QDesc(key="boots", name="Starts total", entity_category=DIAG, state_class=SensorStateClass.TOTAL_INCREASING,
          icon="mdi:restart", entity_registry_enabled_default=False, value=lambda c: c.sys.get("boots")),
    QDesc(key="heap", name="Free memory", entity_category=DIAG, state_class=SensorStateClass.MEASUREMENT,
          device_class=SensorDeviceClass.DATA_SIZE, native_unit_of_measurement=UnitOfInformation.KILOBYTES,
          suggested_display_precision=0, entity_registry_enabled_default=False,
          value=lambda c: round(int(c.sys.get("heap", 0)) / 1024, 1)),
    QDesc(key="last_power_cut", name="Last power cut", device_class=SensorDeviceClass.TIMESTAMP, entity_category=DIAG,
          icon="mdi:power-plug-off", value=lambda c: _ts(c.sys.get("outageEnd")),
          attrs=lambda c: {"started": _ts(c.sys.get("outageStart")),
                           "minutes_off": (round((int(c.sys["outageEnd"]) - int(c.sys["outageStart"])) / 60)
                                           if c.sys.get("outageEnd") and c.sys.get("outageStart") else None)}),
    QDesc(key="clock_sync", name="Clock last synced", device_class=SensorDeviceClass.TIMESTAMP, entity_category=DIAG,
          value=lambda c: _ts((c.state.get("time") or {}).get("lastSync")),
          attrs=lambda c: {"source": (c.state.get("time") or {}).get("source"),
                           "time_zone": TIMEZONES.get(c.cfg.get("tz", ""), c.cfg.get("tz"))}),
    QDesc(key="clock_drift", name="Battery clock offset", entity_category=DIAG, device_class=SensorDeviceClass.DURATION,
          native_unit_of_measurement=UnitOfTime.SECONDS, state_class=SensorStateClass.MEASUREMENT,
          entity_registry_enabled_default=False, value=lambda c: (c.state.get("time") or {}).get("rtcDiff")),
)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    ents: list[SensorEntity] = [QSensor(c, d) for d in SENSORS]
    for gi, _g in enumerate(c.groups):
        ents += [GroupLevel(c, gi), GroupLightHours(c, gi)]
    for ch in range(CHANNELS):
        if c.cfg.get("jacks") and channel_in_use(c.cfg, ch):
            ents += [ChannelLevel(c, ch), ChannelVolts(c, ch), ChannelStatus(c, ch), ChannelSense(c, ch)]
    add(ents)


class QSensor(QuantaEntity, SensorEntity):
    entity_description: QDesc

    def __init__(self, c: QuantaCoordinator, d: QDesc) -> None:
        super().__init__(c, d.key)
        self.entity_description = d

    @property
    def native_value(self):
        return self.entity_description.value(self.coordinator)

    @property
    def extra_state_attributes(self):
        f = self.entity_description.attrs
        return f(self.coordinator) if f else None


class GroupLevel(QuantaEntity, SensorEntity):
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_suggested_display_precision = 1
    _attr_icon = "mdi:brightness-percent"

    def __init__(self, c, gi: int) -> None:
        super().__init__(c, f"group{gi}_level")
        self._gi = gi

    @property
    def name(self):
        g = self.coordinator.groups
        return f"{g[self._gi].get('name') if self._gi < len(g) else f'Group {self._gi + 1}'} level"

    @property
    def native_value(self):
        v = self.coordinator.group_level(self._gi)
        return None if v is None else round(v / 10, 1)

    @property
    def extra_state_attributes(self):
        c = self.coordinator
        if self._gi >= len(c.groups):
            return None
        return {"scheduled_now": round(c.scheduled(self._gi) / 10, 1), "group_index": self._gi}


class GroupLightHours(QuantaEntity, SensorEntity):
    _attr_native_unit_of_measurement = UnitOfTime.HOURS
    _attr_device_class = SensorDeviceClass.DURATION
    _attr_suggested_display_precision = 1
    _attr_icon = "mdi:weather-sunny"

    def __init__(self, c, gi: int) -> None:
        super().__init__(c, f"group{gi}_light_hours")
        self._gi = gi

    def _stats(self):
        c = self.coordinator
        if self._gi >= len(c.groups):
            return None
        g = c.groups[self._gi]
        return day_stats(g.get("points", []))

    @property
    def name(self):
        g = self.coordinator.groups
        return f"{g[self._gi].get('name') if self._gi < len(g) else f'Group {self._gi + 1}'} lights-on time"

    @property
    def native_value(self):
        s = self._stats()
        return None if s is None else round(s["on_minutes"] / 60, 2)

    @property
    def extra_state_attributes(self):
        s = self._stats()
        if s is None:
            return None
        return {"peak_percent": round(s["peak"] / 10, 1), "full_power_hours": s["full_power_hours"],
                "note": "From the schedule, before acclimation"}


class _Chan(QuantaEntity, SensorEntity):
    def __init__(self, c, ch: int, key: str, label: str) -> None:
        super().__init__(c, f"ch{ch}_{key}")
        self._ch, self._label = ch, label

    @property
    def name(self):
        return f"{self.coordinator.channel_name(self._ch)} {self._label}"

    @property
    def extra_state_attributes(self):
        c = self.coordinator
        j = c.jacks[self._ch >> 1] if self._ch >> 1 < len(c.jacks) else {}
        k = (j.get("ch") or [{}, {}])[self._ch & 1]
        gi = k.get("group", -1)
        return {"output": (self._ch >> 1) + 1, "output_name": j.get("name"),
                "product": FIXTURES.get(j.get("fixture"), {}).get("label"),
                "lights": j.get("count"),
                "follows": c.groups[gi].get("name") if 0 <= gi < len(c.groups) else None,
                "max_percent": k.get("trim"), "calibration_percent": k.get("cal")}


class ChannelLevel(_Chan):
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_suggested_display_precision = 1
    _attr_icon = "mdi:led-on"

    def __init__(self, c, ch):
        super().__init__(c, ch, "level", "level")

    @property
    def native_value(self):
        v = self.coordinator.channel(self._ch).get("lvl")
        return None if v is None else round(v / FULL * 100, 1)


class ChannelVolts(_Chan):
    _attr_native_unit_of_measurement = UnitOfElectricPotential.VOLT
    _attr_device_class = SensorDeviceClass.VOLTAGE
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_suggested_display_precision = 2
    _attr_entity_category = DIAG

    def __init__(self, c, ch):
        super().__init__(c, ch, "volts", "dimming voltage")

    @property
    def native_value(self):
        v = self.coordinator.channel(self._ch).get("mv")
        return None if v is None else round(v / 1000, 3)


class ChannelStatus(_Chan):
    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = list(CHANNEL_STATUS)
    _attr_translation_key = "channel_status"
    _attr_icon = "mdi:connection"

    def __init__(self, c, ch):
        super().__init__(c, ch, "status", "status")

    @property
    def native_value(self):
        v = self.coordinator.channel(self._ch).get("status")
        return v if v in CHANNEL_STATUS else None


class ChannelSense(_Chan):
    _attr_native_unit_of_measurement = "µA"
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_entity_category = DIAG
    _attr_entity_registry_enabled_default = False
    _attr_icon = "mdi:current-dc"

    def __init__(self, c, ch):
        super().__init__(c, ch, "sense", "sense current")

    @property
    def native_value(self):
        return self.coordinator.channel(self._ch).get("ua")
