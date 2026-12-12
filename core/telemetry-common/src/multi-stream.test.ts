import { describe, expect, it } from "bun:test";
import type { ReadScope } from "@checkstack/common";
import {
  MAX_COUNTED_STREAMS,
  MAX_SCOPED_STREAMS,
  streamMatchesEnvironment,
  decideStreamReadScope,
  resolveStreamScopeCandidates,
} from "./multi-stream";

/**
 * Behavioural drift guard for the multi-stream read authorization (rlac.md:
 * "behavioral tests are the drift guard"). The middleware resolves the
 * caller's read scope per principal kind: a global read rule is "all" (minus
 * private streams without a grant), a team grant is the granted ids, neither
 * is empty, and a service is unrestricted. A scope that was never resolved
 * cannot reach the decision (the type requires one).
 */

const ALL = ["s1", "s2", "s3"];

const SCOPES: Record<
  "global" | "team" | "neither" | "service" | "global-private",
  ReadScope
> = {
  global: { kind: "all", except: [] },
  "global-private": { kind: "all", except: ["s3"] },
  team: { kind: "ids", ids: ["s2"] },
  neither: { kind: "ids", ids: [] },
  service: { kind: "all", except: [] },
};

function decide(kind: keyof typeof SCOPES, explicitIds: string[] = []) {
  return decideStreamReadScope({
    readScope: SCOPES[kind],
    candidateIds: ALL,
    explicitIds,
  });
}

describe("decideStreamReadScope", () => {
  it("a global read-rule holder reads every candidate", async () => {
    const decision = decide("global");
    expect(decision.authorizedIds).toEqual(ALL);
    expect(decision.deniedIds).toEqual([]);
  });

  it("a team-grant holder reads only the granted streams", async () => {
    const decision = decide("team", ["s1", "s2"]);
    expect(decision.authorizedIds).toEqual(["s2"]);
    expect(decision.deniedIds).toEqual(["s1"]);
  });

  it("a caller with neither a rule nor a grant reads nothing", async () => {
    const decision = decide("neither", ["s3"]);
    expect(decision.authorizedIds).toEqual([]);
    expect(decision.deniedIds).toEqual(["s3"]);
  });

  it("a service reads every candidate without consulting grants", async () => {
    const decision = decide("service");
    expect(decision.authorizedIds).toEqual(ALL);
  });

  it("a global-rule holder never reads a private stream without a grant", () => {
    const decision = decide("global-private", ["s3"]);
    expect(decision.authorizedIds).toEqual(["s1", "s2"]);
    expect(decision.deniedIds).toEqual(["s3"]);
  });

  it("never reports an implicit (unnamed) stream as denied", async () => {
    const decision = decide("team");
    expect(decision.deniedIds).toEqual([]);
  });

  it("caps the scope and flags truncation", async () => {
    const many = Array.from({ length: MAX_SCOPED_STREAMS + 3 }, (_, i) => `x${i}`);
    const decision = decideStreamReadScope({
      readScope: SCOPES.service,
      candidateIds: many,
      explicitIds: [],
    });
    expect(decision.authorizedIds).toHaveLength(MAX_SCOPED_STREAMS);
    expect(decision.truncated).toBe(true);
  });
});

describe("resolveStreamScopeCandidates", () => {
  const streams = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
  ];
  const links = [
    { streamId: "a", systemId: "sys1" },
    { streamId: "c", systemId: "sys2" },
  ];

  it("returns every stream for an empty scope", () => {
    expect(resolveStreamScopeCandidates({ scope: {}, streams, links })).toEqual(
      streams,
    );
  });

  it("narrows to explicit streams, dropping unknown ids", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { streamIds: ["c", "zzz"] },
        streams,
        links,
      }).map((s) => s.id),
    ).toEqual(["c"]);
  });

  it("narrows to streams linked to the systems", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { systemIds: ["sys1", "sys2"] },
        streams,
        links,
      }).map((s) => s.id),
    ).toEqual(["a", "c"]);
  });

  it("intersects streams and systems when both are set", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { streamIds: ["a", "b"], systemIds: ["sys2"] },
        streams,
        links,
      }),
    ).toEqual([]);
  });
});

describe("environment filter", () => {
  const streams = [
    { id: "prod", name: "Prod", environmentId: "env-prod" },
    { id: "stage", name: "Stage", environmentId: "env-stage" },
    { id: "none", name: "None", environmentId: null },
    { id: "legacy", name: "Legacy" },
  ];

  it("keeps the selected environment plus streams with no environment", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { environmentId: "env-prod" },
        streams,
        links: [],
      }).map((s) => s.id),
    ).toEqual(["prod", "none", "legacy"]);
  });

  it("shows every stream when no environment is selected (unset picker)", () => {
    expect(
      resolveStreamScopeCandidates({ scope: {}, streams, links: [] }).map(
        (s) => s.id,
      ),
    ).toEqual(["prod", "stage", "none", "legacy"]);
  });

  it("hides streams of other environments only", () => {
    expect(
      streamMatchesEnvironment({
        streamEnvironmentId: "env-stage",
        selectedEnvironmentId: "env-prod",
      }),
    ).toBe(false);
    expect(
      streamMatchesEnvironment({
        streamEnvironmentId: null,
        selectedEnvironmentId: "env-prod",
      }),
    ).toBe(true);
  });

  it("composes with explicit stream ids (a hidden stream is simply absent)", () => {
    expect(
      resolveStreamScopeCandidates({
        scope: { environmentId: "env-prod", streamIds: ["stage", "none"] },
        streams,
        links: [],
      }).map((s) => s.id),
    ).toEqual(["none"]);
  });

  it("does not leak the environment id into the result streams", () => {
    const [first] = resolveStreamScopeCandidates({
      scope: {},
      streams,
      links: [],
    });
    expect(first).toEqual({ id: "prod", name: "Prod" });
  });
});

describe("count scope cap", () => {
  it("lets a count read cover more streams than a row read", async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `s${i}`);
    const decision = decideStreamReadScope({
      readScope: SCOPES.service,
      candidateIds: ids,
      explicitIds: [],
      max: MAX_COUNTED_STREAMS,
    });
    expect(decision.authorizedIds).toHaveLength(200);
    expect(decision.truncated).toBe(false);
  });
});
