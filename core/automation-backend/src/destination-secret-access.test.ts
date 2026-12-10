import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  configString,
  secret,
  validateSecretIds,
  type AuthUser,
} from "@checkstack/backend-api";
import {
  AUTOMATION_SECRET_MARKER_PREFIX,
  SECRET_CLEAR_SENTINEL,
} from "@checkstack/common";
import {
  AutomationDefinitionSchema,
  type AutomationDefinition,
} from "@checkstack/automation-common";
import {
  findAutomationDestinationSecretConflicts,
  resolveAutomationDestinationSecretAccess,
} from "./destination-secret-access";

/**
 * Behavioral drift guard for the handler-enforced automation rule: a stored
 * step secret must not follow a changed destination unless the caller may.
 */

const hookSchema = z.object({
  url: configString({ "x-destination": true }),
  token: secret({ id: "token" }).optional(),
});
validateSecretIds({ schema: hookSchema, label: "test.hook" });
const getActionSchema = (id: string) =>
  id === "test.hook" ? hookSchema : undefined;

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
    const conflicts = findAutomationDestinationSecretConflicts({
      stored: twoSteps,
      incoming: def([
        { url: "https://a.example", token: MARKER },
        { url: "https://changed.example" },
      ]),
      getActionSchema,
    });
    expect(conflicts).toEqual({ changedDestinations: [], keptSecrets: [] });
  });
});
