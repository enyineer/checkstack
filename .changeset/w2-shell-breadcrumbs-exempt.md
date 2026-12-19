---
"@checkstack/frontend": minor
---

The shell shows no breadcrumb row on routes outside the IA (`ia: { exempt }`: the sign-in flow and public pages), so the login page no longer shows the raw route id `auth.login`. A route without an `ia.label` never renders its route id as a crumb: the crumb is dropped and a dev-only console warning names the route.
