---
"@checkstack/pluginmanager-frontend": patch
---

Porcelain sweep and Plugins settings page redesign: installed plugins sit in a `SettingsSection` (the table drops its second panel surface), the install source form is a `SettingsSection`, and mobile cards are flat. "runtime" / "core" is a neutral bordered word (a kind, not a health state). Plugin events use the common `installEventStatusToKind` mapper through `StatusBadge` (succeeded up, failed down, started neutral, no spinner icon); the accent-stripe column and tinted error chips are gone. The local `eventDisplay.logic` and `PLUGIN_TONE_STYLES` are removed.
