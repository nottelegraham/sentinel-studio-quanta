# Quanta Controller local API (firmware P-2.0.3)

Read from the controller's own web page (`http://<name>.local/`), which is one HTML file whose script calls a JSON API on port 80. No login.

| Method | Path | Body | Reply |
|---|---|---|---|
| GET | `/api/state` | | live state (below) |
| GET | `/api/config` | | full settings |
| POST | `/api/config` | full settings | the settings the controller kept |
| GET | `/api/events` | | `[{t, code, a, b}]`, newest first |
| POST | `/api/control` | see below | new state |
| POST | `/api/ota` | `{url}` / `{auto}` / `{url, action: "check"\|"install"}` | |
| POST | `/api/wifi` | `{ssid, pass}` | controller restarts to join |
| POST | `/api/factory-reset` | `{}` | |
| GET | `/api/backup` | | settings file download |
| GET | `/wifi`, `/update` | | the controller's own Wi-Fi and .bin upload pages |

## Control
- `{"mode": "auto"}`: back to the schedule.
- `{"mode": "manual", "lvl": [g0, g1, …], "minutes": 30|60}`: levels 0–1000 per group. Anything over 30 minutes runs 60.
- `{"mode": "photo", "index": n}`: picture preset n for its `minutes`.
- `{"identify": j}`: flashes connector j+1 (j = 0–3) for 6 seconds.
- `{"time": epoch}`: sets the clock.

## State
`fw`, `cfgGen` (increments on every settings save), `time {epoch, valid, source, sec (second of the local day), tz, lastSync, rtcOk, lastNtp, battWarn, rtcEpoch, rtcDiff}`, `mode` (`auto`/`manual`/`photo`), `until`, `photo`, `mins`, `ramping`, `identify`, `monZero`, `accl` (acclimation factor 0–1000), `groups` (live level per group, 0–1000), `ch[8]` (two channels per connector, connector 1 first: `{lvl, mv, amp, status, ua}`; status `ok`/`no_load`/`short`/`unknown`/`unmonitored`/`idle`), `sys {online, uptime, heap, boots, reset, outageStart, outageEnd, tempC, dacOk, adcOk, outMode, wifi, mdns, ssid, rssi, ip, ap, apName, todayWh, yesterdayWh}`, `cloud {id, configured, ok, err, age}`, `ota {url, auto, running, result, message, latest, notes, checkedAt, busy, phase, percent}`.

## Settings
- `groups[≤8]`: `{name, color (0–11), aq, role, points: [[minute, level 0–1000], … ≤16]}`. The curve is linear between points and wraps from the last point through midnight to the first.
- `jacks[4]` (the four connectors; the firmware calls them OUT 1–4): `{fixture, count (1–8), name, watts [tip, ring], len (Helix size), aq, ch: [{group (-1 off), trim (max %), cal (80–120 %)} ×2]}`. Fixtures: `none`, `altair_210`, `altair_100`, `atlas`, `helix_ts`, `helix_rcd`, `helix_mb`, `other`.
- `photos[≤12]`: `{name, minutes, aq, lvl: [per group 0–1000]}`.
- `intensity` (master dimmer %), `floor` (lowest dim %), `rampSec`, `fadeSec`, `accl {on, startPct, days, start}`, `tz` (POSIX), `expert`, `costMils` ($/kWh × 1000), plus Guided-mode fields (`setup`, `aqs`, `tank`, `spectrum`, `off`, `intenIn`, `intenMB`, `sel`).

Level now = `trunc(trunc(curve × intensity / 100) × accl / 1000)`; a channel = `trunc(group × trim / 100)`, raised to `floor × 10` if above 0, capped at 1000.

## Event codes
1 started (a: 1 power on, 3 restart, 4 crash, 5–7 watchdog, 9 low voltage) · 2 power was off for b min · 3 clock set (a: 1 battery clock, 2 internet, 3 phone) · 4 mode (a: 0 schedule, 1 manual, 2 picture) · 5 settings saved · 6 damaged settings copy skipped · 7 cable short (a: channel) · 8 output back to normal · 9 firmware updated · 10 Wi-Fi (a: 2 cleared with the button, else joined) · 11 battery clock lost time · 12 hardware chip not responding.
