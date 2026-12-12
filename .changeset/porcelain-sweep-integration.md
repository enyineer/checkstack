---
"@checkstack/integration-frontend": patch
---

Porcelain sweep and Integrations settings page redesign: providers sit in a `SettingsSection` as flat tiles (configurable providers show "Manage connections", the rest sit on the inset surface with "No connections"). Connection status renders as a `StatusBadge` (Untested neutral, Connected up, Failed down) and the documentation panel and mobile cards are flat, with sentence-case labels and no gradients, shadows, stripes or pills. `connectionToneStyles` is removed; `presentConnectionStatus` returns `status` instead of `tone`.
