"""Settings as number entities. Each change reads the controller's settings fresh and saves the whole set."""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from homeassistant.components.number import NumberDeviceClass, NumberEntity, NumberEntityDescription, NumberMode
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import PERCENTAGE, EntityCategory, UnitOfTime
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .api import QuantaError
from .const import CHANNELS, DOMAIN
from .coordinator import QuantaCoordinator
from .entity import QuantaEntity
from .schedule import channel_in_use


@dataclass(frozen=True, kw_only=True)
class NDesc(NumberEntityDescription):
    get: Callable[[dict], Any]
    put: Callable[[dict, float], None]


def _accl(cfg: dict) -> dict:
    return cfg.setdefault("accl", {"on": False, "startPct": 75, "days": 30, "start": 0})


def _set_aqs(cfg: dict, key: str, val) -> None:
    """Guided mode keeps a copy per aquarium; keep them in step as the controller's page does."""
    for aq in cfg.get("aqs") or []:
        if key in aq:
            aq[key] = val


def _put_accl(field: str):
    def put(cfg: dict, v: float) -> None:
        _accl(cfg)[field] = int(v)
        for aq in cfg.get("aqs") or []:
            if isinstance(aq.get("accl"), dict):
                aq["accl"][field] = int(v)
    return put


CFG = EntityCategory.CONFIG
NUMBERS: tuple[NDesc, ...] = (
    NDesc(key="intensity", name="Master dimmer", icon="mdi:brightness-6", native_min_value=10, native_max_value=100,
          native_step=1, native_unit_of_measurement=PERCENTAGE, mode=NumberMode.SLIDER,
          get=lambda c: c.get("intensity"), put=lambda c, v: c.__setitem__("intensity", int(v))),
    NDesc(key="floor", name="Lowest dim level", icon="mdi:brightness-4", entity_category=CFG, native_min_value=0,
          native_max_value=40, native_step=1, native_unit_of_measurement=PERCENTAGE,
          get=lambda c: c.get("floor"), put=lambda c, v: c.__setitem__("floor", int(v))),
    NDesc(key="ramp", name="Soft start after a power cut", icon="mdi:chart-bell-curve", entity_category=CFG,
          native_min_value=0, native_max_value=600, native_step=10, device_class=NumberDeviceClass.DURATION,
          native_unit_of_measurement=UnitOfTime.SECONDS, mode=NumberMode.BOX,
          get=lambda c: c.get("rampSec"), put=lambda c, v: c.__setitem__("rampSec", int(v))),
    NDesc(key="fade", name="Fade when changing modes", icon="mdi:transition", entity_category=CFG,
          native_min_value=0, native_max_value=30, native_step=1, device_class=NumberDeviceClass.DURATION,
          native_unit_of_measurement=UnitOfTime.SECONDS, mode=NumberMode.BOX,
          get=lambda c: c.get("fadeSec"), put=lambda c, v: c.__setitem__("fadeSec", int(v))),
    NDesc(key="cost", name="Electricity price", icon="mdi:currency-usd", entity_category=CFG,
          native_min_value=0, native_max_value=5, native_step=0.001, native_unit_of_measurement="$/kWh",
          mode=NumberMode.BOX,
          get=lambda c: (c.get("costMils") or 0) / 1000, put=lambda c, v: c.__setitem__("costMils", round(v * 1000))),
    NDesc(key="accl_start", name="Acclimation start", icon="mdi:sprout-outline", entity_category=CFG,
          native_min_value=10, native_max_value=100, native_step=1, native_unit_of_measurement=PERCENTAGE,
          mode=NumberMode.BOX, get=lambda c: (c.get("accl") or {}).get("startPct"), put=_put_accl("startPct")),
    NDesc(key="accl_days", name="Acclimation days", icon="mdi:calendar-range", entity_category=CFG,
          native_min_value=1, native_max_value=120, native_step=1, native_unit_of_measurement=UnitOfTime.DAYS,
          mode=NumberMode.BOX, get=lambda c: (c.get("accl") or {}).get("days"), put=_put_accl("days")),
)


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    c: QuantaCoordinator = hass.data[DOMAIN][entry.entry_id]
    ents: list[NumberEntity] = [QNumber(c, d) for d in NUMBERS]
    for ch in range(CHANNELS):
        if c.cfg.get("jacks") and channel_in_use(c.cfg, ch):
            ents += [ChannelSetting(c, ch, "trim", "max", 0, 100), ChannelSetting(c, ch, "cal", "calibration", 80, 120)]
    add(ents)


class QNumber(QuantaEntity, NumberEntity):
    entity_description: NDesc

    def __init__(self, c, d: NDesc) -> None:
        super().__init__(c, d.key)
        self.entity_description = d

    @property
    def native_value(self):
        v = self.entity_description.get(self.coordinator.cfg)
        return None if v is None else v

    async def async_set_native_value(self, value: float) -> None:
        put = self.entity_description.put

        def mutate(cfg: dict) -> None:
            put(cfg, value)
            if self.entity_description.key == "intensity":
                _set_aqs(cfg, "intensity", int(value))

        try:
            await self.coordinator.async_patch_config(mutate)
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err


class ChannelSetting(QuantaEntity, NumberEntity):
    _attr_entity_category = CFG
    _attr_native_unit_of_measurement = PERCENTAGE
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    def __init__(self, c, ch: int, field: str, label: str, lo: int, hi: int) -> None:
        super().__init__(c, f"ch{ch}_{field}")
        self._ch, self._field, self._label = ch, field, label
        self._attr_native_min_value, self._attr_native_max_value = lo, hi
        self._attr_icon = "mdi:arrow-collapse-up" if field == "trim" else "mdi:tune-vertical"

    @property
    def name(self):
        return f"{self.coordinator.channel_name(self._ch)} {self._label}"

    def _k(self, cfg: dict) -> dict:
        return cfg["jacks"][self._ch >> 1]["ch"][self._ch & 1]

    @property
    def native_value(self):
        try:
            return self._k(self.coordinator.cfg).get(self._field)
        except (KeyError, IndexError, TypeError):
            return None

    async def async_set_native_value(self, value: float) -> None:
        try:
            await self.coordinator.async_patch_config(lambda cfg: self._k(cfg).__setitem__(self._field, int(value)))
        except QuantaError as err:
            raise HomeAssistantError(str(err)) from err
