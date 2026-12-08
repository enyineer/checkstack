---
"@checkstack/satellite-frontend": patch
---

Porcelain sweep and Satellites settings page redesign: the fleet summary and the satellite table sit in one `SettingsSection` ("Fleet"), the summary tiles are flat `KpiValue` cards with status glyphs (online up, offline down only while a satellite is offline), and the status badge uses the common `satelliteStatusToKind` mapper. Status stripes, the blue capability pills and the gradient mobile cards are gone; capabilities are neutral hairline tags (dashed when unrecognised).
