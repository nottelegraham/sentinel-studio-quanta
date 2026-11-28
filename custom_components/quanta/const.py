"""Constants for Sentinel Studio for Quanta."""
DOMAIN = "quanta"
CARD_VERSION = "0.3.10"
STATIC_URL = "/quanta_static"
CARD_FILE = "quanta-studio-card.js"

OUTPUTS = 4            # connectors on the controller box (labelled OUT 1-4 inside the firmware)
CHANNELS = OUTPUTS * 2  # each jack has a tip and a ring channel
SIDES = ("tip", "ring")
MAX_GROUPS = 8
MAX_POINTS = 16
MAX_PHOTOS = 12
FULL = 1000            # controller levels run 0-1000

# Same table as the controller's own page (FIXTURES / fixtureWatts / HELIX_W).
FIXTURES = {
    "none": {"label": "Nothing plugged in", "sides": 0},
    "altair_210": {"label": "Altair 210", "sides": 2, "watts": (150, 60), "names": ("Blue", "White")},
    "altair_100": {"label": "Altair 100", "sides": 2, "watts": (70, 30), "names": ("Blue", "White")},
    "atlas": {"label": "Atlas", "sides": 1, "watts": (240, 0)},
    "helix_ts": {"label": "Helix Tropic Sun", "sides": 1, "helix": True},
    "helix_rcd": {"label": "Helix Reef Crest Daylight", "sides": 1, "helix": True},
    "helix_mb": {"label": "Helix Meso Blue", "sides": 1, "helix": True},
    "other": {"label": "3rd-party equipment", "sides": 2},
}
HELIX_W = [38, 57, 74, 92, 111]

# Time zone choices offered by the controller's own Settings page.
TIMEZONES = {
    "EST5EDT,M3.2.0,M11.1.0": "US Eastern",
    "CST6CDT,M3.2.0,M11.1.0": "US Central",
    "MST7MDT,M3.2.0,M11.1.0": "US Mountain",
    "MST7": "Arizona",
    "PST8PDT,M3.2.0,M11.1.0": "US Pacific",
    "AKST9AKDT,M3.2.0,M11.1.0": "Alaska",
    "HST10": "Hawaii",
    "GMT0BST,M3.5.0/1,M10.5.0": "UK",
    "CET-1CEST,M3.5.0,M10.5.0/3": "Central Europe",
    "AEST-10AEDT,M10.1.0,M4.1.0/3": "Sydney",
    "UTC0": "UTC",
}

# Controller event log codes, worded as the controller's own page words them.
RESET_REASONS = {1: "power on", 3: "restart", 4: "after a crash", 5: "watchdog", 6: "watchdog",
                 7: "watchdog", 9: "low supply voltage"}
CLOCK_SOURCES = {1: "battery clock", 2: "the internet", 3: "a phone"}
MODES = {0: "schedule", 1: "manual", 2: "picture mode"}
EVENT_TYPES = {
    1: "started", 2: "power_restored", 3: "clock_set", 4: "mode_changed", 5: "settings_saved",
    6: "settings_recovered", 7: "cable_short", 8: "output_normal", 9: "firmware_updated",
    10: "wifi", 11: "clock_estimated", 12: "hardware_fault",
}


def event_text(e: dict) -> str:
    code, a, b = e.get("code"), e.get("a", 0), e.get("b", 0)
    if code == 1:
        return f"Started ({RESET_REASONS.get(a, 'restart')})"
    if code == 2:
        return f"Power was off for about {b} min"
    if code == 3:
        return f"Clock set from {CLOCK_SOURCES.get(a, '?')}"
    if code == 4:
        return f"Switched to {MODES.get(a, '?')}"
    if code == 5:
        return "Settings saved"
    if code == 6:
        return "A damaged settings copy was skipped; the backup copy was used"
    if code == 7:
        return f"Cable short on connector {(a >> 1) + 1}"
    if code == 8:
        return f"Connector {(a >> 1) + 1} back to normal"
    if code == 9:
        return "Firmware updated"
    if code == 10:
        return "Wi-Fi settings cleared with the button" if a == 2 else "Joined Wi-Fi"
    if code == 11:
        return "Battery clock had lost time; time estimated"
    if code == 12:
        return "Hardware check found a chip not responding"
    return f"Event {code}"


CHANNEL_STATUS = {
    "ok": "Connected",
    "no_load": "No light detected",
    "short": "Cable short",
    "unknown": "Checked at 10–90%",
    "unmonitored": "Not monitored",
    "idle": "Not in use",
}
