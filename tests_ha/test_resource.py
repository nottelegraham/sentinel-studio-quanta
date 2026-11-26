from homeassistant.setup import async_setup_component

_n = [100]
async def _urls(hass, ws):
    _n[0] += 1
    await ws.send_json({"id": _n[0], "type": "lovelace/resources"})
    r = await ws.receive_json()
    return [(x["url"], x["type"]) for x in r["result"]]

async def test_fresh(hass, hass_ws_client):
    assert await async_setup_component(hass, "lovelace", {})
    assert await async_setup_component(hass, "quanta", {})
    await hass.async_start(); await hass.async_block_till_done()
    assert await _urls(hass, await hass_ws_client(hass)) == [("/quanta_static/quanta-studio-card.js?v=0.3.7", "module")]

async def test_hand_added_and_stale_copy(hass, hass_ws_client):
    assert await async_setup_component(hass, "lovelace", {})
    ws = await hass_ws_client(hass)
    for i, (u, t) in enumerate([("/quanta_static/quanta-studio-card.js", "js"),
                                ("/local/quanta-studio-card.js?v=0.3.7", "module"),
                                ("/hacsfiles/other-card/other-card.js", "module")]):
        await ws.send_json({"id": i + 1, "type": "lovelace/resources/create", "res_type": t, "url": u})
        assert (await ws.receive_json())["success"]
    assert await async_setup_component(hass, "quanta", {})
    await hass.async_start(); await hass.async_block_till_done()
    got = await _urls(hass, ws)
    # ours is updated in place; the user's /local/ copy and other cards are untouched
    assert sorted(got) == sorted([("/quanta_static/quanta-studio-card.js?v=0.3.7", "module"),
                                  ("/local/quanta-studio-card.js?v=0.3.7", "module"),
                                  ("/hacsfiles/other-card/other-card.js", "module")]), got
    # restart again: nothing changes, no duplicates
    from custom_components.quanta.lovelace_resource import _ensure
    await _ensure(hass, "/quanta_static/quanta-studio-card.js", "/quanta_static/quanta-studio-card.js?v=0.3.7", ())
    assert len(await _urls(hass, ws)) == 3
