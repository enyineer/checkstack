import { describe, expect, it } from "bun:test";
import {
  allBound,
  applyBindings,
  bindingProblems,
  defaultBindings,
  importSummary,
  readRecording,
  reidAgainst,
  secretReference,
  withSuggestedChecks,
} from "./import-review.logic";
import { LOGIN_RECORDING_TEXT, SAMPLE_STEPS } from "./fixtures";
import { browserStepsConfigSchema } from "@checkstack/healthcheck-browser-common";

function login() {
  const read = readRecording({ text: LOGIN_RECORDING_TEXT });
  if (!read.ok) throw new Error(read.error);
  return read.result;
}

describe("readRecording", () => {
  it("imports a Chrome recording and reports what needs a secret", () => {
    const result = login();
    expect(result.steps.map((step) => step.type)).toEqual(["goto", "fill", "fill", "click", "waitFor"]);
    expect(result.needsSecret).toHaveLength(1);
    expect(importSummary({ result })).toBe("5 steps from 74 recorded events");
  });

  it("explains input that is not a recording", () => {
    expect(readRecording({ text: "" })).toEqual({ ok: false, error: "The recording is empty." });
    expect(readRecording({ text: "{nope" })).toMatchObject({ ok: false });
    expect(readRecording({ text: '{"hello":"world"}' })).toMatchObject({ ok: false });
    expect(readRecording({ text: '{"title":"x","steps":[]}' })).toMatchObject({ ok: false });
  });

  it("refuses an oversized file before parsing it", () => {
    const huge = `{"steps":[],"pad":"${"a".repeat(2 * 1024 * 1024)}"}`;
    const read = readRecording({ text: huge });
    expect(read.ok).toBe(false);
  });
});

describe("secret binding", () => {
  const result = login();

  it("proposes distinct env names and blocks until each step is bound", () => {
    const bindings = defaultBindings({ needs: result.needsSecret, existingEnv: { PASSWORD: "${{ secrets.old }}" } });
    expect(bindings.fill_password).toEqual({ envName: "PASSWORD_2", secretName: "" });
    expect(allBound({ needs: result.needsSecret, bindings })).toBe(false);
    expect(bindingProblems({ needs: result.needsSecret, bindings }).fill_password).toContain("Choose the secret");
    const bound = { fill_password: { envName: "PASSWORD_2", secretName: "login_password" } };
    expect(allBound({ needs: result.needsSecret, bindings: bound })).toBe(true);
    expect(bindingProblems({ needs: result.needsSecret, bindings: bound })).toEqual({});
  });

  it("rejects an invalid env name", () => {
    const bindings = { fill_password: { envName: "1 bad", secretName: "s" } };
    expect(allBound({ needs: result.needsSecret, bindings })).toBe(false);
    expect(bindingProblems({ needs: result.needsSecret, bindings }).fill_password).toContain("letters");
  });

  it("writes the env reference into the step and the mapping into secretEnv", () => {
    const applied = applyBindings({
      steps: result.steps,
      bindings: { fill_password: { envName: "PASSWORD", secretName: "login_password" } },
      secretEnv: { OTHER: "${{ secrets.other }}" },
    });
    expect(applied.secretEnv).toEqual({ OTHER: "${{ secrets.other }}", PASSWORD: secretReference({ secretName: "login_password" }) });
    const bound = applied.steps.find((step) => step.id === "fill_password");
    expect(bound).toMatchObject({ type: "fill", value: "${{ env.PASSWORD }}", sensitive: true });
    // The bound flow passes the shared schema (an unbound one does not).
    expect(browserStepsConfigSchema.safeParse({ steps: applied.steps }).success).toBe(true);
    expect(browserStepsConfigSchema.safeParse({ steps: result.steps }).success).toBe(false);
  });
});

describe("suggested checks and merging", () => {
  const result = login();

  it("appends only the chosen suggestions", () => {
    const steps = withSuggestedChecks({
      steps: result.steps,
      suggestions: result.suggestedAssertions,
      chosen: new Set(["check_url"]),
    });
    expect(steps).toHaveLength(result.steps.length + 1);
    expect(steps.at(-1)?.id).toBe("check_url");
  });

  it("re-ids imported steps that clash with existing ones", () => {
    const { steps, idMap } = reidAgainst({ existing: SAMPLE_STEPS, incoming: [{ ...SAMPLE_STEPS[0]!, id: "open_login" }, { ...SAMPLE_STEPS[1]!, id: "fresh" }] });
    expect(steps[0]?.id).not.toBe("open_login");
    expect(idMap.get("open_login")).toBe(steps[0]?.id);
    expect(steps[1]?.id).toBe("fresh");
  });
});

import { bindingOfFill, envNameProblem, parseSecretReference, rebind } from "./import-review.logic";

describe("rebind", () => {
  const steps = SAMPLE_STEPS;
  const secretEnv = { PASSWORD: "${{ secrets.old_pw }}" };

  it("reads the current binding of a sensitive fill", () => {
    expect(bindingOfFill({ value: "${{ env.PASSWORD }}", secretEnv })).toEqual({ envName: "PASSWORD", secretName: "old_pw" });
    expect(bindingOfFill({ value: "", secretEnv })).toEqual({ envName: "", secretName: "" });
    expect(parseSecretReference({ text: "${{ secrets.a-b }}" })).toBe("a-b");
    expect(parseSecretReference({ text: "plain" })).toBeUndefined();
  });

  it("moves the mapping to a renamed env name and drops the unused old one", () => {
    const result = rebind({ steps, stepId: "fill_password", binding: { envName: "LOGIN_PASSWORD", secretName: "new_pw" }, secretEnv });
    expect(result.secretEnv).toEqual({ LOGIN_PASSWORD: "${{ secrets.new_pw }}" });
    expect(result.steps.find((step) => step.id === "fill_password")).toMatchObject({ value: "${{ env.LOGIN_PASSWORD }}" });
  });

  it("keeps the old env name while another step still reads it", () => {
    const withTwo = [...steps, { ...steps[2]!, id: "fill_again" }];
    const result = rebind({ steps: withTwo, stepId: "fill_password", binding: { envName: "OTHER", secretName: "x" }, secretEnv });
    expect(Object.keys(result.secretEnv).toSorted()).toEqual(["OTHER", "PASSWORD"]);
  });
});

describe("env names other steps read", () => {
  const fill = (id: string, envName: string) => ({ ...SAMPLE_STEPS[2]!, id, value: `\${{ env.${envName} }}` }) as (typeof SAMPLE_STEPS)[number];
  const steps = [fill("a", "PASSWORD"), fill("b", "PASS")];
  const secretEnv = { PASSWORD: "${{ secrets.prod_login }}", PASS: "${{ secrets.otp }}" };
  const valueOf = (result: ReturnType<typeof rebind>, id: string) =>
    result.steps.flatMap((step) => (step.id === id && step.type === "fill" ? [step.value] : []))[0];

  it("refuses a name another step reads as a different secret, and allows it for the same one", () => {
    const check = (envName: string, secretName: string) =>
      envNameProblem({ steps, stepId: "b", binding: { envName, secretName }, secretEnv });
    expect(check("PASSWORD", "otp")).toBe("Another step reads PASSWORD as the secret prod_login. Choose another name.");
    expect(check("PASSWORD", "prod_login")).toBeUndefined();
    expect(check("PASSWORD", "")).toBeUndefined();
    expect(check("PASSWORD_2", "otp")).toBeUndefined();
    expect(check("", "otp")).toContain("letters");
  });

  it("never changes what another step reads, also when a shared secret is replaced", () => {
    const clash = rebind({ steps, stepId: "b", binding: { envName: "PASSWORD", secretName: "otp" }, secretEnv });
    expect(clash.secretEnv).toEqual({ PASSWORD: "${{ secrets.prod_login }}", PASSWORD_2: "${{ secrets.otp }}" });
    expect(valueOf(clash, "b")).toBe("${{ env.PASSWORD_2 }}");
    const shared = [fill("a", "PASSWORD"), fill("b", "PASSWORD")];
    const replaced = rebind({ steps: shared, stepId: "b", binding: { envName: "PASSWORD", secretName: "new" }, secretEnv });
    expect(replaced.secretEnv.PASSWORD).toBe("${{ secrets.prod_login }}");
    expect(replaced.secretEnv.PASSWORD_2).toBe("${{ secrets.new }}");
  });

  it("drops the old name although another step reads a longer one", () => {
    const result = rebind({ steps, stepId: "b", binding: { envName: "OTP", secretName: "otp" }, secretEnv });
    expect(Object.keys(result.secretEnv)).toEqual(["PASSWORD", "OTP"]);
  });

  it("keeps the chosen secret when no name was typed, and adds no mapping without a secret", () => {
    const unbound = [{ ...fill("a", "X"), value: "" } as (typeof SAMPLE_STEPS)[number]];
    const picked = rebind({ steps: unbound, stepId: "a", binding: { envName: "", secretName: "otp" }, secretEnv: {} });
    expect(picked.secretEnv).toEqual({ PASSWORD: "${{ secrets.otp }}" });
    expect(valueOf(picked, "a")).toBe("${{ env.PASSWORD }}");
    const named = rebind({ steps: unbound, stepId: "a", binding: { envName: "OTP", secretName: "" }, secretEnv: {} });
    expect(named.secretEnv).toEqual({});
    expect(valueOf(named, "a")).toBe("${{ env.OTP }}");
  });

  it("the import review reports a clash with a step that stays, and between two imported ones", () => {
    const needs = [
      { stepId: "x", reason: "password-field", valueLength: 8 },
      { stepId: "y", reason: "password-field", valueLength: 8 },
    ] as const;
    const bindings = { x: { envName: "PASSWORD", secretName: "one" }, y: { envName: "OTHER", secretName: "two" } };
    expect(bindingProblems({ needs, bindings })).toEqual({});
    expect(Object.keys(bindingProblems({ needs, bindings, existingSteps: steps, secretEnv }))).toEqual(["x"]);
    const same = { x: { envName: "P", secretName: "one" }, y: { envName: "P", secretName: "two" } };
    expect(Object.keys(bindingProblems({ needs, bindings: same }))).toEqual(["x", "y"]);
    expect(allBound({ needs, bindings: { ...same, y: same.x } })).toBe(true);
  });
});

describe("env name suggestion", () => {
  it("names a token binding API_TOKEN and a password PASSWORD", () => {
    const bindings = defaultBindings({
      needs: [
        { stepId: "a", reason: "token-like-value", valueLength: 40 },
        { stepId: "b", reason: "password-field", valueLength: 8 },
        { stepId: "c", reason: "password-field", valueLength: 8 },
      ],
      existingEnv: {},
    });
    expect(bindings.a?.envName).toBe("API_TOKEN");
    expect(bindings.b?.envName).toBe("PASSWORD");
    expect(bindings.c?.envName).toBe("PASSWORD_2");
  });
});
