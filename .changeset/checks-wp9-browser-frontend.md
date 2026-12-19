---
"@checkstack/healthcheck-browser-frontend": minor
---

New browser check editor. The `browserSteps` field renders as step cards instead of a JSON editor: an empty state that explains how to record a flow in Chrome (DevTools Recorder, export JSON) with a drop zone and a paste box, an import review sheet (cleaned steps as sentences, required secret binding for typed passwords, suggested final-page checks), cards with sentences, icons and last-test badges, a step picker grouped as Navigate, Interact, Check, Data and Advanced, an element target form with an ordered fallback chain, a Check step that switches between a form and one Playwright `expect` line, a script step in the code editor, per-step timeout and retries, Export as a Chrome recording, a test drawer per step (screenshot with the element outlined, match count, failure class, Use suggested target) and an element picker that turns a click on a test screenshot into a locator. It explains when the server has no browser.

Secrets are picked with the shared secret picker (create one inline, with the owning team when needed), and the editor blocks Save while a step references a later step or uses a secret nothing binds. The form follows the platform's form layout rules.
