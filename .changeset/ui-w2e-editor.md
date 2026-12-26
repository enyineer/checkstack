---
"@checkstack/healthcheck-frontend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-push-frontend": minor
---

The health check editor is easier to start with. A new check says "Create health check", shows no warning before you did something, and a failed save names the empty field and puts the cursor in it. The name comes after the target it follows. A check that would test nothing asks for a check item before it is created; a check that only connects says so. "Test" opens the panel and runs at once. Pausing no longer asks. On a phone the settings come first, with a button that leads to each section.

"Test now" shows the same result as a saved run, also for a multi-step check whose step fails. The ping URL of a push check is shown once in the same dialog as every other secret.
