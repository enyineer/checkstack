---
"@checkstack/about-frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/cache-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/navigation-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/outbound-proxy-frontend": patch
"@checkstack/pluginmanager-frontend": patch
"@checkstack/queue-frontend": patch
"@checkstack/satellite-frontend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/settings-frontend": patch
"@checkstack/storage-frontend": patch
"@checkstack/theme-frontend": patch
"@checkstack/tips-frontend": patch
"@checkstack/usage-reporting-frontend": patch
---

Adopt the shared `@checkstack/ui` components in place of hand-rolled equivalents (IconButton, Button, BackLink, Subheading, Panel, FormError, Spinner, QueryErrorState, ListboxOption, FactList, Disclosure, SegmentedControl, OptionCardGroup, RadioGroup, CodeBlock, CopyableValue, Table, DateTimeText), so these screens match the rest of the app. Announcement "created" times now follow the configured time zone. The theme and density pickers are toggle button groups (`aria-pressed`) instead of radio groups.
