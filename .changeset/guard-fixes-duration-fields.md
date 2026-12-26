---
"@checkstack/healthcheck-browser-backend": patch
"@checkstack/healthcheck-browser-common": patch
"@checkstack/healthcheck-imap-backend": patch
"@checkstack/healthcheck-mail-roundtrip-backend": patch
"@checkstack/healthcheck-mqtt-backend": patch
"@checkstack/healthcheck-websocket-backend": patch
---

Time spans in the browser, IMAP, mail round-trip, MQTT and WebSocket check forms now use the shared duration field (a number with a unit picker and presets). The stored values and their units are unchanged, so existing checks keep working. The browser check drops two unused workspace dependencies, its test app titles are sentence case, and the recorder import reports "1 match" or "N matches" correctly.
