import { describe, expect, test } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import { catalogAccess } from "@checkstack/catalog-common";
import type { SystemAccessResolver } from "@checkstack/triage-backend";
import {
  createOnCallTaskSource,
  deriveOnCallAssignments,
  isOnCallLabel,
  onCallTasks,
} from "./triage-on-call";

const contacts = [
  { systemId: "s2", systemName: "search", label: "Primary on call" },
  { systemId: "s1", systemName: "checkout", label: "On-Call" },
  { systemId: "s3", systemName: "edge", label: "Team Lead" },
  { systemId: "s4", systemName: "ledger", label: null },
];

const user = (accessRules: string[]): AuthUser =>
  ({ type: "user", id: "u1", accessRules, teamIds: [] }) as unknown as AuthUser;

describe("isOnCallLabel", () => {
  test("matches on-call spellings only", () => {
    expect(isOnCallLabel({ label: "On-Call" })).toBe(true);
    expect(isOnCallLabel({ label: "oncall" })).toBe(true);
    expect(isOnCallLabel({ label: "Primary on call" })).toBe(true);
    expect(isOnCallLabel({ label: "Team Lead" })).toBe(false);
    expect(isOnCallLabel({ label: null })).toBe(false);
  });
});

describe("deriveOnCallAssignments", () => {
  test("keeps on-call contacts, sorted by system name", () => {
    expect(
      deriveOnCallAssignments({ contacts, systemIds: null }).map(
        (a) => a.systemId,
      ),
    ).toEqual(["s1", "s2"]);
  });

  test("restricts to the scope's systems", () => {
    expect(
      deriveOnCallAssignments({ contacts, systemIds: ["s2"] }).map(
        (a) => a.systemId,
      ),
    ).toEqual(["s2"]);
    expect(deriveOnCallAssignments({ contacts, systemIds: [] })).toEqual([]);
  });
});

describe("onCallTasks", () => {
  test("one on_call task per assignment with a system link", () => {
    const tasks = onCallTasks({
      assignments: deriveOnCallAssignments({ contacts, systemIds: ["s1"] }),
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({
      localId: "on-call:s1",
      kind: "on_call",
      title: "You are on call for checkout",
      detail: "On-Call",
      systemId: "s1",
    });
    expect(tasks[0].href).toContain("s1");
  });
});

describe("createOnCallTaskSource", () => {
  const reader = { listUserContacts: async () => contacts };
  const resolver: SystemAccessResolver = {
    accessibleSystemIds: async ({ systemIds }) =>
      systemIds.filter((id) => id === "s1"),
  };
  const source = createOnCallTaskSource({ reader, resolver });
  const globalRule = `${catalogAccess.system.read.pluginId}.${catalogAccess.system.read.id}`;

  test("a global reader sees every on-call system", async () => {
    const result = await source.readForPrincipal({
      principal: user([globalRule]),
      systemIds: null,
    });
    expect(result.tasks.map((t) => t.systemId)).toEqual(["s1", "s2"]);
  });

  test("a team-scoped user only sees systems they can read", async () => {
    const result = await source.readForPrincipal({
      principal: user([]),
      systemIds: null,
    });
    expect(result.tasks.map((t) => t.systemId)).toEqual(["s1"]);
  });

  test("services and applications have no on-call tasks", async () => {
    const result = await source.readForPrincipal({
      principal: { type: "service", pluginId: "x" } as AuthUser,
      systemIds: null,
    });
    expect(result).toEqual({ accessible: true, tasks: [] });
  });
});
