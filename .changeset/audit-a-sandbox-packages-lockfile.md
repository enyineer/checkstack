---
"@checkstack/script-packages-backend": minor
"@checkstack/script-packages-common": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": patch
"@checkstack/satellite": patch
---

Scripts get exactly the package versions the server installed. When a package was needed in two versions, servers and satellites could use the wrong one for your scripts. They now install from the lockfile of the central server. An affected installation is resolved again once after the update, with the packages that are installed now. If you changed the allowed packages since then, click **Install now** instead; satellites get the correct versions after you update them.

- Packages with builds for other systems (`chokidar`, `esbuild`), prerelease versions and packages from your own npm registry can be installed.
- An installation that fails or is interrupted never leaves a half-filled package folder in use.
- A server or satellite that could not get its packages tries again by itself and keeps the packages of the last good installation, also after a restart.
- Packages with an old-style name (`JSONStream`) or a version with a build part no longer break the page.
