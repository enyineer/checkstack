import { describe, expect, test } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { authContract } from "./rpc-contract";

/**
 * What only the person themselves may do, in their own signed-in session:
 * change credentials, sessions, the contact address and who is in a team, and
 * read where they are signed in and which tokens they have. Such a change
 * outlives the access token that would have made it. A procedure that joins or leaves the
 * list does so here, on purpose.
 */
const INTERACTIVE_ONLY = [
  "addApplicationToTeam",
  "addTeamManager",
  "addUserToTeam",
  "createApplication",
  "createCredentialUser",
  "createLinkIntent",
  "createPersonalAccessToken",
  "decideAccountLinkRequests",
  "listMySessions",
  "listPersonalAccessTokens",
  "markEmailVerified",
  "regenerateApplicationSecret",
  "removeApplicationFromTeam",
  "removeTeamManager",
  "removeUserFromTeam",
  "reportLinkRequestNotMe",
  "revokeAllMyOtherSessions",
  "revokeAllUserSessions",
  "revokeMySession",
  "revokePersonalAccessToken",
  "revokeUserAccessTokens",
  "revokeUserSession",
  "setMcpOAuthSettings",
  "setUserDisabled",
  "updateCurrentUser",
];

describe("interactive-only procedures", () => {
  test("are exactly these", () => {
    const procedures: Record<string, { "~orpc": { meta: ProcedureMetadata } }> = authContract;
    const declared = Object.entries(procedures)
      .filter(([, procedure]) => procedure["~orpc"].meta.interactiveOnly)
      .map(([name]) => name);
    expect(declared.toSorted()).toEqual(INTERACTIVE_ONLY);
  });
});
