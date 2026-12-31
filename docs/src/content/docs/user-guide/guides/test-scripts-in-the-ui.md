---
title: "Test scripts in the editor"
description: "Run an automation script against an editable sample context, replay a real run, and try a health-check script with Test now, before you save."
---

An automation `run_script` / `run_shell` action has a built-in test panel beneath its script editor. It runs your script on the central server against an editable sample context and shows the return value, stdout, stderr, exit code, and duration, so you can iterate without saving and triggering the real thing.

A health-check script is tried differently: the health check editor has one test panel for the whole draft (**Test now**), and it runs the script with the real context of the system and environment you test as. See [Test a health-check script](#test-a-health-check-script).

## Run a script against a sample context

1. Open an automation and add (or edit) a **Run script (TypeScript)** or **Run shell script** action.
2. Write your script in the editor. Below it, the **Test script** panel shows an editable sample context (JSON) auto-seeded from the action's context shape.
3. Edit the sample JSON if you want different inputs, then click **Run**.
4. The result expands below: success or failure, return value, stdout / stderr, exit code (for shell), and how long it took.

For example, with this script and the seeded sample:

```ts
export default async function (context) {
  return { incident: context.trigger.payload.id, severity: context.trigger.payload.severity };
}
```

clicking **Run** returns the object built from your sample `trigger.payload`.

> [!NOTE]
> Tests run on the central server with the same sandbox and curated environment as the real action, so scripts cannot read server secrets. A real run on a satellite may differ slightly; the panel notes this.

## Test a health-check script

In the health check editor, pick the system and environment under **Test as** in the test panel and press **Test now** (`Ctrl`/`Cmd` + `Enter`). The script runs with that system's and environment's real context, so `context.environment.fields` and the `$CHECKSTACK_ENV_*` variables hold real values; there is no sample context to edit. A health-check script is graded differently from an automation action, and the panel shows it the way a real run records it:

- **Shell script:** a non-zero exit code is a completed run (**Check completed**); the check item's rules (by default **Exit code equals 0**) decide whether that is healthy.
- **TypeScript script:** the returned `success`, `message` and `value` are shown. Returning `success: false` (or throwing, or a script that does not compile) fails the run with your message: the panel shows **Inline script failed: `<your message>`** and the verdict **Failed**, exactly as a real run records it.
- **Could not complete:** a script that cannot start or runs past its timeout fails the run before any rule is checked. The panel shows **Could not run** with the reason.

The result lists the fields a real run records (`exitCode`, `success`, `message`, `value`, `executionTimeMs`, `timedOut`); stdout and stderr are separate sections. Pick a value to add a rule on it. The item's environment variables, working directory and secret environment variables are applied as in a real run.

For example, this shell script:

```bash
echo "disk usage 91%"
exit 3
```

shows **Check completed** with `exitCode: 3` and `success: false`. With the default rule the panel grades it as failing, as a real run would be; change the rule to **Exit code is less than 4** and the same sample passes, without running it again.

## See type errors before you save

Inline `Run script (TypeScript)` actions are type-checked live against their
`context` types, and any error shows up as a red badge on the action's card in
the visual editor (and in the definition issue list) - not just as a squiggle
inside the open editor. This runs for every script action in the automation,
including the ones whose cards are collapsed, so a broken script you are not
currently looking at is still flagged.

This matters most when you change a trigger. With a single trigger,
`context.trigger.payload.id` reads directly; add a second trigger with a
different payload and that access is no longer valid for every variant, so you
must narrow first:

```ts
export default async function (context) {
  if (context.trigger.id === "incident_created") {
    // context.trigger.payload is narrowed to the incident.created shape here.
    return { incident: context.trigger.payload.id };
  }
  return {};
}
```

Without the narrowing, the card shows a type-error badge the moment the second
trigger is added - so the break surfaces in the editor instead of silently
reading `undefined` at run time.

> [!NOTE]
> This check runs in your browser for the automation you are editing. Scripts
> in other automations, or definitions authored directly in YAML, are not
> type-checked here.

## Map secrets to environment variables

A **Run script (TypeScript)** / **Run shell script** action can expose secrets to the script as environment variables through its **secret → env mapping**. Each row maps an environment-variable name to a secret. The secret field is a **searchable dropdown**: start typing to filter the secret names from your backend, then pick one with the mouse or arrow keys plus Enter. You can also free-type a name that does not exist yet (a secret you plan to create later) - it still saves. Checkstack stores each entry as a `${{ secrets.NAME }}` template behind the scenes, so you only ever deal with the bare name in the editor. You can also author the mapping by name in YAML (`secretEnv: { API_TOKEN: jira_token }`).

> [!NOTE]
> If a row references a secret name that your backend does not currently have, the row shows a non-blocking warning ("No secret named X - it may have been deleted or renamed"). This is a hint, not a block: the secret might be created later, or the list might be momentarily stale, so the action still saves.

Once a mapping is declared, the environment-variable names autocomplete in the **Run script (TypeScript)** editor under `process.env.` and are typed as `string`, so reading them is type-checked:

```ts
export default async function () {
  // `API_TOKEN` (declared in the secret -> env mapping) autocompletes here.
  return { hasToken: process.env.API_TOKEN.length > 0 };
}
```

When you test a script that has a mapping, the test panel **never** resolves your real secret values. Instead:

1. By default, each mapped env var is injected as a named placeholder - `process.env.API_TOKEN === "__SECRET_jira_token__"` - so your script's code paths that read the variable still run.
2. For a more realistic run, fill in a **Secret test overrides** value for any referenced secret. The panel shows one optional input per distinct secret name. Whatever you type is a test value only: it is masked out of the captured output and is never sent as, or compared against, your real secret.

```ts
export default async function () {
  // Defined in the test even with no override (placeholder value).
  return { hasToken: Boolean(process.env.API_TOKEN) };
}
```

## Load context from a real run

The sample context starts from the editor's **Example data** (the latest run by default), so you rarely edit JSON by hand. To replay one particular run:

1. In the sample context header, open the example data dropdown. It is the same choice as **Example data** above the triggers, so changing it here changes it for every test tool in the editor.
2. Pick a recent run. Its trigger payload and artifacts populate the sample context. Pick **Made-up example** for values built from the trigger's fields instead.
3. Click **Run** to replay your script against that run's data.

You can also start from the run: **Edit automation** on a run's page opens the editor with that run already selected.

Fields that look like secrets (a key named like `token`, `password` or `apiKey`) are shown as `[redacted]`, the same as in every other test tool. If your script needs such a value, type a test value into the sample context. Picking other example data replaces your edits to the sample context. If a run has already finished, its variables and loop values are no longer stored: the trigger and artifacts are still reconstructed, `var` is empty, and the panel says so. If the run itself is no longer stored, the editor says so and the sample falls back to the schema example.

## Test scripts that import npm packages

If your script imports an [allowlisted npm package](/checkstack/user-guide/guides/manage-script-packages/), the test resolves it the same way the real run does, so testing matches runtime. If the package set has not finished syncing on the server, the test reports a clear "npm packages not ready" error rather than running against a stale set.
