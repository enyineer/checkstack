import { z } from "zod";
import { Versioned } from "@checkstack/common";
import type { AuthStrategy } from "@checkstack/auth-backend-api";
import type { AuthStrategyRegistry } from "./strategy-registry";

/**
 * Test fixtures for the router tests: a strategy with sensible defaults and an
 * in-memory registry that skips registration-time validation (so a test can
 * use any id and plugin).
 */
export function fixtureStrategy({
  id,
  ...overrides
}: Partial<AuthStrategy<unknown>> & { id: string }): AuthStrategy<unknown> {
  return {
    id,
    kind: "external",
    label: id,
    config: new Versioned({
      version: 1,
      schema: z.object({
        enabled: z.boolean().default(false).describe("Whether it is on."),
      }),
    }),
    clientFlow: { type: "redirect", target: `/login/${id}` },
    ...overrides,
  };
}

/** An in-memory registry over fixed strategies; `ownerOf` maps id to owning plugin. */
export function fixtureRegistry({
  strategies,
  ownerOf = {},
}: {
  strategies: readonly AuthStrategy<unknown>[];
  ownerOf?: Record<string, string>;
}): AuthStrategyRegistry {
  return {
    register: () => {
      throw new Error("fixtureRegistry is read-only");
    },
    list: () => [...strategies],
    get: ({ id }) => strategies.find((s) => s.id === id),
    ownedBy: ({ pluginId }) =>
      strategies.filter((s) => ownerOf[s.id] === pluginId),
    ofKind: ({ kind }) => strategies.filter((s) => s.kind === kind),
    localCredential: () =>
      strategies.find((s) => s.kind === "local-credential"),
  };
}

/** The email and password fixture most router tests need. */
export function fixturePasswordStrategy(): AuthStrategy<unknown> {
  return fixtureStrategy({
    id: "credential",
    kind: "local-credential",
    label: "Credentials",
    description: "Email and password authentication",
    requiresManualRegistration: true,
    defaultEnabled: true,
    clientFlow: undefined,
  });
}
