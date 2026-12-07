import { describe, expect, it } from "bun:test";
import {
  decideProvenanceEvent,
  previousHashOf,
  type PreviousProvenanceState,
} from "./provenance-event.logic";

const synced = (hash: string): PreviousProvenanceState => ({
  hash,
  status: "synced",
  errorMessage: null,
  entityId: "sys-1",
});

describe("decideProvenanceEvent", () => {
  it("records created on the first successful reconcile", () => {
    expect(
      decideProvenanceEvent({
        previous: undefined,
        next: { status: "synced", hash: "h1", entityId: "sys-1" },
      }),
    ).toBe("created");
  });

  it("records created when a failed first create finally applies", () => {
    expect(
      decideProvenanceEvent({
        previous: {
          hash: "h1",
          status: "error",
          errorMessage: "boom",
          entityId: "pending-abc",
        },
        next: { status: "synced", hash: "h1", entityId: "sys-1" },
      }),
    ).toBe("created");
  });

  it("records updated when the content hash changed", () => {
    expect(
      decideProvenanceEvent({
        previous: synced("h1"),
        next: { status: "synced", hash: "h2", entityId: "sys-1" },
      }),
    ).toBe("updated");
  });

  it("records updated when the same content applies after a failure", () => {
    expect(
      decideProvenanceEvent({
        previous: { ...synced("h1"), status: "error", errorMessage: "x" },
        next: { status: "synced", hash: "h1", entityId: "sys-1" },
      }),
    ).toBe("updated");
  });

  it("never records a no-op resync of the same synced hash", () => {
    expect(
      decideProvenanceEvent({
        previous: synced("h1"),
        next: { status: "synced", hash: "h1", entityId: "sys-1" },
      }),
    ).toBeUndefined();
  });

  it("records failed once per distinct failure, not on every retry", () => {
    expect(
      decideProvenanceEvent({
        previous: synced("h1"),
        next: {
          status: "error",
          hash: "h2",
          errorMessage: "bad spec",
          entityId: "sys-1",
        },
      }),
    ).toBe("failed");
    const failedBefore = {
      ...synced("h2"),
      status: "error" as const,
      errorMessage: "bad spec",
    };
    expect(
      decideProvenanceEvent({
        previous: failedBefore,
        next: {
          status: "error",
          hash: "h2",
          errorMessage: "bad spec",
          entityId: "sys-1",
        },
      }),
    ).toBeUndefined();
    expect(
      decideProvenanceEvent({
        previous: failedBefore,
        next: {
          status: "error",
          hash: "h2",
          errorMessage: "another error",
          entityId: "sys-1",
        },
      }),
    ).toBe("failed");
  });

  it("does not record failures of an entity that never existed", () => {
    expect(
      decideProvenanceEvent({
        previous: undefined,
        next: {
          status: "error",
          hash: "h1",
          errorMessage: "boom",
          entityId: "pending-abc",
        },
      }),
    ).toBeUndefined();
  });
});

describe("previousHashOf", () => {
  it("is null without real previous content", () => {
    expect(previousHashOf(undefined)).toBeNull();
    expect(previousHashOf(synced(""))).toBeNull();
    expect(previousHashOf(synced("h1"))).toBe("h1");
  });
});
