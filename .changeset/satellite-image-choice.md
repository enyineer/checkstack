---
"@checkstack/satellite-frontend": minor
---

The Add satellite dialog now asks which image to run: **Standard** or **With browser** (for Browser checks, a larger image). The generated deploy command, including the seccomp extraction line, switches between `checkstack-satellite` and `checkstack-satellite-browser`, with a link to the new Container images docs page. The command is built by one tested function.
