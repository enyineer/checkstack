---
"@checkstack/theme-common": minor
"@checkstack/theme-backend": minor
"@checkstack/theme-frontend": minor
---

New per-user time zone preference for charts and timestamps ("Local time", "UTC" or an IANA zone), stored with the other interface preferences: `theme.getUiPreferences` returns `timeZone` and `theme.setUiPreferences` accepts it (additive; new nullable `time_zone` column on `user_theme_preference`). Settings > Personal > Appearance gets a Time zone section.
