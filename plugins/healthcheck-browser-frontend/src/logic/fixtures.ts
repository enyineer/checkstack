import type { ResultEnvelope } from "@checkstack/common";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";


/** A real Chrome Recorder export (sign in and open the dashboard), for tests and stories. */
export { LOGIN_RECORDING_JSON as LOGIN_RECORDING_TEXT } from "../fixtures/login-recording";

/** A small ready flow. */
export const SAMPLE_STEPS: BrowserStep[] = [
  { id: "open_login", type: "goto", url: "https://app.example.com/login" },
  { id: "fill_email", type: "fill", target: { label: "Email address" }, value: "monitor@example.com" },
  {
    id: "fill_password",
    type: "fill",
    target: { label: "Password", fallbacks: [{ css: "#password" }] },
    value: "${{ env.PASSWORD }}",
    sensitive: true,
  },
  { id: "sign_in", type: "click", target: { role: "button", name: "Sign in", exact: true } },
  {
    id: "check_welcome",
    type: "check",
    target: { role: "heading", name: "Welcome back" },
    matcher: "toBeVisible",
  },
];

/**
 * A drawn login page (1280 x 720) standing in for a real screenshot in tests and
 * stories: base64 of an SVG with the same element boxes as {@link snapshotEnvelope}.
 */
export const LOGIN_PAGE_IMAGE: string = btoa(
  `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" font-family="Helvetica, Arial, sans-serif">
<rect width="1280" height="720" fill="#f5f5f4"/>
<rect width="1280" height="56" fill="#1c1917"/><text x="32" y="36" font-size="22" fill="#fafaf9">Example</text>
<text x="440" y="220" font-size="30" font-weight="bold" fill="#1c1917">Sign in</text>
<rect x="440" y="260" width="400" height="40" rx="4" fill="#fff" stroke="#a8a29e"/><text x="452" y="286" font-size="16" fill="#78716c">Email address</text>
<rect x="440" y="320" width="400" height="40" rx="4" fill="#fff" stroke="#a8a29e"/><text x="452" y="346" font-size="16" fill="#78716c">Password</text>
<rect x="440" y="390" width="400" height="44" rx="4" fill="#1c1917"/><text x="602" y="418" font-size="17" fill="#fafaf9">Log in</text>
<text x="440" y="468" font-size="14" fill="#57534e" text-decoration="underline">Forgot password?</text>
</svg>`,
);

/** Content type of {@link LOGIN_PAGE_IMAGE}. */
export const LOGIN_PAGE_TYPE = "image/svg+xml";

/** A Test now envelope for {@link SAMPLE_STEPS}: step 4 failed to find its button. */
export function failingEnvelope({ itemId }: { itemId: string }): ResultEnvelope {
  const trace = [
    { id: "open_login", label: "Go to https://app.example.com/login", type: "goto", status: "passed", durationMs: 812 },
    { id: "fill_email", label: "Type into field", type: "fill", status: "passed", durationMs: 96 },
    { id: "fill_password", label: "Type secret", type: "fill", status: "passed", durationMs: 88, locatorUsed: 1 },
    {
      id: "sign_in",
      label: "Click button 'Sign in'",
      type: "click",
      status: "failed",
      durationMs: 5000,
      failureClass: "locator_not_found",
      message: "No element matched button 'Sign in'",
      matchCount: 0,
      box: { x: 440, y: 390, width: 400, height: 44 },
      suggestions: [{ role: "button", name: "Log in" }, { testId: "login-submit" }],
    },
    { id: "check_welcome", label: "Check heading", type: "check", status: "skipped", durationMs: 0 },
  ];
  return {
    verdict: "failed",
    summary: "Step 4 failed: no element matched button 'Sign in'",
    sections: [
      { kind: "value", id: itemId, label: "Browser flow", value: { passed: false } },
      {
        kind: "body",
        id: `${itemId}:stepTrace`,
        label: "Step results",
        text: JSON.stringify(trace),
        byteLength: 100,
      },
      {
        kind: "body",
        id: `${itemId}:screenshots:4. Click button 'Sign in'`,
        label: "Screenshots · 4. Click button 'Sign in'",
        text: LOGIN_PAGE_IMAGE,
        byteLength: 70,
        contentType: LOGIN_PAGE_TYPE,
        binary: true,
      },
    ],
  };
}

/** A snapshot of a login page, for the picker. */
export function snapshotEnvelope({ itemId }: { itemId: string }): ResultEnvelope {
  const snapshot = {
    url: "https://app.example.com/login",
    title: "Sign in - Example",
    viewport: { width: 1280, height: 720 },
    elements: [
      {
        role: "textbox",
        name: "Email address",
        label: "Email address",
        tag: "input",
        box: { x: 440, y: 260, width: 400, height: 40 },
        locator: { label: "Email address" },
        matches: 1,
      },
      {
        role: "textbox",
        name: "Password",
        label: "Password",
        tag: "input",
        box: { x: 440, y: 320, width: 400, height: 40 },
        locator: { label: "Password" },
        matches: 1,
      },
      {
        role: "button",
        name: "Log in",
        testId: "login-submit",
        tag: "button",
        box: { x: 440, y: 390, width: 400, height: 44 },
        locator: { role: "button", name: "Log in", exact: true },
        matches: 1,
      },
      {
        role: "link",
        name: "Forgot password?",
        tag: "a",
        box: { x: 440, y: 450, width: 160, height: 24 },
        locator: { role: "link", name: "Forgot password?" },
        matches: 2,
      },
    ],
  };
  return {
    verdict: "passed",
    summary: "Stopped after step 1",
    sections: [
      { kind: "value", id: itemId, label: "Browser flow", value: { passed: true } },
      {
        kind: "body",
        id: `${itemId}:snapshot`,
        label: "Page elements",
        text: JSON.stringify(snapshot),
        byteLength: 100,
      },
      {
        kind: "body",
        id: `${itemId}:screenshots:1. Go to https://app.example.com/login`,
        label: "Screenshots · 1. Go to https://app.example.com/login",
        text: LOGIN_PAGE_IMAGE,
        byteLength: 70,
        contentType: LOGIN_PAGE_TYPE,
        binary: true,
      },
    ],
  };
}
