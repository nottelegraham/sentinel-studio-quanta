"""In-memory stand-in for a Quanta Controller, built from captured replies of quanta3 (firmware P-2.0.3)."""
import copy
import json
import pathlib
import time

from custom_components.quanta.api import QuantaError

F = pathlib.Path(__file__).parent / "fixtures"


class FakeController:
    def __init__(self, host="quanta3.local", session=None):
        self.host = host
        self.st = json.loads((F / "state.json").read_text())
        self.cfg = json.loads((F / "config.json").read_text())
        self.ev = [{"t": 1795551304, "code": 3, "a": 2, "b": 0}, {"t": 1795545541, "code": 1, "a": 1, "b": 0}]
        self.posts = []
        self.down = False

    def _chk(self):
        if self.down:
            raise QuantaError(f"Can't reach the controller at {self.host}")

    async def state(self):
        self._chk(); return copy.deepcopy(self.st)

    async def config(self):
        self._chk(); return copy.deepcopy(self.cfg)

    async def events(self):
        self._chk(); return copy.deepcopy(self.ev)

    async def save_config(self, cfg):
        self._chk(); self.posts.append(("/api/config", copy.deepcopy(cfg)))
        self.cfg = copy.deepcopy(cfg); self.st["cfgGen"] += 1
        self.ev.insert(0, {"t": int(time.time()), "code": 5, "a": 0, "b": 0})
        return copy.deepcopy(self.cfg)

    async def control(self, body):
        self._chk(); self.posts.append(("/api/control", copy.deepcopy(body)))
        if body.get("mode") == "auto":
            self.st.update(mode="auto", until=0, photo=-1, mins=0)
        elif body.get("mode") == "manual":
            self.st.update(mode="manual", until=int(time.time()) + body["minutes"] * 60, mins=body["minutes"], photo=-1)
            self.st["groups"] = list(body["lvl"])
        elif body.get("mode") == "photo":
            p = self.cfg["photos"][body["index"]]
            self.st.update(mode="photo", photo=body["index"], mins=30, until=int(time.time()) + 1800)
            self.st["groups"] = list(p["lvl"])
        return copy.deepcopy(self.st)

    async def ota(self, body):
        self._chk(); self.posts.append(("/api/ota", copy.deepcopy(body)))
        o = self.st["ota"]
        if "auto" in body: o["auto"] = body["auto"]
        if body.get("action") == "check": o.update(result="available", latest="P-2.1.0", notes="Fixes.")
        return {"ok": True}

    async def wifi(self, ssid, password):
        self.posts.append(("/api/wifi", {"ssid": ssid, "pass": password})); return {"ok": True}

    async def factory_reset(self):
        self.posts.append(("/api/factory-reset", {})); return {"ok": True}
