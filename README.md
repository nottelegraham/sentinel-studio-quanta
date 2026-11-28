# Sentinel Studio for Quanta

Local control of a Quanta Lights controller from Home Assistant: a custom integration (`quanta`) plus the Sentinel Studio dashboard card. Home Assistant talks to the controller on your network; nothing goes through Quanta Cloud.

Not made by or affiliated with Quanta Lights. Tested against controller firmware P-2.0.3. The Quanta "Q" logo is used with Quanta Lights' permission.

[![Open your Home Assistant instance and open this repository in HACS.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=nottelegraham&repository=sentinel-studio-quanta&category=integration)

## Install

Needs Home Assistant 2024.12 or newer (the integration logo shows on 2026.3 and newer).

### HACS
1. Click the button above, or in HACS open the menu (⋮) → **Custom repositories**, add `https://github.com/nottelegraham/sentinel-studio-quanta`, type **Integration**.
2. Download **Sentinel Studio for Quanta**, then restart Home Assistant.
3. Settings → Devices & services → Add integration → **Sentinel Studio for Quanta**. Enter the controller's address, for example `quanta3.local` or its IP address (both are on the controller's Settings page under Wi-Fi).

### Manual
Copy `custom_components/quanta` into `/config/custom_components/`, restart, then add the integration as in step 3.

If the controller's address changes, use **Reconfigure** on the integration's entry.

## Add the card
Make a new dashboard (or view), set the view type to **Panel (single card)**, add a card, choose **Manual**, and paste:

```yaml
type: custom:quanta-studio-card
```

The integration serves the card and adds it to your dashboard resources itself (`/quanta_static/quanta-studio-card.js?v=…`). Don't add or edit that entry by hand. If the card shows "Custom element doesn't exist", hard-refresh the browser, or fully close and reopen the Home Assistant phone app.

With more than one controller, the card asks which one to show and remembers the choice (**Switch controller** in the header). To fix a card to one controller:

```yaml
type: custom:quanta-studio-card
controller: quanta3
```

## Icon

The integration adds a Quanta icon you can use anywhere Home Assistant takes an icon (dashboard sidebar icon, buttons, tiles): `sentinel-studio:quanta`. A glowing tile version is at `/quanta_static/quanta-icon.png`.

## The card
- **Setup Wizard**: a step-by-step assistant: clock, tanks, which light is on which connector (with Flash to find it), a schedule for each colour (keep your curve or describe a simple day), brightness and acclimation, behavior, and Seasons. It shows every change and sends nothing until you tap Send.
- **Now**: live level of every group, power, energy today, acclimation, master dimmer. Schedule / Manual / Picture in one control, with one-tap picture presets and Save current levels to add one; manual sliders send straight to the controller and hold for 30 minutes or 1 hour, then the schedule resumes by itself. Today's curves with where the lights are now, and every light's level, watts, dimming voltage and status.
- **Schedule**: drag-and-drop curve editor per schedule (up to 16 points, snapped to 5 minutes) plus an exact time/level table, name and colour, add or remove schedules (Expert mode), master dimmer, acclimation (start %, days, start date), and schedule checks.
- **Seasons**: seasonal lighting (below).
- **Lights**: connectors 1–4: what's plugged in, how many lights, Helix size, which schedule each colour uses, max %, calibration %, watts for 3rd-party gear, live status, Flash this light.
- **Health**: the controller's health checks, power and energy, schedule totals, controller details and recent events.
- **Settings**: picture presets (add, save the current levels, rename, set levels and run time of 30 min or 1 h, run, delete), time zone (with a one-tap match to Home Assistant's), set clock from Home Assistant, soft start, mode fade, lowest dim level, electricity price, Guided/Expert, firmware (server, automatic installs, check, install), backup download and restore, join a Wi-Fi network, erase all settings.

Changes to settings collect in a save bar; **Send to controller** saves the whole settings set the way the controller's own Save does. If the controller saved something else since you started (its own page, the phone app, another dashboard), the save is refused instead of overwriting it.

## Seasons
Seasonal lighting run by Home Assistant, the same as Sentinel Studio for ReeFi.
- Table: 24 dates, intensity 66–100 %, duration 78–100 %, editable by hand, filled from shortest-day values, or from a reef location (Florida Keys, Red Sea, Bonaire, Great Barrier Reef, Raja Ampat).
- Each day at 12:05 AM, Home Assistant interpolates today's values, squeezes every point toward midday (default 3:50 PM) by the duration %, scales levels by the intensity %, and saves to the controller only if something changed.
- Turning it on stores the controller's current schedule as the longest day. Per schedule: duration and intensity, duration only, or fixed.
- Schedule edits made anywhere while Seasons is on (this card, the controller's own page, an action) are kept as longest-day values.
- Actions: `quanta.seasonal_configure`, `quanta.seasonal_capture_base`, `quanta.seasonal_apply`. Settings live in Home Assistant's storage, not on the controller.

## Entities
- **Lights**: one per schedule (group). On, off or dimming holds that level for the Manual hold time (30 min or 1 h), then the controller goes back to its schedule.
- **Sensors**: mode, override end, power (rated watts), energy today and yesterday (from the controller), scheduled energy per day with cost per month, acclimation %, box temperature; per group: level and lights-on time; per light colour in use (for example "Outside Altairs Blue"): level, dimming voltage, status, sense current (off by default); diagnostics: Wi-Fi signal, IP, last start, starts, free memory, last power cut, last clock sync, battery clock offset.
- **Binary sensors**: clock problem, clock battery, dimming hardware, Quanta Cloud, soft start running, flashing, and a problem sensor per light colour (no light detected or cable short).
- **Selects**: lighting mode (Schedule, Manual, each picture), time zone, manual hold.
- **Numbers**: master dimmer, lowest dim level, soft start, mode fade, electricity price, acclimation start and days; per light colour max % and calibration %.
- **Switches**: acclimation, install firmware updates automatically, Expert interface (off by default).
- **Buttons**: resume schedule, set clock from Home Assistant, restart acclimation, check for firmware update, flash each light.
- **Update**: controller firmware, with install and progress.
- **Event**: controller log (started, power restored, clock set, mode changed, settings saved, cable short, firmware updated, Wi-Fi, …). Each new log entry is also fired as a `quanta_event` on the event bus for automations.

## Actions
`quanta.set_levels`, `quanta.picture_mode`, `quanta.resume_schedule`, `quanta.identify`, `quanta.sync_clock`, `quanta.set_schedule`, `quanta.set_acclimation`, `quanta.save_picture`, `quanta.delete_picture`, `quanta.set_group`, `quanta.set_output`, `quanta.save_config`, `quanta.firmware`, `quanta.set_wifi`, `quanta.seasonal_configure`, `quanta.seasonal_capture_base`, `quanta.seasonal_apply`, `quanta.factory_reset` (needs `confirm: true`), `quanta.backup` (saves to `/config/quanta/backups/` and returns the settings), `quanta.restore`.

Groups and pictures can be named or numbered from 1. Example:

```yaml
action: quanta.set_schedule
data:
  group: "My Reef: Blue"
  points:
    - {time: "08:30", level: 0}
    - {time: "10:30", level: 60}
    - {time: "19:30", level: 60}
    - {time: "21:30", level: 0}
```

## First test, in this order
1. **Setup**: walk through it and check the Review list matches what you expect before sending.
2. **Watch**: the Now tab should match the controller's own page (levels, watts, clock).
3. **Manual**: move one slider, then Resume schedule.
4. **One small save**: change the lowest dim level by 1 %, Send to controller, then open the controller's own Settings page and confirm it changed and nothing else did.

## Notes
- Power is level × the rated watts of the light picked for each connector, the same figure the controller's Stats page shows. It is not a measurement.
- Schedule totals (lights-on time, full-power hours, energy a day) use the controller's own method: the curve sampled every 5 minutes.
- Settings writes are serialized and always start from a fresh read of the controller's settings, so an entity change never undoes a change made elsewhere.

Protocol notes: [PROTOCOL.md](PROTOCOL.md).

Part of the TelegrahamTested Sentinel tools.

## License
[MIT](LICENSE). The Quanta "Q" logo belongs to Quanta Lights, is used with their permission, and is not covered by the MIT license.
