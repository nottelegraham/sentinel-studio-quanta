"""Config flow: enter the controller's address (quanta3.local or its IP)."""
from __future__ import annotations

import voluptuous as vol

from homeassistant.config_entries import ConfigFlow
from homeassistant.const import CONF_HOST
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import QuantaApi, QuantaError
from .const import DOMAIN


def unique_from_state(st: dict, host: str) -> str:
    sys = st.get("sys") or {}
    # The setup hotspot name carries the board's own suffix (Quanta-CC9E) and survives renames.
    return (sys.get("apName") or sys.get("mdns") or (st.get("cloud") or {}).get("id") or host).lower()


class QuantaConfigFlow(ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def _probe(self, host: str) -> tuple[QuantaApi, dict]:
        api = QuantaApi(async_get_clientsession(self.hass), host)
        st = await api.state()
        await api.config()
        if "ch" not in st or "groups" not in st:
            raise QuantaError("not a Quanta Controller")
        return api, st

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            try:
                api, st = await self._probe(user_input[CONF_HOST])
            except QuantaError:
                errors["base"] = "cannot_connect"
            else:
                await self.async_set_unique_id(unique_from_state(st, api.host))
                self._abort_if_unique_id_configured(updates={CONF_HOST: api.host})
                sys = st.get("sys") or {}
                title = (st.get("cloud") or {}).get("id") or sys.get("mdns") or api.host
                return self.async_create_entry(title=title, data={CONF_HOST: api.host})
        default = (user_input or {}).get(CONF_HOST, "quanta.local")
        return self.async_show_form(step_id="user",
                                    data_schema=vol.Schema({vol.Required(CONF_HOST, default=default): str}),
                                    errors=errors)

    async def async_step_reconfigure(self, user_input=None):
        entry = self._get_reconfigure_entry()
        errors = {}
        if user_input is not None:
            try:
                api, st = await self._probe(user_input[CONF_HOST])
            except QuantaError:
                errors["base"] = "cannot_connect"
            else:
                await self.async_set_unique_id(unique_from_state(st, api.host))
                self._abort_if_unique_id_mismatch(reason="wrong_controller")
                return self.async_update_reload_and_abort(entry, data_updates={CONF_HOST: api.host})
        return self.async_show_form(step_id="reconfigure", errors=errors, data_schema=vol.Schema(
            {vol.Required(CONF_HOST, default=entry.data.get(CONF_HOST, "")): str}))
