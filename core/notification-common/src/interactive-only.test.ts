import { describe, expect, test } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { notificationContract } from "./rpc-contract";

/**
 * What only the person themselves may change, in their own signed-in session:
 * where notifications are delivered. Such a change outlives the
 * access token that would have made it. A procedure that joins or leaves the
 * list does so here, on purpose.
 */
const INTERACTIVE_ONLY = [
  "claimChatLink",
  "confirmChannelIdentityCode",
  "confirmChatLink",
  "confirmTeamChannel",
  "createTeamChannel",
  "deleteTeamChannel",
  "disconnectChannelIdentity",
  "getDeliveryOAuthUrl",
  "respondToChannelIdentitySuggestion",
  "sendTeamChannelCode",
  "setUserDeliveryPreference",
  "startChannelIdentityCode",
  "startChannelIdentitySignIn",
  "unlinkDeliveryChannel",
  "unlinkMyChatAccount",
  "updateTeamChannel",
];

describe("interactive-only procedures", () => {
  test("are exactly these", () => {
    const procedures: Record<string, { "~orpc": { meta: ProcedureMetadata } }> = notificationContract;
    const declared = Object.entries(procedures)
      .filter(([, procedure]) => procedure["~orpc"].meta.interactiveOnly)
      .map(([name]) => name);
    expect(declared.toSorted()).toEqual(INTERACTIVE_ONLY);
  });
});
