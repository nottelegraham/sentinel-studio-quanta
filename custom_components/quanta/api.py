"""Local HTTP client for a Quanta Controller (firmware P-2.x).

The controller serves a JSON API on port 80 with no login:
  GET  /api/state           live levels, clock, outputs, system, cloud, firmware
  GET  /api/config          full settings (groups, outputs, pictures, behaviour)
  POST /api/config          full settings; answers with the settings it kept
  GET  /api/events          recent event log
  POST /api/control         {"mode": "auto"} | {"mode": "manual", "lvl": [...], "minutes": 30|60}
                            | {"mode": "photo", "index": n} | {"identify": jack} | {"time": epoch}
  POST /api/ota             {"url": ...} | {"auto": bool} | {"url": ..., "action": "check"|"install"}
  POST /api/wifi            {"ssid": ..., "pass": ...}
  POST /api/factory-reset   {}
"""
from __future__ import annotations

import asyncio
from typing import Any

import aiohttp

TIMEOUT = aiohttp.ClientTimeout(total=10)


class QuantaError(Exception):
    """Raised when the controller can't be reached or answers badly."""


class QuantaApi:
    def __init__(self, session: aiohttp.ClientSession, host: str) -> None:
        self._session = session
        self.host = host.strip().removeprefix("http://").removeprefix("https://").rstrip("/")
        self._lock = asyncio.Lock()  # the controller is small: one request at a time

    @property
    def base(self) -> str:
        return f"http://{self.host}"

    async def _req(self, method: str, path: str, body: Any = None) -> Any:
        try:
            async with self._lock:
                async with self._session.request(method, self.base + path, json=body,
                                                 timeout=TIMEOUT) as resp:
                    text = await resp.text(errors="replace")
                    data: Any = None
                    if text.strip():
                        try:
                            data = await resp.json(content_type=None)
                        except ValueError:
                            data = None
                    if resp.status != 200:
                        msg = (data or {}).get("error") if isinstance(data, dict) else None
                        raise QuantaError(f"{path} returned HTTP {resp.status}" + (f": {msg}" if msg else ""))
                    return data
        except (aiohttp.ClientError, asyncio.TimeoutError) as err:
            raise QuantaError(f"Can't reach the controller at {self.host}: {err or type(err).__name__}") from err

    async def _json(self, method: str, path: str, body: Any = None, kind: type = dict) -> Any:
        data = await self._req(method, path, body)
        if not isinstance(data, kind):
            raise QuantaError(f"Unexpected reply from {path}")
        return data

    async def state(self) -> dict:
        return await self._json("GET", "/api/state")

    async def config(self) -> dict:
        return await self._json("GET", "/api/config")

    async def events(self) -> list:
        return await self._json("GET", "/api/events", kind=list)

    async def save_config(self, cfg: dict) -> dict:
        return await self._json("POST", "/api/config", cfg)

    async def control(self, body: dict) -> dict:
        """Returns the new state, as the controller's page uses it."""
        return await self._json("POST", "/api/control", body)

    async def ota(self, body: dict) -> Any:
        return await self._req("POST", "/api/ota", body)

    async def wifi(self, ssid: str, password: str) -> Any:
        return await self._req("POST", "/api/wifi", {"ssid": ssid, "pass": password})

    async def factory_reset(self) -> Any:
        return await self._req("POST", "/api/factory-reset", {})
