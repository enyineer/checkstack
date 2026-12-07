---
"@checkstack/ui": major
"@checkstack/frontend": minor
"@checkstack/about-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/command-frontend": patch
"@checkstack/api-docs-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/secrets-frontend": patch
---

Porcelain: remove the aurora layer and glass effects.

- The app shell renders on the plain `ground` colour with an opaque `surface` header (no ambient aurora blobs, glow grid, header shadow or backdrop blur).
- Page headers no longer render the aurora-gradient icon or the gradient hairline; `PageHeader` / `PageLayout` `icon` is now optional and ignored (`leading` still renders before the title).
- `TimeSeriesChart` draws a flat cobalt line over a 10% area tint and a muted p95 envelope; dashboard series use the categorical chart tokens only (no status hues), status colours use the Porcelain status tokens, and log levels map fatal/error to down, warn to degraded and the rest to muted.
- Backdrop blur is gone from the command palette, the code editor's popout button, the search dialog footer and the dependency map (opaque `bg-card` panels instead). Violet / purple / teal literals are replaced with cobalt `link` or muted tokens (dependency handles and legend, API docs schema references, metric exemplar markers). The About hero is a flat bordered panel.

BREAKING CHANGES:

- `AmbientBackground` is removed from `@checkstack/ui` (no replacement: render on `bg-background`).
- `PageHeader` no longer renders `icon`.
