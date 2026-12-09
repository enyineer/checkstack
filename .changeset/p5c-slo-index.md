---
"@checkstack/slo-common": minor
"@checkstack/slo-frontend": minor
"@checkstack/slo-backend": minor
---

One SLOs index at `/slos` merges the overview and the management page, with a breaching count on the landing page.

BREAKING CHANGES:

- `@checkstack/slo-common`: `sloRoutes.routes.config` and `sloRoutes.routes.configDetail` are removed (use `sloRoutes.routes.overview` and `detail`).
- The `slo.config` route is removed. `/slo`, `/slo/config` and `/slos/config` redirect to `/slos`; create with `/slos?action=create`.
