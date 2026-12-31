---
"@checkstack/frontend": patch
"@checkstack/announcement-frontend": patch
"@checkstack/dev-server": patch
"@checkstack/frontend-api": patch
"@checkstack/ui": patch
"@checkstack/scripts": patch
"@checkstack/test-utils-backend": patch
---

Fix the command palette (and any other shell chrome) losing its state right after page load. The shell mounted before the auth plugin replaced the placeholder AccessApi, and that swap remounts everything below `PlaceholderApiBoundary`, so a palette opened in that window closed itself. The shell now mounts only behind `AccessApiReady`, once the swap has happened. This also removes the vite pin: vite is back on `^8.4.0` (the pin was a workaround; vite 8.4's chunk timing only made the race frequent). The SSH test helper now trims command output like the production SSH client, so collectors parse the same output in integration tests as in a real run.
