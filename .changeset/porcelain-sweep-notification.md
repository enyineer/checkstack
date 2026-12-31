---
"@checkstack/notification-frontend": patch
---

Porcelain sweep: the inbox, bell, channel cards and delivery attempts drop gradients, shadows, accent stripes and pills. Importance renders as a `StatusBadge` / `StatusGlyph` (critical -> down, warning -> degraded, info -> neutral word), subject status dots use `subjectStatusToKind`, delivery attempts use `deliveryAttemptToKind`, and the summary figures use `KpiValue`. The unread bell no longer pings.
