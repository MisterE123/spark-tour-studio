# Cloudflare panel states (plan CF9, CF10)

Pictures of every Cloudflare state and action of the publish panel, taken at 1280 x 800 from the harness
(`scripts/publish-panel-harness.html`) on the in-memory stand-in bridge, by:

    SPARK_TEST_BROWSER_CHANNEL=chrome node scripts/publish-panel-check.mjs

(`SPARK_PANEL_ONLY=cloudflare` runs only this part.) A name ending in `-end` is the same state scrolled to the
bottom of the panel. Names, addresses and accounts are invented; nothing contacts Cloudflare.

Red first: before the panel code, the Cloudflare part of the check failed at its first state
(`cf-01-tiles: shows "The tour gets a fast web address on Cloudflare's network"`); the connect, notice, guide,
setup, problem and management assertions were written in the same change and went green as the views were built.
