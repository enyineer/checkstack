import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import type { ReactElement } from "react";
import { useLocation } from "react-router";
import {
  act,
  adminPersona,
  cleanup,
  fireEvent,
  guestPersona,
  mockApi,
  provideApi,
  renderPlugin,
  waitFor,
  type Persona,
} from "@checkstack/test-utils-frontend";
import {
  AuthApi,
  SIGN_IN_MESSAGE_CODE,
  signInMessageCookie,
} from "@checkstack/auth-common";
import { authApiRef, type AuthApi as AuthClientApi } from "../api";
import * as realAuthClient from "../lib/auth-client";

/**
 * Every card before the app, in the states a person can end up in: nothing
 * filled in, refused, server away, done. Each says what to do next and has a
 * way there. No sentence tells whether an account exists.
 */

type Answer = { data?: unknown; error?: { code?: string; message?: string; status: number } };
const answers: Record<string, () => Promise<Answer>> = {};
const requests: { call: string; body: unknown }[] = [];
/** What the pages posted with the raw `$fetch(path, { body })`. */
const sentBodies: unknown[] = [];
const call = (name: string) => async (body: unknown, options?: { body?: unknown }) => {
  if (options?.body) sentBodies.push(options.body);
  requests.push({ call: name, body });
  const answer = answers[name];
  if (!answer) throw new Error(`Unexpected request: ${name}`);
  return answer();
};
const client = {
  signIn: { email: call("signIn") },
  signUp: { email: call("signUp") },
  requestPasswordReset: call("requestPasswordReset"),
  resetPassword: call("resetPassword"),
  changePassword: call("changePassword"),
  $fetch: call("$fetch"),
};
const realModule = { ...realAuthClient };
mock.module("../lib/auth-client", () => ({ getAuthClientLazy: () => client }));
afterAll(() => {
  mock.module("../lib/auth-client", () => realModule);
});

const { LoginPage } = await import("./LoginPage");
const { RegisterPage } = await import("./RegisterPage");
const { OnboardingPage } = await import("./OnboardingPage");
const { ForgotPasswordPage } = await import("./ForgotPasswordPage");
const { ResetPasswordPage } = await import("./ResetPasswordPage");
const { ChangePasswordPage } = await import("./ChangePasswordPage");
const { AuthErrorPage } = await import("./AuthErrorPage");
const { OAuthConsentPage } = await import("./OAuthConsentPage");

/** Full page loads the pages start, instead of leaving the test. */
let opened: string[] = [];
let browserSearch = "";
/** The test page has no address of its own, so the DOM keeps no cookies for it. */
let cookies = new Map<string, string>();
const realLocation = Object.getOwnPropertyDescriptor(globalThis, "location");
beforeEach(() => {
  opened = [];
  browserSearch = "";
  requests.length = 0;
  sentBodies.length = 0;
  cookies = new Map();
  Object.defineProperty(document, "cookie", {
    configurable: true,
    get: () => [...cookies].map(([name, value]) => `${name}=${value}`).join("; "),
    set: (header: string) => {
      const [name = "", value = ""] = (header.split(";")[0] ?? "").split("=");
      if (header.includes("Max-Age=0")) cookies.delete(name);
      else cookies.set(name, value);
    },
  });
  for (const name of Object.keys(answers)) delete answers[name];
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: {
      origin: "http://localhost",
      pathname: "/",
      get search() {
        return browserSearch;
      },
      get href() {
        return "http://localhost/";
      },
      set href(target: string) {
        opened.push(target);
      },
    },
  });
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, "cookie");
  if (realLocation) Object.defineProperty(globalThis, "location", realLocation);
});

const down = async (): Promise<never> => {
  throw new TypeError("Failed to fetch");
};
const refuse =
  (error: NonNullable<Answer["error"]>) => async (): Promise<Answer> => ({ error });

const method = {
  id: "credential",
  label: "Email and password",
  kind: "local-credential" as const,
  requiresManualRegistration: true,
  supportsConnect: false,
};
const signInApi = {
  signIn: async (email: string, password: string) => {
    const answer = await client.signIn.email({ email, password });
    if (!answer.error) return { data: undefined };
    return {
      error: Object.assign(new Error(answer.error.message), {
        status: answer.error.status,
        name: answer.error.code ?? "AuthError",
      }),
    };
  },
  signInWithSocial: async () => {},
} as unknown as AuthClientApi;

function Address() {
  const { pathname, search } = useLocation();
  return <output data-testid="address">{`${pathname}${search}`}</output>;
}

type Procedures = Parameters<typeof mockApi<typeof AuthApi>>[1];
const mount = ({
  ui,
  procedures = {},
  search,
  as = guestPersona(),
}: {
  ui: ReactElement;
  procedures?: Procedures;
  search?: string;
  as?: Persona;
}) =>
  renderPlugin({
    ui: (
      <>
        {ui}
        <Address />
      </>
    ),
    as,
    ...(search ? { search } : {}),
    apis: [
      mockApi(AuthApi, {
        getEnabledStrategies: async () => [method],
        getRegistrationStatus: async () => ({ allowRegistration: true }),
        ...procedures,
      }),
    ],
    overrides: [provideApi(authApiRef, signInApi)],
  });
type View = Awaited<ReturnType<typeof mount>>;

const field = (view: View, id: string) => {
  const input = view.container.querySelector<HTMLInputElement>(`#${id}`);
  if (!input) throw new Error(`No field ${id}`);
  return input;
};
const type = (view: View, id: string, value: string) => {
  const input = field(view, id);
  act(() => {
    input.focus();
    fireEvent.focusIn(input);
  });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input);
};
const submit = async (view: View) => {
  const form = view.container.querySelector("form");
  if (!form) throw new Error("No form");
  await act(async () => {
    fireEvent.submit(form);
  });
};
const strong = () => `Aa1-${crypto.randomUUID()}`;
const alertText = (view: View) =>
  [...view.container.querySelectorAll('[role="alert"]')].map((node) => node.textContent).join(" ");
/** Where a card that has no form leads. */
const waysOn = (view: View) =>
  [...view.container.querySelectorAll("a[href], button:not([disabled])")].map(
    (node) => node.textContent?.trim() ?? "",
  );

describe("sign in", () => {
  it("empty: our own words under both fields, and no request", async () => {
    const view = await mount({ ui: <LoginPage /> });
    await view.findByRole("button", { name: "Sign in" });
    expect(view.container.querySelector("form")?.noValidate).toBe(true);
    await submit(view);
    expect(view.getByText("Enter an email.")).toBeTruthy();
    expect(view.getByText("Enter a password.")).toBeTruthy();
    expect(requests).toEqual([]);
  });

  it("wrong password: an error that does not say which of the two is wrong", async () => {
    answers.signIn = refuse({
      status: 401,
      code: "INVALID_EMAIL_OR_PASSWORD",
      message: "Invalid email or password",
    });
    const view = await mount({ ui: <LoginPage /> });
    await view.findByRole("button", { name: "Sign in" });
    type(view, "email", "ana@example.com");
    type(view, "password", "nope");
    await submit(view);
    const alert = view.getByRole("alert");
    expect(alert.textContent).toBe("Email or password is not right.");
    expect(alert.className).toContain("border-status-down");
    expect(view.getByRole("button", { name: "Sign in" }).hasAttribute("disabled")).toBe(false);
    expect(opened).toEqual([]);
  });

  it("too many tries: keeps the server's advice to wait", async () => {
    const wait = "Too many failed sign-in attempts. Please wait a few minutes and try again.";
    answers.signIn = refuse({ status: 429, message: wait });
    const view = await mount({ ui: <LoginPage /> });
    await view.findByRole("button", { name: "Sign in" });
    type(view, "email", "ana@example.com");
    type(view, "password", "nope");
    await submit(view);
    expect(alertText(view)).toBe(wait);
  });

  it("server away: says so instead of doing nothing", async () => {
    answers.signIn = down;
    const view = await mount({ ui: <LoginPage /> });
    await view.findByRole("button", { name: "Sign in" });
    type(view, "email", "ana@example.com");
    type(view, "password", "nope");
    await submit(view);
    expect(alertText(view)).toBe("Checkstack cannot be reached.");
  });

  it("done: opens the page the person came for, but never another site", async () => {
    for (const [search, target] of [
      ["?returnTo=/dashboards/abc", "/dashboards/abc"],
      ["?returnTo=https://evil.example", "/"],
      ["?returnTo=//evil.example", "/"],
    ] as const) {
      browserSearch = search;
      opened = [];
      answers.signIn = async () => ({ data: {} });
      const view = await mount({ ui: <LoginPage /> });
      await view.findByRole("button", { name: "Sign in" });
      type(view, "email", "ana@example.com");
      type(view, "password", "right");
      await submit(view);
      expect(opened).toEqual([target]);
      // Busy until the browser has left, so nobody submits twice.
      expect(view.getByRole("button", { name: "Signing in..." }).hasAttribute("disabled")).toBe(true);
      cleanup();
    }
  });

  it("a redirect method (SAML) leaves the app: the server starts the sign-in", async () => {
    const view = await mount({
      ui: <LoginPage />,
      procedures: {
        getEnabledStrategies: async () => [
          {
            id: "saml",
            label: "SAML",
            kind: "external" as const,
            requiresManualRegistration: false,
            supportsConnect: false,
            clientFlow: { type: "redirect" as const, target: "/api/auth-saml/saml/login" },
          },
        ],
      },
    });
    const before = view.getByTestId("address").textContent;
    fireEvent.click(await view.findByRole("button", { name: /SAML/ }));
    await waitFor(() => expect(opened).toEqual(["/api/auth-saml/saml/login"]));
    expect(view.getByTestId("address").textContent).toBe(before);
  });

  it("methods cannot be read: says it and asks again on the button (GH-13)", async () => {
    let works = false;
    const view = await mount({
      ui: <LoginPage />,
      procedures: {
        getEnabledStrategies: async () => {
          if (!works) throw new Error("Internal Server Error");
          return [method];
        },
      },
    });
    expect(await view.findByText("Could not load the sign-in methods.")).toBeTruthy();
    expect(view.queryByText(/Internal Server Error/)).toBeNull();
    works = true;
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(await view.findByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it("every method is off: names who can help and can check again", async () => {
    const view = await mount({
      ui: <LoginPage />,
      procedures: { getEnabledStrategies: async () => [] },
    });
    expect(await view.findByText("Nobody can sign in right now")).toBeTruthy();
    expect(waysOn(view)).toEqual(["Check again"]);
  });
});

describe("sign up", () => {
  it("shows the password rules as the live list the setup has (AI-45)", async () => {
    const view = await mount({ ui: <RegisterPage /> });
    await view.findByRole("button", { name: "Create account" });
    const states = () =>
      [...view.container.querySelectorAll("[data-rule]")].map((node) => node.getAttribute("data-rule"));
    expect(states()).toEqual(["open", "open", "open", "open"]);
    type(view, "password", "abc");
    expect(states()).toEqual(["open", "open", "met", "open"]);
  });

  it("weak password: marks the missing rules and sends nothing", async () => {
    const view = await mount({ ui: <RegisterPage /> });
    await view.findByRole("button", { name: "Create account" });
    type(view, "name", "Ana");
    type(view, "email", "ana@example.com");
    type(view, "password", "abc");
    await submit(view);
    expect(view.getByText("This password does not meet every rule.")).toBeTruthy();
    expect(view.container.querySelectorAll('[data-rule="missing"]')).toHaveLength(3);
    expect(document.activeElement?.id).toBe("password");
    expect(requests).toEqual([]);
  });

  it("marks missing rules on the first submit, also when other fields are empty (LATE-43)", async () => {
    const view = await mount({ ui: <RegisterPage /> });
    await view.findByRole("button", { name: "Create account" });
    type(view, "password", "abc");
    expect(view.container.querySelectorAll('[data-rule="missing"]')).toHaveLength(0);
    await submit(view);
    expect(view.getByText("Enter a name.")).toBeTruthy();
    expect(view.getByText("This password does not meet every rule.")).toBeTruthy();
    expect(view.container.querySelectorAll('[data-rule="missing"]')).toHaveLength(3);
    expect(document.activeElement?.id).toBe("name");
  });

  it("empty: our own words under every field", async () => {
    const view = await mount({ ui: <RegisterPage /> });
    await view.findByRole("button", { name: "Create account" });
    await submit(view);
    for (const text of ["Enter a name.", "Enter an email.", "Enter a password."]) {
      expect(view.getByText(text)).toBeTruthy();
    }
  });

  it("address in use: does not say that the account exists", async () => {
    answers.signUp = refuse({
      status: 422,
      code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
      message: "User already exists. Use another email.",
    });
    const view = await mount({ ui: <RegisterPage /> });
    await view.findByRole("button", { name: "Create account" });
    type(view, "name", "Ana");
    type(view, "email", "ana@example.com");
    type(view, "password", strong());
    await submit(view);
    expect(alertText(view)).toContain("Could not create an account with these details.");
    expect(alertText(view)).not.toMatch(/already exists|in use/i);
  });

  it("server away, then done", async () => {
    answers.signUp = down;
    const view = await mount({ ui: <RegisterPage /> });
    await view.findByRole("button", { name: "Create account" });
    type(view, "name", "Ana");
    type(view, "email", "ana@example.com");
    type(view, "password", strong());
    await submit(view);
    expect(alertText(view)).toBe("Checkstack cannot be reached.");
    answers.signUp = async () => ({ data: {} });
    await submit(view);
    expect(opened).toEqual(["/"]);
  });

  it("closed, not needed, no method and unread options each have a way on", async () => {
    const cases: [Procedures, string, string][] = [
      [{ getRegistrationStatus: async () => ({ allowRegistration: false }) }, "Sign-up is closed", "Go to sign in"],
      [
        { getEnabledStrategies: async () => [{ ...method, kind: "external" as const, requiresManualRegistration: false }] },
        "You do not need to sign up",
        "Go to sign in",
      ],
      [{ getEnabledStrategies: async () => [] }, "Nobody can sign up right now", "Check again"],
      [{ getEnabledStrategies: down }, "Could not load the sign-up options.", "Try again"],
    ];
    for (const [procedures, text, wayOn] of cases) {
      const view = await mount({ ui: <RegisterPage />, procedures });
      expect(await view.findByText(text)).toBeTruthy();
      expect(waysOn(view)).toContain(wayOn);
      cleanup();
    }
  });
});

describe("first setup", () => {
  /** Like the server: no setup is needed once the account exists. */
  const setupServer = ({ fail }: { fail?: () => Promise<never> } = {}) => {
    const state = { done: false };
    const procedures: Procedures = {
      getOnboardingStatus: async () => ({ needsOnboarding: !state.done }),
      completeOnboarding: async () => {
        if (fail) return fail();
        state.done = true;
        return { success: true };
      },
    };
    return { state, procedures };
  };
  const fill = async (view: View) => {
    await view.findByText("Welcome to Checkstack");
    const password = strong();
    type(view, "name", "Ana");
    type(view, "email", "ana@example.com");
    type(view, "password", password);
    type(view, "confirmPassword", password);
  };

  it("never shows sign in to the person who just created the account (LATE-9)", async () => {
    let finishSignIn: (answer: Answer) => void = () => {};
    answers.signIn = () =>
      new Promise((resolve) => {
        finishSignIn = resolve;
      });
    const { procedures } = setupServer();
    const view = await mount({ ui: <OnboardingPage />, procedures });
    await fill(view);
    await submit(view);
    await waitFor(() => expect(requests.map((entry) => entry.call)).toEqual(["signIn"]));
    // "Is setup needed?" answers no by now. The page must stay all the same.
    await act(() => view.refetchAll());
    expect(view.getByTestId("address").textContent).toBe("/");
    expect(view.getByRole("button", { name: "Creating your account..." })).toBeTruthy();

    await act(async () => finishSignIn({ data: {} }));
    expect(view.getByText("Your account is ready")).toBeTruthy();
    expect(view.getByText("Opening Checkstack...")).toBeTruthy();
    expect(opened).toEqual(["/"]);
    await act(() => view.refetchAll());
    expect(view.getByTestId("address").textContent).toBe("/");
  });

  it("account created but not signed in: one button to sign in", async () => {
    answers.signIn = down;
    const { procedures } = setupServer();
    const view = await mount({ ui: <OnboardingPage />, procedures });
    await fill(view);
    await submit(view);
    expect(await view.findByText("Sign in to continue.")).toBeTruthy();
    expect(waysOn(view)).toEqual(["Sign in"]);
    expect(view.queryByLabelText("Name")).toBeNull();
  });

  it("empty: the button works and says what is missing", async () => {
    const { procedures } = setupServer();
    const view = await mount({ ui: <OnboardingPage />, procedures });
    await view.findByText("Welcome to Checkstack");
    expect(view.getByRole("button", { name: "Complete setup" }).hasAttribute("disabled")).toBe(false);
    await submit(view);
    for (const text of [
      "Enter a name.",
      "Enter an email.",
      "Enter a password.",
      "Enter the password again.",
    ]) {
      expect(view.getByText(text)).toBeTruthy();
    }
  });

  it("different passwords: the second one gets the message and the focus", async () => {
    const { procedures } = setupServer();
    const view = await mount({ ui: <OnboardingPage />, procedures });
    await fill(view);
    type(view, "confirmPassword", "other");
    await submit(view);
    expect(view.getByText("The passwords do not match.")).toBeTruthy();
    expect(document.activeElement?.id).toBe("confirmPassword");
  });

  it("server away: keeps the form and what was typed", async () => {
    const { procedures } = setupServer({ fail: down });
    const view = await mount({ ui: <OnboardingPage />, procedures });
    await fill(view);
    await submit(view);
    await waitFor(() => expect(alertText(view)).toBe("Checkstack cannot be reached."));
    expect(field(view, "email").value).toBe("ana@example.com");
  });

  it("somebody else was faster: says so and leads to sign in", async () => {
    const server = setupServer({
      fail: async () => {
        server.state.done = true;
        throw new Error("Checkstack is already set up. Sign in to continue.");
      },
    });
    const view = await mount({ ui: <OnboardingPage />, procedures: server.procedures });
    await fill(view);
    await submit(view);
    expect(await view.findByText("Checkstack is already set up")).toBeTruthy();
    expect(waysOn(view)).toEqual(["Sign in"]);
  });

  it("already set up on arrival: goes to sign in", async () => {
    const view = await mount({
      ui: <OnboardingPage />,
      procedures: { getOnboardingStatus: async () => ({ needsOnboarding: false }) },
    });
    await waitFor(() => expect(view.getByTestId("address").textContent).toBe("/auth/login"));
    // Not even while the sign-in page loads: this form could only be refused.
    expect(view.container.querySelector("form")).toBeNull();
  });
});

describe("forgot password", () => {
  const ask = async (answer: () => Promise<Answer>) => {
    answers.requestPasswordReset = answer;
    const view = await mount({ ui: <ForgotPasswordPage /> });
    type(view, "email", "ana@example.com");
    await submit(view);
    return view;
  };

  it("gives the same answer whether or not the account exists, or its message failed", async () => {
    const texts: (string | null)[] = [];
    for (const answer of [
      async () => ({ data: { status: true } }),
      refuse({ status: 400, code: "USER_NOT_FOUND", message: "User not found" }),
      refuse({ status: 500, message: "SMTP refused ana@example.com" }),
    ]) {
      const view = await ask(answer);
      expect(view.getByText("Check your email")).toBeTruthy();
      texts.push(view.container.textContent);
      cleanup();
    }
    expect(new Set(texts).size).toBe(1);
  });

  it("does not promise an email when nobody was reached", async () => {
    for (const answer of [down, refuse({ status: 503, message: "Service Unavailable" })]) {
      const view = await ask(answer);
      expect(view.queryByText("Check your email")).toBeNull();
      expect(alertText(view)).not.toBe("");
      expect(view.getByRole("button", { name: "Send reset link" })).toBeTruthy();
      cleanup();
    }
  });
});

describe("reset password", () => {
  const valid: Procedures = { validateResetToken: async () => ({ valid: true }) };

  it("takes the token out of the address and still uses it", async () => {
    answers.resetPassword = async () => ({ data: { status: true } });
    const view = await mount({ ui: <ResetPasswordPage />, procedures: valid, search: "?token=one-time" });
    await view.findByRole("button", { name: "Reset password" });
    expect(view.getByTestId("address").textContent).toBe("/auth/reset-password");
    const password = strong();
    type(view, "password", password);
    type(view, "confirmPassword", password);
    await submit(view);
    expect(requests).toEqual([
      { call: "resetPassword", body: { newPassword: password, token: "one-time" } },
    ]);
    expect(view.getByText("Password reset")).toBeTruthy();
    expect(waysOn(view)).toEqual(["Go to sign in"]);
  });

  it("dead links lead to a new one", async () => {
    const cases: [Procedures, string | undefined, string][] = [
      [valid, undefined, "This link does not work"],
      [{ validateResetToken: async () => ({ valid: false, reason: "invalid" as const }) }, "?token=x", "This link does not work"],
      [{ validateResetToken: async () => ({ valid: false, reason: "expired" as const }) }, "?token=x", "This link has expired"],
    ];
    for (const [procedures, search, title] of cases) {
      const view = await mount({ ui: <ResetPasswordPage />, procedures, ...(search ? { search } : {}) });
      expect(await view.findByText(title)).toBeTruthy();
      expect(waysOn(view)).toEqual(["Request a new link", "Back to sign in"]);
      cleanup();
    }
  });

  it("a link used up in the meantime leads to a new one; a lost connection keeps the form", async () => {
    answers.resetPassword = down;
    const view = await mount({ ui: <ResetPasswordPage />, procedures: valid, search: "?token=x" });
    await view.findByRole("button", { name: "Reset password" });
    const password = strong();
    type(view, "password", password);
    type(view, "confirmPassword", password);
    await submit(view);
    expect(alertText(view)).toBe("Checkstack cannot be reached.");
    answers.resetPassword = refuse({ status: 400, code: "INVALID_TOKEN", message: "Invalid token" });
    await submit(view);
    expect(view.getByText("This link does not work")).toBeTruthy();
    expect(waysOn(view)).toContain("Request a new link");
  });
});

describe("change password", () => {
  it("is a normal page with the rules, not a card of its own (GH-42)", async () => {
    const view = await mount({ ui: <ChangePasswordPage /> });
    expect(view.getByRole("heading", { level: 1, name: "Change password" })).toBeTruthy();
    expect(view.container.querySelectorAll("[data-rule]")).toHaveLength(4);
    expect(view.queryByText("Go back")).toBeNull();
    // Every password field has its icon in front (GH-25).
    for (const id of ["currentPassword", "newPassword", "confirmPassword"]) {
      expect(field(view, id).parentElement?.querySelector("svg")).toBeTruthy();
    }
  });

  it("wrong current password: says it at that field", async () => {
    answers.changePassword = refuse({ status: 400, code: "INVALID_PASSWORD", message: "Invalid password" });
    const view = await mount({ ui: <ChangePasswordPage /> });
    const password = strong();
    type(view, "currentPassword", "old");
    type(view, "newPassword", password);
    type(view, "confirmPassword", password);
    await submit(view);
    expect(view.getByText("This is not your current password.")).toBeTruthy();
    expect(document.activeElement?.id).toBe("currentPassword");
  });

  it("done: says it and leads back to the profile", async () => {
    answers.changePassword = async () => ({ data: {} });
    const view = await mount({ ui: <ChangePasswordPage /> });
    const password = strong();
    type(view, "currentPassword", "old");
    type(view, "newPassword", password);
    type(view, "confirmPassword", password);
    await submit(view);
    expect(view.getByText("Password changed")).toBeTruthy();
    expect(waysOn(view)).toEqual(["Back to profile"]);
  });
});

describe("cards that explain a failure", () => {
  it("a failed sign-in never shows a code and leads back to sign in (AI-20)", async () => {
    for (const search of [undefined, "?error=state_mismatch", "?error=unknown"]) {
      const view = await mount({ ui: <AuthErrorPage />, ...(search ? { search } : {}) });
      expect(alertText(view)).toContain("Something went wrong while signing you in. Try again.");
      expect(alertText(view)).not.toMatch(/state.mismatch|unknown/);
      expect(waysOn(view)).toContain("Back to sign in");
      cleanup();
    }
  });

  it("a link cannot put its own words on the page (LATE-41)", async () => {
    const view = await mount({
      ui: <AuthErrorPage />,
      search: "?error=Your_account_is_locked._Call_555_0100.&error_description=Call_555_0100",
    });
    expect(alertText(view)).toBe("Something went wrong while signing you in. Try again.");
  });

  it("shows the message of a sign-in method once (LATE-41)", async () => {
    const message = "Username or password is not right.";
    document.cookie = signInMessageCookie({ message, secure: false });
    expect(document.cookie).toContain("sign-in-message");
    const search = `?error=${SIGN_IN_MESSAGE_CODE}`;
    const first = await mount({ ui: <AuthErrorPage />, search });
    expect(alertText(first)).toBe(message);
    expect(document.cookie).not.toContain("sign-in-message");
    cleanup();
    const again = await mount({ ui: <AuthErrorPage />, search });
    expect(alertText(again)).toBe("Something went wrong while signing you in. Try again.");
  });

  it("an incomplete connect link says where to start again (AI-20)", async () => {
    const view = await mount({
      ui: <OAuthConsentPage />,
      procedures: { getMcpConnectionInfo: down },
    });
    expect(view.getByText("Go back to the app you came from and connect again.")).toBeTruthy();
    expect(waysOn(view)).toEqual(["Go to Checkstack"]);
  });
});

describe("connecting an app", () => {
  const MARKERS = "checkstack:write:none checkstack:write:safe checkstack:write";
  const connect = async ({
    scope,
    writeTools,
  }: {
    scope: string;
    writeTools: () => Promise<"none" | "non-destructive" | "all">;
  }) => {
    const search = `?${new URLSearchParams({ client_id: "abc", scope, sig: "x" })}`;
    answers.$fetch = async () => ({ data: { client_name: "Claude" } });
    return mount({
      ui: <OAuthConsentPage />,
      search,
      as: adminPersona(),
      procedures: {
        getMcpConnectionInfo: async () => ({
          enabled: true,
          mcpUrl: "https://cs.example.com/api/ai/mcp",
          writeToolsCeiling: await writeTools(),
        }),
      },
    });
  };
  const allow = (view: View) => view.getByRole("button", { name: "Allow" });
  const granted = () =>
    requests
      .map(({ body }) => body)
      .filter((body) => typeof body === "string" && body.startsWith("/oauth2/consent"));

  it("cannot be allowed before the page knows what may be changed", async () => {
    const view = await connect({ scope: `checkstack:read ${MARKERS}`, writeTools: down });
    expect(allow(view).hasAttribute("disabled")).toBe(true);
    fireEvent.click(allow(view));
    expect(granted()).toEqual([]);
  });

  it("read-only drops, and does not list, the rules that change things", async () => {
    const view = await connect({
      scope: "checkstack:read incident.incident.manage",
      writeTools: async () => "none",
    });
    await waitFor(() => expect(allow(view).hasAttribute("disabled")).toBe(false));
    expect(view.queryByText("incident.incident.manage")).toBeNull();
    fireEvent.click(allow(view));
    await waitFor(() => expect(granted()).toHaveLength(1));
    expect(sentBodies).toEqual([{ accept: true, scope: "checkstack:read" }]);
  });

  it("an app that names its rules gets them with the chosen level", async () => {
    const view = await connect({
      scope: "checkstack:read checkstack:level:safe checkstack:level:all catalog.system.manage",
      writeTools: async () => "all",
    });
    expect(await view.findByText(/never delete or revoke anything/)).toBeTruthy();
    expect(view.getByText("catalog.system.manage")).toBeTruthy();
    expect(view.queryByText(/checkstack:level/)).toBeNull();
    fireEvent.click(allow(view));
    await waitFor(() => expect(granted()).toHaveLength(1));
    expect(sentBodies).toEqual([
      { accept: true, scope: "checkstack:read checkstack:level:safe catalog.system.manage" },
    ]);
  });

  it("offers nothing to allow when nothing is left", async () => {
    const view = await connect({
      scope: "incident.incident.manage",
      writeTools: async () => "none",
    });
    expect(await view.findByText(/this connection may not/)).toBeTruthy();
    expect(allow(view).hasAttribute("disabled")).toBe(true);
  });
});
