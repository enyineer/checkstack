---
"@checkstack/healthcheck-script-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-frontend": patch
"@checkstack/ui": minor
---

Script health checks: the editor shows a script run the way a real run grades it.

- The collector script test (`testCollectorScript`) no longer reports a non-zero shell exit as an error. A non-zero exit is a completed run whose `exitCode` the rules grade, exactly like the real shell collector; only a script that cannot start or times out is an error. Regression tests cover exit 3 with the default `exitCode equals 0` rule, a spawn failure and a timeout.
- `testCollectorScript` accepts the full run context: `system.metadata` and `environment` (`{ id, name, fields }`), so `context.environment` and the `CHECKSTACK_ENV_*` / `CHECKSTACK_SYSTEM_*` variables can be tried in the editor. Additive, optional input fields.
- The health-check script test panel sends the item's shell `env`, `cwd`, `secretEnv` (placeholders or test overrides, never real secrets) and timeout (capped at 30 s), seeds a placeholder environment, and shows a verdict line (exit code, or the returned `success` and message, or why the run could not complete), a pickable **Result** section with the fields a real run records, the raw returned value, and stdout / stderr as separate sections, with one line explaining what fails a run versus what the rules grade.
- `ScriptTestPanel` takes `toEnvelope`, `outcomeNote` and `onPick` (pick mode), derives its collapsed badge from the envelope, and has an opaque surface.
- `healthcheckScriptContext` takes `secretEnv`: mapped secret names are typed on `process.env` and offered after `$`. The result type documents the verdict semantics.
- Starter templates can be named choices (`StarterTemplateChoice[]` per language): the first seeds an empty field and a **Start from a template** menu offers the rest while the script is empty or an unchanged starter. Health-check scripts ship **Return success**, **Fetch a URL and check JSON** and **Read a value** (TypeScript) and **Check an exit code**, **Fetch a URL** and **Read a value** (shell).
- The shell collector's `script` description no longer says "exit non-zero to fail the check"; it describes the `exitCode` metric and the default rule.
- `createCollectorScriptTestRenderer` takes `{ config, onPick? }`.
