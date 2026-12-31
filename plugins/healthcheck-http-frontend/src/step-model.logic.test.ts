import { describe, expect, it } from "bun:test";
import {
  STEP_ID_PATTERN,
  type RequestStep,
} from "@checkstack/healthcheck-http-common";
import {
  duplicateStep,
  idFollowsName,
  isExtractSensitive,
  newExtract,
  newRequestStep,
  renameStep,
  renameStepId,
  setExtractSensitive,
  slugifyStepId,
  stepVariableGroups,
  summarizeRequest,
  uniqueStepId,
  validateStepIdInput,
  variableGroupsBefore,
} from "./step-model.logic";

const step = (patch: Partial<RequestStep> & Pick<RequestStep, "id">): RequestStep => ({
  type: "request",
  name: patch.id,
  method: "GET",
  url: "https://x.test/",
  ...patch,
});

describe("slugifyStepId", () => {
  it("reads like the name", () => {
    expect(slugifyStepId({ name: "Log in" })).toBe("log_in");
    expect(slugifyStepId({ name: "  GET /api/me?x=1 " })).toBe("get_api_me_x_1");
  });

  it("drops accents, trims and caps at 32 characters", () => {
    expect(slugifyStepId({ name: "Prüfe Übersicht" })).toBe("prufe_ubersicht");
    const long = slugifyStepId({ name: "a".repeat(20) + " " + "b".repeat(20) });
    expect(long.length).toBeLessThanOrEqual(32);
    expect(long.endsWith("_")).toBe(false);
  });

  it("falls back for a name without letters or digits", () => {
    expect(slugifyStepId({ name: "???" })).toBe("step");
    expect(slugifyStepId({ name: "" })).toBe("step");
  });

  it("always yields a valid step id", () => {
    for (const name of ["Log in", "Ünï", "x".repeat(80), "1 2 3", "!!", "a--b", "Z"]) {
      expect(STEP_ID_PATTERN.test(slugifyStepId({ name }))).toBe(true);
    }
  });
});

describe("uniqueStepId", () => {
  it("suffixes a taken id and stays within 32 characters", () => {
    expect(uniqueStepId({ base: "login", taken: new Set(["login"]) })).toBe("login_2");
    expect(uniqueStepId({ base: "login", taken: new Set(["login", "login_2"]) })).toBe("login_3");
    const base = "a".repeat(32);
    const id = uniqueStepId({ base, taken: new Set([base]) });
    expect(id.length).toBe(32);
    expect(id.endsWith("_2")).toBe(true);
  });
});

describe("newRequestStep", () => {
  it("gets a readable unique id", () => {
    const first = newRequestStep({ steps: [] });
    expect(first).toMatchObject({ type: "request", id: "new_request", name: "New request", method: "GET", url: "" });
    const second = newRequestStep({ steps: [first] });
    expect(second.id).toBe("new_request_2");
  });
});

describe("summarizeRequest", () => {
  it("shows the method and the path", () => {
    expect(summarizeRequest({ step: step({ id: "a", url: "https://api.example.com/api/me" }) })).toBe("GET /api/me");
    expect(summarizeRequest({ step: step({ id: "a", method: "POST", url: "https://x.test/login?next=%2F" }) })).toBe("POST /login?next=%2F");
  });

  it("drops a leading template and keeps the rest", () => {
    expect(summarizeRequest({ step: step({ id: "a", url: "{{ environment.baseUrl }}/me" }) })).toBe("GET /me");
    expect(summarizeRequest({ step: step({ id: "a", url: "${{ env.BASE }}/v1/ping" }) })).toBe("GET /v1/ping");
  });

  it("handles a bare host and an empty URL", () => {
    expect(summarizeRequest({ step: step({ id: "a", url: "https://x.test" }) })).toBe("GET /");
    expect(summarizeRequest({ step: step({ id: "a", url: "" }) })).toBe("GET (no URL yet)");
  });
});

describe("renameStepId", () => {
  const steps: RequestStep[] = [
    step({ id: "login", extract: [{ from: "jsonPath", expression: "$.t", variable: "token" }] }),
    step({
      id: "me",
      url: "https://x.test/users/${{ steps.login.token }}",
      headers: [{ name: "Authorization", value: "Bearer ${{ steps.login.token }}" }],
      body: '{"t":"${{ steps.login.token }}","k":"${{ env.KEY }}"}',
    }),
  ];

  it("points the references of later steps at the new id", () => {
    const next = renameStepId({ steps, index: 0, id: "log_in" });
    expect(next[0]?.id).toBe("log_in");
    expect(next[1]?.url).toBe("https://x.test/users/${{ steps.log_in.token }}");
    expect(next[1]?.headers?.[0]?.value).toBe("Bearer ${{ steps.log_in.token }}");
    expect(next[1]?.body).toBe('{"t":"${{ steps.log_in.token }}","k":"${{ env.KEY }}"}');
  });

  it("leaves other steps' references alone", () => {
    const next = renameStepId({ steps, index: 1, id: "who" });
    expect(next[0]).toEqual(steps[0] as RequestStep);
    expect(next[1]?.url).toBe(steps[1]?.url ?? "");
  });
});

describe("renameStep", () => {
  it("the id follows the name while it has not been edited", () => {
    const steps = [step({ id: "new_request", name: "New request" })];
    const next = renameStep({ steps, index: 0, name: "Log in" });
    expect(next[0]).toMatchObject({ name: "Log in", id: "log_in" });
  });

  it("keeps references in later steps working when the id follows", () => {
    const steps = [
      step({ id: "login", name: "Login", extract: [{ from: "header", expression: "x", variable: "csrf" }] }),
      step({ id: "next", name: "next", url: "https://x.test/${{ steps.login.csrf }}" }),
    ];
    const next = renameStep({ steps, index: 0, name: "Sign in" });
    expect(next[0]?.id).toBe("sign_in");
    expect(next[1]?.url).toBe("https://x.test/${{ steps.sign_in.csrf }}");
  });

  it("keeps an id the user set by hand", () => {
    const steps = [step({ id: "auth", name: "Log in" })];
    expect(renameStep({ steps, index: 0, name: "Sign in" })[0]?.id).toBe("auth");
  });

  it("keeps the id unique", () => {
    const steps = [step({ id: "log_in", name: "Log in" }), step({ id: "x", name: "x" })];
    const next = renameStep({ steps, index: 1, name: "Log in" });
    expect(next[1]?.id).toBe("log_in_2");
  });

  it("idFollowsName recognizes a uniqueness suffix", () => {
    expect(idFollowsName({ step: step({ id: "log_in_2", name: "Log in" }) })).toBe(true);
    expect(idFollowsName({ step: step({ id: "auth", name: "Log in" }) })).toBe(false);
  });
});

describe("validateStepIdInput", () => {
  const steps = [step({ id: "a" }), step({ id: "b" })];
  it("enforces the stored rules and uniqueness", () => {
    expect(validateStepIdInput({ steps, index: 0, id: "ok_1" })).toBeUndefined();
    expect(validateStepIdInput({ steps, index: 0, id: "a" })).toBeUndefined();
    expect(validateStepIdInput({ steps, index: 0, id: "" })).toMatch(/Enter an id/);
    expect(validateStepIdInput({ steps, index: 0, id: "Log-in" })).toMatch(/a-z, 0-9 and underscore/);
    expect(validateStepIdInput({ steps, index: 0, id: "x".repeat(33) })).toMatch(/1 to 32/);
    expect(validateStepIdInput({ steps, index: 0, id: "b" })).toMatch(/already uses/);
  });
});

describe("duplicateStep", () => {
  it("copies the step with a fresh name and id, sharing nothing", () => {
    const steps = [step({ id: "login", name: "Log in", headers: [{ name: "A", value: "1" }] })];
    const copy = duplicateStep({ steps, index: 0 });
    expect(copy).toMatchObject({ name: "Log in copy", id: "log_in_copy" });
    expect(copy.headers).toEqual(steps[0]?.headers);
    expect(copy.headers).not.toBe(steps[0]?.headers);
  });
});

describe("extract sensitivity", () => {
  it("defaults like the backend: headers, cookies and credential-like names", () => {
    expect(isExtractSensitive({ extract: { from: "header", expression: "x", variable: "a" } })).toBe(true);
    expect(isExtractSensitive({ extract: { from: "cookie", expression: "x", variable: "a" } })).toBe(true);
    expect(isExtractSensitive({ extract: { from: "jsonPath", expression: "$.t", variable: "api_token" } })).toBe(true);
    expect(isExtractSensitive({ extract: { from: "jsonPath", expression: "$.id", variable: "userId" } })).toBe(false);
  });

  it("an explicit choice wins and one equal to the default is not stored", () => {
    const extract = { from: "jsonPath" as const, expression: "$.id", variable: "userId" };
    const forced = setExtractSensitive({ extract, sensitive: true });
    expect(forced.sensitive).toBe(true);
    expect(isExtractSensitive({ extract: forced })).toBe(true);
    const back = setExtractSensitive({ extract: forced, sensitive: false });
    expect("sensitive" in back).toBe(false);
    const unmasked = setExtractSensitive({
      extract: { from: "header", expression: "x", variable: "csrf" },
      sensitive: false,
    });
    expect(unmasked.sensitive).toBe(false);
  });
});

describe("variables", () => {
  const steps = [
    step({ id: "login", name: "Log in", extract: [{ from: "jsonPath", expression: "$.t", variable: "token" }] }),
    step({ id: "me", name: "Me", extract: [{ from: "jsonPath", expression: "$.id", variable: "id" }] }),
    step({ id: "last" }),
  ];

  it("lists each step's extracted variables with their mask state", () => {
    const groups = stepVariableGroups({ steps });
    expect(groups[0]?.variables[0]).toMatchObject({ name: "token", sensitive: true });
    expect(groups[1]?.variables[0]).toMatchObject({ name: "id", sensitive: false });
    expect(groups[2]?.variables).toEqual([]);
  });

  it("only offers the steps before the one being edited", () => {
    expect(variableGroupsBefore({ steps, index: 0 })).toEqual([]);
    expect(variableGroupsBefore({ steps, index: 2 }).map((group) => group.stepId)).toEqual(["login", "me"]);
  });

  it("names a free variable for a new extract row", () => {
    expect(newExtract({ existing: [] }).variable).toBe("value");
    expect(
      newExtract({ existing: [{ from: "jsonPath", expression: "$.a", variable: "value" }] }).variable,
    ).toBe("value_2");
  });
});
