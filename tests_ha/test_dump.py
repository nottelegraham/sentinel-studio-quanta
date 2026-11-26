import json, os
from .test_integration import fake, setup  # noqa: F401


async def test_dump_card_data(hass, setup, hass_ws_client):
    """Writes the card's data reply for the visual harness (tests_js). Harmless otherwise."""
    hass.config.time_zone = "America/New_York"
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "quanta/data"})
    r = (await ws.receive_json())["result"]
    out = os.environ.get("QUANTA_DUMP")
    if out:
        with open(out, "w") as f:
            json.dump(r, f)
    assert r["state"]["fw"] == "P-2.0.3"
