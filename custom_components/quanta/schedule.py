"""Schedule math, the same integer steps the controller uses (curveAt, acclFactor, channelLevel)."""
from __future__ import annotations

import re

from .const import FIXTURES, FULL, HELIX_W


def curve_at(points: list[list[int]], sec: int) -> int:
    """Level 0-1000 of a curve at a second of the day. Points are [minute, level]; the curve wraps midnight."""
    if not points:
        return 0
    if len(points) == 1:
        return int(points[0][1])
    t = sec % 86400
    a = len(points) - 1
    for i, p in enumerate(points):
        if p[0] * 60 <= t:
            a = i
    b = (a + 1) % len(points)
    ta, tb = points[a][0] * 60, points[b][0] * 60
    if tb <= ta:
        tb += 86400
    tt = t + 86400 if t < ta else t
    span = tb - ta
    f = int((tt - ta) * 1000 / span) if span else 0
    return int(points[a][1] + (points[b][1] - points[a][1]) * f / 1000)


def accl_factor(cfg: dict, epoch: int) -> int:
    a = cfg.get("accl") or {}
    if not a.get("on") or not a.get("days"):
        return 1000
    start, pct = int(a.get("start", 0)), int(a.get("startPct", 100))
    if epoch <= start:
        return pct * 10
    el, tot = epoch - start, int(a["days"]) * 86400
    if el >= tot:
        return 1000
    return int(pct * 10 + (1000 - pct * 10) * el / tot)


def group_intensity(cfg: dict, group: dict) -> int:
    if not cfg.get("expert") and cfg.get("aqs"):
        aqs = cfg["aqs"]
        aq = group.get("aq", 0)
        if 0 <= aq < len(aqs):
            return int(group.get("inten") or aqs[aq].get("intensity", 100))
    return int(group.get("inten") or cfg.get("intensity", 100))


def scheduled_group(cfg: dict, gi: int, sec: int, epoch: int, with_accl: bool = True) -> int:
    g = cfg["groups"][gi]
    v = int(curve_at(g.get("points", []), sec) * group_intensity(cfg, g) / 100)
    return int(v * accl_factor(cfg, epoch) / 1000) if with_accl else v


def channel_in_use(cfg: dict, ch: int) -> bool:
    jack = cfg["jacks"][ch >> 1]
    fx = jack.get("fixture", "none")
    if fx == "none":
        return False
    if fx == "other":
        return jack["ch"][ch & 1].get("group", -1) >= 0
    return (ch & 1) == 0 or FIXTURES.get(fx, {}).get("sides", 0) == 2


def channel_level(cfg: dict, group_levels: list[int], ch: int) -> int:
    if not channel_in_use(cfg, ch):
        return 0
    k = cfg["jacks"][ch >> 1]["ch"][ch & 1]
    g = k.get("group", -1)
    if g < 0 or g >= len(group_levels):
        return 0
    v = int(group_levels[g] * k.get("trim", 100) / 100)
    if not v:
        return 0
    v = max(v, int(cfg.get("floor", 0)) * 10)
    return min(FULL, v)


def side_watts(jack: dict, side: int) -> float:
    """Rated watts of one light on this channel, as the controller stores it (it fills these from its product table)."""
    w = jack.get("watts")
    if isinstance(w, list) and len(w) == 2 and (w[0] or w[1]):
        return float(w[side] or 0)
    fx = jack.get("fixture", "none")
    info = FIXTURES.get(fx, {})
    if info.get("helix"):
        return 0 if side else HELIX_W[min(max(int(jack.get("len", 0)), 0), len(HELIX_W) - 1)]
    if "watts" in info:
        return info["watts"][side]
    w = jack.get("watts") or [0, 0]
    return float(w[side] or 0)


def channel_watts(cfg: dict, ch: int, level: int) -> float:
    if not channel_in_use(cfg, ch):
        return 0.0
    jack = cfg["jacks"][ch >> 1]
    return level / FULL * side_watts(jack, ch & 1) * max(1, int(jack.get("count", 1)))


def day_stats(points: list[list[int]], intensity: int = 100) -> dict:
    """Lights-on minutes, full-power hours and peak, sampled every 5 minutes as the controller's Stats page does.
    Like that page, this is the curve itself: before the master dimmer and acclimation."""
    on = 0
    total = 0
    peak = 0
    for m in range(0, 1440, 5):
        v = curve_at(points, m * 60)
        if v > 0:
            on += 5
        total += v * 5
        peak = max(peak, v)
    return {"on_minutes": on, "full_power_hours": round(total / 1000 / 60, 1), "peak": peak}


def energy_per_day(cfg: dict, accl: int = 1000) -> float:
    """Wh a day from the schedule and rated watts (the controller's energyPerDay)."""
    wh = 0.0
    groups = cfg.get("groups") or []
    for ch in range(len(cfg.get("jacks") or []) * 2):
        if not channel_in_use(cfg, ch):
            continue
        jack = cfg["jacks"][ch >> 1]
        g = jack["ch"][ch & 1].get("group", -1)
        if g < 0 or g >= len(groups):
            continue
        inten = group_intensity(cfg, groups[g])
        s = 0
        for m in range(0, 1440, 5):
            lv = [int(curve_at(G.get("points", []), m * 60) * inten / 100 * accl / 1000) if i == g else 0
                  for i, G in enumerate(groups)]
            s += channel_level(cfg, lv, ch) * 5
        wh += s / 1000 / 60 * side_watts(jack, ch & 1) * max(1, int(jack.get("count", 1)))
    return wh


def channel_color(cfg: dict, ch: int) -> str:
    """What a hobbyist calls this channel: Blue/White on an Altair, Channel 1/2 on 3rd-party gear, '' for one-channel lights."""
    jacks = cfg.get("jacks") or []
    if (ch >> 1) >= len(jacks):
        return ""
    fx = jacks[ch >> 1].get("fixture", "none")
    names = FIXTURES.get(fx, {}).get("names")
    if names:
        return names[ch & 1]
    if fx == "other":
        return f"Channel {(ch & 1) + 1}"
    return ""


def jack_name(jack: dict, j: int) -> str:
    """The light's name; the controller's default "Output n" reads as "Connector n" (there are no inputs)."""
    name = (jack.get("name") or "").strip()
    return f"Connector {j + 1}" if not name or re.fullmatch(r"Output \d+", name) else name


def channel_label(cfg: dict, ch: int) -> str:
    jacks = cfg.get("jacks") or []
    name = jack_name(jacks[ch >> 1] if (ch >> 1) < len(jacks) else {}, ch >> 1)
    color = channel_color(cfg, ch)
    return f"{name} {color}".strip()


def set_jack_name(cfg: dict, j: int, name: str) -> None:
    """Rename a light. In Guided mode the controller rebuilds names from each aquarium's outNames, so set both."""
    cfg["jacks"][j]["name"] = name
    for aq in cfg.get("aqs") or []:
        outs, names = aq.get("outs") or [], aq.get("outNames")
        if j in outs and isinstance(names, list):
            k = outs.index(j)
            while len(names) <= k:
                names.append(None)
            names[k] = name
