import { describe, expect, it } from "bun:test";
import {
  MAX_SCOPED_STREAMS,
  STREAM_SCOPE_LIST_KEY,
  decideStreamReadScope,
  resolveStreamScopeCandidates,
  streamReadPrincipalFromContext,
  type StreamReadContext,
} from "./multi-stream";

/**
 * Behavioural drift guard for the handler-enforced multi-stream read
 * authorization (rlac.md: "behavioral tests are the drift guard"). The
 * middleware's `filterReadableIds` hook is simulated per principal kind:
 * a global read rule returns every id, a team grant returns the granted ids,
 * neither returns none, and a service never consults it.
 */

const ALL = ["s1", "s2", "s3"];

function contextFor(
  kind: "global" | "team" | "neither" | "service" | "no-hook",
): StreamReadContext {
  if (kind === "service") return { user: { type: "service" } };
  if (kind === "no-hook") return { user: { type: "user" } };
  const granted = kind === "global" ? ALL : kind === "team" ? ["s2"] : [];
  return {
    user: { type: "user" },
    listAccess: {
      [STREAM_SCOPE_LIST_KEY]: {
        filterReadableIds: async ({ ids }) =>
          ids.filter((id) => granted.includes(id)),
      },
    },
  };
}

async function decide(
  kind: Parameters<typeof contextFor>[0],
  explicitIds: string[] = [],
) {
  return decideStreamReadScope({
    principal: streamReadPrincipalFromContext({ context: contextFor(kind) }),
    candidateIds: ALL,
    explicitIds,
  });
}

describe("decideStreamReadScope", () => {
  it("a global read-rule holder reads every candidate", async () => {
    const decision = await decide("global");
    expect(decision.authorizedIds).toEqual(ALL);
    expect(decision.deniedIds).toEqual([]);
  });

  it("a team-grant holder reads only the granted streams", async () => {
    const decision = await decide("team", ["s1", "s2"]);
    expect(decision.authorizedIds).toEqual(["s2"]);
    expect(decision.deniedIds).toEqual(["s1"]);
  });

  it("a caller with neither a rule nor a grant reads nothing", async () => {
    const decision = await decide("neither", ["s3"]);
    expect(decision.authorizedIds).toEqual([]);
    expect(decision.deniedIds).toEqual(["s3"]);
  });

  it("a service reads every candidate without consulting grants", async () => {
    const decision = await decide("service");
    expect(decision.authorizedIds).toEqual(ALL);
  });

  it("fails closed when the read-visibility hook is missing", async () => {
    const decision = await decide("no-hook", ["s1"]);
    expect(decision.authorizedIds).toEqual([]);
    expect(decision.deniedIds).toEqual(["s1"]);
  });

  it("never reports an implicit (unnamed) stream as denied", async () => {
    const decision = await decide("team");
    expect(decision.deniedIds).toEqual([]);
  });

  it("caps the scope and flags truncation", async () => {
    const many = Array.from({ length: MAX_SCOPED_STREAMS + 3 }, (_, i) => `x${i}`);
    const decision = await decideStreamReadScope({
      principal: { kind: "service" },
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
