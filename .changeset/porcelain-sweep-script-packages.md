---
"@checkstack/script-packages-frontend": patch
---

Porcelain sweep and Script packages settings redesign: install state, vulnerability audit, allowed packages, advanced configuration and every sandbox policy card are `SettingsSection`s; the summary figures are `KpiValue`s with a status glyph (size over the warning threshold degraded, audit posture up / degraded / down). Status badges use the common mappers (`installStatusToKind`, `hostSyncStatusToKind`, `auditSeverityToKind`: critical down, high degraded, moderate and low neutral), so installing and syncing are neutral words instead of amber. Lists are flat hairline surfaces without gradients, shadows or accent stripes. The local tone helpers are replaced by `installStatusKind`, `satelliteSyncKind` and `auditPostureKind`.
