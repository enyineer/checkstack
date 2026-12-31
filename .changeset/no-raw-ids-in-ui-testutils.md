---
"@checkstack/test-utils-frontend": minor
---

Add the E2E id-leak guard. The Playwright `test` now runs an automatic `idLeakScan` fixture after every test that scans each open page's visible text and `title`/`aria-label`/`placeholder` attributes for UUIDs and fails the test with the id and element path. Elements inside `[data-id-display]` (`IdText`, `CopyableValue`) are exempt, and `test.use({ idLeakGuard: false })` opts a spec out. `findIdLeaks`, `findUuids` and `describeIdLeaks` are exported for specs that want to assert directly.
