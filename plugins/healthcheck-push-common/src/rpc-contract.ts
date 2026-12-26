import { createClientDefinition, proc } from "@checkstack/common";
import { z } from "zod";
import { healthCheckAccess } from "@checkstack/healthcheck-common";
import { pluginMetadata } from "./plugin-metadata";
import {
  PushEndpointListSchema,
  PushListInputSchema,
  PushSliceInputSchema,
  PushTokenRevealSchema,
} from "./schema";

const TOKENS_NOT_FOR_AI =
  "Push tokens are credentials: they are minted and shown once in the UI only.";

/**
 * Management API for push-check endpoints. Authorization rides the health-check
 * configuration the endpoint belongs to (global rule or a team grant on that
 * configuration), exactly like editing the check itself.
 *
 * The ping endpoint itself (`/api/push/<token>`) is NOT part of this contract:
 * it is a raw HTTP handler authenticated by the token alone.
 */
export const pushContract = {
  listEndpoints: proc({
    docs: {
      summary: "List the ping endpoints of a push check on one system",
      description:
        "One entry per environment slice of the assignment. Never returns a token: a token is shown once, when it is created or replaced.",
    },
    ai: { exclude: TOKENS_NOT_FOR_AI },
    operationType: "query",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.read],
    instanceAccess: { by: "id", idParam: "configId" },
  })
    .input(PushListInputSchema)
    .output(PushEndpointListSchema),

  createEndpoint: proc({
    docs: {
      summary: "Create the ping endpoint of one slice of a push check",
      description:
        "Returns the token ONCE. Only its SHA-256 hash is stored, so it cannot be shown again; replace it to get a new one.",
      sideEffects: ["Starts the missed-call clock for this slice."],
      idempotent: false,
    },
    ai: { exclude: TOKENS_NOT_FOR_AI },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    instanceAccess: { by: "id", idParam: "configId" },
  })
    .input(PushSliceInputSchema)
    .output(PushTokenRevealSchema),

  rotateEndpoint: proc({
    docs: {
      summary: "Replace the token of one slice of a push check",
      description:
        "The old token stops working immediately. Returns the new token ONCE.",
      sideEffects: ["Invalidates the previous token."],
      idempotent: false,
    },
    ai: { exclude: TOKENS_NOT_FOR_AI },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    instanceAccess: { by: "id", idParam: "configId" },
  })
    .input(PushSliceInputSchema)
    .output(PushTokenRevealSchema),

  revokeEndpoint: proc({
    docs: {
      summary: "Remove the ping endpoint of one slice of a push check",
      sideEffects: ["The token stops working and the slice is no longer watched."],
      idempotent: true,
    },
    ai: { exclude: TOKENS_NOT_FOR_AI },
    operationType: "mutation",
    userType: "authenticated",
    access: [healthCheckAccess.configuration.manage],
    instanceAccess: { by: "id", idParam: "configId" },
  })
    .input(PushSliceInputSchema)
    .output(z.void()),
};

export type PushContract = typeof pushContract;

export const PushApi = createClientDefinition({ plugin: pluginMetadata, contract: pushContract });
