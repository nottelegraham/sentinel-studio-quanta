"""Binary sensors: clock, cloud, hardware and per-output problems."""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass

from homeassistant.components.binary_sensor import (BinarySensorDeviceClass, BinarySensorEntity,
                                                    BinarySensorEntityDescription)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import CHANNEL_STATUS, CHANNELS, DOMAIN
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity
from .schedule import channel_in_use


@dataclass(frozen=True, kw_only=True)
class BDesc(BinarySensorEntityDescription):
    value: Callable[[QuantaCoordinator], bool | None]
    attrs: Callable[[QuantaCoordinator], dict] | None = None


DIAG = EntityCategory.DIAGNOSTIC
T = lambda c: c.state.get("time") or {}  # noqa: E731

BINARY: tuple[BDesc, ...] = (
    BDesc(key="clock_problem", name="Clock", device_class=BinarySensorDeviceClass.PROBLEM, entity_category=DIAG,
          value=lambda c: not T(c).get("valid", False),
          attrs=lambda c: {"source": T(c).get("source")}),
    BDesc(key="battery_clock", name="Clock battery", device_class=BinarySensorDeviceClass.PROBLEM,
          entity_category=DIAG, value=lambda c: bool(T(c).get("battWarn")) or not T(c).get("rtcOk", True)),
    BDesc(key="hardware", name="Dimming hardware", device_class=BinarySensorDeviceClass.PROBLEM, entity_category=DIAG,
          value=lambda c: not (c.sys.get("dacOk", True) and c.sys.get("adcOk", True)),
          attrs=lambda c: {"dac_ok": c.sys.get("dacOk"), "adc_ok": c.sys.get("adcOk"), "out_mode": c.sys.get("outMode")}),
    BDesc(key="cloud", name="Quanta Cloud", device_class=BinarySensorDeviceClass.CONNECTIVITY, entity_category=DIAG,
          value=lambda c: bool((c.state.get("cloud") or {}).get("ok")),
          attrs=lambda c: {"controller_id": (c.state.get("cloud") or {}).get("id"),
                           "error": (c.state.get("cloud") or {}).get("err") or None}),
    BDesc(key="ramping", name="Soft start running", icon="mdi:chart-line-variant",
          value=lambda c: bool(c.state.get("ramping"))),
    BDesc(key="identify", name="Flashing", icon="mdi:flash", entity_registry_enabled_default=False,
          value=lambda c: int(c.state.get("identify", -1)) >= 0,
          attrs=lambda c: {"output": (int(c.state.get("identify", -1)) + 1) or None}),
)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    ents: list[BinarySensorEntity] = [QBinary(c, d) for d in BINARY]
    ents += [ChannelProblem(c, ch) for ch in range(CHANNELS) if c.cfg.get("jacks") and channel_in_use(c.cfg, ch)]
    add(ents)


class QBinary(QuantaEntity, BinarySensorEntity):
    entity_description: BDesc

    def __init__(self, c, d: BDesc) -> None:
        super().__init__(c, d.key)
        self.entity_description = d

    @property
    def is_on(self):
        return self.entity_description.value(self.coordinator)

    @property
    def extra_state_attributes(self):
        f = self.entity_description.attrs
        return f(self.coordinator) if f else None


class ChannelProblem(QuantaEntity, BinarySensorEntity):
    """On when the controller reports no light or a cable short on this channel."""
    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    def __init__(self, c, ch: int) -> None:
        super().__init__(c, f"ch{ch}_problem")
        self._ch = ch

    @property
    def name(self):
        return f"{self.coordinator.channel_name(self._ch)} problem"

    @property
    def is_on(self):
        st = self.coordinator.channel(self._ch).get("status")
        return None if st is None else st in ("no_load", "short")

    @property
    def extra_state_attributes(self):
        st = self.coordinator.channel(self._ch).get("status")
        return {"status": CHANNEL_STATUS.get(st, st)}
