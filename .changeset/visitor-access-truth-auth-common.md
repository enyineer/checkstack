---
"@checkstack/auth-common": minor
---

Guest presets carry `extraRules` next to `capabilityIds`: "Published pages only" is exactly what a new instance opens (public dashboards without the systems), and every preset keeps published pages, public dashboards and wall screens open. `getCapabilities` returns `extraRules` for each guest preset.

New `describeRuleAccess` (what a set of access rules opens, by capability), `grantSameAccess` and `coverRulesWithCapabilities`.
