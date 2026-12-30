import { afterEach, describe, expect, it } from "bun:test";
import type { SafeDatabase } from "@checkstack/backend-api";
import type * as schema from "../schema";
import {
  appendProvenanceEvent,
  bindSyncEventListener,
  type NewProvenanceEvent,
} from "./provenance-events";

/** A chain that answers every drizzle call shape the append path uses. */
function fakeDb(): SafeDatabase<typeof schema> {
  const chain: Record<string, unknown> = {};
  for (const name of ["from", "where", "orderBy", "values", "limit"]) {
    chain[name] = () => chain;
  }
  chain.then = (resolve: (value: unknown[]) => void) => resolve([]);
  return {
    insert: () => chain,
    select: () => chain,
    delete: () => chain,
  } as unknown as SafeDatabase<typeof schema>;
}

const event: NewProvenanceEvent = {
  provenanceId: "p1",
  namespace: "checkstack.dev",
  kind: "System",
  entityId: "sys-1",
  entityName: "api",
  providerId: "prov-1",
  repository: "org/repo",
  filePath: "systems/api.yaml",
  hash: "abc",
  previousHash: null,
  outcome: "created",
  errorMessage: null,
};

describe("appendProvenanceEvent announcements", () => {
  afterEach(() => bindSyncEventListener(undefined));

  it("tells the bound listener which entity got an event", async () => {
    const seen: unknown[] = [];
    bindSyncEventListener((announced) => seen.push(announced));
    await appendProvenanceEvent({ db: fakeDb(), event });
    expect(seen).toEqual([
      { namespace: "checkstack.dev", kind: "System", entityId: "sys-1" },
    ]);
  });

  it("works without a listener", async () => {
    await appendProvenanceEvent({ db: fakeDb(), event });
  });

  it("a throwing listener never fails the sync", async () => {
    bindSyncEventListener(() => {
      throw new Error("bus down");
    });
    await appendProvenanceEvent({ db: fakeDb(), event });
  });
});
