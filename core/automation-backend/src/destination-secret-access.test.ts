import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { type AuthUser } from "@checkstack/backend-api";
import {
  AUTOMATION_SECRET_MARKER_PREFIX,
  SECRET_CLEAR_SENTINEL,
  configString,
  secret,
  validateSecretIds,
} from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  type AutomationDefinition,
} from "@checkstack/automation-common";
import {
  resolveAutomationDestinationSecretAccess,
  resolveStepSecretAccess,
} from "./destination-secret-access";

/**
 * Behavioral drift guard for the handler-enforced automation rule: a stored
 * step secret is not sent or read anywhere new unless the caller may use secrets.
 */

const hookSchema = z.object({
  url: configString({ "x-destination": true }),
  token: secret({ id: "token" }).optional(),
});
validateSecretIds({ schema: hookSchema, label: "test.hook" });
const scriptSchema = z.object({
  script: z.string(),
  timeoutMs: z.number().optional(),
  secretEnv: z.record(z.string(), z.string()).optional(),
});
const getActionSchema = (id: string) =>
  id === "test.hook" ? hookSchema : id === "test.script" ? scriptSchema : undefined;

const MARKER = `${AUTOMATION_SECRET_MARKER_PREFIX}tok-1:token`;
const OTHER_MARKER = `${AUTOMATION_SECRET_MARKER_PREFIX}tok-2:token`;

const def = (steps: Array<Record<string, unknown>>): AutomationDefinition =>
  AutomationDefinitionSchema.parse({
    name: "Hook",
    triggers: [{ event: "test.event" }],
    conditions: [],
    actions: steps.map((config) => ({ action: "test.hook", config })),
  });

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});
const teamOnly = user([]);
const service: AuthUser = { type: "service", pluginId: "gitops" };

const stored = def([{ url: "https://a.example", token: MARKER }]);

const decide = (incoming: AutomationDefinition, who: AuthUser = teamOnly) =>
  resolveAutomationDestinationSecretAccess({
    user: who,
    stored,
    incoming,
    getActionSchema,
  });

describe("automation destination + kept secret guard", () => {
  it("denies changing the URL while keeping the stored marker", () => {
    const verdict = decide(def([{ url: "https://evil.example", token: MARKER }]));
    expect(verdict.allowed).toBe(false);
    if (!verdict.allowed) {
      expect(verdict.secretFields).toEqual(["actions[0].config.token"]);
      expect(verdict.destinationFields).toEqual(["actions[0].config.url"]);
      expect(verdict.message).toStartWith("Re-enter token when changing url.");
    }
  });

  it("denies a blank / absent secret (keep) with a changed URL", () => {
    expect(decide(def([{ url: "https://evil.example", token: "" }])).allowed).toBe(false);
    expect(decide(def([{ url: "https://evil.example" }])).allowed).toBe(false);
  });

  it("denies a new step that carries a copied stored marker", () => {
    const verdict = decide(
      def([
        { url: "https://a.example", token: MARKER },
        { url: "https://evil.example", token: OTHER_MARKER },
      ]),
    );
    expect(verdict.allowed).toBe(false);
  });

  it("allows re-entering or clearing the secret, or keeping it at the same URL", () => {
    expect(decide(def([{ url: "https://evil.example", token: "new-token" }])).allowed).toBe(true);
    expect(decide(def([{ url: "https://evil.example", token: SECRET_CLEAR_SENTINEL }])).allowed).toBe(true);
    expect(decide(def([{ url: "https://a.example", token: MARKER }])).allowed).toBe(true);
  });

  it("allows global managers, secret-reference holders, wildcard admins and services", () => {
    const moved = def([{ url: "https://evil.example", token: MARKER }]);
    expect(decide(moved, user(["automation.automation.manage"])).allowed).toBe(true);
    expect(decide(moved, user(["secrets.secret-reference.operate"])).allowed).toBe(true);
    expect(decide(moved, user(["*"])).allowed).toBe(true);
    expect(decide(moved, service).allowed).toBe(true);
  });

  it("is per step: one step's URL change does not conflict with another step's secret", () => {
    const twoSteps = def([
      { url: "https://a.example", token: MARKER },
      { url: "https://b.example" },
    ]);
    const verdict = resolveAutomationDestinationSecretAccess({
      user: teamOnly,
      stored: twoSteps,
      incoming: def([
        { url: "https://a.example", token: MARKER },
        { url: "https://changed.example" },
      ]),
      getActionSchema,
    });
    expect(verdict.allowed).toBe(true);
  });
});

describe("a secret is authorized per use, not per name", () => {
  const REF = "${{ secrets.PROD }}";
  type Step = { id?: string; action: string; config: Record<string, unknown> };
  const steps = (actions: Step[]): AutomationDefinition =>
    AutomationDefinitionSchema.parse({
      name: "Hook",
      triggers: [{ event: "test.event" }],
      conditions: [],
      actions,
    });
  const hook = (url: string, token: string | undefined, id?: string): Step => ({
    id,
    action: "test.hook",
    config: { url, token },
  });
  const script = (body: string, id?: string): Step => ({
    id,
    action: "test.script",
    config: { script: body, secretEnv: { P: REF } },
  });
  const verdict = (before: Step[], after: Step[], who: AuthUser = teamOnly) =>
    resolveAutomationDestinationSecretAccess({
      user: who,
      stored: steps(before),
      incoming: steps(after),
      getActionSchema,
    });

  const A = "https://a.example";
  const B = "https://b.example";
  const cases: Array<[string, Step[], Step[]]> = [
    ["a new step of another action", [hook(A, REF)], [hook(A, REF), script("x")]],
    ["a new step with another address", [hook(A, REF, "h")], [hook(A, REF, "h"), hook(B, REF, "n")]],
    ["a renamed step with another address", [hook(A, REF, "h")], [hook(B, REF, "other")]],
    ["a changed script that reads it", [script("x", "s")], [script("y", "s")]],
    ["a renamed step with a changed script", [script("x", "s")], [script("y", "t")]],
    ["a kept secret sent to the address of another step", [hook(A, REF, "h"), hook(B, undefined, "i")], [hook(B, undefined, "h")]],
  ];
  for (const [name, before, after] of cases) {
    it(`refuses ${name}, unless the caller may use secrets`, () => {
      const refused = verdict(before, after);
      expect(refused.allowed).toBe(false);
      if (!refused.allowed) expect(refused.secretFields.length).toBeGreaterThan(0);
      expect(verdict(before, after, user(["secrets.secret-reference.operate"])).allowed).toBe(true);
      expect(verdict(before, after, user(["automation.automation.manage"])).allowed).toBe(true);
    });
  }

  it("allows the same use when steps are renamed, copied, moved or removed", () => {
    const before = [hook(A, REF), hook(B, REF), script("x")];
    expect(verdict(before, [hook(B, REF), script("x")]).allowed).toBe(true);
    expect(verdict(before, [script("x", "s"), hook(B, REF), hook(A, REF, "a")]).allowed).toBe(true);
    expect(verdict(before, [...before, hook(A, REF)]).allowed).toBe(true);
  });

  it("allows edits that no secret can follow", () => {
    const slower: Step = { ...script("x", "s"), config: { ...script("x").config, timeoutMs: 5 } };
    expect(verdict([script("x", "s")], [slower]).allowed).toBe(true);
    expect(verdict([script("x", "s")], [script("x", "s"), hook(B, "typed")]).allowed).toBe(true);
  });

  it("names every refused step at once", () => {
    const refused = verdict([hook(A, REF, "h"), script("x", "s")], [hook(B, REF, "h"), script("y", "s")]);
    expect(refused).toMatchObject({
      allowed: false,
      secretFields: ["actions[0].config.token", "actions[1].config.secretEnv.P"],
      destinationFields: ["actions[0].config.url", "actions[1].config.script"],
    });
  });

  it("holds a tested step to the same rule", () => {
    const test = (step: Step) =>
      resolveStepSecretAccess({
        user: teamOnly,
        path: "action.config",
        step,
        stored: steps([hook(A, REF, "h"), script("x", "s")]),
        getActionSchema,
      }).allowed;
    expect(test(hook(A, REF))).toBe(true);
    expect(test(script("x"))).toBe(true);
    expect(test(hook(B, "typed"))).toBe(true);
    expect(test(hook(B, REF))).toBe(false);
    expect(test(script("y"))).toBe(false);
  });
});
