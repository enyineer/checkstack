---
"@checkstack/test-utils-frontend": minor
"@checkstack/test-dom-setup": minor
"@checkstack/ui": patch
"@checkstack/frontend-api": patch
"@checkstack/scripts": minor
---

Add `renderPlugin` to `@checkstack/test-utils-frontend`: it mounts a frontend plugin's route, extension or any element with the app-shell providers (query client, router, API registry with mocked RPC clients, gate evaluation, `ConfirmProvider`, toasts, text resolver) and renders it as a persona (`adminPersona`, `userPersona`, `teamPersona`, `guestPersona`). `mockApi` supplies typed procedure mocks and `result.calls` records what the page called.

The DOM test setup moves to the new leaf package `@checkstack/test-dom-setup` so `@checkstack/ui` and `@checkstack/frontend-api` can keep using it without a dependency cycle; `@checkstack/test-utils-frontend/setup` still works.

The backend, frontend and common scaffold templates each ship one real test that uses the harness.
