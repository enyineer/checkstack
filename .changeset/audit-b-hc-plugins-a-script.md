---
"@checkstack/backend-api": minor
"@checkstack/healthcheck-script-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-backend": patch
---

A shell script the sandbox refuses to run fails its health check.

- The item reports that the script could not run, with the sandbox's reason. Before, it looked like a script that had finished, and a check without a rule on the exit code stayed healthy.
- What the sandbox could not enforce for script checks is written to the server or satellite log.
- Testing such a script in the editor shows the reason as an error.
- Plugin authors: the result of `defaultShellScriptRunner` has an `error` when the script never started.
