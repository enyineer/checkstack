---
"@checkstack/catalog-common": minor
"@checkstack/incident-frontend": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/slo-frontend": minor
"@checkstack/dependency-frontend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/status-page-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/ui": patch
---

The per-system state badges (incident, anomaly, maintenance, health, SLO, dependency) now render the Porcelain `StatusBadge` (glyph plus word) driven by `StatusKind` instead of the icon-only `StatusIconChip`. `@checkstack/catalog-common` gains `systemBadgeOrderClass` so the most urgent badge stays leftmost. Grey status stripes are gone from incident and maintenance cards and rows, and the status page section headers and the announcements widget heading are sentence case. `StatusIconChip` is marked `@deprecated` (no in-repo consumers left).

Upgrade notes (not a breaking change to any package API):
- `getIncidentSeverityAccentClass` (incident-frontend), `getMaintenanceToneAccentClass` (maintenance-frontend), `resolveSectionTone` and `SectionTone` (catalog-frontend) are removed; `getBadgeTone` (dependency-frontend) is replaced by `getBadgeStatus`, which returns a `StatusKind` or `neutral`; `resolveHealthBadge` (healthcheck-frontend) returns `status: "degraded" | "down"` instead of `tone`.
