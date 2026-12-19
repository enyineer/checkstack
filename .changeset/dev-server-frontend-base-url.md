---
"@checkstack/dev-server": patch
"@checkstack/test-utils-frontend": patch
---

`checkstack-dev` sets `BASE_URL` to the frontend's origin when it serves a frontend, so a custom `--frontend-port` is accepted by CORS and the auth trusted origin (it was the backend origin, and the app could not reach its backend). The Playwright `test` from `@checkstack/test-utils-frontend/playwright` signs a context in as a dev persona only when `persona` is set; unset, the dev server's own persona applies and real sign-in flows are untouched.
