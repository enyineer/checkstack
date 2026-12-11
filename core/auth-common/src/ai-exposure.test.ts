import { describe, expect, it } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { authContract } from "./rpc-contract";

type Meta = {
  userType?: string;
  ai?: {
    effect?: string;
    description?: string;
    name?: string;
    core?: boolean;
    exclude?: string;
    handTool?: { name: string };
  };
};

const procedures = authContract as unknown as Record<
  string,
  { "~orpc": { meta: Meta } }
>;
const metaOf = (key: string): Meta => procedures[key]["~orpc"].meta;

const EXPOSABLE_USER_TYPES = new Set(["public", "authenticated", "user"]);
const exposableKeys = Object.keys(procedures).filter((key) =>
  EXPOSABLE_USER_TYPES.has(metaOf(key).userType ?? ""),
);

const EXCLUDED = [
  "regenerateApplicationSecret",
  "createCredentialUser",
  "reloadAuth",
  // Sessions & connected apps: IP/device data and credential revocation stay
  // out of model transcripts and out of agent reach.
  "listMySessions",
  "revokeMySession",
  "revokeAllMyOtherSessions",
  "listUserSessions",
  "revokeUserSession",
  "revokeAllUserSessions",
  "listOAuthClients",
  "deleteOAuthClient",
  // An agent must never mint a credential.
  "createPersonalAccessToken",
  // Connect is a browser flow through the identity provider.
  "createLinkIntent",
  // "This wasn't me" is the account owner's own judgement about a sign-in
  // attempt; an agent must neither read nor decide it for them.
  "getMyLinkRequest",
  "reportLinkRequestNotMe",
];

const EFFECTS: Record<string, string> = {
  getUsers: "read",
  listPersonalAccessTokens: "read",
  revokePersonalAccessToken: "destructive",
  getTeams: "read",
  getRoles: "read",
  listObjectRelations: "read",
  canManageObjectAccess: "read",
  createTeam: "mutate",
  createApplication: "mutate",
  updateUserRoles: "mutate",
  writeRelation: "mutate",
  setCreateGrant: "mutate",
  updateStrategy: "mutate",
  deleteUser: "destructive",
  deleteRole: "destructive",
  deleteTeam: "destructive",
  deleteApplication: "destructive",
  removeRelation: "destructive",
  removeUserFromTeam: "destructive",
  markEmailVerified: "mutate",
  listAccountLinkRequests: "read",
  decideAccountLinkRequests: "mutate",
  getIdentityAuditLog: "read",
  listMySignInMethods: "read",
};

describe("auth-common AI exposure", () => {
  it("declares `ai` on every exposable procedure", () => {
    const missing = exposableKeys.filter((key) => !metaOf(key).ai);
    expect(missing).toEqual([]);
  });

  it("excludes exactly the credential and plumbing procedures, with reasons", () => {
    const excluded = exposableKeys.filter((key) => metaOf(key).ai?.exclude);
    expect([...excluded].sort()).toEqual([...EXCLUDED].sort());
    for (const key of excluded) {
      expect(metaOf(key).ai?.exclude?.length).toBeGreaterThan(20);
    }
  });

  for (const [key, effect] of Object.entries(EFFECTS)) {
    it(`${key} has effect ${effect}`, () => {
      expect(metaOf(key).ai?.effect).toBe(effect);
    });
  }

  it("keeps descriptions calm and placeholders resolvable", () => {
    const names = new Set(
      exposableKeys
        .filter((key) => !metaOf(key).ai?.exclude)
        .map((key) => metaOf(key).ai?.name ?? `auth.${key}`),
    );
    for (const key of exposableKeys) {
      const ai = metaOf(key).ai;
      if (!ai || ai.exclude || ai.handTool) continue;
      expect(ai.description?.trim().length).toBeGreaterThan(0);
      expect(ai.description).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({
        text: ai.description ?? "",
      })) {
        expect(names.has(ref)).toBe(true);
      }
    }
  });

  it("createApplication is exposed but its secret never reaches the model", () => {
    const ai = metaOf("createApplication").ai as {
      projectResult?: (output: unknown) => unknown;
    };
    expect(typeof ai.projectResult).toBe("function");
    const shaped = ai.projectResult?.({
      application: { id: "a1" },
      secret: "hunter2",
    });
    expect(JSON.stringify(shaped)).not.toContain("hunter2");
  });

  it("keeps the core set small", () => {
    const core = exposableKeys.filter((key) => metaOf(key).ai?.core);
    expect(core.length).toBeLessThanOrEqual(2);
  });
});
