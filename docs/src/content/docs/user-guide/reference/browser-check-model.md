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
7. In Checkstack, create a **Browser flow** check. The step editor opens with a drop zone: drop the JSON file on it, click **Choose a file**, or click **Paste recording** and paste the text. You can also click the drop zone and press `Ctrl+V` (`Cmd+V` on a Mac).

The Recorder format is documented at [developer.chrome.com/docs/devtools/recorder/reference](https://developer.chrome.com/docs/devtools/recorder/reference).

### Review the import

Nothing is added right away. A review sheet shows what the import made of the recording:

- **Bind a secret (required).** Every typed password or token-like value shows a row where you choose the stored secret that holds it and the name the steps read it by (`PASSWORD` by default). The **Add steps** button stays off until every row is bound. Choosing a secret writes `${{ env.PASSWORD }}` into the step and the matching entry into the check's **Secrets used by the steps**.
- **Steps.** The cleaned-up steps as sentences, in order.
- **Things to know.** Chrome steps that were skipped (for example `customStep`) and steps inside an iframe.
- **Add checks for the last page.** Tick the suggested checks (the URL the recording ended on, its title, the last element you waited for) you want to keep.
- **Your current steps.** When the check already has steps you choose between replacing them and adding the recording after them.

Click **Add steps** and the steps land in the editor. To bring in another recording later, use **Import recording** above the steps.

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

**Export as a Chrome recording** above the steps downloads or copies the check as Chrome Recorder JSON, so you can open it in Chrome (DevTools, Recorder, Import) to replay or re-record it. Steps Chrome cannot express (checks, saved values, screenshots, scripts) are left out, and the dialog lists them before you download. Fallback locators are exported as alternative selectors, and secrets are never written to the file.

## The step editor

Every step is a card with a sentence ("Click button 'Sign in'"), an icon for its type and, after a test, a badge with its result. Use the arrows on a card to move it, the menu to duplicate it, and the bin to delete it. Open a card to edit it. **Add step** opens a picker with every step type grouped as Navigate, Interact, Check, Data and Advanced.

### Element targets

A step that acts on an element shows a small form instead of selector text:

- **Find by** chooses how the element is found: role and name (the default and most robust), label, text, test ID or placeholder. CSS selector and XPath are marked advanced.
- **Match the whole text exactly** switches from a case-insensitive substring match to an exact one.
- **Narrow the match** picks the nth match or requires nested text.
- **Fallbacks** lists the other ways to find the same element in the order they are tried. Reorder them with the arrows, promote one with **Make first**, or add your own. The run reports when a fallback was needed.

### Check steps in Playwright syntax

A **Check** step has two views. **Form** edits the matcher (is visible, has the text, page URL is, and so on), the element and the expected value. **Playwright** shows the same check as one `expect(...)` line you can edit. The text is parsed, never run, and the two views always show the same step. When the line cannot be read, the field shows the column of the problem and keeps the last valid step.

### Script steps

A **Run a script** step opens the same code editor script checks use, with `page`, `expect`, `vars` and `secrets` typed for completion.

### Per-step timeout and retries

Open **Advanced** on a step to set its id, a display name, its own timeout and how often it is retried. The device, language, time zone and blocked domains of the whole check are in **Check settings** under **More options**.

### Test the steps

**Test steps** runs the check once with a screenshot for every step (nothing is saved). Each card then shows a badge: Passed, Failed or Skipped with the time it took. Click a badge to open that step:

- the screenshot with the matched element outlined,
- how many elements matched ("2 elements match"),
- why it failed (element not found, check failed, page did not load in time, script error),
- up to three locators the browser found instead, each with **Use suggested target**,
- the values the step saved.

**Run up to this step** (in the card menu and in that drawer) runs only the steps up to there.

### Pick an element on the page

There is no live browser. To fill a target from the real page, open the step and click **Pick on page**. Checkstack runs the steps before it and shows the screenshot of that page. Click an element to pick it; with a mouse, moving over the screenshot shows which element you would pick. On a touch screen, tap it. The best locator becomes the target and the other ways to find the element become its fallbacks. The list beside the screenshot lists every element with a search box, so it works with a keyboard too. The first step cannot pick, because no page is open yet.

### When this server has no browser

If the server (or the satellite you test from) cannot run browsers, a notice at the top of the editor says so, explains the `checkstack-browser` and `checkstack-satellite-browser` images and links to [Run browser checks](/checkstack/user-guide/guides/run-browser-checks/). You can still edit the steps, but **Test steps** is off and a scheduled run fails with the same message.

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

The steps field carries the schema hint `x-field-kind: "healthcheck-browser.steps"`, which tells the UI to show the step editor instead of a generic form. The JSON Schema for the model is non-recursive and is published through the API for GitOps validation and the AI tools.
