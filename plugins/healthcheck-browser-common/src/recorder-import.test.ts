import { describe, expect, it } from "bun:test";

import { exportChromeRecording } from "./recorder-export";
import { importChromeRecording, type RecorderImportResult } from "./recorder-import";
import { describeStep } from "./sentence";
import { browserStepSchema, browserStepsConfigSchema, type BrowserStep } from "./steps";

// Fixtures follow the published Chrome DevTools Recorder export format
// (https://developer.chrome.com/docs/devtools/recorder/reference). They are
// hand-built to match real exports: per-keystroke keyDown/keyUp pairs, a
// trailing `change`, `assertedEvents`, aria/xpath/pierce/text selector arrays.
const fixtureDir = new URL("./__fixtures__/", import.meta.url);

async function fixture({ name }: { name: string }): Promise<string> {
  return Bun.file(new URL(name, fixtureDir)).text();
}

function ok(result: RecorderImportResult) {
  if (!result.ok) throw new Error(result.error);
  return result;
}

async function importFixture({ name }: { name: string }) {
  return ok(importChromeRecording({ input: await fixture({ name }) }));
}

function steps(args: { steps: BrowserStep[] }): string[] {
  return args.steps.map((step) => describeStep({ step }));
}

describe("import: login recording", () => {
  it("collapses 74 recorded steps into the meaningful ones", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    expect(result.title).toBe("Sign in and open the dashboard");
    expect(result.viewport).toEqual({ width: 1280, height: 720 });
    expect(steps(result)).toEqual([
      "Go to https://app.example.com/login",
      "Type 'alice@example.com' into field labeled 'Email address'",
      "Type a secret value into field labeled 'Password'",
      "Click button 'Sign in'",
      "Wait for heading 'Welcome back' to be visible",
    ]);
    expect(result.stats.recorderSteps).toBe(74);
    expect(result.stats.importedSteps).toBe(5);
    expect(result.stats.dropped.scroll).toBe(1);
    expect(result.stats.dropped.focusClicks).toBe(2);
    expect(result.stats.dropped.keystrokes).toBeGreaterThan(20);
  });

  it("puts the best locator first and keeps the rest as ordered fallbacks", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    const signIn = result.steps.find((s) => s.id === "click_sign_in");
    expect(signIn?.type).toBe("click");
    if (signIn?.type !== "click") return;
    expect(signIn.target).toEqual({
      role: "button",
      name: "Sign in",
      exact: true,
      fallbacks: [
        { text: "Sign in" },
        { css: "#login-form > button" },
        { xpath: '//*[@id="login-form"]/button' },
      ],
    });
  });

  it("uses the label for a field recorded with a role-less aria selector", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    const email = result.steps.find((s) => s.id === "fill_email_address");
    expect(email?.type === "fill" && email.target).toEqual({
      label: "Email address",
      fallbacks: [
        { css: "#email" },
        { xpath: '//*[@id="email"]' },
      ],
    });
  });

  it("never imports the typed password: marks it sensitive and lists it", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    expect(result.needsSecret).toEqual([
      { stepId: "fill_password", reason: "password-field", valueLength: 14 },
    ]);
    const password = result.steps.find((s) => s.id === "fill_password");
    expect(password).toMatchObject({ type: "fill", value: "", sensitive: true });
    expect(JSON.stringify(result)).not.toContain("hunter2");
    // Saving is blocked until a secret is bound.
    expect(browserStepSchema.safeParse(password).success).toBe(false);
    const bound = { ...password, value: "${{ secrets.APP_PASSWORD }}" };
    expect(browserStepSchema.safeParse(bound).success).toBe(true);
  });

  it("produces a valid config once the secret is bound", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    const bound = result.steps.map((step) =>
      step.type === "fill" && step.sensitive
        ? { ...step, value: "${{ secrets.APP_PASSWORD }}" }
        : step,
    );
    expect(browserStepsConfigSchema.safeParse({ steps: bound }).success).toBe(true);
  });

  it("suggests final-page assertions without adding them", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    expect(result.suggestedAssertions.map((s) => s.step.matcher)).toEqual([
      "toHaveURL",
      "toHaveTitle",
      "toBeVisible",
    ]);
    const [url, title, visible] = result.suggestedAssertions;
    expect(url.step.expected).toEqual({ regex: "\\/dashboard" });
    expect(title.step.expected).toEqual({ regex: "Dashboard - Example" });
    expect(visible.step.target).toMatchObject({ role: "heading", name: "Welcome back" });
    // ids are unique and not already used by an imported step
    const ids = new Set([...result.steps.map((s) => s.id), ...result.suggestedAssertions.map((s) => s.id)]);
    expect(ids.size).toBe(result.steps.length + result.suggestedAssertions.length);
    for (const suggestion of result.suggestedAssertions) {
      expect(browserStepSchema.safeParse(suggestion.step).success).toBe(true);
    }
  });

  it("emits only valid, uniquely identified steps", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    for (const step of result.steps) {
      if (step.type === "fill" && step.sensitive) continue;
      expect(browserStepSchema.safeParse(step).success).toBe(true);
    }
  });
});

describe("import: search recording", () => {
  it("merges typing into fill, keeps Enter, drops editing keys and incidental hover", async () => {
    const result = await importFixture({ name: "recorder-search.json" });
    expect(result.viewport).toEqual({ width: 390, height: 844, isMobile: true });
    expect(steps(result)).toEqual([
      "Go to https://shop.example.com/",
      "Hover over button 'Products'",
      "Click link 'Laptops'",
      "Type 'ultrabook' into searchbox 'Search'",
      "Press Enter",
      "Check that heading 'Search results' contains text 'Search results'",
      "Double-click element matching '#grid > div:nth-of-type(1) img'",
      "Run a script",
    ]);
    expect(result.stats.dropped.hover).toBe(1);
    expect(result.stats.dropped.waits).toBe(1);
    expect(result.stats.dropped.scroll).toBe(2);
  });

  it("keeps a hover that reveals a menu but drops the auto-waited wait", async () => {
    const result = await importFixture({ name: "recorder-search.json" });
    expect(result.steps.some((s) => s.type === "hover")).toBe(true);
    expect(result.steps.some((s) => s.type === "waitFor")).toBe(false);
  });

  it("turns waitForExpression into a reviewed script step with a warning", async () => {
    const result = await importFixture({ name: "recorder-search.json" });
    const script = result.steps.find((s) => s.type === "script");
    expect(script?.type === "script" && script.code).toBe(
      'await page.waitForFunction("document.querySelectorAll(\'.spinner\').length === 0");',
    );
    expect(result.warnings.some((w) => w.recorderType === "waitForExpression")).toBe(true);
  });

  it("maps a waitForElement with innerText to a check", async () => {
    const result = await importFixture({ name: "recorder-search.json" });
    const check = result.steps.find((s) => s.type === "check");
    expect(check).toMatchObject({
      matcher: "toContainText",
      expected: "Search results",
      target: { role: "heading", name: "Search results" },
    });
  });
});

describe("import: tolerant of odd recordings", () => {
  it("turns unknown step types, iframes and bad URLs into warnings, not crashes", async () => {
    const result = await importFixture({ name: "recorder-api-key.json" });
    const messages = result.warnings.map((w) => w.message).join("\n");
    expect(messages).toContain('Unsupported Recorder step type "customStep"');
    expect(messages).toContain('"emulateNetworkConditions"');
    expect(messages).toContain("iframe");
    expect(messages).toContain("chrome://settings");
    expect(result.stats.dropped.other).toBe(3);
  });

  it("flags a token-like value typed into an ordinary field", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            {
              type: "change",
              value: "sk_example_NOT_A_REAL_KEY_00000",
              selectors: [["#notes"]],
            },
            { type: "change", value: "just some notes", selectors: [["#notes2"]] },
          ],
        },
      }),
    );
    expect(result.needsSecret).toEqual([
      { stepId: "fill_notes", reason: "token-like-value", valueLength: 32 },
    ]);
    expect(result.steps[1]).toMatchObject({ type: "fill", value: "just some notes" });
  });

  it("detects password inputs from the css selector too", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "change", value: "abc", selectors: [["input[type=\"password\"]"]] },
          ],
        },
      }),
    );
    expect(result.needsSecret).toHaveLength(1);
  });

  it("maps test ids, pierce, xpath, text and nested css paths", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            {
              type: "click",
              selectors: [
                ["xpath//html/body/button"],
                ["pierce/#go"],
                ["[data-testid=\"go-button\"]"],
                ["text/Go"],
                ["#host", ".inner"],
              ],
            },
          ],
        },
      }),
    );
    expect(result.steps[0]).toMatchObject({
      type: "click",
      target: {
        testId: "go-button",
        fallbacks: [
          { text: "Go" },
          { css: "#go" },
          { css: "#host .inner" },
          { xpath: "/html/body/button" },
        ],
      },
    });
  });

  it("warns when a nested path cannot be expressed", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "click", selectors: [["#a", "aria/Inner[role=\"button\"]"], ["#b"]] },
          ],
        },
      }),
    );
    expect(result.warnings.some((w) => w.message.includes("nested"))).toBe(true);
    expect(result.steps[0]).toMatchObject({ target: { css: "#b" } });
  });

  it("maps right/middle click, double click and step timeouts", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "click", button: "secondary", selectors: [["#a"]], timeout: 5000 },
            { type: "click", button: "auxiliary", selectors: [["#b"]] },
            { type: "doubleClick", selectors: [["#c"]], timeout: 10 },
          ],
        },
      }),
    );
    expect(result.steps[0]).toMatchObject({ button: "right", timeoutMs: 5000 });
    expect(result.steps[1]).toMatchObject({ button: "middle" });
    expect(result.steps[2]).toMatchObject({ type: "dblclick", timeoutMs: 100 });
  });

  it("converts waits: gone, attached and unmatched", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "waitForElement", selectors: [["#spinner"]], operator: "==", count: 0 },
            { type: "waitForElement", selectors: [["#x"]], visible: false },
            { type: "waitForElement", selectors: [["#y"]], count: 3, operator: ">=", attributes: { a: "b" } },
            { type: "waitForElement", selectors: [["#z"]], properties: { value: "42" } },
          ],
        },
      }),
    );
    expect(result.steps.map((s) => s.type === "waitFor" && s.state)).toEqual([
      "detached",
      "attached",
      "visible",
      false,
    ]);
    expect(result.steps[3]).toMatchObject({ type: "check", matcher: "toHaveValue", expected: "42" });
    expect(result.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps press for keys typed without a field, drops modifiers", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "keyDown", key: "Control" },
            { type: "keyDown", key: "k" },
            { type: "keyUp", key: "k" },
            { type: "keyUp", key: "Control" },
            { type: "keyDown", key: "Escape" },
            { type: "keyUp", key: "Escape" },
          ],
        },
      }),
    );
    expect(result.steps.map((s) => s.type === "press" && s.key)).toEqual(["k", "Escape"]);
  });

  it("warns about a fill on a combobox (native select)", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "change", value: "DE", selectors: [["aria/Country[role=\"combobox\"]"]] },
          ],
        },
      }),
    );
    expect(result.warnings[0].message).toContain("Select option");
  });

  it("uses the last value when a field changes repeatedly", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "change", value: "a", selectors: [["#f"]] },
            { type: "change", value: "ab", selectors: [["#f"]] },
          ],
        },
      }),
    );
    expect(result.steps).toHaveLength(1);
    expect(result.steps[0]).toMatchObject({ value: "ab" });
  });

  it("skips duplicate consecutive navigations", () => {
    const result = ok(
      importChromeRecording({
        input: {
          steps: [
            { type: "navigate", url: "https://a.test/" },
            { type: "navigate", url: "https://a.test/" },
          ],
        },
      }),
    );
    expect(result.steps).toHaveLength(1);
  });

  it("ignores non-object and typeless steps", () => {
    const result = ok(
      importChromeRecording({ input: { steps: [null, 5, "x", {}, { type: 3 }] } }),
    );
    expect(result.steps).toEqual([]);
    expect(result.warnings).toHaveLength(5);
  });

  it("handles an empty recording", () => {
    const result = ok(importChromeRecording({ input: { steps: [] } }));
    expect(result.steps).toEqual([]);
    expect(result.suggestedAssertions).toEqual([]);
  });

  it("assigns unique ids to repeated steps", () => {
    const click = { type: "click", selectors: [["aria/Next[role=\"button\"]"]] };
    const result = ok(importChromeRecording({ input: { steps: [click, click, click] } }));
    expect(result.steps.map((s) => s.id)).toEqual(["click_next", "click_next_2", "click_next_3"]);
  });
});

describe("import: invalid input", () => {
  it("rejects non-JSON text", () => {
    expect(importChromeRecording({ input: "{nope" })).toEqual({
      ok: false,
      error: "This is not valid JSON",
    });
  });
  it("rejects JSON that is not a recording", async () => {
    const result = importChromeRecording({ input: await fixture({ name: "not-a-recording.json" }) });
    expect(result.ok).toBe(false);
    expect(importChromeRecording({ input: [] }).ok).toBe(false);
    expect(importChromeRecording({ input: null }).ok).toBe(false);
    expect(importChromeRecording({ input: { steps: "x" } }).ok).toBe(false);
  });
});

describe("export and round trip", () => {
  it("exports a recording Chrome can open", async () => {
    const result = await importFixture({ name: "recorder-login.json" });
    const { recording, warnings } = exportChromeRecording({
      steps: result.steps,
      title: result.title,
      viewport: result.viewport,
    });
    expect(recording.title).toBe("Sign in and open the dashboard");
    expect(recording.steps[0]).toMatchObject({ type: "setViewport", width: 1280, height: 720 });
    expect(recording.steps[1]).toMatchObject({ type: "navigate", url: "https://app.example.com/login" });
    const click = recording.steps.find((s) => s.type === "click");
    expect(click?.selectors).toEqual([
      ['aria/Sign in[role="button"]'],
      ["text/Sign in"],
      ["#login-form > button"],
      ['xpath///*[@id="login-form"]/button'],
    ]);
    expect(warnings).toEqual([]);
  });

  for (const name of ["recorder-login.json", "recorder-search.json", "recorder-api-key.json"]) {
    it(`import -> export -> import is stable (${name})`, async () => {
      const first = await importFixture({ name });
      const exported = exportChromeRecording({
        steps: first.steps,
        title: first.title,
        viewport: first.viewport,
      });
      const second = ok(importChromeRecording({ input: JSON.stringify(exported.recording) }));
      // Scripts have no Recorder equivalent: compare the exportable steps.
      const portable = (list: BrowserStep[]) =>
        list.filter((s) => s.type !== "script");
      expect(portable(second.steps)).toEqual(portable(first.steps));
      expect(second.viewport).toEqual(first.viewport);
      expect(second.title).toBe(first.title);
      // And a third round is a fixed point.
      const again = exportChromeRecording({
        steps: second.steps,
        title: second.title,
        viewport: second.viewport,
      });
      expect(again.recording).toEqual(exported.recording);
    });
  }

  it("skips what Chrome cannot express, with warnings", () => {
    const { recording, warnings } = exportChromeRecording({
      steps: [
        { id: "a", type: "check", matcher: "toHaveURL", expected: "x" },
        { id: "b", type: "extract", from: "url" },
        { id: "c", type: "screenshot" },
        { id: "d", type: "script", code: "1" },
        { id: "e", type: "setChecked", target: { label: "x" }, checked: true },
        { id: "f", type: "select", target: { label: "x" }, value: "1", by: "label" },
      ],
    });
    expect(recording.steps.map((s) => s.type)).toEqual(["click", "change"]);
    expect(warnings.map((w) => w.recorderType)).toEqual([
      "check",
      "extract",
      "screenshot",
      "script",
      "setChecked",
      "select",
    ]);
  });

  it("exports secret references as typed, never as resolved values", () => {
    const { recording } = exportChromeRecording({
      steps: [
        { id: "p", type: "fill", target: { label: "Password" }, value: "${{ secrets.PW }}", sensitive: true },
      ],
    });
    expect(recording.steps[0].value).toBe("${{ secrets.PW }}");
  });

  it("exports check/text assertions as element waits and imports them back", () => {
    const step: BrowserStep = {
      id: "t",
      type: "check",
      matcher: "toContainText",
      target: { role: "heading", name: "Hi", exact: true },
      expected: "Welcome",
    };
    const { recording } = exportChromeRecording({ steps: [step] });
    const back = ok(importChromeRecording({ input: recording }));
    expect(back.steps[0]).toMatchObject({
      type: "check",
      matcher: "toContainText",
      expected: "Welcome",
      target: { role: "heading", name: "Hi" },
    });
  });
});
