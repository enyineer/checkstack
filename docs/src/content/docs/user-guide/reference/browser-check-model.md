---
title: "Browser check steps"
description: "Build a browser check from a Chrome DevTools Recorder export or by hand: step types, element locators, secrets, and the supported Playwright expect syntax."
---

A browser check drives a real browser through a list of steps (open a page, click, type, assert) and reports the result like any other health check. You create the steps in one of two ways: record them in Chrome and import the recording, or add them by hand in the step editor. Both produce the same plain JSON, so GitOps manifests, the REST API and the AI tools can read and write them too.

The step model lives in the `@checkstack/healthcheck-browser-common` package. It is pure TypeScript with no browser dependency, which is why the editor, the importer and the backend all share it.

## Record a check in Chrome

You do not need an extension. Chrome DevTools has a built-in Recorder.

1. Open your site in Chrome and press `F12` to open DevTools.
2. Open the **Recorder** panel. If you do not see it, open the three-dot menu in DevTools, then **More tools**, then **Recorder**.
3. Click **Create a new recording**, give it a name, and click **Start recording**.
4. Click through the flow you want to monitor (sign in, search, add to cart).
5. Click **End recording**.
6. Click **Export** and choose **JSON**. Save the file.
7. In Checkstack, create a browser check and drop the JSON file onto the step editor, or paste its contents into the import box.

The Recorder format is documented at [developer.chrome.com/docs/devtools/recorder/reference](https://developer.chrome.com/docs/devtools/recorder/reference).

### What the import cleans up

A raw recording is noisy: one event per keystroke, scrolls, hovers, a wait before every click. Checkstack turns it into the steps a person would write:

- Key presses and the final value change merge into one **fill** step. Enter, Tab and Escape stay as **press** steps.
- Scrolls, the final close event and incidental hovers are dropped. A hover that opens a menu before a click on a different element is kept.
- A wait for an element you click next becomes automatic waiting (every step waits for its element). Other waits stay as **waitFor** steps, and a wait for text becomes a **check** step.
- The most robust locator comes first: role and accessible name, then label, test id, placeholder, text, CSS and XPath. Every other selector Chrome recorded is kept as an ordered fallback.
- Chrome steps Checkstack cannot run (for example `customStep`) are skipped with a warning. Nothing in the file can make the import fail halfway.

> [!IMPORTANT]
> Passwords and token-like values are never imported. A fill into a password field, or a typed value that looks like an API key, JWT or hash, is imported with an empty value and marked as sensitive. You must bind it to a [secret](/checkstack/user-guide/reference/secret-encryption/) such as `${{ env.PASSWORD }}` before you can save the check (the check's `secretEnv` maps `PASSWORD` to a secret).

The import also suggests final-page checks (the URL the recording ended on, its title, and the last element you waited for). Suggestions are never added automatically; you pick the ones you want.

### Export back to Chrome

You can export a check to Chrome Recorder JSON to open it in Chrome again. Steps Chrome cannot express (checks, extracts, screenshots, scripts) are skipped with a warning.

## Steps

Every step has a stable `id` (a lowercase slug such as `login_submit`), an optional display `name`, an optional `timeoutMs` and an optional `retries` count (0 to 3). Later steps read earlier results as `${{ steps.<id>.<variable> }}`.

| Type | What it does | Main fields |
| --- | --- | --- |
| `goto` | Opens a URL | `url`, `waitUntil` |
| `click` | Clicks an element | `target`, `button` |
| `dblclick` | Double-clicks an element | `target` |
| `fill` | Types into a field | `target`, `value`, `sensitive` |
| `select` | Picks an option in a dropdown | `target`, `value`, `by` |
| `setChecked` | Checks or unchecks a box | `target`, `checked` |
| `press` | Presses a key | `key`, optional `target` |
| `hover` | Moves the mouse over an element (only when you need it) | `target` |
| `waitFor` | Waits for an element state | `target`, `state` |
| `check` | Asserts something about the page or an element | `matcher`, `target`, `expected`, `not` |
| `extract` | Saves text, a value, an attribute, a count, the URL or the title | `from`, `target`, `variable` |
| `screenshot` | Captures the viewport or an element | `fullPage`, `target` |
| `script` | Runs JavaScript with Playwright `page` and `expect` | `code` |

The browser waits for elements automatically, so you rarely need an explicit wait. A `check` step also retries until it passes or times out.

### Locators

A target finds an element with exactly one of these strategies, plus optional narrowing:

| Field | Meaning |
| --- | --- |
| `role` and `name` | ARIA role with its accessible name (the preferred way) |
| `label` | Form control label |
| `testId` | `data-testid` attribute |
| `placeholder` | Input placeholder |
| `text` | Visible text |
| `css`, `xpath` | Advanced selectors |
| `exact` | Match the name, label or text exactly instead of as a substring |
| `nth`, `hasText` | Pick the nth match (`-1` is the last), or require nested text |
| `fallbacks` | Ordered list of other locators tried when the primary one does not match |

When a fallback is used, the run records it as a warning metric, so you notice that the page changed before the check breaks.

### Secrets

Use a secret for anything sensitive, the same way script checks do: the check's `secretEnv` maps a name to a secret (`"PASSWORD": "${{ secrets.login_password }}"`), and steps read it as `${{ env.PASSWORD }}`. A `fill` step with `sensitive: true` only accepts such a reference; saving a literal value fails validation, and so does a reference to a name `secretEnv` does not list. Secret values are masked in every result text, and the fields that hold them are painted over in screenshots. See [Run browser checks](/checkstack/user-guide/guides/run-browser-checks/) for the images, container settings and egress rules.

## Playwright expect syntax

A **Check** step accepts a Playwright `expect` line. Checkstack parses the text (it is never executed) into the structured step, and the form and the text stay in sync in both directions.

```ts
expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
expect(page).toHaveURL(/dashboard/)
await expect(page.getByTestId('cart')).toHaveText('3 items', { timeout: 5000 })
```

Supported syntax:

| Part | Supported |
| --- | --- |
| Locators | `page.getByRole(role, { name, exact })`, `page.getByLabel(text, { exact })`, `page.getByText(text, { exact })`, `page.getByPlaceholder(text, { exact })`, `page.getByTestId(id)`, `page.locator(css)` |
| Narrowing | `.first()`, `.last()`, `.nth(n)`, `.filter({ hasText: '...' })` (filter first, then pick) |
| Element matchers | `toBeVisible`, `toBeHidden`, `toBeEnabled`, `toBeDisabled`, `toBeChecked`, `toHaveText`, `toContainText`, `toHaveValue`, `toHaveCount` |
| Page matchers | `toHaveURL`, `toHaveTitle` (string or `/regex/flags`) |
| Negation | `.not.` before the matcher |
| Options | `{ timeout: ms }` on any matcher |
| Wrapping | An optional leading `await` and trailing `;` |

Anything else is rejected with the line and column of the problem and a hint, for example template literals, function calls outside this list, comments, or more than one `expect` per check. Regular expressions are accepted for `toHaveURL`, `toHaveTitle`, `toHaveText`, `toContainText` and `toHaveValue`, but not inside locators; use a string with `exact: false` there.

### Patterns are checked for catastrophic backtracking

A regular expression such as `(a+)+$` can pin a CPU for minutes on a short text. Checkstack refuses a pattern with nested repeats, overlapping alternatives in a repeated group, two adjacent repeats of the same characters, or a back-reference, when you validate or test the check, and cuts every tested text to 10,000 characters. Rewrite the pattern without the nested repeat (`a+$` instead of `(a+)+$`).

## Script steps

A `script` step is the escape hatch for logic the structured steps cannot express. It runs inside the same sandboxed browser worker, with no access to the host, the same filtered network as the page and a time limit. The script receives `page`, `expect`, `vars` (earlier step variables) and `secrets` (only the secrets the check lists). Its console output is captured (secrets masked), and a returned value is available to later steps as `${{ steps.<id>.result }}`.

```ts
const count = await page.locator('.notification').count();
return count;
```

## Example configuration

This is the stored shape (what GitOps and the API use). Locators, fallbacks and the secret reference are all plain JSON:

```json
{
  "version": 1,
  "secretEnv": { "PASSWORD": "${{ secrets.login_password }}" },
  "steps": [
    { "id": "open_login", "type": "goto", "url": "https://app.example.com/login" },
    {
      "id": "fill_email",
      "type": "fill",
      "target": { "label": "Email address" },
      "value": "monitor@example.com"
    },
    {
      "id": "fill_password",
      "type": "fill",
      "target": { "label": "Password", "fallbacks": [{ "css": "#password" }] },
      "value": "${{ env.PASSWORD }}",
      "sensitive": true
    },
    {
      "id": "sign_in",
      "type": "click",
      "target": { "role": "button", "name": "Sign in", "exact": true }
    },
    {
      "id": "on_dashboard",
      "type": "check",
      "matcher": "toHaveURL",
      "expected": { "regex": "\\/dashboard" }
    },
    {
      "id": "welcome",
      "type": "check",
      "target": { "role": "heading", "name": "Welcome back" },
      "matcher": "toBeVisible"
    }
  ]
}
```

The steps field carries the schema hint `x-field-kind: "browserSteps"`, which tells the UI to show the step editor instead of a generic form. The JSON Schema for the model is non-recursive and is published through the API for GitOps validation and the AI tools.
